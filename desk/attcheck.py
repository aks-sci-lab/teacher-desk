"""출결 자료 점검 (0.6.30): 이 PC 의 실제 자료(desk.db)로 월별 통계가 맞는지 대조.

월별 통계(`register.month_report`)와 따로, 저장된 기록을 단순하게 다시 세어 비교한다.
- 조퇴증·외출증 = 조퇴·외출 목록(취소 제외)의 건수
- 증 없이 체크한 조퇴·지각·결과 = 출석부 기록
- 결석일 = 결석계들이 덮는 (학생, 수업일) 수 — 한 날은 한 번만
- 결석계 건수 = 결석계 탭에 보이는 건수
- 출석부 표의 칸 = 통계 숫자, 표 숫자 = 숫자를 누르면 나오는 목록 건수, 합계 줄 = 학생 줄의 합
숫자는 맞아도 살펴볼 자료(수업일 아닌 날의 증, 이상한 시각, 결석인 날의 증, 겹친 결석계, 명단에 없는 학생,
두 달에 걸친 결석계, 발급 취소해 목록에만 남은 증)은 '살펴볼 것'으로 따로 알림.
결과에는 학생 이름·사유를 넣지 않는다 (번호만). 자료를 바꾸지 않는다 (읽기만).
"""

from datetime import date

from . import absence, register

ODD_BEFORE, ODD_AFTER = "07:00", "18:00"   # 이 시각보다 이르거나 늦은 증은 시각을 잘못 넣었을 수 있음


def _who(number):
    return f"{number}번" if number is not None else "번호 없는 학생"


def _key(number, name):
    return (number, name)


