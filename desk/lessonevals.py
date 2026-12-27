"""진도표 ↔ 평가계획서 잇기 (2026-12-24, 선생님 "평가 계획서도 연동되?").

- 평가 줄은 차시가 아니다. 차시 표(lesson_steps)에 넣지 않고 '어느 차시 앞에 있나'(before_step)만 lesson_evals 에 적는다.
  그래서 차시 번호·'다음 차시'·전자칠판·텔레그램 진도 계산은 평가 줄을 아예 모른다(건너뛰는 코드가 필요 없음).
- 영역 이름·비율·시기는 계획서(eval_area)에서, 반별 예정·시행 날짜는 eval_run 한 곳에서 그때그때 읽는다. 베껴 두지 않는다.
  시행 날짜는 선생님이 눌렀을 때만 바뀐다(줄을 옮겨도 날짜는 그대로).
- 과목 이름이 같으면 저절로 잇고(저장하지 않아 학기가 바뀌면 새 학기 계획서로), 다르면 선생님이 고른 것(lesson_plans)을 쓴다.
- 자리를 정하지 않은 평가는 표 맨 끝에 보인다. before_step 이 비었는데 줄이 있으면 '맨 끝에 놓은 것'.
"""
import re
from datetime import date

from . import evalplan, evalrun, lessoncard, lessons


def _key(name):
    return re.sub(r"\s+", "", str(name or "")).lower()


# ---------------------------------------------------------------- 과목 ↔ 계획서
def plans(db):
    """고를 수 있는 계획서(영역 줄이 있는 것만), 새 학기부터."""
    return db.query("SELECT p.id, p.subject_id, s.name, s.grade, p.year, p.term, COUNT(a.id) AS n FROM eval_plan p "
                    "JOIN eval_subject s ON s.id = p.subject_id JOIN eval_area a ON a.plan_id = p.id "
                    "GROUP BY p.id ORDER BY p.year DESC, p.term DESC, s.sort, s.id")


def plan_of(db, course, found=None):
    """이 과목에 이어진 계획서 줄(plans 의 한 줄) 또는 None."""
    found = plans(db) if found is None else found
    r = db.one("SELECT plan_id FROM lesson_plans WHERE course_id = ?", (course["id"],))
    if r:
        return next((p for p in found if p["id"] == r["plan_id"]), None)   # 비었으면 '잇지 않음'
    same = [p for p in found if _key(p["name"]) == _key(course["subj"])]
    if len({p["subject_id"] for p in same}) != 1:   # 같은 이름 과목이 둘이면 짐작하지 않음
        return None
    return next((p for p in same if (p["year"], p["term"]) == evalplan.current_term()), None)   # 지난 학기 것은 짐작해 잇지 않음


def set_plan(db, cid, plan):
    """plan: 계획서 번호, None = 잇지 않기."""
    lessons._course_row(db, cid)
    lessons._need(plan is None or any(p["id"] == plan for p in plans(db)), "없는 계획서입니다")
    db.execute("INSERT INTO lesson_plans(course_id, plan_id) VALUES(?, ?) "
               "ON CONFLICT(course_id) DO UPDATE SET plan_id = excluded.plan_id", (cid, plan))


# ---------------------------------------------------------------- 평가 줄 읽기
def _cells(db, area, classes):
    """진도표 반마다 {key: eval_run 의 반 이름, planned, done, mine}. 내 몫이 아닌 반은 mine=False."""
    r = evalrun.runs(db, area["id"])
    own, g = evalrun.area_classes(db, area["id"])
    rows = {_key(x["cls"]): x for x in r["classes"]}
    names = {_key(o) for o in own}
    out, hit = {}, set()
    for c in classes:
        k = evalrun.norm_class(c, g)
        if not g and _key(k) not in rows:   # 계획서에 학년이 없으면 '3반' 으로 적혀 있음
            m = re.fullmatch(r"\d+-(\d+)", k)
            k = f"{m.group(1)}반" if m and f"{m.group(1)}반" in rows else k
        x = rows.get(_key(k)) or {}
        out[c] = {"key": x.get("cls") or k, "planned": x.get("planned", ""), "done": x.get("done", ""),
                  "mine": bool(x.get("planned") or x.get("done"))}
        if _key(k) in names:
            hit.add(c)
    for c, x in out.items():   # 계획서 반이 하나도 안 맞으면(안 적었거나 이름이 다름) 막지 않음 — 한 반에 날짜를 넣은 뒤에도 그대로
        x["mine"] = x["mine"] or not hit or c in hit
    return out


