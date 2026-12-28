"""화면(대시보드·검색)과 텔레그램이 함께 쓰는 조회."""

import re
from datetime import date, timedelta

from .aiparse import md_date
from .db import decode_item, now_str
from .extract import sender_info

EVENT_COLS = ("e.id, e.item_id, e.date, e.end_date, e.time, e.kind, e.category, e.text, e.done, "
              # 학사일정과, 골라 넣은(이름을 확인한) 일정은 자료 제목 대신 일정 이름(e.text)이 보이게
              "CASE WHEN i.source = 'school' OR e.picked = 1 THEN NULL ELSE i.title END AS item_title, i.source AS item_source")
# 달력·브리핑·텔레그램에는 따로 넣은 일정, 통째로 넣은(등록한) 자료의 일정, 날짜 하나를 골라 넣은 일정(picked, 2026-12-25)만.
# 받은 자료에서 규칙이 찾아 둔 나머지 날짜는 '후보'로 남아 보이지 않음 (날짜 하나를 넣어도 다른 후보는 그대로 후보)
REGISTERED = "(i.id IS NULL OR i.registered = 1 OR e.picked = 1)"


def events_between(db, start, end, include_done=True):
    """start~end 와 겹치는 일정 (기간 일정은 끝 날짜까지 포함)."""
    sql = (f"SELECT {EVENT_COLS} FROM events e LEFT JOIN items i ON i.id = e.item_id "
           "WHERE e.date <= ? AND COALESCE(e.end_date, e.date) >= ? "
           f"AND (i.status IS NULL OR i.status != 'archived') AND {REGISTERED}")
    if not include_done:
        sql += " AND e.done = 0"
    return db.query(sql + " ORDER BY e.date, COALESCE(e.time, '99'), e.id", (end.isoformat(), start.isoformat()))


def bump_events_rev(db):
    """따로 넣은 일정이 더해지거나 지워질 때마다 올라가는 변경 번호 (`/api/state.counts.manual_events`).
    개수·마지막 번호는 '지우고 다시 넣으면' 같은 값으로 돌아가 화면이 못 알아채서 늘 증가하는 번호를 씀."""
    with db.lock:
        rev = (db.get_meta("events_rev") or 0) + 1
        db.set_meta("events_rev", rev)
    return rev


def bump_attendance_rev(db):
    """조퇴·외출증이나 결석계를 고치거나 취소할 때 올리는 변경 번호.
    새로 발급하면 마지막 번호(MAX(id))가 바뀌지만, 취소·고치기는 그대로라 화면(다른 창 포함)이
    못 알아채고 월별 통계가 예전 숫자로 남았음 → `/api/state.counts` 에 이 번호를 더해 알림."""
    with db.lock:
        rev = (db.get_meta("attendance_rev") or 0) + 1
        db.set_meta("attendance_rev", rev)
    return rev


def insert_event(db, f):
    """따로 넣는 일정 한 건 저장 (화면의 POST /api/events 와 텔레그램 '일정 추가' 가 같이 씀). f 는 검사한 칸들.
    선생님이 직접 넣은 것이므로 늘 '골라 넣음'(picked) — 받은 자료에 이어져 있어도 달력에 보임."""
    f = {**f, "picked": 1}
    eid = db.execute(f"INSERT INTO events({', '.join(f)}) VALUES({', '.join('?' * len(f))})", tuple(f.values()))
    bump_events_rev(db)
    return db.one("SELECT * FROM events WHERE id = ?", (eid,))


def added_event_key(text):
    """텔레그램으로 더한 일정을 나중에 알아보는 표시: 내용 앞 20자(띄어쓰기 정리). 이 PC 의 meta 에만 둠."""
    return " ".join((text or "").split())[:20]


