"""평가 자료 꺼내기(읽기만) — 나이스 점수 파일·세특 넣기·결시 확인이 부르는 한 곳 (2026-12-09, 평가 앱 옮기기 M3-1).

채점 앱 자료(examstore 의 exam_kv)와 데스크 평가 홈(계획서 영역·시행 날짜·학기 자기 평가서)을 학생마다 한 줄로 모읍니다.
M3-2(앱이 PC 에 저장) 전에는 채점 자료가 비어 있어 학생 줄이 없을 수 있습니다.
**점수를 밖(나이스)으로 보낼 때는 stops 가 비어 있고 state 가 ready 인 학생만** 씀 — 가리는 법은 evalready.py (2026-12-28).
돌려주는 값에는 학생 이름이 들어 있으므로 이 PC 안(데스크 화면·나이스 확장 ↔ 127.0.0.1)에서만 씁니다.

export(db, wsid, area_id=None, config=None) →
{"eval": {id, kind, title, subject, year, sem, term, round},
 "area": {id, label, title, ratio, kind} | None, "runs": [{cls, planned, done, period}],
 "questions": [{id, pts}], "max": 만점, "decimals": 점수 소수 자리(배점·점수 중 가장 긴 것),
 "stops": [이 영역 점수로 통째로 보내면 안 되는 까닭],
 "students": [{cls, grade, no(학번에서 온 번호, 모르면 None), sid(학번), name, scores: {문항: 점수}, total(다 채점했을 때만, 아니면 None), absent,
               state: ready|absent|check, why: [까닭], seteuk: {text, at} | None, self_eval: {물음: 글} | None}],
 "self_eval_items": [물음, …], "unsure": 주인을 확인할 기록 안내}
"""

import json
import re

from . import evalplan, evalready, evalrun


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


def linked_ws(db, area_id=None, drafts=(), evals=None):
    """이 평가의 채점 앱 평가 번호(없으면 ''). 규칙은 여기 한 곳(한눈에 보기·④ 채점·세특이 같이 씀):
    선생님이 ⋯ 로 이어 둔 것(eval_link) → 이 작업대 평가의 태블릿 답을 넘겨받은 것(draft) → 같은 계획서 줄에서 넘겨받은 것(area)."""
    if area_id:
        r = db.one("SELECT ws FROM eval_link WHERE area_id = ?", (area_id,))
        if r:
            return r["ws"]
    drafts = {int(d) for d in drafts}
    evals = list_evals(db) if evals is None else evals
    w = next((w for w in evals if w.get("draft") in drafts), None) or next((w for w in evals if area_id and w.get("area") == area_id), None)
    return w["id"] if w else ""


def _sheet(db, wsid):
    if wsid == "legacy":
        return _kv(db, "essay-grader", "S")
    return _kv(db, "essay-grader-ws", f"S:{wsid}")


def _cls_of(p):
    return p.get("cls") or re.sub(r"\.[^.]+$", "", str(p.get("file") or ""))


def page_key(p):
    """답안지의 변하지 않는 번호(쪽을 빼거나 옮겨도 그대로) — 채점 앱 RK.pids 와 같은 규칙."""
    return str(p.get("pid") or p.get("imgId") or "")


def records(S):
    """새 열쇠로 저장된 (세특 초안, 메모, 보고서). 옛 차례 열쇠면 비움 — 틀린 학생에게 붙이지 않게."""
    if not isinstance(S, dict) or S.get("srk") != 2:
        return {}, {}, []
    return S.get("sek") or {}, S.get("srmemo") or {}, S.get("srep") or []


def unsure(S):
    """주인을 확인해야 해서 안 넘기는 기록이 있으면 안내 글, 없으면 ''."""
    S = S or {}
    if S.get("srk") != 2:
        n = len({*(S.get("sek") or {}), *(S.get("srmemo") or {})}) + len(S.get("srep") or [])
        return "예전에 쓴 세특·메모·보고서가 있어요. 채점 앱에서 이 평가를 한 번 열면 학생과 맞춰요" if n else ""
    n = len(S.get("srold") or [])
    return f"누구 것인지 확인할 기록이 {n}건 있어요(채점 앱의 '자기 보고서·세특')" if n else ""


def student_pages(S, grade0=None):
    """채점 앱 답안지를 학생마다 → (답안지, 열쇠, 맞춘 반, 번호, 학번, 학년).
    열쇠 = 답안지의 변하지 않는 번호(page_key) — 세특 초안(sek)·보고서(srep.pid)·메모(srmemo)가 씀. 예전 '학급#차례' 열쇠는
    앞 답안지를 빼면 뒤 학생 기록이 밀려서 안 읽음(채점 앱이 평가를 열 때 새 열쇠로 옮김, 2026-12-24 web/exam/js/20-owner.js).
    번호는 학번(10315) → 태블릿 명렬 번호 → 그 반에서 몇 번째 답안지인지. 세특 한 번에 쓰기(desk/seteuk.py)도 같이 씀."""
    seen = {}
    for p in (S or {}).get("pages") or []:
        if not isinstance(p, dict) or p.get("skip"):
            continue
        raw_cls = _cls_of(p)
        seen[raw_cls] = seen.get(raw_cls, 0) + 1
        no = seen[raw_cls]
        serial = (p.get("tk") or {}).get("serial")
        if isinstance(serial, int) and serial > 0:
            no = serial
        sid = str((p.get("stu") or {}).get("id") or "")
        has_sid = re.fullmatch(r"[1-3]\d{4}", sid)
        grade = int(sid[0]) if has_sid else grade0
        cls = evalrun.norm_class(f"{sid[0]}-{int(sid[1:3])}" if has_sid else raw_cls, grade)
        if has_sid:
            no = int(sid[3:])
        yield p, page_key(p), cls, no, sid, grade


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