def evals(db, course, plan=None):
    """진도표에 보일 평가 줄 [{area_id, kind, name, title, …, before, cells}] 보이는 차례대로, 그리고 뺀 줄 목록."""
    plan = plan or plan_of(db, course)
    if not plan:
        return [], []
    spots = {r["area_id"]: r for r in db.query("SELECT area_id, before_step, ord, hidden FROM lesson_evals WHERE course_id = ?", (course["id"],))}
    pos = {s["id"]: i for i, s in enumerate(course["steps"])}
    shown, hidden = [], []
    for a in evalplan.areas(db, plan["id"]):
        if a["kind"] == "perf" and a["owner"] == "other":   # 공동 교사만 하는 수행평가
            continue
        e = {"area_id": a["id"], "kind": a["kind"], "name": a["label"], "title": a["title"], "ratio": a["ratio"],
             "when": a["when_text"], "method": a["method"]}
        spot = spots.get(a["id"])
        if spot and spot["hidden"]:
            hidden.append(e)
            continue
        e["before"] = spot["before_step"] if spot and spot["before_step"] in pos else None
        e["placed"] = bool(spot)
        e["cells"] = _cells(db, a, course["classes"])
        shown.append((pos.get(e["before"], len(pos)), 0 if spot else 1, spot["ord"] if spot else 0, len(shown), e))
    return [x[-1] for x in sorted(shown, key=lambda x: x[:4])], hidden


def due(course, rows, cls):
    """그 반의 다음 수업에 할 수행평가: 다음 차시 바로 앞에 놓였고 아직 안 본 것. 지필은 수업 시간이 아니므로 뺌."""
    nxt = course["next"].get(cls)
    if not course["steps"]:
        return None
    return next((e for e in rows if e["kind"] == "perf" and e["before"] == nxt
                 and e["cells"][cls]["mine"] and not e["cells"][cls]["done"]), None)


def attach(db, courses):
    """/api/lessons 과목마다 plan·evals·evals_off·due 를 붙이고, 고를 수 있는 계획서 목록을 돌려줌."""
    found = plans(db)
    for c in courses:
        p = plan_of(db, c, found)
        c["plan"] = p
        c["evals"], c["evals_off"] = evals(db, c, p) if p else ([], [])
        c["due"] = {k: e["area_id"] for k in c["classes"] if (e := due(c, c["evals"], k))}
    return found


def attach_slots(db, slots, courses):
    """시간표 칸·브리핑: 다음 수업이 수행평가면 eval, 오늘 본 평가도 done_today 에 셈."""
    attach(db, courses)
    today = date.today().isoformat()
    for c in courses:
        for cls in c["classes"]:
            s = slots[f"{c['subj']}|{cls}"]
            e = next((x for x in c["evals"] if x["area_id"] == c["due"].get(cls)), None)
            s["eval"] = {"area": e["area_id"], "name": e["name"], "title": e["title"], "key": e["cells"][cls]["key"]} if e else None
            s["done_today"] += sum(x["cells"][cls]["done"] == today for x in c["evals"] if x["kind"] == "perf")
    return slots


def context(db, step_id):
    """차시 하나 → 이어진 평가 과목·학년도·학기와 그 차시 뒤에 처음 나오는 평가 줄(AI 원고가 읽음). 날짜·점수는 주지 않음.
    goal: 수업 카드에 적은 목표·성취기준(없으면 빈 글)."""
    lessons.ensure_schema(db)
    c = lessons.course(db, lessons._step_row(db, step_id)["course_id"])
    p = plan_of(db, c)
    goal = lessoncard.get(db, step_id)["goal"]
    if not p:
        return {"goal": goal, "plan_id": None, "subject_id": None, "subject": "", "year": None, "term": None, "area_id": None}
    pos = {s["id"]: i for i, s in enumerate(c["steps"])}
    after = next((e for e in evals(db, c, p)[0] if pos.get(e["before"], len(pos)) > pos[step_id]), None)
    return {"goal": goal, "plan_id": p["id"], "subject_id": p["subject_id"], "subject": p["name"], "year": p["year"], "term": p["term"],
            "area_id": after["area_id"] if after else None}


