"""미제출 명단: 자기 평가서·태블릿 수행평가에서 아직 안 낸 학생을 반마다 뽑기
(선생님 2026-12-28 "자기평가서와 수행평가 미제출자 명단을 반별로 뽑을 수 있도록, 제출 안함과 아예 작성 안함 내용도 표시되도록").

학생 상태는 둘로 나눔(화면·인쇄·엑셀이 모두 이 낱말):
- 'unsent' 제출 안 함 = 쓴 글이 있는데 [제출]을 누르지 않음(다시 쓰라고 제출을 풀어 준 학생도)
- 'blank'  작성 안 함 = 들어오지 않았거나 한 글자도 안 씀(빈 채로 [제출]한 학생도 — 까닭을 note 에 적음)
- 'paper'  답안지 없음 = 종이로 본 평가: 제출 기록이 없으므로 채점 앱의 결시 표시·답안지 없는 학생(evaldash 와 같은 셈)
낸 뒤 고치는 중인 학생(submitted_at 이 남아 있음)은 낸 것(자리표 '제출(고치는 중)'과 같음, 점검 19).

- 따로 만든 자기 평가서 웹페이지(pass/self)로 받은 답은 desk/evalmissingweb.py 가 같은 모양으로.
- 결시 표시(인정·미인정·재응시)가 있어도 명단에서 빼지 않고 note 로 보임.
- 누구인지 모르는 답(명렬에 없음·이름 다름)은 odd 로 따로 — 낸 학생을 안 냈다고 하지 않게, 같은 학번이면 그 학생 note 에도.
- 이름은 이 PC 안에서만(화면·인쇄·엑셀). 기록에는 수만 남김.
"""

import json
import re

from . import evalcloud, evaldash, evalexport, evalgone, evalplan, evalroster, evalrun, evalseats, evalselfseat, evaltake, evalwb, selfeval, studentai
from .evalseatmatch import GONE as LEFT_ROSTER

RANK = {"blank": 0, "unsent": 1, "sent": 2}


def _state(seat, wrote):
    """자리 하나 → (상태, 까닭)."""
    if seat["status"] == "submitted" or seat["submitted_at"]:
        # 답을 다 받아 왔는데(pulled) 하나도 없을 때만 '빈 채로 냄' — 아직 안 받은 답을 없다고 하지 않게
        if seat["pulled"] and not wrote and not seat["done"]:
            return "blank", "빈 채로 제출함"
        return "sent", ""
    if wrote or seat["done"]:
        return "unsent", ""
    return "blank", "" if (seat["status"] or "new") == "new" and not seat["uid"] else "들어왔지만 안 씀"


def _seats(db, eval_id):
    """이 평가의 자리마다 {code, label, serial, sid, nh, state, why}."""
    row = db.one("SELECT sheet FROM eval_cloud WHERE eval_id = ?", (eval_id,))
    try:
        sheet = json.loads((row or {"sheet": ""})["sheet"] or "{}")
    except ValueError:
        sheet = {}
    items = {it["id"]: it for it in studentai._items(sheet) if it.get("kind") in evaltake.ANSWER_KINDS and it.get("id")}
    wrote = set()
    for a in db.query("SELECT code, item, t FROM eval_answer WHERE eval_id = ?", (eval_id,)):
        if a["code"] not in wrote and a["item"] in items and evalseats.answer_text(items[a["item"]], a["t"]).strip():
            wrote.add(a["code"])
    out = []
    for s in db.query("SELECT e.code, e.label, e.serial, e.status, e.uid, e.done, e.submitted_at, s.sid, s.nh, p.code IS NOT NULL AS pulled "
                      "FROM eval_seat e LEFT JOIN eval_selfseat s ON s.eval_id = e.eval_id AND s.code = e.code "
                      "LEFT JOIN eval_pulled p ON p.eval_id = e.eval_id AND p.code = e.code "
                      "WHERE e.eval_id = ? ORDER BY e.serial IS NULL, e.serial, e.rowid", (eval_id,)):
        state, why = _state(s, s["code"] in wrote)
        out.append({"eval_id": eval_id, "code": s["code"], "label": s["label"] or "", "sid": s["sid"], "nh": s["nh"], "state": state, "why": why,
                    "came": bool(s["uid"]) or (s["status"] or "new") != "new" or s["code"] in wrote})
    return out


def best(seats):
    """한 학생의 답이 여럿이면 가장 많이 나아간 것(같으면 까닭이 있는 것)."""
    return max(seats, key=lambda s: (RANK[s["state"]], bool(s["why"])))


