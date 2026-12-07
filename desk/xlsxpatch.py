"""엑셀(.xlsx) 원본 서식 보존 고쳐 쓰기 (표준 라이브러리만 사용).

- 원본 ZIP 의 나머지 항목(styles.xml·그림·차트·인쇄 설정·고치지 않은 시트 등)은 바이트 그대로 복사합니다.
- 시트 XML 은 ElementTree 로 다시 직렬화하지 않고 문자열/정규식으로 바뀐 칸만 바꿔 끼워
  mc:Ignorable="x14ac"·접두어(<x:c>) 같은 선언이 깨지지 않게 합니다.
- 수식 다시 계산을 위해 xl/calcChain.xml 을 빼고 workbook.xml 의 <calcPr fullCalcOnLoad="1"/> 을 넣습니다.
"""

import io
import re
import zipfile
from xml.sax.saxutils import escape

from . import safezip
from .xlsx import XlsxError, col_index
from .xlsxedit import _NUM_RE, _read_styles, col_letter, serial_from_date

_CALC_CHAIN_PART = "xl/calcChain.xml"


def _tag_prefix(xml_text, local_name):
    """<{prefix}{local_name} 에서 접두어('' 또는 'x:')를 찾습니다."""
    m = re.search(rf"<((?:[A-Za-z_][\w.-]*:)?){local_name}\b", xml_text)
    return m.group(1) if m else ""


def _is_locked_cell(cell_xml, prefix):
    """공유 수식(t="shared")·배열 수식(t="array") 칸은 고치면 다른 칸이 깨지므로 잠금."""
    p = re.escape(prefix)
    for m in re.finditer(rf"<{p}f\b([^>]*)>", cell_xml):
        attrs = m.group(1)
        tm = re.search(r"""\bt\s*=\s*["']([^"']+)["']""", attrs)
        if tm and tm.group(1).lower() in ("shared", "array"):
            return True
    return False


def _extract_style_id(cell_open_tag):
    m = re.search(r"""\bs\s*=\s*["'](\d+)["']""", cell_open_tag)
    return int(m.group(1)) if m else None


def _build_cell_xml(prefix, ref, val, style_id, is_date):
    """바뀐 칸 하나의 XML 을 만듭니다. 기존 s(서식 번호)는 유지."""
    p = prefix
    s_attr = f' s="{style_id}"' if style_id is not None else ""
    if val is None or val == "":
        return f'<{p}c r="{ref}"{s_attr}/>'
    s = str(val)
    if s.startswith("=") and len(s) > 1:
        return f'<{p}c r="{ref}"{s_attr}><{p}f>{escape(s[1:])}</{p}f></{p}c>'
    if is_date:
        serial = serial_from_date(s)
        if serial is not None:
            return f'<{p}c r="{ref}"{s_attr}><{p}v>{serial}</{p}v></{p}c>'
    if _NUM_RE.match(s) and not (len(s) > 1 and s.startswith("0") and not s.startswith("0.")):
        return f'<{p}c r="{ref}"{s_attr}><{p}v>{s}</{p}v></{p}c>'
    return f'<{p}c r="{ref}"{s_attr} t="inlineStr"><{p}is><{p}t xml:space="preserve">{escape(s)}</{p}t></{p}is></{p}c>'