# ---------------------------------------------------------------- 자리
def place(db, cid, area_id, before=None, ahead=None):
    """평가 줄을 before 차시 앞(None = 맨 끝)에, 같은 자리에 평가가 여럿이면 ahead 평가 앞에(None = 그 가운데 맨 뒤) 놓음."""
    c = lessons.course(db, cid)
    rows, off = evals(db, c)
    lessons._need(any(e["area_id"] == area_id for e in rows + off), "이 진도표에 없는 평가입니다")
    lessons._need(before is None or any(s["id"] == before for s in c["steps"]), "놓을 자리가 잘못되었습니다")
    ids = [e["area_id"] for e in rows if e["before"] == before and e["area_id"] != area_id]
    ids.insert(ids.index(ahead) if ahead in ids else len(ids), area_id)
    # 아직 자리를 안 정한 평가(표 끝에 저절로 보이는 것)는, 옮긴 평가보다 뒤에 있으면 그대로 둠
    spots = {r["area_id"] for r in db.query("SELECT area_id FROM lesson_evals WHERE course_id = ?", (cid,))}
    ids = [a for i, a in enumerate(ids) if i <= ids.index(area_id) or a in spots]
    _spot(db, cid, before, ids)
    db.execute("UPDATE lesson_evals SET hidden = 0 WHERE course_id = ? AND area_id = ?", (cid, area_id))


def hide(db, cid, area_id, off=True):
    """진도표에서 빼기·다시 넣기(계획서는 그대로, 자리는 기억)."""
    rows, gone = evals(db, lessons.course(db, cid))
    lessons._need(any(e["area_id"] == area_id for e in rows + gone), "이 진도표에 없는 평가입니다")
    if not off:   # 자리를 정한 적 없이 뺐던 것(ord -1)은 줄째 지워 원래 차례로
        db.execute("DELETE FROM lesson_evals WHERE course_id = ? AND area_id = ? AND ord = -1", (cid, area_id))
        db.execute("UPDATE lesson_evals SET hidden = 0 WHERE course_id = ? AND area_id = ?", (cid, area_id))
        return
    db.execute("INSERT INTO lesson_evals(course_id, area_id, ord, hidden) VALUES(?, ?, -1, 1) "
               "ON CONFLICT(course_id, area_id) DO UPDATE SET hidden = 1", (cid, area_id))


def shift(db, cid, step_id, to):
    """step_id 앞에 있던 평가 줄을 to 차시 앞으로(차시를 지우거나 옮기기 직전). 옮긴 평가 번호 목록을 돌려줌."""
    rows = db.query("SELECT area_id, before_step AS at FROM lesson_evals WHERE course_id = ? AND NOT (hidden = 1 AND ord = -1) ORDER BY ord", (cid,))
    ids = [r["area_id"] for r in rows if r["at"] == step_id]
    if ids:   # 옮겨 간 자리에 원래 있던 평가보다 앞에. 차례 번호는 늘 0부터 다시 매김 (빼기를 쌓으면 앞뒤가 바뀌었음, 12-28)
        _spot(db, cid, to, ids + [r["area_id"] for r in rows if r["at"] == to])
    return ids


def _spot(db, cid, before, ids):
    """평가들을 before 차시 앞에 이 차례로. 아직 자리 줄이 없던 평가는 새로 만듦."""
    with db.lock, db.conn:
        db.conn.executemany("INSERT INTO lesson_evals(course_id, area_id, before_step, ord, hidden) VALUES(?, ?, ?, ?, 0) "
                            "ON CONFLICT(course_id, area_id) DO UPDATE SET before_step = excluded.before_step, ord = excluded.ord",
                            [(cid, a, before, i) for i, a in enumerate(ids)])


def anchor(db, cid, step_id, area_ids):
    """이 평가들을 step_id 차시 앞에 놓음(지운 차시 되살리기, 평가와 차시 사이로 끌어 놓기).
    자리를 정한 적 없이 맨 끝에 보이던 평가(지필고사)도 놓은 자리에 붙음."""
    if not isinstance(area_ids, list):
        return
    rows, off = evals(db, lessons.course(db, cid))
    known = {e["area_id"] for e in rows + off}
    _spot(db, cid, step_id, [a for a in area_ids[:evalplan.MAX_AREAS] if not isinstance(a, bool) and a in known])


def pin_end(db, cid, step_id):
    """맨 끝에 차시를 더 붙이면, 선생님이 맨 끝에 놓아 둔 평가는 새 차시들 앞에 그대로 있음."""
    db.execute("UPDATE lesson_evals SET before_step = ? WHERE course_id = ? AND before_step IS NULL AND hidden = 0", (step_id, cid))
