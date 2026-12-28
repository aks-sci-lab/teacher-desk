"""업무 폴더 읽기 저절로 시작 (12-09 선생님 결정 라 '업무 폴더를 정하면 읽기를 저절로').

업무 폴더를 정했는데 아직 한 번도 읽지 않았으면(또는 다른 폴더로 바꿨으면) 뒤에서 읽기(색인)를 시작합니다.
AI 요약은 하지 않습니다 (지금처럼 선생님이 고를 때만). 다른 문서 작업·파일 옮기기 중이면 기다렸다가 다음에.
읽기는 folderdoc.Job 하나로만 (화면·텔레그램과 같은 작업, 한 번에 하나).
이미 읽은 폴더는 folderfresh.EVERY 초마다 새로 생기거나 바뀐 파일만 읽음 (12-28, [다시 읽기]를 안 눌러도 추천·찾기에 나오게).
"""

import threading
import time

from . import applog, folderfresh
from .config import folder_on

FIRST_WAIT = 90      # 켠 뒤 화면·수집이 먼저 자리 잡도록 (초)
CHECK_EVERY = 60     # 폴더를 정하는 것을 기다리는 간격 (초)


def needs_index(db, config):
    """읽기를 시작해야 하면 그 폴더 경로, 아니면 None."""
    from pathlib import Path
    from .folderdoc import ensure_schema
    if not folder_on(config):
        return None
    folder = Path(config["folderdoc_folder"])
    if not folder.is_dir():
        return None
    ensure_schema(db)
    if db.one("SELECT 1 FROM folder_files WHERE folder = ? LIMIT 1", (str(folder),)):
        return None   # 이미 읽은 폴더 — 새 파일은 folderfresh 가 읽음
    return str(folder)


class AutoIndex:
    def __init__(self, db, config, job, hold=None):
        self.db, self.config, self.job = db, config, job
        self.hold = hold or (lambda: False)   # 파일을 옮기는 동안은 쉼
        self.stop_event = threading.Event()
        self.thread = None
        self.fresh_at = None  # 새 파일을 마지막으로 살펴본 때
        self.tried = set()   # 켠 동안 폴더마다 한 번만 (읽다가 실패해도 1분마다 다시 돌지 않게 — 그때는 [다시 읽기])

    def check(self):
        """한 번 살펴보고 시작했으면 True (시험에서 바로 부름)."""
        folder = needs_index(self.db, self.config)
        if not folder or folder in self.tried or self.job.busy() or self.hold():
            return False
        self.tried.add(folder)
        self.job.start_index(with_ai=False)
        self.db.log("업무 폴더를 아직 읽지 않아 저절로 읽기 시작 (AI 요약 없이)")
        return True

    def fresh(self):
        """이미 읽은 폴더의 새 파일 읽기 (때가 안 됐거나 다른 일을 하는 중이면 None)."""
        from .folderdoc import low_priority
        folder = self.config["folderdoc_folder"]
        if not folder or not folder_on(self.config) or self.job.busy() or self.hold():
            return None
        if self.fresh_at is not None and time.monotonic() - self.fresh_at < folderfresh.EVERY:
            return None
        self.fresh_at = time.monotonic()
        with low_priority():
            return folderfresh.catch_up(self.db, folder,
                                        stop=lambda: self.stop_event.is_set() or bool(self.job.busy()) or self.hold())

    def _loop(self):
        if self.stop_event.wait(FIRST_WAIT):
            return
        while not self.stop_event.is_set():
            try:
                if not self.check():
                    self.fresh()
            except Exception as e:   # 폴더 문제로 앱이 멈추지 않게 — 다음 번에 다시
                applog.exception("folderauto", "업무 폴더 저절로 읽기", e)
            if self.stop_event.wait(CHECK_EVERY):
                return

    def start(self):
        self.thread = threading.Thread(target=self._loop, name="folder-auto-index", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
