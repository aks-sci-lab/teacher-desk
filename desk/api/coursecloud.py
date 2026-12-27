"""서버 API: 교육과정 웹 수강신청 클라우드 (교육과정 C2-1) — 교육과정 창이 부르는 길.

동작은 desk/coursecloud.py. 선생님 계정 연결은 평가 클라우드와 같은 것(⚙ 설정 → 학생 태블릿 평가)을 씀.
클라우드에 올리는 것은 학년·반·번호·과목뿐 — 이름·학번 칸이 있으면 coursecloud 가 거절한다.
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalcloud


def _run(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except evalcloud.EvalCloudError as e:
        raise ApiError(502 if e.kind == "offline" else 400, str(e))


@api("GET", "/api/coursecloud")
def coursecloud_get(app, q, body):
    """연결 상태·새 규칙 게시 여부·이 PC 가 만든 수강신청 목록."""
    ec, cc = app.evalcloud, app.coursecloud
    connected = ec.connected()
    rules = None
    if connected:
        try:
            rules = cc.rules_ok()
        except evalcloud.EvalCloudError:
            rules = None   # 인터넷 끊김 등: 모름
    return {"connected": connected, "rules_ok": rules, "courses": cc.list_courses()}


@api("POST", "/api/coursecloud")
def coursecloud_post(app, q, body):
    cc = app.coursecloud
    act = body.get("action")
    need(app.evalcloud.connected(), "먼저 ⚙ 설정 → 학생 태블릿 평가에서 선생님 계정을 연결해 주세요")
    if act == "create":
        r = _run(cc.create, body.get("setup"), body.get("status") or "draft")
        app.db.log(f"수강신청 클라우드: 수강신청 만듦({len(r['codes'])}자리)")
        return r
    cid = body.get("id")
    need(isinstance(cid, str) and cid, "수강신청을 골라 주세요")
    if act in ("open", "close"):
        r = _run(cc.set_status, cid, "open" if act == "open" else "closed", body.get("days"))
        app.db.log(f"수강신청 클라우드: 수강신청 {'열기' if act == 'open' else '마감'}")
        return r
    if act == "pull":
        return _run(cc.pull, cid, bool(body.get("full")))
    if act == "results":
        return _run(cc.results, cid)
    if act == "codes":
        return _run(cc.summary, cid, True)
    if act == "release":
        return _run(cc.release, cid, body.get("code"))
    if act == "reissue":
        r = _run(cc.reissue, cid, body.get("code"))
        app.db.log("수강신청 클라우드: 코드 다시 줌")
        return r
    if act == "select":
        return _run(cc.teacher_select, cid, body.get("code"), body.get("sel"))
    if act == "next_round":
        r = _run(cc.next_round, cid, body.get("cancelled"), body.get("days") or 7, body.get("mode") or "affected")
        app.db.log(f"수강신청 클라우드: 다음 차수 만듦(다시 고를 학생 {len(r['codes'])}명)")
        return r
    if act == "usage":
        return _run(cc.usage_estimate, cid)
    if act == "delete":
        r = _run(cc.delete_cloud, cid)
        app.db.log("수강신청 클라우드: 결과를 PC 파일에 남기고 클라우드에서 지움")
        return r
    raise ApiError(400, "알 수 없는 동작입니다")
