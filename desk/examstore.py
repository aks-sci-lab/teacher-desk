"""평가 채점 앱 자료를 이 PC 에 두는 곳 (평가 앱 옮기기 M3-1, 2026-12-09).

채점 앱은 브라우저 IndexedDB(키-값 저장)에 자료를 둡니다: 이름 셋(essay-grader·-ws·-exam) × 칸 둘('k' 글 자료, 'img' 그림).
M3-2 에서 앱의 저장 한 곳(tx)이 이 모양 그대로 두 번째 문(examgate)의 /store/* 로 보내도록 바꿉니다.

- 글 자료(JSON) → desk.db 표 exam_kv. 그림·파일(Blob) → data/exam-img/ 안 파일(이름은 무작위, 표에는 파일 이름만).
- 한 거래 = 한 요청: 넣기·지우기 여러 개를 SQLite 거래 하나로. 중간에 실패하면 새로 쓴 그림 파일도 지워 반만 남지 않음.
- 그림은 한 번 쓰면 바뀌지 않으므로 늘어난 것만 백업하는 대신, 덮어쓰거나 지운 그림을 7일 동안 .trash/날짜/ 에 두고 비움.
- DB 를 옛 것으로 되살린 뒤(hold): 되살린 DB 는 그 뒤에 넣은 그림을 몰라, 정리가 돌면 그 그림이 휴지통을 거쳐 지워졌음.
  → 되살린 날부터 HOLD_DAYS 동안 정리를 멈추고, DB 가 가리키는 그림이 휴지통에 있으면 제자리로 돌려놓음(bring_back).
- 학년도 칸(year): 평가 목록(WS)에서 그 평가의 학년도를 알 수 있을 때 채움(지난 학년도 정리용, 정리는 M3-2 뒤).
학생 이름·답안 그림이 들어 있으므로 이 PC data 폴더 밖으로 보내지 않습니다(AGENTS '개인정보').
"""

import base64
import json
import os
import re
import secrets
import shutil
import sqlite3
from datetime import date, datetime, timedelta

DBS = ("essay-grader", "essay-grader-ws", "essay-grader-exam")
STORES = ("k", "img")
KEY_MAX = 300
VALUE_MAX = 32 * 1024 * 1024      # 글 자료 하나(평가 하나 JSON) 최대
TRASH_DAYS = 7
HOLD_DAYS = 30                    # DB 를 되살린 뒤 그림 정리를 멈추는 날 수 (그 사이 새 자료로 되돌리면 그림이 그대로)
HOLD_FILE = ".hold"               # exam-img 안, 정리를 다시 시작할 날짜 한 줄 (DB 밖에 둠 — DB 가 바뀌어도 남게)
IMG_DIR = "exam-img"
_KEY_ID = re.compile(r"^(?:S|X|R|F):([A-Za-z0-9_-]{1,80})$")


class StoreError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _now():
    return datetime.now().isoformat(timespec="seconds")


def img_dir(data_dir):
    return data_dir / IMG_DIR


def _check(dbn, store, key=None):
    if dbn not in DBS:
        raise StoreError("모르는 저장 이름이에요.")
    if store not in STORES:
        raise StoreError("모르는 저장 칸이에요.")
    if key is not None and (not isinstance(key, str) or not key or len(key) > KEY_MAX):
        raise StoreError("저장 열쇠가 잘못되었어요.")


def _years(db):
    """평가 목록(WS)에서 평가 id → 학년도. 모르면 빈 사전."""
    row = db.one("SELECT value FROM exam_kv WHERE dbn = 'essay-grader' AND store = 'k' AND key = 'WS' AND kind = 'json'")
    try:
        lst = json.loads(row["value"]).get("list") or [] if row else []
    except (ValueError, AttributeError):
        return {}
    return {str(w.get("id")): w.get("year") for w in lst if isinstance(w, dict) and isinstance(w.get("year"), int)}


def _year_of(key, years):
    m = _KEY_ID.match(key)
    return years.get(m.group(1)) if m else None


