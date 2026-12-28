"""서버 API: 미제출 명단(2026-12-28, desk/evalmissing.py). 화면은 web/js/views/evalmissing.js."""
from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalmissing, evalplan, evalwb


@api("GET", "/api/evalmissing")
def evalmissing_get(app, q, body):
    """?draft=평가 번호 또는 ?area=계획서 줄 번호 → 반마다 안 낸 학생. fresh=1 이면 클라우드에서 답을 먼저 새로 받음."""
    draft, area = q.get("draft") or "", q.get("area") or ""
    need(draft.isdigit() or area.isdigit(), "평가를 골라 주세요")
    cloud = app.evalcloud if q.get("fresh") == "1" and app.evalcloud.connected() else None
    try:
        r = evalmissing.report(app.db, app.config, int(draft) if draft.isdigit() else None, int(area) if area.isdigit() else None, cloud)
    except (evalwb.WbError, evalplan.PlanError) as e:
        raise ApiError(400, str(e)) from e
    r["fresh"] = cloud is not None
    return r