def _roster(db, config, year):
    """이 PC 의 학교 명렬 {학번: {이름}} — 태블릿 답의 학번이 진짜인지 볼 때만 씀."""
    if config is None:
        return {}
    from . import rosteryears
    out = {}
    for r in rosteryears.exam_rows(db, config, year):
        if r.get("id"):
            out.setdefault(str(r["id"]), set()).add(str(r.get("name") or "").strip())
    return out


def export(db, wsid, area_id=None, config=None):
    evals = list_evals(db)
    meta = next((w for w in evals if w["id"] == wsid), None)
    if wsid != "legacy" and not meta:
        raise ExportError("채점 앱에 그 평가가 없어요. 채점 화면에서 평가를 연 뒤 다시 해 주세요.")
    S = _sheet(db, wsid) or {}
    qs = [{"id": str(q.get("id")), "pts": q.get("pts")} for q in S.get("qs") or [] if isinstance(q, dict)]
    area = plan = sub = None
    runs, stops = [], []
    if area_id:
        try:
            a = evalplan.get_area(db, area_id)
        except evalplan.PlanError as e:
            raise ExportError(str(e)) from e
        plan = db.one("SELECT * FROM eval_plan WHERE id = ?", (a["plan_id"],))
        sub = evalplan.get_subject(db, plan["subject_id"])
        area = {"id": a["id"], "label": a["label"], "title": a["title"], "ratio": a["ratio"], "kind": a["kind"]}
        runs = [{k: r[k] for k in ("cls", "planned", "done", "period")} for r in evalrun.runs(db, area_id)["classes"]]
        drafts = [d["id"] for d in db.query("SELECT id FROM eval_draft WHERE area_id = ? ORDER BY id DESC", (area_id,))]
        stops = evalready.area_stops(db, area_id, wsid, evals, linked_ws(db, area_id, drafts, evals))
    year = (meta or {}).get("year") or (plan["year"] if plan else None)
    roster = _roster(db, config, year)
    qs0 = [q for q in S.get("qs") or [] if isinstance(q, dict)]
    grade0 = evalrun.grade_of(sub["grade"]) if sub else None
    selfmap, self_items = _self_answers(db, plan)
    sek = records(S)[0]
    students, judged = [], []
    all_scores = []
    for p, k, cls, no, sid, grade in student_pages(S, grade0):
        stu = p.get("stu") or {}
        res = p.get("res") or {}
        scores = {q["id"]: (res.get(q["id"]) or {}).get("score", "") for q in qs}
        all_scores += [v for v in scores.values() if v not in ("", None)]
        nums = [_num(v) for v in scores.values()]
        absent = is_absent(p)
        # 채점 안 한 문항을 0점으로 더하지 않음(다 채점하기 전에는 합계 없음)
        total = round(sum(nums), 4) if nums and None not in nums and not absent else None
        has_sid = bool(evalready.SID.fullmatch(sid))
        judged.append({"sid": sid, "absent": absent, "who": evalready.who_reasons(db, p, sid, roster), "scores": evalready.score_reasons(res, qs0)})
        s = sek.get(k) if k else None
        students.append({"cls": cls, "grade": grade, "no": no if has_sid else None, "sid": sid, "name": str(stu.get("name") or ""),
                         "scores": scores, "total": total, "absent": absent,
                         "seteuk": {"text": s.get("t", ""), "at": s.get("ed") or s.get("at") or ""} if isinstance(s, dict) else None,
                         # 자기 평가서는 태블릿 명렬 차례로도 맞지만, 몇 번째 답안지인지로 짐작한 번호로는 안 붙임
                         "self_eval": selfmap.get((cls, no)) if has_sid or (p.get("tk") or {}).get("serial") else None})
    for s, j in zip(students, evalready.judge(judged), strict=True):
        s.update(j)
    mx = sum(_num(q["pts"]) or 0 for q in qs)
    ev = {"id": wsid, "kind": (meta or {}).get("kind") or "essay", "title": (meta or {}).get("title") or "",
          "subject": (meta or {}).get("subj") or (sub["name"] if sub else ""),
          "year": year,
          "sem": (meta or {}).get("sem") or (plan["term"] if plan else None),
          "term": (meta or {}).get("term"), "round": (meta or {}).get("round")}
    return {"eval": ev, "area": area, "runs": runs, "stops": stops, "questions": qs, "max": round(mx, 4),
            "decimals": _decimals([q["pts"] for q in qs] + all_scores), "students": students,
            "self_eval_items": self_items, "unsure": unsure(S)}
