"""채점 앱 [문항 출제] 창에 미리 채울 것: 그 학기 과목의 지필 시험과 평가계획서 파일의 성취기준 (2026-12-29 선생님 "문항 출제 기능은 너무 접근이 어려워").

평가계획서(eval_area)와 넣은 계획서 파일을 읽기만 함. 새 표 없음, 학생에 관한 것은 주지 않음. 성취기준은 글자 그대로(지어내지 않음).
"""
import re

from . import evalplan, evalterm, slideplan


def round_of(area, i=0):
    """지필 줄 → 1차(중간)·2차(기말). 글에 '1차'·'중간'이 없으면 놓인 차례."""
    text = f"{area['label']} {area['title']}"
    m = re.search(r"([12])\s*차", text)
    if m:
        return int(m[1])
    return 2 if "기말" in text else 1 if "중간" in text else min(i, 1) + 1


def _rounds(rows):
    """한 과목의 지필 줄들 → 시험마다 하나(선택형·서술형을 줄로 나눠 적었으면 합침). 공동 교사만 맡은 시험은 뺌."""
    out = {}
    for i, a in enumerate(a for a in rows if a["kind"] == "written"):
        if a["owner"] == "other":
            continue
        r = out.setdefault(round_of(a, i), {"areas": [], "name": a["title"] or a["label"], "when": a["when_text"], "method": "", "mine": ""})
        r["areas"].append(a["id"])
        r["method"] = " · ".join(x for x in (r["method"], a["method"]) if x)
        r["mine"] = r["mine"] or (a["my_items"] if a["owner"] == "split" else "")
    return [{"round": k, **out[k]} for k in sorted(out)]


def exams(db, year=None, term=None, area=None):
    """{year, term, rows: [{subj, grade, plan, rounds}]}. area(계획서 줄)를 주면 그 줄의 학기. 지필 줄이 없는 과목은 1차·2차를 빈 채로."""
    try:
        if area:
            plan = evalplan._plan_row(db, evalplan.get_area(db, int(area))["plan_id"])
            year, term = plan["year"], plan["term"]
        elif not (year or term):
            year, term = evalplan.current_term()
        subjects = evalterm.subjects_in(db, year, term)
    except (evalplan.PlanError, evalterm.TermError, ValueError):
        return {"year": None, "term": None, "rows": []}
    out = []
    for s in subjects:
        plan = evalplan.get_plan(db, s["id"], int(year), int(term), create=False)
        rows = evalplan.areas(db, plan["id"]) if plan else []
        rounds = _rounds(rows)
        if not any(a["kind"] == "written" for a in rows):
            rounds = [{"round": n, "areas": [], "name": "", "when": "", "method": "", "mine": ""} for n in (1, 2)]
        if rounds:
            out.append({"subj": s["name"], "grade": (re.findall(r"[1-3]", str(s["grade"] or "")) + [""])[0],
                        "plan": plan["id"] if plan else None, "rounds": rounds})
    return {"year": int(year), "term": int(term), "rows": out}


def stds(db, data_dir, plan):
    """{file, rows: [{code, text}]} — 그 계획서에 넣은 파일의 성취기준. 파일이 없거나 못 읽으면 빈 목록."""
    try:
        name = evalplan._plan_row(db, int(plan))["src_name"]
    except (evalplan.PlanError, ValueError):
        return {"file": "", "rows": []}
    rows = [{"code": f"[{r['code']}]", "text": r["text"]} for r in slideplan._from_file(data_dir, int(plan), name)]
    return {"file": name if rows else "", "rows": rows}
