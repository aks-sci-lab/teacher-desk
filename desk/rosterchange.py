"""학생 명단을 바꿀 때 번호로 이어진 자료가 다른 학생에게 붙지 않게 (2026-12-25 점검 54).

학급 자료(특징 메모·자리·역할·당번·모둠·제출물)는 학생 번호로만 이어져 있어, 새 명단을 넣거나 번호를 다시 매기면 같은 번호의
다른 학생에게 붙었다. 같은 번호의 이름이 달라지면 저장하기 전에 한 번 묻고(check), 고른 대로 바꾼다(save).
- new  새 학년도: 학급 자료와 작년 진도 ✓ 를 보관하고 빈 채로 시작. 교실 모양·청소 구역 이름 같은 틀은 그대로.
- move 번호 바뀜·전입·전출: 자료가 이름을 따라감. 새로 온 학생은 빈칸.
- name 이름만 고침: 자료는 번호에 그대로, 올해 출결·상담에 적힌 이름을 새 이름으로.
무엇을 골라도 DB 백업을 먼저 남기고, 바꾸기 전 것을 class_archive 에 둬 되돌릴 수 있다(되돌리기 전 것도 다시 보관).
물을 것이 없어도 명단에서 빠지는 학생이 있으면 늘 보관하고(drop), 여럿이 빠지면 화면이 먼저 묻는다(12-28: 두 명만 붙여넣으면 25명이 사라졌음).
같은 학생인지 확실하지 않으면 말없이 잇지 않는다: 연락처만 있는 반도 이름이 달라지면 묻고, 이미 빠진 학생과 이름이 같은 학생이 오면
같은 학생인지 묻는다(back, 답은 same). 답이 없으면 잇지 않는다.
기록(로그)에는 이름을 남기지 않는다.
"""

import json
from datetime import date, datetime, timedelta

from . import absence, lessonyear, mydata, rosteryears
from .classroom import ClassError, is_school_day, need
from .db import now_str
from .queries import bump_attendance_rev

today = date.today   # 시험에서 바꿔 끼움
HOWS = ("new", "move", "name")
MANY = 3                             # 이만큼 빠지면 저장 전에 한 번 물음 (한두 명은 전출로 봄)
KEEP_DAYS = 30                       # 새 학년도가 아닌 보관(번호·이름 바꾸기, 되돌리기 전)을 두는 날수
TABLES = ("students", "class_data", "class_history", "class_tasks", "class_task_marks", "class_call_drafts")
METAS = ("roster_left", "roster_gone", rosteryears.CLASS_META)
# 번호와 이름을 함께 적어 둔 올해 기록: (표, 날짜 칸, 번호 칸)
RECORDS = (("passes", "date", "student_number"), ("absences", "start_date", "student_number"),
           ("attendance_marks", "date", "student_number"), ("class_counsel", "date", "number"))
LABELS = {"new": "새 학년도 시작", "move": "번호 바꾸기", "name": "이름 고치기", "drop": "명단에서 빼기", "undo": "되돌리기 전", "lesson": "진도 ✓ 넘기기"}


def _new_year():
    """'새 학년도예요'가 뜻하는 학년도: 12월~2월이면 다가올 3월, 그 밖에는 올해."""
    d = today()
    return d.year + 1 if d.month == 12 else d.year


def _load(db, kind, default):
    row = db.one("SELECT data FROM class_data WHERE kind = ?", (kind,))
    return json.loads(row["data"]) if row else default


def _norm(name):
    return "".join(str(name or "").split())


# ---------------------------------------------------------------- 무엇이 달라지나
def _owners(db):
    """번호 → 이름: 지금 명단 + 명단에서 빠졌지만 자료가 그 번호에 남아 있는 학생."""
    left = {int(k): v for k, v in (db.get_meta("roster_left") or {}).items()}
    return {**left, **{s["number"]: s["name"] for s in db.students()}}


def _match(old, new):
    """같은 사람 잇기 {예전 번호: 새 번호}. 같은 이름이 여럿이면 번호까지 같은 쪽부터, 남은 것이 한 명씩일 때만."""
    out = {n: n for n, name in old.items() if _norm(new.get(n)) == _norm(name)}
    taken = set(out.values())
    was, now = {}, {}
    for n, name in old.items():
        if n not in out:
            was.setdefault(_norm(name), []).append(n)
    for n, name in new.items():
        if n not in taken:
            now.setdefault(_norm(name), []).append(n)
    out.update((nums[0], now[name][0]) for name, nums in was.items() if len(nums) == 1 and len(now.get(name, ())) == 1)
    return out


