"""서버 API: 내 자료 관리 (0.6.152) — 용량 보기·백업 내려받기·백업에서 되살리기·비밀값 지우기. 동작은 desk/mydata.py.

화면은 web/js/views/mydata.js (⚙ 설정 → 내 자료와 백업). desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import mydata


@api("GET", "/api/mydata")
def mydata_summary(app, q, body):
    return mydata.summary(app.db, app.config)


@api("GET", "/api/mydata/backup")
def mydata_backup(app, q, body):
    try:
        path, name = mydata.backup_file(app.db, app.config)
    except mydata.MyDataError as e:
        raise ApiError(409, str(e))
    app.db.log("내 자료: 백업 파일 내려받기")
    return (200, SendFile(path), "application/octet-stream",
            {"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})


@api("POST", "/api/mydata/restore", raw="file")
def mydata_restore(app, q, body):
    path = body.get(RAW_KEY)
    need(isinstance(path, Path), "백업 파일을 골라 주세요")
    try:
        kept = mydata.restore(app.db, app.config, path)
    except mydata.MyDataError as e:
        raise ApiError(400, str(e))
    app.db.log("내 자료: 백업에서 되살림")
    return {"ok": True, "kept": kept}


@api("POST", "/api/mydata/clear-secrets")
def mydata_clear_secrets(app, q, body):
    keys = body.get("keys")
    need(keys is None or (isinstance(keys, list) and all(isinstance(k, str) for k in keys)), "지울 값을 다시 골라 주세요")
    done = mydata.clear_secrets(app.config, keys)
    if "evalcloud_token" in done:
        app.evalcloud.sign_out()   # 기억해 둔 로그인도 바로 끊음
    app.db.log(f"내 자료: 비밀값 {len(done)}개 지움")
    return {"cleared": done}


@api("POST", "/api/mydata/restore-saved")
def mydata_restore_saved(app, q, body):
    """data/backups 안 백업(자동·되살리기 전·정리 전)으로 되살리기 — 학년도 정리 [되돌리기]도 이것."""
    try:
        kept = mydata.restore_saved(app.db, app.config, body.get("name"))
    except mydata.MyDataError as e:
        raise ApiError(400, str(e))
    app.db.log("내 자료: 저장된 백업에서 되살림")
    return {"ok": True, "kept": kept}


@api("POST", "/api/mydata/clean-year")
def mydata_clean_year(app, q, body):
    """지난 학년도 학생 자료 지우기. 지우기 전 백업을 남기고 그 이름을 돌려줌(되돌리기)."""
    try:
        r = mydata.clean_year(app.db, app.config, body.get("year"))
    except mydata.MyDataError as e:
        raise ApiError(400, str(e))
    app.db.log(f"내 자료: 지난 학년도 자료 {sum(r['deleted'].values())}건 지움")
    return r


@api("POST", "/api/mydata/open-folder")
def mydata_open_folder(app, q, body):
    """이 PC 의 data 폴더를 윈도우 탐색기로 엶(앱 자료 폴더 하나만)."""
    need(os.name == "nt", "폴더 열기는 윈도우에서만 됩니다")
    app.config.data_dir.mkdir(parents=True, exist_ok=True)
    os.startfile(str(app.config.data_dir))  # noqa: S606 — 앱 data 폴더 하나만
    return {"ok": True}
