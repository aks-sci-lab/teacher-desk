"""업데이트하려고 끌 때 꼭 꺼지게: 어디서 오래 걸리는지 적고, 시간이 지나면 기다리지 않고 끝냄 (2027-01-02).

업데이트 창은 업무 데스크가 꺼져야 파일을 바꾼다(updater.build_script). 끄는 길에는 드라이브에 마지막 자료 올리기처럼
인터넷을 기다리는 일이 있고, 뒤에서 답을 기다리는 AI 일도 프로그램이 끝나는 것을 붙잡는다 → 학교 PC 에서
'업무 데스크가 꺼지지 않아' 업데이트가 멈춤(1-1). 자료(desk.db)는 저장할 때마다 바로 적히므로 여기서 끝내도 잃지 않는다.
"""

import os
import threading
import time
from datetime import datetime

LIMIT = 40        # 업데이트를 누른 뒤 이만큼 지나면 바로 끝냄 (업데이트 창이 기다리는 시간보다 짧게)
AFTER_CLOSE = 3   # 자료 파일까지 닫은 뒤에는 이만큼만 더 기다림
SLOW = 5          # 이보다 오래 걸린 단계는 기록에 남김
CLOUD_WAIT = 15   # 드라이브에 마침 올리는 중이면 이만큼만 기다림


def cloud_later(sync):
    """업데이트하려고 끌 때의 cloudsync.Sync.shutdown: 곧 이 PC 에서 다시 켜지므로 인터넷을 기다리지 않음.
    못 올린 것이 있다고만 적어 두면 켠 뒤 1분쯤에 올림. 드라이브 잠금은 그대로 둬서 그 사이 다른 PC 가 옛 자료로 쓰지 않음."""
    sync.stop()
    got = sync.lock.acquire(timeout=CLOUD_WAIT)
    try:
        if sync.mode in ("ok", "error", "starting"):
            sync.state["dirty"] = sync.dirty()
            sync._save()
    finally:
        if got:
            sync.lock.release()


class Closing:
    def __init__(self, log_path, limit=LIMIT, after=AFTER_CLOSE, leave=os._exit):
        self.log_path, self.limit, self.after, self.leave = log_path, limit, after, leave
        self.updating = False
        self.name, self.since, self.deadline = "화면 연결 닫기", time.monotonic(), None

    def note(self, text):
        """업데이트 창과 같은 기록(data/update.log)에 한 줄."""
        try:
            with open(self.log_path, "a", encoding="utf-8") as f:
                f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {text}\n")
        except OSError:
            pass

    def begin(self):
        """업데이트 창을 띄운 바로 뒤에 부름: 이때부터 시간을 잼."""
        if self.updating:
            return
        self.since = time.monotonic()
        self.deadline = self.since + self.limit
        self.updating = True
        threading.Thread(target=self._watch, name="closing", daemon=True).start()

    def step(self, name):
        """끄는 단계가 바뀔 때마다. 앞 단계가 오래 걸렸으면 적음."""
        now = time.monotonic()
        if self.updating and now - self.since >= SLOW:
            self.note(f"끄는 데 오래 걸린 일: {self.name} {now - self.since:.0f}초")
        self.name, self.since = name, now

    def closed(self):
        """자료 파일까지 다 닫음 → 남은 것은 뒤에서 답을 기다리는 일뿐이라 잠깐만 더 기다림."""
        self.step("뒤에서 하던 일 기다리기")
        if self.updating:
            self.deadline = min(self.deadline, time.monotonic() + self.after)

    def _watch(self):
        while time.monotonic() < self.deadline:
            time.sleep(0.2)
        self.note(f"'{self.name}'을(를) 더 기다리지 않고 업무 데스크를 끝냈습니다.")
        self.leave(0)