def _close(a, b):
    """한 글자만 다르거나(김가온 → 김가윤) 한 글자가 빠졌던 것이면(김온 → 김가온) 이름 고침으로 봄."""
    a, b = sorted((_norm(a), _norm(b)), key=len)
    if len(a) == len(b):
        return len(a) >= 3 and sum(x != y for x, y in zip(a, b)) == 1
    return len(a) >= 2 and len(b) == len(a) + 1 and any(b[:i] + b[i + 1:] == a for i in range(len(b)))


def _suggest(old, new, changed, match, here_now):
    """권하는 답: 예전 학생이 절반 넘게 안 보이면 새 학년도, 바뀐 이름이 모두 한 글자 차이면 이름 고침, 나머지는 번호·전입.
    한두 명이 딴 이름으로만 바뀌었으면 이름을 바꾼 학생인지 새로 온 학생인지 알 수 없어 권하지 않음(None)."""
    here = len(match)
    if len(changed) >= 3 and here * 2 < len(old):
        return "new"
    if all(match.get(n) is None and _close(old[n], new[n]) for n in changed):
        return "name"
    if len(changed) <= 2 and all(n in here_now and n not in match and n not in match.values() for n in changed):
        return None
    return "move"


def _records(db, pairs):
    """올해 출결·상담 가운데 (번호, 이름)이 pairs 의 열쇠인 줄 [{t, id, before, after}]."""
    start = f"{lessonyear.school_year(today())}-03-01"
    out = []
    for t, day, num in RECORDS:
        for r in db.query(f"SELECT id, {num} AS n, student_name AS name FROM {t} WHERE {day} >= ? AND {num} IS NOT NULL", (start,)):
            to = pairs.get((r["n"], r["name"]))
            if to and to != (r["n"], r["name"]):
                out.append({"t": t, "id": r["id"], "before": [r["n"], r["name"]], "after": list(to)})
    return out


def _counts(db):
    """번호로 이어진 학급 자료가 얼마나 있나 {이름: 수}."""
    memo = _load(db, "memo", {})
    seats = _load(db, "seats", {})
    groups = _load(db, "groups", {})
    rot = [k for k in ("rot_clean", "rot_role") if any(any(p["assign"].values()) for p in _load(db, k, {"periods": {}})["periods"].values())]
    return {"memo": len(memo), "seats": sum(n is not None for n in seats.get("cells", [])),
            "history": db.one("SELECT COUNT(*) AS n FROM class_history")["n"],
            "roles": len(rot), "groups": len([g for g in groups.get("groups", []) if g]),
            "wish": len(seats.get("front", [])) + len(seats.get("apart", [])) + len(groups.get("apart", [])),
            "tasks": db.one("SELECT COUNT(*) AS n FROM class_tasks")["n"],
            "marks": db.one("SELECT COUNT(*) AS n FROM class_task_marks")["n"],
            "drafts": db.one("SELECT COUNT(*) AS n FROM class_call_drafts")["n"],
            "votes": db.one("SELECT COUNT(DISTINCT v.id) AS n FROM class_votes v JOIN class_vote_voters x ON x.vote_id = v.id "
                            "WHERE v.status = 'open'")["n"]}


def _what(c):
    """'특징 메모 12명 · 자리 26명 …' (있는 것만)."""
    words = (("memo", "특징 메모 {}명"), ("seats", "자리 {}명"), ("history", "지난 자리·모둠 기록 {}개"), ("wish", "앞자리·떼어 앉힐 학생 {}건"),
             ("groups", "모둠 {}개"), ("tasks", "제출물 {}개"), ("drafts", "상담 초안 묶음 {}개"))
    out = [w.format(c[k]) for k, w in words if c[k]]
    if c["roles"]:
        out.insert(min(2, len(out)), "청소·역할 배정")
    return " · ".join(out)


def _nums(nums, names):
    return ", ".join(f"{n}번 {names[n]}" for n in nums[:4]) + (f" 등 {len(nums)}명" if len(nums) > 4 else "")


