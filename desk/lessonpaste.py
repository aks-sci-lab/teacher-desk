"""진도 계획 붙여 넣기 읽기 (수업 진도표 [차시 넣기]).

글 여러 줄이나 엑셀·한글 표에서 복사한 글(칸은 탭)을 [(단원, 차시 내용)] 으로 바꾼다.
칸마다 줄이 나뉘어 온 글은 lessoncells.py 가 먼저 수업마다 묶는다. 표는 줄마다 짐작하지 않고 **칸(세로줄)마다** 무엇인지 정한다: 머리줄이 있으면 머리 글로, 없으면 칸에 든 글 모양으로.
그래서 '1주'·'3월'·'3.2~3.6'·성취기준 번호 칸은 단원·차시가 되지 않는다(2026-12-25 점검 36).
넣기 전에 화면이 읽은 모습을 보여 주고, 짐작이 틀리면 선생님이 단원 칸·내용 칸을 고른다(cols).
"""

import re

from . import lessoncells
from .lessons import _need
from .tsvtext import one_line_cells

UNIT_PATTERNS = (
    (re.compile(r"^\[(.+)\]$"), 1),                                   # [1. 물질의 규칙성]
    (re.compile(r"^#+\s*(.+)$"), 1),                                   # # 1단원
    (re.compile(r"^((?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+)[.)]\s*.+)$"), 1),        # Ⅰ. 물질의 규칙성
    (re.compile(r"^(\d+\s*단원.*)$"), 1),                               # 1단원 물질
    (re.compile(r"^(?:대|중)단원\s*[:：]?\s*(.+)$"), 1),                 # 대단원: 물질
)

# 머리 글(빈칸·괄호 속은 빼고 견줌). 앞에 적은 것일수록 먼저 고름
UNIT_HEADS = tuple(re.compile(p) for p in (r"대단원명?", r"단원명?", r"중단원명?"))
BODY_HEADS = tuple(re.compile(p) for p in (
    r"(?:주요|세부)?(?:수업|학습|차시|지도|교육|교과)?내용(?:및.+)?|교수[·․]?학습내용", r"(?:수업|학습|차시|활동)?주제", r"소단원명?", r"중단원명?", r"단원명?",
    r"(?:수업|학습|교수[·․]?학습)?활동", r"(?:학습|수업)?목표", r"성취기준"))
OTHER_HEADS = re.compile(
    r"차시|번호|순|연번|주|주차|주간|시기|월|기간|날짜|비고|평가|교과서|쪽|교과서쪽|쪽수|페이지|시간|교시|요일|일자|일시|수업일|수업날짜|날짜[·,]?시간|"
    r"시수|누계|차시수|시간수|학사일정|행사|(?:수업|평가|학습|지도|교수[·․]?학습)방법|평가(?:계획|요소|시기|내용)|성취기준(?:코드|번호)|준비물|자료|학습자료|반|학기|"
    r"과목명?|교과목?명?|학년|문구|예시|담당(?:교사|자)?|교사|장소|범교과(?:학습)?(?:주제|요소)?")

# 단원·차시가 아닌 칸: 차시 번호·쪽·날짜·기간·주·월·교시·시각·요일
_DAY = r"(?:\s*\(?[월화수목금토일]\)?)?"
_DATE = rf"(?:\d{{1,4}}\s*[./-]\s*\d{{1,2}}(?:\s*[./-]\s*\d{{1,2}})?\.?|\d{{1,2}}\s*월\s*\d{{1,2}}\s*일?){_DAY}"
_TO = r"\s*[~∼～–—-]\s*"
NOT_TEXT_CELL = re.compile(
    r"\d+(?:\s*차시)?|\d+(?:\.\d+)?"
    rf"|{_DATE}(?:{_TO}(?:{_DATE}|\d{{1,2}}\s*일?{_DAY}))?"
    rf"|(?:\d{{1,2}}\s*월\s*)?(?:제\s*)?\d{{1,2}}(?:{_TO}\d{{1,2}})?\s*주(?:차|간)?(?:\s*\(.*\))?"
    rf"|\d{{1,2}}(?:{_TO}\d{{1,2}})?\s*월(?:\s*(?:초|중|말|중순|하순|상순))?"
    rf"|\d+(?:{_TO}\d+)?\s*(?:차시|교시|시간)"
    rf"|\d{{1,2}}\s*:\s*\d{{2}}(?:{_TO}\d{{1,2}}\s*:\s*\d{{2}})?"
    rf"|(?:\d+(?:{_TO}\d+)?\s*)?\(?\d+\s*(?:H|시간|차시)\)?"            # 1~4(4H)·4H
    rf"|(?:p{{1,2}}\.?|쪽)\s*\d+(?:{_TO}\d+)?|\d+(?:{_TO}\d+)?\s*(?:쪽|p)?"
    r"|\(?[월화수목금토일]\)?(?:요일)?", re.I)
