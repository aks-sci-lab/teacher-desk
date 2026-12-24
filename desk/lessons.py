"""수업 진도표 (R1, 선생님 2026-12-07 '전자칠판 화면·진도까지', 12-09 "수업별 진도표").

한 과목 진도 묶음(lesson_courses) = 그 과목을 듣는 반들 + 차시 줄(lesson_steps) + 차시마다 수업 자료 링크(lesson_links).
반별 진도(lesson_done)는 '그 반이 어느 차시를 끝냈나'만 적는다. 과목에서 반을 빼도 그 반 기록은 남겨 두고 안 보이게만 한다
(반을 다시 적으면 돌아옴, 2026-12-24).

- 학생 이름·번호 같은 개인정보는 한 칸도 없다. 뒤 단계(R3 전자칠판)는 이 표 그대로를 선생님 클라우드에 올리므로
  여기에 학생 정보를 더하지 않는다(DESIGN.md '수업 진도표').
- 과목·반은 내 시간표에서 저절로 만든다(교사 설정 최소). 시간표가 없으면 과목·반을 직접 적는다.
- 자료 링크는 http(s) 주소만. 서버가 그 주소에 접속하지 않는다(제목은 주소로 짐작하거나 선생님이 고침).
"""

import json
import re
from datetime import date
from urllib.parse import urlparse, parse_qs

from .tsvtext import one_line_cells

SCHEMA = """
CREATE TABLE IF NOT EXISTS lesson_courses (
    id INTEGER PRIMARY KEY,
    subj TEXT NOT NULL,                 -- 시간표의 과목 이름 (시간표 칸과 잇는 열쇠)
    title TEXT NOT NULL DEFAULT '',     -- 보이는 이름 (비면 과목 이름)
    classes TEXT NOT NULL DEFAULT '[]', -- 반 목록 JSON ["2-1","2-3"]
    ord INTEGER NOT NULL DEFAULT 0,
    created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lesson_steps (
    id INTEGER PRIMARY KEY,
    course_id INTEGER NOT NULL REFERENCES lesson_courses(id) ON DELETE CASCADE,
    ord INTEGER NOT NULL,
    unit TEXT NOT NULL DEFAULT '',      -- 단원
    title TEXT NOT NULL DEFAULT ''      -- 차시 내용
);
CREATE INDEX IF NOT EXISTS lesson_steps_course ON lesson_steps(course_id, ord);
CREATE TABLE IF NOT EXISTS lesson_links (
    id INTEGER PRIMARY KEY,
    step_id INTEGER NOT NULL REFERENCES lesson_steps(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'web',   -- web / doc / sheet / slide / drive / video / form
    ord INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS lesson_links_step ON lesson_links(step_id);
CREATE TABLE IF NOT EXISTS lesson_done (
    course_id INTEGER NOT NULL REFERENCES lesson_courses(id) ON DELETE CASCADE,
    cls TEXT NOT NULL,
    step_id INTEGER NOT NULL REFERENCES lesson_steps(id) ON DELETE CASCADE,
    done_on TEXT NOT NULL,              -- YYYY-MM-DD
    PRIMARY KEY (course_id, cls, step_id)
);
"""

MAX_COURSES = 30
MAX_STEPS = 200
MAX_LINKS = 12
MAX_CLASSES = 20


class LessonError(Exception):
    pass


def _need(cond, msg):
    if not cond:
        raise LessonError(msg)


def ensure_schema(db):
    if getattr(db, "_lessons_schema", False):
        return
    with db.lock:
        db.conn.execute("PRAGMA foreign_keys = ON")
        db.conn.executescript(SCHEMA)
        db.conn.commit()
    try:
        db._lessons_schema = True
    except AttributeError:
        pass


# ---------------------------------------------------------------- 반 이름
def class_key(value):
    """'2-3'·'2학년 3반'·'203' → '2-3'. 반 모양이 아니면 앞뒤 빈칸만 뺀 글(선택 과목 '물리A' 같은 반 이름도 받음)."""
    text = re.sub(r"\s+", "", str(value or ""))
    m = re.fullmatch(r"(\d{1,2})(?:-|학년)(\d{1,2})반?", text)
    if m and all(int(x) > 0 for x in m.groups()):
        return "-".join(str(int(x)) for x in m.groups())
    if re.fullmatch(r"\d{3}", text) and int(text[0]) and int(text[1:]):
        return f"{int(text[0])}-{int(text[1:])}"
    return text[:20]


