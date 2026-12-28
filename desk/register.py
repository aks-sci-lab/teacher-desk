"""출석부 (0.5.95): 학생 × 수업일 표에서 결석·지각·조퇴·결과를 체크.

자료의 원천은 하나씩만 둔다 (두 화면이 어긋나지 않게):
- 결석 → 결석계(absences). 출석부에서 결석을 체크하면 결석계 초안(status='draft')이 생기고,
  수업일로 이어지는 날(주말·휴업일 건너)은 한 결석계로 묶는다. 결석계를 고치거나 지우면 출석부도 그대로 바뀐다.
- 조퇴·외출 → 발급한 증(passes). 증 없이 출석부에서 조퇴를 체크하면 attendance_marks 에만 남긴다('증 없음').
- 지각·결과 → attendance_marks.
학생 이름·사유는 이 PC 의 desk.db 에만 둔다 (텔레그램·인터넷으로 보내지 않음).
"""

import re
from datetime import date, timedelta

from . import absence, undo
from .db import now_str
from .queries import bump_attendance_rev

MARK_KINDS = {"late": "지각", "early": "조퇴", "result": "결과"}
TYPES = absence.TYPES + ("미정",)        # 종류는 나중에 정해도 됨 (미정)
SHORT = {"질병": "질", "출석인정": "인", "기타": "기", "미인정": "미", "미정": "?"}


class RegisterError(ValueError):
    pass


class NeedConfirm(Exception):
    """작성 완료·인쇄한 결석계를 바꾸려 할 때. 화면이 확인 창을 띄우고 force 로 다시 보냄."""


def _same_student(number, name):
    return "student_number IS ? AND student_name = ?", (number, name)


def period_text(kind, periods):
    """체크에 적힌 교시를 읽는 글로 (화면 slipform.js 의 periodText 와 같은 규칙).
    지각은 '그 교시까지', 조퇴는 '그 교시부터' 빠진 것. 옛 기록처럼 여럿이면 적힌 그대로."""
    text = (periods or "").strip()
    parts = [re.sub("교시$", "", x) for x in re.split(r"[\s,·]+", text) if x]
    if not parts or not all(re.fullmatch(r"\d{1,2}", x) for x in parts):
        return text or None
    return text.replace("교시", "") + "교시" + ({"late": "까지", "early": "부터"}.get(kind, "") if len(parts) == 1 else "")


def is_school_day(db, day, grade=""):
    return bool(absence.school_dates(db, day, day, grade))


def _neighbor_school_day(db, day, step, grade=""):
    """day 의 바로 앞(step=-1)·뒤(+1) 수업일. 3주 안에 없으면 None (방학 등)."""
    for n in range(1, 22):
        cand = day + timedelta(days=step * n)
        if is_school_day(db, cand, grade):
            return cand
    return None


def absence_on(db, number, name, day, grade=""):
    """그 학생의 그 날(수업일)을 덮는 결석계 하나 (없으면 None)."""
    where, args = _same_student(number, name)
    rows = db.query(f"SELECT * FROM absences WHERE {where} AND start_date <= ? AND end_date >= ? ORDER BY id",
                    (*args, day.isoformat(), day.isoformat()))
    for row in rows:
        if day.isoformat() in absence.school_dates(db, date.fromisoformat(row["start_date"]),
                                                    date.fromisoformat(row["end_date"]), grade):
            return row
    return None


def is_locked(row):
    """작성 완료(종류·사유를 채워 저장)했거나 인쇄한 결석계 → 바꾸기 전에 확인."""
    return (row.get("status") or "done") != "draft" or bool(row.get("printed_at"))


def _compatible(row_type, new_type):
    return row_type == new_type or "미정" in (row_type, new_type)


def _merged_type(row_type, new_type):
    return new_type if new_type != "미정" else row_type


TEXTS = ("reason", "guardian_name", "note")      # 선생님이 결석계에 직접 쓰는 글


