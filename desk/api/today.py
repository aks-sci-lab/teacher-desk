"""서버 API: 오늘(브리핑)·주간 계획·꼭 할 일.

desk/server.py 맨 아래에서 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)와 기능 모듈

# ---- 대시보드(오늘)·주간 계획 ----
@api("GET", "/api/today")
def get_today(app, q, body):
    s = queries.today_summary(app.db)
    s["lessons"] = queries.day_lessons(app.db, app.config, date.today())
    # 마지막으로 닫은 이후 받은 자료 (AI 가 꺼져 있어도 보이게, 규칙만)
    v = visits.info(app.db)
    rows = app.db.query(
        "SELECT id, source, title, category, received_at, ai_summary FROM items "
        "WHERE source IN ('cool', 'edufine', 'paste') AND status != 'archived' AND received_at >= ? "
        "ORDER BY received_at DESC LIMIT 40", (v["since"],))
    show_ai = bool(app.config["ai_enabled"])
    for r in rows:
        summary = r.pop("ai_summary")
        r["ai_line"] = ai.summary_line(summary) if show_ai else ""
    s["since_visit"] = {**v, "items": rows}
    # 0.6.113 브리핑 '새로 받은 자료' 칸: 자료마다 AI 한 줄 (본문은 화면에 안 쓰므로 보내지 않음)
    for it in s["new_items"]:
        summary = it.pop("ai_summary", None)
        it.pop("body", None)
        it["ai_line"] = ai.summary_line(summary) if show_ai and summary else ""
    s["classroom"] = classroom.brief(app.db)   # 오늘 당번·이번 주 청소 (화면에만)
    return s


@api("GET", "/api/week")
def get_week(app, q, body):
    """주간 계획(읽기 전용): start 가 든 주의 월요일부터 days(7|14)일."""
    start = date.fromisoformat(check_date(q.get("start") or date.today().isoformat(), "시작 날짜"))
    need(q.get("days", "7") in ("7", "14"), "기간은 7일 또는 14일이어야 합니다")
    return weekplan.week_plan(app.db, start, int(q.get("days", "7")))


# ---- 꼭 할 일 (브리핑) ----
def todo_fields(body, partial=False):
    f = {}
    if "text" in body or not partial:
        f["text"] = text_field(body.get("text"), "할 일", 300, True)
    if "date" in body:
        f["date"] = check_date(body["date"]) if body["date"] else None
    if "time" in body:
        f["time"] = check_time(body["time"], "시각") if body["time"] else None
    return f


@api("GET", "/api/todos")
def todo_list(app, q, body):
    return queries.todos(app.db)


@api("POST", "/api/todos")
def todo_add(app, q, body):
    """다른 칸(AI 요약 줄·일정·받은 자료)에서 옮겨 오거나 직접 씀. 같은 일정·자료가 이미 있으면 그것을 돌려줌."""
    f = todo_fields(body)
    for k in ("item_id", "event_id"):
        v = body.get(k)
        need(v is None or isinstance(v, int), "할 일 내용이 잘못되었습니다")
        f[k] = v
    if f["item_id"] is not None and not app.db.one("SELECT id FROM items WHERE id = ?", (f["item_id"],)):
        f["item_id"] = None
    origin = body.get("origin") or "manual"
    need(origin in ("ai", "event", "item", "manual"), "할 일 출처가 잘못되었습니다")
    f["origin"] = origin
    key = body.get("hide_key")
    need(key is None or (isinstance(key, str) and len(key) <= 400), "할 일 내용이 잘못되었습니다")
    f["hide_key"] = key
    for k in ("event_id", "item_id") if origin in ("event", "item") else ():
        if f[k] is not None:
            same = app.db.one(f"SELECT * FROM todos WHERE {k} = ? AND done = 0", (f[k],))
            if same:
                return same
    f["created_at"] = now_str()
    f["sort"] = (app.db.one("SELECT MAX(sort) AS m FROM todos")["m"] or 0) + 1   # 새 것은 맨 아래
    tid = app.db.execute(f"INSERT INTO todos({', '.join(f)}) VALUES({', '.join('?' * len(f))})", tuple(f.values()))
    if key:
        ai.set_hidden(app.db, key, True)   # AI 요약에서 옮겨 온 줄은 원래 칸에서 숨김
    return app.db.one("SELECT * FROM todos WHERE id = ?", (tid,))


@api("PUT", "/api/todos/order")
def todo_order(app, q, body):
    """끌어서 바꾼 순서: ids 를 위에서부터 (빠진 것은 그 뒤에 원래 순서대로)."""
    ids = body.get("ids")
    need(isinstance(ids, list) and len(ids) <= 500 and all(isinstance(i, int) for i in ids), "순서가 잘못되었습니다")
    rest = [r["id"] for r in app.db.query("SELECT id FROM todos ORDER BY sort IS NULL, sort, id") if r["id"] not in ids]
    for n, tid in enumerate(list(dict.fromkeys(ids)) + rest):
        app.db.execute("UPDATE todos SET sort = ? WHERE id = ?", (n, tid))
    return queries.todos(app.db)


@api("PATCH", r"/api/todos/(\d+)")
def todo_update(app, q, body, tid):
    need(app.db.one("SELECT id FROM todos WHERE id = ?", (tid,)), "없는 할 일입니다", 404)
    f = todo_fields(body, partial=True)
    if "done" in body:
        need(isinstance(body["done"], bool), "끝냄 값이 잘못되었습니다")
        f["done"] = int(body["done"])
        f["done_at"] = now_str() if body["done"] else None
    if f:
        app.db.execute(f"UPDATE todos SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), tid))
    return app.db.one("SELECT * FROM todos WHERE id = ?", (tid,))


@api("DELETE", r"/api/todos/(\d+)")
def todo_delete(app, q, body, tid):
    """지우면 AI 요약에서 옮겨 온 줄은 원래 칸으로 되돌아감."""
    t = app.db.one("SELECT * FROM todos WHERE id = ?", (tid,))
    need(t, "없는 할 일입니다", 404)
    app.db.execute("DELETE FROM todos WHERE id = ?", (tid,))
    if t["hide_key"]:
        ai.set_hidden(app.db, t["hide_key"], False)
    return {"ok": True}


# ---- 할 일 메모 (로컬에만, 시각·고침·지우기) ----
@api("POST", r"/api/todos/(\d+)/notes")
def todo_note_add(app, q, body, tid):
    need(app.db.one("SELECT id FROM todos WHERE id = ?", (tid,)), "없는 할 일입니다", 404)
    text = text_field(body.get("text"), "메모", 1000, True)
    nid = app.db.execute("INSERT INTO todo_notes(todo_id, text, created_at) VALUES(?, ?, ?)", (tid, text, now_str()))
    return app.db.one("SELECT * FROM todo_notes WHERE id = ?", (nid,))


@api("PATCH", r"/api/todo-notes/(\d+)")
def todo_note_edit(app, q, body, nid):
    need(app.db.one("SELECT id FROM todo_notes WHERE id = ?", (nid,)), "없는 메모입니다", 404)
    text = text_field(body.get("text"), "메모", 1000, True)
    app.db.execute("UPDATE todo_notes SET text = ?, updated_at = ? WHERE id = ?", (text, now_str(), nid))
    return app.db.one("SELECT * FROM todo_notes WHERE id = ?", (nid,))


@api("DELETE", r"/api/todo-notes/(\d+)")
def todo_note_delete(app, q, body, nid):
    need(app.db.one("SELECT id FROM todo_notes WHERE id = ?", (nid,)), "없는 메모입니다", 404)
    app.db.execute("DELETE FROM todo_notes WHERE id = ?", (nid,))
    return {"ok": True}
