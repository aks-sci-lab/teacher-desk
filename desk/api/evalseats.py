"""서버 API: 수행평가 ③ 열기·④ 응시 자리표 (0.6.158, D4) — 명렬 → 인증코드 짝, 자리표, 시간 연장·제출 다시 열기·질문 더 주기, 답 모아 보기.

동작은 desk/evalseats.py. 화면은 web/js/views/evalwb-seats.js. 학생 이름은 이 PC 에만(클라우드에는 인증코드만).
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalbook, evalcloud, evalroster, evalseats, evalselfseat, evalwb, selfeval, studentai


def _run(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except evalcloud.EvalCloudError as e:
        raise ApiError(502 if e.kind == "offline" else 400, str(e))


def _seats(app):
    return evalseats.Seats(app.db, app.evalcloud, getattr(app, "studentai", None))


def _eval_of(app, did):
    need(did.isdigit(), "평가 번호가 맞지 않아요")
    try:
        d = evalwb.get_draft(app.db, int(did))
    except evalwb.WbError as e:
        raise ApiError(400, str(e))
    need(d.get("eval_id"), "아직 올리지 않은 평가예요. ③에서 먼저 [평가 올리기]를 눌러 주세요.")
    return d


@api("GET", r"/api/evalwb/(\d+)/seatmap")
def evalseats_map(app, q, body, did):
    """자리표: 학생(번호 이름)·인증코드·상태·진행·질문 수·확인할 것, AI 대기 줄. 열려 있으면 20초에 한 번 클라우드 자리 목록을 읽음."""
    d = _eval_of(app, did)
    m = _run(_seats(app).seat_map, d["eval_id"], refresh=q.get("refresh") != "0")
    if evalselfseat.is_common(d):   # 공통 QR 설문: 명렬 학생마다 들어왔는지도 같이(위쪽 명렬 칸이 옛 숫자로 남지 않게, 점검 72·73)
        name = (app.db.one("SELECT name FROM eval_class WHERE eval_id = ?", (d["eval_id"],)) or {"name": ""})["name"]
        m["class_roster"] = evalselfseat.class_board(app.db, app.config, d["eval_id"], name) if name else []
    return m


@api("POST", r"/api/evalwb/(\d+)/roster")
def evalseats_roster(app, q, body, did):
    """명렬 넣기: {text} 붙여 넣은 글 또는 {rows:[{no,name}]} 또는 {class:true} 우리 반 명단. {clear:true} 면 짝을 지움.
    이미 들어온 학생의 답이 누구 것인지 알 수 없으면 {ask, rows} 만 돌려주고 바꾸지 않음 → 같은 요청에 picks({코드: 줄 번째|null})를 더해 다시."""
    d = _eval_of(app, did)
    s = _seats(app)
    if body.get("clear"):
        _run(s.clear_roster, d["eval_id"])
        app.db.log("평가 자리표: 명렬 지움")
        return _run(s.seat_map, d["eval_id"], refresh=False)
    if body.get("desk"):   # 데스크 명렬에서 이 반(2026-12-16 선생님 "명렬이 있는데 왜 명렬은 참고 안해?")
        cls = next((c for c in selfeval.classes(app.db, d["id"], d["eval_id"]) if c["current"]), {})
        rows = evalroster.for_eval(app.db, app.config, d["eval_id"], cls.get("name", ""))
        need(rows, f"데스크 명렬에 {cls.get('name') or '이 반'} 학생이 없어요. 채점 앱에서 학년 명렬을 올리거나 붙여 넣어 주세요.")
    elif body.get("class"):
        rows = [{"no": r["number"], "name": r["name"]} for r in app.db.students()]
        need(rows, "우리 반 명단이 비어 있어요. ⚙ 설정 → 학생 명단에서 먼저 넣어 주세요.")
    elif isinstance(body.get("rows"), list):
        rows = body["rows"]
    else:
        text = body.get("text")
        need(isinstance(text, str) and len(text) <= 20_000, "명렬 글이 너무 길거나 비었어요")
        rows = evalseats.parse_roster(text)
    picks = body.get("picks") or {}
    need(isinstance(picks, dict) and all(v is None or type(v) is int for v in picks.values())
         and len({v for v in picks.values() if v is not None}) == sum(v is not None for v in picks.values()), "같은 학생을 두 번 골랐어요. 다시 골라 주세요.")
    title, sheet = d["title"], evalwb.student_sheet(d["sheet"], d["title"])

    def publish(more):
        app.evalcloud.publish(title, sheet, count=more, eval_id=d["eval_id"])

    r = _run(s.set_roster, d["eval_id"], rows, publish, picks)
    if r.get("ask"):
        return r
    app.db.log(f"평가 자리표: 명렬 {len(rows)}명 짝 지음")   # 이름은 기록에 남기지 않음
    return r


@api("POST", r"/api/evalwb/(\d+)/seat")
def evalseats_seat(app, q, body, did):
    """한 학생: action = release(기기 바꾸기) · reopen(제출 다시 열기) · more(질문 더 주기, k)."""
    d = _eval_of(app, did)
    s, act, code = _seats(app), body.get("action"), body.get("code")
    need(isinstance(code, str) and code, "학생(인증코드)을 골라 주세요")
    if act == "release":
        _run(app.evalcloud.release_seat, d["eval_id"], code)
    elif act == "reopen":
        _run(s.reopen, d["eval_id"], code)
    elif act == "more":
        _run(s.give_questions, d["eval_id"], code, body.get("k") or 2)
    else:
        raise ApiError(400, "알 수 없는 요청이에요")
    app.db.log(f"평가 자리표: {({'release': '기기 바꾸기', 'reopen': '제출 다시 열기', 'more': '질문 더 주기'})[act]}")
    return _run(s.seat_map, d["eval_id"], refresh=False)


@api("GET", r"/api/evalwb/(\d+)/seatlog")
def evalseats_log(app, q, body, did):
    """한 학생(code)의 AI 질문·답과 받아 온 답 (12-10 정-사, 이 PC 안에서만 보임)."""
    d = _eval_of(app, did)
    code = q.get("code") or ""
    need(code, "학생(인증코드)을 골라 주세요")
    return _run(_seats(app).seat_log, d["eval_id"], code)


@api("GET", r"/api/evalwb/(\d+)/seatfig")
def evalseats_fig(app, q, body, did):
    """한 학생(code)이 낸 사진·그림 하나(key = seatlog 의 figs). 이 PC 안에서만 보이고 저장해 두지 않음."""
    from .. import evaltake
    d = _eval_of(app, did)
    try:
        raw, mime = evaltake.image(app.db, d["id"], d["eval_id"], q.get("code") or "", q.get("key") or "")
    except evaltake.TakeError as e:
        raise ApiError(e.status, str(e)) from e
    return (200, raw, mime, {"Cache-Control": "no-store"})


@api("POST", r"/api/evalwb/(\d+)/class")
def evalseats_class(app, q, body, did):
    """반 전체: action = extend(분 minutes 늘림) · close(마감) · more(모두에게 질문 k 번 더) · pull(답 받아 오기)."""
    d = _eval_of(app, did)
    s, act = _seats(app), body.get("action")
    if act == "extend":
        _run(s.extend, d["eval_id"], body.get("minutes"))
    elif act == "close":
        _run(app.evalcloud.set_status, d["eval_id"], "closed")
    elif act == "more":
        r = _run(s.give_questions, d["eval_id"], None, body.get("k") or 2)
        # 만드는 중 평가에도 같은 횟수를 적어 둠 — 나중에 [⟳ 고친 문항 다시 올리기] 해도 줄어들지 않게
        sheet = d["sheet"]
        sheet["ai"] = {**studentai.settings(sheet), "n": r["n"]}
        evalwb.save_draft(app.db, d["id"], None, sheet, None)
    elif act == "pull":
        r = _run(app.evalcloud.pull, d["eval_id"])
        app.db.log("평가 자리표: 답 받아 옴")
        return {**_run(s.seat_map, d["eval_id"], refresh=False), "pulled": r}
    else:
        raise ApiError(400, "알 수 없는 요청이에요")
    app.db.log(f"평가 자리표: {({'extend': '시간 연장', 'close': '마감', 'more': '모두에게 질문 더 주기'})[act]}")
    return _run(s.seat_map, d["eval_id"], refresh=False)


@api("GET", r"/api/evalwb/(\d+)/answers")
def evalseats_answers(app, q, body, did):
    """답 모아 보기(엑셀로 받기용 표). 받아 온 답만 — 먼저 [⬇ 답 받아 오기]."""
    d = _eval_of(app, did)
    return _run(_seats(app).answers_table, d["eval_id"])


@api("GET", r"/api/evalwb/(\d+)/answers-all")
def evalseats_answers_all(app, q, body, did):
    """모든 반 답을 엑셀 하나로('전체' 시트 + 반마다 시트). 열렸거나 닫힌 반은 먼저 답을 받아 옴. 머리 X-Classes·X-Students·X-Pull-Failed(반 수)."""
    d = _eval_of(app, did)
    try:
        data, info = evalbook.build(app.db, app.evalcloud, _seats(app), d["id"], d["eval_id"])
    except ValueError as e:
        raise ApiError(400, str(e))
    app.db.log(f"평가: 모든 반 답 엑셀로 받음 ({info['classes']}반)")
    return (200, data, evalbook.XLSX_TYPE, {"Cache-Control": "no-store", "X-Classes": str(info["classes"]),
                                           "X-Students": str(info["students"]), "X-Pull-Failed": str(len(info["pull_failed"]))})
