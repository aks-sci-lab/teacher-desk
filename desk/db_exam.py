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
    source TEXT NOT NULL DEFAULT '',  -- teacher(선생님이 넣음) · cloud(태블릿 평가를 연 날) · pick(내 수업 날 후보에서 고름)
    updated_at TEXT NOT NULL,
    PRIMARY KEY (area_id, cls)
);

-- 평가 첫 화면 대시보드(2026-12-11, desk/evaldash.py): 영역 줄 ↔ 채점 앱 평가(WS 번호) 잇기
CREATE TABLE IF NOT EXISTS eval_link (
    area_id INTEGER PRIMARY KEY,      -- 계획서 영역 줄(eval_area.id)
    ws TEXT NOT NULL,                 -- 채점 앱 평가 번호(essay-grader 'WS' 목록의 id, 옛 자료는 legacy)
    updated_at TEXT NOT NULL
);

-- 결시자 처리(2026-12-24): 학생마다 인정·미인정·재응시(날짜). who = 태블릿 자리(t:평가:인증코드)·설문 학생(q:평가:이름표)·
-- 답안지의 변하지 않는 번호(p:pid) — 차례로 묶으면 앞 답안지를 뺄 때 다른 학생에게 밀림. 이름은 답안지·자리에서 읽어 화면에만
CREATE TABLE IF NOT EXISTS eval_absent (
    area_id INTEGER NOT NULL,
    who TEXT NOT NULL,
    cls TEXT NOT NULL,                -- 맞춘 반 이름(evalrun.norm_class)
    no INTEGER NOT NULL,              -- 넣을 때 보이던 번호(답안지가 지워졌을 때 알려 주기만)
    status TEXT NOT NULL,             -- 인정 · 미인정 · 재응시
    retake TEXT NOT NULL DEFAULT '',  -- 재응시 날짜 YYYY-MM-DD
    updated_at TEXT NOT NULL,
    PRIMARY KEY (area_id, who)
);

-- 옛 결시 처리(2026-12-11~12-24, 반 안 차례로 묶음): 새로 쓰지 않음. 대시보드가 '예전 표시'로 보여 주고 선생님이 학생을 고르면 위 표로
CREATE TABLE IF NOT EXISTS eval_absence (
    area_id INTEGER NOT NULL,
    cls TEXT NOT NULL,                -- 맞춘 반 이름(evalrun.norm_class)
    no INTEGER NOT NULL,              -- 반 안 번호(답안지 차례·자리 일련번호)
    status TEXT NOT NULL,             -- 인정 · 미인정 · 재응시
    retake TEXT NOT NULL DEFAULT '',  -- 재응시 날짜 YYYY-MM-DD
    updated_at TEXT NOT NULL,
    PRIMARY KEY (area_id, cls, no)
);

-- 과목 세특 한 번에 쓰기(2026-12-16, desk/seteuk.py): 과목·학기마다 학생 한 명에 세특 한 편(이 PC 에만)
CREATE TABLE IF NOT EXISTS eval_seteuk (
    subject_id INTEGER NOT NULL,      -- eval_subject.id
    year INTEGER NOT NULL,            -- 학년도
    term INTEGER NOT NULL,            -- 학기 1·2
    cls TEXT NOT NULL,                -- 맞춘 반 이름(evalrun.norm_class)
    no INTEGER NOT NULL,              -- 반 안 번호
    text TEXT NOT NULL DEFAULT '',    -- 세특 글(AI 초안이나 선생님이 고친 글)
    basis TEXT NOT NULL DEFAULT '[]', -- 근거 [{src: 자료 열쇠, note}] JSON
    memo TEXT NOT NULL DEFAULT '',    -- 선생님 관찰 메모(AI 에 같이 감)
    edited INTEGER NOT NULL DEFAULT 0,-- 선생님이 글을 고쳤으면 1
    sig TEXT NOT NULL DEFAULT '',     -- 쓸 때 근거 자료 지문(바뀌면 화면에 '자료 바뀜')
    model TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (subject_id, year, term, cls, no)
);

