"""서버 API: 엑셀(.xlsx) 편집기.

- 기존 파일(업무 폴더·만든 문서·내 PC)은 원본 ZIP 을 그대로 두고 바뀐 칸(diffs)만 patch 해 서식을 보존합니다.
- 원본은 절대 덮어쓰지 않으며, 편집기가 만든 파일 목록(data/xlsxedit_created.json)에 있는 파일만 이어 씁니다.
- 내 PC 파일 열기(/api/xlsxedit/open)는 원본 바이트를 data/xlsxedit_tmp/<id>.xlsx 에 하루 동안 보관합니다.
"""

import secrets
import threading
import time
import urllib.parse

from ..server import *  # noqa: F401,F403
from .. import xlsx, xlsxedit, xlsxpatch
from .files import _folderdoc_dir

MAX_XLSX_BYTES = 50 * 1024 * 1024
TMP_TTL_SEC = 24 * 60 * 60
ZIP_MAGIC = b"PK\x03\x04"
BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
TMP_ID_RE = re.compile(r"^[0-9a-f]{24,64}$")
_SAVE_LOCK = threading.Lock()


def _data_dir(app):
    return Path(app.config.data_dir)


def _tmp_dir(app):
    d = _data_dir(app) / "xlsxedit_tmp"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _cleanup_tmp(app):
    """하루(24시간) 지난 내 PC 임시 원본 파일을 정리합니다."""
    d = _data_dir(app) / "xlsxedit_tmp"
    if not d.is_dir():
        return
    cutoff = time.time() - TMP_TTL_SEC
    for p in d.glob("*.xlsx"):
        try:
            if p.stat().st_mtime < cutoff:
                p.unlink()
        except OSError:
            pass


def _created_file(app):
    return _data_dir(app) / "xlsxedit_created.json"


def _load_created(app):
    p = _created_file(app)
    if not p.is_file():
        return {"folder": [], "output": []}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return {
            "folder": list(data.get("folder") or []),
            "output": list(data.get("output") or []),
        }
    except (OSError, ValueError):
        return {"folder": [], "output": []}


def _record_created(app, kind, key):
    data = _load_created(app)
    items = data.setdefault(kind, [])
    if key not in items:
        items.append(key)
        if len(items) > 1000:
            del items[:-1000]
        p = _created_file(app)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def _is_created(app, kind, key):
    return bool(key) and key in _load_created(app).get(kind, [])


def _resolve_in_folder(app, rel):
    """업무 폴더 안의 상대 경로를 안전하게 실제 경로로 바꿉니다."""
    base = app.config["folderdoc_folder"]
    need(base, "업무 폴더가 정해져 있지 않습니다")
    root = Path(base).resolve()
    p = (root / rel).resolve()
    try:
        p.relative_to(root)
    except ValueError:
        raise ApiError(400, "업무 폴더 밖의 파일은 열 수 없습니다")
    return root, p


def _folder_xlsx(app, rel):
    from .. import filetags
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except filetags.TagError as e:
        # 편집기가 방금 만든 파일은 색인 전이라도 바로 열 수 있게
        if _is_created(app, "folder", rel):
            _, cand = _resolve_in_folder(app, rel)
            p = cand if cand.is_file() else None
        else:
            p = None
        if p is None:
            raise ApiError(400, str(e))
    need(p.suffix.lower() == ".xlsx", "엑셀(.xlsx) 파일만 편집기로 열 수 있습니다")
    need(p.stat().st_size <= MAX_XLSX_BYTES, "파일이 너무 큽니다 (50MB 초과)")
    return p


def _tmp_xlsx(app, tmp_id):
    need(bool(tmp_id and TMP_ID_RE.match(tmp_id)), "임시 파일 번호가 잘못되었습니다")
    p = _tmp_dir(app) / f"{tmp_id}.xlsx"
    need(p.is_file(), "임시 원본 파일이 만료되었습니다. 파일을 다시 열어 주세요", 404)
    return p


def _clean_stem(name, default="새 엑셀"):
    stem = Path(name or "").stem
    stem = BAD_NAME.sub("_", stem).strip(" .")[:80]
    return stem or default


