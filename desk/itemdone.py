"""받은 자료(쪽지·공문)의 '끝냄' 하나 (12-09 흐름 검토 규칙 4) — 화면·텔레그램이 같이 씀.

- 자료에서 만든 할 일(todos.item_id)·마감(events.kind='deadline')은 그 자료에 이어져 '일 하나'로 셉니다.
- 자료를 [✓ 끝냄] 하면 이어진 할 일·마감도 같이 끝냄. 알림의 [되돌리기] 하나로 모두 돌아옵니다.
- 할 일을 체크하면 그 할 일의 마감 하나도 끝냄. 이어진 할 일을 모두 체크했고 안 지난 다른 마감이 없으면 자료도 저절로 끝냄
  (되돌리기 하나). 마감이 둘인 쪽지에서 앞의 것만 하면 뒤 마감과 쪽지는 남음(12-28). 체크를 풀면 자료·마감은 다시 남은 것으로.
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


def _mark(e):
    """되돌릴 마감: 지운 번호를 새 일정이 이어받을 수 있어 자료·글까지 적어 둠."""
    return {"id": e["id"], "item_id": e["item_id"], "text": e["text"]}


def finish(db, item_id, also=None, extra=None):
    """자료를 끝냄 + 이어진 할 일·마감도 끝냄. also: 방금 체크한 할 일의 체크 전 값 (되돌리면 그것도 풀림). extra: 그 할 일의 마감(다른 자료의 것일 수 있음).
    돌려줌: {"undo", "todos": 같이 끝낸 할 일 수, "deadlines": 같이 끝낸 마감 수, "days": 그 날짜들} — 없는 자료면 None."""
    with db.lock:
        it = db.one("SELECT id, status FROM items WHERE id = ?", (item_id,))
        if not it:
            return None
        todos = db.query("SELECT id, done, done_at FROM todos WHERE item_id = ? AND done = 0", (item_id,))
        if also and all(t["id"] != also["id"] for t in todos):
            todos.append({"id": also["id"], "done": also["done"], "done_at": also["done_at"]})
        deadlines = db.query("SELECT * FROM events WHERE item_id = ? AND kind = 'deadline' AND done = 0", (item_id,))
        if extra and all(e["id"] != extra["id"] for e in deadlines):
            deadlines.append(extra)
        db.execute("UPDATE items SET status = 'done', read_at = COALESCE(read_at, ?) WHERE id = ?", (now_str(), item_id))
        db.execute("UPDATE todos SET done = 1, done_at = ? WHERE item_id = ? AND done = 0", (now_str(), item_id))
        for e in deadlines:
            db.execute("UPDATE events SET done = 1 WHERE id = ?", (e["id"],))
        token = undo.stash(db, "item", {"item_id": item_id, "status": it["status"], "todos": todos, "deadlines": [_mark(e) for e in deadlines]})
    return {"undo": token, "todos": len(todos) - (1 if also else 0), "deadlines": len(deadlines), "days": sorted({_day(e) for e in deadlines})}


def finish_if_free(db, item_id):
    """[↩ 답장]을 보낸 뒤: 남은 할 일이 없을 때만 끝냄. 남았으면 {"done": False, "left": N}.
    안 지난 마감이 둘 이상이어도 끝내지 않고 그 날짜들을 days 로 (하나뿐이면 그 마감까지 끝냄)."""
    it = db.one("SELECT status FROM items WHERE id = ?", (item_id,))
    if not it:
        return None
    left = open_todo_count(db, item_id)
    if left:
        return {"done": False, "left": left}
    if it["status"] in ("done", "archived"):
        return {"done": False, "left": 0}
    ahead = db.query("SELECT * FROM events WHERE item_id = ? AND kind = 'deadline' AND done = 0 AND COALESCE(end_date, date) >= ?",
                     (item_id, date.today().isoformat()))
    if len(ahead) > 1:   # 답장이 어느 마감 것인지 모름 → 안 지난 마감과 자료를 그대로 (todo_changed 와 같은 규칙, 12-28)
        return {"done": False, "left": 0, "days": sorted({_day(e) for e in ahead})}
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
            db.execute("UPDATE todos SET done = ?, done_at = ? WHERE id = ? AND item_id IS ?", (int(t["done"] or 0), t["done_at"], t["id"], data["item_id"]))
        for e in data.get("deadlines") or []:
            if isinstance(e, dict):
                db.execute("UPDATE events SET done = 0 WHERE id = ? AND kind = 'deadline' AND item_id IS ? AND text IS ?", (e["id"], e["item_id"], e["text"]))
            else:   # 12-28 앞 판이 적은 기록(번호만)
                db.execute("UPDATE events SET done = 0 WHERE id = ? AND kind = 'deadline' AND item_id = ?", (e, data["item_id"]))


def _day(e):
    return e["end_date"] or e["date"]   # 기간 마감은 끝나는 날


def linked_deadline(db, todo):
    """그 할 일이 가리키는 마감 → (마감 줄, 이어진 것인지). 할 일이 마감에 이어져 있으면(event_id) 그것,
    아니면 같은 자료의 마감 가운데 날짜가 같은 하나(자료의 마감이 하나뿐이면 그것). 어느 것인지 모르면 (None, False)."""
    if todo.get("event_id"):
        e = db.one("SELECT * FROM events WHERE id = ?", (todo["event_id"],))
        if e:
            return (e, True) if e["kind"] == "deadline" else (None, False)   # 회의·행사에 이어진 할 일은 마감과 상관없음
    if not todo.get("item_id"):
        return None, False
    all_ = db.query("SELECT * FROM events WHERE item_id = ? AND kind = 'deadline'", (todo["item_id"],))
    found = all_ if len(all_) == 1 else [e for e in all_ if todo.get("date") and _day(e) == todo["date"]]
    return (found[0] if len(found) == 1 else None), False


def todo_changed(db, before, done, today=None):
    """할 일 체크가 바뀐 뒤 (before: 바뀌기 전 할 일 줄). 바뀐 것이 없으면 None (12-28 업무 잇기 가7).
    - 체크: 그 할 일의 마감 하나도 끝냄. 마지막 할 일이고 안 지난 다른 마감이 없으면 자료까지(지난 마감도 같이) 끝냄.
      안 지난 마감이 남으면 그 마감과 자료는 그대로 두고 left 로 알림. 되돌리기(undo) 하나로 할 일·마감·자료가 모두 돌아옴.
    - 풀기: 같이 끝났던 마감을 다시 남은 것으로, 끝낸 자료는 '할 일'(읽음)로."""
    if bool(before.get("done")) == bool(done):
        return None
    with db.lock:
        item_id = before.get("item_id")
        it = db.one("SELECT id, title, status FROM items WHERE id = ?", (item_id,)) if item_id else None
        mine, sure = linked_deadline(db, before)
        if not done:
            if mine:
                db.execute("UPDATE events SET done = 0 WHERE id = ?", (mine["id"],))
            if it and it["status"] == "done":
                db.execute("UPDATE items SET status = 'read' WHERE id = ?", (item_id,))
            return None
        others = db.query("SELECT * FROM todos WHERE item_id = ? AND done = 0 AND id != ?", (item_id, before["id"])) if item_id else []
        if mine and (mine["done"] or (not sure and any((linked_deadline(db, t)[0] or {}).get("id") == mine["id"] for t in others))):
            mine = None   # 이미 끝냈거나, 같은 마감을 보는 할 일이 아직 남음
        opened = db.query("SELECT * FROM events WHERE item_id = ? AND kind = 'deadline' AND done = 0", (item_id,)) if item_id else []
        now = (today or date.today()).isoformat()
        left = sorted({_day(e) for e in opened if _day(e) >= now and e["id"] != (mine or {}).get("id")})
        if it and not others and not left and it["status"] not in ("done", "archived"):
            return {"item_id": item_id, "title": it["title"], "finished": True, "left": [], **finish(db, item_id, also=before, extra=mine)}
        if not mine:
            return None
        db.execute("UPDATE events SET done = 1 WHERE id = ?", (mine["id"],))
        token = undo.stash(db, "item", {"item_id": item_id, "status": it and it["status"], "deadlines": [_mark(mine)],
                                        "todos": [{"id": before["id"], "done": before["done"], "done_at": before["done_at"]}]})
        return {"item_id": item_id, "title": it["title"] if it else "", "finished": False, "undo": token, "todos": 0, "deadlines": 1,
                "days": [_day(mine)], "left": left}


def deadline_follow(db, before, after):
    """할 일의 날짜·시각을 고치면 같은 날이던 이어진 마감도 같이 (반대 방향은 desk/api/school.py _update_event).
    → (마감 번호, 고칠 칸들) 또는 None. 할 일 날짜를 없앤 것은 마감을 지우자는 뜻이 아니라 그대로."""
    e, sure = linked_deadline(db, before)
    if not sure or e["done"] or before["date"] != _day(e):
        return None
    f = {}
    if after["date"] and after["date"] != before["date"]:
        f = {"date": after["date"], "end_date": None} if not e["end_date"] or after["date"] < e["date"] else {"end_date": after["date"]}
    if after["date"] and after["time"] != before["time"] and (before["time"] or None) == (e["time"] or None):
        f["time"] = after["time"]
    return (e, f) if f else None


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
