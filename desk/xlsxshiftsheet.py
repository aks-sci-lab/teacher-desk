"""엑셀 편집기 X6 — 한 시트 XML 안에서 줄·열 넣기/지우기 (문자열로 바뀐 곳만, 표준 라이브러리만).

밀 것: 줄·칸 주소, 수식, 병합, 조건부 서식·유효성 범위와 그 수식, 하이퍼링크, 자동 필터, dimension,
틀 고정·선택 칸, 페이지 나누기, 열 너비 묶음(<col>). 새 줄·열은 위 줄(왼쪽 열) 서식·높이를 따름(엑셀처럼).
막을 것은 desk/xlsxshift.py 가 먼저 살핌.
"""

import re
from xml.sax.saxutils import unescape

from .cleantext import escape
from .xlsx import XlsxError, col_index
from .xlsxrefshift import MAX_COL, MAX_ROW, col_letter, move, move_span, shift_formula, shift_sqref

_UNESC = {"&quot;": '"', "&apos;": "'"}
_CELL = re.compile(r"[A-Z]{1,3}\d+$")


def _attr_rx(name):
    return re.compile(rf"""(\s{name}\s*=\s*)(["'])(.*?)\2""")


def _get(tag, name):
    m = _attr_rx(name).search(tag)
    return m.group(3) if m else None


def _set(tag, name, value):
    """여는 태그의 속성 하나를 바꾸거나(없으면 더함), value 가 None 이면 뺌."""
    rx = _attr_rx(name)
    if value is None:
        return rx.sub("", tag)
    if rx.search(tag):
        return rx.sub(lambda m: f'{m.group(1)}"{value}"', tag, count=1)
    end = "/>" if tag.endswith("/>") else ">"
    return f'{tag[:-len(end)].rstrip()} {name}="{value}"{end}'


def map_formulas(xml, p, fn):
    """<f>·<formula>·<formula1>·<formula2> 안 수식 글을 fn(글) 로 바꿈 (XML 이스케이프 지킴)."""
    ep = re.escape(p)

    def one(m):
        text = unescape(m.group(3), _UNESC)
        new = fn(text)
        return m.group(0) if new == text else f"{m.group(1)}{escape(new)}</{p}{m.group(2)}>"

    return re.sub(rf"(<{ep}(f|formula|formula1|formula2)\b[^>]*>)(.*?)</{ep}\2>", one, xml, flags=re.S)


def _move_cell_ref(ref, axis, at, n):
    r, c = col_index(ref)
    if axis == "row":
        r = move(r, at, n, MAX_ROW)
    else:
        c = move(c, at, n, MAX_COL)
    return None if r is None or c is None else f"{col_letter(c)}{r + 1}"


# ── 줄·칸 ───────────────────────────────────────────────────────────────

def _cells(inner, p):
    ep = re.escape(p)
    out = []
    for m in re.finditer(rf"<{ep}c\b([^>]*?)(?:/>|>(.*?)</{ep}c>)", inner, re.S):
        ref = _get(m.group(0)[:m.group(0).index(">") + 1], "r")
        if not ref:
            raise XlsxError("칸 주소가 빠진 시트라 줄·열을 넣을 수 없어요 (엑셀에서 해 주세요)")
        out.append([ref, m.group(0)])
    return out


def _restyle_blank(cell_xml, p, ref):
    """칸 XML 에서 서식(s)만 남긴 빈 칸 (새 줄·열이 이웃 서식을 따를 때). 서식이 없으면 None."""
    s = _get(cell_xml[:cell_xml.index(">") + 1], "s")
    return f'<{p}c r="{ref}" s="{s}"/>' if s and s != "0" else None


