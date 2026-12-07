"""AI 답을 열린 한글 문서의 칸에 바로 넣기 (0.6.171, 선생님 "이 내용을 바로 입력하는 기능도 구현하고싶어").

오른쪽 AI 채팅창에서 '지금 문서 같이 보내기'로 물어 받은 답 아래 [📝 문서에 넣기] 를 누르면:
1) 화면(web/js/hwp/docput.js)이 편집기 칸 지도(#번호 · 줄 머리 · 열 머리 · 지금 글)를 보냄
2) 여기서 데스크 AI 설정 하나(ai.pick_model, 외부면 ai.ask 가 학생 이름 가림)로 "어느 칸에 무슨 글"을 JSON 으로 받음
3) 마크다운 기호(**·#·- 목록)는 지우고, 같은 열 다른 칸의 글머리(∘ 등)는 AI 가 따라 쓰게 함
4) 화면은 미리보기 카드 → [넣기] → 편집기가 글자·문단 모양을 지켜 넣음(되돌리기 한 번)
"""

import json
import re
import threading

from . import ai

MAX_ITEMS = 40
MAX_TEXT = 4000
_LOCK = threading.Lock()

SYSTEM = (
    "너는 학교 문서(한글 hwp) 작성 도우미다. 앞서 한 답을 문서의 알맞은 칸에 나눠 넣을 계획만 JSON 으로 낸다. "
    "설명·인사·코드 울타리 없이 JSON 하나만 답한다."
)

PROMPT = """[할 일]
아래 '앞서 한 답'의 내용을 '문서 칸 지도'의 알맞은 칸에 넣으려고 한다.
- 답이 말하는 줄(예: 사람·과목 이름)과 열(예: 연수주제·주요 내용)이 만나는 칸을 #번호로 고른다.
- 칸에 넣을 글은 그 칸 전체 글이다(지금 글을 바꿔 쓸 글). 답에 없는 내용을 지어내지 않는다.
- 마크다운 기호(**, #, `, - 목록 표시)는 쓰지 않는다. 줄을 나눌 곳은 \\n 으로.
- 같은 열 다른 칸의 모양을 그대로 따른다(글머리 기호 ∘·◦·-·○, 줄 나눔, 끝맺음 말투). 예를 들어 다른 칸이 '∘ 항목' 줄이면 그렇게 쓴다.
- 이미 같은 글이 든 칸, 머리 칸(열 이름·줄 이름)은 고르지 않는다. 넣을 곳이 확실하지 않으면 빼고 note 에 적는다.

[답 모양] {{"items": [{{"id": 12, "text": "넣을 글"}}], "note": "확인할 점(없으면 빈 글)"}}

[문서] {doc}
[선생님 질문]
{question}

[앞서 한 답]
{answer}

[문서 칸 지도] (#번호 (줄: 그 줄 맨 왼쪽 칸 · 열: 그 열 위 칸) = 지금 글, ⏎ 는 줄 나눔)
{cells}
"""

_MD_LINE = re.compile(r"^\s{0,3}#{1,6}\s+")
_MD_BULLET = re.compile(r"^(\s*)[-*+]\s+")


class DocPutError(Exception):
    pass


def strip_md(text):
    """칸에 넣을 글에서 마크다운 기호를 지움 (AI 가 시킨 대로 안 했을 때 대비). 글머리 '∘' 등은 그대로."""
    out = []
    for line in str(text or "").replace("\r", "").split("\n"):
        if re.fullmatch(r"\s*```\w*\s*", line):
            continue
        line = _MD_LINE.sub("", line)
        line = _MD_BULLET.sub(r"\1• ", line)
        line = re.sub(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1", r"\2", line)
        line = re.sub(r"`([^`\n]+)`", r"\1", line)
        out.append(line.rstrip())
    return "\n".join(out).strip("\n")


def build_prompt(doc, question, answer, cells):
    return PROMPT.format(doc=doc or "(이름 없음)", question=(question or "").strip()[:2000] or "(없음)",
                         answer=(answer or "").strip()[:8000], cells=cells.strip()[:16000])


def parse_answer(text, ids):
    """AI 답(JSON, 앞뒤에 다른 글이 붙어도) → ([{id, text}], note). 없는 번호·빈 글·겹친 번호는 뺌."""
    raw = str(text or "")
    m = re.search(r"\{[\s\S]*\}", raw)
    if not m:
        raise DocPutError("AI 답에서 넣을 칸을 찾지 못했어요. 한 번 더 눌러 보세요.")
    try:
        data = json.loads(m.group(0))
    except ValueError:
        # 끝에 쓸데없는 글이 붙은 경우: 앞에서부터 가장 긴 JSON
        try:
            data, _ = json.JSONDecoder().raw_decode(raw[m.start():])
        except ValueError as e:
            raise DocPutError("AI 답 모양이 잘못돼 넣을 칸을 읽지 못했어요. 한 번 더 눌러 보세요.") from e
    if isinstance(data, list):
        data = {"items": data}
    if not isinstance(data, dict):
        raise DocPutError("AI 답 모양이 잘못됐어요.")
    items, seen = [], set()
    for it in data.get("items") or []:
        if not isinstance(it, dict):
            continue
        try:
            cid = int(str(it.get("id", "")).lstrip("#"))
        except ValueError:
            continue
        txt = it.get("text")
        if cid not in ids or cid in seen or not isinstance(txt, str):
            continue
        txt = strip_md(txt.replace("\\n", "\n"))[:MAX_TEXT]
        if not txt.strip():
            continue
        seen.add(cid)
        items.append({"id": cid, "text": txt})
        if len(items) >= MAX_ITEMS:
            break
    note = data.get("note") if isinstance(data.get("note"), str) else ""
    return items, note.strip()[:500]


def plan(db, config, doc, question, answer, cells, ids):
    """데스크 AI 설정 하나로 '어느 칸에 무슨 글' → {items, note, model}."""
    if not config["ai_enabled"]:
        raise DocPutError("AI 가 꺼져 있어요. ⚙ 설정 → AI 에서 'AI 쓰기'를 켜 주세요.")
    if not (answer or "").strip() or not cells.strip():
        raise DocPutError("넣을 답이나 문서 칸이 비어 있어요.")
    if not _LOCK.acquire(blocking=False):
        raise DocPutError("앞의 '문서에 넣기'를 아직 처리하는 중이에요. 끝나면 다시 눌러 주세요.")
    try:
        if ai.work_provider(config) == "local":
            ai.check_local(config["ai_base"])
        model = ai.pick_model(config)
        text = ai.ask(config["ai_base"], model, build_prompt(doc, question, answer, cells),
                      timeout=300, system=SYSTEM, max_tokens=3000, db=db)
    except ai.AIError as e:
        raise DocPutError(str(e)) from e
    finally:
        _LOCK.release()
    items, note = parse_answer(text, set(ids))
    return {"items": items, "note": note, "model": ai.model_label(model)}
