"""내 자료 관리 (0.6.152): 이 PC 에 쌓인 자료의 용량 보기·백업 파일 만들기·백업에서 되살리기·비밀값 지우기.

다른 선생님께 나눠 줄 때를 위해 '자료는 각자 PC 에만, 관리도 각자'가 되도록 한 화면에 모은 것입니다.
- 내려받는 백업 파일은 업무 DB·답안 그림·문서·설정을 모두 담은 .zip(desk/fullbackup.py), 날마다 저절로 남는 백업은 DB 하나입니다. 학생 이름·기록이 들어 있으니 내려받은 파일은 본인이 보관합니다.
- 되살리기 전에는 지금 자료를 data/backups 에 먼저 남깁니다(최근 5개).
- 비밀값 지우기는 이 PC 의 config.json 에서 키·토큰과 평가 클라우드 로그인을 비웁니다(드라이브 복구 키는 지우지 않음 — 지우면 드라이브 자료를 못 엽니다).

0.6.x 내 자료 관리 보강(공유 준비 ①):
- 무엇이 몇 개, 어디(이 PC 의 data 폴더)에 있는지 한눈에.
- 날마다 자동 백업(data/backups/auto-YYYYMMDD.db, 최근 7일) — 예약 수집 반복(scheduler.py)이 하루 한 번 만듦.
- 저장된 백업(자동·되살리기 전·정리 전) 목록에서 바로 되살리기.
- 지난 학년도 학생 자료(조퇴·외출증, 결석계, 출석부 표시, 상담 기록) 지우기 — 지우기 전에 반드시 백업을 남기고 그 이름을 돌려줌(되돌리기).
"""

import re
import shutil
import sqlite3
from datetime import date, datetime
from pathlib import Path

from . import dbhealth, dbread, fullbackup, rosteryears, schoolyear
from .config import SECRET_KEYS

KEEP_BEFORE_RESTORE = 5
KEEP_AUTO = 7          # 자동 백업은 최근 7일
KEEP_BEFORE_CLEAN = 5
KEEP_BEFORE_ROSTER = 5
BACKUP_NAME = re.compile(r"^(auto|before-restore|before-clean|before-roster)-[0-9-]+\.db$")
BACKUP_KINDS = {"auto": "자동 백업", "before-restore": "되살리기 전", "before-clean": "학년도 정리 전", "before-roster": "명단 바꾸기 전"}
# 학년도 끝에 지울 수 있는 학생 자료: (표, 날짜 칸, 화면 이름). 학생 명단·수신함·일정·평가는 여기서 지우지 않음
YEAR_TABLES = (("passes", "date", "조퇴·외출증"), ("absences", "start_date", "결석계"),
               ("attendance_marks", "date", "출석부 표시"), ("class_counsel", "date", "상담 기록"))
ROSTER_LABEL = "지난 전체 명렬"
ARCHIVE_LABEL = "보관한 학급 자료"   # 명단을 바꾸기 전 메모·자리·제출물(class_archive)
today = date.today   # 시험에서 바꿔 끼움
# 드라이브 복구 키·구글 로그인 정보는 지우면 자료를 못 열거나 다시 로그인해야 하므로 '비밀값 지우기'에서 뺌
KEEP_SECRETS = {"gdrive_token", "gdrive_passphrase", "gdrive_client_secret"}
CLEARABLE = sorted(SECRET_KEYS - KEEP_SECRETS)
SECRET_LABELS = {
    "telegram_token": "텔레그램 봇 토큰", "neis_key": "나이스 인증키", "ai_openai_key": "OpenAI 키",
    "ai_anthropic_key": "Claude 키", "ai_gemini_key": "Gemini 키", "ai_compat_key": "OpenAI 호환 키",
    "gcal_ical_url": "구글 캘린더 주소", "gcal_push_url": "구글 캘린더 올리기 주소", "gcal_push_key": "구글 캘린더 올리기 키",
    "capture_key": "브라우저 연결 키", "evalcloud_token": "평가 클라우드 로그인",
}
EXPECTED_TABLES = ("meta", "students", "items")


class MyDataError(Exception):
    pass


