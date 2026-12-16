"""12-11 데스크에서 쪽지를 열면 쿨메신저에서도 읽음으로 (desk/coolread.py). 쿨메신저 창은 가짜(FakeComposeUI).
실제로 메시지관리함 줄을 눌러 쿨메신저가 읽음으로 바꾸는지는 학교 PC 에서 확인."""

import time
import unittest
from types import SimpleNamespace

from desk import coolread, coolsend
from tests.test_collect import Env
from tests.test_coolcompose import FakeComposeUI


class CoolReadTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.app = SimpleNamespace(db=self.env.db, config=self.env.config, item_ai=None)
        self.ui = FakeComposeUI()
        self.found = []
        test = self
        real = self.ui.find_row

        def find_row(main, title, received_at, sender):
            test.found.append((title, sender))
            return real(main, title, received_at, sender)
        self.ui.find_row = find_row
        coolread.UI_FACTORY = lambda: self.ui
        self.saved = (coolread.SETTLE, coolread.CHECK_EVERY, coolread._idle)
        coolread.SETTLE, coolread.CHECK_EVERY = 0.0, 0.01

    def tearDown(self):
        coolread.SETTLE, coolread.CHECK_EVERY, coolread._idle = self.saved
        coolread.UI_FACTORY = None
        self.env.close()

    def item(self, sender="이하늘", source="cool", title="협의회 안내 자료입니다"):
        from desk.collect import add_text_item
        self.n = getattr(self, "n", 0) + 1
        tail = f"\n\n(보낸 사람: {sender})" if sender else ""
        return add_text_item(self.env.db, source, f"협의회 자료 보내 드립니다 ({self.n})" + tail, title=title,
                             received_at="2026-11-17 13:45:00", file_path=f"C:\\가짜.udb#{self.n}")["id"]

    def wait_found(self, n):
        end = time.monotonic() + 5
        while len(self.found) < n and time.monotonic() < end:
            time.sleep(0.02)

    def test_opening_unread_memo_selects_it_in_cool_once(self):
        """처음 열 때만 관리함에서 그 쪽지를 고르고(쿨메신저가 읽음 처리), 이 앱이 연 관리함은 닫음. 보내지 않음."""
        from desk import server
        iid = self.item()
        server.get_item(self.app, {}, None, str(iid))
        self.wait_found(1)
        self.assertEqual(self.found, [("협의회 안내 자료입니다", "이하늘")])
        end = time.monotonic() + 2
        while ("close_manager", 2) not in self.ui.calls and time.monotonic() < end:
            time.sleep(0.02)
        self.assertIn(("close_manager", 2), self.ui.calls)
        self.assertEqual(self.ui.sent, [])
        server.get_item(self.app, {}, None, str(iid))   # 다시 열면(이미 읽음) 쿨메신저를 건드리지 않음
        time.sleep(0.2)
        self.assertEqual(len(self.found), 1)

    def test_skips_sent_or_unknown_sender_and_setting_off(self):
        it = self.env.db.item(self.item(source="cool_sent"))
        self.assertFalse(coolread.request(self.app, it))
        it = self.env.db.item(self.item(sender=""))
        self.assertFalse(coolread.request(self.app, it))
        self.env.config.values["cool_mark_read"] = False
        it = self.env.db.item(self.item())
        self.assertFalse(coolread.request(self.app, it))
        self.assertEqual(self.found, [])

    def test_waits_for_other_cool_work_then_gives_up_quietly(self):
        self.assertTrue(coolsend._lock.acquire(blocking=False))
        try:
            ok = coolread.mark_read("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이하늘", ui=self.ui,
                                    log=self.env.db.log, wait=0.1)
        finally:
            coolsend._lock.release()
        self.assertFalse(ok)
        self.assertEqual(self.found, [])
        self.assertTrue(any("건너뜀" in r["message"] for r in self.env.db.query("SELECT message FROM logs")))

    def test_not_found_is_logged_without_sender_name(self):
        ok = coolread.mark_read("다른 쪽지 아님", "2026-11-17 13:45:00", "김가온", ui=self.ui, log=self.env.db.log)
        self.assertFalse(ok)
        logs = [r["message"] for r in self.env.db.query("SELECT message FROM logs")]
        self.assertTrue(any("읽음 표시 못 함" in m for m in logs))
        self.assertFalse(any("김가온" in m for m in logs))
        self.assertTrue(coolsend._lock.acquire(blocking=False))   # 자물쇠는 풀려 있음
        coolsend._lock.release()

    def test_several_memos_open_manager_once_and_close_it(self):
        """12-16 "쪽지를 누를 때마다 쿨메신저 창이 앞으로": 여러 쪽지를 관리함 한 번 열어 고르고, 이 앱이 연 관리함은 끝에 한 번 닫음."""
        memos = [("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이하늘")] * 2
        self.assertEqual(coolread.mark_many(memos, ui=self.ui, log=self.env.db.log), 2)
        self.assertEqual(self.ui.calls.count(("close_manager", 2)), 1)
        self.assertEqual(self.ui.mgrs, [])

    def test_waits_while_teacher_is_using_mouse_or_keyboard(self):
        """선생님이 마우스·키보드를 쓰는 동안은 관리함을 열지 않고 모아 둠 → 손을 떼면 한 번에."""
        busy = {"on": True}
        coolread._idle = lambda: 0.0 if busy["on"] else 1e9
        from desk import server
        a, b = self.item(), self.item()
        server.get_item(self.app, {}, None, str(a))
        server.get_item(self.app, {}, None, str(b))
        time.sleep(0.3)
        self.assertEqual(self.found, [])   # 쓰는 중엔 쿨메신저를 건드리지 않음
        busy["on"] = False
        self.wait_found(1)
        self.assertEqual(self.found, [("협의회 안내 자료입니다", "이하늘")])   # 같은 쪽지 둘은 한 번만 고름
        end = time.monotonic() + 2
        while ("close_manager", 2) not in self.ui.calls and time.monotonic() < end:
            time.sleep(0.02)
        self.assertEqual(self.ui.calls.count(("close_manager", 2)), 1)


if __name__ == "__main__":
    unittest.main()
