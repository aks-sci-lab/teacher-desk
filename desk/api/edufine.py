"""서버 API: 🧾 에듀파인 화면 일 목록·진행 단계 (EF1, 2026-12-11, desk/edufine.py). 품의 칸 자체는 desk/api/pumui.py.

- GET  /api/edufine/board          : {pumui: 진행 중, done: 끝낸 일, done_count, gian, stages}
- POST /api/edufine/pumui/select   : 목록에서 품의 고르기 {id} → 지금 품의 {draft, items, sum}
- POST /api/edufine/pumui/stage    : 단계 옮기기 {id, stage} → {prev: 옮기기 전 단계(되돌리기용), ...지금 품의}
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import edufine, pumui


@api("GET", "/api/edufine/board")
def get_edufine_board(app, q, body):
    return edufine.board(app.db)


@api("POST", "/api/edufine/pumui/select")
def post_edufine_select(app, q, body):
    did = body.get("id") if isinstance(body, dict) else None
    need(isinstance(did, int) and not isinstance(did, bool), "고를 품의가 없습니다")
    try:
        edufine.select_pumui(app.db, did)
    except KeyError:
        raise ApiError(404, "없는 품의입니다")
    return pumui.state(app.db)


@api("POST", "/api/edufine/pumui/stage")
def post_edufine_stage(app, q, body):
    did = body.get("id") if isinstance(body, dict) else None
    need(isinstance(did, int) and not isinstance(did, bool), "품의 번호가 없습니다")
    try:
        prev = edufine.set_pumui_stage(app.db, did, str(body.get("stage") or ""))
    except KeyError:
        raise ApiError(404, "없는 품의입니다")
    except ValueError as e:
        raise ApiError(400, str(e))
    return {"prev": prev, **pumui.state(app.db)}
