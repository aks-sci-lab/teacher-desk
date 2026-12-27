"""평가 홈·과목별 학기 평가계획서 (V1, 선생님 2026-12-07 "과목별 계획서 → 내 담당만 평가 카드").

- 과목(eval_subject) → 학기마다 평가계획서 하나(eval_plan, 학년도·학기) → 영역 줄(eval_area: 지필/수행, 비율·시기·방법·담당).
- 공동 교사: 전체 계획서를 다 쓰되 진행은 '내 몫'만. 영역 줄의 owner 가 me(내가 다)·split(나눔)·other(공동 교사만).
  내 몫은 반(my_classes, 예: 1~5반)이나 문항·영역(my_items, 예: 1~13번)으로 적음 — 둘 다 됨(선생님 12-07 추천대로).
- 평가(eval_draft, desk/evalwb.py)는 area_id 로 영역 줄에, subject_id 로 과목에 붙음. 옛 평가는 둘 다 비어 있어
  홈 '계획서에 안 붙은 평가' 칸에 그대로 보임(자료는 안 바뀜). 점수 없는 활동(자기 평가서)은 과목에만 붙음.
- 4단계(준비·만들기·진행·채점) 상태는 평가 자료에서 셈(따로 저장하지 않음).
- 학생 이름은 여기 없음. 공동 교사 이름만(이 PC 안에서만).
"""

import json
import re
from datetime import date, datetime

from . import evalgone

KINDS = ("written", "perf")
OWNERS = ("me", "split", "other")
PLAN_STATUS = ("draft", "done", "changed")   # changed = 결재 뒤 고침(12-10 가상 교사 정-마)
MAX_SUBJECTS = 30
MAX_AREAS = 20
# 새 계획서에 [기본 줄 넣기]: 지필 두 번 + 수행 두 개 (흔한 고등학교 틀, 비율은 선생님이 고침)
STARTER = (
    ("written", "지필 1차", "중간고사", 30),
    ("written", "지필 2차", "기말고사", 30),
    ("perf", "수행 A", "", 20),
    ("perf", "수행 B", "", 20),
)


class PlanError(Exception):
    pass


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _s(v, limit=200):
    if v is None or isinstance(v, bool) or not isinstance(v, (str, int, float)):
        return ""
    return str(v).strip()[:limit]


def current_term(today=None):
    """학년도·학기: 3~8월 = 1학기, 9~2월 = 2학기(1·2월은 앞 학년도)."""
    d = today or date.today()
    if d.month >= 3:
        return d.year, 1 if d.month <= 8 else 2
    return d.year - 1, 2


_CLS = r"(?:([1-3])\s*-\s*)?(\d{1,2})"
_CLS_ONE = re.compile(_CLS + r"\s*반?")
_CLS_RANGE = re.compile(_CLS + r"\s*반?\s*[~∼～–]\s*" + _CLS + r"\s*반?")


def class_items(text):
    """여러 반 글 → [(학년 또는 None, 반 번호) | 못 읽은 글]. 계획서(parse_classes)와 브리핑(evalrun.expand)이 같은 글을 같게 읽는 한 곳(점검 1).
    '1,2반'·'1·2·3반'·'1 2 3반'·'1반~4반'·'1-1~1-4'·'2-1, 2-3'·'1~5반, 7반'. '6-10반'은 6~10반, '1-3'은 1학년 3반, '1-3반'은 1~3반(같은 학년이 되풀이되면 1학년 3반)."""
    t = re.sub(r"\s*([~∼～–-])\s*", r"\1", str(text or "").strip())
    parts = []
    for p in re.split(r"[,·/、\n]|\s{2,}", t):
        p = p.strip()
        words = p.split()
        parts += words if len(words) > 1 and all(_CLS_ONE.fullmatch(w) or _CLS_RANGE.fullmatch(w) or w == "반" for w in words) else [p]
    heads = [m.group(1) for p in parts if (m := re.fullmatch(r"([1-3])-(\d{1,2})\s*반?", p))]
    many = len(heads) > 1 and len(set(heads)) == 1
    out = []
    for p in parts:
        if not p or p == "반":
            continue
        m = re.fullmatch(r"(\d{1,2})-(\d{1,2})(\s*반)?", p)
        if m and not (m.group(1) in "123" and (not m.group(3) or many)):
            lo, hi, g = int(m.group(1)), int(m.group(2)), None
        elif m := _CLS_RANGE.fullmatch(p):
            lo, hi, g = int(m.group(2)), int(m.group(4)), m.group(1) or m.group(3)
        elif m := _CLS_ONE.fullmatch(p):
            lo = hi = int(m.group(2))
            g = m.group(1)
        else:
            out.append(p)
            continue
        lo, hi = min(lo, hi), max(lo, hi)
        out += [(int(g) if g else None, n) for n in range(lo, min(hi, lo + 40) + 1) if n]
    return out