def _unique_path(folder, stem, suffix_tag=""):
    """겹치지 않는 .xlsx 파일 경로를 고릅니다."""
    base = stem
    if suffix_tag == "_고침" and base.endswith("_고침"):
        base = base[:-3] or "엑셀"
    for i in range(1, 1000):
        if suffix_tag:
            fname = f"{base}{suffix_tag}{'' if i == 1 else i}.xlsx"
        else:
            fname = f"{base}{'' if i == 1 else f'_{i}'}.xlsx"
        p = Path(folder) / fname
        if not p.exists():
            return p
    raise ApiError(400, "같은 이름의 파일이 너무 많습니다")


def _atomic_write(target, data):
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + f".{secrets.token_hex(4)}.tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, target)
    except OSError as e:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise ApiError(500, f"파일을 저장하지 못했습니다: {e}")


def _read_orig_bytes(app, body):
    """저장·내보내기 시 기존 파일의 처음 원본 바이트를 읽습니다."""
    source = text_field(body.get("source"), "원본 종류", 20, required=False) or ""
    if source == "folder":
        rel = text_field(body.get("path"), "파일 경로", 500, required=True)
        return _folder_xlsx(app, rel).read_bytes()
    if source == "output":
        out_name = text_field(body.get("output"), "만든 문서", 200, required=True)
        try:
            p = folderdoc.output_path(_folderdoc_dir(app), out_name)
        except folderdoc.FolderDocError as e:
            raise ApiError(404, str(e))
        need(p.suffix.lower() == ".xlsx", "엑셀(.xlsx) 파일만 저장할 수 있습니다")
        return p.read_bytes()
    if source == "local":
        tmp_id = text_field(body.get("tmp_id"), "임시 번호", 80, required=True)
        return _tmp_xlsx(app, tmp_id).read_bytes()
    raise ApiError(400, "원본 파일 정보가 없습니다")


@api("GET", "/api/xlsxedit/file")
def get_xlsxedit_file(app, q, body):
    """?path=업무 폴더 상대 경로 또는 ?output=만든 문서 이름."""
    if q.get("output"):
        try:
            p = folderdoc.output_path(_folderdoc_dir(app), q["output"])
        except folderdoc.FolderDocError as e:
            raise ApiError(404, str(e))
        need(p.suffix.lower() == ".xlsx", "엑셀(.xlsx) 파일만 편집기로 열 수 있습니다")
        try:
            sheets = xlsxedit.read_editable(p.read_bytes())
        except xlsx.XlsxError as e:
            raise ApiError(400, str(e))
        return {"name": p.name, "source": "output", "output": p.name, "editable_existing": True, "sheets": sheets}

    rel = text_field(q.get("path"), "파일", 500, required=True)
    p = _folder_xlsx(app, rel)
    try:
        sheets = xlsxedit.read_editable(p.read_bytes())
    except xlsx.XlsxError as e:
        raise ApiError(400, str(e))
    from .. import fileopened
    fileopened.record(app.db, rel, "app")
    return {"name": p.name, "source": "folder", "path": rel, "editable_existing": True, "sheets": sheets}


@api("POST", "/api/xlsxedit/open", raw=True)
def post_xlsxedit_open(app, q, body):
    """내 PC 엑셀 파일 열기: 바이트 그대로(RAW_PATHS) 받아 임시 원본 저장 후 편집용 구조 반환."""
    raw = body.get(RAW_KEY)
    need(isinstance(raw, bytes) and 0 < len(raw) <= MAX_XLSX_BYTES, "엑셀 파일이 비었거나 너무 큽니다 (50MB 초과)")
    need(raw[:4] == ZIP_MAGIC, "엑셀(.xlsx) 파일 모양이 아닙니다")
    raw_name = body.get("name") or urllib.parse.unquote(q.get("name") or "")
    name = str(raw_name).strip() or "내_엑셀.xlsx"
    if not name.lower().endswith(".xlsx"):
        name = _clean_stem(name, "내_엑셀") + ".xlsx"
    try:
        sheets = xlsxedit.read_editable(raw)
    except xlsx.XlsxError as e:
        raise ApiError(400, str(e))
    _cleanup_tmp(app)
    tmp_id = secrets.token_hex(16)
    _atomic_write(_tmp_dir(app) / f"{tmp_id}.xlsx", raw)
    return {"tmp_id": tmp_id, "name": name, "source": "local", "editable_existing": True, "sheets": sheets}


