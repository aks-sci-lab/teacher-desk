"""서버 API: 업데이트 뒤 '새로 바뀐 것' 팝업 (0.6.178) — 동작은 desk/whatsnew.py.
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다."""

from ..server import *  # noqa: F401,F403
from .. import whatsnew


@api("GET", "/api/whatsnew")
def whatsnew_get(app, q, body):
    return whatsnew.pending(app.db, dev=bool(app.config["dev_mode"]))


@api("POST", "/api/whatsnew/seen")
def whatsnew_seen(app, q, body):
    whatsnew.mark_seen(app.db)
    return {"ok": True}