def _written(row):
    return any((row.get(k) or "").strip() for k in TEXTS)


def _same_texts(*rows):
    """써 둔 글이 서로 달라 한 장으로 묶으면 한쪽이 사라지는지 (빈칸은 다른 쪽 글로 채우면 되므로 괜찮음)."""
    return all(len({(r.get(k) or "").strip() for r in rows} - {""}) <= 1 for k in TEXTS)


def _day_text(iso):
    return f"{int(iso[5:7])}/{int(iso[8:10])}"


def _drafts_beside(db, number, name, day, kind_type, grade, texts):
    """그 날을 붙여도 되는 앞·뒤 수업일의 초안 결석계. 작성 완료 결석계는 건드리지 않음.
    종류를 골라 체크했으면 같은 종류에만 붙임: 미정 초안에 붙이면 누르지 않은 날의 종류까지 바뀜 (12-24)."""
    found = []
    for step in (-1, 1):
        near = _neighbor_school_day(db, day, step, grade)
        row = near and absence_on(db, number, name, near, grade)
        fits = row and not is_locked(row) and kind_type in (row["absence_type"], "미정") and _same_texts(row, texts)
        found.append(row if fits else None)
    before, after = found
    if before and after and not (_compatible(before["absence_type"], after["absence_type"])
                                 and _same_texts(before, after, texts)):
        after = None   # 앞뒤 초안의 종류나 써 둔 글이 서로 다르면 합치지 않고 가운데 날만 앞 초안에 붙임
    return before, after


def _put_day(db, number, name, day, kind_type, grade, texts):
    """결석이 아닌 날 하루를 결석으로: 옆 초안의 기간을 늘리거나 새 초안을 만듦."""
    before, after = _drafts_beside(db, number, name, day, kind_type, grade, texts)
    if not before and not after:
        absence.save(db, {"student_number": number, "student_name": name, "start_date": day.isoformat(),
                          "end_date": day.isoformat(), "absence_type": kind_type, **texts, "status": "draft"})
        return
    row = before or after
    joined = [r for r in (before, after) if r]
    new_type = kind_type
    for r in joined:
        new_type = _merged_type(r["absence_type"], new_type)
    fields = {"start_date": before["start_date"] if before else day.isoformat(),
              "end_date": after["end_date"] if after else day.isoformat(), "absence_type": new_type,
              **{k: next((r[k] for r in (*joined, texts) if (r[k] or "").strip()), "") for k in TEXTS}}
    db.execute(f"UPDATE absences SET {', '.join(k + ' = ?' for k in fields)} WHERE id = ?",
               (*fields.values(), row["id"]))
    if before and after and before["id"] != after["id"]:
        db.execute("DELETE FROM absences WHERE id = ?", (after["id"],))


