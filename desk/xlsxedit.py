"""엑셀(.xlsx) 편집기용 읽기·새 파일 쓰기 (표준 라이브러리만 사용).

- read_editable(data): 서식(병합·배경색·열 너비·굵게·맞춤·날짜·수식 캐시 값·잠금 칸)을 함께 읽어 화면 편집기에 넘깁니다.
- write_blank(sheets): '새 엑셀' 빈 문서 저장용 .xlsx 생성(원본이 있는 파일은 desk/xlsxpatch.py 가 원본을 고쳐 씁니다).
"""

import datetime
import io
import re
import zipfile
import xml.etree.ElementTree as ET

from . import safezip, xlsx, xlsxformula, xlsxlayout, xlsxprint, xlsxstyle
from .cleantext import escape
from .xlsx import NS, XlsxError, _text, col_index

MAX_EDIT_ROWS = 2000
MAX_EDIT_COLS = 60
MAX_READ_CELLS = 500_000

_DATE_EPOCH = datetime.date(1899, 12, 30)
_DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?: (\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d{1,3})?))?)?$")
_NUM_RE = re.compile(r"^-?(?:0|[1-9]\d*)(?:\.\d+)?$")
# Excel 내장 날짜 서식 번호 (14~22, 27~36 CJK, 45~47 시간, 50~58 CJK 날짜)
_BUILTIN_TIME_FMTS = {18, 19, 20, 21, 45, 46, 47}   # 시각만 (날짜 없음)
_BUILTIN_DATE_FMTS = set(range(14, 23)) | set(range(27, 37)) | {45, 46, 47} | set(range(50, 59))


def col_letter(idx):
    """0 → 'A', 25 → 'Z', 26 → 'AA'."""
    out = []
    n = idx + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out.append(chr(65 + rem))
    return "".join(reversed(out))


def date_from_serial(val):
    """엑셀 날짜 일련번호 → 'YYYY-MM-DD', 시각이 있으면 'YYYY-MM-DD HH:MM[:SS[.mmm]]' (변환 못 하면 None)."""
    try:
        n = float(val)
    except (TypeError, ValueError):
        return None
    if n < 1 or n > 2958465:   # 1900-01-01 ~ 9999-12-31
        return None
    days, ms = divmod(round(n * 86400000), 86400000)
    # 1900년 윤년 버그 보정: 1~59 는 1899-12-31 기준, 60 이상은 1899-12-30 기준
    base = datetime.date(1899, 12, 31) if days < 60 else _DATE_EPOCH
    try:
        text = (base + datetime.timedelta(days=days)).isoformat()
    except OverflowError:
        return None
    if ms:   # 시각을 버리면 정렬·붙여넣기 뒤 저장할 때 00:00 이 됨 (12-24)
        text += f" {ms // 3600000:02d}:{ms // 60000 % 60:02d}"
        if ms % 60000:
            text += f":{ms // 1000 % 60:02d}" + (f".{ms % 1000:03d}" if ms % 1000 else "")
    return text


def serial_from_date(text):
    """'YYYY-MM-DD[ HH:MM[:SS]]' → 엑셀 날짜 일련번호(시각이 있으면 소수). 날짜가 아니면 None."""
    m = _DATE_RE.match(str(text or "").strip())
    if not m:
        return None
    try:
        d = datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None
    if d < datetime.date(1900, 1, 1):
        return None
    days = (d - _DATE_EPOCH).days
    days = days - 1 if d < datetime.date(1900, 3, 1) else days
    if m.group(4) is None:
        return days
    h, mi, sec = int(m.group(4)), int(m.group(5)), float(m.group(6) or 0)
    if h > 23 or mi > 59 or sec >= 60:
        return None
    return round(days + (h * 3600 + mi * 60 + sec) / 86400, 10)


def _is_date_format_code(code):
    """사용자 지정 숫자 서식 코드가 날짜 모양인지 판별."""
    if not code:
        return False
    # 큰따옴표 글자, 대괄호 로캘/색, 이스케이프 문자 제거
    s = re.sub(r'"[^"]*"', "", code)
    s = re.sub(r"\[[^\]]*\]", "", s)
    s = re.sub(r"\\.", "", s)
    low = s.lower()
    if any(ch in low for ch in ("y", "d")):
        return True
    if "년" in code or "월" in code or "일" in code:
        return True
    return False


