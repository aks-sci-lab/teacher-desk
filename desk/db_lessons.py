"""DB 표: 수업 진도표 R2 드라이브에서 고른 자료 칸(lesson_inbox)·차시 슬라이드(lesson_slides). db.py 의 SCHEMA 에 붙여 함께 만든다.
차시마다 놓은 평가 줄(lesson_evals)·이은 계획서(lesson_plans)는 desk/lessonevals.py 가 씀.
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

LESSON_EVALS_SCHEMA = """
-- 진도표 과목에 선생님이 이은 평가계획서(줄이 없으면 이름이 같은 과목의 이번 학기 것). plan_id: eval_plan.id, 비면 '잇지 않음'
CREATE TABLE IF NOT EXISTS lesson_plans (
    course_id INTEGER PRIMARY KEY REFERENCES lesson_courses(id) ON DELETE CASCADE,
    plan_id INTEGER
);
-- 진도표 과목이 평가 메뉴의 어느 과목인지(desk/lessonsubj.py). made 1 = 계획서를 보고 저절로 만든 진도표, own 1 = 반을 [수업] 에서 직접 고침
CREATE TABLE IF NOT EXISTS lesson_subjects (
    course_id INTEGER PRIMARY KEY REFERENCES lesson_courses(id) ON DELETE CASCADE,
    subject_id INTEGER NOT NULL,
    made INTEGER NOT NULL DEFAULT 0,
    own INTEGER NOT NULL DEFAULT 0
);
-- 진도표에 놓은 평가 줄의 자리만(이름·비율은 eval_area, 반별 날짜는 eval_run). area_id: eval_area.id, before_step 이 비면 맨 끝. 학생 정보 없음
CREATE TABLE IF NOT EXISTS lesson_evals (
    course_id INTEGER NOT NULL REFERENCES lesson_courses(id) ON DELETE CASCADE,
    area_id INTEGER NOT NULL,
    before_step INTEGER REFERENCES lesson_steps(id) ON DELETE SET NULL,
    ord INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (course_id, area_id)
);
-- 차시 수업 카드(desk/lessoncard.py): 목표·성취기준, 수업 흐름. 학생 정보 없음
CREATE TABLE IF NOT EXISTS lesson_cards (
    step_id INTEGER PRIMARY KEY REFERENCES lesson_steps(id) ON DELETE CASCADE,
    goal TEXT NOT NULL DEFAULT '',
    flow TEXT NOT NULL DEFAULT ''
);
"""

LESSON_LOG_SCHEMA = """
-- 수업 기록(desk/lessonlog.py): 그날 그 교시에 그 반이 실제로 어디까지 했나. 진도표와 따로, 계획표가 없어도 적음. 학생 정보 없음
-- deck·slide·no·total·uid 는 전자칠판 발표가 적을 자리(어느 슬라이드 몇 번째 장, 같은 기록을 두 번 받지 않게)
CREATE TABLE IF NOT EXISTS lesson_log (
    id INTEGER PRIMARY KEY,
    day TEXT NOT NULL,                  -- YYYY-MM-DD
    p INTEGER NOT NULL,                 -- 교시
    subj TEXT NOT NULL,                 -- 시간표의 과목 이름
    cls TEXT NOT NULL DEFAULT '',       -- 반(lessons.class_key), 반이 없는 수업이면 빈칸
    text TEXT NOT NULL,                 -- 어디까지 했나 한 줄
    src TEXT NOT NULL DEFAULT 'hand',   -- hand 직접 적거나 고침 / board 전자칠판 [끝내기] / board-guess 전자칠판이 수업 중 저절로
    deck TEXT NOT NULL DEFAULT '',
    slide TEXT NOT NULL DEFAULT '',
    no INTEGER,
    total INTEGER,
    uid TEXT UNIQUE,
    updated TEXT NOT NULL DEFAULT '',
    UNIQUE (day, p, subj, cls)
);
"""

LESSON_DECKS_SCHEMA = """
-- 밖에서 만든 HTML 슬라이드 묶음(desk/decks.py). 장·그림은 data/lesson-decks/ 파일에, 여기는 목록만. 학생 정보 없음
CREATE TABLE IF NOT EXISTS lesson_decks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,           -- 같은 덱인지 가르는 이름(묶음의 key, 없으면 제목)
    title TEXT NOT NULL,
    subj TEXT NOT NULL DEFAULT '',
    edition TEXT NOT NULL DEFAULT '',   -- 화면에 보일 판 이름('12-28 판')
    ver INTEGER NOT NULL DEFAULT 0,     -- 지금 판(lesson_deck_vers.ver)
    n INTEGER NOT NULL DEFAULT 0,       -- 장 수
    size INTEGER NOT NULL DEFAULT 0,    -- 메모를 뺀 압축 크기
    at TEXT NOT NULL DEFAULT ''
);
-- 넣을 때마다 한 줄. slides: [{id 장 이름, title, skip 진도로 안 셈}]. 덱을 빼도 남겨 옛 기록의 장 번호를 읽을 수 있게 함
CREATE TABLE IF NOT EXISTS lesson_deck_vers (
    ver INTEGER PRIMARY KEY AUTOINCREMENT,
    deck_id INTEGER NOT NULL,
    slides TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT ''
);
"""

LESSON_SLIDES_SCHEMA = """
-- 교과서 밖 추천(desk/slidebeyond.py): 마지막에 찾아 확인한 카드. 웹 글 전체는 두지 않고 근거 문장만. 학생 정보 없음
CREATE TABLE IF NOT EXISTS lesson_beyond (
    step_id INTEGER PRIMARY KEY REFERENCES lesson_steps(id) ON DELETE CASCADE,
    at TEXT NOT NULL DEFAULT '',
    doc TEXT NOT NULL
);
-- 차시 슬라이드 원고(desk/slidestore.py). 학생 정보 없음. 차시를 지워도 원고는 남아 '차시 없는 슬라이드' 로 보임
-- 번호를 다시 쓰지 않게 AUTOINCREMENT (지운 원고의 그림 폴더·되돌리기와 섞이지 않게)
CREATE TABLE IF NOT EXISTS lesson_slides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    step_id INTEGER REFERENCES lesson_steps(id) ON DELETE SET NULL,
    title TEXT NOT NULL DEFAULT '',
    doc TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 1,
    made_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS lesson_slides_step ON lesson_slides(step_id) WHERE step_id IS NOT NULL;
