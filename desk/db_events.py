"""DB 일정 표(events)에 나중에 더한 칸과, 받은 자료의 일정 후보를 다시 찾은 것으로 바꾸기. db.py 가 부름."""


def migrate_events(conn):
    cols = {r[1] for r in conn.execute("PRAGMA table_info(events)")}
    if "source" not in cols:
        conn.execute("ALTER TABLE events ADD COLUMN source TEXT")  # 0.5.11
    if "picked" not in cols:
        # 2026-12-25 고른 날짜만 달력에. 어느 날짜를 골랐는지 옛 자료에는 적혀 있지 않아 칸만 더함 —
        # 등록한 자료의 일정은 items.registered 로 그대로 보임 (보이던 일정이 사라지지 않게)
        conn.execute("ALTER TABLE events ADD COLUMN picked INTEGER DEFAULT 0")


def replace_events(db, item_id, events):
    """일정 후보를 새로 찾은 것으로 바꿈. 선생님이 골라 넣은 날짜(picked)는 그대로 두고, 그 날짜 후보는 다시 만들지 않음."""
    with db.lock:
        db.conn.execute("BEGIN IMMEDIATE")
        try:
            db.conn.execute("DELETE FROM events WHERE item_id = ? AND picked = 0", (item_id,))
            kept = {r[0] for r in db.conn.execute("SELECT date FROM events WHERE item_id = ?", (item_id,))}
            db.conn.executemany(
                "INSERT INTO events(item_id, date, end_date, time, kind, category, text) VALUES(?,?,?,?,?,?,?)",
                [(item_id, e["date"], e.get("end_date"), e.get("time"), e["kind"], e["category"], e["text"])
                 for e in events if e["date"] not in kept])
            db.conn.commit()
        except Exception:
            db.conn.rollback()
            raise
