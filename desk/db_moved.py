"""DB 표: 업무 폴더에서 옮기거나 이름을 바꾼 파일이 지금 어디 있는지(desk/movedpaths.py). db.py 의 SCHEMA 에 붙여 함께 만든다."""

MOVED_SCHEMA = """
-- 옛 자리 → 지금 자리 (업무 폴더 기준 상대 경로). 또 옮기면 now 만 바꿔 늘 한 번에 찾음
CREATE TABLE IF NOT EXISTS moved_paths (
    old TEXT PRIMARY KEY,
    now TEXT NOT NULL,
    at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS moved_paths_now ON moved_paths(now);
"""