def _read_styles(z, names):
    """xl/styles.xml 에서 cellXfs 별 {fill, bold, align, date} 목록을 뽑습니다."""
    if "xl/styles.xml" not in names:
        return []
    root = ET.fromstring(safezip.read(z, "xl/styles.xml", XlsxError))

    fills = xlsx.fill_list(root)

    bolds = []
    for fn in root.findall("m:fonts/m:font", NS):
        b = fn.find("m:b", NS)
        is_b = b is not None and (b.get("val") or "1").lower() not in ("0", "false")
        bolds.append(is_b)

    custom_fmts = {}
    for nf in root.findall("m:numFmts/m:numFmt", NS):
        fid = nf.get("numFmtId")
        if fid and fid.isdigit():
            custom_fmts[int(fid)] = nf.get("formatCode") or ""

    out = []
    for xf in root.findall("m:cellXfs/m:xf", NS):
        fill_id = int(xf.get("fillId") or 0)
        font_id = int(xf.get("fontId") or 0)
        num_id = int(xf.get("numFmtId") or 0)
        al = xf.find("m:alignment", NS)
        horiz = (al.get("horizontal") or "").lower() if al is not None else ""
        align = horiz if horiz in ("center", "right") else None
        is_date = num_id in _BUILTIN_DATE_FMTS or _is_date_format_code(custom_fmts.get(num_id, ""))
        out.append({
            "fill": fills[fill_id] if fill_id < len(fills) else None,
            "bold": bolds[font_id] if font_id < len(bolds) else False,
            "align": align,
            "date": is_date,
            "time": num_id in _BUILTIN_TIME_FMTS,
        })
    return out


_BOOL = {"1": "TRUE", "0": "FALSE"}
_LOOKS_NUM = re.compile(r"\s*-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?\s*$|\d{4}-\d{2}-\d{2}(?: \d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)?$")   # 화면이 숫자·날짜로 바꿔 보일 글


def _fmt_num(text):
    """XML 숫자 문자열을 화면에 보기 좋게 (정수면 소수점 없이)."""
    if text is None or text == "":
        return ""
    try:
        num = float(text)
    except ValueError:
        return text
    if num.is_integer() and abs(num) < 1e15:
        return str(int(num))
    return text


def _read_cols(root):
    """<cols>/<col> 에서 열 너비(문자 폭)를 {열번호문자열: 폭} 으로 읽습니다."""
    cols = {}
    for col in root.findall("m:cols/m:col", NS):
        try:
            c1 = int(col.get("min") or 0) - 1
            c2 = int(col.get("max") or 0) - 1
            w = float(col.get("width") or 0)
        except ValueError:
            continue
        if w <= 0 or c1 < 0:
            continue
        for c in range(c1, min(c2 + 1, MAX_EDIT_COLS)):
            cols[str(c)] = round(w, 2)
    return cols