def parse_classes(text):
    """'1~5반, 7반' → [1, 2, 3, 4, 5, 7]. 숫자가 없으면 []."""
    out = set()
    for x in class_items(re.sub(r"[1-3]\s*학년", " ", text or "")):
        out |= {x[1]} if isinstance(x, tuple) else {int(n) for n in re.findall(r"\d+", x)}
    return sorted(out)


# ---------------------------------------------------------------- 과목
def list_subjects(db):
    return db.query("SELECT id, name, grade, classes, teachers FROM eval_subject ORDER BY sort, id")


def get_subject(db, sid):
    r = db.one("SELECT id, name, grade, classes, teachers FROM eval_subject WHERE id = ?", (sid,))
    if not r:
        raise PlanError("없는 과목이에요. 위 과목 칩에서 다시 골라 주세요.")
    return r


def save_subject(db, sid, body):
    name = _s(body.get("name"), 40)
    if not name:
        raise PlanError("과목 이름을 써 주세요.")
    grade = _s(body.get("grade"), 20)
    vals = (name, f"{grade}학년" if re.fullmatch(r"[1-3]", grade) else grade, _s(body.get("classes"), 60), _s(body.get("teachers"), 100))
    if sid is None:
        if len(list_subjects(db)) >= MAX_SUBJECTS:
            raise PlanError(f"과목은 {MAX_SUBJECTS}개까지예요.")
        top = db.one("SELECT MAX(sort) AS m FROM eval_subject")["m"] or 0
        sid = db.execute("INSERT INTO eval_subject (name, grade, classes, teachers, sort, created_at) VALUES (?,?,?,?,?,?)",
                         (*vals, top + 1, _now()))
    else:
        get_subject(db, sid)
        db.execute("UPDATE eval_subject SET name = ?, grade = ?, classes = ?, teachers = ? WHERE id = ?", (*vals, sid))
    return get_subject(db, sid)


def delete_subject(db, sid):
    """과목·계획서·영역 줄을 지움. 그 과목의 평가(블록·답)는 지우지 않고 '계획서에 안 붙은 평가'로 돌림."""
    get_subject(db, sid)
    with db.lock, db.conn:
        plans = [r[0] for r in db.conn.execute("SELECT id FROM eval_plan WHERE subject_id = ?", (sid,))]
        for pid in plans:
            db.conn.execute("UPDATE eval_draft SET area_id = NULL WHERE area_id IN (SELECT id FROM eval_area WHERE plan_id = ?)", (pid,))
            db.conn.execute("DELETE FROM eval_area WHERE plan_id = ?", (pid,))
        db.conn.execute("DELETE FROM eval_plan WHERE subject_id = ?", (sid,))
        db.conn.execute("UPDATE eval_draft SET subject_id = NULL WHERE subject_id = ?", (sid,))
        db.conn.execute("DELETE FROM eval_subject WHERE id = ?", (sid,))


# ---------------------------------------------------------------- 계획서·영역 줄
def _plan_row(db, pid):
    r = db.one("SELECT * FROM eval_plan WHERE id = ?", (pid,))
    if not r:
        raise PlanError("없는 계획서예요. 화면을 새로 불러 주세요.")
    return r


def get_plan(db, sid, year, term, create=True):
    get_subject(db, sid)
    if not (2000 <= int(year) <= 2100 and int(term) in (1, 2)):
        raise PlanError("학년도·학기가 맞지 않아요.")
    r = db.one("SELECT * FROM eval_plan WHERE subject_id = ? AND year = ? AND term = ?", (sid, year, term))
    if r or not create:
        return r
    pid = db.execute("INSERT INTO eval_plan (subject_id, year, term, updated_at) VALUES (?,?,?,?)", (sid, year, term, _now()))
    return _plan_row(db, pid)


