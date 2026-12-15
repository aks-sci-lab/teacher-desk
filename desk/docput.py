"""AI 답을 열린 한글 문서의 칸에 바로 넣기 (0.6.171, 선생님 "이 내용을 바로 입력하는 기능도 구현하고싶어").

오른쪽 AI 채팅창에서 '지금 문서 같이 보내기'로 물어 받은 답 아래 [📝 문서에 넣기] 를 누르면:
1) 화면(web/js/hwp/docput.js)이 편집기 칸 지도(#번호 · 줄 머리 · 열 머리 · 지금 글)를 보냄
2) 여기서 데스크 AI 설정 하나(ai.pick_model, 외부면 ai.ask 가 학생 이름 가림)로 "어느 칸에 무슨 글"을 JSON 으로 받음
3) 마크다운 기호(**·#·- 목록)는 지우고, 같은 열 다른 칸의 글머리(∘ 등)는 AI 가 따라 쓰게 함
4) 화면은 미리보기 카드 → [넣기] → 편집기가 글자·문단 모양을 지켜 넣음(되돌리기 한 번)
2026-12-15 선생님 "좌표에만 의존하는 것 같아 … 양식과 첨부 내용의 표가 일치하지 않아도 분석해서 채워넣을 수 있도록해",
"AI가 표 양식도 수정할 수 있게해": 칸 지도가 표 모양 그대로(표 T1·줄마다 #번호, 합친 칸·표 안의 표 — web/js/hwp/tableplan.js)
오고, AI 는 머리글 뜻으로 칸을 맞추며, 표 고치기(ops: 줄·칸 넣기/지우기·합치기·나누기·너비·높이·배경·테두리·새 칸 글)도 낼 수 있음.
"""

import json
import re
import threading
from datetime import date

from . import ai

MAX_ITEMS = 60
MAX_OPS = 40
MAX_TEXT = 4000
OPS = {"add_rows", "delete_rows", "add_cols", "delete_cols", "merge", "split", "width", "height", "fill", "border", "write"}
_OP_NUMS = ("after", "count", "from", "to", "row", "col", "row2", "col2", "rows", "cols")
_OP_WORDS = {"line": {"solid", "dash", "dot", "double", "none"}, "thick": {"thin", "normal", "thick"},
             "sides": {"all", "top", "bottom", "left", "right"}}
_LOCK = threading.Lock()

SYSTEM = (
    "너는 학교 문서(한글 hwp) 작성 도우미다. 앞서 한 답을 문서의 알맞은 칸에 나눠 넣을 계획만 JSON 으로 낸다. "
    "설명·인사·코드 울타리 없이 JSON 하나만 답한다."
)