def _sort_classes(classes):
    def key(c):
        m = re.fullmatch(r"(\d+)-(\d+)", c)
        return (0, int(m.group(1)), int(m.group(2)), "") if m else (1, 0, 0, c)
    return sorted(dict.fromkeys(c for c in classes if c), key=key)


def clean_classes(raw):
    _need(isinstance(raw, list) and len(raw) <= MAX_CLASSES, f"반은 {MAX_CLASSES}개까지입니다")
    _need(all(isinstance(c, str) for c in raw), "반 이름이 잘못되었습니다")
    return _sort_classes(class_key(c) for c in raw)


# ---------------------------------------------------------------- 시간표에서 과목·반
def my_subjects(db):
    """내 시간표의 과목 → 반 목록. 시간표·'나'가 없으면 {}."""
    tt = db.get_meta("timetable")
    me = db.get_meta("timetable_me")
    if not tt or me is None or not (0 <= me < len(tt.get("teachers") or [])):
        return {}
    out = {}
    for l in tt["teachers"][me]["lessons"].values():
        subj = (l.get("subj") or "").strip()
        if not subj or l.get("locked"):
            continue
        cls = class_key(l.get("cls"))
        if cls:
            out.setdefault(subj, set()).add(cls)
    return {s: _sort_classes(c) for s, c in sorted(out.items())}


def sync_from_timetable(db):
    """시간표에 있는데 진도표에 없는 과목을 저절로 만든다(반도 시간표대로). 이미 있는 과목에 새 반이 생기면 더함.
    선생님이 지운 반·과목은 다시 살리지 않으려고 meta 'lesson_hidden' 을 본다."""
    ensure_schema(db)
    subs = my_subjects(db)
    if not subs:
        return 0
    hidden = db.get_meta("lesson_hidden") or {}
    made = 0
    have = {r["subj"]: r for r in db.query("SELECT id, subj, classes FROM lesson_courses")}
    for subj, classes in subs.items():
        drop = set(hidden.get(subj) or [])
        if "*" in drop:
            continue
        want = [c for c in classes if c not in drop]
        if subj in have:
            cur = json.loads(have[subj]["classes"] or "[]")
            add = [c for c in want if c not in cur]
            if add:
                db.execute("UPDATE lesson_courses SET classes = ? WHERE id = ?",
                           (json.dumps(_sort_classes(cur + add), ensure_ascii=False), have[subj]["id"]))
            continue
        if len(have) + made >= MAX_COURSES:
            break
        db.execute("INSERT INTO lesson_courses(subj, title, classes, ord, created) VALUES(?, '', ?, ?, ?)",
                   (subj, json.dumps(want, ensure_ascii=False), len(have) + made, date.today().isoformat()))
        made += 1
    return made


def _hide(db, subj, classes):
    hidden = db.get_meta("lesson_hidden") or {}
    cur = set(hidden.get(subj) or [])
    cur.update(classes)
    hidden[subj] = sorted(cur)
    db.set_meta("lesson_hidden", hidden)


def _unhide(db, subj, classes):
    hidden = db.get_meta("lesson_hidden") or {}
    if subj in hidden:
        hidden[subj] = [c for c in hidden[subj] if c not in classes and c != "*"]
        if not hidden[subj]:
            hidden.pop(subj)
        db.set_meta("lesson_hidden", hidden)


# ---------------------------------------------------------------- 자료 링크
def link_kind(url):
    u = urlparse(url)
    host, path = (u.hostname or "").lower(), u.path
    if host == "docs.google.com":
        for k, name in (("/document/", "doc"), ("/spreadsheets/", "sheet"), ("/presentation/", "slide"), ("/forms/", "form")):
            if path.startswith(k):
                return name
    if host == "drive.google.com":
        return "drive"
    if host.endswith("youtube.com") or host == "youtu.be":
        return "video"
    return "web"


KIND_NAMES = {"doc": "구글 문서", "sheet": "구글 시트", "slide": "구글 슬라이드", "form": "구글 설문",
              "drive": "드라이브 파일", "video": "영상", "web": "웹 자료"}