def save_plan(db, pid, body):
    p = _plan_row(db, pid)
    status = body.get("status", p["status"])
    if status not in PLAN_STATUS:
        raise PlanError("계획서 상태가 맞지 않아요.")
    note = _s(body.get("note"), 2000) if "note" in body else p["note"]
    if "status" not in body and note != p["note"] and status == "done":
        status = "changed"
    if status == "done":   # 다시 결재 끝 → 고친 줄 표시 지움
        db.execute("UPDATE eval_area SET filled = '' WHERE plan_id = ? AND filled = 'changed'", (pid,))
    db.execute("UPDATE eval_plan SET status = ?, note = ?, updated_at = ? WHERE id = ?", (status, note, _now(), pid))
    return _plan_row(db, pid)


def _ratio(v):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return 0.0
    if n != n:
        return 0.0
    return round(min(100.0, max(0.0, n)), 1)


def _area_vals(body, cur=None):
    cur = cur or {}
    get = lambda k, lim=200: _s(body[k], lim) if k in body else cur.get(k, "")   # noqa: E731
    kind = body.get("kind", cur.get("kind", "perf"))
    owner = body.get("owner", cur.get("owner", "me"))
    if kind not in KINDS:
        raise PlanError("영역 종류는 지필·수행 중 하나예요.")
    if owner not in OWNERS:
        raise PlanError("담당이 맞지 않아요.")
    label = get("label", 20) or ("지필" if kind == "written" else "수행")
    return {"kind": kind, "label": label, "title": get("title", 80), "ratio": _ratio(body["ratio"]) if "ratio" in body else cur.get("ratio", 0),
            "when_text": get("when_text", 30), "method": get("method", 120), "owner": owner,
            "my_classes": get("my_classes", 60), "my_items": get("my_items", 60), "teacher": get("teacher", 40)}


def get_area(db, aid):
    r = db.one("SELECT * FROM eval_area WHERE id = ?", (aid,))
    if not r:
        raise PlanError("없는 영역 줄이에요. 화면을 새로 불러 주세요.")
    return r


def add_area(db, pid, body):
    _plan_row(db, pid)
    n = db.one("SELECT COUNT(*) AS n, MAX(sort) AS m FROM eval_area WHERE plan_id = ?", (pid,))
    if n["n"] >= MAX_AREAS:
        raise PlanError(f"영역 줄은 {MAX_AREAS}개까지예요.")
    v = _area_vals(body)
    aid = db.execute("INSERT INTO eval_area (plan_id, kind, label, title, ratio, when_text, method, owner, my_classes, my_items, teacher, sort) "
                     "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", (pid, *v.values(), (n["m"] or 0) + 1))
    _touch(db, pid, aid)
    return get_area(db, aid)


def save_area(db, aid, body):
    cur = get_area(db, aid)
    v = _area_vals(body, cur)
    db.execute("UPDATE eval_area SET kind = ?, label = ?, title = ?, ratio = ?, when_text = ?, method = ?, owner = ?, "
               "my_classes = ?, my_items = ?, teacher = ?, filled = '' WHERE id = ?", (*v.values(), aid))   # 고치면 '파일에서' 표시 지움
    _touch(db, cur["plan_id"], aid)
    return get_area(db, aid)


def delete_area(db, aid):
    """영역 줄만 지움. 붙어 있던 평가는 지우지 않고 과목에만 붙은 채로 남김."""
    cur = get_area(db, aid)
    with db.lock, db.conn:
        db.conn.execute("UPDATE eval_draft SET area_id = NULL WHERE area_id = ?", (aid,))
        db.conn.execute("DELETE FROM eval_area WHERE id = ?", (aid,))
    _touch(db, cur["plan_id"], 0)


def order_areas(db, pid, ids):
    _plan_row(db, pid)
    mine = {r["id"] for r in db.query("SELECT id FROM eval_area WHERE plan_id = ?", (pid,))}
    if not isinstance(ids, list) or set(ids) != mine:
        raise PlanError("줄 순서가 맞지 않아요. 화면을 새로 불러 주세요.")
    with db.lock, db.conn:
        db.conn.executemany("UPDATE eval_area SET sort = ? WHERE id = ?", [(i, a) for i, a in enumerate(ids)])
    _touch(db, pid)


