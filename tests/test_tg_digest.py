"""텔레그램 개편 T3a 모아 보내기: 수업 끝 한 통·아침 한 통·퇴근 한 통·목록 단추 (12-09 선생님 결정 ①②③⑥).

가짜 텔레그램만 씀 (진짜 텔레그램 서버에는 접속하지 않음). 이름은 지어낸 것(김가온·이하늘).
"""
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from desk import VERSION
from desk.telegram import Bot
from desk.tg import alert as A
from tests.test_tg_alert import CLASS, DESK, EXAM, AlertTestBase
from tests.test_telegram_more import press

WED = datetime(2026, 12, 9, 10, 0)     # 수요일, 2교시(09:50~10:40) 수업 중
BREAK = WED.replace(minute=41)          # 2교시가 끝난 쉬는 시간
LESSONS = "desk.tg.alert.queries.day_lessons"


class DigestBase(AlertTestBase):
    def setUp(self):
        super().setUp()
        self.bot.digest_on = True

    def box(self):
        return self.db.get_meta("telegram_digest") or []

    def buttons(self, body):
        return [b["callback_data"] for row in (body.get("reply_markup") or {}).get("inline_keyboard", []) for b in row]


class ClassTests(DigestBase):
    def test_class_holds_all_and_break_sends_one_that_rings_for_red(self):
        red = self.memo("내일 회의 참석 여부 회신 부탁드립니다.")
        calm = self.memo("교무실 복사기 수리가 끝났습니다", sender="김가온", at="2026-12-09 09:58:00")
        with patch(LESSONS, return_value=CLASS):
            self.assertTrue(self.bot.alert(A.QUIET, "짧은 쪽지", "📨 김가온: 복사기", item_id=calm, now=WED))
            self.assertTrue(self.bot.alert(A.RED, "짧은 쪽지", "📨 이하늘: 회신 부탁", item_id=red, now=WED))
            self.assertEqual(self.fake.sent, [])                       # 수업 중에는 하나도 안 감
            self.assertEqual(self.db.get_meta("telegram_nudges"), None)   # '아직 안 보셨어요' 대신 한 통
            self.assertEqual(self.bot.digest_tick(WED.replace(minute=30)), 0)   # 아직 수업 중
            self.where(DESK)                                           # 쉬는 시간, PC 앞이어도
            self.assertEqual(self.bot.digest_tick(BREAK), 2)
        self.assertEqual(len(self.fake.sent), 1)
        one = self.last()
        self.assertIn("수업 중에 온 것 2", one["text"])
        self.assertIn("🔴 답장할 쪽지·급한 것이 있습니다.", one["text"])
        self.assertIn("1. 🔴 이하늘", one["text"])                     # 🔴 가 늦게 왔어도 맨 위
        self.assertIn("2. 📨 김가온", one["text"])
        self.assertNotIn("disable_notification", one)                  # 🔴 가 있으면 그 한 통만 소리
        self.assertEqual(self.buttons(one), ["dg:1:1", "dg:1:2"])
        self.assertEqual(self.box(), [])
        self.assertEqual(self.bot.digest_tick(BREAK.replace(minute=42)), 0)   # 두 번 안 감

    def test_quiet_only_break_one_is_silent(self):
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.QUIET, "공문 요약", "📄 새 공문 1건", now=WED)
            self.bot.digest_tick(BREAK)
        self.assertTrue(self.last()["disable_notification"])

    def test_number_opens_that_card_and_back_returns(self):
        red = self.memo("회신 부탁드립니다")
        card = [[{"text": "↩ 답장", "callback_data": f"rp:{red}"}]]
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.RED, "짧은 쪽지", "📨 이하늘: 회신 부탁드립니다", buttons=card, item_id=red, now=WED)
            self.bot.digest_tick(BREAK)
        self.bot.handle_update(press("dg:1:1", message_id=7))
        got = self.fake.edited[-1]
        self.assertEqual((got["message_id"], got["text"]), (7, "📨 이하늘: 회신 부탁드립니다"))
        self.assertEqual(self.buttons(got), [f"rp:{red}", "dg:1:0"])
        self.bot.handle_update(press("dg:1:0", message_id=7))
        self.assertIn("수업 중에 온 것 1", self.fake.edited[-1]["text"])
        self.bot.handle_update(press("dg:99:1", message_id=8))         # 오래되어 지운 목록
        self.assertIn("오래된 목록", self.fake.edited[-1]["text"])

    def test_memo_seen_on_pc_is_dropped(self):
        seen = self.memo("회신 부탁드립니다")
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.RED, "짧은 쪽지", "📨 이하늘: 회신", item_id=seen, now=WED)
            self.db.execute("UPDATE items SET status = 'read' WHERE id = ?", (seen,))   # 쉬는 시간 전에 PC 에서 엶
            self.assertEqual(self.bot.digest_tick(BREAK), 0)
        self.assertEqual(self.fake.sent, [])
        self.assertEqual(self.box(), [])

    def test_same_memo_keeps_only_newest_text(self):
        red = self.memo("회신 부탁드립니다")
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.RED, "짧은 쪽지", "📨 원문", item_id=red, now=WED)
            self.bot.alert(A.RED, "쪽지 요약", "📝 요약", item_id=red, now=WED)
        self.assertEqual([b["text"] for b in self.box()], ["📝 요약"])

    def test_exam_day_or_no_timetable_sends_now(self):
        for lessons in (EXAM, None):
            with patch(LESSONS, return_value=lessons):
                self.bot.alert(A.BUNDLE, "새 버전", "⬆ 새 버전", now=WED)
                self.bot.alert(A.QUIET, "공문 요약", "📄 공문", now=WED)
        self.assertEqual(len(self.fake.sent), 4)
        self.assertEqual(self.box(), [])

    def test_restart_keeps_box(self):
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.QUIET, "공문 요약", "📄 공문", now=WED)
            bot = Bot(self.db, self.env.config, self.env.collector)    # 앱이 다시 켜짐
            bot.sync, bot.digest_on, bot.presence = True, True, self.bot.presence
            self.assertEqual(bot.digest_tick(BREAK), 1)
        self.assertIn("수업 중에 온 것 1", self.last()["text"])

    def test_legacy_switch_sends_box_now_with_sound(self):
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.QUIET, "공문 요약", "📄 공문", now=WED)
            self.db.set_meta("telegram_alert_legacy", True)            # '예전처럼 받기'
            self.assertEqual(self.bot.digest_tick(WED.replace(minute=5)), 1)
            self.assertNotIn("disable_notification", self.last())
            self.bot.alert(A.QUIET, "공문 요약", "📄 공문 2", now=WED)   # 이제는 모으지 않음
        self.assertEqual(self.last()["text"], "📄 공문 2")

    def test_other_chat_and_keyboard_are_not_held(self):
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.QUIET, "메뉴", "☰ 메뉴", keyboard=True, now=WED)
            self.bot.alert(A.RED, "대기 쪽지 결과", "⚠ 못 보냄", chat_id=999, now=WED)
        self.assertEqual(len(self.fake.sent), 2)


