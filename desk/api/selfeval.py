"""서버 API: 한 평가를 여러 반에(반 칩)·학생 자기 평가서 모아 보기·AI 요약 (0.6.170).

동작은 desk/selfeval.py. 화면은 web/js/views/evalwb-classes.js·evalwb-selfview.js.
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalcloud, evalgone, evalroster, evalseats, evalselfseat, evalwb, evalyear, selfeval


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


def fill_roster(app, draft, eval_id, name):
    """데스크 명렬(채점 앱 학년 명렬·우리 반 명단)에 그 반이 있으면 자리에 이름을 붙임 → 붙인 수(없으면 0).
    선생님 2026-12-16 "명렬이 있는데 왜 명렬은 참고 안해?" — 이름은 이 PC 에만."""
    rows = evalroster.for_eval(app.db, app.config, eval_id, name)
    if not rows:
        return 0
    sheet = evalwb.student_sheet(draft["sheet"], draft["title"])
    r = evalseats.Seats(app.db, app.evalcloud).set_roster(
        eval_id, rows, lambda more: app.evalcloud.publish(draft["title"], sheet, count=more, eval_id=eval_id))
    return 0 if r.get("ask") else len(rows)   # 누구 답인지 물어야 하면 저절로는 안 바꿈


def trim_spare(app, eval_id):
    """아직 열지 않은 반에서 명렬 짝이 없고 아무도 안 쓴 남는 인증코드를 지움(명렬 8명인데 '/35' 로 보이던 것, 2026-12-16).
    → 지운 수. 열었거나 연 적 있는 반은 건드리지 않음."""
    row = app.db.one("SELECT status FROM eval_cloud WHERE eval_id = ?", (eval_id,))
    if not row or row["status"] != "draft":
        return 0
    spare = [r["code"] for r in app.db.query("SELECT code FROM eval_seat WHERE eval_id = ? AND label IS NULL "
                                              "AND (uid IS NULL OR uid = '') AND status = 'new'", (eval_id,))]
    if not spare:
        return 0
    app.evalcloud.commit([{"delete": app.evalcloud._name(f"evals/{eval_id}/seats/{c}")} for c in spare])
    with app.db.lock:
        app.db.conn.executemany("DELETE FROM eval_seat WHERE eval_id = ? AND code = ?", [(eval_id, c) for c in spare])
        app.db.conn.commit()
    return len(spare)


def rules_first(app, d):
    """설문이면 올리기 전에 규칙 판부터 봄 — 옛 규칙이면 아무것도 올리지 않고 게시하라고 알림(2026-12-16)."""
    if evalselfseat.is_common(d) and app.evalcloud.rules_ok() is False:
        raise ApiError(400, evalselfseat.RULES_MSG)


def sync_entry(app, d):
    """공통 QR 설문이면 모든 반 평가에 학번 → 반 길(route)을 다시 씀(2026-12-16 "큐알코드 하나만으로"). 설문이 아니면 아무것도 안 함."""
    if not evalselfseat.is_common(d) or not app.evalcloud.connected():
        return 0
    cur = evalwb.get_draft(app.db, d["id"])["eval_id"]
    return _cloud(evalselfseat.sync_entry, app.evalcloud, selfeval.live(app.db, d["id"], cur), app.db, app.config)


def tidy(app, d):
    """반 이름을 한 양식('1-1')으로 맞추고, 겹친 반 중 아무도 안 쓴 반은 클라우드·이 PC 에서 지움(2026-12-16 선생님 "양식이 안맞는거 같아").
    명렬이 없고 아무도 안 들어온 반은 데스크 명렬로 채움. → {renamed, dropped, left:[답이 있어 남긴 겹친 반], filled}"""
    have = selfeval.live(app.db, d["id"], d["eval_id"])   # 클라우드에서 지운 반(보기만)은 건드리지 않음
    labels = {c["eval_id"]: (app.db.one("SELECT COUNT(label) AS n FROM eval_seat WHERE eval_id = ?", (c["eval_id"],))["n"] or 0)
              for c in have}
    plan = evalroster.plan_tidy(have, labels)
    if plan["drop"]:
        need(app.evalcloud.connected(), "평가 클라우드에 연결해야 겹친 반을 지울 수 있어요.")
    for eid in plan["drop"]:
        _cloud(app.evalcloud.delete_cloud, eid)
        selfeval.drop_class(app.db, d["id"], eid)
    for eid, name in plan["rename"]:
        selfeval.add_class(app.db, d["id"], eid, name)
    if d["eval_id"] in plan["drop"]:   # 보던 반을 지웠으면 남은 첫 반으로
        rest = [c["eval_id"] for c in have if c["eval_id"] not in plan["drop"]]
        evalwb.set_eval_id(app.db, d["id"], rest[0] if rest else None)
    filled = 0
    if app.evalcloud.connected() and not evalselfseat.is_common(d):   # 설문은 자리를 미리 만들지 않음(학생이 학번·이름으로)
        for c in selfeval.live(app.db, d["id"], evalwb.get_draft(app.db, d["id"])["eval_id"]):
            if not labels.get(c["eval_id"]) and not c["entered"] and not c["submitted"] and c["status"] != "open":
                if _cloud(fill_roster, app, d, c["eval_id"], c["name"]):
                    filled += 1
                    _cloud(trim_spare, app, c["eval_id"])
    if plan["drop"] or plan["rename"]:
        sync_entry(app, d)
    if plan["drop"] or plan["rename"] or filled:
        app.db.log(f"평가 작업대: 반 정리(이름 {len(plan['rename'])}·겹친 반 {len(plan['drop'])} 지움·명렬 {filled}반)")
    return {"renamed": len(plan["rename"]), "dropped": len(plan["drop"]), "left": plan["left"], "filled": filled}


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
        names = [evalroster.norm(text_field(n, "반 이름", 40, True)) for n in raw]   # 한 양식('1-1')으로
        need(names and len(names) <= MAX_ADD, f"반은 한 번에 1~{MAX_ADD}개까지 더할 수 있어요")
        need(len(set(names)) == len(names), "같은 반 이름이 두 번 있어요")
        have = {evalroster.norm(c["name"]) for c in selfeval.live(app.db, d["id"], d["eval_id"])}   # 클라우드에서 지운 반은 같은 이름으로 다시 할 수 있음
        same = [n for n in names if n in have]
        need(not same, f"같은 이름의 반이 이미 있어요: {', '.join(same)}")
        common = evalselfseat.is_common(d)   # 설문: 인증코드 없이 공통 QR(학생이 학번·이름으로 듦)
        rules_first(app, d)
        count = 0 if common else body.get("count") or 0
        need(common or (isinstance(count, int) and 1 <= count <= evalcloud.MAX_SEATS), f"학생 수는 1~{evalcloud.MAX_SEATS}명이에요")
        if not selfeval.recorded(app.db, d["id"], d["eval_id"]):
            selfeval.add_class(app.db, d["id"], d["eval_id"], evalroster.norm(text_field(body.get("first_name"), "반 이름", 40, False)) or "처음 반")
        sheet = evalwb.student_sheet(d["sheet"], d["title"])
        filled = 0
        for name in names:   # 반마다 클라우드 평가 하나 — 중간에 끊기면 앞에 더한 반은 남음(다시 누르면 남은 반만)
            rows = [] if common else evalroster.for_class(app.db, app.config, name, evalyear.of_draft(app.db, d["id"]))   # 데스크 명렬에 있는 반은 그 학생 수만큼
            r = _cloud(app.evalcloud.publish, d["title"], sheet, count=min(len(rows), evalcloud.MAX_SEATS) if rows else count)
            selfeval.add_class(app.db, d["id"], r["eval_id"], name)
            evalwb.set_eval_id(app.db, d["id"], r["eval_id"])
            if rows:
                filled += 1 if _cloud(fill_roster, app, d, r["eval_id"], name) else 0
        sync_entry(app, d)
        app.db.log(f"평가 작업대: 반 {len(names)}개 더함(명렬로 {filled}반, 나머지 {count}자리씩)")
    elif act == "rename":
        eid = body.get("eval_id")
        need(any(c["eval_id"] == eid for c in selfeval.classes(app.db, d["id"], d["eval_id"])), "이 평가의 반이 아니에요")
        name = evalroster.norm(text_field(body.get("name"), "반 이름", 40, True))
        same = [c for c in selfeval.classes(app.db, d["id"], d["eval_id"]) if c["eval_id"] != eid and evalroster.norm(c["name"]) == name]
        need(not same, f"같은 이름의 반이 이미 있어요: {name}")
        selfeval.add_class(app.db, d["id"], eid, name)
        sync_entry(app, d)
    elif act == "refill":   # 전체 명렬을 올리거나 바꾼 뒤: 아직 아무도 안 들어온 반을 다시 채움(2026-12-16 "전체 명렬에서 읽어 오는것으로")
        need(app.evalcloud.connected(), "평가 클라우드에 연결해야 반을 채울 수 있어요.")
        filled = 0
        sync_entry(app, d)   # 설문: 새 명렬로 '학번·이름 맞춰 보기'를 다시 맞춤
        for c in ([] if evalselfseat.is_common(d) else selfeval.live(app.db, d["id"], d["eval_id"])):   # 설문은 이름을 받아 올 때 붙임
            if not c["entered"] and not c["submitted"] and _cloud(fill_roster, app, d, c["eval_id"], c["name"]):
                filled += 1
                _cloud(trim_spare, app, c["eval_id"])
        app.db.log(f"평가 작업대: 전체 명렬로 {filled}반 채움")
        return {"classes": selfeval.classes(app.db, d["id"], d["eval_id"]), "filled": filled}
    elif act == "tidy":   # 반 칩을 그릴 때 이름이 섞였거나 겹치면 화면이 한 번 부름
        extra = tidy(app, d)
        return {"classes": selfeval.classes(app.db, d["id"], evalwb.get_draft(app.db, d["id"])["eval_id"]), **extra}
    elif act == "remove":   # 확인 창은 화면이 띄움(답이 있으면 더 강하게)
        eid = body.get("eval_id")
        have = selfeval.classes(app.db, d["id"], d["eval_id"])
        need(any(c["eval_id"] == eid for c in have), "이 평가의 반이 아니에요")
        if evalgone.shown(app.db, eid) != evalgone.GONE:   # 이미 클라우드에서 지운 반은 이 PC 것만
            need(app.evalcloud.connected(), "평가 클라우드에 연결해야 반을 지울 수 있어요.")
            _cloud(app.evalcloud.delete_cloud, eid)   # 학생이 더는 못 들어오게 클라우드부터
        selfeval.drop_class(app.db, d["id"], eid)
        if d["eval_id"] == eid:   # 지금 보던 반이면 남은 첫 반으로(없으면 아직 올리지 않은 평가로 돌아감)
            rest = [c["eval_id"] for c in have if c["eval_id"] != eid]
            evalwb.set_eval_id(app.db, d["id"], rest[0] if rest else None)
        sync_entry(app, d)
        app.db.log("평가 작업대: 반 하나 지움(클라우드·이 PC)")
    else:
        raise ApiError(400, "알 수 없는 요청이에요")
    out = {"classes": selfeval.classes(app.db, d["id"], evalwb.get_draft(app.db, d["id"])["eval_id"])}
    if act == "add":
        out["filled"] = filled
    return out


@api("GET", r"/api/evalwb/(\d+)/selfview")
def selfeval_view(app, q, body, did):
    """지금 고른 반의 받아 온 답: 문항 모양 + 학생마다 문항별 값(이름은 이 PC 화면에만)."""
    d = _draft(app, did)
    need(d["eval_id"], "아직 올리지 않은 평가예요.")
    try:
        return selfeval.view(app.db, d["eval_id"], common=evalselfseat.is_common(d))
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
