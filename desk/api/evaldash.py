"""평가 첫 화면 한눈에 보기 API (2026-12-11, desk/evaldash.py): 수행평가 반별 진행·결시자."""
from ..server import *  # noqa: F401,F403
from .. import evaldash, evalexport, evalplan


def _run(fn, *a, **k):
    try:
        return fn(*a, **k)
    except (evaldash.DashError, evalplan.PlanError) as e:
        raise ApiError(400, str(e)) from e


def _int(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


@api("GET", "/api/evaldash")
def evaldash_board(app, q, body):
    """?year=&term= → 이번 학기 수행평가 칸(반마다 진행·결시자) + 위 숫자."""
    return _run(evaldash.board, app.db, _int(q.get("year")) or None, _int(q.get("term")) or None, config=app.config)


@api("PUT", "/api/evaldash/absence")
def evaldash_absence(app, q, body):
    """{area_id, who(학생), cls, no, status: 인정|미인정|재응시|'', retake}. old({who} 또는 {no})가 있으면 그 표시를 who 에게 옮김(who 비면 지움)."""
    need(isinstance(body.get("area_id"), int) and body["area_id"] > 0, "평가를 골라 주세요")
    if body.get("old"):
        r = _run(evaldash.settle_absence, app.db, body["area_id"], body.get("cls"), body["old"], body.get("who") or "", body.get("no") or 0)
    else:
        r = _run(evaldash.set_absence, app.db, body["area_id"], body.get("who"), body.get("cls"), body.get("no"),
                 body.get("status") or "", body.get("retake") or "")
    app.db.log("결시자 처리 고침")
    return r


@api("PUT", "/api/evaldash/link")
def evaldash_link(app, q, body):
    """{area_id, ws} — 영역 줄에 채점 앱 평가 잇기(ws 비면 끊기)."""
    need(isinstance(body.get("area_id"), int) and body["area_id"] > 0, "평가를 골라 주세요")
    return _run(evaldash.link, app.db, body["area_id"], body.get("ws"))


@api("GET", "/api/evaldash/exams")
def evaldash_exams(app, q, body):
    """이을 수 있는 채점 앱 평가 목록."""
    return {"evals": evalexport.list_evals(app.db)}