class BellTests(DigestBase):
    def test_bell_rides_on_break_one_or_goes_silent_alone(self):
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.QUIET, "공문 요약", "📄 공문", now=WED)
            self.assertTrue(self.bot.bell_send("🔔 5분 뒤 3교시 (10:50~11:40) 2-1 과학", now=BREAK))
        self.assertEqual(len(self.fake.sent), 1)                        # 모아 둔 것과 한 통
        self.assertIn("1. 📨 📄 공문", self.last()["text"])
        self.assertIn("🔔 5분 뒤 3교시", self.last()["text"])
        self.bot.bell_send("🔔 지금 3교시", now=BREAK.replace(minute=50))
        self.assertEqual(self.last()["text"], "🔔 지금 3교시")          # 모아 둔 것이 없으면 그것만, 소리 없이
        self.assertTrue(self.last()["disable_notification"])

    def test_break_one_carries_next_lesson_and_bell_skips_it(self):
        nxt = dict(CLASS[0], p=3, cls="2-1", start="10:50", end="11:40")
        self.db.set_meta("timetable_bell", {"enabled": True})
        with patch(LESSONS, return_value=CLASS + [nxt]):
            self.bot.alert(A.QUIET, "공문 요약", "📄 공문", now=WED)
            self.bot.digest_tick(BREAK)
        self.assertIn("▶ 다음 수업: 3교시", self.last()["text"])
        self.assertEqual((self.db.get_meta("timetable_bell_sent") or {}).get("2026-12-09"), ["3"])   # 수업 알림이 또 보내지 않음