def _common(db, config, name, evals, every, keys):
    """공통 QR 설문(학번·이름으로 들어옴): 전체 명렬 학생마다. evals = 이 반 평가 번호들, every = 이 설문 모든 반의 자리
    (다른 반 QR 로 잘못 들어가 낸 학생도 낸 것으로), keys = 이 설문의 반 이름들. → (학생 줄, odd, 명렬이 있는지)"""
    mine = [s for s in every if s["eval_id"] in evals and (s["sid"] or s["came"])]
    rows = evalroster.for_eval(db, config, evals[0], name)
    if not rows:
        return [{"who": [f"t:{s['eval_id']}:{s['code']}"], "no": None, "name": s["label"] or s["sid"] or s["code"], "state": s["state"], "why": s["why"]}
                for s in mine], [], False
    g, ban = evalroster.norm(name).split("-")
    used, out = set(), []
    for r in rows:
        sid = f"{g}{int(ban):02d}{(r['no'] or 0):02d}"
        same = [s for s in every if s["sid"] == sid]
        hit = [s for s in same if s["nh"] == evalselfseat.name_hash(s["eval_id"], sid, r["name"])]
        # 공통 QR 전에 인증코드로 쓴 답(자리에 붙은 이름으로)
        hit += [s for s in mine if not s["sid"] and s["label"] == evalseats.label_of(r)]
        used |= {(s["eval_id"], s["code"]) for s in hit}
        top = best(hit) if hit else {"state": "blank", "why": ""}
        why = top["why"]
        if top["state"] != "sent" and any(s["state"] != "blank" for s in same if s not in hit):
            why = "같은 학번에 이름이 다른 답이 있어요"
        out.append({"who": [f"q:{e}:{evalselfseat.name_hash(e, sid, r['name'])}" for e in evals],
                    "no": r["no"], "name": r["name"], "state": top["state"], "why": why})
    odd = [s["label"] or s["sid"] or s["code"] for s in mine
           if (s["eval_id"], s["code"]) not in used and s["state"] != "blank"
           and not (s["sid"] and evalselfseat.class_key(s["sid"]) in keys - {evalroster.norm(name)})]   # 다른 반 학생은 그 반 명단에서 봄
    return out, odd, True


def _coded(evals, every):
    """인증코드 평가: 이름을 붙인 자리마다. 클라우드에서 지운 반을 다시 더했으면 같은 이름표끼리 합침(점검 144)."""
    mine = [s for s in every if s["eval_id"] in evals]
    by, odd = {}, []
    for s in mine:
        if s["label"].endswith(LEFT_ROSTER) or (not s["label"] and s["came"]):
            if s["state"] != "blank" or not s["label"]:
                odd.append(s["label"] or f"인증코드 {s['code']}")
        elif s["label"]:
            by.setdefault(s["label"], []).append(s)
    out = []
    for label, seats in by.items():
        no, name = evaltake._label(label)
        top = best(seats)
        out.append({"who": [f"t:{s['eval_id']}:{s['code']}" for s in seats], "no": no, "name": name, "state": top["state"], "why": top["why"], "came": any(s["came"] for s in seats)})
    return out, odd, bool(by)


def _mark(who, marks, away):
    """결시 기록 → 비고 글('' 이면 기록 없음)."""
    m = next((marks[w] for w in who if w in marks), None)
    if m:
        day = m["retake"] or ""
        return f"재응시{f' {int(day[5:7])}/{int(day[8:10])}' if day else ' 예정'}" if m["status"] == "재응시" else f"{m['status']} 결시"
    return "결시" if any(w in away for w in who) else ""


def _line(r, note):
    return {"no": r["no"], "name": r["name"], "state": r["state"], "note": " · ".join(x for x in (note, r["why"]) if x)}


def _tablet(db, config, drafts, marks, away, grade, area):
    """태블릿·설문 평가 → 반 목록(만든 차례, 같은 반은 하나로)."""
    out = {}
    for d in drafts:
        cls = selfeval.classes(db, d["id"], d["eval_id"])
        common = evalselfseat.is_common(d)
        every = [s for c in cls for s in _seats(db, c["eval_id"])]
        groups = {}
        for c in cls:
            groups.setdefault(evalrun.norm_class(c["name"], grade) or c["key"] or c["name"], []).append(c)
        for key, cs in groups.items():
            if key in out:
                continue
            evals = [c["eval_id"] for c in cs]
            now = cs[-1]   # 다시 더한 반이 있으면 나중 것이 지금 상태
            state = "closed" if now["status"] == evalgone.GONE else evalgone.class_state(
                db.one("SELECT status, closes_at FROM eval_cloud WHERE eval_id = ?", (now["eval_id"],)))
            row = {"cls": key or "이 반", "state": state, "total": 0, "sent": 0, "students": [], "odd": [], "roster": True, "failed": False, "evals": evals}
            out[key] = row
            rows, odd, row["roster"] = _common(db, config, key, evals, every, set(groups)) if common else _coded(evals, every)
            row["total"], row["odd"] = len(rows), odd
            row["sent"] = sum(1 for r in rows if r["state"] == "sent")
            if state == "draft" and not row["sent"] and all(r["state"] == "blank" for r in rows):
                continue   # 아직 학생에게 안 연 반: 안 냈다고 하지 않음
            row["state"] = "closed" if state == "draft" else state
            for r in rows:
                if r["state"] == "sent":
                    continue
                note = _mark(r["who"], marks, away)
                if not note and area and row["state"] == "closed" and not r.get("came", True):
                    note = "결시 확인 전"   # 평가 브리핑의 '결시 ?' 와 같은 학생
                row["students"].append(_line(r, note))
    return list(out.values())


