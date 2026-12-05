"""AI 채팅창 '학교 서식 채우기' (0.6.83, 0.6.147 에 sidechat.py 에서 나눔 — 600줄 넘지 않게).

올려 둔 서식의 칸 목록을 채팅 프롬프트에 붙이고, AI 답의 [채울 내용] 칸 값을 뽑는다.
"""

import re


def _clip(text, limit):
    text = (text or "").strip() if isinstance(text, str) else ""
    return text if len(text) <= limit else text[:limit] + " …(이하 생략)"


FORM_CHAT_GUIDE = """[채울 학교 서식: {name}]
아래 서식의 칸을 선생님과 대화하며 채우는 중입니다.
규칙:
1) [지금 화면]·[첨부 파일]·[업무 폴더 자료]·[앞 대화]·선생님의 답에서 이미 알 수 있는 칸과 아직 모르는 필수 정보를 구별하세요.
2) 빠진 필수 정보(일시·장소·참석자·안건·예산 등)가 있으면 억지로 지어내지 말고, 번호를 붙여 짧고 친절하게 선생님께 물어보세요(한 번에 핵심만).
3) 지금 채울 수 있는 칸이 하나라도 있거나 선생님이 정보를 알려 주셨으면, 설명 맨 아래에 반드시 아래 모양으로 칸 값을 정리해 주세요(아직 모르는 칸은 생략):
[채울 내용]
F1: 채울 글
F2: 채울 글
[/채울 내용]
4) 칸 번호(F1, F2…)는 아래 목록에 있는 것만 쓰고, 여러 줄이 필요하면 다음 줄을 들여쓰기해 이어 쓰세요.

[서식 칸 목록]
{slots}"""

_FORM_BLOCK_RE = re.compile(r"\[채울\s*내용\]\s*(.*?)\s*\[/\s*채울\s*내용\]", re.DOTALL)


def form_context(form_meta):
    """올려 둔 학교 서식의 칸 목록을 채팅 프롬프트 블록으로 만듦 (0.6.83)."""
    from . import formfill
    if not isinstance(form_meta, dict) or not form_meta.get("fields"):
        return ""
    name = _clip(form_meta.get("name") or "학교 서식", 80)
    slots = formfill.slot_lines(form_meta["fields"])
    return FORM_CHAT_GUIDE.format(name=name, slots=slots)


def extract_form_fill(answer, form_meta):
    """AI 답에서 [채울 내용] 칸 값을 뽑아 (보여 줄 답 글, form_fill 또는 None) 을 돌려줌."""
    from . import formfill
    if not isinstance(form_meta, dict) or not form_meta.get("fields"):
        return answer, None
    fields = form_meta["fields"]
    valid_ids = {x["id"] for x in fields if isinstance(x, dict) and x.get("id")}
    if not valid_ids:
        return answer, None
    raw = answer or ""
    m = _FORM_BLOCK_RE.search(raw)
    block = m.group(1) if m else raw
    values = formfill.parse_answer(block, valid_ids)
    if not values:
        return answer, None
    display = raw
    if m:
        stripped = (raw[:m.start()] + raw[m.end():]).strip()
        if stripped:
            display = stripped
        else:
            display = f"「{form_meta.get('name') or '양식'}」 에 채울 내용을 정리했습니다. 아래 카드에서 확인·수정한 뒤 [양식 파일 만들기]를 눌러 주세요."
    labels = {x["id"]: x.get("label", "") for x in fields}
    order = {x["id"]: i for i, x in enumerate(fields)}
    items = [{"id": k, "label": labels.get(k, k), "text": values[k]}
             for k in sorted(values, key=lambda k: order.get(k, 9999))]
    missing = [x.get("label") or x["id"] for x in fields if x["id"] not in values and not (x.get("text") or "").strip()]
    return display, {
        "form_name": form_meta.get("name") or "",
        "values": values,
        "items": items,
        "missing": missing,
    }