def forget_added_event(db, eid):
    """화면에서 일정을 지우면 텔레그램 [방금 등록 취소] 목록에서도 뺌 (지운 번호를 새 일정이 이어받는 일 방지). 예전 형식(숫자만)도 읽음."""
    entries = db.get_meta("telegram_added_events") or []
    kept = [e for e in entries if (e.get("id") if isinstance(e, dict) else e) != eid]
    if len(kept) != len(entries):
        db.set_meta("telegram_added_events", kept)


def today_summary(db, today=None):
    today = today or date.today()
    week_end = today + timedelta(days=7)
    overdue = db.query(
        f"SELECT {EVENT_COLS} FROM events e LEFT JOIN items i ON i.id = e.item_id "
        "WHERE e.kind = 'deadline' AND e.done = 0 AND COALESCE(e.end_date, e.date) < ? AND COALESCE(e.end_date, e.date) >= ? "
        f"AND (i.status IS NULL OR i.status NOT IN ('archived', 'done')) AND {REGISTERED} ORDER BY COALESCE(e.end_date, e.date)",
        (today.isoformat(), (today - timedelta(days=14)).isoformat()))
    old_overdue = db.query(   # 그보다 오래 지난 마감은 화면에서 한 줄로 접어 둠 (끝냈다고 누른 적이 없는데 사라졌음)
        f"SELECT {EVENT_COLS} FROM events e LEFT JOIN items i ON i.id = e.item_id "
        "WHERE e.kind = 'deadline' AND e.done = 0 AND COALESCE(e.end_date, e.date) < ? AND COALESCE(e.end_date, e.date) >= ? "
        f"AND (i.status IS NULL OR i.status NOT IN ('archived', 'done')) AND {REGISTERED} "
        "ORDER BY COALESCE(e.end_date, e.date) DESC LIMIT 50",
        ((today - timedelta(days=14)).isoformat(), (today - timedelta(days=180)).isoformat()))
    # 마감은 기간이면 끝나는 날 기준 (11.2~11.13 마감은 13일에 '오늘 마감')
    due_today = [e for e in events_between(db, today, today, include_done=False)
                 if e["kind"] == "deadline" and (e["end_date"] or e["date"]) == today.isoformat()]
    due_ids = {e["id"] for e in due_today}
    upcoming = events_between(db, today + timedelta(days=1), week_end, include_done=False)
    week = [e for e in upcoming if e["kind"] == "deadline"
            and today.isoformat() < (e["end_date"] or e["date"]) <= week_end.isoformat()]
    # 한 일정은 브리핑의 한 칸에만 (0.6.21): 오늘 마감·7일 안 마감에 든 마감은 '오늘 일정'에서 빼고,
    # 이미 시작한 기간 일정(11.20~11.25 행사)은 '오늘 일정'에만 — 예전에는 '7일 안 일정'에도 또 나왔음
    shown = due_ids | {e["id"] for e in week}
    todays = [e for e in events_between(db, today, today) if e["id"] not in shown]
    week_events = [e for e in upcoming if e["kind"] != "deadline" and e["date"] > today.isoformat()]
    passes = db.query("SELECT * FROM passes WHERE date = ? AND status != 'cancelled' ORDER BY time_out, id",
                      (today.isoformat(),))
    # 12-09 흐름 검토 A1 (공문 카 답): 받은 자료 칸 = 안 읽은 것(14일 안, 10개) + 아래 '오래된 N'·'오늘 본 것 N' 접힘.
    # 할 일이 남은 자료는 '할 일' 칸에 자료 칩을 달고 보이므로 여기 줄로는 두 번 안 나옴. 숫자는 inbox_counts 하나
    old_cut = (today - timedelta(days=OLD_DAYS)).isoformat()
    unread = f"FROM items i WHERE i.status = 'new' AND i.source NOT IN ('cool_sent', 'school')"
    new_items = [decode_item(r) for r in db.query(
        f"SELECT i.* {unread} AND i.received_at >= ? ORDER BY i.received_at DESC LIMIT 10", (old_cut,))]
    # 칸에는 10개만, 나머지는 [더 보기]로 그 자리에서 폄 (12-28 점검 B19: 찾기만 열려 무엇이 왔는지 볼 길이 없었음)
    more_items = db.query(f"SELECT i.id, i.source, i.title, i.received_at {unread} AND i.received_at >= ? "
                          "ORDER BY i.received_at DESC LIMIT 100 OFFSET 10", (old_cut,))
    recent_unread = db.one(f"SELECT COUNT(*) AS n {unread} AND i.received_at >= ?", (old_cut,))["n"]
    old_items = db.query(f"SELECT i.id, i.source, i.title, i.received_at {unread} AND i.received_at < ? "
                         "ORDER BY i.received_at DESC LIMIT 20", (old_cut,))
    old_total = db.one(f"SELECT COUNT(*) AS n {unread} AND i.received_at < ?", (old_cut,))["n"]
    seen_today = db.query("SELECT id, source, title, received_at, status FROM items WHERE substr(read_at, 1, 10) = ? "
                          "AND status IN ('read', 'done') AND source NOT IN ('cool_sent', 'school') "
                          "ORDER BY read_at DESC LIMIT 20", (today.isoformat(),))
    inbox = inbox_counts(db)
    last_run = db.one("SELECT * FROM runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1")
    return {"date": today.isoformat(), "overdue": overdue, "old_overdue": old_overdue, "due_today": due_today, "today": todays, "week_deadlines": week,
            "week_events": week_events,
            "passes": passes, "new_items": new_items, "more_items": more_items, "recent_unread": recent_unread, "old_items": old_items, "old_total": old_total,
            "seen_today": seen_today, "new_total": inbox["total"], "new_memos": inbox["memos"], "inbox": inbox,
            "last_run": last_run, "todos": todos(db, today)}


