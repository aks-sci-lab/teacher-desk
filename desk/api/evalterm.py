"""학기마다 과목·과목 지우기 API (2026-12-22, desk/evalterm.py): 이 학기에서 빼기·과목 전체 지우기(30일 보관함)·되돌리기."""
from ..server import *  # noqa: F401,F403
from .. import evalplan, evalterm


def _run(fn, *a, **k):
    try:
        return fn(*a, **k)
    except (evalterm.TermError, evalplan.PlanError) as e:
        raise ApiError(400, str(e)) from e


def _int(v, label="번호"):
    try:
        return int(v)
    except (TypeError, ValueError):
        raise ApiError(400, f"{label}가 맞지 않아요.") from None


def _yt(src):
    """year·term 이 둘 다 있으면 (학년도, 학기), 없으면 (None, None) = 과목 전체."""
    if src.get("year") in (None, "") and src.get("term") in (None, ""):
        return None, None
    return _int(src.get("year"), "학년도"), _int(src.get("term"), "학기")


@api("GET", "/api/evalterm/usage")
def evalterm_usage(app, q, body):
    """?subject=&year=&term= → 지우면 함께 보관함으로 갈 것의 수·열린 평가(year 없으면 과목 전체)."""
    return _run(evalterm.usage, app.db, _int(q.get("subject"), "과목 번호"), *_yt(q))


@api("POST", "/api/evalterm/join")
def evalterm_join(app, q, body):
    """다른 학기 과목을 이 학기에도 가르침(지난 학기 과목 이어 쓰기)."""
    return _run(evalterm.join, app.db, _int(body.get("subject"), "과목 번호"), *_yt(body))


@api("POST", "/api/evalterm/leave")
def evalterm_leave(app, q, body):
    y, t = _yt(body)
    need(y is not None, "학기를 골라 주세요")
    r = _run(evalterm.leave_term, app.db, _int(body.get("subject"), "과목 번호"), y, t, app.config.data_dir)
    app.db.log("평가: 과목을 이 학기에서 뺌(30일 보관)")
    return r


@api("POST", "/api/evalterm/delete")
def evalterm_delete(app, q, body):
    r = _run(evalterm.delete_subject, app.db, _int(body.get("subject"), "과목 번호"), app.config.data_dir)
    app.db.log("평가: 과목 지움(30일 보관, 평가는 남김)")
    return r


@api("POST", "/api/evalterm/restore")
def evalterm_restore(app, q, body):
    r = _run(evalterm.restore, app.db, _int(body.get("id")), app.config.data_dir)
    app.db.log("평가: 지운 과목·평가 되돌림")
    return r


@api("GET", "/api/evalterm/trash")
def evalterm_trash(app, q, body):
    return {"items": evalterm.trash(app.db, app.config.data_dir)}