def _plan(db, rows, same=None):
    """same: 이미 빠졌던 학생과 이름이 같은 학생을 같은 사람으로 이을지(True 일 때만 이음)."""
    old, new = _owners(db), {r["number"]: r["name"] for r in rows}
    for n, name in db.get_meta("roster_gone") or []:   # 자료는 이미 보관했지만 올해 기록이 남은 학생과 번호·이름이 모두 같은 학생이 옴
        if n not in old and _norm(new.get(n)) == _norm(name) and _records(db, {(n, name): (None, "")}):
            old[n] = name
    here = {s["number"] for s in db.students()}
    changed = sorted(n for n in new if n in old and _norm(old[n]) != _norm(new[n]))
    match = _match({n: v for n, v in old.items() if n in here}, new)   # 지금 있는 학생끼리 먼저, 남은 것만 떠난 학생과
    used = set(match.values())
    match.update(_match({n: v for n, v in old.items() if n not in here}, {n: v for n, v in new.items() if n not in used}))
    back = [(o, n) for o, n in sorted(match.items()) if o not in here]
    if same is not True:
        match = {o: n for o, n in match.items() if o in here}
    moves = {(o, old[o]): (n, new[n]) for o, n in match.items()}
    renames = {(n, old[n]): (n, new[n]) for n in new if n in old}
    return {"old": old, "new": new, "changed": changed, "match": match, "back": back, "moves": moves, "renames": renames}


def _walks(p):
    """비어 있던 번호로 옮긴 학생이 있나. 다른 학생과 부딪히지 않아 묻지 않지만 자료는 따라가야 함."""
    return any(o != n for o, n in p["match"].items())


def check(db, rows, same=None):
    """저장 전에 물어볼 것이 있나. ask: 같은 번호의 이름이 달라짐, drop: 여럿이 명단에서 빠질 때 그 번호들,
    back: 이미 빠졌던 학생과 이름이 같아 같은 학생인지 물을 것(답을 same 으로 받으면 빔), votes: 말없이 끝날 투표 수, out: 저장하면 보관이 생기나."""
    need(same is None or isinstance(same, bool), "같은 학생인지 다시 골라 주세요")
    p = _plan(db, rows, same)
    asked = _names_changed(db, p)
    here = {s["number"]: s["name"] for s in db.students()}
    gone = [n for n in here if n not in p["new"] and n not in p["match"]]
    year = asked.get("suggest") == "new" and len(p["new"]) * 2 >= len(here)   # 새 학년도 명단은 인원이 달라도 묻지 않음
    back = [] if same is not None or year or not _attached(db, p) else p["back"]
    return {**asked, "drop": gone if len(gone) >= MANY and not year else [],
            "back": [{"old": o, "number": n, "name": p["new"][n]} for o, n in back],
            "votes": _counts(db)["votes"] if not asked["ask"] and (_walks(p) or p["back"]) else 0,   # 묻지 않고 끝냄으로 바뀔 투표
            "out": asked["ask"] or _walks(p) or bool(p["back"]) or any(_norm(p["new"].get(n)) != _norm(name) for n, name in here.items())}


def _attached(db, p):
    """빠진 학생 번호에 남아 있어 새로 온 학생에게 붙을 수 있는 것이 있나."""
    return any(_counts(db).values()) or bool(_records(db, {(o, p["old"][o]): (None, "") for o, _ in p["back"]}))