def clean_url(url):
    _need(isinstance(url, str), "주소가 잘못되었습니다")
    url = url.strip()
    _need(len(url) <= 2000, "주소가 너무 깁니다")
    u = urlparse(url)
    _need(u.scheme in ("http", "https") and u.hostname, "http 나 https 로 시작하는 주소만 붙일 수 있어요")
    return url


def guess_title(url):
    """주소만 보고 짐작한 이름 (인터넷에 접속하지 않음)."""
    kind = link_kind(url)
    u = urlparse(url)
    if kind == "video":
        return "영상"
    if kind == "web":
        tail = [p for p in u.path.split("/") if p]
        name = tail[-1] if tail else ""
        return (u.hostname or "") + (f" · {name[:40]}" if name and not parse_qs(u.query) else "")
    return KIND_NAMES[kind]


# ---------------------------------------------------------------- 차시 붙여 넣기
UNIT_PATTERNS = (
    (re.compile(r"^\[(.+)\]$"), 1),                                   # [1. 물질의 규칙성]
    (re.compile(r"^#+\s*(.+)$"), 1),                                   # # 1단원
    (re.compile(r"^((?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+)[.)]\s*.+)$"), 1),        # Ⅰ. 물질의 규칙성
    (re.compile(r"^(\d+\s*단원.*)$"), 1),                               # 1단원 물질
    (re.compile(r"^(?:대|중)단원\s*[:：]?\s*(.+)$"), 1),                 # 대단원: 물질
)


HEAD_WORDS = {"단원", "대단원", "중단원", "소단원", "차시", "번호", "주", "주차", "시기", "월", "날짜", "수업 내용", "학습 내용", "내용", "주제",
              "학습 주제", "차시 내용", "수업 주제", "성취기준", "비고", "평가", "학습 목표", "목표", "교과서", "쪽",
              "교과서 쪽", "쪽수", "페이지", "시간", "교시", "요일", "일자", "수업일", "수업 날짜", "날짜·시간", "시수"}
# 12-23 검토: 날짜·시간·교시·쪽 칸은 단원·차시가 아님(예: '3/4', '2026-03-04', '3월 4일(화)', '2교시', '9:00', 'p.12', '12~15쪽')
NOT_TEXT_CELL = re.compile(
    r"\d+(?:\s*차시)?|\d+\s*~\s*\d+\s*(?:쪽|p)?"
    r"|\d{1,4}\s*[./-]\s*\d{1,2}(?:\s*[./-]\s*\d{1,2})?\.?(?:\s*\(?[월화수목금토일]\)?)?"
    r"|\d{1,2}\s*월\s*\d{1,2}\s*일?(?:\s*\(?[월화수목금토일]\)?)?"
    r"|\d+\s*교시|\d{1,2}\s*:\s*\d{2}(?:\s*~\s*\d{1,2}\s*:\s*\d{2})?"
    r"|(?:p\.?|쪽)\s*\d+(?:\s*~\s*\d+)?|\d+(?:\s*~\s*\d+)?\s*(?:쪽|p)"
    r"|\(?[월화수목금토일]\)?(?:요일)?", re.I)


def _head_cell(c):
    return re.sub(r"\s+", " ", c).strip() in HEAD_WORDS


def _unit_of(line):
    for pat, g in UNIT_PATTERNS:
        m = pat.match(line)
        if m:
            return m.group(g).strip()[:80]
    return None


