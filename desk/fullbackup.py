"""모두 담는 백업 파일(.zip)을 만들고 되살리기 (2026-12-25). 화면은 ⚙ 설정 → 내 자료와 백업, 부르는 곳은 desk/mydata.py.

왜: 전에는 백업 파일이 desk.db 하나여서 새 PC 에 되살리면 채점 답안 그림·만든 문서·계획서 원본·설정이 빠졌다.
압축 파일 속: manifest.json(모양 번호) · desk.db · settings.json(비밀값 뺀 설정) · files/<data 안 이름>/… (FOLDERS 만).
담지 않는 것: 키·토큰·로그인(새 PC 에서 다시 넣음), 교과서 사본(다시 넣으면 됨), 로그·옛 백업·브라우저 폴더, 업무 폴더의 파일.

되살리는 차례 — 어디서 멈춰도 지금 자료가 남게:
1. 압축을 data/restore-work 에 푼다. 이름·크기·내용(CRC)·DB 가 하나라도 이상하면 여기서 그만둔다(지금 자료는 아직 그대로).
2. 지금 DB 를 data/backups/before-restore-<시각>.db 로 남기고, 하던 일을 restore-journal.json 에 적는다.
3. 지금 폴더를 before-restore-<시각>.files/ 로 옮기고 푼 폴더를 그 자리에 놓는다(같은 디스크라 이름만 바뀜).
4. DB·설정을 바꾸고 적어 둔 것을 지운다.
3·4 에서 오류가 나면 바로 되돌리고, 그 사이 PC 가 꺼지면 다음에 켤 때 finish_interrupted 가 되돌린다.
"""

import json
import os
import re
import shutil
import sqlite3
import stat
import threading
import time
import zipfile
from datetime import datetime
from pathlib import Path

from . import VERSION, applog, dbhealth, dbread
from .cloudsync import _ver
from .config import EDITABLE_KEYS, SECRET_KEYS

FORMAT = 1
# 백업에 담는 것: (화면 이름, data 안 이름들). 새 자료 폴더를 만들면 여기에도
FOLDERS = (
    ("채점 답안 그림", ("exam-img",)),
    ("교육과정 자료", ("curriculum-backups", "course-results")),
    ("앱에서 만든 문서와 고치기 전 판", ("documents", "hwpedit_versions", "xlsxedit_versions", "xlsxedit_base", "xlsxedit_created.json")),
    ("평가계획서·활동지 원본", ("eval_plan_src", "eval_src")),
    ("차시 슬라이드 그림", ("lesson-slides",)),
)
NAMES = tuple(n for _label, names in FOLDERS for n in names)
# 설정 가운데 옮기지 않는 것: 이 PC 에만 맞는 자리·화면·켜고 끄기, 밖으로 보내는 동의와 연결(새 PC 에서 다시 정함)
SETTINGS_SKIP = {
    "coolmessenger_path", "coolmessenger_folder", "edufine_folder", "folderdoc_folder", "app_window", "ui_web", "auto_update",
    "dev_mode", "setup_wizard", "keep_awake", "ai_external_ok", "exam_ai_ok", "ai_base", "ai_compat_base", "telegram_cool_send",
    "gdrive_enabled", "gdrive_client_id", "gdrive_pc_name", "gcal_import", "gcal_push", "cool_power", "cool_power_on", "cool_power_off",
}
SETTINGS = sorted(EDITABLE_KEYS - SECRET_KEYS - SETTINGS_SKIP)
WORK, JOURNAL = "restore-work", "restore-journal.json"
SPARE = 200 * 1024 * 1024          # 풀고 난 뒤에도 남겨 둘 디스크 자리
MAX_ENTRIES = 500_000
CHUNK = 1024 * 1024
PACKED = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".hwpx", ".xlsx", ".docx", ".zip", ".gz"}   # 이미 눌린 파일은 그대로 담음(빠르게)
RESERVED = re.compile(r"^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)", re.I)
BAD_CHARS = re.compile(r'[<>:"|?*\\\x00-\x1f]')
_busy = threading.Lock()


