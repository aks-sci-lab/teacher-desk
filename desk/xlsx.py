"""엑셀(.xlsx) 읽기: 표준 라이브러리만으로 시트의 칸 값·병합 칸·칸 배경색을 읽습니다 (읽기 전용, 나머지 서식은 무시)."""

import io
import re
import zipfile
import xml.etree.ElementTree as ET

from . import safezip

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "rel": "http://schemas.openxmlformats.org/package/2006/relationships"}
MAX_CELLS = 200_000


class XlsxError(Exception):
    pass


def col_index(ref):
    """'B12' → (11, 1)  (행, 열, 0부터)."""
    m = re.match(r"([A-Z]+)(\d+)", ref)
    if not m:
        raise XlsxError(f"칸 주소가 잘못되었습니다: {ref}")
    col = 0
    for ch in m.group(1):
        col = col * 26 + (ord(ch) - 64)
    return int(m.group(2)) - 1, col - 1


def _text(el):
    """<si>·<is> 안의 글자 (서식 조각 <r><t> 포함, 발음 표시 <rPh> 제외)."""
    if el is None:
        return ""
    out = []
    for node in el.iter():
        tag = node.tag.rsplit("}", 1)[-1]
        if tag == "rPh":
            break
        if tag == "t" and node.text:
            out.append(node.text)
    return "".join(out)


# 테마 색 (기본 Office 테마) — 시간표의 '배경색 칸'을 알아보는 데만 씀
THEME = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47"]


def _tint(hex6, tint):
    if not tint:
        return "#" + hex6
    rgb = [int(hex6[i:i + 2], 16) for i in (0, 2, 4)]
    rgb = [round(v + (255 - v) * tint if tint > 0 else v * (1 + tint)) for v in rgb]
    return "#" + "".join(f"{max(0, min(255, v)):02X}" for v in rgb)


def _fill_colors(z, names):
    """칸 서식 번호(s) → 배경색 '#RRGGBB' (흰색·채우기 없음은 None)."""
    if "xl/styles.xml" not in names:
        return []
    root = ET.fromstring(safezip.read(z, "xl/styles.xml", XlsxError))
    fills = []
    for f in root.findall("m:fills/m:fill", NS):
        pf = f.find("m:patternFill", NS)
        color = None
        if pf is not None and pf.get("patternType") not in (None, "none", "gray125"):
            fg = pf.find("m:fgColor", NS)
            if fg is None:
                fg = pf.find("m:bgColor", NS)
            if fg is not None:
                if fg.get("rgb"):
                    hex6 = fg.get("rgb")[-6:].upper()
                    color = None if hex6 == "FFFFFF" else "#" + hex6
                elif fg.get("theme") is not None:
                    t = int(fg.get("theme"))
                    color = _tint(THEME[t] if t < len(THEME) else "CCCCCC", float(fg.get("tint") or 0))
                    color = None if color.upper() == "#FFFFFF" else color
                elif fg.get("indexed") is not None:
                    color = None if fg.get("indexed") in ("64", "9", "1") else "#C9C9C9"
        fills.append(color)
    out = []
    for xf in root.findall("m:cellXfs/m:xf", NS):
        fid = int(xf.get("fillId") or 0)
        out.append(fills[fid] if fid < len(fills) else None)
    return out


