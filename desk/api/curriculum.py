"""서버 API: 교육과정 자료 PC 자동 백업 (교육과정 C1). 동작은 desk/curbackup.py.

교육과정 창(web/curriculum/desk-backup.js)이 저장할 때 백업을 보내고, 저장소가 비었을 때·⚙ 설정 → 내 자료와 백업에서 되살릴 때 읽어 갑니다.
자료는 이 PC 의 data/curriculum-backups 에만 남습니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import ai, curbackup, curminutes



def _err(e):
    return ApiError(400, str(e))


@api("POST", "/api/curriculum/backup", raw=True)   # 파일 그대로(octet-stream) 받음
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


@api("POST", "/api/curriculum/wipe")
def curriculum_backup_wipe(app, q, body):
    """교육과정 창의 [전체 초기화]에서만 부름. 화면에서 '초기화'를 직접 친 글이 함께 와야 지움."""
    need(body.get("confirm") == "초기화", "전체 초기화 확인 글이 없습니다.")
    try:
        r = curbackup.wipe(app.config.data_dir)
    except curbackup.CurBackupError as e:
        raise _err(e)
    app.db.log(f"교육과정: 전체 초기화로 PC 사본 {r['removed']}개 지움")
    return r


@api("POST", "/api/curriculum/original", raw=True)   # 파일 그대로(octet-stream) 받음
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


_MINUTES_LOCK = threading.Lock()


@api("POST", "/api/curriculum/minutes")
def curriculum_minutes(app, q, body):
    """교과 협의록 한 토막에서 바꿀 내용 찾기 (2026-12-22, desk/curminutes.py). 편제표는 여기서 바꾸지 않음. 협의록 글은 남기지 않음."""
    text, plans = body.get("text"), body.get("plans")
    need(isinstance(text, str) and text.strip(), "협의록 글이 비어 있습니다.")
    need(isinstance(plans, str), "편제표 글이 없습니다.")
    offset = body.get("offset") or 0
    need(isinstance(offset, int) and not isinstance(offset, bool), "읽을 자리가 숫자가 아닙니다.")
    need(_MINUTES_LOCK.acquire(blocking=False), "다른 협의록을 읽는 중입니다. 끝나면 다시 해 주세요.", 409)
    try:
        return curminutes.read(app.db, app.config, text_field(body.get("name"), "파일 이름", 200), text, plans, offset)
    except (ai.AIError, curminutes.MinutesError) as e:
        raise _err(e) from e
    finally:
        _MINUTES_LOCK.release()
