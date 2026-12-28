"""평가계획서 과목이 [수업] 에 저절로 (2026-12-28, 선생님 "수업에 들어갈 과목은 평가 계획서에 있는 과목을 자동으로 불러오기").

- 과목 이름·반은 [평가] 의 과목(eval_subject)이 원본. 진도표 과목(lesson_courses)에는 '어느 과목인지'(lesson_subjects)만 이어 둔다.
  그래서 평가에서 이름을 고치면 [수업] 에도 고친 이름이 보인다. 선생님이 [수업] 에서 따로 적은 이름·반이 있으면 그것이 이긴다.
- 이번 학기 과목만. 시간표의 줄임 이름('통과')이 계획서 과목('통합과학2')과 같은 과목이면 새로 만들지 않고 그 진도표에 잇는다.
- 계획서에만 있는 과목은 진도표를 하나 만든다(made). 평가에서 과목을 빼면 아직 아무것도 안 적은 것만 사라지고,
  차시·진도가 있는 진도표는 그대로 남는다.
- 선생님이 [수업] 에서 지운 과목은 다시 만들지 않는다(meta 'lesson_hidden' 의 '평가:번호'). [+ 과목] 에서 한 번 눌러 되살린다.
"""
import json
import re
import unicodedata
from datetime import date

from . import evalplan, evalrun, evalterm, lessons

_ROMAN = {"i": "1", "ii": "2", "iii": "3", "iv": "4", "v": "5"}


# ---------------------------------------------------------------- 이름 견주기
def key(name):
    """'통합 과학Ⅱ'·'통합과학 II'·'통합과학2' → '통합과학2' (띄어쓰기·로마 숫자·점 차이를 없앰)."""
    t = unicodedata.normalize("NFKC", str(name or "")).lower()
    t = re.sub(r"[\s·.,()\[\]_-]+", "", t)
    return re.sub(r"(?<=[가-힣])(iii|ii|iv|i|v)$", lambda m: _ROMAN[m.group(1)], t)


def _short(name):
    """시간표에 적힌 이름에서 선택 묶음 글자와 교실을 뺌: 'B생환 공503' → '생환', '물리A' → '물리'."""
    words = str(name or "").split()
    if len(words) > 1 and re.search(r"\d{2,}", words[-1]):
        words = words[:-1]
    return re.sub(r"^[a-z](?=[가-힣])|(?<=[가-힣])[a-z]$", "", key("".join(words)))


def _split(k):
    m = re.fullmatch(r"(.*?)(\d*)", k)
    return m.group(1), m.group(2)


def is_short_of(short, full):
    """'통과' 가 '통합과학2' 의 줄임인가: 첫 글자가 같고 글자가 차례대로 들어 있음. 뒤 숫자는 둘 다 있으면 같아야 함."""
    (a, na), (b, nb) = _split(_short(short)), _split(key(full))
    if len(a) < 2 or a[0] != b[:1] or (na and nb and na != nb):
        return False
    rest = iter(b)
    return all(ch in rest for ch in a)


def _classes(s):
    return evalrun.expand(s["classes"], s["grade"])[:lessons.MAX_CLASSES]


def _grades(classes):
    return {c.split("-")[0] for c in classes if re.fullmatch(r"\d+-\d+", c)}


def _fits(classes, s):
    """반으로 보아 같은 과목일 수 있나. 한쪽이라도 반을 모르면 막지 않음."""
    theirs = _classes(s)
    g = evalrun.grade_of(s["grade"])
    grades = _grades(theirs) or ({str(g)} if g else set())
    if _grades(classes) and grades and not _grades(classes) & grades:
        return False
    a, b = ([c for c in x if re.fullmatch(r"\d+-\d+", c)] for x in (classes, theirs))
    return not a or not b or bool(set(a) & set(b))


def _same_name(name, classes, subs):
    """이름이 같은 계획서 과목들. 둘 이상이면 학년·반으로 좁힘."""
    same = [s for s in subs if key(s["name"]) == key(name)]
    return [s for s in same if _fits(classes, s)] or same if len(same) > 1 else same


def _guess(rows, subs):
    """{진도표 번호: 과목} — 줄임 이름으로 짐작. 한 이름에 과목이 둘이거나, 한 과목에 다른 이름이 여럿이면 짐작하지 않음."""
    hit = {}
    for r in rows:
        fit = [s for s in subs if is_short_of(r["subj"], s["name"]) and _fits(r["classes"], s)]
        if len(fit) == 1:
            hit.setdefault(fit[0]["id"], []).append((r, fit[0]))
    out = {}
    for found in hit.values():
        names = {_short(r["subj"]) for r, _ in found}
        top = max(map(len, names))
        if sum(len(n) == top for n in names) > 1:
            continue
        out.update({r["id"]: s for r, s in found if len(_short(r["subj"])) == top})   # '물리A'·'물리B' 는 둘 다
    return out


