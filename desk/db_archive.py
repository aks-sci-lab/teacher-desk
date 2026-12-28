"""DB 표: 명단을 바꾸기 전 학급 자료·지난 학년도 진도 ✓ 보관(class_archive, 쓰는 곳은 desk/rosterchange.py·desk/lessonyear.py),
새 명렬로 바뀐 지난 전체 명렬(roster_past, 쓰는 곳은 desk/rosteryears.py)."""

ARCHIVE_SCHEMA = """
-- 학생 메모·자리·역할·제출물·명단이 들어 있어 이 PC 에만 두고 검색·AI·텔레그램에 쓰지 않음.
-- '내 자료'에서 그 학년도를 지우면 함께 지움(desk/mydata.py)
CREATE TABLE IF NOT EXISTS class_archive (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,              -- new(새 학년도) · move(번호 바뀜) · name(이름 고침) · undo(되돌리기 전) · lesson(3월에 저절로 넘긴 진도 ✓)
    year INTEGER NOT NULL,           -- 담긴 자료의 학년도
    data TEXT NOT NULL,              -- 바꾸기 전 그대로 (JSON)
    created_at TEXT NOT NULL
);

-- 지난 전체 명렬(2026-12-28): 새 명렬을 올려도 지난 평가의 이름이 그대로 보이게 앞 명렬을 둠. 이름이 들어 있어 이 PC 에만.
-- 지금 쓰는 명렬은 전처럼 exam_kv 'ROSTER' 하나(줄마다 학년도 y 가 더 붙음, 옛 판은 y 를 모르고 그대로 읽음)
CREATE TABLE IF NOT EXISTS roster_past (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,              -- year(그 학년도 평가가 읽는 명렬) · class(우리 반 명단에서 온 것) · before(고치거나 지우기 전, 30일 되돌리기용)
    grade INTEGER NOT NULL,
    year INTEGER,                    -- 학년도. 학년도를 적기 전에 올린 명렬은 비움(짐작으로 채우지 않음)
    until INTEGER NOT NULL,          -- 마지막으로 저장한 학년도. 학년도를 모르는 명렬은 이 학년도까지의 평가에만 씀
    data TEXT NOT NULL,              -- 줄 그대로 (JSON)
    created_at TEXT NOT NULL
);
"""
