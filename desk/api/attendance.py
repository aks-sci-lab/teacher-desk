"""서버 API: 조퇴증·외출증·결석계·출석부·출결 점검.

desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)와 기능 모듈

# ---- 조퇴증·외출증 ----
def pass_fields(body, partial=False):
    out = {}
    if "kind" in body or not partial:
        need(body.get("kind") in ("early", "out"), "조퇴/외출을 고르세요")
        out["kind"] = body["kind"]
    if "student_name" in body or not partial:
        out["student_name"] = text_field(body.get("student_name"), "학생 이름", 20, True)
    if "student_number" in body:
        n = body["student_number"]
        need(n is None or (isinstance(n, int) and not isinstance(n, bool) and 0 <= n < 1000), "번호가 잘못되었습니다")
        out["student_number"] = n
    if "date" in body or not partial:
        out["date"] = check_date(body.get("date"))
    for k, name in (("time_out", "나가는 시각"), ("time_return", "복귀 시각")):
        if k in body:
            out[k] = check_time(body[k], name)
    if out.get("time_out") and out.get("time_return"):
        need(out["time_return"] > out["time_out"], "돌아오는 시각이 나가는 시각보다 빠릅니다")
    if "reason" in body:
        out["reason"] = text_field(body["reason"], "사유", 200)
    if "note" in body:
        out["note"] = text_field(body["note"], "메모", 200)
    for k in ("guardian_ok", "share_reason"):
        if k in body:
            out[k] = 1 if body[k] else 0
    return out


@api("GET", "/api/passes")
def list_passes(app, q, body):
    if q.get("date"):
        return app.db.query("SELECT * FROM passes WHERE date = ? ORDER BY time_out, id", (check_date(q["date"]),))
    if q.get("month"):   # 그 달 전체, 최근 날짜가 위로 (날짜 안에서는 시각 순)
        first, last = month_range(q["month"])
        return app.db.query("SELECT * FROM passes WHERE date >= ? AND date <= ? ORDER BY date DESC, time_out, id",
                            (first, last))
    return app.db.query("SELECT * FROM passes ORDER BY date DESC, id DESC LIMIT 200")


@api("GET", r"/api/passes/(\d+)")
def get_pass(app, q, body, pid):
    row = app.db.one("SELECT * FROM passes WHERE id = ?", (pid,))
    need(row, "없는 발급 기록입니다", 404)
    return row


@api("POST", "/api/passes")
def create_pass(app, q, body):
    return queries.issue_pass(app.db, pass_fields(body))


@api("PATCH", r"/api/passes/(\d+)")
def update_pass(app, q, body, pid):
    f = pass_fields(body, partial=True)
    if "status" in body:
        need(body["status"] in ("issued", "returned", "cancelled"), "상태가 잘못되었습니다")
        f["status"] = body["status"]
        f["returned_at"] = now_str() if body["status"] == "returned" else None
    need(app.db.one("SELECT id FROM passes WHERE id = ?", (pid,)), "없는 발급 기록입니다", 404)
    if f:
        app.db.execute(f"UPDATE passes SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), pid))
        queries.bump_attendance_rev(app.db)
    return app.db.one("SELECT * FROM passes WHERE id = ?", (pid,))


@api("POST", r"/api/print-requests/(\d+)/complete")
def complete_print_request(app, q, body, pid):
    printing.dequeue(app.db, pid)
    return {"ok": True}


@api("POST", r"/api/print-requests/(\d+)/print")
def start_print_request(app, q, body, pid):
    pass_id = int(pid)
    need(pass_id in printing.queue(app.db), "이미 처리했거나 없는 인쇄 요청입니다", 404)
    need(app.db.one("SELECT id FROM passes WHERE id = ?", (pass_id,)), "없는 발급 기록입니다", 404)
    try:
        started = printing.start_silent_pass(app.config, pass_id)
    except printing.PrintError as e:
        printing.dequeue(app.db, pass_id)   # 실패한 요청이 화면을 열 때마다 다시 시도되지 않게
        raise ApiError(503, str(e)) from e
    return {"ok": True, "started": started}


# ---- 결석계 ----
def absence_fields(body, partial=False):
    out = {}
    required = ("student_name", "start_date", "end_date", "absence_type", "reason")
    for key in required:
        if key in body or not partial:
            if key == "student_name":
                out[key] = text_field(body.get(key), "학생 이름", 20, True)
            elif key in ("start_date", "end_date"):
                out[key] = check_date(body.get(key), "결석 날짜")
            elif key == "absence_type":
                need(body.get(key) in absence.TYPES, "결석 종류를 고르세요")
                out[key] = body[key]
            else:
                out[key] = text_field(body.get(key), "결석 사유", 500, True)
    if "student_number" in body:
        n = body["student_number"]
        need(n is None or (isinstance(n, int) and not isinstance(n, bool) and 0 <= n < 1000), "번호가 잘못되었습니다")
        out["student_number"] = n
    elif not partial:
        out["student_number"] = None
    for key, name, limit in (("guardian_name", "보호자 이름", 40), ("note", "비고", 200)):
        if key in body or not partial:
            out[key] = text_field(body.get(key), name, limit)
    if "start_date" in out and "end_date" in out:
        need(out["end_date"] >= out["start_date"], "끝 날짜가 시작 날짜보다 빠릅니다")
        need((date.fromisoformat(out["end_date"]) - date.fromisoformat(out["start_date"])).days <= 366,
             "결석 기간은 1년 이내로 입력하세요")
    return out


@api("GET", "/api/absences")
def list_absences(app, q, body):
    if q.get("date"):
        day = check_date(q["date"], "결석 날짜")
        rows = app.db.query("SELECT * FROM absences WHERE start_date <= ? AND end_date >= ? ORDER BY id DESC",
                            (day, day))
    elif q.get("month"):   # 그 달에 하루라도 걸치는 결석계 (전달에서 이어진 것 포함)
        first, last = month_range(q["month"])
        rows = app.db.query("SELECT * FROM absences WHERE start_date <= ? AND end_date >= ? "
                            "ORDER BY start_date DESC, id DESC", (last, first))
    else:
        rows = app.db.query("SELECT * FROM absences ORDER BY start_date DESC, id DESC LIMIT 200")
    return [absence.record(app.db, row, app.config["grade"]) for row in rows]


@api("GET", "/api/attendance/month")
def attendance_month(app, q, body):
    month = q.get("month") or date.today().strftime("%Y-%m")
    need(isinstance(month, str) and re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month),
         "월 형식이 잘못되었습니다 (예: 2026-10)")
    year, month_number = map(int, month.split("-"))
    try:
        month_start = date(year, month_number, 1)
        next_month = date(year + 1, 1, 1) if month_number == 12 else date(year, month_number + 1, 1)
    except ValueError:
        raise ApiError(400, "월 형식이 잘못되었습니다 (예: 2026-10)")
    month_end = next_month - timedelta(days=1)
    return register.month_report(app.db, month_start, month_end, app.config["grade"])


@api("GET", "/api/attendance/check")
def attendance_check(app, q, body):
    """이 PC 의 실제 자료로 월별 통계·목록·출석부가 서로 맞는지 점검 (읽기만, 이름 없이, 0.6.30)."""
    first, last = month_range(q.get("month") or date.today().strftime("%Y-%m"))
    return attcheck.audit(app.db, date.fromisoformat(first), date.fromisoformat(last), app.config["grade"])


@api("POST", "/api/attendance/check/fix")
def attendance_check_fix(app, q, body):
    """자료 점검의 [정리하기] (화면에서 확인한 뒤). 지금은 '결석인 날에 남은 출석부 기록'만."""
    need(body.get("fix") == "absent_marks", "고칠 수 없는 항목입니다")
    first, last = month_range(body.get("month") or "")
    return {"removed": attcheck.fix_absent_marks(app.db, date.fromisoformat(first), date.fromisoformat(last),
                                                 app.config["grade"])}


@api("POST", "/api/absences")
def create_absence(app, q, body):
    fields = {**absence_fields(body), "status": "done"}   # 양식으로 종류·사유를 채워 저장 = 작성 완료
    saved = absence.save(app.db, fields)
    register.absorb_drafts(app.db, saved, app.config["grade"])   # 출석부에서 체크한 같은 날 초안은 이 결석계로 (0.6.22)
    queries.bump_attendance_rev(app.db)
    return absence.record(app.db, saved, app.config["grade"])


@api("DELETE", r"/api/absences/(\d+)")
def delete_absence(app, q, body, absence_id):
    """결석계 지우기 (화면에서 확인한 뒤). 결석계가 출석부 결석의 원천이라 출석부 체크도 함께 풀림."""
    row = app.db.one("SELECT serial FROM absences WHERE id = ?", (absence_id,))
    need(row, "없는 결석계입니다", 404)
    app.db.execute("DELETE FROM absences WHERE id = ?", (absence_id,))
    queries.bump_attendance_rev(app.db)
    app.db.log(f"결석계 삭제 {row['serial']}")
    return {"ok": True}


@api("POST", r"/api/absences/(\d+)/printed")
def absence_printed(app, q, body, absence_id):
    need(app.db.one("SELECT id FROM absences WHERE id = ?", (absence_id,)), "없는 결석계입니다", 404)
    app.db.execute("UPDATE absences SET printed_at = ? WHERE id = ?", (now_str(), absence_id))
    queries.bump_attendance_rev(app.db)
    return absence.record(app.db, app.db.one("SELECT * FROM absences WHERE id = ?", (absence_id,)),
                          app.config["grade"])


# ---- 출석부 (0.5.95) ----
@api("GET", "/api/attendance/register")
def attendance_register(app, q, body):
    first, last = month_range(q.get("month") or date.today().strftime("%Y-%m"))
    return register.month_register(app.db, date.fromisoformat(first), date.fromisoformat(last), app.config["grade"])


@api("POST", "/api/attendance/register")
def attendance_register_set(app, q, body):
    """칸 하나 바꾸기: kind = absent / late / early / result / clear. type_only 면 이미 체크한 것의 종류만, text_only 면 준 교시·메모만. 작성 완료 결석계를 바꾸면 409 (확인 후 force).
    바뀐 것이 있으면 되돌리기 표(undo)를 돌려줌 → /api/undo."""
    name = text_field(body.get("student_name"), "학생 이름", 20, True)
    number = body.get("student_number")
    need(number is None or (isinstance(number, int) and not isinstance(number, bool) and 0 <= number < 1000),
         "번호가 잘못되었습니다")
    day = date.fromisoformat(check_date(body.get("date")))
    kind = body.get("kind")
    kind_type = body.get("type") or "미정"
    force = body.get("force") is True
    grade = app.config["grade"]

    def change():
        if body.get("type_only") is True:
            need(kind == "absent" or kind in register.MARK_KINDS, "출결 종류가 잘못되었습니다")
            return register.set_type(app.db, number, name, day, kind, kind_type, grade, force)
        if body.get("text_only") is True:
            return register.set_texts(app.db, number, name, day, kind, {
                k: text_field(body[k], label, size) for k, label, size in (("periods", "교시", 20), ("note", "메모", 200)) if k in body})
        if kind == "absent":
            return register.mark_absent(app.db, number, name, day, kind_type, grade, force)
        if kind in register.MARK_KINDS:
            return register.set_mark(app.db, number, name, day, kind, kind_type,
                                     text_field(body.get("periods"), "교시", 20),
                                     text_field(body.get("note"), "메모", 200), grade, force)
        need(kind == "clear", "출결 종류가 잘못되었습니다")
        need(body.get("only") in (None, "absent", *register.MARK_KINDS), "지울 종류가 잘못되었습니다")
        register.clear_day(app.db, number, name, day, body.get("only"), grade, force)

    try:
        said, token = register.with_undo(app.db, number, name, change)
    except register.NeedConfirm as e:
        raise ApiError(409, str(e)) from e
    except (register.RegisterError, absence.AbsenceError) as e:
        raise ApiError(400, str(e)) from e
    return {"ok": True, "message": said, "undo": token}


@api("POST", "/api/absences/preview")
def preview_absence(app, q, body):
    start = check_date(body.get("start_date"), "결석 시작일")
    end = check_date(body.get("end_date"), "결석 종료일")
    need((date.fromisoformat(end) - date.fromisoformat(start)).days <= 366, "결석 기간은 1년 이내로 입력하세요")
    try:
        return {"dates": absence.school_dates(app.db, date.fromisoformat(start), date.fromisoformat(end),
                                               app.config["grade"])}
    except absence.AbsenceError as e:
        raise ApiError(400, str(e)) from e


@api("PATCH", r"/api/absences/(\d+)")
def update_absence(app, q, body, absence_id):
    fields = absence_fields(body, partial=True)
    need(app.db.one("SELECT id FROM absences WHERE id = ?", (absence_id,)), "없는 결석계입니다", 404)
    if fields:
        row = app.db.one("SELECT * FROM absences WHERE id = ?", (absence_id,))
        start = fields.get("start_date", row["start_date"])
        end = fields.get("end_date", row["end_date"])
        need(end >= start, "끝 날짜가 시작 날짜보다 빠릅니다")
        need((date.fromisoformat(end) - date.fromisoformat(start)).days <= 366, "결석 기간은 1년 이내로 입력하세요")
        app.db.execute(f"UPDATE absences SET {', '.join(k + ' = ?' for k in fields)} WHERE id = ?",
                       (*fields.values(), absence_id))
        row = app.db.one("SELECT absence_type, reason FROM absences WHERE id = ?", (absence_id,))
        if row["absence_type"] in absence.TYPES and (row["reason"] or "").strip():   # 초안을 채워 저장 = 작성 완료
            app.db.execute("UPDATE absences SET status = 'done' WHERE id = ?", (absence_id,))
        saved = app.db.one("SELECT * FROM absences WHERE id = ?", (absence_id,))
        if register.is_locked(saved):
            register.absorb_drafts(app.db, saved, app.config["grade"])
        queries.bump_attendance_rev(app.db)
    return absence.record(app.db, app.db.one("SELECT * FROM absences WHERE id = ?", (absence_id,)),
                          app.config["grade"])
