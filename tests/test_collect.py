import os
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from threading import Barrier
from unittest.mock import patch

from desk import collect
from desk.collect import Collector, add_text_item, diagnose
from desk.config import Config
from desk.db import DB
from desk.scheduler import Scheduler, due_slots, next_slot
from tests.hwp_fixture import build_hwp


class Env:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.edu, self.cool = root / "edu", root / "cool"
        self.edu.mkdir()
        self.cool.mkdir()
        self.config = Config(root / "config.json")
        self.config.values.update(edufine_folder=str(self.edu), coolmessenger_folder=str(self.cool), data_dir=str(root / "data"),
                                  ai_work_provider="local", ai_provider="local",   # 시험은 LM Studio 길로 (0.6.50 새 설치 기본은 CLI)
                                  telegram_cool_send=True)   # 옛 시험은 켠 상태 기준 (0.6.143 새 설치 기본은 끔)
        self.db = DB(self.config.data_dir / "desk.db")
        self.notified = []
        self.collector = Collector(self.db, self.config, notify=lambda s, r: self.notified.append((s, r)))

    def close(self):
        self.db.conn.close()
        self.tmp.cleanup()


class CollectTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_repeated_warnings_logged_once_per_day(self):
        """0.6.98 없는 폴더 경고는 실시간·예약 수집이 여러 번 돌아도 한 번만 기록 (직접 누른 수집은 늘 기록)."""
        e = self.env
        e.config.values["edufine_folder"] = str(Path(e.tmp.name) / "없는폴더")
        warns = lambda: e.db.one("SELECT COUNT(*) AS n FROM logs WHERE level = 'warn' AND message LIKE '%폴더를 찾을 수 없습니다%'")["n"]
        for reason in ("watch", "schedule", "watch"):
            s = e.collector.run(reason)
            self.assertTrue(s["errors"])          # 화면·결과에는 계속 보임
        self.assertEqual(warns(), 1)
        e.collector.run("manual")
        self.assertEqual(warns(), 2)

    def test_old_files_beyond_the_per_run_limit_are_read_on_later_runs(self):
        """한 번에 읽는 수(MAX_FILES_PER_RUN)보다 파일이 많은 폴더: 새 파일부터 읽고, 남은 옛 파일도 다음 수집들에서 모두 읽음."""
        e = self.env
        t0 = time.time() - 1000
        for k in range(7):
            f = e.edu / f"안내 {k}.txt"
            f.write_text(f"가짜 안내 {k}번 내용입니다", encoding="utf-8")
            os.utime(f, (t0 + k, t0 + k))
        titles = lambda: sorted(r["title"] for r in e.db.query("SELECT title FROM items WHERE source = 'edufine'"))   # noqa: E731
        with patch.object(collect, "MAX_FILES_PER_RUN", 3):
            self.assertEqual(e.collector.run("manual")["items"], 3)
            self.assertEqual(titles(), ["안내 4", "안내 5", "안내 6"])              # 새것부터
            new = e.edu / "안내 새것.txt"
            new.write_text("방금 온 가짜 안내입니다", encoding="utf-8")
            self.assertEqual(e.collector.run("watch")["items"], 3)                  # 방금 온 것 + 옛 파일 2개(몫이 남은 만큼)
            self.assertEqual(titles(), ["안내 2", "안내 3", "안내 4", "안내 5", "안내 6", "안내 새것"])
            self.assertEqual(e.collector.run("watch")["items"], 2)                  # 전에는 여기서 0 — 안내 0·1 은 영영 안 읽혔음
            self.assertEqual(e.collector.run("watch")["items"], 0)
        self.assertEqual(len(titles()), 8)

    def test_error_shape_ignores_numbers(self):
        from desk.collect import error_shape
        self.assertEqual(error_shape("쿨메신저 파일 3개를 읽지 못했습니다"), error_shape("쿨메신저 파일 12개를 읽지 못했습니다"))

    def test_collects_new_files_once(self):
        e = self.env
        (e.edu / "학업성적관리위원회 개최 안내.hwp").write_bytes(
            build_hwp(["관련: 학교혁신과-12345", "협의록을 10월 30일(금)까지 제출"]))
        (e.cool / "msg.txt").write_text("학교혁신과-12345 공문 확인 부탁드립니다.\n내일 오후 4시 협의회", encoding="utf-8")
        (e.cool / "~$잠김.hwp").write_bytes(b"x")  # 한글 임시 파일은 건너뜀
        (e.cool / "그림.png").write_bytes(b"x")    # 지원하지 않는 형식도 건너뜀
        s = e.collector.run("manual")
        self.assertEqual(s["items"], 2, s)
        self.assertEqual(s["errors"], [])
        self.assertEqual(s["deadlines"], 1)
        edu = e.db.one("SELECT * FROM items WHERE source = 'edufine'")
        self.assertEqual(edu["title"], "학업성적관리위원회 개최 안내")  # 공문은 파일 이름이 제목
        # 같은 문서번호로 쿨메신저 안내와 연결
        self.assertEqual([r["source"] for r in e.db.item(edu["id"])["related"]], ["cool"])
        # 다시 수집해도 그대로
        self.assertEqual(e.collector.run("manual")["items"], 0)
        self.assertEqual(len(e.notified), 2)

    def test_simultaneous_identical_items_from_separate_connections_are_deduplicated(self):
        e = self.env
        other_db = DB(e.config.data_dir / "desk.db")
        barrier = Barrier(2)
        analyze = collect.extract.analyze

        def synchronized_analyze(*args, **kwargs):
            result = analyze(*args, **kwargs)
            barrier.wait(timeout=5)
            return result

        try:
            with patch("desk.collect.extract.analyze", synchronized_analyze):
                with ThreadPoolExecutor(max_workers=2) as pool:
                    results = list(pool.map(
                        lambda db: add_text_item(db, "paste", "동시에 들어온 같은 자료 11월 3일 회의"),
                        (e.db, other_db)))
            self.assertEqual(sum(result is not None for result in results), 1)
            self.assertEqual(e.db.one("SELECT COUNT(*) AS n FROM items")["n"], 1)
        finally:
            other_db.close()

    def test_failed_item_insert_rolls_back_item_and_events(self):
        e = self.env
        analysis = {"summary": [], "category": "참고", "doc_numbers": [],
                    "events": [{"date": "2026-11-03", "kind": "event"}]}
        with self.assertRaises(KeyError):
            e.db.add_item("paste", "시험", "내용", "2026-11-02 12:00:00", analysis)
        e.db.set_meta("after_failure", True)
        self.assertEqual(e.db.one("SELECT COUNT(*) AS n FROM items")["n"], 0)
        self.assertEqual(e.db.one("SELECT COUNT(*) AS n FROM events")["n"], 0)

    def test_failed_event_replacement_preserves_existing_events(self):
        e = self.env
        analysis = {"summary": [], "category": "참고", "doc_numbers": [],
                    "events": [{"date": "2026-11-03", "end_date": None, "time": None,
                                "kind": "event", "category": "행사", "text": "회의"}]}
        item_id = e.db.add_item("paste", "시험", "내용", "2026-11-02 12:00:00", analysis)
        before = e.db.query("SELECT * FROM events WHERE item_id = ?", (item_id,))
        with self.assertRaises(KeyError):
            e.db.replace_events(item_id, [{"date": "2026-11-04", "kind": "event"}])
        e.db.set_meta("after_failure", True)
        after = e.db.query("SELECT * FROM events WHERE item_id = ?", (item_id,))
        self.assertEqual(after, before)

    def test_file_vanishing_during_scan_does_not_stop_collect(self):
        e = self.env
        (e.cool / "a.txt").write_text("11월 3일 회의", encoding="utf-8")
        gone = e.cool / "b.txt"
        gone.write_text("11월 4일 행사", encoding="utf-8")
        real_walk = os.walk

        def walk(folder, *a, **k):  # 목록을 만든 뒤 파일이 지워진 상황
            for root, dirs, names in real_walk(folder, *a, **k):
                if gone.exists():
                    gone.unlink()
                yield root, dirs, names + (["b.txt"] if Path(root) == e.cool and "b.txt" not in names else [])

        from unittest import mock
        with mock.patch("desk.collect.os.walk", walk):
            s = e.collector.run("manual")
        self.assertEqual(s["items"], 1, s)

    def test_unexpected_error_finishes_run(self):
        e = self.env
        from unittest import mock
        with mock.patch("desk.collect.scan_folder", side_effect=RuntimeError("뜻밖")):
            s = e.collector.run("manual")
        self.assertTrue(any("뜻밖" in x for x in s["errors"]), s)
        run = e.db.one("SELECT * FROM runs ORDER BY id DESC LIMIT 1")
        self.assertIsNotNone(run["finished_at"])
        self.assertIn("뜻밖", run["error"])
        self.assertFalse(e.collector.lock.locked())

    def test_modified_file_with_new_content_is_collected_again(self):
        e = self.env
        p = e.cool / "a.txt"
        p.write_text("첫 안내", encoding="utf-8")
        e.collector.run("manual")
        p.write_text("고친 안내 11월 5일까지", encoding="utf-8")
        os.utime(p, (time.time() + 5, time.time() + 5))
        s = e.collector.run("manual")
        self.assertEqual(s["items"], 1)
        # 같은 내용을 다른 이름으로 저장하면 중복으로 보지 않음
        (e.cool / "b.txt").write_text("고친 안내 11월 5일까지", encoding="utf-8")
        self.assertEqual(e.collector.run("manual")["items"], 0)

    def test_bad_file_reports_error_once(self):
        e = self.env
        (e.edu / "깨진.hwp").write_bytes(b"broken")
        s = e.collector.run("manual")
        self.assertEqual(len(s["errors"]), 1)
        self.assertIn("깨진.hwp", s["errors"][0])
        self.assertEqual(e.collector.run("manual")["errors"], [])  # 바뀌지 않은 파일은 다시 읽지 않음

    def test_missing_folder(self):
        e = self.env
        e.config.values["edufine_folder"] = str(Path(e.tmp.name) / "없음")
        s = e.collector.run("manual")
        self.assertTrue(any("찾을 수 없습니다" in x for x in s["errors"]))

    def test_diagnose_lists_structure_only(self):
        e = self.env
        import sqlite3
        conn = sqlite3.connect(e.cool / "msg.db")
        conn.execute('CREATE TABLE "message" (id INTEGER, body TEXT)')
        conn.execute("INSERT INTO message VALUES (1, '비밀 내용')")
        conn.commit()
        conn.close()
        r = diagnose(e.cool)
        self.assertEqual(r["databases"][0]["tables"], [{"name": "message", "columns": ["id", "body"], "rows": 1}])
        self.assertNotIn("비밀 내용", str(r))