def apply(db, data_dir, dbn, store, ops):
    """ops = [{op:'put', key, value} | {op:'put', key, blob: base64, type} | {op:'delete', key} | {op:'clear'}] 를 한 거래로.
    → {"ok": True, "n": 바뀐 수}"""
    _check(dbn, store)
    if not isinstance(ops, list) or not ops or len(ops) > 5000:
        raise StoreError("저장할 것이 없거나 너무 많아요.")
    folder = img_dir(data_dir)
    new_files, old_files = [], []
    rows = []   # (op, key, kind, value, mime, size)
    try:
        for o in ops:
            if not isinstance(o, dict) or o.get("op") not in ("put", "delete", "clear"):
                raise StoreError("저장 요청 모양이 잘못되었어요.")
            if o["op"] == "clear":
                rows.append(("clear", None, None, None, "", 0))
                continue
            key = o.get("key")
            _check(dbn, store, key)
            if o["op"] == "delete":
                rows.append(("delete", key, None, None, "", 0))
            elif "blob" in o:
                try:
                    raw = base64.b64decode(o["blob"] or "", validate=True)
                except (ValueError, TypeError) as e:
                    raise StoreError("그림 자료를 읽지 못했어요.") from e
                folder.mkdir(parents=True, exist_ok=True)
                name = secrets.token_hex(16) + ".bin"
                tmp = folder / (name + ".tmp")
                tmp.write_bytes(raw)
                os.replace(tmp, folder / name)
                new_files.append(folder / name)
                rows.append(("put", key, "blob", name, str(o.get("type") or "")[:80], len(raw)))
            else:
                text = json.dumps(o.get("value"), ensure_ascii=False)
                if len(text) > VALUE_MAX:
                    raise StoreError("저장할 자료 하나가 너무 커요.", 413)
                rows.append(("put", key, "json", text, "", len(text.encode("utf-8"))))
        now = _now()
        with db.lock, db.conn:
            years = _years(db) if store == "k" or dbn == "essay-grader-ws" else {}
            if (dbn, store) == ("essay-grader", "k"):
                rows = _keep_roster(db.conn, rows)
            for op, key, kind, value, mime, size in rows:
                if op == "clear":
                    old_files += [r[0] for r in db.conn.execute(
                        "SELECT value FROM exam_kv WHERE dbn = ? AND store = ? AND kind = 'blob'", (dbn, store))]
                    db.conn.execute("DELETE FROM exam_kv WHERE dbn = ? AND store = ?", (dbn, store))
                    continue
                old = db.conn.execute("SELECT kind, value FROM exam_kv WHERE dbn = ? AND store = ? AND key = ?", (dbn, store, key)).fetchone()
                if old and old[0] == "blob":
                    old_files.append(old[1])
                if op == "delete":
                    db.conn.execute("DELETE FROM exam_kv WHERE dbn = ? AND store = ? AND key = ?", (dbn, store, key))
                else:
                    db.conn.execute(
                        "INSERT INTO exam_kv (dbn, store, key, kind, value, mime, size, year, updated_at) VALUES (?,?,?,?,?,?,?,?,?) "
                        "ON CONFLICT(dbn, store, key) DO UPDATE SET kind = excluded.kind, value = excluded.value, mime = excluded.mime, "
                        "size = excluded.size, year = excluded.year, updated_at = excluded.updated_at",
                        (dbn, store, key, kind, value, mime, size, _year_of(key, years), now))
    except (StoreError, sqlite3.Error, OSError):
        for f in new_files:   # 반만 저장되지 않게: 이번에 쓴 그림 파일도 지움
            try:
                f.unlink()
            except OSError:
                pass
        raise
    live = {p.name for p in new_files}
    for name in old_files:
        if name not in live:
            _to_trash(folder, name)
    return {"ok": True, "n": len(rows)}


def _keep_roster(conn, rows):
    """학생 명렬(ROSTER)이 바뀌거나 지워지면 앞 명렬을 지난 명렬로 둠(rosteryears) — 어느 화면에서 저장하든 지난 평가의 이름이 남게."""
    if not any(r[1] == "ROSTER" or r[0] == "clear" for r in rows):
        return rows
    from . import rosteryears
    old = conn.execute(f"SELECT value, updated_at FROM exam_kv WHERE {rosteryears.WHERE}").fetchone()
    last = next(r for r in reversed(rows) if r[1] == "ROSTER" or r[0] == "clear")
    if last[0] == "put" and last[2] != "json":
        return rows
    text = json.dumps(rosteryears.keep(conn, old, json.loads(last[3]) if last[0] == "put" else []), ensure_ascii=False)
    return rows if last[0] != "put" else [("put", "ROSTER", "json", text, "", len(text.encode("utf-8"))) if r is last else r for r in rows]


def _to_trash(folder, name):
    if not name or "/" in name or "\\" in name:
        return
    src = folder / name
    if not src.is_file():
        return
    day = folder / ".trash" / date.today().isoformat()
    try:
        day.mkdir(parents=True, exist_ok=True)
        os.replace(src, day / name)
    except OSError:
        pass


