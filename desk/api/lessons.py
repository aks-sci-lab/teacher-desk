"""서버 API: 수업 진도표 (R1, desk/lessons.py).

- GET  /api/lessons                      : 과목마다 반·차시·자료·반별 진도 (내 시간표·이번 학기 평가계획서 과목은 저절로 생김, off = 지운 과목)
- GET  /api/lessons/slots                : 시간표 칸에 띄울 '다음 차시' {'과목|반': …}
- GET  /api/lessons/log/week?day=        : 그 주 수업 기록과 반마다 지난 수업 (desk/lessonlog.py)
- GET/PUT /api/lessons/log               : 수업 하나 {day, p, subj, cls} 의 기록 보기 / 적기 {text} → {before}
- POST /api/lessons/courses              : 과목 더하기 {subj, classes, title} 또는 지운 계획서 과목 되살리기 {subject: 평가 과목 번호}
- PUT  /api/lessons/courses/<id>         : 이름·반 바꾸기 {title?, classes?} → {gone, back} 뺀 반·돌아온 반의 진도 체크 수
- DELETE /api/lessons/courses/<id>
- POST /api/lessons/paste                : 붙여 넣은 글을 어떻게 읽었나(넣지 않음) {text, cols?} (desk/lessonpaste.py)
- POST /api/lessons/courses/<id>/steps   : 차시 붙여 넣기 {text, cols?, after?} 또는 한 줄 {unit, title, after?}
- POST /api/lessons/courses/<id>/unpaste : 방금 넣은 차시 한꺼번에 빼기 {ids}
- PUT  /api/lessons/steps/<id>           : {unit?, title?} 또는 이어진 단원 통째로 {unit, run: true | 차시 번호들} → {ids}
- PUT  /api/lessons/steps/<id>/card      : 수업 카드 글 {goal?, flow?} (desk/lessoncard.py)
- DELETE /api/lessons/steps/<id>         : 지운 내용(되살리기용)을 돌려줌
- POST /api/lessons/steps/restore        : {saved}
- POST /api/lessons/steps/<id>/move      : 끌어 놓기 {before, evals?}
- PUT  /api/lessons/courses/<id>/plan    : 평가계획서 잇기 {plan: 번호|null} (desk/lessonevals.py)
- PUT  /api/lessons/courses/<id>/evals/<영역> : 평가 줄 자리 {before, ahead} 또는 빼기·다시 넣기 {hidden}
- POST /api/lessons/steps/<id>/links     : 자료 붙이기 {url, title?} 또는 업무 폴더 파일 {path, title?}(R5)
- PUT/DELETE /api/lessons/links/<id>
- POST /api/lessons/mark                 : 진도 체크 {course, cls, step, mode: done|upto|toggle} → 되돌리기용 이전 기록
- POST /api/lessons/undo                 : {course, cls, done}
- GET  /api/lessons/board                : R3 전자칠판 링크·연결 상태
- POST /api/lessons/board/start|stop|sync : 링크 만들기(새로)·끄기·지금 맞추기
- POST /api/lessons/board/pair            : 칠판에서 칠 6자리 연결 번호(10분) 새로
- POST /api/lessons/courses/<id>/picked  : R2 드라이브 고르기 창이 보낸 파일 {files: [{title, url}], step?}
- POST /api/lessons/inbox/<id>/place     : 고른 자료를 차시로 {step}
- DELETE /api/lessons/inbox/<id>
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import lessons, lessonboard, lessonpaste, lessondrive, lessoncard, lessonevals, lessonlog, lessonsubj, lessonyear, evalcloud, slidestore


def _int(v, name):
    need(isinstance(v, int) and not isinstance(v, bool), f"{name}이(가) 잘못되었습니다")
    return v


def _run(fn, *a, **k):
    try:
        return fn(*a, **k)
    except lessons.LessonError as e:
        raise ApiError(400, str(e))


def _week(app):
    """이번 주 내 수업 칸에 끝나는 시각(end)과 쉬는 날(off)을 붙임 — 수업 카드의 '다음 수업 때'."""
    mon = timetable.monday(date.today())
    days = [queries.my_lessons(app.db, app.config, mon + timedelta(days=i)) or [] for i in range(7)]
    for i, ls in enumerate(days):
        queries.lesson_notes(app.db, mon + timedelta(days=i), ls)
    info = {(i, l["p"]): l for i, ls in enumerate(days) for l in ls}
    out = lessonboard.week_slots(app.db)
    for s in out:
        l = info.get((s["d"], s["p"])) or {}
        s.update(end=l.get("end"), off=(l.get("note") or {}).get("level") == "off")
    return out


@api("GET", "/api/lessons")
def lessons_all(app, q, body):
    courses = _run(lessons.all_courses, app.db)
    slides = slidestore.counts(app.db)
    for c in courses:
        c["inbox"] = lessondrive.inbox(app.db, c["id"])
        cards = lessoncard.cards(app.db, c["id"])
        for s in c["steps"]:
            s.update(cards.get(s["id"], lessoncard.EMPTY))
            s["slides"] = slides.get(s["id"], 0)   # 차시 슬라이드 장 수
    plans = lessonevals.attach(app.db, courses)
    need_tt = "file" if not app.db.get_meta("timetable") else "me" if app.db.get_meta("timetable_me") is None else ""
    return {"courses": courses, "rolled": lessonyear.take_notice(app.db) if q.get("screen") else None, "need": need_tt, "plans": plans, "off": lessonsubj.off(app.db), "week": _week(app), "drive": lessondrive.ready(app.config)}


@api("GET", "/api/lessons/slots")
def lessons_slots(app, q, body):
    courses = _run(lessons.all_courses, app.db)
    slots = lessonevals.attach_slots(app.db, lessons.slot_map(app.db, courses), courses)
    decks = slidestore.counts(app.db)
    for s in slots.values():
        s["slides"] = decks.get(s["step"], 0)   # 다음 차시 슬라이드 장 수 (브리핑 수업 작은 창 [발표])
    logged = lessonlog.today_periods(app.db)
    for k, s in slots.items():
        s["logged"] = logged.get(k, [])
    return {"slots": slots}


@api("GET", "/api/lessons/log/week")
def lessons_log_week(app, q, body):
    return _run(lessonlog.week, app.db, q.get("day") or "")


@api("GET", "/api/lessons/log")
def lessons_log_get(app, q, body):
    p = q.get("p") or ""
    return _run(lessonlog.look, app.db, q.get("day") or "", int(p) if p.isdigit() else None, q.get("subj") or "", q.get("cls") or "")


@api("PUT", "/api/lessons/log")
def lessons_log_put(app, q, body):
    return {"before": _run(lessonlog.put, app.db, body.get("day"), body.get("p"), body.get("subj"), body.get("cls"), body.get("text"))}


@api("POST", "/api/lessons/courses")
def lessons_course_add(app, q, body):
    lessons.ensure_schema(app.db)
    if body.get("subject") is not None:
        return {"id": _run(lessonsubj.back, app.db, _int(body["subject"], "과목"))}
    cid = _run(lessons.add_course, app.db, body.get("subj") if isinstance(body.get("subj"), str) else "",
               body.get("classes") or [], body.get("title") if isinstance(body.get("title"), str) else "")
    app.db.log("진도표 과목 하나 더함")
    return {"id": cid}


@api("PUT", r"/api/lessons/courses/(\d+)")
def lessons_course_put(app, q, body, cid):
    lessons.ensure_schema(app.db)
    return {"ok": True, **_run(lessons.update_course, app.db, int(cid), title=body.get("title"), classes=body.get("classes"))}


@api("DELETE", r"/api/lessons/courses/(\d+)")
def lessons_course_del(app, q, body, cid):
    lessons.ensure_schema(app.db)
    _run(lessons.delete_course, app.db, int(cid))
    app.db.log("진도표 과목 하나 지움")
    return {"ok": True}


@api("POST", "/api/lessons/paste")
def lessons_paste(app, q, body):
    r = _run(lessonpaste.read, body.get("text"), body.get("cols"))
    return {**r, "rows": [{"unit": u, "title": t} for u, t in r["rows"]]}


@api("POST", r"/api/lessons/courses/(\d+)/unpaste")
def lessons_unpaste(app, q, body, cid):
    lessons.ensure_schema(app.db)
    ids = body.get("ids")
    need(isinstance(ids, list) and all(isinstance(i, int) and not isinstance(i, bool) for i in ids), "뺄 차시가 잘못되었습니다")
    return {"removed": _run(lessons.delete_steps, app.db, int(cid), ids)}


@api("POST", r"/api/lessons/courses/(\d+)/steps")
def lessons_steps_add(app, q, body, cid):
    lessons.ensure_schema(app.db)
    after = body.get("after")
    need(after is None or (isinstance(after, int) and not isinstance(after, bool)), "넣을 자리가 잘못되었습니다")
    if isinstance(body.get("text"), str):
        rows = _run(lessonpaste.parse_lines, body["text"], body.get("cols"))
        need(rows, "차시로 읽을 줄이 없어요. 한 줄에 차시 하나씩 붙여 넣어 주세요")
    else:
        unit, title = body.get("unit") or "", body.get("title") or ""
        need(isinstance(unit, str) and isinstance(title, str), "차시가 잘못되었습니다")
        rows = [(unit, title)]
    ids = _run(lessons.add_steps, app.db, int(cid), rows, after=after)
    if after is None:
        lessonevals.pin_end(app.db, int(cid), ids[0])
    return {"ids": ids}


@api("PUT", r"/api/lessons/steps/(\d+)")
def lessons_step_put(app, q, body, sid):
    lessons.ensure_schema(app.db)
    run = body.get("run")
    if run:
        return {"ids": _run(lessons.rename_unit, app.db, int(sid), body.get("unit"), None if run is True else run)}
    _run(lessons.update_step, app.db, int(sid), unit=body.get("unit"), title=body.get("title"))
    return {"ok": True}


@api("PUT", r"/api/lessons/steps/(\d+)/card")
def lessons_card_put(app, q, body, sid):
    lessons.ensure_schema(app.db)
    return _run(lessoncard.save, app.db, int(sid), body)


@api("DELETE", r"/api/lessons/steps/(\d+)")
def lessons_step_del(app, q, body, sid):
    lessons.ensure_schema(app.db)
    return {"saved": _run(lessons.delete_step, app.db, int(sid))}


@api("POST", "/api/lessons/steps/restore")
def lessons_step_restore(app, q, body):
    lessons.ensure_schema(app.db)
    sid, lost = _run(lessons.restore_step, app.db, body.get("saved"))
    return {"id": sid, "lost": lost}


@api("POST", r"/api/lessons/steps/(\d+)/move")
def lessons_step_move(app, q, body, sid):
    lessons.ensure_schema(app.db)
    before = body.get("before")
    need(before is None or (isinstance(before, int) and not isinstance(before, bool)), "놓을 자리가 잘못되었습니다")
    _run(lessons.move_step, app.db, int(sid), before, body.get("evals"))
    return {"ok": True}


def _id_or_none(v, msg):
    need(v is None or (isinstance(v, int) and not isinstance(v, bool)), msg)
    return v


@api("PUT", r"/api/lessons/courses/(\d+)/plan")
def lessons_plan_put(app, q, body, cid):
    lessons.ensure_schema(app.db)
    _run(lessonevals.set_plan, app.db, int(cid), _id_or_none(body.get("plan"), "계획서가 잘못되었습니다"))
    app.db.log("진도표에 평가계획서 이음" if body.get("plan") else "진도표에서 평가계획서 떼어 냄")
    return {"ok": True}


@api("PUT", r"/api/lessons/courses/(\d+)/evals/(\d+)")
def lessons_eval_put(app, q, body, cid, area):
    lessons.ensure_schema(app.db)
    if "hidden" in body:
        need(isinstance(body["hidden"], bool), "평가 줄이 잘못되었습니다")
        _run(lessonevals.hide, app.db, int(cid), int(area), body["hidden"])
    else:
        _run(lessonevals.place, app.db, int(cid), int(area), _id_or_none(body.get("before"), "놓을 자리가 잘못되었습니다"),
             _id_or_none(body.get("ahead"), "놓을 자리가 잘못되었습니다"))
    return {"ok": True}


@api("POST", r"/api/lessons/steps/(\d+)/links")
def lessons_link_add(app, q, body, sid):
    lessons.ensure_schema(app.db)
    title = body.get("title") if isinstance(body.get("title"), str) else ""
    if body.get("path") is not None:        # R5 업무 폴더 파일(자리만 기억)
        return {"id": _run(lessons.add_file, app.db, int(sid), body.get("path"), title)}
    return {"id": _run(lessons.add_link, app.db, int(sid), body.get("url"), title)}


@api("PUT", r"/api/lessons/links/(\d+)")
def lessons_link_put(app, q, body, lid):
    lessons.ensure_schema(app.db)
    _run(lessons.update_link, app.db, int(lid), body.get("title"))
    return {"ok": True}


@api("DELETE", r"/api/lessons/links/(\d+)")
def lessons_link_del(app, q, body, lid):
    lessons.ensure_schema(app.db)
    r = _run(lessons.delete_link, app.db, int(lid))
    return {"saved": {"step": r["step_id"], "title": r["title"], "url": r["url"], "kind": r["kind"]}}


@api("POST", "/api/lessons/mark")
def lessons_mark(app, q, body):
    lessons.ensure_schema(app.db)
    cls = body.get("cls")
    need(isinstance(cls, str) and cls, "반이 잘못되었습니다")
    mode = body.get("mode") or "upto"
    need(mode in ("done", "upto", "toggle"), "체크 방법이 잘못되었습니다")
    before = _run(lessons.mark, app.db, _int(body.get("course"), "과목"), cls, _int(body.get("step"), "차시"), mode)
    return {"before": before}


@api("POST", "/api/lessons/undo")
def lessons_undo(app, q, body):
    lessons.ensure_schema(app.db)
    cls, done = body.get("cls"), body.get("done")
    need(isinstance(cls, str) and isinstance(done, dict) and len(done) <= lessons.MAX_STEPS, "되돌릴 기록이 잘못되었습니다")
    _run(lessons.set_done, app.db, _int(body.get("course"), "과목"), cls, done)
    return {"ok": True}


def _board(fn, *a):
    try:
        return fn(*a)
    except lessonboard.BoardError as e:
        raise ApiError(400, str(e))
    except evalcloud.EvalCloudError as e:
        raise ApiError(400 if e.kind != "offline" else 503, str(e))


@api("GET", "/api/lessons/board")
def lessons_board(app, q, body):
    ec = app.evalcloud
    out = {"connected": ec.connected(), "url": lessonboard.url(app.db, app.config),
           "error": app.lessonboard.last_error, "rules_ok": None,
           "short": lessonboard.short_url(), "pair": lessonboard.pair_info(app.db),
           "phone": lessonboard.phone_ready(app.db)}
    if out["url"] and out["connected"]:
        out["rules_ok"] = ec.rules_ok()   # 합친 규칙 판 하나로 봄(True·False·모르면 None)
    return out


@api("POST", "/api/lessons/board/start")
def lessons_board_start(app, q, body):
    with app.lessonboard.lock:
        _board(lessonboard.start, app.db, app.evalcloud)
        _board(lessonboard.pair, app.db, app.evalcloud)
    return lessons_board(app, q, {})


@api("POST", "/api/lessons/board/pair")
def lessons_board_pair(app, q, body):
    with app.lessonboard.lock:
        _board(lessonboard.pair, app.db, app.evalcloud)
    return lessons_board(app, q, {})


@api("POST", "/api/lessons/board/stop")
def lessons_board_stop(app, q, body):
    with app.lessonboard.lock:
        _board(lessonboard.stop, app.db, app.evalcloud)
    return {"ok": True}


@api("POST", "/api/lessons/board/sync")
def lessons_board_sync(app, q, body):
    with app.lessonboard.lock:
        r = _board(lessonboard.sync, app.db, app.evalcloud)
    return {"pulled": r["pulled"], "pushed": r["pushed"]}


@api("POST", r"/api/lessons/courses/(\d+)/picked")
def lessons_picked(app, q, body, cid):
    step = body.get("step")
    need(step is None or (isinstance(step, int) and not isinstance(step, bool)), "차시가 잘못되었습니다")
    n = _run(lessondrive.add_picked, app.db, int(cid), body.get("files"), step=step, today=now_str())
    app.db.log(f"진도표: 드라이브에서 자료 {n}개 고름")
    return {"added": n}


@api("POST", r"/api/lessons/inbox/(\d+)/place")
def lessons_inbox_place(app, q, body, iid):
    return {"id": _run(lessondrive.place, app.db, int(iid), _int(body.get("step"), "차시"))}


@api("DELETE", r"/api/lessons/inbox/(\d+)")
def lessons_inbox_del(app, q, body, iid):
    r = _run(lessondrive.drop, app.db, int(iid))
    return {"saved": {"course": r["course_id"], "title": r["title"], "url": r["url"]}}