def _patch_row_xml(row_open, row_inner, row_num_1, row_diffs, prefix, date_style_ids):
    """한 줄(<row>) 안의 바뀐 칸만 교체·끼워 넣기. 줄의 spans 속성은 지움."""
    p = re.escape(prefix)
    clean_open = re.sub(r"""\s+spans\s*=\s*(?:"[^"]*"|'[^']*')""", "", row_open)
    if clean_open.endswith("/>"):
        clean_open = clean_open[:-2] + ">"

    cell_rx = re.compile(rf"(<{p}c\b[^>]*?)(?:/>|>(.*?)</{p}c>)", re.S)
    cells = []
    pos = 0
    for m in cell_rx.finditer(row_inner):
        if m.start() > pos:
            # 드물게 칸 사이 공백이 있으면 유지하지 않아도 되지만 순서만 지킴
            pass
        open_tag = m.group(1)
        full_xml = m.group(0)
        rm = re.search(r"""\br\s*=\s*["']([A-Z]+\d+)["']""", open_tag)
        if rm:
            _, c_idx = col_index(rm.group(1))
        else:
            c_idx = len(cells)
        cells.append([c_idx, open_tag, full_xml])
        pos = m.end()

    by_col = {c[0]: idx for idx, c in enumerate(cells)}
    for c_idx, val in sorted(row_diffs.items()):
        ref = f"{col_letter(c_idx)}{row_num_1}"
        if c_idx in by_col:
            item = cells[by_col[c_idx]]
            if _is_locked_cell(item[2], prefix):
                raise XlsxError(f"이 칸({ref})은 엑셀에서 고쳐 주세요")
            sid = _extract_style_id(item[1])
            is_date = sid in date_style_ids if sid is not None else False
            item[2] = _build_cell_xml(prefix, ref, val, sid, is_date)
        else:
            new_xml = _build_cell_xml(prefix, ref, val, None, False)
            cells.append([c_idx, "", new_xml])

    cells.sort(key=lambda x: x[0])
    body = "".join(x[2] for x in cells)
    return f"{clean_open}{body}</{prefix}row>"


def _patch_sheet_xml(sheet_xml, sheet_diffs, date_style_ids):
    """시트 XML 문자열에서 sheet_diffs({(r0, c0): val}) 칸만 바꿔 끼웁니다."""
    if not sheet_diffs:
        return sheet_xml
    prefix = _tag_prefix(sheet_xml, "sheetData")
    p = re.escape(prefix)

    # 빈 <sheetData/> 처리
    sd_empty = re.search(rf"<{p}sheetData\b[^>]*/>", sheet_xml)
    if sd_empty:
        by_row = {}
        for (r0, c0), val in sheet_diffs.items():
            by_row.setdefault(r0 + 1, {})[c0] = val
        new_rows = []
        for r1 in sorted(by_row):
            new_rows.append(_patch_row_xml(f'<{prefix}row r="{r1}">', "", r1, by_row[r1], prefix, date_style_ids))
        rep = f"<{prefix}sheetData>{''.join(new_rows)}</{prefix}sheetData>"
        return sheet_xml[:sd_empty.start()] + rep + sheet_xml[sd_empty.end():]

    sd_m = re.search(rf"(<{p}sheetData\b[^>]*>)(.*?)(</{p}sheetData>)", sheet_xml, re.S)
    if not sd_m:
        raise XlsxError("시트 모양을 읽을 수 없습니다(sheetData 없음)")

    by_row = {}
    for (r0, c0), val in sheet_diffs.items():
        by_row.setdefault(r0 + 1, {})[c0] = val

    sd_inner = sd_m.group(2)
    row_rx = re.compile(rf"(<{p}row\b[^>]*?)(?:/>|>(.*?)</{p}row>)", re.S)
    rows = []
    for m in row_rx.finditer(sd_inner):
        open_tag = m.group(1)
        inner = m.group(2) or ""
        rm = re.search(r"""\br\s*=\s*["'](\d+)["']""", open_tag)
        r1 = int(rm.group(1)) if rm else (rows[-1][0] + 1 if rows else 1)
        rows.append([r1, open_tag, inner, m.group(0)])

    by_rnum = {item[0]: idx for idx, item in enumerate(rows)}
    for r1, rdiffs in sorted(by_row.items()):
        if r1 in by_rnum:
            item = rows[by_rnum[r1]]
            open_full = item[1] + ("/>" if item[3].endswith("/>") else ">")
            item[3] = _patch_row_xml(open_full, item[2], r1, rdiffs, prefix, date_style_ids)
        else:
            new_row = _patch_row_xml(f'<{prefix}row r="{r1}">', "", r1, rdiffs, prefix, date_style_ids)
            rows.append([r1, "", "", new_row])

    rows.sort(key=lambda x: x[0])
    new_sd = sd_m.group(1) + "".join(x[3] for x in rows) + sd_m.group(3)
    return sheet_xml[:sd_m.start()] + new_sd + sheet_xml[sd_m.end():]


