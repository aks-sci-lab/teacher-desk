"""평가 자료 꺼내기(읽기만) — 나이스 점수 파일·세특 넣기·결시 확인이 부르는 한 곳 (2026-12-09, 평가 앱 옮기기 M3-1).

채점 앱 자료(examstore 의 exam_kv)와 데스크 평가 홈(계획서 영역·시행 날짜·학기 자기 평가서)을 학생마다 한 줄로 모읍니다.
M3-2(앱이 PC 에 저장) 전에는 채점 자료가 비어 있어 학생 줄이 없을 수 있습니다.
돌려주는 값에는 학생 이름이 들어 있으므로 이 PC 안(데스크 화면·나이스 확장 ↔ 127.0.0.1)에서만 씁니다.

export(db, wsid, area_id=None) →
{"eval": {id, kind, title, subject, year, sem, term, round},
 "area": {id, label, title, ratio, kind} | None, "runs": [{cls, planned, done, period}],
 "questions": [{id, pts}], "max": 만점, "decimals": 점수 소수 자리(배점·점수 중 가장 긴 것),
 "students": [{cls, grade, no, sid(학번), name, scores: {문항: 점수}, total, absent, seteuk: {text, at} | None,
               self_eval: {물음: 글} | None}],
 "self_eval_items": [물음, …]}
"""

import json
import re

from . import evalplan, evalrun


class ExportError(Exception):
    pass


def _kv(db, dbn, key):
    r = db.one("SELECT value FROM exam_kv WHERE dbn = ? AND store = 'k' AND key = ? AND kind = 'json'", (dbn, key))
    if not r:
        return None
    try:
        return json.loads(r["value"])
    except ValueError:
        return None


def list_evals(db):
    """채점 앱 평가 목록(WS) — [{id, kind, title, subj, year, sem, term, round, draft, area}] (draft·area = 태블릿 답을 넘겨받은 평가, M4-2)."""
    ws = _kv(db, "essay-grader", "WS") or {}
    out = []
    for w in ws.get("list") or []:
        if isinstance(w, dict) and w.get("id"):
            out.append({k: w.get(k) for k in ("id", "kind", "title", "subj", "year", "sem", "term", "round", "draft", "area")})
    return out


def _sheet(db, wsid):
    if wsid == "legacy":
        return _kv(db, "essay-grader", "S")
    return _kv(db, "essay-grader-ws", f"S:{wsid}")


def _cls_of(p):
    return p.get("cls") or re.sub(r"\.[^.]+$", "", str(p.get("file") or ""))


def student_pages(S, grade0=None):
    """채점 앱 답안지를 학생마다 → (답안지, 채점 앱 열쇠 '학급#번호', 맞춘 반, 번호, 학번, 학년).
    열쇠는 채점 앱의 '학급 안 번호'(stuNo, 건너뛴 답안지는 안 셈)로 세특 초안(sek)·보고서(srep)·메모(srmemo)가 씀.
    학번(10315)이 있으면 반·번호는 학번에서. 세특 한 번에 쓰기(desk/seteuk.py)도 같이 씀."""
    seen = {}
    for p in (S or {}).get("pages") or []:
        if not isinstance(p, dict) or p.get("skip"):
            continue
        raw_cls = _cls_of(p)
        seen[raw_cls] = seen.get(raw_cls, 0) + 1
        pos = no = seen[raw_cls]
        sid = str((p.get("stu") or {}).get("id") or "")
        has_sid = re.fullmatch(r"[1-3]\d{4}", sid)
        grade = int(sid[0]) if has_sid else grade0
        cls = evalrun.norm_class(f"{sid[0]}-{int(sid[1:3])}" if has_sid else raw_cls, grade)
        if has_sid:
            no = int(sid[3:])
        yield p, f"{raw_cls}#{pos}", cls, no, sid, grade


def is_absent(p):
    """답안지(여러 쪽이면 모두)에 '결시' 표시."""
    return all(isinstance(x, dict) and x.get("absent") for x in [p] + list(p.get("more") or []))


def _decimals(vals):
    d = 0
    for v in vals:
        s = str(v)
        if "." in s:
            d = max(d, len(s.split(".", 1)[1].rstrip("0")))
    return d


