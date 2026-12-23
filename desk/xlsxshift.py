"""엑셀 편집기 X6 — 기존 엑셀 파일에 줄·열 넣기/지우기 (원본 ZIP 의 나머지는 바이트 그대로).

12-11 검토 10: '허용 목록' 방식. 이 시트에 표·피벗·메모·컨트롤·OLE·x14 확장 서식·배열 수식·시트 보호가 있거나,
어느 수식이든 여러 시트 주소(Sheet1:Sheet3!A1)를 쓰거나, 피벗이 이 시트를 읽으면 막고 알림.
함께 미는 것: 이 시트(desk/xlsxshiftsheet.py), 다른 시트 수식·조건부 서식·유효성 수식, 이름(인쇄 영역·제목),
차트 범위(<c:f>), 그림·도형 자리(drawing 의 from/to). 공유 수식은 먼저 낱개로 풂.
"""

import io
import posixpath
import re
import zipfile

from . import safezip, xlsxformula
from .cleantext import escape
from .xlsx import XlsxError, col_index
from .xlsxrefshift import MAX_COL, MAX_ROW, has_3d, move, sheet_key, shift_formula
from .xlsxshiftsheet import _get, map_formulas, shift_sheet

_BLOCK_RELS = {
    "table": "표(엑셀 '표' 기능)", "pivotTable": "피벗 표", "comments": "메모", "threadedComment": "메모",
    "vmlDrawing": "메모·컨트롤", "ctrlProp": "단추·확인란 컨트롤", "oleObject": "OLE 개체", "slicer": "슬라이서",
    "queryTable": "외부 데이터 연결",
}
_BLOCK_TAGS = {"tableParts": "표(엑셀 '표' 기능)", "legacyDrawing": "메모", "controls": "단추·확인란 컨트롤", "oleObjects": "OLE 개체"}
_BLOCK_EXT = re.compile(r"x14:conditionalFormatting|x14:dataValidation|x14:sparklineGroup|x14:slicerList|xm:sqref")


def _prefix(xml, local):
    m = re.search(rf"<((?:[A-Za-z_][\w.-]*:)?){local}\b", xml)
    return m.group(1) if m else ""


def _rels(files, part):
    d, f = posixpath.split(part)
    raw = files.get(f"{d}/_rels/{f}.rels")
    out = []
    for m in re.finditer(rb"<Relationship\b[^>]*>", raw or b""):
        tag = m.group(0).decode("utf-8")
        typ, target = _get(tag, "Type") or "", _get(tag, "Target") or ""
        if (_get(tag, "TargetMode") or "") == "External":
            out.append((typ.rsplit("/", 1)[-1], None))
            continue
        path = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join(d, target))
        out.append((typ.rsplit("/", 1)[-1], path))
    return out


def _sheets(files):
    """[(시트 이름, 경로)] workbook 차례대로."""
    wb = files["xl/workbook.xml"].decode("utf-8")
    rels = {}
    for m in re.finditer(rb"<Relationship\b[^>]*>", files.get("xl/_rels/workbook.xml.rels", b"")):
        tag = m.group(0).decode("utf-8")
        t = _get(tag, "Target") or ""
        rels[_get(tag, "Id")] = t.lstrip("/") if t.startswith("/") else posixpath.normpath(posixpath.join("xl", t))
    out = []
    for m in re.finditer(r"<(?:\w+:)?sheet\b[^>]*>", wb):
        tag = m.group(0)
        r = next((v for k, v in re.findall(r'([\w:]+)\s*=\s*"([^"]*)"', tag) if k.endswith(":id")), None)
        name = (_get(tag, "name") or "").replace("&amp;", "&").replace("&apos;", "'").replace("&quot;", '"').replace("&lt;", "<").replace("&gt;", ">")
        out.append((name, rels.get(r)))
    return out


