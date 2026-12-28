"""그 과목·그 반의 앞으로 내 수업 날짜와 교시 (2026-12-28 업무 잇기 나1-①). 평가 날짜 후보처럼 '이 반을 언제 만나나'가 필요한 곳은 여기 find 만 쓴다.

- 그 반의 모든 수업이 아니라 **내 시간표**(timetable_me)에서 그 과목인 것만. 같은 반을 다른 선생님이 가르치는 시간은 안 나옴. 교체 반영.
- 짐작으로 채우지 않는다: 시간표가 없거나, 올린 학기가 다르거나, 시간표 줄임 이름('통과')이 두 과목에 맞으면 비우고 까닭(why·text)을 준다.
- 쉬는 날(휴업·공휴일·그 학년 행사)과 방학식 다음 날 ~ 개학식 전날은 뺀다. 고사·체육처럼 교시가 바뀔 수 있는 날은 빼지 않고 note 를 붙인다.
- 읽기만 한다. 반 이름은 견줄 때만 맞추고(evalrun.norm_class) 저장된 글은 안 바꾼다. 출결의 수업일 판정(absence.py)과는 다른 것이라 합치지 않음.
"""

import re
from datetime import date, timedelta

from . import evalplan, evalrun, evalterm, lessons, lessonsubj, queries, timetable
from .bell import DEFAULT_PERIODS

WEEKS = 8   # 오늘부터 몇 주 앞까지 보나 (학기 끝을 넘지 않음)
_ABOUT = r"(?!\s*(?:전(?=\s|날|$)|준비|맞이|대비|안내|계획|이후|후(?=\s|$)))"   # '개학 준비'·'방학식 안내'는 그날이 아님
P_CLOSE = re.compile(r"(?:방학식|종업식)" + _ABOUT)
P_GRADUATE = re.compile(rf"{P_CLOSE.pattern}|졸업식{_ABOUT}")   # 3학년은 졸업식 뒤에도 수업이 없음
P_OPEN = re.compile(r"(?:개학(?:식|일)?|시업식)" + _ABOUT)


def _why(code, text, classes=()):
    return {"why": code, "text": text, "classes": {}, "found": sorted(classes)}


# ---------------------------------------------------------------- 학기·방학
def _seasons(year):
    """그 학년도에 방학이 들 수 있는 때 [(처음, 끝)]: 여름 7/15~8/31, 겨울 12/20~2월 끝."""
    return (date(year, 7, 15), date(year, 8, 31)), (date(year, 12, 20), date(year + 1, 3, 1) - timedelta(days=1))


def _marks(events, grade, pat, start, end):
    """start~end 사이에 pat 글이 적힌 날들. 다른 학년만의 것은 뺌."""
    out = []
    for day, texts in events.items():
        for t in texts:
            g = timetable.P_GRADES.search(t)
            if g and grade and str(grade) not in re.findall(r"\d", g.group(1)):
                continue
            if pat.search(t) and start <= date.fromisoformat(day) <= end:
                out.append(date.fromisoformat(day))
                break
    return sorted(out)


def breaks(events, year, grade=None):
    """그 학년도 방학 [(첫날, 끝날)]과, 학사일정에 방학식이 없어 방학인지 알 수 없는 때 [(첫날, 끝날)].
    방학식은 있는데 개학식이 없으면 그 철이 끝날 때까지 방학으로 봄(수업이 있다고 짐작하지 않음)."""
    off, unknown = [], []
    for start, end in _seasons(year):
        closes = _marks(events, grade, P_GRADUATE if grade == 3 else P_CLOSE, start - timedelta(days=14), end)
        opens = _marks(events, grade, P_OPEN, start, end + timedelta(days=10))
        for c in closes:   # 겨울은 방학식 → 2월 개학식 → 종업식으로 두 번일 수 있음
            again = next((o for o in opens if o > c), None)
            off.append((c + timedelta(days=1), again - timedelta(days=1) if again else end))
        if not closes:
            unknown.append((start, min(opens[0] - timedelta(days=1), end) if opens else end))
    return off, unknown


