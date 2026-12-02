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


def _form_disk_file(app, rel):
    """'양식' 폴더 파일은 색인을 다시 만들기 전이라도 바로 열기 (0.6.54, 선생님: 넣었는데 안 보이면 헷갈림)."""
    base = app.config["folderdoc_folder"]
    if not base or folderdoc.category_of(rel) != folderdoc.FORM_CATEGORY:
        return None
    root = Path(base).resolve()
    p = (root / rel).resolve()
    try:
        p.relative_to(root)
    except ValueError:
        return None
    return p if p.is_file() else None


def _folder_file(app, rel):
    from .. import filetags
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except filetags.TagError as e:
        p = _form_disk_file(app, rel)
        if p is None:
            raise ApiError(400, str(e))
    need(_ext_ok(p.name), "한글 파일(.hwp · .hwpx)만 편집기로 열 수 있습니다")
    need(p.stat().st_size <= MAX_EDIT_BYTES, "파일이 너무 큽니다 (15MB 초과)")
    return p


def _send(p):
    ctype = "application/x-hwp" if p.suffix.lower() == ".hwp" else "application/hwp+zip"
    return (200, p.read_bytes(), ctype, {"Cache-Control": "no-store"})


def _send_bytes(data):
    return (200, data, "application/hwp+zip", {"Cache-Control": "no-store"})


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


RECENT_LIMIT = 300


def _form_dirs(base):
    """업무 폴더의 '양식' 폴더들: 맨 위 '양식' 과 'NNNN학년도/양식'."""
    root = Path(base)
    out = [root / folderdoc.FORM_CATEGORY]
    try:
        out += [d / folderdoc.FORM_CATEGORY for d in sorted(root.iterdir(), reverse=True)
                if d.is_dir() and folderdoc.YEAR_DIR.match(d.name)]
    except OSError:
        pass
    return [d for d in out if d.is_dir()]


@api("GET", "/api/hwpedit/forms")
def get_hwpedit_forms(app, q, body):
    """'양식에서 시작' 목록 (0.6.54 다시 짬):
    - forms: '양식' 폴더의 한글 서식 — 색인을 기다리지 않고 폴더를 바로 읽음
    - recent: 업무 폴더(색인)의 최근 한글 파일 — 어떤 파일이든 복사본으로 열어 서식처럼 씀
    - outputs: 문서 작성에서 만든 한글 문서"""
    base = app.config["folderdoc_folder"]
    forms, recent = [], []
    if base:
        root = Path(base).resolve()
        seen = set()
        for d in _form_dirs(base):
            try:
                files = sorted((p for p in d.rglob("*") if p.is_file() and _ext_ok(p.name) and not p.name.startswith("~")),
                               key=lambda p: p.stat().st_mtime, reverse=True)
            except OSError:
                continue
            for p in files:
                rel = p.resolve().relative_to(root).as_posix()
                if rel in seen:
                    continue
                seen.add(rel)
                forms.append({"path": rel, "name": p.name, "year": folderdoc.year_of(rel, p.stat().st_mtime), "summary": ""})
                if len(forms) >= FORM_LIMIT:
                    break
        rows = app.db.query("SELECT path, mtime FROM folder_files WHERE folder = ? ORDER BY mtime DESC",
                            (folderdoc.index_key(base),))
        for r in rows:
            if _ext_ok(r["path"]) and r["path"] not in seen:
                recent.append({"path": r["path"], "name": Path(r["path"]).name, "dir": "" if Path(r["path"]).parent == Path(".") else Path(r["path"]).parent.as_posix(),
                               "year": folderdoc.year_of(r["path"], r["mtime"])})
                if len(recent) >= RECENT_LIMIT:
                    break
    return {"folder": bool(base), "form_dir": folderdoc.FORM_CATEGORY, "forms": forms, "recent": recent,
            "can_open": os.name == "nt",
            "outputs": [o for o in folderdoc.list_outputs(_folderdoc_dir(app)) if _ext_ok(o["name"])]}


@api("GET", "/api/hwpedit/blank")
def get_hwpedit_blank(app, q, body):
    """[빈 문서]: 빈 문단 하나짜리 새 hwpx (문서 작성의 한글 파일 만들기와 같은 모양·글꼴).
    0.6.56 선생님 "제목도 따로 필요 없어" → 제목·'내용' 자리 글 없이, 화면에서 첫 줄에 커서를 둠.
    rhwp 의 빈 문서(createEmpty)는 글꼴이 없고 hwpx 로 저장이 안 돼서 쓰지 않음."""
    from .. import docwrite
    return _send_bytes(docwrite.hwpx_bytes("", title="새 문서"))


@api("POST", "/api/hwpedit/form-dir")
def post_hwpedit_form_dir(app, q, body):
    """업무 폴더에 '양식' 폴더를 만들고(없으면) 윈도우 탐색기로 열기."""
    base = app.config["folderdoc_folder"]
    need(base, "업무 폴더를 먼저 정하세요 (문서 작성 → ① 업무 폴더)")
    d = Path(base) / folderdoc.FORM_CATEGORY
    d.mkdir(parents=True, exist_ok=True)
    opened = False
    if os.name == "nt":
        import subprocess
        subprocess.Popen(["explorer", str(d)])   # noqa: S603 S607 — 업무 폴더 안 '양식' 폴더만
        opened = True
    return {"ok": True, "opened": opened}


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


def _form_name(folder, stem, ext):
    """양식 폴더에 넣을 이름: '이름.ext' (있으면 '이름 (2).ext' …). 끝의 _고침 은 뗌."""
    stem = BAD_NAME.sub("_", stem).strip(" .")[:80] or "양식"
    stem = re.sub(r"_고침\d*$", "", stem) or stem
    for i in range(1, 1000):
        p = Path(folder) / f"{stem}{'' if i == 1 else f' ({i})'}{ext}"
        if not p.exists():
            return p
    raise ApiError(400, "같은 이름의 양식이 너무 많습니다")


def _save_locked(app, body, name, ext, data):
    src = body.get("path")
    if body.get("as_form"):   # 0.6.54 '양식으로 보관': 업무 폴더 '양식' 폴더에 (다음부터 [양식에서 시작] 맨 위에)
        base = app.config["folderdoc_folder"]
        need(base, "업무 폴더를 먼저 정하세요 (문서 작성 → ① 업무 폴더)")
        d = Path(base) / folderdoc.FORM_CATEGORY
        d.mkdir(parents=True, exist_ok=True)
        target = _form_name(d, Path(name).stem, ext)
        where = "form"
        rel = target.resolve().relative_to(Path(base).resolve()).as_posix()
    elif src:
        p = _folder_file(app, text_field(src, "파일", 500, required=True))
        target = _new_name(p.parent, Path(name).stem, ext)
        where = "folder"
        rel = target.relative_to(Path(app.config["folderdoc_folder"]).resolve()).as_posix()
    else:
        out = _folderdoc_dir(app)
        out.mkdir(parents=True, exist_ok=True)
        # 빈 문서에서 만든 새 문서는 '제목.hwpx' (겹치면 '제목 (2).hwpx'), 고친 파일은 '이름_고침'
        target = (_form_name if body.get("new") else _new_name)(out, Path(name).stem, ext)
        where, rel = "outputs", target.name
    tmp = target.with_name(target.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, target)
    applog.event("hwpedit", "저장", where=where, ext=ext, size=len(data))
    return {"ok": True, "where": where, "name": target.name, "path": rel}