class SchedulerTests(unittest.TestCase):
    def test_due_slots(self):
        times = ["09:00", "12:00", "15:00"]
        now = datetime(2026, 10, 26, 12, 30)
        self.assertEqual(due_slots(now, times, set()), ["2026-10-26 09:00", "2026-10-26 12:00"])
        self.assertEqual(due_slots(now, times, {"2026-10-26 09:00", "2026-10-26 12:00"}), [])
        self.assertEqual(next_slot(now, times), "오늘 15:00")
        self.assertEqual(next_slot(datetime(2026, 10, 26, 16, 0), times), "내일 09:00")

    def test_catch_up_runs_once(self):
        env = Env()
        try:
            sched = Scheduler(env.db, env.config, env.collector)
            # 14시에 처음 켜짐 → 9시·12시를 한 번에 처리
            self.assertIsNotNone(sched.tick(datetime(2026, 10, 26, 14, 0)))
            self.assertIsNone(sched.tick(datetime(2026, 10, 26, 14, 1)))
            # 15시에 한 번 더
            self.assertIsNotNone(sched.tick(datetime(2026, 10, 26, 15, 0)))
            self.assertIsNone(sched.tick(datetime(2026, 10, 26, 15, 30)))
            runs = env.db.query("SELECT reason, slot_keys FROM runs")
            self.assertEqual(len(runs), 2)
        finally:
            env.close()

    def test_background_work_goes_on_when_even_logging_fails(self):
        """오류를 기록하려는데 기록마저 실패(DB 잠김·디스크 가득)해도 배경 일은 끝나지 않고 다음 일로 넘어감."""
        import sqlite3
        from unittest.mock import patch
        env = Env()
        try:
            sched = Scheduler(env.db, env.config, env.collector)
            with patch.object(sched, "tick", side_effect=RuntimeError("수집 실패")), \
                    patch.object(env.db, "log", side_effect=sqlite3.OperationalError("database is locked")), \
                    patch.object(sched, "daily_backup", return_value=False) as backup:
                sched.once()                                   # 전에는 여기서 오류가 밖으로 나가 스레드가 끝났음
                self.assertEqual(backup.call_count, 1)          # 수집이 실패해도 그 뒤 일(백업)은 돎
        finally:
            env.close()

    def test_same_error_is_written_once_not_every_round(self):
        """같은 오류가 20초마다 이어져도 기록은 처음 한 줄 + 가끔 한 줄 — 기록 500줄이 한 오류로 차지 않게."""
        from unittest.mock import patch
        from desk import scheduler
        env = Env()
        try:
            sched = Scheduler(env.db, env.config, env.collector)
            lines = lambda: [r["message"] for r in env.db.query("SELECT message FROM logs WHERE level = 'error' ORDER BY id")]   # noqa: E731
            with patch.object(sched, "daily_backup", return_value=False), patch.object(scheduler, "REPEAT_EVERY", 4):
                with patch.object(sched, "tick", side_effect=RuntimeError("수집 실패")):
                    for _ in range(9):
                        sched.once()
                self.assertEqual(lines(), ["예약 수집 오류: 수집 실패", "예약 수집 오류: 수집 실패 (같은 오류 4번째)",
                                           "예약 수집 오류: 수집 실패 (같은 오류 8번째)"])
                with patch.object(sched, "tick", side_effect=RuntimeError("다른 오류")):
                    sched.once()
                self.assertEqual(lines()[-1], "예약 수집 오류: 다른 오류")       # 오류가 바뀌면 바로 적음
                with patch.object(sched, "tick", return_value=None):
                    sched.once()                                                # 한 번 잘 되면 처음부터 다시 셈
                with patch.object(sched, "tick", side_effect=RuntimeError("다른 오류")):
                    sched.once()
                self.assertEqual(lines()[-2:], ["예약 수집 오류: 다른 오류"] * 2)
        finally:
            env.close()


if __name__ == "__main__":
    unittest.main()
