"""DB 표: 🧾 품의 바구니 (에듀파인 품의 E1a, 2026-12-09). db.py 의 SCHEMA 에 붙여 함께 만든다.

E3-0(12-09 밤): 품의에 언제까지·판 번호·에듀파인 엑셀·넣은 기록 칸 → 옛 DB 는 migrate_pumui 가 칸을 더함."""

PUMUI_SCHEMA = """
-- 🧾 품의 바구니 (에듀파인 품의 E1a, 2026-12-09): 고른 품의 하나(state 'open' = 확장이 담고 넣는 대상) + 나머지(state 'done').
-- 진행 단계는 state 가 아니라 stage 칸(EF1, 2026-12-11)
CREATE TABLE IF NOT EXISTS pumui_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL DEFAULT '',
    budget TEXT NOT NULL DEFAULT '',  -- 예산(세부사업·과목) 메모. 에듀파인 [예산선택]은 선생님이 고름
    summary TEXT NOT NULL DEFAULT '', -- 개요(본문)
    state TEXT NOT NULL DEFAULT 'open',
    due TEXT NOT NULL DEFAULT '',     -- 완료요구일자(YYYY-MM-DD), 비면 화면이 오늘+2주를 권함
    rev INTEGER NOT NULL DEFAULT 1,   -- 판: 품의·물건을 고칠 때마다 +1 (에듀파인 넣기 지문)
    xlsx_name TEXT NOT NULL DEFAULT '', xlsx_rev INTEGER NOT NULL DEFAULT 0,  -- 마지막으로 받은 에듀파인 엑셀과 그때 판
    edufine_at TEXT NOT NULL DEFAULT '', edufine_fp TEXT NOT NULL DEFAULT '', -- 확장이 에듀파인에 넣은 시각·지문
    stage TEXT NOT NULL DEFAULT 'write', stage_at TEXT NOT NULL DEFAULT '',  -- EF1 진행: write·inserted·approval·inspect·done (desk/edufine.py)
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pumui_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL REFERENCES pumui_drafts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    spec TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT '개',
    qty INTEGER NOT NULL DEFAULT 1,
    price INTEGER NOT NULL DEFAULT 0, -- 단가: 할인 전 일반 판매가(원)
    ship INTEGER NOT NULL DEFAULT 0,  -- 배송비(판매처마다 한 번 셈)
    seller TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '직접', -- 직접 · 붙여넣기 · 확장(E1b)
    sort REAL NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL,
    price_at TEXT NOT NULL,           -- 가격 기준 시각 (7일 넘으면 노랗게)
    deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS pumui_items_draft ON pumui_items(draft_id, deleted_at);
"""

NEW_DRAFT_COLS = {"due": "TEXT NOT NULL DEFAULT ''", "rev": "INTEGER NOT NULL DEFAULT 1",
                  "xlsx_name": "TEXT NOT NULL DEFAULT ''", "xlsx_rev": "INTEGER NOT NULL DEFAULT 0",
                  "edufine_at": "TEXT NOT NULL DEFAULT ''", "edufine_fp": "TEXT NOT NULL DEFAULT ''",
                  "stage": "TEXT NOT NULL DEFAULT 'write'", "stage_at": "TEXT NOT NULL DEFAULT ''"}


def migrate_pumui(conn):
    """옛 DB(E1a 판)의 pumui_drafts 에 E3-0·EF1 칸을 더함. EF1 전에 넣은 품의는 '에듀파인에 넣음' 단계로."""
    cols = {r[1] for r in conn.execute("PRAGMA table_info(pumui_drafts)")}
    for col, decl in NEW_DRAFT_COLS.items():
        if col not in cols:
            conn.execute(f"ALTER TABLE pumui_drafts ADD COLUMN {col} {decl}")
            if col == "stage" and "edufine_at" in cols:
                conn.execute("UPDATE pumui_drafts SET stage = 'inserted' WHERE edufine_at != ''")
