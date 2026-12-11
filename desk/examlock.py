"""🔒 시험 잠금 폴더 (선생님 2026-12-10 "시험문제 보안은 어떻게 하면 좋아?" → 1·2·4·5번 고름).

업무 폴더 안 '시험(잠금)' 폴더(창의 '폴더 이름' 한 칸으로 바꿈, DB meta `exam_lock_dir`)의 파일은
① 색인에 아예 넣지 않음 → 찾기(Ctrl+K)·파일 추천·업무 비서·AI 채팅·에이전트·텔레그램이 볼 수 없음 ('오래된 문서' 빼기와 같은 자리).
   파일 정리(자동 정리·AI 분류)도 그 폴더에 들어가지 않음 (파일 이름도 AI 로 안 감).
② 밖으로 안 나감: 색인 길(filetags.file_path)과 쪽지 첨부 길이 막아서 쪽지 첨부·텔레그램·외부 AI 로 못 보냄.
④ 앱의 '시험 잠금 폴더' 창에서 연 기록·막은 기록을 이 PC 의 data/examlock-log.jsonl 에만 남김 (밖으로 안 보냄).
⑤ 비밀번호(선택): 앱 안에서만 거는 잠금. 파일은 그대로 두므로 잊어도 파일은 안전하고(윈도우 탐색기로는 열림),
   비밀번호를 지우려면 이 PC 의 data/examlock.json 을 지우면 됨. 풀면 UNLOCK_MIN 분 동안 유지, 앱을 다시 켜면 다시 잠김.
비밀번호는 표준 라이브러리 PBKDF2(SHA-256) 로 소금 친 값만 저장 (원래 글자는 어디에도 남기지 않음).
"""

import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path

DEFAULT_DIR = "시험(잠금)"
UNLOCK_MIN = 30            # 비밀번호를 풀면 이만큼 유지
ITERATIONS = 200_000
LOG_KEEP = 500             # 기록은 최근 이만큼만
MAX_LIST = 500             # 창에 보이는 파일 수
MAX_TRIES = 5              # 잇달아 틀리면 잠시 막음
TRY_WAIT = 60              # 초

_lock = threading.Lock()
_state = {"until": 0.0, "fails": 0, "wait_until": 0.0}


BLOCKED = "🔒 시험 잠금 폴더의 파일이라 앱에서 열거나 밖으로 보낼 수 없어요 (시험 잠금 폴더 창에서 여세요)"


class LockError(Exception):
    pass


# ---------------- 잠금 자리 ----------------
# 자리 이름은 DB 의 meta(`exam_lock_dir`)에 둠 — db 를 가진 곳(색인·찾기·열기·첨부)이 모두 같은 값을 보게.
# DB 가 없는 곳(파일 정리가 폴더를 훑을 때)은 마지막으로 읽은 값을 씀(_name).
META_KEY = "exam_lock_dir"
_name = [DEFAULT_DIR]


def lock_dir(db):
    """잠금 폴더 (업무 폴더 기준 상대 경로 또는 폴더 이름, 처음엔 DEFAULT_DIR). 빈 값이면 끔."""
    try:
        v = db.get_meta(META_KEY) if db is not None else None
    except Exception:   # 옛 DB·시험용 가짜
        v = None
    v = _clean(DEFAULT_DIR if v is None else v)
    _name[0] = v
    return v


def current():
    """마지막으로 읽은 잠금 자리 (DB 를 못 쓰는 곳용)."""
    return _name[0]


def _clean(v):
    return "/".join(x for x in str(v or "").replace("\\", "/").strip().split("/") if x.strip())


def set_lock_dir(db, value):
    v = _clean(value)
    if len(v) > 100 or any(x in (".", "..") for x in v.split("/")) or ":" in v:
        raise LockError("폴더 이름이 알맞지 않습니다 (업무 폴더 안의 폴더 이름만)")
    db.set_meta(META_KEY, v)
    _name[0] = v
    return v


def is_locked_rel(rel, name):
    """업무 폴더 기준 경로 rel 이 잠금 폴더 안인지. name 에 '/' 가 없으면 어느 깊이든 그 이름의 폴더 안이면 잠금."""
    if not name or not rel:
        return False
    parts = [x for x in str(rel).replace("\\", "/").split("/") if x]
    want = [x for x in name.split("/") if x]
    if len(want) == 1:
        return want[0] in parts[:-1] or parts == want
    return parts[:len(want)] == want


def is_locked(db, rel):
    return is_locked_rel(rel, lock_dir(db))


def is_locked_dir_name(dir_name):
    """폴더를 훑을 때(파일 정리·감시) 들어가지 않을 폴더인지 — 잠금 폴더 맨 끝 이름과 같으면."""
    return bool(_name[0]) and dir_name == _name[0].split("/")[-1]


def is_locked_path(db, folder, p):
    """절대 경로 p 가 업무 폴더 folder 안의 잠금 폴더 안인지."""
    if not folder:
        return False
    for base, path in ((Path(folder), Path(p)), (Path(folder).resolve(), Path(p).resolve())):
        try:
            return is_locked(db, path.relative_to(base).as_posix())
        except (ValueError, OSError):
            continue
    return False