def add_starter(db, pid):
    if db.one("SELECT 1 FROM eval_area WHERE plan_id = ?", (pid,)):
        raise PlanError("이미 영역 줄이 있어요.")
    for kind, label, title, ratio in STARTER:
        add_area(db, pid, {"kind": kind, "label": label, "title": title, "ratio": ratio})


def _touch(db, pid, aid=None):
    """aid 를 주면 내용이 바뀐 것: 결재 끝 계획서는 '결재 뒤 고침'으로, 그 줄은 filled='changed'(고친 줄 표시, 12-10 정-마)."""
    db.execute("UPDATE eval_plan SET updated_at = ? WHERE id = ?", (_now(), pid))
    if aid is None:
        return
    st = db.one("SELECT status FROM eval_plan WHERE id = ?", (pid,))
    if st and st["status"] in ("done", "changed"):
        db.execute("UPDATE eval_plan SET status = 'changed' WHERE id = ?", (pid,))
        if aid:
            db.execute("UPDATE eval_area SET filled = 'changed' WHERE id = ?", (aid,))


def areas(db, pid):
    return db.query("SELECT * FROM eval_area WHERE plan_id = ? ORDER BY sort, id", (pid,))


def checks(plan, rows, subject):
    """계획서 빈 곳·어긋난 곳(규칙으로만, AI 아님) → 주황 한 줄씩."""
    out = []
    if not rows:
        return ["영역 줄이 없어요. [기본 줄 넣기]나 [+ 영역 줄]로 시작하세요."]
    total = round(sum(r["ratio"] for r in rows), 1)
    if total != 100:
        out.append(f"반영 비율 합이 {total:g}%예요. 100%가 되게 맞춰 주세요.")
    no_when = []   # 시기 빈 줄은 한 줄로 모음 (12-08 가상 교사 점검 2어-4: 줄마다 따로면 노트북에서 표보다 길어짐)
    for r in rows:
        name = r["label"] + (f" {r['title']}" if r["title"] else "")
        if not r["when_text"]:
            no_when.append(name)
        if r["owner"] != "me" and not r["teacher"]:
            out.append(f"'{name}' 공동 교사 몫인데 누가 맡는지 비어 있어요.")
        if r["owner"] == "split" and not (r["my_classes"] or r["my_items"]):
            out.append(f"'{name}' 내 몫(반이나 문항)이 비어 있어요.")
    if len(no_when) == 1:
        out.insert(1 if total != 100 else 0, f"'{no_when[0]}' 시기가 비어 있어요.")
    elif no_when:
        out.insert(1 if total != 100 else 0, f"시기가 빈 줄 {len(no_when)}개: " + ", ".join(no_when))
    if not (plan["note"] or "").strip():
        out.append("유의점(결시생·전입생 처리 등)이 비어 있어요.")
    return out


# ---------------------------------------------------------------- 평가 하나의 4단계 상태
def _sheet(text):
    try:
        s = json.loads(text)
        return s if isinstance(s, dict) else {}
    except ValueError:
        return {}


def _blocks(s):
    return sum(len(a.get("items") or []) for p in s.get("pages") or [] for a in p.get("acts") or [])


def _class_states(db, draft):
    rows = db.query("SELECT eval_id, name FROM eval_class WHERE draft_id = ? ORDER BY rowid", (draft["id"],))
    ids = [r["eval_id"] for r in rows]
    last = {(r["name"] or "").strip(): r["eval_id"] for r in rows}   # 지운 반을 같은 이름으로 다시 더했으면 한 반(점검 144: '4/3반 끝')
    again = {r["eval_id"] for r in rows if (r["name"] or "").strip() and last[r["name"].strip()] != r["eval_id"]}
    if draft.get("eval_id") and draft["eval_id"] not in ids:
        ids.insert(0, draft["eval_id"])
    out = []
    for e in ids:
        st = evalgone.shown(db, e)
        if st == evalgone.GONE and e in again:
            continue
        if st:
            out.append("closed" if st == evalgone.GONE else st)   # 클라우드에서 지웠어도 답을 받아 둔 반은 끝난 반
    return out


