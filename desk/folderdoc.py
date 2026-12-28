"""문서 작성(0.6.1): 지정한 폴더의 파일로 색인을 만들고, 작업 내용으로 관련 파일을 찾아 문서를 만듦.

선생님 요청 2026-11-16 "지정된 폴더의 내용을 ai로 분석해서 색인을 만들고 작업 내용를 입력하면 자동으로 관련 파일 검색해서
문서 파일로 작성" → 시험(tools/trial_folder_index/) 뒤 결정: "색인 기능은 바로 실행하지 않고 누르면 실행되게 하고 나머진 진행해".

- 색인은 **선생님이 [색인 만들기]를 누를 때만** 돈다 (켤 때·예약·감시로 자동으로 돌지 않음). 바뀌지 않은 파일은 건너뜀.
  'AI 요약도 함께'를 고르면 설정의 '업무자료 AI' 로 파일마다 요약(0.5.99 나눠 요약)을 더함.
- 찾기는 규칙: 띄어쓰기를 뺀 두 글자 조각 점수(BM25). 제목(파일 이름)·본문·AI 요약을 함께 봄.
  시험에서 지금 수신함 검색 방식(모든 낱말 포함) 42% → 83%, AI 요약을 더하면 92% (정답이 3위 안).
- 문서 만들기: 고른 파일에서 작업과 관계있는 줄만 골라(간소화, 900자 안쪽) AI 에 보냄.
  서식이 없으면 새 .hwpx 초안(0.6.92 부터 docx 로는 새로 만들지 않음), 서식(.hwp·.hwpx·.docx)을 주면 그 서식을 그대로 두고 칸만 채움(formfill).
- 파일 내용·색인은 이 PC 의 data/desk.db 에만. AI 는 모두 ai.ask 한 곳(설정 '업무자료 AI', 모델 ai.pick_model)으로:
  학생 이름은 [학생N] 으로 가려 보내고, 외부(CLI·API)면 privacy 규칙 가림(+ 켜 두면 로컬 거치기)도 함께.
  답의 자리표는 이 PC 안에서 되돌림. 만든 문서 파일만 이름을 ○○○ 로 (텔레그램으로도 나가므로).
"""

import hashlib
import math
import os
import re
import threading
import time
from collections import Counter
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path

from . import ai, applog, collectkeep, docs, docwrite, examlock, fileorg, formfill, gongmun

SUPPORTED = tuple(docs.SUPPORTED) + (".docx",)
SKIP_PREFIX = ("~$", ".")          # 오피스 임시 잠금 파일, 숨은 파일
MAX_FILES = 3000
OLD_MAX_FILES = 20000   # 오래된 문서는 이름만 올리므로 넉넉히
SCHEMA = """
CREATE TABLE IF NOT EXISTS folder_files (
    path TEXT PRIMARY KEY,          -- 고른 폴더 안의 상대 경로 (/ 로)
    folder TEXT NOT NULL,           -- 색인할 때의 폴더 (폴더를 바꾸면 예전 것은 지움)
    size INTEGER, mtime REAL, hash TEXT,
    text TEXT, summary TEXT, error TEXT, chars INTEGER,
    indexed_at TEXT, summary_at TEXT
);
-- 0.6.99 빠르게: 옮긴 파일 알아보기(해시·크기+시각)와, 본문(text)을 건너뛰고 목록 칸만 읽는 색인
CREATE INDEX IF NOT EXISTS folder_files_hash ON folder_files(hash);
CREATE INDEX IF NOT EXISTS folder_files_stat ON folder_files(size, mtime);
CREATE INDEX IF NOT EXISTS folder_files_light ON folder_files(path, folder, mtime, size, hash, chars, error, indexed_at, summary);
-- 0.6.99 색인 '판 번호': folder_files·태그가 바뀔 때마다 +1 (메모리에 둔 찾기 재료를 버릴 때를 알기 위해)
CREATE TABLE IF NOT EXISTS folder_index_version (id INTEGER PRIMARY KEY CHECK (id = 1), n INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO folder_index_version(id, n) VALUES (1, 0);
CREATE TRIGGER IF NOT EXISTS folder_files_v_ins AFTER INSERT ON folder_files
    BEGIN UPDATE folder_index_version SET n = n + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS folder_files_v_upd AFTER UPDATE ON folder_files
    BEGIN UPDATE folder_index_version SET n = n + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS folder_files_v_del AFTER DELETE ON folder_files
    BEGIN UPDATE folder_index_version SET n = n + 1 WHERE id = 1; END;
"""

DRAFT_SYSTEM = ("너는 한국 중·고등학교 교사의 문서 작성 비서다. 주어진 참고 자료에 있는 사실만 써서 학교 문서 초안을 쓴다. "
                "자료에 없는 날짜·숫자·이름은 지어내지 말고 '(확인 필요)' 라고 쓴다.")
DRAFT_INSTRUCTION = """[초안 작성] 오늘은 {today}이다. 교사가 할 작업: "{task}"
아래 참고 자료만 바탕으로 학교 문서 초안을 이 모양으로만 써 줘 (앞뒤 인사말 없이, 제목·소제목에 번호·기호는 붙이지 않음 — 프로그램이 교육청 계획 모양 Ⅰ. □ ○ - 를 붙임):
# 문서 제목 (예: 2027학년도 ○○ 운영 계획)
## 큰 제목 (3~5개, 예: 추진 배경·목적, 운영 방침, 세부 추진 계획, 예산, 기대 효과 — 첫째에 목적·기간·대상·장소를 | 항목 | 내용 | 표로)   / ### 대항목 (큰 제목 안을 나눌 때)
- 항목: 개조식 한 줄에 한 내용, 끝은 명사형('운영', '지원 예정')이나 '~함' / 아래 단계는 두 칸 들여 쓴 '  - 항목', 그 아래는 네 칸 '    - 항목' / 덧붙임은 '※ …'
| 칸 | 칸 |  (일정·역할 나누기·예산·명단처럼 여러 줄이 같은 모양이면 표로, 첫 줄은 머리줄, 칸은 6개 이하)
날짜 '2026. 12. 10.(목)', 시간 '14:00', 금액 '1,000원'. 같은 말을 되풀이하지 말고 자료에 없는 내용은 '(확인 필요)'.

참고 자료:
{materials}
"""
STOP_WORDS = {"작성", "정리", "만들기", "준비", "하기", "관련", "내용", "자료", "문서", "초안", "뒤", "다녀온", "실시"}
PARTICLES = ("에서", "으로", "에게", "까지", "부터", "을", "를", "이", "가", "은", "는", "의", "에", "로", "와", "과", "도")
KEY_WORDS = ("제출", "결정", "확정", "선정", "마감", "까지", "일시", "장소", "참석", "대상", "기간", "방법")
DATEISH = re.compile(r"\d{1,4}\s*[./년]\s*\d{1,2}|\d{1,2}:\d{2}|\d+\s*(명|개|점|권|%)")
COMPACT_CHARS = 900       # 참고 자료 전체 (선생님 요청 "참고 문서 간소화시켜서 컨텍스트 양 줄여", 예전 방식 2,600자)
COMPACT_LINE = 90
EXTRA_CHARS = 500         # 텔레그램 참고자료 하나마다 더 주는 글자 수 (0.6.11)
CELL_FOLLOW = 4           # cells: 고른 줄 뒤에 붙여 줄 짧은 칸 줄 수
CELL_SHORT = 24           # 이보다 짧은 줄만 칸으로 봄
COMPACT_MAX = 2400        # 참고자료를 더해도 이보다 길게는 보내지 않음
FIELD_WEIGHTS = {"path": 3.0, "text": 1.0, "summary": 1.5}


class FolderDocError(Exception):
    """화면에 그대로 보여 줄 한국어 메시지."""


def ensure_schema(db):
    with db.lock:
        db.conn.executescript(SCHEMA)
        db.conn.commit()


# ---------------- 0.6.99 색인 판 번호·메모리 캐시 ----------------
# 파일 탐색기·문서 찾기가 요청마다 색인 전체(본문 수천만 자)를 다시 읽고 나누던 것을 줄임.
# 판 번호는 SQLite 트리거가 folder_files·file_tags·file_search 가 바뀔 때마다 올려 주므로
# 색인·파일 정리 옮기기·휴지통·태그 더하기/빼기 등 **어디서 고쳐도** 다음 요청은 새로 계산함 (오래된 결과를 보이지 않음).
CACHE_IDLE = 600          # 이 시간(초) 동안 찾기가 없으면 메모리의 찾기 재료를 버림 (학교 PC 메모리 아끼기)
_cache_lock = threading.Lock()