def audit(db, month_start, month_end, grade=""):
    first, last = month_start.isoformat(), month_end.isoformat()
    report = register.month_report(db, month_start, month_end, grade)
    reg = register.month_register(db, month_start, month_end, grade)
    totals = report["totals"]
    school_days = set(absence.school_dates(db, month_start, month_end, grade))
    roster = {_key(s["number"], s["name"]) for s in db.students()}
    roster_names = {}
    for s in db.students():
        roster_names.setdefault(s["name"], []).append(s["number"])
    checks, notes = [], []

    def note(text, opens=(), fix=None):
        """살펴볼 것 한 줄 + 바로 고칠 수 있게 여는 단추(증·결석계)·정리 단추."""
        notes.append({"text": text, "open": list(opens), "fix": fix})

    def open_pass(p):
        return {"kind": "pass", "id": p["id"], "label": f"{'조퇴증' if p['kind'] == 'early' else '외출증'} {p['serial']} 열기"}

    def open_form(f):
        return {"kind": "absence", "id": f["id"], "label": f"결석계 {f['serial']} 열기"}

    def check(name, expected, got, how):
        checks.append({"name": name, "ok": expected == got, "expected": expected, "got": got, "how": how})

    # ---- 1. 조퇴·외출증 (목록과 같은 조건: 그 달, 취소 제외) ----
    passes = db.query("SELECT * FROM passes WHERE date >= ? AND date <= ? ORDER BY date, time_out, id", (first, last))
    alive = [p for p in passes if p["status"] != "cancelled"]
    early_passes = [p for p in alive if p["kind"] == "early"]
    out_passes = [p for p in alive if p["kind"] == "out"]
    check("조퇴증 (조퇴·외출 목록, 취소 제외)", len(early_passes), totals["early_pass"], "목록의 '조퇴 n건'과 월별 통계 조퇴 중 증으로 센 수")
    check("외출 (조퇴·외출 목록, 취소 제외)", len(out_passes), totals["out_count"], "목록의 '외출 n건'과 월별 통계 외출")

    # ---- 2. 출석부 기록: 증 없는 조퇴·지각·결과 ----
    marks = db.query("SELECT * FROM attendance_marks WHERE date >= ? AND date <= ?", (first, last))
    pass_days = {(p["student_number"], p["student_name"], p["date"]) for p in early_passes}
    early_marks = [m for m in marks if m["kind"] == "early"
                   and (m["student_number"], m["student_name"], m["date"]) not in pass_days]
    check("증 없이 출석부에 체크한 조퇴", len(early_marks), totals["early_mark"], "출석부 '조' 중 그날 조퇴증이 없는 것")
    check("조퇴 합계 = 조퇴증 + 증 없는 체크", len(early_passes) + len(early_marks), totals["early_count"], "월별 통계 조퇴 칸")
    check("지각", sum(m["kind"] == "late" for m in marks), totals["late_count"], "출석부 '지' 기록 수")
    check("결과", sum(m["kind"] == "result" for m in marks), totals["result_count"], "출석부 '과' 기록 수")

    # ---- 3. 결석: 결석계들이 덮는 (학생, 수업일) — 한 날은 한 번만 ----
    forms = db.query("SELECT * FROM absences WHERE start_date <= ? AND end_date >= ? ORDER BY id", (last, first))
    covered, per_form = {}, {}
    for f in forms:
        days = absence.school_dates(db, max(date.fromisoformat(f["start_date"]), month_start),
                                    min(date.fromisoformat(f["end_date"]), month_end), grade)
        per_form[f["id"]] = days
        for d in days:
            covered.setdefault((f["student_name"], d), []).append(f)
    check("결석일 (한 날은 한 번만)", len(covered), totals["total_absence_days"], "결석계가 덮는 수업일 수와 월별 통계 결석 합계")
    counted = _counted_forms(forms, per_form)
    check("결석계 건수", len(counted), totals["absence_forms"], "결석일을 하루라도 센 결석계 수와 월별 통계 결석계 칸")
    if len(forms) != len(counted):
        note(f"결석계 탭에는 {len(forms)}건, 월별 통계에는 {len(counted)}건입니다. "
                     f"날이 모두 다른 결석계와 겹친 {len(forms) - len(counted)}건은 통계에서 뺐습니다.")

    # ---- 4. 출석부 표 = 통계 ----
    cell_absent = cell_pass_early = cell_pass_out = 0
    for cells in reg["cells"].values():
        for entries in cells.values():
            cell_absent += sum(e["src"] == "absence" for e in entries)
            cell_pass_early += sum(e["src"] == "pass" and e["kind"] == "early" for e in entries)
            cell_pass_out += sum(e["src"] == "pass" and e["kind"] == "out" for e in entries)
    off_early = sum(o["kind"] == "early" for o in reg["off_day"])
    off_out = sum(o["kind"] == "out" for o in reg["off_day"])
    check("출석부 표의 결석 칸 = 결석일", totals["total_absence_days"], cell_absent, "출석부 '결' 칸 수")
    check("출석부 표의 조퇴증 + 표 위 '수업일 아닌 날' 조퇴증", totals["early_pass"], cell_pass_early + off_early,
          "출석부 표 '조'(증) 칸 + 표 위 안내")
    check("출석부 표의 외출증 + 표 위 '수업일 아닌 날' 외출증", totals["out_count"], cell_pass_out + off_out,
          "출석부 표 '외' 칸 + 표 위 안내")

    # ---- 5. 표 숫자 = 누르면 나오는 목록, 합계 줄 = 학생 줄의 합 ----
    bad_rows = 0
    for row in report["rows"]:
        for metric in ("absence_forms", "early_count", "out_count", "late_count", "result_count"):
            bad_rows += row[metric] != len(row["details"][metric])
        bad_rows += row["total_absence_days"] != len(row["details"]["absence_days"])
    check("표 숫자 = 숫자를 누르면 나오는 목록 건수", 0, bad_rows, "어긋난 칸 수")
    bad_sum = sum(totals[m] != sum(r[m] for r in report["rows"])
                  for m in ("absence_forms", "early_count", "out_count", "late_count", "result_count", "total_absence_days"))
    check("합계 줄 = 학생 줄의 합", 0, bad_sum, "어긋난 합계 칸 수")

    # ---- 살펴볼 것 (숫자는 맞아도 자료가 이상해 보이는 것) ----
    for p in alive:
        what = "조퇴증" if p["kind"] == "early" else "외출증"
        if p["date"] not in school_days:
            note(f"{p['date']} {_who(p['student_number'])} {what}: 수업일이 아닌 날(주말·휴업일)입니다. 날짜를 잘못 넣었는지 보세요.", [open_pass(p)])
        t = p["time_out"] or ""
        if t and (t < ODD_BEFORE or t > ODD_AFTER):
            note(f"{p['date']} {_who(p['student_number'])} {what} {t}: 수업 시간 밖의 시각입니다. 시각을 잘못 넣었는지 보세요.", [open_pass(p)])
        if (p["student_name"], p["date"]) in covered:
            note(f"{p['date']} {_who(p['student_number'])}: 결석인 날에 {what}을 발급했습니다 (통계에는 둘 다 셉니다).",
                 [open_pass(p), *[open_form(f) for f in covered[(p["student_name"], p["date"])]]])
    cancelled = len(passes) - len(alive)
    if cancelled:
        note(f"발급 취소한 증 {cancelled}건은 통계에 세지 않습니다 (조퇴·외출 목록에서는 [취소한 증 보기]로만 보임).")
    for (name, d), fs in sorted(covered.items(), key=lambda kv: kv[0][1]):
        if len(fs) > 1:
            note(f"{d} {_who(fs[0]['student_number'])}: 한 날이 결석계 {len(fs)}장"
                         f"({', '.join(f['serial'] for f in fs)})에 들어 있습니다. 하나만 남기세요 (통계는 한 번만 셈).",
                 [open_form(f) for f in fs])
    for f in forms:
        if (f.get("status") or "done") == "draft" and f["absence_type"] == "미정":
            note(f"결석계 {f['serial']} ({_who(f['student_number'])}): 출석부에서 만든 초안이라 종류가 '미정'입니다. 종류·사유를 채워 주세요.", [open_form(f)])
        whole = absence.school_dates(db, date.fromisoformat(f["start_date"]), date.fromisoformat(f["end_date"]), grade)
        if len(whole) != len(per_form[f["id"]]):
            note(f"결석계 {f['serial']}: 달을 넘어 결석계 탭에는 '총 {len(whole)}일', 이 달 통계에는 {len(per_form[f['id']])}일로 셉니다.", [open_form(f)])
        if not per_form[f["id"]]:
            note(f"결석계 {f['serial']}: 이 달에 수업일이 없어 결석일 0일입니다 (휴업일·주말만 덮음).", [open_form(f)])
    strangers = set()
    for r in [*alive, *marks, *forms]:
        k = _key(r["student_number"], r["student_name"])
        if k not in roster and not (r["student_number"] is None and len(roster_names.get(r["student_name"], [])) == 1):
            strangers.add(k)
    if strangers:
        note(f"지금 명단에 없는 학생(전학·번호 변경 전 이름) 기록이 {len(strangers)}명 있습니다. 통계에 따로 줄이 생깁니다.")
    absent_marks = [m for m in marks if (m["student_name"], m["date"]) in covered]
    if absent_marks:
        note(f"결석인 날에 지각·조퇴·결과 기록이 {len(absent_marks)}개 남아 있습니다 (결석인 날인데 통계에 지각·조퇴·결과로도 세어집니다).",
             fix="absent_marks")
    return {"month": report["month"], "ok": all(c["ok"] for c in checks), "checks": checks, "notes": notes,
            "counts": {"passes": len(passes), "cancelled": cancelled, "marks": len(marks), "absences": len(forms)}}