def _formula_texts(xml):
    return re.findall(r"<(?:\w+:)?(?:f|formula|formula1|formula2|definedName)\b[^>]*>(.*?)</", xml, re.S)


def _check(files, sheets, part, name, axis, n):
    xml = files[part].decode("utf-8")
    p = re.escape(_prefix(xml, "worksheet"))
    for typ, _ in _rels(files, part):
        if typ in _BLOCK_RELS:
            raise XlsxError(f"이 시트에 {_BLOCK_RELS[typ]}이(가) 있어 줄·열을 넣고 지울 수 없어요. 엑셀에서 해 주세요")
    for tag, label in _BLOCK_TAGS.items():
        if re.search(rf"<{p}{tag}\b", xml):
            raise XlsxError(f"이 시트에 {label}이(가) 있어 줄·열을 넣고 지울 수 없어요. 엑셀에서 해 주세요")
    if _BLOCK_EXT.search(xml):
        raise XlsxError("이 시트에 새 엑셀의 확장 서식(조건부 서식·유효성·스파크라인)이 있어 줄·열을 넣고 지울 수 없어요. 엑셀에서 해 주세요")
    if re.search(rf'<{p}f\b[^>]*\bt\s*=\s*"(?:array|dataTable)"', xml):
        raise XlsxError("이 시트에 배열 수식(또는 데이터 표)이 있어 줄·열을 넣고 지울 수 없어요. 엑셀에서 해 주세요")
    prot = re.search(rf"<{p}sheetProtection\b[^>]*>", xml)
    if prot and (_get(prot.group(0), "sheet") or "") in ("1", "true"):
        attr = {("row", True): "insertRows", ("row", False): "deleteRows", ("col", True): "insertColumns", ("col", False): "deleteColumns"}[(axis, n > 0)]
        if (_get(prot.group(0), attr) or "1") not in ("0", "false"):
            raise XlsxError("시트 보호가 걸려 있어 줄·열을 넣고 지울 수 없어요 (엑셀도 같아요)")
    for path in [x for _, x in sheets if x in files] + ["xl/workbook.xml"]:
        if any(has_3d(t) for t in _formula_texts(files[path].decode("utf-8"))):
            raise XlsxError("여러 시트를 한꺼번에 가리키는 수식(Sheet1:Sheet3!A1)이 있어 줄·열을 넣고 지울 수 없어요. 엑셀에서 해 주세요")
    key = sheet_key(name)
    for fn, raw in files.items():
        if fn.startswith("xl/pivotCache/pivotCacheDefinition") and fn.endswith(".xml"):
            m = re.search(rb"<(?:\w+:)?worksheetSource\b[^>]*>", raw)
            if m and sheet_key(_get(m.group(0).decode("utf-8"), "sheet") or "") == key:
                raise XlsxError("다른 곳의 피벗 표가 이 시트를 읽고 있어 줄·열을 넣고 지울 수 없어요. 엑셀에서 해 주세요")


def _unshare_all(xml, p, only_if=None):
    """시트 안 공유 수식 묶음을 모두 낱개 수식으로 (only_if: 마스터 글에 이 낱말이 있을 때만)."""
    if "shared" not in xml or (only_if and only_if.casefold() not in xml.casefold()):
        return xml
    targets = {col_index(r) for r in re.findall(rf'<{re.escape(p)}c\b[^>]*?\br\s*=\s*"([A-Z]+\d+)"', xml)}
    return xlsxformula.unshare(xml, p, targets) if targets else xml


def _shift_drawing(xml, axis, at, n):
    tag, limit = ("row", MAX_ROW) if axis == "row" else ("col", MAX_COL)

    def num(x):
        j = move(int(x.group(3)), at, n, limit)
        return f"{x.group(1)}{at if j is None else j}{x.group(4)}"   # 지운 줄에 있던 그림은 그 자리로 당김

    def anchor(m):
        inner = re.sub(rf"(<((?:\w+:)?){tag}>)(\d+)(</\2{tag}>)", num, m.group(3))
        return f"<{m.group(1)}{m.group(2)}>{inner}</{m.group(1)}{m.group(2)}>"

    return re.sub(r"<((?:\w+:)?)(from|to)>(.*?)</\1\2>", anchor, xml, flags=re.S)