def mark_absent(db, number, name, day, kind_type="미정", grade="", force=False, exact=False):
    """그 날을 결석으로. 앞뒤 수업일의 초안 결석계가 있으면 기간을 늘려 하나로 묶음.
    이미 결석이면 **누른 날의 종류만** 바꿈: 여러 날짜리 결석계면 그 날만 따로 떼고 나머지 날은 그대로 (12-24).
    떼었으면 화면에 보여 줄 말을 돌려줌. exact 면 이미 고른 종류도 미정으로 되돌림(종류 고르기의 [되돌리기])."""
    if kind_type not in TYPES:
        raise RegisterError("결석 종류가 잘못되었습니다")
    if not is_school_day(db, day, grade):
        raise RegisterError("주말·휴업일은 결석으로 체크할 수 없습니다")
    current = absence_on(db, number, name, day, grade)
    said = None
    if not current:
        _clear_marks(db, number, name, day)            # 결석인 날은 지각·조퇴·결과 기록을 지움
        _put_day(db, number, name, day, kind_type, grade, dict.fromkeys(TEXTS, ""))
    elif kind_type == current["absence_type"] or (kind_type == "미정" and not exact):
        return None
    else:
        texts = {k: current[k] or "" for k in TEXTS}
        many = len(absence.school_dates(db, date.fromisoformat(current["start_date"]),
                                        date.fromisoformat(current["end_date"]), grade)) > 1
        locked = is_locked(current)
        old, at = current["absence_type"], _day_text(day.isoformat())
        if locked and not force:
            what = f"{'인쇄한' if current.get('printed_at') else '작성 완료된'} 결석계({current['serial']})"
            raise NeedConfirm(f"{what}에서 {at} 하루만 떼어 '{kind_type}' 결석계 초안을 따로 만듭니다. "
                              f"나머지 날은 '{old}' 그대로입니다." if many
                              else f"{what}의 결석 종류를 '{old}'에서 '{kind_type}'(으)로 바꿉니다.")
        if many:
            unmark_absent(db, number, name, day, grade, True)
            _put_day(db, number, name, day, kind_type, grade, texts)
            said = f"{at} 하루만 '{kind_type}'(으)로 바꿨습니다. 이어진 다른 날은 '{old}' 그대로입니다"
        elif not locked and any(_drafts_beside(db, number, name, day, kind_type, grade, texts)):
            db.execute("DELETE FROM absences WHERE id = ?", (current["id"],))     # 옆 날과 같은 종류가 됨 → 한 장으로
            _put_day(db, number, name, day, kind_type, grade, texts)
        else:
            db.execute("UPDATE absences SET absence_type = ? WHERE id = ?", (kind_type, current["id"]))
    bump_attendance_rev(db)
    return said


def unmark_absent(db, number, name, day, grade="", force=False):
    """그 날을 결석계에서 뺌. 남는 날이 없으면 결석계를 지우고, 가운데 날이면 둘로 나눔."""
    row = absence_on(db, number, name, day, grade)
    if not row:
        return False
    dates = absence.school_dates(db, date.fromisoformat(row["start_date"]), date.fromisoformat(row["end_date"]), grade)
    before = [d for d in dates if d < day.isoformat()]
    after = [d for d in dates if d > day.isoformat()]
    last = not before and not after
    if not force and (is_locked(row) or (last and _written(row))):     # 초안이라도 써 둔 글이 함께 지워지면 물음
        what = "인쇄한" if row.get("printed_at") else "작성 완료된" if is_locked(row) else "글을 써 둔"
        raise NeedConfirm(f"{what} 결석계({row['serial']})를 지웁니다. 써 둔 사유도 함께 지워집니다." if last
                          else f"{what} 결석계({row['serial']})에서 {day.month}/{day.day} 을 뺍니다.")
    if not before and not after:
        db.execute("DELETE FROM absences WHERE id = ?", (row["id"],))
    else:
        first = before or after
        db.execute("UPDATE absences SET start_date = ?, end_date = ? WHERE id = ?", (first[0], first[-1], row["id"]))
        if before and after:   # 가운데 날을 빼면 뒤쪽은 새 결석계로 (같은 내용)
            keep = {k: row[k] for k in ("student_number", "student_name", "absence_type", "reason",
                                        "guardian_name", "note", "status")}
            absence.save(db, {**keep, "start_date": after[0], "end_date": after[-1]})
    bump_attendance_rev(db)
    return True


def _clear_marks(db, number, name, day, kind=None):
    where, args = _same_student(number, name)
    cond = f"{where} AND date = ?"
    params = [*args, day.isoformat()]
    if kind:
        cond += " AND kind = ?"
        params.append(kind)
    n = db.one(f"SELECT COUNT(*) AS n FROM attendance_marks WHERE {cond}", params)["n"]
    if n:
        db.execute(f"DELETE FROM attendance_marks WHERE {cond}", params)
    return n


def early_pass_on(db, number, name, day):
    where, args = _same_student(number, name)
    return db.one(f"SELECT * FROM passes WHERE {where} AND date = ? AND kind = 'early' AND status != 'cancelled' "
                  "ORDER BY id LIMIT 1", (*args, day.isoformat()))