def read_editable(data):
    """편집용 시트 목록 반환. 각 시트는 part·rows·merges·fills·styles·cols·cached·locked·dateCells·truncated 포함."""
    z, names, shared, wb, rels = xlsx.open_book(data)
    xf_styles = _read_styles(z, names)
    print_names = xlsxprint.read_names(wb)
    recalc = xlsxformula.needs_recalc(wb)

    sheets, total_cells = [], 0
    for i, sh in enumerate(wb.findall("m:sheets/m:sheet", NS)):
        part = rels.get(sh.get(f"{{{NS['r']}}}id"), f"xl/worksheets/sheet{i + 1}.xml")
        if part not in names:
            continue
        root = ET.fromstring(safezip.read(z, part, XlsxError))
        cols = _read_cols(root)
        grid, fills, styles, cached, xf_ids = {}, {}, {}, {}, {}
        locked, date_cells, texts = [], [], {}
        max_r, max_c = -1, -1
        truncated = False
        # X5: 공유 수식 마스터 {si: (줄, 열, 글)} — 따라가는 칸도 낱개 수식으로 보여 주고 고칠 수 있게
        masters = xlsxformula.shared_masters(
            [(*col_index(c.get("r")), {"t": f.get("t"), "si": f.get("si")}, (f.text or "").strip())
             for c in root.iter(f"{{{NS['m']}}}c") if c.get("r") and (f := c.find("m:f", NS)) is not None and f.get("t") == "shared"])

        for c in root.iter(f"{{{NS['m']}}}c"):
            total_cells += 1
            if total_cells > MAX_READ_CELLS:
                truncated = True
                break
            ref = c.get("r")
            if not ref:
                continue
            r, col = col_index(ref)
            if r >= MAX_EDIT_ROWS or col >= MAX_EDIT_COLS:
                truncated = True
                continue
            if r > max_r:
                max_r = r
            if col > max_c:
                max_c = col

            key = f"{r},{col}"
            st = c.get("s")
            if st and st != "0" and st.isdigit():
                xf_ids[key] = int(st)
            xf = xf_styles[int(st)] if st and st.isdigit() and int(st) < len(xf_styles) else None
            is_date = bool(xf and xf["date"] and not xf["time"])   # 시각만 든 칸(8:30)은 숫자 그대로, 화면이 시각으로 보임
            if xf:
                if xf["fill"]:
                    fills[key] = xf["fill"]
                if xf["bold"] or xf["align"]:
                    st_obj = {}
                    if xf["bold"]:
                        st_obj["b"] = True
                    if xf["align"]:
                        st_obj["a"] = xf["align"]
                    styles[key] = st_obj
            if is_date:
                date_cells.append(key)

            t = c.get("t")
            f_el = c.find("m:f", NS)
            v_el = c.find("m:v", NS)

            if f_el is not None:
                ft = (f_el.get("t") or "").lower()
                if ft == "array":   # 배열 수식은 여러 칸이 한 덩어리라 엑셀에서만
                    locked.append(key)
                cval = ""
                if v_el is not None and v_el.text is not None:
                    if t in ("str", "e", "b"):
                        cval = _BOOL.get(v_el.text, v_el.text) if t == "b" else v_el.text
                    elif is_date:
                        cval = date_from_serial(v_el.text) or _fmt_num(v_el.text)
                    else:
                        cval = _fmt_num(v_el.text)
                # 결과가 빈 글("")인 수식(t="str" 에 빈 <v>)도 '계산된 빈칸' — 빠뜨리면 화면에 수식 글이 그대로 보임 (12-22)
                if cval != "" or t == "str":
                    cached[key] = cval
                ftxt = (f_el.text or "").strip()
                if ftxt:
                    val = "=" + ftxt.lstrip("=")
                else:
                    # 공유 수식의 따라가는 칸(<f t="shared" si="0"/>): 마스터 수식을 옮겨 보여 줌. 고치면 저장 때 그 묶음을 풀어 씀
                    child = xlsxformula.child_formula(masters, f_el.get("si"), r, col) if ft == "shared" else None
                    if child is not None:
                        val = "=" + child
                    else:
                        if ft == "shared":
                            locked.append(key)
                        val = cval
            else:
                if t == "s" and v_el is not None and v_el.text is not None:
                    idx = int(v_el.text)
                    val = shared[idx] if idx < len(shared) else ""
                elif t == "inlineStr":
                    val = _text(c.find("m:is", NS))
                elif t in ("str", "e", "b"):
                    val = v_el.text if v_el is not None and v_el.text is not None else ""
                    if t == "b":
                        val = _BOOL.get(val, val)
                elif v_el is not None and v_el.text is not None and v_el.text != "":
                    val = (date_from_serial(v_el.text) or _fmt_num(v_el.text)) if is_date else _fmt_num(v_el.text)
                else:
                    val = ""

            if val != "":
                grid[(r, col)] = val
                # 12-21 선생님 "셀에 표시되는것과 수식창에 표시되는게 달라": 글자로 적힌 '03'·'2026-03-02' 는 엑셀처럼 그대로·왼쪽 정렬
                if f_el is None and t in ("s", "inlineStr", "str") and _LOOKS_NUM.match(val):
                    texts[key] = val

        merges = []
        for m in root.iter(f"{{{NS['m']}}}mergeCell"):
            ref = m.get("ref") or ""
            if not ref:
                continue
            a, _, b = ref.partition(":")
            r1, c1 = col_index(a)
            r2, c2 = col_index(b or a)
            if r1 < MAX_EDIT_ROWS and c1 < MAX_EDIT_COLS:
                merges.append([r1, c1, min(r2, MAX_EDIT_ROWS - 1), min(c2, MAX_EDIT_COLS - 1)])
                max_r = max(max_r, min(r2, MAX_EDIT_ROWS - 1))
                max_c = max(max_c, min(c2, MAX_EDIT_COLS - 1))

        nrows = max(max_r + 1, 1)
        ncols = max(max_c + 1, 1)
        rows = [[grid.get((r, col), "") for col in range(ncols)] for r in range(nrows)]
        sheets.append({
            "name": sh.get("name") or f"Sheet{i + 1}",
            "part": part,
            "rows": rows,
            "merges": merges,
            "fills": fills,
            "styles": styles,
            "cols": cols,
            "cached": cached,
            "locked": sorted(set(locked)),
            "dateCells": sorted(set(date_cells)),
            "texts": texts,                                                  # 숫자·날짜처럼 보이는 글자 칸 {칸: 글}
            "truncated": truncated,
            "names": xlsxformula.defined_names(wb, i), "recalc": recalc,     # 이름을 쓴 수식 셈, 저장된 수식 값이 옛 값일 수 있음
            "xf": xf_ids,                                                    # 칸 서식 번호 (X2)
            **xlsxstyle.read_sheet_layout(root, MAX_EDIT_ROWS, MAX_EDIT_COLS),   # 숨긴 줄·열, 줄 높이, 줄·열 서식
            "freeze": xlsxlayout.read_freeze(root),                         # 틀 고정 [줄, 열] (X3)
            "print": xlsxprint.read_print(root, print_names.get(i, {}), MAX_EDIT_ROWS, MAX_EDIT_COLS),   # 인쇄 설정 (12-22)
            "hidden": (sh.get("state") or "visible") != "visible",
        })
    return sheets


