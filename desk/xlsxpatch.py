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
from . import xlsxformula, xlsxlayout, xlsxshift, xlsxstyle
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


_ERRORS = {"#DIV/0!", "#N/A", "#VALUE!", "#REF!", "#NUM!", "#NAME?", "#NULL!"}


def _cached_parts(cv):
    """화면이 계산한 수식 값 → (t 속성, <v> 글). 숫자는 그대로, 글(빈 글도)은 t="str", 모르면 None (X5 검토 7)."""
    if cv is None:
        return None
    s = str(cv)
    if s in _ERRORS:
        return (' t="e"', s)
    if s in ("TRUE", "FALSE"):
        return (' t="b"', "1" if s == "TRUE" else "0")
    if _NUM_RE.match(s):
        return ("", s)
    return (' t="str"', escape(s))


def _set_cached(cell_xml, prefix, cv):
    """수식 칸의 계산값(<v>)만 바꿈 — 수식·서식은 그대로. 수식 칸이 아니거나 값을 모르면 그대로."""
    p = re.escape(prefix)
    parts = _cached_parts(cv)
    if parts is None or not re.search(rf"<{p}f\b", cell_xml):
        return cell_xml
    m = re.match(rf"(<{p}c\b[^>]*?)>(.*)</{p}c>$", cell_xml, re.S)
    if not m:
        return cell_xml
    head = re.sub(r"""\s+t\s*=\s*(?:"[^"]*"|'[^']*')""", "", m.group(1)) + parts[0]
    body = re.sub(rf"<{p}v\b[^>]*?(?:/>|>.*?</{p}v>)", "", m.group(2), flags=re.S)
    fm = re.search(rf"<{p}f\b[^>]*?(?:/>|>.*?</{p}f>)", body, re.S)
    body = body[:fm.end()] + f"<{prefix}v>{parts[1]}</{prefix}v>" + body[fm.end():]
    return f"{head}>{body}</{prefix}c>"


def _build_cell_xml(prefix, ref, val, style_id, is_date, cv=None):
    """바뀐 칸 하나의 XML 을 만듭니다. 기존 s(서식 번호)는 유지. 수식이면 화면이 계산한 값(cv)도 <v> 로."""
    p = prefix
    s_attr = f' s="{style_id}"' if style_id is not None else ""
    if val is None or val == "":
        return f'<{p}c r="{ref}"{s_attr}/>'
    s = str(val)
    if s.startswith("=") and len(s) > 1:
        parts = _cached_parts(cv)
        t_attr, v_xml = (parts[0], f"<{p}v>{parts[1]}</{p}v>") if parts else ("", "")
        return f'<{p}c r="{ref}"{s_attr}{t_attr}><{p}f>{escape(s[1:])}</{p}f>{v_xml}</{p}c>'
    if is_date:
        serial = serial_from_date(s)
        if serial is not None:
            return f'<{p}c r="{ref}"{s_attr}><{p}v>{serial}</{p}v></{p}c>'
    if s in ("TRUE", "FALSE"):
        return f'<{p}c r="{ref}"{s_attr} t="b"><{p}v>{int(s == "TRUE")}</{p}v></{p}c>'
    if _NUM_RE.match(s) and not (len(s) > 1 and s.startswith("0") and not s.startswith("0.")):
        return f'<{p}c r="{ref}"{s_attr}><{p}v>{s}</{p}v></{p}c>'
    return f'<{p}c r="{ref}"{s_attr} t="inlineStr"><{p}is><{p}t xml:space="preserve">{escape(s)}</{p}t></{p}is></{p}c>'


def _set_style(cell_xml, prefix, style_id):
    """칸 XML 의 s 속성만 바꿈(값·수식은 그대로)."""
    m = re.match(rf"<{re.escape(prefix)}c\b[^>]*?(?=/?>)", cell_xml)
    head = re.sub(r"""\s+s\s*=\s*(?:"[^"]*"|'[^']*')""", "", m.group(0))
    s_attr = f' s="{style_id}"' if style_id else ""
    # r 다음 자리에 s
    head = re.sub(r"""(\br\s*=\s*(?:"[^"]*"|'[^']*'))""", lambda x: x.group(1) + s_attr, head, count=1)
    return head + cell_xml[m.end():]


def _col_styles(sheet_xml, prefix):
    """<cols> 의 열 서식 번호 {열(0부터): s} — 없던 칸에 값·서식을 넣을 때 바탕으로 씀(검토 5)."""
    out = {}
    p = re.escape(prefix)
    for m in re.finditer(rf"<{p}col\b([^>]*)/?>", sheet_xml):
        a = dict(re.findall(r'(\w+)\s*=\s*"([^"]*)"', m.group(1)))
        if a.get("style", "0") not in ("", "0") and a.get("min", "").isdigit() and a.get("max", "").isdigit():
            for c in range(int(a["min"]) - 1, min(int(a["max"]), 16384)):
                out[c] = int(a["style"])
    return out