class MorningTests(DigestBase):
    def test_night_quiet_waits_for_morning_one_with_todays_work(self):
        night = WED.replace(hour=22)
        self.assertTrue(self.bot.alert(A.QUIET, "공문 요약", "📄 밤 공문", now=night))
        self.bot.alert(A.RED, "짧은 쪽지", "📨 급한 쪽지", now=night)    # 🔴 는 모으지 않고 소리 없이 바로 (T1)
        self.assertEqual(len(self.fake.sent), 1)
        self.assertTrue(self.last()["disable_notification"])
        self.db.execute("INSERT INTO todos(text, date, origin, created_at) VALUES('가정통신문 걷기', '2026-12-10', 'manual', '2026-12-09')")
        thu = datetime(2026, 12, 10, 7, 31)
        with patch(LESSONS, return_value=CLASS):
            self.assertEqual(self.bot.remind_tick(thu), [])               # 따로 아침 알림을 보내지 않음
            self.assertEqual(self.bot.digest_tick(thu), 1)
            self.assertEqual(self.bot.digest_tick(thu.replace(minute=40)), 0)   # 하루 한 번
        one = self.last()["text"]
        self.assertIn("아침 한 통", one)
        self.assertIn("☑ 오늘 해야 할 일 1건", one)
        self.assertIn("가정통신문 걷기", one)
        self.assertIn("📚 오늘 수업 1시간: 2교시 2-3", one)
        self.assertIn("밤사이 온 것 1", one)
        self.assertIn("1. 📨 📄 밤 공문", one)
        self.assertEqual(self.box(), [])
        self.assertEqual(self.bot.remind_tick(thu.replace(minute=45)), [])   # 아침 일은 '보냄'으로 적힘

    def test_night_red_rings_once_in_the_morning_one(self):
        """12-28 점검 TG19: 밤·주말의 답장 부탁이 한 번도 안 울리던 것."""
        night = WED.replace(hour=21, minute=30)
        item = self.memo("내일 회의 참석 여부 회신 부탁드립니다.", at="2026-12-09 21:30:00")
        self.bot.alert(A.RED, "짧은 쪽지", "📨 회신 부탁", item_id=item, now=night)
        self.assertTrue(self.last()["disable_notification"])
        thu = datetime(2026, 12, 10, 7, 31)
        self.assertEqual(self.bot.digest_tick(thu), 1)
        one = self.last()
        self.assertIn("🔴 밤·쉬는 날에 온 답장할 쪽지·급한 것이 있습니다.", one["text"].splitlines()[1])
        self.assertFalse(one.get("disable_notification"))
        self.assertEqual(self.bot.digest_tick(thu.replace(minute=40)), 0)

    def test_night_red_already_seen_is_not_repeated(self):
        night = WED.replace(hour=21, minute=30)
        opened, pressed = (self.memo("참석 여부 회신 부탁드립니다.", at="2026-12-09 21:30:00") for _ in range(2))
        for i in (opened, pressed):
            self.bot.alert(A.RED, "짧은 쪽지", "📨 회신 부탁", item_id=i, now=night)
        self.assertEqual(len(self.box()), 2)
        self.db.execute("UPDATE items SET status = 'read' WHERE id = ?", (opened,))
        self.bot.nudge_drop(pressed)
        self.assertEqual(self.bot.digest_tick(datetime(2026, 12, 10, 7, 31)), 0)

    def test_weekend_waits_for_next_school_day(self):
        sat = datetime(2026, 12, 12, 10, 0)
        self.bot.alert(A.QUIET, "공문 요약", "📄 토요일 공문", now=sat)
        self.assertEqual(self.bot.digest_tick(sat.replace(hour=7, minute=31)), 0)
        self.assertEqual(self.bot.digest_tick(datetime(2026, 12, 13, 7, 31)), 0)   # 일요일
        self.assertEqual(self.bot.digest_tick(datetime(2026, 12, 14, 7, 31)), 1)   # 월요일 아침
        self.assertIn("밤사이 온 것 1", self.last()["text"])

    def test_off_day_morning_reminder_still_goes_quietly(self):
        self.db.execute("INSERT INTO todos(text, date, origin, created_at) VALUES('주말 할 일', '2026-12-12', 'manual', '2026-12-09')")
        got = self.bot.remind_tick(datetime(2026, 12, 12, 7, 31))
        self.assertEqual(len(got), 1)
        self.assertTrue(self.last()["disable_notification"])

    def test_nothing_to_say_sends_nothing(self):
        thu = datetime(2026, 12, 10, 7, 31)
        self.assertEqual(self.bot.digest_tick(thu), 0)
        self.assertEqual(self.fake.sent, [])
        self.assertEqual(self.db.get_meta("telegram_digest_morning"), "2026-12-10")