def set_mark(db, number, name, day, kind, kind_type="미정", periods="", note="", grade="", force=False):
    """지각·조퇴·결과 기록 (그 학생·그 날·그 종류에 하나). 결석으로 체크된 날이면 결석을 먼저 풂."""
    if kind not in MARK_KINDS:
        raise RegisterError("출결 종류가 잘못되었습니다")
    if kind_type not in TYPES:
        raise RegisterError("출결 사유 종류가 잘못되었습니다")
    if not is_school_day(db, day, grade):
        raise RegisterError("주말·휴업일에는 체크할 수 없습니다")
    unmark_absent(db, number, name, day, grade, force)
    _clear_marks(db, number, name, day, kind)
    db.execute("INSERT INTO attendance_marks(student_number, student_name, date, kind, mark_type, periods, note, "
               "created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
               (number, name, day.isoformat(), kind, kind_type, (periods or "").strip()[:20] or None,
                (note or "").strip()[:200] or None, now_str()))
    bump_attendance_rev(db)


def set_type(db, number, name, day, kind, kind_type, grade="", force=False):
    """이미 체크한 출결의 종류(질병·인정…)만 바꿈. 적어 둔 교시·메모·결석계 글은 그대로 (학생 작은 창, 12-25)."""
    if kind_type not in TYPES:
        raise RegisterError("출결 사유 종류가 잘못되었습니다")
    if kind == "absent":
        if not absence_on(db, number, name, day, grade):
            raise RegisterError("이 날은 결석으로 체크되어 있지 않습니다")
        return mark_absent(db, number, name, day, kind_type, grade, force, exact=True)
    where, args = _same_student(number, name)
    cond = f"{where} AND date = ? AND kind = ?"
    params = (*args, day.isoformat(), kind)
    if not db.one(f"SELECT id FROM attendance_marks WHERE {cond}", params):
        raise RegisterError("이 날은 그 출결로 체크되어 있지 않습니다")
    db.execute(f"UPDATE attendance_marks SET mark_type = ? WHERE {cond}", (kind_type, *params))
    bump_attendance_rev(db)
    return None


def set_texts(db, number, name, day, kind, texts):
    """이미 체크한 출결의 교시·메모 가운데 준 것만 바꿈. 나머지 칸은 그대로 둬, 화면이 옛 내용이어도 덮지 않음 (12-28)."""
    where, args = _same_student(number, name)
    cond = f"{where} AND date = ? AND kind = ?"
    params = (*args, day.isoformat(), kind)
    if kind not in MARK_KINDS or not db.one(f"SELECT id FROM attendance_marks WHERE {cond}", params):
        raise RegisterError("이 날은 그 출결로 체크되어 있지 않습니다")
    if texts:
        db.execute(f"UPDATE attendance_marks SET {', '.join(k + ' = ?' for k in texts)} WHERE {cond}",
                   (*(v.strip() or None for v in texts.values()), *params))
        bump_attendance_rev(db)


def clear_day(db, number, name, day, kind=None, grade="", force=False):
    """체크 풀기. kind 가 없으면 그 날의 결석·지각·조퇴·결과를 모두 (증은 그대로 둠)."""
    changed = False
    if kind in (None, "absent"):
        changed = unmark_absent(db, number, name, day, grade, force) or changed
    if kind != "absent":
        changed = bool(_clear_marks(db, number, name, day, None if kind is None else kind)) or changed
    bump_attendance_rev(db)
    return changed


UNDO_KIND = "attendance"
UNDO_TABLES = ("absences", "attendance_marks")


def _saved_rows(db, number, name):
    """그 학생의 결석계·출석부 체크를 통째로: {표: {번호: 줄}}."""
    where, args = _same_student(number, name)
    return {t: {str(r["id"]): dict(r) for r in db.query(f"SELECT * FROM {t} WHERE {where}", args)} for t in UNDO_TABLES}


