"""교육과정 자료 PC 자동 백업 (교육과정 C1, 2026-12-08).

교육과정 편성 자료는 브라우저 저장소(127.0.0.1 주소)에만 있어서, 브라우저 자료가 지워지거나 다른 브라우저에서 열면
'빈 교육과정'이 됩니다. 데스크(파이썬)는 브라우저 저장소를 읽을 수 없으므로, 교육과정 창(web/curriculum/desk-backup.js)이
저장할 때 앱의 [파일로 백업하기]와 같은 모양(.json.gz)을 보내 오고, 여기서 이 PC 의 data 폴더에 남깁니다.

- 작업 자료: data/curriculum-backups/교육과정-YYYYMMDD.json.gz — 하루에 한 파일(그날 마지막 것으로 바꿈), 최근 7일.
  내용이 앞 파일과 같으면 다시 쓰지 않음.
- 원본 엑셀 등(브라우저 IndexedDB 'curriculum-original-workbooks' 의 항목): data/curriculum-backups/originals/
  — 이름(열쇠)마다 한 번만(바뀌지 않는 원본이라 새 열쇠만 받음). 학생 자료가 들어 있을 수 있으므로 이 PC 에만.
- 자료는 늘 이 PC 에만 남고 밖으로 보내지 않습니다(드라이브 동기화·AI 와 관계없음).
"""

import gzip
import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

FOLDER = "curriculum-backups"
KEEP_DAYS = 7
MAX_BACKUP = 30 * 1024 * 1024       # 압축한 작업 자료 하나 (실제 660명·2차까지 약 0.2MB)
MAX_ORIGINAL = 30 * 1024 * 1024
NAME_RE = re.compile(r"^교육과정-(\d{8})\.json\.gz$")
# 브라우저 원본 보관소 열쇠: 파일 id(uuid) 또는 'layout:'·'origin:' 같은 앞말 + uuid
KEY_RE = re.compile(r"^(?:[a-z]+:)?[0-9A-Za-z-]{8,64}$")
now = datetime.now   # 시험에서 바꿔 끼움


class CurBackupError(Exception):
    pass


def folder(data_dir):
    return Path(data_dir) / FOLDER


def _gunzip_json(raw):
    try:
        data = json.loads(gzip.decompress(raw).decode("utf-8"))
    except (OSError, EOFError, UnicodeDecodeError, json.JSONDecodeError):
        raise CurBackupError("교육과정 백업 파일이 아닙니다(압축 JSON 이 아님)")
    if not isinstance(data, dict) or data.get("type") != "curriculum-workspace-backup" or not isinstance(data.get("workspace"), dict):
        raise CurBackupError("교육과정 작업 자료 백업이 아닙니다")
    return data


def _students(data):
    ws = data.get("workspace") or {}
    rounds = ws.get("rounds") if isinstance(ws.get("rounds"), dict) else {}
    cur = rounds.get(str(ws.get("currentRound"))) if rounds else None
    students = ws.get("students") if isinstance(ws.get("students"), list) else (cur or {}).get("students")
    return len(students) if isinstance(students, list) else 0


def _has_work(data):
    ws = data["workspace"]
    if ws.get("curriculumImportedLayout") or _students(data):
        return True
    cohorts = ws.get("curriculumCohorts")
    if isinstance(cohorts, dict) and any(isinstance(c, dict) and (c.get("fileName") or c.get("importedLayout")) for c in cohorts.values()):
        return True
    rounds = ws.get("rounds")
    return isinstance(rounds, dict) and any(isinstance(r, dict) and r.get("students") for r in rounds.values())


def _content_hash(raw):
    """압축을 푼 내용에서 만든 시각(createdAt)을 뺀 지문 — 같은 자료를 다시 보내면 다시 쓰지 않으려고."""
    data = json.loads(gzip.decompress(raw).decode("utf-8"))
    data.pop("createdAt", None)
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def _files(data_dir):
    d = folder(data_dir)
    if not d.is_dir():
        return []
    return sorted((p for p in d.iterdir() if p.is_file() and NAME_RE.match(p.name)), key=lambda p: p.name, reverse=True)