class FullBackupError(Exception):
    """선생님께 그대로 보여 줄 글."""


def is_zip(path):
    with open(path, "rb") as f:
        return f.read(4) == b"PK\x03\x04"


def settings_of(config):
    return {k: config[k] for k in SETTINGS}


def _room(folder, need, what):
    if shutil.disk_usage(folder).free < need + SPARE:
        raise FullBackupError(f"디스크 자리가 모자라 {what} 수 없어요. {max(1, (need + SPARE) // 1024 // 1024):,}MB 넘게 비운 뒤 다시 해 주세요.")


# ---- 만들기 ----
def _files(data):
    """담을 파일 [(경로, 압축 속 이름)]. 링크와 쓰다 만 파일은 뺌."""
    for name in NAMES:
        top = data / name
        if top.is_symlink():
            continue
        if top.is_file():
            yield top, f"files/{name}"
        for root, dirs, files in os.walk(top):
            dirs[:] = sorted(d for d in dirs if not Path(root, d).is_symlink())
            for f in sorted(files):
                p = Path(root, f)
                if not p.is_symlink() and p.suffix != ".tmp":
                    yield p, "files/" + p.relative_to(data).as_posix()


def make(db, config):
    """모두 담은 압축 파일을 data 안에 만들어 (경로, 내려받을 이름)을 줌. 다 쓴 뒤 지우는 것은 부른 쪽."""
    data = config.data_dir
    now = datetime.now()
    out = data / f"full-backup-{now:%Y%m%d-%H%M%S%f}.tmp"
    snap = out.with_name(out.stem + "-db.tmp")
    listed = list(_files(data))
    size = sum(p.stat().st_size for p, _n in listed if p.exists()) + Path(db.read.path).stat().st_size * 2
    _room(data, size, "백업 파일을 만들")
    try:
        dbread.backup_to(db, snap)
        if dbhealth.problem(snap):
            dbhealth.mark(data)
            raise FullBackupError(dbhealth.MESSAGE)
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=1, strict_timestamps=False) as z:
            z.writestr("manifest.json", json.dumps({"format": FORMAT, "app": VERSION, "at": f"{now:%Y-%m-%d %H:%M}"}))
            z.write(snap, "desk.db")
            z.writestr("settings.json", json.dumps(settings_of(config), ensure_ascii=False))
            for p, name in listed:
                try:
                    z.write(p, name, zipfile.ZIP_STORED if p.suffix.lower() in PACKED else None)
                except FileNotFoundError:
                    continue   # 만드는 사이에 지운 파일
        return out, f"teacher-desk-backup-{now:%Y%m%d-%H%M}.zip"
    except BaseException:
        out.unlink(missing_ok=True)
        raise
    finally:
        snap.unlink(missing_ok=True)


# ---- 풀기 ----
def safe_name(name):
    """압축 속 이름이 우리가 담는 모양이고 data 밖으로 나가지 않으면 True (윈도우에서 다른 뜻이 되는 이름도 막음)."""
    if name in ("manifest.json", "desk.db", "settings.json"):
        return True
    parts = name.split("/")
    if len(parts) < 2 or parts[0] != "files" or parts[1] not in NAMES:
        return False
    return all(p and p not in (".", "..") and not BAD_CHARS.search(p) and p[-1] not in ". " and not RESERVED.match(p) for p in parts)