# ---------------------------------------------------------------- 맞추기
def _rows(db):
    out = db.query("SELECT c.id, c.subj, c.title, c.classes, l.subject_id, COALESCE(l.made, 0) AS made, COALESCE(l.own, 0) AS own "
                   "FROM lesson_courses c LEFT JOIN lesson_subjects l ON l.course_id = c.id ORDER BY c.ord, c.id")
    for r in out:
        r["classes"] = json.loads(r["classes"] or "[]")
    return out


def _blank(db, r):
    """선생님이 아직 아무것도 안 적은 진도표."""
    return not r["title"] and not r["own"] and not any(
        db.one(f"SELECT 1 FROM {t} WHERE course_id = ? LIMIT 1", (r["id"],)) for t in ("lesson_steps", "lesson_inbox", "lesson_plans"))


def _link(db, r, sid, made=0):
    if (r["subject_id"], r["made"]) != (sid, made):
        db.execute("INSERT INTO lesson_subjects(course_id, subject_id, made, own) VALUES(?, ?, ?, ?) "
                   "ON CONFLICT(course_id) DO UPDATE SET subject_id = excluded.subject_id, made = excluded.made", (r["id"], sid, made, r["own"]))
        r["subject_id"], r["made"] = sid, made


def _drop(db, r):
    db.execute("DELETE FROM lesson_courses WHERE id = ?", (r["id"],))


def _hidden_match(db, s):
    """선생님이 [수업] 에서 지운 과목이면 지운 열쇠들('평가:3', 시간표 이름 '통과')."""
    hidden = [k for k, v in (db.get_meta("lesson_hidden") or {}).items() if "*" in v]
    return [k for k in hidden if k == f"평가:{s['id']}" or (not k.startswith("평가:") and (key(k) == key(s["name"]) or is_short_of(k, s["name"])))]


def _free_name(s, taken):
    """진도표 과목 이름은 겹치지 않아야 함(시간표 칸과 잇는 열쇠): 겹치면 학년을, 그래도 겹치면 번호를 붙임."""
    for n in (s["name"], f"{s['name']} ({s['grade']})" if s["grade"] else ""):
        if n and key(n) not in taken:
            return n
    return next(n for i in range(2, 99) if key(n := f"{s['name']} ({i})") not in taken)


def sync(db, tt):
    """진도표 과목을 이번 학기 평가계획서 과목과 맞춤. tt = 내 시간표 과목 {이름: 반}. 잠금 안에서 부름."""
    subs = evalterm.subjects_in(db, *evalplan.current_term()) if db.one("SELECT 1 FROM eval_subject LIMIT 1") else []
    rows = _rows(db)
    if not subs and not any(r["subject_id"] for r in rows):
        return
    now = {s["id"]: s for s in subs}
    year, term = evalplan.current_term()
    picked = {p["course_id"]: p for p in db.query(
        "SELECT l.course_id, l.plan_id, p.subject_id, p.year, p.term FROM lesson_plans l LEFT JOIN eval_plan p ON p.id = l.plan_id")}

    # 1) 있는 진도표 ↔ 과목: 선생님이 고른 계획서 > 같은 이름 > 전에 이은 것 > 줄임 이름
    want, covered, unsure = {}, set(), []
    for r in rows:
        p = picked.get(r["id"])
        if r["made"]:
            want[r["id"]] = r["subject_id"]
        elif p and p["subject_id"] in now and (p["year"], p["term"]) == (year, term):
            want[r["id"]] = p["subject_id"]
        elif same := _same_name(r["subj"], r["classes"], subs):
            if len(same) == 1:
                want[r["id"]] = same[0]["id"]
            else:   # 이름이 같은 과목이 둘인데 가릴 수 없음 → 잇지 않되, 같은 이름을 또 만들지도 않음
                covered |= {s["id"] for s in same}
        elif p and p["plan_id"] is None:   # '잇지 않기' = 짐작이 틀렸다는 뜻
            pass
        elif r["subject_id"] in now:
            want[r["id"]] = r["subject_id"]
        else:
            unsure.append(r)
    want.update({cid: s["id"] for cid, s in _guess(unsure, subs).items()})

    # 2) 같은 과목의 진도표가 둘이면 하나로: 아무것도 안 적은 쪽을 비켜 줌
    gone = set()
    for r in rows:
        sid = want.get(r["id"])
        twin = next((x for x in rows if x is not r and x["id"] not in gone and want.get(x["id"]) == sid and x["subj"] not in tt), None) if sid else None
        if not twin or r["subj"] not in tt:
            continue
        if twin["made"] and _blank(db, twin):
            _drop(db, twin)
            gone.add(twin["id"])
        elif _blank(db, r):   # 진도를 적어 둔 진도표가 시간표 과목을 물려받음
            _drop(db, r)
            gone.add(r["id"])
            both = lessons._sort_classes(twin["classes"] + r["classes"]) if twin["own"] or not twin["made"] else r["classes"]
            db.execute("UPDATE lesson_courses SET subj = ?, classes = ? WHERE id = ?", (r["subj"], json.dumps(both, ensure_ascii=False), twin["id"]))
            twin.update(subj=r["subj"], classes=both)
            _link(db, twin, sid)
    rows = [r for r in rows if r["id"] not in gone]

    # 3) 이음 적기. 계획서에서 온 진도표는 이름·반도 계획서대로
    for r in rows:
        sid = want.get(r["id"])
        if not sid:
            if r["subject_id"]:
                db.execute("DELETE FROM lesson_subjects WHERE course_id = ?", (r["id"],))
            continue
        _link(db, r, sid, r["made"])
        if not r["made"]:
            continue
        if sid not in now:
            if _blank(db, r):
                _drop(db, r)
                r["gone"] = True
            continue
        s = now[sid]
        name = _free_name(s, {key(x["subj"]) for x in rows if x is not r and not x.get("gone")})
        classes = r["classes"] if r["own"] else _classes(s)
        if (name, classes) != (r["subj"], r["classes"]):
            db.execute("UPDATE lesson_courses SET subj = ?, classes = ? WHERE id = ?", (name, json.dumps(classes, ensure_ascii=False), r["id"]))
            r.update(subj=name, classes=classes)
    rows = [r for r in rows if not r.get("gone")]

    # 4) 아직 진도표가 없는 과목은 만듦
    have = {want.get(r["id"]) for r in rows} | covered
    taken = {key(r["subj"]) for r in rows}
    n = len(rows)
    for s in subs:
        if s["id"] in have or n >= lessons.MAX_COURSES or _hidden_match(db, s):
            continue
        name = _free_name(s, taken)
        taken.add(key(name))
        cid = db.execute("INSERT INTO lesson_courses(subj, title, classes, ord, created) "
                         "VALUES(?, '', ?, (SELECT COALESCE(MAX(ord), -1) + 1 FROM lesson_courses), ?)",
                         (name, json.dumps(_classes(s), ensure_ascii=False), date.today().isoformat()))
        db.execute("INSERT INTO lesson_subjects(course_id, subject_id, made, own) VALUES(?, ?, 1, 0)", (cid, s["id"]))
        n += 1


