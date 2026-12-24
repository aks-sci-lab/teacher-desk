"""차시 원고에 평가 영역과 성취기준 잇기 (PR 6, 2026-12-24 선생님 "평가계획서까지 올렸으니 이걸 기반으로 하면 일관성 있게").

진도표에 놓은 평가 줄(desk/lessonevals.py)과 넣은 평가계획서 파일을 읽기만 함. 새 표 없음.
- 영역: 이 차시 뒤에 처음 나오는, 선생님이 자리를 정한 수행평가. 자리를 안 정했으면 저절로 고르지 않음(엉뚱한 평가에 맞춘 원고보다 빈 것이 나음). 지필은 다루지 않음.
- 성취기준: ① 차시의 '목표·성취기준' 칸 ② 넣은 평가계획서 파일에서 글자 그대로 ③ 없으면 비움. 파일에는 한 학기 것이 다 있어 선생님이 고른 것만 보냄. AI 가 짓지 않음.
- AI 로 가는 것은 영역 이름·방법·성취기준·목표뿐. 날짜·비율·점수·결시·채점 기준·학생에 관한 것은 보내지 않음.
"""
import threading

from . import evalplan, evalplan_src, lessonevals, lessons, standards

MAX_GOAL, MAX_STD = 500, 10
_SEEN, _LOCK = {}, threading.Lock()   # 계획서 파일은 읽는 데 몇 초 걸릴 수 있어 바뀔 때만 다시 읽음


def _from_file(data_dir, pid, name):
    path = evalplan_src.src_file(data_dir, pid)
    if not path:
        return []
    key = (str(path), path.stat().st_mtime_ns)
    with _LOCK:
        if key not in _SEEN:
            try:
                got = standards.read(evalplan_src.src_text(data_dir, pid, name))
            except evalplan_src.SrcError:
                got = []
            _SEEN.clear()
            _SEEN[key] = got
        return _SEEN[key]


def clean(link):
    """화면이 보낸 고른 것 → {area?, std?}. area 가 None 이면 '잇지 않음'."""
    out = {}
    if isinstance(link, dict):
        if "area" in link and (link["area"] is None or (isinstance(link["area"], int) and not isinstance(link["area"], bool))):
            out["area"] = link["area"]
        if isinstance(link.get("std"), list):
            out["std"] = list(dict.fromkeys(c[:30] for c in link["std"] if isinstance(c, str)))[:MAX_STD]
    return out


def look(db, data_dir, step, link, sections=()):
    """원고 창에 보일 것: {areas, area, stds, std, goal, file}. link: 선생님이 고른 것(clean), sections: 이 차시 소단원 이름."""
    ctx = lessonevals.context(db, step)
    goal = str(ctx.get("goal") or "").strip()[:MAX_GOAL]
    mine = standards.read(goal)
    out = {"areas": [], "area": None, "stds": mine, "std": [], "goal": goal, "file": "", "picked": link}
    if ctx["plan_id"]:
        course = lessons.course(db, lessons._step_row(db, step)["course_id"])
        rows = [e for e in lessonevals.evals(db, course)[0] if e["kind"] == "perf"]
        pos = {s["id"]: i for i, s in enumerate(course["steps"])}
        auto = next((e["area_id"] for e in rows if e["placed"] and pos.get(e["before"], len(pos)) > pos[step]), None)
        out["areas"] = [{"id": e["area_id"], "name": " ".join(x for x in (e["name"], e["title"]) if x), "ratio": e["ratio"], "method": e["method"]} for e in rows]
        want = link.get("area", auto)
        out["area"] = want if any(a["id"] == want for a in out["areas"]) else None
        name = evalplan._plan_row(db, ctx["plan_id"])["src_name"]
        found = _from_file(data_dir, ctx["plan_id"], name)
        text = {r["code"]: r["text"] for r in found}
        out["stds"] = [{**r, "text": r["text"] or text.get(r["code"], "")} for r in mine]   # 번호만 적었으면 문장은 계획서에서
        out["stds"] += [r for r in standards.near(found, sections) if r["code"] not in {m["code"] for m in mine}]
        out["file"] = name if found else ""
    have = [r["code"] for r in out["stds"]]
    out["std"] = [c for c in link.get("std", [r["code"] for r in mine]) if c in have]
    return out


def tell(found):
    """look() → AI 에 보낼 것 {area, method, std: [{code, text}], goal}. 이은 것이 없으면 None."""
    area = next((a for a in found["areas"] if a["id"] == found["area"]), None)
    std = [r for r in found["stds"] if r["code"] in found["std"]]
    if not (area or std or found["goal"]):
        return None
    return {"area": area["name"] if area else "", "method": area["method"] if area else "", "std": std, "goal": found["goal"]}


def eye(text, std):
    """학습 목표 장의 머리줄에 성취기준 번호를 붙임(AI 가 번호를 틀리지 않게 앱이). 셋까지만."""
    codes = [f"[{s['code']}]" for s in std if s["code"] not in standards.codes(text)]
    return " ".join(x for x in (str(text or "").strip(), *codes[:3]) if x)
