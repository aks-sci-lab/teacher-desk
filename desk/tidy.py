"""정리 도우미·새 파일 자동 정리 (0.6.43).

선생님 2026-12-01 "파일 정리 기능을 좀 더 고도화, 태그 말고 다른 방법도" → 시안 중 '정리 도우미' 고름,
"새로 파일을 추가할 때 자동으로 정리", "하위 폴더 정리도 필요할 때는?" → "넣어서 폴더 기능이랑 같이 작업해".

- 같은 문서 여러 판: '회의록_최종', '회의록_최종2', '회의록(수정)', '회의록_2026-03-06' 처럼 이름 끝만 다른 파일을
  한 묶음으로. 가장 최근에 고친 판은 그대로, 옛 판은 같은 폴더 안 '이전 판' 폴더로 (지우지 않음).
  내용이 똑같은 파일(색인의 해시가 같음)도 함께.
- 받은 파일 출처로 분류: '받은 파일' 폴더·업무 폴더 맨 위에 있는 파일을 같은 쪽지·같은 공문 번호끼리 묶고,
  같은 출처(작년 같은 공문 포함) 파일이 이미 들어간 폴더를 먼저 제안.
- 이 폴더 정리: 탐색기에서 고른 폴더 하나만 (여러 판 정리 + 분류 폴더가 아니면 들어갈 곳 제안).
- 새 파일 자동 정리: 업무 폴더 맨 위(+ 선생님이 고른 하위 폴더)에 새로 생긴 파일을 1분 안에 학년도/분류 폴더로.
  이미 있던 파일은 건드리지 않음 (켠 뒤 생긴 파일만). 한 파일씩 [되돌리기]·[다른 폴더로].
- 들어갈 곳 정하는 순서 (`decide`): ① 같은 문서의 다른 판이 있는 분류 폴더 ② 출처(쪽지·공문 번호)
  ③ 폴더 목록 낱말 ④ AI 에 파일 이름(+ 요약 한 줄)만 한 번 ⑤ 모르면 '받은 파일'.
- 모두 파일 이름·크기·시각과 이미 만든 색인(내용·해시)만 씀 — 드라이브 파일을 새로 열지 않음.
  옮기기는 fileorg.Organizer 와 같은 길(미리보기 → 옮기기 → 되돌리기 기록). 자동 정리만 바로 옮김.
"""

import json
import os
import re
import threading
import time
import uuid
from collections import Counter
from datetime import datetime
from pathlib import Path

from . import cloudsync, fileorg, tidycool
from .config import tidy_on

PREV_DIR = "이전 판"
INBOX_DIR = "받은 파일"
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
    return name.startswith(".") or name == PREV_DIR or name in fileorg.EXCLUDED_DIRS or "파일정리" in name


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
    if sub and fileorg.old_place(Path(sub).parts, year):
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


# ---------------- 격리 폴더 (0.6.107) ----------------
def _is_link(p):
    """심볼릭 링크·윈도우 연결 지점(junction): 따라가면 격리 폴더 밖에 닿을 수 있어 지우거나 옮기지 않음."""
    try:
        if os.path.islink(p):
            return True
        isj = getattr(os.path, "isjunction", None)   # 파이썬 3.12 부터
        return bool(isj and isj(p))
    except OSError:
        return True


def quarantine_path(root, rel):
    """영구 삭제·되돌리기를 해도 되는 '격리 폴더 안 파일' 의 경로. 아니면 TidyError.
    rel 은 업무 폴더 기준 `_중복격리/…` 경로. 절대 경로·드라이브 글자·`..`·격리 폴더 자체·폴더·
    바로가기(심볼릭 링크·연결 지점, 격리 폴더 자체가 링크인 경우 포함)는 모두 거절하고,
    실제 경로로 풀어서도 격리 폴더 안인지 한 번 더 확인함."""
    bad = TidyError("격리 폴더 안 파일만 영구 삭제·되돌리기할 수 있습니다")
    if not isinstance(rel, str) or not rel or "\x00" in rel or len(rel) > 1000:
        raise bad
    if rel.startswith(("/", "\\")) or ":" in rel or os.path.isabs(rel):
        raise bad
    parts = rel.replace("\\", "/").split("/")
    if len(parts) < 2 or parts[0] != QUARANTINE_DIR or any(x.strip() in ("", ".", "..") for x in parts):
        raise bad
    if parts[-1].lower().endswith(".udb"):
        raise TidyError("쿨메신저 자료 파일(.udb)은 건드리지 않습니다")
    root = Path(root)
    q = root / QUARANTINE_DIR
    if _is_link(q):
        raise TidyError("격리 폴더가 다른 곳으로 이어진 바로가기라 건드리지 않습니다")
    p = q
    for x in parts[1:]:
        p = p / x
        if _is_link(p):
            raise TidyError("바로가기(링크)는 건드리지 않습니다")
    try:
        real_root, real_q, real = root.resolve(strict=True), q.resolve(strict=True), p.resolve(strict=True)
    except (OSError, RuntimeError):
        raise TidyError("격리 폴더에 그 파일이 없습니다 (이미 지웠거나 옮겼나요?)")
    if real_q.parent != real_root or real == real_q or real_q not in real.parents:
        raise bad
    if not p.is_file():
        raise TidyError("파일만 고를 수 있습니다 (폴더는 안 됨)")
    return p


def _guess_original(rel):
    """기록이 없을 때 원래 자리: `_중복격리/날짜/원래 경로` → `원래 경로` (날짜 폴더가 없으면 격리 폴더 아래 경로 그대로)."""
    seg = rel.split("/")[1:]
    if len(seg) > 1 and _DAY.match(seg[0]):
        seg = seg[1:]
    return "/".join(seg)


def _original(db, root, rel):
    r = db.one("SELECT src FROM auto_tidy WHERE root = ? AND dst = ? AND state = 'moved' ORDER BY id DESC LIMIT 1", (str(root), rel))
    return r["src"] if r else _guess_original(rel)


def _prune(root, d):
    """격리 폴더 안의 빈 하위 폴더만 위로 올라가며 없앰 (격리 폴더 자체와 다른 폴더는 그대로)."""
    q = Path(root) / QUARANTINE_DIR
    d = Path(d)
    while d != q and q in d.parents and not _is_link(d):
        try:
            os.rmdir(d)      # 비어 있을 때만 됨
        except OSError:
            return
        d = d.parent


def quarantine_items(db, root, limit=QUAR_LIST_MAX):
    """격리 폴더 안 파일 목록 (이름·크기·시각만, 파일을 열지 않음). 최근 날짜 먼저. limit=None 이면 모두."""
    root = Path(root)
    q = root / QUARANTINE_DIR
    found, total = [], 0
    if q.is_dir() and not _is_link(q):
        recs = {r["dst"]: dict(r) for r in db.query(
            "SELECT dst, src, how FROM auto_tidy WHERE root = ? AND state = 'moved' AND dst LIKE ?", (str(root), QUARANTINE_DIR + "/%"))}
        for dirpath, dirs, names in os.walk(q):
            dirs[:] = sorted(d for d in dirs if not _is_link(Path(dirpath) / d))
            for n in sorted(names):
                p = Path(dirpath) / n
                if _is_link(p):
                    continue
                try:
                    if not p.is_file():
                        continue
                    st = p.stat()
                except OSError:
                    continue
                rel = p.relative_to(root).as_posix()
                seg = rel.split("/")
                r = recs.get(rel)
                total += st.st_size
                found.append({"path": rel, "name": n, "orig": r["src"] if r else _guess_original(rel),
                              "how": r["how"] if r else "", "day": seg[1] if len(seg) > 2 and _DAY.match(seg[1]) else "",
                              "size": st.st_size, "mtime": st.st_mtime})
                if len(found) >= MAX_LIST:
                    break
            if len(found) >= MAX_LIST:
                break
    found.sort(key=lambda x: x["path"])
    found.sort(key=lambda x: x["day"], reverse=True)
    return {"folder": QUARANTINE_DIR, "items": found if limit is None else found[:limit], "count": len(found), "bytes": total}


# ---------------- 중복 파일 격리 (0.6.93) ----------------
DUP_MAX_HASH = 300                  # 한 번에 내용을 읽어 비교하는 파일 수 (크기가 같은 것만)
DUP_MAX_BYTES = 200 * 1024 * 1024   # 이보다 큰 파일은 비교하지 않음
DUP_MAX_TOTAL = 2 * 1024 ** 3       # 한 번에 읽는 총량
_OFFLINE = 0x1000 | 0x400000        # 윈도우 '내려받지 않은' 클라우드 파일 (읽으면 내려받아지므로 건드리지 않음)