class DamagedError(MyDataError):
    """지금 자료 파일이 상해 온전한 백업을 만들 수 없음."""
    def __init__(self):
        super().__init__(dbhealth.MESSAGE)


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
        ("업무 기록(학생 명단·출결·받은 자료·일정)", ["desk.db", "desk.db-wal", "desk.db-shm"]),
        ("만든 문서·받은 파일", ["documents", "hwpedit_versions", "attachments", "received", "uploads"]),
        ("사용 기록(로그)", ["logs"]),
        ("되돌리기용 백업", ["backups", "cloud-backups"]),
        ("교육과정 백업", ["curriculum-backups"]),
        ("채점 답안 그림", ["exam-img"]),   # 평가 앱 옮기기 M3-1(지운 그림 7일 보관 포함)
        ("차시 슬라이드 그림", ["lesson-slides"]),
        ("교과서 사본", ["books"]),   # 이 PC 에만, 백업·드라이브에 안 들어감(desk/bookread.py)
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

    counts = {"학생": count("SELECT COUNT(*) AS n FROM students")}
    for table, _col, label in YEAR_TABLES:
        counts[label] = count(f"SELECT COUNT(*) AS n FROM {table}")
    counts["받은 자료"] = count("SELECT COUNT(*) AS n FROM items")
    counts["일정"] = count("SELECT COUNT(*) AS n FROM events")
    counts["채점 자료"] = count("SELECT COUNT(*) AS n FROM exam_kv WHERE kind = 'json'")
    return {"groups": rows, "total": sum(r["bytes"] for r in rows), "folder": str(d),
            "in_backup": in_backup(d), "books": _size(d / "books"),
            "counts": counts, "backups": saved_backups(config), "years": past_years(db),
            "secrets": [{"key": k, "label": SECRET_LABELS.get(k, k)} for k in CLEARABLE]}


def in_backup(data_dir):
    """백업 파일에 업무 기록과 함께 담기는 자료 가운데 이 PC 에 있는 것. [{label, bytes}]"""
    rows = [{"label": label, "bytes": sum(_size(data_dir / n) for n in names)} for label, names in fullbackup.FOLDERS]
    return [r for r in rows if r["bytes"]]


def backup_file(db, config):
    """모두 담은 백업 파일(.zip)을 data 안에 만들어 (경로, 내려받을 이름). 다 보낸 뒤 지우는 것은 부른 쪽."""
    try:
        return fullbackup.make(db, config)
    except fullbackup.FullBackupError as e:
        raise MyDataError(str(e))


def _save_copy(db, config, prefix, keep, stamp=None, group=None):
    """data/backups/<prefix>-<시각>.db 로 지금 자료를 남기고, 같은 종류는 온전한 것으로 최근 keep 개만 둠. 파일 이름을 돌려줌.
    지금 자료가 상했으면 백업으로 남기지 않고 DamagedError (온전한 백업을 밀어내지 않게, 2026-12-25)."""
    folder = config.data_dir / "backups"
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"{prefix}-{stamp or datetime.now().strftime('%Y%m%d-%H%M%S')}.db"
    while out.exists() and not stamp:   # 같은 초에 또 남겨도 앞 백업을 덮지 않게
        out = out.with_name(f"{out.stem}-2.db")
    tmp = out.with_suffix(".tmp")
    try:
        try:
            dbread.backup_to(db, tmp)
        except sqlite3.DatabaseError as e:
            if not _is_broken(e):
                raise
            raise DamagedError()
        if dbhealth.problem(tmp):
            raise DamagedError()
        tmp.replace(out)   # 다 쓴 뒤에만 이름을 붙여 반쯤 쓴 백업이 목록에 보이지 않게
    except DamagedError:
        dbhealth.mark(config.data_dir)
        raise
    finally:
        tmp.unlink(missing_ok=True)
    _prune(folder, f"{group or prefix}-*.db", keep, out.name)
    return out.name


def save_before_roster(db, config):
    """명단을 바꿔 학급 자료를 옮기기 전(desk/rosterchange.py)."""
    return _save_copy(db, config, "before-roster", KEEP_BEFORE_ROSTER)


def _prune(folder, pattern, keep, fresh):
    """새것부터 온전한 백업이 keep 개 모이면 그보다 옛것을 지움. 상한 백업은 개수에 안 넣음(온전한 옛 백업이 남게)."""
    files = sorted(folder.glob(pattern), key=lambda f: (f.stat().st_mtime, f.name), reverse=True)
    if len(files) <= keep:
        return
    good = 0
    for p in files:
        try:
            if good >= keep:
                p.unlink()
                shutil.rmtree(p.with_name(f"{p.stem}.files"), ignore_errors=True)
            elif p.name == fresh or not dbhealth.problem(p):
                good += 1
        except (OSError, sqlite3.Error):
            pass


def _is_broken(error):
    from .safestart import is_broken   # safestart 가 이 파일을 불러서 여기서 부름
    return is_broken(error)


