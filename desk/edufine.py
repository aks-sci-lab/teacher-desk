"""🧾 에듀파인 화면의 일 목록과 진행 단계 (EF1, 2026-12-11 선생님 "품의와 공문 기안 두개로 나눠서 진행중인것 표시").

- 품의 표(pumui_drafts)는 옮기지 않고 stage 칸만 더함(db_pumui.py). state 'open' 은 '고른 품의 하나' = 확장이 담고 넣는 대상.
- 단계: 쓰는 중(write) → 에듀파인에 넣음(inserted, 확장 넣기 카드가 끝나면 저절로) → 결재 올림(approval) → 검수(inspect) → 끝(done).
  결재·검수는 크롬 밖 기안기·결재라 데스크가 알 수 없어 선생님이 눌러 옮김.
- 오래(FOLD_DAYS) 안 바뀐 일은 저절로 '끝낸 일' 칸으로 접힘(지우지 않음, 누르면 다시 고름).
- 공문 기안 칸은 EF3a 에서 채움(지금은 빈 목록).
"""

from datetime import datetime, timedelta

from . import pumui
from .db import now_str

STAGES = pumui.STAGE_NAMES
FOLD_DAYS = 30
DONE_SHOW = 50


def _old(at, now):
    try:
        return now - datetime.strptime(at, "%Y-%m-%d %H:%M:%S") > timedelta(days=FOLD_DAYS)
    except (TypeError, ValueError):
        return False


def board(db, now=None):
    """{pumui: 진행 중(고른 것 먼저, 최근 바뀐 차례), done: 끝낸 일·오래 안 바뀐 일(최근 50), done_count, gian: []}"""
    now = now or datetime.now()
    pumui.current(db)   # 고른 품의가 없으면 빈 것 하나
    rows = db.query("SELECT * FROM pumui_drafts ORDER BY updated_at DESC, id DESC LIMIT 500")
    live, done = [], []
    for d in rows:
        its = pumui.items(db, d["id"])
        selected = d["state"] == "open"
        if not selected and not its and not (d["title"] or d["summary"]):
            continue   # 빈 품의는 목록에 안 보임
        stage = d["stage"] if d["stage"] in STAGES else "write"
        folded = stage == "done" or (not selected and _old(d["updated_at"], now))
        row = {"id": d["id"], "title": d["title"], "stage": stage, "stage_name": STAGES[stage], "selected": selected,
               "count": len(its), "total": pumui.totals(its)["total"], "updated_at": d["updated_at"],
               "stage_at": d["stage_at"], "edufine_at": d["edufine_at"], "folded": folded}
        (done if folded and not selected else live).append(row)
    live.sort(key=lambda r: not r["selected"])
    return {"pumui": live, "done": done[:DONE_SHOW], "done_count": len(done), "gian": [], "stages": STAGES}


def select_pumui(db, did):
    """목록에서 품의를 누름 → 그 품의가 고른 것(확장 대상). 진행 단계는 그대로, 끝낸 품의를 고르면 다시 진행 중으로."""
    row = db.one("SELECT * FROM pumui_drafts WHERE id = ?", (did,))
    if not row:
        raise KeyError(did)
    pumui.reopen(db, did)
    if row["stage"] == "done":
        back = "inserted" if row["edufine_at"] else "write"
        db.execute("UPDATE pumui_drafts SET stage = ?, stage_at = ? WHERE id = ?", (back, now_str(), did))


def set_pumui_stage(db, did, stage):
    """선생님이 단계를 옮김(결재 올림·검수·끝). 판(rev)은 올리지 않음 — 넣기 지문은 내용이 바뀔 때만 바뀜."""
    if stage not in STAGES:
        raise ValueError("모르는 단계예요")
    row = db.one("SELECT stage FROM pumui_drafts WHERE id = ?", (did,))
    if not row:
        raise KeyError(did)
    now = now_str()
    db.execute("UPDATE pumui_drafts SET stage = ?, stage_at = ?, updated_at = ? WHERE id = ?", (stage, now, now, did))
    return row["stage"]
