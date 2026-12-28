"""평가 날짜 후보: 계획서 '시기'와 그 반의 내 수업 날(myclassdays)을 맞춤 (2026-12-28 업무 잇기 나1-②).

- 후보는 보여 주기만 한다. 저장은 선생님이 누를 때만(fill), 빈 반만 채우고, 되돌리기 한 번에 모두 돌아온다(undo).
- 후보에서 넣은 줄은 eval_run.source = 'pick' 이고 교시도 적는다. 나중에 교체·학사일정이 바뀌어 그 수업이 없어지면 gone 으로 알린다.
- 시기에 맞는 날이 있을 때만 한 번에 넣을 후보(best)를 준다. 시기가 비었거나 그때 수업이 없으면 다음 수업 날 몇 개를 고르게만 한다.
"""

import re
from calendar import monthrange
from datetime import date, datetime

from . import evaldash, evalplan, evalrun, myclassdays

NEXT = 4      # 시기를 모를 때 보여 줄 다음 수업 날 수
SOURCE = "pick"
_PART = {"초": (1, 10), "초순": (1, 10), "상순": (1, 10), "중": (11, 20), "중순": (11, 20), "말": (21, 31), "하순": (21, 31)}


def _month(mo, year, d1=1, d2=31):
    y = int(year) + (1 if mo <= 2 else 0)
    last = monthrange(y, mo)[1]
    return date(y, mo, d1), date(y, mo, min(d2, last))


def _one(t, year):
    """시기 글 한 토막 → (첫날, 끝날) 또는 None."""
    d = evaldash.plan_day(t, year)
    if d:
        return (date.fromisoformat(d),) * 2
    w = evaldash.plan_week(t, year)
    if w:
        return tuple(map(date.fromisoformat, w))
    m = re.fullmatch(r"(\d{1,2})\s*월\s*(초순?|상순|중순?|말|하순)?", t)
    if m and 1 <= int(m[1]) <= 12:
        return _month(int(m[1]), year, *_PART.get(m[2], (1, 31)))
    return None


def when_span(text, year):
    """계획서 '시기' → (첫날, 끝날), 못 읽으면 None. '12/17'·'12월 4주'·'10월'·'11월 초'·'11~12월'·'10월 3~4주'·'10/12~10/16'·'11월 4주~12월 1주'.
    달이 없는 '3~4주'는 몇 월인지 몰라 읽지 않는다."""
    t = re.sub(r"\s*\([월화수목금토일](?:요일)?\)", "", re.sub(r"\s+", " ", str(text or "")).strip())
    if not t:
        return None
    one = _one(t, year)
    if one:
        return one
    m = re.fullmatch(r"(.+?)\s*[~∼～–]\s*(.+)", t)
    if not m:
        return None
    a, b = m[1].strip(), m[2].strip()
    mo = re.match(r"(\d{1,2})\s*(월|[/.])", a)
    if re.fullmatch(r"\d{1,2}", a):          # '11~12월'·'3~4주'
        a += "월" if re.fullmatch(r"\d{1,2}\s*월", b) else ""
    elif mo and mo[2] == "월" and re.fullmatch(r".*월\s*[1-6]", a) and re.search(r"[1-6]\s*(?:주|주차|째\s*주)$", b):   # '10월 3~4주'
        a += "주"
    if mo and re.fullmatch(r"[1-6]\s*(?:주|주차|째\s*주)|\d{1,2}\s*일?", b):      # 뒤쪽에 달이 없으면 앞의 달
        b = f"{mo[1]}월 {b}"
    if re.fullmatch(r"\d{1,2}\s*월\s*\d{1,2}", b) and not a.endswith("주"):
        b += "일"
    x, y = _one(a, year), _one(b, year)
    return (x[0], y[1]) if x and y and x[0] <= y[1] else None


# ---------------------------------------------------------------- 후보
def _period(ps):
    """[3, 4] → '3~4', [2, 5] → '2·5'."""
    ps = sorted(set(ps))
    return f"{ps[0]}~{ps[-1]}" if len(ps) > 1 and ps[-1] - ps[0] == len(ps) - 1 else "·".join(map(str, ps))


def _days(lessons):
    """수업 줄들 → 날마다 하나 [{date, period, note}]."""
    by = {}
    for x in lessons:
        by.setdefault(x["date"], []).append(x)
    return [{"date": d, "period": _period([x["p"] for x in xs]), "note": next((x["note"] for x in xs if x["note"]), "")} for d, xs in by.items()]


def _of_class(found, cls, grade):
    """내 수업에서 그 반 것. 계획서에 학년이 없어 '3반' 이면 '1-3'·'2-3' 가운데 하나뿐일 때만."""
    m = re.fullmatch(r"(\d+)반", cls)
    if cls in found["found"] or grade or not m:
        return cls
    same = [c for c in found["found"] if re.fullmatch(rf"\d+-{m[1]}", c)]
    return same[0] if len(same) == 1 else cls


def _area(db, area_id):
    a = evalplan.get_area(db, area_id)
    return a, db.one("SELECT subject_id, year, term FROM eval_plan WHERE id = ?", (a["plan_id"],))