def parse_lines(text):
    """여러 줄 글 → [(단원, 차시 내용)].
    - '# 단원' · '[단원]' · 'Ⅰ. 단원' · '1단원 …' 줄은 단원 머리(다음 줄들의 단원)
    - 엑셀에서 붙여 넣은 '단원<탭>차시' 는 두 칸으로, 칸이 셋 이상이면 숫자만 있는 칸(차시 번호)을 빼고 앞 두 칸
    - 앞의 '1.'·'3차시'·'- ' 같은 번호는 뺌"""
    _need(isinstance(text, str) and len(text) <= 20000, "붙여 넣은 글이 너무 깁니다")
    unit, out = "", []
    for raw in one_line_cells(text).splitlines():
        line = raw.strip()
        if not line:
            continue
        if "\t" in line and all(_head_cell(c) for c in line.split("\t") if c.strip()):
            continue   # 12-10 점검 고-8: 표 머리줄(단원 | 차시 | 수업 내용)은 차시가 아님
        if "\t" in line:
            cells = [c.strip() for c in line.split("\t")]
            cells = [c for c in cells if c and not NOT_TEXT_CELL.fullmatch(c)]
            if not cells:
                continue
            if len(cells) >= 2:
                if cells[0]:
                    unit = cells[0][:80]
                out.append((unit, cells[1][:200]))
                continue
            line = cells[0]
        u = _unit_of(line)
        if u:
            unit = u
            continue
        line = re.sub(r"^(?:[-·•*]\s*|\d+\s*(?:차시|[.)])\s*[:：.]?\s*)", "", line).strip()
        if line:
            out.append((unit, line[:200]))
    return out


# ---------------------------------------------------------------- 읽기
def _course_row(db, cid):
    r = db.one("SELECT * FROM lesson_courses WHERE id = ?", (cid,))
    _need(r, "없는 과목입니다")
    return r


def course(db, cid):
    r = _course_row(db, cid)
    steps = db.query("SELECT id, ord, unit, title FROM lesson_steps WHERE course_id = ? ORDER BY ord, id", (cid,))
    links = {}
    if steps:
        for l in db.query("SELECT l.id, l.step_id, l.title, l.url, l.kind FROM lesson_links l "
                          "JOIN lesson_steps s ON s.id = l.step_id WHERE s.course_id = ? ORDER BY l.ord, l.id", (cid,)):
            links.setdefault(l["step_id"], []).append({k: l[k] for k in ("id", "title", "url", "kind")})
    classes = json.loads(r["classes"] or "[]")
    done = {c: {} for c in classes}
    for d in db.query("SELECT cls, step_id, done_on FROM lesson_done WHERE course_id = ?", (cid,)):
        if d["cls"] in done:   # 뺀 반의 기록은 남아 있어도 화면·전자칠판에 안 나감
            done[d["cls"]][d["step_id"]] = d["done_on"]
    for i, s in enumerate(steps):
        s["no"] = i + 1
        s["links"] = links.get(s["id"], [])
    nxt = {c: next_step(steps, done.get(c) or {}) for c in classes}
    skip = {c: skipped_steps(steps, done.get(c) or {}) for c in classes}
    return {"id": r["id"], "subj": r["subj"], "title": r["title"] or r["subj"], "classes": classes,
            "steps": steps, "done": done, "next": nxt, "skipped": skip}


def next_step(steps, done):
    """그 반의 다음 차시 = 아직 안 한 차시 가운데 가장 앞(12-10 점검 정할 것 라 — 가운데만 ✓ 해도 건너뛴 차시가 다음). 다 했으면 None."""
    return next((s["id"] for s in steps if s["id"] not in done), None)


def skipped_steps(steps, done):
    """건너뛴 차시: 끝낸 마지막 차시보다 앞인데 안 한 것 (화면에 '건너뜀' 표시)."""
    last = max((i for i, s in enumerate(steps) if s["id"] in done), default=-1)
    return [s["id"] for s in steps[:max(last, 0)] if s["id"] not in done]


def all_courses(db):
    ensure_schema(db)
    sync_from_timetable(db)
    ids = [r["id"] for r in db.query("SELECT id FROM lesson_courses ORDER BY ord, id")]
    return [course(db, i) for i in ids]


def slot_map(db, courses=None):
    """시간표 칸·브리핑 '오늘 수업' 에 띄울 '다음 차시' : {'과목|반': {course, step, no, title, links}} (반은 class_key).
    step·links 는 브리핑 수업 작은 창의 [N차시 했어요]·자료 열기용 (12-09 학사), done_today 는 오늘 체크했는지."""
    ensure_schema(db)
    out = {}
    today = date.today().isoformat()
    for c in all_courses(db) if courses is None else courses:
        by_id = {s["id"]: s for s in c["steps"]}
        for cls in c["classes"]:
            sid = c["next"].get(cls)
            s = by_id.get(sid)
            out[f"{c['subj']}|{cls}"] = {"course": c["id"], "step": sid if s else None, "no": s["no"] if s else None,
                                         "title": s["title"] if s else "", "total": len(c["steps"]),
                                         "links": (s.get("links") or [])[:3] if s else [],
                                         "done": len(c["done"].get(cls) or {}),
                                         # 브리핑 '오늘 남은 것'·'방금 끝난 수업 ✓' (12-21 B5): 오늘 이 반 진도를 체크했나
                                         "done_today": today in (c["done"].get(cls) or {}).values()}
    return out


