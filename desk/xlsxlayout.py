"""엑셀 편집기 X3 — 열 너비·숨김, 줄 높이·숨김, 틀 고정, 병합을 시트 XML 에 끼워 넣기 (표준 라이브러리만).

xlsxpatch 처럼 ElementTree 로 다시 쓰지 않고 문자열로 바뀐 곳만 바꿉니다.
새로 넣는 태그는 엑셀 스키마(CT_Worksheet) 차례를 지켜야 '복구' 창이 안 뜹니다(12-11 검토 8).
"""

import re

from .xlsx import NS, XlsxError, col_index
from .xlsxformula import _col_letter as col_letter

# CT_Worksheet 자식 차례
_ORDER = (
    "sheetPr", "dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "sheetCalcPr",
    "sheetProtection", "protectedRanges", "scenarios", "autoFilter", "sortState", "dataConsolidate",
    "customSheetViews", "mergeCells", "phoneticPr", "conditionalFormatting", "dataValidations",
    "hyperlinks", "printOptions", "pageMargins", "pageSetup", "headerFooter", "rowBreaks", "colBreaks",
    "customProperties", "cellWatches", "ignoredErrors", "smartTags", "drawing", "legacyDrawing",
    "legacyDrawingHF", "drawingHF", "picture", "oleObjects", "controls", "webPublishItems", "tableParts", "extLst",
)
_DEFAULT_COL_W = 9.140625   # 엑셀 기본 열 너비(8.43 글자)가 파일에 적히는 값
_MAX_COL_W = 255
_MAX_ROW_HT = 409


def read_freeze(root):
    """첫 sheetView 의 틀 고정 [줄 수, 열 수] (없으면 [0, 0])."""
    sv = root.find("m:sheetViews/m:sheetView", NS)
    pane = sv.find("m:pane", NS) if sv is not None else None
    if pane is None or (pane.get("state") or "") not in ("frozen", "frozenSplit"):
        return [0, 0]
    try:
        return [int(float(pane.get("ySplit") or 0)), int(float(pane.get("xSplit") or 0))]
    except ValueError:
        return [0, 0]


def _insert(xml, p, tag, new):
    """tag 를 스키마 차례 자리(뒤에 와야 할 태그 가운데 처음 나오는 것 앞)에 넣음."""
    after = _ORDER[_ORDER.index(tag) + 1:]
    m = re.search(rf"<{re.escape(p)}(?:{'|'.join(after)})\b|</{re.escape(p)}worksheet>", xml)
    if not m:
        raise XlsxError("시트 모양을 읽을 수 없습니다(worksheet 끝 없음)")
    return xml[:m.start()] + new + xml[m.start():]


def _set_attrs(tag, sets=None, drops=()):
    """여는 태그 글에서 속성을 빼고(drops·sets 의 이름) sets 를 끝에 더함."""
    for name in list(drops) + list(sets or {}):
        tag = re.sub(rf"""\s+{name}\s*=\s*(?:"[^"]*"|'[^']*')""", "", tag)
    end = "/>" if tag.endswith("/>") else ">"
    body = tag[:-len(end)].rstrip()
    extra = "".join(f' {k}="{v}"' for k, v in (sets or {}).items())
    return f"{body}{extra}{end}"


def _num(x):
    return f"{float(x):.6g}"


# ── 열 ──────────────────────────────────────────────────────────────────

