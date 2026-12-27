"""깨진 자료 파일(desk.db)로도 켜지게 하고, 되살린 일을 화면에 한 번 알린다 (코드 분석 리포트 ④, 2026-12-14).

- '깨졌다'는 sqlite 가 "자료 파일이 아님"·"속이 상함"이라고 답할 때만. 잠김·권한·디스크 오류는 깨진 것이 아니라서
  건드리지 않는다(켜다 멈추면 까닭이 켜는 창에 보인다 — desk/background.py).
  크기 0 인 파일도 깨진 것으로 본다(온전한 자동 백업이 있을 때만): sqlite 는 그런 파일을 오류 없이 빈 자료로 열어서,
  그대로 두면 빈 화면으로 켜지고 며칠 뒤 빈 자료의 백업이 예전 백업을 밀어낸다.
- 깨진 파일은 지우지 않고 같은 폴더에 desk.broken-<날짜-시각>.db 로 옮긴다(-wal·-shm 도 같이: 옛 조각이 새 파일에 섞이지 않게).
- data/backups 의 자동 백업(auto-*.db)을 새것부터 검사해 처음으로 온전한 것의 사본으로 연다. 없으면 빈 자료로 시작.
  '되살리기 전'·'학년도 정리 전' 백업은 선생님이 일부러 바꾸거나 지운 자료라 저절로 쓰지 않는다(⚙ 설정 → 내 자료와 백업에서 고름).
- 드라이브 이어 쓰기를 쓰는 PC 는 '맞춘 판' 표시를 지워, 옛 백업이 드라이브의 더 새 자료를 덮지 않고 어느 것을 쓸지 묻게 한다.
- 알림은 data/start-notice.json (파일 이름·시각만, 학생 자료 없음). 화면에서 확인하면 지운다.
  설정 파일(config.json)이 깨진 경우의 되살리기는 desk/config.py 가 하고, 여기서는 알림만 남긴다.
"""

import gc
import json
import os
import re
import shutil
import sqlite3
from datetime import datetime
from pathlib import Path

from . import dbhealth
from .mydata import EXPECTED_TABLES

NOTICE = "start-notice.json"
AUTO = re.compile(r"^auto-[0-9]{8}\.db$")   # mydata.auto_backup 이 붙이는 이름 (이름 순 = 날짜 순)
BROKEN_CODES = (11, 26)                     # SQLITE_CORRUPT · SQLITE_NOTADB
BROKEN_WORDS = ("malformed", "not a database")
SIDES = ("-wal", "-shm")
DRIVE_STATE = "cloud-sync.json"             # desk/cloudsync.py 의 이 PC 상태 파일
PROBE_WAIT = 2                              # 초. 열어 볼 때 다른 프로그램의 잠금을 기다리는 시간


def is_broken(error):
    """sqlite 오류가 '파일이 깨졌다'는 뜻인지 (잠김·권한·디스크 오류는 아님)."""
    code = getattr(error, "sqlite_errorcode", None)
    if code is not None:
        return (code & 0xFF) in BROKEN_CODES
    text = str(error).lower()
    return any(word in text for word in BROKEN_WORDS)


def looks_broken(path):
    """자료 파일을 한 번 열어 보고, 깨졌다고 분명히 나올 때만 True. 다른 까닭으로 못 열면 False(건드리지 않음)."""
    try:
        conn = sqlite3.connect(str(path), timeout=PROBE_WAIT)
    except sqlite3.Error:
        return False
    try:
        conn.execute("SELECT name FROM sqlite_master").fetchall()
        return False
    except sqlite3.DatabaseError as e:
        return is_broken(e)
    finally:
        conn.close()


def usable(path):
    """백업 파일이 온전한 업무 데스크 자료인지 (읽기 전용으로 엶 — 백업 파일은 바꾸지 않음)."""
    try:
        conn = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True, timeout=PROBE_WAIT)
    except (sqlite3.Error, ValueError):
        return False
    try:
        if conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            return False
        names = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        return set(EXPECTED_TABLES) <= names
    except sqlite3.Error:
        return False
    finally:
        conn.close()