# ---------------------------------------------------------------- 고치기
def add_course(db, subj, classes, title=""):
    ensure_schema(db)
    subj = (subj or "").strip()[:40]
    _need(subj, "과목 이름을 적어 주세요")
    _need(db.one("SELECT COUNT(*) n FROM lesson_courses")["n"] < MAX_COURSES, f"과목은 {MAX_COURSES}개까지입니다")
    _need(not db.one("SELECT id FROM lesson_courses WHERE subj = ?", (subj,)), "이미 있는 과목입니다")
    classes = clean_classes(classes)
    _unhide(db, subj, ["*"] + classes)
    n = db.one("SELECT COALESCE(MAX(ord), -1) + 1 n FROM lesson_courses")["n"]
    return db.execute("INSERT INTO lesson_courses(subj, title, classes, ord, created) VALUES(?, ?, ?, ?, ?)",
                      (subj, (title or "").strip()[:60], json.dumps(classes, ensure_ascii=False), n, date.today().isoformat()))


def update_course(db, cid, title=None, classes=None):
    """이름·반 바꾸기. 돌려주는 값: 진도 체크를 남겨 둔 채 뺀 반(gone)과 체크가 돌아온 반(back) {반: 체크 수}."""
    r = _course_row(db, cid)
    out = {"gone": {}, "back": {}}
    if title is not None:
        _need(isinstance(title, str), "이름이 잘못되었습니다")
        db.execute("UPDATE lesson_courses SET title = ? WHERE id = ?", (title.strip()[:60], cid))
    if classes is not None:
        new = clean_classes(classes)
        old = json.loads(r["classes"] or "[]")
        gone = [c for c in old if c not in new]
        marks = {d["cls"]: d["n"] for d in db.query(
            "SELECT cls, COUNT(*) AS n FROM lesson_done WHERE course_id = ? GROUP BY cls", (cid,))}
        out = {"gone": {c: marks.get(c, 0) for c in gone},
               "back": {c: marks[c] for c in new if c not in old and c in marks}}
        if gone:
            _hide(db, r["subj"], gone)        # 시간표에서 다시 저절로 들어오지 않게. 진도 체크(lesson_done)는 지우지 않음
        _unhide(db, r["subj"], new)
        db.execute("UPDATE lesson_courses SET classes = ? WHERE id = ?", (json.dumps(new, ensure_ascii=False), cid))
    return out


def delete_course(db, cid):
    r = _course_row(db, cid)
    _hide(db, r["subj"], ["*"])
    db.execute("DELETE FROM lesson_courses WHERE id = ?", (cid,))


def add_steps(db, cid, rows, after=None):
    """rows=[(단원, 내용)] 를 after 차시 뒤(없으면 맨 끝)에 넣고 새 id 목록."""
    _course_row(db, cid)
    steps = db.query("SELECT id FROM lesson_steps WHERE course_id = ? ORDER BY ord, id", (cid,))
    _need(rows, "넣을 차시가 없습니다")
    _need(len(steps) + len(rows) <= MAX_STEPS, f"차시는 {MAX_STEPS}개까지입니다")
    ids = [s["id"] for s in steps]
    pos = ids.index(after) + 1 if after in ids else len(ids)
    new = []
    for unit, title in rows:
        new.append(db.execute("INSERT INTO lesson_steps(course_id, ord, unit, title) VALUES(?, 0, ?, ?)",
                              (cid, (unit or "").strip()[:80], (title or "").strip()[:200])))
    _renumber(db, ids[:pos] + new + ids[pos:])
    return new


def _renumber(db, ids):
    with db.lock, db.conn:
        for i, sid in enumerate(ids):
            db.conn.execute("UPDATE lesson_steps SET ord = ? WHERE id = ?", (i, sid))