def _inside(d, spans):
    return any(a <= d <= b for a, b in spans)


def _term_span(events, year, term):
    """그 학기의 처음·끝. 2학기는 학사일정의 여름 개학일(7/15~9/10)부터, 없으면 9월 1일부터(evalplan.current_term 과 같음)."""
    opens = _marks(events, None, P_OPEN, date(year, 7, 15), date(year, 9, 10))
    second = opens[0] if opens else date(year, 9, 1)
    if term == 1:
        return date(year, 3, 1), second - timedelta(days=1)
    return second, date(year + 1, 3, 1) - timedelta(days=1)


def _made(tt):
    """시간표를 올린 날. 안 적혀 있으면(아주 옛 자료) None."""
    try:
        return date.fromisoformat(str(tt.get("at") or "")[:10])
    except ValueError:
        return None


def _table_terms(db, d):
    """올린 날 d 로 본 그 시간표의 학기들 {(학년도, 학기)}. 모르면 빈 것.
    새 학기 시간표는 앞 방학에 미리 올리므로, 여름방학 철과 2월에 올린 것은 두 학기 다 될 수 있음."""
    if not d:
        return set()
    year, term = evalplan.current_term(d)
    second = _term_span(queries.school_day_events(db, date(year, 7, 15), date(year, 9, 10)), year, 2)[0]
    if term == 1 and d >= second:
        return {(year, 2)}
    if date(year, 7, 15) <= d < second:
        return {(year, 1), (year, 2)}
    return {(year, term), (year + 1, 1)} if d.month == 2 else {(year, term)}


# ---------------------------------------------------------------- 과목
def _linked(db):
    """[수업] 진도표에서 이미 이어 둔 것 {시간표 과목 이름: 평가 과목 번호}."""
    lessons.ensure_schema(db)   # 진도표를 한 번도 안 연 PC 에는 표가 없음
    return {r["subj"]: r["subject_id"] for r in db.query(
        "SELECT c.subj, l.subject_id FROM lesson_subjects l JOIN lesson_courses c ON c.id = l.course_id WHERE l.subject_id IS NOT NULL AND l.made = 0")}


def _match(subj, cls, subs, linked):
    """시간표 수업(과목 이름·반)이 어느 평가 과목인지 후보들. 같은 이름 > 진도표에서 이어 둔 것 > 줄임 이름."""
    fit = [s for s in subs if lessonsubj.fits([cls] if cls else [], s)]
    return ([s for s in fit if lessonsubj.key(s["name"]) == lessonsubj.key(subj)]
            or [s for s in fit if s["id"] == linked.get(subj)]
            or [s for s in fit if lessonsubj.is_short_of(subj, s["name"])])


def _grade(cls, sub):
    """반의 학년. '물리A' 처럼 반 이름에 학년이 없으면 과목의 학년."""
    m = re.match(r"(\d{1,2})-", cls)
    return int(m.group(1)) if m else evalrun.grade_of(sub["grade"])


