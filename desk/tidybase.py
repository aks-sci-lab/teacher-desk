"""정리 도우미 바탕: 상수·표·파일 이름 다루기·폴더 훑기 (F2 준비로 tidy.py 에서 나눔, 하는 일은 그대로)."""

import os
import re
import time
from pathlib import Path

from . import examlock, fileorg


PREV_DIR = "이전 판"
INBOX_DIR = "받은 파일"
# 쿨메신저 받은 파일 폴더 이름 ('쿨메신저 받은파일'·'쿨메신저 받은 파일'): 레지스트리로 자리를 못 읽어도 들어오는 자리로 봄
# (가상 교사 점검 378-2: 첫 추천 칩이 그 파일이 이미 있는 '쿨메신저 받은 파일' 이었음)
COOL_IN = re.compile(r"^\s*쿨\s*메신저.*받은")
MAX_LIST = 20000                  # 폴더를 훑을 때 최대 파일 수 (이름·크기·시각만)
SIM_CHARS = 20000                 # 내용 비교는 앞쪽 이만큼만
SIM_PICK = 0.8                    # 이보다 비슷하면 기본으로 고름
SUMMARY_TTL = 60                  # 정리 도우미 첫 화면 숫자는 1분 동안 다시 쓰기
# 사진·캡처는 이름이 비슷해도 서로 다른 그림이라 '같은 문서의 판' 으로 묶지 않음(내용이 똑같은 것만 아래 해시 묶음에서)
IMAGE_EXT = (".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".heic", ".tif", ".tiff")
SKIP_EXT = (".tmp", ".crdownload", ".part", ".download", ".partial", ".lnk", ".ini")

AUTO_META_DIRS = "fileorg_auto_dirs"       # 자동 정리에 넣을 하위 폴더 (업무 폴더 기준 상대 경로 목록)
AUTO_META_SINCE = "fileorg_auto_since"     # 켠 시각 (그 뒤에 생긴 파일만)
AUTO_SETTLE = 120                          # 만든 지 2분 안 된 파일은 아직 받는·올리는 중일 수 있어 기다림
OPEN_KEEP = 30 * 60                        # 앱에서 연 지 30분 안 된 파일은 고치는 중일 수 있어 치우지 않음 (그 뒤 옮겨도 저장은 movedpaths 가 따라감)
AUTO_SCAN = 60
AUTO_BATCH = 20                            # 한 번에 옮기는 최대 수 (남은 것은 다음 1분에)
AUTO_KEEP_DAYS = 30
TRASH_DIR = fileorg.TRASH_DIR                # 0.6.93~0.6.106 의 옛 휴지통 폴더 (0.6.107 부터 격리 폴더로 합침)
QUARANTINE_DIR = fileorg.QUARANTINE_DIR      # 격리 폴더: 중복 격리·삭제가 모두 여기로 (0.6.107), 영구 삭제는 이 안에서만
QUAR_LIST_MAX = 2000                         # 격리 폴더 화면에 보여 줄 최대 파일 수
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")    # 격리 폴더 안 '날짜' 폴더 이름

SCHEMA = """
CREATE TABLE IF NOT EXISTS auto_tidy (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    root TEXT NOT NULL DEFAULT '',   -- 정리할 때의 업무 폴더 (업무 폴더를 바꾸면 예전 기록은 그 폴더 기준으로만)
    src TEXT NOT NULL,               -- 처음 있던 곳 (업무 폴더 기준 상대 경로)
    dst TEXT NOT NULL,               -- 지금 있는 곳 (옮기지 않았으면 src 와 같음)
    size INTEGER, mtime REAL,        -- 기록할 때 파일의 크기·시각
    how TEXT,                        -- 같은 문서 · 출처 · 낱말 · AI · 모름 · 직접 · 되돌림
    state TEXT NOT NULL,             -- moved · kept · undone · failed · base(켤 때 이미 있던 파일)
    at TEXT
);
CREATE INDEX IF NOT EXISTS auto_tidy_src ON auto_tidy(root, src);
"""

# 이름 끝의 '판' 표시: 최종·최종2·최최종·진짜최종·수정·수정본·v2·(1)·[2]·사본·날짜(0.6.27 첨부 날짜 포함)
_TAIL = re.compile(
    r"(?:[\s_\-.]*(?:\((?:최+종|수정|수정본|수정안|사본|복사본)\s*\d*\)|\(\d{1,2}\)|\[\d{1,2}\]"
    r"|진짜\s*최+종\d*|최+종(?:본|안)?\s*\d*|수정(?:본|안)?\s*\d*|v(?:er)?\.?\s*\d+(?:\.\d+)?|final\d*|사본|복사본|copy"
    r"|\d{4}[-.]\d{1,2}[-.]\d{1,2}(?:_\d+)?|20\d{6}|\d{6}))$", re.I)
_HEAD = re.compile(r"^(?:복사본\s*-\s*|사본\s*-\s*|copy\s*of\s*)", re.I)
_STRONG = re.compile(r"최+종|수정|v(?:er)?\.?\s*\d|final|\d{4}[-.]\d{1,2}[-.]\d{1,2}|20\d{6}", re.I)


class TidyError(fileorg.OrgError):
    """화면·텔레그램에 그대로 보여 줄 한국어 메시지."""


def ensure_schema(db):
    with db.lock, db.conn:
        db.conn.executescript(SCHEMA)


def base_name(stem):
    """판 표시를 뗀 이름: '회의록_최종2' → '회의록', '평가계획_2026-03-06' → '평가계획'."""
    s = _HEAD.sub("", stem.strip())
    for _ in range(5):
        t = _TAIL.sub("", s).strip(" _-.")
        if t == s or not t:
            break
        s = t
    return re.sub(r"\s+", "", s).lower()


def has_mark(stem):
    """'최종·수정·v2·날짜' 처럼 분명한 판 표시가 있는지 ('(1)' 만 있으면 다른 붙임일 수도 있어 약하게 봄)."""
    return bool(_STRONG.search(stem))


def keep_order(rel, mtime):
    """똑같은 파일 가운데 남길 차례 (작은 것을 남김): 제자리(맨 위·받은 파일·쿨메신저 받은 파일이 아닌 곳) → 원래 이름((1)·사본·최종 없음)
    → 먼저 있던 것. '여러 판'과 '똑같은 파일' 칸이 같은 것을 남기게 한 곳에 둠 (12-25 기능 검증 57)."""
    stem = _split(rel)[0]
    incoming = "/" not in rel or any(p == INBOX_DIR or COOL_IN.match(p) for p in rel.split("/")[:-1])
    return (incoming, base_name(stem) != re.sub(r"\s+", "", stem).lower(), mtime, rel)


def _grams(text):
    s = re.sub(r"\s+", "", (text or "")[:SIM_CHARS])
    return {s[i:i + 2] for i in range(len(s) - 1)}


def similarity(a, b):
    """내용이 얼마나 같은지 (0~1, 글자 두 개씩 겹침). 한쪽이라도 글이 없으면 None."""
    ga, gb = _grams(a), _grams(b)
    if not ga or not gb:
        return None
    return len(ga & gb) / len(ga | gb)


def _skip_dir(name):
    return (name.startswith(".") or name == PREV_DIR or name in fileorg.EXCLUDED_DIRS or "파일정리" in name
            or examlock.is_locked_dir_name(name))   # 🔒 시험 잠금 폴더는 정리하지 않음 (파일 이름도 AI 로 안 감)


def _skip_file(name):
    return fileorg.skip_file(name) or name.lower().endswith(SKIP_EXT)


def listing(root, sub="", recursive=True):
    """[(상대 경로, 크기, 시각)] — 이름·크기·시각만 (파일을 열지 않으므로 드라이브 스트리밍에서도 내려받지 않음).
    F1(12-08): 오래된 문서('오래된 문서' 폴더·올해-2 이하 학년도 폴더) 안은 들어가지 않음."""
    base = Path(root) / sub if sub else Path(root)
    out = []
    if not base.is_dir():
        return out
    year = fileorg.school_year(time.time())
    if sub and (fileorg.old_place(Path(sub).parts, year) or any(examlock.is_locked_dir_name(x) for x in Path(sub).parts)):
        return out
    walker = os.walk(base) if recursive else [(str(base), [], [p.name for p in base.iterdir()])]
    for dirpath, dirs, names in walker:
        here = Path(dirpath).relative_to(root).parts
        dirs[:] = sorted(d for d in dirs if not _skip_dir(d) and not fileorg.old_place(here + (d,), year))
        for n in sorted(names):
            if _skip_file(n):
                continue
            p = Path(dirpath) / n
            try:
                if not p.is_file() or p.is_symlink():
                    continue
                st = p.stat()
            except OSError:
                continue
            out.append((p.relative_to(root).as_posix(), st.st_size, st.st_mtime))
            if len(out) >= MAX_LIST:
                return out
    return out


def _dir(rel):
    return rel.rsplit("/", 1)[0] if "/" in rel else ""


def _name(rel):
    return rel.rsplit("/", 1)[-1]


def _split(rel):
    n = _name(rel)
    stem, dot, ext = n.rpartition(".")
    return (stem, "." + ext.lower()) if dot and stem else (n, "")


def index_key_for(db, root):
    """색인(folder_files.folder)에 적힌 업무 폴더 이름 중 root 와 같은 폴더 (색인은 설정에 적힌 모양 그대로,
    정리는 실제 경로(resolve)로 다루므로 짧은 이름·드라이브 글자 모양이 달라도 같은 폴더를 찾게)."""
    from . import folderdoc
    folderdoc.ensure_schema(db)
    key = folderdoc.index_key(root)
    if db.one("SELECT 1 FROM folder_files WHERE folder = ? LIMIT 1", (key,)):
        return key
    try:
        want = Path(root).resolve()
    except OSError:
        return key
    for r in db.query("SELECT DISTINCT folder FROM folder_files"):
        try:
            if Path(r["folder"]).resolve() == want:
                return r["folder"]
        except OSError:
            continue
    return key


def _index(db, root, files=None):
    """색인에 있는 {상대 경로: (해시, 글)} (지금 업무 폴더 것만).
    files=[(경로, 크기, 시각)] 를 주면 색인한 뒤 바뀌지 않은 파일만 (바뀐 파일의 옛 해시·글로 같다고 오판하지 않게)."""
    from . import folderdoc
    folderdoc.ensure_schema(db)
    key = index_key_for(db, root)
    now = {rel: (size, mtime) for rel, size, mtime in files} if files is not None else None
    out = {}
    for r in db.query("SELECT path, size, mtime, hash, text FROM folder_files WHERE folder = ? AND error IS NULL", (key,)):
        if now is not None:
            st = now.get(r["path"])
            if not st or r["size"] != st[0] or r["mtime"] is None or abs(r["mtime"] - st[1]) > 2:
                continue
        out[r["path"]] = (r["hash"], r["text"] or "")
    return out


def _clean_name(n):
    """새 파일 이름 검사: 비어 있지 않고, 폴더 구분·윈도우에서 못 쓰는 글자 없음."""
    n = str(n or "").strip()
    if not n or len(n) > 150:
        raise TidyError("파일 이름을 1~150글자로 적어 주세요")
    if re.search(r'[\\/:*?"<>|\x00-\x1f]', n) or n.endswith(".") or n in (".", ".."):
        raise TidyError('파일 이름에는 \\ / : * ? " < > | 를 쓸 수 없고 마침표로 끝낼 수 없습니다')
    return n


def _free(root, dst_rel, taken):
    dst = fileorg._free_name(Path(root) / dst_rel, taken)
    taken.add(str(dst).lower())
    return dst.relative_to(root).as_posix()


def _root(org, app_dir=None):
    return fileorg.check_folder(org.config["folderdoc_folder"], app_dir or org.app_dir)


_summary_cache = {}   # 정리 도우미 첫 화면 숫자 (tidy.summary 가 채우고, 옮기면 비움)