def _keep_current(db, config):
    """되살리기 전 지금 자료를 남김. 상한 자료면 되살릴 백업이 아니므로 목록에 없는 damaged-<시각>.db 로 따로."""
    try:
        return _save_copy(db, config, "before-restore", KEEP_BEFORE_RESTORE)
    except DamagedError:
        name = f"damaged-{datetime.now():%Y%m%d-%H%M%S}.db"
        out = config.data_dir / "backups" / name
        with db.lock:   # 상한 파일은 백업 기능이 멈출 수 있어 파일째 복사(곁 파일 -wal 도)
            for tail in ("", "-wal"):
                src = Path(db.read.path + tail)
                if src.is_file():
                    shutil.copyfile(src, f"{out}{tail}")
        return name


def saved_backups(config):
    """data/backups 의 백업 목록(새것부터). 이름은 앱이 붙인 것만."""
    folder = config.data_dir / "backups"
    out = []
    try:
        files = [p for p in folder.iterdir() if p.is_file() and BACKUP_NAME.match(p.name)]
    except OSError:
        return out
    for p in files:
        try:
            st = p.stat()
        except OSError:
            continue
        kind = next(k for k in sorted(BACKUP_KINDS, key=len, reverse=True) if p.name.startswith(k + "-"))
        out.append((st.st_mtime, {"name": p.name, "kind": BACKUP_KINDS[kind], "bytes": st.st_size,
                                  "at": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M")}))
    return [b for _t, b in sorted(out, key=lambda x: (x[0], x[1]["name"]), reverse=True)]


def auto_backup(db, config, now=None):
    """하루 한 번 자동 백업. 오늘 것이 이미 있으면 아무것도 안 함. 만든 파일 이름(없으면 None)."""
    now = now or datetime.now()
    day = now.strftime("%Y%m%d")
    if (config.data_dir / "backups" / f"auto-{day}.db").exists():
        return None
    if dbhealth.checked_today(config.data_dir, now):
        return None
    try:
        if not db.one("SELECT COUNT(*) AS n FROM students")["n"] and not db.one("SELECT COUNT(*) AS n FROM items")["n"]:
            return None   # 아직 자료가 없는 새 설치는 빈 백업을 만들지 않음
        name = _save_copy(db, config, "auto", KEEP_AUTO, stamp=day)
    except DamagedError:
        dbhealth.mark(config.data_dir, now)
        return None
    except sqlite3.Error as e:
        if _is_broken(e):
            dbhealth.mark(config.data_dir, now)
        return None
    dbhealth.clear(config.data_dir)
    return name


def restore_saved(db, config, name):
    """data/backups 안 백업으로 되살리기(지우기 되돌리기·자동 백업). 되살리기 전 자료를 남긴 파일 이름."""
    if not isinstance(name, str) or not BACKUP_NAME.match(name):
        raise MyDataError("백업 이름이 맞지 않습니다")
    path = config.data_dir / "backups" / name
    if not path.is_file():
        raise MyDataError("그 백업 파일이 없습니다")
    if path.with_name(f"{path.stem}.files").is_dir():   # 모두 담은 백업으로 되살리기 전에 남긴 것: 파일·설정까지 되돌림
        try:
            return fullbackup.restore_kept(db, config, path, *_parts(db, config))
        except fullbackup.FullBackupError as e:
            raise MyDataError(str(e))
    return restore(db, config, path)


def _school_year(d):
    return schoolyear.of(d)


def current_year():
    return _school_year(today().isoformat())


def past_years(db):
    """지난 학년도(올해 3월 1일 전)별 학생 자료 개수. [{year, counts: {이름: 개수}, total}] 옛것부터."""
    start = f"{current_year()}-03-01"
    years = {}
    for table, col, label in YEAR_TABLES:
        try:
            rows = db.query(f"SELECT {col} AS d FROM {table} WHERE {col} < ? AND {col} >= '1900'", (start,))
        except sqlite3.Error:
            continue
        for r in rows:
            try:
                sy = _school_year(r["d"])
            except (TypeError, ValueError):
                continue
            c = years.setdefault(sy, {})
            c[label] = c.get(label, 0) + 1
    for r in db.query("SELECT year, COUNT(*) AS n FROM class_archive WHERE kind != 'lesson' AND year < ? GROUP BY year", (current_year(),)):
        years.setdefault(r["year"], {})[ARCHIVE_LABEL] = r["n"]
    for y, n in rosteryears.count_past(db, current_year()).items():
        years.setdefault(y, {})[ROSTER_LABEL] = n
    return [{"year": y, "counts": c, "total": sum(c.values())} for y, c in sorted(years.items())]


def clean_year(db, config, year):
    """지난 학년도 하나의 학생 자료를 지움. 먼저 백업을 남김. {deleted: {이름: 개수}, kept: 백업 이름}."""
    if not isinstance(year, int) or isinstance(year, bool):
        raise MyDataError("학년도를 다시 골라 주세요")
    if year >= current_year():
        raise MyDataError(f"{current_year()}학년도(올해) 자료는 지울 수 없습니다. 지난 학년도만 정리해요")
    lo, hi = f"{year}-03-01", f"{year + 1}-03-01"
    kept = _save_copy(db, config, f"before-clean-{year}", KEEP_BEFORE_CLEAN, group="before-clean")
    deleted = {}
    with db.lock, db.conn:
        for table, col, label in YEAR_TABLES:
            cur = db.conn.execute(f"DELETE FROM {table} WHERE {col} >= ? AND {col} < ?", (lo, hi))
            if cur.rowcount:
                deleted[label] = cur.rowcount
        cur = db.conn.execute("DELETE FROM class_archive WHERE kind != 'lesson' AND year = ?", (year,))   # 진도 ✓ 에는 학생 정보가 없음
        if cur.rowcount:
            deleted[ARCHIVE_LABEL] = cur.rowcount
        n = rosteryears.drop_year(db.conn, year)
        if n:
            deleted[ROSTER_LABEL] = n
        db.conn.execute("DELETE FROM undo_log WHERE kind = 'attendance'")   # 지운 출결이 되돌리기 기록에 남지 않게
    db.read.scrub()   # 지운 학생 자료가 -wal 파일에 남지 않게
    return {"deleted": deleted, "kept": kept}


def restore(db, config, path):
    """백업 파일로 지금 자료를 통째로 바꿈. 먼저 검사하고, 바꾸기 전 자료를 남김. 남긴 파일 이름을 돌려줌.
    .zip 은 파일·설정까지(desk/fullbackup.py), 예전 .db 는 업무 기록만."""
    try:
        if fullbackup.is_zip(path):
            return fullbackup.restore(db, config, path, *_parts(db, config))
    except fullbackup.FullBackupError as e:
        raise MyDataError(str(e))
    _check_db(path)
    kept = _keep_current(db, config)
    _swap_db(db, config, path)
    return kept


def _parts(db, config):
    """fullbackup 에 넘기는 DB 쪽 일 셋: 검사 · 지금 것 남기기 · 바꾸기."""
    return _check_db, lambda: _keep_current(db, config), lambda path: _swap_db(db, config, path)


def _check_db(path):
    with open(path, "rb") as f:
        if f.read(16) != b"SQLite format 3\x00":
            raise MyDataError("업무 데스크 백업 파일이 아닙니다")
    src = sqlite3.connect(str(path))
    try:
        if src.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise MyDataError("백업 파일이 손상되었습니다")
        names = {r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    except sqlite3.DatabaseError:
        raise MyDataError("백업 파일을 읽을 수 없습니다")
    finally:
        src.close()
    if not set(EXPECTED_TABLES) <= names:
        raise MyDataError("업무 데스크 백업 파일이 아닙니다")


def _swap_db(db, config, path):
    """검사한 DB 파일로 열려 있는 DB 를 바꿈."""
    src = sqlite3.connect(str(path))
    try:
        with db.read.hold_all():   # 바꾸는 동안 읽기 연결도 멈춤(반쯤 바뀐 자료를 보이지 않게)
            src.backup(db.conn)
            db.refresh_schema()   # 예전 버전 백업이면 새 칸을 더함
    finally:
        src.close()
    dbhealth.clear(config.data_dir)
    from . import examstore, folderdoc
    folderdoc.forget_cache(db)
    # 되살린 DB 는 그 뒤에 넣은 채점 그림을 모름 → 한동안 그림 정리를 멈추고, 가리키는 그림이 휴지통에 있으면 제자리로
    examstore.hold(config.data_dir)
    examstore.bring_back(db, config.data_dir)


def clear_secrets(config, keys=None):
    """고른(없으면 전부) 비밀값을 비움. 지운 키 목록."""
    want = set(CLEARABLE if not keys else keys) & set(CLEARABLE)
    done = []
    for k in sorted(want):
        if config[k]:
            config.set_value(k, "")
            done.append(k)
    if "evalcloud_token" in done:   # 누구 계정인지도 남기지 않음(클라우드에 올린 평가·답은 그대로)
        for k in ("evalcloud_email", "evalcloud_uid"):
            config.set_value(k, "")
    return done
