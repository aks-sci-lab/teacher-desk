"""서버 API: 수행평가 작업대 (0.6.144, D3) — 만드는 중인 평가 저장, AI 초안·고치기·검토, 평가 올리기.

동작은 desk/evalwb.py(블록·기준표·AI)와 desk/evalcloud.py(클라우드). 화면은 web/js/views/evalwb*.js([평가] ①~④).
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalcloud, evalgone, evalplace, evalplan, evalplan_src, evalroster, evalsched, evalselfseat, evalterm, evalwb, evalyear, selfeval
from . import selfeval as apiself


def _id(s):
    need(s.isdigit(), "평가 번호가 맞지 않아요")
    return int(s)


def _wb(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except evalwb.WbError as e:
        raise ApiError(400, str(e))


def _cloud_row(app, eval_id):
    if not eval_id:
        return None
    status = evalgone.shown(app.db, eval_id)   # 'gone' = 클라우드에서 지웠지만 받은 답이 있음(보기만)
    return {**evalsched.summary(app.evalcloud, app.db, eval_id), "status": status} if status else None   # + 응답 기간 예약(opens_at)


@api("GET", "/api/evalwb")
def evalwb_list(app, q, body):
    ec = app.evalcloud
    return {"drafts": evalwb.list_drafts(app.db), "cloud": ec.connected()}


@api("POST", "/api/evalwb")
def evalwb_create(app, q, body):
    mode = body.get("mode")
    need(mode is None or mode in evalwb.EVAL_MODES, "치르는 방식이 맞지 않아요")
    area_id, subject_id = _link_ids(app, body)
    d = _wb(evalwb.create_draft, app.db, body.get("title"), body.get("sheet") if isinstance(body.get("sheet"), dict) else None, mode,
            "", area_id, subject_id)
    app.db.log("평가 작업대: 새 평가")
    return d


def _doc_draft(app, body, name, title, mode):
    """문서를 넣을 평가: draft_id(빈 평가) → area_id 줄의 빈 평가 → 새 평가. 내용이 있는 평가는 덮어쓰지 않음(2026-12-28)."""
    db = app.db
    area_id, subject_id = _link_ids(app, body)
    did = _opt_id(body.get("draft_id"), "평가")
    if did:
        d = _wb(evalwb.get_draft, db, did)
        need(evalwb.count_blocks(d["sheet"]) == 0 and not d["sheet"].get("rubric") and not d["eval_id"],
             "이 평가에는 이미 내용이 있어요. 덮어쓰지 않게 새 평가로 만들어 주세요.")
    elif area_id:
        did = evalplace.empty_draft(db, area_id)
        a = evalplan.get_area(db, area_id)
        if did or not db.one("SELECT 1 FROM eval_draft WHERE area_id = ?", (area_id,)):   # 그 줄의 첫 평가는 계획서 이름으로, 하나 더면 문서 이름으로
            title = a["title"] or title
    if not did:
        return _wb(evalwb.create_draft, db, title, None, mode, name, area_id, subject_id)
    d = _wb(evalwb.get_draft, db, did)
    return _wb(evalwb.save_draft, db, did, None, {**d["sheet"], "mode": mode}, name)


@api("GET", "/api/evalwb/docs")
def evalwb_docs(app, q, body):
    """[평가 만들기] 창에 보일 앱이 만든 문서(그 평가 이름과 맞는 것 먼저)."""
    from .. import folderdoc
    from .files import _folderdoc_dir
    area = _plan(evalplan.get_area, app.db, _qint(q, "area")) if q.get("area") else None
    return {"docs": evalplace.made_docs(folderdoc.list_outputs(_folderdoc_dir(app)), area), "used": bool(area) and evalplace.used(app.db, area["id"])}


@api("POST", "/api/evalwb/places")
def evalwb_places(app, q, body):
    """문서를 어느 평가에 쓸지: 붙일 수 있는 곳과 이름·앞부분 글로 짐작한 것."""
    text = body.get("text") if isinstance(body.get("text"), str) else ""
    rows, best = evalplace.guess(evalplace.places(app.db), text_field(body.get("name"), "파일 이름", 200) or "", text[:6000])
    return {"places": rows, "pick": best}


@api("POST", "/api/evalwb/from-doc", raw=True)
def evalwb_from_doc(app, q, body):
    """0.6.147(D3b) [문서 작성]·한글 편집기의 [📤 수행평가로 보내기], [평가 만들기]에서 고른 문서: 문서 바이트를 받아 평가를 만들고(고른 방식),
    원본은 data/eval_src 에 붙여 두고(D7 종이 인쇄용), 글자를 뽑아 돌려줌. AI 초안은 화면이 채팅창으로 따로 부름."""
    from .. import docs, sidechat
    raw = body.get(RAW_KEY)
    need(isinstance(raw, (bytes, bytearray)) and len(raw) > 0, "문서 내용을 받지 못했어요.")
    name = text_field(body.get("name"), "파일 이름", 200, True)
    mode = body.get("mode")
    need(mode in evalwb.EVAL_MODES, "치르는 방식(태블릿·종이)을 골라 주세요")
    need(Path(name).suffix.lower() in evalwb.SRC_EXTS, "한글(.hwp·.hwpx)·워드(.docx)·PDF·글(.txt) 문서만 수행평가로 쓸 수 있어요.")
    need(len(raw) <= evalwb.MAX_SRC, "문서가 너무 커요(30MB 이하).")
    try:
        ex = sidechat.extract_attachment(name, bytes(raw))
    except docs.DocError as e:
        raise ApiError(400, str(e)) from e
    need(ex.get("text"), "이 문서에서 글자를 읽지 못했어요. 스캔한 PDF 라면 한글·워드 원본으로 보내 주세요.")
    title = re.sub(r"(_고침)?\.[A-Za-z]+$", "", name).strip() or "새 수행평가"
    d = _doc_draft(app, body, name, title, mode)
    try:
        _wb(evalwb.attach_src, app.config.data_dir, d["id"], name, bytes(raw))
    except OSError:
        pass   # 원본 붙이기를 못 해도 평가는 만듦 (D7 인쇄 때 다시 보내면 됨)
    app.db.log("평가 작업대: 문서에서 새 평가")
    return {"draft": d, "text": ex.get("text", ""), "chars": ex.get("chars", 0), "truncated": ex.get("truncated", False),
            "src": evalwb.src_file(app.config.data_dir, d["id"]) is not None}


@api("GET", r"/api/evalwb/(\d+)")
def evalwb_get(app, q, body, did):
    d = _wb(evalwb.get_draft, app.db, _id(did))
    cls = selfeval.classes(app.db, d["id"], d["eval_id"])
    if cls and not any(c["current"] for c in cls):   # 보던 반이 답 없이 클라우드에서 지워졌으면 남은 첫 반으로(전에는 평가 전체가 안 올린 것처럼 보임)
        evalwb.set_eval_id(app.db, d["id"], cls[0]["eval_id"])
        d = _wb(evalwb.get_draft, app.db, d["id"])
        cls = selfeval.classes(app.db, d["id"], d["eval_id"])
    row = _cloud_row(app, d["eval_id"])
    on_cloud = [c for c in cls if c["status"] != evalgone.GONE]
    cur = next((c for c in cls if c["current"]), None)
    board = evalselfseat.class_board(app.db, app.config, d["eval_id"], cur["name"]) if cur and evalselfseat.is_common(d) else []
    rules = app.evalcloud.rules_ok() if on_cloud and evalselfseat.is_common(d) else None   # 설문: 옛 규칙이면 화면에 알림(학생이 인증코드 칸을 봄)
    # 설문은 QR·주소 하나(선생님 2026-12-16 "학반마다 큐알코드가 다 달라?"): 맨 처음 반 주소 — 학번으로 자기 반에 감(route)
    common_url = app.evalcloud.student_url(on_cloud[0]["eval_id"]) if on_cloud and evalselfseat.is_common(d) else ""
    return {**d, "cloud_eval": row, "class_roster": board, "rules_ok": rules, "common_url": common_url, "cloud": app.evalcloud.connected(), "stages": evalplan.draft_stages(app.db, d["id"]), "seats": _seats(app, d["eval_id"]) if row else [],
            "classes": [{**c, "expected": len(evalroster.for_eval(app.db, app.config, c["eval_id"], c["name"]))} for c in cls],   # 명렬 학생 수(설문 칩의 '/N')
            "src": evalwb.src_file(app.config.data_dir, d["id"]) is not None}


def _seats(app, eval_id):
    """자리(인증코드)마다 진행·명렬 짝(이 PC 에만 있는 번호 이름) — 누가 어느 기기인지(uid)는 화면에 주지 않음."""
    return [{"code": r["code"], "status": r["status"], "done": r["done"], "total": r["total"], "entered": bool(r["uid"]),
             "label": r["label"] or "", "serial": r["serial"]}
            for r in app.db.query("SELECT code, status, done, total, uid, label, serial FROM eval_seat WHERE eval_id = ? "
                                  "ORDER BY serial IS NULL, serial, rowid", (eval_id,))]


@api("PUT", r"/api/evalwb/(\d+)")
def evalwb_save(app, q, body, did):
    sheet = body.get("sheet")
    need(sheet is None or isinstance(sheet, dict), "평가 모양이 맞지 않아요")
    d = _wb(evalwb.save_draft, app.db, _id(did), body.get("title"), sheet, body.get("plan_name"))
    return {**d, "stages": evalplan.draft_stages(app.db, d["id"])}


@api("DELETE", r"/api/evalwb/(\d+)")
def evalwb_delete(app, q, body, did):
    """30일 보관함으로(desk/evalterm.py, 되돌리기 POST /api/evalterm/restore). 열린 평가는 막음 → {ok, trash_id}"""
    try:
        r = _wb(evalterm.delete_draft, app.db, _id(did), app.config.data_dir)
    except evalterm.TermError as e:
        raise ApiError(400, str(e)) from e
    app.db.log("평가 작업대: 평가 지움(30일 보관)")
    return r


@api("GET", r"/api/evalwb/(\d+)/usage")
def evalwb_usage(app, q, body, did):
    """지우기 전에 볼 것: 열려 있는지·받은 학생 답 수."""
    return _wb(evalterm.draft_usage, app.db, _id(did))


@api("POST", "/api/evalwb/ai")
def evalwb_ai(app, q, body):
    """AI 첫 초안(draft)·말로 고치기(edit)·검토(review). 답은 화면이 AI 채팅창 카드로 보여 주고, [적용]해야 바뀜."""
    mode = body.get("mode")
    need(mode in evalwb.MODES, "알 수 없는 요청이에요")
    question = text_field(body.get("question"), "요청", 2000)
    plan_name = text_field(body.get("plan_name"), "파일 이름", 200)
    plan_text = body.get("plan_text") if isinstance(body.get("plan_text"), str) else ""
    need(len(plan_text) <= 200_000, "계획서 글이 너무 길어요")
    history = body.get("history") if isinstance(body.get("history"), list) else []
    sheet = body.get("sheet") if isinstance(body.get("sheet"), dict) else None
    eval_mode = body.get("eval_mode") if body.get("eval_mode") in evalwb.EVAL_MODES else None
    did = body.get("draft_id") if isinstance(body.get("draft_id"), int) else None
    r = _wb(evalwb.ask, app.db, app.config, mode, question, sheet, plan_name, plan_text, history[:10], eval_mode, did)
    app.db.log(f"평가 작업대: AI {({'draft': '초안', 'edit': '고치기', 'review': '검토'})[mode]}")
    return r


@api("POST", r"/api/evalwb/(\d+)/publish")
def evalwb_publish(app, q, body, did):
    """평가 올리기: 기준표·정답을 뺀 문항을 클라우드에 올리고(처음엔 '준비 중' — 학생은 못 들어옴) 인증코드 자리를 만든다.
    같은 평가를 다시 올리면 문항만 바뀌고 자리는 늘리기만."""
    d = _wb(evalwb.get_draft, app.db, _id(did))
    need(app.evalcloud.connected(), "평가 클라우드에 아직 연결하지 않았어요. ⚙ 설정 → 학생 태블릿 평가에서 한 번 연결해 주세요.")
    need(evalwb.count_blocks(d["sheet"]) > 0, "블록이 하나도 없어요. 먼저 평가를 만들어 주세요.")
    common = evalselfseat.is_common(d)   # 설문: 인증코드 없이 공통 QR 하나(학생이 학번·이름으로, 2026-12-16)
    apiself.rules_first(app, d)
    count = 0 if common else body.get("count") or 0
    need(isinstance(count, int) and 0 <= count <= evalcloud.MAX_SEATS, f"학생 수는 0~{evalcloud.MAX_SEATS}명이에요")
    if d["eval_id"]:
        shown = evalgone.shown(app.db, d["eval_id"])
        need(shown != evalgone.GONE, evalgone.MSG)
        if not shown:   # 답 없이 클라우드에서 지운 평가 → 옛 자리·인증코드를 치우고 처음처럼 새 번호로 올림
            selfeval.drop_class(app.db, d["id"], d["eval_id"])
            evalwb.set_eval_id(app.db, d["id"], None)
            d = _wb(evalwb.get_draft, app.db, d["id"])
    name = evalroster.norm(text_field(body.get("class_name"), "반 이름", 40, False)) if body.get("class_name") else ""
    rows = evalroster.for_class(app.db, app.config, name, evalyear.of_draft(app.db, d["id"])) if name and not d["eval_id"] and count else []
    if rows:   # 데스크 명렬에 있는 반은 그 학생 수만큼(2026-12-16 선생님 "명렬이 있는데 왜 명렬은 참고 안해?")
        count = min(len(rows), evalcloud.MAX_SEATS)
    try:
        sheet = evalwb.student_sheet(d["sheet"], d["title"])
        r = app.evalcloud.publish(d["title"], sheet, count=count, eval_id=d["eval_id"])
        if d["eval_id"] and not count:   # 고친 문항 다시 올리기 = 이 평가의 다른 반도 같이(0.6.170 반 칩)
            for c in selfeval.live(app.db, d["id"], d["eval_id"]):
                if c["eval_id"] != d["eval_id"]:
                    app.evalcloud.publish(d["title"], sheet, count=0, eval_id=c["eval_id"])
    except evalcloud.EvalCloudError as e:
        raise ApiError(502 if e.kind == "offline" else 400, str(e))
    evalwb.set_eval_id(app.db, d["id"], r["eval_id"])
    if name and not d["eval_id"]:
        selfeval.add_class(app.db, d["id"], r["eval_id"], name)   # 처음 올릴 때 적은 반 이름(0.6.170 반 칩)
        if rows:
            try:
                apiself.fill_roster(app, d, r["eval_id"], name)
            except evalcloud.EvalCloudError as e:
                raise ApiError(502 if e.kind == "offline" else 400, str(e))
    try:
        apiself.sync_entry(app, d)   # 설문이면 모든 반에 '학번·이름으로 들어가기'와 반 길
    except ApiError as e:
        raise ApiError(e.status, f"올렸지만 학번·이름 입장을 켜지 못했어요. {e.message}" if e.status == 400
                       else "올렸지만 학번·이름 입장을 켜지 못했어요. 인터넷을 확인하고 [⟳ 고친 문항 다시 올리기]를 눌러 주세요.")
    app.db.log(f"평가 작업대: 평가 올림({len(r['codes'])}자리)")
    return {**r, "cloud_eval": _cloud_row(app, r["eval_id"]), "seats": _seats(app, r["eval_id"])}


# ---------------------------------------------------------------- V1 평가 홈·과목별 학기 평가계획서 (desk/evalplan.py)
def _plan(fn, *args):
    try:
        return fn(*args)
    except evalplan.PlanError as e:
        raise ApiError(400, str(e))


def _opt_id(v, label):
    if v is None or v == "":
        return None
    need(isinstance(v, int) and not isinstance(v, bool) and v > 0, f"{label} 번호가 맞지 않아요")
    return v


def _link_ids(app, body):
    """새 평가·붙이기: area_id 를 주면 그 줄의 과목도, subject_id 만 주면 과목에만."""
    area_id, subject_id = _opt_id(body.get("area_id"), "영역 줄"), _opt_id(body.get("subject_id"), "과목")
    if area_id is not None:
        a = _plan(evalplan.get_area, app.db, area_id)
        subject_id = app.db.one("SELECT subject_id FROM eval_plan WHERE id = ?", (a["plan_id"],))["subject_id"]
    elif subject_id is not None:
        _plan(evalplan.get_subject, app.db, subject_id)
    return area_id, subject_id


def _qint(q, key):
    v = q.get(key) or ""
    need(v == "" or v.isdigit(), "번호가 맞지 않아요")
    return int(v) if v else None


@api("GET", "/api/evalhome")
def evalhome(app, q, body):
    """평가 홈: 과목 칩·고른 과목의 학기 계획서·영역 줄(붙은 평가의 4단계)·빈 곳 점검·계획서에 안 붙은 평가."""
    r = _plan(evalplan.home, app.db, _qint(q, "subject"), _qint(q, "year"), _qint(q, "term"))
    r["in_term"] = [s["id"] for s in evalterm.subjects_in(app.db, r["year"], r["term"])]   # 과목 칩은 이 학기 과목만(12-22 학기 구분)
    r["trash"] = evalterm.trash_count(app.db)   # [지운 것 n] 단추
    return r


@api("POST", "/api/evalplan/subject")
def evalplan_subject_add(app, q, body):
    r = _plan(evalplan.save_subject, app.db, None, body)
    y0, t0 = evalplan.current_term()   # 고른 학기(없으면 지금 학기)에 가르치는 과목으로 (12-22 학기 구분)
    try:
        y, t = int(body.get("year") or y0), int(body.get("term") or t0)
        evalterm.join(app.db, r["id"], y, t)
    except (ValueError, TypeError, evalterm.TermError):
        evalterm.join(app.db, r["id"], y0, t0)
    app.db.log("평가 홈: 과목 더함")
    return r


@api("PUT", r"/api/evalplan/subject/(\d+)")
def evalplan_subject_save(app, q, body, sid):
    return _plan(evalplan.save_subject, app.db, _id(sid), body)


@api("DELETE", r"/api/evalplan/subject/(\d+)")
def evalplan_subject_delete(app, q, body, sid):
    """과목 전체 지우기 → 30일 보관함(desk/evalterm.py, 12-22). 평가(블록·답)는 남김, 넣어 둔 계획서 파일도 보관함으로."""
    try:
        r = evalterm.delete_subject(app.db, _id(sid), app.config.data_dir)
    except (evalterm.TermError, evalplan.PlanError) as e:
        raise ApiError(400, str(e)) from e
    app.db.log("평가 홈: 과목 지움(30일 보관, 평가는 남김)")
    return r


@api("PUT", r"/api/evalplan/plan/(\d+)")
def evalplan_plan_save(app, q, body, pid):
    return _plan(evalplan.save_plan, app.db, _id(pid), body)


@api("POST", r"/api/evalplan/plan/(\d+)/area")
def evalplan_area_add(app, q, body, pid):
    return _plan(evalplan.add_area, app.db, _id(pid), body)


@api("POST", r"/api/evalplan/plan/(\d+)/self")
def evalplan_self(app, q, body, pid):
    """이 과목·학기 학생 자기 평가서(학기에 하나): 있으면 그것, 없으면 새로."""
    d = _plan(evalplan.make_self, app.db, _id(pid))
    app.db.log("평가 홈: 학기 자기 평가서")
    return d


@api("POST", r"/api/evalplan/plan/(\d+)/starter")
def evalplan_starter(app, q, body, pid):
    _plan(evalplan.add_starter, app.db, _id(pid))
    return {"ok": True}


@api("POST", r"/api/evalplan/plan/(\d+)/order")
def evalplan_order(app, q, body, pid):
    _plan(evalplan.order_areas, app.db, _id(pid), body.get("ids"))
    return {"ok": True}


@api("PUT", r"/api/evalplan/area/(\d+)")
def evalplan_area_save(app, q, body, aid):
    return _plan(evalplan.save_area, app.db, _id(aid), body)


@api("DELETE", r"/api/evalplan/area/(\d+)")
def evalplan_area_delete(app, q, body, aid):
    _plan(evalplan.delete_area, app.db, _id(aid))
    return {"ok": True}


@api("PUT", r"/api/evalwb/(\d+)/link")
def evalwb_link(app, q, body, did):
    """평가를 계획서 영역 줄이나 과목에 붙이기(옛 평가 잇기)·떼기."""
    area_id, subject_id = _link_ids(app, body)
    _plan(evalplan.link_draft, app.db, _id(did), area_id, subject_id)
    return {"ok": True}


# ---------------------------------------------------------------- 작년 계획서·양식 넣기 (desk/evalplan_src.py)
def _src(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except (evalplan.PlanError, evalplan_src.SrcError) as e:
        raise ApiError(400, str(e))


@api("POST", r"/api/evalplan/plan/(\d+)/source")
def evalplan_source_put(app, q, body, pid):
    """파일 넣기(base64): 계획서에 붙여 두고 → 규칙으로 읽은 미리 보기 줄. 못 읽으면 rows 가 비고 화면이 [AI 로 읽기] 권함.
    (파일 그대로 받는 주소 목록 RAW_PATHS 는 desk/server.py 에 있어, 그 파일을 고치는 PR 과 겹치지 않게 base64 로 받음)"""
    import base64
    import binascii
    pid = _id(pid)
    name = text_field(body.get("name"), "파일 이름", 200, True)
    try:
        data = base64.b64decode(str(body.get("data") or ""), validate=True)
    except (binascii.Error, ValueError):
        raise ApiError(400, "파일 내용을 받지 못했어요.")
    plan = _src(evalplan_src.save_src, app.db, app.config.data_dir, pid, name, data)
    app.db.log("평가 홈: 작년 계획서·양식 넣음")
    try:
        text = evalplan_src.src_text(app.config.data_dir, pid, name)
    except evalplan_src.SrcError as e:
        return {"plan": plan, "rows": [], "note": str(e), "chars": 0}
    return {"plan": plan, "rows": evalplan_src.rule_rows(text), "chars": len(text), "note": ""}


@api("GET", r"/api/evalplan/plan/(\d+)/source")
def evalplan_source_get(app, q, body, pid):
    """넣어 둔 파일(떠 있는 문서 창에서 열기)."""
    p = evalplan_src.src_file(app.config.data_dir, _id(pid))
    if p is None:
        raise ApiError(404, "넣은 파일이 없어요.")
    ctype = {".hwp": "application/x-hwp", ".hwpx": "application/hwp+zip", ".pdf": "application/pdf"}.get(p.suffix.lower(), "application/octet-stream")
    return (200, p.read_bytes(), ctype, {"Cache-Control": "no-store"})


@api("GET", r"/api/evalplan/plan/(\d+)/lastyear")
def evalplan_lastyear(app, q, body, pid):
    """빈 계획서 화면에 보일 이 과목 평가계획서 후보(업무 폴더에서 이름으로 찾음, 최신 먼저)."""
    plan = _plan(evalplan._plan_row, app.db, _id(pid))
    sub = _plan(evalplan.get_subject, app.db, plan["subject_id"])
    return {"files": evalplan_src.find_last_year(app.db, app.config["folderdoc_folder"], sub, plan["year"])}


@api("DELETE", r"/api/evalplan/plan/(\d+)/source")
def evalplan_source_drop(app, q, body, pid):
    """넣은 파일 떼기(표의 줄은 그대로, '파일에서' 표시만 지움)."""
    _src(evalplan_src.forget_src, app.db, app.config.data_dir, _id(pid))
    return {"ok": True}


@api("POST", r"/api/evalplan/plan/(\d+)/source/rules")
def evalplan_source_rules(app, q, body, pid):
    """넣어 둔 파일을 규칙으로 다시 읽기(미리 보기 창을 다시 열 때)."""
    pid = _id(pid)
    plan = _plan(evalplan._plan_row, app.db, pid)
    text = _src(evalplan_src.src_text, app.config.data_dir, pid, plan["src_name"])
    return {"rows": evalplan_src.rule_rows(text), "chars": len(text)}


@api("POST", r"/api/evalplan/plan/(\d+)/source/ai")
def evalplan_source_ai(app, q, body, pid):
    """[AI 로 읽기]: 넣어 둔 파일 글을 데스크 AI 설정으로 읽어 영역 줄 뽑기(ai.ask 한 곳에서 개인정보 가림)."""
    pid = _id(pid)
    plan = _plan(evalplan._plan_row, app.db, pid)
    text = _src(evalplan_src.src_text, app.config.data_dir, pid, plan["src_name"])
    rows = _src(evalplan_src.ai_rows, app.db, app.config, text)
    app.db.log("평가 홈: 계획서 파일 AI 로 읽음")
    return {"rows": rows}


@api("POST", r"/api/evalplan/plan/(\d+)/import")
def evalplan_import(app, q, body, pid):
    """미리 보기에서 고른 줄을 계획서 표에 넣기(replace 면 지금 줄을 바꿈). 넣은 줄에 '파일에서'·'AI' 표시."""
    how = body.get("how") or "file"
    ids = _src(evalplan_src.import_rows, app.db, _id(pid), body.get("rows"), bool(body.get("replace")), how)
    app.db.log("평가 홈: 계획서 파일에서 영역 줄 넣음")
    return {"added": len(ids)}
