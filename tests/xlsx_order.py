"""엑셀 '복구' 창을 부르는 모양 오류를 표준 라이브러리로 미리 잡는 검사기 (12-11 검토 X0b, 꼭 고칠 것 11).

LibreOffice 는 요소 순서가 틀려도 그냥 열어 주므로, 엑셀이 따지는 순서(ECMA-376)를 직접 본다:
- 모든 .xml·.rels 가 올바른 XML
- worksheet·styleSheet 의 자식 차례, border 의 left→right→top→bottom→diagonal, xf 의 alignment→protection
- sheetData 의 줄 번호·칸 열 번호가 커지는 차례, 칸 안 f→v→is 차례
- fonts·fills·borders·cellXfs·numFmts·mergeCells 의 count 가 실제 개수와 같음
"""

import io
import re
import zipfile
import xml.etree.ElementTree as ET

WS_ORDER = ["sheetPr", "dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "sheetCalcPr", "sheetProtection",
            "protectedRanges", "scenarios", "autoFilter", "sortState", "dataConsolidate", "customSheetViews", "mergeCells",
            "phoneticPr", "conditionalFormatting", "dataValidations", "hyperlinks", "printOptions", "pageMargins", "pageSetup",
            "headerFooter", "rowBreaks", "colBreaks", "customProperties", "cellWatches", "ignoredErrors", "smartTags", "drawing",
            "legacyDrawing", "legacyDrawingHF", "drawingHF", "picture", "oleObjects", "controls", "webPublishItems", "tableParts", "extLst"]
STYLE_ORDER = ["numFmts", "fonts", "fills", "borders", "cellStyleXfs", "cellXfs", "cellStyles", "dxfs", "tableStyles", "colors", "extLst"]
BORDER_ORDER = ["start", "left", "end", "right", "top", "bottom", "diagonal", "vertical", "horizontal"]
XF_ORDER = ["alignment", "protection", "extLst"]
CELL_ORDER = ["f", "v", "is", "extLst"]
COUNTED = {"fonts", "fills", "borders", "cellXfs", "cellStyleXfs", "numFmts", "mergeCells", "dxfs", "cellStyles"}


def _local(tag):
    return tag.rsplit("}", 1)[-1]


def _check_order(parent, order, where, errors, repeat_ok=True):
    last = -1
    for ch in parent:
        name = _local(ch.tag)
        if name not in order:
            continue
        i = order.index(name)
        if i < last or (i == last and not repeat_ok):
            errors.append(f"{where}: <{name}> 차례가 틀림")
        last = i


def _check_layout(root, name, errors):
    """X3: <col> 묶음이 겹치지 않고 차례대로, sheetView 안은 pane → selection, 병합끼리 안 겹침."""
    last_max = 0
    for sec in root:
        sname = _local(sec.tag)
        if sname == "cols":
            for col in sec:
                lo, hi = int(col.get("min")), int(col.get("max"))
                if lo > hi or lo <= last_max:
                    errors.append(f"{name}: <col min={lo} max={hi}> 가 겹치거나 차례가 틀림")
                last_max = max(last_max, hi)
        elif sname == "sheetViews":
            for sv in sec:
                _check_order(sv, ["pane", "selection", "pivotSelection", "extLst"], f"{name} sheetView", errors,
                             repeat_ok=True)
                if sum(1 for ch in sv if _local(ch.tag) == "pane") > 1:
                    errors.append(f"{name}: <pane> 가 둘 이상")
        elif sname == "mergeCells":
            boxes = []
            for mc in sec:
                a, _, b = (mc.get("ref") or "").partition(":")
                (r1, c1), (r2, c2) = _col_num(a), _col_num(b or a)
                if any(not (x[2] < r1 or x[0] > r2 or x[3] < c1 or x[1] > c2) for x in boxes):
                    errors.append(f"{name}: 병합 {mc.get('ref')} 가 다른 병합과 겹침")
                boxes.append((r1, c1, r2, c2))


def _col_num(ref):
    m = re.match(r"([A-Z]+)(\d+)$", ref or "")
    if not m:
        return None, None
    n = 0
    for ch in m.group(1):
        n = n * 26 + ord(ch) - 64
    return int(m.group(2)), n


def check_xlsx(data):
    """오류 목록(빈 목록이면 통과)."""
    errors = []
    z = zipfile.ZipFile(io.BytesIO(data))
    for name in z.namelist():
        if not (name.endswith(".xml") or name.endswith(".rels")):
            continue
        raw = z.read(name)
        try:
            root = ET.fromstring(raw)
        except ET.ParseError as e:
            errors.append(f"{name}: XML 깨짐 ({e})")
            continue
        top = _local(root.tag)
        if top == "worksheet":
            _check_order(root, WS_ORDER, name, errors,
                         repeat_ok=True)   # conditionalFormatting 은 여러 개 가능
            for once in ("sheetData", "cols", "mergeCells", "dimension", "sheetViews"):
                if sum(1 for ch in root if _local(ch.tag) == once) > 1:
                    errors.append(f"{name}: <{once}> 가 둘 이상")
            _check_layout(root, name, errors)
            sd = next((ch for ch in root if _local(ch.tag) == "sheetData"), None)
            last_r = 0
            for row in (sd if sd is not None else []):
                r = int(row.get("r") or last_r + 1)
                if r <= last_r:
                    errors.append(f"{name}: 줄 {r} 차례가 틀림")
                last_r = r
                last_c = 0
                for c in row:
                    rr, cc = _col_num(c.get("r"))
                    if rr is not None and rr != r:
                        errors.append(f"{name}: {c.get('r')} 가 줄 {r} 안에 있음")
                    if cc is not None:
                        if cc <= last_c:
                            errors.append(f"{name}: {c.get('r')} 칸 차례가 틀림")
                        last_c = cc
                    _check_order(c, CELL_ORDER, f"{name} {c.get('r')}", errors, repeat_ok=False)
        elif top == "styleSheet":
            _check_order(root, STYLE_ORDER, name, errors, repeat_ok=False)
            for sec in root:
                sname = _local(sec.tag)
                if sname == "borders":
                    for i, b in enumerate(sec):
                        _check_order(b, BORDER_ORDER, f"{name} border {i}", errors, repeat_ok=False)
                if sname in ("cellXfs", "cellStyleXfs"):
                    for i, xf in enumerate(sec):
                        _check_order(xf, XF_ORDER, f"{name} {sname} {i}", errors, repeat_ok=False)
        if top in ("worksheet", "styleSheet"):
            for sec in root:
                sname = _local(sec.tag)
                if sname in COUNTED and sec.get("count") is not None and int(sec.get("count")) != len(list(sec)):
                    errors.append(f"{name}: <{sname} count> {sec.get('count')} ≠ 실제 {len(list(sec))}")
    return errors
