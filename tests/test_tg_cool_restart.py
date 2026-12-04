"""텔레그램 [🔄 쿨메신저 다시 켜고 보내기] (0.6.125, 선생님 결정 2026-12-04 '쿨메신저 다시 켜서 시험'):
쿨메신저가 크롬 접근성 옵션 없이 켜져 본문에 글을 못 넣으면(보낸 것 없음) 단추를 보이고, 누를 때만 다시 켜고 같은 쪽지를 보냄.
실제 다시 켜기(coolpower.restart_with_a11y)는 tests/test_cool_restart_a11y.py, 학교 PC 확인은 PC-CHECKS."""

import unittest
from datetime import date

from desk import coolsend, coolwin
from tests.test_coolsend import TelegramBase
from tests.test_telegram_more import CHAT, msg, press


class A11yUI:
    """TelegramBase 의 FakeUI 를 감싸 앞의 n 번은 본문 넣기에서 A11yOff."""

    def __init__(self, ui, times=1):
        self.ui, self.times = ui, times
        ui.paste_body = self.paste_body
        self.orig = type(ui).paste_body.__get__(ui)

    def paste_body(self, compose, body):
        if self.times > 0:
            self.times -= 1
            raise coolwin.A11yOff(coolwin.A11Y_TEXT, left_open=True)
        return self.orig(compose, body)


class CoolRestartTests(TelegramBase):
    def setUp(self):
        super().setUp()
        self.restarts = []
        self.bot.cool_restart = lambda: self.restarts.append(1) or (True, "🔄 쿨메신저를 접근성 옵션으로 다시 켰습니다.")

    def press_send(self, text="쪽지 이영희 내일 회의 3시로 바뀌었어요"):
        self.bot.handle_update(msg(text))
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))

    def test_offer_then_restart_and_send(self):
        A11yUI(self.ui)
        self.press_send()
        self.assertEqual(self.ui.sent, [])
        self.assertIn("접근성 옵션", self.fake.sent[-1]["text"])
        self.assertIn("보낸 것은 없습니다", self.fake.sent[-1]["text"])
        labels = [b["text"] for b in self.buttons()]
        self.assertEqual(labels, ["🔄 쿨메신저 다시 켜고 보내기", "✖ 취소"])
        self.assertEqual(self.restarts, [])   # 누르기 전에는 다시 켜지 않음
        again = self.buttons()[0]["callback_data"]
        self.bot.handle_update(press(again))
        self.assertEqual(self.restarts, [1])
        self.assertEqual(len(self.ui.sent), 1)
        self.assertEqual(self.ui.sent[0]["body"], "내일 회의 3시로 바뀌었어요")
        self.assertIn("보냈습니다", self.fake.sent[-1]["text"])
        self.bot.handle_update(press(again))   # 두 번 눌러도 한 번만
        self.assertEqual(self.restarts, [1])
        self.assertEqual(len(self.ui.sent), 1)

    def test_cancel_does_not_restart(self):
        A11yUI(self.ui)
        self.press_send()
        self.bot.handle_update(press(self.buttons()[-1]["callback_data"]))
        self.assertEqual(self.restarts, [])
        self.assertEqual(self.ui.sent, [])

    def test_restart_refused_tells_reason(self):
        A11yUI(self.ui)
        self.bot.cool_restart = lambda: (False, "쿨메신저 쪽지 쓰기 창이 열려 있어 다시 켜지 않았습니다.")
        self.press_send()
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertIn("쓰기 창이 열려", self.fake.sent[-1]["text"])
        self.assertIn("보내지 않았습니다", self.fake.sent[-1]["text"])
        self.assertEqual(self.ui.sent, [])

    def test_still_off_after_restart_stops(self):
        A11yUI(self.ui, times=2)
        self.press_send()
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertIn("아직 본문에 글을 넣지 못했습니다", self.fake.sent[-1]["text"])
        self.assertNotIn("reply_markup", self.fake.sent[-1])   # 다시 묻지 않음 (한 번만)
        self.assertEqual(self.restarts, [1])
        self.assertEqual(self.ui.sent, [])

    def test_queued_memo_offers_restart(self):
        """잠금 중 대기해 둔 쪽지도 접근성이 꺼져 있으면 같은 단추로."""
        A11yUI(self.ui)
        q = {"id": "q1", "cid": CHAT, "person": {"label": "(이영희)2345(2-3, 담임)", "dept": "2학년", "name": "이영희"},
             "title": "t", "body": "내용", "day": date.today().isoformat(), "at": "09:00", "sending": False, "tries": 0,
             "retry_at": 0}
        self.bot.cool_queue.append(q)
        self.ui.ready = lambda: True
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual([b["text"] for b in self.buttons()], ["🔄 쿨메신저 다시 켜고 보내기", "✖ 취소"])
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertEqual(self.ui.sent[0]["body"], "내용")

    def test_help_mentions_button(self):
        from desk.tg import common
        self.assertIn("쿨메신저 다시 켜고 보내기", common.HELP)
        self.assertTrue(issubclass(coolsend.A11yOff, coolsend.SendError))


if __name__ == "__main__":
    unittest.main()
