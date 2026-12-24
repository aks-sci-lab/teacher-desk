"""서버 API: 켤 때 깨진 설정·자료 파일을 되살렸으면 화면에 한 번 알림 (코드 분석 리포트 ④) — 동작은 desk/safestart.py.
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다."""

from ..server import *  # noqa: F401,F403
from .. import dbhealth, safestart


@api("GET", "/api/startnote")
def startnote_get(app, q, body):
    return {"notes": safestart.shown(app.config.data_dir), "damaged": dbhealth.status(app.config.data_dir)}


@api("POST", "/api/startnote/seen", cloud_open=True)   # 드라이브가 '어느 것을 쓸지' 묻는 중에도 닫을 수 있게 (DB 는 안 건드림)
def startnote_seen(app, q, body):
    safestart.clear(app.config.data_dir)
    return {"ok": True}
