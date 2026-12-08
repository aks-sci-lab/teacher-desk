"""서버 API: 되돌리기 기록 하나 (F5, 2026-12-08 '파일 정리 한 곳', desk/tidyhist.py).

- GET  /api/tidy/history?days=30 : 정리 기록·자동 정리·격리·첨부 자동 분류를 한 목록으로 (새것부터).
  줄마다 can_undo·why — 그 뒤 다시 옮겨진 파일은 '되돌릴 수 없음' 과 까닭.
- POST /api/tidy/history/undo {id} : 그 줄 되돌리기 (원래 되돌리기 함수로 넘김).
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


@api("GET", "/api/tidy/history")
def get_tidy_history(app, q, body):
    from .. import tidyhist
    try:
        days = max(1, min(int(q.get("days") or tidyhist.DAYS), 365))
    except ValueError:
        days = tidyhist.DAYS
    if not folder_on(app.config):   # F4 업무 폴더 쓰기 끔
        return {"items": [], "days": days}
    return {"items": tidyhist.entries(app.db, app.fileorg, days=days), "days": days}


@api("POST", "/api/tidy/history/undo")
def post_tidy_history_undo(app, q, body):
    from .. import fileorg, tidy, tidyhist
    eid = text_field(body.get("id"), "기록", 300, required=True)
    try:
        r = tidyhist.undo(app.db, app.fileorg, app.auto_tidy, eid)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    tidy._summary_cache.clear()
    return r