_CODE = r"\[?\d{1,2}[가-힣]+[ⅠⅡⅢIV\d]*(?:\s*-\s*\d{2}){1,2}\]?"       # 성취기준 번호 [12물리01-01]·10통과1-02-03
CODE_CELL = re.compile(rf"{_CODE}(?:[\s,~·/]*{_CODE})*")
CODE_HEAD = re.compile(rf"\[\d{{1,2}}[가-힣]+[^\]]*-\d{{2}}\]")
SUM_ROW = re.compile(r"합\s*계|총\s*계|소\s*계|계|누\s*계")


def _head_key(cell):
    return re.sub(r"\s+", "", re.sub(r"\(.*?\)", "", cell))


def _rank(heads, key):
    return next((i for i, p in enumerate(heads) if p.fullmatch(key)), None)


def _is_head(cell):
    k = _head_key(cell)
    return bool(k) and (OTHER_HEADS.fullmatch(k) is not None or _rank(UNIT_HEADS, k) is not None or _rank(BODY_HEADS, k) is not None)


def _is_head_row(cells):
    """머리줄: 모두 머리 글이거나, 칸이 셋 이상이고 단원·내용 머리를 넣어 둘 이상이 머리 글(모르는 머리가 섞인 표)."""
    full = [c for c in cells if c]
    if len(full) < 2:
        return False
    n = sum(map(_is_head, full))
    main = any(_rank(UNIT_HEADS + BODY_HEADS[:3], _head_key(c)) is not None for c in full)
    return n == len(full) or (len(full) >= 3 and main and n >= 2)


def _unit_of(line):
    for pat, g in UNIT_PATTERNS:
        m = pat.match(line)
        if m:
            return m.group(g).strip()[:80]
    return None


def _guess(head, rows):
    """이 표의 (단원 칸, 내용 칸). 없으면 None."""
    width = max(map(len, rows + [head or []]), default=0)
    col = lambda i: [r[i] for r in rows if i < len(r) and r[i]]
    used = [i for i in range(width) if col(i)]
    keys = {i: _head_key(head[i]) for i in used if head and i < len(head)}
    best = lambda heads, skip=(): min(((r, i) for i in used if i not in skip and (r := _rank(heads, keys.get(i, ""))) is not None), default=(0, None))[1]
    unit = best(UNIT_HEADS)
    body = best(BODY_HEADS, (unit,))
    mostly = lambda i, pat: sum(1 for v in col(i) if pat(v)) * 10 >= len(col(i)) * 6
    # 머리 글로 못 정한 칸은 든 글로: 번호·날짜·주·성취기준 번호 칸은 빼고, 성취기준 문장은 다른 칸이 없을 때만
    free = [i for i in used if i not in (unit, body) and not (keys.get(i) and OTHER_HEADS.fullmatch(keys[i]))
            and not mostly(i, NOT_TEXT_CELL.fullmatch) and not mostly(i, CODE_CELL.fullmatch)]
    free = [i for i in free if not mostly(i, CODE_HEAD.match)] or free
    if body is None and unit is None and len(free) > 1:
        unit = free.pop(0)
    if body is None and free:
        body = free[0]
    if body is None and unit is not None:   # 단원 칸 하나뿐인 표
        unit, body = None, unit
    return unit, body


def _tables(lines):
    """줄들 → 표 묶음마다 {head, rows}. 새 머리줄이 나오면 새 표. 두 줄로 된 머리(대단원·소단원)는 하나로 겹침."""
    out, cur, headed = [], None, False
    for kind, v in lines:
        if kind != "row":
            continue
        if _is_head_row(v):
            if headed and not cur["rows"]:
                old = cur["head"]
                cur["head"] = [b if b and _is_head(b) else a or b for a, b in
                               ((old[i] if i < len(old) else "", v[i] if i < len(v) else "") for i in range(max(len(old), len(v))))]
            elif cur and cur["head"] == v:   # 쪽마다 되풀이된 같은 머리줄
                pass
            else:
                if cur and cur["head"] is None and all(sum(map(bool, r)) == 1 for r in cur["rows"]):
                    cur["rows"].clear()      # 머리줄 위의 '2026학년도 진도 계획' 같은 제목 줄
                cur = {"head": v, "rows": []}
                out.append(cur)
            headed = True
            continue
        headed = False
        if cur is None:
            cur = {"head": None, "rows": []}
            out.append(cur)
        cur["rows"].append(v)
    return [t for t in out if t["rows"]]