def _patch_cols(xml, p, cols):
    """cols {열(0부터): {"w": 글자 너비?, "hidden": bool?}} — <col min max> 묶음은 나눠 쓰되 다른 속성(style 등)은 그대로."""
    ep = re.escape(p)
    xml = re.sub(rf"<{ep}cols\s*/>", "", xml)
    m = re.search(rf"<{ep}cols\b[^>]*>(.*?)</{ep}cols>", xml, re.S)
    segs = []
    if m:
        for cm in re.finditer(rf"<{ep}col\b([^>]*?)/?>", m.group(1)):
            a = dict(re.findall(r'([\w:]+)\s*=\s*"([^"]*)"', cm.group(1)))
            try:
                lo, hi = int(a.pop("min")), int(a.pop("max"))
            except (KeyError, ValueError):
                continue
            segs.append([lo, hi, a])
    fm = re.search(rf'<{ep}sheetFormatPr\b[^>]*\bdefaultColWidth\s*=\s*"([\d.]+)"', xml)
    default_w = fm.group(1) if fm else str(_DEFAULT_COL_W)

    for c, ch in sorted(cols.items()):
        n = c + 1
        idx = next((i for i, s in enumerate(segs) if s[0] <= n <= s[1]), None)
        if idx is None:
            segs.append([n, n, {"width": default_w}])
            seg = segs[-1]
        else:
            lo, hi, a = segs.pop(idx)
            pieces = ([[lo, n - 1, dict(a)]] if lo < n else []) + [[n, n, dict(a)]] + ([[n + 1, hi, dict(a)]] if hi > n else [])
            segs[idx:idx] = pieces
            seg = next(s for s in pieces if s[0] == n)
            seg[2].setdefault("width", default_w)
        a = seg[2]
        if ch.get("w") is not None:
            a["width"] = _num(max(0.5, min(float(ch["w"]), _MAX_COL_W)))
            a["customWidth"] = "1"
        if "hidden" in ch:
            if ch["hidden"]:
                a["hidden"] = "1"
            else:
                a.pop("hidden", None)
    segs.sort(key=lambda s: s[0])
    body = "".join(
        f'<{p}col min="{lo}" max="{hi}"' + "".join(f' {k}="{v}"' for k, v in a.items()) + "/>" for lo, hi, a in segs)
    new = f"<{p}cols>{body}</{p}cols>" if segs else ""
    if m:
        return xml[:m.start()] + new + xml[m.end():]
    return _insert(xml, p, "cols", new) if new else xml


# ── 줄 ──────────────────────────────────────────────────────────────────

def _patch_rows(xml, p, rows):
    """rows {줄(0부터): {"ht": pt 또는 None(기본 높이로)?, "hidden": bool?}} — 없는 줄은 빈 <row> 로 만듦."""
    ep = re.escape(p)
    for r, ch in sorted(rows.items()):
        n = r + 1
        sets, drops = {}, []
        if "ht" in ch:
            if ch["ht"] is None:
                drops += ["ht", "customHeight"]
            else:
                sets.update({"ht": _num(max(0, min(float(ch["ht"]), _MAX_ROW_HT))), "customHeight": "1"})
        if "hidden" in ch:
            if ch["hidden"]:
                sets["hidden"] = "1"
            else:
                drops.append("hidden")
        m = re.search(rf'<{ep}row\b[^>]*?\br\s*=\s*"{n}"[^>]*?/?>', xml)
        if m:
            xml = xml[:m.start()] + _set_attrs(m.group(0), sets, drops) + xml[m.end():]
            continue
        if not sets:
            continue
        new = _set_attrs(f'<{p}row r="{n}"/>', sets)
        empty = re.search(rf"<{ep}sheetData\b[^>]*/>", xml)
        if empty:
            xml = xml[:empty.start()] + f"<{p}sheetData>{new}</{p}sheetData>" + xml[empty.end():]
            continue
        nxt = next((x for x in re.finditer(rf'<{ep}row\b[^>]*?\br\s*=\s*"(\d+)"', xml) if int(x.group(1)) > n), None)
        at = nxt.start() if nxt else xml.find(f"</{p}sheetData>")
        if at < 0:
            raise XlsxError("시트 모양을 읽을 수 없습니다(sheetData 없음)")
        xml = xml[:at] + new + xml[at:]
    return xml


# ── 틀 고정 ─────────────────────────────────────────────────────────────

def _patch_freeze(xml, p, rows, cols):
    """첫 sheetView 의 pane·selection 을 새로 씀. rows·cols 가 0 이면 고정 풂."""
    ep = re.escape(p)
    pane = ""
    if rows or cols:
        active = "bottomRight" if rows and cols else ("bottomLeft" if rows else "topRight")
        tl = f"{col_letter(cols)}{rows + 1}"
        split = (f' xSplit="{cols}"' if cols else "") + (f' ySplit="{rows}"' if rows else "")
        pane = (f'<{p}pane{split} topLeftCell="{tl}" activePane="{active}" state="frozen"/>'
                f'<{p}selection pane="{active}" activeCell="{tl}" sqref="{tl}"/>')
    m = re.search(rf"<{ep}sheetView\b[^>]*?(/?)>", xml)
    if not m:
        if not pane:
            return xml
        xml = re.sub(rf"<{ep}sheetViews\s*/>", "", xml)
        return _insert(xml, p, "sheetViews", f'<{p}sheetViews><{p}sheetView workbookViewId="0">{pane}</{p}sheetView></{p}sheetViews>')
    if m.group(1):   # <sheetView …/>
        return xml[:m.start()] + m.group(0)[:-2].rstrip() + f">{pane}</{p}sheetView>" + xml[m.end():]
    close = xml.find(f"</{p}sheetView>", m.end())
    if close < 0:
        raise XlsxError("시트 모양을 읽을 수 없습니다(sheetView 끝 없음)")
    inner = xml[m.end():close]
    inner = re.sub(rf"<{ep}(?:pane|selection)\b[^>]*?(?:/>|>.*?</{ep}(?:pane|selection)>)", "", inner, flags=re.S)
    return xml[:m.end()] + pane + inner + xml[close:]


