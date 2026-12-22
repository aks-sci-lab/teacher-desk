"""엑셀 편집기 인쇄 — 파일에 저장된 인쇄 설정(인쇄 영역·제목 줄·용지·여백·배율·쪽 나눔·머리말)을 읽기만 합니다.

화면(web/js/views/xlsxprintcalc.js)이 이 값대로 쪽을 나눕니다. 편집용 열 너비는 화면에 맞게 줄이고 늘린 값이라
(xlsxcalc.normalizeSheet) 종이에 쓸 원래 너비·높이도 여기서 따로 넘깁니다.
"""

import re

from .xlsx import NS, col_index

_REF = re.compile(r"^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$")
_ROWS = re.compile(r"^\$?(\d+):\$?(\d+)$")
_COLS = re.compile(r"^\$?([A-Z]{1,3}):\$?([A-Z]{1,3})$")


def _on(node, name, default=False):
    v = node.get(name) if node is not None else None
    return default if v is None else v.lower() in ("1", "true")


def _num(v, default=None):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def _parts(text):
    """'시트, 하나'!$A$1:$B$2,시트!$D:$D → 시트 이름을 뗀 주소 목록 (따옴표 안 쉼표는 나누지 않음)."""
    out = []
    for p in re.findall(r"(?:'(?:[^']|'')*'|[^,'])+", text or ""):
        out.append(re.sub(r"^(?:'(?:[^']|'')*'|[^!']*)!", "", p.strip()))
    return out


def read_names(wb):
    """통합 문서의 이름 가운데 인쇄 영역·인쇄 제목만: {시트 차례: {"area": 글, "titles": 글}}."""
    out = {}
    for d in wb.findall("m:definedNames/m:definedName", NS):
        key = {"_xlnm.print_area": "area", "_xlnm.print_titles": "titles"}.get((d.get("name") or "").lower())
        if key and (d.get("localSheetId") or "").isdigit():
            out.setdefault(int(d.get("localSheetId")), {})[key] = d.text or ""
    return out


def _area(text, max_rows, max_cols):
    """[[r1, c1, r2, c2] …]. 함수·#REF! 처럼 못 읽는 주소가 섞이면 정하지 않은 것으로 봄."""
    if "#REF!" in (text or ""):   # 가리키던 시트나 칸이 지워진 이름
        return []
    out = []
    for p in _parts(text):
        m, cols, rows = _REF.match(p), _COLS.match(p), _ROWS.match(p)
        if m:
            a = col_index(f"{m[1]}{m[2]}")
            b = col_index(f"{m[3]}{m[4]}") if m[3] else a
        elif cols:
            a, b = col_index(f"{cols[1]}1"), col_index(f"{cols[2]}{max_rows}")
        elif rows:
            a, b = (int(rows[1]) - 1, 0), (int(rows[2]) - 1, max_cols - 1)
        else:
            return []
        if a[0] < max_rows and a[1] < max_cols:
            out.append([a[0], a[1], min(b[0], max_rows - 1), min(b[1], max_cols - 1)])
    return out


def _breaks(root, tag):
    return sorted({int(b.get("id")) for b in root.findall(f"m:{tag}/m:brk", NS)
                   if (b.get("id") or "").isdigit() and int(b.get("id")) > 0 and b.get("man") in ("1", "true")})


def read_print(root, names, max_rows, max_cols):
    """시트 하나의 인쇄 설정. 파일에 없으면 엑셀 기본값(세로 A4·100%)이 되게 비워 둠."""
    setup, margins = root.find("m:pageSetup", NS), root.find("m:pageMargins", NS)
    opt, fmt = root.find("m:printOptions", NS), root.find("m:sheetFormatPr", NS)
    hf = root.find("m:headerFooter", NS)
    out = {
        "area": _area(names.get("area"), max_rows, max_cols),
        "titleRows": None, "titleCols": None,
        "rowBreaks": _breaks(root, "rowBreaks"), "colBreaks": _breaks(root, "colBreaks"),
        "fit": _on(root.find("m:sheetPr/m:pageSetUpPr", NS), "fitToPage"),
        "grid": _on(opt, "gridLines"), "hc": _on(opt, "horizontalCentered"), "vc": _on(opt, "verticalCentered"),
        "margins": {k: _num(margins.get(k), 0) for k in ("left", "right", "top", "bottom", "header", "footer")} if margins is not None else None,
        "defW": _num(fmt.get("defaultColWidth")) if fmt is not None else None,
        "defH": _num(fmt.get("defaultRowHeight")) if fmt is not None else None,
        "head": (hf.findtext("m:oddHeader", "", NS) if hf is not None else "") or "",
        "foot": (hf.findtext("m:oddFooter", "", NS) if hf is not None else "") or "",
        # 편집 화면이 그리지 않아 종이에도 안 나오는 것 — 인쇄 창에서 미리 알려 줌
        "missing": [k for k, tag in (("그림·차트", "drawing"), ("조건부 서식", "conditionalFormatting")) if root.find(f"m:{tag}", NS) is not None],
    }
    for p in _parts(names.get("titles")):
        rows, cols = _ROWS.match(p), _COLS.match(p)
        if rows:
            out["titleRows"] = [int(rows[1]) - 1, min(int(rows[2]), max_rows) - 1]
        elif cols:
            out["titleCols"] = [col_index(f"{cols[1]}1")[1], min(col_index(f"{cols[2]}1")[1], max_cols - 1)]
    if setup is not None:
        def get(key, default):
            return int(_num(setup.get(key), default))

        # 용지를 안 적은 파일은 규격으로는 레터지만, 학교 프린터에 맞춰 A4 로 봄
        out["setup"] = {"paper": get("paperSize", 9), "landscape": setup.get("orientation") == "landscape",
                        "scale": get("scale", 100), "fitW": get("fitToWidth", 1), "fitH": get("fitToHeight", 1),
                        "across": setup.get("pageOrder") == "overThenDown"}
    # 엑셀이 스스로 맞춘 줄 높이(customHeight 없음)도 종이에서는 그대로 씀 (pt)
    out["rowPt"] = {str(int(r.get("r")) - 1): _num(r.get("ht")) for r in root.iter(f"{{{NS['m']}}}row")
                    if (r.get("r") or "").isdigit() and int(r.get("r")) <= max_rows and _num(r.get("ht"))}
    return out
