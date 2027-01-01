"""수업 기록: 그날 그 교시에 그 반이 '실제로 어디까지 했나' (선생님 2026-12-30 "수업 한 마지막 내용이 표시되도록").

- 진도 계획표가 없어도 적는다. 계획표의 ✓(lesson_done)와 서로 고쳐 쓰지 않고, '지난 수업'은 볼 때마다 둘 가운데
  나중 것으로 셈한다(같은 날이면 직접 적은 글) → 두 기록이 어긋날 일이 없음.
- 올해 학년도(3월 1일부터) 것만 본다. 지난 학년도 기록은 지우지 않는다.
- 자유롭게 적은 글이라 이 PC 밖으로 보내지 않는다(전자칠판 문서·텔레그램에 안 넣음). 학생 이름을 적는 칸이 아니다.
"""

import re
from datetime import date, timedelta

from . import lessons, schoolyear, timetable, undo
from .db import now_str
from .lessons import _need

MAX_TEXT = 80
MAX_OTHERS = 4
UNDO_KIND = "lesson_log"
SHOW = ("day", "p", "text", "src", "deck", "slide", "no")   # deck·slide·no: 전자칠판이 적은 자리([이어서 수업])
AT = "day = ? AND p = ? AND subj = ? AND cls = ?"
today = date.today   # 시험에서 바꿔 끼움


def _day(value):
    try:
        _need(isinstance(value, str) and len(value) == 10, "날짜가 잘못되었습니다")
        return date.fromisoformat(value)
    except ValueError:
        raise lessons.LessonError("날짜가 잘못되었습니다")


def _where(day, p, subj, cls):
    d = _day(day)
    _need(isinstance(p, int) and not isinstance(p, bool) and 1 <= p <= 15, "교시가 잘못되었습니다")
    subj = subj.strip()[:40] if isinstance(subj, str) else ""
    _need(subj, "과목 이름을 적어 주세요")
    return d, (d.isoformat(), p, subj, lessons.class_key(cls))


def _start(d):
    return f"{schoolyear.of(d)}-03-01"


def key(subj, cls):
    return f"{subj}|{cls}"


def latest(db, before=None):
    """반마다 지난 수업 {'과목|반': {day, p, text, src, deck, slide, no}}. before=(날, 교시)면 그 수업보다 앞의 것만. src 'plan' = 진도표 ✓ (p 없음)."""
    lessons.ensure_schema(db)
    day, p = before or (today().isoformat(), 99)
    since = _start(_day(day))
    out = {}
    for r in db.query(f"SELECT subj, cls, {', '.join(SHOW)} FROM lesson_log WHERE day >= ? AND (day < ? OR (day = ? AND p < ?)) "
                      "ORDER BY day DESC, p DESC", (since, day, day, p)):
        out.setdefault(key(r["subj"], r["cls"]), {k: r[k] for k in SHOW})
    for (subj, cls), r in _plan(db, since, day, "<" if before else "<=").items():
        k = key(subj, cls)
        if k not in out or out[k]["day"] < r["day"]:
            out[k] = {"day": r["day"], "p": None, "text": r["text"], "src": "plan", "deck": "", "slide": "", "no": None}
    return out


def _plan(db, since, until, op="<="):
    """진도표에서 반마다 가장 나중 날에 ✓ 한 차시 가운데 맨 뒤."""
    out = {}
    for r in db.query("SELECT c.subj, d.cls, d.done_on AS day, s.title, (SELECT COUNT(*) FROM lesson_steps x WHERE x.course_id = s.course_id "
                      "AND (x.ord < s.ord OR (x.ord = s.ord AND x.id <= s.id))) AS no "
                      "FROM lesson_done d JOIN lesson_steps s ON s.id = d.step_id JOIN lesson_courses c ON c.id = d.course_id "
                      f"WHERE d.done_on >= ? AND d.done_on {op} ? ORDER BY d.done_on DESC, s.ord DESC, s.id DESC", (since, until)):
        out.setdefault((r["subj"], r["cls"]), {"day": r["day"], "text": f"{r['no']}차시 {r['title']}".strip()})
    return out


