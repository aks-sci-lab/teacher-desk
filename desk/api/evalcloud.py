"""서버 API: 수행평가 클라우드 (0.6.137, D2) — 선생님 계정 연결·평가 올리기·열기/닫기·답 받아 오기·지우기.

동작은 desk/evalcloud.py, 규칙·안내는 docs/EVAL-CLOUD-SETUP.md. 화면은 web/js/views/evalcloud.js(⚙ 설정 → 학생 태블릿 평가).
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalcloud, evalsched, evaltake


def _run(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except evalcloud.EvalCloudError as e:
        raise ApiError(502 if e.kind == "offline" else 400, str(e))


def _state(app):
    ec = app.evalcloud
    return {**ec.status(), "evals": ec.list_evals() if ec.connected() else [],
            "rules_ok": ec.rules_ok(), "rules_mark": evalcloud.rules_mark()}


@api("GET", "/api/evalcloud")
def evalcloud_get(app, q, body):
    return _state(app)


@api("POST", "/api/evalcloud")
def evalcloud_post(app, q, body):
    ec = app.evalcloud
    act = body.get("action")
    if act in ("connect", "create"):
        need(isinstance(body.get("email"), str) and isinstance(body.get("password"), str), "이메일과 비밀번호를 써 주세요")
        _run(ec.sign_in, body["email"], body["password"], create=(act == "create"))
        app.db.log("평가 클라우드: 선생님 계정 연결" + (" (새로 만듦)" if act == "create" else ""))
        return _state(app)
    if act == "disconnect":
        ec.sign_out()
        app.db.log("평가 클라우드: 연결 끊음")
        return _state(app)
    if act == "rules":
        return {"text": _run(ec.rules_text)}
    if act == "publish":
        need(isinstance(body.get("sheet"), dict), "평가 문항(sheet)이 필요합니다")
        r = _run(ec.publish, body.get("title"), body["sheet"], count=body.get("count") or 0, codes=body.get("codes"), eval_id=body.get("eval_id"))
        app.db.log(f"평가 클라우드: 평가 올림({len(r['codes'])}자리)")
        return r
    eval_id = body.get("eval_id")
    need(isinstance(eval_id, str) and eval_id, "평가를 골라 주세요")
    if act == "unsched":   # 응답 기간 예약 지우기
        evalsched.clear(app.db, eval_id)
        app.db.log("평가 클라우드: 응답 기간 예약 지움")
        return _run(evalsched.summary, ec, app.db, eval_id)
    if act == "open" and "closes_at" in body:   # 응답 기간(시작·마감, ms) — 시작이 나중이면 예약(2026-12-21, desk/evalsched.py)
        try:
            r = _run(evalsched.open_period, ec, app.db, eval_id, body.get("opens_at"), body.get("closes_at"))
        except evalsched.SchedError as e:
            raise ApiError(400, str(e))
        if r.get("opens_at"):
            app.db.log("평가 클라우드: 응답 기간 예약")
            return r
        act = "opened"
    if act in ("open", "close"):
        evalsched.clear(app.db, eval_id)   # 손으로 열거나 닫으면 예약은 지움
        hours = body.get("hours")
        r = _run(ec.set_status, eval_id, "open" if act == "open" else "closed", hours)
    if act in ("open", "close", "opened"):
        app.db.log(f"평가 클라우드: 평가 {'닫기' if act == 'close' else '열기'}")
        if act != "close":
            app.studentai.poke()   # 학생 AI 질문을 곧바로 살피게
            from .. import evalrun
            evalrun.opened_eval(app.db, eval_id)   # 2026-12-09 태블릿 평가를 연 날 = 그 반 시행 날짜(이미 넣었으면 그대로)
        return r
    if act == "pull":
        return _run(ec.pull, eval_id)
    if act == "release":
        _run(ec.release_seat, eval_id, body.get("code"))
        return {"ok": True}
    if act == "delete":
        row = app.db.one("SELECT status, closes_at FROM eval_cloud WHERE eval_id = ?", (eval_id,))
        need(not row or evaltake.class_state(row) != "open", "학생이 답하는 중인 평가예요. [닫기]를 먼저 눌러 주세요.")
        got = _run(ec.pull, eval_id)   # 마지막으로 받은 뒤 낸 답이 클라우드에만 있을 수 있음 — 못 받으면 여기서 멈추고 지우지 않음 (2026-12-25)
        r = _run(ec.delete_cloud, eval_id)
        app.db.log("평가 클라우드: 답을 받아 온 뒤 클라우드에서 평가 지움")
        return {**r, "answers": got["answers"], "students_with_answers": got.get("students_with_answers", 0)}
    raise ApiError(400, "알 수 없는 동작입니다")


@api("GET", "/api/evalcloud/studentai")
def evalcloud_studentai(app, q, body):
    """학생 AI 답하기 상태(D5): 열린 평가 수·답한 수·못 한 수·마지막 오류 — ③ 열기 화면 한 줄."""
    return app.studentai.status()
