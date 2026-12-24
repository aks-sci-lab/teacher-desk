"""열어본 파일 목록 기록·조회 (0.6.65).

선생님 2026-12-02 "열어본 파일 목록 표시되게":
- 파일 탐색기·한글 편집기·앱 안 보기·AI 채팅창에서 업무 폴더 파일을 열면
  이 PC 의 data/desk.db (`file_opened`) 에만 기록합니다 (외부 전송·로그 기록 없음).
- 색인(`folder_files`)과 이어져 있어, 지워진 파일은 목록에 나오지 않고
  파일 정리로 옮겨진 파일은 새 경로로 따라갑니다.
"""

import time

from . import folderdoc

SCHEMA = """
CREATE TABLE IF NOT EXISTS file_opened (
    path TEXT PRIMARY KEY,
    opened_at REAL NOT NULL,
    open_count INTEGER NOT NULL DEFAULT 1,
    how TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS file_opened_at ON file_opened(opened_at DESC);
"""

MAX_RECENT = 100   # 오래된 기록은 이 개수를 넘으면 자동 정리


def ensure_schema(db):
    if getattr(db, "_fileopened_schema", False):
        return
    folderdoc.ensure_schema(db)
    with db.lock:
        db.conn.executescript(SCHEMA)
        db.conn.commit()
    try:
        db._fileopened_schema = True
    except AttributeError:
        pass


def record(db, path, how="app", now=None):
    """색인에 있는 업무 폴더 파일을 열었을 때 기록. 색인에 없으면 무시."""
    ensure_schema(db)
    p = (path or "").strip()
    if not p:
        return False
    row = db.one("SELECT path FROM folder_files WHERE path = ?", (p,))
    if not row:
        return False
    ts = float(time.time() if now is None else now)
    way = how if how in ("app", "native") else "app"
    with db.lock:
        c = db.conn
        c.execute(
            "INSERT INTO file_opened(path, opened_at, open_count, how) VALUES(?, ?, 1, ?) "
            "ON CONFLICT(path) DO UPDATE SET opened_at = excluded.opened_at, "
            "open_count = file_opened.open_count + 1, how = excluded.how",
            (row["path"], ts, way),
        )
        c.execute(
            "DELETE FROM file_opened WHERE path NOT IN "
            "(SELECT path FROM file_opened ORDER BY opened_at DESC LIMIT ?)",
            (MAX_RECENT,),
        )
        c.commit()
    return True


def count(db):
    """살아 있는(색인에 남아 있는) 열어본 파일 수."""
    ensure_schema(db)
    r = db.one("SELECT COUNT(*) AS n FROM file_opened o JOIN folder_files f ON f.path = o.path")
    return (r["n"] or 0) if r else 0


def recent(db, q="", limit=50):
    """최근 열어본 파일 목록 (가장 최근에 연 것부터). 검색어 q 가 있으면 이름·요약·내용에서 거름."""
    from . import filetags

    ensure_schema(db)
    filetags.ensure_schema(db)
    lim = max(1, min(MAX_RECENT, int(limit or 50)))
    nq = folderdoc.norm(q)
    sql = ("SELECT f.path, f.mtime, f.size, f.summary, f.error, o.opened_at, o.open_count, o.how "
           "FROM file_opened o JOIN folder_files f ON f.path = o.path")
    args = []
    if nq:
        sql += " LEFT JOIN file_search s ON s.path = f.path WHERE instr(COALESCE(s.body, ''), ?) > 0"
        args.append(nq)
    rows = db.query(sql + " ORDER BY o.opened_at DESC", args)
    if nq and not rows:
        # 아직 태그 계산(file_search 생성) 전이어도 경로·요약·본문에서 바로 찾을 수 있게 보완
        all_rows = db.query(
            "SELECT f.path, f.mtime, f.size, f.summary, f.error, f.text, o.opened_at, o.open_count, o.how "
            "FROM file_opened o JOIN folder_files f ON f.path = o.path ORDER BY o.opened_at DESC"
        )
        rows = [r for r in all_rows if nq in filetags._search_body(r["path"], r["summary"], r.get("text"))]
    total = len(rows)
    shown = rows[:lim]
    tg = filetags._tags_of(db, [r["path"] for r in shown])
    snips = filetags._snippets_of(db, shown)
    files = [{**filetags._file_info(r, tg[r["path"]], snippet=snips.get(r["path"], "")),
              "opened_at": r["opened_at"], "open_count": r["open_count"], "how": r["how"]} for r in shown]
    return {"total": total, "files": files}


def remove(db, path=None):
    """path 가 있으면 그 파일 한 건만, 없으면 열어본 목록 전체 비우기."""
    ensure_schema(db)
    if path:
        with db.lock:
            cur = db.conn.execute("DELETE FROM file_opened WHERE path = ?", (path,))
            db.conn.commit()
            return cur.rowcount
    with db.lock:
        cur = db.conn.execute("DELETE FROM file_opened")
        db.conn.commit()
        return cur.rowcount


def opened_since(db, ts):
    """ts 뒤에 연 파일들의 업무 폴더 상대 경로 (자동 정리가 쓰고 있는 파일을 치우지 않게)."""
    ensure_schema(db)
    return {r["path"] for r in db.query("SELECT path FROM file_opened WHERE opened_at >= ?", (ts,))}


def rename_path(db, old, new):
    """파일이 옮겨졌을 때 열어본 기록도 새 경로로 따라감."""
    ensure_schema(db)
    if not old or not new or old == new:
        return
    with db.lock:
        c = db.conn
        src = c.execute("SELECT opened_at, open_count, how FROM file_opened WHERE path = ?", (old,)).fetchone()
        if not src:
            return
        dst = c.execute("SELECT opened_at, open_count, how FROM file_opened WHERE path = ?", (new,)).fetchone()
        if dst:
            ts = max(src["opened_at"], dst["opened_at"])
            how = src["how"] if src["opened_at"] >= dst["opened_at"] else dst["how"]
            cnt = (src["open_count"] or 0) + (dst["open_count"] or 0)
            c.execute("UPDATE file_opened SET opened_at = ?, open_count = ?, how = ? WHERE path = ?",
                      (ts, cnt, how, new))
            c.execute("DELETE FROM file_opened WHERE path = ?", (old,))
        else:
            c.execute("UPDATE file_opened SET path = ? WHERE path = ?", (new, old))
        c.commit()


def prune(db):
    """색인에서 지워진 파일의 열어본 기록 정리."""
    ensure_schema(db)
    with db.lock:
        db.conn.execute("DELETE FROM file_opened WHERE path NOT IN (SELECT path FROM folder_files)")
        db.conn.commit()
