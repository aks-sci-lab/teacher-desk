"""태블릿 답 → 채점으로 넘기기 전에 볼 것 (평가 앱 옮기기 M4-3, 2026-12-25).

작업대 [📥 채점으로 넘기기](web/js/views/evalwb-take.js)가 부른다. 마감한 반의 답을 클라우드에서 새로 받고(refresh),
넘길 학생 수·아직 안 넘긴(새로 받았거나 바뀐) 답 수를 센다. 답 글·이름은 돌려주지 않는다.
넘기는 일 자체는 채점 앱이 두 번째 문(/tablet/pack, desk/evaltake.py)에서 읽어 간다 — 여기서는 채점 자료를 쓰지 않는다.
"""

from . import evalcloud, evalexport, evaltake


def refresh(db, cloud, draft_id):
    """이 평가의 마감한 반 답을 모두 새로 받음 → 못 받은 반 이름들(그 반은 이 PC 에 있는 답으로 넘김)."""
    failed = []
    for c in evaltake.classes(db, evaltake._draft(db, draft_id)):
        if c["state"] != "closed":   # 열린 반은 아직 안 넘기고, 지운 반은 클라우드에 없음(이 PC 에만 남은 답)
            continue
        try:
            cloud.pull(c["eval_id"])
        except evalcloud.EvalCloudError:
            failed.append(c["name"] or "이 반")
    return failed


def _taken(db, draft_id):
    """이 작업대 평가를 넘겨받은 채점 평가 → (번호, {(클라우드 평가, 인증코드): (지문, 상태)})."""
    w = next((w for w in evalexport.list_evals(db) if w.get("draft") == draft_id), None)
    if not w:
        return "", {}
    out = {}
    for p in (evalexport._sheet(db, w["id"]) or {}).get("pages") or []:
        t = p.get("tk") if isinstance(p, dict) else None
        if isinstance(t, dict):
            out[(str(t.get("eval_id")), str(t.get("code")))] = (t.get("fp") or "", t.get("state"))
    return w["id"], out


def brief(db, draft_id, now=None):
    """→ {taken, ws, other, ready, why, classes:[{name, state}], ok, none, absent, nosub, fresh}.

    taken = 답을 넘겨받은 채점 평가, ws = ④ 채점이 열 평가, other = 선생님이 ⋯ 로 이어 둔 '다른' 채점 평가 이름(없으면 '').
    fresh = 답이 있는데 아직 안 넘겼거나 넘긴 뒤 바뀐 학생 수(답 없는 학생은 안 셈, 점검 150). why = 지금 넘길 수 없는 까닭(evaltake.TakeError 의 code, 없으면 '')."""
    d = evaltake._draft(db, draft_id)
    taken, have = _taken(db, d["id"])
    ws = evalexport.linked_ws(db, d.get("area_id"), [d["id"]])
    out = {"taken": taken, "ws": ws, "other": "", "ready": False, "why": "", "msg": "", "classes": [],
           "ok": 0, "none": 0, "absent": 0, "nosub": 0, "fresh": 0}
    if ws and ws != taken and d.get("area_id") and db.one("SELECT 1 FROM eval_link WHERE area_id = ?", (d["area_id"],)):
        out["other"] = next((w.get("title") or "이름 없는 평가" for w in evalexport.list_evals(db) if w["id"] == ws), "지워진 평가")
    try:
        pk = evaltake.pack(db, d["id"], now)
    except evaltake.TakeError as e:
        return {**out, "why": e.code, "msg": str(e)}
    out["ready"] = pk["ready"]
    out["classes"] = [{"name": c["name"], "state": c["state"]} for c in pk["classes"]]
    for s in pk["students"]:
        out[s["state"]] += 1
        out["nosub"] += s["state"] == "ok" and not s["submitted"]
        out["fresh"] += s["state"] == "ok" and have.get((s["eval_id"], s["code"])) != (s["fp"], s["state"])
    return out