-- 세특 근거로 더한 자료(2026-12-16, desk/seteuk_src.py): 자기 평가서 웹앱(selfs)에서 불러온 글 · 엑셀·CSV 표
CREATE TABLE IF NOT EXISTS eval_seteuk_src (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    term INTEGER NOT NULL,
    kind TEXT NOT NULL,               -- selfweb(자기 평가서 웹앱) · file(표 파일)
    ref TEXT NOT NULL DEFAULT '',     -- selfweb: 서식 번호, file: 파일 이름
    title TEXT NOT NULL DEFAULT '',
    rows TEXT NOT NULL DEFAULT '[]',  -- [{cls, no, name, lines: [[머리, 글]]}] JSON
    updated_at TEXT NOT NULL
);

-- 공통 QR 설문(2026-12-16 선생님 "일련번호 없애고 큐알코드 하나만으로, 이름과 학번을 입력"): 학생 기기가 스스로 만든 자리의
-- 학번(sid)·이름 지문(nh = SHA-256(평가|학번|이름) 앞 12자, 이름 자체는 클라우드에 없음). 데스크가 전체 명렬과 맞춰 eval_seat.label 을 붙임
CREATE TABLE IF NOT EXISTS eval_selfseat (
    eval_id TEXT NOT NULL,
    code TEXT NOT NULL,
    sid TEXT NOT NULL,
    nh TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (eval_id, code)
);

-- 답 받아 오기 기준(2026-12-21 선생님 "응답한 답을 받아오지 못해"): 이 자리의 답 문서를 마지막으로 읽었을 때 클라우드 savedAt.
-- eval_seat.saved_at 은 자리표 새로 고침(evalseats.refresh, 30초마다)도 바꾸므로 그것과 견주면 답을 영영 안 읽었음
CREATE TABLE IF NOT EXISTS eval_pulled (
    eval_id TEXT NOT NULL,
    code TEXT NOT NULL,
    saved_at TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (eval_id, code)
);

-- 응답 기간 예약(2026-12-21 선생님 "설문 응답 기간을 지정할 수 있도록", desk/evalsched.py): 시작이 나중이면 여기 두었다가
-- 학생 AI 일꾼(studentai.loop, 30초마다)이 그 시각에 연다. 열거나 닫으면 지움
CREATE TABLE IF NOT EXISTS eval_sched (
    eval_id TEXT PRIMARY KEY,
    opens_at TEXT NOT NULL,           -- 열 시각 (ISO, UTC)
    closes_at TEXT NOT NULL,          -- 마감 시각 (ISO, UTC)
    created_at TEXT NOT NULL
);

-- 학기마다 과목(2026-12-22 선생님 "학기 구분도 필요해", desk/evalterm.py): 이 과목을 그 학기에 가르침. 브리핑은 고른 학기 과목만 보여 줌
CREATE TABLE IF NOT EXISTS eval_term_subject (
    subject_id INTEGER NOT NULL,      -- eval_subject.id
    year INTEGER NOT NULL,            -- 학년도
    term INTEGER NOT NULL,            -- 학기 1·2
    created_at TEXT NOT NULL,
    PRIMARY KEY (subject_id, year, term)
);

-- 지운 과목·학기 계획서 보관(2026-12-22 "과목 삭제 기능"): 지운 줄을 JSON 으로 30일 두었다가 되돌리기. 학생 답·평가는 여기 오지 않음(안 지움)
CREATE TABLE IF NOT EXISTS eval_trash (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,               -- subject(과목 전체) · term(이 학기에서 뺌) · draft(평가 하나, subject_id 는 0)
    subject_id INTEGER NOT NULL,
    year INTEGER NOT NULL DEFAULT 0,
    term INTEGER NOT NULL DEFAULT 0,
    label TEXT NOT NULL DEFAULT '',   -- 화면에 보일 이름(과목 이름·학기)
    data TEXT NOT NULL,               -- {표 이름: [줄...]} JSON
    deleted_at TEXT NOT NULL
);
"""
