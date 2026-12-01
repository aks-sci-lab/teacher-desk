"""오른쪽 AI 채팅창 (0.6.33): 지금 보고 있는 화면 글을 함께 보내 묻기.

- 화면 글은 업무자료이므로 설정의 '업무자료 AI'(기본 이 PC 의 LM Studio, 또는 선생님이 고른 CLI)로만 보냄.
- 학생 명단의 이름은 보내기 전에 가리고, 답에서도 한 번 더 가림.
- 0.6.37 '업무 폴더도 참고'(선생님 2026-12-01 "채팅창은 작업 폴더도 참고하게 시켜"): 문서 작성 색인에 이미 읽어 둔
  업무 폴더 파일 중 질문과 관계있는 것 몇 개의 관계있는 줄만 붙임 (파일을 새로 열지 않음, 이름 가림, FOLDER_CHARS 안쪽).
- 질문·답·화면 글은 저장하지 않음 (사용 기록에는 글자 수·걸린 시간만, ai.ask 가 남김).
"""

from datetime import date

from . import ai

MAX_QUESTION = 2000
MAX_SCREEN = 6000      # 작은 모델도 빨리 읽게 (assist.TOTAL 과 비슷)
MAX_TURNS = 3          # 앞 대화는 최근 3번까지만
MAX_TURN_CHARS = 600
TIMEOUT = 300
FOLDER_FILES = 3        # 업무 폴더에서 붙일 파일 수
FOLDER_CHARS = 1200     # 업무 폴더 글 전체 (작은 모델도 빨리)
FOLDER_MIN = 0.5        # 맨 위 파일 점수의 절반은 넘어야 함 (관계 적은 파일은 빼기)

SYSTEM_CHAT = (
    "너는 한국 중·고등학교 담임 교사의 업무 비서다. 교사가 업무 앱의 한 화면을 보면서 묻는다. "
    "함께 준 '지금 화면' 글과 앞 대화를 참고해 한국어로 짧고 정확하게 답한다. "
    "화면에 없는 사실은 지어내지 말고, 모르면 모른다고 말한다. ○○ 로 가린 이름은 그대로 둔다."
)
RULES = """오늘은 {today}이다.
규칙: 첫 줄에 결론, 전체 15줄 안쪽, 인사말·맺음말 없이. 날짜는 '11/26(목)' 처럼 요일과 함께."""
DAYS = "월화수목금토일"


def _clip(text, limit):
    text = (text or "").strip() if isinstance(text, str) else ""
    return text if len(text) <= limit else text[:limit] + " …(이하 생략)"


def folder_context(db, question, folder=None):
    """업무 폴더 색인에서 질문과 관계있는 파일 → (붙일 글, [경로]). 색인이 없거나 맞는 파일이 없으면 ('', []).
    folder: 지금 설정의 업무 폴더. 비었거나 색인이 다른(바꾸기 전) 폴더 것이면 보내지 않음."""
    from . import folderdoc
    if not folder:
        return "", []
    folderdoc.ensure_schema(db)
    if db.one("SELECT 1 FROM folder_files WHERE folder != ? LIMIT 1", (folderdoc.index_key(folder),)):
        return "", []
    try:
        found = folderdoc.search(db, question, limit=FOLDER_FILES)
    except Exception:  # 색인이 아직 없어도 채팅은 그대로
        return "", []
    paths = [f["path"] for f in found if f["score"] >= FOLDER_MIN]
    if not paths:
        return "", []
    return folderdoc.compact_materials(db, paths, question, budget=FOLDER_CHARS), paths


def build_prompt(question, screen="", view="", history=(), today=None, folder=""):
    today = today or date.today()
    parts = [RULES.format(today=f"{today:%Y-%m-%d}({DAYS[today.weekday()]})")]
    screen = _clip(screen, MAX_SCREEN)
    if screen:
        parts.append(f"[지금 화면: {_clip(view, 40) or '업무 데스크'}]\n{screen}")
    if folder:
        parts.append("[업무 폴더에서 찾은 관련 파일 — 질문과 관계없으면 쓰지 말 것. 이 자료를 쓰면 답 끝에 '참고: 파일 이름']\n"
                     + _clip(folder, FOLDER_CHARS + 200))
    turns = [t for t in (history or []) if isinstance(t, dict)][-MAX_TURNS:]
    if turns:
        lines = []
        for t in turns:
            q, a = _clip(t.get("q"), MAX_TURN_CHARS), _clip(t.get("a"), MAX_TURN_CHARS)
            if q:
                lines.append(f"교사: {q}")
            if a:
                lines.append(f"비서: {a}")
        if lines:
            parts.append("[앞 대화]\n" + "\n".join(lines))
    parts.append(f"질문: {question.strip()}")
    return "\n\n".join(parts)


def ask(db, config, question, screen="", view="", history=(), today=None, use_folder=False):
    """화면 글(과 업무 폴더 관련 파일)을 곁들인 질문 → (답 글, 쓴 모델 이름, 참고한 파일 경로). 쓸 수 없으면 ai.AIError."""
    if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
        raise ai.AIError(f"질문은 1~{MAX_QUESTION}자로 입력하세요.")
    if not config["ai_enabled"]:
        raise ai.AIError("업무자료 AI 가 꺼져 있습니다. 설정 → AI 에서 'AI 요약 쓰기' 를 켜거나, "
                         "'지금 화면 같이 보내기' 를 끄고 일반 질문으로 물어보세요.")
    base = config["ai_base"]
    if ai.work_provider(config) == "local":
        ai.check_local(base)
    names = [s["name"] for s in db.students()]
    folder, paths = folder_context(db, question, config["folderdoc_folder"]) if use_folder else ("", [])
    prompt = ai.mask_names(build_prompt(question, screen, view, history, today, folder), names)
    model = ai.pick_model(config)
    text = ai.ask(base, model, prompt, timeout=TIMEOUT, system=SYSTEM_CHAT, max_tokens=1200, db=db)
    return ai.mask_names(text, names), ai.model_label(model), paths
