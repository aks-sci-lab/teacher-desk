"""텔레그램 개편 T1 알림 틀: 알리기 한 곳·소리 규칙·자리에 있음·'아직 안 보셨어요'·'예전처럼 받기' (12-09 선생님 결정).

가짜 텔레그램만 씀 (진짜 텔레그램 서버에는 접속하지 않음). 이름은 지어낸 것(김가온·이하늘).
"""
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

from desk.telegram import Bot
from desk.tg import alert as A
from tests import test_coolsend
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg, press

WED = datetime(2026, 12, 9, 10, 0)            # 수요일 10:00 (학교 날 낮)
CLASS = [{"p": 2, "cls": "2-3", "subj": "과학", "start": "09:50", "end": "10:40", "note": None}]
EXAM = [dict(CLASS[0], note={"level": "maybe", "text": "2학기 기말고사"})]
AWAY, DESK, LOCKED = (1e9, False), (10, False), (10, True)


class AlertTestBase(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.db.set_meta("telegram_chat_id", CHAT)
        self.where(AWAY)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def where(self, presence):
        self.bot.presence = lambda: presence

    def memo(self, text, sender="이하늘", status="new", source="cool", ai=None, at="2026-12-09 09:55:00"):
        body = f"{text}\n\n(보낸 사람: {sender})"
        return self.db.execute("INSERT INTO items(source, title, body, received_at, created_at, status, ai_summary) "
                               "VALUES(?, ?, ?, ?, ?, ?, ?)", (source, text[:20], body, at, at, status, ai))

    def last(self):
        return self.fake.sent[-1]


class LevelTests(AlertTestBase):
    def test_word_rules_decide_level_without_waiting_for_ai(self):
        ask = self.memo("내일 회의 참석 여부 회신 부탁드립니다.")
        urgent = self.memo("긴급: 3층 복도 누수 확인 바랍니다")
        by_time = self.memo("생활기록부 점검표를 오늘 4시까지 제출해 주세요")
        calm = self.memo("긴급하지 않은 안내입니다. 다음 주 협의회 자료 올려 두었습니다")
        info = self.memo("교무실 복사기 수리가 끝났습니다")
        no_reply = self.memo("자료 공유합니다. 회신은 안 하셔도 됩니다?")
        self.assertEqual(A.memo_level(self.db, ask), (A.RED, "답장"))
        self.assertEqual(A.memo_level(self.db, urgent), (A.RED, "긴급"))
        self.assertEqual(A.memo_level(self.db, by_time), (A.RED, "긴급"))
        self.assertEqual(A.memo_level(self.db, calm), (A.QUIET, None))
        self.assertEqual(A.memo_level(self.db, info), (A.QUIET, None))
        self.assertEqual(A.memo_level(self.db, no_reply), (A.QUIET, None))

    def test_come_now_is_urgent(self):
        """12-28 점검 TG20: '오늘 3시 … 와 주세요' 가 조용히 오던 것."""
        for text in ("오늘 3시 회의실로 와 주세요", "오늘 오후 4:30 교무실에 모여 주세요"):
            self.assertEqual(A.memo_level(self.db, self.memo(text)), (A.RED, "긴급"), text)
        self.assertEqual(A.memo_level(self.db, self.memo("오늘 3시 회의는 잘 마쳤습니다. 자료를 보냅니다")), (A.QUIET, None))

    def test_today_deadline_and_ai_only_raise(self):
        due = self.memo("방과후 수강 신청서 모아 주세요")
        self.db.execute("INSERT INTO events(item_id, date, kind, text) VALUES(?, ?, 'deadline', '신청서')", (due, "2026-12-09"))
        self.assertEqual(A.memo_level(self.db, due, today=WED.date()), (A.RED, "오늘 마감"))
        self.assertEqual(A.memo_level(self.db, due, today=WED.date() + timedelta(days=1)), (A.QUIET, None))
        raised = self.memo("다음 주 일정 안내", ai="보낸 사람: 이하늘\n답장 필요: 예")
        self.assertEqual(A.memo_level(self.db, raised), (A.RED, "답장"))
        self.assertEqual(A.memo_level(self.db, raised, ai_text=""), (A.QUIET, None))   # 요약이 낡았으면 쓰지 않음
        lowered = self.memo("회신 부탁드립니다", ai="답장 필요: 아니오")
        self.assertEqual(A.memo_level(self.db, lowered), (A.RED, "답장"))   # AI 는 올리기만, 내리지 않음 (놓치지 않는 쪽)
        notice = self.memo("공문 안내", source="edufine")
        self.assertEqual(A.memo_level(self.db, notice), (A.BUNDLE, None))

    def test_rule_check_counts_only(self):
        self.memo("회신 부탁드립니다", ai="답장 필요: 아니오")         # 낱말 규칙만 울림
        self.memo("안내입니다", ai="답장 필요: 예", at="2026-12-09 09:56:00")   # AI 만
        self.memo("의견 주세요", ai="답장 필요: 예", at="2026-12-09 09:57:00")  # 둘 다
        with patch("desk.tg.alert.datetime") as fake_dt:
            fake_dt.now.return_value = WED
            got = A.rule_check(self.db)
        self.assertEqual(got, {"memos": 3, "rule": 2, "ai_yes": 2, "ai_no": 1, "rule_only": 1, "ai_only": 1})


class PlaceTests(AlertTestBase):
    def test_off_hours_weekend_holiday_and_vacation(self):
        place = self.bot.alert_place
        self.assertEqual(place(WED.replace(hour=22)), ("off", None))
        self.assertEqual(place(WED.replace(hour=6, minute=50)), ("off", None))
        self.assertEqual(place(datetime(2026, 12, 12, 10, 0)), ("off", None))   # 토요일
        self.assertEqual(place(datetime(2026, 12, 25, 10, 0)), ("off", None))   # 성탄절
        self.assertEqual(place(WED), ("away", None))
        self.db.execute("INSERT INTO events(date, end_date, kind, category, text) VALUES('2026-12-09', '2026-12-31', 'event', '학사', '겨울방학')")
        self.assertEqual(place(WED), ("off", None))

    def test_grade_only_event_is_not_a_day_off(self):
        self.db.execute("INSERT INTO events(date, kind, category, text) VALUES('2026-12-09', 'event', '학사', '1학년 현장체험학습')")
        self.assertEqual(self.bot.alert_place(WED), ("away", None))

    def test_class_desk_and_locked(self):
        with patch("desk.tg.alert.queries.day_lessons", return_value=CLASS):
            self.assertEqual(self.bot.alert_place(WED), ("class", WED.replace(minute=40)))
            self.assertEqual(self.bot.alert_place(WED.replace(minute=45))[0], "away")   # 쉬는 시간
        self.where(DESK)
        self.assertEqual(self.bot.alert_place(WED), ("desk", None))
        self.where(LOCKED)
        self.assertEqual(self.bot.alert_place(WED), ("away", None))   # 화면이 잠겼으면 자리에 없음

    def test_input_the_app_put_in_is_not_the_teacher(self):
        del self.bot.presence   # 진짜 presence: 윈도우 입력 시각만 바꿔 끼움
        with patch("desk.tg.alert.winui.idle_seconds", return_value=30), \
                patch("desk.tg.alert.winui.screen_locked", return_value=False):
            with patch("desk.tg.alert.winui.own_input_age", return_value=None):
                self.assertEqual(self.bot.alert_place(WED)[0], "desk")     # 앱이 넣은 입력 없음: 선생님 손
            with patch("desk.tg.alert.winui.own_input_age", return_value=29.5):
                self.assertEqual(self.bot.alert_place(WED)[0], "away")     # 마지막 입력이 앱이 쪽지 보내며 깨운 것
            with patch("desk.tg.alert.winui.own_input_age", return_value=200):
                self.assertEqual(self.bot.alert_place(WED)[0], "desk")     # 앱이 넣은 뒤에 선생님이 만짐

    def test_exam_day_or_no_timetable_is_not_class(self):
        with patch("desk.tg.alert.queries.day_lessons", return_value=EXAM):
            self.assertEqual(self.bot.alert_place(WED)[0], "away")   # 시험·행사 날은 모아 두지 않고 단계대로
        with patch("desk.tg.alert.queries.day_lessons", return_value=None):
            self.assertEqual(self.bot.alert_place(WED)[0], "away")


class SoundTests(AlertTestBase):
    def test_red_sounds_only_when_away(self):
        m = self.memo("회신 부탁드립니다")
        mid = self.bot.alert(A.RED, "시험", "🔴 쪽지", item_id=m, now=WED)
        self.assertIsInstance(mid, int)
        self.assertNotIn("disable_notification", self.last())         # 자리에 없음: 소리
        self.assertEqual(self.db.get_meta("telegram_nudges") or [], [])   # 이미 울렸으니 다시 알림 없음
        self.bot.alert(A.QUIET, "시험", "⚪ 안내", now=WED)
        self.assertTrue(self.last()["disable_notification"])
        self.bot.alert(A.BUNDLE, "시험", "📦 새 버전", now=WED)
        self.assertTrue(self.last()["disable_notification"])

    def test_night_red_is_silent_without_nudge(self):
        m = self.memo("회신 부탁드립니다")
        self.bot.alert(A.RED, "시험", "🔴 쪽지", item_id=m, now=WED.replace(hour=22))
        self.assertTrue(self.last()["disable_notification"])
        self.assertEqual(self.db.get_meta("telegram_nudges") or [], [])

    def test_legacy_switch_makes_everything_sound(self):
        self.bot.handle_update(msg("예전처럼 받기"))
        self.assertTrue(self.db.get_meta("telegram_alert_legacy"))
        self.where(DESK)
        self.bot.alert(A.QUIET, "시험", "⚪ 안내", now=WED)
        self.assertNotIn("disable_notification", self.last())
        m = self.memo("회신 부탁드립니다")
        self.bot.alert(A.RED, "시험", "🔴 쪽지", item_id=m, now=WED)
        self.assertEqual(self.db.get_meta("telegram_nudges") or [], [])   # 예전처럼: 다시 알림 없음
        self.bot.handle_update(msg("새 방식으로 받기"))
        self.assertFalse(self.db.get_meta("telegram_alert_legacy"))
        self.bot.alert(A.QUIET, "시험", "⚪ 안내", now=WED)
        self.assertTrue(self.last()["disable_notification"])
        self.assertIn("새 방식으로 받습니다", self.fake.sent[-2]["text"])

    def test_send_returns_message_id_and_files_can_be_silent(self):
        first = self.bot.send("하나")
        self.assertEqual(self.bot.send("둘", silent=True, reply_to=first), first + 1)
        self.assertEqual(self.last()["reply_parameters"], {"message_id": first, "allow_sending_without_reply": True})
        self.bot.alert_file("시험", "photo.jpg", b"\xff\xd8jpg", caption="📷", photo=True)
        self.assertIn(b'name="disable_notification"\r\n\r\ntrue', self.fake.docs[-1])


class NudgeTests(AlertTestBase):
    def test_at_desk_silent_then_one_nudge_after_leaving(self):
        self.where(DESK)
        m = self.memo("회신 부탁드립니다")
        card = self.bot.alert(A.RED, "시험", "🔴 쪽지", item_id=m, now=WED)
        self.assertTrue(self.last()["disable_notification"])          # PC 앞: 소리 없이
        n = len(self.fake.sent)
        self.assertEqual(self.bot.nudge_tick(WED + timedelta(minutes=5)), [])
        self.assertEqual(self.bot.nudge_tick(WED + timedelta(minutes=11)), [])   # 아직 PC 앞: 10분 더 기다림
        self.assertEqual(len(self.fake.sent), n)
        self.where(AWAY)
        self.assertEqual(self.bot.nudge_tick(WED + timedelta(minutes=22)), [m])
        nudge = self.last()
        self.assertIn("아직 안 보셨어요", nudge["text"])
        self.assertNotIn("disable_notification", nudge)                 # 소리 나게 한 번
        self.assertEqual(nudge["reply_parameters"]["message_id"], card)   # 그 쪽지 글에 답장 모양
        self.assertEqual(self.bot.nudge_tick(WED + timedelta(minutes=40)), [])   # 한 번만
        self.assertEqual(len(self.fake.sent), n + 1)

    def test_seen_on_pc_replied_or_pressed_is_not_nudged(self):
        self.where(DESK)
        read = self.memo("회신 부탁드립니다")
        replied = self.memo("의견 주세요", sender="김가온", at="2026-12-09 09:50:00")
        pressed = self.memo("알려 주세요", sender="이하늘", at="2026-12-09 09:51:00")
        for i in (read, replied, pressed):
            self.bot.alert(A.RED, "시험", "🔴 쪽지", item_id=i, now=WED)
        self.db.execute("UPDATE items SET status = 'read' WHERE id = ?", (read,))   # PC 에서 열어 봄
        self.db.execute("INSERT INTO items(source, title, body, received_at, created_at, status) VALUES('cool_sent', '답', ?, ?, ?, 'read')",
                        ("네 알겠습니다\n\n(받는 사람: 김가온)", "2026-12-09 10:05:00", "2026-12-09 10:05:00"))
        self.bot.handle_update(press(f"o:{pressed}"))                    # 텔레그램에서 [원문 보기]
        self.where(AWAY)
        n = len(self.fake.sent)
        self.assertEqual(self.bot.nudge_tick(WED + timedelta(minutes=11)), [])
        self.assertFalse(any("아직 안 보셨어요" in m.get("text", "") for m in self.fake.sent[n:]))
        self.assertEqual(self.db.get_meta("telegram_nudges"), [])

    def test_class_memos_ring_once_at_the_bell(self):
        a, b = self.memo("회신 부탁드립니다"), self.memo("긴급 확인 바랍니다", at="2026-12-09 10:01:00")
        with patch("desk.tg.alert.queries.day_lessons", return_value=CLASS):
            first = self.bot.alert(A.RED, "시험", "🔴 쪽지 1", item_id=a, now=WED)
            self.bot.alert(A.RED, "시험", "🔴 쪽지 2", item_id=b, now=WED + timedelta(minutes=5))
            self.assertTrue(all(m["disable_notification"] for m in self.fake.sent))   # 수업 중: 소리 없이
            self.assertEqual(self.bot.nudge_tick(WED + timedelta(minutes=30)), [])
            self.assertEqual(sorted(self.bot.nudge_tick(WED.replace(minute=40))), sorted([a, b]))
        bell = self.last()
        self.assertEqual(bell["text"], "🔔 수업 중에 온 답장할 쪽지 2통이 있습니다.")
        self.assertNotIn("disable_notification", bell)
        self.assertEqual(bell["reply_parameters"]["message_id"], first)

    def test_back_to_back_class_waits_for_the_next_bell(self):
        nxt = dict(CLASS[0], p=3, start="10:40", end="11:30")
        m = self.memo("회신 부탁드립니다")
        with patch("desk.tg.alert.queries.day_lessons", return_value=CLASS + [nxt]):
            self.bot.alert(A.RED, "시험", "🔴 쪽지", item_id=m, now=WED)
            self.assertEqual(self.bot.nudge_tick(WED.replace(minute=40)), [])          # 바로 이어지는 수업
            self.assertEqual(self.bot.nudge_tick(WED.replace(hour=11, minute=30)), [m])

    def test_stale_day_or_off_hours_drops_nudges(self):
        self.where(DESK)
        m = self.memo("회신 부탁드립니다")
        self.bot.alert(A.RED, "시험", "🔴 쪽지", item_id=m, now=WED.replace(hour=20, minute=55))
        self.where(AWAY)
        self.assertEqual(self.bot.nudge_tick(WED.replace(hour=21, minute=10)), [])
        self.assertEqual(self.db.get_meta("telegram_nudges"), [])


class NotifyRoutingTests(AlertTestBase):
    def test_memo_list_rings_only_for_red_memos(self):
        self.env.config.values.update(telegram_cool_summary=False, telegram_cool_text=False)
        info = self.memo("교무실 복사기 수리가 끝났습니다")
        self.bot.notify_collect({"items": 1, "new_ids": [info], "deadlines": 0}, "schedule")
        self.assertTrue(self.last()["disable_notification"])            # 안내만: 소리 없이
        ask = self.memo("내일 회의 참석 여부 회신 부탁드립니다", at="2026-12-09 09:58:00")
        with patch("desk.tg.alert.datetime") as fake_dt:
            fake_dt.now.return_value = WED
            fake_dt.combine, fake_dt.strptime = datetime.combine, datetime.strptime
            self.bot.notify_collect({"items": 1, "new_ids": [ask], "deadlines": 0}, "schedule")
        self.assertNotIn("disable_notification", self.last())           # 답장할 쪽지: 소리

    def test_short_memo_text_card_uses_memo_level(self):
        self.env.config.values.update(telegram_cool_summary=False, telegram_cool_text=True)
        ask = self.memo("회신 부탁드립니다")
        with patch("desk.tg.alert.datetime") as fake_dt:
            fake_dt.now.return_value = WED
            fake_dt.combine, fake_dt.strptime = datetime.combine, datetime.strptime
            self.bot.notify_collect({"items": 1, "new_ids": [ask], "deadlines": 0}, "schedule")
        cards = [m for m in self.fake.sent if "회신 부탁드립니다" in m.get("text", "")]
        self.assertTrue(any("disable_notification" not in m for m in cards))

    def test_new_version_and_menu_notes_are_silent(self):
        self.bot.notify_update({"version": "9.9.9"})
        self.assertTrue(self.last()["disable_notification"])
        self.db.set_meta("telegram_update_pending", "0.0.1")              # 업데이트가 끝나지 않음: 🔴
        self.bot.announce_update_result()
        self.assertIn("끝나지 않은 것 같습니다", self.last()["text"])


class EntrustedMemoTests(test_coolsend.TelegramBase):
    """잠금 중 텔레그램으로 맡긴 쪽지의 뒤늦은 결과: 보냈으면 소리 없이, 못 보냈으면 🔴 (자리에 없을 때 소리)."""
    queue_one = test_coolsend.CoolQueueTests.queue_one

    def setUp(self):
        super().setUp()
        self.bot.alert_place = lambda now: ("away", None)

    def test_sent_later_is_silent(self):
        self.queue_one()
        self.ui.locked = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertIn("보냈습니다 (PC 잠금이 풀려서)", self.fake.sent[-1]["text"])
        self.assertTrue(self.fake.sent[-1]["disable_notification"])

    def test_dropped_or_left_after_restart_rings(self):
        self.queue_one()
        self.bot.cool_queue[0]["day"] = "2026-12-01"   # 그날 안에 잠금이 안 풀림
        self.bot.flush_cool_queue()
        self.assertIn("보내지 않고 버렸습니다", self.fake.sent[-1]["text"])
        self.assertNotIn("disable_notification", self.fake.sent[-1])
        self.queue_one()
        bot = Bot(self.env.db, self.env.config, self.env.collector)   # 앱이 다시 켜짐
        bot.sync, bot.cool_ui, bot.alert_place = True, self.ui, self.bot.alert_place
        bot.tell_cool_left()
        self.assertIn("못 보낸 쪽지가 있습니다", self.fake.sent[-1]["text"])
        self.assertNotIn("disable_notification", self.fake.sent[-1])


if __name__ == "__main__":
    unittest.main()
