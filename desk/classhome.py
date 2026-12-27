"""학급 첫 화면 '우리 반 오늘' (2026-12-09 선생님이 고른 '자리 배치도 크게 + 오른쪽 좁은 칸').

자리마다: 번호·이름(크게) · 역할(당번·청소·1인 1역) · 선생님 특징 메모 한 줄 · 오늘 출결 · 안 낸 제출물.
오른쪽: 오늘 챙길 것 · 오늘 당번·청소 · 제출물.
특징 메모는 이 PC 의 class_data('memo') 에만 두고 검색·브리핑·AI·텔레그램·기록(로그)에 쓰지 않는다(상담 기록과 같은 원칙).
"""

from datetime import date, datetime, timedelta

from .classroom import brief, get, need, put, roster, rot_state, seats_state
from .classrecords import tasks_state
from .register import student_keys

MEMO_MAX = 60


def _today_status(db, today, now=None):
    """번호 → 오늘 출결 한 가지 (결석 > 조퇴 > 외출 > 지각·결과, 아직 안 된 조퇴는 외출 중 뒤). now 'HH:MM' 보다 늦은 외출은 '외출 예정'."""
    d = today.isoformat()
    forms = db.query("SELECT student_number, student_name, absence_type FROM absences WHERE start_date <= ? AND end_date >= ?", (d, d))
    passes = db.query("SELECT student_number, student_name, kind, time_out, status FROM passes WHERE date = ? AND status != 'cancelled'", (d,))
    marks = db.query("SELECT student_number, student_name, kind, mark_type FROM attendance_marks WHERE date = ?", (d,))
    who = student_keys(db, [*forms, *passes, *marks])
    names = {r["number"]: r["name"] for r in roster(db)}

    def number(r):   # 출석부처럼 번호와 이름을 함께 봄: 번호만 보면 명단이 바뀐 날 다른 학생에게 붙음 (12-25 점검 54)
        n, name = who(r["student_number"], r["student_name"])
        return n if n is not None and names.get(n) == name else None

    out = {}
    for r in forms:
        n = number(r)
        if n is not None:
            out[n] = {"kind": "absent", "label": f"결석 {r['absence_type']}".strip(),
                      "mark": "absent", "type": r["absence_type"], "undecided": r["absence_type"] == "미정"}

    def order(r):   # 외출했다 돌아와 조퇴한 날은 조퇴 (12-28 점검 30). 미리 쓴 조퇴증은 그 시각 전까지 지금 나가 있는 외출보다 뒤
        later = bool(now) and (r["time_out"] or "") > now
        return (1 if later else 0) if r["kind"] == "early" else 2 if later or r["status"] == "returned" else 0.5

    for r in sorted(passes, key=order):
        n = number(r)
        if n is None or n in out:
            continue
        if r["kind"] == "early":
            out[n] = {"kind": "early", "label": f"조퇴 {r['time_out'] or ''}".strip()}
        else:
            back = r["status"] == "returned"
            if not back and now and (r["time_out"] or "") > now:   # 12-10 점검 고-7: 미리 쓴 외출증은 나가기 전까지 '외출 예정'
                out[n] = {"kind": "out", "label": f"외출 예정 {r['time_out']}", "back": False, "planned": True}
                continue
            out[n] = {"kind": "out", "label": "외출 복귀" if back else "외출 중", "back": back}
    for r in marks:
        n = number(r)
        if n is None or n in out:
            continue
        label = {"late": "지각", "early": "조퇴", "result": "결과"}.get(r["kind"], r["kind"])
        out[n] = {"kind": "early" if r["kind"] == "early" else "late", "label": label, "undecided": r["mark_type"] == "미정",
                  "mark": r["kind"], "type": r["mark_type"]}
    return out


def _roles(db, today, grade=""):
    """번호 → 오늘 역할 이름들 (일일 당번·주번·청소 구역·1인 1역). 설정한 것만."""
    roles = {}
    add = lambda n, label: roles.setdefault(n, []).append(label)
    b = brief(db, today, grade) or {}
    for s in b.get("day", []):
        add(s["number"], "당번")
    for s in b.get("week", []):
        add(s["number"], "주번")
    for area in (b.get("clean") or {}).get("areas", []):
        for s in area["students"]:
            add(s["number"], area["name"])
    if get(db, "cfg_role") or get(db, "rot_role"):
        st = rot_state(db, "role", today)
        for name, nums in ((st.get("current") or {}).get("assign") or {}).items():
            for n in nums:
                add(n, name)
    return roles, b


def memos(db):
    return {int(k): v for k, v in (get(db, "memo") or {}).items() if str(k).isdigit()}


def put_memo(db, body):
    need(isinstance(body, dict), "잘못된 요청입니다")
    n = body.get("number")
    need(isinstance(n, int) and n in {r["number"] for r in roster(db)}, "명단에 없는 학생입니다")
    text = " ".join(str(body.get("text") or "").split())[:MEMO_MAX]
    m = {str(k): v for k, v in memos(db).items()}
    if text:
        m[str(n)] = text
    else:
        m.pop(str(n), None)
    put(db, "memo", m)
    return {"number": n, "text": text}


def home(db, today=None, now=None, grade=""):
    if now is None and (today is None or today == date.today()):
        now = datetime.now().strftime("%H:%M")
    today = today or date.today()
    students = roster(db)
    status = _today_status(db, today, now)
    roles, duty = _roles(db, today, grade)
    tasks = tasks_state(db)["tasks"]
    soon = (today + timedelta(days=7)).isoformat()
    missing = {}
    for t in tasks:
        for n in t["missing"]:
            missing.setdefault(n, []).append(t["title"])
    todo = []
    for n, s in sorted(status.items()):
        if s["kind"] == "out" and not s.get("back") and not s.get("planned"):
            todo.append({"kind": "out", "number": n, "title": "외출 복귀 확인", "sub": "외출 중"})
        elif s.get("undecided"):   # 12-10 점검 어-7: 종류가 '미정' 인 지각·결과도 챙길 것으로, 12-25 결석도
            word = s["label"].replace("미정", "").strip()
            todo.append({"kind": "mark", "number": n, "title": f"{word} 종류 정하기", "sub": "미정"})
    for t in tasks:
        if t["missing"] and t["due"] and t["due"] <= soon:
            todo.append({"kind": "task", "task_id": t["id"], "title": f"{t['title']} 안 낸 {len(t['missing'])}명",
                         "sub": f"{t['due'][5:].replace('-', '/')}까지", "over": t["due"] < today.isoformat()})
    counts = {"absent": 0, "early": 0, "out": 0, "late": 0}
    for s in status.values():
        counts[s["kind"]] = counts.get(s["kind"], 0) + 1
    return {
        "date": today.isoformat(),
        "students": students,
        "seats": seats_state(db)["seats"],
        "status": {str(k): v for k, v in status.items()},
        "roles": {str(k): v for k, v in roles.items()},
        "missing": {str(k): v for k, v in missing.items()},
        "memo": {str(k): v for k, v in memos(db).items()},
        "duty": duty,
        "tasks": [{"id": t["id"], "title": t["title"], "due": t["due"], "done": t["done"], "total": t["total"] - t["exempt"],
                   "missing": len(t["missing"])} for t in tasks][:4],
        "todo": todo,
        "counts": {**counts, "present": len(students) - counts["absent"]},
    }


ROUTES = [
    ("GET", "/api/class/home", lambda db, q, b: home(db, grade=q.get("grade"))),
    ("PUT", "/api/class/memo", lambda db, q, b: put_memo(db, b)),
]