def save(data_dir, raw):
    """작업 자료 백업 하나를 받아 오늘 파일로 남김. {'saved': bool, 'name', 'students'}"""
    if not isinstance(raw, (bytes, bytearray)) or not raw:
        raise CurBackupError("보낸 백업이 비었습니다")
    if len(raw) > MAX_BACKUP:
        raise CurBackupError("백업이 너무 큽니다")
    data = _gunzip_json(bytes(raw))
    if not _has_work(data):
        # 빈 자료로 어제까지의 백업을 밀어내지 않음 (다른 브라우저에서 빈 화면을 열었을 때 등)
        return {"saved": False, "reason": "empty", "name": "", "students": 0}
    d = folder(data_dir)
    d.mkdir(parents=True, exist_ok=True)
    name = f"교육과정-{now():%Y%m%d}.json.gz"
    files = _files(data_dir)
    digest = _content_hash(bytes(raw))
    if files:
        try:
            if _content_hash(files[0].read_bytes()) == digest:
                return {"saved": False, "reason": "same", "name": files[0].name, "students": _students(data)}
        except (OSError, EOFError, ValueError):
            pass
    out = d / name
    tmp = out.with_name(out.name + ".tmp")
    tmp.write_bytes(bytes(raw))
    tmp.replace(out)
    for old in _files(data_dir)[KEEP_DAYS:]:
        try:
            old.unlink()
        except OSError:
            pass
    return {"saved": True, "name": name, "students": _students(data)}


def listing(data_dir):
    """최근 것부터 [{name, at, bytes, students}]. 학생 이름은 돌려주지 않음."""
    rows = []
    for p in _files(data_dir):
        try:
            st = p.stat()
            data = _gunzip_json(p.read_bytes())
        except (OSError, CurBackupError):
            continue
        rows.append({"name": p.name, "at": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
                     "bytes": st.st_size, "students": _students(data),
                     "created": str(data.get("createdAt") or "")})
    return rows


def read(data_dir, name):
    if not isinstance(name, str) or not NAME_RE.match(name):
        raise CurBackupError("백업 이름이 잘못되었습니다")
    p = folder(data_dir) / name
    if not p.is_file():
        raise CurBackupError("그 백업이 없습니다")
    return p.read_bytes()


def _original_path(data_dir, key):
    if not isinstance(key, str) or not KEY_RE.match(key):
        raise CurBackupError("원본 열쇠가 잘못되었습니다")
    return folder(data_dir) / "originals" / (key.replace(":", "_") + ".bin")


def original_keys(data_dir):
    d = folder(data_dir) / "originals"
    if not d.is_dir():
        return []
    keys = []
    for p in sorted(d.glob("*.bin")):
        stem = p.name[:-4]
        key = stem.replace("_", ":", 1) if "_" in stem else stem
        if KEY_RE.match(key):
            keys.append(key)
    return keys


def save_original(data_dir, key, raw, kind):
    """원본 하나(엑셀 바이트 또는 JSON 글자). 이미 있으면 그대로 둠(원본은 바뀌지 않음)."""
    path = _original_path(data_dir, key)
    if kind not in ("bytes", "json"):
        raise CurBackupError("원본 종류가 잘못되었습니다")
    if not isinstance(raw, (bytes, bytearray)) or not raw or len(raw) > MAX_ORIGINAL:
        raise CurBackupError("원본이 비었거나 너무 큽니다")
    if path.exists():
        return {"saved": False}
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes((b"J" if kind == "json" else b"B") + bytes(raw))
    tmp.replace(path)
    return {"saved": True}


def read_original(data_dir, key):
    """(kind, 바이트)"""
    path = _original_path(data_dir, key)
    if not path.is_file():
        raise CurBackupError("그 원본이 없습니다")
    raw = path.read_bytes()
    return ("json" if raw[:1] == b"J" else "bytes"), raw[1:]


def size(data_dir):
    d = folder(data_dir)
    try:
        return sum(p.stat().st_size for p in d.rglob("*") if p.is_file()) if d.is_dir() else 0
    except OSError:
        return 0