def _names_changed(db, p):
    if not p["changed"]:
        return {"ask": False}
    old, new, match = p["old"], p["new"], p["match"]
    c, year = _counts(db), _new_year()
    moved, renames, marks = _records(db, p["moves"]), _records(db, p["renames"]), lessonyear.count(db, year)
    phones = any(s["parent_phone"] or s["parent_phone2"] for s in db.students())   # 연락처만 있어도 누구 것인지 물음 (12-28)
    if not (any(c.values()) or moved or renames or marks or phones):
        return {"ask": False}
    what = _what(c)
    end = [f"받는 중이던 투표 {c['votes']}개는 끝냄으로 바뀌어요."] if c["votes"] else []
    fresh = sorted(n for n in new if n not in match.values())
    gone = sorted(n for n in old if n not in match)
    walk = sum(o != n for o, n in match.items())
    cross = sum(o != n and n in old for o, n in match.items())      # 다른 학생이 쓰던 번호로 간 학생: 무엇을 골라도 자료가 이름을 따라감
    fixed = [n for n in new if n in old and n not in match and n not in match.values()]   # 정말 이름만 고친 학생
    renamed = _records(db, {(n, old[n]): (n, new[n]) for n in fixed})
    lines = {
        "new": ([f"작년 것으로 보관하고 비워요: {what}."] if what else [])
        + (["교실 모양, 청소 구역·역할 이름, 당번 인원은 그대로 써요."] if what else [])
        + ([f"[수업] 진도 ✓ {marks}개를 보관하고 비워요. 차시와 자료는 그대로예요."] if marks else [])
        + (["학부모 연락처는 새 명단에 적힌 것만 넣어요. 작년 연락처는 이어 받지 않아요."] if phones else [])
        + ["출결과 상담 기록은 작년 학생 이름으로 그대로 남아요."] + end
        + (["채점·설문에 쓰는 '학교 전체 명렬'은 따로예요. 새 명렬이 나오면 ⚙ 설정에서 올려 주세요. 지난 평가는 지난 명렬로 그대로 보여요."] if _whole_roster(db) else []),
        "move": ([f"번호가 바뀐 학생 {walk}명은 메모·자리·역할·제출물이 새 번호로 따라가요."] if walk else [])
        + ([f"새로 온 학생은 빈칸으로 시작해요: {_nums(fresh, new)}."] if fresh else [])
        + ([f"명단에서 빠진 학생 것은 보관해요: {_nums(gone, old)}."] if gone else [])
        + ([f"올해 출결·상담 기록 {len(moved)}건의 번호도 새 번호로 바꿔요."] if moved else []) + end,
        "name": (["메모·자리·역할·제출물·연락처는 지금 번호에 그대로 있어요."] if not cross else
                 [f"이름을 고친 학생 {len(fixed)}명은 메모·자리·역할·제출물이 지금 번호에 그대로 있어요."] if fixed else [])
        + ([f"빈 번호로 옮긴 학생 {walk - cross}명 것은 새 번호로 따라가요."] if walk > cross else [])
        + ([f"명단 안에서 번호가 바뀐 학생 {cross}명은 이름을 고친 것이 아니라서 메모·자리·역할·제출물이 새 번호로 따라가요."] if cross else [])
        + ([f"올해 출결·상담 기록 {len(moved)}건의 번호도 새 번호로 바꿔요."] if moved and walk else [])
        + ([f"올해 출결·상담 기록 {len(renamed)}건에 적힌 이름을 새 이름으로 바꿔요."] if renamed else []),
    }
    return {"ask": True, "suggest": _suggest(old, new, p["changed"], match, {s["number"] for s in db.students()}), "year": year, "lines": lines,
            "changed": [{"number": n, "old": old[n], "new": new[n]} for n in p["changed"]], "total": len(new)}


def _whole_roster(db):
    from .evalroster import ROSTER_WHERE
    return bool(db.one(f"SELECT 1 AS x FROM exam_kv WHERE {ROSTER_WHERE} AND value != '[]'"))


# ---------------------------------------------------------------- 보관
def _snapshot(db, lessons):
    data = {"tables": {t: db.query(f"SELECT * FROM {t}") for t in TABLES}, "metas": {k: db.get_meta(k) for k in METAS}, "records": []}
    if lessons:
        data["lessons"] = lessonyear.snapshot(db)
    return data


def _archive(db, kind, year, data):
    cut = (datetime.now() - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
    db.conn.execute("DELETE FROM class_archive WHERE kind IN ('move', 'name', 'drop', 'undo') AND created_at < ?", (cut,))
    return db.conn.execute("INSERT INTO class_archive(kind, year, data, created_at) VALUES(?, ?, ?, ?)",
                           (kind, year, json.dumps(data, ensure_ascii=False), now_str())).lastrowid


def _put_rows(conn, table, rows):
    cols = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}
    conn.execute(f"DELETE FROM {table}")
    for r in rows:
        r = {k: v for k, v in r.items() if k in cols}
        conn.execute(f"INSERT INTO {table}({', '.join(r)}) VALUES({', '.join('?' * len(r))})", tuple(r.values()))


