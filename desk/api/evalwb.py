"""서버 API: 수행평가 작업대 (0.6.144, D3) — 만드는 중인 평가 저장, AI 초안·고치기·검토, 평가 올리기.

동작은 desk/evalwb.py(블록·기준표·AI)와 desk/evalcloud.py(클라우드). 화면은 web/js/views/evalwb*.js([평가] ①~④).
desk/server.py 맨 아래에서 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalcloud, evalwb, selfeval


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
    if not app.db.one("SELECT 1 FROM eval_cloud WHERE eval_id = ? AND status != 'deleted'", (eval_id,)):
        return None
    return app.evalcloud.summary(eval_id)


@api("GET", "/api/evalwb")
def evalwb_list(app, q, body):
    ec = app.evalcloud
    return {"drafts": evalwb.list_drafts(app.db), "cloud": ec.connected()}


@api("POST", "/api/evalwb")
def evalwb_create(app, q, body):
    mode = body.get("mode")
    need(mode is None or mode in evalwb.EVAL_MODES, "치르는 방식이 맞지 않아요")
    d = _wb(evalwb.create_draft, app.db, body.get("title"), body.get("sheet") if isinstance(body.get("sheet"), dict) else None, mode)
    app.db.log("평가 작업대: 새 평가")
    return d


@api("POST", "/api/evalwb/from-doc")
def evalwb_from_doc(app, q, body):
    """0.6.147(D3b) [문서 작성]·한글 편집기의 [📤 수행평가로 보내기]: 문서 바이트를 받아 새 평가를 만들고(고른 방식),
    원본은 data/eval_src 에 붙여 두고(D7 종이 인쇄용), 글자를 뽑아 돌려줌. AI 초안은 화면이 채팅창으로 따로 부름."""
    from .. import docs, sidechat
    raw = body.get(RAW_KEY)
    need(isinstance(raw, (bytes, bytearray)) and len(raw) > 0, "문서 내용을 받지 못했어요.")
    name = text_field(body.get("name"), "파일 이름", 200, True)
    mode = body.get("mode")
    need(mode in evalwb.EVAL_MODES, "치르는 방식(태블릿·종이)을 골라 주세요")
    try:
        ex = sidechat.extract_attachment(name, bytes(raw))
    except docs.DocError as e:
        raise ApiError(400, str(e)) from e
    need(ex.get("text"), "이 문서에서 글자를 읽지 못했어요. 스캔한 PDF 라면 한글·워드 원본으로 보내 주세요.")
    title = re.sub(r"(_고침)?\.[A-Za-z]+$", "", name).strip() or "새 수행평가"
    d = _wb(evalwb.create_draft, app.db, title, None, mode, name)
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
    row = _cloud_row(app, d["eval_id"])
    return {**d, "cloud_eval": row, "cloud": app.evalcloud.connected(), "seats": _seats(app, d["eval_id"]) if row else [],
            "classes": selfeval.classes(app.db, d["id"], d["eval_id"]) if row else [],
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
    return _wb(evalwb.save_draft, app.db, _id(did), body.get("title"), sheet, body.get("plan_name"))


@api("DELETE", r"/api/evalwb/(\d+)")
def evalwb_delete(app, q, body, did):
    _wb(evalwb.delete_draft, app.db, _id(did))
    try:
        evalwb.drop_src(app.config.data_dir, _id(did))
    except OSError:
        pass
    app.db.log("평가 작업대: 평가 지움")
    return {"ok": True}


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
    r = _wb(evalwb.ask, app.db, app.config, mode, question, sheet, plan_name, plan_text, history[:10], eval_mode)
    app.db.log(f"평가 작업대: AI {({'draft': '초안', 'edit': '고치기', 'review': '검토'})[mode]}")
    return r


@api("POST", r"/api/evalwb/(\d+)/publish")
def evalwb_publish(app, q, body, did):
    """평가 올리기: 기준표·정답을 뺀 문항을 클라우드에 올리고(처음엔 '준비 중' — 학생은 못 들어옴) 인증코드 자리를 만든다.
    같은 평가를 다시 올리면 문항만 바뀌고 자리는 늘리기만."""
    d = _wb(evalwb.get_draft, app.db, _id(did))
    need(app.evalcloud.connected(), "평가 클라우드에 아직 연결하지 않았어요. ⚙ 설정 → 평가 클라우드에서 한 번 연결해 주세요.")
    need(evalwb.count_blocks(d["sheet"]) > 0, "블록이 하나도 없어요. 먼저 평가를 만들어 주세요.")
    count = body.get("count") or 0
    need(isinstance(count, int) and 0 <= count <= evalcloud.MAX_SEATS, f"학생 수는 0~{evalcloud.MAX_SEATS}명이에요")
    try:
        sheet = evalwb.student_sheet(d["sheet"], d["title"])
        r = app.evalcloud.publish(d["title"], sheet, count=count, eval_id=d["eval_id"])
        if d["eval_id"] and not count:   # 고친 문항 다시 올리기 = 이 평가의 다른 반도 같이(0.6.170 반 칩)
            for c in selfeval.classes(app.db, d["id"], d["eval_id"]):
                if c["eval_id"] != d["eval_id"]:
                    app.evalcloud.publish(d["title"], sheet, count=0, eval_id=c["eval_id"])
    except evalcloud.EvalCloudError as e:
        raise ApiError(502 if e.kind == "offline" else 400, str(e))
    evalwb.set_eval_id(app.db, d["id"], r["eval_id"])
    name = text_field(body.get("class_name"), "반 이름", 40, False) if body.get("class_name") else ""
    if name and not d["eval_id"]:
        selfeval.add_class(app.db, d["id"], r["eval_id"], name)   # 처음 올릴 때 적은 반 이름(0.6.170 반 칩)
    app.db.log(f"평가 작업대: 평가 올림({len(r['codes'])}자리)")
    return {**r, "cloud_eval": _cloud_row(app, r["eval_id"]), "seats": _seats(app, r["eval_id"])}
