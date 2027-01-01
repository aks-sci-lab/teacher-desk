"""업데이트하려고 끌 때 꼭 꺼지는지, 안 됐을 때 까닭을 알리는지 (학교 PC 2027-01-01 '업무 데스크가 꺼지지 않아')."""

import importlib.util
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import VERSION, closing, cloudcrypt, cloudsync, updater
from tests.fake_gdrive import FakeDrive
from tests.test_collect import Env

ROOT = Path(__file__).resolve().parents[1]
STUCK = """
import sys, time
from concurrent.futures import ThreadPoolExecutor
from desk import closing
c = closing.Closing(sys.argv[1], limit=30, after=0.5)
ThreadPoolExecutor(1).submit(time.sleep, 60)      # AI 답을 기다리는 일: 파이썬은 끝날 때 이것을 기다림
c.begin(); c.step("자료 파일 닫기"); c.closed()
"""


class ClosingTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.log = Path(self.tmp.name) / "update.log"

    def test_process_ends_even_if_work_is_still_waiting(self):
        began = time.monotonic()
        done = subprocess.run([sys.executable, "-c", STUCK, str(self.log)], cwd=ROOT, timeout=50)
        self.assertEqual(done.returncode, 0)
        self.assertLess(time.monotonic() - began, 25)
        self.assertIn("뒤에서 하던 일 기다리기", self.log.read_text(encoding="utf-8"))

    def test_stuck_step_is_named_and_left(self):
        left = threading.Event()
        c = closing.Closing(self.log, limit=0.3, leave=lambda code: left.set())
        c.begin()
        c.step("드라이브에 마지막 자료 올리기")
        self.assertTrue(left.wait(5))
        self.assertIn("드라이브에 마지막 자료 올리기", self.log.read_text(encoding="utf-8"))

    def test_plain_quit_is_never_cut_short(self):
        c = closing.Closing(self.log, limit=0, after=0, leave=lambda code: self.fail("보통 끄기는 기다려야 함"))
        c.step("드라이브에 마지막 자료 올리기")
        c.closed()
        time.sleep(0.3)
        self.assertFalse(self.log.exists())

    def test_window_waits_longer_than_the_app_takes(self):
        s = updater.build_script("C:/d", 1, ["u"])
        waits = [int(x.split("-Timeout ")[1].split()[0]) for x in s.splitlines() if "Wait-Process -Id 1 " in x]
        self.assertGreater(sum(waits), closing.LIMIT + 60)


@unittest.skipUnless(cloudcrypt.available(), "cryptography 가 없는 환경")
class QuickCloudTests(unittest.TestCase):
    def setUp(self):
        self.fake, self.env = FakeDrive(), Env()
        self.env.config.values.update(self.fake.config_values(), gdrive_enabled=True, gdrive_token="RT",
                                      gdrive_passphrase=cloudcrypt.new_recovery_key(), gdrive_pc_name="학교")
        self.sync = cloudsync.Sync(self.env.db, self.env.config)

    def tearDown(self):
        self.env.close()
        self.fake.close()
        cloudsync._paused.clear()

    def test_update_does_not_wait_for_drive_and_uploads_after_restart(self):
        self.assertEqual(self.sync.startup(), "ok")
        self.env.db.replace_students([{"number": 1, "name": "김가온"}])
        before = self.fake.by_name(cloudsync.DATA)
        with patch.object(self.sync.drive, "_call", side_effect=AssertionError("인터넷을 쓰면 안 됨")):
            closing.cloud_later(self.sync)
        again = cloudsync.Sync(self.env.db, self.env.config)
        self.assertTrue(again.state["dirty"])
        self.assertEqual(again.startup(), "ok")                       # 충돌·읽기 전용으로 빠지지 않음
        self.assertEqual(self.fake.by_name(cloudsync.DATA), before)   # 켜는 동안에는 안 올림
        again.tick()
        self.assertNotEqual(self.fake.by_name(cloudsync.DATA), before)
        self.assertFalse(again.state["dirty"])

    def test_quick_gives_up_when_an_upload_is_running(self):
        self.sync.startup()
        hold, free = threading.Event(), threading.Event()

        def busy():
            with self.sync.lock:
                hold.set()
                free.wait(10)
        t = threading.Thread(target=busy)
        t.start()
        hold.wait(5)
        with patch.object(closing, "CLOUD_WAIT", 0.2):
            began = time.monotonic()
            closing.cloud_later(self.sync)
        self.assertLess(time.monotonic() - began, 5)
        free.set()
        t.join()