def read_xfs_bytes(data):
    """화면에 보일 서식 표(cellXfs 차례). 없으면 빈 목록."""
    try:
        z = zipfile.ZipFile(safezip.as_file(data))
        if "xl/styles.xml" not in z.namelist():
            return []
        return xlsxstyle.read_xfs(safezip.read(z, "xl/styles.xml", XlsxError))
    except (zipfile.BadZipFile, ET.ParseError, ValueError):
        return []


def _clean_sheet_name(name, idx):
    bad = re.sub(r'[:\\/?*\[\]]', "_", str(name or "").strip())
    return (bad or f"Sheet{idx + 1}")[:31]


def _unique_sheet_names(sheets):
    """시트 이름 목록. 같은 이름이 둘이면(대소문자 안 가림) 엑셀이 파일을 '복구'하므로 뒤엣것에 (2) 를 붙임."""
    out, seen = [], set()
    for i, sh in enumerate(sheets):
        base = name = _clean_sheet_name(sh.get("name"), i)
        n = 2
        while name.lower() in seen:
            tail = f" ({n})"
            name, n = base[:31 - len(tail)] + tail, n + 1
        seen.add(name.lower())
        out.append(name)
    return out


def _cell_xml_blank(ref, val, style_idx=0):
    s_attr = f' s="{style_idx}"' if style_idx else ""
    if val is None or val == "":
        return f'<c r="{ref}"{s_attr}/>' if style_idx else ""
    s = str(val)
    if s.startswith("=") and len(s) > 1:
        return f'<c r="{ref}"{s_attr}><f>{escape(s[1:])}</f></c>'
    if _NUM_RE.match(s) and not (len(s) > 1 and s.startswith("0") and not s.startswith("0.")):
        return f'<c r="{ref}"{s_attr}><v>{s}</v></c>'
    return f'<c r="{ref}"{s_attr} t="inlineStr"><is><t xml:space="preserve">{escape(s)}</t></is></c>'


def _norm_hex6(color):
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(color or "").strip())
    return m.group(1).upper() if m else None


