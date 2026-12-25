"""DB 표: 에이전트가 '한 일' (에이전트 AG1, 2026-12-26). 쓰는 곳은 desk/agent.py·desk/api/agent.py.

부탁 글과 카드에는 학생 이름이 들 수 있어 이 PC 의 desk.db 에만 30일 둠(사용 기록 desk.log 에는 도구 이름·걸린 시간만).
desk/db.py 는 고치지 않고 처음 쓸 때 표를 만듦(chatmem.ensure 와 같은 방식).
"""

import json
from datetime import datetime, timedelta

KEEP_DAYS = 30
RUNNING = "running"
# 실행: running 하는 중 · done 끝 · stopped 멈춤([그만]·한도·앱 다시 켬) · error 오류
# 단계: running 하는 중 · done 끝 · card 카드로 내놓음 · added 넣음 · undone 되돌림 · skipped 뺌 · error 안 됨
RUN_STATES = (RUNNING, "done", "stopped", "error")
STEP_STATES = (RUNNING, "done", "card", "added", "undone", "skipped", "error")

SCHEMA = (
    "CREATE TABLE IF NOT EXISTS agent_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, "
    "place TEXT NOT NULL DEFAULT 'chat', ask TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'running', "
    "calls INTEGER NOT NULL DEFAULT 0, answer TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', finished_at TEXT)",
    "CREATE TABLE IF NOT EXISTS agent_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL, "
    "tool TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', args TEXT NOT NULL DEFAULT '{}', result TEXT NOT NULL DEFAULT '', "
    "state TEXT NOT NULL DEFAULT 'running', made_kind TEXT NOT NULL DEFAULT '', made_id INTEGER, made TEXT NOT NULL DEFAULT '', "
    "at TEXT NOT NULL)",
    "CREATE INDEX IF NOT EXISTS agent_steps_run ON agent_steps(run_id, id)",
)


def _now(now=None):
    return (now or datetime.now()).strftime("%Y-%m-%d %H:%M:%S")


def ensure(db):
    """표 만들기(예전 백업으로 되살리면 표가 없을 수 있어 부를 때마다 봄).
    앱을 켜고 처음 부를 때, 지난번에 '하는 중'으로 남은 일은 '멈춤'으로 바꿈."""
    if not db.one("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_steps'"):
        for sql in SCHEMA:
            db.execute(sql)
    if getattr(db, "_agent_seen", False):
        return
    db._agent_seen = True
    db.execute("UPDATE agent_runs SET state = 'stopped', note = '앱을 다시 켜서 멈췄어요', finished_at = ? WHERE state = ?", (_now(), RUNNING))
    db.execute("UPDATE agent_steps SET state = 'error' WHERE state = ?", (RUNNING,))


def prune(db, now=None):
    ensure(db)
    cut = _now((now or datetime.now()) - timedelta(days=KEEP_DAYS))
    db.execute("DELETE FROM agent_steps WHERE run_id IN (SELECT id FROM agent_runs WHERE at < ?)", (cut,))
    db.execute("DELETE FROM agent_runs WHERE at < ?", (cut,))


def start(db, ask, place="chat", now=None):
    prune(db, now)
    return db.execute("INSERT INTO agent_runs(at, place, ask) VALUES(?, ?, ?)", (_now(now), place, (ask or "")[:2000]))


def finish(db, run_id, state="done", answer="", note="", calls=None, now=None):
    if state not in RUN_STATES:
        raise ValueError(state)
    db.execute("UPDATE agent_runs SET state = ?, answer = ?, note = ?, calls = COALESCE(?, calls), finished_at = ? WHERE id = ?",
               (state, (answer or "")[:8000], (note or "")[:300], calls, _now(now), run_id))
    db.execute("UPDATE agent_steps SET state = 'error' WHERE run_id = ? AND state = ?", (run_id, RUNNING))


def add_step(db, run_id, tool, label="", args=None, state=RUNNING, result="", now=None):
    if state not in STEP_STATES:
        raise ValueError(state)
    return db.execute("INSERT INTO agent_steps(run_id, tool, label, args, state, result, at) VALUES(?, ?, ?, ?, ?, ?, ?)",
                      (run_id, tool, (label or "")[:200], json.dumps(args or {}, ensure_ascii=False), state, (result or "")[:300], _now(now)))


def set_step(db, step_id, state, result=None, made_kind=None, made_id=None, made=None):
    """made: 넣은 직후의 모습(그 사이 선생님이 고쳤는지 견주려고)."""
    if state not in STEP_STATES:
        raise ValueError(state)
    db.execute("UPDATE agent_steps SET state = ?, result = COALESCE(?, result), made_kind = COALESCE(?, made_kind), "
               "made_id = COALESCE(?, made_id), made = COALESCE(?, made) WHERE id = ?",
               (state, None if result is None else result[:300], made_kind, made_id,
                None if made is None else json.dumps(made, ensure_ascii=False), step_id))


def _step(r):
    return {**r, "args": json.loads(r["args"] or "{}"), "made": json.loads(r["made"]) if r["made"] else None}


def steps(db, run_id):
    ensure(db)
    return [_step(r) for r in db.query("SELECT * FROM agent_steps WHERE run_id = ? ORDER BY id", (run_id,))]


def step(db, step_id):
    ensure(db)
    r = db.one("SELECT * FROM agent_steps WHERE id = ?", (step_id,))
    return _step(r) if r else None


def run(db, run_id):
    ensure(db)
    r = db.one("SELECT * FROM agent_runs WHERE id = ?", (run_id,))
    return {**r, "steps": steps(db, run_id)} if r else None


def runs(db, day, limit=50):
    """그날(YYYY-MM-DD) 맡은 일, 새것부터."""
    ensure(db)
    rows = db.query("SELECT * FROM agent_runs WHERE substr(at, 1, 10) = ? ORDER BY id DESC LIMIT ?", (day, limit))
    return [{**r, "steps": steps(db, r["id"])} for r in rows]