class UnderWayTests(unittest.TestCase):
    """학교 PC 2027-01-02: 업데이트 창이 파일을 바꾸는 동안 앱이 한 번 더 켜짐."""

    def test_mark_is_fresh_then_expires(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertFalse(updater.under_way(tmp))
            mark = Path(tmp) / "data" / updater.MARK
            mark.parent.mkdir()
            mark.write_text("x", encoding="utf-8")
            self.assertTrue(updater.under_way(tmp))
            old = time.time() - updater.MARK_FOR - 5
            os.utime(mark, (old, old))
            self.assertFalse(updater.under_way(tmp))      # 창이 죽어 표시가 남아도 앱을 못 켜게 두지 않음

    def test_second_start_steps_back_but_the_window_can_relaunch(self):
        spec = importlib.util.spec_from_file_location("desk_main", ROOT / "desk.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        with patch.object(mod.updater, "under_way", return_value=True), \
                patch.object(mod, "Config", side_effect=OSError("여기까지 옴")), patch.object(mod, "cannot_open", return_value=1):
            self.assertEqual(mod.main(["--background"]), 0)
            self.assertEqual(mod.main([]), updater.EXIT_UPDATING)
            self.assertEqual(mod.main(["--background", "--no-update-check"]), 1)   # 업데이트 창이 켜는 것은 그대로 진행

    def test_window_clears_mark_before_relaunch(self):
        s = updater.build_script("C:/d", 1, ["u"])
        self.assertIn("'data\\" + updater.MARK, s)
        self.assertLess(s.index(updater.MARK), s.index("start-desk.bat"))


class FailedUpdateTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        self.log = Path(self.env.config.data_dir) / "update.log"

    def test_reason_comes_from_this_updates_log(self):
        self.log.write_text("2000-01-01 00:00:00 업데이트 실패: 옛날 까닭 — 지금 버전으로 켭니다.\n", encoding="utf-8-sig")
        updater.remember(self.env.db, "99.0.0")
        self.assertIn("남지 않았습니다", updater.settle(self.env.db, self.log)["why"])
        updater.remember(self.env.db, "99.0.0")
        with open(self.log, "a", encoding="utf-8") as f:
            f.write("2999-01-01 00:00:00 업데이트 실패: 업무 데스크가 꺼지지 않아 — 지금 버전으로 켭니다.\n")
        got = updater.settle(self.env.db, self.log)
        self.assertEqual((got["version"], got["why"]), ("99.0.0", "업무 데스크가 꺼지지 않아"))
        self.assertIsNone(updater.settle(self.env.db, self.log))      # 한 번만

    def test_success_is_quiet(self):
        updater.remember(self.env.db, VERSION)
        self.assertIsNone(updater.settle(self.env.db, self.log))

    def test_screen_update_failure_goes_to_telegram_once(self):
        from desk.telegram import Bot
        bot = Bot(self.env.db, self.env.config)
        sent = []
        bot.alert = lambda level, kind, text, **kw: sent.append(text) or 1
        bot.update_failed = {"version": "99.0.0", "why": "업무 데스크가 꺼지지 않아"}
        with patch.object(type(bot), "chat_id", 5, create=True):
            bot.announce_update_result()
            bot.announce_update_result()
        self.assertEqual(len(sent), 1)
        self.assertIn("꺼지지 않아", sent[0])


if __name__ == "__main__":
    unittest.main()