def index_version(db):
    """지금 색인 판 번호. 표가 없거나 읽지 못하면 None (그때는 캐시를 쓰지 않음)."""
    try:
        r = db.one("SELECT n FROM folder_index_version WHERE id = 1")
    except Exception:  # noqa: BLE001 — 예전 자료(표 없음)·닫힌 DB: 캐시 없이 그대로 계산
        return None
    return r["n"] if r else None


def _cache_box(db):
    box = getattr(db, "_folderdoc_cache", None)
    if box is None:
        box = {}
        try:
            db._folderdoc_cache = box
        except AttributeError:
            return None
    return box


def forget_cache(db):
    """자료를 통째로 바꿨을 때(드라이브에서 받기): 캐시를 모두 버리고 표·트리거도 다시 만들게."""
    with _cache_lock:
        box = getattr(db, "_folderdoc_cache", None)
        if box is not None:
            t = box.get("timer")
            if t:
                t.cancel()
            box.clear()
        try:   # 새 상자로 바꿔 둠: 받기 전에 시작한 계산이 끝나도 옛 상자에 넣으므로 새 자료에 섞이지 않음
            db._folderdoc_cache = {}
        except AttributeError:
            pass
    for attr, value in (("_filetags_schema", False), ("_retag_clean_v", None)):
        try:
            setattr(db, attr, value)
        except AttributeError:
            pass


def cached(db, name, fn):
    """판 번호가 같으면 지난 결과를 그대로 (태그 목록·색인 수처럼 가볍고 자주 부르는 것)."""
    v = index_version(db)
    box = _cache_box(db)
    if v is None or box is None:
        return fn()
    hit = box.get(name)
    if hit and hit[0] == v:
        return hit[1]
    out = fn()   # 계산 도중 바뀌었어도 판 번호는 계산 전 것으로 적으므로 다음 요청은 새로 계산함
    box[name] = (v, out)
    return out


# ---------------- 낱말 ----------------
def norm(text):
    """한글·영문·숫자만 남기고 띄어쓰기도 없앰 (pdf 가 '2 학기' 처럼 띄워 읽는 문제를 피함)."""
    return re.sub(r"[^0-9a-z가-힣]", "", (text or "").lower())


def bigrams(text):
    s = norm(text)
    return [s[i:i + 2] for i in range(len(s) - 1)] if len(s) > 1 else ([s] if s else [])


def query_terms(task):
    out = []
    for w in re.split(r"[\s,·/()]+", task or ""):
        w = w.strip()
        for p in PARTICLES:
            if w.endswith(p) and len(w) - len(p) >= 2:
                w = w[: -len(p)]
                break
        if len(norm(w)) >= 2 and w not in STOP_WORDS:
            out.append(w)
    return out


# ---------------- 폴더 읽기 ----------------
def check_folder(folder):
    if not folder:
        raise FolderDocError("먼저 색인할 폴더를 고르세요")
    p = Path(folder)
    if not p.is_dir():
        raise FolderDocError("폴더를 찾을 수 없습니다. 경로를 확인하세요")
    return p


def _old_place(rel, this_year):
    """경로만 보고 '오래된 문서'인지 (파일을 열지 않음): '오래된 문서' 폴더 안이거나 2년 넘은 학년도 폴더 안.
    F1(12-08): 정리·검색과 같은 규칙 하나 (fileorg.old_place)."""
    return fileorg.old_place(Path(rel).parts[:-1], this_year)


def scan(folder, info=None):
    """읽을 문서 목록. 선생님 2026-12-08 "전체는 2191 인데 왜 읽는게 계속 올라가?":
    오래된 문서(경로로 판단)는 내용을 읽지 않고 이름만 올리므로 MAX_FILES 에 세지 않고 맨 뒤에 둠.
    지금 문서가 MAX_FILES 를 넘으면 넘는 것은 건너뛰고 그 수를 info['over'] 에 (예전엔 이름 순으로 끊겨 뒤쪽 폴더가 통째로 빠졌음)."""
    folder = Path(folder)
    this_year = school_year()
    locked = (info or {}).get("locked", examlock.DEFAULT_DIR)   # 🔒 시험 잠금 폴더는 색인에 아예 넣지 않음 (examlock.py)
    found, old, skipped, over = [], [], 0, 0
    for p in sorted(folder.rglob("*")):
        try:
            if not p.is_file():
                continue
            parts = p.relative_to(folder).parts
            if any(part in fileorg.EXCLUDED_DIRS for part in parts[:-1]) or examlock.is_locked_rel("/".join(parts), locked):
                continue   # 0.6.93 격리한 중복 파일·휴지통, 시험 잠금 폴더는 색인에 넣지 않음
        except (OSError, ValueError):
            continue
        if p.name.startswith(SKIP_PREFIX) or p.suffix.lower() not in SUPPORTED:
            skipped += 1
            continue
        if _old_place("/".join(parts), this_year):
            if len(old) < OLD_MAX_FILES:
                old.append(p)
            else:
                over += 1
        elif len(found) < MAX_FILES:
            found.append(p)
        else:
            over += 1
    if info is not None:
        info.update(old=set(old), over=over)
    return found + old, skipped


def read_text(p):
    if p.suffix.lower() == ".docx":
        with docs.mapped(p) as data:   # 0.6.60 큰 파일도 글 부분만
            try:
                return docs.tidy(docwrite.docx_text(data))
            except Exception as e:  # zip·xml 오류 종류가 많음
                raise docs.DocError(f"워드 파일을 읽을 수 없습니다 ({type(e).__name__})")
    return docs.read_document(p)


def read_bytes(name, data):
    """텔레그램으로 받은 참고자료(0.6.11): 메모리의 바이트에서 글만 (디스크에 쓰지 않음)."""
    if Path(name).suffix.lower() == ".docx":
        try:
            return docs.tidy(docwrite.docx_text(data))
        except Exception as e:  # zip·xml 오류 종류가 많음
            raise docs.DocError(f"워드 파일을 읽을 수 없습니다 ({type(e).__name__})")
    return docs.read_bytes(name, data)


STREAM_READS_PER_INDEX = 100       # 0.6.36 동기화 폴더(구글 드라이브 스트리밍·이름만 있는 파일): 한 번 누를 때 새로 읽는 수
STREAM_MAX_BYTES = docs.FILE_MAX_BYTES  # 동기화 폴더에서 이보다 큰 파일은 읽지 않음. 0.6.60 30MB → 문서 한도와 같게
                                       # (선생님 2026-12-02 "드라이브는 실시간 아니어도 되니 상관없어")
STREAM_PAUSE = 0.2                   # 동기화 폴더 파일을 읽을 때마다 잠깐 쉼
EMPTY_ERROR = "글자가 없음"
ERROR_FILES_SHOWN = 20   # 0.6.49 색인 결과에 읽지 못한 파일 이름을 이만큼 보여 줌
NEWEST_POOL = 60   # 찾기 위쪽 이만큼에서만 최신 순으로 자리 바꿈
RESUMMARY_MAX = 100   # 0.6.35 예전 모양 요약을 새 모양으로 다시 만드는 것은 한 번에 이만큼 (PC 부담)
SUMMARY_FAIL_STOP = 3  # 색인 AI 요약이 이만큼 잇달아 실패하면 멈추고 까닭을 보임 (CLI 로그인 풀림·API 키 틀림 등)
FATAL_STOP = 2         # 0.6.99 잔액 부족·키 오류·모델 이름 틀림처럼 다시 해도 안 되는 같은 오류가 이만큼 잇달아 나면 바로 멈춤
PAID_CONFIRM_MIN = 30  # 0.6.99 유료 API 로 AI 요약할 파일이 이보다 많으면 시작 전에 한 번 물어봄 (로그: 44분 동안 388번 호출)


class NeedConfirm(FolderDocError):
    """유료 API 로 많은 파일을 요약하기 전: 선생님 확인이 필요함 (count = 요약할 파일 수)."""

    def __init__(self, count):
        super().__init__(f"AI 로 {count}개 파일을 요약합니다. 유료 API 크레딧이 쓰입니다. 계속할까요?")
        self.count = count