# ---------------------------------------------------------------- 읽기·고치기 (lessons.py 가 부름)
def of(db, cid):
    """이 진도표가 이어진 평가 과목 {id, name, made} 또는 None. 이름은 평가 메뉴의 지금 이름."""
    return db.one("SELECT s.id, s.name, l.made FROM lesson_subjects l JOIN eval_subject s ON s.id = l.subject_id WHERE l.course_id = ?", (cid,))


def subject_for(db, course):
    """진도표 과목 → 평가 과목 {id, name, …} 또는 None. 아직 맞추기(sync) 전이면 이름이 같은 이번 학기 과목 하나.
    시간표·채점·세특처럼 [수업] 밖에서 같은 과목을 볼 때도 이것을 쓴다(course = lessons.course)."""
    if course.get("subject"):
        return course["subject"]
    if not db.one("SELECT 1 FROM eval_subject LIMIT 1"):
        return None
    same = _same_name(course["subj"], course["classes"], evalterm.subjects_in(db, *evalplan.current_term()))
    return same[0] if len(same) == 1 else None


def title(db, row, sub):
    """보이는 이름: 선생님이 적은 이름 > 계획서 과목 이름 > 시간표 이름. 한 과목에 진도표가 여럿('물리A'·'물리B')이면 시간표 이름으로 가림."""
    if row["title"] or not sub or sub["made"]:
        return row["title"] or row["subj"]
    many = db.one("SELECT COUNT(*) AS n FROM lesson_subjects WHERE subject_id = ?", (sub["id"],))["n"] > 1
    return row["subj"] if many else sub["name"]


def keep_own(db, cid):
    """반을 [수업] 에서 직접 고쳤으면 그 뒤로 계획서의 반을 따라가지 않음."""
    db.execute("UPDATE lesson_subjects SET own = 1 WHERE course_id = ?", (cid,))


def off(db):
    """선생님이 [수업] 에서 지운 이번 학기 과목 — [+ 과목] 에서 되살리는 칩."""
    have = {r["subject_id"] for r in db.query("SELECT subject_id FROM lesson_subjects")}
    if not db.get_meta("lesson_hidden"):
        return []
    return [{"id": s["id"], "name": s["name"]} for s in evalterm.subjects_in(db, *evalplan.current_term())
            if s["id"] not in have and _hidden_match(db, s)]


def back(db, sid):
    """지운 과목 되살리기 → 진도표 번호."""
    s = db.one("SELECT id, name, grade, classes FROM eval_subject WHERE id = ?", (sid,))
    lessons._need(s, "평가 메뉴에 없는 과목입니다")
    unhide(db, s)
    lessons.sync_from_timetable(db)
    r = db.one("SELECT course_id FROM lesson_subjects WHERE subject_id = ?", (sid,))
    lessons._need(r, "이번 학기 평가계획서에 없는 과목입니다")
    return r["course_id"]


def unhide(db, s):
    for k in _hidden_match(db, s):
        lessons._unhide(db, k, ["*"])


def unhide_name(db, name):
    """[+ 과목] 에 지운 과목 이름을 다시 적었을 때."""
    for s in evalplan.list_subjects(db):
        if key(s["name"]) == key(name):
            unhide(db, s)