def with_undo(db, number, name, change):
    """change() 로 출결을 바꾸고 [되돌리기] 표도 함께 돌려줌: (change 의 답, 표 또는 None).
    결석은 옆 날 결석계와 합쳐지거나 나뉘므로, 거꾸로 누르는 대신 바뀐 줄만 바꾸기 전 모습 그대로 적어 둠 (12-25)."""
    with db.lock:
        old = _saved_rows(db, number, name)
        said = change()
        new = _saved_rows(db, number, name)
        before, after = {}, {}
        for t in UNDO_TABLES:
            moved = [i for i in {**old[t], **new[t]} if old[t].get(i) != new[t].get(i)]
            before[t] = {i: old[t].get(i) for i in moved}
            after[t] = {i: new[t].get(i) for i in moved}
        if not any(before.values()):
            return said, None
        return said, undo.stash(db, UNDO_KIND, {"before": before, "after": after})


def restore(db, data):
    """with_undo 가 적어 둔 대로 되살림. 그 사이 같은 줄이 또 바뀌었으면 덮어쓰지 않고 RegisterError."""
    with db.lock:
        now = {t: {i: db.one(f"SELECT * FROM {t} WHERE id = ?", (i,)) for i in data["after"][t]} for t in UNDO_TABLES}
        if any((dict(row) if row else None) != data["after"][t][i] for t in UNDO_TABLES for i, row in now[t].items()):
            raise RegisterError("그 사이 출결을 또 바꿔서 되돌리지 않았습니다. 출석부에서 고쳐 주세요")
        for t in UNDO_TABLES:
            for i, row in data["before"][t].items():
                db.execute(f"DELETE FROM {t} WHERE id = ?", (i,))
                if row:
                    db.execute(f"INSERT INTO {t}({', '.join(row)}) VALUES({', '.join('?' * len(row))})", tuple(row.values()))
        bump_attendance_rev(db)


def _student_rows(db, number, name, exclude_id, start, end):
    """같은 학생(이름이 같고 번호가 같거나 한쪽이 비어 있음)의 기간이 겹치는 결석계."""
    return db.query("SELECT * FROM absences WHERE student_name = ? AND (student_number IS ? OR student_number IS NULL "
                    "OR ? IS NULL) AND id != ? AND start_date <= ? AND end_date >= ? ORDER BY id",
                    (name, number, number, exclude_id, end, start))


def absorb_drafts(db, row, grade=""):
    """결석계 row 와 같은 학생·같은 날을 덮는 다른 '초안' 결석계에서 그 날들을 뺌 (0.6.22).
    출석부에서 결석을 체크(초안이 생김)한 뒤 결석계 탭에서 [+ 결석계]로 같은 날을 새로 쓰면
    한 날이 결석계 두 장에 들어가 월별 통계의 결석일·결석계 건수가 두 배가 되던 것을 막음.
    작성 완료·인쇄한 결석계는 건드리지 않음. 뺀 날 수를 돌려줌."""
    if not row:
        return 0
    dates = set(absence.school_dates(db, date.fromisoformat(row["start_date"]),
                                     date.fromisoformat(row["end_date"]), grade))
    removed = 0
    for other in _student_rows(db, row["student_number"], row["student_name"], row["id"],
                               row["start_date"], row["end_date"]):
        if is_locked(other):
            continue
        own = absence.school_dates(db, date.fromisoformat(other["start_date"]),
                                   date.fromisoformat(other["end_date"]), grade)
        if not dates.intersection(own):
            continue
        runs, run = [], []
        for day in own:                 # 남는 날을 이어진 덩어리로 (가운데가 빠지면 둘로 나눔)
            if day in dates:
                removed += 1
                if run:
                    runs.append(run)
                run = []
            else:
                run.append(day)
        if run:
            runs.append(run)
        if not runs:
            db.execute("DELETE FROM absences WHERE id = ?", (other["id"],))
            continue
        db.execute("UPDATE absences SET start_date = ?, end_date = ? WHERE id = ?",
                   (runs[0][0], runs[0][-1], other["id"]))
        keep = {k: other[k] for k in ("student_number", "student_name", "absence_type", "reason",
                                      "guardian_name", "note", "status")}
        for extra in runs[1:]:
            absence.save(db, {**keep, "start_date": extra[0], "end_date": extra[-1]})
    if removed:
        bump_attendance_rev(db)
        db.log(f"결석계 {row['serial']} 와 겹친 초안에서 {removed}일 뺌")
    return removed