def pending_summaries(db, folder, resummarize=False):
    """[색인 만들기]에서 AI 로 요약하게 될 파일 수 (넉넉히 어림). 파일을 열지 않고 크기·바뀐 시각만 봄."""
    ensure_schema(db)
    folder = check_folder(folder)
    key = str(folder)
    rows = {r["path"]: r for r in db.query("SELECT path, folder, size, mtime, summary, error FROM folder_files")}
    if any(r["folder"] != key for r in rows.values()):
        rows = {}   # 다른 폴더의 옛 색인은 지우고 모두 새로 읽음
    files, _ = scan(folder)
    from .cloudfs import is_stream
    changed = no_summary = old_format = 0
    for p in files:
        r = rows.get(p.relative_to(folder).as_posix())
        if not r:
            changed += 1
            continue
        try:
            stat = p.stat()
        except OSError:
            continue
        if (r["size"], r["mtime"]) != (stat.st_size, stat.st_mtime):
            changed += 1
        elif r["error"]:
            continue
        elif not r["summary"]:
            no_summary += 1
        elif not ai.is_folder_format(r["summary"]):
            old_format += 1
    if is_stream(folder):
        changed = min(changed, STREAM_READS_PER_INDEX)   # 동기화 폴더는 한 번에 이만큼만 새로 읽음
    return changed + no_summary + (min(old_format, RESUMMARY_MAX) if resummarize else 0)


def index_folder(db, folder, summarize=None, progress=None, stop=None, resummarize=False):
    """폴더를 색인. summarize(rel, text) 가 있으면 AI 요약도 (요약이 이미 있고 파일이 그대로면 건너뜀).
    resummarize: 예전 모양(업무 이름 칸 없음) 요약도 새 모양으로 다시 (한 번에 RESUMMARY_MAX 개)."""
    ensure_schema(db)
    folder = check_folder(folder)
    key = str(folder)
    if db.one("SELECT 1 FROM folder_files WHERE folder != ? LIMIT 1", (key,)):
        db.execute("DELETE FROM folder_files WHERE folder != ?", (key,))   # 다른 폴더의 옛 색인
        from . import filetags   # 0.6.37 옛 폴더의 태그도 (같은 상대 경로의 새 파일에 넘어가지 않게)
        filetags.clear_all(db)
    info = {"locked": examlock.lock_dir(db)}
    examlock.purge_index(db, info["locked"])   # 자리를 바꾸기 전에 읽어 둔 시험 파일도 지움
    files, skipped = scan(folder, info)
    old_files = info["old"]
    st = {"files": len(files), "skipped": skipped, "new": 0, "unchanged": 0, "errors": 0, "summarized": 0,
          "removed": 0, "limit": info["over"] > 0, "over": info["over"], "old_names": 0,
          "resummarized": 0, "old_left": 0, "error_files": []}
    seen = set()
    present = {p.relative_to(folder).as_posix() for p in files}
    from .cloudfs import is_stream, needs_download
    stream = is_stream(folder)
    st["stream"] = stream
    remote_reads, names_only = 0, collectkeep.Batch(db)   # 이름만 적는 오래된 문서는 모아서 한 번에 저장
    for n, p in enumerate(files):
        if stop and stop():
            st["stopped"] = True
            break
        rel = p.relative_to(folder).as_posix()
        seen.add(rel)
        if progress:
            progress(n, len(files), rel, st["new"])
        if p in old_files:
            # 오래된 문서: 내용은 읽지 않고 이름·크기만 (찾기 이름·폴더 나무에는 나옴, 업무 비서·추천·AI 요약은 원래 안 씀)
            try:
                stat = p.stat()
            except OSError:
                continue
            row = db.one("SELECT size, mtime FROM folder_files WHERE path = ?", (rel,))
            if row and row["size"] == stat.st_size and row["mtime"] == stat.st_mtime:
                st["unchanged"] += 1
                continue
            if not row:
                moved = _moved_by_stat(db, stat, rel, present)
                if moved:   # '오래된 문서' 로 옮긴 파일: 읽어 둔 글·태그는 그대로 자리만
                    db.execute("UPDATE folder_files SET path = ? WHERE path = ?", (rel, moved))
                    _tags_follow(db, moved, rel)
                    st["moved"] = st.get("moved", 0) + 1
                    continue
            names_only.execute("INSERT INTO folder_files(path, folder, size, mtime, hash, text, summary, error, chars, indexed_at) "
                               "VALUES(?,?,?,?,NULL,'',NULL,NULL,0,?) ON CONFLICT(path) DO UPDATE SET folder = excluded.folder, "
                               "size = excluded.size, mtime = excluded.mtime, indexed_at = excluded.indexed_at",
                               (rel, key, stat.st_size, stat.st_mtime, datetime.now().strftime("%Y-%m-%d %H:%M")))
            st["old_names"] += 1
            continue
        stat = None
        try:
            stat = p.stat()
            old = db.one("SELECT size, mtime, hash, summary, error, indexed_at FROM folder_files WHERE path = ?", (rel,))   # 본문은 쓸 때만
            same = old and old["size"] == stat.st_size and old["mtime"] == stat.st_mtime
            retry = bool(old) and _retry_failed(old)
            if same and retry:
                same = False   # 0.6.36 예전에 열지 못한 동기화 파일: 시간이 지나면 다시 읽어 봄
            if not same and needs_download(stat, stream):
                # 0.6.36 열면 내려받는 파일: 옮긴 파일은 크기·시각으로 알아보고(열지 않음), 큰 파일은 건너뛰고,
                # 한 번에 STREAM_READS_PER_INDEX 개까지 (다시 누르면 이어서)
                if not old:
                    moved = _moved_by_stat(db, stat, rel, present)
                    if moved:
                        db.execute("UPDATE folder_files SET path = ? WHERE path = ?", (rel, moved))
                        _tags_follow(db, moved, rel)
                        st["moved"] = st.get("moved", 0) + 1
                        continue
                if stat.st_size > STREAM_MAX_BYTES and old:
                    # 이미 색인한 문서가 커짐: 예전 본문·요약이 검색·초안에 쓰이지 않게 비움
                    _mark_failed(db, rel, key, stat, f"{STREAM_MAX_BYTES // (1024 * 1024)}MB 넘는 동기화 파일이라 읽지 않음")
                    st["errors"] += 1
                    continue
                if stat.st_size > STREAM_MAX_BYTES or remote_reads >= STREAM_READS_PER_INDEX:
                    st["cloud_later"] = st.get("cloud_later", 0) + 1
                    continue
                remote_reads += 1
                time.sleep(STREAM_PAUSE)
            if not same:
                h = _file_hash(p)
                same = old and old["hash"] == h and not retry   # 0.6.60 다시 읽어 볼 파일은 내용이 같아도 읽음
            else:
                h = old["hash"]
        except OSError as e:
            if stat is not None and needs_download(stat, stream):
                # 0.6.36 동기화 파일을 열지 못함: 기록해 두어 다음에 같은 파일로 한도를 다 쓰지 않게 (파일이 바뀌면 다시)
                _mark_failed(db, rel, key, stat, f"열지 못함 ({e.strerror or type(e).__name__})")
                st["errors"] += 1
            continue
        if not old:
            moved = _moved_row(db, h, rel, present)
            if moved:   # 0.6.32 옮기거나 이름만 바꾼 파일: 다시 읽거나 AI 로 다시 요약하지 않고 자리만 바꿈
                db.execute("UPDATE folder_files SET path = ?, size = ?, mtime = ? WHERE path = ?",
                           (rel, stat.st_size, stat.st_mtime, moved))
                _tags_follow(db, moved, rel)
                st["moved"] = st.get("moved", 0) + 1
                continue
        need_summary = summarize and not (old and old["summary"]) and not (old and old["error"])
        if summarize and old and old["summary"] and not old["error"] and not ai.is_folder_format(old["summary"]):
            if resummarize and st["resummarized"] < RESUMMARY_MAX:
                need_summary = True
                st["resummarized"] += 1
            else:
                st["old_left"] += 1
        if same and not need_summary:
            if old and (old["size"], old["mtime"]) != (stat.st_size, stat.st_mtime):
                db.execute("UPDATE folder_files SET size = ?, mtime = ? WHERE path = ?", (stat.st_size, stat.st_mtime, rel))
            st["unchanged"] += 1
            continue
        if same:
            text, error, summary = db.one("SELECT text FROM folder_files WHERE path = ?", (rel,))["text"], old["error"], old["summary"]
        else:
            text, error, summary = "", None, None
            try:
                text = read_text(p)
                if not text.strip():
                    error = EMPTY_ERROR + " (스캔한 그림 pdf 이면 글을 읽을 수 없음)"
            except docs.DocError as e:
                error = str(e)
            except Exception as e:  # 0.6.49 예상 못 한 오류도 이 파일만 건너뜀 (전체 색인은 계속)
                error = f"읽을 수 없음 ({type(e).__name__})"
                applog.exception("folderdoc", "색인 파일 읽기", e)
            st["new"] += 1
        summary_at = None
        skip_old = False
        if summarize and text.strip() and not error:
            from . import foldersearch
            skip_old = foldersearch.is_old_file(rel, stat.st_mtime, text)   # 0.6.182 오래된 문서는 AI 요약 안 함 (사용량 아낌)
            if skip_old:
                st["old_skipped"] = st.get("old_skipped", 0) + 1
        if summarize and text.strip() and not error and not skip_old:
            if stop and stop():
                st["stopped"] = True
            else:
                try:
                    got = summarize(rel, text)
                    if got:   # 실패한 파일은 요약 수에 넣지 않음, 다시 요약이 실패하면 예전 요약을 그대로
                        summary = got
                        summary_at = datetime.now().strftime("%Y-%m-%d %H:%M")
                        st["summarized"] += 1
                except ai.AIError:
                    if not (stop and stop()):
                        raise   # AI 가 꺼짐·연결 안 됨: 남은 파일도 안 되므로 멈춤 (읽은 것은 저장됨)
                    st["stopped"] = True   # 0.6.99 [멈추기]: 이 파일은 요약 없이 저장하고 다음 차례에 멈춤
                except Exception as e:  # 0.6.49 이 파일 요약만 건너뜀
                    applog.exception("folderdoc", "색인 AI 요약", e)
        if error and error.startswith(EMPTY_ERROR):
            st["empty"] = st.get("empty", 0) + 1   # 선생님 2026-12-08 사진: 스캔 PDF·빈 파일은 고칠 게 없어 목록에 안 넣고 수만
        elif error:
            st["errors"] += 1
            if len(st["error_files"]) < ERROR_FILES_SHOWN:
                st["error_files"].append({"path": rel, "error": error})
        db.execute("INSERT INTO folder_files(path, folder, size, mtime, hash, text, summary, error, chars, indexed_at, "
                   "summary_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET folder = excluded.folder, "
                   "size = excluded.size, mtime = excluded.mtime, hash = excluded.hash, text = excluded.text, "
                   "summary = excluded.summary, error = excluded.error, chars = excluded.chars, "
                   "indexed_at = excluded.indexed_at, summary_at = COALESCE(excluded.summary_at, folder_files.summary_at)",
                   (rel, key, stat.st_size, stat.st_mtime, h, text, summary, error, len(text),
                    datetime.now().strftime("%Y-%m-%d %H:%M"), summary_at))
    names_only.flush()
    if not st.get("stopped") and not st["limit"]:   # 폴더에서 지운 파일은 색인에서도 뺌 (한 번에 저장)
        gone = [(r["path"],) for r in db.query("SELECT path FROM folder_files") if r["path"] not in seen]
        with db.lock, db.conn:
            st["removed"] += db.conn.executemany("DELETE FROM folder_files WHERE path = ?", gone).rowcount
    return st


