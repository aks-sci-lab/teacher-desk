"""실시간 감시: 쿨메신저 쪽지 파일과 에듀파인·받은 파일 폴더가 바뀌면 바로 수집합니다.

윈도우 표준 기능만 쓰려고 몇 초마다 파일의 '바뀐 시각·크기'만 살펴봅니다 (내용은 읽지 않아 가볍습니다).
바뀐 것을 보면 한 번 더 기다려 저장이 끝난 것을 확인한 뒤 수집합니다 (내려받는 중인 파일을 읽지 않게).
9·12·15시 예약 수집은 혹시 놓친 것을 잡는 보조로 그대로 둡니다.
"""

import os
import threading

from . import applog, coolmsg, examlock
from .fileorg import EXCLUDED_DIRS
from .docs import SUPPORTED

MAX_FILES = 5000
capped = set()   # 한도(MAX_FILES)에 닿은 폴더 (기록은 한 번만)


def _stat(p):
    try:
        st = os.stat(p)
        return (str(p), st.st_mtime_ns, st.st_size)
    except OSError:
        return (str(p), None, None)


def _folder(folder):
    """os.walk 와 같은 차례·같은 건너뛰기로, 파일마다 os.stat 대신 폴더 목록의 정보(DirEntry.stat)를 씀 (20초마다라 가볍게)."""
    out = []

    def walk(top):
        try:
            with os.scandir(top) as it:
                entries = list(it)
        except OSError:
            return False
        subdirs = []
        for e in entries:
            try:
                is_dir = e.is_dir()
            except OSError:
                is_dir = False
            if is_dir:
                if not e.name.startswith(".") and e.name not in EXCLUDED_DIRS and not examlock.is_locked_dir_name(e.name):
                    subdirs.append(e)
            elif not e.name.startswith(("~$", ".")) and os.path.splitext(e.name)[1].lower() in SUPPORTED:
                try:
                    st = e.stat()
                    out.append((e.path, st.st_mtime_ns, st.st_size))
                except OSError:
                    out.append((e.path, None, None))
                if len(out) >= MAX_FILES:
                    return True
        for d in subdirs:
            try:
                if d.is_symlink():   # os.walk 처럼 바로 가기 폴더 안으로는 들어가지 않음
                    continue
            except OSError:
                continue
            if walk(d.path):
                return True
        return False

    if walk(folder) and folder not in capped:   # 한도에 닿으면 한 번만 기록 (새 파일을 모른 채 놓치지 않게)
        capped.add(folder)
        applog.event("watch", f"실시간 감시: 파일이 {MAX_FILES}개를 넘어 나머지는 예약 수집 때만 봅니다", "warn")
    return out


def signature(config):
    """감시하는 파일들의 (경로, 바뀐 시각, 크기) 모음. 같으면 바뀐 것이 없음."""
    sig = []
    if config["coolmessenger_name"] or config["coolmessenger_path"]:
        try:
            p = coolmsg.resolve(config["coolmessenger_name"], config["coolmessenger_path"])
            sig += [_stat(p), _stat(str(p) + "-wal")]  # 최근 쪽지는 -wal 에 먼저 쌓일 수 있음
        except coolmsg.CoolError:
            pass
    for key in ("edufine_folder", "coolmessenger_folder"):
        if config[key]:
            sig += sorted(_folder(config[key]))
    return tuple(sig)


class Watcher:
    def __init__(self, db, config, collector, interval=None, hold=None):
        self.db, self.config, self.collector = db, config, collector
        self.hold = hold      # 0.6.39 참이면 쉼: 파일 정리가 파일을 옮기는 중 (반쯤 옮긴 모습을 수집하지 않게)
        self.interval = interval or max(5, int(config.get("watch_interval", 20) or 20))   # 기본값은 config.py 와 같게
        self.stop_event = threading.Event()
        self.thread = None
        self.last = None      # 마지막으로 수집한 때의 모습
        self.pending = None   # 바뀐 것을 처음 본 모습 (한 번 더 같으면 수집)
        self.runs = 0

    @property
    def enabled(self):
        return bool(self.config.get("watch_enabled", True))

    def tick(self):
        """한 번 살펴보기. 수집했으면 그 결과, 아니면 None."""
        if not self.enabled:
            self.last = self.pending = None
            return None
        if self.hold and self.hold():
            # 학교 PC 에서 1,100여 개를 옮기는 사이 감시가 수집을 시작해 55초 걸렸음.
            # 옮기기가 끝나면 경로를 바꿔 두므로, 끝난 뒤 한 번 수집하면 다시 읽을 것이 거의 없음.
            self.pending = None
            return None
        sig = signature(self.config)
        if self.last is None:          # 켠 직후에는 지금 모습을 기준으로 (밀린 것은 예약 수집이 처리)
            self.last = sig
            return None
        if sig == self.last:
            self.pending = None
            return None
        if sig != self.pending:        # 바뀐 것을 처음 봄 → 저장이 끝나길 한 번 기다림
            self.pending = sig
            return None
        stats = self.collector.run("watch")
        if stats.get("busy"):
            return None                # 다른 수집 중 → 다음에 다시
        self.last = signature(self.config)
        self.pending = None
        self.runs += 1
        return stats

    def loop(self):
        while not self.stop_event.is_set():
            try:
                self.tick()
            except Exception as e:  # 감시가 멈추지 않게 기록만
                self.db.log(f"실시간 감시 오류: {e}", "error")
            self.stop_event.wait(self.interval)

    def start(self):
        self.thread = threading.Thread(target=self.loop, name="watcher", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
