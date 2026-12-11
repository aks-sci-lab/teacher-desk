"""수집 폴더 살펴보기(진단): 폴더 구조·파일 형식만 보고 내용은 읽지 않음. collect.py 가 길어지지 않게 나눔."""

import os
import sqlite3
from datetime import datetime
from pathlib import Path

from .docs import SUPPORTED


def diagnose(folder, limit=200):
    """폴더 구조만 살펴봅니다 (메시지 내용은 읽지 않음). 쿨메신저 전용 읽기 코드를 만들 때 씁니다."""
    from .collect import CLOUD_ATTRS, CLOUD_REASON
    folder = Path(folder)
    if not folder.is_dir():
        return {"error": f"폴더를 찾을 수 없습니다: {folder}"}
    by_ext, files, dbs = {}, [], []
    supported = cloud = local_supported = 0
    for root, dirs, names in os.walk(folder):
        for name in names:
            p = Path(root) / name
            try:
                st = p.stat()
            except OSError:
                continue
            is_cloud = bool(getattr(st, "st_file_attributes", 0) & CLOUD_ATTRS)
            cloud += is_cloud
            supported += p.suffix.lower() in SUPPORTED
            local_supported += p.suffix.lower() in SUPPORTED and not is_cloud
            ext = p.suffix.lower() or "(없음)"
            e = by_ext.setdefault(ext, {"count": 0, "bytes": 0})
            e["count"] += 1
            e["bytes"] += st.st_size
            if len(files) < limit:
                files.append({"path": str(p.relative_to(folder)), "bytes": st.st_size,
                              "modified": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
                              "kind": "클라우드에만 있음" if is_cloud else sniff(p)})
            if not is_cloud and sniff(p) == "sqlite" and len(dbs) < 10:
                dbs.append(sqlite_shape(p, folder))
    files.sort(key=lambda f: f["modified"], reverse=True)
    total = sum(e["count"] for e in by_ext.values())
    return {"folder": str(folder), "total": total, "supported": supported, "cloud_only": cloud,
            "local_supported": local_supported, "cloud_hint": CLOUD_REASON if cloud else None,
            "extensions": by_ext, "recent_files": files[:60], "databases": dbs,
            "note": "파일 이름·크기·형식과 데이터베이스의 표·열 이름만 담았습니다. 메시지 내용은 없습니다."}


def sniff(path):
    try:
        with open(path, "rb") as f:
            head = f.read(16)
    except OSError:
        return "읽기 실패"
    if head.startswith(b"SQLite format 3"):
        return "sqlite"
    if head.startswith(b"\xD0\xCF\x11\xE0"):
        return "복합문서(hwp/doc)"
    if head.startswith(b"PK"):
        return "zip(hwpx 등)"
    if head.startswith(b"%PDF"):
        return "pdf"
    if head.lstrip().startswith((b"<", b"\xef\xbb\xbf<")):
        return "xml/html"
    if head.startswith((b"{", b"[")):
        return "json"
    try:
        head.decode("utf-8")
        return "글자(utf-8)"
    except UnicodeDecodeError:
        return "알 수 없음"


def sqlite_shape(path, folder):
    """표 이름·열 이름·행 개수만 (읽기 전용으로 열기)."""
    out = {"path": str(path.relative_to(folder)), "tables": []}
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=1)
        try:
            for (name,) in conn.execute("SELECT name FROM sqlite_master WHERE type='table'"):
                quoted = '"' + name.replace('"', '""') + '"'
                cols = [r[1] for r in conn.execute(f"PRAGMA table_info({quoted})")]
                count = conn.execute(f"SELECT COUNT(*) FROM {quoted}").fetchone()[0]
                out["tables"].append({"name": name, "columns": cols, "rows": count})
        finally:
            conn.close()
    except sqlite3.Error as e:
        out["error"] = f"열 수 없음 ({e}) — 암호화되었거나 쿨메신저가 사용 중일 수 있습니다"
    return out