def absorb_all(db, grade=""):
    """예전에 이미 겹쳐 저장된 결석계 정리 (앱을 켤 때 한 번). 작성 완료 결석계가 겹친 초안을 흡수."""
    removed = 0
    for row in db.query("SELECT * FROM absences ORDER BY id"):
        fresh = db.one("SELECT * FROM absences WHERE id = ?", (row["id"],))
        if fresh and is_locked(fresh):
            removed += absorb_drafts(db, fresh, grade)
    return removed


def student_keys(db, records):
    """기록이 같은 학생 것인지 가리는 열쇠 (번호, 이름) 를 내는 함수 — 출석부·월별 통계·자료 점검이 같이 씀.
    이름이 같아도 번호가 다르면 다른 학생. 번호 없이 쓴 기록은 그 이름인 학생(명단 + 이 기록들 가운데 번호 있는 것)이
    한 명뿐일 때만 그 학생으로. 전에는 출석부·점검이 이름만으로 묶어, 같은 이름 두 학생이 같은 날 결석하면 한 명이 숨었음."""
    numbers = {}
    for number, name in [*((s["number"], s["name"]) for s in db.students()),
                         *((r["student_number"], r["student_name"]) for r in records)]:
        if number is not None:
            numbers.setdefault(name, set()).add(number)

    def key(number, name):
        if number is None and len(numbers.get(name, ())) == 1:
            return (next(iter(numbers[name])), name)
        return (number, name)
    return key


def _absence_order(rows):
    """한 날이 결석계 여러 장에 걸치면 한 번만 셈: 작성 완료·인쇄한 것 먼저, 그다음 먼저 쓴 것."""
    return sorted(rows, key=lambda row: (not is_locked(row), row["id"]))


