"""정리 도우미: 격리 폴더(삭제·중복)와 같은 파일 찾기 (F2 준비로 tidy.py 에서 나눔)."""

import os
from pathlib import Path

from .tidybase import (
    INBOX_DIR, MAX_LIST, QUARANTINE_DIR, QUAR_LIST_MAX, TidyError, _DAY, _name, _split, has_mark, listing,
)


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