class LeaveTests(DigestBase):
    def test_bundle_waits_for_leave_one(self):
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.BUNDLE, "새 버전", "⬆ 새 버전 0.9.9", buttons=[[{"text": "⬆ 지금 업데이트", "callback_data": "up:0.9.9"}]],
                           now=WED.replace(hour=11))
            self.bot.alert(A.QUIET, "공문 요약", "📄 공문", now=WED.replace(hour=11))   # ⚪ 는 바로
            self.assertEqual(len(self.fake.sent), 1)
            self.assertEqual(self.bot.digest_tick(WED.replace(hour=15)), 0)
            self.assertEqual(self.bot.digest_tick(WED.replace(hour=16, minute=41)), 1)
            self.bot.alert(A.BUNDLE, "새 버전", "⬆ 새 버전 1.0.0", now=WED.replace(hour=17))   # 퇴근 뒤는 아침에
        one = self.fake.sent[1]
        self.assertIn("퇴근 전 한 통", one["text"])
        self.assertEqual(self.buttons(one), ["dg:1:1", "up:0.9.9"])     # 새 버전 단추는 목록에도
        self.assertEqual([b["wait"] for b in self.box()], ["morning"])

    def test_friday_tidy_rides_on_leave_one(self):
        fri = datetime(2026, 12, 11, 16, 41)
        with patch(LESSONS, return_value=CLASS):
            self.bot.alert(A.BUNDLE, "새 버전", "⬆ 새 버전 0.9.9", now=fri.replace(hour=11))
            self.assertTrue(self.bot.digest_ride("금요일 정리", "🗂 정리 기다리는 파일 3개", "leave", now=fri))
        self.assertEqual(len(self.fake.sent), 1)
        self.assertIn("퇴근 전 한 통", self.last()["text"])
        self.assertIn("🗂 정리 기다리는 파일 3개", self.last()["text"])
        self.assertTrue(self.last()["disable_notification"])

    def test_missed_morning_goes_out_at_leave(self):
        self.bot.alert(A.QUIET, "공문 요약", "📄 밤 공문", now=WED.replace(hour=22))
        thu = datetime(2026, 12, 10, 17, 30)                           # 앱이 오후 늦게 켜진 날
        self.assertEqual(self.bot.digest_tick(thu), 1)
        self.assertIn("퇴근 전 한 통", self.last()["text"])


class WiringTests(DigestBase):
    def test_update_result_edits_the_pressed_message(self):
        self.db.set_meta("telegram_update_pending", VERSION)
        self.db.set_meta("telegram_update_msg", 41)
        self.bot.announce_update_result()
        self.assertEqual(self.fake.sent, [])
        self.assertEqual(self.fake.edited[-1]["message_id"], 41)
        self.assertIn("다시 켜졌습니다", self.fake.edited[-1]["text"])
        self.assertIsNone(self.db.get_meta("telegram_update_msg"))

    def test_desk_turns_digest_on_and_tests_keep_it_off(self):
        self.assertFalse(Bot.digest_on)
        src = (Path(__file__).resolve().parents[1] / "desk.py").read_text(encoding="utf-8")
        self.assertIn("bot.digest_on = True", src)


if __name__ == "__main__":
    unittest.main()