def _set_records(conn, items, frm, to):
    """기록의 번호·이름을 frm 에서 to 로. 그 사이 선생님이 고쳤거나 지운 줄은 그대로 둠. 바꾼 줄 목록."""
    num = {t: n for t, _, n in RECORDS}
    done = []
    for x in items:
        cur = conn.execute(f"UPDATE {x['t']} SET {num[x['t']]} = ?, student_name = ? WHERE id = ? AND {num[x['t']]} = ? AND student_name = ?",
                           (*x[to], x["id"], *x[frm]))
        if cur.rowcount:
            done.append(x)
    return done


# ---------------------------------------------------------------- 학급 자료 비우기·번호 따라가기
def _mapped(kind, d, to):
    """class_data 한 칸의 번호를 to(번호 → 새 번호 | None)로 바꾼 것."""
    def nums(v):
        return [to(n) for n in v or [] if to(n) is not None]

    def pairs(v):
        return [sorted((to(a), to(b))) for a, b in v or [] if to(a) is not None and to(b) is not None]

    if kind == "memo":
        return {str(to(int(k))): v for k, v in d.items() if to(int(k)) is not None}
    d = dict(d)
    for k in ("front", "exclude"):
        if k in d:
            d[k] = nums(d[k])
    if "apart" in d:
        d["apart"] = pairs(d["apart"])
    if "cells" in d:
        d["cells"] = [None if n is None else to(n) for n in d["cells"]]
        d["locked"] = [i for i in d.get("locked", []) if i < len(d["cells"]) and d["cells"][i] is not None]
    if "groups" in d:
        d["groups"] = [nums(g) for g in d["groups"]]
    if "periods" in d:
        d["periods"] = {k: {**p, "assign": {name: sorted(nums(v)) for name, v in p["assign"].items()}} for k, p in d["periods"].items()}
    for k in ("day", "week"):
        if isinstance(d.get(k), dict) and d[k].get("first") is not None:
            d[k] = {**d[k], "first": to(d[k]["first"])}
    return d


def _remap(conn, to):
    for r in conn.execute("SELECT kind, data FROM class_data").fetchall():
        conn.execute("UPDATE class_data SET data = ? WHERE kind = ?", (json.dumps(_mapped(r["kind"], json.loads(r["data"]), to), ensure_ascii=False), r["kind"]))
    for r in conn.execute("SELECT id, kind, data FROM class_history").fetchall():
        conn.execute("UPDATE class_history SET data = ? WHERE id = ?", (json.dumps(_mapped(r["kind"], json.loads(r["data"]), to), ensure_ascii=False), r["id"]))
    marks = [dict(r) for r in conn.execute("SELECT * FROM class_task_marks")]
    _put_rows(conn, "class_task_marks", [{**m, "number": to(m["number"])} for m in marks if to(m["number"]) is not None])


def _duty_start(db, year, grade=""):
    """새 학년도 당번을 세기 시작할 날: 3월 전에 저장하면 3월 첫 수업일(남은 2월을 세지 않게), 3월부터는 오늘."""
    first = date(year, 3, 1)
    if today() >= first:
        return today()
    closed = absence.closed_days(db, first, first + timedelta(days=31), grade)
    return next((d for d in (first + timedelta(days=n) for n in range(31)) if is_school_day(d, closed)), first)


def _empty(conn, start):
    """새 학년도: 틀(교실 모양·구역 이름·당번 인원·모둠 수)만 남기고 비움. start: 당번을 1번부터 셀 날."""
    _remap(conn, lambda n: None)
    conn.execute("DELETE FROM class_data WHERE kind IN ('memo', 'rot_clean', 'rot_role')")
    row = conn.execute("SELECT data FROM class_data WHERE kind = 'groups'").fetchone()
    if row:
        conn.execute("UPDATE class_data SET data = ? WHERE kind = 'groups'", (json.dumps({**json.loads(row["data"]), "groups": [], "at": None}, ensure_ascii=False),))
    row = conn.execute("SELECT data FROM class_data WHERE kind = 'duty'").fetchone()
    if row:
        d = json.loads(row["data"])
        for k in ("day", "week"):
            d[k] = {**(d.get(k) or {}), "start": start.isoformat()}
        conn.execute("UPDATE class_data SET data = ? WHERE kind = 'duty'", (json.dumps(d, ensure_ascii=False),))
    for t in ("class_history", "class_tasks", "class_task_marks", "class_call_drafts"):
        conn.execute(f"DELETE FROM {t}")


