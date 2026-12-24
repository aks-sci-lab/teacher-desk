"""서버 API: 태블릿 답 채점으로 넘기기 (평가 앱 옮기기 M4-3, 2026-12-25). 동작은 desk/evalhand.py, 화면은 web/js/views/evalwb-take.js.

desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalhand, evaltake


def _brief(app, did):
    try:
        return evalhand.brief(app.db, int(did))
    except evaltake.TakeError as e:
        raise ApiError(e.status, str(e)) from e


@api("GET", r"/api/evalwb/(\d+)/take")
def evaltake_brief(app, q, body, did):
    """넘기기 전에 볼 것(학생 수·새 답 수·이어진 채점 평가). 이 PC 에 받아 둔 답만 셈."""
    return _brief(app, did)


@api("POST", r"/api/evalwb/(\d+)/take")
def evaltake_refresh(app, q, body, did):
    """마감한 반 답을 새로 받은 뒤 같은 것 + failed(못 받은 반 이름). 넘기는 일은 채점 앱이 함."""
    try:
        failed = evalhand.refresh(app.db, app.evalcloud, int(did))
    except evaltake.TakeError as e:
        raise ApiError(e.status, str(e)) from e
    app.db.log("평가 작업대: 태블릿 답을 채점으로 넘기려고 새로 받음")
    return {**_brief(app, did), "failed": failed}
