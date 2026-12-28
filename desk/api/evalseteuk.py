"""서버 API: 과목 세특 한 번에 쓰기 (2026-12-16, desk/seteuk.py·desk/seteuk_src.py).

화면은 web/js/views/evalseteuk.js(평가 브리핑 과목 이름 옆 [세특 쓰기]). 학생 이름이 든 글은 이 PC 화면으로만 가고,
AI 에는 이름·학번을 가린 근거만 갑니다. 사용 기록에는 몇 명·몇 자료만 남깁니다.
"""

from ..server import *  # noqa: F401,F403
from .. import evalcloud, evalplan, seteuk, seteuk_import, seteuk_src


def _int(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def _where(src):
    """subject·year·term(없으면 이번 학기)."""
    sid = _int(src.get("subject"))
    need(sid > 0, "과목을 골라 주세요")
    y0, t0 = evalplan.current_term()
    year, term = _int(src.get("year")) or y0, _int(src.get("term")) or t0
    need(2000 <= year <= 2100 and term in (1, 2), "학년도·학기가 맞지 않아요")
    return sid, year, term


def _who(body):
    cls = body.get("cls")
    need(isinstance(cls, str) and 0 < len(cls.strip()) <= 40, "반이 맞지 않아요")
    no = body.get("no")
    need(isinstance(no, int) and 0 < no < 1000, "번호가 맞지 않아요")
    return cls.strip(), no


def _run(fn, *a, **k):
    try:
        return fn(*a, **k)
    except (seteuk.SeteukError, seteuk_src.SrcError, evalplan.PlanError) as e:
        raise ApiError(400, str(e)) from e
    except evalcloud.EvalCloudError as e:
        raise ApiError(502 if e.kind == "offline" else 400, str(e)) from e


def _file(body):
    import base64
    try:
        data = base64.b64decode(str(body.get("data") or ""), validate=True)
    except ValueError:
        raise ApiError(400, "파일 내용을 받지 못했어요.")
    need(data, "빈 파일이에요")
    return data


@api("GET", "/api/seteuk")
def seteuk_board(app, q, body):
    """?subject=&year=&term= → 근거 자료 목록·학생마다 근거 칩과 쓴 글."""
    return _run(seteuk.board, app.db, *_where(q), config=app.config)


@api("PUT", "/api/seteuk/opts")
def seteuk_opts(app, q, body):
    """{subject, year, term, chars?, note?, off?: [자료 열쇠], who?: {글 표: '반|번호' 또는 ''}} — who 는 이름이 다른 글을 넣을 학생(빈 값이면 되돌림)"""
    sid, year, term = _where(body)
    return {"opts": _run(seteuk.save_opts, app.db, sid, year, term, body)}


@api("POST", "/api/seteuk/write")
def seteuk_write(app, q, body):
    """학생 한 명 세특을 AI 로 씀(화면이 학생마다 차례로 부름) → 그 학생 줄."""
    sid, year, term = _where(body)
    cls, no = _who(body)
    r = _run(seteuk.write, app.db, app.config, sid, year, term, cls, no)
    app.db.log(f"세특 한 번에 쓰기: 한 명 씀(근거 {len(r['has'])}개, 이름·학번 없이)")
    return r


@api("PUT", "/api/seteuk/text")
def seteuk_text(app, q, body):
    """{subject, year, term, cls, no, text?, memo?, edited?, basis?} — 고친 글·관찰 메모 저장(되돌리기도)."""
    sid, year, term = _where(body)
    cls, no = _who(body)
    for k in ("text", "memo"):
        need(body.get(k) is None or isinstance(body.get(k), str), "글로 보내 주세요")
    need(body.get("basis") is None or isinstance(body.get("basis"), list), "근거가 맞지 않아요")
    return _run(seteuk.save_text, app.db, sid, year, term, cls, no, body.get("text"), body.get("memo"),
                body.get("edited"), body.get("basis"), app.config)


@api("GET", "/api/seteuk/evidence")
def seteuk_evidence(app, q, body):
    """?subject&year&term&cls&no → AI 에 보낼 근거 글 그대로(이름 가림)."""
    sid, year, term = _where(q)
    cls, no = _who({"cls": q.get("cls"), "no": _int(q.get("no"))})
    return _run(seteuk.preview, app.db, sid, year, term, cls, no, app.config)


@api("GET", "/api/seteuk/selfweb")
def seteuk_selfweb_forms(app, q, body):
    """자기 평가서 웹앱 서식 목록(데스크 '평가 클라우드' 계정)."""
    return {"forms": _run(seteuk_src.self_forms, app.evalcloud)}


@api("POST", "/api/seteuk/src")
def seteuk_src_add(app, q, body):
    """{subject, year, term, kind: selfweb, fid} 또는 {…, kind: file, name, data(base64)} → {id, rows}."""
    sid, year, term = _where(body)
    kind = body.get("kind")
    if kind == "selfweb":
        sid_, n = _run(seteuk_src.add_selfweb, app.db, app.evalcloud, sid, year, term, body.get("fid"))
        app.db.log(f"세특 근거: 자기 평가서 웹앱 불러옴({n}명)")
        return {"id": sid_, "rows": n}
    need(kind == "file", "알 수 없는 자료예요")
    data = _file(body)
    sid_, n = _run(seteuk_src.add_file, app.db, sid, year, term, text_field(body.get("name"), "파일 이름", 200, True), data)
    app.db.log(f"세특 근거: 표 파일 넣음({n}명)")
    return {"id": sid_, "rows": n}


@api("POST", r"/api/seteuk/src/(\d+)/refresh")
def seteuk_src_refresh(app, q, body, src_id):
    sid = _int(body.get("subject"))
    need(sid > 0, "과목을 골라 주세요")
    sid_, n = _run(seteuk_src.refresh, app.db, app.evalcloud, sid, int(src_id))
    return {"id": sid_, "rows": n}


@api("DELETE", r"/api/seteuk/src/(\d+)")
def seteuk_src_delete(app, q, body, src_id):
    sid = _int(q.get("subject"))
    need(sid > 0, "과목을 골라 주세요")
    _run(seteuk_src.delete, app.db, sid, int(src_id))
    return {"ok": True}


# ---- 밖에서 쓴 세특 불러오기(desk/seteuk_import.py): 읽어 보기 → 고른 학생만 넣기 → 되돌리기
@api("POST", "/api/seteuk/import/read")
def seteuk_import_read(app, q, body):
    """{subject, year, term, name, data(base64)} 또는 {…, text} → 학생마다 맞춘 줄(저장 안 함)."""
    sid, year, term = _where(body)
    if body.get("data") is not None:
        kw = {"name": text_field(body.get("name"), "파일 이름", 200, True), "data": _file(body)}
    else:
        need(isinstance(body.get("text"), str) and body["text"].strip(), "글을 붙여 넣어 주세요")
        kw = {"text": body["text"]}
    return _run(seteuk_import.preview, app.db, app.config, sid, year, term, **kw)


def _rows(body):
    rows = body.get("rows")
    need(isinstance(rows, list) and rows and all(isinstance(r, dict) for r in rows), "넣을 학생을 골라 주세요")
    return rows


@api("POST", "/api/seteuk/import")
def seteuk_import_save(app, q, body):
    """{subject, year, term, rows: [{cls, no, text, old}]} → {saved, skipped, undo}."""
    r = _run(seteuk_import.save, app.db, *_where(body), _rows(body))
    app.db.log(f"세특 불러오기: {r['saved']}명 넣음")
    return r


@api("POST", "/api/seteuk/import/undo")
def seteuk_import_undo(app, q, body):
    """{subject, year, term, rows: 넣기가 돌려준 undo} → {restored, kept}."""
    r = _run(seteuk_import.undo, app.db, *_where(body), _rows(body))
    app.db.log(f"세특 불러오기 되돌림: {r['restored']}명")
    return r