def unpack(path, work):
    """압축을 work 폴더에 풂. 이상한 것이 하나라도 있으면 FullBackupError."""
    broken = FullBackupError("백업 파일이 손상되었거나 끝까지 받아지지 않았어요. 다른 백업 파일로 해 주세요.")
    try:
        with zipfile.ZipFile(path) as z:
            infos = [i for i in z.infolist() if not i.is_dir()]
            names = [i.filename for i in infos]
            if "manifest.json" not in names or "desk.db" not in names:
                raise FullBackupError("업무 데스크 백업 파일이 아니에요.")
            if len(infos) > MAX_ENTRIES or len({n.casefold() for n in names}) != len(names):
                raise broken
            for i in infos:
                if not safe_name(i.filename) or stat.S_ISLNK(i.external_attr >> 16) or i.flag_bits & 1:
                    raise FullBackupError("백업 파일에 업무 데스크가 만들지 않은 내용이 섞여 있어 되살리지 않았어요.")
            if z.getinfo("manifest.json").file_size > 10_000:
                raise broken
            head = json.loads(z.read("manifest.json"))
            if not isinstance(head, dict) or not isinstance(head.get("format"), int):
                raise broken
            if head["format"] > FORMAT or _ver(head.get("app")) > _ver(VERSION):
                raise FullBackupError("더 새 버전에서 만든 백업이에요. 업무 데스크를 먼저 업데이트해 주세요.")
            _room(work.parent, sum(i.file_size for i in infos), "되살릴")
            for i in infos:
                to = work / i.filename
                to.parent.mkdir(parents=True, exist_ok=True)
                with z.open(i) as src, open(to, "wb") as dst:   # 적힌 크기까지만 읽고 CRC 를 견줌
                    shutil.copyfileobj(src, dst, CHUNK)
                if to.stat().st_size != i.file_size:
                    raise broken
    except (zipfile.BadZipFile, EOFError, ValueError, KeyError, RuntimeError, NotImplementedError, zipfile.zlib.error):
        raise broken


# ---- 바꾸기 ----
def _move(src, dst):
    """이름 바꾸기. 윈도우에서 잠깐 열린 파일 때문에 막히면 조금 기다렸다 다시."""
    for wait in (0.2, 0.5, 1, None):
        try:
            return os.replace(src, dst)
        except PermissionError:
            if wait is None:
                raise
            time.sleep(wait)


def _write(path, value):
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(json.dumps(value, ensure_ascii=False))
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def _put_back(data, kept):
    """옮겨 둔 지금 폴더(kept)를 제자리로. had = 바꾸기 전에 있던 이름."""
    journal = json.loads((data / JOURNAL).read_text(encoding="utf-8"))
    for name in NAMES:
        now, old = data / name, kept / "files" / name
        if old.exists():
            _drop(now)
            _move(old, now)
        elif name not in journal["had"]:
            _drop(now)   # 전에 없던 것은 백업에서 온 것


def _drop(path):
    if path.is_dir():
        shutil.rmtree(path)
    else:
        path.unlink(missing_ok=True)


def apply(db, config, work, keep_db, swap_db):
    """푼 것(work)으로 폴더·DB·설정을 바꿈. keep_db() 는 지금 DB 를 남기고 이름을 줌, swap_db(파일) 은 DB 를 바꿈. 남긴 이름을 돌려줌."""
    data = config.data_dir
    (work / "files").mkdir(exist_ok=True)
    kept_name = keep_db()
    kept = data / "backups" / f"{Path(kept_name).stem}.files"
    (kept / "files").mkdir(parents=True)
    before = settings_of(config)
    _write(kept / "settings.json", before)
    _write(data / JOURNAL, {"kept": kept_name, "had": [n for n in NAMES if (data / n).exists()]})
    try:
        with db.lock:
            for name in NAMES:
                if (data / name).exists():
                    _move(data / name, kept / "files" / name)
                if (work / "files" / name).exists():
                    _move(work / "files" / name, data / name)
            swap_db(work / "desk.db")
        _settings(config, work / "settings.json")
    except BaseException as e:
        applog.exception("server", "백업에서 되살리다 멈춤: 바꾸기 전으로 되돌림", e)
        with db.lock:
            _put_back(data, kept)
            if not kept_name.startswith("damaged-"):
                swap_db(data / "backups" / kept_name)
        _apply_settings(config, before)
        (data / JOURNAL).unlink(missing_ok=True)
        shutil.rmtree(kept, ignore_errors=True)
        if isinstance(e, OSError):
            raise FullBackupError("파일을 바꾸지 못해 되살리기를 그만뒀어요. 지금 자료는 그대로예요. 열어 둔 문서를 닫고 다시 해 주세요.")
        raise
    (data / JOURNAL).unlink(missing_ok=True)
    return kept_name