def write_blank(sheets):
    """새 엑셀(빈 문서)용 .xlsx 바이트를 표준 라이브러리만으로 만듭니다 (굵게·맞춤·배경색·열 너비·병합 지원)."""
    if not sheets:
        sheets = [{"name": "Sheet1", "rows": [[""]]}]

    # 동적 스타일 표: fills[0]=none, fills[1]=gray125, 이후 사용자 배경색; fonts[0]=보통, fonts[1]=굵게
    fill_list = [None, "gray125"]
    fill_idx = {}
    xf_list = [(0, 0, None)]   # (fontId, fillId, align)
    xf_map = {(0, 0, None): 0}

    def get_xf(bold, fill_hex, align):
        fid = 1 if bold else 0
        hex6 = _norm_hex6(fill_hex)
        if hex6:
            if hex6 not in fill_idx:
                fill_idx[hex6] = len(fill_list)
                fill_list.append(hex6)
            flid = fill_idx[hex6]
        else:
            flid = 0
        al = align if align in ("center", "right", "left") else None
        key = (fid, flid, al)
        if key not in xf_map:
            xf_map[key] = len(xf_list)
            xf_list.append(key)
        return xf_map[key]

    ct_sheets, wb_sheets, wb_rels, sheet_xmls = [], [], [], []
    names = _unique_sheet_names(sheets)
    for i, sh in enumerate(sheets):
        sid = i + 1
        name = names[i]
        rows = sh.get("rows") or []
        merges = sh.get("merges") or []
        sh_fills = sh.get("fills") or {}
        sh_styles = sh.get("styles") or {}
        sh_cols = sh.get("cols") or {}

        col_items = []
        for k, w in sorted(sh_cols.items(), key=lambda kv: int(kv[0]) if str(kv[0]).isdigit() else 9999):
            if str(k).isdigit():
                try:
                    wf = float(w)
                except (TypeError, ValueError):
                    continue
                if wf > 0:
                    c1 = int(k) + 1
                    col_items.append(f'<col min="{c1}" max="{c1}" width="{wf:.2f}" customWidth="1"/>')
        cols_xml = f'<cols>{"".join(col_items)}</cols>' if col_items else ""

        row_xml = []
        for r_idx, row in enumerate(rows):
            if not isinstance(row, list):
                continue
            cells = []
            for c_idx, val in enumerate(row):
                key = f"{r_idx},{c_idx}"
                st = sh_styles.get(key) or {}
                fl = sh_fills.get(key)
                sidx = get_xf(bool(st.get("b")), fl, st.get("a")) if (st or fl) else 0
                cxml = _cell_xml_blank(f"{col_letter(c_idx)}{r_idx + 1}", val, sidx)
                if cxml:
                    cells.append(cxml)
            if cells:
                row_xml.append(f'<row r="{r_idx + 1}">{"".join(cells)}</row>')

        merge_xml = ""
        if merges:
            items = []
            for m in merges:
                if len(m) == 4:
                    r1, c1, r2, c2 = m
                    items.append(f'<mergeCell ref="{col_letter(c1)}{r1 + 1}:{col_letter(c2)}{r2 + 1}"/>')
            if items:
                merge_xml = f'<mergeCells count="{len(items)}">{"".join(items)}</mergeCells>'

        sxml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            f'{cols_xml}<sheetData>{"".join(row_xml)}</sheetData>{merge_xml}'
            '</worksheet>'
        )
        sheet_xmls.append((f"xl/worksheets/sheet{sid}.xml", sxml))
        ct_sheets.append(
            f'<Override PartName="/xl/worksheets/sheet{sid}.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        )
        wb_sheets.append(f'<sheet name="{escape(name, {chr(34): "&quot;"})}" sheetId="{sid}" r:id="rId{sid}"/>')
        wb_rels.append(
            f'<Relationship Id="rId{sid}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
            f'Target="worksheets/sheet{sid}.xml"/>'
        )

    fills_xml = [
        '<fill><patternFill patternType="none"/></fill>',
        '<fill><patternFill patternType="gray125"/></fill>',
    ]
    for hex6 in fill_list[2:]:
        fills_xml.append(f'<fill><patternFill patternType="solid"><fgColor rgb="FF{hex6}"/></patternFill></fill>')

    xfs_xml = []
    for fid, flid, al in xf_list:
        attrs = f'numFmtId="0" fontId="{fid}" fillId="{flid}" borderId="0" xfId="0"'
        if fid:
            attrs += ' applyFont="1"'
        if flid:
            attrs += ' applyFill="1"'
        if al:
            xfs_xml.append(f'<xf {attrs} applyAlignment="1"><alignment horizontal="{al}"/></xf>')
        else:
            xfs_xml.append(f'<xf {attrs}/>')

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/styles.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        f'{"".join(ct_sheets)}'
        '</Types>'
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/>'
        '</Relationships>'
    )
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<sheets>{"".join(wb_sheets)}</sheets>'
        '<calcPr fullCalcOnLoad="1"/>'
        '</workbook>'
    )
    wb_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f'{"".join(wb_rels)}'
        f'<Relationship Id="rId{len(sheets) + 1}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>'
        '</Relationships>'
    )
    styles = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font>'
        '<font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts>'
        f'<fills count="{len(fills_xml)}">{"".join(fills_xml)}</fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        f'<cellXfs count="{len(xfs_xml)}">{"".join(xfs_xml)}</cellXfs>'
        '</styleSheet>'
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types.encode("utf-8"))
        z.writestr("_rels/.rels", root_rels.encode("utf-8"))
        z.writestr("xl/workbook.xml", workbook.encode("utf-8"))
        z.writestr("xl/_rels/workbook.xml.rels", wb_rels_xml.encode("utf-8"))
        z.writestr("xl/styles.xml", styles.encode("utf-8"))
        for path, sxml in sheet_xmls:
            z.writestr(path, sxml.encode("utf-8"))
    return buf.getvalue()
