"""자료 파일(desk.db)의 일부가 상한 것을 알아채고 화면에 알림 (2026-12-25).

왜: 표 하나만 상하면 앱은 그대로 켜지고, 날마다 만드는 자동 백업이 상한 자료를 이레 동안 저장해 온전한 백업을 모두 밀어냈다.
- 검사는 켤 때가 아니라 하루 한 번 자동 백업을 뜬 뒤 그 사본에서 한다(desk/mydata.py, 뒤에서 도는 일이라 켜는 시간·화면이 그대로).
  쓰다가 '파일이 상함' 오류가 나면 그때도 확인한다(desk/webguard.py).
- 상했으면 data/db-damaged.json 에 때만 적고(학생 자료 없음) 화면이 백업에서 되살리기를 권한다(web/js/startnote.js).
  되살리기는 저절로 하지 않는다 — 백업 뒤에 넣은 것이 빠지므로 선생님이 누른다.
"""

import json
import sqlite3
from datetime import datetime
from pathlib import Path

from . import applog

STATE = "db-damaged.json"
MESSAGE = "자료 파일의 일부가 상해서 하지 못했어요. ⚙ 설정 → 내 자료와 백업 → [저장된 백업 보기]에서 되살려 주세요."


def problem(path):
    """파일이 상했으면 까닭 한 줄, 온전하면 빈 글. 잠김·권한 같은 다른 오류는 그대로 올림(상한 것이 아님)."""
    from .safestart import is_broken
    conn = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True, timeout=5)
    try:
        got = str(conn.execute("PRAGMA integrity_check(1)").fetchone()[0])
        return "" if got == "ok" else got
    except sqlite3.DatabaseError as e:
        if is_broken(e):
            return str(e)
        raise
    finally:
        conn.close()


def _read(data):
    try:
        got = json.loads((Path(data) / STATE).read_text(encoding="utf-8"))
        return got if isinstance(got, dict) else None
    except (OSError, ValueError):
        return None


def mark(data, now=None):
    """상했다고 적어 둠. 처음 안 때(at)는 그대로 두고 확인한 날(day)만 바꿈."""
    now = now or datetime.now()
    old = _read(data)
    note = {"at": (old or {}).get("at") or f"{now:%Y-%m-%d %H:%M}", "day": f"{now:%Y%m%d}"}
    try:
        tmp = Path(data) / (STATE + ".tmp")
        tmp.write_text(json.dumps(note), encoding="utf-8")
        tmp.replace(Path(data) / STATE)
    except OSError:
        pass
    if not old:
        applog.event("기록", "자료 파일의 일부가 상함: 자동 백업을 멈추고 화면에 알림", "error")


def clear(data):
    """온전한 자료로 바뀜."""
    try:
        (Path(data) / STATE).unlink()
    except OSError:
        pass


def checked_today(data, now):
    """오늘 이미 상한 것을 확인했는지 (배경 일이 1분마다 다시 검사하지 않게)."""
    return (_read(data) or {}).get("day") == f"{now:%Y%m%d}"


def damaged_by(error, db, data):
    """요청이 이 오류로 실패한 까닭이 우리 자료 파일이 상해서인지. 쿨메신저 파일처럼 다른 파일이 상한 것이면 False."""
    from .safestart import is_broken
    if not isinstance(error, sqlite3.DatabaseError) or not is_broken(error):
        return False
    if _read(data):
        return True
    try:
        if not problem(db.read.path):
            return False
    except (sqlite3.Error, OSError, ValueError):
        return False
    mark(data)
    return True


def status(data):
    """화면에 보낼 것: 온전하면 None, 상했으면 {at, good: 가장 새 온전한 자동 백업 {name, at} 또는 None}."""
    from .safestart import newest_backup
    note = _read(data)
    if not note:
        return None
    good = newest_backup(Path(data) / "backups")
    return {"at": note.get("at", ""),
            "good": good and {"name": good.name, "at": f"{datetime.fromtimestamp(good.stat().st_mtime):%Y-%m-%d %H:%M}"}}
