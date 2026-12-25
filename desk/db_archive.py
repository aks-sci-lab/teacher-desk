"""DB 표: 명단을 바꾸기 전 학급 자료·지난 학년도 진도 ✓ 보관(class_archive). 쓰는 곳은 desk/rosterchange.py·desk/lessonyear.py."""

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
"""
