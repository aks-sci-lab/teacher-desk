"""서버 API: 한 평가를 여러 반에(반 칩)·학생 자기 평가서 모아 보기·AI 요약 (0.6.170).

동작은 desk/selfeval.py. 화면은 web/js/views/evalwb-classes.js·evalwb-selfview.js.
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalcloud, evalwb, selfeval


MAX_ADD = 20   # 반 더하기 한 번에 (한 학년 반 수보다 넉넉히)


def _draft(app, did):
    need(did.isdigit(), "평가 번호가 맞지 않아요")
    try:
        return evalwb.get_draft(app.db, int(did))
    except evalwb.WbError as e:
        raise ApiError(400, str(e))


def _cloud(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except evalcloud.EvalCloudError as e:
        raise ApiError(502 if e.kind == "offline" else 400, str(e))


@api("POST", r"/api/evalwb/(\d+)/classes")
def selfeval_classes(app, q, body, did):
    """반 칩: action = pick(eval_id 반으로 바꾸기) · add(name 또는 names 반들을 count 자리씩 새로 올림) · rename(eval_id, name)
    · remove(eval_id 반을 클라우드와 이 PC 에서 지움, 2026-12-16 선생님 "반 삭제가 안되")."""
    d = _draft(app, did)
    act = body.get("action")
    if act == "pick":
        eid = body.get("eval_id")
        need(any(c["eval_id"] == eid for c in selfeval.classes(app.db, d["id"], d["eval_id"])), "이 평가의 반이 아니에요")
        evalwb.set_eval_id(app.db, d["id"], eid)
    elif act == "add":   # name 하나 또는 names 여럿(2026-12-16 선생님 "반 더하기를 일일히 해야 돼서 번거로워")
        need(d["eval_id"], "먼저 첫 반을 올려 주세요.")
        need(app.evalcloud.connected(), "평가 클라우드에 아직 연결하지 않았어요.")
        raw = body.get("names") if isinstance(body.get("names"), list) else [body.get("name")]
        names = [text_field(n, "반 이름", 40, True) for n in raw]
        need(names and len(names) <= MAX_ADD, f"반은 한 번에 1~{MAX_ADD}개까지 더할 수 있어요")
        need(len(set(names)) == len(names), "같은 반 이름이 두 번 있어요")
        have = {c["name"] for c in selfeval.classes(app.db, d["id"], d["eval_id"])}
        same = [n for n in names if n in have]
        need(not same, f"같은 이름의 반이 이미 있어요: {', '.join(same)}")
        count = body.get("count") or 0
        need(isinstance(count, int) and 1 <= count <= evalcloud.MAX_SEATS, f"학생 수는 1~{evalcloud.MAX_SEATS}명이에요")
        if not selfeval.recorded(app.db, d["id"], d["eval_id"]):
            selfeval.add_class(app.db, d["id"], d["eval_id"], text_field(body.get("first_name"), "반 이름", 40, False) or "처음 반")
        sheet = evalwb.student_sheet(d["sheet"], d["title"])
        for name in names:   # 반마다 클라우드 평가 하나 — 중간에 끊기면 앞에 더한 반은 남음(다시 누르면 남은 반만)
            r = _cloud(app.evalcloud.publish, d["title"], sheet, count=count)
            selfeval.add_class(app.db, d["id"], r["eval_id"], name)
            evalwb.set_eval_id(app.db, d["id"], r["eval_id"])
        app.db.log(f"평가 작업대: 반 {len(names)}개 더함({count}자리씩)")
    elif act == "rename":
        eid = body.get("eval_id")
        need(any(c["eval_id"] == eid for c in selfeval.classes(app.db, d["id"], d["eval_id"])), "이 평가의 반이 아니에요")
        selfeval.add_class(app.db, d["id"], eid, text_field(body.get("name"), "반 이름", 40, True))
    elif act == "remove":   # 확인 창은 화면이 띄움(답이 있으면 더 강하게)
        eid = body.get("eval_id")
        have = selfeval.classes(app.db, d["id"], d["eval_id"])
        need(any(c["eval_id"] == eid for c in have), "이 평가의 반이 아니에요")
        need(app.evalcloud.connected(), "평가 클라우드에 연결해야 반을 지울 수 있어요.")
        _cloud(app.evalcloud.delete_cloud, eid)   # 학생이 더는 못 들어오게 클라우드부터
        selfeval.drop_class(app.db, d["id"], eid)
        if d["eval_id"] == eid:   # 지금 보던 반이면 남은 첫 반으로(없으면 아직 올리지 않은 평가로 돌아감)
            rest = [c["eval_id"] for c in have if c["eval_id"] != eid]
            evalwb.set_eval_id(app.db, d["id"], rest[0] if rest else None)
        app.db.log("평가 작업대: 반 하나 지움(클라우드·이 PC)")
    else:
        raise ApiError(400, "알 수 없는 요청이에요")
    return {"classes": selfeval.classes(app.db, d["id"], evalwb.get_draft(app.db, d["id"])["eval_id"])}


@api("GET", r"/api/evalwb/(\d+)/selfview")
def selfeval_view(app, q, body, did):
    """지금 고른 반의 받아 온 답: 문항 모양 + 학생마다 문항별 값(이름은 이 PC 화면에만)."""
    d = _draft(app, did)
    need(d["eval_id"], "아직 올리지 않은 평가예요.")
    try:
        return selfeval.view(app.db, d["eval_id"])
    except selfeval.SelfEvalError as e:
        raise ApiError(400, str(e))


@api("POST", r"/api/evalwb/(\d+)/selfsum")
def selfeval_summary(app, q, body, did):
    """이 반 AI 요약 — 학생 이름 없이 번호만 보냄. → {reply, model, students}"""
    d = _draft(app, did)
    need(d["eval_id"], "아직 올리지 않은 평가예요.")
    cls = next((c for c in selfeval.classes(app.db, d["id"], d["eval_id"]) if c["current"]), {})
    try:
        r = selfeval.summarize(app.db, app.config, d["title"], cls.get("name", ""), selfeval.view(app.db, d["eval_id"]))
    except selfeval.SelfEvalError as e:
        raise ApiError(400, str(e))
    app.db.log(f"자기 평가서: AI 요약({r['students']}명, 이름 없이 번호만)")
    return r
