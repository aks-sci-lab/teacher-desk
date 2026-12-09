"""서버 API: 교육과정 자료 PC 자동 백업 (교육과정 C1). 동작은 desk/curbackup.py.

교육과정 창(web/curriculum/desk-backup.js)이 저장할 때 백업을 보내고, 저장소가 비었을 때·⚙ 설정 → 내 자료에서 되살릴 때 읽어 갑니다.
자료는 이 PC 의 data/curriculum-backups 에만 남습니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import curbackup

RAW_PATHS.update({"/api/curriculum/backup", "/api/curriculum/original"})   # 파일 그대로(octet-stream) 받는 주소


def _err(e):
    return ApiError(400, str(e))


@api("POST", "/api/curriculum/backup")
def curriculum_backup_save(app, q, body):
    try:
        r = curbackup.save(app.config.data_dir, body.get(RAW_KEY), body.get("saved_at"), body.get("base"))
    except curbackup.CurBackupConflict as e:
        raise ApiError(409, str(e), {"current": e.current})
    except curbackup.CurBackupError as e:
        raise _err(e)
    if r["saved"]:
        app.db.log(f"교육과정: PC 자동 백업 {r['name']} (학생 {r['students']}명)")
    return r


@api("GET", "/api/curriculum/backups")
def curriculum_backup_list(app, q, body):
    return {"backups": curbackup.listing(app.config.data_dir),
            "originals": curbackup.original_keys(app.config.data_dir),
            "current": curbackup.current(app.config.data_dir),
            "folder": str(curbackup.folder(app.config.data_dir))}


@api("GET", "/api/curriculum/backup")
def curriculum_backup_get(app, q, body):
    try:
        raw = curbackup.read(app.config.data_dir, q.get("name", ""))
    except curbackup.CurBackupError as e:
        raise _err(e)
    return (200, raw, "application/gzip", {"Cache-Control": "no-store"})


@api("POST", "/api/curriculum/original")
def curriculum_original_save(app, q, body):
    try:
        return curbackup.save_original(app.config.data_dir, body.get("key"), body.get(RAW_KEY), body.get("kind"))
    except curbackup.CurBackupError as e:
        raise _err(e)


@api("GET", "/api/curriculum/original")
def curriculum_original_get(app, q, body):
    try:
        kind, raw = curbackup.read_original(app.config.data_dir, q.get("key", ""))
    except curbackup.CurBackupError as e:
        raise _err(e)
    ctype = "application/json; charset=utf-8" if kind == "json" else "application/octet-stream"
    return (200, raw, ctype, {"Cache-Control": "no-store", "X-Desk-Kind": kind})
