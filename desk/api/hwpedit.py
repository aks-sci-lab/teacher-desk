"""서버 API: 한글 편집기 (0.6.46).

화면(web/js/views/hwpedit.js)이 브라우저 안 rhwp 엔진으로 hwp·hwpx 를 보여 주고 고칩니다. 서버는 파일만 주고받습니다.
- 여는 파일: 색인에 있는 업무 폴더 파일, 문서 작성에서 만든 문서, '양식' 폴더 서식. 이 PC 의 다른 파일은 화면에서 직접 고른 것만.
- 저장: 원본은 절대 덮어쓰지 않음. 업무 폴더 파일은 같은 폴더에 '이름_고침.hwp'(겹치면 _고침2…),
  양식·내 PC 파일은 문서 작성의 '만든 문서' 폴더(data/documents)에 새 이름으로.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·text_field·api 등)와 기능 모듈
import threading

from .files import _folderdoc_dir

EDIT_EXTS = (".hwp", ".hwpx")
MAX_EDIT_BYTES = 15 * 1024 * 1024   # 서버가 받는 요청 20MB(base64) 안에 들어가게
FORM_LIMIT = 200
BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
HWP_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"   # hwp 5.x = 복합 문서
_SAVE_LOCK = threading.Lock()
ZIP_MAGIC = b"PK\x03\x04"                       # hwpx = zip


def _ext_ok(name):
    return Path(name).suffix.lower() in EDIT_EXTS


def _folder_file(app, rel):
    from .. import filetags
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except filetags.TagError as e:
        raise ApiError(400, str(e))
    need(_ext_ok(p.name), "한글 파일(.hwp · .hwpx)만 편집기로 열 수 있습니다")
    need(p.stat().st_size <= MAX_EDIT_BYTES, "파일이 너무 큽니다 (15MB 초과)")
    return p


def _send(p):
    ctype = "application/x-hwp" if p.suffix.lower() == ".hwp" else "application/hwp+zip"
    return (200, p.read_bytes(), ctype, {"Cache-Control": "no-store"})


@api("GET", "/api/hwpedit/file")
def get_hwpedit_file(app, q, body):
    """?path=업무 폴더 상대 경로 (색인에 있는 것) 또는 ?output=만든 문서 이름."""
    if q.get("output"):
        try:
            p = folderdoc.output_path(_folderdoc_dir(app), q["output"])
        except folderdoc.FolderDocError as e:
            raise ApiError(404, str(e))
        need(_ext_ok(p.name), "한글 파일(.hwp · .hwpx)만 편집기로 열 수 있습니다")
        return _send(p)
    return _send(_folder_file(app, text_field(q.get("path"), "파일", 500, required=True)))


@api("GET", "/api/hwpedit/forms")
def get_hwpedit_forms(app, q, body):
    """'양식에서 시작' 목록: 업무 폴더 '양식' 폴더(학년도 폴더 안 포함)의 한글 서식 + 문서 작성에 올려 둔 서식."""
    base = app.config["folderdoc_folder"]
    forms = []
    if base:
        rows = app.db.query("SELECT path, mtime, summary FROM folder_files WHERE folder = ? ORDER BY mtime DESC",
                          (folderdoc.index_key(base),))
        for r in rows:
            if _ext_ok(r["path"]) and folderdoc.category_of(r["path"]) == folderdoc.FORM_CATEGORY:
                forms.append({"path": r["path"], "name": Path(r["path"]).name,
                              "year": folderdoc.year_of(r["path"], r["mtime"]),
                              "summary": (r["summary"] or "")[:80]})
            if len(forms) >= FORM_LIMIT:
                break
    return {"folder": bool(base), "forms": forms, "outputs": [o for o in folderdoc.list_outputs(_folderdoc_dir(app)) if _ext_ok(o["name"])]}


def _new_name(folder, stem, ext):
    """겹치지 않는 '이름_고침.ext' (있으면 _고침2, _고침3 …)."""
    stem = BAD_NAME.sub("_", stem).strip(" .")[:80] or "문서"
    if stem.endswith("_고침"):   # 고친 파일을 다시 고쳐 저장해도 _고침_고침 이 되지 않게
        stem = stem[:-3]
    for i in range(1, 1000):
        p = Path(folder) / f"{stem}_고침{'' if i == 1 else i}{ext}"
        if not p.exists():
            return p
    raise ApiError(400, "같은 이름의 고친 파일이 너무 많습니다")


@api("POST", "/api/hwpedit/save")
def post_hwpedit_save(app, q, body):
    """{name, data(base64), path?: 업무 폴더에서 연 원본}. 원본 옆(또는 만든 문서 폴더)에 새 파일로만 저장."""
    name = text_field(body.get("name"), "파일 이름", 200, required=True)
    ext = Path(name).suffix.lower()
    need(ext in EDIT_EXTS, "한글 파일(.hwp · .hwpx)로만 저장합니다")
    try:
        data = base64.b64decode(body.get("data") or "", validate=True)
    except (binascii.Error, ValueError):
        raise ApiError(400, "저장할 내용을 읽을 수 없습니다")
    need(0 < len(data) <= MAX_EDIT_BYTES, "저장할 파일이 비었거나 너무 큽니다 (15MB 초과)")
    need(data[:8] == HWP_MAGIC if ext == ".hwp" else data[:4] == ZIP_MAGIC, "한글 파일 모양이 아닙니다")
    with _SAVE_LOCK:   # 이름 고르기~파일 쓰기를 한 번에 하나씩 (연달아 저장해도 같은 이름·임시 파일이 겹치지 않게, 리뷰 반영)
        return _save_locked(app, body, name, ext, data)


def _save_locked(app, body, name, ext, data):
    src = body.get("path")
    if src:
        p = _folder_file(app, text_field(src, "파일", 500, required=True))
        target = _new_name(p.parent, Path(name).stem, ext)
        where = "folder"
        rel = target.relative_to(Path(app.config["folderdoc_folder"]).resolve()).as_posix()
    else:
        out = _folderdoc_dir(app)
        out.mkdir(parents=True, exist_ok=True)
        target = _new_name(out, Path(name).stem, ext)
        where, rel = "outputs", target.name
    tmp = target.with_name(target.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, target)
    applog.event("hwpedit", "저장", where=where, ext=ext, size=len(data))
    return {"ok": True, "where": where, "name": target.name, "path": rel}
