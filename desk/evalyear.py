"""평가가 어느 학년도 것인지 (2026-12-28). 그 학년도 명렬(desk/rosteryears.py)로만 이름을 붙이려고 씀.

- 학생에게 올린 평가(반마다 하나): 올린 날의 학년도. 1~2월에 다음 학년도 계획서의 평가를 미리 올렸으면 계획서 학년도.
  (작년 평가를 새 학년도에 다시 올려도 새 학생 명렬을 보게 올린 날을 먼저 봄)
- 아직 안 올린 평가: 오늘 올린다고 보고 같은 규칙.
"""

from datetime import datetime, timezone

from . import schoolyear


def _plan(db, draft_id):
    """평가가 붙은 계획서(영역 줄 또는 학기 자기 평가서)의 학년도 | None."""
    r = db.one("SELECT p.year FROM eval_draft d JOIN eval_area a ON a.id = d.area_id JOIN eval_plan p ON p.id = a.plan_id WHERE d.id = ?", (draft_id,)) \
        or db.one("SELECT year FROM eval_plan WHERE self_id = ? ORDER BY year DESC LIMIT 1", (draft_id,))
    return r["year"] if r else None


def _year(plan, day=None):
    day = day or datetime.now()
    y = schoolyear.of(day)
    return plan if plan == y + 1 and day.month <= 2 else y


def _local(at):
    """클라우드에 올린 때(UTC 글) → 이 PC 시각."""
    try:
        return datetime.fromisoformat(at).replace(tzinfo=timezone.utc).astimezone()
    except (TypeError, ValueError):
        return None


def of_draft(db, draft_id):
    return _year(_plan(db, draft_id))


def of_eval(db, eval_id):
    d = db.one("SELECT draft_id AS id FROM eval_class WHERE eval_id = ?", (eval_id,)) or db.one("SELECT id FROM eval_draft WHERE eval_id = ?", (eval_id,))
    c = db.one("SELECT created_at FROM eval_cloud WHERE eval_id = ?", (eval_id,))
    return _year(_plan(db, d["id"]) if d else None, _local(c["created_at"]) if c else None)
