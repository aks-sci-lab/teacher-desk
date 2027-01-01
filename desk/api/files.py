"""서버 API: 업무 폴더 색인·문서 작성(서식)·파일 정리·태그 파일 탐색기.

desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)와 기능 모듈

# ---- 문서 작성: 폴더 색인 → 관련 파일 찾기 → 문서·서식 채우기 (0.6.0) ----
FORM_META = folderdoc.FORM_META
ITEM_EXTRA_CHARS = 6000   # 공문 한 건을 참고자료로 보낼 때 (요약 + 본문 앞부분)


def _folderdoc_dir(app):
    return Path(app.config.data_dir) / "documents"


def _form_file(app):
    meta = app.db.get_meta(FORM_META)
    if not meta:
        return None, None
    p = _folderdoc_dir(app) / "forms" / ("current" + Path(meta["name"]).suffix.lower())
    return (meta, p) if p.is_file() else (None, None)


@api("GET", "/api/folderdoc")
def get_folderdoc(app, q, body):
    meta, _ = _form_file(app)
    return {"folder": app.config["folderdoc_folder"], "ai_enabled": bool(app.config["ai_enabled"]),
            "index": folderdoc.counts(app.db), "job": app.folderdoc.status(), "form": meta,
            "outputs": folderdoc.list_outputs(_folderdoc_dir(app))}


@api("POST", "/api/folderdoc/index")
def post_folderdoc_index(app, q, body):
    """[색인 만들기]를 눌렀을 때만 (자동으로 돌지 않음)."""
    try:
        # 0.6.55 AI 요약을 켜면 예전 모양 요약도 한 번에 100개씩 새 모양으로 (따로 고르는 체크 칸은 없앰)
        with_ai = bool(body.get("ai"))
        app.folderdoc.start_index(with_ai=with_ai, resummarize=with_ai, confirm=body.get("confirm") is True)
    except folderdoc.NeedConfirm as e:
        # 0.6.99 유료 API 로 30개 넘게 요약: 화면이 "계속할까요?" 를 묻고 confirm: true 로 다시 보냄
        return {"ok": False, "need_confirm": True, "count": e.count, "message": str(e)}
    except (folderdoc.FolderDocError, ai.AIError) as e:
        raise ApiError(400, str(e))
    return {"ok": True}


@api("POST", "/api/folderdoc/stop")
def post_folderdoc_stop(app, q, body):
    app.folderdoc.stop()
    return {"ok": True}


def fileorg_moved(db, config, root, pairs):
    """파일 정리로 옮긴 파일의 경로를 수집 기록·문서 작성 색인에서도 바꿈 (옮긴 파일을 다시 읽지 않게)."""
    from ..collect import collectkeep, move_seen_path
    full = [(Path(root) / a, Path(root) / b) for a, b in pairs]
    folderdoc.move_paths(db, config["folderdoc_folder"], full)
    _attach_moved(db, root, full)
    _items_moved(db, full)
    from ..hwpmoved import follow
    follow(config.data_dir, config["folderdoc_folder"], full)
    w = collectkeep.Batch(db)   # 수집 기록 경로 바꾸기는 모아서 한 번에 저장 (1,000개를 옮겨도 저장은 몇 번만)
    for key in ("edufine_folder", "coolmessenger_folder"):
        if not config[key]:
            continue
        base = Path(config[key])
        rb = base.resolve()
        for a, b in full:
            try:
                ra, rbb = a.resolve().relative_to(rb), b.resolve().relative_to(rb)
            except ValueError:
                continue
            move_seen_path(w, str(base / ra), str(base / rbb))
    w.flush()


def _attach_moved(db, root, full):
    """쿨메신저 첨부 기록(attach_files)의 지금 위치·분류도 바꿈 (수신함 [폴더]·출처 분류가 옮긴 파일을 찾게, 0.6.43)."""
    from .. import attachfile
    attachfile.ensure_schema(db)
    rows = db.query("SELECT id, path FROM attach_files")
    if not rows:
        return

    def key(p):
        try:
            return str(Path(p).resolve()).lower()
        except OSError:
            return str(p).lower()
    by_path = {}
    for r in rows:
        by_path.setdefault(key(r["path"]), []).append(r["id"])
    base = Path(root).resolve()
    for a, b in full:
        ids = by_path.get(key(a))
        if not ids:
            continue
        try:
            cat = folderdoc.category_of(Path(b).resolve().relative_to(base).as_posix())
            cat = "" if cat == "받은 파일" else cat
        except (ValueError, OSError):
            cat = ""
        try:   # F2: 유사도로 정해 기다리던 것은 '비슷한 파일(승인)'
            src = Path(a).resolve().relative_to(base).as_posix()
            w = db.one("SELECT how FROM auto_tidy WHERE root = ? AND src = ? ORDER BY id DESC LIMIT 1", (str(base), src))
        except (ValueError, OSError):
            w = None
        done = f"{w['how']}(승인)" if w and w["how"] == "비슷한 파일" else "AI(승인)"
        for i in ids:   # F1: '정리 기다림' 이던 첨부를 승인해 옮기면 'AI(승인)'
            db.execute("UPDATE attach_files SET path = ?, category = ?, "
                       "how = CASE WHEN how = ? THEN ? ELSE how END WHERE id = ?",
                       (str(b), cat, attachfile.PENDING, done, i))


def _items_moved(db, full):
    """F1: 에듀파인 공문 본문 파일 자리(items.file_path)도 따라감 (승인해 옮긴 공문을 수신함에서 열 수 있게)."""
    rows = db.query("SELECT id, file_path FROM items WHERE file_path IS NOT NULL AND file_path != ''")
    if not rows:
        return

    def key(p):
        try:
            return str(Path(p).resolve()).lower()
        except OSError:
            return str(p).lower()
    by_path = {}
    for r in rows:
        by_path.setdefault(key(r["file_path"]), []).append(r["id"])
    for a, b in full:
        for i in by_path.get(key(a), []):
            db.execute("UPDATE items SET file_path = ? WHERE id = ?", (str(b), i))


def _plan_view(plan):
    if not plan:
        return None
    return {**{k: plan[k] for k in ("id", "folder", "mode_name", "kept", "limit", "groups", "recursive")},
            "count": len(plan["moves"]), "moves": plan["moves"][:300], "max": plan.get("max", fileorg.MAX_MOVES),
            "recent": plan.get("recent", 0), "unsure": plan.get("unsure", 0), "ai_calls": plan.get("ai_calls", 0)}


@api("POST", "/api/edufine/folder")
def edufine_folder_pick(app, q, body):
    """공문 받는 폴더를 업무 폴더 안 '에듀파인 받은 공문'으로 정함 (비어 있을 때만, 설정 › 에듀파인 공문 [이 폴더 쓰기])."""
    from .. import edufolder
    need(app.config["folderdoc_folder"], "업무 폴더를 먼저 골라 주세요")
    need(edufolder.first_pick(app.config) or app.config["edufine_folder"], "업무 폴더 안에 폴더를 만들지 못했습니다. 업무 폴더가 있는지 확인해 주세요")
    return {"ok": True, "settings": app.config.public()}


@api("GET", "/api/fileorg")
def get_fileorg(app, q, body):
    return {"folder": app.config["folderdoc_folder"], "rules": app.fileorg.rules() or "",
            "example": fileorg.EXAMPLE_RULES, "modes": fileorg.MODES, "history": app.fileorg.history(),
            "ai": app.fileorg.ai_settings(), "ai_job": app.fileorg.ai_status(),
            "plan": _plan_view(app.fileorg.plan), "weekly": bool(app.config["fileorg_weekly"]),
            "ai_enabled": bool(app.config["ai_enabled"]),
            "limits": {"moves": fileorg.AI_MAX_MOVES, "calls": fileorg.AI_MAX_CALLS, "recent_days": fileorg.RECENT_DAYS}}


@api("POST", "/api/fileorg/preview")
def post_fileorg_preview(app, q, body):
    mode = body.get("mode", "")
    try:
        if mode == "ai":   # 0.6.35 AI 분류: 폴더 목록을 저장하고 뒤에서 미리보기 (끝나면 GET /api/fileorg 의 plan)
            app.fileorg.set_ai_settings(body.get("folders"), body.get("by_year"))
            app.fileorg.start_ai_preview(body.get("folder") or None, bool(body.get("recursive")))
            return {"started": True}
        plan = app.fileorg.preview(mode, body.get("folder") or None, bool(body.get("recursive")), body.get("rules"))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    except (folderdoc.FolderDocError, ai.AIError) as e:
        raise ApiError(400, str(e))
    return _plan_view(plan)


@api("POST", "/api/fileorg/ai-settings")
def post_fileorg_ai_settings(app, q, body):
    """0.6.55 분류 폴더 목록·학년도 폴더를 미리보기 없이 저장 (정리 도우미 '한꺼번에 나누기' 의 [목록 저장])."""
    folders = body.get("folders")
    if folders is not None and not isinstance(folders, str):
        raise ApiError(400, "폴더 목록이 잘못되었습니다")
    try:
        app.fileorg.set_ai_settings(folders, body.get("by_year"))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    return app.fileorg.ai_settings()


@api("POST", "/api/fileorg/apply")
def post_fileorg_apply(app, q, body):
    try:
        return app.fileorg.apply(str(body.get("id", "")))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/fileorg/undo")
def post_fileorg_undo(app, q, body):
    try:
        return app.fileorg.undo(body.get("id") or None)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("GET", "/api/folderdoc/search")
def get_folderdoc_search(app, q, body):
    from .. import folderfresh, wordfiles
    task = text_field(q.get("q"), "작업 내용", 300)
    outputs = folderdoc.find_outputs(_folderdoc_dir(app), task)   # 만든 문서는 업무 폴더를 안 써도 찾음
    if not folder_on(app.config):   # F4 업무 폴더 쓰기 끔: 색인은 남아 있어도 찾기(Ctrl+K)에 파일을 보이지 않음
        return {"files": [], "category": "", "form_suggest": None, "outputs": outputs}
    folderfresh.before_search(app.db, app.config, task)
    found = folderdoc.search(app.db, task, limit=30, detail=True, one_copy=True)
    return {**found, "files": wordfiles.having_word(app.db, task, found["files"])[:10], "outputs": outputs}   # 0.6.35 분류·서식 후보도


# ---------------- 🏷 파일 탐색기 (0.6.37): 태그로 업무 폴더 파일 찾기 ----------------
@api("GET", "/api/filetags")
def get_filetags(app, q, body):
    """태그 목록. 색인 중이 아니면 바뀐 파일만 자동 태그를 맞춤 (파일을 새로 열지 않음)."""
    from .. import filetags
    filetags.ensure_schema(app.db)
    if not app.folderdoc.busy() and filetags.retag(app.db, budget=0.3).get("more"):
        filetags.retag_later(app.db)   # 0.6.59 오래 걸리면 화면은 바로 보이고 나머지는 뒤에서
    folder = app.config["folderdoc_folder"]
    other = folder and app.db.one("SELECT 1 FROM folder_files WHERE folder != ? LIMIT 1", (folderdoc.index_key(folder),))
    return {"folder": folder, "ai_enabled": bool(app.config["ai_enabled"]), "index": folderdoc.counts(app.db),
            "job": app.folderdoc.status(), "tags": filetags.tag_list(app.db), "folder_changed": bool(other),
            "can_open": hasattr(os, "startfile"), "tagging": filetags.retagging()}


@api("GET", "/api/filetags/files")
def get_filetags_files(app, q, body):
    from .. import filetags, otherfiles
    tags = [t for t in (q.get("tags") or "").split("\n") if t.strip()][:8]
    word, folder = text_field(q.get("q"), "찾을 말", 100) or "", text_field(q.get("folder"), "폴더", 500) or ""
    sort, desc = q.get("sort") or "mtime", q.get("desc", "1") != "0"
    r = filetags.files(app.db, tags, word, folder=folder, include=text_field(q.get("include"), "파일", 500) or "", sort=sort, desc=desc)
    if q.get("others") == "1" and not tags:   # 폴더 창: 내용을 읽지 않는 종류(.xls·그림·.zip …)도 이름으로 (otherfiles.py)
        otherfiles.merge(r, otherfiles.listing(app.db, app.config["folderdoc_folder"], folder, word), sort, desc)
    return r


@api("GET", "/api/filetags/folders")
def get_filetags_folders(app, q, body):
    """파일 탐색기 왼쪽 폴더 나무 (0.6.41): 색인된 파일 경로로만."""
    from .. import filetags, otherfiles
    extra = [x["path"] for x in otherfiles.listing(app.db, app.config["folderdoc_folder"])] if q.get("others") == "1" else ()
    return filetags.folder_tree(app.db, extra)


@api("GET", "/api/filetags/file")
def get_filetags_file(app, q, body):
    from .. import filetags
    try:
        return filetags.detail(app.db, text_field(q.get("path"), "파일", 500, required=True))
    except filetags.TagError as e:
        raise ApiError(404, str(e))


@api("GET", "/api/filetags/related")
def get_filetags_related(app, q, body):
    from .. import filetags
    try:
        return filetags.related_all(app.db, text_field(q.get("path"), "파일", 500, required=True))
    except filetags.TagError as e:
        raise ApiError(404, str(e))


@api("POST", "/api/filetags/tag")
def post_filetags_tag(app, q, body):
    from .. import filetags
    try:
        tag = filetags.add_tag(app.db, text_field(body.get("path"), "파일", 500, required=True),
                               text_field(body.get("tag"), "태그", 40, required=True))
    except filetags.TagError as e:
        raise ApiError(400, str(e))
    return {"ok": True, "tag": tag}


@api("POST", "/api/filetags/untag")
def delete_filetags_tag(app, q, body):
    from .. import filetags
    ok = filetags.remove_tag(app.db, text_field(body.get("path"), "파일", 500, required=True),
                             text_field(body.get("tag"), "태그", 40, required=True))
    need(ok, "그 태그가 없습니다", 404)
    return {"ok": True}


@api("POST", "/api/filetags/find")
def post_filetags_find(app, q, body):
    """AI 채팅창의 '○○ 양식 찾아줘' (0.6.37): 파일 찾기 말이면 AI 없이 색인·태그로 찾아 목록. 아니면 {'match': False}."""
    from .. import filetags
    question = text_field(body.get("question"), "질문", 2000, True)
    if not filetags.is_find(question):
        return {"match": False}
    r = filetags.find(app.db, question)
    return {"match": True, **r, "indexed": folderdoc.counts(app.db)["files"], "can_open": hasattr(os, "startfile")}


@api("POST", "/api/filetags/open")
def post_filetags_open(app, q, body):
    """[열기]: 기본 프로그램으로 / [폴더에서 보기]: 탐색기에서 그 파일을 골라 둠 (윈도우, 업무 폴더 파일만. 실행되는 파일은 열지 않음)."""
    from .. import fileopened, filetags, otherfiles
    rel = text_field(body.get("path"), "파일", 500, required=True)
    other = body.get("other") is True   # 폴더 창에서 이름만 보이는 종류
    try:
        if other:
            p = otherfiles.file_path(app.db, app.config["folderdoc_folder"], rel, opening=not body.get("select"))
        else:
            p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except filetags.TagError as e:
        raise ApiError(400, str(e))
    need(os.name == "nt", "파일 열기는 윈도우에서만 됩니다")
    if body.get("select"):
        import subprocess
        subprocess.Popen(["explorer", "/select,", str(p)])   # noqa: S603 S607 — 색인된 업무 폴더 파일만
    else:
        os.startfile(str(p))  # noqa: S606 — 색인된 업무 폴더 파일만
        if not other:
            fileopened.record(app.db, rel, "native")
        else:
            app.db.log("폴더 창에서 앱이 안 읽는 파일을 원래 프로그램으로 엶")   # 못 열면 윈도우가 오류를 냄 → 여기까지 안 옴
    return {"ok": True}


@api("POST", "/api/filetags/open-folder")
def post_filetags_open_folder(app, q, body):
    """📁 폴더 배지 클릭 시 해당 폴더를 윈도우 탐색기로 바로 엶 (업무 폴더 안 실제 폴더만, 0.6.87)."""
    from .. import filetags
    rel_dir = text_field(body.get("dir"), "폴더", 500) or ""
    try:
        p = filetags.dir_path(app.config["folderdoc_folder"], rel_dir)
    except filetags.TagError as e:
        raise ApiError(400, str(e))
    need(os.name == "nt", "폴더 열기는 윈도우에서만 됩니다")
    os.startfile(str(p))  # noqa: S606 — 업무 폴더 안 실제 폴더만
    return {"ok": True}


@api("GET", "/api/filetags/recent")
def get_filetags_recent(app, q, body):
    """최근 열어본 파일 목록 (0.6.65)."""
    from .. import fileopened
    try:
        limit = int(q.get("limit") or 50)
    except ValueError:
        limit = 50
    return fileopened.recent(app.db, text_field(q.get("q"), "찾을 말", 100) or "", limit=limit)


@api("DELETE", "/api/filetags/recent")
def delete_filetags_recent(app, q, body):
    """열어본 파일 목록에서 한 건 빼기(?path=...) 또는 전체 비우기 (0.6.65)."""
    from .. import fileopened
    path = text_field(q.get("path"), "파일", 500) or None
    return {"ok": True, "removed": fileopened.remove(app.db, path)}


VIEW_MAX = 50 * 1024 * 1024


def _filetags_path(app, path):
    from .. import filetags
    try:
        return filetags.file_path(app.db, app.config["folderdoc_folder"], text_field(path, "파일", 500, required=True))
    except filetags.TagError as e:
        raise ApiError(400, str(e))


@api("GET", "/api/filetags/raw")
def get_filetags_raw(app, q, body):
    """앱 안에서 보기 (0.6.59): PDF 는 그대로 보냄. 색인에 있는 업무 폴더 파일만, 50MB 까지."""
    from .. import fileopened
    rel = text_field(q.get("path"), "파일", 500, required=True)
    p = _filetags_path(app, rel)
    need(p.suffix.lower() == ".pdf", "PDF 만 바로 볼 수 있습니다", 400)
    need(p.stat().st_size <= VIEW_MAX, "파일이 너무 큽니다 (50MB 초과)", 413)
    from ..cloudfs import read_bytes
    data = read_bytes(p)
    if q.get("from") != "chat":   # 0.6.120 채팅창이 스캔 PDF 를 읽으려고 받을 때는 '연 파일' 기록 안 함
        fileopened.record(app.db, rel, "app")
    return 200, data, "application/pdf", {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


@api("POST", "/api/filetags/preview")
def post_filetags_preview(app, q, body):
    """앱 안에서 보기 (0.6.59): 엑셀 등은 이 PC 의 프로그램으로 PDF 로 바꿔 보여 줌 (윈도우). 안 되면 화면이 '읽은 글자'로."""
    from .. import fileopened
    rel = text_field(body.get("path"), "파일", 500, required=True)
    p = _filetags_path(app, rel)
    try:
        data = preview.pdf_bytes(p)
    except preview.PreviewError as e:
        raise ApiError(400, str(e)) from e
    fileopened.record(app.db, rel, "app")
    return 200, data, "application/pdf", {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


@api("GET", "/api/filetags/text")
def get_filetags_text(app, q, body):
    """앱 안에서 보기 (0.6.59): 색인할 때 읽어 둔 글자 (파일을 새로 열지 않음)."""
    from .. import fileopened
    path = text_field(q.get("path"), "파일", 500, required=True)
    r = app.db.one("SELECT text, error FROM folder_files WHERE path = ?", (path,))
    need(r, "색인에 없는 파일입니다", 404)
    fileopened.record(app.db, path, "app")
    return {"text": r["text"] or "", "error": r["error"]}


@api("POST", "/api/folderdoc/form-from-file")
def post_folderdoc_form_from_file(app, q, body):
    """업무 폴더 파일(예: 작년 회의록, '양식' 폴더 서식)을 서식으로 (0.6.35). 10MB 까지.
    0.6.55 '양식' 폴더는 색인 없이 바로 읽어 목록에 나오므로(한글 편집기 [양식에서 시작]과 같은 목록), 색인에 없어도
    업무 폴더 안의 .hwp·.hwpx·.docx 면 받음 (폴더 밖 경로는 막음)."""
    from .. import examlock
    rel = text_field(body.get("path"), "파일", 500, required=True)
    base = app.config["folderdoc_folder"]
    need(base, "업무 폴더를 먼저 고르세요")
    root = Path(base).resolve()
    p = (root / rel).resolve()
    need(root in p.parents and p.is_file(), "파일을 찾을 수 없습니다", 404)
    need(not examlock.is_locked(app.db, p.relative_to(root).as_posix()), "🔒 시험 잠금 폴더의 파일은 서식으로 쓸 수 없어요", 403)
    need(p.suffix.lower() in (".hwp", ".hwpx", ".docx"), "서식은 .hwp · .hwpx · .docx 만 됩니다")
    need(p.stat().st_size <= 10 * 1024 * 1024, "서식 파일이 너무 큽니다 (10MB 초과)")
    return post_folderdoc_form(app, q, {"name": p.name, "data": base64.b64encode(p.read_bytes()).decode()})


@api("POST", "/api/folderdoc/form")
def post_folderdoc_form(app, q, body):
    """서식 파일 올리기 (base64). 채울 칸과 미리보기 그림이 있는지 돌려줌."""
    from .. import formfill
    name = text_field(body.get("name"), "파일 이름", 200, required=True)
    try:
        data = base64.b64decode(body.get("data") or "", validate=True)
    except (binascii.Error, ValueError):
        raise ApiError(400, "서식 파일을 읽을 수 없습니다")
    try:
        form = formfill.Form(name, data)
        fields = form.fields()
    except formfill.FormError as e:
        raise ApiError(400, str(e))
    d = _folderdoc_dir(app) / "forms"
    d.mkdir(parents=True, exist_ok=True)
    for old in d.glob("current.*"):
        old.unlink()
    (d / ("current" + form.ext)).write_bytes(data)
    meta = {"name": Path(name).name, "kind": form.kind, "fields": fields, "preview": bool(form.preview_png())}
    app.db.set_meta(FORM_META, meta)
    return meta


@api("DELETE", "/api/folderdoc/form")
def delete_folderdoc_form(app, q, body):
    for old in (_folderdoc_dir(app) / "forms").glob("current.*"):
        old.unlink()
    app.db.set_meta(FORM_META, None)
    return {"ok": True}


@api("GET", "/api/folderdoc/form")
def get_folderdoc_form(app, q, body):
    """현재 올려 둔 학교 서식 정보 (이름·칸 목록). 없으면 None."""
    meta, _ = _form_file(app)
    return {"form": meta}


@api("POST", "/api/folderdoc/form/fill")
def post_folderdoc_form_fill(app, q, body):
    """채팅창에서 확인·수정한 칸 값으로 원본 학교 서식을 그대로 채워 만든 문서 폴더에 저장 (0.6.83)."""
    from datetime import datetime
    from .. import formfill
    meta, p = _form_file(app)
    need(meta and p, "올린 서식이 없습니다. 양식(.hwp · .hwpx · .docx)을 먼저 올려 주세요.")
    raw_vals = body.get("values")
    need(isinstance(raw_vals, dict) and len(raw_vals) > 0, "채울 칸 내용이 비어 있습니다.")
    try:
        form = formfill.Form(meta["name"], p.read_bytes())
        fields = form.fields()
    except formfill.FormError as e:
        raise ApiError(400, str(e)) from e
    valid_ids = {x["id"] for x in fields}
    values = {}
    for k, v in raw_vals.items():
        if k in valid_ids and isinstance(v, str) and v.strip():
            # 학생 이름은 한글 양식과 같게 그대로 넣음 (2026-12-25 점검 45). AI 로 보낼 때 가리는 것은 그대로
            values[k] = v.strip()[:4000]
    need(values, "서식 칸과 맞는 채울 내용이 없습니다.")
    try:
        filled = form.fill(values)
        data = form.to_bytes()
    except formfill.FormError as e:
        raise ApiError(400, str(e)) from e
    out_dir = _folderdoc_dir(app)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem_in = text_field(body.get("title"), "파일 이름", 60) or Path(meta["name"]).stem
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    out_name = f"{folderdoc.safe_name(stem_in)}_채움_{stamp}{form.ext}"
    (out_dir / out_name).write_bytes(data)
    labels = {x["id"]: x["label"] for x in fields}
    return {
        "file": out_name,
        "filled": [{"id": k, "label": labels.get(k, ""), "text": values[k]} for k in filled],
        "not_filled": [x["label"] for x in fields if x["id"] not in filled and not x.get("text")],
    }


@api("GET", "/api/folderdoc/form/preview")
def get_folderdoc_form_preview(app, q, body):
    from .. import formfill
    meta, p = _form_file(app)
    need(meta, "올린 서식이 없습니다", 404)
    png = formfill.Form(meta["name"], p.read_bytes()).preview_png()
    need(png, "이 서식에는 미리보기 그림이 없습니다", 404)
    return (200, png, "image/png", {"Cache-Control": "no-store"})


@api("POST", "/api/folderdoc/draft")
def post_folderdoc_draft(app, q, body):
    task = text_field(body.get("task"), "작업 내용", 300, required=True)
    paths = body.get("files") or []
    extras = []
    if body.get("item_id"):   # 0.6.35 수신함 공문의 [보고서 초안]: 그 공문의 요약·본문을 참고자료로
        need(str(body["item_id"]).isdigit(), "공문 번호가 잘못되었습니다")
        it = app.db.one("SELECT title, body, ai_summary FROM items WHERE id = ?", (int(body["item_id"]),))
        need(it, "공문을 찾을 수 없습니다", 404)
        text = "\n".join(x for x in (it["ai_summary"] or "", it["body"] or "") if x)
        extras.append({"name": f"공문 {it['title'] or ''}"[:40], "text": text[:ITEM_EXTRA_CHARS]})
    need(isinstance(paths, list) and all(isinstance(x, str) for x in paths) and len(paths) <= 8
         and (paths or extras), "참고할 파일을 1~8개 고르세요")
    form = None
    if body.get("use_form"):
        meta, p = _form_file(app)
        need(meta, "올린 서식이 없습니다")
        form = (meta["name"], p.read_bytes())
    fmt = "hwpx"   # 0.6.92 새 초안은 한글만 (워드로 새로 만들기는 없앰)
    try:
        app.folderdoc.start_draft(task, paths, form, fmt, extras=extras)
    except (folderdoc.FolderDocError, ai.AIError) as e:
        raise ApiError(400, str(e))
    return {"ok": True}


@api("GET", "/api/folderdoc/output")
def get_folderdoc_output(app, q, body):
    try:
        p = folderdoc.output_path(_folderdoc_dir(app), q.get("name", ""))
    except folderdoc.FolderDocError as e:
        raise ApiError(404, str(e))
    ctype = {".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
             ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
             ".hwpx": "application/hwp+zip", ".hwp": "application/x-hwp"}[p.suffix.lower()]
    from urllib.parse import quote
    return (200, p.read_bytes(), ctype, {"Cache-Control": "no-store",
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(p.name)}"})


# ---------------- 🧹 정리 도우미·새 파일 자동 정리 (0.6.43, desk/tidy.py) ----------------
def _tidy_ask(app):
    """업무자료 AI (꺼져 있으면 None: 낱말·출처로만 정함)."""
    if not app.config["ai_enabled"]:
        return None
    try:
        return app.folderdoc.ask_factory()
    except Exception:
        return None


def _tidy_view(plan):
    from .. import tidy
    return {"id": plan["id"], "mode": plan["mode"], "mode_name": plan["mode_name"], "count": len(plan["moves"]),
            "moves": plan["moves"][:500], "vgroups": plan.get("vgroups", [])[:300],
            "entries": plan.get("entries", [])[:500], "options": plan.get("options", []),
            "sub": plan.get("sub", ""), "prev_dir": tidy.PREV_DIR}


@api("GET", "/api/tidy")
def get_tidy(app, q, body):
    from .. import tidy
    tidy.ensure_schema(app.db)
    root = app.config["folderdoc_folder"]
    dirs = []
    if root and Path(root).is_dir():   # 자동 정리에 넣을 하위 폴더 고르기 (맨 위 폴더와 그 아래 한 층만, 이름만)
        try:
            for d in sorted(Path(root).iterdir()):
                if d.is_dir() and not tidy._skip_dir(d.name):
                    dirs.append(d.name)
                    dirs += [f"{d.name}/{e.name}" for e in sorted(d.iterdir()) if e.is_dir() and not tidy._skip_dir(e.name)][:30]
        except OSError:
            pass
    return {"folder": root, "summary": tidy.summary(app.db, app.fileorg, fresh=bool(q.get("fresh"))),
            "auto": {"on": tidy_on(app.config), "dirs": app.auto_tidy.dirs(), "all_dirs": dirs[:300],
                     "recent": app.auto_tidy.recent(), "options": _tidy_options(app), "pending": app.auto_tidy.pending(),
                     "ask": app.auto_tidy.ask_first(), "attach_moved": __import__("desk.tidyhist", fromlist=["x"]).attach_count(app.db, app.fileorg)},
            "history": app.fileorg.history(), "ai_enabled": bool(app.config["ai_enabled"]),
            "can_open": hasattr(os, "startfile"), "quarantine": _quar_count(app)}


def _quar_count(app):
    """격리 폴더 칸에 보여 줄 파일 수 (이름만 셈). 옛 휴지통 폴더에 남은 것도 더함 (열면 격리 폴더로 합쳐짐)."""
    from .. import tidy
    try:
        root = tidy._root(app.fileorg)
    except fileorg.OrgError:
        return 0
    n = tidy.quarantine_items(app.db, root, 0)["count"]
    old = root / tidy.TRASH_DIR
    if old.is_dir() and not tidy._is_link(old):
        n += sum(len(names) for _d, _s, names in os.walk(old))
    return n


def _tidy_options(app):
    from .. import tidy
    try:
        root = tidy._root(app.fileorg)
    except fileorg.OrgError:
        return []
    return tidy.Decider(app.db, app.config, app.fileorg, root, files=[]).options()


@api("POST", "/api/tidy/preview")
def post_tidy_preview(app, q, body):
    from .. import tidy
    kind = body.get("kind")
    try:
        if kind == "versions":
            plan = tidy.preview_versions(app.db, app.fileorg)
        elif kind == "source":
            plan = tidy.preview_source(app.db, app.fileorg, ask=_tidy_ask(app))
        elif kind == "folder":
            plan = tidy.preview_folder(app.db, app.fileorg, text_field(body.get("folder"), "폴더", 500, required=True),
                                       ask=_tidy_ask(app))
        else:
            raise ApiError(400, "정리 종류가 잘못되었습니다")
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    return _tidy_view(plan)


@api("POST", "/api/tidy/apply")
def post_tidy_apply(app, q, body):
    from .. import tidy
    picks = body.get("picks")
    if picks is not None and not isinstance(picks, dict):
        raise ApiError(400, "고른 것이 잘못되었습니다")
    try:
        r = tidy.apply(app.db, app.fileorg, str(body.get("id", "")), picks)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    tidy._summary_cache.clear()
    return r


@api("POST", "/api/tidy/auto")
def post_tidy_auto(app, q, body):
    """자동 정리 켜기·끄기와 넣을 하위 폴더."""
    from .. import tidy
    if "on" in body:   # F4: 정리 도우미의 켜기도 ⚙ 설정 › 📂 업무 폴더의 '자료 정리' 하나를 켜고 끔
        app.config.update({"tidy_use": bool(body["on"])})
        app.auto_tidy.sync()   # 켤 때 그때 있던 파일을 바로 적어 둠, 끄면 지움
    if "ask" in body:
        app.auto_tidy.set_ask_first(bool(body["ask"]))
    if "dirs" in body:
        if not isinstance(body["dirs"], list):
            raise ApiError(400, "폴더 목록이 잘못되었습니다")
        try:
            app.auto_tidy.set_dirs(body["dirs"])
        except fileorg.OrgError as e:
            raise ApiError(400, str(e))
    return {"on": tidy_on(app.config), "dirs": app.auto_tidy.dirs(), "ask": app.auto_tidy.ask_first()}


@api("POST", "/api/tidy/auto/undo")
def post_tidy_auto_undo(app, q, body):
    from .. import tidy
    try:
        return app.auto_tidy.undo(int(body.get("id") or 0))
    except (fileorg.OrgError, ValueError) as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/auto/move")
def post_tidy_auto_move(app, q, body):
    from .. import tidy
    try:
        return app.auto_tidy.move(int(body.get("id") or 0), text_field(body.get("dir"), "폴더", 300) or "")
    except (fileorg.OrgError, ValueError) as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/open")
def post_tidy_open(app, q, body):
    """정리 도우미의 [열기]: 업무 폴더 안 파일만 (색인 전 파일도)."""
    from .. import tidy
    rel = text_field(body.get("path"), "파일", 500, required=True)
    try:
        root = tidy._root(app.fileorg).resolve()
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    p = (root / rel).resolve()
    need(root in p.parents and p.is_file(), "업무 폴더 안 파일이 아닙니다", 400)
    need(os.name == "nt", "파일 열기는 윈도우에서만 됩니다")
    if body.get("select"):
        import subprocess
        subprocess.Popen(["explorer", "/select,", str(p)])   # noqa: S603 S607 — 업무 폴더 안 파일만
    else:
        os.startfile(str(p))  # noqa: S606 — 업무 폴더 안 파일만
    return {"ok": True}


# ---------------- 0.6.93 정리 규칙 키우기·AI 분류 승인·삭제(0.6.107 부터 격리 폴더로) ----------------
def _image_bytes(v):
    import base64
    if not v:
        return None
    if not isinstance(v, str):
        raise ApiError(400, "사진이 잘못되었습니다")
    raw = v.split(",", 1)[1] if v.startswith("data:") and "," in v else v
    try:
        data = base64.b64decode(raw, validate=False)
    except ValueError:
        raise ApiError(400, "사진을 읽지 못했습니다")
    if not data or len(data) > 8 * 1024 * 1024:
        raise ApiError(400, "사진은 8MB 까지입니다")
    return data


@api("GET", "/api/tidyrules")
def get_tidyrules(app, q, body):
    from .. import tidy, tidyrules
    tidy.ensure_schema(app.db)
    return {"rules": tidyrules.rules_text(app.fileorg), "history": tidyrules.history(app.db),
            "feedback": tidyrules.feedback_rows(app.db), "pending": app.auto_tidy.pending(),
            "ai_enabled": bool(app.config["ai_enabled"])}


@api("POST", "/api/tidyrules/propose")
def post_tidyrules_propose(app, q, body):
    """선생님의 말(+사진)로 정리 규칙을 고칠 제안. 규칙은 아직 안 바뀜 (미리 세어 본 영향과 함께)."""
    from .. import tidyrules
    text = body.get("text")
    if text is not None and not isinstance(text, str):
        raise ApiError(400, "글이 잘못되었습니다")
    image = _image_bytes(body.get("image"))
    names = [s["name"] for s in app.db.students()]

    def image_ask(prompt, system, max_tokens, data):   # 사진도 데스크 AI 설정(0.6.150)을 따름
        base = app.config["ai_base"]
        model = ai.vision_model(app.config)
        if not ai.is_external(model):
            ai.check_local(base)
        return ai.ask(base, model, prompt, system=system, max_tokens=max_tokens, db=app.db, images=[data])
    try:
        ask = app.folderdoc.ask_factory() if not image else None
        return tidyrules.propose(app.db, app.fileorg, text or "", ask, names, image_ask=image_ask, image=image)
    except (fileorg.OrgError, folderdoc.FolderDocError, ai.AIError) as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidyrules/apply")
def post_tidyrules_apply(app, q, body):
    from .. import tidyrules
    try:
        return tidyrules.apply(app.db, app.fileorg, str(body.get("id", "")))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidyrules/undo")
def post_tidyrules_undo(app, q, body):
    from .. import tidyrules
    try:
        return tidyrules.undo(app.db, app.fileorg, body.get("id") or None)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidyrules/feedback")
def post_tidyrules_feedback(app, q, body):
    from .. import tidyrules
    try:
        tidyrules.record_feedback(app.db, str(body.get("kind", "")), str(body.get("text", "")))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    return {"ok": True}


def _ids(body):
    ids = body.get("ids")
    if not isinstance(ids, list) or not ids or not all(isinstance(i, int) for i in ids):
        raise ApiError(400, "고른 파일이 없습니다")
    return ids


@api("POST", "/api/tidy/auto/approve")
def post_tidy_auto_approve(app, q, body):
    """AI 가 정한 위치 승인 → 옮김."""
    try:
        return app.auto_tidy.approve(_ids(body))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/auto/reject")
def post_tidy_auto_reject(app, q, body):
    try:
        return app.auto_tidy.reject(_ids(body))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/trash/find")
def post_tidy_trash_find(app, q, body):
    from .. import tidyrules
    try:
        return {"files": tidyrules.find_files(app.fileorg, str(body.get("query", "")))}
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/trash")
def post_tidy_trash(app, q, body):
    """'삭제': 고른 파일을 업무 폴더 안 격리 폴더로 옮김 (0.6.107, 영구 삭제 아님, 격리 폴더 화면에서 되돌리기)."""
    paths = body.get("paths")
    if not isinstance(paths, list) or not paths or not all(isinstance(p, str) for p in paths):
        raise ApiError(400, "지울 파일을 고르세요")
    try:
        return app.auto_tidy.trash(paths)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/rename")
def post_tidy_rename(app, q, body):
    """오른쪽 클릭 [이름 바꾸기]: 같은 폴더 안에서 이름만 (덮어쓰지 않음, 정리 기록에서 되돌리기)."""
    path = text_field(body.get("path"), "파일", 500, required=True)
    name = text_field(body.get("name"), "새 이름", 200, required=True)
    try:
        return app.auto_tidy.rename_file(path, name)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/move-file")
def post_tidy_move_file(app, q, body):
    """오른쪽 클릭 [다른 폴더로 옮기기]: 업무 폴더 안의 있는 폴더로 (덮어쓰지 않음, 되돌리기 됨)."""
    path = text_field(body.get("path"), "파일", 500, required=True)
    d = text_field(body.get("dir"), "폴더", 500) or ""
    try:
        return app.auto_tidy.move_file(path, d)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/dups")
def post_tidy_dups(app, q, body):
    """내용이 똑같은 파일 묶음 찾기 (크기가 같은 것만 내용을 읽어 비교, 파일은 안 건드림)."""
    from .. import tidy
    try:
        root = tidy._root(app.fileorg)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    return tidy.find_duplicates(root)


@api("POST", "/api/tidy/dups/quarantine")
def post_tidy_dups_quarantine(app, q, body):
    """묶음마다 남길 파일 하나만 두고 나머지를 `_중복격리` 로 (색인·정리 대상에서 빠짐, 되돌리기 가능)."""
    picks = body.get("picks")
    ok = isinstance(picks, list) and picks and all(
        isinstance(p, dict) and isinstance(p.get("keep"), str) and isinstance(p.get("drop"), list)
        and all(isinstance(d, str) for d in p["drop"]) for p in picks)
    if not ok:
        raise ApiError(400, "남길 파일과 격리할 파일을 고르세요")
    try:
        return app.auto_tidy.quarantine(picks)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


# ---------------- 0.6.107 격리 폴더: 목록 · 되돌리기 · 영구 삭제 (영구 삭제는 격리 폴더 안 파일만) ----------------
def _quar_paths(body, what):
    paths = body.get("paths")
    if not isinstance(paths, list) or not paths or len(paths) > 2000 or not all(isinstance(p, str) for p in paths):
        raise ApiError(400, f"{what} 파일을 고르세요")
    return paths


@api("GET", "/api/tidy/quarantine")
def get_tidy_quarantine(app, q, body):
    """격리 폴더 안 파일 목록 (이름·크기·원래 자리). 옛 휴지통 폴더 파일은 이때 격리 폴더로 합침."""
    try:
        return app.auto_tidy.quarantine_list()
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/quarantine/restore")
def post_tidy_quarantine_restore(app, q, body):
    """격리 폴더 안 파일을 원래 자리로 (같은 이름이 있으면 '이름 (2)', 덮어쓰지 않음)."""
    paths = _quar_paths(body, "되돌릴")
    try:
        return app.auto_tidy.quarantine_restore(paths)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/quarantine/delete")
def post_tidy_quarantine_delete(app, q, body):
    """[영구 삭제] 격리 폴더 안 파일만 진짜로 지움. 화면의 확인 창을 거쳤다는 표시(confirm)가 있어야 함.
    all=true 면 [격리 폴더 비우기]. 경로 검사는 tidy.quarantine_path (밖·링크·격리 폴더 자체 거절)."""
    need(body.get("confirm") is True, "영구 삭제는 확인 창에서 한 번 더 눌러야 합니다", 400)
    try:
        if body.get("all") is True:
            return app.auto_tidy.purge_all()
        return app.auto_tidy.purge(_quar_paths(body, "영구 삭제할"))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
