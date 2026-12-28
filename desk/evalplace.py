"""문서로 수행평가 만들 때 '어느 평가에 쓸까' (2026-12-28, 선생님 "작성한 문서를 평가탭에서 수행평가에 사용할 수 있게").

- places: 붙일 수 있는 곳 = 이번 학기(계획서를 미리 썼으면 다음 학기도) 과목의 내 수행평가 줄. 줄이 없는 과목은 과목에만.
- guess: 문서 이름과 앞부분 글로 그중 하나를 짐작(규칙으로만, AI 아님). 뚜렷하게 앞서는 것이 없으면 고르지 않음.
- fillable: 문서를 채워 넣어도 되는 빈 평가인지. 블록·기준표·올린 반·이어 둔 채점·넣은 문서가 하나라도 있으면 아님(덮어쓰지 않음).
- made_docs: 앱이 만든 문서 가운데 그 평가와 이름이 맞는 것 먼저.
"""

import json
import re
import unicodedata

from . import evalexport, evalplan, evalrun, evalterm
from .lessonsubj import key

# 어느 평가에나 나오는 말이라 짐작에 쓰지 않음
COMMON = {"수행", "평가", "수행평가", "활동", "활동지", "학습지", "보고서", "쓰기", "하기", "만들기", "과제", "문서", "계획", "학년", "학기", "최종", "수정"}
MIN_SCORE, MIN_GAP = 3, 1.5
DOC_EXTS = (".hwp", ".hwpx", ".docx")


def fillable(db, r):
    try:
        s = json.loads(r["sheet"])
    except ValueError:
        return False
    if s.get("mode") == "self" or s.get("rubric") or any(a.get("items") for p in s.get("pages") or [] for a in p.get("acts") or []):
        return False
    return not (r["plan_name"] or r["eval_id"] or db.one("SELECT 1 FROM eval_class WHERE draft_id = ?", (r["id"],))
                or evalexport.linked_ws(db, r["area_id"], [r["id"]]))


def empty_draft(db, area_id):
    """그 줄에 만들어만 둔 빈 평가 번호(없으면 None)."""
    return next((r["id"] for r in db.query("SELECT * FROM eval_draft WHERE area_id = ? ORDER BY id", (area_id,)) if fillable(db, r)), None)


def used(db, area_id):
    """그 줄에 내용이 있는 평가가 이미 있나(문서를 넣으면 하나 더 만들어짐)."""
    return any(not fillable(db, r) for r in db.query("SELECT * FROM eval_draft WHERE area_id = ?", (area_id,)))


def places(db):
    y, t = evalplan.current_term()
    out = []
    for year, term in ((y, t), (y, 2) if t == 1 else (y + 1, 1)):
        now = (year, term) == (y, t)
        for s in evalterm.subjects_in(db, year, term):
            plan = db.one("SELECT id FROM eval_plan WHERE subject_id = ? AND year = ? AND term = ?", (s["id"], year, term))
            rows = [a for a in evalplan.areas(db, plan["id"])] if plan else []
            mine = [a for a in rows if a["kind"] == "perf" and a["owner"] != "other"]
            base = {"subject_id": s["id"], "subject": s["name"], "grade": s["grade"], "term": "" if now else f"{year} {term}학기"}
            for a in mine:
                out.append({**base, "area_id": a["id"], "label": a["label"], "title": a["title"], "method": a["method"],
                            "used": used(db, a["id"])})
            if now and not mine:
                out.append({**base, "area_id": None, "label": "", "title": "", "method": "", "used": False})
    return out


def _flat(text):
    """긴 글을 key 모양으로. 글 가운데의 '물리학Ⅰ'도 '물리학1'로 (key 는 맨 끝 숫자만 바꿈)."""
    t = unicodedata.normalize("NFKC", str(text or "")).lower()
    return key(re.sub(r"[가-힣]\s*(iii|ii|iv|i|v)(?![a-z])", lambda m: key(m.group(0)), t))


def _words(text):
    return [w for w in dict.fromkeys(key(x) for x in re.split(r"[\s·,()\[\]/_\-]+", str(text or ""))) if len(w) > 1 and w not in COMMON]


def _score(p, name, text):
    n = 0.0
    title = key(p["title"])
    if len(title) > 1 and title not in COMMON:
        n += 8 if title in name else 4 if title in text else 0
    for w in _words(p["title"]):
        n += 3 if w in name else 1 if w in text else 0
    n += sum(0.5 for w in _words(p["method"]) if w in text or w in name)
    sub = key(p["subject"])
    n += 3 if sub in name else 2 if sub in text else 0
    if len(key(p["label"])) > 2 and key(p["label"]) in name:   # '수행 A'
        n += 2
    g = re.search(r"([1-3])학년(?!도)", name) or re.search(r"([1-3])학년(?!도)", text[:300])
    mine = evalrun.grade_of(p["grade"])
    if g and mine:
        n += 1 if int(g.group(1)) == mine else -3
    if n > 0:
        n -= (0.5 if p["used"] else 0) + (0.5 if p["term"] else 0)   # 비긴 것은 아직 안 만든 줄·이번 학기로
    return n


def guess(rows, name, text=""):
    """→ (맞아 보이는 차례로 세운 rows, 고른 것 | None)"""
    nm, tx = _flat(re.sub(r"\.[A-Za-z]+$", "", name or "")), _flat((text or "")[:6000])
    scored = sorted(((_score(p, nm, tx), i, p) for i, p in enumerate(rows)), key=lambda x: (-x[0], x[1]))
    best = None
    if scored and scored[0][0] >= MIN_SCORE and (len(scored) == 1 or scored[0][0] - scored[1][0] >= MIN_GAP):
        best = scored[0][2]
    return [p for _, _, p in scored], best


def made_docs(outputs, area=None, limit=4):
    """앱이 만든 문서(최근 것부터) → 그 평가 이름의 낱말이 든 것을 앞으로. hit = 이름이 맞음"""
    words = _words(area["title"]) if area else []
    rows = [{**o, "hit": sum(w in key(o["name"]) for w in words)} for o in outputs if o["name"].lower().endswith(DOC_EXTS)]
    return sorted(rows, key=lambda o: -o["hit"])[:limit]