def newest_backup(folder):
    """data/backups 에서 가장 새 온전한 자동 백업 (없으면 None)."""
    try:
        files = [p for p in Path(folder).iterdir() if p.is_file() and AUTO.match(p.name)]
    except OSError:
        return None
    for p in sorted(files, key=lambda f: f.name, reverse=True):
        if usable(p):
            return p
    return None


def set_aside(path, when):
    """깨진 자료 파일을 같은 폴더의 desk.broken-<날짜-시각>.db 로 옮김(지우지 않음). 옮긴 이름."""
    target = path.with_name(f"{path.stem}.broken-{when:%Y%m%d-%H%M%S}{path.suffix}")
    for tail in SIDES:   # 곁 파일부터: 본 파일만 옮겨지고 옛 -wal 이 남으면 새 자료에 섞임
        side = Path(str(path) + tail)
        if side.exists():
            os.replace(side, str(target) + tail)
    os.replace(path, target)
    return target.name


def forget_drive_base(data):
    """드라이브 이어 쓰기의 '마지막으로 맞춘 판'을 지움 → 다음 연결 때 덮지 않고 묻는다. 지웠으면 True."""
    path = Path(data) / DRIVE_STATE
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(state, dict) or state.get("base_rev") is None:
            return False
        state.update(base_rev=None, dirty=False)
        _write_json(path, state)
        return True
    except (OSError, ValueError):
        return False


def rescue_db(config, busy=lambda: False, say=print, now=None):
    """자료 파일이 깨졌으면 옆으로 옮기고 가장 새 자동 백업(없으면 빈 자료)으로 바꿔 둠. 한 일(dict), 아니면 None.

    busy: 이미 켜져 있는 업무 데스크가 그 파일을 쓰는 중이면 True 를 돌려주는 함수(그때는 건드리지 않음).
    """
    data = config.data_dir
    path = data / "desk.db"
    if not path.is_file():
        return None
    hollow = path.stat().st_size == 0   # 속이 통째로 사라진 파일: sqlite 는 오류 없이 '빈 새 자료'로 열어 버림
    if not hollow and not looks_broken(path):
        return None
    backup = newest_backup(data / "backups")
    if (hollow and not backup) or busy():   # 백업이 없는 빈 파일은 처음 켜다 만 것일 수 있어 그대로 둠
        return None
    when = now or datetime.now()
    say("자료 파일(desk.db)이 깨져 있어 백업에서 되살리는 중입니다…")
    ready = None
    if backup:
        ready = data / "desk.db.rescue.tmp"
        shutil.copyfile(backup, ready)   # 다 준비한 뒤에만 파일을 바꿈 (도중에 멈춰도 바뀐 것이 없게)
    gc.collect()   # 열어 본 연결이 파일을 쥔 채 남지 않게 (윈도우는 열린 파일을 못 옮김)
    moved = set_aside(path, when)
    dbhealth.clear(data)
    if ready:
        os.replace(ready, path)
    note = {"kind": "db", "at": f"{when:%Y-%m-%d %H:%M}", "moved": moved, "hollow": hollow,
            "source": "backup" if backup else "empty", "drive": forget_drive_base(data)}
    if backup:
        note["backup_at"] = f"{datetime.fromtimestamp(backup.stat().st_mtime):%Y-%m-%d %H:%M}"
    add_notice(data, note)
    for line in (title(note), *lines(note)):
        say(line)
    return note


def note_config(config, say=print, now=None):
    """설정 파일을 되살려서 켰으면(Config.recovered) 알림을 남김."""
    got = getattr(config, "recovered", None)
    if not got:
        return None
    note = {"kind": "config", "at": f"{now or datetime.now():%Y-%m-%d %H:%M}", **got}
    config.recovered = None
    add_notice(config.data_dir, note)
    for line in (title(note), *lines(note)):
        say(line)
    return note