# ---------------------------------------------------------------- 찾기
def find(db, sid, year, term, cls=None, today=None, weeks=WEEKS):
    """평가 과목 sid 의 (year, term) 학기 내 수업, 오늘 것부터(오늘 이미 지난 교시도 들어 있음). cls 를 주면 그 반만.

    {'why': None, 'text': 알릴 말 또는 '', 'classes': {'1-3': [{'date', 'p', 'start', 'end', 'moved', 'note'}]}, 'found': 시간표에서 찾은 반들}
    못 찾으면 classes 는 비고 why 가 까닭: no_subject·no_timetable·no_me·old_timetable(학기 다름)·unknown_term(올린 날 모름)·
    ambiguous(두 과목에 맞음)·not_mine(내 시간표에 그 과목 없음)·no_class(그 반 없음)·term_over(학기 끝남)·no_days(남은 수업일 없음)."""
    today = today or date.today()
    subs = evalterm.subjects_in(db, year, term)
    sub = next((s for s in subs if s["id"] == sid), None)
    if not sub:
        return _why("no_subject", "이 학기 과목이 아니에요.")
    tt, me = db.get_meta("timetable"), db.get_meta("timetable_me")
    if not tt:
        return _why("no_timetable", "시간표를 올리면 수업 날짜를 찾아 드려요.")
    if not isinstance(me, int) or not 0 <= me < len(tt["teachers"]):
        return _why("no_me", "시간표에서 내 이름을 골라 주세요.")

    events = queries.school_day_events(db, date(year, 3, 1), date(year + 1, 3, 10))
    start, end = _term_span(events, year, term)
    made = _made(tt)
    table = _table_terms(db, made)
    if not table:
        return _why("unknown_term", "시간표가 몇 학기 것인지 몰라요. 이번 학기 시간표를 다시 올려 주세요.")
    if (year, term) not in table:
        return _why("old_timetable", f"지금 시간표는 {year}학년도 {term}학기 것이 아니에요. 그 학기 시간표를 올려 주세요.")
    if end < today:
        return _why("term_over", "이미 끝난 학기예요.")

    linked = _linked(db)
    mine, unsure = {}, set()   # mine: {(시간표 과목, 시간표 반): 맞춘 반 이름}
    for l in tt["teachers"][me]["lessons"].values():
        hit = _match(l["subj"], evalrun.norm_class(l["cls"], sub["grade"]), subs, linked)
        if any(s["id"] == sid for s in hit):
            if len(hit) > 1:
                unsure.add(l["subj"])
            else:
                mine[(l["subj"], l["cls"])] = evalrun.norm_class(l["cls"], sub["grade"])
    if not mine:
        if unsure:
            return _why("ambiguous", f"시간표의 '{sorted(unsure)[0]}'이(가) 두 과목 이상에 맞아요. [수업]에서 과목을 골라 주세요.")
        return _why("not_mine", f"내 시간표에서 '{sub['name']}' 수업을 찾지 못했어요.")
    found = {c for c in mine.values() if c}
    if cls is not None:
        want = evalrun.norm_class(cls, sub["grade"])
        mine = {k: c for k, c in mine.items() if c == want}
        if not mine:
            return _why("no_class", f"내 시간표에 {want or '그 반'} 수업이 없어요.", found)

    first, last = max(today, start), min(end, max(today, start) + timedelta(weeks=weeks) - timedelta(days=1))
    rest = {g: breaks(events, year, g) for g in {_grade(c, sub) for c in mine.values()}}
    swaps, periods = db.get_meta("timetable_swaps") or [], db.get_meta("timetable_periods") or DEFAULT_PERIODS
    out, vague = {}, False
    for i in range((last - first).days + 1):
        d = first + timedelta(days=i)
        for l in timetable.lessons_on(tt, me, d, swaps):
            c = mine.get((l["subj"], l["cls"]))
            if c is None or l["locked"]:
                continue
            grade = _grade(c, sub)
            off, unknown = rest[grade]
            note = timetable.day_note(events, d, grade)
            if _inside(d, off) or (note and note["level"] == "off"):
                continue
            text = note["text"] if note else ""
            if not text and _inside(d, unknown):
                text, vague = "방학일 수 있음", True
            at = periods.get(str(l["p"])) or {}
            out.setdefault(c, []).append({"date": d.isoformat(), "p": l["p"], "start": at.get("start"), "end": at.get("end"),
                                          "moved": l["moved"], "note": text})
    if not out:
        return _why("no_days", "앞으로 남은 수업 날이 없어요.", found)
    notes = []
    if len(table) > 1:
        notes.append(f"방학 때({made.month}월 {made.day}일) 올린 시간표로 찾았어요. {term}학기 시간표가 맞는지 봐 주세요.")
    if vague:
        notes.append("학사일정에 방학식이 없어 방학인 날이 섞였을 수 있어요.")
    return {"why": None, "text": " ".join(notes),
            "classes": {c: out[c] for c in sorted(out)}, "found": sorted(found)}