def _step_row(db, sid):
    r = db.one("SELECT * FROM lesson_steps WHERE id = ?", (sid,))
    _need(r, "없는 차시입니다")
    return r


def update_step(db, sid, unit=None, title=None):
    _step_row(db, sid)
    if unit is not None:
        _need(isinstance(unit, str), "단원이 잘못되었습니다")
        db.execute("UPDATE lesson_steps SET unit = ? WHERE id = ?", (unit.strip()[:80], sid))
    if title is not None:
        _need(isinstance(title, str), "차시 내용이 잘못되었습니다")
        db.execute("UPDATE lesson_steps SET title = ? WHERE id = ?", (title.strip()[:200], sid))


def delete_step(db, sid):
    """지운 차시를 되살릴 수 있게 지운 내용을 돌려줌."""
    r = _step_row(db, sid)
    links = db.query("SELECT title, url, kind FROM lesson_links WHERE step_id = ? ORDER BY ord, id", (sid,))
    done = db.query("SELECT cls, done_on FROM lesson_done WHERE step_id = ?", (sid,))
    slides = db.one("SELECT id FROM lesson_slides WHERE step_id = ?", (sid,))   # 슬라이드 원고는 남고 차시 번호만 비므로 되살릴 때 다시 잇게 적어 둠
    book = db.one("SELECT book, pages FROM lesson_book_picks WHERE step_id = ?", (sid,))   # 고른 교과서 쪽
    plan = db.one("SELECT plan FROM lesson_slide_drafts WHERE step_id = ?", (sid,))   # AI 원고에서 고른 것(가린 문제 등)
    ids = [s["id"] for s in db.query("SELECT id FROM lesson_steps WHERE course_id = ? ORDER BY ord, id", (r["course_id"],))]
    from . import lessoncard, lessonevals   # 저쪽이 이 파일을 씀
    card = lessoncard.get(db, sid)
    evals = lessonevals.shift(db, r["course_id"], sid, next(iter(ids[ids.index(sid) + 1:]), None))   # 이 차시 앞의 평가 줄은 다음 차시 앞으로
    db.execute("DELETE FROM lesson_steps WHERE id = ?", (sid,))
    _renumber(db, [i for i in ids if i != sid])
    return {"course_id": r["course_id"], "pos": ids.index(sid), "unit": r["unit"], "title": r["title"],
            "links": links, "done": done, "slides": slides["id"] if slides else None, "book": dict(book) if book else None, "evals": evals, "card": card, "plan": plan["plan"] if plan else None}


def restore_step(db, saved):
    """delete_step 이 돌려준 것으로 같은 자리에 되살림. (새 차시 id, 되살리지 못한 자료 수)."""
    _need(isinstance(saved, dict), "되살릴 차시가 잘못되었습니다")
    cid = saved.get("course_id")
    _need(isinstance(cid, int), "되살릴 차시가 잘못되었습니다")
    _course_row(db, cid)
    ids = [s["id"] for s in db.query("SELECT id FROM lesson_steps WHERE course_id = ? ORDER BY ord, id", (cid,))]
    pos = saved.get("pos") if isinstance(saved.get("pos"), int) else len(ids)
    after = ids[pos - 1] if 0 < pos <= len(ids) else None
    if pos <= 0 and ids:
        sid = add_steps(db, cid, [(str(saved.get("unit") or ""), str(saved.get("title") or ""))])[0]
        _renumber(db, [sid] + ids)
    else:
        sid = add_steps(db, cid, [(str(saved.get("unit") or ""), str(saved.get("title") or ""))], after=after)[0]
    from . import lessoncard, lessonevals
    lessonevals.anchor(db, cid, sid, saved.get("evals"))
    if isinstance(saved.get("card"), dict):
        lessoncard.save(db, sid, saved["card"])
    lost = 0
    for l in (saved.get("links") or [])[:MAX_LINKS]:
        try:   # 12-23 고침: 업무 폴더 파일(kind 'file')은 add_link(http 만 받음)로 되살리면 말없이 사라졌음
            if not isinstance(l, dict):
                raise LessonError("자료가 잘못되었습니다")
            if l.get("kind") == "file":
                add_file(db, sid, l.get("url"), l.get("title") or "")
            else:
                add_link(db, sid, l.get("url"), l.get("title") or "")
        except LessonError:
            lost += 1
    for d in saved.get("done") or []:   # 지금 뺀 반의 체크도 되살림(반을 다시 적으면 보이게)
        if isinstance(d, dict) and d.get("cls") and d["cls"] == class_key(d["cls"]) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(d.get("done_on") or "")):
            db.execute("INSERT OR REPLACE INTO lesson_done(course_id, cls, step_id, done_on) VALUES(?, ?, ?, ?)",
                       (cid, d["cls"], sid, d["done_on"]))
    if isinstance(saved.get("slides"), int):   # 그사이 다른 차시에 붙였으면 그대로 둠
        db.execute("UPDATE lesson_slides SET step_id = ? WHERE id = ? AND step_id IS NULL", (sid, saved["slides"]))
    b = saved.get("book")
    if isinstance(b, dict) and re.fullmatch(r"[0-9a-f]{16}", str(b.get("book"))) and re.fullmatch(r"\[\d+(, \d+)*\]", str(b.get("pages"))):
        db.execute("INSERT INTO lesson_book_picks(step_id, book, pages) VALUES(?, ?, ?)", (sid, b["book"], b["pages"]))
    if isinstance(saved.get("plan"), str):
        from . import slidedraft   # 저쪽이 이 파일을 씀
        slidedraft.restore_plan(db, sid, saved["plan"])
    return sid, lost