def _drafts(conn, to, names):
    """통화·문자 상담 초안(번호·이름이 JSON 안에 있음)."""
    for r in conn.execute("SELECT id, drafts FROM class_call_drafts").fetchall():
        rows = [{**d, "number": to(d["number"]), "name": names[to(d["number"])]} for d in json.loads(r["drafts"]) if to(d["number"]) in names]
        if rows:
            conn.execute("UPDATE class_call_drafts SET drafts = ? WHERE id = ?", (json.dumps(rows, ensure_ascii=False), r["id"]))
        else:
            conn.execute("DELETE FROM class_call_drafts WHERE id = ?", (r["id"],))


def _with_phones(db, rows, how, back):
    """연락처를 안 준(None) 줄에 같은 학생의 예전 연락처. 새 학년도는 이름이 같아도 다른 학생일 수 있어 이어 받지 않음.
    [직접 고치기]에서 이름만 바꿔 쓰면 그 줄에 앞 학생의 연락처가 남아 있으므로, 그대로면 안 준 것으로 봄."""
    was = {s["number"]: s for s in db.students()}
    out = []
    for r in rows:
        mine = (was.get(back.get(r["number"])) if how != "new" else None) or {}
        here = was.get(r["number"]) or {}
        other = here and here is not mine and _norm(here["name"]) != _norm(r["name"])
        out.append({**r, **{k: (mine.get(k) or "") if r.get(k) is None or (other and (r[k] or "") == (here.get(k) or "")) else r[k]
                            for k in ("parent_phone", "parent_phone2")}})
    return out