def stages(db, draft, target=0):
    """draft: eval_draft 줄(sheet 글 포함). target: 내 몫 반 수(0 = 모름). → {mode, steps[4], now, next}"""
    s = _sheet(draft["sheet"])
    mode = s.get("mode") if s.get("mode") in ("paper", "self") else "tablet"
    n_blocks = _blocks(s)
    n_rubric = len(s.get("rubric") or [])
    cls = _class_states(db, draft)
    closed = sum(1 for c in cls if c == "closed")
    is_open = any(c == "open" for c in cls)
    goal = target or len(cls)
    steps = {}
    if mode == "self":
        steps["plan"] = ("none", "없음")
    else:
        steps["plan"] = ("done", f"기준 {n_rubric}요소") if n_rubric else ("now", "계획서·채점 기준")
    if mode == "paper":
        steps["build"] = ("done", f"블록 {n_blocks}개") if n_blocks else ("todo", "블록 0개")
        steps["run"] = ("todo", "인쇄·스캔")
    else:
        steps["build"] = ("done", f"블록 {n_blocks}개 · 올림") if cls else (("now" if n_blocks else "todo"), f"블록 {n_blocks}개")
        if not cls:
            steps["run"] = ("todo", "올리면 시작")
        elif goal and closed >= goal:
            steps["run"] = ("done", f"{closed}/{goal}반 끝")
        else:
            steps["run"] = ("now", ("지금 열림 · " if is_open else "") + f"{closed}/{goal}반 끝" if goal else "진행 중")
    steps["grade"] = ("none", "없음") if mode == "self" else ("todo", "채점 앱")
    order = ("plan", "build", "run", "grade")
    # 지금 단계 = 끝나지 않은 첫 단계(준비가 비어도 블록을 만들고 있으면 만들기)
    now = next((k for k in order if steps[k][0] not in ("done", "none")), "grade")
    if now == "plan" and n_blocks:
        now = "build"
    if mode == "paper" and steps["build"][0] == "done":
        now = "run"
    if cls and now in ("plan", "build"):   # 이미 올려 열었으면 계획서·기준이 비어 있어도 진행이 지금 단계(점검 59)
        now = "run"
    out = []
    for k in order:
        st, text = steps[k]
        if k == now and st == "todo":
            st = "now"
        out.append({"id": k, "state": st, "text": text})
    label = {"plan": "준비 이어 하기", "build": "만들기 이어 하기", "run": "진행 보기", "grade": "채점하기"}[now]
    if mode == "self":
        label = "받은 답 보기" if cls else "문항 고치기"
    return {"mode": mode, "steps": out, "now": now, "next": label}


# ---------------------------------------------------------------- 홈에 보일 것 한 번에
def _draft_card(db, r, target=0):
    return {"id": r["id"], "title": r["title"], "updated_at": r["updated_at"], "eval_id": r["eval_id"],
            "area_id": r["area_id"], "subject_id": r["subject_id"], **stages(db, r, target)}


def home(db, sid=None, year=None, term=None):
    subjects = list_subjects(db)
    y0, t0 = current_term()
    year, term = int(year or y0), int(term or t0)
    loose = [_draft_card(db, r) for r in db.query(
        "SELECT * FROM eval_draft WHERE subject_id IS NULL AND area_id IS NULL ORDER BY updated_at DESC, id DESC")]
    out = {"subjects": subjects, "year": year, "term": term, "now": [y0, t0], "loose": loose,
           "subject": None, "plan": None, "areas": [], "extra": [], "checks": []}
    if not subjects:
        return out
    sub = next((x for x in subjects if x["id"] == sid), subjects[0])
    out["subject"] = sub
    plan = get_plan(db, sub["id"], year, term)
    rows = areas(db, plan["id"])
    all_cls = len(parse_classes(sub["classes"]))
    area_ids = [r["id"] for r in rows]
    for r in rows:
        target = len(parse_classes(r["my_classes"])) if r["my_classes"] else (all_cls if r["owner"] == "me" else 0)
        r["drafts"] = [_draft_card(db, d, target) for d in db.query(
            "SELECT * FROM eval_draft WHERE area_id = ? ORDER BY id", (r["id"],))]
        r["target"] = target
    out.update(plan=plan, areas=rows, checks=checks(plan, rows, sub))
    # 이 과목에 붙었지만 영역 줄이 없는 평가(점수 없는 활동·다른 학기 줄이 지워진 것)
    q = "SELECT * FROM eval_draft WHERE subject_id = ? AND (area_id IS NULL"
    q += f" OR area_id NOT IN ({','.join('?' * len(area_ids))}))" if area_ids else ")"
    extra = db.query(q + " ORDER BY updated_at DESC", (sub["id"], *area_ids))
    # 다른 학기 영역 줄에 붙은 평가는 그 학기에서 보이므로 뺌
    other_terms = {r["id"] for r in db.query("SELECT a.id FROM eval_area a JOIN eval_plan p ON a.plan_id = p.id "
                                             "WHERE p.subject_id = ? AND p.id != ?", (sub["id"], plan["id"]))}
    self_row = db.one("SELECT * FROM eval_draft WHERE id = ?", (plan["self_id"],)) if plan.get("self_id") else None
    out["self"] = _draft_card(db, self_row) if self_row else None
    # 다른 학기의 자기 평가서도 그 학기에서만 보임
    self_ids = {r["self_id"] for r in db.query("SELECT self_id FROM eval_plan WHERE subject_id = ? AND self_id IS NOT NULL", (sub["id"],))}
    out["extra"] = [_draft_card(db, d) for d in extra if d["area_id"] not in other_terms and d["id"] not in self_ids]
    return out


