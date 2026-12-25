"""서버 API: 에이전트(여러 일을 한 번에 맡기기, 2026-12-26 AG1). 도구는 desk/agent_tools.py, 한 일 기록은 desk/db_agent.py.

개발자 모드(dev_mode)에서만 답함. 진행 보기는 화면이 1초마다 물으므로 정확한 주소 + quiet(사용 기록에 안 쌓임).
"""

from datetime import date

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)
from .. import agent_tools, db_agent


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
