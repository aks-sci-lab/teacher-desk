"""엑셀 편집기 X6 — 줄·열을 넣거나 지울 때 주소 밀기 (수식·병합·조건부 서식 범위 등).

엑셀과 같은 규칙:
- 넣기(n>0): at 번째(0부터) 줄·열과 그 뒤 주소가 n 만큼 밀림. 범위 안쪽에 넣으면 범위가 늘어남.
- 지우기(n<0): at 부터 -n 개가 사라짐. 그 뒤 주소는 당겨지고, 범위는 줄고, 칸이나 범위 전체가 사라지면 #REF!.
- $ 는 상관없이 밀림(줄·열이 실제로 움직이므로). 따옴표 안 글은 그대로.
화면 쪽 같은 규칙은 web/js/views/xlsxrefshift.js — 두 곳이 tests/xlsx_shift_cases.json 같은 시험 표를 씀.
"""

import re

MAX_ROW = 1048575   # 0부터
MAX_COL = 16383

_STR_RX = re.compile(r'("(?:[^"]|"")*")')
_SHEET = r"(?:'(?:[^']|'')+'|[A-Za-z_\u0080-￿][\w.\u0080-￿]*)"
_CELL = r"\$?[A-Z]{1,3}\$?\d+"
_REF_RX = re.compile(
    rf"(?<![\w.$'])(?:({_SHEET})!)?"
    rf"((?:{_CELL})(?::(?:{_CELL}))?|\$?[A-Z]{{1,3}}:\$?[A-Z]{{1,3}}|\$?\d+:\$?\d+)(?![\w(!])")
_3D_RX = re.compile(rf"{_SHEET}:{_SHEET}!")
_CELL_RX = re.compile(r"(\$?)([A-Z]{1,3})(\$?)(\d+)$")


def col_num(letters):
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


def col_letter(idx):
    s, n = "", idx + 1
    while n:
        n, rem = divmod(n - 1, 26)
        s = chr(65 + rem) + s
    return s


def sheet_key(name):
    """'따옴표 시트' 이름 → 비교용 (따옴표 벗기고 대소문자 무시)."""
    s = name or ""
    if s.startswith("'") and s.endswith("'"):
        s = s[1:-1].replace("''", "'")
    return s.casefold()


def has_3d(text):
    """Sheet1:Sheet3!A1 같은 여러 시트 주소가 있는지 (이런 수식이 걸치면 줄 넣기를 막음)."""
    parts = _STR_RX.split(text or "")
    return any(_3D_RX.search(p) for i, p in enumerate(parts) if not i % 2)


def move(i, at, n, limit):
    """한 줄(열) 번호의 새 자리, 사라지면 None."""
    if n > 0:
        j = i + n if i >= at else i
        return j if j <= limit else None
    k = -n
    if i < at:
        return i
    if i >= at + k:
        return i - k
    return None


def move_span(a, b, at, n, limit):
    """범위 a..b 의 새 자리 (a2, b2), 다 사라지면 None. 안쪽에 넣으면 늘고, 일부 지우면 줆."""
    if n > 0:
        if a + n > limit and a >= at:
            return None
        return (a + n if a >= at else a, min(b + n if b >= at else b, limit))
    k = -n
    na = a if a < at else (a - k if a >= at + k else at)
    nb = b if b < at else (b - k if b >= at + k else at - 1)
    return None if nb < na else (na, nb)


def _cell(ref):
    m = _CELL_RX.match(ref)
    d1, col, d2, row = m.groups()
    return d1, col_num(col), d2, int(row) - 1


def shift_ref(ref, axis, at, n):
    """주소 하나('$A$1', 'A1:B3', 'A:C', '2:5') → 새 주소 또는 '#REF!'. axis 는 'row' 또는 'col'."""
    row = axis == "row"
    limit = MAX_ROW if row else MAX_COL
    if ":" in ref and _CELL_RX.match(ref.split(":")[0]) and _CELL_RX.match(ref.split(":")[1]):
        (a1, c1, a2, r1), (b1, c2, b2, r2) = (_cell(x) for x in ref.split(":"))
        if row:
            sp = move_span(r1, r2, at, n, limit)
            if sp is None:
                return "#REF!"
            r1, r2 = sp
        else:
            sp = move_span(c1, c2, at, n, limit)
            if sp is None:
                return "#REF!"
            c1, c2 = sp
        return f"{a1}{col_letter(c1)}{a2}{r1 + 1}:{b1}{col_letter(c2)}{b2}{r2 + 1}"
    if ":" in ref:
        a, b = ref.split(":")
        is_rows = a.lstrip("$").isdigit()
        if is_rows != row:
            return ref   # 열 전체(A:C)는 줄 넣기와, 줄 전체(2:5)는 열 넣기와 상관없음
        da, db = a.startswith("$"), b.startswith("$")
        x, y = a.lstrip("$"), b.lstrip("$")
        i, j = (int(x) - 1, int(y) - 1) if row else (col_num(x), col_num(y))
        sp = move_span(i, j, at, n, limit)
        if sp is None:
            return "#REF!"
        fmt = (lambda v: str(v + 1)) if row else col_letter
        return f"{'$' if da else ''}{fmt(sp[0])}:{'$' if db else ''}{fmt(sp[1])}"
    d1, c, d2, r = _cell(ref)
    if row:
        r = move(r, at, n, limit)
    else:
        c = move(c, at, n, limit)
    if r is None or c is None:
        return "#REF!"
    return f"{d1}{col_letter(c)}{d2}{r + 1}"


def shift_formula(text, sheet, home, axis, at, n):
    """수식 글(= 없이)에서 sheet 시트를 가리키는 주소만 밂. home: 이 수식이 그 시트 안에 있음(시트 이름 없는 주소도 밂)."""
    key = sheet_key(sheet)

    def one(m):
        pre, ref = m.group(1), m.group(2)
        if (sheet_key(pre) != key) if pre else not home:
            return m.group(0)
        out = shift_ref(ref, axis, at, n)
        return f"{pre}!{out}" if pre else out

    parts = _STR_RX.split(text or "")
    return "".join(p if i % 2 else _REF_RX.sub(one, p) for i, p in enumerate(parts))


def shift_sqref(sqref, axis, at, n):
    """칸 범위 목록('A1:B2 D5') → 밀린 목록. 사라진 범위는 뺌(모두 사라지면 '')."""
    out = []
    for part in (sqref or "").split():
        ref = part if ":" in part else f"{part}:{part}"
        new = shift_ref(ref, axis, at, n)
        if new == "#REF!":
            continue
        a, b = new.split(":")
        out.append(a if a == b else new)
    return " ".join(out)
