"""서버 API: 에이전트(여러 일을 한 번에 맡기기, 2026-12-26 AG1·AG2). 일하기는 desk/agent.py, 도구는 desk/agent_tools.py, 한 일 기록은 desk/db_agent.py.

개발자 모드(dev_mode)에서만 답함. 진행 보기는 화면이 1초마다 물으므로 정확한 주소 + quiet(사용 기록에 안 쌓임).
AI 채팅과 같은 자물쇠(_AI_CHAT_LOCK)를 여기서 잡고, 뒤에서 도는 일이 끝나면 반드시 풂.
"""

import threading
from datetime import date

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)
from .. import agent as worker, agent_tools, applog, db_agent
from . import ai as ai_api, school, today as today_api

# 넣은 것이 그 사이 바뀌었는지 견줄 칸
MADE = {"event": ("events", ("date", "end_date", "time", "kind", "category", "text", "done")),
        "todo": ("todos", ("text", "date", "time", "done"))}


def _dev(app):
    need(bool(app.config.get("dev_mode")), "개발 중 기능이에요. 설정 '지금 버전' 7번에서 '개발 중 기능'을 켜 주세요.", 403)


@api("GET", "/api/agent/tools")
def agent_tool_list(app, q, body):
    _dev(app)
    return {"tools": [{"name": t.name, "label": t.label, "about": t.about, "sends": list(t.sends), "risk": t.risk}
                      for t in agent_tools.TOOLS.values()]}


@api("GET", "/api/agent/runs")
def agent_runs(app, q, body):
    """그날 맡은 일과 단계 (없으면 오늘)."""
    _dev(app)
    day = check_date(q.get("day") or date.today().isoformat(), "날짜")
    return {"day": day, "runs": db_agent.runs(app.db, day)}


@api("GET", "/api/agent/run", quiet=True)
def agent_run(app, q, body):
    _dev(app)
    need((q.get("id") or "").isdigit(), "번호가 잘못되었습니다")
    r = db_agent.run(app.db, int(q["id"]))
    need(r, "그 일을 찾지 못했습니다", 404)
    return r


@api("POST", "/api/agent/start")
def agent_start(app, q, body):
    """부탁을 받아 뒤에서 시작하고 번호만 돌려줌 (화면은 /api/agent/run?id= 로 봄)."""
    _dev(app)
    ask = text_field(body.get("ask"), "부탁", 2000, True)
    item_id = body.get("item_id")
    need(item_id is None or (isinstance(item_id, int) and not isinstance(item_id, bool)), "항목 번호가 잘못되었습니다")
    why = worker.ready(app.config)
    need(not why, why)
    lock = ai_api._AI_CHAT_LOCK
    need(lock.acquire(blocking=False), "앞의 AI 답을 아직 만드는 중입니다. 끝나면 다시 부탁해 주세요.", 409)
    try:
        run_id = db_agent.start(app.db, ask)

        def go():
            try:
                with applog.timed("ai", "에이전트"):
                    worker.work(app.db, app.config, run_id, ask, item_id)
            finally:
                lock.release()
        threading.Thread(target=go, name="agent", daemon=True).start()
    except BaseException:   # 뒤에서 도는 일을 못 띄웠으면 채팅이 막힌 채 남지 않게
        lock.release()
        raise
    return {"id": run_id}


@api("POST", "/api/agent/stop")
def agent_stop(app, q, body):
    """[그만]: 지금 AI 에게 묻는 것이 끝나면 멈춤."""
    _dev(app)
    need(isinstance(body.get("id"), int), "번호가 잘못되었습니다")
    r = db_agent.run(app.db, body["id"])
    need(r, "그 일을 찾지 못했습니다", 404)
    if r["state"] == "running":
        worker.stop(r["id"])
    return {"ok": True}


# ---------------------------------------------------------------- 카드에서 한 일 적기·되돌리기
def _card_step(app, body):
    sid = body.get("step")
    need(isinstance(sid, int) and not isinstance(sid, bool), "번호가 잘못되었습니다")
    s = db_agent.step(app.db, sid)
    need(s and s["args"].get("kind") == s["tool"], "그 카드를 찾지 못했습니다", 404)
    return s


def _made(app, kind, made_id):
    """넣은 줄의 지금 모습 (없으면 None)."""
    table, cols = MADE[kind]
    row = app.db.one(f"SELECT {', '.join(cols)} FROM {table} WHERE id = ?", (made_id,))
    if row and kind == "todo":
        return {**row, "notes": app.db.one("SELECT COUNT(*) AS n FROM todo_notes WHERE todo_id = ?", (made_id,))["n"]}
    return dict(row) if row else None


@api("POST", "/api/agent/step")
def agent_step(app, q, body):
    """화면 카드가 한 일을 적음: added(넣음, 생긴 번호와 함께)·skipped(뺌)·done(양식·쓰기 칸을 엶)."""
    _dev(app)
    s = _card_step(app, body)
    state = body.get("state")
    need(state in ("added", "skipped", "done"), "상태가 잘못되었습니다")
    need(state != "skipped" or s["state"] in ("card", "undone", "skipped"), "이미 넣은 카드입니다")
    if state != "added":
        db_agent.set_step(app.db, s["id"], state)
        return {"ok": True}
    made_id = body.get("made_id")
    need(s["tool"] in MADE and isinstance(made_id, int), "넣은 번호가 잘못되었습니다")
    made = _made(app, s["tool"], made_id)
    need(made, "넣은 것을 찾지 못했습니다", 404)
    db_agent.set_step(app.db, s["id"], "added", made_kind=s["tool"], made_id=made_id, made=made)
    return {"ok": True}


@api("POST", "/api/agent/undo")
def agent_undo(app, q, body):
    """이 카드로 넣은 것 하나만 지움. 넣은 뒤 선생님이 고쳤으면 그대로 둠."""
    _dev(app)
    s = _card_step(app, body)
    need(s["state"] == "added" and s["made_kind"] in MADE, "되돌릴 것이 없습니다")
    now = _made(app, s["made_kind"], s["made_id"])
    if now is not None:
        need(now == s["made"], "넣은 뒤에 고치신 것이라 그대로 둡니다. 지우려면 그 화면에서 지워 주세요.", 409)
        (school.delete_event if s["made_kind"] == "event" else today_api.todo_delete)(app, {}, {}, str(s["made_id"]))
    db_agent.set_step(app.db, s["id"], "undone")
    return {"ok": True}