def _num(v):
    try:
        return float(v) if v not in ("", None) else None
    except (TypeError, ValueError):
        return None


def _self_answers(db, plan):
    """그 학기 자기 평가서의 받아 온 답 → ({(반, 번호): {물음: 글}}, [물음])."""
    if not plan or not plan.get("self_id"):
        return {}, []
    from . import selfeval
    out, asks = {}, []
    for c in db.query("SELECT eval_id, name FROM eval_class WHERE draft_id = ?", (plan["self_id"],)):
        try:
            v = selfeval.view(db, c["eval_id"])
        except selfeval.SelfEvalError:
            continue
        items = [it for it in v["items"] if it["kind"] == "lines"]
        for it in items:
            if it["label"] not in asks:   # 물음이 빈 칸도 카드 제목·'N번 문항'으로 따로(빈 물음끼리 겹쳐 답이 덮였음, 2026-12-22)
                asks.append(it["label"])
        cls = evalrun.norm_class(c["name"])
        for s in v["students"]:
            got = {it["label"]: str(s["answers"].get(it["id"]) or "").strip() for it in items}
            if s.get("serial") and any(got.values()):
                out[(cls, int(s["serial"]))] = got
    return out, asks


def export(db, wsid, area_id=None):
    meta = next((w for w in list_evals(db) if w["id"] == wsid), None)
    if wsid != "legacy" and not meta:
        raise ExportError("채점 앱에 그 평가가 없어요. 채점 화면에서 평가를 연 뒤 다시 해 주세요.")
    S = _sheet(db, wsid) or {}
    qs = [{"id": str(q.get("id")), "pts": q.get("pts")} for q in S.get("qs") or [] if isinstance(q, dict)]
    area = plan = sub = None
    runs = []
    if area_id:
        try:
            a = evalplan.get_area(db, area_id)
        except evalplan.PlanError as e:
            raise ExportError(str(e)) from e
        plan = db.one("SELECT * FROM eval_plan WHERE id = ?", (a["plan_id"],))
        sub = evalplan.get_subject(db, plan["subject_id"])
        area = {"id": a["id"], "label": a["label"], "title": a["title"], "ratio": a["ratio"], "kind": a["kind"]}
        runs = [{k: r[k] for k in ("cls", "planned", "done", "period")} for r in evalrun.runs(db, area_id)["classes"]]
    grade0 = evalrun.grade_of(sub["grade"]) if sub else None
    selfmap, self_items = _self_answers(db, plan)
    sek = S.get("sek") or {}
    students = []
    all_scores = []
    for p, k, cls, no, sid, grade in student_pages(S, grade0):
        stu = p.get("stu") or {}
        res = p.get("res") or {}
        scores = {q["id"]: (res.get(q["id"]) or {}).get("score", "") for q in qs}
        all_scores += [v for v in scores.values() if v not in ("", None)]
        total = sum(_num(v) or 0 for v in scores.values())
        s = sek.get(k)
        students.append({"cls": cls, "grade": grade, "no": no, "sid": sid, "name": str(stu.get("name") or ""),
                         "scores": scores, "total": round(total, 4),
                         "absent": is_absent(p),
                         "seteuk": {"text": s.get("t", ""), "at": s.get("ed") or s.get("at") or ""} if isinstance(s, dict) else None,
                         "self_eval": selfmap.get((cls, no))})
    mx = sum(_num(q["pts"]) or 0 for q in qs)
    ev = {"id": wsid, "kind": (meta or {}).get("kind") or "essay", "title": (meta or {}).get("title") or "",
          "subject": (meta or {}).get("subj") or (sub["name"] if sub else ""),
          "year": (meta or {}).get("year") or (plan["year"] if plan else None),
          "sem": (meta or {}).get("sem") or (plan["term"] if plan else None),
          "term": (meta or {}).get("term"), "round": (meta or {}).get("round")}
    return {"eval": ev, "area": area, "runs": runs, "questions": qs, "max": round(mx, 4),
            "decimals": _decimals([q["pts"] for q in qs] + all_scores), "students": students,
            "self_eval_items": self_items}