OLD_DAYS = 14   # 이보다 오래 안 읽은 자료는 브리핑에서 '오래된 N' 칩으로 접음 (12-09 공문 카 답)

# 받은 자료 숫자 (12-09 흐름 검토 규칙 11): '안 읽은 것 + 할 일 남은 것' 하나로 띠·상태 줄·브리핑·텔레그램이 같은 수.
# 할 일 남은 것 = 읽었지만 이 자료에서 만든 할 일 중 체크 안 한 것이 있는 자료. 내가 보낸 쪽지·학사일정은 빼고,
# 쪽지는 쿨메신저 쪽지 기록(.udb#번호)에서 온 것만 (받은 파일 폴더의 첨부 파일은 쪽지가 아님)
INBOX_WHERE = ("i.source NOT IN ('cool_sent', 'school') AND (i.status = 'new' OR (i.status = 'read' AND EXISTS "
               "(SELECT 1 FROM todos t WHERE t.item_id = i.id AND t.done = 0)))")
MEMO_WHERE = "i.source = 'cool' AND (i.file_path IS NULL OR LOWER(i.file_path) LIKE '%.udb#%')"


def inbox_counts(db):
    """{'total': 받은 자료 전체, 'memos': 그중 쪽지, 'unread': 안 읽은 것, 'todo_left': 할 일 남은 것}."""
    r = db.one(f"SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN {MEMO_WHERE} THEN 1 ELSE 0 END), 0) AS memos, "
               "COALESCE(SUM(CASE WHEN i.status = 'new' THEN 1 ELSE 0 END), 0) AS unread "
               f"FROM items i WHERE {INBOX_WHERE}")
    return {"total": r["total"], "memos": r["memos"], "unread": r["unread"], "todo_left": r["total"] - r["unread"]}