def _patch_workbook_calc(wb_xml):
    """workbook.xml 의 <calcPr> 에 fullCalcOnLoad="1" 을 넣거나 스키마 순서에 맞게 추가."""
    prefix = _tag_prefix(wb_xml, "workbook")
    p = re.escape(prefix)
    cp_rx = re.compile(rf"<{p}calcPr\b([^>]*?)(/?)>")
    m = cp_rx.search(wb_xml)
    if m:
        attrs, slash = m.group(1), m.group(2)
        if re.search(r"""\bfullCalcOnLoad\s*=""", attrs):
            attrs = re.sub(r"""\bfullCalcOnLoad\s*=\s*(?:"[^"]*"|'[^']*')""", 'fullCalcOnLoad="1"', attrs)
        else:
            attrs = attrs + ' fullCalcOnLoad="1"'
        rep = f"<{prefix}calcPr{attrs}{slash}>"
        return wb_xml[:m.start()] + rep + wb_xml[m.end():]

    tag = f'<{prefix}calcPr fullCalcOnLoad="1"/>'
    # OOXML 스키마 순서: definedNames 뒤, 아래 태그들 앞
    after_tags = (
        "oleSize", "customWorkbookViews", "pivotCaches", "smartTagPr",
        "smartTagTypes", "webPublishing", "fileRecoveryPr", "webPublishObjects", "extLst",
    )
    anchor_rx = re.compile(rf"<{p}(?:{'|'.join(after_tags)})\b|</{p}workbook>")
    am = anchor_rx.search(wb_xml)
    if am:
        return wb_xml[:am.start()] + tag + wb_xml[am.start():]
    return wb_xml


def _strip_calc_chain_ct(ct_xml):
    return re.sub(r"""<Override\b[^>]*PartName\s*=\s*["']/xl/calcChain\.xml["'][^>]*/>""", "", ct_xml, flags=re.I)


def _strip_calc_chain_rels(rels_xml):
    return re.sub(r"""<Relationship\b[^>]*Target\s*=\s*["'][^"']*calcChain\.xml["'][^>]*/>""", "", rels_xml, flags=re.I)


def patch(orig_bytes, diffs):
    """원본 .xlsx 바이트에 diffs([{part, r, c, v}])만 적용한 새 .xlsx 바이트를 돌려줍니다."""
    try:
        zin = zipfile.ZipFile(safezip.as_file(orig_bytes))
    except zipfile.BadZipFile:
        raise XlsxError("원본 엑셀(.xlsx) 파일을 읽을 수 없습니다")

    names = set(zin.namelist())
    xf_styles = _read_styles(zin, names)
    date_style_ids = {idx for idx, xf in enumerate(xf_styles) if xf.get("date")}

    by_part = {}
    for d in diffs or []:
        part = str(d.get("part") or "").lstrip("/")
        if not part or part not in names:
            raise XlsxError(f"없는 시트입니다: {part}")
        r = int(d["r"])
        c = int(d["c"])
        if r < 0 or c < 0:
            raise XlsxError("칸 번호가 잘못되었습니다")
        by_part.setdefault(part, {})[(r, c)] = "" if d.get("v") is None else str(d.get("v"))

    patched_parts = {}
    for part, sdiffs in by_part.items():
        raw = safezip.read(zin, part, XlsxError).decode("utf-8")
        patched_parts[part] = _patch_sheet_xml(raw, sdiffs, date_style_ids).encode("utf-8")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zout:
        for info in zin.infolist():
            fn = info.filename
            if fn.lower() == _CALC_CHAIN_PART.lower():
                continue
            if fn in patched_parts:
                data = patched_parts[fn]
            elif fn == "xl/workbook.xml":
                raw = safezip.read(zin, fn, XlsxError).decode("utf-8")
                data = _patch_workbook_calc(raw).encode("utf-8")
            elif fn == "[Content_Types].xml":
                raw = safezip.read(zin, fn, XlsxError).decode("utf-8")
                data = _strip_calc_chain_ct(raw).encode("utf-8")
            elif fn == "xl/_rels/workbook.xml.rels":
                raw = safezip.read(zin, fn, XlsxError).decode("utf-8")
                data = _strip_calc_chain_rels(raw).encode("utf-8")
            else:
                # 나머지 항목은 바이트 그대로 복사 (서식·그림·차트·인쇄 설정 보존)
                data = zin.read(fn)
            new_info = zipfile.ZipInfo(filename=info.filename, date_time=info.date_time)
            new_info.compress_type = info.compress_type
            new_info.external_attr = info.external_attr
            zout.writestr(new_info, data)
    return buf.getvalue()