def _file_hash(p):
    """0.6.60 큰 파일도 메모리에 통째로 올리지 않고 1MB 씩 읽어 지문."""
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _tags_follow(db, old, new):
    """옮긴 파일의 태그(0.6.37)도 새 자리로. 열어 둔 편집기가 옛 경로로 저장해도 찾게 적어 둠(movedpaths)."""
    from . import filetags, movedpaths
    movedpaths.note(db, old, new)
    filetags.rename_path(db, old, new)


@contextmanager
def low_priority():
    """윈도우: 이 스레드를 '뒤에서 하는 일' 모드로 (CPU·디스크 읽기 우선순위를 낮춰 다른 프로그램이 느려지지 않게, 0.6.37)."""
    k = None
    if os.name == "nt":
        try:
            import ctypes
            k = ctypes.windll.kernel32
            k.GetCurrentThread.restype = ctypes.c_void_p
            k.SetThreadPriority.argtypes = (ctypes.c_void_p, ctypes.c_int)
            if not k.SetThreadPriority(k.GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN):
                k = None
        except Exception:  # 우선순위를 못 바꿔도 색인은 그대로
            k = None
    try:
        yield
    finally:
        if k is not None:
            try:
                k.SetThreadPriority(k.GetCurrentThread(), THREAD_MODE_BACKGROUND_END)
            except Exception:
                pass


THREAD_MODE_BACKGROUND_BEGIN = 0x00010000
THREAD_MODE_BACKGROUND_END = 0x00020000


RETRY_FAILED_HOURS = 6   # 열지 못한 동기화 파일을 다시 읽어 볼 간격


TOO_BIG_ERRORS = ("MB 넘는 동기화 파일이라 읽지 않음", "파일이 너무 큽니다")


def _retry_failed(old):
    err = old["error"] or ""
    if any(x in err for x in TOO_BIG_ERRORS):
        return (old["size"] or 0) <= docs.FILE_MAX_BYTES   # 0.6.60 예전 크기 한도(30MB·50MB)로 건너뛴 파일: 한도를 올렸으니 다시 읽어 봄 (넘으면 다시 같은 기록)
    if not err.startswith("열지 못함"):
        return False
    try:
        at = datetime.strptime(old["indexed_at"] or "", "%Y-%m-%d %H:%M")
    except ValueError:
        return True
    return (datetime.now() - at).total_seconds() >= RETRY_FAILED_HOURS * 3600


def _mark_failed(db, rel, key, stat, error):
    """0.6.36 동기화 파일을 읽지 않거나 못 읽음: 오류만 남기고 예전 해시·본문·요약은 비움
    (바뀐 뒤 읽기에 성공하면 새로 색인되고, 예전 내용이 검색·초안에 쓰이지 않게)."""
    db.execute("INSERT INTO folder_files(path, folder, size, mtime, error, indexed_at) VALUES(?,?,?,?,?,?) "
               "ON CONFLICT(path) DO UPDATE SET size = excluded.size, mtime = excluded.mtime, hash = NULL, text = '', "
               "summary = NULL, chars = 0, error = excluded.error, indexed_at = excluded.indexed_at",
               (rel, key, stat.st_size, stat.st_mtime, error, datetime.now().strftime("%Y-%m-%d %H:%M")))


def _moved_by_stat(db, stat, rel, present):
    """크기·바뀐 시각이 같은데 폴더에서 사라진 예전 경로 (동기화 폴더에서 파일을 열지 않고 옮긴 것을 알아봄, 0.6.36)."""
    gone = [r["path"] for r in db.query("SELECT path FROM folder_files WHERE size = ? AND mtime = ? AND path != ?",
                                        (stat.st_size, stat.st_mtime, rel)) if r["path"] not in present]
    return gone[0] if len(gone) == 1 else None   # 같은 크기·시각 후보가 여럿이면 알 수 없으니 읽어서 확인


def _moved_row(db, h, rel, present):
    """같은 내용(해시)인데 폴더에서 사라진 예전 경로가 있으면 그 경로."""
    for r in db.query("SELECT path FROM folder_files WHERE hash = ? AND path != ?", (h, rel)):
        if r["path"] not in present:
            return r["path"]
    return None


def move_paths(db, folder, pairs):
    """0.6.32 파일 정리로 옮긴 파일: 색인의 경로만 바꿈 (다시 읽거나 AI 로 다시 요약하지 않게). pairs = [(옛 절대 경로, 새 절대 경로)]."""
    if not folder:
        return 0
    ensure_schema(db)
    base = Path(folder).resolve()
    n = 0
    for old, new in pairs:
        try:
            a = Path(old).resolve().relative_to(base).as_posix()
            b = Path(new).resolve().relative_to(base).as_posix()
        except ValueError:
            continue
        db.execute("DELETE FROM folder_files WHERE path = ?", (b,))
        db.execute("UPDATE folder_files SET path = ? WHERE path = ?", (b, a))
        _tags_follow(db, a, b)
        n += 1
    return n


def counts(db):
    ensure_schema(db)
    return dict(cached(db, "counts", lambda: _counts(db)))