def month_register(db, month_start, month_end, grade=""):
    """출석부 한 달: 수업일, 학생 줄, 칸마다 기록 목록."""
    days = absence.school_dates(db, month_start, month_end, grade)
    students = {}
    for s in db.students():
        students.setdefault((s["number"], s["name"]), {"student_number": s["number"], "student_name": s["name"]})
    cells = {}

    def add(number, name, day, entry):
        number, name = who(number, name)   # 번호 없이 이름만 쓴 증·결석계도 그 학생 줄에 (통계와 같게, 12-28 점검 15)
        students.setdefault((number, name), {"student_number": number, "student_name": name})
        cells.setdefault(f"{'' if number is None else number}|{name}", {}).setdefault(day, []).append(entry)

    forms = db.query("SELECT * FROM absences WHERE start_date <= ? AND end_date >= ?",
                     (month_end.isoformat(), month_start.isoformat()))
    passes = db.query("SELECT * FROM passes WHERE date >= ? AND date <= ? AND status != 'cancelled'",
                      (month_start.isoformat(), month_end.isoformat()))
    marks = db.query("SELECT * FROM attendance_marks WHERE date >= ? AND date <= ?",
                     (month_start.isoformat(), month_end.isoformat()))
    who = student_keys(db, [*forms, *passes, *marks])
    seen = set()   # (학생, 날) — 결석계가 겹쳐도 칸에는 하나만 (0.6.22). 학생은 이름이 아니라 번호+이름
    for row in _absence_order(forms):
        for day in absence.school_dates(db, max(date.fromisoformat(row["start_date"]), month_start),
                                        min(date.fromisoformat(row["end_date"]), month_end), grade):
            if (who(row["student_number"], row["student_name"]), day) in seen:
                continue
            seen.add((who(row["student_number"], row["student_name"]), day))
            add(row["student_number"], row["student_name"], day, {
                "src": "absence", "kind": "absent", "id": row["id"], "type": row["absence_type"],
                "serial": row["serial"], "draft": not is_locked(row),
                "status": "printed" if row.get("printed_at") else (row.get("status") or "done")})
    off_day = []   # 수업일이 아닌 날(주말·휴업일)에 쓴 증: 표에 칸이 없어 따로 보여 줌 (통계에는 들어감, 0.6.18)
    for row in passes:
        if row["date"] not in days:
            off_day.append({"date": row["date"], "student_number": row["student_number"], "student_name": row["student_name"],
                            "kind": row["kind"], "serial": row["serial"], "time": row["time_out"]})
            continue
        add(row["student_number"], row["student_name"], row["date"], {
            "src": "pass", "kind": row["kind"], "id": row["id"], "time": row["time_out"], "serial": row["serial"]})
    for row in marks:
        entry = {"src": "mark", "kind": row["kind"], "id": row["id"], "type": row["mark_type"],
                 "periods": row["periods"], "note": row["note"]}
        if row["kind"] == "early":
            entry["no_pass"] = not early_pass_on(db, row["student_number"], row["student_name"],
                                                  date.fromisoformat(row["date"]))
        add(row["student_number"], row["student_name"], row["date"], entry)
    rows = sorted(students.values(), key=lambda r: (r["student_number"] is None, r["student_number"] or 0,
                                                    r["student_name"]))
    return {"days": days, "students": rows, "cells": cells, "types": list(TYPES), "kinds": MARK_KINDS, "off_day": off_day}


