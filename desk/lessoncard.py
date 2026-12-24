"""차시 수업 카드에 적는 글: 목표·성취기준, 수업 흐름 (2026-12-24, 12-09 고른 시안의 오른쪽 카드).

- 표는 desk/db_lessons.py 의 lesson_cards(차시에 하나, 둘 다 비면 줄을 지움). 전자칠판에는 올리지 않는다(lessonboard.snapshot 은 칸을 골라 담음).
- 학생 이름·반별 메모를 적는 칸이 아니다. 목표는 차시 AI 원고가 읽을 수 있다(lessonevals.context).
"""
from . import lessons

LIMITS = {"goal": 1000, "flow": 3000}
EMPTY = {"goal": "", "flow": ""}


def cards(db, cid):
    """과목 하나의 {차시 번호: {goal, flow}}."""
    return {r["step_id"]: {"goal": r["goal"], "flow": r["flow"]} for r in db.query(
        "SELECT c.step_id, c.goal, c.flow FROM lesson_cards c JOIN lesson_steps s ON s.id = c.step_id WHERE s.course_id = ?", (cid,))}


def get(db, sid):
    r = db.one("SELECT goal, flow FROM lesson_cards WHERE step_id = ?", (sid,))
    return dict(r) if r else dict(EMPTY)


def save(db, sid, body):
    """goal·flow 가운데 온 칸만 바꿈."""
    lessons._step_row(db, sid)
    v = get(db, sid)
    for k, limit in LIMITS.items():
        if k in body:
            lessons._need(isinstance(body[k], str), "글이 잘못되었습니다")
            v[k] = body[k].strip()[:limit]
    if any(v.values()):
        db.execute("INSERT INTO lesson_cards(step_id, goal, flow) VALUES(?, ?, ?) "
                   "ON CONFLICT(step_id) DO UPDATE SET goal = excluded.goal, flow = excluded.flow", (sid, v["goal"], v["flow"]))
    else:
        db.execute("DELETE FROM lesson_cards WHERE step_id = ?", (sid,))
    return v
