"""엑셀 수식 다루기 — 공유 수식 풀기(X5, 12-11 검토 '공유 수식').

엑셀에서 끌어 채운 수식은 대부분 '공유 수식'이라 맨 위 칸(마스터)에만 수식 글이 있고
나머지 칸은 <f t="shared" si="0"/> 만 있습니다. 이런 칸을 고치려면
그 묶음(si)의 칸을 모두 낱개 수식(<f>글</f>)으로 풀어 써야 다른 칸이 깨지지 않습니다.
styles.xml 은 건드리지 않습니다(서식은 desk/xlsxstyle.py).
"""

import re
from xml.sax.saxutils import unescape

from .cleantext import escape
from .xlsx import NS, col_index

_STR_RX = re.compile(r'("(?:[^"]|"")*")')
_REF_RX = re.compile(r"(?<![A-Za-z0-9_.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])")
_UNESC = {"&quot;": '"', "&apos;": "'"}


def _col_letter(idx):
    s, n = "", idx + 1
    while n:
        n, rem = divmod(n - 1, 26)
        s = chr(65 + rem) + s
    return s


def _col_num(letters):
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


def shift_formula(text, dr, dc):
    """수식 글(= 없이)의 상대 주소를 (dr, dc) 만큼 옮김. $ 붙은 쪽·따옴표 안 글은 그대로 (화면 xlsxref.shiftFormula 와 같은 규칙)."""
    if not dr and not dc:
        return text

    def one(m):
        d1, col, d2, row = m.groups()
        c = _col_num(col) + (0 if d1 else dc)
        r = int(row) - 1 + (0 if d2 else dr)
        if c < 0 or r < 0 or c > 16383:
            return "#REF!"
        return f"{d1}{_col_letter(c)}{d2}{r + 1}"

    parts = _STR_RX.split(text)
    return "".join(p if i % 2 else _REF_RX.sub(one, p) for i, p in enumerate(parts))


def _attrs(tag):
    return dict(re.findall(r"""(\w+)\s*=\s*["']([^"']*)["']""", tag))


def shared_masters(cells):
    """[(r, c, f_attrs, f_text)] 에서 {si: (r, c, 글)} — 글이 있는 마스터 칸만."""
    out = {}
    for r, c, fa, ft in cells:
        if (fa.get("t") or "").lower() == "shared" and fa.get("si") is not None and ft:
            out.setdefault(fa["si"], (r, c, ft))
    return out


def child_formula(masters, si, r, c):
    """공유 수식 따라가는 칸의 수식 글 (마스터가 없으면 None)."""
    m = masters.get(si)
    if not m:
        return None
    return shift_formula(m[2], r - m[0], c - m[1])


def unshare(sheet_xml, prefix, targets):
    """targets({(r0, c0)}) 칸이 든 공유 수식 묶음을 모두 낱개 수식으로 풀어 쓴 시트 XML.
    값(<v>)·서식(s)은 그대로 두고 <f …> 만 바꿈. 묶음에 안 걸리면 원문 그대로."""
    p = re.escape(prefix)
    cell_rx = re.compile(rf"<{p}c\b([^>]*?)(?:/>|>(.*?)</{p}c>)", re.S)
    f_rx = re.compile(rf"<{p}f\b([^>]*?)(?:/>|>(.*?)</{p}f>)", re.S)
    found = []   # (r, c, f_attrs, f_text, f_span_start, f_span_end) — 위치는 sheet_xml 기준
    for m in cell_rx.finditer(sheet_xml):
        inner = m.group(2)
        if not inner or "shared" not in inner:
            continue
        rm = re.search(r"""\br\s*=\s*["']([A-Z]+\d+)["']""", m.group(1))
        fm = f_rx.search(inner)
        if not rm or not fm:
            continue
        fa = _attrs(fm.group(1))
        if (fa.get("t") or "").lower() != "shared":
            continue
        r, c = col_index(rm.group(1))
        base = m.start(2)
        found.append((r, c, fa, unescape(fm.group(2) or "", _UNESC).strip(), base + fm.start(), base + fm.end()))
    if not found:
        return sheet_xml
    hit = {fa.get("si") for r, c, fa, *_ in found if (r, c) in targets}
    if not hit:
        return sheet_xml
    masters = shared_masters([(r, c, fa, ft) for r, c, fa, ft, *_ in found])
    out, pos = [], 0
    for r, c, fa, ft, s, e in found:
        si = fa.get("si")
        if si not in hit:
            continue
        text = ft or child_formula(masters, si, r, c)
        if text is None:
            continue   # 마스터를 못 찾음 — 그대로 둠 (아래 잠금 검사가 막음)
        out.append(sheet_xml[pos:s])
        out.append(f"<{prefix}f>{escape(text)}</{prefix}f>")
        pos = e
    out.append(sheet_xml[pos:])
    return "".join(out)


def defined_names(wb, sheet_idx):
    """그 시트에서 쓸 수 있는 이름 정의 {소문자 이름: 수식 글}. 시트 것이 통합 문서 것보다 먼저. 인쇄 영역 같은 엑셀 것은 뺌."""
    book, own = {}, {}
    for d in wb.findall("m:definedNames/m:definedName", NS):
        name, text, where = (d.get("name") or "").lower(), (d.text or "").strip(), d.get("localSheetId")
        if not name or not text or name.startswith("_xl") or d.get("function") in ("1", "true"):
            continue
        if where is None:
            book[name] = text
        elif where == str(sheet_idx):
            own[name] = text
    return {**book, **own}


def needs_recalc(wb):
    """'열 때 모두 다시 계산' 표시가 있으면 파일에 적힌 수식 값이 옛 값일 수 있음(앱이 저장한 뒤 엑셀로 아직 안 연 파일)."""
    cp = wb.find("m:calcPr", NS)
    return cp is not None and cp.get("fullCalcOnLoad") in ("1", "true")