def _derive(styler, sid, fmt):
    """바꾼 서식(fmt)을 칸의 서식 번호에 더함. fmt 의 xf 는 바탕 번호를 바꿈(X4 정렬: 다른 칸 서식을 옮겨 옴)."""
    if "xf" in fmt:
        try:
            base = int(fmt["xf"])
        except (TypeError, ValueError):
            raise XlsxError("서식 번호가 잘못되었습니다")
        if not 0 <= base < len(styler.lists["cellXfs"]):
            raise XlsxError("없는 서식 번호입니다")
        props = {k: v for k, v in fmt.items() if k != "xf"}
        return styler.derive(base, props) if props else base
    return styler.derive(sid, fmt)


def _patch_row_xml(row_open, row_inner, row_num_1, row_diffs, prefix, ctx):
    """한 줄(<row>) 안의 바뀐 칸만 교체·끼워 넣기. 줄의 spans 속성은 지움.
    row_diffs: {열: {"v": 값?, "fmt": {…}?}}, ctx: is_date(s)·styler·열 서식."""
    p = re.escape(prefix)
    clean_open = re.sub(r"""\s+spans\s*=\s*(?:"[^"]*"|'[^']*')""", "", row_open)
    if clean_open.endswith("/>"):
        clean_open = clean_open[:-2] + ">"
    ra = dict(re.findall(r'(\w+)\s*=\s*"([^"]*)"', clean_open))
    row_style = int(ra["s"]) if ra.get("s", "").isdigit() and ra.get("customFormat", "") in ("1", "true") else None

    cell_rx = re.compile(rf"(<{p}c\b[^>]*?)(?:/>|>(.*?)</{p}c>)", re.S)
    cells = []
    for m in cell_rx.finditer(row_inner):
        open_tag = m.group(1)
        rm = re.search(r"""\br\s*=\s*["']([A-Z]+\d+)["']""", open_tag)
        c_idx = col_index(rm.group(1))[1] if rm else len(cells)
        cells.append([c_idx, open_tag, m.group(0)])

    by_col = {c[0]: idx for idx, c in enumerate(cells)}
    for c_idx, ch in sorted(row_diffs.items()):
        ref = f"{col_letter(c_idx)}{row_num_1}"
        if set(ch) <= {"cv"} and c_idx not in by_col:
            continue   # 계산값만 온 없는 칸은 만들지 않음
        if c_idx in by_col:
            item = cells[by_col[c_idx]]
            if "v" in ch and _is_locked_cell(item[2], prefix):
                raise XlsxError(f"이 칸({ref})은 엑셀에서 고쳐 주세요")
            sid = _extract_style_id(item[1])
        else:
            item = None
            sid = row_style if row_style is not None else ctx["col_styles"].get(c_idx)
        new_sid = _derive(ctx["styler"], sid, ch["fmt"]) if ch.get("fmt") and ctx["styler"] else sid
        if "v" in ch:
            xml = _build_cell_xml(prefix, ref, ch["v"], new_sid, ctx["is_date"](new_sid), ch.get("cv"))
        elif item is not None:
            xml = _set_style(item[2], prefix, new_sid) if new_sid != sid else item[2]
            if "cv" in ch:
                xml = _set_cached(xml, prefix, ch["cv"])
        else:
            xml = f'<{prefix}c r="{ref}"' + (f' s="{new_sid}"' if new_sid else "") + "/>"
        if item is not None:
            item[2] = xml
        else:
            cells.append([c_idx, "", xml])

    cells.sort(key=lambda x: x[0])
    body = "".join(x[2] for x in cells)
    return f"{clean_open}{body}</{prefix}row>"