@api("POST", "/api/xlsxedit/save")
def post_xlsxedit_save(app, q, body):
    """저장: 기존 파일은 원본+diffs 패치, 새 파일은 write_blank. 편집기가 만든 파일만 덮어씁니다."""
    source = text_field(body.get("source"), "원본 종류", 20, required=False) or "blank"
    name = text_field(body.get("name"), "파일 이름", 200, required=False) or "새 엑셀.xlsx"

    if source in ("folder", "output", "local"):
        diffs = body.get("diffs")
        need(isinstance(diffs, list), "바뀐 칸 목록이 필요합니다")
        orig_bytes = _read_orig_bytes(app, body)
        try:
            out_bytes = xlsxpatch.patch(orig_bytes, diffs)
        except xlsx.XlsxError as e:
            raise ApiError(400, str(e))
    elif source == "blank":
        sheets = body.get("sheets")
        need(isinstance(sheets, list) and len(sheets) > 0, "저장할 시트가 없습니다")
        out_bytes = xlsxedit.write_blank(sheets)
    else:
        raise ApiError(400, "알 수 없는 저장 방식입니다")

    with _SAVE_LOCK:
        if source == "folder":
            rel = text_field(body.get("path"), "파일 경로", 500, required=True)
            orig_p = _folder_xlsx(app, rel)
            root = Path(app.config["folderdoc_folder"]).resolve()
            target_rel = text_field(body.get("target_path"), "저장 경로", 500, required=False) or ""
            if target_rel and _is_created(app, "folder", target_rel):
                _, target = _resolve_in_folder(app, target_rel)
            else:
                target = _unique_path(orig_p.parent, _clean_stem(orig_p.name), "_고침")
                target_rel = target.resolve().relative_to(root).as_posix()
            _atomic_write(target, out_bytes)
            _record_created(app, "folder", target_rel)
            return {"ok": True, "where": "folder", "saved_as": target.name, "path": target_rel, "target_path": target_rel}

        out_dir = Path(_folderdoc_dir(app))
        out_dir.mkdir(parents=True, exist_ok=True)
        target_out = text_field(body.get("target_output"), "저장 이름", 200, required=False) or ""
        if target_out and "/" not in target_out and "\\" not in target_out and _is_created(app, "output", target_out):
            target = out_dir / target_out
        else:
            suffix_tag = "_고침" if source == "output" else ""
            target = _unique_path(out_dir, _clean_stem(name), suffix_tag)
        _atomic_write(target, out_bytes)
        _record_created(app, "output", target.name)
        return {"ok": True, "where": "output", "saved_as": target.name, "output": target.name, "target_output": target.name}


@api("POST", "/api/xlsxedit/export")
def post_xlsxedit_export(app, q, body):
    """내 PC 로 내려받기용 .xlsx 바이트 반환."""
    source = text_field(body.get("source"), "원본 종류", 20, required=False) or "blank"
    if source in ("folder", "output", "local"):
        diffs = body.get("diffs")
        need(isinstance(diffs, list), "바뀐 칸 목록이 필요합니다")
        orig_bytes = _read_orig_bytes(app, body)
        try:
            data = xlsxpatch.patch(orig_bytes, diffs)
        except xlsx.XlsxError as e:
            raise ApiError(400, str(e))
    elif source == "blank":
        sheets = body.get("sheets")
        need(isinstance(sheets, list) and len(sheets) > 0, "내려받을 시트가 없습니다")
        data = xlsxedit.write_blank(sheets)
    else:
        raise ApiError(400, "알 수 없는 방식입니다")
    return (200, data, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", {"Cache-Control": "no-store"})