def read(text, cols=None):
    """붙여 넣은 글 → {rows: [(단원, 내용)], cols: 고를 칸 [{i, name}], unit, body: 쓴 칸 번호}.
    cols={'unit': 칸 번호|None, 'body': 칸 번호}: 선생님이 고른 칸(표가 하나일 때만). cols 목록이 비면 고를 것이 없는 글."""
    _need(isinstance(text, str) and len(text) <= 20000, "붙여 넣은 글이 너무 깁니다")
    lines = []
    for raw in one_line_cells(text).split("\n"):
        if "\t" in raw and raw.strip():
            lines.append(("row", [c.strip() for c in raw.split("\t")]))
        elif raw.strip():
            lines.append(("line", raw.strip()))
    if len(lines) > 3 and all(k == "line" for k, _ in lines):
        plain = [v for _, v in lines]
        got = lessoncells.group(plain, _is_head, lambda c: _rank(UNIT_HEADS, _head_key(c)) is not None, _unit_of)
        if got:
            rows, unit = [], ""
            for u, body in got:
                unit = u[:80] or unit
                rows.append((unit, body[:200]))
            return {"rows": rows, "cols": [], "unit": None, "body": None}
        lines = [("line", v) for v in lessoncells.drop_marks(plain)]
    tables = _tables(lines)
    owner = {id(r): t for t in tables for r in t["rows"]}
    for t in tables:
        t["unit"], t["body"] = _guess(t["head"], t["rows"])
    one = tables[0] if len(tables) == 1 else None
    choices = []
    if one:
        for i in range(max(map(len, one["rows"]))):
            first = next((r[i] for r in one["rows"] if i < len(r) and r[i]), "")
            name = (one["head"][i] if one["head"] and i < len(one["head"]) else "") or first
            if first:
                choices.append({"i": i, "name": name[:30]})
        have = {c["i"] for c in choices}
        if isinstance(cols, dict) and cols.get("body") in have:
            one["body"] = cols["body"]
            one["unit"] = cols.get("unit") if cols.get("unit") in have and cols.get("unit") != cols["body"] else None

    unit, fresh, out = "", False, []      # fresh: 단원만 적힌 줄이 나왔는데 아직 그 단원의 차시가 없음

    def flush():
        if fresh:
            out.append((unit, ""))

    for kind, v in lines:
        if kind == "row":
            t = owner.get(id(v))
            if not t or t["body"] is None or SUM_ROW.fullmatch(next(c for c in v if c)):
                continue
            at = lambda i: v[i] if i is not None and i < len(v) else ""
            u, body = at(t["unit"]), at(t["body"])
            if u and u != unit:
                flush()
                unit, fresh = u[:80], not body
            if not body:
                continue
            if t["unit"] is not None:
                out.append((unit, body[:200]))
                fresh = False
                continue
            v = body                      # 쓸 칸이 하나뿐인 표는 여러 줄 글과 같게
        u = _unit_of(v)
        if u:
            flush()
            unit, fresh = u, False
            continue
        v = re.sub(r"^(?:[-·•*]\s*|\d+\s*(?:차시|[.)])\s*[:：.]?\s*)", "", v).strip()
        if v:
            out.append((unit, v[:200]))
            fresh = False
    flush()
    return {"rows": out, "cols": choices if len(choices) > 1 else [], "unit": one and one["unit"], "body": one and one["body"]}


def parse_lines(text, cols=None):
    """여러 줄 글 → [(단원, 차시 내용)].
    - '# 단원' · '[단원]' · 'Ⅰ. 단원' · '1단원 …' 줄은 단원 머리(다음 줄들의 단원), 앞의 '1.'·'3차시'·'- ' 같은 번호는 뺌
    - 표는 read() 가 고른 단원 칸·내용 칸만"""
    return read(text, cols)["rows"]
