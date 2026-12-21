"""DB 표: 수업 진도표 R2 드라이브에서 고른 자료 칸(lesson_inbox). db.py 의 SCHEMA 에 붙여 함께 만든다.
과목 표(lesson_courses 등)는 예전처럼 desk/lessons.py 가 처음 쓸 때 만든다."""

LESSON_INBOX_SCHEMA = """
-- 📘 드라이브에서 고른 자료(R2): 차시로 끌어 놓기 전까지 과목별로 쌓아 둠. 학생 정보 없음
CREATE TABLE IF NOT EXISTS lesson_inbox (
    id INTEGER PRIMARY KEY,
    course_id INTEGER NOT NULL REFERENCES lesson_courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'web',
    at TEXT NOT NULL DEFAULT ''
);
"""