-- 판마다 원고 전체(지금 판 포함, 최근 30개)
CREATE TABLE IF NOT EXISTS lesson_slide_revs (
    slide_id INTEGER NOT NULL REFERENCES lesson_slides(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL,
    doc TEXT NOT NULL,
    why TEXT NOT NULL DEFAULT '',
    at TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (slide_id, rev)
);
-- 차시가 쓰는 교과서 쪽(desk/bookread.py). book: 파일 내용 지문, pages: PDF 의 몇 번째 장인지 JSON [25, 26]. 교과서 글은 DB 에 넣지 않음
CREATE TABLE IF NOT EXISTS lesson_book_picks (
    step_id INTEGER PRIMARY KEY REFERENCES lesson_steps(id) ON DELETE CASCADE,
    book TEXT NOT NULL,
    pages TEXT NOT NULL
);
-- 슬라이드에 단 의견(desk/slidenotes.py). state: open(AI 에게 물을 것)·list(그림: Claude 에게 부탁할 목록)·found(내용 점검이 찾은 것)·skip(찾은 것을 선생님이 넘김). 끝난 의견은 지움
CREATE TABLE IF NOT EXISTS lesson_slide_notes (
    id INTEGER PRIMARY KEY,
    slide_id INTEGER NOT NULL REFERENCES lesson_slides(id) ON DELETE CASCADE,
    page TEXT NOT NULL,                 -- 장 번호
    item TEXT NOT NULL DEFAULT '',      -- 항목 번호('' 이면 장 전체)
    text TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'open'
);
-- 의견의 답: 아직 [적용] 하지 않은 고침. base: 물을 때의 그 장(그 뒤 바뀌었으면 다시 물음)
CREATE TABLE IF NOT EXISTS lesson_slide_answers (
    slide_id INTEGER NOT NULL REFERENCES lesson_slides(id) ON DELETE CASCADE,
    page TEXT NOT NULL,
    base TEXT NOT NULL,
    notes TEXT NOT NULL,                -- 물은 의견 번호들(JSON)
    reply TEXT NOT NULL,
    ops TEXT NOT NULL,
    PRIMARY KEY (slide_id, page)
);
-- 내용 점검(desk/slidecheck.py)을 한 장과 그때 글의 지문. 바뀐 장만 다시 점검
CREATE TABLE IF NOT EXISTS lesson_slide_checks (
    slide_id INTEGER NOT NULL REFERENCES lesson_slides(id) ON DELETE CASCADE,
    page TEXT NOT NULL,
    sum TEXT NOT NULL,
    PRIMARY KEY (slide_id, page)
);

-- 차시의 AI 원고(desk/slidedraft.py). plan: 소단원마다 [자세히][빼기]·가린 문제 자리·나눈 곳, fit: 화면이 아직 재 보지 않은 장 {장 번호: 다시 물은 횟수}, said: 알릴 말
CREATE TABLE IF NOT EXISTS lesson_slide_drafts (
    step_id INTEGER PRIMARY KEY REFERENCES lesson_steps(id) ON DELETE CASCADE,
    plan TEXT NOT NULL DEFAULT '{}',
    fit TEXT NOT NULL DEFAULT '{}',
    said TEXT NOT NULL DEFAULT '[]'
);

-- 차시 없이 [문서 작성]에서 만든 슬라이드(desk/slidetalk.py). plan: 부탁·쓰는 자리·고른 자료의 이름과 글, fit·said 는 위 표와 같음
CREATE TABLE IF NOT EXISTS doc_slides (
    slide_id INTEGER PRIMARY KEY REFERENCES lesson_slides(id) ON DELETE CASCADE,
    plan TEXT NOT NULL DEFAULT '{}',
    fit TEXT NOT NULL DEFAULT '{}',
    said TEXT NOT NULL DEFAULT '[]'
);
"""
