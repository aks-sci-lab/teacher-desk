"""전체 명렬의 학년도 (2026-12-28 업무 잇기 검토 4: 3월에 새 명렬을 올리면 지난 평가의 학생 이름이 새 학생으로 바뀌었음).

- 지금 쓰는 명렬은 전처럼 exam_kv 'ROSTER' 하나. 줄마다 학년도 y 가 붙고, 새 명렬로 바뀌면 앞 명렬은 roster_past 로 옮겨 둠.
- 평가는 그 평가 학년도(desk/evalyear.py)의 명렬만 읽음(rows). 학년도를 주지 않으면 지금 명렬.
- 학년도를 적기 전에 올린 명렬(y 없음)은 짐작으로 채우지 않음: 마지막으로 저장한 학년도(u)까지의 평가에는 전처럼 쓰고,
  그 뒤 학년도 평가에는 쓰지 않음. 선생님이 전체 명렬 창에서 학년도를 고르면 그때 적힘(set_year).
- 채점 앱처럼 'ROSTER' 를 통째로 쓰는 길도 있어, 앞 명렬 옮기기는 저장 한 곳(examstore.apply → keep)에서 함.
- 고치거나 지운 명렬은 30일 동안 되돌릴 수 있음(undo). 이름은 이 PC 에만, 기록에는 수만.
"""

import json
from datetime import datetime, timedelta

from . import schoolyear

WHERE = "dbn = 'essay-grader' AND store = 'k' AND key = 'ROSTER' AND kind = 'json'"
KEEP_DAYS = 30
CLASS_META = "roster_class"   # 우리 반 명단이 어느 학년도·학년·반 것인지 {year(모르면 null), g, ban}


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def digits(v):
    try:
        return int("".join(c for c in str(v or "") if c.isdigit()) or 0)
    except ValueError:
        return 0


def _load(text):
    try:
        data = json.loads(text or "[]")
    except ValueError:
        return []
    return [r for r in data if isinstance(r, dict)] if isinstance(data, list) else []


def clean(rows):
    """명렬 줄 → 쓸 수 있는 줄 [{g, ban, no, name}] (학번 5자리만 있는 줄도, 겹친 자리는 앞의 것)."""
    out, seen = [], set()
    for r in rows:
        name = str(r.get("name") or "").strip()
        g, ban, no = digits(r.get("g")), digits(r.get("ban")), digits(r.get("no"))
        sid = str(r.get("id") or "")
        if len(sid) == 5 and sid.isdigit():   # 학번 5자리(학년·반 2·번호 2)
            g, ban, no = g or int(sid[0]), ban or int(sid[1:3]), no or int(sid[3:])
        if name and g and ban and (g, ban, no) not in seen:
            seen.add((g, ban, no))
            out.append({"g": g, "ban": ban, "no": no or None, "name": name[:30]})
    return out


def _grade(r):
    sid = str(r.get("id") or "")
    return digits(r.get("g")) or (int(sid[0]) if len(sid) == 5 and sid.isdigit() else 0)


def _groups(rows, saved_at=""):
    """(학년, 학년도 | None) → {rows, until}. 학년도를 모르는 줄의 until 은 줄에 적힌 u, 없으면 저장한 날의 학년도."""
    out = {}
    for r in rows:
        y = r.get("y") if type(r.get("y")) is int else None
        o = out.setdefault((_grade(r), y), {"rows": [], "until": y or 0})
        o["rows"].append(r)
        if y is None:
            o["until"] = max(o["until"], r["u"] if type(r.get("u")) is int else _saved_year(saved_at))
    return out


def _saved_year(at):
    try:
        return schoolyear.of(at or None)
    except ValueError:
        return schoolyear.of()


def _current(db):
    row = db.one(f"SELECT value, updated_at FROM exam_kv WHERE {WHERE}")
    return (_load(row["value"]), row["updated_at"]) if row else ([], "")


def _body(rows):
    return sorted((str(r.get("id") or ""), _grade(r), digits(r.get("ban")), digits(r.get("no")), str(r.get("name") or "").strip()) for r in rows)


# ---------------------------------------------------------------- 저장할 때 앞 명렬 옮겨 두기
def _past(conn, kind, grade, year, until, rows):
    if kind != "before":   # 같은 학년도 것은 하나만 읽힘
        conn.execute("UPDATE roster_past SET kind = 'before', created_at = ? WHERE kind = ? AND grade = ? AND year IS ?", (_now(), kind, grade, year))
    conn.execute("INSERT INTO roster_past (kind, grade, year, until, data, created_at) VALUES (?,?,?,?,?,?)",
                 (kind, grade, year, until, json.dumps(rows, ensure_ascii=False), _now()))


