"""desk.db 를 WAL 로 켜고, 쓰기 잠금이 바쁠 때만 따로 읽는다 (12번 DB 연결 나누기, 2026-12-11 선생님 "진행").

왜: 연결 하나를 잠금(db.lock)으로 나눠 쓰면 수집·색인·백업이 잠금을 쥔 동안 화면의 읽기도 기다린다.
WAL 에서는 쓰는 중에도 다른 연결이 '마지막으로 저장된 자료'를 읽을 수 있다.

지키는 것:
- 잠금이 비어 있으면 지금과 똑같이 쓰기 연결(db.conn)로 읽는다. 다른 스레드가 잠금을 쥐고 있을 때만,
  순수 SELECT 를 잠깐 연 읽기 전용(query_only) 연결로 읽고 바로 닫는다(파일을 쥔 채 남지 않게, 윈도우 시험 정리도 그대로).
- 잠금을 쥔 스레드(자기 거래 안)는 RLock 이라 바로 들어가 자기 쓰기를 본다.
- 쓰기는 지금처럼 연결 하나·잠금 하나. cloudsync·gcal 이 보는 conn.total_changes 도 그대로 맞다.
- 따로 읽다 오류가 나면(표가 아직 없음 등) 잠금을 기다려 예전 길로 다시 읽는다.
- 자료를 통째로 바꾸는 동안(되살리기·드라이브에서 받기)은 따로 읽지 않는다(hold_all).
- 지운 자료가 -wal 파일에 오래 남지 않게(secure_delete 의 뜻) 자료 지우기·투표 뒤·닫을 때·10분마다 scrub(TRUNCATE checkpoint).
- 백업 사본(.db)은 journal_mode=DELETE 로 바꿔 파일 하나로 온전하게(옛 판·다른 PC 에서 열어도 -wal 없이).
- 메모리 DB·WAL 을 못 켜는 폴더(네트워크 드라이브 등)면 예전처럼 한 연결로만.
"""
import sqlite3
import threading
from contextlib import contextmanager

JOURNAL_LIMIT = 4 * 1024 * 1024   # 체크포인트 뒤 -wal 파일을 이만큼까지 줄임
SCRUB_EVERY = 600                 # 초. 스케줄러가 이 간격으로 scrub


def enable_wal(conn):
    """WAL 을 켬. 켜졌으면 True (메모리 DB·못 켜는 곳은 False 로 예전 방식)."""
    try:
        mode = conn.execute("PRAGMA journal_mode = WAL").fetchone()[0]
        if str(mode).lower() != "wal":
            return False
        conn.execute(f"PRAGMA journal_size_limit = {JOURNAL_LIMIT}")
        return True
    except sqlite3.Error:
        return False


def is_plain_select(sql):
    return sql.lstrip().upper().startswith("SELECT")


class ReadSide:
    """DB 에 붙는 읽기 쪽. db.query 는 모두 query() 로 온다."""

    def __init__(self, db, path):
        self.db, self.path = db, str(path)
        self.wal = enable_wal(db.conn)
        self.replacing = threading.Event()
        self.side_reads = 0   # 잠금을 기다리지 않고 따로 읽은 횟수(시험·진단용)

    def query(self, sql, args=()):
        lock = self.db.lock
        if self.wal and is_plain_select(sql):
            if not lock.acquire(blocking=False):   # 다른 스레드가 쓰는 중 → 저장된 자료를 따로 읽음
                rows = self._side_read(sql, args)
                if rows is not None:
                    return rows
                lock.acquire()
        else:
            lock.acquire()
        try:
            return [dict(r) for r in self.db.conn.execute(sql, args).fetchall()]
        finally:
            lock.release()

    def _side_read(self, sql, args):
        if self.replacing.is_set():
            return None
        try:
            conn = sqlite3.connect(self.path, timeout=1)
        except sqlite3.Error:
            return None
        try:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA query_only = ON")
            rows = [dict(r) for r in conn.execute(sql, args).fetchall()]
            self.side_reads += 1
            return rows
        except sqlite3.Error:
            return None
        finally:
            conn.close()

    @contextmanager
    def hold_all(self):
        """자료를 통째로 바꾸는 동안 따로 읽기도 멈춤(반쯤 바뀐 자료를 보이지 않게)."""
        with self.db.lock:
            self.replacing.set()
            try:
                yield
            finally:
                self.replacing.clear()

    def scrub(self):
        """-wal 의 지난 자료 조각을 본 파일에 옮기고 -wal 을 비움. 바쁘면(누가 읽는 중) False, 다음에."""
        if not self.wal:
            return False
        try:
            with self.db.lock:
                busy = self.db.conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]
            return not busy
        except sqlite3.Error:
            return False

    def close(self):
        self.scrub()


def backup_to(db, path):
    """지금 자료를 path 에 일관된 사본으로(백업 API). 사본은 rollback 저널(파일 하나)로 둔다."""
    out = sqlite3.connect(str(path))
    try:
        with db.lock:
            db.conn.backup(out)
            changes = db.conn.total_changes
        out.execute("PRAGMA journal_mode = DELETE")
    finally:
        out.close()
    return changes


def forget_schemas(db):
    """자료를 통째로 바꾼 뒤: 기능 파일들이 남긴 '표를 이미 만들었음' 표시(_lessons_schema 등)를 지움.
    그 표가 생기기 전 자료로 바꿨으면 다음에 쓸 때 다시 만들어야 하므로 (12-23, 옛 백업 뒤 수업 화면 500)."""
    for name in [k for k in vars(db) if k.startswith("_") and k.endswith("_schema")]:
        delattr(db, name)
