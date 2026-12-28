"""서버 API: 시간표 불러오기·주간·학급·같이 비는 시간·교체.

desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)와 기능 모듈
from .. import ttgroups, ttswaps

# ---- 내 시간표·수업 교체 ----
def _tt(app):
    tt = app.db.get_meta("timetable")
    need(tt, "시간표를 먼저 불러오세요 (시간표 → 시간표 엑셀 불러오기)", 404)
    return tt


def _tid(tt, value):
    need(isinstance(value, int) or (isinstance(value, str) and value.isdigit()), "선생님을 고르세요")
    tid = int(value)
    need(0 <= tid < len(tt["teachers"]), "없는 선생님입니다", 404)
    return tid


@api("POST", "/api/timetable")
def timetable_import(app, q, body):
    """학교 시간표 엑셀(base64) 읽어 저장. 적어 둔 교체는 지우지 않고 새 시간표로 옮김(ttswaps.py).
    답의 swap_check: 앞으로의 교체 가운데 그대로 옮긴 수(kept)와 안 맞는 것(off, 까닭과 함께)."""
    name = text_field(body.get("filename"), "파일 이름", 200, True)
    try:
        data = base64.b64decode(body.get("data") or "", validate=True)
    except (binascii.Error, ValueError):
        raise ApiError(400, "파일을 읽을 수 없습니다")
    need(data, "빈 파일입니다")
    words = body.get("lock_words")
    if words is not None:
        need(isinstance(words, list) and all(isinstance(w, str) for w in words) and len(words) <= 30, "잠글 과목 이름이 잘못되었습니다")
        words = [w.strip()[:20] for w in words if w.strip()]
    try:
        tt, sheets = timetable.parse_file(data, text_field(body.get("sheet"), "시트", 100) or None, words)
    except timetable.TimetableError as e:
        raise ApiError(400, str(e))
    tt.update(file=name, sheets=sheets, at=now_str(), lock_words=words if words is not None else timetable.LOCK_WORDS)
    check = ttswaps.replace(app.db, app.config, tt)
    lessons = sum(len(t["lessons"]) for t in tt["teachers"])
    locked = sum(1 for t in tt["teachers"] for l in t["lessons"].values() if l["locked"])
    app.db.log(f"시간표 불러옴: 교사 {len(tt['teachers'])}명, 수업 {lessons}개 (잠금 {locked}개)"
               + (f", 교체 {check['kept']}건 그대로·{len(check['off'])}건 안 맞음" if check["kept"] or check["off"] else ""))
    return {**timetable_get(app, q, {}), "swap_check": check}


def teacher_brief(t):
    """시간표 화면의 선생님 찾기용: 이름·부서·수업 수·가르치는 과목·맡은 반 (0.5.60)."""
    lessons = t["lessons"].values()
    return {"id": t["id"], "name": t["name"], "dept": t["dept"], "count": len(t["lessons"]),
            "subjects": sorted({l["subj"] for l in lessons if l.get("subj")})[:8],
            "classes": sorted({l["cls"] for l in lessons if l.get("cls")})[:20]}


@api("GET", "/api/timetable")
def timetable_get(app, q, body):
    tt = app.db.get_meta("timetable")
    if not tt:
        return {"loaded": False}
    swaps = app.db.get_meta("timetable_swaps") or []
    idle = timetable.idle_swaps(tt, swaps)
    return {
        "loaded": True, "file": tt.get("file"), "sheet": tt.get("sheet"), "sheets": tt.get("sheets") or [], "at": tt.get("at"),
        "days": tt["days"], "slots": tt["slots"], "lock_words": tt.get("lock_words") or [],
        "teachers": [teacher_brief(t) for t in tt["teachers"]],
        "classes": timetable.class_list(tt), "default_class": _default_class(app, tt),
        "me": app.db.get_meta("timetable_me"),
        "swaps": [{**sw, "idle": True} if sw.get("id") in idle else sw for sw in swaps],
        "periods": app.db.get_meta("timetable_periods"), "default_periods": bell.DEFAULT_PERIODS,
        "bell": app.db.get_meta("timetable_bell") or {"enabled": False, "lead": 5},
        "lessons": sum(len(t["lessons"]) for t in tt["teachers"]),
        "locked": sum(1 for t in tt["teachers"] for l in t["lessons"].values() if l["locked"]),
    }


@api("DELETE", "/api/timetable")
def timetable_delete(app, q, body):
    for sw in app.db.get_meta("timetable_swaps") or []:
        for eid in sw.get("event_ids") or []:
            app.db.execute("DELETE FROM events WHERE id = ? AND text LIKE '시간표 교체:%'", (eid,))   # 지운 번호를 이어받은 다른 일정은 그대로
    for k in ("timetable", "timetable_swaps", "timetable_me"):
        app.db.set_meta(k, None)
    return {"ok": True}


@api("PUT", "/api/timetable/periods")
def timetable_periods(app, q, body):
    """교시별 시작·끝 시각과 수업 시작 알림 (텔레그램)."""
    tt = _tt(app)
    periods = body.get("periods")
    need(isinstance(periods, dict) and len(periods) <= 12, "교시 시간이 잘못되었습니다")
    clean = {}
    for p, t in periods.items():
        need(str(p).isdigit() and 1 <= int(p) <= 12 and isinstance(t, dict), "교시 시간이 잘못되었습니다")
        start, end = check_time(t.get("start"), f"{p}교시 시작"), check_time(t.get("end"), f"{p}교시 끝")
        if not start:
            continue
        need(not end or start < end, f"{p}교시 끝 시각이 시작보다 빠릅니다")
        clean[str(int(p))] = {"start": start, "end": end}
    b = body.get("bell") or {}
    need(isinstance(b, dict) and isinstance(b.get("enabled", False), bool) and b.get("lead", 0) in bell.LEADS,
         "수업 알림 설정이 잘못되었습니다")
    need(not b.get("enabled") or clean, "수업 알림을 켜려면 교시 시간을 넣으세요")
    app.db.set_meta("timetable_periods", clean or None)
    app.db.set_meta("timetable_bell", {"enabled": bool(b.get("enabled")), "lead": b.get("lead", 0)})
    app.db.log(f"교시 시간 {len(clean)}개 저장, 수업 알림 {'켬' if b.get('enabled') else '끔'}")
    return timetable_get(app, q, {})


@api("PUT", "/api/timetable/me")
def timetable_me(app, q, body):
    tt = _tt(app)
    app.db.set_meta("timetable_me", _tid(tt, body.get("teacher")))
    return {"ok": True}


@api("GET", "/api/timetable/week")
def timetable_week(app, q, body):
    """한 선생님의 그 주 시간표 (교체 반영) + 날마다 학사일정·막힌 까닭."""
    tt = _tt(app)
    tid = _tid(tt, q.get("teacher", ""))
    mon = timetable.monday(date.fromisoformat(check_date(q.get("date") or date.today().isoformat())))
    swaps = app.db.get_meta("timetable_swaps") or []
    cur = timetable.week_state(tt, mon, swaps)[tid]
    evs = queries.school_day_events(app.db, mon, mon + timedelta(days=6))
    today = date.today()
    days = []
    for i, name in enumerate(tt["days"]):
        d = mon + timedelta(days=i)
        days.append({"date": d.isoformat(), "name": name, "events": evs.get(d.isoformat(), []),
                     "block": timetable.block_reason(evs, d, None, today) if d >= today else None, "past": d < today})
    grid = {}
    for k, l in cur.items():
        d = mon + timedelta(days=int(k.split("-")[0]))
        grid[k] = {**l, "block": timetable.block_reason(evs, d, timetable.grade_of(l["cls"]), today)}
    return {"monday": mon.isoformat(), "days": days, "grid": grid, "teacher": tid}


def _default_class(app, tt):
    return timetable.find_class(tt, f"{app.config['grade']}-{app.config['class_no']}")


def _timetable_view_week(app, tt, q, grade=None):
    mon = timetable.monday(date.fromisoformat(check_date(q.get("week") or date.today().isoformat())))
    evs = queries.school_day_events(app.db, mon, mon + timedelta(days=4))
    days = []
    for i in range(5):
        d = mon + timedelta(days=i)
        note = (timetable.day_note(evs, d, grade) if grade is not None
                else timetable._school_note(tt, evs, d))
        days.append({"date": d.isoformat(), "name": timetable.DAYNAMES[i],
                     "events": evs.get(d.isoformat(), []), "note": note, "past": d < date.today()})
    return mon, evs, {"monday": mon.isoformat(), "days": days,
                      "slots": [s for s in tt["slots"] if 0 <= s["d"] < 5],
                      "periods": app.db.get_meta("timetable_periods"), "default_periods": bell.DEFAULT_PERIODS}


@api("GET", "/api/timetable/class-day")
def timetable_class_day(app, q, body):
    """그날 우리 반 수업 (교체 반영) — 증 쓰기의 '빠지는 수업', 출석부 지각·조퇴·결과 교시 고르기 (12-28 업무 잇기 가9).
    시간표가 없거나 우리 반이 시간표에 없거나 수업 없는 날이면 lessons 가 빈 목록(화면은 전처럼 손으로)."""
    d = date.fromisoformat(check_date(q.get("date")))
    tt = app.db.get_meta("timetable")
    cls = _default_class(app, tt) if tt else None
    note = timetable.day_note(queries.school_day_events(app.db, d, d), d, timetable.grade_of(cls)) if cls else None
    if not cls or (note and note["level"] == "off"):
        return {"cls": cls, "lessons": []}
    times = app.db.get_meta("timetable_periods") or bell.DEFAULT_PERIODS
    subjects = {}   # 교시 → 과목들 (함께 가르치거나 나뉘어 듣는 교시는 한 줄로)
    for l in timetable.class_lessons_on(tt, cls, d, app.db.get_meta("timetable_swaps") or []):
        got = subjects.setdefault(l["period"], [])
        if l["subj"] and l["subj"] not in got:
            got.append(l["subj"])
    return {"cls": cls, "lessons": [{"p": p, "subj": "·".join(s[:2]) + (" 등" if len(s) > 2 else ""), "start": (times.get(str(p)) or {}).get("start"),
                                     "end": (times.get(str(p)) or {}).get("end")} for p, s in sorted(subjects.items())]}


@api("GET", "/api/timetable/class")
def timetable_class(app, q, body):
    tt = _tt(app)
    classes = timetable.class_list(tt)
    default = _default_class(app, tt)
    cls = timetable.find_class(tt, q["cls"]) if q.get("cls") else default or next(iter(classes), None)
    need(cls is not None, "시간표에 없는 학급입니다", 404)
    mon, _, result = _timetable_view_week(app, tt, q, timetable.grade_of(cls))
    return {**result, "cls": cls, "classes": classes, "default_class": default,
            "week": timetable.class_week(tt, cls, mon, app.db.get_meta("timetable_swaps") or [])}


@api("GET", "/api/timetable/free")
def timetable_free(app, q, body):
    tt = _tt(app)
    raw = (q.get("tids") or "").strip()
    values = [value.strip() for value in raw.split(",")] if raw else []
    need(all(value.isascii() and value.isdigit() and len(value) <= 10 for value in values),
         "선생님 번호가 잘못되었습니다")
    tids = list(dict.fromkeys(int(value) for value in values))
    known = {t["id"] for t in tt["teachers"]}
    need(all(tid in known for tid in tids), "시간표에 없는 선생님입니다")
    mon, evs, result = _timetable_view_week(app, tt, q)
    slots = timetable.common_free(tt, tids, mon, app.db.get_meta("timetable_swaps") or [], evs)
    return {**result, "tids": tids,
            "teachers": [teacher_brief(t) for t in tt["teachers"] if t["id"] in tids],
            "slots": slots,
            "ranked": [{k: r[k] for k in ("date", "day", "period", "free", "busy", "busy_lessons", "free_n", "total", "note")}
                       for r in timetable.rank_free(slots)]}


# 12-09 결정 마: 같이 비는 시간 '모임' 저장 (이 PC 에만, 텔레그램 '빈 시간 모임이름' 도 같음)
@api("GET", "/api/timetable/groups")
def timetable_groups(app, q, body):
    return ttgroups.listing(app.db, _tt(app))


@api("POST", "/api/timetable/groups")
def timetable_group_save(app, q, body):
    need(isinstance(body.get("tids"), list) and all(isinstance(t, int) for t in body["tids"]), "선생님 번호가 잘못되었습니다")
    try:
        return ttgroups.save(app.db, _tt(app), body.get("name"), body["tids"])
    except ttgroups.GroupError as e:
        need(False, str(e))


@api("POST", "/api/timetable/groups/delete")
def timetable_group_delete(app, q, body):
    try:
        return ttgroups.delete(app.db, _tt(app), str(body.get("name") or ""))
    except ttgroups.GroupError as e:
        need(False, str(e), 404)


@api("GET", "/api/timetable/candidates")
def timetable_candidates(app, q, body):
    tt = _tt(app)
    tid = _tid(tt, q.get("teacher", ""))
    key = q.get("key") or ""
    need(any(s["key"] == key for s in tt["slots"]), "교시가 잘못되었습니다")
    when = date.fromisoformat(check_date(q.get("date")))
    need(when.weekday() == int(key.split("-")[0]), "고른 날짜의 요일이 그 수업의 요일과 다릅니다")
    mon = timetable.monday(when)
    evs = queries.school_day_events(app.db, mon, mon + timedelta(days=6))
    try:
        cands = timetable.find_candidates(tt, tid, key, when, app.db.get_meta("timetable_swaps") or [], evs,
                                          two_step=q.get("two", "1") != "0")
    except timetable.TimetableError as e:
        raise ApiError(400, str(e))
    me = tt["teachers"][tid]["name"]
    for c in cands:
        c["request"] = timetable.request_text(c, me)
    return {"candidates": cands}


@api("POST", "/api/timetable/swaps")
def timetable_swap_add(app, q, body):
    """고른 후보를 교체로 기록: 그 주의 시간표·오늘 내 수업에 반영하고, 내 수업이 옮겨진 날은 달력에 적음."""
    tt = _tt(app)
    moves = body.get("moves")
    need(isinstance(moves, list) and 2 <= len(moves) <= 4, "교체 내용이 잘못되었습니다")
    swaps = app.db.get_meta("timetable_swaps") or []
    keys = {s["key"] for s in tt["slots"]}
    base = ttswaps.bases(tt)
    clean = []
    for m in moves:
        need(isinstance(m, dict) and m.get("from") in keys and m.get("to") in keys, "교체 내용이 잘못되었습니다")
        tid = _tid(tt, m.get("tid"))
        fd, td = check_date(m.get("from_date")), check_date(m.get("to_date"))
        mon = timetable.monday(date.fromisoformat(fd))
        need(timetable.monday(date.fromisoformat(td)) == mon, "교체는 같은 주 안에서만 됩니다")
        cur = timetable.week_state(tt, mon, swaps)[tid]
        need((cur.get(m["from"]) or {}).get("id") == m.get("lesson"), "시간표가 바뀌어 이 교체를 적용할 수 없습니다. 후보를 다시 찾아 주세요")
        l = cur[m["from"]]
        clean.append({"tid": tid, "name": tt["teachers"][tid]["name"], "cls": l["cls"], "subj": l["subj"], "lesson": l["id"], "base": base[l["id"]],
                      "from": m["from"], "to": m["to"], "from_date": fd, "to_date": td,
                      "from_label": timetable.slot_label(tt, m["from"], mon), "to_label": timetable.slot_label(tt, m["to"], mon)})
    me = app.db.get_meta("timetable_me")
    event_ids = []
    for m in clean:
        if m["tid"] != me:
            continue
        text = f"시간표 교체: {m['to_label'][m['to_label'].index(')') + 2:]} {m['cls']} {m['subj']} (원래 {m['from_label']})"
        event_ids.append(app.db.execute(
            "INSERT INTO events(item_id, date, kind, category, text) VALUES(NULL, ?, 'event', '수업·평가', ?)",
            (m["to_date"], text[:160])))
    sw = {"id": secrets.token_hex(4), "at": now_str(), "moves": clean, "event_ids": event_ids}
    app.db.set_meta("timetable_swaps", (swaps + [sw])[-200:])
    app.db.log(f"시간표 교체 기록: {clean[0]['from_label']} → {clean[0]['to_label']} ({len({m['tid'] for m in clean})}명)")
    return sw


@api("DELETE", r"/api/timetable/swaps/([0-9a-f]+)")
def timetable_swap_delete(app, q, body, sid):
    swaps = app.db.get_meta("timetable_swaps") or []
    sw = next((x for x in swaps if x["id"] == sid), None)
    need(sw, "없는 교체 기록입니다", 404)
    for eid in sw.get("event_ids") or []:
        app.db.execute("DELETE FROM events WHERE id = ? AND text LIKE '시간표 교체:%'", (eid,))   # 지운 번호를 이어받은 다른 일정은 그대로
    app.db.set_meta("timetable_swaps", [x for x in swaps if x["id"] != sid])
    return {"ok": True}
