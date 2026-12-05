"""서버 API: 내 자료 관리 (0.6.152) — 용량 보기·백업 내려받기·백업에서 되살리기·비밀값 지우기. 동작은 desk/mydata.py.

화면은 web/js/views/mydata.js (⚙ 설정 → 내 자료). desk/server.py 맨 아래에서 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import mydata


@api("GET", "/api/mydata")
def mydata_summary(app, q, body):
    return mydata.summary(app.db, app.config)


@api("GET", "/api/mydata/backup")
def mydata_backup(app, q, body):
    data, name = mydata.backup_bytes(app.db, app.config)
    app.db.log("내 자료: 백업 파일 내려받기")
    return (200, data, "application/octet-stream",
            {"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})


@api("POST", "/api/mydata/restore")
def mydata_restore(app, q, body):
    raw = body.get(RAW_KEY)
    need(isinstance(raw, bytes) and raw, "백업 파일을 골라 주세요")
    try:
        kept = mydata.restore(app.db, app.config, raw)
    except mydata.MyDataError as e:
        raise ApiError(400, str(e))
    app.db.log("내 자료: 백업에서 되살림")
    return {"ok": True, "kept": kept}


@api("POST", "/api/mydata/clear-secrets")
def mydata_clear_secrets(app, q, body):
    keys = body.get("keys")
    need(keys is None or (isinstance(keys, list) and all(isinstance(k, str) for k in keys)), "지울 값을 다시 골라 주세요")
    done = mydata.clear_secrets(app.config, keys)
    app.db.log(f"내 자료: 비밀값 {len(done)}개 지움")
    return {"cleared": done}
