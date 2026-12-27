"""서버 API: 명단이 달라졌을 때 묻기와 보관한 지난 학급 자료 (2026-12-25, desk/rosterchange.py). 화면은 web/js/views/rosterask.js.

- POST /api/students/check            : {rows} → 저장 전에 물어볼 것 {ask, suggest, changed, lines, drop, back, out}. same: back 의 답
- GET  /api/class/archive             : 보관한 것 목록
- GET  /api/class/archive/<id>        : 보관한 것 읽기
- POST /api/class/archive/<id>/restore: 그때로 되돌리기(지금 것도 먼저 보관)
명단 저장(PUT /api/students {rows, how})은 desk/server.py.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from ..server import roster_rows
from .. import rosterchange
from ..classroom import ClassError


def _run(fn, *a):
    try:
        return fn(*a)
    except ClassError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/students/check")
def students_check(app, q, body):
    return _run(rosterchange.check, app.db, roster_rows(body), body.get("same"))


@api("GET", "/api/class/archive")
def archive_list(app, q, body):
    return rosterchange.listing(app.db)


@api("GET", r"/api/class/archive/(\d+)")
def archive_view(app, q, body, aid):
    return _run(rosterchange.view, app.db, aid)


@api("POST", r"/api/class/archive/(\d+)/restore")
def archive_restore(app, q, body, aid):
    return _run(rosterchange.restore, app.db, aid)