def _sha(path):
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def find_duplicates(root, files=None, max_hash=DUP_MAX_HASH):
    """내용이 똑같은 파일 묶음 [{keep, files:[{path, name, size, mtime, keep}], size}] — 이름·폴더가 달라도 됨.
    크기가 같은 파일끼리만 내용(SHA-256)을 읽어 비교. 남길 파일 기본값: 분류 폴더에 있는 것 → 이름에 '사본·(1)' 같은 판 표시가 없는 것 → 먼저 만든 것.
    {groups, checked, skipped} 로 돌려줌 (읽지 않은 파일 수까지 알려 줌)."""
    root = Path(root)
    files = files if files is not None else listing(root)
    by_size = {}
    for rel, size, mtime in files:
        if size > 0:
            by_size.setdefault(size, []).append((rel, size, mtime))
    cands = [g for g in by_size.values() if len(g) >= 2]
    groups, checked, skipped, total = [], 0, 0, 0
    for g in sorted(cands, key=lambda x: -len(x)):
        by_hash = {}
        for rel, size, mtime in g:
            if checked >= max_hash or total + size > DUP_MAX_TOTAL or size > DUP_MAX_BYTES:
                skipped += 1
                continue
            try:
                st = (root / rel).stat()
                if getattr(st, "st_file_attributes", 0) & _OFFLINE:
                    skipped += 1
                    continue
                h = _sha(root / rel)
            except OSError:
                skipped += 1
                continue
            checked += 1
            total += size
            by_hash.setdefault(h, []).append((rel, size, mtime))
        for rels in by_hash.values():
            if len(rels) < 2:
                continue
            rels.sort(key=lambda x: ("/" not in x[0] or INBOX_DIR in x[0].split("/")[:-1], has_mark(_split(x[0])[0]), x[2]))
            keep = rels[0][0]
            groups.append({"keep": keep, "size": rels[0][1],
                           "files": [{"path": r, "name": _name(r), "size": s, "mtime": m, "keep": r == keep} for r, s, m in rels]})
    groups.sort(key=lambda g: -g["size"] * len(g["files"]))
    return {"groups": groups, "checked": checked, "skipped": skipped}


# ---------------- 같은 문서 여러 판 ----------------
def find_versions(db, root, sub="", files=None):
    """[{kind: 'versions'|'same', title, dir, sim, selected, why, files:[{path, name, size, mtime, keep}]}]."""
    files = files if files is not None else listing(root, sub)
    by_key = {}
    for rel, size, mtime in files:
        stem, ext = _split(rel)
        b = base_name(stem)
        if b and ext.lower() not in IMAGE_EXT:
            by_key.setdefault((_dir(rel), b, ext), []).append((rel, size, mtime))
    groups = [v for v in by_key.values() if len(v) >= 2]
    used = {rel for g in groups for rel, _, _ in g}
    index = _index(db, root, files)
    out = []
    for g in groups:
        g.sort(key=lambda x: -x[2])
        keep = g[0][0]
        sims = [similarity(index.get(keep, (None, ""))[1], index.get(rel, (None, ""))[1]) for rel, _, _ in g[1:]]
        if len(g) >= 3:   # 셋 이상이면 내용이 아주 다른 파일은 묶음에서 뺌 (이름만 같은 다른 문서)
            pairs = [(x, s) for x, s in zip(g[1:], sims) if s is None or s >= 0.5]
            if len(pairs) < len(g) - 1:
                g = [g[0]] + [x for x, _ in pairs]
                sims = [s for _, s in pairs]
                if len(g) < 2:
                    continue
        same_hash = all(index.get(rel, (None,))[0] and index.get(rel)[0] == index.get(keep, (None,))[0] for rel, _, _ in g[1:])
        known = [s for s in sims if s is not None]
        sim = 1.0 if same_hash else (min(known) if len(known) == len(sims) else None)
        strong = any(has_mark(_split(rel)[0]) for rel, _, _ in g)
        if sim is None:
            selected, why = strong, "내용은 아직 읽지 않아 이름으로만 묶음"
        elif sim >= SIM_PICK:
            selected, why = True, ""
        else:
            selected, why = False, "내용이 꽤 달라 다른 문서일 수 있어 기본으로 고르지 않음"
        out.append({"kind": "versions", "title": _split(g[0][0])[0], "dir": _dir(keep), "sim": sim,
                    "selected": selected, "why": why,
                    "files": [{"path": rel, "name": _name(rel), "size": s, "mtime": m, "keep": rel == keep} for rel, s, m in g]})
    # 내용이 똑같은 파일 (이름이 달라도, 다른 폴더여도) — 색인의 해시로
    stat = {rel: (s, m) for rel, s, m in files}
    by_hash = {}
    for rel, (h, _) in index.items():
        if h and rel in stat and rel not in used and stat[rel][0] > 0:
            by_hash.setdefault(h, []).append(rel)
    for rels in by_hash.values():
        if len(rels) < 2:
            continue
        # 남길 것: '받은 파일'·맨 위가 아닌 분류된 곳에 있는 것 먼저, 그다음 최근에 고친 것
        # (1)·사본 같은 판 표시가 붙은 이름은 뒤로(원래 이름을 남김)
        rels.sort(key=lambda r: (INBOX_DIR in r.split("/")[:-1] or "/" not in r, base_name(_split(r)[0]) != re.sub(r"\s+", "", _split(r)[0]).lower(), -stat[r][1]))
        keep = rels[0]
        out.append({"kind": "same", "title": _split(keep)[0], "dir": _dir(keep), "sim": 1.0, "selected": True, "why": "",
                    "files": [{"path": r, "name": _name(r), "size": stat[r][0], "mtime": stat[r][1], "keep": r == keep}
                              for r in rels]})
    out.sort(key=lambda g: (not g["selected"], -max(f["mtime"] for f in g["files"])))
    return out


def version_moves(root, groups, picks=None):
    """고른 묶음의 옛 판을 같은 폴더 '이전 판' 으로. picks = {묶음 번호: 남길 경로 또는 None(빼기)}."""
    moves, taken = [], set()
    for i, g in enumerate(groups):
        if picks is not None:
            if str(i) not in picks or not picks[str(i)]:
                continue
            keep = picks[str(i)]
            if keep not in {f["path"] for f in g["files"]}:
                raise TidyError("남길 판이 묶음에 없습니다. 다시 미리보기를 누르세요")
        else:
            if not g["selected"]:
                continue
            keep = next(f["path"] for f in g["files"] if f["keep"])
        for f in g["files"]:
            if f["path"] == keep:
                continue
            d = _dir(f["path"])
            dst = _free(root, (f"{d}/" if d else "") + f"{PREV_DIR}/{f['name']}", taken)
            moves.append({"src": f["path"], "dst": dst, "size": f["size"], "mtime": f["mtime"],
                          "renamed": _name(dst) != f["name"], "why": "같은 파일" if g["kind"] == "same" else "이전 판"})
    return moves


# ---------------- 들어갈 곳 정하기 (출처·낱말·AI) ----------------
def _title_key(title):
    """작년 같은 공문을 알아보려고: 숫자·연도·괄호·띄어쓰기를 뺀 제목."""
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)|20\d\d\s*학년도|20\d\d|\d+", "", title or "")
    return re.sub(r"[\s·,.\-_'\"「」『』<>]+", "", t)[:40]