def _find(db, plan, today, far):
    return myclassdays.find(db, plan["subject_id"], plan["year"], plan["term"], None, today, max(myclassdays.WEEKS, (far - today).days // 7 + 1))


def _gone(found, cls, run, today):
    """후보에서 넣은 예정일인데 그 시간 내 수업이 없어졌나. 시간표를 믿을 수 없으면(학기 다름 등) 아니라고 봄."""
    if run["source"] != SOURCE or run["done"] or run["planned"] < today.isoformat() or found["why"] not in (None, "no_days") or cls not in found["found"]:
        return False
    return not any(d["date"] == run["planned"] and d["period"] == run["period"] for d in _days(found["classes"].get(cls, [])))


def _far(runs, today, *more):
    """후보에서 넣은 예정일 가운데 가장 먼 날까지는 봐야 함."""
    return max([today, *more, *(date.fromisoformat(r["planned"]) for r in runs if r["source"] == SOURCE and r["planned"])])


def picks(db, area_id, today=None):
    """{why, text, when, classes: {반: {days: [{date, period, note}], best: 0 또는 None, period, gone}}}
    days 는 아직 날짜를 안 넣은 반(또는 gone)에만. best 는 [모두 넣기]에 쓸 차례."""
    today = today or date.today()
    a, plan = _area(db, area_id)
    when = (a.get("when_text") or "").strip()
    span = when_span(when, plan["year"])
    r = evalrun.runs(db, area_id)
    found = _find(db, plan, today, _far(r["classes"], today, span[1] if span else today))
    out, missed = {}, False
    for x in r["classes"]:
        c = _of_class(found, x["cls"], r["grade"])
        gone = _gone(found, c, x, today)
        o = out[x["cls"]] = {"days": [], "best": None, "period": x["period"], "gone": gone}
        if x["done"] or (x["planned"] and not gone):
            continue
        days = _days(found["classes"].get(c, []))
        inside = [d for d in days if span and span[0].isoformat() <= d["date"] <= span[1].isoformat()]
        o["days"] = inside or days[:NEXT]
        if inside and not gone:
            o["best"] = next((i for i, d in enumerate(inside) if not d["note"]), None)   # 고사·행사가 있는 날뿐이면 한 번에 넣지 않고 고르게만
        missed = missed or bool(when and days and not inside)
    text = found["text"]
    if missed and not found["why"]:
        text = " ".join(filter(None, [f"계획서 시기 '{when}'에 맞는 수업 날이 없어 다음 수업 날을 보여 드려요." if span
                                      else f"계획서 시기 '{when}'을(를) 날짜로 읽지 못해 다음 수업 날을 보여 드려요.", text]))
    return {"why": found["why"], "text": text, "when": when, "classes": out}


def gone_classes(db, area_id, runs, today=None):
    """평가 첫 화면용: 후보에서 넣은 예정일의 수업이 없어진 반들. runs = {반: eval_run 줄}. 그런 줄이 없으면 시간표를 안 읽음."""
    today = today or date.today()
    mine = {c: r for c, r in runs.items() if r["source"] == SOURCE and r["planned"] >= today.isoformat() and not r["done"]}
    if not mine:
        return set()
    _, plan = _area(db, area_id)
    grade = evalrun.area_classes(db, area_id)[1]
    found = _find(db, plan, today, _far(mine.values(), today))
    return {c for c, r in mine.items() if _gone(found, _of_class(found, c, grade), r, today)}


# ---------------------------------------------------------------- 넣기·되돌리기
def _row(db, area_id, cls):
    return db.one("SELECT planned, done, period, source FROM eval_run WHERE area_id = ? AND cls = ?", (area_id, cls)) or \
        {"planned": "", "done": "", "period": "", "source": ""}


def _write(db, area_id, cls, planned, period, source):
    db.conn.execute("INSERT INTO eval_run (area_id, cls, planned, period, source, updated_at) VALUES (?,?,?,?,?,?) "
                    "ON CONFLICT(area_id, cls) DO UPDATE SET planned = excluded.planned, period = excluded.period, "
                    "source = excluded.source, updated_at = excluded.updated_at",
                    (area_id, cls, planned, period, source, datetime.now().isoformat(timespec="seconds")))


def fill(db, items):
    """[{area_id, cls, planned, period, over}] 를 한꺼번에. 다른 창에서 이미 넣은 반은 건드리지 않음(over 는 없어진 수업을 바꿀 때).
    → 되돌릴 때 쓸 목록 [{area_id, cls, planned, was: {planned, period, source}}]."""
    ready = []
    for it in items:
        cls = evalrun.norm_class(it["cls"], evalrun.area_classes(db, it["area_id"])[1])
        day = evalrun._day(it["planned"])
        if not cls or len(cls) > 40 or not day:
            raise evalrun.RunError("반과 날짜를 골라 주세요.")
        ready.append((it["area_id"], cls, day, str(it.get("period") or "").strip()[:20], bool(it.get("over"))))
    done = []
    with db.lock, db.conn:
        for area, cls, day, period, over in ready:
            cur = _row(db, area, cls)
            if cur["done"] or (cur["planned"] and not over):
                continue
            _write(db, area, cls, day, period, SOURCE)
            done.append({"area_id": area, "cls": cls, "planned": day, "was": {k: cur[k] for k in ("planned", "period", "source")}})
    return done


def undo(db, done):
    """fill 이 돌려준 목록을 넣기 전으로. 그 사이 선생님이 고친 반은 그대로. → 되돌린 수."""
    n = 0
    with db.lock, db.conn:
        for d in done:
            cur, was = _row(db, d["area_id"], d["cls"]), d["was"]
            if cur["planned"] != d["planned"] or cur["source"] != SOURCE or cur["done"]:
                continue
            _write(db, d["area_id"], d["cls"], evalrun._day(was.get("planned")), str(was.get("period") or "")[:20],
                   was.get("source") if was.get("source") in ("teacher", "cloud", SOURCE) else "")
            n += 1
    return n