def _apply_one(files, op):
    part = str(op.get("part") or "").lstrip("/")
    axis = op.get("axis")
    try:
        at, n = int(op.get("at")), int(op.get("n"))
    except (TypeError, ValueError):
        raise XlsxError("줄·열 넣기 자료가 잘못되었습니다")
    if part not in files or axis not in ("row", "col") or not n or at < 0 or abs(n) > 1000 or at > (MAX_ROW if axis == "row" else MAX_COL):
        raise XlsxError("줄·열 넣기 자료가 잘못되었습니다")
    sheets = _sheets(files)
    name = next((nm for nm, path in sheets if path == part), None)
    if name is None:
        raise XlsxError(f"없는 시트입니다: {part}")
    _check(files, sheets, part, name, axis, n)
    for _, path in sheets:
        if path not in files:
            continue
        xml = files[path].decode("utf-8")
        p = _prefix(xml, "worksheet")
        if path == part:
            xml = shift_sheet(_unshare_all(xml, p), p, name, axis, at, n)
        else:
            xml = _unshare_all(xml, p, only_if=name)
            xml = map_formulas(xml, p, lambda t: shift_formula(t, name, False, axis, at, n))
        files[path] = xml.encode("utf-8")
    wb = files["xl/workbook.xml"].decode("utf-8")
    files["xl/workbook.xml"] = _map_text(wb, "definedName", lambda t: shift_formula(t, name, False, axis, at, n)).encode("utf-8")
    for fn in list(files):
        if fn.startswith("xl/charts/") and fn.endswith(".xml"):
            raw = files[fn].decode("utf-8")
            new = _map_text(raw, "f", lambda t: shift_formula(t, name, False, axis, at, n))
            if new != raw:
                files[fn] = new.encode("utf-8")
    for typ, path in _rels(files, part):
        if typ == "drawing" and path in files:
            files[path] = _shift_drawing(files[path].decode("utf-8"), axis, at, n).encode("utf-8")


def _map_text(xml, local, fn):
    from xml.sax.saxutils import unescape
    unesc = {"&quot;": '"', "&apos;": "'"}

    def one(m):
        t = unescape(m.group(3), unesc)
        new = fn(t)
        return m.group(0) if new == t else f"{m.group(1)}{escape(new)}</{m.group(2)}{local}>"

    return re.sub(rf"(<((?:\w+:)?){local}\b[^>]*>)(.*?)</\2{local}>", one, xml, flags=re.S)


def apply_ops(data, ops):
    """원본 .xlsx 바이트에 줄·열 넣기/지우기 동작 목록(ops: [{part, axis:'row'|'col', at, n}])을 차례로 적용."""
    if not ops:
        return data
    if not isinstance(ops, list) or len(ops) > 200:
        raise XlsxError("줄·열 넣기 자료가 잘못되었습니다")
    try:
        zin = zipfile.ZipFile(safezip.as_file(data))
    except zipfile.BadZipFile:
        raise XlsxError("원본 엑셀(.xlsx) 파일을 읽을 수 없습니다")
    infos = zin.infolist()
    files = {i.filename: safezip.read(zin, i.filename, XlsxError) for i in infos}
    for op in ops:
        if not isinstance(op, dict):
            raise XlsxError("줄·열 넣기 자료가 잘못되었습니다")
        _apply_one(files, op)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zout:
        for info in infos:
            ni = zipfile.ZipInfo(filename=info.filename, date_time=info.date_time)
            ni.compress_type, ni.external_attr = info.compress_type, info.external_attr
            zout.writestr(ni, files[info.filename])
    return buf.getvalue()
