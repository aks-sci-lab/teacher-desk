"""우리 반 출석부를 나이스 교과용 '교과교시별 출결'과 견주게 확장에 내주기 (선생님 2026-12-29 "저번처럼 확장프로그램으로").

출석부는 하루 출결, 나이스 교과용은 한 교시라 '그날 그 교시에 빠졌나'로 바꿔 줌. 읽기만(GET /capture/attend, desk/api/capture.py).
짐작하지 않음: 교시를 모르는 지각·조퇴·결과, 종류 '미정', 외출, 교시를 안 적은 조퇴증, 겹친 기록은 state='check' 와 까닭(why)으로 줌.
사유 글은 주지 않음."""

import re

from . import absence, register, timetable

ABSENT = "결석"
NAMES = {**register.MARK_KINDS, "out": "외출"}


def _covers(kind, periods, period):
    """그 교시에 빠졌나: True·False, 적힌 것으로 모르면 None. 교시 규칙은 register.period_text 와 같음."""
    text = (periods or "").strip()
    if text == {"late": "조회", "early": "종례"}.get(kind):
        return False
    parts = [re.sub("교시$", "", x) for x in re.split(r"[\s,·]+", text) if x]
    if not parts or not all(re.fullmatch(r"\d{1,2}", x) for x in parts):
        return None
    nums = [int(x) for x in parts]
    if len(nums) == 1 and kind in ("late", "early"):
        return period <= nums[0] if kind == "late" else period >= nums[0]
    return period in nums


def at_period(entries, period):
    """하루 기록들(month_register 의 칸) → 그 교시의 {kind, type, state: out|check, why} 또는 None(해당 없음)."""
    outs, checks = [], []
    has_early_mark = any(e["src"] == "mark" and e["kind"] == "early" for e in entries)
    for e in entries:
        if e["src"] == "absence":
            outs.append((ABSENT, e["type"]))
            continue
        name = NAMES.get(e["kind"], e["kind"])
        if e["src"] == "pass":
            if e["kind"] == "early" and has_early_mark:
                continue   # 교시를 적은 출석부 체크가 이김
            checks.append((name, f"{name}증 {e.get('time') or '시각 없음'}, 몇 교시인지 몰라요"))
            continue
        hit = _covers(e["kind"], e["periods"], period)
        if hit:
            outs.append((name, e["type"]))
        elif hit is None:
            checks.append((name, f"출석부에 {name} 교시가 없어요" if not (e["periods"] or "").strip() else f"교시를 읽지 못했어요({name})"))
    if len(outs) == 1:   # 확실한 것이 하나면 모호한 다른 기록보다 먼저
        kind, typ = outs[0]
        if typ == "미정":
            return {"kind": kind, "type": typ, "state": "check", "why": f"{kind} 종류를 아직 안 정했어요"}
        return {"kind": kind, "type": typ, "state": "out", "why": ""}
    if outs:
        return {"kind": "·".join(k for k, _ in outs), "type": "", "state": "check", "why": "기록이 겹쳐요"}
    if checks:
        return {"kind": checks[0][0], "type": "", "state": "check", "why": checks[0][1]}
    return None


def view(db, config, day, period):
    """→ {grade, cls, school_day, lessons: [과목…], count: 명단 수, rows: [{no, name, kind, type, state, why}]}"""
    grade, cls = int(config["grade"]), int(config["class_no"])
    reg = register.month_register(db, day, day, config["grade"])
    rows = []
    for s in reg["students"]:
        no, name = s["student_number"], s["student_name"]
        got = at_period(reg["cells"].get(f"{'' if no is None else no}|{name}", {}).get(day.isoformat(), []), period)
        if got:
            rows.append({"no": no, "name": name, **got})
    tt = db.get_meta("timetable")
    lessons = [l["subj"] for l in timetable.class_lessons_on(tt, f"{grade}-{cls}", day, db.get_meta("timetable_swaps") or [])
               if l["period"] == period] if tt else []
    return {"grade": grade, "cls": cls, "school_day": bool(absence.school_dates(db, day, day, config["grade"])),
            "lessons": list(dict.fromkeys(x for x in lessons if x)), "count": len(db.students()), "rows": rows}