def _shift_sheet_data(xml, p, axis, at, n):
    ep = re.escape(p)
    sd = re.search(rf"(<{ep}sheetData\b[^>]*>)(.*?)(</{ep}sheetData>)", xml, re.S)
    if not sd:
        return xml   # 빈 <sheetData/> — 밀 것 없음
    rows = []   # (새 줄 0부터, 여는 태그, 칸 목록)
    src_above = None
    for m in re.finditer(rf"(<{ep}row\b[^>]*?)(/>|>(.*?)</{ep}row>)", sd.group(2), re.S):
        open_tag = m.group(1) + (">" if m.group(2) != "/>" else "/>")
        if not (_get(open_tag, "r") or "").isdigit():
            raise XlsxError("줄 번호가 빠진 시트라 줄·열을 넣을 수 없어요 (엑셀에서 해 주세요)")
        r = int(_get(open_tag, "r")) - 1
        cells = _cells(m.group(3) or "", p)
        if axis == "row" and n > 0 and r == at - 1:
            src_above = (open_tag, cells)
        if axis == "row":
            nr = move(r, at, n, MAX_ROW)
            if nr is None:
                continue
        else:
            nr = r
            cells = _shift_cells_in_row(cells, p, r, at, n)
        rows.append([nr, _set(_set(open_tag, "r", str(nr + 1)), "spans", None), cells])
    if axis == "row":
        for row in rows:
            moved = []
            for ref, x in row[2]:
                nref = _move_cell_ref(ref, "row", at, n)
                moved.append([nref, _re_ref(x, p, nref)])
            row[2] = moved
        if n > 0 and src_above:   # 새 줄은 위 줄 서식·높이를 따름 (숨김은 안 따름)
            o, cells = src_above
            for k in range(n):
                nr = at + k
                tag = _set(_set(f'<{p}row r="{nr + 1}">', "s", _get(o, "s") if _get(o, "customFormat") else None),
                           "customFormat", _get(o, "customFormat"))
                if _get(o, "customHeight"):
                    tag = _set(_set(tag, "ht", _get(o, "ht")), "customHeight", _get(o, "customHeight"))
                blanks = []
                for ref, x in cells:
                    c = col_index(ref)[1]
                    b = _restyle_blank(x, p, f"{col_letter(c)}{nr + 1}")
                    if b:
                        blanks.append([f"{col_letter(c)}{nr + 1}", b])
                rows.append([nr, tag, blanks])
    rows.sort(key=lambda x: x[0])
    body = []
    for nr, tag, cells in rows:
        cells.sort(key=lambda x: col_index(x[0])[1])
        inner = "".join(x for _, x in cells)
        tag = tag[:-2] + ">" if tag.endswith("/>") else tag
        body.append(f"{tag}{inner}</{p}row>" if inner else tag[:-1] + "/>")
    return xml[:sd.start(2)] + "".join(body) + xml[sd.end(2):]


def _re_ref(cell_xml, p, new_ref):
    i = cell_xml.index(">") + 1
    return _set(cell_xml[:i], "r", new_ref) + cell_xml[i:]


def _shift_cells_in_row(cells, p, r, at, n):
    out, left = [], None
    for ref, x in cells:
        c = col_index(ref)[1]
        if n > 0 and c == at - 1:
            left = x
        nc = move(c, at, n, MAX_COL)
        if nc is None:
            continue
        nref = f"{col_letter(nc)}{r + 1}"
        out.append([nref, _re_ref(x, p, nref)])
    if n > 0 and left:   # 새 열은 왼쪽 열 서식을 따름
        for k in range(n):
            nref = f"{col_letter(at + k)}{r + 1}"
            b = _restyle_blank(left, p, nref)
            if b:
                out.append([nref, b])
    return out


# ── 열 너비 묶음 ────────────────────────────────────────────────────────

def _shift_cols(xml, p, at, n):
    ep = re.escape(p)
    m = re.search(rf"<{ep}cols\b[^>]*>(.*?)</{ep}cols>", xml, re.S)
    if not m:
        return xml
    segs = []
    for cm in re.finditer(rf"<{ep}col\b[^>]*?/?>", m.group(1)):
        tag = cm.group(0)
        lo, hi = int(_get(tag, "min")) - 1, int(_get(tag, "max")) - 1
        segs.append([lo, hi, tag])
    out = []
    for lo, hi, tag in segs:
        sp = move_span(lo, hi, at, n, MAX_COL)
        if sp is None:
            continue
        out.append([sp[0], sp[1], tag])
    if n > 0:   # 왼쪽 열이 묶음 끝이면 새 열도 그 너비·서식으로
        left = next((t for lo, hi, t in segs if lo <= at - 1 <= hi and not lo <= at <= hi), None)
        if left:
            out.append([at, at + n - 1, _set(left, "hidden", None)])
    out.sort(key=lambda s: s[0])
    body = "".join(_set(_set(t, "min", str(lo + 1)), "max", str(hi + 1)) for lo, hi, t in out)
    new = f"<{p}cols>{body}</{p}cols>" if out else ""
    return xml[:m.start()] + new + xml[m.end():]


# ── 범위 속성들 ─────────────────────────────────────────────────────────

def _shift_ref_attr(xml, p, tag, attr, axis, at, n, drop_empty, container=None):
    """<tag attr="범위 목록"> 들을 밈. 다 사라진 요소는 지움(drop_empty). container 가 비면 그것도 지우고 count 맞춤."""
    ep = re.escape(p)
    rx = re.compile(rf"<{ep}{tag}\b[^>]*?(?:/>|>.*?</{ep}{tag}>)", re.S)

    def one(m):
        el = m.group(0)
        head = el[:el.index(">") + 1]
        val = _get(head, attr)
        if val is None:
            return el
        new = shift_sqref(val, axis, at, n)
        if not new:
            return "" if drop_empty else el
        return _set(head, attr, new) + el[len(head):]

    xml = rx.sub(one, xml)
    if container:
        cm = re.search(rf"<{ep}{container}\b[^>]*>(.*?)</{ep}{container}>", xml, re.S)
        if cm:
            k = len(rx.findall(cm.group(1)))
            if not k:
                xml = xml[:cm.start()] + xml[cm.end():]
            elif _get(cm.group(0)[:cm.group(0).index(">") + 1], "count") is not None:
                head = cm.group(0)[:cm.group(0).index(">") + 1]
                xml = xml[:cm.start()] + _set(head, "count", str(k)) + xml[cm.start() + len(head):]
    return xml