def week(db, day):
    """그 주 시간표에 보일 것: logs 그 주에 적은 기록, plan 그 주 날마다의 진도표 ✓ {'날|과목|반': 글}, last 반마다 지난 수업."""
    lessons.ensure_schema(db)
    mon = timetable.monday(_day(day))
    days = [(mon + timedelta(days=i)).isoformat() for i in range(7)]
    plan = {f"{d}|{key(s, c)}": r["text"] for d in days for (s, c), r in _plan(db, d, d).items()}
    return {"logs": db.query(f"SELECT subj, cls, {', '.join(SHOW)} FROM lesson_log WHERE day BETWEEN ? AND ? ORDER BY day, p, id", (days[0], days[-1])),
            "plan": plan, "last": latest(db)}


def look(db, day, p, subj, cls):
    """작은 창: 이 수업에 적은 글(text), 이 반의 지난 수업(last), 같은 과목 다른 반이 최근에 한 데(others)."""
    d, at = _where(day, p, subj, cls)
    mine = key(*at[2:])
    now = latest(db)
    others, seen = [], set()
    for k, r in sorted(now.items(), key=lambda x: (x[1]["day"], x[1]["p"] or 0), reverse=True):
        s, _, c = k.rpartition("|")
        if s == at[2] and k != mine and r["text"] not in seen:
            seen.add(r["text"])
            others.append({"cls": c, "day": r["day"], "text": r["text"]})
    return {"text": _text(db, at), "last": latest(db, (at[0], at[1])).get(mine), "others": others[:MAX_OTHERS]}


def _text(db, at):
    r = db.one(f"SELECT text FROM lesson_log WHERE {AT}", at)
    return r["text"] if r else ""


def today_periods(db):
    """오늘 기록을 적은 교시 {'과목|반': [교시]} — 브리핑 '체크 안 한 수업'에서 뺌."""
    out = {}
    for r in db.query("SELECT p, subj, cls FROM lesson_log WHERE day = ? ORDER BY p", (today().isoformat(),)):
        out.setdefault(key(r["subj"], r["cls"]), []).append(r["p"])
    return out


def put(db, day, p, subj, cls, text):
    """적기·고치기. 빈 글이면 그 기록을 지움. 전자칠판이 적은 줄도 고치면 선생님 글(hand)이 되고 장 자리는 남음.
    돌려주는 값 = {before 바뀌기 전 글, undo 되돌리기 표(글이 그대로면 None)}."""
    d, at = _where(day, p, subj, cls)
    _need(isinstance(text, str), "어디까지 했는지 적어 주세요")
    text = re.sub(r"\s+", " ", text).strip()
    _need(len(text) <= MAX_TEXT, f"{MAX_TEXT}자까지 적을 수 있어요")
    _need(d <= today() or not text, "아직 안 한 수업이에요")
    with db.lock:
        old = db.one(f"SELECT * FROM lesson_log WHERE {AT}", at)
        before = old["text"] if old else ""
        if text == before:
            return {"before": before, "undo": None}
        if not text:
            db.execute(f"DELETE FROM lesson_log WHERE {AT}", at)
        else:
            db.execute("INSERT INTO lesson_log(day, p, subj, cls, text, updated) VALUES(?, ?, ?, ?, ?, ?) "
                       "ON CONFLICT(day, p, subj, cls) DO UPDATE SET text = excluded.text, src = 'hand', updated = excluded.updated", (*at, text, now_str()))
        return {"before": before, "undo": undo.stash(db, UNDO_KIND, {"at": at, "row": old})}


def restore(db, data):
    """적기·고치기·지우기 전으로. 전자칠판이 적은 장 자리까지 줄을 통째로."""
    db.execute(f"DELETE FROM lesson_log WHERE {AT}", data["at"])
    if data["row"]:
        row = {k: v for k, v in data["row"].items() if k != "id"}
        db.execute(f"INSERT INTO lesson_log({', '.join(row)}) VALUES({', '.join('?' * len(row))})", tuple(row.values()))