def todos(db, today=None):
    """꼭 할 일: 끝내지 않은 것 + 오늘 끝낸 것 (선생님이 정한 순서, 끝낸 것은 아래)."""
    today = today or date.today()
    rows = db.query("SELECT * FROM todos WHERE done = 0 OR substr(done_at, 1, 10) = ? "
                    "ORDER BY done, sort IS NULL, sort, id", (today.isoformat(),))
    notes = {}   # 할 일에 붙인 메모 (AI 요약을 다시 만들어도 그대로)
    if rows:
        marks = ",".join("?" * len(rows))
        for n in db.query(f"SELECT * FROM todo_notes WHERE todo_id IN ({marks}) ORDER BY id", [r["id"] for r in rows]):
            notes.setdefault(n["todo_id"], []).append(n)
    due = {e["id"]: e["end_date"] or e["date"] for e in db.query(
        "SELECT e.id, e.date, e.end_date FROM events e JOIN todos t ON t.event_id = e.id WHERE e.kind = 'deadline' AND e.done = 0")}
    for r in rows:
        r["notes"] = notes.get(r["id"], [])
        r["event_due"] = due.get(r["event_id"])   # 이어진 마감의 날 (할 일 날짜를 고치면 같이 바뀌는지 화면이 알림)
    return rows


def school_day_events(db, start, end):
    """학사일정(및 '학사' 분류) 일정 글을 날짜별로 {'YYYY-MM-DD': [글...]} — 시간표 교체에서 막을 날을 찾는 데 씀."""
    rows = db.query("SELECT e.date, COALESCE(e.end_date, e.date) AS end_date, e.text FROM events e "
                    "LEFT JOIN items i ON i.id = e.item_id "
                    "WHERE (i.source = 'school' OR e.category = '학사') AND e.date <= ? AND COALESCE(e.end_date, e.date) >= ?",
                    (end.isoformat(), start.isoformat()))
    out = {}
    for r in rows:
        d = max(date.fromisoformat(r["date"]), start)
        last = min(date.fromisoformat(r["end_date"]), end)
        while d <= last:
            out.setdefault(d.isoformat(), []).append(r["text"] or "")
            d += timedelta(days=1)
    return out


def day_lessons(db, config, day):
    """내 수업 + 그날 학사일정 판정(note). 시간표가 없으면 None. 화면·텔레그램·AI 답이 함께 씀."""
    ls = my_lessons(db, config, day)
    return None if ls is None else lesson_notes(db, day, ls)


def note_text(l):
    """수업 한 줄에 덧붙일 학사일정 안내 (없으면 빈 글)."""
    n = l.get("note")
    if not n:
        return ""
    return (f" ⛔ 수업 없음({n['text'][:30]})" if n["level"] == "off" else f" ⚠ 학사일정 확인({n['text'][:30]})")


def lesson_notes(db, day, lessons):
    """그날 내 수업마다 학사일정 판정(`note`: off/maybe)을 붙임 (제자리에서 바꾸고 돌려줌)."""
    from . import timetable
    evs = school_day_events(db, day, day) if lessons else {}
    for l in lessons or []:
        l["note"] = timetable.day_note(evs, day, timetable.grade_of(l.get("cls")))
    return lessons


def my_lessons(db, config, day):
    """내 시간표에서 그날 수업 (불러온 시간표가 없거나 내 이름을 모르면 None)."""
    from . import timetable
    tt = db.get_meta("timetable")
    me = db.get_meta("timetable_me")
    if not tt or me is None or me >= len(tt["teachers"]):
        return None
    from .bell import DEFAULT_PERIODS
    periods = db.get_meta("timetable_periods") or DEFAULT_PERIODS   # 12-10 종 시각을 안 넣었으면 기본 교시표(화면마다 같은 기준)
    out = timetable.lessons_on(tt, me, day, db.get_meta("timetable_swaps") or [])
    for l in out:   # 교시 시간을 정했으면 시작·끝 시각도
        t = periods.get(str(l["p"])) or {}
        l["start"], l["end"] = t.get("start"), t.get("end")
    return out


