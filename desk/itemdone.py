"""받은 자료(쪽지·공문)의 '끝냄' 하나 (12-09 흐름 검토 규칙 4) — 화면·텔레그램이 같이 씀.

- 자료에서 만든 할 일(todos.item_id)·마감(events.kind='deadline')은 그 자료에 이어져 '일 하나'로 셉니다.
- 자료를 [✓ 끝냄] 하면 이어진 할 일·마감도 같이 끝냄. 알림의 [되돌리기] 하나로 모두 돌아옵니다.
- 이어진 할 일을 모두 체크하면 자료도 저절로 끝냄(되돌리기 하나). 체크를 풀면 자료는 다시 '할 일'.
- 달력 일정(kind='event')은 끝냄과 상관없이 그대로 둡니다.
- 숨기기(예전 '보관', status='archived')도 되돌리기가 붙습니다. 숨긴 것은 찾기(Ctrl+K) '숨긴 것' 칩에서 다시 보입니다.
되돌리기 기록은 desk/undo.py (DB 30일).
"""

import re
from datetime import date

from . import undo
from .db import now_str


def open_todo_count(db, item_id):
    return db.one("SELECT COUNT(*) AS n FROM todos WHERE item_id = ? AND done = 0", (item_id,))["n"]


def finish(db, item_id, also=None):
    """자료를 끝냄 + 이어진 할 일·마감도 끝냄. also: 방금 체크한 할 일의 체크 전 값 (되돌리면 그것도 풀림).
    돌려줌: {"undo", "todos": 같이 끝낸 할 일 수, "deadlines": 같이 끝낸 마감 수} — 없는 자료면 None."""
    with db.lock:
        it = db.one("SELECT id, status FROM items WHERE id = ?", (item_id,))
        if not it:
            return None
        todos = db.query("SELECT id, done, done_at FROM todos WHERE item_id = ? AND done = 0", (item_id,))
        if also and all(t["id"] != also["id"] for t in todos):
            todos.append({"id": also["id"], "done": also["done"], "done_at": also["done_at"]})
        deadlines = [r["id"] for r in db.query(
            "SELECT id FROM events WHERE item_id = ? AND kind = 'deadline' AND done = 0", (item_id,))]
        db.execute("UPDATE items SET status = 'done', read_at = COALESCE(read_at, ?) WHERE id = ?", (now_str(), item_id))
        db.execute("UPDATE todos SET done = 1, done_at = ? WHERE item_id = ? AND done = 0", (now_str(), item_id))
        db.execute("UPDATE events SET done = 1 WHERE item_id = ? AND kind = 'deadline' AND done = 0", (item_id,))
        token = undo.stash(db, "item", {"item_id": item_id, "status": it["status"], "todos": todos, "deadlines": deadlines})
    return {"undo": token, "todos": len(todos) - (1 if also else 0), "deadlines": len(deadlines)}


def finish_if_free(db, item_id):
    """[↩ 답장]을 보낸 뒤: 남은 할 일이 없을 때만 끝냄. 남았으면 {"done": False, "left": N}."""
    it = db.one("SELECT status FROM items WHERE id = ?", (item_id,))
    if not it:
        return None
    left = open_todo_count(db, item_id)
    if left:
        return {"done": False, "left": left}
    if it["status"] in ("done", "archived"):
        return {"done": False, "left": 0}
    return {"done": True, "left": 0, **finish(db, item_id)}


def hide(db, item_id):
    """숨기기 (예전 '보관'): 목록·브리핑에서 빠짐. 되돌리기 표를 돌려줌."""
    with db.lock:
        it = db.one("SELECT id, status FROM items WHERE id = ?", (item_id,))
        if not it:
            return None
        db.execute("UPDATE items SET status = 'archived' WHERE id = ?", (item_id,))
        token = undo.stash(db, "item", {"item_id": item_id, "status": it["status"], "todos": [], "deadlines": []})
    return {"undo": token}


def restore(db, data):
    """되돌리기: 자료 상태·같이 끝낸 할 일·마감을 예전 값으로."""
    with db.lock:
        if data.get("status") in ("new", "read", "done", "archived"):
            db.execute("UPDATE items SET status = ? WHERE id = ?", (data["status"], data["item_id"]))
        for t in data.get("todos") or []:
            db.execute("UPDATE todos SET done = ?, done_at = ? WHERE id = ? AND item_id = ?", (int(t["done"] or 0), t["done_at"], t["id"], data["item_id"]))
        for eid in data.get("deadlines") or []:
            db.execute("UPDATE events SET done = 0 WHERE id = ? AND kind = 'deadline' AND item_id = ?", (eid, data["item_id"]))


def todo_changed(db, before, done):
    """할 일 체크가 바뀐 뒤 (before: 바뀌기 전 할 일 줄). 마지막 할 일을 체크했으면 자료도 끝냄 →
    {"item_id", "title", "undo", ...}. 체크를 풀었는데 자료가 끝냄이면 다시 '할 일'(읽음)로. 그 밖에는 None."""
    item_id = before.get("item_id")
    if not item_id or bool(before.get("done")) == bool(done):
        return None
    it = db.one("SELECT id, title, status FROM items WHERE id = ?", (item_id,))
    if not it:
        return None
    if not done:
        if it["status"] == "done":
            db.execute("UPDATE items SET status = 'read' WHERE id = ?", (item_id,))
        return None
    if it["status"] in ("done", "archived") or open_todo_count(db, item_id):
        return None
    r = finish(db, item_id, also=before)
    return {"item_id": item_id, "title": it["title"], **r}


def next_deadline(db, item_id):
    """그 자료의 아직 안 지난 가장 가까운 마감 → {date, time}. 없으면 {} (기간 마감은 끝나는 날)."""
    row = db.one("SELECT COALESCE(end_date, date) AS day, time FROM events WHERE item_id = ? AND kind = 'deadline' AND done = 0 "
                 "AND COALESCE(end_date, date) >= ? ORDER BY day, time IS NULL, time LIMIT 1", (item_id, date.today().isoformat()))
    if not row:
        return {}
    return {"date": row["day"], "time": row["time"] if re.fullmatch(r"\d\d:\d\d", row["time"] or "") else None}


def todo_added(db, item_id):
    """끝낸 자료에서 할 일을 새로 만들면 그 자료는 다시 '할 일'(읽음)로."""
    if item_id:
        db.execute("UPDATE items SET status = 'read' WHERE id = ? AND status = 'done'", (item_id,))
