"""서버 API: 한글 편집기 (0.6.46).

화면(web/js/views/hwpedit.js)이 브라우저 안 rhwp 엔진으로 hwp·hwpx 를 보여 주고 고칩니다. 서버는 파일만 주고받습니다.
- 여는 파일: 색인에 있는 업무 폴더 파일, 문서 작성에서 만든 문서, '양식' 폴더 서식. 이 PC 의 다른 파일은 화면에서 직접 고른 것만.
- 저장: 원본은 절대 덮어쓰지 않음. 업무 폴더 파일은 같은 폴더에 '이름_고침.hwp'(겹치면 _고침2…),
  양식·내 PC 파일은 문서 작성의 '만든 문서' 폴더(data/documents)에 새 이름으로.
- 2026-12-25 앱이 만든 문서('만든 문서'에서 연 것, 편집기가 전에 저장한 것)는 사본 없이 그 파일에 이어 저장. 고치기 전 내용은 판 기록에.
- 0.6.57 자동 저장·판 기록: 처음 저장할 때 문서 번호(doc)를 정하고, 그 뒤 저장(자동·직접)은 그 새 파일에 이어 씀.
  저장할 때마다 data/hwpedit_versions/<doc>/ 에 판(v0001.hwpx …)을 남겨 [판 기록]에서 보고 되돌림. 이 PC 안에만.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·text_field·api 등)와 기능 모듈
import hashlib
import threading

from .. import cleantext, hwpown, movedpaths
from .files import _folderdoc_dir

EDIT_EXTS = (".hwp", ".hwpx")
MAX_EDIT_BYTES = 200 * 1024 * 1024  # 0.6.60 15MB → 200MB: 저장은 base64 JSON 대신 파일 그대로(octet-stream) 받음.
                                    # 큰 한글 파일은 대부분 그림 때문 — 그림은 줄이지 않고 원본 그대로 둠 (선생님 2026-12-02)
VERSIONS_MAX_BYTES = 400 * 1024 * 1024   # 0.6.60 문서 하나의 판 기록 전체 크기 (큰 파일 자동 저장이 디스크를 채우지 않게)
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
    if not base or not (folderdoc.category_of(rel) == folderdoc.FORM_CATEGORY or set(Path(rel).parts[:-1]) & set(FORM_DIR_NAMES)):
        return None
    root = Path(base).resolve()
    p = (root / rel).resolve()
    try:
        p.relative_to(root)
    except ValueError:
        return None
    return p if p.is_file() else None


def _saved_doc_file(app, rel):
    """편집기가 업무 폴더에 방금 저장한(_고침) 파일은 색인을 다시 만들기 전이라도 바로 다시 열기 (0.6.77)."""
    _, meta = _find_doc(app, "folder", rel)
    if not meta:
        return None
    p = _meta_target(app, meta)
    return p if p is not None and p.is_file() else None


def _folder_file(app, rel):
    from .. import examlock, filetags
    rel = movedpaths.follow(app.db, app.config["folderdoc_folder"], rel) or rel   # 연 뒤에 옮기거나 이름을 바꿨으면 그 자리
    if examlock.is_locked(app.db, rel):
        raise ApiError(403, examlock.BLOCKED)
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except filetags.TagError as e:
        p = _form_disk_file(app, rel) or _saved_doc_file(app, rel)
        if p is None:
            raise ApiError(400, str(e))
    need(_ext_ok(p.name), "한글 파일(.hwp · .hwpx)만 편집기로 열 수 있습니다")
    need(p.stat().st_size <= MAX_EDIT_BYTES, f"파일이 너무 큽니다 ({MAX_EDIT_BYTES // (1024 * 1024)}MB 초과)")
    return p


def _send(p):
    ctype = "application/x-hwp" if p.suffix.lower() == ".hwp" else "application/hwp+zip"
    from ..cloudfs import read_bytes
    return (200, read_bytes(p), ctype, {"Cache-Control": "no-store"})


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
    rel = text_field(q.get("path"), "파일", 500, required=True)
    p = _folder_file(app, rel)
    from .. import fileopened
    out = _send(p)
    fileopened.record(app.db, rel, "app")   # 읽힌 파일만 '연 파일'로
    return out


RECENT_LIMIT = 300


FORM_DIR_NAMES = (folderdoc.FORM_CATEGORY, "서식")   # 12-10 점검 부장 어-6: 학교마다 '서식' 폴더라고도 부름


def is_form_rel(rel):
    """업무 폴더 안 '양식'·'서식' 폴더(어디 아래든)에 든 파일인지 — 서식은 고쳐도 그 폴더에 사본을 쌓지 않음 (12-10 부장 어-7)."""
    return bool(set(Path(rel or "").parts[:-1]) & set(FORM_DIR_NAMES))


def form_doc_stem(title, stem):
    """서식을 채운 문서의 새 이름: 문서 첫 줄 제목, 없거나 '서식'·'양식'이면 서식 이름에서 '서식'·'양식'을 뺀 것."""
    t = BAD_NAME.sub(" ", str(title or "")).strip(" .")[:60]
    if t and not re.search(r"서식|양식", t):
        return t
    s = re.sub(r"\s*[_(\[]?(?:서식|양식)[)\]]?\s*", " ", re.sub(r"_고침\d*$", "", stem or "")).strip(" ._") or "새 문서"
    return f"{s} {date.today():%m%d}"
FORM_FILE = re.compile(r"양식|서식")                 # 담임 어-27: 이름에 '양식'·'서식' 이 든 업무 폴더 파일도 양식으로


def _form_dirs(base):
    """업무 폴더의 '양식'·'서식' 폴더들: 맨 위와 'NNNN학년도/' 아래, 그리고 그 아래 한 층 (예: '교육연구부/서식')."""
    root = Path(base)
    out = [root / n for n in FORM_DIR_NAMES]
    try:
        tops = sorted((d for d in root.iterdir() if d.is_dir()), reverse=True)
        out += [d / n for d in tops if folderdoc.YEAR_DIR.match(d.name) for n in FORM_DIR_NAMES]
        out += [d / n for d in tops if not folderdoc.YEAR_DIR.match(d.name) and d.name not in FORM_DIR_NAMES for n in FORM_DIR_NAMES]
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
        folderdoc.ensure_schema(app.db)   # 12-15 점검 고-3: 업무 폴더를 아직 읽기 전(새 설치)이면 색인 표가 없어 500 이었음
        rows = app.db.query("SELECT path, mtime FROM folder_files WHERE folder = ? ORDER BY mtime DESC",
                            (folderdoc.index_key(base),))
        for r in rows:   # 이름에 '양식'·'서식' 이 든 파일은 양식 목록에도 (올해 것 먼저 — rows 는 새 것부터)
            if _ext_ok(r["path"]) and r["path"] not in seen and FORM_FILE.search(Path(r["path"]).stem) and len(forms) < FORM_LIMIT:
                seen.add(r["path"])
                forms.append({"path": r["path"], "name": Path(r["path"]).name, "year": folderdoc.year_of(r["path"], r["mtime"]), "summary": ""})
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


OPEN_DIR = None   # 시험에서 가짜 '탐색기로 열기'를 끼움 (진짜 탐색기가 지워질 임시 폴더를 열면 윈도우 오류 창이 뜸)


def _open_in_explorer(d):
    import subprocess
    subprocess.Popen(["explorer", str(d)])   # noqa: S603 S607 — 업무 폴더 안 '양식' 폴더만


@api("POST", "/api/hwpedit/form-dir")
def post_hwpedit_form_dir(app, q, body):
    """업무 폴더에 '양식' 폴더를 만들고(없으면) 윈도우 탐색기로 열기."""
    base = app.config["folderdoc_folder"]
    need(base, "업무 폴더를 먼저 정하세요 (문서 작성 → ① 업무 폴더)")
    d = Path(base) / folderdoc.FORM_CATEGORY
    d.mkdir(parents=True, exist_ok=True)
    opened = False
    if OPEN_DIR or os.name == "nt":
        (OPEN_DIR or _open_in_explorer)(d)
        opened = True
    return {"ok": True, "opened": opened}


OPEN_FILE = None   # 시험에서 가짜 '기본 프로그램으로 열기'(인자: 파일 경로, 탐색기에서 고르기만 하는지)


@api("POST", "/api/hwpedit/open-output")
def post_hwpedit_open_output(app, q, body):
    """E1(12-14) 만든 문서(data/documents) 의 한글 파일을 한컴 한글(기본 프로그램)로 열거나 탐색기에서 골라 둠.
    '한컴 확인용 파일'(개발자 모드)에서 앱이 저장한 파일을 한컴에서 바로 열어 보려고. 그 폴더 안 한글 파일만."""
    name = text_field(body.get("name"), "파일 이름", 200, required=True)
    need(not BAD_NAME.search(name) and Path(name).suffix.lower() in EDIT_EXTS, "만든 문서의 한글 파일 이름이 아닙니다")
    out = _folderdoc_dir(app).resolve()
    p = (out / name).resolve()
    need(p.parent == out and p.is_file(), "만든 문서에서 그 파일을 찾지 못했습니다", 404)
    select = bool(body.get("select"))
    if OPEN_FILE:
        OPEN_FILE(p, select)
    else:
        need(os.name == "nt", "파일 열기는 윈도우에서만 됩니다")
        if select:
            import subprocess
            subprocess.Popen(["explorer", "/select,", str(p)])   # noqa: S603 S607 — 만든 문서 폴더 안 한글 파일만
        else:
            os.startfile(str(p))  # noqa: S606 — 만든 문서 폴더 안 한글 파일만
    applog.event("hwpedit", "만든 문서 열기", ext=p.suffix, select=select or None)
    return {"ok": True}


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


def hwp_data(body, ext):
    """화면이 보낸 한글 파일 (저장·다른 폴더에 저장 saveas.py 가 같이 씀): 크기와 파일 모양을 봄."""
    raw = body.get(RAW_KEY)
    if isinstance(raw, bytes):   # 0.6.60 파일 그대로 보낸 것 (server.read_body)
        data = raw
    else:
        try:
            data = base64.b64decode(body.get("data") or "", validate=True)
        except (binascii.Error, ValueError):
            raise ApiError(400, "저장할 내용을 읽을 수 없습니다")
    need(0 < len(data) <= MAX_EDIT_BYTES, f"저장할 파일이 비었거나 너무 큽니다 ({MAX_EDIT_BYTES // (1024 * 1024)}MB 초과)")
    need(data[:8] == HWP_MAGIC if ext == ".hwp" else data[:4] == ZIP_MAGIC, "한글 파일 모양이 아닙니다")
    return data


@api("POST", "/api/hwpedit/save", raw=True)
def post_hwpedit_save(app, q, body):
    """{name, data(base64), path?: 업무 폴더에서 연 원본}. 원본 옆(또는 만든 문서 폴더)에 새 파일로만 저장."""
    name = text_field(body.get("name"), "파일 이름", 200, required=True)
    ext = Path(name).suffix.lower()
    need(ext in EDIT_EXTS, "한글 파일(.hwp · .hwpx)로만 저장합니다")
    data = hwp_data(body, ext)
    more = bool(body.get("doc") and not body.get("as_form"))   # 이어 저장
    with _SAVE_LOCK:   # 이름 고르기~파일 쓰기를 한 번에 하나씩 (연달아 저장해도 같은 이름·임시 파일이 겹치지 않게, 리뷰 반영)
        if more:
            r = _save_doc(app, body, name, ext, data)
        elif own := hwpown.own_doc(app, body, ext):
            r = {**_save_doc(app, {**body, "doc": own}, name, ext, data), "own": True}
        else:
            r = _save_locked(app, body, name, ext, data)
            r = r if body.get("as_form") else _start_doc(app, body, r, data, ext)
    if not (more and body.get("auto")):   # 이어지는 자동 저장마다 글을 다시 읽지는 않음
        _to_index(app, r)
    return {**r, **_broken(data, ext)}


def _to_index(app, r):
    if r["where"] in ("folder", "form"):
        from .. import indexone
        indexone.saved(app.db, app.config, r["path"])


def _broken(data, ext):
    """2026-12-24 글자 묶음이 깨진 문단 수(한컴에서 안 열릴 수 있음) → 저장은 하고 화면이 알림, 기록엔 개수만."""
    n = cleantext.hwp_broken(data) if ext == ".hwp" else 0
    if n:
        applog.event("hwpedit", "저장한 글에 깨진 문단", level="warn", count=n)
    return {"broken": n} if n else {}


LOSS_CODE = re.compile(r"^[A-Za-z]{1,40}$")


def _loss_log(body):
    """E1(12-14) 엔진이 파일에 옮기지 못한 것(편집기가 저장 때 보냄) — 기록엔 개수·종류 이름만, 있으면 '주의' 줄로."""
    try:
        n = max(0, min(10_000, int(body.get("loss") or 0)))
    except (TypeError, ValueError):
        n = 0
    if not n:
        return {}
    codes = [c for c in str(body.get("lost") or "")[:400].split(",") if LOSS_CODE.match(c)][:10]
    return {"level": "warn", "loss": n, "lost": ",".join(codes)}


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
    elif src and is_form_rel(src):   # 12-10 점검 부장 어-7: 서식을 채운 문서는 서식 폴더에 '서식_고침' 대신 '만든 문서'에 제목 이름으로
        _folder_file(app, text_field(src, "파일", 500, required=True))   # 업무 폴더 안 파일인지만 확인
        out = _folderdoc_dir(app)
        out.mkdir(parents=True, exist_ok=True)
        target = _form_name(out, form_doc_stem(body.get("title"), Path(name).stem), ext)
        where, rel = "outputs", target.name   # 처음 저장하면 편집기가 넣을 업무 폴더를 한 번 물음 (F2 추천 폴더 칩)
    elif src:
        p = _folder_file(app, text_field(src, "파일", 500, required=True))
        # 연 뒤에 원본 이름이 바뀌었으면 '바뀐 이름_고침'
        target = _new_name(p.parent, Path(name).stem if p.name == Path(src).name else p.stem, ext)
        where = "folder"
        rel = target.relative_to(Path(app.config["folderdoc_folder"]).resolve()).as_posix()
    else:
        out = _folderdoc_dir(app)
        out.mkdir(parents=True, exist_ok=True)
        # 빈 문서에서 만든 새 문서는 '제목.hwpx' (겹치면 '제목 (2).hwpx'), 고친 파일은 '이름_고침'
        target = (_form_name if body.get("new") else _new_name)(out, Path(name).stem, ext)
        where, rel = "outputs", target.name
    hwpown.write_file(target, data)
    applog.event("hwpedit", "저장", **_loss_log(body), where=where, ext=ext, size=len(data))
    return {"ok": True, "where": where, "name": target.name, "path": rel}


# ---- 0.6.57 자동 저장·판 기록 ----
# 문서 번호(doc) 하나 = 편집기가 만든 파일 하나. meta.json 에 그 파일 자리(where·rel)와 판 목록.
# 편집기가 만든 파일만 덮어씀 (원본·양식은 그대로). 판은 직접 저장은 다 두고, 자동 저장은 최근 AUTO_KEEP 개만.
DOC_ID = re.compile(r"^[0-9a-f]{16}$")
AUTO_KEEP = 30
VERSION_LIMIT = 100


def _vers_root(app):
    return Path(app.config.data_dir) / "hwpedit_versions"


def _doc_dir(app, doc):
    need(isinstance(doc, str) and DOC_ID.match(doc), "문서 번호가 바르지 않습니다")
    return _vers_root(app) / doc


def _read_meta(d):
    try:
        return json.loads((d / "meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _write_meta(d, meta):
    tmp = d / "meta.json.tmp"
    tmp.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, d / "meta.json")


def _meta_target(app, meta):
    """판 기록이 가리키는 파일 (편집기가 만든 것). 업무 폴더 밖·만든 문서 폴더 밖이면 None."""
    if meta.get("where") == "outputs":
        root = _folderdoc_dir(app).resolve()
    elif meta.get("where") == "folder" and app.config["folderdoc_folder"]:
        root = Path(app.config["folderdoc_folder"]).resolve()
        meta["rel"] = movedpaths.follow(app.db, root, meta.get("rel")) or meta.get("rel", "")   # 탐색기에서 옮긴 것을 색인이 알아본 때
    else:
        return None
    p = (root / meta.get("rel", "")).resolve()
    try:
        p.relative_to(root)
    except ValueError:
        return None
    return p if p.parent.is_dir() and _ext_ok(p.name) else None


def _add_version(d, meta, data, ext, auto, note=""):
    vs = meta.setdefault("versions", [])
    if vs and vs[-1].get("size") == len(data) and not note:
        try:
            if (d / vs[-1]["file"]).read_bytes() == data:   # 바뀐 것 없으면 판을 새로 안 만듦
                vs[-1]["time"] = datetime.now().isoformat(timespec="seconds")
                vs[-1]["auto"] = bool(vs[-1].get("auto")) and bool(auto)   # 자동 저장한 것을 직접 저장하면 계속 두는 판으로 (12-28)
                return vs[-1]
        except OSError:
            pass
    n = (vs[-1]["n"] + 1) if vs else 1
    v = {"n": n, "file": f"v{n:04d}{ext}", "time": datetime.now().isoformat(timespec="seconds"), "size": len(data), "auto": bool(auto)}
    if note:
        v["note"] = note
    (d / v["file"]).write_bytes(data)
    vs.append(v)
    # 오래된 자동 저장 판부터 정리
    autos = [x for x in vs if x.get("auto")]
    drop = autos[:-AUTO_KEEP] if len(autos) > AUTO_KEEP else []
    while len(vs) - len(drop) > VERSION_LIMIT:
        rest = [x for x in vs if x not in drop and x is not v]
        if not rest:
            break
        drop.append(rest[0])
    # 0.6.60 큰 파일: 판 전체가 VERSIONS_MAX_BYTES 를 넘으면 오래된 판부터(자동 저장 먼저) 정리. 방금 판은 남김
    keep = [x for x in vs if x not in drop]
    while sum(x.get("size", 0) for x in keep) > VERSIONS_MAX_BYTES and len(keep) > 1:
        old = next((x for x in keep if x.get("auto") and x is not v), None) or next(x for x in keep if x is not v)
        keep.remove(old)
        drop.append(old)
    for x in drop:
        try:
            (d / x["file"]).unlink()
        except OSError:
            pass
    meta["versions"] = keep
    return v


def _versions_reply(doc, meta):
    return {"doc": doc, "name": Path(meta.get("rel", "")).name,
            "versions": [{"n": v["n"], "time": v["time"], "size": v["size"], "auto": v.get("auto", False), "note": v.get("note", "")} for v in reversed(meta.get("versions", []))]}


def _sha(data):
    return hashlib.sha256(data).hexdigest()[:20]


def _check_base(body, target, data):
    """화면이 연(마지막으로 저장한) 뒤 다른 창·한컴이 이 파일을 고쳤으면 덮어쓰지 않고 물음 (2026-12-24 점검 C1)."""
    base = str(body.get("base_sha") or "")
    if not base or not target.is_file():
        return
    now = _sha(target.read_bytes())
    if now not in (base, _sha(data)):
        raise ApiError(409, "그 사이 다른 창이나 한컴에서 이 파일을 고쳤어요", {"changed": True})


def _save_doc(app, body, name, ext, data):
    """문서 번호가 있으면 그 파일에 이어 저장. 새 문서(빈 문서)는 첫 줄 글이 바뀌면 파일 이름도 따라 바꿈."""
    doc = body.get("doc")
    d = _doc_dir(app, doc)
    meta = _read_meta(d)
    need(meta, "판 기록을 찾을 수 없습니다. 다시 열어 주세요", 404)
    target = _meta_target(app, meta)
    need(target is not None, "저장하던 파일 자리를 찾을 수 없습니다", 404)
    need(target.suffix.lower() == ext, "처음 저장한 형식과 다릅니다")
    _check_base(body, target, data)
    hwpown.keep_disk(d, meta, target, ext)
    if meta.get("new") and meta.get("where") == "outputs" and Path(name).stem != meta.get("stem") and name != target.name:   # 다시 연 문서는 파일 이름 그대로
        newp = _form_name(target.parent, Path(name).stem, ext)
        hwpown.retire(app, "outputs", newp.name)   # 그 이름이던 지운 문서의 판이 섞이지 않게
        if target.exists():
            os.replace(target, newp)
        target = newp
        meta["rel"], meta["stem"] = newp.name, Path(name).stem
    hwpown.write_file(target, data)
    v = _add_version(d, meta, data, ext, body.get("auto"), text_field(body.get("note"), "메모", 40) or "")
    hwpown.keep_item(app, doc, meta, body.get("item"))   # 어느 쪽지·공문의 문서인지 (번호만)
    _write_meta(d, meta)
    applog.event("hwpedit", "자동 저장" if body.get("auto") else "저장", **_loss_log(body), where=meta["where"], ext=ext, size=len(data))
    return {"ok": True, "where": meta["where"], "name": target.name, "path": meta["rel"], "doc": doc, "version": v["n"], "sha": _sha(data)}


def _start_doc(app, body, result, data, ext):
    """처음 저장한 파일에 문서 번호를 붙이고 첫 판을 남김."""
    if result["where"] not in ("outputs", "folder"):
        return result
    hwpown.retire(app, result["where"], result["path"])
    doc = secrets.token_hex(8)
    d = _vers_root(app) / doc
    d.mkdir(parents=True, exist_ok=True)
    meta = {"where": result["where"], "rel": result["path"], "created": datetime.now().isoformat(timespec="seconds"),
            "new": bool(body.get("new")), "stem": Path(body.get("name") or "").stem if body.get("new") else None, "versions": []}
    v = _add_version(d, meta, data, ext, body.get("auto"))
    hwpown.keep_item(app, doc, meta, body.get("item"))
    _write_meta(d, meta)
    return {**result, "doc": doc, "version": v["n"], "sha": _sha(data)}


# ---- F2 만든 문서 → 업무 폴더 (선생님 2026-12-08 "문서 작성에서 저장하면 어디 저장되?", "외부에서 드래그 해서 가져온 문서야") ----
# 밖에서 끌어 온 문서·빈 문서는 원래 자리를 몰라 '만든 문서'(data/documents)에 저장됨 → 처음 저장하면 편집기가 추천 폴더 칩을 띄우고,
# 고르면 그 파일을 업무 폴더로 옮김. 판 기록(meta)은 새 자리를 가리키게 바꿔 그 뒤 저장도 거기에 이어서. 원본(끌어 온 파일)은 처음부터 그대로.
def _output_doc(app, body):
    d = _doc_dir(app, body.get("doc"))
    meta = _read_meta(d)
    need(meta, "판 기록을 찾을 수 없습니다. 다시 저장해 주세요", 404)
    need(meta.get("where") == "outputs", "이미 업무 폴더에 있는 문서입니다")
    p = _meta_target(app, meta)
    need(p is not None and p.is_file(), "저장한 파일을 찾을 수 없습니다. 다시 저장해 주세요", 404)
    return d, meta, p


@api("POST", "/api/hwpedit/place-suggest")
def post_hwpedit_place_suggest(app, q, body):
    """{doc, item?: 이 문서를 만든 쪽지·공문 번호} → 이 문서를 넣을 만한 업무 폴더 {best, suggest:[{dir, why}], recent, dirs} (쪽지 첨부 [📁 저장] 과 같은 정하는 법)."""
    from .. import attachsuggest, tidysim
    _, meta, p = _output_doc(app, body)
    return attachsuggest.suggest(app.db, app.config, getattr(app, "fileorg", None), name=p.name, file_text=tidysim.file_head(p),
                                 **attachsuggest.of_item(app.db, body.get("item") or meta.get("item")))


@api("POST", "/api/hwpedit/place")
def post_hwpedit_place(app, q, body):
    """{doc, dir | new_name} → 만든 문서를 업무 폴더의 그 폴더로 옮김 (같은 이름이 있으면 '이름 (2)', 덮어쓰지 않음)."""
    import shutil
    from .. import fileorg
    from .messenger import _new_folder, _work_dir
    with _SAVE_LOCK:   # 저장과 겹치지 않게 (옮기는 중에 자동 저장이 옛 자리에 쓰지 않게)
        d, meta, src = _output_doc(app, body)
        root, dst_dir = _work_dir(app, _new_folder(app, body) or text_field(body.get("dir"), "폴더", 500), make=bool(body.get("make")))
        dst = fileorg._free_name(dst_dir / src.name, set())
        try:
            shutil.move(str(src), str(dst))   # 다른 드라이브면 복사 뒤 원본 지움
        except PermissionError as e:
            raise ApiError(409, "파일이 열려 있습니다. 닫은 뒤 다시 눌러 주세요") from e
        except OSError as e:
            raise ApiError(400, f"업무 폴더에 넣지 못했습니다 ({e.strerror or type(e).__name__})") from e
        rel = dst.resolve().relative_to(root.resolve()).as_posix()
        meta.update(where="folder", rel=rel, new=False, stem=None)
        _write_meta(d, meta)
    applog.event("hwpedit", "업무 폴더로", ext=dst.suffix.lower())
    app.db.log("만든 문서를 업무 폴더에 넣음")
    r = {"ok": True, "where": "folder", "name": dst.name, "path": rel, "doc": d.name}
    _to_index(app, r)
    return r


def _find_docs(app, where, rel):
    root = _vers_root(app)
    if not root.is_dir():
        return
    rels = {rel}
    if where == "folder" and app.config["folderdoc_folder"]:   # 탐색기에서 옮겨 판 기록엔 아직 옛 자리인 것도
        rels |= {o for o in movedpaths.olds(app.db, rel) if not (Path(app.config["folderdoc_folder"]) / o).exists()}
    for d in root.iterdir():
        meta = _read_meta(d) if d.is_dir() and DOC_ID.match(d.name) else None
        if meta and meta.get("where") == where and meta.get("rel") in rels and not meta.get("gone"):
            yield d.name, meta


def _find_doc(app, where, rel):
    return next(_find_docs(app, where, rel), (None, None))


@api("GET", "/api/hwpedit/versions")
def get_hwpedit_versions(app, q, body):
    """?doc=번호, 또는 ?path=업무 폴더 파일 / ?output=만든 문서 이름 → 편집기가 만든 파일이면 그 판 목록."""
    if q.get("doc"):
        d = _doc_dir(app, q["doc"])
        meta = _read_meta(d)
        need(meta, "판 기록이 없습니다", 404)
        return _versions_reply(d.name, meta)
    doc, meta = _find_doc(app, "outputs", q["output"]) if q.get("output") else hwpown.folder_doc(app, q.get("path") or "")
    return {**_versions_reply(doc, meta), "source": hwpown.source_of(app, meta)} if doc else {"doc": None, "versions": []}


@api("GET", "/api/hwpedit/version")
def get_hwpedit_version(app, q, body):
    """?doc=번호&n=판 → 그 판 파일."""
    d = _doc_dir(app, q.get("doc"))
    meta = _read_meta(d)
    need(meta, "판 기록이 없습니다", 404)
    try:
        n = int(q.get("n") or 0)
    except ValueError:
        n = 0
    v = next((x for x in meta.get("versions", []) if x["n"] == n), None)
    need(v, "그 판이 없습니다 (오래된 자동 저장 판은 정리됨)", 404)
    p = d / v["file"]
    need(p.is_file(), "그 판 파일이 없습니다", 404)
    return _send(p)
