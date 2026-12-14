"""정해진 시각(기본 9시·12시·15시)에 수집을 실행합니다.

PC 가 꺼져 있어 시각을 놓쳤으면, 켜진 뒤 그날 밀린 수집을 한 번만 실행합니다.
"""

import json
import threading
import time
from datetime import datetime, timedelta

from . import applog, dbread

RUNS_KEEP_DAYS = 90   # 수집 기록(runs)은 90일만 남김 (실시간 감시로 하루에도 여러 줄씩 쌓임)
REPEAT_EVERY = 180    # 같은 오류가 이어지면 이만큼마다 한 번만 기록 (20초 간격이면 한 시간에 한 줄)


def slot_key(day, hhmm):
    return f"{day.isoformat()} {hhmm}"


def due_slots(now, times, done_keys):
    """지금까지 지났지만 아직 실행하지 않은 오늘의 시각들."""
    today = now.date()
    cur = now.strftime("%H:%M")
    return [slot_key(today, t) for t in times if t <= cur and slot_key(today, t) not in done_keys]


def next_slot(now, times):
    cur = now.strftime("%H:%M")
    for t in sorted(times):
        if t > cur:
            return f"오늘 {t}"
    return f"내일 {sorted(times)[0]}" if times else None


def prune_runs(db, now=None, days=RUNS_KEEP_DAYS):
    """오래된 수집 기록을 지움. 지운 줄 수."""
    cut = ((now or datetime.now()) - timedelta(days=days)).strftime("%Y-%m-%d")
    with db.lock, db.conn:
        return db.conn.execute("DELETE FROM runs WHERE started_at < ?", (cut,)).rowcount


class Scheduler:
    def __init__(self, db, config, collector, interval=20):
        self.db, self.config, self.collector, self.interval = db, config, collector, interval
        self.stop_event = threading.Event()
        self.thread = None
        self.pruned_day = None
        self.scrubbed = 0.0
        self.failing = {}   # 일 이름 → (마지막 오류 글, 이어진 횟수)

    def done_keys(self, day):
        keys = set()
        for r in self.db.query("SELECT slot_keys FROM runs WHERE started_at >= ?", (day.isoformat(),)):
            keys.update(json.loads(r["slot_keys"] or "[]"))
        return keys

    def tick(self, now=None):
        now = now or datetime.now()
        due = due_slots(now, self.config["collect_times"], self.done_keys(now.date()))
        if due:
            # 밀린 시각이 여러 개여도 한 번만 수집 (모두 처리한 것으로 기록)
            return self.collector.run("schedule", due)
        return None

    def daily_backup(self, now=None):
        """내 자료 자동 백업(하루 한 번, data/backups/auto-날짜.db, 최근 7일). 오늘 것이 있으면 아무것도 안 함."""
        from . import mydata
        return mydata.auto_backup(self.db, self.config, now)

    def note(self, message, level="info"):
        """기록 남기기. 기록마저 실패해도(DB 잠김·디스크 가득) 배경 일이 끝나지 않게 삼킴 — 전에는 여기서 스레드가 끝나 예약 수집이 멈췄다."""
        try:
            self.db.log(message, level)
        except Exception as e:
            try:
                applog.event("기록", f"{message} (기록 실패: {e})", level)
            except Exception:
                pass

    def step(self, what, job):
        """배경 일 하나. 실패해도 다음 일·다음 차례가 이어지게 기록만. 같은 오류가 이어지면 처음과 REPEAT_EVERY 번째마다만 적음(기록 500줄이 한 오류로 차지 않게)."""
        try:
            job()
            self.failing.pop(what, None)
        except Exception as e:
            text = f"{what} 오류: {e}"
            n = self.failing[what][1] + 1 if self.failing.get(what, ("",))[0] == text else 1
            self.failing[what] = (text, n)
            if n == 1 or n % REPEAT_EVERY == 0:
                self.note(text if n == 1 else f"{text} (같은 오류 {n}번째)", "error")

    def backup_step(self):
        if self.daily_backup():
            self.note("내 자료: 오늘 자동 백업을 남김")

    def scrub_step(self):
        if time.monotonic() - self.scrubbed >= dbread.SCRUB_EVERY:   # 12번: -wal 의 지난 조각을 주기적으로 비움
            self.scrubbed = time.monotonic()
            self.db.read.scrub()

    def prune_step(self):
        if self.pruned_day != datetime.now().date():   # 하루 한 번
            self.pruned_day = datetime.now().date()
            prune_runs(self.db)

    def once(self):
        self.step("예약 수집", self.tick)
        self.step("자동 백업", self.backup_step)   # 백업이 안 돼도 수집은 계속
        self.step("자료 정리(WAL)", self.scrub_step)
        self.step("수집 기록 정리", self.prune_step)

    def loop(self):
        while not self.stop_event.is_set():
            self.once()
            self.stop_event.wait(self.interval)

    def start(self):
        self.thread = threading.Thread(target=self.loop, name="scheduler", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