TABLE_RULES = """[표 맞추기 — 칸 번호(자리)가 아니라 뜻으로]
- 문서 칸 지도의 표는 '[표 T1] 3줄 × 4칸' 아래 줄마다 칸을 '#번호 지금 글' 로 적었다. 맨 위 줄·맨 왼쪽 칸이 보통 머리글이다.
- 자료(답·쪽지·첨부·작년 문서)의 표와 양식 표는 줄·칸 수, 차례, 머리글 이름이 달라도 된다. 머리글의 '뜻'으로 짝짓는다
  (성명=이름, 교과=과목, 일시=날짜=때, 장소=곳, 비고=참고). 자료가 가로로 늘어놓은 것을 양식은 세로로 받을 수도 있다(줄과 칸 바꿔 읽기).
- 한 자료 값을 양식 두 칸에 나누거나('2학년 3반' → 학년 칸 2, 반 칸 3) 여러 값을 한 칸에 합칠 수 있다. 단위·날짜 모양은 양식의 다른 칸을 따른다.
- 줄은 대상(사람·과목·날짜·차시)끼리 맞춘다. 양식에 그 대상 이름이 이미 있는 줄이면 그 줄에, 없으면 위에서부터 빈 줄에 차례로.
- 양식 표에 줄이 모자라면 ops 의 add_rows 로 늘리고 write 로 채운다(새 줄은 #번호가 없으니 write). 남는 빈 줄은 그대로 둔다.
- 양식에 맞는 칸이 없는 자료 값은 지어 넣지 말고 note 에 적는다. '[가로 2칸 합침]' 칸은 한 칸, '↑' 는 위 칸과 합친 자리, '[표 T2 들어 있음]' 칸 안의 표는 [표 T2] 로 따로 적혀 있다.

[표 모양 고치기 ops] 선생님이 표 모양을 바꾸라고 했거나, 자료를 넣는 데 줄·칸이 모자랄 때만 쓴다. 적힌 차례대로 하고,
줄·칸 번호는 1부터, 그 앞 고치기를 한 뒤의 표 기준이다. 같은 칸을 items(#번호)와 write 로 두 번 쓰지 않는다.
- {{"table":"T1","op":"add_rows","after":3,"count":2}}  (after 0 = 맨 위), delete_rows {{"from":4,"to":5}}
- add_cols {{"after":2,"count":1}}, delete_cols {{"from":3,"to":3}}
- merge {{"row":1,"col":1,"row2":1,"col2":3}}, split {{"row":2,"col":2,"rows":1,"cols":2}} (rows·cols 1·1 = 합친 칸 풀기)
- width {{"col":2,"mm":40}}, height {{"row":1,"mm":12}}
- fill {{"row":1,"col":1,"row2":1,"col2":4,"color":"#e7e6e6"}} (color "none" = 배경 없애기)
- border {{"row":1,"col":1,"row2":3,"col2":4,"line":"solid|dash|dot|double|none","thick":"thin|normal|thick","sides":"all|top|bottom|left|right"}}
- write {{"row":5,"col":2,"text":"새 칸에 넣을 글"}}
"""

PROMPT = """[할 일]
아래 '앞서 한 답'의 내용을 '문서 칸 지도'의 알맞은 칸에 넣으려고 한다.
- 답이 말하는 줄(예: 사람·과목 이름)과 열(예: 연수주제·주요 내용)이 만나는 칸을 #번호로 고른다.
- 칸에 넣을 글은 그 칸 전체 글이다(지금 글을 바꿔 쓸 글). 답에 없는 내용을 지어내지 않는다.
- 마크다운 기호(**, #, `, - 목록 표시)는 쓰지 않는다. 줄을 나눌 곳은 \\n 으로.
- 같은 열 다른 칸의 모양을 그대로 따른다(글머리 기호 ∘·◦·-·○, 줄 나눔, 끝맺음 말투). 예를 들어 다른 칸이 '∘ 항목' 줄이면 그렇게 쓴다.
- 이미 같은 글이 든 칸, 머리 칸(열 이름·줄 이름)은 고르지 않는다. 넣을 곳이 확실하지 않으면 빼고 note 에 적는다.
- 선생님 질문이 표 모양 고치기(줄·칸 넣기·지우기, 합치기, 너비, 배경, 테두리 등)면 ops 로 낸다.

{rules}
[답 모양] {{"items": [{{"id": 12, "text": "넣을 글"}}], "ops": [], "note": "확인할 점(없으면 빈 글)"}}

[문서] {doc}
[선생님 질문]
{question}

[앞서 한 답]
{answer}

[문서 칸 지도] (본문 줄은 '#번호 = 글', 표는 줄마다 '#번호 글 | …', ⏎ 는 칸 안 줄 나눔)
{cells}
"""

