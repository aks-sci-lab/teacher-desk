"""AI 답을 열린 한글 문서의 칸에 바로 넣기 (0.6.171, 선생님 "이 내용을 바로 입력하는 기능도 구현하고싶어").

오른쪽 AI 채팅창에서 '지금 문서 같이 보내기'로 물어 받은 답 아래 [📝 문서에 넣기] 를 누르면:
1) 화면(web/js/hwp/docput.js)이 편집기 칸 지도(#번호 · 줄 머리 · 열 머리 · 지금 글)를 보냄
2) 여기서 데스크 AI 설정 하나(ai.pick_model, 외부면 ai.ask 가 학생 이름 가림)로 "어느 칸에 무슨 글"을 JSON 으로 받음
3) 마크다운 기호(**·#·- 목록)는 지우고, 같은 열 다른 칸의 글머리(∘ 등)는 AI 가 따라 쓰게 함
4) 화면은 미리보기 카드 → [넣기] → 편집기가 글자·문단 모양을 지켜 넣음(되돌리기 한 번)
2026-12-15 선생님 "좌표에만 의존하는 것 같아 … 양식과 첨부 내용의 표가 일치하지 않아도 분석해서 채워넣을 수 있도록해",
"AI가 표 양식도 수정할 수 있게해": 칸 지도가 표 모양 그대로(표 T1·줄마다 #번호, 합친 칸·표 안의 표 — web/js/hwp/tableplan.js)
오고, AI 는 머리글 뜻으로 칸을 맞추며, 표 고치기(ops: 줄·칸 넣기/지우기·합치기·나누기·너비·높이·배경·테두리·새 칸 글)도 낼 수 있음.
2026-12-22 '문서 만들기 창 하나로' 첫 단계: ① 빈칸만이 아니라 '바꿀 곳'(빈칸·예시 글·○○ 같은 자리 표시·지울 표시, kind)
② 참고 자료는 docmaterials 가 고르고(양식 자신·사본 뺌) 쓴 자료를 화면에 돌려줌 ③ 긴 문서는 화면이 구역으로 나눠 차례로 부름
(part — 앞에서 채운 것 sofar 를 같이 받아 날짜·이름이 어긋나지 않게).
"""

import json
import re
import threading
from datetime import date

from . import ai, chatmem, cleantext, docmaterials, docmeta, evalplan, evalterm, folderdoc, foldersearch, mathmark, oldvalues, schoolyear, studentdoc

MAX_ITEMS = 200          # 예전 60: 81곳인 양식 뒤쪽이 말없이 빠졌음(12-24 점검 4번). 넘거나 답이 잘리면 more → 화면이 이어서 물음
MAX_OPS = 40
MAX_TEXT = 4000
MAX_ADD = 50             # 줄·칸을 한 번에 이만큼까지 (web/js/hwp/tableplan.js 와 같음)
MAX_TOKENS = 12000       # 이 PC 의 작은 AI 는 절반
CELLS_MAX = 16000        # 화면이 이보다 짧게 나눠 보냄(web/js/hwp/docparts.js). 넘으면 자른 것을 알림
DOC_MAX = 20000          # 나눠 불러도 문서 글은 통째로(외부 AI). 이 PC 의 작은 AI 에는 화면이 짧은 개요를 보냄
KINDS = {"blank", "sample", "mark", "remove", "edit"}   # 빈칸 · 예시 글 · 자리 표시 · 지움 · 부탁한 고침
OPS = {"add_rows", "delete_rows", "add_cols", "delete_cols", "merge", "split", "width", "height", "fill", "border", "write"}
_OP_NUMS = ("after", "count", "from", "to", "row", "col", "row2", "col2", "rows", "cols")
_OP_WORDS = {"line": {"solid", "dash", "dot", "double", "none"}, "thick": {"thin", "normal", "thick"},
             "sides": {"all", "top", "bottom", "left", "right"}}
_LOCK = threading.Lock()