def purge(conn):
    cut = (datetime.now() - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
    conn.execute("DELETE FROM roster_past WHERE kind = 'before' AND created_at < ?", (cut,))


def keep(conn, old, new):
    """'ROSTER' 를 바꾸기 직전(examstore.apply 의 거래 안): 없어지는 앞 명렬을 roster_past 에 둠.
    old = (앞 값 글, 저장한 때) | None, new = 새 값(지우면 []). → 저장할 새 값(학년도를 모르는 줄에는 u 를 적음)"""
    was = _groups(_load(old[0]), old[1]) if old else {}
    rows = [dict(r) for r in new if isinstance(r, dict)] if isinstance(new, list) else []
    for r in rows:
        if type(r.get("y")) is not int and type(r.get("u")) is not int:
            before = was.get((_grade(r), None))
            r["u"] = before["until"] if before else schoolyear.of()
    now = _groups(rows)
    grades = {g for g, _ in now}
    for (g, y), o in was.items():
        if (g, y) in now and _body(now[(g, y)]["rows"]) == _body(o["rows"]):
            continue
        if any(k[0] == g and k not in was and _body(v["rows"]) == _body(o["rows"]) for k, v in now.items()):
            continue   # 같은 명렬에 학년도만 적음
        _past(conn, "year" if g in grades and (g, y) not in now else "before", g, y, o["until"], o["rows"])
    for g, y in now:   # 같은 학년도 명렬이 다시 지금 것이 되면 보관해 둔 것은 되돌리기용으로
        conn.execute("UPDATE roster_past SET kind = 'before', created_at = ? WHERE kind = 'year' AND grade = ? AND year IS ? AND year IS NOT NULL", (_now(), g, y))
    purge(conn)
    return rows


# ---------------------------------------------------------------- 읽기
def _pick(db, now, grade, year):
    """그 학년·학년도 명렬 하나 → {rows, y} | None."""
    if (grade, year) in now:
        return {"rows": now[(grade, year)]["rows"], "y": year}
    r = db.one("SELECT data FROM roster_past WHERE kind = 'year' AND grade = ? AND year = ? ORDER BY id DESC LIMIT 1", (grade, year))
    if r:
        return {"rows": _load(r["data"]), "y": year}
    o = now.get((grade, None))
    past = db.one("SELECT data, until FROM roster_past WHERE kind = 'year' AND grade = ? AND year IS NULL AND until >= ? "
                  "ORDER BY until, id DESC LIMIT 1", (grade, year))
    if o and year <= o["until"] and not (past and past["until"] < o["until"]):
        return {"rows": o["rows"], "y": None}
    return {"rows": _load(past["data"]), "y": None} if past else None


def _class(db, config, year):
    """우리 반 명단(그 학년도 것) [{g, ban, no, name}]. 지난 학년도면 새 학년도로 넘길 때 옮겨 둔 것."""
    c = db.get_meta(CLASS_META) or {}
    if year is None or not c.get("year") or year >= c["year"]:
        g, ban = digits(config.get("grade")), digits(config.get("class_no"))
        if not (1 <= g <= 3 and ban):
            return []
        return [{"g": g, "ban": ban, "no": r["number"], "name": r["name"]}
                for r in db.query("SELECT number, name FROM students ORDER BY number") if str(r["name"] or "").strip()]
    return [r for x in db.query("SELECT data FROM roster_past WHERE kind = 'class' AND year = ?", (year,)) for r in clean(_load(x["data"]))]


def groups(db, config, year=None):
    """그 학년도에 쓸 명렬 {학년: {rows:[{g, ban, no, name}], y: 학년도|None}}. year 가 없으면 지금 명렬.
    전체 명렬이 없는 학년은 우리 반 명단으로 대신함."""
    try:
        now = _groups(*_current(db))
    except Exception:   # 옛 DB 에 표가 없으면 우리 반 명단만
        now = {}
    out = {}
    for g in (1, 2, 3):
        if year is None:
            mine = [k for k in now if k[0] == g]
            o = {"rows": [r for k in mine for r in now[k]["rows"]], "y": max((k[1] or 0 for k in mine), default=0) or None}
        else:
            o = _pick(db, now, g, year)
        rows = clean(o["rows"]) if o else []
        if rows:
            out[g] = {"rows": rows, "y": o["y"]}
    for r in _class(db, config, year):
        if r["g"] not in out or out[r["g"]].get("mine"):
            out.setdefault(r["g"], {"rows": [], "y": year or (db.get_meta(CLASS_META) or {}).get("year"), "mine": True})["rows"].append(r)
    return out


def rows(db, config, year=None):
    return [r for _, o in sorted(groups(db, config, year).items()) for r in o["rows"]]


def exam_rows(db, config, year=None):
    """채점 앱에 줄 명렬 [{id, g, ban, no, name, y}] — 저장된 줄 그대로(반·번호가 빈 줄도). y(학년도)는 알 때만."""
    try:
        now = _groups(*_current(db))
    except Exception:
        now = {}
    out = []
    for g in sorted({k[0] for k in now} | {1, 2, 3}):
        if year is None:
            got = [(r, k[1]) for k, o in now.items() if k[0] == g for r in o["rows"]]
        else:
            o = _pick(db, now, g, year)
            got = [(r, o["y"]) for r in o["rows"]] if o else []
        out += [{**{k: r.get(k) for k in ("id", "g", "ban", "no", "name")}, **({"y": y} if y else {})} for r, y in got]
    have = {_grade(r) for r in out}
    out += [{"id": f"{r['g']}{r['ban']:02d}{r['no']:02d}", **r, **({"y": year} if year else {})}
            for r in _class(db, config, year) if r["g"] not in have and r["ban"] <= 99 and 1 <= (r["no"] or 0) <= 99]
    return out


# ---------------------------------------------------------------- 올리기·학년도 적기·지우기·되돌리기
def _put(db, data_dir, rows_):
    from . import examstore
    order = sorted(rows_, key=lambda r: (_grade(r), digits(r.get("ban")), digits(r.get("no"))))
    examstore.apply(db, data_dir, "essay-grader", "k", [{"op": "put", "key": "ROSTER", "value": order}])


def suspicious(db, config, new, year):
    """같은 학년도 명렬이 이미 있는데 학생이 절반 넘게 다르면 그 학년들(새 학년도 명렬을 학년도를 안 바꾸고 올렸을 수 있음)."""
    old, out = groups(db, config, year), []
    for g in sorted({r["g"] for r in new}):
        a = {r["name"].replace(" ", "") for r in old.get(g, {}).get("rows", [])}
        b = {r["name"].replace(" ", "") for r in new if r["g"] == g}
        if min(len(a), len(b)) >= 3 and len(a & b) * 2 < min(len(a), len(b)):
            out.append(g)
    return out


def save(db, data_dir, new, year=None):
    """올린 학년만 그 학년도 명렬로 바꿈. 지금 명렬보다 지난 학년도 것이면 지금 명렬은 두고 지난 명렬로 둠. → 저장한 학년 목록"""
    year = year or schoolyear.of()
    new = [{**{k: v for k, v in r.items() if k != "u"}, "y": year} for r in new]
    with db.lock:
        cur, at = _current(db)
        now = _groups(cur, at)
        older = {g for g in {r["g"] for r in new} if any(k[0] == g and k[1] != year and year < o["until"] for k, o in now.items())}
        fresh = {r["g"] for r in new} - older
        if fresh:
            _put(db, data_dir, [r for r in cur if _grade(r) not in fresh] + [r for r in new if r["g"] in fresh])
        with db.conn:
            for g in sorted(older):
                _past(db.conn, "year", g, year, year, [r for r in new if r["g"] == g])
    return sorted({r["g"] for r in new})


def set_year(db, data_dir, grade, year):
    """지금 쓰는 그 학년 명렬이 몇 학년도 것인지 적음(선생님이 고른 것만). → 바꾼 줄 수"""
    with db.lock:
        cur, _ = _current(db)
        mine = [r for r in cur if _grade(r) == grade]
        if mine:
            _put(db, data_dir, [r for r in cur if _grade(r) != grade] + [{**{k: v for k, v in r.items() if k != "u"}, "y": year} for r in mine])
    return len(mine)


def clear(db, data_dir, grade, year=None):
    """그 학년 명렬 하나를 지움(year 가 있으면 그 학년도 평가가 읽던 것). 30일 동안 되돌릴 수 있음."""
    with db.lock:
        cur, at = _current(db)
        now = _groups(cur, at)
        o = _pick(db, now, grade, year) if year else None
        if year and not o:
            return
        keys = [k for k in now if k[0] == grade and (not year or k[1] == o["y"])]
        if keys:
            left = [r for k, v in now.items() if k not in keys for r in v["rows"]]
            _put(db, data_dir, left)
        else:
            with db.conn:
                db.conn.execute("UPDATE roster_past SET kind = 'before', created_at = ? WHERE kind = 'year' AND grade = ? AND year IS ?", (_now(), grade, o["y"]))


def undo(db, data_dir, pid):
    """고치거나 지우기 전 명렬로 되돌림. 지금 것은 다시 보관함. → 되돌렸으면 True"""
    with db.lock:
        r = db.one("SELECT * FROM roster_past WHERE id = ? AND kind = 'before'", (pid,))
        if not r:
            return False
        back = _load(r["data"])
        cur, at = _current(db)
        now = _groups(cur, at)
        if any(k[0] == r["grade"] and o["until"] > r["until"] for k, o in now.items()):   # 지금은 다음 학년도 명렬: 지난 명렬 자리로
            with db.conn:
                _past(db.conn, "year", r["grade"], r["year"], r["until"], back)
        else:
            _put(db, data_dir, [x for x in cur if _grade(x) != r["grade"]] + [x if r["year"] else {**x, "u": r["until"]} for x in back])
        with db.conn:
            db.conn.execute("DELETE FROM roster_past WHERE id = ?", (pid,))
    return True


def listing(db):
    """전체 명렬 창에 보일 지난 명렬(past)과 되돌릴 것(undo) — 수만, 이름은 없음."""
    with db.lock, db.conn:
        purge(db.conn)
    past, back = [], []
    for r in db.query("SELECT * FROM roster_past WHERE kind != 'class' ORDER BY year DESC, grade, id DESC"):
        rows_ = clean(_load(r["data"]))
        x = {"id": r["id"], "grade": r["grade"], "year": r["year"], "until": r["until"], "students": len(rows_),
             "classes": len({s["ban"] for s in rows_}), "at": r["created_at"]}
        (back if r["kind"] == "before" else past).append(x)
    return {"past": past, "undo": sorted(back, key=lambda x: -x["id"])}


# ---------------------------------------------------------------- 우리 반 명단의 학년도
def mark_class(db, config):
    """우리 반 명단이 몇 학년 몇 반 것인지 처음 한 번 적어 둠(설정의 학년·반을 먼저 바꾸고 명단을 넣어도 지난 반을 알게)."""
    if db.get_meta(CLASS_META) is None and db.one("SELECT 1 FROM students LIMIT 1"):
        db.set_meta(CLASS_META, {"year": None, "g": digits(config.get("grade")), "ban": digits(config.get("class_no"))})


def class_saved(db, config, new_year=None):
    """우리 반 명단을 바꾸기 직전(desk/rosterchange.py 의 거래 안). new_year: 새 학년도로 넘길 때 그 학년도 → 지금 명단을 지난 학년도 것으로 둠.
    설정의 학년·반이 명단을 넣을 때와 달라졌으면 어느 반 명단인지 확실하지 않아 옮겨 두지 않음."""
    c = db.get_meta(CLASS_META) or {}
    g, ban = digits(config.get("grade")), digits(config.get("class_no"))
    if new_year and new_year > (c.get("year") or 0) and 1 <= c.get("g", g) <= 3 and c.get("ban", ban) and c.get("g", g) == g and c.get("ban", ban) == ban:
        rows_ = [{"g": g, "ban": ban, "no": r["number"], "name": r["name"]} for r in db.students() if str(r["name"] or "").strip()]
        if rows_:
            _past(db.conn, "class", g, new_year - 1, new_year - 1, rows_)
    return {"year": new_year or c.get("year"), "g": g, "ban": ban}


# ---------------------------------------------------------------- 지난 학년도 자료 지우기(desk/mydata.py)
def count_past(db, before):
    """before 학년도 전 명렬 수 {학년도: 수}."""
    return {r["y"]: r["n"] for r in db.query("SELECT COALESCE(year, until) AS y, COUNT(*) AS n FROM roster_past GROUP BY y") if r["y"] < before}


def drop_year(conn, year):
    return conn.execute("DELETE FROM roster_past WHERE COALESCE(year, until) = ?", (year,)).rowcount