def next_serial(db, table, day):
    """발급 번호 '날짜-순번'(조퇴·외출증 passes, 결석계 absences): 그 날짜 번호 가운데 가장 큰 것 + 1.
    전에는 '그 날짜 줄 수 + 1' 이라, 지우거나 날짜를 바꾼 뒤 새로 쓰면 남아 있는 번호와 겹쳤음. db.lock 안에서 부름."""
    head = day.replace("-", "") + "-"
    used = [r["serial"][len(head):] for r in db.query(f"SELECT serial FROM {table} WHERE serial LIKE ?", (head + "%",))]
    return f"{head}{max((int(n) for n in used if n.isdigit()), default=0) + 1:02d}"


def issue_pass(db, f):
    """조퇴증·외출증 발급 기록 (화면·텔레그램 공용). f 는 검사한 칸들. 발급 번호는 날짜-순번."""
    f = dict(f)
    with db.lock:
        f["serial"] = next_serial(db, "passes", f["date"])
        f["created_at"] = now_str()
        pid = db.execute(f"INSERT INTO passes({', '.join(f)}) VALUES({', '.join('?' * len(f))})", tuple(f.values()))
    db.log(f"{'조퇴증' if f['kind'] == 'early' else '외출증'} 발급 {f['serial']}")
    return db.one("SELECT * FROM passes WHERE id = ?", (pid,))


P_DAY_TERM = re.compile(r"(\d{1,2})(?:/(\d{1,2})|월(\d{1,2})일)")


def _find_terms(q):
    """찾을 말 → 낱말 다섯까지. '12월 22일' 은 날짜 한 낱말로 붙임."""
    return re.sub(r"(\d{1,2})월\s+(\d{1,2})일", r"\1월\2일", q).split()[:5]


def _day_of(term):
    """'12/22'·'12월22일' → (12, 22). 날짜 모양이 아니면 None."""
    m = P_DAY_TERM.fullmatch(term)
    if not m:
        return None
    month, day = int(m.group(1)), int(m.group(2) or m.group(3))
    return (month, day) if 1 <= month <= 12 and 1 <= day <= 31 else None


def _terms_where(fields, terms, squash=False, span=None):
    """검색어를 낱말로 나눠, 낱말마다 어느 칸에든 들어 있으면 (모든 낱말 AND).
    날짜('12/22')는 '12월 22일'·'2026-12-22' 로 적힌 것도. span=(시작 칸, 끝 칸) 이면 그 사이에 든 일정도(여러 날 일정).
    squash: 칸의 빈칸을 빼고 견줌('기말고사감독' 으로 '기말고사 감독' 찾기)."""
    parts, args = [], []
    for t in terms:
        forms, day = [t], _day_of(t)
        if day:
            forms = [f"{day[0]}/{day[1]}", f"{day[0]}월 {day[1]}일", f"{day[0]}월{day[1]}일", f"-{day[0]:02d}-{day[1]:02d}"]
        ors = []
        for form in forms:
            like = "%" + form.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            for f in fields:
                col = f"REPLACE(COALESCE({f}, ''), ' ', '')" if squash else f"COALESCE({f}, '')"
                ors.append(f"{col} LIKE ? ESCAPE '\\'")
                args.append(like)
        near = day and span and md_date(*day, date.today())
        if near:
            ors.append(f"? BETWEEN {span[0]} AND COALESCE({span[1]}, {span[0]})")
            args.append(near.isoformat())
        parts.append("(" + " OR ".join(ors) + ")")
    return " AND ".join(parts), args


P_MEMO_WORDS = re.compile(r"(선생님|쌤|샘)?(께|에게|한테)?$")


def find_people(db, q, limit=4):
    """찾는 말이 메신저 주소록 이름이면 그분들 [{name, depts}] — 찾기 맨 위 '○○○ 선생님께 쪽지' 줄 ('○○○ 쌤 쪽지' 처럼 쳐도 됨)."""
    words = [P_MEMO_WORDS.sub("", w) for w in str(q or "").split() if w not in ("쪽지", "답장", "메시지")]
    words = [w for w in words if w]
    if len(words) != 1 or len(words[0]) < 2:
        return []
    found = {}
    for row in db.query("SELECT name, dept FROM cool_people WHERE instr(name, ?) > 0 ORDER BY name != ?, pos", (words[0], words[0])):
        depts = found.setdefault(row["name"], [])
        if row["dept"] and row["dept"] not in depts:
            depts.append(row["dept"])
    return [{"name": name, "depts": depts} for name, depts in list(found.items())[:limit]]


