"""교육과정 자료 PC 자동 백업 (교육과정 C1, 2026-12-08).

교육과정 편성 자료는 브라우저 저장소(127.0.0.1 주소)에만 있어서, 브라우저 자료가 지워지거나 다른 브라우저에서 열면
'빈 교육과정'이 됩니다. 데스크(파이썬)는 브라우저 저장소를 읽을 수 없으므로, 교육과정 창(web/curriculum/desk-backup.js)이
저장할 때 앱의 [파일로 백업하기]와 같은 모양(.json.gz)을 보내 오고, 여기서 이 PC 의 data 폴더에 남깁니다.

- 작업 자료: data/curriculum-backups/교육과정-YYYYMMDD.json.gz — 하루에 한 파일(그날 마지막 것으로 바꿈), 최근 7일.
  내용이 앞 파일과 같으면 다시 쓰지 않음.
- 원본 엑셀 등(브라우저 IndexedDB 'curriculum-original-workbooks' 의 항목): data/curriculum-backups/originals/
  — 이름(열쇠)마다 한 번만(바뀌지 않는 원본이라 새 열쇠만 받음). 학생 자료가 들어 있을 수 있으므로 이 PC 에만.
- 자료는 늘 이 PC 에만 남고 밖으로 보내지 않습니다(드라이브 동기화·AI 와 관계없음).
- 교육과정 C2-5(2026-12-09, 선생님 "그냥 합치면 안돼?"): 이 PC 파일이 자료의 **원본**. 창은 저장할 때마다 몇 초 안에 보내고,
  열 때 PC 것이 더 새것이면 그걸로 맞춘다(웹 화면 안 칸·따로 창·데스크 창 어디서 열어도 같은 자료).
  current.json = {version(저장마다 +1), saved_at(그 창의 저장 시각), name}. 다른 곳에서 더 새로 저장했는데
  모르고 덮으려 하면(base < version) 거절(CurBackupConflict) → 창이 "새로 불러올까요?"를 묻는다.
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


class CurBackupConflict(CurBackupError):
    """다른 창이 더 새로 저장함. current = 지금 PC 의 current.json"""
    def __init__(self, current):
        super().__init__("다른 곳에서 더 새로 저장한 교육과정 자료가 있습니다")
        self.current = current


CURRENT = "current.json"


def current(data_dir):
    """{'version', 'saved_at', 'name'} — 아직 없으면(옛 C1 백업만 있음) 가장 새 백업을 version 0 으로."""
    p = folder(data_dir) / CURRENT
    cur = None
    try:
        cur = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(cur, dict) and isinstance(cur.get("version"), int) and NAME_RE.match(str(cur.get("name", ""))) \
                and (folder(data_dir) / cur["name"]).is_file():
            return {"version": cur["version"], "saved_at": int(cur.get("saved_at") or 0), "name": cur["name"]}
    except (OSError, ValueError, TypeError):
        pass
    files = _files(data_dir)
    if not files:
        # 전체 초기화로 지운 뒤: 판 번호는 이어 감(지우기 전 자료를 든 다른 창이 모르고 다시 올리지 못하게)
        if isinstance(cur, dict) and cur.get("wiped") is True and isinstance(cur.get("version"), int):
            return {"version": cur["version"], "saved_at": 0, "name": "", "wiped": True}
        return {}
    return {"version": 0, "saved_at": 0, "name": files[0].name}


def _write_current(data_dir, cur):
    p = folder(data_dir) / CURRENT
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(json.dumps(cur, ensure_ascii=False), encoding="utf-8")
    tmp.replace(p)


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
    """남길 작업이 있는가 — 창 쪽 app.js workspaceHasWork 와 같은 것을 봄(둘이 다르면 창은 보냈는데 여기서 버려짐)."""
    ws = data["workspace"]

    def values(m):
        return [v for v in m.values() if v] if isinstance(m, dict) else []

    def has_plan(c):
        return isinstance(c, dict) and bool(c.get("fileName") or c.get("importedLayout") or c.get("plan"))

    def has_results(r):    # 학생별 결과 또는 과목별 인원 표(course.tally)
        return isinstance(r, dict) and bool(r.get("students") or any(
            isinstance(c, dict) and c.get("tally") for c in r.get("courses") or []))
    return bool(ws.get("curriculumImportedLayout") or ws.get("curriculumPlan") or _students(data) or has_results(ws)
                or any(has_results(r) for r in values(ws.get("rounds")))
                or any(has_plan(c) for key in ("curriculumCohorts", "curriculumAnnualPlans") for c in values(ws.get(key)))
                or values(ws.get("curriculumVersions"))
                or any(isinstance(r, dict) and r.get("students")
                       for grades in values(ws.get("applicationRosters")) for r in values(grades)))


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


def _num(v):
    try:
        return max(0, int(v))
    except (TypeError, ValueError):
        return 0


def save(data_dir, raw, saved_at=None, base=None):
    """작업 자료 하나를 받아 오늘 파일로 남김. {'saved': bool, 'name', 'students', 'version', 'saved_at'}
    base: 보내는 창이 알고 있는 PC 판(version). 그보다 새 판이 있고 내용이 다르면 CurBackupConflict."""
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
    cur = current(data_dir)
    version = cur.get("version", 0)
    at = _num(saved_at)
    same = False
    if files:
        try:
            same = _content_hash(files[0].read_bytes()) == digest
        except (OSError, EOFError, ValueError):
            pass
    if same:
        if cur and at > cur.get("saved_at", 0):
            _write_current(data_dir, {"version": version, "saved_at": at, "name": files[0].name})
        return {"saved": False, "reason": "same", "name": files[0].name, "students": _students(data),
                "version": version, "saved_at": max(at, cur.get("saved_at", 0))}
    if base is not None and _num(base) < version:
        raise CurBackupConflict(cur)
    out = d / name
    tmp = out.with_name(out.name + ".tmp")
    tmp.write_bytes(bytes(raw))
    tmp.replace(out)
    for old in _files(data_dir)[KEEP_DAYS:]:
        try:
            old.unlink()
        except OSError:
            pass
    version += 1
    _write_current(data_dir, {"version": version, "saved_at": at, "name": name})
    return {"saved": True, "name": name, "students": _students(data), "version": version, "saved_at": at}


def wipe(data_dir):
    """교육과정 창의 [전체 초기화]: 이 폴더에 우리가 남긴 사본(날짜별 백업·원본 엑셀)만 지움. 지운 수를 돌려줌.
    다른 이름의 파일(선생님이 넣어 둔 것)은 그대로. 하나라도 못 지우면 '지움' 표시를 남기지 않고 오류."""
    version = current(data_dir).get("version", 0) + 1
    d = folder(data_dir)
    originals = d / "originals"
    targets = [p for p in d.iterdir() if p.is_file() and NAME_RE.match(p.name.removesuffix(".tmp"))] if d.is_dir() else []
    if originals.is_dir():
        targets += [p for p in originals.iterdir() if p.is_file() and p.name.removesuffix(".tmp").endswith(".bin")
                    and KEY_RE.match(p.name.removesuffix(".tmp")[:-4].replace("_", ":", 1))]
    left = 0
    for p in targets:
        try:
            p.unlink()
        except FileNotFoundError:
            pass
        except OSError:
            left += 1
    if left:
        raise CurBackupError(f"PC 에 저장된 교육과정 사본 {left}개를 지우지 못했습니다. 그 파일을 연 프로그램을 닫고 다시 해 주세요")
    d.mkdir(parents=True, exist_ok=True)
    _write_current(data_dir, {"version": version, "saved_at": 0, "name": "", "wiped": True})
    return {"removed": len(targets), "version": version}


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