def move_step(db, sid, before, evals=None):
    """끌어 놓기: sid 차시를 before 차시 앞으로(before 가 None 이면 맨 끝). evals: 놓은 자리 바로 위에 있던 평가 줄 번호들(차시와 평가 사이로 놓을 때)."""
    r = _step_row(db, sid)
    ids = [s["id"] for s in db.query("SELECT id FROM lesson_steps WHERE course_id = ? ORDER BY ord, id", (r["course_id"],))]
    _need(before is None or (before in ids and before != sid), "놓을 자리가 잘못되었습니다")
    from . import lessonevals
    lessonevals.shift(db, r["course_id"], sid, next(iter(ids[ids.index(sid) + 1:]), None))   # 앞에 있던 평가 줄은 제자리에
    ids.remove(sid)
    if before is None:
        ids.append(sid)
    else:
        ids.insert(ids.index(before), sid)
    _renumber(db, ids)
    lessonevals.anchor(db, r["course_id"], sid, evals)


def add_link(db, sid, url, title=""):
    _step_row(db, sid)
    url = clean_url(url)
    n = db.one("SELECT COUNT(*) n FROM lesson_links WHERE step_id = ?", (sid,))["n"]
    _need(n < MAX_LINKS, f"한 차시에 자료는 {MAX_LINKS}개까지입니다")
    _need(not db.one("SELECT id FROM lesson_links WHERE step_id = ? AND url = ?", (sid, url)), "이미 붙인 자료입니다")
    title = (title or "").strip()[:120] if isinstance(title, str) else ""
    return db.execute("INSERT INTO lesson_links(step_id, title, url, kind, ord) VALUES(?, ?, ?, ?, ?)",
                      (sid, title or guess_title(url), url, link_kind(url), n))


def clean_path(rel):
    """업무 폴더 안 파일 자리(앞 폴더 기준 상대 경로)만 — 절대 경로·드라이브·'..' 는 막음. 파일은 옮기지 않고 자리만 기억(R5)."""
    _need(isinstance(rel, str) and rel.strip(), "파일 자리가 잘못되었습니다")
    rel = rel.strip().replace("\\", "/")
    parts = [p for p in rel.split("/") if p not in ("", ".")]
    _need(len(rel) <= 500 and parts and not rel.startswith("/") and ":" not in rel and ".." not in parts,
          "업무 폴더 안 파일만 붙일 수 있어요")
    return "/".join(parts)