SYSTEM = (
    "너는 학교 문서(한글 hwp) 작성 도우미다. 문서의 알맞은 칸에 넣을 글의 계획만 JSON 으로 낸다. "
    "설명·인사·코드 울타리 없이 JSON 하나만 답한다. " + mathmark.RULE_JSON + " " + docmeta.HIDDEN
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

[문서] {doc}{part}
[선생님 질문]
{question}

[앞서 한 답]
{answer}

[문서 칸 지도] (본문 줄은 '#번호 = 글', 표는 줄마다 '#번호 글 | …', ⏎ 는 칸 안 줄 나눔, '(빈칸: 담당)'은 '담당' 열의 빈칸, '1. (번호만 있음 …)'은 번호 뒤에 값을 이어 쓸 칸)
{cells}
"""

FILL_PROMPT = """[할 일]
이 한글 문서(양식)를 읽고 무엇을 쓰는 문서인지 파악한 뒤, 우리 학교 문서로 완성하려면 '바꿀 곳'에 넣을 글을 낸다.
- 바꿀 곳은 '문서 칸 지도'에서 #번호로 고르고 kind 를 붙인다.
  · blank: (빈칸). '학년 반:'처럼 이름 뒤 값이 빈 칸도 빈칸이다(그 칸 전체 글을 '학년 반: 2학년 3반'처럼).
  · sample: 양식을 만든 곳이 보기로 넣어 둔 예시 글·예시 숫자('(예시)'·'[작성예시]' 표시가 있거나, 그 표의 다른 칸이 예시인 것). 우리 내용으로 바꾼다.
  · mark: ○○·◯◯·OO·XX·'20  .  .  .' 같은 자리 표시가 든 글. 표시만 바꾸고 나머지 글은 그대로 둔 칸 전체 글을 쓴다.
  · remove: 다 쓴 문서에 남으면 안 되는 '(예시)'·'[작성예시]'·작성 요령 글. 표시만 지울 때는 나머지 글을 text 에, 통째로 지울 때는 text 를 "" 로.
    remove 는 그런 표시·작성 요령에만 쓴다. 우리 내용과 안 맞는 줄은 지우지 말고 sample 로 바꿔 쓴다.
  · edit: 선생님이 고쳐 달라고 한 곳.
- 머리 칸(열 이름·줄 이름)·장식 칸·일부러 비워 둔 칸(서명·도장·결재 자리), 이미 우리 학교 실제 내용으로 보이는 글, 모든 학교에 똑같은 규정·안내 글은 고르지 않는다.
- 문서의 다른 칸·선생님 요청·[내 정보]·[관련 자료]에서 알 수 있는 내용으로 쓴다. 날짜·학년도는 [내 정보]의 오늘을 기준으로.
- 자료에 없는 날짜·이름·숫자는 지어내지 말고 '(확인 필요)'라고 쓴다. 예시 숫자도 근거가 없으면 '(확인 필요)'로 바꾼다. 예시 값을 우리 값인 것처럼 남기지 않는다.
- 양식의 줄은 줄이지 않는다. 채점 기준·배점·기본점수·미제출·미응시·결시·성취기준·유의사항 줄은 과목이 달라도 모두 남기고, 그 자리에 우리 내용을 쓴다.
  모르면 '(확인 필요)'. 여러 줄이 든 칸은 그런 줄을 하나도 빠뜨리지 않는다. 성취기준은 자료에 있는 것을 모두 적고 수를 줄이지 않는다.
  delete_rows 는 선생님이 지우라고 했을 때만 쓴다.
- 지도의 '(빈칸: 담당)'은 그 칸이 '담당' 열이라는 뜻이다. 그 열에 맞는 값만 넣는다. '1. (번호만 있음: '할 일' 값을 이 칸에)'는 이름 칸이 아니라
  값을 쓸 칸이다: 그 칸에 '1. 할 일 글'을 쓰고, 담당·기한은 그 줄의 담당 열·기한 열에 쓴다(한 칸씩 밀지 않는다). 새로 더한 줄도 같다.
- 예시인 표·글 묶음은 일부만 바꾸지 말고 그 묶음의 예시를 모두 고른다(다른 과목 예시가 남지 않게).
- note 는 선생님이 읽는 글이다. 세 줄 안으로 짧게, #번호·T1·items·ops·JSON 같은 말 대신 '평가 방법 표의 배점 칸'처럼 알아볼 이름을 쓴다.
- 해당하는지 알 수 없는 ✔ 표시·사진 자리는 고르지 말고 note 에 무엇이 필요한지 적는다.
- '제공된 자료에는 없음'처럼 자료 사정을 말하는 글은 칸에 쓰지 않는다(note 에 적는다).
- 마크다운 기호(**, #, `, - 목록 표시)는 쓰지 않는다. 줄을 나눌 곳은 \\n 으로.
- 같은 열 다른 칸의 모양을 그대로 따른다(글머리 기호 ∘·◦·-·○, 줄 나눔, 끝맺음 말투). 채울 곳이 확실하지 않으면 빼고 note 에 적는다.
- 선생님 요청이 표 모양 고치기를 말하면 ops 로 낸다.

{rules}
[답 모양] {{"items": [{{"id": 12, "kind": "blank", "text": "넣을 글"}}], "ops": [], "note": "확인할 점·더 필요한 자료(없으면 빈 글)"}}

[문서] {doc}{part}
[선생님 요청]
{question}

[내 정보]
{me}

[관련 자료] (선생님이 붙인 파일·쪽지 붙임·업무 폴더의 비슷한 문서에서 관계있는 줄. 다른 해 자료의 날짜·숫자는 그대로 옮기지 않는다)
{materials}
{sofar}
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
    text = re.sub(r"[ \t]*⏎[ \t]*", "\n", str(text or "").replace("\r", ""))   # 칸 지도의 줄 나눔 표시를 따라 쓴 답
    for line in cleantext.clean(text).split("\n"):
        if re.fullmatch(r"\s*```\w*\s*", line):
            continue
        line = _MD_LINE.sub("", line)
        line = _MD_BULLET.sub(r"\1• ", line)
        line = re.sub(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1", r"\2", line)
        line = re.sub(r"`([^`\n]+)`", r"\1", line)
        out.append(line.rstrip())
    return "\n".join(out).strip("\n")


def part_line(part):
    """긴 문서를 나눠 부를 때: 지금 몇째 부분인지 (n = [지금, 모두], title = 그 부분 제목)."""
    if not part:
        return ""
    now, total = part["n"]
    title = f" 「{part['title']}」" if part.get("title") else ""
    return (f"\n[지금 볼 부분] 긴 문서라 {total}부분으로 나눠 차례로 본다. 이번은 {now}번째{title}이다. 아래 칸 지도에 있는 #번호만 고르고, "
            "이 부분에 넣을 것이 없으면 items 를 빈 목록으로 낸다. '(이어서)' 표는 앞부분에 이어지는 같은 표이고 줄 번호도 그대로다.")


def after_line(after):
    """답이 길어 잘렸을 때 이어 묻기: 앞서 고른 곳 뒤부터."""
    return (f"\n[이어서] #{after} 까지는 이미 골랐다. 그 뒤 번호에서만 고르고, 고를 곳이 더 없으면 items 를 빈 목록으로 낸다. ops 는 비운다." if after else "")


def build_prompt(doc, question, answer, cells, part=None, after=0):
    return PROMPT.format(rules=TABLE_RULES.format(), doc=doc or "(이름 없음)", question=(question or "").strip()[:2000] or "(없음)",
                         part=part_line(part) + after_line(after), answer=(answer or "").strip()[:20000], cells=cells.strip()[:CELLS_MAX])


def my_subjects(db, today):
    """이번 학기에 [평가]에서 가르치는 과목 → '통합과학1(1학년), 물리학Ⅰ(2학년)'. 설정에는 과목 칸이 없음."""
    rows = evalterm.subjects_in(db, *evalplan.current_term(today))
    return ", ".join(s["name"] + (f"({s['grade']})" if s["grade"] else "") for s in rows)


def my_dept(db, name):
    """메신저 조직도에서 내 부서. 같은 이름이 둘이거나 여러 부서에 있으면 어느 쪽인지 몰라 비움."""
    rows = db.query("SELECT DISTINCT dept FROM cool_people WHERE name = ?", (name,)) if name else []
    return (rows[0]["dept"] or "").strip() if len(rows) == 1 else ""


def _try(fn, empty):
    """덤으로 주는 정보라 못 읽어도 문서 쓰기는 그대로."""
    try:
        return fn()
    except Exception:   # noqa: BLE001
        return empty


def my_info(config, today=None, db=None, about=""):
    """문서 쓰는 AI 에 주는 내 정보 (12-10 점검 담임 어·정할 것 바: 내 반·이름·날짜를 몰라 '(확인 필요)' 투성이였음).
    db 를 주면 과목·부서와 이 일(about)에 관계있는 채팅 기억도 (2026-12-28 업무 잇기 가2). 새 문서·기안문·빈칸 채우기만 씀."""
    d = today or date.today()
    year = schoolyear.of(d)
    rows = [f"오늘: {d.isoformat()}({ai.WEEKDAYS[d.weekday()]}) · {year}학년도"]
    for key, label in (("school_name", "학교"), ("teacher_name", "내 이름")):
        v = str(config.get(key) or "").strip()
        if v:
            rows.append(f"{label}: {v}")
    g, c = str(config.get("grade") or "").strip(), str(config.get("class_no") or "").strip()
    rows.append(f"담임: {g}학년 {c}반" if g and c else "담임 아님(학년·반 비움)")
    if db is not None:
        subjects, dept = _try(lambda: my_subjects(db, d), ""), _try(lambda: my_dept(db, str(config.get("teacher_name") or "").strip()), "")
        rows += [f"{label}: {v}" for label, v in (("과목", subjects), ("부서", dept)) if v]
        memos = _try(lambda: chatmem.related(db, about, studentdoc.known_names(db, config)), [])
        if memos:
            rows += ["전에 선생님이 알려 준 것(이 문서에 맞을 때만 쓴다):", *memos]
    return "\n".join(rows)


def build_fill_prompt(doc, question, doc_text, cells, me="", materials="", part=None, sofar="", after=0):
    sofar = f"\n[앞부분에서 이미 정한 것] (날짜·이름·숫자를 이것과 맞춘다)\n{sofar.strip()[:3000]}\n" if (sofar or "").strip() else ""
    return FILL_PROMPT.format(rules=TABLE_RULES.format(), doc=doc or "(이름 없음)",
                              question=(question or "").strip()[:4000] or "(없음 — 이 양식을 알맞게 채워 줘)",
                              part=part_line(part) + after_line(after), sofar=sofar, me=me or "(없음)", materials=(materials or "").strip() or "(없음)",
                              doc_text=(doc_text or "").strip()[:DOC_MAX] or "(칸 지도와 같음)", cells=cells.strip()[:CELLS_MAX])


def _salvage(raw):
    """끝이 잘린 JSON 에서 온전히 온 items 만 → {items, cut: True} 또는 None."""
    m = re.search(r'"items"\s*:\s*\[', raw)
    if not m:
        return None
    at, items, dec = m.end(), [], json.JSONDecoder()
    while True:
        gap = re.match(r"[\s,]*", raw[at:]).end()
        try:
            one, n = dec.raw_decode(raw[at + gap:])
        except ValueError:
            break
        items.append(one)
        at += gap + n
    return {"items": items, "cut": True} if items else None


def _load(text):
    raw = mathmark.fix_json(str(text or ""))
    m = re.search(r"\{[\s\S]*\}", raw)
    if not m:
        data = _salvage(raw)
        if data:
            return data
        raise DocPutError("AI 답에서 넣을 칸을 찾지 못했어요. 한 번 더 눌러 보세요.")
    try:
        data = json.loads(m.group(0))
    except ValueError:
        # 끝에 쓸데없는 글이 붙은 경우: 앞에서부터 가장 긴 JSON
        try:
            data, _ = json.JSONDecoder().raw_decode(raw[m.start():])
        except ValueError as e:
            data = _salvage(raw)   # 답이 길어 끝이 잘린 경우: 온전한 칸까지만
            if not data:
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
        txt = strip_md(mathmark.newlines(txt))
        long = len(txt) > MAX_TEXT
        txt = txt[:MAX_TEXT]
        kind = it.get("kind") if it.get("kind") in KINDS else ""   # 종류 없는 답도 그대로 받음
        if not txt.strip() and kind != "remove":   # 빈 글은 '지움'일 때만
            continue
        seen.add(cid)
        items.append({"id": cid, "text": txt, **({"kind": kind} if kind else {}), **({"trimmed": True} if long else {})})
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
            out["text"] = strip_md(mathmark.newlines(txt))[:MAX_TEXT]
        if op["op"] in ("add_rows", "add_cols") and "count" in out:
            if out["count"] < 1:   # 0개 넣기는 안 하는 것
                continue
            out["count"] = min(out["count"], MAX_ADD)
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


def plan(db, config, doc, question, answer, cells, ids, mode="answer", doc_text="", tables=(), files=None, attachments=(),
         item_id=None, part=None, sofar="", after=0):
    """데스크 AI 설정 하나로 '어느 칸에 무슨 글' → {items, ops, note, model, refs, cut}.
    mode="fill"(선생님 12-08 "문서가 있어도 전체 내용을 파악한 다음 빈칸을 적절히 채우는 것"): 앞선 답 없이 문서를 읽고 바꿀 곳 채우기.
    files=None 이면 참고 자료를 저절로 고르고 [] 이면 안 씀. refs 는 실제로 쓴 자료(화면이 보여 주고 뺄 수 있게)."""
    if not config["ai_enabled"]:
        raise DocPutError("AI 가 꺼져 있어요. ⚙ 설정 → AI 에서 'AI 쓰기'를 켜 주세요.")
    if not cells.strip() or (mode != "fill" and not (answer or "").strip()):
        raise DocPutError("넣을 답이나 문서 칸이 비어 있어요.")
    if not _LOCK.acquire(blocking=False):
        raise DocPutError("앞의 '문서에 넣기'를 아직 처리하는 중이에요. 끝나면 다시 눌러 주세요.")
    refs, left, info = [], [], {}
    try:
        if mode == "fill":
            refs, materials = _materials(db, config, doc, question, doc_text or cells, files, attachments, item_id, part, left, info)
            prompt = build_fill_prompt(doc, question, doc_text, cells, my_info(config, db=db, about=f"{doc or ''} {(question or '')[:600]}"), materials, part, sofar, after)
        else:
            prompt = build_prompt(doc, question, answer, cells, part, after)
        local = ai.work_provider(config) == "local"
        if local:
            ai.check_local(config["ai_base"])
        model = ai.pick_model(config)
        text = ai.ask(config["ai_base"], model, prompt,
                      timeout=300, system=SYSTEM, max_tokens=MAX_TOKENS // 2 if local else MAX_TOKENS, db=db)
    except ai.AIError as e:
        raise DocPutError(str(e)) from e
    finally:
        _LOCK.release()
    items, ops, note = parse_plan(text, {i for i in ids if i > after}, tables)
    if mode == "fill":   # 작년 자료에만 있는 숫자·이름이면 화면이 꺼 두고 알림
        oldvalues.mark(db, items, refs, info.get("want"), (question, doc_text or cells, my_info(config, db=db), *(a["text"] for a in attachments or ())))
    more = len(items) >= MAX_ITEMS or bool(_load(text).get("cut"))
    said = []
    for it in items:   # 칸에 남은 AI 말("제공된 자료에는 …")은 빼서 '확인할 점' 으로
        it["text"], gone = docmeta.strip_cell(it["text"])
        said += gone
    if said:
        note = " / ".join(x for x in (note, *dict.fromkeys(said)) if x)[:700]
    if not items and not ops and not note and not part and not after:
        note = "넣을 곳을 찾지 못했어요."
    cut = len(cells.strip()) > CELLS_MAX or more
    return {**({"more": True} if more else {}), "items": items, "ops": ops, "note": note, "model": ai.model_label(model), "refs": docmaterials.view(refs, info), "left": len(left), "cut": cut}


def _materials(db, config, doc, question, doc_text, files, attachments, item_id, part, left=None, info=None):
    """참고 자료 → (경로들, 글). 자료를 못 읽어도 채우기는 그대로."""
    task = " ".join(x for x in (re.sub(r"\.(?:hwpx?|docx)$", "", doc or "", flags=re.I), (part or {}).get("title") or "", (question or "")[:600]) if x)
    try:
        paths = docmaterials.known(db, files) if files is not None else docmaterials.pick(db, config, task, doc, doc_text, item_id, left=left)
        want = foldersearch.target_year(task, folderdoc.school_year())
        body = docmaterials.text(db, config, paths, task, attachments, info, want)
        if info is not None:
            info["want"] = want
        return paths, body
    except Exception:   # noqa: BLE001
        return [], ""
