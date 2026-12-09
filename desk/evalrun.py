"""반별 평가 시행 날짜(eval_run)와 반 이름 맞추기 (2026-12-09, 평가 앱 옮기기 M3-1).

나이스 결시 조회(평가 날 하루로 조회)·수업 메뉴(진도표 옆 평가 날)·점수 파일이 같은 날짜를 봅니다.
날짜는 이 표 한 곳에만 둡니다(진도 체크 표에 두면 체크·되돌리기에 덮임 — 수업 계획 검토).
반 이름은 화면·나이스·명렬마다 '1학년 3반'·'1-3'·'103'·'3반'·'1~5반'처럼 달라서 norm_class·expand 한 곳에서 맞춥니다.
"""

import re
from datetime import date, datetime

from . import evalplan


class RunError(Exception):
    pass


_GRADE = re.compile(r"([1-3])\s*학년")
_RANGE = re.compile(r"(\d{1,2})\s*[~\-–]\s*(\d{1,2})\s*반")


def grade_of(text):
    """'1학년'·'1' → 1, 모르면 None."""
    m = _GRADE.search(str(text or "")) or re.fullmatch(r"\s*([1-3])\s*", str(text or ""))
    return int(m.group(1)) if m else None


def norm_class(text, grade=None):
    """반 이름 하나를 'G-N'(예: 1-3) 모양으로. 학년을 모르는 'N반' 은 'N반', 선택 과목 반(예: 물리A)은 앞뒤 빈칸만 떼고 그대로.
    '1학년 3반'·'1-3'·'1 - 3'·'1학년3반'·'103'(학년+두 자리 반)·'3반'(grade 를 주면 1-3)."""
    t = re.sub(r"\s+", " ", str(text or "")).strip()
    if not t:
        return ""
    g = grade_of(grade) if grade is not None and not isinstance(grade, int) else grade
    m = re.fullmatch(r"([1-3])\s*학년\s*(\d{1,2})\s*반?", t) or re.fullmatch(r"([1-3])\s*[-–/]\s*(\d{1,2})(?:\s*반)?", t)
    if m:
        return f"{int(m.group(1))}-{int(m.group(2))}"
    m = re.fullmatch(r"([1-3])(\d{2})", t)
    if m and int(m.group(2)) > 0:
        return f"{int(m.group(1))}-{int(m.group(2))}"
    m = re.fullmatch(r"(\d{1,2})\s*반", t)
    if m:
        return f"{g}-{int(m.group(1))}" if g else f"{int(m.group(1))}반"
    return t


def expand(text, grade=None):
    """여러 반 글('1~5반, 7반'·'1학년 1~3반'·'1-3, 1-4'·'물리A')을 맞춘 반 이름 목록으로."""
    t = str(text or "")
    g = grade_of(t) or (grade if isinstance(grade, int) else grade_of(grade))
    out = []
    body = _GRADE.sub("", t) if grade_of(t) else t
    for part in re.split(r"[,·/]|\s{2,}", body):
        part = part.strip()
        if not part:
            continue
        m = _RANGE.fullmatch(part)
        if m:
            lo, hi = sorted((int(m.group(1)), int(m.group(2))))
            out += [f"{g}-{n}" if g else f"{n}반" for n in range(lo, hi + 1)]
        else:
            out.append(norm_class(part, g))
    seen = set()
    return [c for c in out if c and not (c in seen or seen.add(c))]


def _day(v):
    v = str(v or "").strip()
    if not v:
        return ""
    try:
        return date.fromisoformat(v[:10]).isoformat()
    except ValueError as e:
        raise RunError("날짜는 2027-04-28 모양으로 넣어 주세요.") from e


def area_classes(db, area_id):
    """그 영역 줄에서 내가 맡은 반(맞춘 이름). my_classes 가 비면 과목 반 전체."""
    a = evalplan.get_area(db, area_id)
    plan = db.one("SELECT subject_id FROM eval_plan WHERE id = ?", (a["plan_id"],))
    sub = evalplan.get_subject(db, plan["subject_id"])
    g = grade_of(sub["grade"])
    return expand(a["my_classes"] or sub["classes"], g), g


def runs(db, area_id):
    """{classes:[{cls, planned, done, period, source}], grade} — 맡은 반 차례, 표에만 있는 반도 뒤에."""
    classes, g = area_classes(db, area_id)
    rows = {r["cls"]: r for r in db.query("SELECT * FROM eval_run WHERE area_id = ?", (area_id,))}
    out = []
    for c in classes + [c for c in rows if c not in classes]:
        r = rows.get(c) or {}
        out.append({"cls": c, "planned": r.get("planned", ""), "done": r.get("done", ""),
                    "period": r.get("period", ""), "source": r.get("source", "")})
    return {"area_id": area_id, "grade": g, "classes": out}


def set_run(db, area_id, cls, planned=None, done=None, period=None, source="teacher"):
    """반 하나의 예정·시행 날짜·교시를 넣거나 고침(None 인 칸은 그대로, '' 는 비움)."""
    evalplan.get_area(db, area_id)
    _, g = area_classes(db, area_id)
    c = norm_class(cls, g)
    if not c or len(c) > 40:
        raise RunError("반 이름을 넣어 주세요.")
    cur = db.one("SELECT * FROM eval_run WHERE area_id = ? AND cls = ?", (area_id, c)) or {}
    vals = {"planned": _day(planned) if planned is not None else cur.get("planned", ""),
            "done": _day(done) if done is not None else cur.get("done", ""),
            "period": str(period).strip()[:20] if period is not None else cur.get("period", "")}
    db.execute("INSERT INTO eval_run (area_id, cls, planned, done, period, source, updated_at) VALUES (?,?,?,?,?,?,?) "
               "ON CONFLICT(area_id, cls) DO UPDATE SET planned = excluded.planned, done = excluded.done, period = excluded.period, "
               "source = excluded.source, updated_at = excluded.updated_at",
               (area_id, c, vals["planned"], vals["done"], vals["period"], source, datetime.now().isoformat(timespec="seconds")))
    return {"cls": c, **vals, "source": source}


def mark_opened(db, area_id, cls, day=None):
    """태블릿 평가를 그 반에 연 날 = 시행 날짜(이미 넣은 날짜는 그대로)."""
    if not area_id:
        return None
    _, g = area_classes(db, area_id)
    c = norm_class(cls, g)
    if not c:
        return None
    cur = db.one("SELECT done FROM eval_run WHERE area_id = ? AND cls = ?", (area_id, c))
    if cur and cur["done"]:
        return None
    return set_run(db, area_id, c, done=(day or date.today()).isoformat(), source="cloud")


def opened_eval(db, eval_id):
    """평가 클라우드에서 평가 하나(반 하나)를 열었을 때: 그 평가가 계획서 영역 줄에 붙어 있고 반 이름을 알면 시행 날짜를 채움."""
    try:
        r = db.one("SELECT d.area_id, c.name FROM eval_class c JOIN eval_draft d ON d.id = c.draft_id WHERE c.eval_id = ?", (eval_id,))
        if r and r["area_id"] and r["name"]:
            return mark_opened(db, r["area_id"], r["name"])
    except (evalplan.PlanError, RunError):
        return None
    return None
