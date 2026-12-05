"""내 자료 관리 (0.6.152): 이 PC 에 쌓인 자료의 용량 보기·백업 파일 만들기·백업에서 되살리기·비밀값 지우기.

다른 선생님께 나눠 줄 때를 위해 '자료는 각자 PC 에만, 관리도 각자'가 되도록 한 화면에 모은 것입니다.
- 백업 파일은 업무 DB(desk.db) 한 개의 sqlite 복사본입니다. 학생 이름·기록이 들어 있으니 내려받은 파일은 본인이 보관합니다.
- 되살리기 전에는 지금 자료를 data/backups 에 먼저 남깁니다(최근 5개).
- 비밀값 지우기는 이 PC 의 config.json 에서 키·토큰만 비웁니다(드라이브 복구 키는 지우지 않음 — 지우면 드라이브 자료를 못 엽니다).
"""

import sqlite3
import time
from datetime import datetime
from pathlib import Path

from .config import SECRET_KEYS

KEEP_BEFORE_RESTORE = 5
# 드라이브 복구 키·구글 로그인 정보는 지우면 자료를 못 열거나 다시 로그인해야 하므로 '비밀값 지우기'에서 뺌
KEEP_SECRETS = {"gdrive_token", "gdrive_passphrase", "gdrive_client_secret", "evalcloud_token"}
CLEARABLE = sorted(SECRET_KEYS - KEEP_SECRETS)
SECRET_LABELS = {
    "telegram_token": "텔레그램 봇 토큰", "neis_key": "나이스 인증키", "ai_openai_key": "OpenAI 키",
    "ai_anthropic_key": "Claude 키", "ai_gemini_key": "Gemini 키", "ai_compat_key": "OpenAI 호환 키",
    "gcal_ical_url": "구글 캘린더 주소", "gcal_push_url": "구글 캘린더 올리기 주소", "gcal_push_key": "구글 캘린더 올리기 키",
    "capture_key": "브라우저 연결 키",
}
EXPECTED_TABLES = ("meta", "students", "items")


class MyDataError(Exception):
    pass


def _size(path):
    path = Path(path)
    try:
        if path.is_file():
            return path.stat().st_size
        return sum(p.stat().st_size for p in path.rglob("*") if p.is_file())
    except OSError:
        return 0


def summary(db, config):
    """용량 묶음별·자료 개수. 파일 이름·내용은 돌려주지 않음."""
    d = config.data_dir
    groups = [
        ("업무 기록(학생 명단·출결·수신함·일정)", ["desk.db", "desk.db-wal", "desk.db-shm"]),
        ("만든 문서·받은 파일", ["documents", "hwpedit_versions", "attachments", "received", "uploads"]),
        ("사용 기록(로그)", ["logs"]),
        ("되돌리기용 백업", ["backups", "cloud-backups"]),
    ]
    used, rows = set(), []
    for label, names in groups:
        total = sum(_size(d / n) for n in names)
        used.update(names)
        rows.append({"label": label, "bytes": total})
    other = 0
    try:
        for p in d.iterdir():
            if p.name not in used:
                other += _size(p)
    except OSError:
        pass
    rows.append({"label": "그 밖", "bytes": other})

    def count(sql):
        try:
            return db.one(sql)["n"]
        except sqlite3.Error:
            return 0

    return {"groups": rows, "total": sum(r["bytes"] for r in rows),
            "counts": {"학생": count("SELECT COUNT(*) AS n FROM students"), "수신함 항목": count("SELECT COUNT(*) AS n FROM items"),
                       "조퇴·외출 기록": count("SELECT COUNT(*) AS n FROM passes")},
            "secrets": [{"key": k, "label": SECRET_LABELS.get(k, k)} for k in CLEARABLE]}


def backup_bytes(db, config):
    """지금 자료의 일관된 사본(sqlite backup). 파일 바이트와 이름."""
    tmp = config.data_dir / "mydata-snapshot.tmp"
    if tmp.exists():
        tmp.unlink()
    try:
        with db.lock:
            out = sqlite3.connect(str(tmp))
            try:
                db.conn.backup(out)
            finally:
                out.close()
        return tmp.read_bytes(), f"teacher-desk-backup-{datetime.now():%Y%m%d-%H%M}.db"
    finally:
        if tmp.exists():
            tmp.unlink()


def _keep_current(db, config):
    folder = config.data_dir / "backups"
    folder.mkdir(exist_ok=True)
    out = folder / f"before-restore-{datetime.now():%Y%m%d-%H%M%S}.db"
    dest = sqlite3.connect(str(out))
    try:
        with db.lock:
            db.conn.backup(dest)
    finally:
        dest.close()
    olds = sorted(folder.glob("before-restore-*.db"))
    for p in olds[:-KEEP_BEFORE_RESTORE]:
        try:
            p.unlink()
        except OSError:
            pass
    return out.name


def restore(db, config, data):
    """백업 파일 바이트로 지금 자료를 통째로 바꿈. 먼저 검사하고, 바꾸기 전 자료를 남김. 남긴 파일 이름을 돌려줌."""
    if not isinstance(data, bytes) or not data.startswith(b"SQLite format 3\x00"):
        raise MyDataError("업무 데스크 백업 파일이 아닙니다")
    tmp = config.data_dir / "mydata-incoming.tmp"
    tmp.write_bytes(data)
    try:
        src = sqlite3.connect(str(tmp))
        try:
            try:
                if src.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise MyDataError("백업 파일이 손상되었습니다")
                names = {r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            except sqlite3.DatabaseError:
                raise MyDataError("백업 파일을 읽을 수 없습니다")
            if not set(EXPECTED_TABLES) <= names:
                raise MyDataError("업무 데스크 백업 파일이 아닙니다")
            kept = _keep_current(db, config)
            with db.lock:
                src.backup(db.conn)
                db.refresh_schema()   # 예전 버전 백업이면 새 칸을 더함
            from . import folderdoc
            folderdoc.forget_cache(db)
            return kept
        finally:
            src.close()
    finally:
        try:
            tmp.unlink()
        except OSError:
            pass


def clear_secrets(config, keys=None):
    """고른(없으면 전부) 비밀값을 비움. 지운 키 목록."""
    want = set(CLEARABLE if not keys else keys) & set(CLEARABLE)
    done = []
    for k in sorted(want):
        if config[k]:
            config.set_value(k, "")
            done.append(k)
    return done