class Decider:
    """한 번 정리할 때 쓰는 재료(폴더 목록·첨부 기록·색인 요약)를 모아 두고 파일마다 들어갈 곳을 정함."""

    def __init__(self, db, config, org, root, files=None):
        from . import attachfile, folderdoc
        self.db, self.config, self.org, self.root = db, config, org, Path(root)
        attachfile.ensure_schema(db)
        settings = org.ai_settings()
        self.folders = fileorg.parse_rules(settings["folders"])
        self.by_year = settings["by_year"]
        self.cats = {fileorg._norm(n): n for n, _ in self.folders}
        self.cats.setdefault(fileorg._norm(INBOX_DIR), INBOX_DIR)
        self.files = files if files is not None else listing(root)
        # 같은 문서(판 표시를 뗀 이름)가 이미 들어간 분류 폴더
        self.base_dirs = {}
        for rel, _, mtime in self.files:
            cat = self.category_of(_dir(rel))
            if cat and cat != INBOX_DIR:
                self.base_dirs.setdefault((base_name(_split(rel)[0]), _split(rel)[1]), (_dir(rel), mtime))
        self.hints = dict(folderdoc.hint_rows(db, index_key_for(db, root))) if config["folderdoc_folder"] else {}
        # 첨부 기록: 지금 경로 → 쪽지, 쪽지 → 들어간 분류
        self.attach_by_path, self.item_cats = {}, {}
        for r in db.query("SELECT item_id, path, category FROM attach_files WHERE item_id IS NOT NULL"):
            try:
                rel = Path(r["path"]).resolve().relative_to(self.root.resolve()).as_posix()
            except (ValueError, OSError):
                continue
            self.attach_by_path[rel] = r["item_id"]
        for rel, iid in self.attach_by_path.items():
            cat = self.category_of(_dir(rel))
            if cat and cat != INBOX_DIR and Path(self.root / rel).exists():
                self.item_cats.setdefault(iid, {}).setdefault(cat, 0)
                self.item_cats[iid][cat] += 1
        self._items = {}

    def category_of(self, rel_dir):
        """폴더 경로 안에서 분류 폴더 이름 (학년도 폴더는 건너뜀). 없으면 ''."""
        for part in reversed([p for p in rel_dir.split("/") if p]):
            name = self.cats.get(fileorg._norm(part))
            if name:
                return name
        return ""

    def item(self, iid):
        if iid not in self._items:
            r = self.db.one("SELECT id, source, title, doc_numbers, received_at, ai_summary FROM items WHERE id = ?", (iid,))
            self._items[iid] = dict(r) if r else None
        return self._items[iid]

    def source_of(self, rel):
        """(쪽지 id, 공문 번호 목록, 제목) 또는 None."""
        iid = self.attach_by_path.get(rel)
        it = self.item(iid) if iid else None
        if not it:
            return None
        try:
            docs = [d for d in json.loads(it.get("doc_numbers") or "[]") if isinstance(d, str)]
        except ValueError:
            docs = []
        return {"item_id": iid, "docs": docs[:3], "title": it["title"], "source": it["source"],
                "at": (it.get("received_at") or "")[:10]}

    def _best(self, counts):
        return max(counts.items(), key=lambda x: x[1])[0] if counts else ""

    def by_source(self, rel):
        src = self.source_of(rel)
        if not src:
            return ""
        own = self.item_cats.get(src["item_id"])
        if own:
            return self._best(own)
        counts = {}
        key = _title_key(src["title"])
        for iid, cats in self.item_cats.items():
            other = self.item(iid)
            if not other or iid == src["item_id"]:
                continue
            try:   # 공문 번호는 목록으로 풀어 정확히 같은 것만 ('…-123' 이 '…-1234' 와 같다고 보지 않게)
                other_docs = set(json.loads(other.get("doc_numbers") or "[]"))
            except (ValueError, TypeError):
                other_docs = set()
            same_doc = bool(set(src["docs"]) & other_docs)
            same_title = len(key) >= 4 and _title_key(other["title"]) == key   # 작년 같은 공문
            if same_doc or same_title:
                for c, n in cats.items():
                    counts[c] = counts.get(c, 0) + n
        return self._best(counts)

    def target(self, cat, ts):
        return f"{fileorg.school_year(ts)}학년도/{cat}" if self.by_year else cat

    def _bundle_official_docs(self, rels, out, stat, now):
        """0.6.87 공문(에듀파인 또는 공문 번호가 같은 묶음)의 본문·붙임 파일들을 한 공문 폴더로 묶어 관리."""
        groups = {}
        for rel in rels:
            src = self.source_of(rel)
            if not src:
                continue
            is_official = src.get("source") == "edufine" or bool(src.get("docs"))
            if not is_official:
                continue
            key = f"item:{src['item_id']}" if src.get("item_id") else f"doc:{src['docs'][0]}"
            groups.setdefault(key, {"src": src, "rels": []})["rels"].append(rel)
        if not groups:
            return
        doc_cat = next((n for n, _ in self.folders if "공문" in n), None)
        for g in groups.values():
            src = g["src"]
            members = g["rels"]
            # 에듀파인 공문이거나 같은 공문 번호 파일이 2개 이상이면 공문 폴더로 묶음
            if src.get("source") != "edufine" and len(members) < 2:
                continue
            folder_name = doc_bundle_name(src.get("title") or _split(members[0])[0])
            if not folder_name:
                continue
            # 묶음의 상위 분류 폴더: '양식' 이 아닌 다수 결정 폴더 우선, 없으면 '공문·안내' 폴더
            counts = Counter()
            for rel in members:
                if rel in out:
                    d = out[rel][0]
                    if self.category_of(d) != fileorg.FORM_FOLDER:
                        counts[d] += 1
            base_dir = counts.most_common(1)[0][0] if counts else None
            if not base_dir:
                ts = now or stat.get(members[0]) or time.time()
                cat = doc_cat or (self.folders[0][0] if self.folders else INBOX_DIR)
                base_dir = self.target(cat, ts)
            bundle_dir = f"{base_dir}/{folder_name}"
            for rel in members:
                how = out[rel][1] if rel in out else "공문 묶음"
                out[rel] = (bundle_dir, "공문 묶음" if how in ("낱말", "출처", "AI") else how)

    def decide(self, rels, ask=None, max_calls=1, now=None):
        """{상대 경로: (들어갈 폴더 상대 경로, 어떻게)} — 못 정한 파일은 빠짐. ts 는 학년도 계산용 (새 파일은 지금)."""
        stat = {rel: m for rel, _, m in self.files}
        out, left = {}, []
        for rel in rels:
            ts = now or stat.get(rel) or time.time()
            stem, ext = _split(rel)
            hit = self.base_dirs.get((base_name(stem), ext))
            if hit and hit[0] != _dir(rel):
                d = hit[0]
                if self.by_year:   # 다른 학년도의 같은 문서면 이 파일 학년도의 같은 분류로
                    d = self.target(self.category_of(d), ts)
                out[rel] = (d, "같은 문서")
                continue
            form = fileorg.match_folder(stem, [f for f in self.folders if f[0] == fileorg.FORM_FOLDER])
            if form:   # '양식' 은 출처보다 먼저 (빈 서식은 따로 모으기로 함, 0.6.36)
                out[rel] = (self.target(form, ts), "낱말")
                continue
            cat = self.by_source(rel)
            if cat:
                out[rel] = (self.target(cat, ts), "출처")
                continue
            src = self.source_of(rel)
            hint = " ".join(x for x in (self.hints.get(rel, ""), (src or {}).get("title", "")) if x)
            cat = fileorg.match_folder(stem, self.folders) or (fileorg.match_folder(hint, self.folders) if hint else None)
            if cat:
                out[rel] = (self.target(cat, ts), "낱말")
            else:
                left.append((rel, hint, ts))
        if left and ask:
            names = [s["name"] for s in self.db.students()]
            cands = [{"i": i, "name": _name(rel), "hint": hint} for i, (rel, hint, _) in enumerate(left)]
            try:
                got, _ = fileorg.classify_with_ai(cands, self.folders, ask, names, max_calls=max_calls)
            except Exception as e:   # AI 가 꺼져 있거나 늦음: 낱말로 정한 것만
                self.db.log(f"정리 도우미 AI 분류 건너뜀: {type(e).__name__}", "warn")
                got = {}
            for i, cat in got.items():
                rel, _, ts = left[i]
                out[rel] = (self.target(cat, ts), "AI")
        self._bundle_official_docs(rels, out, stat, now)
        return out

    def options(self, ts=None):
        """[다른 폴더로] 고를 수 있는 곳 (폴더 목록 + 받은 파일)."""
        ts = ts or time.time()
        return [self.target(n, ts) for n, _ in self.folders] + [self.target(INBOX_DIR, ts)]


_BUNDLE_PREFIX = re.compile(r"^(?:[\[\(【]\s*(?:붙임|별첨|첨부|공문|안내)\s*\d*\s*[\]\)】]\s*)+")


def doc_bundle_name(title):
    """공문 제목에서 윈도우 폴더 이름으로 쓸 깔끔한 이름 만들기 (최대 44자)."""
    s = _BUNDLE_PREFIX.sub("", (title or "").strip())
    s = fileorg.BAD_NAME.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip(" ._-")
    return s[:44].strip(" ._-")


def _allowed_dst(dec, rel, dst_dir):
    """선생님이 고른 곳이 폴더 목록 안인지 (공문 묶음 1단계 하위 폴더까지 허용, 바깥 경로는 차단)."""
    if not dst_dir or ".." in dst_dir.split("/") or dst_dir.startswith("/") or "\\" in dst_dir or ":" in dst_dir:
        return False
    parts = dst_dir.split("/")
    names = {fileorg._norm(n) for n, _ in dec.folders} | {fileorg._norm(INBOX_DIR)}
    if len(parts) == 3:
        return (bool(fileorg.YEAR_DIR.match(parts[0])) and fileorg._norm(parts[1]) in names
                and bool(parts[2].strip(" .")) and not fileorg.BAD_NAME.search(parts[2]))
    if len(parts) == 2:
        if fileorg.YEAR_DIR.match(parts[0]) and fileorg._norm(parts[1]) in names:
            return True
        return fileorg._norm(parts[0]) in names and bool(parts[1].strip(" .")) and not fileorg.BAD_NAME.search(parts[1])
    return len(parts) == 1 and fileorg._norm(parts[0]) in names