def read(data):
    """[{name, rows: [[값...]], merges: [(r1, c1, r2, c2)], fills: {(행, 열): '#RRGGBB'}}]  값은 str 또는 float."""
    try:
        z = zipfile.ZipFile(safezip.as_file(data))
    except zipfile.BadZipFile:
        raise XlsxError("엑셀(.xlsx) 파일이 아닙니다. 예전 .xls 는 엑셀에서 .xlsx 로 다시 저장해 주세요.")
    names = set(z.namelist())
    shared = []
    if "xl/sharedStrings.xml" in names:
        root = ET.fromstring(safezip.read(z, "xl/sharedStrings.xml", XlsxError))
        shared = [_text(si) for si in root.findall("m:si", NS)]
    wb = ET.fromstring(safezip.read(z, "xl/workbook.xml", XlsxError))
    rels = {}
    if "xl/_rels/workbook.xml.rels" in names:
        for r in ET.fromstring(safezip.read(z, "xl/_rels/workbook.xml.rels", XlsxError)).findall("rel:Relationship", NS):
            target = r.get("Target").lstrip("/")
            rels[r.get("Id")] = target if target.startswith("xl/") else "xl/" + target
    styles = _fill_colors(z, names)
    sheets, cells = [], 0
    for i, sh in enumerate(wb.findall("m:sheets/m:sheet", NS)):
        path = rels.get(sh.get(f"{{{NS['r']}}}id"), f"xl/worksheets/sheet{i + 1}.xml")
        if path not in names:
            continue
        root = ET.fromstring(safezip.read(z, path, XlsxError))
        grid, fills = {}, {}
        for c in root.iter(f"{{{NS['m']}}}c"):
            cells += 1
            if cells > MAX_CELLS:
                raise XlsxError("엑셀 파일이 너무 큽니다")
            r, col = col_index(c.get("r"))
            st = c.get("s")
            if st and st.isdigit() and int(st) < len(styles) and styles[int(st)]:
                fills[(r, col)] = styles[int(st)]
            t = c.get("t")
            v = c.find("m:v", NS)
            if t == "s" and v is not None:
                val = shared[int(v.text)] if int(v.text) < len(shared) else ""
            elif t == "inlineStr":
                val = _text(c.find("m:is", NS))
            elif t in ("str", "e"):
                val = v.text if v is not None else ""
            elif t == "b":
                val = v.text if v is not None else ""
            else:
                try:
                    val = float(v.text) if v is not None and v.text else ""
                except ValueError:
                    val = v.text
            if val != "":
                grid[(r, col)] = val
        merges = []
        for m in root.iter(f"{{{NS['m']}}}mergeCell"):
            a, _, b = m.get("ref").partition(":")
            r1, c1 = col_index(a)
            r2, c2 = col_index(b or a)
            merges.append((r1, c1, r2, c2))
        nrows = max((r for r, _ in grid), default=-1) + 1
        ncols = max((c for _, c in grid), default=-1) + 1
        rows = [[grid.get((r, c), "") for c in range(ncols)] for r in range(nrows)]
        sheets.append({"name": sh.get("name"), "rows": rows, "merges": merges, "fills": fills})
    return sheets


def col_letter(col_idx):
    """0 → 'A', 25 → 'Z', 26 → 'AA'."""
    n = col_idx + 1
    out = []
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out.append(chr(65 + rem))
    return "".join(reversed(out))


def read_editable(data):
    """편집기용 .xlsx 읽기: 수식(<f>)이 있으면 '=SUM(...)' 그대로 돌려 줌."""
    try:
        z = zipfile.ZipFile(safezip.as_file(data))
    except zipfile.BadZipFile:
        raise XlsxError("엑셀(.xlsx) 파일이 아닙니다. 예전 .xls 는 엑셀에서 .xlsx 로 다시 저장해 주세요.")
    names = set(z.namelist())
    shared = []
    if "xl/sharedStrings.xml" in names:
        root = ET.fromstring(safezip.read(z, "xl/sharedStrings.xml", XlsxError))
        shared = [_text(si) for si in root.findall("m:si", NS)]
    wb = ET.fromstring(safezip.read(z, "xl/workbook.xml", XlsxError))
    rels = {}
    if "xl/_rels/workbook.xml.rels" in names:
        for r in ET.fromstring(safezip.read(z, "xl/_rels/workbook.xml.rels", XlsxError)).findall("rel:Relationship", NS):
            target = r.get("Target").lstrip("/")
            rels[r.get("Id")] = target if target.startswith("xl/") else "xl/" + target
    styles = _fill_colors(z, names)
    sheets, cells = [], 0
    for i, sh in enumerate(wb.findall("m:sheets/m:sheet", NS)):
        path = rels.get(sh.get(f"{{{NS['r']}}}id"), f"xl/worksheets/sheet{i + 1}.xml")
        if path not in names:
            continue
        root = ET.fromstring(safezip.read(z, path, XlsxError))
        grid, fills = {}, {}
        for c in root.iter(f"{{{NS['m']}}}c"):
            cells += 1
            if cells > MAX_CELLS:
                raise XlsxError("엑셀 파일이 너무 큽니다")
            ref = c.get("r")
            if not ref:
                continue
            r, col = col_index(ref)
            st = c.get("s")
            if st and st.isdigit() and int(st) < len(styles) and styles[int(st)]:
                fills[f"{r},{col}"] = styles[int(st)]
            f_el = c.find("m:f", NS)
            if f_el is not None and (f_el.text or "").strip():
                val = "=" + f_el.text.strip().lstrip("=")
            else:
                t = c.get("t")
                v = c.find("m:v", NS)
                if t == "s" and v is not None and (v.text or "").isdigit():
                    idx = int(v.text)
                    val = shared[idx] if idx < len(shared) else ""
                elif t == "inlineStr":
                    val = _text(c.find("m:is", NS))
                elif t in ("str", "e", "b"):
                    val = v.text if v is not None else ""
                elif v is not None and v.text is not None:
                    try:
                        num = float(v.text)
                        val = int(num) if num.is_integer() else num
                    except ValueError:
                        val = v.text
                else:
                    val = ""
            if val != "":
                grid[(r, col)] = val
        merges = []
        for m in root.iter(f"{{{NS['m']}}}mergeCell"):
            a, _, b = (m.get("ref") or "").partition(":")
            if not a:
                continue
            r1, c1 = col_index(a)
            r2, c2 = col_index(b or a)
            merges.append([r1, c1, r2, c2])
        nrows = max((r for r, _ in grid), default=-1) + 1
        ncols = max((c for _, c in grid), default=-1) + 1
        rows = [[grid.get((r, c), "") for c in range(ncols)] for r in range(nrows)]
        sheets.append({"name": sh.get("name") or f"시트{i + 1}", "rows": rows, "merges": merges, "fills": fills})
    return sheets or [{"name": "시트1", "rows": [], "merges": [], "fills": {}}]