FILL_PROMPT = """[할 일]
이 한글 문서(양식)를 처음부터 끝까지 읽고 무엇을 쓰는 문서인지 파악한 뒤, 비어 있는 칸을 알맞게 채울 계획을 낸다.
- '문서 칸 지도'에서 (빈칸)인 칸 가운데 채워야 할 칸만 #번호로 고른다. '학년 반:'처럼 이름 뒤 값이 빈 칸도 빈칸이다(그 칸 전체 글을 '학년 반: 2학년 3반'처럼). 머리 칸·장식 칸·일부러 비워 둔 칸(서명·도장 자리)은 고르지 않는다.
- 문서의 다른 칸·문장·선생님 요청·[내 정보]·[관련 자료](업무 폴더의 작년 문서 등)에서 알 수 있는 내용으로 쓴다. 날짜·학년도는 [내 정보]의 오늘을 기준으로. 자료에 없는 날짜·이름·숫자는 지어내지 말고 '(확인 필요)'라고 쓴다.
- 마크다운 기호(**, #, `, - 목록 표시)는 쓰지 않는다. 줄을 나눌 곳은 \\n 으로.
- 같은 열 다른 칸의 모양을 그대로 따른다(글머리 기호 ∘·◦·-·○, 줄 나눔, 끝맺음 말투).
- 이미 글이 든 칸은 고르지 않는다. 채울 곳이 확실하지 않으면 빼고 note 에 적는다.
- 선생님 요청이 표 모양 고치기를 말하면 ops 로 낸다.

{rules}
[답 모양] {{"items": [{{"id": 12, "text": "넣을 글"}}], "ops": [], "note": "확인할 점(없으면 빈 글)"}}

[문서] {doc}
[선생님 요청]
{question}

[내 정보]
{me}

[관련 자료] (업무 폴더에서 이 문서와 비슷한 파일의 관계있는 줄)
{materials}

[문서 전체 글]
{doc_text}

[문서 칸 지도] (본문 줄은 '#번호 = 글', 표는 줄마다 '#번호 글 | …', ⏎ 는 칸 안 줄 나눔)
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
    return PROMPT.format(rules=TABLE_RULES.format(), doc=doc or "(이름 없음)", question=(question or "").strip()[:2000] or "(없음)",
                         answer=(answer or "").strip()[:8000], cells=cells.strip()[:16000])


def my_info(config, today=None):
    """빈칸 채우기에 주는 내 정보 (12-10 점검 담임 어·정할 것 바: 내 반·이름·날짜를 몰라 '(확인 필요)' 투성이였음)."""
    d = today or date.today()
    year = d.year if d.month >= 3 else d.year - 1
    rows = [f"오늘: {d.isoformat()}({ai.WEEKDAYS[d.weekday()]}) · {year}학년도"]
    for key, label in (("school_name", "학교"), ("teacher_name", "내 이름"), ("subject", "과목")):
        v = str(config.get(key) or "").strip()
        if v:
            rows.append(f"{label}: {v}")
    g, c = str(config.get("grade") or "").strip(), str(config.get("class_no") or "").strip()
    rows.append(f"담임: {g}학년 {c}반" if g and c else "담임 아님(학년·반 비움)")
    return "\n".join(rows)


def related_materials(db, doc, question, limit=3):
    """업무 폴더 색인에서 이 문서(이름·요청)와 비슷한 파일의 관계있는 줄. 색인이 없으면 빈 글."""
    from . import folderdoc
    task = f"{doc or ''} {question or ''}".strip()
    try:
        files = [f["path"] for f in folderdoc.search(db, task, limit=limit, one_copy=True)]
        if not files:
            return ""
        return folderdoc.compact_materials(db, files, task, [s["name"] for s in db.students()])
    except Exception:   # noqa: BLE001 — 자료가 없어도 빈칸 채우기는 그대로
        return ""


def build_fill_prompt(doc, question, doc_text, cells, me="", materials=""):
    return FILL_PROMPT.format(rules=TABLE_RULES.format(), doc=doc or "(이름 없음)", question=(question or "").strip()[:2000] or "(없음 — 빈칸을 알맞게 채워 줘)",
                              me=me or "(없음)", materials=(materials or "").strip()[:3000] or "(없음)",
                              doc_text=(doc_text or "").strip()[:12000] or "(칸 지도와 같음)", cells=cells.strip()[:16000])


def _load(text):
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
    return data


def _items(data, ids):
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
    return items


def parse_ops(data, tables):
    """표 고치기(ops) 읽기: 아는 고치기·있는 표만, 숫자는 정수로, 글은 마크다운 지움. 실제로 되는지는 편집기가 미리 해 봄(tableplan.js)."""
    ops = []
    for op in data.get("ops") or []:
        if not isinstance(op, dict) or op.get("op") not in OPS or str(op.get("table", "")) not in tables:
            continue
        out = {"table": str(op["table"]), "op": op["op"]}
        for k in _OP_NUMS:
            if k in op:
                try:
                    out[k] = int(op[k])
                except (TypeError, ValueError):
                    pass
        if op["op"] in ("width", "height"):
            try:
                out["mm"] = round(float(op.get("mm")), 1)
            except (TypeError, ValueError):
                continue
        if op["op"] == "fill":
            color = str(op.get("color") or "").lower()
            if color != "none" and not re.fullmatch(r"#[0-9a-f]{6}", color):
                continue
            out["color"] = color
        if op["op"] == "border":
            for k, ok in _OP_WORDS.items():
                if op.get(k) in ok:
                    out[k] = op[k]
            if re.fullmatch(r"#[0-9a-fA-F]{6}", str(op.get("color") or "")):
                out["color"] = op["color"]
        if op["op"] == "write":
            txt = op.get("text")
            if not isinstance(txt, str):
                continue
            out["text"] = strip_md(txt.replace("\\n", "\n"))[:MAX_TEXT]
        ops.append(out)
        if len(ops) >= MAX_OPS:
            break
    return ops


def parse_plan(text, ids, tables=()):
    """AI 답(JSON, 앞뒤에 다른 글이 붙어도) → (items, ops, note). 없는 번호·빈 글·겹친 번호·없는 표는 뺌."""
    data = _load(text)
    note = data.get("note") if isinstance(data.get("note"), str) else ""
    return _items(data, ids), parse_ops(data, set(tables)), note.strip()[:500]


def parse_answer(text, ids):
    """칸 글만 → ([{id, text}], note) (옛 모양, 시험용)."""
    items, _ops, note = parse_plan(text, ids)
    return items, note


def plan(db, config, doc, question, answer, cells, ids, mode="answer", doc_text="", tables=()):
    """데스크 AI 설정 하나로 '어느 칸에 무슨 글' → {items, note, model}.
    mode="fill"(선생님 12-08 "문서가 있어도 전체 내용을 파악한 다음 빈칸을 적절히 채우는 것"): 앞선 답 없이 문서 전체를 읽고 빈칸 채우기."""
    if not config["ai_enabled"]:
        raise DocPutError("AI 가 꺼져 있어요. ⚙ 설정 → AI 에서 'AI 쓰기'를 켜 주세요.")
    if not cells.strip() or (mode != "fill" and not (answer or "").strip()):
        raise DocPutError("넣을 답이나 문서 칸이 비어 있어요.")
    if mode == "fill" and "(빈칸" not in cells and not (question or "").strip():
        raise DocPutError("이 문서에는 비어 있는 칸이 없어요.")
    prompt = (build_fill_prompt(doc, question, doc_text, cells, my_info(config), related_materials(db, doc, question))
              if mode == "fill" else build_prompt(doc, question, answer, cells))
    if not _LOCK.acquire(blocking=False):
        raise DocPutError("앞의 '문서에 넣기'를 아직 처리하는 중이에요. 끝나면 다시 눌러 주세요.")
    try:
        if ai.work_provider(config) == "local":
            ai.check_local(config["ai_base"])
        model = ai.pick_model(config)
        text = ai.ask(config["ai_base"], model, prompt,
                      timeout=300, system=SYSTEM, max_tokens=4000, db=db)
    except ai.AIError as e:
        raise DocPutError(str(e)) from e
    finally:
        _LOCK.release()
    items, ops, note = parse_plan(text, set(ids), tables)
    if not items and not ops and not note:
        note = "넣을 곳을 찾지 못했어요."
    return {"items": items, "ops": ops, "note": note, "model": ai.model_label(model)}
