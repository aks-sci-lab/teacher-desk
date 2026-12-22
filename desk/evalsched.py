"""평가·설문 응답 기간(2026-12-21 선생님 "설문 응답 기간을 지정할 수 있도록 해줘").

- 시작이 지금(1분 안)이면 바로 열고 마감 시각까지(evalcloud.set_status 의 hours 로 바꿔 넘김).
- 시작이 나중이면 표 eval_sched 에 두고, 학생 AI 일꾼(studentai.loop, 열린 평가가 없어도 30초마다)이 run_due 로 연다.
  데스크(학교 PC)가 꺼져 있으면 켜질 때 엶 — 마감이 이미 지났으면 열지 않고 지움.
- 학생 쪽 막기는 지금처럼 Firebase 규칙의 status·closesAt(규칙 안 바꿈): 예약 중에는 status 가 open 이 아니라 못 들어옴.
"""

import time
from datetime import datetime, timezone

MAX_MS = 30 * 86400_000     # evalcloud.set_status 의 720시간과 같게
NOW_SLACK = 60_000          # 시작이 1분 안이면 '지금'


class SchedError(Exception):
    pass


def _iso(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _ms(iso):
    return int(datetime.fromisoformat(iso).replace(tzinfo=timezone.utc).timestamp() * 1000)


def get(db, eval_id):
    r = db.one("SELECT opens_at, closes_at FROM eval_sched WHERE eval_id = ?", (eval_id,))
    return dict(r) if r else None


def clear(db, eval_id):
    with db.lock:
        db.execute("DELETE FROM eval_sched WHERE eval_id = ?", (eval_id,))
        db.conn.commit()


def plan(opens_ms, closes_ms, now_ms=None):
    """→ (opens, closes) 맞춘 값. 시작이 비었거나 지났으면 지금."""
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    for v in (opens_ms, closes_ms):
        if v is not None and (not isinstance(v, (int, float)) or isinstance(v, bool)):
            raise SchedError("응답 기간 시각이 맞지 않아요.")
    if closes_ms is None:
        raise SchedError("마감 날짜·시각을 정해 주세요.")
    opens = max(int(opens_ms or now), now)
    closes = int(closes_ms)
    if closes <= opens + 5 * 60_000:
        raise SchedError("마감은 시작보다 5분 넘게 뒤여야 해요.")
    if closes - now > MAX_MS:
        raise SchedError("응답 기간은 오늘부터 30일 안으로 정해 주세요.")
    return opens, closes


def open_period(cloud, db, eval_id, opens_ms, closes_ms, now_ms=None):
    """응답 기간으로 열기·예약. → cloud.summary(+opens_at)"""
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    opens, closes = plan(opens_ms, closes_ms, now)
    if opens <= now + NOW_SLACK:
        clear(db, eval_id)
        cloud.set_status(eval_id, "open", (closes - now) / 3600_000)
        return summary(cloud, db, eval_id)
    row = db.one("SELECT status FROM eval_cloud WHERE eval_id = ?", (eval_id,))
    if not row or row["status"] == "deleted":
        raise SchedError("없는 평가예요.")
    if row["status"] == "open":          # 지금 열려 있는데 나중에 다시 열기로 하면 그때까지 닫아 둠
        cloud.set_status(eval_id, "closed")
    with db.lock:
        db.execute("INSERT INTO eval_sched (eval_id, opens_at, closes_at, created_at) VALUES (?,?,?,?) "
                   "ON CONFLICT(eval_id) DO UPDATE SET opens_at = excluded.opens_at, closes_at = excluded.closes_at",
                   (eval_id, _iso(opens), _iso(closes), _iso(now)))
        db.conn.commit()
    return summary(cloud, db, eval_id)


def summary(cloud, db, eval_id):
    s = get(db, eval_id)
    return {**cloud.summary(eval_id), "opens_at": s["opens_at"] if s else "", "sched_closes_at": s["closes_at"] if s else ""}


def run_due(cloud, db, now_ms=None, on_open=None):
    """시각이 된 예약을 엶. 마감이 이미 지난 예약은 지움. → 연 평가 수"""
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    n = 0
    for r in db.query("SELECT eval_id, opens_at, closes_at FROM eval_sched WHERE opens_at <= ?", (_iso(now + NOW_SLACK),)):
        closes = _ms(r["closes_at"])
        if closes > now + 60_000 and cloud.connected():
            cloud.set_status(r["eval_id"], "open", (closes - now) / 3600_000)
            n += 1
            if on_open:
                on_open(r["eval_id"])
        elif closes > now + 60_000:
            continue                     # 연결이 끊겼으면 다음에
        clear(db, r["eval_id"])
    return n