def _counts(db):
    r = db.one("SELECT COUNT(*) AS n, SUM(summary IS NOT NULL AND summary != '') AS s, SUM(error IS NOT NULL) AS e, "
               "MAX(indexed_at) AS at FROM folder_files")
    return {"files": r["n"] or 0, "summarized": r["s"] or 0, "errors": r["e"] or 0, "last": r["at"]}


# ---------------- 찾기 ----------------
YEAR_DIR = re.compile(r"^(20\d\d)학년도$")
EDITABLE_FORMS = (".hwp", ".hwpx", ".docx")
FORM_CATEGORY = "양식"   # 0.6.36 파일 정리의 '양식' 폴더 = 빈 서식 모음
SAME_CATEGORY_BOOST = 1.2


def school_year(ts=None):
    d = datetime.fromtimestamp(ts) if ts else datetime.now()
    return d.year if d.month >= 3 else d.year - 1


def category_of(path):
    """정리된 폴더 이름 = 분류 (0.6.35). '2026학년도/과학과·협의회/회의록.hwp' → '과학과·협의회'."""
    parts = [x for x in Path(path).parts[:-1] if not YEAR_DIR.match(x)]
    return parts[0] if parts else ""


def year_of(path, mtime):
    """학년도: 경로에 'NNNN학년도' 폴더가 있으면 그것, 없으면 파일을 고친 날로 (3월 시작)."""
    for x in Path(path).parts[:-1]:
        m = YEAR_DIR.match(x)
        if m:
            return int(m.group(1))
    return school_year(mtime) if mtime else None


def index_key(folder):
    """색인할 때 folder_files.folder 에 적는 값 (index_folder 와 같게)."""
    return str(Path(folder))


def hint_rows(db, folder):
    """파일 정리 AI 분류에 줄 (경로, 요약 한 줄 + 업무 이름). 지금 업무 폴더의 색인만 — 파일을 새로 열지 않음."""
    ensure_schema(db)
    out = []
    for r in db.query("SELECT path, summary FROM folder_files WHERE folder = ? AND summary IS NOT NULL AND summary != ''",
                      (index_key(folder),)):
        line = ai.summary_line(r["summary"])
        work = ai.folder_field(r["summary"], "업무 이름")
        out.append((r["path"], " / ".join(x for x in (work, line) if x)))
    return out


def _path_words(path):
    """찾기 점수용 경로 글: 폴더 이름(=분류)까지 함께, 학년도 폴더·확장자는 빼고."""
    parts = [x for x in Path(path).parts[:-1] if not YEAR_DIR.match(x)] + [Path(path).stem]
    return " ".join(parts).replace("_", " ")


def _gram_len(s):
    """bigrams(글) 의 개수 (norm 한 글 기준)."""
    return len(s) - 1 if len(s) > 1 else len(s)


def _gram_count(s, g):
    """norm 한 글 s 에 두 글자 조각 g 가 몇 번 (겹쳐 세기: '000' 의 '00' 은 2번, bigrams 와 같게)."""
    n = s.count(g)
    if n and g[0] == g[1]:
        n = len(re.findall("(?=" + re.escape(g) + ")", s))
    return n


class _Corpus:
    """찾기 재료: 파일마다 norm 한 경로 낱말·본문·요약과 그 길이 (0.6.99, 요청마다 다시 만들지 않게)."""

    def __init__(self, version, docs, by_sig):
        self.version, self.docs, self.by_sig = version, docs, by_sig
        n = len(docs) or 1
        self.avg = {f: (sum(d[i] for d in docs) / n) or 1
                    for f, i in (("path", 6), ("text", 7), ("summary", 8))}
        self.used = time.monotonic()


def _build_corpus(db, version, old):
    """색인에서 목록 칸만 먼저 읽고, 본문은 바뀐 파일(해시·글자 수가 다름)만 새로 읽어 norm (옮긴 파일은 그대로 씀)."""
    light = db.query("SELECT path, mtime, hash, chars, summary FROM folder_files WHERE error IS NULL ORDER BY rowid")
    reuse = old.by_sig if old else {}
    need = [r["path"] for r in light if (r["hash"], r["chars"]) not in reuse]
    fresh = {}
    for i in range(0, len(need), 200):   # 잠금을 오래 잡지 않게 200개씩
        part = need[i:i + 200]
        for t in db.query(f"SELECT path, text FROM folder_files WHERE path IN ({','.join('?' * len(part))})", part):
            fresh[t["path"]] = norm(t["text"])
    docs, by_sig = [], {}
    for r in light:
        sig = (r["hash"], r["chars"])
        text_n = reuse[sig] if sig in reuse else fresh.get(r["path"], "")
        by_sig[sig] = text_n
        path_n, sum_n = norm(_path_words(r["path"])), norm(r["summary"])
        docs.append((r["path"], r["mtime"], r["summary"], path_n, text_n, sum_n,
                     _gram_len(path_n), _gram_len(text_n), _gram_len(sum_n)))
    return _Corpus(version, docs, by_sig)


def _corpus(db):
    v = index_version(db)
    box = _cache_box(db)
    with _cache_lock:   # 두 요청이 함께 오면 하나만 만들고 나머지는 그것을 씀
        old = box.get("corpus") if box is not None else None
        if old and v is not None and old.version == v:
            old.used = time.monotonic()
            return old
        c = _build_corpus(db, v, old)
        if box is not None and v is not None:
            box["corpus"] = c
            _drop_later(box)
        return c


def _drop_later(box):
    """찾기가 CACHE_IDLE 동안 없으면 메모리의 찾기 재료를 버림 (부르는 쪽이 _cache_lock 을 잡고 있음)."""
    if box.get("timer"):
        return

    def check():
        with _cache_lock:
            c = box.get("corpus")
            left = CACHE_IDLE - (time.monotonic() - c.used) if c else 0
            if left <= 0:
                box.pop("corpus", None)
                box.pop("timer", None)
                return
            _arm(left + 1)

    def _arm(sec):
        t = threading.Timer(sec, check)
        t.daemon = True
        box["timer"] = t
        t.start()
    _arm(CACHE_IDLE + 1)


def search(db, task, limit=8, detail=False, skip_old=True, this_year=None, stats=None, one_copy=False):
    """작업 내용과 관계있는 파일 (점수 높은 순). detail=True 면 분류·서식 추천도 함께 (0.6.35).
    0.6.182 skip_old: 2년 넘은 '오래된 문서'(foldersearch.is_old)는 빼고, 뺀 수는 stats["old"] 에.
    0.6.99: 점수 계산은 예전(BM25, 두 글자 조각)과 같고, 파일마다 조각 표를 만드는 대신
    메모리에 둔 norm 글에서 물어본 조각만 셈 (판 번호가 바뀌면 바뀐 파일만 다시 읽음)."""
    ensure_schema(db)
    terms = query_terms(task)
    if not terms:
        return {"files": [], "category": "", "form_suggest": None} if detail else []
    corpus = _corpus(db)
    if not corpus.docs:
        return {"files": [], "category": "", "form_suggest": None} if detail else []
    n = len(corpus.docs)
    avg = corpus.avg
    grams = Counter()
    for t in terms:
        for g in set(bigrams(t)):
            grams[g] += 1
    df = Counter()
    hits = []
    for d in corpus.docs:
        found = {}
        for g in grams:
            c = (_gram_count(d[3], g), _gram_count(d[4], g), _gram_count(d[5], g))
            if c[0] or c[1] or c[2]:
                found[g] = c
                df[g] += 1
        if found:
            hits.append((d, found))
    k1, b = 1.2, 0.75
    lens = {"path": 6, "text": 7, "summary": 8}
    slot = {"path": 0, "text": 1, "summary": 2}
    scored = []
    for d, found in hits:
        s = 0.0
        for g, qw in grams.items():
            idf = math.log(1 + (n - df[g] + 0.5) / (df[g] + 0.5))
            tf = 0.0
            cs = found.get(g)
            if cs:
                for f, w in FIELD_WEIGHTS.items():
                    c = cs[slot[f]]
                    if c:
                        ln = d[lens[f]] / avg[f]
                        tf += w * c * (k1 + 1) / (c + k1 * (1 - b + b * ln))
            s += qw * idf * tf
        if s > 0:
            scored.append((s, {"path": d[0], "mtime": d[1], "summary": d[2]}))
    scored.sort(key=lambda x: -x[0])
    if one_copy:   # 12-09: 같은 폴더 '회의록 (2)'·'- 복사본' 은 하나만 (copyname.py)
        from .copyname import one_copy as _one
        scored = _one(scored, path=lambda x: x[1]["path"])
    if skip_old and scored:
        scored = _drop_old(db, scored, limit, this_year, stats)
    # 0.6.35 분류: 위쪽 파일들이 가장 많이 든 정리 폴더 → 같은 분류 파일을 조금 앞으로
    category = guess_category([(s, r["path"]) for s, r in scored[:8]])
    if category:
        scored = sorted(((s * (SAME_CATEGORY_BOOST if category_of(r["path"]) == category else 1), r) for s, r in scored),
                        key=lambda x: -x[0])
    if skip_old and scored:   # 12-22 같은 문서면 최신이 먼저 (점수는 자리를 따라감, desk/newest.py). 못 연 파일은 색인 찾기에 원래 안 나옴
        from . import newest
        rows = newest.order([r for _, r in scored[:NEWEST_POOL]], lambda r: r["path"], lambda r: year_of(r["path"], r["mtime"]),
                            lambda r: r["mtime"], keep_year=newest.asks_year(task, this_year or school_year()), text=task)
        scored = [(s, r) for (s, _), r in zip(scored, rows)] + scored[NEWEST_POOL:]
    top = scored[0][0] if scored else 1
    shown = [r["path"] for _, r in scored[:limit]]
    texts = {}
    for i in range(0, len(shown), 200):   # 미리 보기 글은 보여 줄 파일만 원문에서
        part = shown[i:i + 200]
        for t in db.query(f"SELECT path, text FROM folder_files WHERE path IN ({','.join('?' * len(part))})", part):
            texts[t["path"]] = t["text"]
    files = [{"path": r["path"], "score": round(s / top, 2), "summary": ai.summary_line(r["summary"]),
              "snippet": _snippet(texts.get(r["path"]), terms), "category": category_of(r["path"]),
              "year": year_of(r["path"], r["mtime"]),
              "form_ok": Path(r["path"]).suffix.lower() in EDITABLE_FORMS} for s, r in scored[:limit]]
    if not detail:
        return files
    return {"files": files, "category": category, "form_suggest": form_suggest(files, category)}


