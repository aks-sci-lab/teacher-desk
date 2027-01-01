"""desk.db 표: 학생 AI 에게만 보여 줄 문제 글·해설(이 PC 에만, desk/evalhelp.py) + AI 질문의 거절 표시 칸 (2026-12-29)."""

EVALHELP_SCHEMA = """
CREATE TABLE IF NOT EXISTS eval_help (
    draft_id INTEGER NOT NULL,        -- 작업대 평가(eval_draft.id) — 반마다 클라우드 번호가 달라 원본에 붙임
    item TEXT NOT NULL,               -- AI 칸 번호(블록 id)
    problem TEXT NOT NULL DEFAULT '', -- 문제 글
    solution TEXT NOT NULL DEFAULT '',-- 해설(교사용). 시트·클라우드에는 넣지 않음
    updated_at TEXT NOT NULL,
    PRIMARY KEY (draft_id, item)
);
"""


def migrate_evalhelp(conn):
    cols = {r[1] for r in conn.execute("PRAGMA table_info(eval_question)")}
    if cols and "rej" not in cols:   # 거절한 까닭 이름('' 이면 받은 질문)·횟수를 돌려줌
        conn.execute("ALTER TABLE eval_question ADD COLUMN rej TEXT NOT NULL DEFAULT ''")
        conn.execute("ALTER TABLE eval_question ADD COLUMN back INTEGER NOT NULL DEFAULT 0")