def get(db, data_dir, dbn, store, key):
    """→ None | ("json", 값) | ("blob", 바이트, mime)"""
    _check(dbn, store, key)
    r = db.one("SELECT kind, value, mime FROM exam_kv WHERE dbn = ? AND store = ? AND key = ?", (dbn, store, key))
    if not r:
        return None
    if r["kind"] == "json":
        return ("json", json.loads(r["value"]))
    try:
        return ("blob", (img_dir(data_dir) / r["value"]).read_bytes(), r["mime"])
    except OSError:
        return None


def get_all(db, dbn, store):
    """IndexedDB getAll 처럼 열쇠 차례로 모든 값. 그림·파일은 {"$blob": 열쇠, type, size} 표시로(필요하면 따로 받음)."""
    _check(dbn, store)
    out = []
    for r in db.query("SELECT key, kind, value, mime, size FROM exam_kv WHERE dbn = ? AND store = ? ORDER BY key", (dbn, store)):
        out.append(json.loads(r["value"]) if r["kind"] == "json" else {"$blob": r["key"], "type": r["mime"], "size": r["size"]})
    return out


def keys(db, dbn, store):
    _check(dbn, store)
    return [r["key"] for r in db.query("SELECT key FROM exam_kv WHERE dbn = ? AND store = ? ORDER BY key", (dbn, store))]


def hold(data_dir, today=None):
    """DB 를 통째로 바꾼 직후(백업에서 되살리기·드라이브에서 받기)에 부름: HOLD_DAYS 동안 sweep 이 아무것도 치우지 않음."""
    folder = img_dir(data_dir)
    if not folder.is_dir():
        return
    try:
        (folder / HOLD_FILE).write_text(((today or date.today()) + timedelta(days=HOLD_DAYS)).isoformat(), encoding="utf-8")
    except OSError:
        pass


def on_hold(data_dir, today=None):
    try:
        until = date.fromisoformat((img_dir(data_dir) / HOLD_FILE).read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        return False
    return until >= (today or date.today())


def bring_back(db, data_dir):
    """표(DB)가 가리키는데 폴더에 없는 그림을 휴지통(.trash, 새 날짜부터)에서 찾아 제자리로. 돌려놓은 개수."""
    folder = img_dir(data_dir)
    trash = folder / ".trash"
    if not trash.is_dir():
        return 0
    try:
        missing = {r["value"] for r in db.query("SELECT value FROM exam_kv WHERE kind = 'blob'")}
    except sqlite3.Error:
        return 0
    missing = {n for n in missing if n and "/" not in n and "\\" not in n and not (folder / n).exists()}
    back = 0
    for day in sorted((d for d in trash.iterdir() if d.is_dir()), key=lambda d: d.name, reverse=True):
        for name in sorted(missing):
            try:
                os.replace(day / name, folder / name)
            except OSError:
                continue
            missing.discard(name)
            back += 1
    return back


def sweep(db, data_dir, today=None):
    """켤 때 한 번: 7일 지난 .trash 비우기, 표에 없는 그림 파일은 .trash 로(거래 뒤 꺼져 남은 것).
    그 전에 표가 가리키는 그림이 휴지통에 있으면 돌려놓고(back), DB 를 되살린 뒤 HOLD_DAYS 동안은 치우지 않음(hold)."""
    folder = img_dir(data_dir)
    if not folder.is_dir():
        return {"purged": 0, "orphans": 0}
    today = today or date.today()
    back = bring_back(db, data_dir)
    if on_hold(data_dir, today):
        return {"purged": 0, "orphans": 0, "back": back, "hold": True}
    purged = 0
    trash = folder / ".trash"
    if trash.is_dir():
        for d in trash.iterdir():
            try:
                day = date.fromisoformat(d.name)
            except ValueError:
                continue
            if (today - day) >= timedelta(days=TRASH_DAYS):
                shutil.rmtree(d, ignore_errors=True)
                purged += 1
    known = {r["value"] for r in db.query("SELECT value FROM exam_kv WHERE kind = 'blob'")}
    orphans = 0
    for f in folder.iterdir():
        if f.is_file() and f.suffix == ".bin" and f.name not in known:
            _to_trash(folder, f.name)
            orphans += 1
        elif f.is_file() and f.name.endswith(".tmp"):
            f.unlink(missing_ok=True)
    return {"purged": purged, "orphans": orphans, "back": back}


def counts(db):
    """내 자료 화면용: 평가 수·그림 수(이름·내용 없이)."""
    try:
        r = db.one("SELECT SUM(kind = 'json') AS docs, SUM(kind = 'blob') AS blobs FROM exam_kv")
    except sqlite3.Error:
        return {"docs": 0, "blobs": 0}
    return {"docs": r["docs"] or 0, "blobs": r["blobs"] or 0}