def _settings(config, path):
    try:
        got = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return   # 설정이 없는 백업: 지금 설정 그대로
    if isinstance(got, dict):
        _apply_settings(config, got)


def _apply_settings(config, values):
    for k in SETTINGS:
        if k in values and values[k] != config[k]:
            try:
                config.update({k: values[k]})   # 화면에서 바꿀 때와 같은 검사
            except (ValueError, TypeError, AttributeError):
                continue


def restore(db, config, path, check_db, keep_db, swap_db):
    """압축 백업 파일로 모두 바꿈. 남긴 백업 이름을 돌려줌."""
    return _with_work(config, lambda work: unpack(path, work), db, check_db, keep_db, swap_db)


def restore_kept(db, config, path, check_db, keep_db, swap_db):
    """'되살리기 전' 백업(DB + 옆의 .files 폴더)으로 되돌아감. 그 백업은 그대로 두려고 베껴서 씀."""
    side = path.with_name(f"{path.stem}.files")

    def fill(work):
        _room(config.data_dir, sum(p.stat().st_size for p in side.rglob("*") if p.is_file()) + path.stat().st_size, "되살릴")
        shutil.copytree(side, work, dirs_exist_ok=True)
        shutil.copyfile(path, work / "desk.db")
    return _with_work(config, fill, db, check_db, keep_db, swap_db)


def _with_work(config, fill, db, check_db, keep_db, swap_db):
    if not _busy.acquire(blocking=False):
        raise FullBackupError("이미 되살리는 중이에요. 끝날 때까지 기다려 주세요.")
    work = config.data_dir / WORK
    try:
        shutil.rmtree(work, ignore_errors=True)
        work.mkdir(parents=True)
        fill(work)
        check_db(work / "desk.db")
        return apply(db, config, work, keep_db, swap_db)
    except OSError as e:
        applog.exception("server", "백업에서 되살리지 못함", e)
        raise FullBackupError("파일을 읽거나 쓰지 못해 되살리기를 그만뒀어요. 지금 자료는 그대로예요. 디스크 자리를 확인하고 다시 해 주세요.")
    finally:
        shutil.rmtree(work, ignore_errors=True)
        _busy.release()


# ---- 켤 때 ----
def finish_interrupted(config, busy=lambda: False, say=print):
    """되살리는 사이 PC 가 꺼졌으면 바꾸기 전 자료로 되돌림(DB 를 열기 전에 부름). 되돌렸으면 True."""
    data = config.data_dir
    journal = data / JOURNAL
    leftovers = [data / WORK, *data.glob("full-backup-*.tmp"), *data.glob("upload-*.tmp")]
    if not journal.is_file() and not any(p.exists() for p in leftovers):
        return False
    if busy():
        return False
    done = False
    if journal.is_file():
        say("되살리다 멈춘 자료를 바꾸기 전으로 되돌리는 중입니다…")
        name = json.loads(journal.read_text(encoding="utf-8"))["kept"]
        kept = data / "backups" / f"{Path(name).stem}.files"
        _put_back(data, kept)
        ready = data / "desk.db.rescue.tmp"
        shutil.copyfile(data / "backups" / name, ready)
        for tail in ("-wal", "-shm"):
            Path(f"{data / 'desk.db'}{tail}").unlink(missing_ok=True)
        os.replace(ready, data / "desk.db")
        wal = data / "backups" / f"{name}-wal"
        if wal.is_file():
            shutil.copyfile(wal, data / "desk.db-wal")
        _settings(config, kept / "settings.json")
        journal.unlink()
        shutil.rmtree(kept, ignore_errors=True)
        done = True
    for p in leftovers:
        try:
            _drop(p)
        except OSError:
            pass
    return done
