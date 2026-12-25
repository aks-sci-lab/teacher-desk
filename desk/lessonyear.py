"""새 학년도에 진도표 ✓ 넘기기 (2026-12-25 점검 8: 작년 ✓ 가 새 학년에도 남아 첫날부터 '끝'으로 보임).

- 지우지 않고 class_archive 로 옮긴다. 차시·자료·슬라이드는 올해도 쓰므로 그대로 두고, 반별 ✓ 와 작년 평가계획서 잇기만 비운다.
- 언제: ① 학생 명단을 저장하며 '새 학년도예요'를 골랐을 때(desk/rosterchange.py) ② 담임이 아니어도 되게, 3월 1일이 지나
  [수업]을 처음 열 때 저절로(auto). ②를 되돌리면 그 학년도에는 다시 저절로 넘기지 않는다.
- 작년 반은 시간표에 없고 올해 ✓ 도 없을 때만 빠진다(drop_old_classes). 새 시간표를 늦게 불러와도 그때 빠진다.
"""

import json
from datetime import date

from . import lessons
from .db import now_str

today = date.today   # 시험에서 바꿔 끼움
METAS = ("lesson_hidden", "lesson_old_classes")


def school_year(d=None):
    d = d or today()
    return d.year if d.month >= 3 else d.year - 1


def _start(year):
    return f"{year}-03-01"


def put_meta(conn, key, value):
    if value is None:
        conn.execute("DELETE FROM meta WHERE key = ?", (key,))
    else:
        conn.execute("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                     (key, json.dumps(value, ensure_ascii=False)))


def count(db, year):
    """year 학년도가 시작되기 전의 ✓ 수."""
    lessons.ensure_schema(db)
    return db.one("SELECT COUNT(*) AS n FROM lesson_done WHERE done_on < ?", (_start(year),))["n"]


def snapshot(db):
    """지금 진도표에서 바뀔 것 그대로."""
    lessons.ensure_schema(db)
    return {"done": db.query("SELECT course_id, cls, step_id, done_on FROM lesson_done"),
            "classes": db.query("SELECT id, classes FROM lesson_courses"),
            "plans": db.query("SELECT course_id, plan_id FROM lesson_plans"),
            "metas": {k: db.get_meta(k) for k in METAS},
            "view": [{"title": c["title"], "total": len(c["steps"]),
                      "classes": [{"cls": k, "done": len(c["done"][k])} for k in c["classes"]]}
                     for c in (lessons.course(db, r["id"]) for r in db.query("SELECT id FROM lesson_courses ORDER BY ord, id"))]}


def roll(db, year):
    """year 학년도 시작 전 ✓ 를 비움. 부른 쪽이 snapshot 을 먼저 남기고, 잠금·거래 안에서 부름."""
    c = db.conn
    c.execute("DELETE FROM lesson_done WHERE done_on < ?", (_start(year),))
    c.execute("DELETE FROM lesson_plans WHERE plan_id IN (SELECT id FROM eval_plan WHERE year < ?)", (year,))
    kept = {(r["course_id"], r["cls"]) for r in c.execute("SELECT DISTINCT course_id, cls FROM lesson_done")}
    old = {}
    for r in c.execute("SELECT id, classes FROM lesson_courses").fetchall():
        old[str(r["id"])] = [k for k in json.loads(r["classes"] or "[]") if (r["id"], k) not in kept]
    put_meta(c, "lesson_old_classes", {k: v for k, v in old.items() if v} or None)
    # 작년에 뺀 '2-3' 이 올해 2-3 까지 막지 않게. 통째로 뺀 과목('*')은 그대로
    hidden = {k: ["*"] for k, v in (db.get_meta("lesson_hidden") or {}).items() if "*" in v}
    put_meta(c, "lesson_hidden", hidden or None)


def restore(db, saved, stay=False):
    """snapshot 대로 되돌림(잠금·거래 안). 그 사이 지운 과목·차시의 것은 건너뜀. stay: 이번 학년도에는 다시 저절로 넘기지 않음."""
    c = db.conn
    courses = {r["id"] for r in c.execute("SELECT id FROM lesson_courses")}
    steps = {r["id"]: r["course_id"] for r in c.execute("SELECT id, course_id FROM lesson_steps")}
    c.execute("DELETE FROM lesson_done")
    c.executemany("INSERT OR IGNORE INTO lesson_done(course_id, cls, step_id, done_on) VALUES(?, ?, ?, ?)",
                  [(r["course_id"], r["cls"], r["step_id"], r["done_on"]) for r in saved["done"]
                   if steps.get(r["step_id"]) == r["course_id"]])
    c.executemany("UPDATE lesson_courses SET classes = ? WHERE id = ?", [(r["classes"], r["id"]) for r in saved["classes"]])
    c.execute("DELETE FROM lesson_plans")
    c.executemany("INSERT INTO lesson_plans(course_id, plan_id) VALUES(?, ?)",
                  [(r["course_id"], r["plan_id"]) for r in saved["plans"] if r["course_id"] in courses])
    for k, v in saved["metas"].items():
        put_meta(c, k, v)
    if stay:
        put_meta(c, "lesson_roll_off", school_year())


def auto(db):
    """3월 1일이 지났는데 지난 학년도 ✓ 가 남아 있으면 보관으로 옮김."""
    year = school_year()
    with db.lock:
        if not count(db, year) or db.get_meta("lesson_roll_off") == year:
            return False
        saved = json.dumps({"lessons": snapshot(db)}, ensure_ascii=False)
        with db.conn:
            aid = db.conn.execute("INSERT INTO class_archive(kind, year, data, created_at) VALUES('lesson', ?, ?, ?)",
                                  (year - 1, saved, now_str())).lastrowid
            put_meta(db.conn, "lesson_rolled", {"id": aid, "year": year - 1})   # [수업] 화면이 한 번 알림
            roll(db, year)
    db.log(f"진도표: {year - 1}학년도 ✓ 를 보관하고 {year}학년도를 비워서 시작")
    return True


def take_notice(db):
    """저절로 넘긴 것을 아직 안 알렸으면 {id, year} 를 한 번만."""
    r = db.get_meta("lesson_rolled")
    if r:
        db.set_meta("lesson_rolled", None)
    return r


def drop_old_classes(db, subs):
    """작년 반 가운데 지금 시간표에 없고 올해 ✓ 도 없는 반을 뺌. subs = lessons.my_subjects(db) (시간표가 있을 때만 부름)."""
    old = db.get_meta("lesson_old_classes") or {}
    if not old:
        return
    done = {(r["course_id"], r["cls"]) for r in db.query("SELECT DISTINCT course_id, cls FROM lesson_done")}
    left = {}
    for r in db.query("SELECT id, subj, classes FROM lesson_courses"):
        mine = old.get(str(r["id"])) or []
        now = subs.get(r["subj"]) or []
        gone = {k for k in mine if k not in now and (r["id"], k) not in done}
        if gone:
            keep = [k for k in json.loads(r["classes"] or "[]") if k not in gone]
            db.execute("UPDATE lesson_courses SET classes = ? WHERE id = ?", (json.dumps(keep, ensure_ascii=False), r["id"]))
        rest = [k for k in mine if k not in gone and (r["id"], k) not in done]
        if rest:
            left[str(r["id"])] = rest
    if left != old:
        db.set_meta("lesson_old_classes", left)


def keep_classes(db, cid):
    old = db.get_meta("lesson_old_classes") or {}
    if old.pop(str(cid), None):
        db.set_meta("lesson_old_classes", old)
