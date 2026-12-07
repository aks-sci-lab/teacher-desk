"""서버 API: 엑셀(.xlsx) 편집기 (0.6.167).

문서 작성 탭에서 엑셀 문서를 새로 만들거나 열어 수정·저장합니다.
- 열기: 업무 폴더(.xlsx), 만든 문서(data/documents), 내 PC에서 고른 .xlsx 파일.
- 저장: 원본은 절대 덮어쓰지 않음. 업무 폴더 파일은 같은 폴더에 '이름_고침.xlsx'(이미 _고침이면 이어 씀),
  새 엑셀·내 PC 파일은 '만든 문서' 폴더(data/documents)에 저장.
"""

from ..server import *  # noqa: F401,F403
from .. import xlsx as xlsx_mod
from .files import _folderdoc_dir

XLSX_EXTS = (".xlsx",)
MAX_XLSX_BYTES = 30 * 1024 * 1024
BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def _clean_stem(name):
    stem = Path(name or "새_엑셀").stem
    stem = BAD_NAME.sub("_", stem).strip(" .")[:80]
    return stem or "새_엑셀"


def _folder_xlsx(app, rel):
    from .. import filetags
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except Exception:
        base = app.config["folderdoc_folder"]
        need(bool(base), "업무 폴더가 설정되어 있지 않습니다")
        root = Path(base).resolve()
        p = (root / rel).resolve()
        try:
            p.relative_to(root)
        except ValueError:
            raise ApiError(400, "업무 폴더 밖의 파일은 열 수 없습니다")
        need(p.is_file(), "파일을 찾을 수 없습니다", 404)
    need(p.suffix.lower() in XLSX_EXTS, "엑셀(.xlsx) 파일만 열 수 있습니다")
    need(p.stat().st_size <= MAX_XLSX_BYTES, "엑셀 파일이 너무 큽니다 (30MB 초과)")
    return p


@api("GET", "/api/xlsxedit/file")
def get_xlsxedit_file(app, q, body):
    """?path=업무 폴더 상대 경로 또는 ?output=만든 문서 이름 → 시트 JSON."""
    if q.get("output"):
        try:
            p = folderdoc.output_path(_folderdoc_dir(app), q["output"])
        except folderdoc.FolderDocError as e:
            raise ApiError(404, str(e))
        need(p.suffix.lower() in XLSX_EXTS, "엑셀(.xlsx) 파일만 열 수 있습니다")
        try:
            sheets = xlsx_mod.read_editable(p.read_bytes())
        except xlsx_mod.XlsxError as e:
            raise ApiError(400, str(e))
        return {"name": p.name, "output": p.name, "sheets": sheets}

    rel = text_field(q.get("path"), "파일", 500, required=True)
    p = _folder_xlsx(app, rel)
    from .. import fileopened
    fileopened.record(app.db, rel, "app")
    try:
        sheets = xlsx_mod.read_editable(p.read_bytes())
    except xlsx_mod.XlsxError as e:
        raise ApiError(400, str(e))
    return {"name": p.name, "path": rel, "sheets": sheets}


@api("POST", "/api/xlsxedit/parse")
def post_xlsxedit_parse(app, q, body):
    """내 PC에서 고르거나 끌어 놓은 .xlsx 바이트 → 시트 JSON."""
    raw = body.get(RAW_KEY) if isinstance(body, dict) else body
    need(isinstance(raw, (bytes, bytearray)) and len(raw) > 0, "엑셀 파일이 비어 있습니다")
    need(len(raw) <= MAX_XLSX_BYTES, "엑셀 파일이 너무 큽니다 (30MB 초과)")
    try:
        sheets = xlsx_mod.read_editable(bytes(raw))
    except xlsx_mod.XlsxError as e:
        raise ApiError(400, str(e))
    name = text_field((body.get("name") if isinstance(body, dict) else None) or q.get("name"), "파일 이름", 200) or "엑셀_문서.xlsx"
    if not name.lower().endswith(".xlsx"):
        name += ".xlsx"
    return {"name": name, "sheets": sheets}


def _unique_path(directory, stem, ext=".xlsx", reuse_edited=False):
    if reuse_edited and re.search(r"_고침\d*$", stem):
        return directory / f"{stem}{ext}"
    cand = directory / f"{stem}{ext}"
    if not cand.exists():
        return cand
    n = 2
    while (directory / f"{stem}{n}{ext}").exists():
        n += 1
    return directory / f"{stem}{n}{ext}"


@api("POST", "/api/xlsxedit/save")
def post_xlsxedit_save(app, q, body):
    """시트 JSON → .xlsx 저장 (원본은 절대 덮어쓰지 않음)."""
    sheets = body.get("sheets")
    need(isinstance(sheets, list) and len(sheets) > 0, "저장할 시트가 없습니다")
    try:
        data = xlsx_mod.write(sheets)
    except xlsx_mod.XlsxError as e:
        raise ApiError(400, str(e))

    source_path = (body.get("source_path") or "").strip()
    output_name = (body.get("output_name") or "").strip()
    copy_mode = bool(body.get("copy"))
    raw_name = (body.get("name") or "새_엑셀").strip()

    # 1) 업무 폴더 파일 수정: 원본은 그대로, 같은 폴더에 _고침.xlsx (이미 _고침이면 이어 쓰기)
    if source_path and not copy_mode:
        p = _folder_xlsx(app, source_path)
        stem = _clean_stem(p.name)
        is_edited = bool(re.search(r"_고침\d*$", stem))
        target = _unique_path(p.parent, stem if is_edited else f"{stem}_고침", ".xlsx", reuse_edited=is_edited)
        target.write_bytes(data)
        base = Path(app.config["folderdoc_folder"]).resolve()
        rel = str(target.resolve().relative_to(base)).replace("\\", "/")
        return {"ok": True, "where": "folder", "name": target.name, "path": rel, "size": len(data)}

    # 2) 만든 문서(data/documents) 저장
    out_dir = _folderdoc_dir(app)
    out_dir.mkdir(parents=True, exist_ok=True)
    if output_name:
        try:
            target = folderdoc.output_path(out_dir, output_name)
        except folderdoc.FolderDocError:
            target = _unique_path(out_dir, _clean_stem(raw_name), ".xlsx")
    else:
        target = _unique_path(out_dir, _clean_stem(raw_name), ".xlsx")
    target.write_bytes(data)
    return {"ok": True, "where": "outputs", "name": target.name, "output": target.name, "size": len(data)}


@api("POST", "/api/xlsxedit/export")
def post_xlsxedit_export(app, q, body):
    """시트 JSON → .xlsx 바이너리 바로 내려받기."""
    sheets = body.get("sheets")
    need(isinstance(sheets, list) and len(sheets) > 0, "내보낼 시트가 없습니다")
    try:
        data = xlsx_mod.write(sheets)
    except xlsx_mod.XlsxError as e:
        raise ApiError(400, str(e))
    return (200, data, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", {"Cache-Control": "no-store"})