_XML_BAD = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
_NUM_RE = re.compile(r"^-?\d+(?:\.\d+)?$")


def _xml_esc(s):
    s = _XML_BAD.sub("", str(s))
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def _sheet_name(name, idx, used):
    clean = re.sub(r'[\[\]:*?/\\]', "_", (name or "").strip())[:31] or f"시트{idx + 1}"
    cand, n = clean, 2
    while cand.lower() in used:
        suffix = f"({n})"
        cand = clean[:31 - len(suffix)] + suffix
        n += 1
    used.add(cand.lower())
    return cand


def write(sheets):
    """[{name, rows: [[값...]], merges?: [[r1,c1,r2,c2]]}] → 유효한 .xlsx 바이트 (표준 라이브러리만)."""
    if not sheets:
        sheets = [{"name": "시트1", "rows": []}]
    used = set()
    norm = []
    total_cells = 0
    for i, sh in enumerate(sheets):
        rows = sh.get("rows") or []
        for row in rows:
            total_cells += len(row)
            if total_cells > MAX_CELLS:
                raise XlsxError("엑셀 파일이 너무 큽니다")
        norm.append({
            "name": _sheet_name(sh.get("name"), i, used),
            "rows": rows,
            "merges": sh.get("merges") or [],
        })

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        overrides = "".join(
            f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(len(norm))
        )
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            f"{overrides}</Types>",
        )
        z.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>",
        )
        wb_sheets = "".join(
            f'<sheet name="{_xml_esc(sh["name"])}" sheetId="{i + 1}" r:id="rId{i + 1}"/>'
            for i, sh in enumerate(norm)
        )
        z.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{wb_sheets}</sheets></workbook>",
        )
        wb_rels = "".join(
            f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i + 1}.xml"/>'
            for i in range(len(norm))
        ) + f'<Relationship Id="rId{len(norm) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        z.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f"{wb_rels}</Relationships>",
        )
        z.writestr(
            "xl/styles.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<fonts count="2">'
            '<font><sz val="11"/><name val="맑은 고딕"/></font>'
            '<font><b/><sz val="11"/><name val="맑은 고딕"/></font>'
            "</fonts>"
            '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
            '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            '<cellXfs count="2">'
            '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
            "</cellXfs></styleSheet>",
        )
        for i, sh in enumerate(norm):
            row_xml = []
            for r_idx, row in enumerate(sh["rows"]):
                cells_xml = []
                for c_idx, raw in enumerate(row):
                    if raw is None or raw == "":
                        continue
                    ref = f"{col_letter(c_idx)}{r_idx + 1}"
                    if isinstance(raw, bool):
                        cells_xml.append(f'<c r="{ref}" t="b"><v>{1 if raw else 0}</v></c>')
                    elif isinstance(raw, (int, float)):
                        cells_xml.append(f'<c r="{ref}"><v>{raw}</v></c>')
                    else:
                        s = str(raw)
                        if s.startswith("=") and len(s) > 1:
                            cells_xml.append(f'<c r="{ref}"><f>{_xml_esc(s[1:])}</f></c>')
                        elif _NUM_RE.match(s) and not (len(s) > 1 and s[0] == "0" and s[1] != "."):
                            cells_xml.append(f'<c r="{ref}"><v>{s}</v></c>')
                        else:
                            cells_xml.append(f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{_xml_esc(s)}</t></is></c>')
                if cells_xml:
                    row_xml.append(f'<row r="{r_idx + 1}">{"".join(cells_xml)}</row>')
            merge_xml = ""
            if sh["merges"]:
                ms = "".join(
                    f'<mergeCell ref="{col_letter(int(m[1]))}{int(m[0]) + 1}:{col_letter(int(m[3]))}{int(m[2]) + 1}"/>'
                    for m in sh["merges"] if len(m) >= 4
                )
                if ms:
                    merge_xml = f'<mergeCells count="{len(sh["merges"])}">{ms}</mergeCells>'
            z.writestr(
                f"xl/worksheets/sheet{i + 1}.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                f'<sheetData>{"".join(row_xml)}</sheetData>{merge_xml}</worksheet>',
            )
    return buf.getvalue()

