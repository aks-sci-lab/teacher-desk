"""📂 업무 폴더 창에서 이름만 보이는 파일 (2026-12-25 점검 54): 앱이 내용을 읽지 않는 종류(.xls·.csv·그림·.zip·.pptx·.doc …).

색인·찾기(Ctrl+K)·AI·파일 추천에는 넣지 않고, 폴더 창을 볼 때만 디스크에서 이름을 훑는다(파일은 열지 않음).
누르면 원래 프로그램으로 여는데, 여는 것은 OPEN_EXTS 에 적은 종류뿐이다. 그 밖(exe·bat·스크립트·바로 가기·모르는 종류)은
윈도우 탐색기에서 자리만 보여 준다. '안 되는 것'이 아니라 '되는 것'을 적어, 처음 보는 실행 파일도 열리지 않게.
"""

import os
import threading
import time
from pathlib import Path

from . import examlock, fileorg, filetags, folderdoc

OPEN_EXTS = frozenset((
    ".xls", ".xlsm", ".csv", ".tsv", ".cell", ".nxl", ".ods", ".doc", ".rtf", ".hwt", ".hwtx", ".hml", ".ppt", ".pptx", ".pps", ".ppsx",
    ".show", ".odp", ".md", ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".heic", ".tif", ".tiff", ".zip", ".7z", ".rar", ".alz",
    ".egg", ".tar", ".gz", ".mp4", ".mov", ".avi", ".mkv", ".wmv", ".mp3", ".wav", ".m4a"))
SKIP_NAMES = frozenset(("desktop.ini", "thumbs.db"))
MAX_OTHERS = 20000   # 폴더가 아주 클 때 멈추는 곳
KEEP_SECONDS = 15    # 폴더를 옮겨 다닐 때마다 다시 훑지 않게

_lock = threading.Lock()
_kept = {}           # {"key": (폴더, 잠금 폴더), "at": 시각, "rows": [...]}


def _is_other(name):
    return not (name.startswith(folderdoc.SKIP_PREFIX) or name.lower() in SKIP_NAMES
                or Path(name).suffix.lower() in folderdoc.SUPPORTED)


def _walk(folder, locked):
    base, rows = str(folder), []
    for cur, dirs, names in os.walk(base):   # 바로 가기 폴더(링크)는 따라가지 않음
        rel = os.path.relpath(cur, base).replace("\\", "/")
        pre = "" if rel == "." else rel + "/"
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in fileorg.EXCLUDED_DIRS
                         and not examlock.is_locked_rel(f"{pre}{d}/x", locked))
        for n in names:
            if not _is_other(n):
                continue
            try:
                st = os.stat(os.path.join(cur, n))
            except OSError:
                continue
            rows.append({"path": pre + n, "mtime": st.st_mtime, "size": st.st_size})
            if len(rows) >= MAX_OTHERS:
                return rows
    return rows


def _rows(db, folder):
    key = (str(folder), examlock.lock_dir(db))
    with _lock:
        if _kept.get("key") != key or time.monotonic() - _kept["at"] > KEEP_SECONDS:
            rows = _walk(folder, key[1])
            _kept.update(key=key, at=time.monotonic(), rows=rows)
        return _kept["rows"]


def forget():
    """다음에 볼 때 다시 훑음."""
    with _lock:
        _kept.clear()


def listing(db, folder, sub="", q=""):
    """폴더 sub 아래(그 안 폴더까지)에서 이름만 보이는 파일. q 는 이름으로만 찾음."""
    if not folder or not Path(folder).is_dir():
        return []
    sub, nq = (sub or "").strip("/"), folderdoc.norm(q)
    out = []
    for r in _rows(db, folder):
        if (sub and not r["path"].startswith(sub + "/")) or (nq and nq not in folderdoc.norm(r["path"])):
            continue
        p = Path(r["path"])
        ext = p.suffix.lower()
        out.append({**r, "name": p.name, "dir": p.parent.as_posix() if str(p.parent) != "." else "", "ext": ext,
                    "other": True, "openable": ext in OPEN_EXTS})
    return out


def merge(result, others, sort="mtime", desc=True, limit=300):
    """filetags.files() 결과에 섞어 같은 차례로. 앞에서 limit 개까지."""
    if others:
        rows = filetags._sort_rows([*result["files"], *others], sort if sort in filetags.SORTS else "mtime", desc)
        result["files"] = rows[:max(limit, len(result["files"]))]
        result["total"] += len(others)
    return result


def file_path(db, folder, rel, opening=True):
    """누른 파일의 실제 자리. 업무 폴더 안·잠금 폴더 밖·이름만 보이는 종류만. opening 이면 OPEN_EXTS 에 있는 종류만."""
    parts = str(rel).replace("\\", "/").split("/")
    if examlock.is_locked(db, rel):
        raise filetags.TagError(examlock.BLOCKED)
    if ":" in rel or any(x.startswith(".") or not x or x in fileorg.EXCLUDED_DIRS for x in parts) or not _is_other(parts[-1]):
        raise filetags.TagError("이 파일은 여기서 열 수 없습니다")
    base = filetags.dir_path(folder, "")
    p = base.joinpath(*parts).resolve()   # 링크가 가리키는 진짜 자리로 다시 봄
    if base not in p.parents or examlock.is_locked(db, p.relative_to(base).as_posix()):
        raise filetags.TagError("업무 폴더 밖의 파일은 열 수 없습니다")
    if not p.is_file():
        raise filetags.TagError("파일이 그 자리에 없습니다 (옮겼거나 지웠을 수 있음)")
    if opening and not {Path(parts[-1]).suffix.lower(), p.suffix.lower()} <= OPEN_EXTS:
        raise filetags.TagError("프로그램이거나 앱이 모르는 종류라 여기서는 열지 않습니다. [폴더에서 보기]를 쓰세요")
    return p