def _shift_merges(xml, p, axis, at, n):
    xml = _shift_ref_attr(xml, p, "mergeCell", "ref", axis, at, n, True)
    ep = re.escape(p)
    # 한 칸이 된 병합은 풂
    xml = re.sub(rf'<{ep}mergeCell\b[^>]*?\bref="([A-Z]+\d+)"[^>]*/>', "", xml)
    cm = re.search(rf"<{ep}mergeCells\b[^>]*>(.*?)</{ep}mergeCells>", xml, re.S)
    if cm:
        k = len(re.findall(rf"<{ep}mergeCell\b", cm.group(1)))
        head = cm.group(0)[:cm.group(0).index(">") + 1]
        xml = (xml[:cm.start()] + xml[cm.end():]) if not k else xml[:cm.start()] + _set(head, "count", str(k)) + xml[cm.start() + len(head):]
    return xml


def _shift_views(xml, p, axis, at, n):
    ep = re.escape(p)
    split = "ySplit" if axis == "row" else "xSplit"

    def pane(m):
        tag = m.group(0)
        s = _get(tag, split)
        tl = _get(tag, "topLeftCell")
        if s and float(s) >= 1 and (_get(tag, "state") or "").startswith("frozen"):
            k = int(float(s))
            sp = move_span(0, k - 1, at, n, MAX_ROW if axis == "row" else MAX_COL)
            nk = sp[1] + 1 if sp else 0
            tag = _set(tag, split, str(nk) if nk else None)
            if tl and _CELL.match(tl):   # 스크롤 자리는 그대로(틀 아래 첫 줄과 떨어진 만큼 유지) — 엑셀도 넣은 줄이 보임
                r, c = col_index(tl)
                if axis == "row":
                    r = nk + max(0, r - k)
                else:
                    c = nk + max(0, c - k)
                tag = _set(tag, "topLeftCell", f"{col_letter(c)}{r + 1}")
        return tag   # 틀 고정이 아니면 스크롤 자리(topLeftCell)는 엑셀처럼 그대로

    xml = re.sub(rf"<{ep}pane\b[^>]*/>", pane, xml)

    def sel(m):
        tag = m.group(0)
        ac = _get(tag, "activeCell")
        if ac:
            tag = _set(tag, "activeCell", _move_cell_ref(ac, axis, at, n) or "A1")
        sq = _get(tag, "sqref")
        if sq:
            tag = _set(tag, "sqref", shift_sqref(sq, axis, at, n) or _get(tag, "activeCell") or "A1")
        return tag

    return re.sub(rf"<{ep}selection\b[^>]*/>", sel, xml)


def _shift_breaks(xml, p, axis, at, n):
    ep = re.escape(p)
    tag = "rowBreaks" if axis == "row" else "colBreaks"
    m = re.search(rf"<{ep}{tag}\b[^>]*>(.*?)</{ep}{tag}>", xml, re.S)
    if not m:
        return xml
    brks = []
    for b in re.finditer(rf"<{ep}brk\b[^>]*/>", m.group(1)):
        i = int(_get(b.group(0), "id") or 0)
        j = move(i, at, n, MAX_ROW if axis == "row" else MAX_COL)
        if j is not None:
            brks.append(_set(b.group(0), "id", str(j)))
    head = m.group(0)[:m.group(0).index(">") + 1]
    if not brks:
        return xml[:m.start()] + xml[m.end():]
    head = _set(_set(head, "count", str(len(brks))), "manualBreakCount", str(len(brks)) if _get(head, "manualBreakCount") else None)
    return xml[:m.start()] + head + "".join(brks) + f"</{p}{tag}>" + xml[m.end():]


def shift_sheet(xml, p, sheet_name, axis, at, n):
    """줄·열 넣기/지우기를 이 시트 XML 에 적용 (공유 수식은 먼저 풀어 둬야 함)."""
    xml = map_formulas(xml, p, lambda t: shift_formula(t, sheet_name, True, axis, at, n))
    xml = _shift_sheet_data(xml, p, axis, at, n)
    if axis == "col":
        xml = _shift_cols(xml, p, at, n)
    xml = _shift_merges(xml, p, axis, at, n)
    for tag, attr, drop, box in (("conditionalFormatting", "sqref", True, None), ("dataValidation", "sqref", True, "dataValidations"),
                                 ("hyperlink", "ref", True, "hyperlinks"), ("protectedRange", "sqref", True, "protectedRanges"),
                                 ("ignoredError", "sqref", True, "ignoredErrors"), ("autoFilter", "ref", True, None),
                                 ("dimension", "ref", False, None)):
        xml = _shift_ref_attr(xml, p, tag, attr, axis, at, n, drop, box)
    xml = _shift_views(xml, p, axis, at, n)
    return _shift_breaks(xml, p, axis, at, n)
