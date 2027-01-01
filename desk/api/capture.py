"""브라우저 확장 프로그램이 부르는 길(/capture…) — 단축키 화면 보내기·나이스 칸 채우기·에듀파인 품의 넣기.

예전엔 desk/server.py 의 Handler.capture 안 if 줄이었다(새 길마다 server.py 를 고침). 뼈대 줄기 S2a(2026-12-10)부터
`@capture_api(방법, 주소)` 로 등록하고, 연결 키 확인·읽기 전용 막기·확장 출처 확인은 desk/webguard.py(S2b) 한 곳에서 한다.
함수 모양은 @api 와 같다: fn(app, q, body) → JSON 으로 줄 dict. body 는 POST 일 때만.
"""

from ..server import *  # noqa: F401,F403


@capture_api("GET", "/capture/ping")
def capture_ping(app, q, body):
    return {"ok": True, "version": VERSION, "read_only": cloudsync.paused()}


@capture_api("POST", "/capture")
def capture_screen(app, q, body):
    return capture_mod.receive(app, body)


@capture_api("POST", "/capture/structure")
def capture_structure(app, q, body):
    """확장 '자동 기록': 화면 구조(값 없음) → data/structures"""
    try:
        return extlink.save_structure(app, body)
    except ValueError as e:
        raise ApiError(400, str(e))


@capture_api("GET", "/capture/pumui")
def capture_pumui(app, q, body):
    """에듀파인 품의 넣기(E3): 지금 품의 읽기"""
    return pumui_mod.capture_view(app.db)


@capture_api("GET", "/capture/seteuk")
def capture_seteuk(app, q, body):
    """?name=과목&grade=&year=&term= (또는 &subject=과목 번호) → 앱 [세특 쓰기]의 글(desk/seteuk_send.py). 읽기만."""
    from .. import seteuk_send
    try:
        grade, year, term, sid = (int(q.get(k) or 0) for k in ("grade", "year", "term", "subject"))
    except ValueError:
        raise ApiError(400, "과목·학년도·학기가 맞지 않아요")
    need(grade in (1, 2, 3) and 2000 <= year <= 2100 and term in (1, 2), "과목·학년도·학기가 맞지 않아요")
    r = seteuk_send.view(app.db, app.config, q.get("name"), grade, year, term, sid)
    if r["subject"]:
        app.db.log(f"나이스 확장이 세특을 읽어 감: {len(r['rows'])}명")
    return r


@capture_api("GET", "/capture/attend")
def capture_attend(app, q, body):
    """?date=2026-12-28&period=3 → 우리 반 출석부를 그날 그 교시로 바꾼 것(desk/attend_send.py). 읽기만, 사유 글 없음."""
    from .. import attend_send
    day = date.fromisoformat(check_date(q.get("date")))
    p = str(q.get("period") or "")
    need(p.isascii() and p.isdigit() and 1 <= int(p) <= 15, "교시가 맞지 않아요")
    need(all(str(app.config[k]).isdigit() for k in ("grade", "class_no")), "업무 데스크 설정에서 우리 반 학년·반을 먼저 적어 주세요", 409)
    r = attend_send.view(app.db, app.config, day, int(p))
    app.db.log(f"나이스 확장이 출석부를 읽어 감: {day.isoformat()} {int(p)}교시 {len(r['rows'])}명")
    return r


@capture_api("POST", "/capture/pumui/done")
def capture_pumui_done(app, q, body):
    """넣기를 마친 기록(지문)"""
    try:
        return pumui_mod.mark_inserted(app.db, body.get("fp"))
    except ValueError as e:
        raise ApiError(409, str(e))


@capture_api("POST", "/capture/item")
def capture_pumui_item(app, q, body):
    """🧾 품의에 담기(E1b): 확장이 쇼핑몰 상품 페이지에서 읽고 선생님이 확인한 물건 하나 → 지금 품의.
    이미 에듀파인에 넣었거나 결재 올린 품의면 거기 더하지 않고 새 품의를 열어 담음(쪽지 표와 같은 규칙, 담은 물건은 안 버려짐)."""
    need(str(body.get("name") or "").strip(), "품명을 적어 주세요")   # 새 품의를 열기 전에
    try:
        old = pumui_mod.fresh_draft(app.db)
        iid = pumui_mod.add(app.db, {k: body.get(k) for k in ("name", "spec", "qty", "price", "ship", "url") if k in body}, source="확장")
    except ValueError as e:
        raise ApiError(400, str(e))
    st = pumui_mod.state(app.db)
    priced = next((i["price"] for i in st["items"] if i["id"] == iid), 0)
    app.db.log("쇼핑몰에서 물건 1개 담음" if priced else "쇼핑몰에서 담은 물건에 단가가 없음", "info" if priced else "warn")
    # 어느 품의에 담겼는지(EF1: 에듀파인 화면에서 고른 품의) 제목을 같이 — 확장 알림에 보임
    title = f"새 품의(앞 품의는 {pumui_mod.STAGE_NAMES.get(old['stage'], '진행 중')})" if old else st["draft"]["title"]
    return {"ok": True, "id": iid, "count": len(st["items"]), "total": st["sum"]["total"], "title": title}


# ---- 나이스 입력 칸 채우기: 구조 받기 · 채우기 요청 가져가기(기다려 받기) · 결과 받기 ----
@capture_api("POST", "/capture/form")
def capture_form(app, q, body):
    form = app.neis.save_form(body.get("host"), body.get("frame_path"), body.get("title"), body.get("fields"))
    app.db.log(f"나이스 입력 칸 구조를 받았습니다: {form['title']} ({len(form['fields'])}칸)")
    return {"ok": True, "id": form["id"], "fields": len(form["fields"])}


@capture_api("GET", "/capture/fill")
def capture_fill(app, q, body):
    if q.get("peek", "0") == "1":   # 가져가지 않고 대기 중인 요청만 확인
        return {"job": app.neis.peek()}
    try:
        wait = float(q.get("wait", "0"))
    except ValueError:
        wait = 0
    return {"job": app.neis.take(wait)}


@capture_api("POST", "/capture/fill/result")
def capture_fill_result(app, q, body):
    job = app.neis.report(str(body.get("id") or ""), body)
    what = "위치 확인(연습)" if job["result"].get("dry_run") else "채움"
    app.db.log(f"나이스 채우기 결과: {job['title']} · {job['result']['filled']}칸 {what}"
               + (f" · 못 찾음 {len(job['result']['missing'])}칸" if job['result']['missing'] else "")
               + (f" · {job['result']['error']}" if job['result']['error'] else ""))
    return {"ok": True}
