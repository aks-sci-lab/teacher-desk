"""서버 API: 🔒 시험 잠금 폴더 창 (2026-12-10) — 동작은 desk/examlock.py.
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다."""

from ..server import *  # noqa: F401,F403
from .. import examlock


def _err(e):
    return ApiError(400, str(e))


def _state(app):
    folder = app.config["folderdoc_folder"]
    d = app.config.data_dir
    until = examlock.open_until(d)
    name = examlock.lock_dir(app.db)
    out = {"dir": name, "default_dir": examlock.DEFAULT_DIR, "has_folder": bool(folder),
           "exists": bool(folder and name and (Path(folder) / name).is_dir()),
           "has_password": examlock.has_password(d), "open": bool(until), "until": until if until > 0 else None,
           "unlock_min": examlock.UNLOCK_MIN, "files": [], "log": []}
    if until:   # 잠겨 있으면 파일 이름도 기록도 보이지 않음
        out["files"] = examlock.list_files(app.db, folder)
        out["log"] = examlock.read_log(d)
    return out


@api("GET", "/api/examlock")
def examlock_get(app, q, body):
    return _state(app)


@api("POST", "/api/examlock/dir")
def examlock_dir(app, q, body):
    """잠금 폴더 이름·자리 바꾸기 (잠겨 있으면 못 바꿈 — 바꾸면 옛 폴더가 풀리므로). 빈 값이면 잠금 끔."""
    d = app.config.data_dir
    try:
        examlock.need_open(d)
        v = examlock.set_lock_dir(app.db, text_field(body.get("dir"), "폴더 이름", 100))
    except examlock.LockError as e:
        raise _err(e) from e
    gone = examlock.purge_index(app.db, v)
    examlock.note(d, "자리 바꿈", v or "(끔)")
    return {**_state(app), "removed": gone}


@api("POST", "/api/examlock/password")
def examlock_password(app, q, body):
    """비밀번호 정하기·바꾸기·없애기 (new 가 빈 값이면 없앰, 이미 있으면 old 가 맞아야)."""
    d = app.config.data_dir
    new = str(body.get("new") or "")
    try:
        examlock.set_password(d, str(body.get("old") or ""), new)
    except examlock.LockError as e:
        examlock.note(d, "비밀번호 틀림")
        raise _err(e) from e
    examlock.note(d, "비밀번호 정함" if new else "비밀번호 없앰")
    return _state(app)


@api("POST", "/api/examlock/unlock")
def examlock_unlock(app, q, body):
    d = app.config.data_dir
    try:
        examlock.unlock(d, str(body.get("password") or ""))
    except examlock.LockError as e:
        examlock.note(d, "풀기 실패")
        raise _err(e) from e
    examlock.note(d, "풀기")
    return _state(app)


@api("POST", "/api/examlock/lock")
def examlock_lock(app, q, body):
    examlock.lock()
    examlock.note(app.config.data_dir, "잠금")
    return _state(app)


@api("POST", "/api/examlock/open")
def examlock_open(app, q, body):
    """[열기] 기본 프로그램으로 / select 면 [폴더에서 보기]. 풀린 동안만, 연 것은 기록에."""
    d = app.config.data_dir
    rel = text_field(body.get("path"), "파일", 500, required=True)
    try:
        examlock.need_open(d)
        p = examlock.file_in_lock(app.db, app.config["folderdoc_folder"], rel)
    except examlock.LockError as e:
        raise _err(e) from e
    need(os.name == "nt", "파일 열기는 윈도우에서만 됩니다")
    select = bool(body.get("select"))
    if select:
        import subprocess
        subprocess.Popen(["explorer", "/select,", str(p)])   # noqa: S603 S607 — 잠금 폴더 안 실제 파일만
    else:
        os.startfile(str(p))  # noqa: S606 — 잠금 폴더 안 실제 파일만
    examlock.note(d, "폴더 보기" if select else "열기", rel, "시험 잠금 창")
    return {"ok": True}