# ---------------- 받은 파일 출처로 분류 ----------------
def inbox_files(root, files):
    """'받은 파일' 폴더 안과 업무 폴더 맨 위에 있는 파일."""
    return [(rel, s, m) for rel, s, m in files
            if "/" not in rel or INBOX_DIR in rel.split("/")[:-1]]


def source_entries(dec, ask=None, max_calls=2):
    """[{path, name, mtime, group, label, docs, target, how}] — 같은 쪽지·공문 번호끼리 묶어서."""
    todo = inbox_files(dec.root, dec.files)
    got = dec.decide([rel for rel, _, _ in todo], ask=ask, max_calls=max_calls)
    out = []
    for rel, size, mtime in todo:
        src = dec.source_of(rel)
        tgt, how = got.get(rel, (None, "모름"))
        if tgt == _dir(rel):
            continue
        if src:
            kind = "📨 쪽지" if src["source"] == "cool" else "🗂 공문"
            label = f"{kind} {src['at'][5:].replace('-', '/')} 「{src['title'][:40]}」"
            group = f"i{src['item_id']}"
        else:
            label, group = "출처를 모르는 파일", "none"
        out.append({"path": rel, "name": _name(rel), "size": size, "mtime": mtime, "group": group, "label": label,
                    "docs": (src or {}).get("docs", []), "target": tgt, "how": how})
    out.sort(key=lambda e: (e["group"] == "none", e["group"], e["name"]))
    return out


def source_moves(dec, entries, picks=None):
    """picks = {경로: 들어갈 폴더 또는 ''(그대로)}. 없으면 제안대로."""
    moves, taken = [], set()
    for e in entries:
        tgt = e["target"]
        if picks is not None:
            if e["path"] not in picks:
                continue
            tgt = picks[e["path"]]
            if tgt and not _allowed_dst(dec, e["path"], tgt):
                raise TidyError("고를 수 있는 폴더가 아닙니다. 폴더 목록에 있는 곳만 고르세요")
        if not tgt or tgt == _dir(e["path"]):
            continue
        dst = _free(dec.root, f"{tgt}/{e['name']}", taken)
        moves.append({"src": e["path"], "dst": dst, "size": e["size"], "mtime": e["mtime"],
                      "renamed": _name(dst) != e["name"], "why": e["how"]})
    return moves


# ---------------- 미리보기 (fileorg.Organizer 의 미리보기 자리에 넣어 같은 [옮기기]·[되돌리기]) ----------------
def _plan(root, mode, moves, **extra):
    groups = {}
    for m in moves:
        g = _dir(m["dst"])
        groups[g] = groups.get(g, 0) + 1
    return {"id": uuid.uuid4().hex[:10], "folder": str(root), "mode": mode, "mode_name": fileorg.MODES[mode],
            "recursive": True, "moves": moves, "kept": 0, "limit": False, "max": fileorg.MAX_MOVES,
            "groups": sorted(groups.items(), key=lambda x: -x[1]), "created": time.time(),
            "recent": 0, "unsure": 0, "ai_calls": 0, "ttl": fileorg.PLAN_TTL, **extra}


def _root(org, app_dir=None):
    return fileorg.check_folder(org.config["folderdoc_folder"], app_dir or org.app_dir)


def _set_plan(org, plan):
    with org.lock:
        if org.running or org.ai_job["running"]:
            raise TidyError("파일 정리가 진행 중입니다. 끝난 뒤 다시 하세요")
        org.plan = plan
    return plan


def preview_versions(db, org):
    root = _root(org)
    groups = find_versions(db, root)
    return _set_plan(org, _plan(root, "versions", version_moves(root, groups), vgroups=groups))


def preview_source(db, org, ask=None):
    root = _root(org)
    dec = Decider(db, org.config, org, root)
    entries = source_entries(dec, ask=ask)
    return _set_plan(org, _plan(root, "source", source_moves(dec, entries), entries=entries,
                                options=dec.options()))


def preview_folder(db, org, sub, ask=None):
    """탐색기에서 고른 폴더 하나: 그 안의 여러 판 + (분류 폴더가 아니면) 들어갈 곳."""
    root = _root(org)
    sub = (sub or "").strip("/")
    if (not sub or ".." in sub.split("/") or not (root / sub).is_dir()
            or not fileorg._inside(root.resolve(), root / sub)):
        raise TidyError("정리할 폴더를 찾을 수 없습니다")
    if fileorg.old_place(sub.split("/")):
        raise TidyError("오래된 문서 폴더는 정리하지 않습니다")
    files = listing(root)
    inside = [f for f in files if f[0].startswith(sub + "/")]
    groups = find_versions(db, root, files=inside)
    moves = version_moves(root, groups)
    moving = {m["src"] for m in moves}
    dec = Decider(db, org.config, org, root, files=files)
    entries = []
    if not dec.category_of(sub) or dec.category_of(sub) == INBOX_DIR:
        direct = [rel for rel, _, _ in inside if _dir(rel) == sub and rel not in moving]
        got = dec.decide(direct, ask=ask, max_calls=2)
        stat = {rel: (s, m) for rel, s, m in inside}
        for rel in direct:
            tgt, how = got.get(rel, (None, "모름"))
            if tgt and tgt != sub:
                entries.append({"path": rel, "name": _name(rel), "size": stat[rel][0], "mtime": stat[rel][1],
                                "target": tgt, "how": how})
        moves += source_moves(dec, entries)
    return _set_plan(org, _plan(root, "folder", moves, vgroups=groups, entries=entries, sub=sub,
                                options=dec.options()))


def apply(db, org, plan_id, picks=None):
    """미리보기에서 선생님이 고친 대로(picks) 옮길 목록을 다시 만들고 fileorg 와 같은 [옮기기]."""
    with org.lock:
        plan = org.plan
        if not plan or plan.get("id") != plan_id:
            raise TidyError("미리보기가 바뀌었거나 없습니다. [미리보기]를 다시 누르세요")
        if picks is not None:
            root = Path(plan["folder"])
            if plan["mode"] == "versions":
                plan["moves"] = version_moves(root, plan["vgroups"], picks)
            elif plan["mode"] == "source":
                dec = Decider(db, org.config, org, root, files=[])
                plan["moves"] = source_moves(dec, plan["entries"], picks)
    return org.apply(plan_id)


# ---------------- 정리 도우미 첫 화면 숫자 ----------------
_summary_cache = {}


def kept_paths(db, root):
    """선생님이 [되돌리기]로 제자리에 둔 파일 (금요일 AI 정리 미리보기에서도 빼서 다시 옮기자고 하지 않게)."""
    try:
        ensure_schema(db)
        rows = db.query("SELECT dst FROM auto_tidy WHERE root = ? AND state = 'kept' AND how = '되돌림'", (str(root),))
    except Exception:
        return set()
    return {r["dst"] for r in rows}


def summary(db, org, fresh=False):
    """{versions, versions_old, same, inbox, last_year} — 폴더 이름·크기·시각과 색인만 (AI 없음)."""
    folder = org.config["folderdoc_folder"]
    if not folder:
        return None
    hit = _summary_cache.get(folder)
    if hit and not fresh and time.time() - hit[0] < SUMMARY_TTL:
        return hit[1]
    try:
        root = _root(org)
    except fileorg.OrgError:
        return None
    files = listing(root)
    groups = find_versions(db, root, files=files)
    year = fileorg.school_year(time.time())
    out = {"versions": sum(1 for g in groups if g["kind"] == "versions"),
           "same": sum(1 for g in groups if g["kind"] == "same"),
           "old_files": sum(len(g["files"]) - 1 for g in groups if g["selected"]),
           "inbox": len(inbox_files(root, files)),
           "files": len(files),
           "last_year": sum(1 for rel, _, _ in files if rel.startswith(f"{year - 1}학년도/"))}
    _summary_cache[folder] = (time.time(), out)
    return out