def _patch_sheet_xml(sheet_xml, sheet_diffs, ctx):
    """시트 XML 문자열에서 sheet_diffs({(r0, c0): {"v"?, "fmt"?}}) 칸만 바꿔 끼웁니다."""
    if not sheet_diffs:
        return sheet_xml
    prefix = _tag_prefix(sheet_xml, "sheetData")
    p = re.escape(prefix)
    # X5: 고친 칸이 공유 수식 묶음에 들면 그 묶음을 낱개 수식으로 풀어 씀(다른 칸이 깨지지 않게)
    sheet_xml = xlsxformula.unshare(sheet_xml, prefix, {k for k, ch in sheet_diffs.items() if "v" in ch})
    ctx = {**ctx, "col_styles": _col_styles(sheet_xml, prefix)}
    by_row = {}
    for (r0, c0), ch in sheet_diffs.items():
        by_row.setdefault(r0 + 1, {})[c0] = ch

    # 빈 <sheetData/> 처리
    sd_empty = re.search(rf"<{p}sheetData\b[^>]*/>", sheet_xml)
    if sd_empty:
        new_rows = [_patch_row_xml(f'<{prefix}row r="{r1}">', "", r1, by_row[r1], prefix, ctx) for r1 in sorted(by_row)]
        rep = f"<{prefix}sheetData>{''.join(new_rows)}</{prefix}sheetData>"
        return sheet_xml[:sd_empty.start()] + rep + sheet_xml[sd_empty.end():]

    sd_m = re.search(rf"(<{p}sheetData\b[^>]*>)(.*?)(</{p}sheetData>)", sheet_xml, re.S)
    if not sd_m:
        raise XlsxError("시트 모양을 읽을 수 없습니다(sheetData 없음)")

    row_rx = re.compile(rf"(<{p}row\b[^>]*?)(?:/>|>(.*?)</{p}row>)", re.S)
    rows = []
    for m in row_rx.finditer(sd_m.group(2)):
        open_tag = m.group(1)
        rm = re.search(r"""\br\s*=\s*["'](\d+)["']""", open_tag)
        r1 = int(rm.group(1)) if rm else (rows[-1][0] + 1 if rows else 1)
        rows.append([r1, open_tag, m.group(2) or "", m.group(0)])

    by_rnum = {item[0]: idx for idx, item in enumerate(rows)}
    for r1, rdiffs in sorted(by_row.items()):
        if r1 in by_rnum:
            item = rows[by_rnum[r1]]
            open_full = item[1] + ("/>" if item[3].endswith("/>") else ">")
            item[3] = _patch_row_xml(open_full, item[2], r1, rdiffs, prefix, ctx)
        else:
            rows.append([r1, "", "", _patch_row_xml(f'<{prefix}row r="{r1}">', "", r1, rdiffs, prefix, ctx)])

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


def patch(orig_bytes, diffs, layouts=None, ops=None):
    """원본 .xlsx 바이트에 diffs([{part, r, c, v}])와 모양 바꾸기 layouts([{part, cols?, rows?, freeze?, merges?}], X3)만
    적용한 새 .xlsx 바이트를 돌려줍니다. ops(X6 줄·열 넣기/지우기)는 맨 먼저 — diffs·layouts 는 민 뒤 자리 기준."""
    if ops:
        orig_bytes = xlsxshift.apply_ops(orig_bytes, ops)
    try:
        zin = zipfile.ZipFile(safezip.as_file(orig_bytes))
    except zipfile.BadZipFile:
        raise XlsxError("원본 엑셀(.xlsx) 파일을 읽을 수 없습니다")

    names = set(zin.namelist())
    xf_styles = _read_styles(zin, names)
    date_style_ids = {idx for idx, xf in enumerate(xf_styles) if xf.get("date")}

    by_part, any_fmt = {}, False
    for d in diffs or []:
        part = str(d.get("part") or "").lstrip("/")
        if not part or part not in names:
            raise XlsxError(f"없는 시트입니다: {part}")
        r = int(d["r"])
        c = int(d["c"])
        if r < 0 or c < 0:
            raise XlsxError("칸 번호가 잘못되었습니다")
        ch = by_part.setdefault(part, {}).setdefault((r, c), {})
        if "v" in d:
            ch["v"] = "" if d.get("v") is None else str(d.get("v"))
        if d.get("cv") is not None:
            ch["cv"] = str(d["cv"])
        if isinstance(d.get("fmt"), dict) and d["fmt"]:
            ch.setdefault("fmt", {}).update(d["fmt"])
            any_fmt = True

    styler = None
    if any_fmt and "xl/styles.xml" in names:
        styler = xlsxstyle.Styler(safezip.read(zin, "xl/styles.xml", XlsxError).decode("utf-8"))
    ctx = {"styler": styler, "is_date": (styler.is_date if styler else (lambda sid: sid in date_style_ids))}

    lay_by_part = {}
    for lay in layouts or []:
        part = str((lay or {}).get("part") or "").lstrip("/") if isinstance(lay, dict) else ""
        if not part or part not in names:
            raise XlsxError(f"없는 시트입니다: {part}")
        lay_by_part[part] = lay

    patched_parts = {}
    for part in [*by_part, *(x for x in lay_by_part if x not in by_part)]:
        xml = safezip.read(zin, part, XlsxError).decode("utf-8")
        if part in by_part:
            xml = _patch_sheet_xml(xml, by_part[part], ctx)
        if part in lay_by_part:
            xml = xlsxlayout.patch_layout(xml, _tag_prefix(xml, "worksheet"), lay_by_part[part])
        patched_parts[part] = xml.encode("utf-8")
    if styler and styler.changed:
        patched_parts["xl/styles.xml"] = styler.text().encode("utf-8")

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