# ---------------------------------------------------------------- 저장·되돌리기
def save(db, config, rows, how=None, same=None):
    """명단 저장. 물어봐야 하는데 how 가 없으면 ClassError. 돌려줌: 보관 번호(보관할 것이 없었으면 None)."""
    need(len({r["number"] for r in rows}) == len(rows), "번호가 같은 학생이 있어요. 번호를 서로 다르게 고쳐 주세요")
    need(how is None or how in HOWS, "명단을 어떻게 바꿀지 다시 골라 주세요")
    with db.lock:
        asked = check(db, rows, same)
        p = _plan(db, rows, same)
        left = {str(n): name for n, name in p["old"].items() if n not in p["new"]}
        need(not asked["back"] or how == "new", "명단에서 빠졌던 학생과 이름이 같은 학생이 있어요. 화면을 새로 고친 뒤 다시 저장해 주세요")
        if not asked["ask"] and not _walks(p) and not p["back"]:
            return _save_quiet(db, config, rows, left, asked["out"], _records(db, p["moves"]))
        if not asked["ask"]:
            how = "move"
        need(how, "같은 번호의 이름이 달라졌어요. 화면을 새로 고친 뒤 다시 저장해 주세요")
        try:
            mydata.save_before_roster(db, config)
        except mydata.MyDataError as e:
            raise ClassError(str(e))
        year = _new_year()
        lessons = how == "new" and lessonyear.count(db, year) > 0
        duty_start = _duty_start(db, year, config.get("grade"))
        data = _snapshot(db, lessons)
        apart = {o for o, _ in p["back"]} - set(p["match"])   # 이름만 같은 다른 학생이 왔음: 앞 학생 것을 잇지 않음
        match = dict(p["match"])
        if how != "move":       # 이름만 고친 학생은 그 번호 그대로, 같은 저장에서 빈 번호로 옮긴 학생은 새 번호로
            taken = set(match.values())
            match.update((n, n) for n in p["old"] if n not in match and n not in apart and n not in taken)
        # 묻지 않고 옮길 때는 다른 빠진 학생의 자료를 그 번호에 둠: 둘을 뺐다가 하나씩 다시 넣어도 이어지게
        stay = {} if asked["ask"] else {int(n): v for n, v in left.items() if int(n) not in match and int(n) not in apart}
        follow = {**{n: n for n in stay}, **match}
        rows = _with_phones(db, rows, how, {n: o for o, n in match.items()})
        # 떠난 학생과 번호·이름이 모두 같은 다른 학생이 그 번호에 옴: 기록은 번호와 이름으로 가리므로 떠난 학생 것의 이름에 표시해 나눔(지우지 않음, 되돌리면 돌아옴)
        now = {(s["number"], s["name"]) for s in db.students()}
        away = {*p["old"].items(), *map(tuple, db.get_meta("roster_gone") or [])} - now
        twins = {(n, name): (n, name + "(전출)") for n, name in away if match.get(n) != n and _norm(p["new"].get(n)) == _norm(name)}
        moving = [] if how == "new" else _records(db, {**{(o, p["old"][o]): (n, p["new"][n]) for o, n in match.items() if n in p["new"]}, **twins})
        gone = [[n, name] for n, name in p["old"].items() if how == "new" or n not in match]
        gone += [list(t) for t in twins.values()]
        db.conn.execute("BEGIN IMMEDIATE")
        try:
            c = db.conn
            data["records"] = _set_records(c, moving, "before", "after")
            aid = _archive(db, how, year - 1 if how == "new" else lessonyear.school_year(today()), data)
            lessonyear.put_meta(c, rosteryears.CLASS_META, rosteryears.class_saved(db, config, year if how == "new" else None))
            if how == "new":
                _empty(c, duty_start)
                if lessons:
                    lessonyear.roll(db, year)
            elif how == "move" or apart or any(o != n for o, n in match.items()):
                _remap(c, follow.get)
            if how != "new":
                _drafts(c, follow.get, {**stay, **p["new"]})
            if how != "name":   # 번호로 '이미 투표함'을 가리므로 받는 중이던 투표는 끝냄
                c.execute("UPDATE class_votes SET status = 'closed', closed_at = ? WHERE status = 'open' "
                          "AND id IN (SELECT vote_id FROM class_vote_voters)", (now_str(),))
            _put_rows(c, "students", [{**r, "parent_phone": r["parent_phone"] or None, "parent_phone2": r["parent_phone2"] or None} for r in rows])
            here = {(n, name) for n, name in p["new"].items()}
            seen = [*(db.get_meta("roster_gone") or []), *gone]
            lessonyear.put_meta(c, "roster_gone", [list(x) for x in dict.fromkeys(map(tuple, seen)) if x not in here][-300:])
            lessonyear.put_meta(c, "roster_left", {k: v for k, v in left.items() if match.get(int(k)) == int(k)} if how == "name" else {str(n): v for n, v in stay.items()})
            c.commit()
        except Exception:
            db.conn.rollback()
            raise
        if moving:
            bump_attendance_rev(db)
    db.read.scrub()
    db.log(f"학생 명단: {LABELS[how]} (이름이 달라진 번호 {len(p['changed'])}개, 바꾸기 전 것은 보관)")
    return aid


def _save_quiet(db, config, rows, left, out, moving):
    """물을 것이 없는 저장. moving: 이름의 빈칸만 달라진 학생의 올해 기록(안 바꾸면 출석부에서 두 줄로 갈라짐). 빠지는 학생이 있으면(out) 연락처까지 든 바꾸기 전 것을 같은 묶음으로 보관."""
    data = _snapshot(db, False) if out else None
    rows = _with_phones(db, rows, "drop", {r["number"]: r["number"] for r in rows})
    aid = None
    db.conn.execute("BEGIN IMMEDIATE")
    try:
        moved = _set_records(db.conn, moving, "before", "after")
        lessonyear.put_meta(db.conn, rosteryears.CLASS_META, rosteryears.class_saved(db, config))
        if out:
            data["records"] = moved
            aid = _archive(db, "drop", lessonyear.school_year(today()), data)
        _put_rows(db.conn, "students", [{**r, "parent_phone": r["parent_phone"] or None, "parent_phone2": r["parent_phone2"] or None} for r in rows])
        lessonyear.put_meta(db.conn, "roster_left", left)
        now = {(r["number"], r["name"]) for r in rows}
        lessonyear.put_meta(db.conn, "roster_gone", [x for x in db.get_meta("roster_gone") or [] if tuple(x) not in now])
        db.conn.commit()
    except Exception:
        db.conn.rollback()
        raise
    if moved:
        bump_attendance_rev(db)
    return aid