def _counted_forms(forms, per_form):
    """month_report 와 같은 순서(작성 완료 먼저, 그다음 먼저 쓴 것)로 결석일을 하나라도 센 결석계."""
    seen, counted = set(), []
    for f in register._absence_order(forms):
        days = [d for d in per_form[f["id"]] if (f["student_name"], d) not in seen]
        if per_form[f["id"]] and not days:
            continue
        seen.update((f["student_name"], d) for d in days)
        counted.append(f)
    return counted


def text(result):
    """사람이 읽는 글 (도구·텔레그램 공용). 이름·사유 없음."""
    lines = [f"출결 자료 점검 {result['month']} — " + ("모두 맞음 ✅" if result["ok"] else "어긋난 곳 있음 ❌"),
             f"(이 달 증 {result['counts']['passes']}건 중 취소 {result['counts']['cancelled']}건, "
             f"출석부 기록 {result['counts']['marks']}개, 결석계 {result['counts']['absences']}건)"]
    for c in result["checks"]:
        mark = "✅" if c["ok"] else "❌"
        lines.append(f"{mark} {c['name']}: 기록 {c['expected']} / 화면 {c['got']}")
    if result["notes"]:
        lines.append("")
        lines.append("살펴볼 것:")
        lines += [f"• {n['text']}" for n in result["notes"]]
    return "\n".join(lines)


def fix_absent_marks(db, month_start, month_end, grade=""):
    """[정리하기]: 결석인 날에 남은 지각·조퇴·결과 기록을 지움 (출석부 규칙 '결석이 우선'과 같게). 지운 수."""
    removed = 0
    marks = db.query("SELECT * FROM attendance_marks WHERE date >= ? AND date <= ?",
                     (month_start.isoformat(), month_end.isoformat()))
    for m in marks:
        if register.absence_on(db, m["student_number"], m["student_name"], date.fromisoformat(m["date"]), grade):
            db.execute("DELETE FROM attendance_marks WHERE id = ?", (m["id"],))
            removed += 1
    if removed:
        register.bump_attendance_rev(db)
        db.log(f"출결 자료 점검: 결석인 날의 출석부 기록 {removed}개 정리")
    return removed