def make_self(db, pid):
    """이 과목·학기 학생 자기 평가서(학기에 하나, 선생님 2026-12-09): 있으면 그것, 없으면 기본 틀로 새로 만들어 계획서에 붙임."""
    from . import evalwb
    plan = _plan_row(db, pid)
    if plan.get("self_id") and db.one("SELECT 1 FROM eval_draft WHERE id = ?", (plan["self_id"],)):
        return evalwb.get_draft(db, plan["self_id"])
    sub = get_subject(db, plan["subject_id"])
    d = evalwb.create_draft(db, f"{sub['name']} {plan['term']}학기 자기 평가서", None, "self", subject_id=sub["id"])
    db.execute("UPDATE eval_plan SET self_id = ? WHERE id = ?", (d["id"], pid))
    return d


def link_draft(db, did, area_id=None, subject_id=None):
    """평가를 영역 줄(그 과목도 같이)이나 과목에만 붙이거나(둘 다 None 이면) 뗌."""
    if not db.one("SELECT 1 FROM eval_draft WHERE id = ?", (did,)):
        raise PlanError("없는 평가예요.")
    if area_id is not None:
        a = get_area(db, area_id)
        subject_id = _plan_row(db, a["plan_id"])["subject_id"]
    elif subject_id is not None:
        get_subject(db, subject_id)
    db.execute("UPDATE eval_draft SET area_id = ?, subject_id = ? WHERE id = ?", (area_id, subject_id, did))


def draft_stages(db, did):
    """평가 하나 화면의 머리 줄·4단계 막대: 4단계 상태 + 붙은 과목·영역 이름."""
    r = db.one("SELECT * FROM eval_draft WHERE id = ?", (did,))
    if not r:
        raise PlanError("없는 평가예요.")
    area = db.one("SELECT * FROM eval_area WHERE id = ?", (r["area_id"],)) if r.get("area_id") else None
    sub = db.one("SELECT * FROM eval_subject WHERE id = ?", (r["subject_id"],)) if r.get("subject_id") else None
    target = 0
    if area:
        target = len(parse_classes(area["my_classes"])) if area["my_classes"] else \
            (len(parse_classes(sub["classes"])) if sub and area["owner"] == "me" else 0)
    st = stages(db, r, target)
    st["subject"] = sub["name"] if sub else ""
    st["area"] = (area["label"] + (f" · {area['ratio']:g}%" if area["ratio"] else "")) if area else ""
    st["classes"] = (area["my_classes"] or (sub["classes"] if sub else "")) if area else ""
    st["class_names"] = class_names(sub["grade"] if sub else "", (area["my_classes"] if area else "") or (sub["classes"] if sub else ""))
    return st


def class_names(grade, classes):
    """반 더하기 팝업이 미리 골라 둘 반 이름: ('1', '1~3반') → ['1-1', '1-2', '1-3'] — 브리핑·나이스와 같은 한 양식
    (2026-12-16 선생님 "양식이 안맞는거 같아"). 학년 숫자가 없으면 '1반'."""
    g = re.search(r"\d+", grade or "")
    return [f"{int(g.group())}-{n}" if g else f"{n}반" for n in parse_classes(classes)]