# ---- 알림 (data/start-notice.json) ----
def _write_json(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def pending(data):
    """아직 확인하지 않은 알림 목록."""
    try:
        got = json.loads((Path(data) / NOTICE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [n for n in got if isinstance(n, dict)] if isinstance(got, list) else []


def add_notice(data, note):
    """알림을 하나 더함. 못 적어도(디스크 문제) 켜는 일은 막지 않음."""
    try:
        _write_json(Path(data) / NOTICE, [*pending(data), note])
    except OSError:
        pass


def clear(data):
    """선생님이 화면에서 확인함 → 알림을 지움."""
    try:
        (Path(data) / NOTICE).unlink()
    except OSError:
        pass


def title(note):
    if note.get("kind") == "config":
        return ("설정 파일이 깨져 있어 직전 설정으로 켰습니다" if note.get("source") == "backup"
                else "설정 파일이 깨져 있어 처음 설정으로 켰습니다")
    return ("자료 파일이 깨져 있어 백업으로 열었습니다" if note.get("source") == "backup"
            else "자료 파일이 깨져 있어 빈 자료로 시작했습니다")


def lines(note):
    """알림 하나를 쉬운 말 몇 줄로 (켜는 창·화면 안내 창·기록이 같은 글을 씀)."""
    at, moved = note.get("at", ""), note.get("moved", "")
    if note.get("kind") == "config":
        out = [f"{at} 에 켤 때 설정 파일(config.json)을 읽을 수 없었습니다."]
        if note.get("source") == "backup":
            out.append("마지막으로 잘 읽힌 설정으로 켰습니다. 그 뒤에 파일을 직접 고친 내용은 빠져 있습니다.")
        else:
            out.append("남겨 둔 설정 사본이 없어 처음 설정으로 켰습니다. 텔레그램·AI 연결·폴더를 ⚙ 설정에서 다시 정해 주세요.")
            out.append("학생 명단·기록 같은 자료는 지우지 않았습니다.")
        out.append(f"깨진 파일은 지우지 않고 프로그램 폴더에 {moved} 로 옮겨 두었습니다.")
        return out
    out = [f"{at} 에 켤 때 자료 파일(desk.db)" + ("의 속이 비어 있었습니다." if note.get("hollow") else "을 읽을 수 없었습니다.")]
    if note.get("source") == "backup":
        out.append(f"{note.get('backup_at', '')} 자동 백업으로 열었습니다. 그 뒤에 넣은 내용은 빠져 있으니 확인해 주세요.")
        out.append("다른 백업으로 바꾸려면 ⚙ 설정 → 내 자료와 백업 → [저장된 백업 보기]에서 고를 수 있습니다.")
    else:
        out.append("쓸 수 있는 자동 백업이 없어 빈 자료로 시작했습니다.")
    out.append(f"깨진 파일은 지우지 않고 자료 폴더(data)에 {moved} 로 옮겨 두었습니다.")
    if note.get("drive"):
        out.append("드라이브 이어 쓰기를 쓰는 PC 라서, 드라이브 자료와 이 PC 자료 중 어느 것을 쓸지 ⚙ 설정 → 여러 PC 이어 쓰기에서 묻습니다.")
    return out


def shown(data):
    """화면 안내 창에 보낼 모양: [{title, lines}]."""
    return [{"title": title(n), "lines": lines(n)} for n in pending(data)]


def log_lines(data):
    """기록(로그)에 한 번만 남길 줄. 남긴 알림에는 표시를 해 둠."""
    notes = pending(data)
    fresh = [n for n in notes if not n.get("logged")]
    if not fresh:
        return []
    for n in fresh:
        n["logged"] = True
    try:
        _write_json(Path(data) / NOTICE, notes)
    except OSError:
        pass
    return [f"안전 시작: {title(n)} (옮긴 파일 {n.get('moved', '')})" for n in fresh]
