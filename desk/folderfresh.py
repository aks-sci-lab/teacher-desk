"""업무 폴더에 새로 생기거나 바뀐 파일을 바로 색인에 — 추천·찾기에 최신 파일이 나오게.

선생님 2026-12-28 "최신 파일 검색이 이렇게 되": '자기실적 평가서 작성해줘' 추천에 올해(12/21 받은) 파일이 없었음.
색인은 [다시 읽기]를 눌러야만 새로 만들어져, 그 뒤에 받은 파일은 추천·찾기에 없었음.

- 뒤에서: folderauto 의 돌이가 EVERY 초마다 catch_up.
- 찾기 직전: before_search — 이름에 찾는 말이 든 새 파일만, 많이 든 것·최신 것부터 SEARCH_SECONDS 까지 읽음(나머지는 뒤에서 — 밀린 파일 때문에 추천이 기다리지 않게).
- 폴더 훑기는 이름·크기·고친 날만 보고, 달라진 파일만 엶. 내려받아야 하는 동기화 파일·오래된 문서·시험 잠금 폴더는 건드리지 않음.
- AI 요약은 하지 않음. 지운 파일을 색인에서 빼는 일은 [다시 읽기] 몫.
"""

import os
import threading
import time
from pathlib import Path

from . import applog, examlock, fileorg, folderdoc, indexone
from .cloudfs import is_stream, needs_download
from .config import folder_on

EVERY = 300              # 뒤에서 훑는 간격 (초)
SEARCH_SECONDS = 2.0     # 찾기 직전에 새 파일을 읽는 데 쓰는 시간
SEARCH_MAX_BYTES = 10 * 1024 * 1024   # 이보다 큰 파일은 뒤에서만 읽음 (찾기가 멈칫하지 않게)
PAUSE = 0.2              # 뒤에서 읽을 때 파일마다 쉬는 시간 (화면이 느려지지 않게)
SEARCH_GAP = 15          # 찾기가 이어질 때(글자마다) 훑은 목록을 다시 쓰는 시간 (초)

_step = threading.Lock()   # 뒤에서 읽기와 찾기 직전 읽기가 같은 파일을 함께 넣지 않게
_seen = {}                 # 폴더 → (찾기 직전에 훑은 때, 훑은 목록 | None: 너무 오래 걸려 그만둠)


def _walk(folder, locked):
    """(업무 폴더 기준 경로, 파일 정보) — 색인할 수 있는 종류만."""
    todo = [("", str(folder))]
    while todo:
        base, d = todo.pop()
        try:
            entries = list(os.scandir(d))
        except OSError:
            continue
        for e in entries:
            rel = base + e.name
            try:
                if e.is_dir():
                    if e.name not in fileorg.EXCLUDED_DIRS and not e.is_symlink():
                        todo.append((rel + "/", e.path))
                elif (not e.name.startswith(folderdoc.SKIP_PREFIX) and Path(e.name).suffix.lower() in folderdoc.SUPPORTED
                      and not examlock.is_locked_rel(rel, locked)):
                    yield rel, e.stat()
            except OSError:
                continue


def _readable(p):
    """지금 열리는지 (받는 중·한글이 잡고 있는 파일을 오류로 적어 두면 다시 안 읽으므로 다음에)."""
    try:
        with p.open("rb") as f:
            f.read(1)
        return True
    except OSError:
        return False


def catch_up(db, folder, words=(), seconds=None, max_bytes=None, stop=None, files=None):
    """새 파일·바뀐 파일을 색인에 (words 가 있으면 그 말이 이름에 든 것만). files: 방금 훑은 목록. → {"added": 넣은 수, "left": 시간이 모자라 남긴 수}. 한 번도 안 읽은 폴더면 아무것도 안 함."""
    out = {"added": 0, "left": 0}
    folderdoc.ensure_schema(db)
    folder = Path(folder)
    known = {r["path"]: (r["size"], r["mtime"]) for r in
             db.query("SELECT path, size, mtime FROM folder_files WHERE folder = ?", (folderdoc.index_key(folder),))}
    if not known or not folder.is_dir():
        return out
    until = time.monotonic() + seconds if seconds is not None else None
    year, stream = folderdoc.school_year(), is_stream(folder)
    present, todo = set(), []
    for rel, st in _walk(folder, examlock.lock_dir(db)) if files is None else files:
        present.add(rel)
        if known.get(rel) == (st.st_size, st.st_mtime) or folderdoc._old_place(rel, year) or needs_download(st, stream):
            continue
        if max_bytes is None or st.st_size <= max_bytes:
            todo.append((rel, st))
    keys = [k for k in map(folderdoc.norm, words) if k]

    def hits(x):
        name = folderdoc.norm(Path(x[0]).stem)
        return sum(k in name for k in keys)
    if words:
        todo = [x for x in todo if hits(x)]
    todo.sort(key=lambda x: (-hits(x), -x[1].st_mtime))
    for i, (rel, st) in enumerate(todo):
        if (stop and stop()) or (until is not None and time.monotonic() >= until):
            out["left"] = len(todo) - i
            break
        p = folder / rel
        if not _readable(p):
            continue
        if not _step.acquire(timeout=-1 if until is None else max(0, until - time.monotonic())):
            out["left"] = len(todo) - i   # 뒤에서 큰 파일을 읽는 중이면 기다리지 않음
            break
        try:
            moved = None if rel in known else folderdoc._moved_by_stat(db, st, rel, present)
            if moved and not (folder / moved).exists() and not db.one("SELECT 1 FROM folder_files WHERE path = ?", (rel,)):
                db.execute("UPDATE folder_files SET path = ? WHERE path = ?", (rel, moved))   # 옮긴 파일: 읽어 둔 글·요약·태그 그대로
                folderdoc._tags_follow(db, moved, rel)
                out["added"] += 1
            elif indexone.add(db, folder, p):
                out["added"] += 1
        finally:
            _step.release()
        if until is None:
            time.sleep(PAUSE)
    return out


def before_search(db, config, text="", words=()):
    """추천·찾기 바로 앞에 부름. 여기서 실패해도 찾기는 그대로 됨."""
    folder = config["folderdoc_folder"]
    words = [*folderdoc.query_terms(text), *words]
    if not folder or not words or not folder_on(config):
        return
    try:
        now = time.monotonic()
        at, files = _seen.get(folder, (None, None))
        if at is None or now - at >= (SEARCH_GAP if files is not None else EVERY):
            files = []
            for x in _walk(folder, examlock.lock_dir(db)):
                files.append(x)
                if time.monotonic() - now > SEARCH_SECONDS:
                    files = None   # 훑기가 느린 PC: 한동안 찾기 앞에서는 훑지 않고 뒤에서 읽는 것만 씀
                    break
            _seen[folder] = (time.monotonic(), files)
        if files:
            catch_up(db, folder, words, SEARCH_SECONDS, SEARCH_MAX_BYTES, files=files)
    except Exception as e:
        applog.exception("folderfresh", "새 파일 읽기", e)