def _drop_old(db, scored, limit, this_year, stats):
    """점수 순 후보에서 오래된 문서를 빼며 limit 개(분류 짐작용으로 넉넉히)를 채울 때까지만 본문 앞부분을 읽음."""
    from . import foldersearch
    want, out, dropped = max(limit, 8), [], 0
    for i in range(0, len(scored), 200):
        part = scored[i:i + 200]
        old = foldersearch.old_set(db, [r["path"] for _, r in part], this_year)
        for x in part:
            if x[1]["path"] in old:
                dropped += 1
            else:
                out.append(x)
        if len(out) >= want:
            out += [x for x in scored[i + 200:]]   # 나머지는 순서만 지키고 (보여 줄 limit 안에 들지 않음)
            break
    if stats is not None:
        stats["old"] = dropped
    return out


def guess_category(scored_paths):
    """[(점수, 경로)] → 점수 합이 가장 큰 분류 (분류 폴더가 없으면 '')."""
    total = Counter()
    for s, path in scored_paths:
        c = category_of(path)
        if c and c != FORM_CATEGORY:   # 양식 폴더는 업무 분류가 아님 (서식 추천에만)
            total[c] += s
    if not total:
        return ""
    best, val = total.most_common(1)[0]
    return best if val >= 0.4 * sum(s for s, _ in scored_paths) else ""


def form_suggest(files, category, this_year=None):
    """서식 후보: '양식' 폴더에 맞는 빈 서식이 있으면 그것(0.6.36), 없으면 같은 분류의 지난 학년도 한글·워드 문서 중
    점수가 가장 높은 것 (없으면 같은 분류 아무 해, 0.6.35)."""
    this_year = this_year or school_year()
    forms = [f for f in files if f["form_ok"] and f["category"] == FORM_CATEGORY and f["score"] >= 0.3]
    if forms:
        return {"path": forms[0]["path"], "year": forms[0]["year"], "past": False, "form": True}
    pool = [f for f in files if f["form_ok"] and f["score"] >= 0.3 and (not category or f["category"] == category)]
    past = [f for f in pool if f["year"] and f["year"] < this_year]
    pick = (past or pool or [None])[0]
    return {"path": pick["path"], "year": pick["year"], "past": pick in past, "form": False} if pick else None


def _snippet(text, terms, size=80):
    flat = re.sub(r"\s+", " ", text or "")
    for t in terms:
        i = flat.find(t)
        if i >= 0:
            a = max(0, i - 20)
            return ("…" if a else "") + flat[a:a + size]
    return flat[:size]


# ---------------- 참고 자료 간소화 ----------------
def _line_score(line, qgrams):
    s = len(set(bigrams(line)) & qgrams) * 1.0
    if DATEISH.search(line):
        s += 1.5
    if any(k in line for k in KEY_WORDS):
        s += 1.0
    return s


def compact_materials(db, paths, task, names=(), budget=COMPACT_CHARS, extras=(), cap=COMPACT_MAX, cells=False):
    """파일마다 작업과 관계있는 줄(작업 낱말이 겹치거나 날짜·숫자·'제출' 같은 말이 든 줄)만 골라 짧게.
    AI 요약이 있으면 요약 줄도 후보. 원래 순서는 지키고, 같은 줄은 한 번만. 학생 이름은 가림.
    extras: 선생님이 텔레그램으로 보낸 참고자료 [{"name", "text"}] (0.6.11). 선생님이 직접 고른 자료라
    자료마다 EXTRA_CHARS 를 더 주고, 짧으면 줄을 고르지 않고 통째로 넣음.
    cells (AI 채팅 업무 폴더 참고, 2026-12-09 점검): 한글 표는 칸마다 한 줄이라 '30%'·'10월' 같은 짧은 값 줄이 빠졌음 →
    자료가 몫 안에 들면 통째로, 아니면 고른 줄 바로 뒤의 짧은 칸 줄(CELL_FOLLOW 줄까지)도 같이."""
    qgrams = set()
    for t in query_terms(task):
        qgrams |= set(bigrams(t))
    rows = [db.one("SELECT path, text, summary FROM folder_files WHERE path = ?", (p,)) for p in paths]
    rows = [{"name": Path(r["path"]).stem, "text": r["text"], "summary": r["summary"], "whole": False} for r in rows if r]
    rows += [{"name": e["name"], "text": e["text"], "summary": "", "whole": True} for e in extras if e.get("text")]
    if not rows:
        return ""
    budget = min(cap, budget + EXTRA_CHARS * sum(r["whole"] for r in rows))
    each = budget // len(rows)
    parts, seen = [], set()
    for i, r in enumerate(rows, 1):
        cands = []
        for n, raw in enumerate(((r["summary"] or "") + "\n" + (r["text"] or "")).splitlines()):
            line = re.sub(r"\s+", " ", raw.strip().lstrip("-•◦·* ")).strip()
            line = re.sub(r"^한\s*줄\s*요약\s*[:：]\s*", "", line)
            key = norm(line)
            if len(key) < (1 if r["whole"] or cells else 4) or (key in seen and not cells) or line.startswith("(긴 자료라"):
                continue
            seen.add(key)
            cands.append((n, line[:COMPACT_LINE]))
        head = f"[자료 {i}] {r['name'][:30]}\n"
        room, keep = each - len(head), []
        if (r["whole"] or cells) and sum(len(line) + 1 for _, line in cands) <= room:
            keep = cands   # 짧은 참고자료(텔레그램 글 등)는 통째로
        else:
            pos = {c: k for k, c in enumerate(cands)}   # 빈 줄은 cands 에 없으니 '다음 칸' 은 cands 의 다음 것
            for n, line in sorted(cands, key=lambda c: -_line_score(c[1], qgrams)):
                if _line_score(line, qgrams) <= 0 or room - len(line) - 1 < 0 or (n, line) in keep:
                    continue
                keep.append((n, line))
                room -= len(line) + 1
                for nxt in (cands[pos[(n, line)] + 1:pos[(n, line)] + 1 + CELL_FOLLOW] if cells else ()):   # 표 칸: 고른 줄 뒤 짧은 값 줄
                    if len(nxt[1]) > CELL_SHORT or nxt in keep or room - len(nxt[1]) - 1 < 0:
                        break
                    keep.append(nxt)
                    room -= len(nxt[1]) + 1
        parts.append(head + "\n".join(line for _, line in sorted(keep)))
    return ai.mask_names("\n".join(parts), names)


