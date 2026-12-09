"""DB 표: 🧾 품의 바구니 (에듀파인 품의 E1a, 2026-12-09). db.py 의 SCHEMA 에 붙여 함께 만든다(새 표라 옮기기 코드 없음)."""

PUMUI_SCHEMA = """
-- 🧾 품의 바구니 (에듀파인 품의 E1a, 2026-12-09): 지금 쓰는 품의 하나(open) + 끝낸 품의(done, 지난 품의로 다시 씀)
CREATE TABLE IF NOT EXISTS pumui_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL DEFAULT '',
    budget TEXT NOT NULL DEFAULT '',  -- 예산(세부사업·과목) 메모. 에듀파인 [예산선택]은 선생님이 고름
    summary TEXT NOT NULL DEFAULT '', -- 개요(본문)
    state TEXT NOT NULL DEFAULT 'open',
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
