"""정해진 시각(기본 9시·12시·15시)에 수집을 실행합니다.

PC 가 꺼져 있어 시각을 놓쳤으면, 켜진 뒤 그날 밀린 수집을 한 번만 실행합니다.
"""

import json
import threading
import time
from datetime import datetime, timedelta

from . import dbread

RUNS_KEEP_DAYS = 90   # 수집 기록(runs)은 90일만 남김 (실시간 감시로 하루에도 여러 줄씩 쌓임)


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

    def loop(self):
        while not self.stop_event.is_set():
            try:
                self.tick()
            except Exception as e:  # 예약 실행이 멈추지 않게 기록만 남김
                self.db.log(f"예약 수집 오류: {e}", "error")
            try:
                if self.daily_backup():
                    self.db.log("내 자료: 오늘 자동 백업을 남김")
            except Exception as e:  # 백업이 안 돼도 수집은 계속
                self.db.log(f"자동 백업 오류: {e}", "error")
            try:
                if time.monotonic() - self.scrubbed >= dbread.SCRUB_EVERY:   # 12번: -wal 의 지난 조각을 주기적으로 비움
                    self.scrubbed = time.monotonic()
                    self.db.read.scrub()
            except Exception as e:
                self.db.log(f"자료 정리(WAL) 오류: {e}", "error")
            try:
                if self.pruned_day != datetime.now().date():   # 하루 한 번
                    self.pruned_day = datetime.now().date()
                    prune_runs(self.db)
            except Exception as e:
                self.db.log(f"수집 기록 정리 오류: {e}", "error")
            self.stop_event.wait(self.interval)

    def start(self):
        self.thread = threading.Thread(target=self.loop, name="scheduler", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
