"""서버 API: 일정·학사일정(나이스)·달력 내보내기·구글 캘린더·공휴일.

desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)와 기능 모듈
from .. import eventsay, memodates, undo

# ---- 일정 ----
def event_fields(body, partial=False):
    f = {}
    if "date" in body or not partial:
        f["date"] = check_date(body.get("date"))
    if "end_date" in body:
        f["end_date"] = check_date(body["end_date"], "끝 날짜") if body["end_date"] else None
    if "time" in body:
        f["time"] = check_time(body["time"])
    if "kind" in body or not partial:
        need(body.get("kind", "event") in ("deadline", "event"), "종류가 잘못되었습니다")
        f["kind"] = body.get("kind", "event")
    if "category" in body or not partial:
        cat = body.get("category") or "참고"
        need(cat in CATEGORIES, "분류가 잘못되었습니다")
        f["category"] = cat
    if "text" in body or not partial:
        f["text"] = text_field(body.get("text"), "내용", 300, True)
    if "done" in body:
        f["done"] = 1 if body["done"] else 0
    if partial and "picked" in body:
        # 받은 자료의 일정 후보 하나를 달력에 넣기(True)·도로 후보로(False) — 일정 창 [넣기]·[되돌리기]
        need(isinstance(body["picked"], bool), "넣음 값이 잘못되었습니다")
        f["picked"] = int(body["picked"])
    if f.get("end_date") and f.get("date"):
        need(f["end_date"] >= f["date"], "끝 날짜가 시작보다 빠릅니다")
    return f


def still_same(ev, was):
    """화면이 보고 있던 그 일정이 맞나. was: 화면이 알던 {item_id, date, text}, 안 보냈으면(None) 묻지 않음.
    지운 번호를 새 일정이 이어받을 수 있어(sqlite), 번호만 믿으면 남의 일정을 고치거나 지움 (12-28)."""
    if was is None:
        return bool(ev)
    need(isinstance(was, dict), "일정 확인 값이 잘못되었습니다")
    return bool(ev) and all((ev[k] or None) == (was.get(k) or None) for k in ("item_id", "date", "text") if k in was)


CHANGED = "그 사이 바뀌었거나 지운 일정이라 그대로 두었습니다. 달력에서 확인해 주세요"


@api("GET", "/api/events")
def list_events(app, q, body):
    start = date.fromisoformat(check_date(q.get("from"), "시작 날짜"))
    end = date.fromisoformat(check_date(q.get("to"), "끝 날짜"))
    need((end - start).days <= 400, "기간이 너무 깁니다")
    return queries.events_between(app.db, start, end)


@api("POST", "/api/events")
def create_event(app, q, body):
    f = event_fields(body)
    if body.get("item_id") is not None:
        it = app.db.one("SELECT * FROM items WHERE id = ?", (body["item_id"],))
        need(it, "없는 항목입니다", 404)
        f["item_id"] = body["item_id"]
        if not it["registered"]:
            # 12-09: 규칙이 찾아 둔 같은 일의 후보(손대지 않은 것)는 지움 — 방금 넣은 일정과 후보가 겹쳐 남지 않게
            for eid in memodates.same_job_candidates(app.db, it, f):
                app.db.execute("DELETE FROM events WHERE id = ?", (eid,))
        # 2026-12-25: 자료 전체를 '등록'으로 바꾸지 않음 — 넣은 이 날짜만 달력에 보이고(insert_event 가 picked=1),
        # 같은 자료의 다른 날짜 후보는 그대로 후보 (예전에는 날짜 하나만 넣어도 다른 후보까지 달력에 떴음)
    days, skipped = [date.fromisoformat(f["date"])], 0
    rep = body.get("repeat")
    if rep is not None:   # AI 채팅 '매주 월요일 3시 동아리' (eventsay.py)
        need(isinstance(rep, dict) and rep.get("days") in (1, 7, 14) and not f.get("end_date"), "되풀이 값이 잘못되었습니다")
        until = date.fromisoformat(check_date(rep.get("until"), "되풀이 끝 날짜"))
        need(days[0] <= until <= days[0] + timedelta(days=400), "되풀이 끝 날짜는 첫날부터 1년 안이어야 합니다")
        days, skipped = eventsay.days_of(days[0], rep["days"], until)
        need(len(days) <= eventsay.MOST, f"한 번에 {eventsay.MOST}개까지 넣을 수 있습니다. 끝 날짜를 앞당겨 주세요")
    made, old = [], None
    for d in days:
        one = {**f, "date": d.isoformat()}
        hit = eventsay.same(app.db, one) if body.get("same_ok") is False else None
        if hit:
            old = old or hit
        else:
            made.append(queries.insert_event(app.db, one))
    if not made:
        return {**old, "already": True}   # 이미 달력에 있음: 넣지 않음
    app.gcal.poke()
    return made[0] if rep is None else {**made[0], "ids": [m["id"] for m in made], "dates": [m["date"] for m in made], "last": made[-1]["date"], "skipped": skipped}


@api("PATCH", r"/api/events/(\d+)")
def update_event(app, q, body, eid):
    with app.db.lock:   # 확인한 줄과 고치는 줄이 같게
        return _update_event(app, body, eid)


def _update_event(app, body, eid):
    before = app.db.one("SELECT * FROM events WHERE id = ?", (eid,))
    was = body.get("from")
    if body.get("picked") is True and was is not None and not (still_same(before, was) and not before["picked"]):
        # 후보가 그 사이 없어졌거나 이미 넣은 것: 그 번호를 고치지 않고 새로 넣음 (달력에 같은 일정이 있으면 그것)
        new = {k: v for k, v in body.items() if k not in ("from", "picked") and v is not None}
        return {**create_event(app, {}, {**new, "item_id": was.get("item_id"), "same_ok": False}), "made": True}
    need(before, "없는 일정입니다", 404)
    need(still_same(before, was), CHANGED, 409)
    need(body.get("picked") is not True or len(body) == 1 or not before["picked"], CHANGED, 409)
    f = event_fields(body, partial=True)
    # 날짜 하나만 보내도 저장된 다른 쪽과 견줌: 시작이 끝보다 늦으면 달력에서 사라지고 마감은 옛 끝 날짜로 남았음 (12-24)
    end = f.get("end_date", before["end_date"])
    need(not end or end >= f.get("date", before["date"]), "끝 날짜가 시작보다 빠릅니다")
    note = text_field(body.get("note"), "고친 이유", 200)
    school = schoolcal.is_school_event(app.db, eid)   # 학사일정이면 고친 것을 기록하고 다시 가져와도 유지
    if f:
        app.db.execute(f"UPDATE events SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), eid))
        # 브리핑 '할 일'로 옮긴 일정: 같은 날짜·시각이던 할 일도 따라 바꿈 (할 일에 옛 마감이 남던 것, 12-24)
        for k in ("date", "time"):
            if k in f and f[k] != before[k]:
                app.db.execute(f"UPDATE todos SET {k} = ? WHERE event_id = ? AND done = 0 AND {k} IS ?", (f[k], eid, before[k]))
        if "picked" in f:
            queries.bump_events_rev(app.db)   # 달력에 새로 보이거나 빠짐 → 다른 창도 알게
        app.gcal.poke()
    after = app.db.one("SELECT * FROM events WHERE id = ?", (eid,))
    if school and any(school[k] != after[k] for k in schoolcal.EDIT_FIELDS):
        schoolcal.remember_edit(app.db, school, after, note)
        app.db.log("학사일정 한 줄을 고쳤습니다")
    return after


@api("DELETE", r"/api/events/(\d+)")
def delete_event(app, q, body, eid):
    if q.get("date") or q.get("text"):   # 방금 넣은 것을 되돌릴 때: 그 일정이 맞을 때만
        ev = app.db.one("SELECT date, text FROM events WHERE id = ?", (eid,))
        need(not ev or (ev["date"], ev["text"] or "") == (q.get("date"), q.get("text") or ""), CHANGED, 409)
    school = schoolcal.is_school_event(app.db, eid)
    if school:   # 학사일정을 지우면 기록에 남기고, 다시 가져와도 지운 대로
        schoolcal.remember_edit(app.db, school, None, text_field(q.get("note"), "지운 이유", 200))
        app.db.log("학사일정 한 줄을 지웠습니다")
    with app.db.lock:   # 일정 삭제·텔레그램 취소 목록 정리·변경 번호 올리기를 한 번에 (텔레그램 [방금 등록 취소] 와 엇갈리지 않게)
        row = None if school else app.db.one("SELECT * FROM events WHERE id = ?", (eid,))
        todos = [t["id"] for t in app.db.query("SELECT id FROM todos WHERE event_id = ?", (eid,))]
        token = undo.stash(app.db, "event_del", {"event": dict(row), "todos": todos}) if row else None
        app.db.execute("DELETE FROM events WHERE id = ?", (eid,))
        app.db.execute("UPDATE todos SET event_id = NULL WHERE event_id = ?", (eid,))   # 그 번호를 이어받을 새 일정에 붙지 않게
        queries.forget_added_event(app.db, int(eid))
        queries.bump_events_rev(app.db)
    app.gcal.poke()
    return {"ok": True, "undo": token}


# ---- 학사일정 ----
def school_year_of(body):
    y = body.get("school_year")
    need(isinstance(y, int) and 2000 <= y <= 2100, "학년도가 잘못되었습니다")
    return y


@api("POST", "/api/schoolcal/preview")
def schoolcal_preview(app, q, body):
    """파일(base64) 또는 붙여넣은 글 → 미리보기 일정 (저장하지 않음)."""
    year = school_year_of(body)
    try:
        if body.get("text") is not None:
            return schoolcal.parse(year, text=text_field(body["text"], "내용", 500000, True))
        name = text_field(body.get("filename"), "파일 이름", 200, True)
        try:
            data = base64.b64decode(body.get("data") or "", validate=True)
        except (binascii.Error, ValueError):
            raise ApiError(400, "파일을 읽을 수 없습니다")
        need(data, "빈 파일입니다")
        return schoolcal.parse(year, filename=name, data=data)
    except schoolcal.CalError as e:
        raise ApiError(400, str(e))


@api("GET", "/api/neis/schools")
def neis_schools(app, q, body):
    name = text_field(q.get("q"), "학교 이름", 50, True)
    try:
        return neis.search_schools(name, app.config["neis_key"], app.config["neis_api_base"])
    except neis.NeisError as e:
        raise ApiError(502, str(e))


@api("POST", "/api/schoolcal/neis")
def schoolcal_neis(app, q, body):
    year = school_year_of(body)
    sch = app.config["neis_school"] or {}
    need(sch.get("atpt") and sch.get("code"), "먼저 학교를 찾아 고르세요")
    try:
        return neis.schedule(sch["atpt"], sch["code"], year, app.config["neis_key"], app.config["neis_api_base"])
    except neis.NeisError as e:
        raise ApiError(502, str(e))


@api("POST", "/api/schoolcal/save")
def schoolcal_save(app, q, body):
    year = school_year_of(body)
    evs = body.get("events")
    need(isinstance(evs, list) and 0 < len(evs) <= 2000, "넣을 일정을 고르세요")
    clean = []
    for e in evs:
        need(isinstance(e, dict), "일정 형식이 잘못되었습니다")
        f = event_fields({**e, "kind": "event"})
        f.setdefault("end_date", None)
        f.setdefault("time", None)
        clean.append(f)
    origin = text_field(body.get("origin"), "출처", 120) or "직접 입력"
    res = schoolcal.save(app.db, year, clean, origin, replace=bool(body.get("replace", True)))
    app.db.log(f"{year}학년도 학사일정 {res['count']}건 가져옴" + (" (이전 것 바꿈)" if res["replaced"] else ""))
    return res


@api("GET", "/api/schoolcal/edits")
def schoolcal_edits(app, q, body):
    """학사일정 고친 기록 (최근 것 먼저)."""
    return schoolcal.edit_log(app.db)


@api("GET", "/api/calendar.ics")
def calendar_ics(app, q, body):
    today = date.today()
    evs = queries.events_between(app.db, today - timedelta(days=30), today + timedelta(days=365))
    return (200, to_ics(evs).encode("utf-8"), "text/calendar; charset=utf-8",
            {"Content-Disposition": 'attachment; filename="teacher-desk.ics"', "Cache-Control": "no-store"})


# ---- 선생님 구글 캘린더 (0.5.91) ----
def gcal_state(app):
    cfg, g = app.config, app.gcal
    return {
        "import_on": bool(cfg["gcal_import"]), "ical_set": bool(cfg["gcal_ical_url"]),
        "push_on": bool(cfg["gcal_push"]), "push_set": bool(cfg["gcal_push_url"]), "key_set": bool(cfg["gcal_push_key"]),
        "types": g.types(), "type_labels": gcal.TYPES, "mask": bool(cfg["gcal_mask"]),
        "status": g.status(), "pending": g.pending() if cfg["gcal_push"] else None,
    }


@api("GET", "/api/gcal")
def gcal_get(app, q, body):
    return gcal_state(app)


@api("POST", "/api/gcal")
def gcal_action(app, q, body):
    """script: 새 비밀 키로 스크립트 만들기 · check: 연결 확인 · import: 지금 가져오기 · push: 지금 보내기 ·
    clear_ical / clear_push: 주소 지우기 (올린 기록은 남겨 다시 연결해도 겹치지 않게)."""
    action = body.get("action")
    need(action in ("script", "check", "import", "push", "clear_ical", "clear_push"), "동작이 잘못되었습니다")
    g = app.gcal
    out = {}
    try:
        if action == "script":
            out["script"] = gcal.script_text(g.new_key())
            app.db.log("구글 캘린더: 스크립트용 비밀 키를 새로 만듦")
        elif action == "check":
            res = {}
            if app.config["gcal_ical_url"]:
                try:
                    res["import"] = {"ok": True, **g.import_now()} if app.config["gcal_import"] else {"ok": None}
                except gcal.GcalError as e:
                    res["import"] = {"ok": False, "error": str(e)}
            if app.config["gcal_push_url"] and app.config["gcal_push_key"]:
                try:
                    res["push"] = {"ok": True, **g.ping()}
                except gcal.GcalError as e:
                    res["push"] = {"ok": False, "error": str(e)}
            need(res, "먼저 구글 캘린더 주소를 넣으세요")
            out["check"] = res
        elif action == "import":
            out["result"] = g.import_now()
        elif action == "push":
            out["result"] = g.push_now()
        elif action == "clear_ical":
            app.config.set_value("gcal_ical_url", "")
            app.config.set_value("gcal_import", False)   # 주소를 넣으면 켜지고 지우면 꺼짐 (2026-12-25)
            g.clear_import()
        else:
            app.config.set_value("gcal_push_url", "")
            app.config.set_value("gcal_push", False)
    except gcal.GcalError as e:
        raise ApiError(502, str(e))
    return {**gcal_state(app), **out}


@api("GET", "/api/gcal/events")
def gcal_events(app, q, body):
    start = date.fromisoformat(check_date(q.get("from"), "시작 날짜"))
    end = date.fromisoformat(check_date(q.get("to"), "끝 날짜"))
    need((end - start).days <= 400, "기간이 너무 깁니다")
    return app.gcal.events_between(start, end)


@api("GET", "/api/holidays")
def list_holidays(app, q, body):
    start = date.fromisoformat(check_date(q.get("from"), "시작 날짜"))
    end = date.fromisoformat(check_date(q.get("to"), "끝 날짜"))
    need(end >= start, "끝 날짜가 시작 날짜보다 빠릅니다")
    need((end - start).days <= 400, "조회 기간은 400일 이내여야 합니다")
    return holidays.holidays_between(start, end)