# ---------------- 문서 만들기 ----------------
def safe_name(text, limit=40):
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", text or "").strip()
    return re.sub(r"\s+", "_", s)[:limit] or "문서"


DOC_KIND = re.compile(r"(?:\S+\s+){0,2}\S*(?:회의록|협의록|계획서|계획안|보고서|안내문|통신문|기안문|결과\s*보고|협조\s*요청|공문|초안)$")


def doc_title(task):
    """파일 이름에 쓸 짧은 제목: '2027 … 안건으로 과학과 협의회 회의록' → '과학과 협의회 회의록' (2026-12-09 진짜 PC 점검: 할 작업 문장 전체가 이름이 됐음)."""
    t = re.sub(r"\s+", " ", (task or "").strip()).rstrip(" .")
    m = DOC_KIND.search(t)
    return m.group(0) if m else t


def make_document(db, config, task, paths, form=None, fmt="hwpx", out_dir=None, ask=None, today=None, extras=()):
    """문서 하나를 만들어 out_dir 에 저장. form = (이름, 바이트) 이면 그 서식을 채움. ask(prompt, system, max_tokens).
    extras: 텔레그램으로 받은 참고자료 [{"name", "text"}] (메모리에만, 0.6.11)."""
    task = (task or "").strip()
    if not task:
        raise FolderDocError("할 작업을 적어 주세요")
    tell, ask = ask, lambda *a: ai.whole(tell(*a))   # 끊긴 답으로 문서를 만들지 않음 (12-28)
    extras = [e for e in extras or () if e.get("text")]
    if not paths and not extras:
        raise FolderDocError("참고할 파일을 하나 이상 고르세요")
    names = [s["name"] for s in db.students()]
    materials = compact_materials(db, paths, task, names, extras=extras)
    today = today or date.today()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    res = {"task": task, "files": list(paths), "extras": [e["name"] for e in extras], "materials_chars": len(materials)}
    if form:
        fname, data = form
        try:
            f = formfill.Form(fname, data)
        except formfill.FormError as e:
            raise FolderDocError(str(e))
        fields = f.fields()
        if not fields:
            raise FolderDocError("서식에서 채울 칸을 찾지 못했습니다 (표의 이름 칸 옆 빈칸이나 {{자리표시}} 가 필요합니다)")
        prompt = formfill.FILL_INSTRUCTION.format(today=f"{today:%Y-%m-%d}", task=task,
                                                  slots=formfill.slot_lines(fields), materials=materials)
        answer = ai.blank_names(ai.unmask_names(ask(ai.mask_names(prompt, names), formfill.FILL_SYSTEM, 2000), names), names)   # 문서 파일은 텔레그램으로도 나가므로 ○○○ 그대로 (0.6.50)
        values = formfill.parse_answer(answer, {x["id"] for x in fields})
        if not values:
            raise FolderDocError("AI 답에서 채울 내용을 찾지 못했습니다. 다시 해 보거나 작업 내용을 더 자세히 적어 주세요")
        try:
            filled = f.fill(values)
            data = f.to_bytes()
        except formfill.FormError as e:
            raise FolderDocError(str(e))
        name = f"{safe_name(Path(fname).stem)}_채움_{stamp}{f.ext}"
        (out_dir / name).write_bytes(data)
        labels = {x["id"]: x["label"] for x in fields}
        res.update({"file": name, "prompt_chars": len(prompt), "filled": [
            {"id": k, "label": labels.get(k, ""), "text": values[k]} for k in filled],
            "not_filled": [x["label"] for x in fields if x["id"] not in filled and not x["text"]]})
        return res
    gian = gongmun.is_gian(task)   # 12-10 점검 부장 어-1: '기안문'·'품의'면 기안문 모양 + 공문서 규칙
    prompt = (gongmun.GIAN_INSTRUCTION if gian else DRAFT_INSTRUCTION).format(today=f"{today:%Y-%m-%d}", task=task, materials=materials)
    text = ai.blank_names(ai.unmask_names(ask(ai.mask_names(prompt, names), DRAFT_SYSTEM, 1200), names), names).strip()
    title, text = gongmun.gian_draft(text) if gian else (None, text)
    res["refs"] = list(paths) + [f"(텔레그램) {e['name']}" for e in extras]   # 12-10 어-8: 참고 목록·'AI 초안' 줄은 문서 밖(카드·텔레그램)
    # 0.6.92 새 초안은 한글(hwpx)만 — 워드(docx)로 새로 만드는 것은 없앰(선생님 2026-12-03). fmt 는 옛 부름과 맞추려 남겨 둠
    # 12-10 점검 부장 어-8: 이름이 시킨 말의 끝 낱말('운영_계획_기안문')이었음 → AI 가 쓴 첫 제목 줄(# …)이 있으면 그것으로
    head = re.match(r"\s*#{1,3}\s*(\S[^\n]{1,60})\n", text)
    title = title or (head.group(1).strip() if head else doc_title(task))
    data = docwrite.hwpx_bytes(text, title=title)   # 12-10 기본 틀(번호 소제목·단계 항목·표)
    name = f"{safe_name(title)}_{stamp}.hwpx"
    (out_dir / name).write_bytes(data)
    res.update({"file": name, "prompt_chars": len(prompt), "text": text})
    return res