def purge_index(db, name=None):
    """이미 색인에 들어간 잠금 폴더 파일을 지움 (자리를 바꾼 뒤·색인할 때). 지운 수."""
    name = lock_dir(db) if name is None else name
    if not name:
        return 0
    try:
        rows = db.query("SELECT path FROM folder_files")
    except Exception:   # 표가 아직 없음
        return 0
    gone = [r["path"] for r in rows if is_locked_rel(r["path"], name)]
    for p in gone:
        db.execute("DELETE FROM folder_files WHERE path = ?", (p,))
        for t in ("file_tags", "file_opened"):
            try:
                db.execute(f"DELETE FROM {t} WHERE path = ?", (p,))  # noqa: S608 — 표 이름은 위 고정값
            except Exception:
                pass
    return len(gone)


def list_files(db, folder):
    """잠금 폴더 안 파일 [{path, size, mtime}] (업무 폴더 기준, 최근 고친 순)."""
    name = lock_dir(db)
    if not folder or not name or not Path(folder).is_dir():
        return []
    base = Path(folder)
    out = []
    for dirpath, dirs, names in os.walk(base):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for n in names:
            if n.startswith(("~$", ".")):
                continue
            p = Path(dirpath) / n
            rel = p.relative_to(base).as_posix()
            if not is_locked_rel(rel, name):
                continue
            try:
                st = p.stat()
            except OSError:
                continue
            out.append({"path": rel, "size": st.st_size, "mtime": st.st_mtime})
            if len(out) >= MAX_LIST * 4:
                break
    out.sort(key=lambda r: -r["mtime"])
    return out[:MAX_LIST]


def file_in_lock(db, folder, rel):
    """창에서 고른 파일의 실제 경로 (잠금 폴더 안·업무 폴더 안의 실제 파일만)."""
    clean = str(rel or "").replace("\\", "/").strip("/")
    if not folder or not clean or ".." in clean.split("/") or not is_locked(db, clean):
        raise LockError("시험 잠금 폴더 안의 파일만 열 수 있습니다")
    base = Path(folder).resolve()
    p = (base / clean).resolve()
    try:
        p.relative_to(base)
    except ValueError:
        raise LockError("업무 폴더 밖의 파일은 열 수 없습니다") from None
    if not p.is_file():
        raise LockError("파일이 그 자리에 없습니다")
    return p


# ---------------- 비밀번호 ----------------
def _pw_file(data_dir):
    return Path(data_dir) / "examlock.json"


def _hash(pw, salt, n=ITERATIONS):
    return hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), bytes.fromhex(salt), n).hex()


def has_password(data_dir):
    return _pw_file(data_dir).is_file()


def set_password(data_dir, old, new):
    """새 비밀번호 (이미 있으면 old 가 맞아야). new 가 빈 값이면 비밀번호 없앰."""
    if has_password(data_dir) and not check_password(data_dir, old):
        raise LockError("지금 비밀번호가 맞지 않습니다")
    f = _pw_file(data_dir)
    if not new:
        f.unlink(missing_ok=True)
        lock()
        return
    if len(new) < 4:
        raise LockError("비밀번호는 4글자 이상으로 정해 주세요")
    salt = secrets.token_hex(16)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"salt": salt, "n": ITERATIONS, "hash": _hash(new, salt)}), encoding="utf-8")
    lock()


def check_password(data_dir, pw):
    try:
        d = json.loads(_pw_file(data_dir).read_text(encoding="utf-8"))
        return hmac.compare_digest(_hash(pw or "", d["salt"], int(d.get("n", ITERATIONS))), d["hash"])
    except (OSError, ValueError, KeyError, TypeError):
        return False


def unlock(data_dir, pw, now=None):
    now = now or time.time()
    with _lock:
        if now < _state["wait_until"]:
            raise LockError(f"여러 번 틀려서 {int(_state['wait_until'] - now) + 1}초 뒤에 다시 해 주세요")
        if not check_password(data_dir, pw):
            _state["fails"] += 1
            if _state["fails"] >= MAX_TRIES:
                _state["fails"], _state["wait_until"] = 0, now + TRY_WAIT
            raise LockError("비밀번호가 맞지 않습니다")
        _state["fails"] = 0
        _state["until"] = now + UNLOCK_MIN * 60
        return _state["until"]


def lock():
    with _lock:
        _state["until"] = 0.0


def open_until(data_dir, now=None):
    """풀린 동안이면 그 끝 시각, 비밀번호가 없으면 -1(늘 열림), 잠겨 있으면 0."""
    if not has_password(data_dir):
        return -1
    return _state["until"] if (now or time.time()) < _state["until"] else 0


def need_open(data_dir):
    if not open_until(data_dir):
        raise LockError("시험 잠금 폴더가 잠겨 있어요. 비밀번호를 넣어 풀어 주세요")


# ---------------- 기록 ----------------
def _log_file(data_dir):
    return Path(data_dir) / "examlock-log.jsonl"


def note(data_dir, what, path="", via=""):
    """기록 한 줄 (이 PC 에만). what: 열기·폴더 보기·막음·풀기·틀림·잠금·비밀번호."""
    f = _log_file(data_dir)
    line = json.dumps({"at": time.strftime("%Y-%m-%d %H:%M:%S"), "what": what, "path": path, "via": via},
                      ensure_ascii=False)
    with _lock:
        try:
            f.parent.mkdir(parents=True, exist_ok=True)
            old = f.read_text(encoding="utf-8").splitlines() if f.is_file() else []
            f.write_text("\n".join((old + [line])[-LOG_KEEP:]) + "\n", encoding="utf-8")
        except OSError:
            pass


def read_log(data_dir, limit=50):
    f = _log_file(data_dir)
    out = []
    try:
        for ln in f.read_text(encoding="utf-8").splitlines()[-limit:]:
            try:
                out.append(json.loads(ln))
            except ValueError:
                continue
    except OSError:
        return []
    return out[::-1]
