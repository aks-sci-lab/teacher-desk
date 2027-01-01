"""서버 API: 오늘(브리핑)·주간 계획·꼭 할 일.

desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)와 기능 모듈
from . import school
from .. import classhome, collect, decks, itemdone, lessonlog, register, sidechat, slidestore, todowhen, undo

# ---- 대시보드(오늘)·주간 계획 ----
@api("GET", "/api/today")
def get_today(app, q, body):
    s = queries.today_summary(app.db)
    s["lessons"] = queries.day_lessons(app.db, app.config, date.today())
    # 마지막으로 닫은 이후 받은 자료 (AI 가 꺼져 있어도 보이게, 규칙만)
    v = visits.info(app.db)
    rows = app.db.query(
        "SELECT id, source, title, category, received_at, ai_summary, body, file_path FROM items "
        "WHERE source IN ('cool', 'edufine', 'paste') AND status != 'archived' AND received_at >= ? "
        "ORDER BY received_at DESC LIMIT 40", (v["since"],))
    show_ai = bool(app.config["ai_enabled"])
    for r in rows:
        summary = r.pop("ai_summary")
        short = shortmemo.is_short(r["source"], r.pop("body"), r.pop("file_path"))   # 짧은 쪽지는 요약 안 보임
        r["ai_line"] = ai.summary_line(summary) if show_ai and not short else ""
    s["since_visit"] = {**v, "items": rows}
    # 0.6.113 브리핑 '새로 받은 자료' 칸: 자료마다 AI 한 줄 (본문은 화면에 안 쓰므로 보내지 않음)
    for it in s["new_items"]:
        summary = it.pop("ai_summary", None)
        body = it.pop("body", None)
        it["sender"] = (extract.sender_info("cool", body) or {}).get("name", "") if it.get("source") == "cool" else ""   # 12-09 결정 가: 얼굴에 보낸 사람
        short = shortmemo.is_short(it.get("source"), body, it.get("file_path"))
        it["ai_line"] = ai.summary_line(summary) if show_ai and summary and not short else ""
    s["classroom"] = classroom.brief(app.db, grade=app.config.get("grade"))   # 오늘 당번·이번 주 청소 (화면에만)
    s["class_today"] = class_today(app)
    return s


def class_today(app):
    """브리핑 '우리 반' 칸에 줄 오늘 결석·지각·챙길 것 (12-28 업무 잇기 가8). 학급 첫 화면과 같은 셈(classhome.home).
    화면에만 줌: 텔레그램은 queries.today_summary 를 따로 부르므로 안 감. 결석 종류·사유와 특징 메모는 뺌."""
    h = classhome.home(app.db, grade=app.config.get("grade"))
    names = {r["number"]: r["name"] for r in h["students"]}
    if not names:
        return None
    word = {"absent": "결석", "late": "지각", "early": "조퇴", "result": "결과"}
    return {"marks": [{"name": names[int(n)], "kind": x["mark"], "label": word.get(x["mark"], "")} for n, x in h["status"].items() if x.get("mark")],
            "todo": [f"{names.get(t.get('number'), '')} {t['title']}".strip() for t in h["todo"]]}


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
    if origin == "manual" and not f.get("date"):   # '… 내일까지' 처럼 쓴 마감 (12-15 어색 6)
        f["text"], due = todowhen.split_due(f["text"])
        if due:
            f["date"] = due
    key = body.get("hide_key")
    need(key is None or (isinstance(key, str) and len(key) <= 400), "할 일 내용이 잘못되었습니다")
    f["hide_key"] = key
    for k in ("event_id", "item_id") if origin in ("event", "item") else ():
        if f[k] is not None:
            same = app.db.one(f"SELECT * FROM todos WHERE {k} = ? AND done = 0", (f[k],))
            if same:
                return {**same, "existed": True}   # 새로 만든 것이 아니라 화면이 [되돌리기](지우기)를 붙이지 않게
    if origin == "item" and f["item_id"] is not None and not f.get("date"):   # 12-24 검증 B2: 그 자료의 마감이 할 일로 따라오게
        f.update(itemdone.next_deadline(app.db, f["item_id"]))
    f["created_at"] = now_str()
    f["sort"] = (app.db.one("SELECT MAX(sort) AS m FROM todos")["m"] or 0) + 1   # 새 것은 맨 아래
    tid = app.db.execute(f"INSERT INTO todos({', '.join(f)}) VALUES({', '.join('?' * len(f))})", tuple(f.values()))
    itemdone.todo_added(app.db, f["item_id"])   # 끝낸 자료에서 할 일을 만들면 그 자료는 다시 '할 일'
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


def _known_todo(app, q, tid):
    """그 할 일 줄. 화면이 만든 때(made)를 보냈으면 그것까지 같아야 함 — 지운 번호를 새 할 일이 이어받을 수 있음 (12-28)."""
    t = app.db.one("SELECT * FROM todos WHERE id = ?", (tid,))
    need(t, "없는 할 일입니다", 404)
    need(not q.get("made") or q["made"] == t["created_at"], "이미 지운 할 일이라 그대로 두었습니다", 409)
    return t


@api("PATCH", r"/api/todos/(\d+)")
def todo_update(app, q, body, tid):
    with app.db.lock:   # 할 일과 그 마감을 한 번에
        return _update_todo(app, body, tid, _known_todo(app, q, tid))


def _update_todo(app, body, tid, before):
    f = todo_fields(body, partial=True)
    if "done" in body:
        need(isinstance(body["done"], bool), "끝냄 값이 잘못되었습니다")
        f["done"] = int(body["done"])
        f["done_at"] = now_str() if body["done"] else None
    if f:
        app.db.execute(f"UPDATE todos SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), tid))
    t = app.db.one("SELECT * FROM todos WHERE id = ?", (tid,))
    follow = itemdone.deadline_follow(app.db, before, t) if "date" in f or "time" in f else None
    if follow:   # 마감에서 만든 할 일: 날짜를 고치면 달력의 마감도 (되돌리기 하나로 둘 다)
        e, change = follow
        school._update_event(app, change, e["id"])
        moved = app.db.one("SELECT date, end_date, time, text FROM events WHERE id = ?", (e["id"],))
        t["event_moved"] = {"undo": undo.stash(app.db, "todo_due", {
            "todo": {k: before[k] for k in ("id", "created_at", "date", "time")}, "event": {k: e[k] for k in ("id", "date", "end_date", "time")}, "moved": moved})}
    if "done" in f:
        # 12-09 규칙 4: 할 일을 체크하면 그 마감도, 자료에서 만든 마지막 할 일이면 자료도 끝냄 (알림의 [되돌리기] 하나로 모두 돌아옴)
        t["item_done"] = itemdone.todo_changed(app.db, before, f["done"])
    return t


@api("DELETE", r"/api/todos/(\d+)")
def todo_delete(app, q, body, tid):
    """지우면 AI 요약에서 옮겨 온 줄은 원래 칸으로 되돌아감."""
    t = _known_todo(app, q, tid)
    notes = app.db.query("SELECT * FROM todo_notes WHERE todo_id = ? ORDER BY id", (tid,))
    app.db.execute("DELETE FROM todos WHERE id = ?", (tid,))
    if t["hide_key"]:
        ai.set_hidden(app.db, t["hide_key"], False)
    return {"ok": True, "undo": undo.stash(app.db, "todo", {"todo": t, "notes": notes})}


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
    n = app.db.one("SELECT * FROM todo_notes WHERE id = ?", (nid,))
    need(n, "없는 메모입니다", 404)
    made = app.db.one("SELECT created_at FROM todos WHERE id = ?", (n["todo_id"],))
    app.db.execute("DELETE FROM todo_notes WHERE id = ?", (nid,))
    return {"ok": True, "undo": undo.stash(app.db, "note", {"notes": [n], "made": made and made["created_at"]})}


# ---- 되돌리기 (12-08 사용성 점검 ② → 12-09 흐름 검토 규칙 5) ----
# 폰처럼 '지울까요?' 를 묻지 않고 바로 한 뒤 알림의 [되돌리기] 로 살림. 기록은 DB 에 30일(desk/undo.py, 앱을 껐다 켜도 남음).
# 화면은 받은 표(undo)만 돌려주므로 아무 칸이나 써 넣을 수 없음.
def _insert(db, table, row):
    cols = list(row)
    db.execute(f"INSERT INTO {table}({', '.join(cols)}) VALUES({', '.join('?' * len(cols))})", [row[c] for c in cols])


def _restore_todo(db, kind, data):
    todo, notes = data.get("todo"), data.get("notes") or []
    if kind == "todo" and todo:
        there = db.one("SELECT created_at FROM todos WHERE id = ?", (todo["id"],))
        if there and there["created_at"] != todo["created_at"]:   # 그 사이 새 할 일이 번호를 이어받음: 새 번호로 되살림
            new = db.one("SELECT MAX(id) AS m FROM todos")["m"] + 1
            todo, notes, there = {**todo, "id": new}, [{**n, "todo_id": new} for n in notes], None
        if not there:
            _insert(db, "todos", todo)
            if todo["hide_key"]:
                ai.set_hidden(db, todo["hide_key"], True)
    for n in notes:
        there = db.one("SELECT created_at FROM todos WHERE id = ?", (n["todo_id"],))
        if not there or (data.get("made") or there["created_at"]) != there["created_at"]:
            continue   # 그 할 일이 없거나, 번호를 이어받은 다른 할 일
        had = db.one("SELECT todo_id, created_at FROM todo_notes WHERE id = ?", (n["id"],))
        if not had:
            _insert(db, "todo_notes", n)
        elif (had["todo_id"], had["created_at"]) != (n["todo_id"], n["created_at"]):
            _insert(db, "todo_notes", {k: v for k, v in n.items() if k != "id"})


@api("POST", "/api/undo")
def undo_any(app, q, body):
    """알림의 [되돌리기]: 지운 할 일·메모는 같은 번호로 되살리고, 끝냄·숨기기는 자료·할 일·마감을 예전 상태로."""
    got = undo.take(app.db, body.get("undo"))
    need(got, "되돌릴 수 있는 기간(30일)이 지났거나 이미 되돌렸습니다", 404)
    kind, data = got
    with app.db.lock:
        if kind == "item":
            itemdone.restore(app.db, data)
        elif kind == "todo_due":   # 할 일과 같이 옮긴 마감. 그 사이 다른 날로 또 고친 마감은 그대로 둠
            o, e = data["todo"], data["event"]
            app.db.execute("UPDATE todos SET date = ?, time = ? WHERE id = ? AND created_at = ?", (o["date"], o["time"], o["id"], o["created_at"]))
            if app.db.one("SELECT date, end_date, time, text FROM events WHERE id = ?", (e["id"],)) == data["moved"]:
                school._update_event(app, {k: e[k] for k in ("date", "end_date", "time")}, e["id"])
        elif kind == "event_del":   # 지운 일정 (12-28 점검 G8). 번호는 새로 받음 — 그 사이 다른 일정이 이어받았을 수 있음
            row = {k: v for k, v in data["event"].items() if k != "id"}
            if row.get("item_id") and not app.db.one("SELECT id FROM items WHERE id = ?", (row["item_id"],)):
                row["item_id"] = None
            eid = app.db.execute(f"INSERT INTO events({', '.join(row)}) VALUES({', '.join('?' * len(row))})", tuple(row.values()))
            for tid in data["todos"]:
                app.db.execute("UPDATE todos SET event_id = ? WHERE id = ? AND event_id IS NULL AND origin = 'event'", (eid, tid))
            queries.bump_events_rev(app.db)
            app.gcal.poke()
        elif kind == slidestore.UNDO_KIND:
            slidestore.undelete(app.db, data)
        elif kind == lessonlog.UNDO_KIND:
            lessonlog.restore(app.db, data)
        elif kind == decks.UNDO_KIND:
            try:
                decks.restore(app.db, data)
            except decks.DeckError as e:
                raise ApiError(409, str(e)) from e
        elif kind == sidechat.UNDO_KIND:
            sidechat.undelete(app.db, data)
        elif kind == register.UNDO_KIND:
            try:
                register.restore(app.db, data)
            except register.RegisterError as e:
                raise ApiError(409, str(e)) from e
        else:
            _restore_todo(app.db, kind, data)
    return {"ok": True, "kind": kind}


@api("POST", "/api/todos/undo")
def todo_undo(app, q, body):
    """예전 화면이 부르는 이름 (지운 할 일·메모 되살리기) — /api/undo 와 같음."""
    return undo_any(app, q, body)


# ---- 받은 자료 끝냄·숨기기 (12-09 흐름 검토 규칙 4) ----
@api("POST", r"/api/items/(\d+)/finish")
def item_finish(app, q, body, item_id):
    """[✓ 끝냄]: 이어진 할 일·마감도 같이 끝냄. only_if_free 면 남은 할 일이 없을 때만 (답장 보낸 뒤)."""
    item_id = int(item_id)
    if body.get("only_if_free"):
        r = itemdone.finish_if_free(app.db, item_id)
    else:
        r = itemdone.finish(app.db, item_id)
        r = r and {"done": True, **r}
    need(r, "없는 항목입니다", 404)
    return r


@api("POST", r"/api/items/(\d+)/hide")
def item_hide(app, q, body, item_id):
    """⋯ [숨기기] (예전 '보관'): 되돌리기 표를 돌려줌. 숨긴 것은 찾기(Ctrl+K) '숨긴 것' 칩에서 보임."""
    r = itemdone.hide(app.db, int(item_id))
    need(r, "없는 항목입니다", 404)
    return r
