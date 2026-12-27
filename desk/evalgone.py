"""클라우드에서 지운 평가를 화면에 어떻게 보일지 한 곳에서 정함 (2026-12-25).

클라우드 평가는 마감 183일 뒤 저절로(evalcloud.purge_old), 또는 선생님이 설정에서 지운다. 받은 답은 이 PC 에 남는데
예전에는 평가 브리핑·반 칩·자리표·모아 보기가 지운 평가를 건너뛰어, 4월에 치른 평가가 이듬해 2월에 사라진 것처럼 보였다.
→ 받은 답이 있으면 '보기만'(GONE)으로 그대로 보이고, 답이 하나도 없으면 예전처럼 없던 것으로 친다.
"""

from datetime import datetime, timedelta, timezone

GONE = "gone"
MSG = "클라우드에서 지운 평가예요. 이 PC 에 받아 둔 답은 볼 수 있지만 열거나 고칠 수 없어요. 같은 문항으로 다시 하려면 [+ 반 더하기]를 눌러 주세요."


def shown(db, eval_id):
    """화면에 보일 상태: draft · open · closed · gone(보기만) · None(올린 적 없거나, 지웠고 답도 없음)."""
    c = db.one("SELECT status FROM eval_cloud WHERE eval_id = ?", (eval_id,))
    if not c or c["status"] != "deleted":
        return c["status"] if c else None
    return GONE if db.one("SELECT 1 FROM eval_answer WHERE eval_id = ? LIMIT 1", (eval_id,)) else None


def when(s):
    try:
        d = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def class_state(row, now=None):
    """클라우드 평가 한 줄 → draft(아직 안 엶) · open · closed · deleted. 열려 있어도 마감 시각이 지났으면 closed."""
    st = row["status"]
    if st == "open":
        end = when(row["closes_at"])
        return "closed" if end and end <= (now or datetime.now(timezone.utc)) else "open"
    return st if st in ("closed", "deleted") else "draft"


def old_ones(db, days):
    """저절로 지울 평가 번호: 마감한 지 days 일이 지난 것. 올린 때부터 세면 3월에 올려 두고 9월에 연 평가를 학생이 쓰는 중에 지울 수 있음. 열기 예약이 있으면 뺌.
    한 번도 안 연 평가(draft)도 뺌 — 답이 없어 지우면 반이 말없이 사라짐(점검 147). 클라우드에는 이름 없는 인증코드 자리만 있음."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")
    return [r["eval_id"] for r in db.query(
        "SELECT eval_id FROM eval_cloud WHERE status NOT IN ('deleted', 'draft') AND created_at < ? AND COALESCE(NULLIF(closes_at, ''), created_at) < ? "
        "AND eval_id NOT IN (SELECT eval_id FROM eval_sched)", (cutoff, cutoff))]