def add_file(db, sid, rel, title=""):
    """차시에 업무 폴더 파일 붙이기(R5, 흐름 검토 '수업 가'): 파일은 그대로, 자리(상대 경로)만 lesson_links 에 kind='file'."""
    _step_row(db, sid)
    rel = clean_path(rel)
    n = db.one("SELECT COUNT(*) n FROM lesson_links WHERE step_id = ?", (sid,))["n"]
    _need(n < MAX_LINKS, f"한 차시에 자료는 {MAX_LINKS}개까지입니다")
    _need(not db.one("SELECT id FROM lesson_links WHERE step_id = ? AND url = ?", (sid, rel)), "이미 붙인 자료입니다")
    title = (title or "").strip()[:120] if isinstance(title, str) else ""
    return db.execute("INSERT INTO lesson_links(step_id, title, url, kind, ord) VALUES(?, ?, ?, 'file', ?)",
                      (sid, title or rel.rsplit("/", 1)[-1][:120], rel, n))


def update_link(db, lid, title):
    _need(db.one("SELECT id FROM lesson_links WHERE id = ?", (lid,)), "없는 자료입니다")
    _need(isinstance(title, str) and title.strip(), "자료 이름을 적어 주세요")
    db.execute("UPDATE lesson_links SET title = ? WHERE id = ?", (title.strip()[:120], lid))


def delete_link(db, lid):
    r = db.one("SELECT step_id, title, url, kind FROM lesson_links WHERE id = ?", (lid,))
    _need(r, "없는 자료입니다")
    db.execute("DELETE FROM lesson_links WHERE id = ?", (lid,))
    return r


def mark(db, cid, cls, sid, mode="upto", day=None):
    """진도 체크.
    - upto: 그 반이 sid 차시까지 했다(앞 차시도 모두 ✓, 뒤 차시 ✓ 는 지움). 이미 마지막 ✓ 였으면 그 칸만 지움(한 칸 되돌리기).
    - done: '했어요' 단추·빈칸·전자칠판. sid 차시까지 ✓, 뒤 차시 ✓ 는 그대로, 이미 ✓ 여도 안 풀림 (12-24).
    - toggle: 그 칸 하나만 켜고 끄기(건너뛴 차시).
    돌려주는 값: 바뀌기 전 그 반 기록(되돌리기용)."""
    c = _course_row(db, cid)
    classes = json.loads(c["classes"] or "[]")
    _need(cls in classes, "이 과목에 없는 반입니다")
    steps = db.query("SELECT id FROM lesson_steps WHERE course_id = ? ORDER BY ord, id", (cid,))
    ids = [s["id"] for s in steps]
    _need(sid in ids, "없는 차시입니다")
    day = day or date.today().isoformat()
    before = {d["step_id"]: d["done_on"] for d in db.query(
        "SELECT step_id, done_on FROM lesson_done WHERE course_id = ? AND cls = ?", (cid, cls))}
    after = dict(before)
    if mode == "toggle":
        if after.pop(sid, None) is None:
            after[sid] = day
    elif mode == "done":
        after = {**dict.fromkeys(ids[:ids.index(sid) + 1], day), **before}
    else:
        _need(mode == "upto", "체크 방법이 잘못되었습니다")
        i = ids.index(sid)
        last = max((ids.index(s) for s in before), default=-1)
        if last == i and sid in before:
            after.pop(sid)
        else:
            after = {s: before.get(s, day) for s in ids[:i + 1]}
    set_done(db, cid, cls, after)
    return {str(k): v for k, v in before.items()}


def set_done(db, cid, cls, done):
    """그 반 기록을 통째로 바꿈 (되돌리기에도 씀). done={step_id: 'YYYY-MM-DD'}"""
    c = _course_row(db, cid)
    _need(cls in json.loads(c["classes"] or "[]"), "이 과목에 없는 반입니다")
    ids = {s["id"] for s in db.query("SELECT id FROM lesson_steps WHERE course_id = ?", (cid,))}
    clean = {}
    for k, v in (done or {}).items():
        k = int(k) if isinstance(k, str) and k.isdigit() else k
        if k in ids and isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
            clean[k] = v
    with db.lock, db.conn:
        db.conn.execute("DELETE FROM lesson_done WHERE course_id = ? AND cls = ?", (cid, cls))
        db.conn.executemany("INSERT INTO lesson_done(course_id, cls, step_id, done_on) VALUES(?, ?, ?, ?)",
                            [(cid, cls, k, v) for k, v in clean.items()])