def list_outputs(out_dir, limit=500):
    """만든 문서를 최근 것부터. (2026-12-24: 예전엔 20개까지만 줘서 그 앞 문서를 앱 어디서도 못 찾았음)"""
    d = Path(out_dir)
    if not d.is_dir():
        return []
    files = [p for p in d.iterdir() if p.is_file() and p.suffix.lower() in (".docx", ".hwpx", ".hwp", ".xlsx")]
    files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return [{"name": p.name, "size": p.stat().st_size,
             "at": datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M")} for p in files[:limit]]


def find_outputs(out_dir, q, limit=10):
    """만든 문서 가운데 이름에 찾는 낱말이 모두 든 것 (찾기 Ctrl+K)."""
    words = [w for w in map(norm, (q or "").split()) if w]

    def has(name, w):   # 짧은 숫자('100%')는 이름 뒤 날짜 숫자(20261215_100312) 속에서 찾지 않음 (12-28 점검 S5)
        return bool(re.search(rf"(?<!\d){w}(?!\d)", name)) if w.isdigit() and len(w) < 4 else w in norm(name)
    return [o for o in list_outputs(out_dir) if all(has(o["name"], w) for w in words)][:limit] if words else []


FORM_META = "folderdoc_form"   # 화면에서 올려 둔 서식 (이름·칸) — 파일은 documents/forms/current.<확장자>


def saved_form(db, out_dir):
    """화면 '문서 작성'에 올려 둔 서식 → (이름, 바이트) 또는 None."""
    meta = db.get_meta(FORM_META)
    if not meta:
        return None
    p = Path(out_dir) / "forms" / ("current" + Path(meta["name"]).suffix.lower())
    return (meta["name"], p.read_bytes()) if p.is_file() else None


def names_in_file(p, names):
    """만든 문서에 학생 이름(명단, 두 글자 이상)이 몇 명 들어 있는지. 읽지 못하면 None (그럴 땐 밖으로 보내지 않음).
    AI 답은 이미 가리지만, 서식에 원래 있던 글(작년 내용 등)·참고 파일 이름은 가리지 않으므로 보내기 전에 한 번 더 봄."""
    try:
        text = read_text(Path(p))
    except (docs.DocError, OSError):
        return None
    flat = re.sub(r"\s+", "", text or "")
    return sum(1 for n in {n for n in names if len(n) >= 2} if n in text or n in flat)


def output_path(out_dir, name):
    """받기: 결과 폴더 안의 파일 이름만 (경로를 벗어나지 않게)."""
    if not name or "/" in name or "\\" in name or name.startswith("."):
        raise FolderDocError("파일 이름이 잘못되었습니다")
    p = Path(out_dir) / name
    if not p.is_file() or p.suffix.lower() not in (".docx", ".hwpx", ".hwp", ".xlsx"):
        raise FolderDocError("파일이 없습니다")
    return p


# ---------------- 뒤에서 하나씩 ----------------
class Job:
    """색인 만들기·문서 만들기를 뒤에서 한 번에 하나만 (선생님이 눌렀을 때만 시작)."""

    def __init__(self, db, config, out_dir):
        self.db, self.config, self.out_dir = db, config, Path(out_dir)
        self.lock = threading.Lock()
        self.kind = None          # 'index' | 'draft' | None
        self.progress = None
        self.result = None        # 마지막 결과 {kind, ...}
        self.error = None
        self.failed = None
        self.started = None
        self.stop_event = threading.Event()
        self.thread = None

    def status(self):
        with self.lock:
            return {"running": self.kind, "progress": self.progress, "result": self.result, "error": self.error,
                    "failed": self.failed, "started": self.started}

    def ask_factory(self):
        """파일 정리 AI 분류도 같은 업무자료 AI 로 (0.6.35). ask(prompt, system, max_tokens)."""
        return self._ask_factory()[0]

    def _ask_factory(self):
        if not self.config["ai_enabled"]:
            raise FolderDocError(ai.OFF_MSG)
        base = self.config["ai_base"]
        if ai.work_provider(self.config) == "local":   # 채팅창(sidechat)과 같이: LM Studio 일 때만 주소 검사
            ai.check_local(base)
        model = ai.pick_model(self.config)
        return lambda prompt, system, max_tokens: ai.ask(base, model, prompt, system=system,
                                                          max_tokens=max_tokens, db=self.db), base, model

    def _start(self, kind, fn, on_done=None):
        """on_done(결과 또는 None, 오류 글 또는 None): 끝나면 부름 (텔레그램에서 시작한 일의 답, 0.6.3)."""
        with self.lock:
            if self.kind:
                raise FolderDocError("다른 작업이 진행 중입니다. 끝난 뒤 다시 눌러 주세요")
            self.kind, self.error, self.failed, self.progress = kind, None, None, None
            self.started = datetime.now().strftime("%H:%M:%S")
            self.stop_event.clear()

        def run():
            result = error = None
            try:
                out = fn()
                result = {"kind": kind, **out}
                with self.lock:
                    self.result = result
            except (FolderDocError, ai.AIError) as e:
                error = str(e)
                with self.lock:
                    self.error, self.failed = error, kind
            except Exception as e:  # 뒤에서 도는 일이 조용히 죽지 않게
                error = f"{'색인' if kind == 'index' else '문서 만들기'} 중 오류: {type(e).__name__}"
                with self.lock:
                    self.failed = kind
                    self.error = error
                self.db.log(f"문서 작성 {kind} 오류: {type(e).__name__}: {e}", "error")
            finally:
                with self.lock:
                    self.kind = None
                    self.progress = None
            if on_done:
                try:
                    on_done(result, error)
                except Exception as e:   # 답을 보내지 못해도 결과 파일은 그대로
                    applog.exception("folderdoc", "문서 작성 결과 알림", e)
                    self.db.log(f"문서 작성 결과 알림 오류: {type(e).__name__}", "error")

        self.thread = threading.Thread(target=run, name=f"folderdoc-{kind}", daemon=True)
        self.thread.start()

    def busy(self):
        with self.lock:
            return self.kind

    def start_index(self, with_ai=False, on_done=None, resummarize=False, confirm=False):
        """confirm: 유료 API 로 PAID_CONFIRM_MIN 개 넘게 요약할 때 선생님이 [계속]을 눌렀는지 (안 눌렀으면 NeedConfirm)."""
        folder = str(check_folder(self.config["folderdoc_folder"]))
        summarize = None
        if with_ai:
            ask, base, model = self._ask_factory()
            if self.busy():
                raise FolderDocError("다른 작업이 진행 중입니다. 끝난 뒤 다시 눌러 주세요")
            if not confirm and ai.work_provider(self.config) in ai.WORK_API:
                # 0.6.99 API 키(쓴 만큼 돈이 나감)일 때만. CLI·이 PC 의 LM Studio 는 파일마다 돈이 들지 않아 묻지 않음
                n = pending_summaries(self.db, folder, resummarize)
                if n > PAID_CONFIRM_MIN:
                    raise NeedConfirm(n)
            names = [s["name"] for s in self.db.students()]
            size = ai.chunk_size(self.config)
            fails = [0]
            fatal = {"kind": None, "n": 0}

            def summarize(rel, text):
                it = {"source": "folder", "title": rel}
                body = re.sub(r"[ \t]+", " ", text).strip()
                try:
                    got = ai.summarize_item(base, model, it, body, names, size, db=self.db, stop=self.stop_event.is_set)
                    fails[0] = 0
                    fatal.update(kind=None, n=0)
                    return got
                except ai.AIError as e:
                    if any(str(e).startswith(x) for x in ai.NOT_READY) or self.stop_event.is_set():
                        raise
                    if getattr(e, "fatal", False):
                        # 0.6.99 잔액 부족·키 오류·모델 이름 틀림: 같은 오류가 FATAL_STOP 번 잇달아 나면 남은 파일은 보내지 않고 멈춤
                        kind = getattr(e, "kind", "other")
                        fatal["n"] = fatal["n"] + 1 if fatal["kind"] == kind else 1
                        fatal["kind"] = kind
                        if fatal["n"] >= FATAL_STOP:
                            msg = (f"AI 요약을 멈췄습니다: {e} (같은 오류가 {fatal['n']}번 잇달아 나서 남은 파일은 AI 로 보내지 "
                                   "않았습니다. 그 앞까지 읽은 파일은 저장됨, 고친 뒤 [다시 읽기]를 누르면 이어서)")
                            self.db.log(msg, "warn")
                            raise ai.AIError(msg, kind=kind, fatal=True) from None
                    else:
                        fatal.update(kind=None, n=0)
                    fails[0] += 1
                    if fails[0] >= SUMMARY_FAIL_STOP:
                        # CLI 로그인 풀림·API 키 틀림처럼 모든 파일이 안 되는 경우: 조용히 다 건너뛰지 않고 까닭을 보여 주며 멈춤
                        raise ai.AIError(f"AI 요약이 {fails[0]}번 잇달아 실패해 멈췄습니다: {e} "
                                         "(그 앞까지 읽은 파일은 저장됨, 설정 → AI 확인 뒤 다시 누르면 이어서)") from None
                    return None   # 이 파일만 건너뜀

        def progress(done, total, rel, fresh=0):
            with self.lock:
                self.progress = {"done": done, "total": total, "file": rel, "fresh": fresh}

        def fn():
            t0 = time.monotonic()
            with low_priority():
                try:
                    st = index_folder(self.db, folder, summarize, progress, self.stop_event.is_set, resummarize=resummarize)
                except Exception as e:
                    # 0.6.49 멈춘 자리(파일 이름)를 오류 문구에. 그 앞까지 읽은 파일은 저장되어 있어 다시 누르면 이어서 읽음
                    with self.lock:
                        at = (self.progress or {}).get("file") or ""
                    if isinstance(e, (FolderDocError, ai.AIError)):
                        raise
                    applog.exception("folderdoc", "색인", e)
                    self.db.log(f"문서 작성 index 오류: {type(e).__name__}: {e}", "error")
                    raise FolderDocError(f"색인 중 오류: {type(e).__name__}" + (f" ({at} 읽던 중)" if at else "")
                                         + " · 그 앞까지 읽은 파일은 저장됨, [다시 읽기]로 이어서") from e
                with self.lock:
                    self.progress = {"done": st["files"], "total": st["files"], "file": "태그 붙이는 중"}
                from . import filetags   # 0.6.37 읽어 둔 내용으로 파일 태그 (파일을 새로 열지 않음)
                st["tags"] = filetags.retag(self.db, self.stop_event.is_set)
            st["seconds"] = round(time.monotonic() - t0, 1)
            self.db.log(f"문서 작성 폴더 색인: 파일 {st['files']}개 (새로 읽음 {st['new']}, AI 요약 {st['summarized']})")
            return st
        self._start("index", fn, on_done)

    def start_draft(self, task, paths, form=None, fmt="hwpx", on_done=None, extras=()):
        ask, _, _ = self._ask_factory()

        def fn():
            with self.lock:
                self.progress = {"step": "AI 가 쓰는 중"}
            return make_document(self.db, self.config, task, paths, form, fmt, self.out_dir, ask, extras=extras)
        self._start("draft", fn, on_done)

    def stop(self):
        self.stop_event.set()