def month_report(db, month_start, month_end, grade=""):
    """월별 출결 통계 (화면 '월별 통계'·CSV·텔레그램 '출결 통계'가 같이 씀 — 셈이 어긋나지 않게, 0.6.18).
    조퇴 = 발급한 조퇴증 + 증 없이 출석부에 체크한 조퇴. 수업일이 아닌 날(주말·휴업일)의 증도 세되 따로 표시."""
    month = month_start.strftime("%Y-%m")
    school_days = set(absence.school_dates(db, month_start, month_end, grade))
    split = {"early_pass": 0, "early_mark": 0, "off_day_passes": 0, "overlap_days": 0}

    def new_student(number, name):
        return {
            "student_number": number, "student_name": name,
            "absence_forms": 0, "absence_days": dict.fromkeys(TYPES, 0),   # '미정' = 종류를 아직 안 정한 초안
            "early_count": 0, "out_count": 0, "late_count": 0, "result_count": 0,
            "details": {key: [] for key in ("absence_forms", "absence_days", "early_count", "out_count",
                                            "late_count", "result_count")},
        }

    # 학생 줄은 (번호, 이름) 한 쌍으로 구분. 번호만으로 묶으면 명단이 바뀐 뒤(전학·번호 변경)
    # 예전 기록이 지금 그 번호인 다른 학생 줄에 붙고, 같은 번호가 둘이면 한 명이 사라졌음.
    rows = {}
    for student in db.students():
        rows.setdefault((student["number"], student["name"]), new_student(student["number"], student["name"]))

    absences = db.query(
        "SELECT * FROM absences WHERE start_date <= ? AND end_date >= ?",
        (month_end.isoformat(), month_start.isoformat()))
    passes = db.query(
        "SELECT student_number, student_name, kind, date, time_out, reason FROM passes "
        "WHERE date >= ? AND date <= ? AND status != 'cancelled'",
        (month_start.isoformat(), month_end.isoformat()))
    marks = db.query("SELECT * FROM attendance_marks WHERE date >= ? AND date <= ?",
                     (month_start.isoformat(), month_end.isoformat()))
    who = student_keys(db, [*absences, *passes, *marks])   # 번호 없이 쓴 기록은 이름이 한 명뿐일 때만 그 학생 줄로

    def row_for(number, name):
        key = who(number, name)
        if key not in rows:
            rows[key] = new_student(*key)
        return rows[key]

    counted = set()   # (학생 줄, 날): 한 날이 결석계 두 장에 들어 있어도 결석일은 한 번만 (0.6.22)
    for entry in _absence_order(absences):
        student = row_for(entry["student_number"], entry["student_name"])
        all_dates = absence.school_dates(
            db, max(date.fromisoformat(entry["start_date"]), month_start),
            min(date.fromisoformat(entry["end_date"]), month_end), grade)
        dates = [day for day in all_dates if (id(student), day) not in counted]
        split["overlap_days"] += len(all_dates) - len(dates)
        if all_dates and not dates:
            continue                     # 다른 결석계와 날이 모두 겹침: 건수에도 넣지 않음
        counted.update((id(student), day) for day in dates)
        student["absence_forms"] += 1
        student["absence_days"][entry["absence_type"]] += len(dates)
        student["details"]["absence_forms"].append({
            "date": f"{entry['start_date']}~{entry['end_date']}",
            "kind": entry["absence_type"], "reason": entry["reason"],
        })
        student["details"]["absence_days"].extend(
            {"date": day, "kind": entry["absence_type"], "reason": entry["reason"]} for day in dates)

    for issued in passes:
        student = row_for(issued["student_number"], issued["student_name"])
        metric = "early_count" if issued["kind"] == "early" else "out_count"
        student[metric] += 1
        off_day = issued["date"] not in school_days   # 주말·휴업일에 쓴 증: 출석부 칸에는 없으므로 따로 알림
        split["early_pass"] += issued["kind"] == "early"
        split["off_day_passes"] += off_day
        student["details"][metric].append({
            "date": issued["date"], "time": issued["time_out"],
            "kind": ("조퇴" if issued["kind"] == "early" else "외출") + ("증 (수업일 아님)" if off_day else "증"),
            "reason": issued["reason"] or "",
        })

    # 출석부의 지각·결과, 증 없이 체크한 조퇴 (증이 있는 날의 조퇴 체크는 증으로 이미 셈)
    for mark in marks:
        if mark["kind"] == "early" and early_pass_on(
                db, mark["student_number"], mark["student_name"], date.fromisoformat(mark["date"])):
            continue
        student = row_for(mark["student_number"], mark["student_name"])
        metric = {"late": "late_count", "early": "early_count", "result": "result_count"}[mark["kind"]]
        student[metric] += 1
        split["early_mark"] += mark["kind"] == "early"
        label = MARK_KINDS[mark["kind"]]
        student["details"][metric].append({
            "date": mark["date"], "time": period_text(mark["kind"], mark["periods"]),
            "kind": f"{mark['mark_type']} {label}" + (" (증 없음)" if mark["kind"] == "early" else ""),
            "reason": mark["note"] or "",
        })

    result_rows = sorted(rows.values(), key=lambda row: (
        row["student_number"] is None,
        row["student_number"] if row["student_number"] is not None else 0,
        row["student_name"],
    ))
    totals = {
        "absence_forms": sum(row["absence_forms"] for row in result_rows),
        "absence_days": {
            kind: sum(row["absence_days"][kind] for row in result_rows)
            for kind in TYPES
        },
        "early_count": sum(row["early_count"] for row in result_rows),
        "out_count": sum(row["out_count"] for row in result_rows),
        "late_count": sum(row["late_count"] for row in result_rows),
        "result_count": sum(row["result_count"] for row in result_rows),
    }
    for row in result_rows:
        row["total_absence_days"] = sum(row["absence_days"].values())
    totals["total_absence_days"] = sum(row["total_absence_days"] for row in result_rows)
    totals.update(split)
    return {"month": month, "rows": result_rows, "totals": totals}
