"""desk.db 표 중 평가 채점 자료 쪽(2026-12-09, db.py 600줄 한도 때문에 나눔). DB() 가 켤 때 SCHEMA 다음에 만듦."""

EXAM_SCHEMA = """
-- 평가 앱 옮기기 M3-1(2026-12-09): 채점 앱 자료(브라우저 IndexedDB 와 같은 모양). 그림 파일은 data/exam-img (desk/examstore.py)
CREATE TABLE IF NOT EXISTS exam_kv (
    dbn TEXT NOT NULL,                -- 채점 앱 저장 이름(essay-grader·-ws·-exam)
    store TEXT NOT NULL,              -- k(글 자료) · img(그림)
    key TEXT NOT NULL,
    kind TEXT NOT NULL,               -- json · blob
    value TEXT,                       -- json 글, 또는 그림 파일 이름(data/exam-img 안)
    mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    year INTEGER,                     -- 학년도(평가 목록에서 알 때만, 지난 학년도 정리용)
    updated_at TEXT NOT NULL,
    PRIMARY KEY (dbn, store, key)
);

-- 반별 평가 시행 날짜(2026-12-09, 나이스 결시 조회·수업 메뉴가 같이 씀 — desk/evalrun.py). 반 이름은 evalrun.norm_class 로 맞춤
CREATE TABLE IF NOT EXISTS eval_run (
    area_id INTEGER NOT NULL,         -- 계획서 영역 줄(eval_area.id)
    cls TEXT NOT NULL,                -- 맞춘 반 이름(예: 1-3, 선택 과목 반은 그대로)
    planned TEXT NOT NULL DEFAULT '', -- 예정 날짜 YYYY-MM-DD
    done TEXT NOT NULL DEFAULT '',    -- 시행 날짜 YYYY-MM-DD
    period TEXT NOT NULL DEFAULT '',  -- 교시(예: 3, 3~4)
    source TEXT NOT NULL DEFAULT '',  -- teacher(선생님이 넣음) · cloud(태블릿 평가를 연 날)
    updated_at TEXT NOT NULL,
    PRIMARY KEY (area_id, cls)
);

-- 평가 첫 화면 대시보드(2026-12-11, desk/evaldash.py): 영역 줄 ↔ 채점 앱 평가(WS 번호) 잇기
CREATE TABLE IF NOT EXISTS eval_link (
    area_id INTEGER PRIMARY KEY,      -- 계획서 영역 줄(eval_area.id)
    ws TEXT NOT NULL,                 -- 채점 앱 평가 번호(essay-grader 'WS' 목록의 id, 옛 자료는 legacy)
    updated_at TEXT NOT NULL
);

-- 결시자 처리(2026-12-11): 반·번호마다 인정·미인정·재응시(날짜). 이름은 채점 답안지·태블릿 자리에서 읽어 화면에만
CREATE TABLE IF NOT EXISTS eval_absence (
    area_id INTEGER NOT NULL,
    cls TEXT NOT NULL,                -- 맞춘 반 이름(evalrun.norm_class)
    no INTEGER NOT NULL,              -- 반 안 번호(답안지 차례·자리 일련번호)
    status TEXT NOT NULL,             -- 인정 · 미인정 · 재응시
    retake TEXT NOT NULL DEFAULT '',  -- 재응시 날짜 YYYY-MM-DD
    updated_at TEXT NOT NULL,
    PRIMARY KEY (area_id, cls, no)
);
"""
