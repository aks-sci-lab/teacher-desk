"""서버 API: 학생 AI 에 줄 문제·해설(이 PC 에만)과 준비 확인 (2026-12-29) — desk/evalhelp.py·studentai.py. 화면 web/js/views/evalwb-aihelp.js."""

import time

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalhelp, evalwb, studentai, studentai_mode


def _draft(app, did):
    try:
        return evalwb.get_draft(app.db, int(did))
    except evalwb.WbError as e:
        raise ApiError(400, str(e)) from e


@api("GET", r"/api/evalwb/(\d+)/aihelp")
def evalaihelp_get(app, q, body, did):
    return {"items": evalhelp.get_all(app.db, _draft(app, did)["id"])}


@api("PUT", r"/api/evalwb/(\d+)/aihelp")
def evalaihelp_put(app, q, body, did):
    """{items: {AI 칸 번호: {problem, solution}}} — 이 PC 의 표에만 저장. 클라우드·작업대 AI 로는 가지 않음."""
    d = _draft(app, did)
    items = body.get("items")
    need(isinstance(items, dict) and len(items) <= 50, "저장할 칸이 맞지 않아요")
    for item, v in items.items():
        need(studentai.find_item(d["sheet"], item) and isinstance(v, dict), "평가에 없는 AI 칸이에요. 평가를 다시 연 뒤 저장해 주세요.")
        for key, name in (("problem", "문제 글"), ("solution", "해설")):
            need(isinstance(v.get(key), str) and len(v[key]) <= evalhelp.MAX, f"{name}은 {evalhelp.MAX:,}자까지 넣을 수 있어요")
    for item, v in items.items():
        evalhelp.save(app.db, d["id"], item, v["problem"], v["solution"])
    app.db.log("학생 AI: 문제·해설 저장(이 PC 에만)")
    return {"items": evalhelp.get_all(app.db, d["id"])}


@api("POST", r"/api/evalwb/(\d+)/aicheck")
def evalaihelp_check(app, q, body, did):
    """준비 확인: 학생과 같은 길(같은 규칙·문제·해설)로 질문 하나를 진짜로 보내 봄 {item, question}. 기록·횟수에는 남지 않음.
    → {why_not, rules_ok, connected, local_guard, sample: {answer, rej, err, sec} | None}"""
    d = _draft(app, did)
    question = text_field(body.get("question"), "질문", 2000, True)
    item = studentai.find_item(d["sheet"], str(body.get("item") or ""))
    need(item, "이 평가에 AI 칸이 없어요")
    why, connected = studentai_mode.why_not(app.config), app.evalcloud.connected()
    out = {"why_not": why, "connected": connected, "rules_ok": app.evalcloud.rules_ok() if connected else None,
           "local_guard": bool(app.config["ai_local_guard"]), "sample": None}
    if not why:
        h, t = evalhelp.get_all(app.db, d["id"]).get(item["id"], {}), time.time()
        sheet = {**d["sheet"], "title": d["sheet"].get("title") or d["title"]}
        out["sample"] = {**app.studentai.think(sheet, item, [], question, h), "sec": round(time.time() - t, 1)}
    return out