# ── 병합 ────────────────────────────────────────────────────────────────

def _box(ref):
    a, _, b = ref.partition(":")
    r1, c1 = col_index(a)
    r2, c2 = col_index(b or a)
    return r1, c1, r2, c2


def _patch_merges(xml, p, add, remove_tl):
    """remove_tl: 풀 병합의 왼쪽 위 칸 [(줄, 열)], add: 새 병합 [(r1, c1, r2, c2)] — 겹치면 저장하지 않음."""
    ep = re.escape(p)
    xml = re.sub(rf"<{ep}mergeCells\s*/>", "", xml)
    m = re.search(rf"<{ep}mergeCells\b[^>]*>(.*?)</{ep}mergeCells>", xml, re.S)
    refs = re.findall(rf'<{ep}mergeCell\b[^>]*?\bref\s*=\s*"([^"]+)"', m.group(1)) if m else []
    drop = {tuple(x) for x in remove_tl}
    keep = [ref for ref in refs if _box(ref)[:2] not in drop]
    boxes = [_box(ref) for ref in keep]
    for r1, c1, r2, c2 in add:
        if r2 < r1 or c2 < c1 or (r1 == r2 and c1 == c2):
            raise XlsxError("병합 범위가 잘못되었습니다")
        if any(not (b[2] < r1 or b[0] > r2 or b[3] < c1 or b[1] > c2) for b in boxes):
            raise XlsxError("이미 병합된 칸과 겹쳐요. 먼저 병합을 풀어 주세요")
        boxes.append((r1, c1, r2, c2))
        keep.append(f"{col_letter(c1)}{r1 + 1}:{col_letter(c2)}{r2 + 1}")
    new = (f'<{p}mergeCells count="{len(keep)}">' + "".join(f'<{p}mergeCell ref="{x}"/>' for x in keep)
           + f"</{p}mergeCells>") if keep else ""
    if m:
        return xml[:m.start()] + new + xml[m.end():]
    return _insert(xml, p, "mergeCells", new) if new else xml


def _ints(v, n):
    if not isinstance(v, (list, tuple)) or len(v) != n:
        raise XlsxError("모양 바꾸기 자료가 잘못되었습니다")
    out = tuple(int(x) for x in v)
    if any(x < 0 for x in out):
        raise XlsxError("칸 번호가 잘못되었습니다")
    return out


def _keyed(d):
    out = {}
    for k, v in (d or {}).items():
        if not str(k).isdigit() or not isinstance(v, dict):
            raise XlsxError("모양 바꾸기 자료가 잘못되었습니다")
        out[int(k)] = v
    return out


def patch_layout(sheet_xml, prefix, lay):
    """화면이 보낸 한 시트의 모양 바꾸기(lay)를 시트 XML 에 넣음."""
    try:
        return _patch_layout(sheet_xml, prefix, lay)
    except (TypeError, ValueError, AttributeError) as e:
        raise XlsxError(f"모양 바꾸기 자료가 잘못되었습니다: {e}")


def _patch_layout(sheet_xml, prefix, lay):
    xml = sheet_xml
    if lay.get("cols"):
        xml = _patch_cols(xml, prefix, _keyed(lay["cols"]))
    if lay.get("rows"):
        xml = _patch_rows(xml, prefix, _keyed(lay["rows"]))
    if "freeze" in lay:
        fr, fc = _ints(lay["freeze"] or [0, 0], 2)
        xml = _patch_freeze(xml, prefix, fr, fc)
    mg = lay.get("merges")
    if isinstance(mg, dict) and (mg.get("add") or mg.get("remove")):
        xml = _patch_merges(xml, prefix, [_ints(x, 4) for x in mg.get("add") or []], [_ints(x, 2) for x in mg.get("remove") or []])
    return xml