def search(db, q, limit=30):
    """모든 자료에서 찾기: 수신 항목(제목·본문·요약·문서번호·분류·파일), 일정, 조퇴·외출, 학생 명단, 내 할 일과 메모, 숨긴 자료.
    limit 건까지만 돌려주고, 더 있으면 totals 에 전체 수. 붙여 쓴 말로 하나도 없으면 빈칸을 빼고 한 번 더 찾음."""
    terms = _find_terms(q)
    if not terms:
        return {"items": [], "events": [], "passes": [], "students": [], "todos": [], "hidden": [], "people": [], "totals": {}}
    r = _search(db, terms, limit)
    if not (r["items"] or r["events"] or r["todos"]) and any(len(t) >= 4 for t in terms):
        r = _search(db, terms, limit, squash=True)
    r["people"] = find_people(db, q)
    return r


def _search(db, terms, limit, squash=False):
    totals = {}

    def rows(kind, cols, table, fields, order, extra="", span=None):
        w, a = _terms_where(fields, terms, squash, span)
        got = db.query(f"SELECT {cols} FROM {table} WHERE {w}{extra} ORDER BY {order} LIMIT ?", (*a, limit))
        if len(got) == limit:   # 끊겼으면 전체 수도 (전에는 30건을 전부인 것처럼 보였음)
            totals[kind] = db.one(f"SELECT COUNT(*) AS n FROM {table} WHERE {w}{extra}", tuple(a))["n"]
        return got

    item_cols = "id, source, title, received_at, category, status, summary, file_path, substr(body, 1, 300) AS head, substr(body, -400) AS tail"
    item_fields = ["title", "body", "summary", "doc_numbers", "category", "file_path"]
    newest = "received_at DESC"
    items = rows("items", item_cols, "items", item_fields, newest, " AND status != 'archived'")
    # 12-09 규칙 타: 숨긴 자료(예전 '보관')는 따로 — 찾기(Ctrl+K)의 '숨긴 것' 칩에서만 보임
    hidden = rows("hidden", item_cols, "items", item_fields, newest, " AND status = 'archived'")
    for it in items + hidden:
        who = sender_info(it["source"], it.pop("head"), it.pop("file_path"), it.pop("tail") or "")
        it["sender"] = ("→ " if who["role"] == "to" else "") + who["name"] if who else ""
    events = rows("events", EVENT_COLS, "events e LEFT JOIN items i ON i.id = e.item_id",
                  ["e.text", "e.category", "e.date", "i.title"], "e.date DESC", f" AND {REGISTERED}", span=("e.date", "e.end_date"))
    passes = rows("passes", "*", "passes", ["student_name", "CAST(student_number AS TEXT)", "reason", "note", "serial", "date",
                                            "CASE kind WHEN 'out' THEN '외출' ELSE '조퇴' END"], "date DESC, id DESC")
    students = rows("students", "*", "students", ["name", "CAST(number AS TEXT)"], "number")
    # 내 할 일: 글과 붙여 둔 메모에서 (안 끝낸 것 먼저)
    todos = rows("todos", "t.id, t.text, t.date, t.time, t.done, t.done_at, "
                 "(SELECT group_concat(n.text, ' · ') FROM todo_notes n WHERE n.todo_id = t.id) AS note", "todos t",
                 ["t.text", "t.date", "(SELECT group_concat(n.text, ' ') FROM todo_notes n WHERE n.todo_id = t.id)"],
                 "t.done, t.date IS NULL, t.date DESC, t.id DESC")
    return {"items": items, "events": events, "passes": passes, "students": students, "todos": todos, "hidden": hidden,
            "totals": totals}