def _row(db, aid):
    r = db.one("SELECT * FROM class_archive WHERE id = ?", (int(aid),))
    need(r, "보관한 자료를 찾지 못했어요. 이미 되돌렸거나 지운 것일 수 있어요")
    return {**r, "data": json.loads(r["data"])}


def restore(db, aid):
    """보관한 것으로 되돌림. 지금 것도 먼저 보관하므로 다시 되돌릴 수 있음. {skipped: 그 사이 고쳐 그대로 둔 기록 수, undo: 새 보관 번호}"""
    with db.lock:
        r = _row(db, aid)
        d = r["data"]
        now = _snapshot(db, "lessons" in d) if "tables" in d else {"lessons": lessonyear.snapshot(db)}
        db.conn.execute("BEGIN IMMEDIATE")
        try:
            c = db.conn
            back = _set_records(c, d.get("records", []), "after", "before")
            now["records"] = [{**x, "before": x["after"], "after": x["before"]} for x in back]
            kind, year = "undo", lessonyear.school_year(today())
            if r["kind"] in ("new", "lesson"):   # 작년 자료를 꺼냄: 다시 되돌리면 그 학년도 보관으로 돌아가게 적어 둠
                now["back"] = [r["kind"], r["year"]]
            elif d.get("back"):
                kind, year = d["back"]
            undo = _archive(db, kind, year, now)
            for t, rows in d.get("tables", {}).items():
                if t in TABLES:
                    _put_rows(c, t, rows)
            for k, v in d.get("metas", {}).items():
                lessonyear.put_meta(c, k, v)
            if "lessons" in d:
                lessonyear.restore(db, d["lessons"], stay=r["kind"] == "lesson")
            c.execute("DELETE FROM class_archive WHERE id = ?", (r["id"],))
            c.commit()
        except Exception:
            db.conn.rollback()
            raise
        bump_attendance_rev(db)
    db.read.scrub()
    db.log(f"학생 명단: '{LABELS[r['kind']]}' 되돌림")
    return {"skipped": len(d.get("records", [])) - len(back), "undo": undo}


def listing(db):
    out = []
    for r in db.query("SELECT id, kind, year, created_at FROM class_archive ORDER BY id DESC"):
        out.append({**r, "label": f"{r['year']}학년도 {'진도 ✓' if r['kind'] == 'lesson' else '학급 자료'}" if r["kind"] in ("new", "lesson")
                    else f"{LABELS[r['kind']]}{'' if r['kind'] == 'undo' else ' 전'}"})
    return out


def view(db, aid):
    """보관한 것 읽기: 학생마다 메모·자리·역할·안 낸 제출물, 제출물, 진도."""
    r = _row(db, aid)
    t = r["data"].get("tables")
    out = {"id": r["id"], "kind": r["kind"], "year": r["year"], "created_at": r["created_at"], "students": [], "tasks": [], "seats": None,
           "lessons": (r["data"].get("lessons") or {}).get("view", [])}
    if not t:
        return out
    data = {x["kind"]: json.loads(x["data"]) for x in t["class_data"]}
    roles = {}
    for kind in ("rot_clean", "rot_role"):   # 마지막 기간의 배정
        periods = data.get(kind, {}).get("periods") or {}
        for name, nums in (periods[max(periods)]["assign"] if periods else {}).items():
            for n in nums:
                roles.setdefault(n, []).append(name)
    marks = {(m["task_id"], m["number"]): m["status"] for m in t["class_task_marks"]}
    names = {s["number"]: s["name"] for s in t["students"]}
    for s in sorted(t["students"], key=lambda s: s["number"]):
        n = s["number"]
        out["students"].append({"number": n, "name": s["name"], "memo": data.get("memo", {}).get(str(n), ""), "roles": roles.get(n, []),
                                "missing": [k["title"] for k in t["class_tasks"] if (k["id"], n) not in marks]})
    out["tasks"] = [{"title": k["title"], "due": k["due"], "done": sum(marks.get((k["id"], n)) == "done" for n in names), "total": len(names)}
                    for k in t["class_tasks"]]
    seats = data.get("seats")
    if seats and any(n in names for n in seats["cells"]):
        out["seats"] = {"cols": seats["cols"], "cells": [f"{n} {names[n]}" if n in names else "" for n in seats["cells"]]}
    return out