def _paper(grading, marks):
    """종이로 본 평가 → 반 목록. 다 채점한 반만 답안지 없는 학생을 앎(evaldash._grading)."""
    out = []
    for c, g in sorted(grading.items(), key=lambda kv: evaldash._cls_key(kv[0])):
        rows = [{"who": [who], "no": no, "name": name or f"{no}번", "state": "paper", "why": ""} for who, no, name in g["absent"]]
        out.append({"cls": c, "state": "paper" if g["done"] >= g["total"] else "grading", "total": g["total"], "sent": g["total"] - len(rows), "odd": [],
                    "roster": True, "failed": False, "evals": [],
                    "students": [_line(r, _mark(r["who"], marks, ()) or ("답안지 없음" if r["who"][0].startswith("r:") else "결시")) for r in rows]})
    return out


def pull(db, cloud, drafts):
    """열렸거나 닫힌 반의 답을 클라우드에서 새로 받음(바뀐 것만) — '한 글자도 안 씀'은 답을 받아 봐야 앎. → 못 받은 평가 번호들."""
    failed = set()
    for d in drafts:
        for c in selfeval.live(db, d["id"], d["eval_id"]):
            if c["status"] in ("open", "closed"):
                try:
                    cloud.pull(c["eval_id"])
                except evalcloud.EvalCloudError:   # 인터넷이 끊겨도 이 PC 에 있던 기록으로는 보임
                    failed.add(c["eval_id"])
    return failed


def report(db, config, draft_id=None, area_id=None, cloud=None):
    """→ {title, kind: tablet|paper|none, classes: [{cls, state, total, sent, students: [{no, name, state, note}], odd, roster, failed}]}.
    area_id 면 그 계획서 줄의 평가 모두(평가 브리핑), draft_id 면 그 평가만(평가 화면). cloud 를 주면 답을 먼저 새로 받음."""
    if draft_id:
        drafts = [evalwb.get_draft(db, int(draft_id))]
        area_id = drafts[0].get("area_id")
        title = drafts[0]["title"]
    else:
        a = evalplan.get_area(db, area_id)
        title = a["title"] or a["label"]
        drafts = [evalwb.get_draft(db, r["id"]) for r in db.query("SELECT id FROM eval_draft WHERE area_id = ? ORDER BY id", (area_id,))]
    failed = pull(db, cloud, drafts) if cloud else set()
    marks, grading, grade = {}, {}, None
    if area_id:
        marks = {r["who"]: r for r in db.query("SELECT * FROM eval_absent WHERE area_id = ?", (area_id,))}
        g = db.one("SELECT s.grade, p.year FROM eval_area a JOIN eval_plan p ON p.id = a.plan_id JOIN eval_subject s ON s.id = p.subject_id WHERE a.id = ?", (area_id,))
        grade = evalrun.grade_of(g["grade"]) if g else None
        ws = evalexport.linked_ws(db, area_id, [d["id"] for d in drafts])
        grading = evaldash._grading(db, ws, grade, config, g["year"] if g else None) if ws else {}
    away = {who for g in grading.values() for who, _, _ in g["absent"]}
    classes = _tablet(db, config, drafts, marks, away, grade, area_id)
    kind = "tablet" if classes else "none"
    if not classes and grading:
        kind, classes = "paper", _paper(grading, marks)
    for c in classes:
        c["failed"] = any(e in failed for e in c.pop("evals"))
        c["students"].sort(key=lambda s: (s["no"] is None, s["no"] or 0))
    if all(re.fullmatch(r"[1-3]-\d{1,2}", c["cls"]) for c in classes):
        classes.sort(key=lambda c: evaldash._cls_key(c["cls"]))
    return {"title": title, "kind": kind, "classes": classes}
