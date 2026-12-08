"""서버 API: 쪽지 글 속 날짜 → 일정 (선생님 2026-12-08 "쪽지에서 날짜를 추출하고 일정에 바로 넣을 수 있게").

- POST /api/messenger/quick {item_id} : 답장 칸 위 빠른 답 칩 (desk/quickreply.py, 규칙만).
- POST /api/messenger/dates {item_id} : 쪽지 글의 날짜마다 미리 채운 일정과 이미 넣었는지 (desk/memodates.py, 규칙만).
  넣기는 원래 POST /api/events (item_id 를 같이 주면 그 쪽지와 이어짐).
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


@api("POST", "/api/messenger/dates")
def messenger_dates(app, q, body):
    from .. import memodates
    item_id = body.get("item_id")
    need(isinstance(item_id, int) and not isinstance(item_id, bool), "쪽지가 잘못되었습니다")
    it = app.db.one("SELECT id, source, title, body, received_at FROM items WHERE id = ?", (item_id,))
    need(it, "없는 쪽지입니다", 404)
    need(it["source"] in ("cool", "cool_sent"), "쿨메신저 쪽지만 날짜를 찾습니다")
    return {"dates": memodates.memo_dates(app.db, it)}


@api("POST", "/api/messenger/thread")
def messenger_thread(app, q, body):
    """그 선생님과 주고받은 쪽지를 대화처럼 (선생님 2026-12-08, desk/memothread.py). before: 더 오래된 것 불러오기."""
    from .. import memothread
    item_id, before = body.get("item_id"), body.get("before")
    need(isinstance(item_id, int) and not isinstance(item_id, bool), "쪽지가 잘못되었습니다")
    need(before is None or (isinstance(before, int) and not isinstance(before, bool)), "더 불러올 자리가 잘못되었습니다")
    it = app.db.one("SELECT id, source, title, body, received_at, status FROM items WHERE id = ?", (item_id,))
    need(it, "없는 쪽지입니다", 404)
    need(it["source"] in ("cool", "cool_sent"), "쿨메신저 쪽지만 대화로 봅니다")
    return memothread.thread(app.db, it, before=before)


@api("POST", "/api/messenger/quick")
def messenger_quick(app, q, body):
    """답장 칸 위 빠른 답 칩 (12-08 사용성 점검 ④, desk/quickreply.py). 규칙만, AI 안 씀."""
    from .. import quickreply
    item_id = body.get("item_id")
    need(isinstance(item_id, int) and not isinstance(item_id, bool), "쪽지가 잘못되었습니다")
    it = app.db.one("SELECT id, source, body, received_at FROM items WHERE id = ?", (item_id,))
    need(it, "없는 쪽지입니다", 404)
    need(it["source"] == "cool", "받은 쿨메신저 쪽지만 빠른 답을 고릅니다")
    return {"replies": quickreply.suggest(app.db, it)}
