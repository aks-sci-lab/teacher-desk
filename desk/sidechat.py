"""오른쪽 AI 채팅창 (0.6.33): 지금 보고 있는 화면 글을 함께 보내 묻기.

- 화면 글은 업무자료이므로 설정의 '업무자료 AI'(기본 이 PC 의 LM Studio, 또는 선생님이 고른 CLI)로만 보냄.
- 학생 명단의 이름은 보내기 전에 가리고, 답에서도 한 번 더 가림.
- 질문·답·화면 글은 저장하지 않음 (사용 기록에는 글자 수·걸린 시간만, ai.ask 가 남김).
"""

from datetime import date

from . import ai

MAX_QUESTION = 2000
MAX_SCREEN = 6000      # 작은 모델도 빨리 읽게 (assist.TOTAL 과 비슷)
MAX_TURNS = 3          # 앞 대화는 최근 3번까지만
MAX_TURN_CHARS = 600
TIMEOUT = 300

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


def build_prompt(question, screen="", view="", history=(), today=None):
    today = today or date.today()
    parts = [RULES.format(today=f"{today:%Y-%m-%d}({DAYS[today.weekday()]})")]
    screen = _clip(screen, MAX_SCREEN)
    if screen:
        parts.append(f"[지금 화면: {_clip(view, 40) or '업무 데스크'}]\n{screen}")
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


def ask(db, config, question, screen="", view="", history=(), today=None):
    """화면 글을 곁들인 질문 → (답 글, 쓴 모델 이름). 쓸 수 없으면 ai.AIError."""
    if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
        raise ai.AIError(f"질문은 1~{MAX_QUESTION}자로 입력하세요.")
    if not config["ai_enabled"]:
        raise ai.AIError("업무자료 AI 가 꺼져 있습니다. 설정 → AI 에서 'AI 요약 쓰기' 를 켜거나, "
                         "'지금 화면 같이 보내기' 를 끄고 일반 질문으로 물어보세요.")
    base = config["ai_base"]
    if ai.work_provider(config) == "local":
        ai.check_local(base)
    names = [s["name"] for s in db.students()]
    prompt = ai.mask_names(build_prompt(question, screen, view, history, today), names)
    model = ai.pick_model(config)
    text = ai.ask(base, model, prompt, timeout=TIMEOUT, system=SYSTEM_CHAT, max_tokens=1200, db=db)
    return ai.mask_names(text, names), ai.model_label(model)