# ---------------- 새 파일 자동 정리 ----------------
class AutoTidy:
    """업무 폴더 맨 위(+ 고른 하위 폴더)에 새로 생긴 파일을 1분 안에 학년도/분류 폴더로 (설정 '자료 정리' tidy_use).
    '새 파일' = 켤 때(·하위 폴더를 고를 때) 적어 둔 목록에 없던 파일 (고친 시각으로 판단하지 않음: 예전 파일을 고쳐도 옮기지 않고,
    예전 시각 그대로 복사해 온 파일도 새 파일로 봄). 고친 지 2분 안 된 파일은 다 받을 때까지 기다림.
    한 번에 20개·AI 는 한 번만. 기록은 auto_tidy 표 (업무 폴더별, 한 파일씩 되돌리기)."""

    def __init__(self, db, config, org, ask_factory=None, download_dir=None):
        self.db, self.config, self.org, self.ask_factory = db, config, org, ask_factory
        self.download_dir = download_dir   # F1: () → 쿨메신저 받은 파일 폴더 (업무 폴더 안이면 그 폴더도 감시)
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.thread = None
        ensure_schema(db)
        try:   # 0.6.43 처음 시험판에는 root 칸이 없었음
            cols = {r["name"] for r in db.query("PRAGMA table_info(auto_tidy)")}
            if "root" not in cols:
                db.execute("ALTER TABLE auto_tidy ADD COLUMN root TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass

    # ---- 감시할 폴더
    def dirs(self):
        v = self.db.get_meta(AUTO_META_DIRS) or []
        return [d for d in v if isinstance(d, str)][:20]

    def _safe_sub(self, root, d):
        """업무 폴더 안의 실제 하위 폴더면 '/' 로 쓴 상대 경로, 아니면 None (..·연결 폴더로 밖을 가리키면 거절)."""
        d = str(d).replace("\\", "/").strip().strip("/")
        if not d or any(x in ("..", ".") for x in d.split("/")) or ":" in d:
            return None
        base = Path(root).resolve()
        try:
            real = (base / d).resolve()
            real.relative_to(base)
        except (ValueError, OSError):
            return None
        if real == base or not real.is_dir() or (base / d).is_symlink():
            return None
        if fileorg.old_place(real.relative_to(base).parts):   # F1: 오래된 문서 폴더는 감시하지 않음
            return None
        return real.relative_to(base).as_posix()

    def set_dirs(self, dirs):
        root = _root(self.org)
        clean = sorted({x for x in (self._safe_sub(root, d) for d in (dirs or [])) if x})[:20]
        with self.lock:   # 검사와 같은 잠금: 목록에 넣는 것과 '이미 있던 파일' 적기를 한 번에
            added = [d for d in clean if d not in self.dirs()]
            if self._top_on() and self.db.get_meta(AUTO_META_SINCE) is not None:
                self._baseline(root, added)   # 새로 고른 폴더에 이미 있던 파일은 건드리지 않음
            self.db.set_meta(AUTO_META_DIRS, clean)

    def _top_on(self):
        return tidy_on(self.config)   # F4: ⚙ 설정 › 📂 업무 폴더의 '자료 정리' 하나로 (예전 fileorg_auto)

    def cool_sub(self, root):
        """F1: 업무 폴더 안의 쿨메신저 받은 파일 폴더 (첨부 자동 분류가 켜져 있을 때만)."""
        return tidycool.cool_sub(self.config, self.download_dir, root)

    def _watch(self, root):
        out = []
        if self._top_on():
            out.append("")
            for d in self.dirs():
                safe = self._safe_sub(root, d)
                if safe:
                    out.append(safe)
        cool = self.cool_sub(root)
        if cool and cool not in out:
            out.append(cool)
        return out

    # ---- 켜기·끄기 (앱 시작·정리 도우미·설정 화면에서 바로 부름)
    def _baseline(self, root, subs):
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        known = self._known(root)
        for sub in subs:
            for rel, size, mtime in listing(root, sub, recursive=False):
                if rel not in known:
                    self._record(root, rel, rel, size, mtime, "", "base", at)

    def _clear(self):
        """끄면 기준을 지워, 다시 켤 때 그때 있던 파일을 새로 적음."""
        if self.db.get_meta(AUTO_META_SINCE) is not None or self.db.get_meta(tidycool.COOL_META) is not None:
            self.db.execute("DELETE FROM meta WHERE key IN (?, ?)", (AUTO_META_SINCE, tidycool.COOL_META))
            self.db.execute("DELETE FROM auto_tidy WHERE state = 'base'")

    def sync(self):
        """설정에 맞춰 기준 목록을 만들거나 지움. 켜져 있고 목록이 없으면 지금 있는 파일을 적어 둠.
        F1: 맨 위(+고른 하위 폴더)와 업무 폴더 안의 쿨메신저 받은 파일 폴더. 둘의 기준 목록은 따로 시작함
        (F4 부터 켜고 끄는 것은 '자료 정리' 하나지만, 쿨메신저 폴더 위치가 바뀌면 그 폴더만 새로 적음)."""
        with self.lock:
            cool_on = tidycool.wanted(self.config, self.download_dir)
            if not self.config["folderdoc_folder"] or not (self._top_on() or cool_on):
                self._clear()
                return False
            try:
                root = _root(self.org)
            except fileorg.OrgError:
                return False
            top, cool = self._top_on(), self.cool_sub(root)
            if not top and not cool:
                self._clear()
                return False
            mark = self.db.get_meta(AUTO_META_SINCE)
            if not isinstance(mark, dict) or mark.get("root") != str(root):
                self.db.execute("DELETE FROM auto_tidy WHERE state = 'base'")
                self._baseline(root, self._watch(root))
                self.db.set_meta(AUTO_META_SINCE, {"root": str(root), "at": time.time(), "top": top})
                self._cool_mark(root, cool)
                return True
            if top != mark.get("top", True):   # 맨 위 감시를 (다시) 켬: 그때 있던 파일은 건드리지 않음
                if top:
                    self._baseline(root, [""] + [d for d in (self._safe_sub(root, x) for x in self.dirs()) if d])
                self.db.set_meta(AUTO_META_SINCE, {**mark, "top": top})
            got = self.db.get_meta(tidycool.COOL_META)
            if cool and (not isinstance(got, dict) or got.get("root") != str(root) or got.get("sub") != cool):
                self._baseline(root, [cool])   # 쿨메신저 폴더를 처음 감시: 이미 받아 둔 파일은 그대로
                self._cool_mark(root, cool)
            elif not cool and got is not None:
                self._cool_mark(root, None)
            return True

    def _cool_mark(self, root, cool):
        if cool:
            self.db.set_meta(tidycool.COOL_META, {"root": str(root), "sub": cool, "at": time.time()})
        else:
            self.db.execute("DELETE FROM meta WHERE key = ?", (tidycool.COOL_META,))

    ASK_META = "auto_tidy_ask"

    def ask_first(self):
        """0.6.94 켜 두면 낱말·출처로 정한 이동도 바로 옮기지 않고 선생님이 그대로 둘지 옮길지 고르게 함."""
        return bool(self.db.get_meta(self.ASK_META, False))

    def set_ask_first(self, on):
        self.db.set_meta(self.ASK_META, bool(on))

    def enabled(self):
        on = self._top_on() or tidycool.wanted(self.config, self.download_dir)
        return bool(on and self.config["folderdoc_folder"]) and not cloudsync.paused()

    def _known(self, root):
        """이미 다룬 파일 (켤 때 있던 것·그대로 둔 것·되돌린 것). 옮긴 파일의 원래 자리는 비었으니 새 파일이 오면 다시 봄."""
        rows = self.db.query("SELECT dst FROM auto_tidy WHERE root = ? AND state IN ('base', 'kept')", (str(root),))
        out = {r["dst"] for r in rows}
        # 0.6.93 승인을 기다리는 파일은 아직 제자리라 다시 묻지 않게 원래 자리를 적음
        out |= {r["src"] for r in self.db.query("SELECT src FROM auto_tidy WHERE root = ? AND state = 'pending'", (str(root),))}
        return out

    def candidates(self, root, now):
        known = self._known(root)
        cool = self.cool_sub(root)
        done = tidycool.handled(self.db) if cool else set()
        out = []
        for sub in self._watch(root):
            for rel, size, mtime in listing(root, sub, recursive=False):
                if rel in known or now - mtime < AUTO_SETTLE:
                    continue
                if sub == cool and (_name(rel), size, mtime) in done:   # 텔레그램 '첨부 n' 등으로 이미 다룬 첨부
                    continue
                out.append((rel, size, mtime))
        return out[:AUTO_BATCH]

    def scan(self, now=None):
        """옮긴 파일 수. 꺼져 있거나 다른 정리·색인 중이면 0."""
        if not self.sync() or not self.enabled():
            return 0
        now = now or time.time()
        if self.org.running or self.org.ai_job["running"] or (self.org.busy and self.org.busy()):
            return 0
        try:
            root = _root(self.org)
        except fileorg.OrgError:
            return 0
        with self.lock:
            todo = self.candidates(root, now)
            if not todo:
                return 0
            dec = Decider(self.db, self.config, self.org, root)
            cool = self.cool_sub(root)
            links = tidycool.link_items(self.db, dec, [rel for rel, _, _ in todo if tidycool.under(rel, cool)])
            ask = None
            if self.ask_factory and self.config["ai_enabled"]:
                try:
                    ask = self.ask_factory()
                except Exception:
                    ask = None
            got = dec.decide([rel for rel, _, _ in todo], ask=ask, max_calls=1, now=now)
            # 옮기는 동안은 파일 정리와 같은 '옮기는 중' 표시: 정리 도우미·금요일 정리의 [옮기기]·되돌리기와 동시에 돌지 않게
            try:   # AI 를 기다리는 사이 업무 폴더를 바꿨으면 이번 것은 버림
                if _root(self.org) != root:
                    return 0
            except fileorg.OrgError:
                return 0
            if not self._hold():
                return 0
            try:
                return self._move_all(root, dec, todo, got, now, cool, links)
            finally:
                self._release()

    def _hold(self):
        """파일 정리와 같은 '옮기는 중' 표시를 켬 (다른 정리·색인·문서 만들기 중이면 False)."""
        with self.org.lock:
            if self.org.running or self.org.ai_job["running"] or (self.org.busy and self.org.busy()):
                return False
            self.org.running = True
            return True

    def _release(self):
        with self.org.lock:
            self.org.running = False

    def _move_all(self, root, dec, todo, got, now, cool=None, links=None):
        moved, taken = [], set()
        links = links or {}
        ask = self.ask_first()
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        for rel, size, mtime in todo:
            if not self.enabled():                  # AI 를 기다리는 사이 다른 PC 가 쓰기 시작했거나 껐음: 남은 것은 다음에
                break
            try:                                    # AI 를 기다리는 사이 다시 저장·바뀐 파일은 다음 1분에
                st = (root / rel).stat()
            except OSError:
                continue
            if st.st_size != size or st.st_mtime != mtime or time.time() - st.st_mtime < AUTO_SETTLE:
                continue
            tgt, how = got.get(rel, (None, "모름"))
            if not tgt and "/" not in rel:          # 맨 위 파일은 모르면 '받은 파일' 로
                tgt = dec.target(INBOX_DIR, now)
            if not tgt or tgt == _dir(rel):         # 고른 하위 폴더에서 모르는 파일·이미 제자리는 그대로
                self._record(root, rel, rel, size, mtime, how, "kept", at)
                continue
            dst = _free(root, f"{tgt}/{_name(rel)}", taken)
            real = root.resolve()
            if not fileorg._inside(real, root / rel) or not fileorg._inside(real, root / dst):
                continue                            # 바로가기(링크) 폴더로 업무 폴더 밖에 닿는 곳은 건드리지 않음
            from_cool = tidycool.under(rel, cool)
            if how == "AI" or ask:                  # 0.6.93 AI 가 정한 위치는 선생님이 승인해야 옮김 (0.6.94 '먼저 물어보기' 를 켜면 모두)
                self._record(root, rel, dst, size, mtime, how, "pending", at)
                if from_cool:
                    tidycool.record(self.db, root, rel, dst, size, mtime, links.get(rel), how, "pending")
                continue
            try:
                (root / dst).parent.mkdir(parents=True, exist_ok=True)
                os.rename(root / rel, root / dst)
            except FileNotFoundError:
                continue
            except PermissionError:                 # 열려 있는 파일: 다음 1분에 다시
                continue
            except OSError:
                # 기록만 남기고 다음 1분에 다시 해 봄 (같은 파일 같은 상태면 한 번만 기록)
                if not self.db.one("SELECT 1 FROM auto_tidy WHERE root = ? AND src = ? AND size = ? AND mtime = ? "
                                   "AND state = 'failed'", (str(root), rel, size, mtime)):
                    self._record(root, rel, rel, size, mtime, how, "failed", at)
                continue
            self._record(root, rel, dst, size, mtime, how, "moved", at)
            if from_cool:   # 쪽지 화면·텔레그램에 '어디로 갔는지' (옮긴 뒤 자리로 적음)
                tidycool.record(self.db, root, rel, dst, size, mtime, links.get(rel), how, "moved",
                                category=dec.category_of(_dir(dst)))
            moved.append((rel, dst))
        if moved:
            self.org._moved(root, moved)
            self.db.log(f"새 파일 자동 정리: {len(moved)}개 옮김")
            _summary_cache.clear()
        self._trim()
        return len(moved)

    def _record(self, root, src, dst, size, mtime, how, state, at):
        self.db.execute("INSERT INTO auto_tidy(root, src, dst, size, mtime, how, state, at) VALUES(?,?,?,?,?,?,?,?)",
                        (str(root), src, dst, size, mtime, how, state, at))

    # ---- 0.6.93 AI 가 정한 위치 승인 · 삭제(휴지통)
    def pending(self):
        """승인을 기다리는 AI 분류 [{id, src, dst, at}] (지금 업무 폴더 기준)."""
        try:
            root = str(_root(self.org))
        except fileorg.OrgError:
            return []
        rows = self.db.query("SELECT id, src, dst, at FROM auto_tidy WHERE root = ? AND state = 'pending' ORDER BY id DESC LIMIT 200",
                             (root,))
        return [dict(r) for r in rows]

    def approve(self, ids):
        """고른 승인 대기 파일을 옮김. 그 사이 파일이 바뀌었거나 없으면 건너뜀. {moved, skipped}."""
        with self.lock:
            self._manual()
            try:
                return self._decide(ids, True)
            finally:
                self._release()

    def reject(self, ids):
        """승인하지 않음: 제자리로 두고 다시 묻지 않음 (다음 제안의 '틀렸다는 신호' 로 남음)."""
        with self.lock:
            self._manual()
            try:
                return self._decide(ids, False)
            finally:
                self._release()

    def _decide(self, ids, yes):
        root = _root(self.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        moved = skipped = 0
        taken = set()
        for rid in ids[:200]:
            r = self.db.one("SELECT * FROM auto_tidy WHERE id = ? AND state = 'pending'", (int(rid),))
            if not r or r["root"] != str(root):
                skipped += 1
                continue
            try:
                st = (root / r["src"]).stat()
            except OSError:
                self.db.execute("UPDATE auto_tidy SET state = 'failed' WHERE id = ?", (r["id"],))
                skipped += 1
                continue
            if not yes:
                self.db.execute("UPDATE auto_tidy SET state = 'kept', dst = src, how = '거절' WHERE id = ?", (r["id"],))
                tidycool.settle(self.db, root, r["src"])
                moved += 1
                continue
            if st.st_size != r["size"] or st.st_mtime != r["mtime"]:   # 그 사이 고친 파일: 다음 1분에 다시 정함
                self.db.execute("DELETE FROM auto_tidy WHERE id = ?", (r["id"],))
                skipped += 1
                continue
            new = _free(root, r["dst"], taken)
            taken.add(new.lower())
            try:
                self._rename(root, r["src"], new)
            except TidyError:
                skipped += 1
                continue
            self.db.execute("UPDATE auto_tidy SET state = 'moved', dst = ?, how = 'AI(승인)', at = ? WHERE id = ?", (new, at, r["id"]))
            moved += 1
        _summary_cache.clear()
        return {"ok": True, "done": moved, "skipped": skipped}

    def trash(self, rels):
        """삭제: 업무 폴더 안 격리 폴더 `_중복격리/날짜/원래 경로` 로 옮김 (영구 삭제 아님, [되돌리기] 됨).
        rels = 업무 폴더 기준 상대 경로. 진짜로 지우는 것은 격리 폴더 화면의 [영구 삭제] 뿐 (purge)."""
        with self.lock:
            self._manual()
            try:
                return self._trash(rels)
            finally:
                self._release()

    def _trash(self, rels):
        root = _root(self.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        day = datetime.now().strftime("%Y-%m-%d")
        moved, skipped, taken = [], 0, set()
        for rel in list(rels)[:100]:
            rel = str(rel).replace("\\", "/").strip("/")
            parts = rel.split("/")
            if not rel or parts[0] in fileorg.EXCLUDED_DIRS or ".." in parts or "." in parts or ":" in rel:
                skipped += 1
                continue
            try:
                st = (root / rel).stat()
                if not (root / rel).is_file():
                    raise OSError
            except OSError:
                skipped += 1
                continue
            # 원래 폴더 구조를 그대로 살려 두면 기록이 지워져도(30일) 어디서 왔는지 알 수 있음
            new = _free(root, f"{QUARANTINE_DIR}/{day}/{rel}", taken)
            try:
                self._rename(root, rel, new)
            except TidyError:
                skipped += 1
                continue
            self._record(root, rel, new, st.st_size, st.st_mtime, "삭제", "moved", at)
            moved.append(rel)
        if moved:
            self.db.execute("DELETE FROM folder_files WHERE path LIKE ?", (QUARANTINE_DIR + "/%",))   # 색인에서도 뺌
        _summary_cache.clear()
        return {"ok": True, "done": len(moved), "skipped": skipped}

    # ---- 0.6.94 오른쪽 클릭: 이름 바꾸기 · 다른 폴더로 옮기기 (둘 다 정리 기록에 남아 [되돌리기] 됨)
    def rename_file(self, rel, new_name):
        """파일 이름만 바꿈 (같은 폴더 안). 같은 이름이 이미 있으면 거절(덮어쓰지 않음)."""
        with self.lock:
            self._manual()
            try:
                root = _root(self.org)
                rel = self._rel_ok(root, rel)
                name = _clean_name(new_name)
                if name == _name(rel):
                    raise TidyError("이름이 그대로입니다")
                dst = f"{rel.rsplit('/', 1)[0]}/{name}" if "/" in rel else name
                st = (root / rel).stat()
                self._rename(root, rel, dst)
                at = datetime.now().strftime("%Y-%m-%d %H:%M")
                self._record(root, rel, dst, st.st_size, st.st_mtime, "이름변경", "moved", at)
                self._keep(root, dst, at, "이름변경")
                return {"ok": True, "path": dst, "name": name, "suggest": self._suggest(root, dst)}
            finally:
                self._release()

    def move_file(self, rel, dst_dir):
        """파일을 업무 폴더 안의 다른 (이미 있는) 폴더로 옮김. 같은 이름이 있으면 거절. 선생님이 직접 옮긴 것으로 기록(다음 제안에 반영)."""
        with self.lock:
            self._manual()
            try:
                root = _root(self.org)
                rel = self._rel_ok(root, rel)
                d = str(dst_dir or "").replace("\\", "/").strip("/")
                parts = d.split("/") if d else []
                if ".." in parts or (parts and parts[0] in fileorg.EXCLUDED_DIRS):
                    raise TidyError("옮길 수 없는 폴더입니다")
                if not (root / d).is_dir():
                    raise TidyError("그 폴더가 없습니다")
                dst = f"{d}/{_name(rel)}" if d else _name(rel)
                if dst == rel:
                    raise TidyError("이미 그 폴더에 있습니다")
                st = (root / rel).stat()
                self._rename(root, rel, dst)
                at = datetime.now().strftime("%Y-%m-%d %H:%M")
                self._record(root, rel, dst, st.st_size, st.st_mtime, "직접", "moved", at)
                self._keep(root, dst, at)
                return {"ok": True, "path": dst}
            finally:
                self._release()

    def _suggest(self, root, rel):
        """이름을 바꾼 파일이 정리 규칙(낱말·같은 문서)대로면 들어갈 폴더 (AI 는 안 부름). 지금 자리와 같거나 모르면 ''."""
        try:
            dec = Decider(self.db, self.config, self.org, root, files=[])
            tgt, _how = dec.decide([rel], ask=None).get(rel, ("", ""))
        except Exception:
            return ""
        return tgt if tgt and tgt != _dir(rel) else ""

    def _keep(self, root, rel, at, how="직접"):
        """선생님이 직접 이름을 바꾸거나 옮긴 파일은 자동 정리가 다시 옮기지 않게 '그대로 둠' 으로 적음."""
        try:
            st = (root / rel).stat()
        except OSError:
            return
        self._record(root, rel, rel, st.st_size, st.st_mtime, how, "kept", at)

    @staticmethod
    def _rel_ok(root, rel):
        rel = str(rel or "").replace("\\", "/").strip("/")
        parts = rel.split("/")
        if not rel or ".." in parts or parts[0] in fileorg.EXCLUDED_DIRS:
            raise TidyError("옮길 수 없는 파일입니다")
        if not (root / rel).is_file():
            raise TidyError("파일이 지금 그 자리에 없습니다 (다른 곳으로 옮기셨나요?)")
        return rel

    def quarantine(self, picks):
        """중복 파일 격리. picks = [{keep: 남길 파일, drop: [격리할 파일들]}] (업무 폴더 기준 상대 경로).
        남길 파일은 그대로, 나머지는 `_중복격리/날짜/원래 폴더/` 로 옮김(색인·정리·검색에서 빠짐, 영구 삭제 아님, [되돌리기] 됨).
        남길 파일과 내용이 정말 같은지 옮기기 직전에 다시 확인하고, 다르면 건너뜀."""
        with self.lock:
            self._manual()
            try:
                return self._quarantine(picks)
            finally:
                self._release()

    def _quarantine(self, picks):
        root = _root(self.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        day = datetime.now().strftime("%Y-%m-%d")
        moved, skipped, taken = [], 0, set()
        for pick in list(picks)[:100]:
            keep, drops = str(pick.get("keep", "")).strip("/"), [str(d).strip("/") for d in pick.get("drop", [])][:50]
            try:
                if not keep or not (root / keep).is_file():
                    skipped += len(drops)
                    continue
                kh = _sha(root / keep)
            except OSError:
                skipped += len(drops)
                continue
            for rel in drops:
                if not rel or rel == keep or ".." in rel.split("/") or rel.split("/")[0] in fileorg.EXCLUDED_DIRS:
                    skipped += 1
                    continue
                try:
                    st = (root / rel).stat()
                    if _sha(root / rel) != kh:      # 내용이 달라졌으면 격리하지 않음
                        skipped += 1
                        continue
                except OSError:
                    skipped += 1
                    continue
                new = _free(root, f"{QUARANTINE_DIR}/{day}/{rel}", taken)
                try:
                    self._rename(root, rel, new)
                except TidyError:
                    skipped += 1
                    continue
                self._record(root, rel, new, st.st_size, st.st_mtime, "중복격리", "moved", at)
                moved.append(rel)
        if moved:   # 색인에서도 바로 뺌 (옮기면서 경로가 바뀐 줄)
            self.db.execute("DELETE FROM folder_files WHERE path LIKE ?", (QUARANTINE_DIR + "/%",))
        _summary_cache.clear()
        return {"ok": True, "done": len(moved), "skipped": skipped}

    # ---- 0.6.107 격리 폴더 (선생님 2026-12-03 "파일 정리는 웹앱에서는 격리하는 방향(격리된 폴더 내부에서만 삭제 기능 활성화)")
    # 정리 도우미의 '삭제'·'중복 격리'는 모두 격리 폴더로 옮기기만 함. 진짜로 지우는 [영구 삭제] 는 격리 폴더 안 파일만.
    def quarantine_list(self, limit=QUAR_LIST_MAX):
        """격리 폴더 안 파일 {items: [{path, name, orig, how, day, size, mtime}], count, bytes, folder}.
        옛 휴지통(`_정리휴지통`)에 남은 파일은 먼저 격리 폴더로 옮겨 합침 (다른 정리·색인 중이면 합치기는 다음에, 목록은 그대로)."""
        root = _root(self.org)
        with self.lock:
            if self._hold():
                try:
                    self._migrate_trash(root)
                finally:
                    self._release()
        return quarantine_items(self.db, root, limit)

    def quarantine_restore(self, rels):
        """격리 폴더 안 파일을 원래 자리로 되돌림. 그 자리에 같은 이름이 있으면 '이름 (2)' 로 (덮어쓰지 않음)."""
        with self.lock:
            self._manual()
            try:
                return self._quarantine_restore(rels)
            finally:
                self._release()

    def _quarantine_restore(self, rels):
        root = _root(self.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        done, skipped, why, taken = [], 0, "", set()
        for rel in list(rels)[:500]:
            try:
                p = quarantine_path(root, rel)
                rel = p.relative_to(root).as_posix()
                orig = _original(self.db, root, rel)
                parts = orig.split("/")
                if not orig or ".." in parts or parts[0] in fileorg.EXCLUDED_DIRS:
                    raise TidyError("원래 자리를 알 수 없습니다")
                st = p.stat()
                new = _free(root, orig, taken)
                self._rename(root, rel, new)
            except (TidyError, fileorg.OrgError, OSError) as e:
                skipped += 1
                why = why or (str(e) if isinstance(e, fileorg.OrgError) else "옮기지 못했습니다")
                continue
            self.db.execute("UPDATE auto_tidy SET state = 'undone', dst = ? WHERE root = ? AND dst = ? AND state = 'moved'",
                            (new, str(root), rel))
            self._record(root, new, new, st.st_size, st.st_mtime, "되돌림", "kept", at)   # 자동 정리가 다시 옮기지 않게
            _prune(root, p.parent)
            done.append(new)
        _summary_cache.clear()
        return {"ok": True, "done": len(done), "skipped": skipped, "why": why, "paths": done}

    def purge(self, rels):
        """영구 삭제: 격리 폴더 안 파일만 진짜로 지움 (되돌릴 수 없음). 격리 폴더 밖·바로가기·폴더는 거절."""
        with self.lock:
            self._manual()
            try:
                return self._purge(_root(self.org), rels)
            finally:
                self._release()

    def purge_all(self):
        """[격리 폴더 비우기]: 격리 폴더 안 파일을 모두 영구 삭제 (한 파일씩 같은 검사)."""
        with self.lock:
            self._manual()
            try:
                root = _root(self.org)
                self._migrate_trash(root)
                return self._purge(root, [it["path"] for it in quarantine_items(self.db, root, None)["items"]])
            finally:
                self._release()

    def _purge(self, root, rels):
        done, skipped, why = 0, 0, ""
        for rel in list(rels):
            try:
                p = quarantine_path(root, rel)
                rel = p.relative_to(root).as_posix()
                os.remove(p)
            except (TidyError, OSError) as e:
                skipped += 1
                if not why:
                    why = str(e) if isinstance(e, TidyError) else ("파일이 열려 있습니다. 닫은 뒤 다시 누르세요"
                                                                   if isinstance(e, PermissionError) else "지우지 못했습니다")
                continue
            self.db.execute("UPDATE auto_tidy SET state = 'purged' WHERE root = ? AND dst = ? AND state = 'moved'", (str(root), rel))
            _prune(root, p.parent)
            done += 1
        if done:
            self.db.log(f"격리 폴더에서 영구 삭제: {done}개")
        _summary_cache.clear()
        return {"ok": True, "done": done, "skipped": skipped, "why": why}

    def _migrate_trash(self, root):
        """0.6.93~0.6.106 의 옛 휴지통 `_정리휴지통/날짜/이름` 을 격리 폴더 `_중복격리/날짜/원래 경로` 로 옮겨 합침.
        기록이 있으면 원래 경로로, 없으면 이름만. 다 옮겨 빈 옛 폴더만 없앰 (파일은 지우지 않음)."""
        old = root / TRASH_DIR
        if _is_link(old) or not old.is_dir():
            return 0
        n, taken = 0, set()
        for dirpath, dirs, names in os.walk(old):
            dirs[:] = sorted(d for d in dirs if not _is_link(Path(dirpath) / d))
            for name in sorted(names):
                p = Path(dirpath) / name
                if _is_link(p) or not p.is_file():
                    continue
                rel = p.relative_to(root).as_posix()
                seg = rel.split("/")[1:]
                dated = len(seg) > 1 and bool(_DAY.match(seg[0]))
                r = self.db.one("SELECT id, src FROM auto_tidy WHERE root = ? AND dst = ? AND state = 'moved' ORDER BY id DESC LIMIT 1",
                                (str(root), rel))
                orig = r["src"] if r else "/".join(seg[1:] if dated else seg)
                day = seg[0] if dated else datetime.now().strftime("%Y-%m-%d")
                try:
                    new = _free(root, f"{QUARANTINE_DIR}/{day}/{orig}", taken)
                    self._rename(root, rel, new)
                except (TidyError, fileorg.OrgError):
                    continue
                if r:
                    self.db.execute("UPDATE auto_tidy SET dst = ? WHERE id = ?", (new, r["id"]))
                n += 1
        for dirpath, _dirs, _names in os.walk(old, topdown=False):   # 빈 폴더만 (안에 무엇이 남았으면 그대로)
            try:
                if not _is_link(Path(dirpath)):
                    os.rmdir(dirpath)
            except OSError:
                pass
        if n:
            self.db.execute("DELETE FROM folder_files WHERE path LIKE ?", (QUARANTINE_DIR + "/%",))
            self.db.log(f"옛 휴지통 폴더 파일 {n}개를 격리 폴더로 합침")
        return n

    def _trim(self):
        cut = datetime.fromtimestamp(time.time() - AUTO_KEEP_DAYS * 86400).strftime("%Y-%m-%d")
        self.db.execute("DELETE FROM auto_tidy WHERE at < ? AND state IN ('moved', 'undone', 'purged')", (cut,))

    def recent(self, days=7, limit=300):
        try:
            root = str(_root(self.org))
        except fileorg.OrgError:
            return []
        cut = datetime.fromtimestamp(time.time() - days * 86400).strftime("%Y-%m-%d")
        rows = self.db.query("SELECT * FROM auto_tidy WHERE root = ? AND at >= ? AND state IN ('moved', 'undone') "
                             "ORDER BY id DESC LIMIT ?", (root, cut, limit))
        return [dict(r) for r in rows]

    def _row(self, rid):
        r = self.db.one("SELECT * FROM auto_tidy WHERE id = ?", (int(rid),))
        if not r or r["state"] != "moved":
            raise TidyError("이 파일은 이미 되돌렸거나 기록이 없습니다")
        r = dict(r)
        # 정리했던 업무 폴더 기준으로 (업무 폴더를 바꾼 뒤 새 폴더의 같은 경로 파일을 건드리지 않게)
        if r["root"] != str(_root(self.org)):
            raise TidyError("업무 폴더가 바뀌어 이 기록은 되돌릴 수 없습니다")
        return r, Path(r["root"])

    def _rename(self, root, a, b):
        src, dst = root / a, root / b
        if not src.exists():
            raise TidyError("파일이 지금 그 자리에 없습니다 (다른 곳으로 옮기셨나요?)")
        if dst.exists():
            raise TidyError("옮길 자리에 같은 이름 파일이 있습니다")
        real = root.resolve()
        if src.is_symlink() or not fileorg._inside(real, src) or not fileorg._inside(real, dst):
            raise TidyError("업무 폴더 밖으로 이어진 바로가기라 옮기지 않습니다")
        dst.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.rename(src, dst)
        except PermissionError:
            raise TidyError("파일이 열려 있습니다. 닫은 뒤 다시 누르세요")
        except OSError as e:
            raise TidyError(f"옮기지 못했습니다 ({e.strerror or type(e).__name__})")
        self.org._moved(root, [(a, b)])
        _summary_cache.clear()

    def _manual(self):
        if not self._hold():
            raise TidyError("파일 정리·색인·문서 만들기가 진행 중입니다. 끝난 뒤 다시 누르세요")

    def undo(self, rid):
        with self.lock:
            self._manual()
            try:
                return self._undo(rid)
            finally:
                self._release()

    def _undo(self, rid):
        r, root = self._row(rid)
        self._rename(root, r["dst"], r["src"])
        self.db.execute("UPDATE auto_tidy SET state = 'undone', dst = ? WHERE id = ?", (r["src"], r["id"]))
        if r["dst"].split("/")[0] == QUARANTINE_DIR:      # 격리 폴더에서 꺼냈으면 남은 빈 날짜 폴더 정리
            _prune(root, (root / r["dst"]).parent)
        try:   # 되돌린 파일은 다시 자동으로 옮기지 않게 '그대로' 기록 (지금 크기·시각으로)
            st = (root / r["src"]).stat()
            size, mtime = st.st_size, st.st_mtime
        except OSError:
            size, mtime = r["size"], r["mtime"]
        self._record(root, r["src"], r["src"], size, mtime, "되돌림", "kept", datetime.now().strftime("%Y-%m-%d %H:%M"))
        return {"ok": True, "path": r["src"]}

    def move(self, rid, dst_dir):
        with self.lock:
            self._manual()
            try:
                return self._move_one(rid, dst_dir)
            finally:
                self._release()

    def _move_one(self, rid, dst_dir):
        r, root = self._row(rid)
        dec = Decider(self.db, self.config, self.org, root, files=[])
        if not _allowed_dst(dec, r["dst"], dst_dir):
            raise TidyError("고를 수 있는 폴더가 아닙니다. 폴더 목록에 있는 곳만 고르세요")
        new = _free(root, f"{dst_dir}/{_name(r['dst'])}", set())
        self._rename(root, r["dst"], new)
        self.db.execute("UPDATE auto_tidy SET dst = ?, how = '직접' WHERE id = ?", (new, r["id"]))
        return {"ok": True, "path": new}

    def loop(self):
        while not self.stop_event.wait(AUTO_SCAN):
            try:
                self.scan()
            except Exception as e:
                self.db.log(f"새 파일 자동 정리 오류: {type(e).__name__}", "warn")

    def start(self):
        try:
            self.sync()          # 켤 때 바로 기준 목록 (첫 1분 사이 저장한 파일도 새 파일로)
            tidycool.log_place(self.db, self.config, self.download_dir)
        except Exception as e:
            self.db.log(f"새 파일 자동 정리 준비 오류: {type(e).__name__}", "warn")
        self.thread = threading.Thread(target=self.loop, name="auto-tidy", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
