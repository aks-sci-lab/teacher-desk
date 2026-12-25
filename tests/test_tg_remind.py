"""다가오는 일정·할 일 텔레그램 알림 (2026-12-08 선생님 "긴급: 다가오는 해야 할 일은 텔레그램으로 알리기")."""

import unittest
from datetime import datetime

from desk.telegram import COMMANDS, HELP, MENU_ACTIONS, SUBMENUS, Bot
from desk.tg import remind
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg, press

DAY = "2026-12-08"


def at(hm, day=DAY):
    return datetime.fromisoformat(f"{day} {hm}:00")


class RemindTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.env.db.set_meta("telegram_chat_id", CHAT)
        db = self.env.db
        db.execute("INSERT INTO events(date, time, kind, category, text) VALUES(?, '14:00', 'event', '회의', '과학과 협의회')", (DAY,))
        db.execute("INSERT INTO events(date, kind, category, text) VALUES(?, 'deadline', '제출', '학업성적관리 계획 제출')", (DAY,))
        db.execute("INSERT INTO events(date, kind, category, text, done) VALUES(?, 'deadline', '제출', '이미 낸 보고서', 1)", (DAY,))
        db.execute("INSERT INTO events(date, kind, category, text) VALUES('2026-12-09', 'event', '행사', '내일 행사')")
        db.execute("INSERT INTO todos(text, date, time, origin, created_at) VALUES('김가온 상담', ?, '15:30', 'manual', ?)", (DAY, DAY))
        db.execute("INSERT INTO todos(text, date, origin, created_at) VALUES('가정통신문 걷기', ?, 'manual', ?)", (DAY, DAY))
        db.set_meta("ai_weekly", {"text": "## 꼭 할 일\n- 12/8(화) · 방과후 신청서 정리 [1]\n- 12/10(목) · 다른 날 할 일\n", "ids": []})

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def texts(self):
        return [m["text"] for m in self.fake.sent]

    def test_morning_digest_lists_date_only_items_once(self):
        self.assertEqual(self.bot.remind_tick(at("07:00")), [])        # 아침 시각 전
        sent = self.bot.remind_tick(at("07:31"))
        self.assertEqual(len(sent), 1)
        text = sent[0]
        for word in ("학업성적관리 계획 제출", "가정통신문 걷기", "방과후 신청서 정리", "2건은 30분 전"):
            self.assertIn(word, text)
        for word in ("이미 낸 보고서", "내일 행사", "다른 날 할 일", "과학과 협의회"):   # 끝낸 일·다른 날·시각 있는 일은 빼고
            self.assertNotIn(word, text)
        self.assertEqual(self.bot.remind_tick(at("07:32")), [])        # 두 번 보내지 않음
        self.assertEqual(self.bot.remind_tick(at("09:00")), [])

    def test_timed_items_30_minutes_before_once(self):
        self.bot.remind_tick(at("07:31"))
        self.assertEqual(self.bot.remind_tick(at("13:20")), [])
        sent = self.bot.remind_tick(at("13:30"))
        self.assertEqual(len(sent), 1)
        self.assertIn("30분 뒤 (14:00)", sent[0])
        self.assertIn("과학과 협의회", sent[0])
        self.assertEqual(self.bot.remind_tick(at("13:45")), [])        # 두 번 보내지 않음
        self.assertEqual(self.bot.remind_tick(at("14:30")), [])        # 지난 일은 알리지 않음
        self.assertIn("김가온 상담", self.bot.remind_tick(at("15:10"))[0])
        # 시각을 바꾸면 새 시각에 맞춰 다시
        self.env.db.execute("UPDATE events SET time = '16:00' WHERE text = '과학과 협의회'")
        self.assertIn("(16:00)", self.bot.remind_tick(at("15:45"))[0])

    def test_alert_that_failed_to_send_is_tried_again(self):
        """보내다 실패하면(인터넷 끊김) '보냄'으로 적지 않아 다음 차례에 다시 보냄 — 전에는 그 알림이 영영 안 갔음."""
        from unittest.mock import patch
        with patch.object(self.bot, "send", side_effect=OSError("인터넷 끊김")):
            with self.assertRaises(OSError):
                self.bot.remind_tick(at("07:31"))
        self.assertEqual(self.bot.reminded(), {})
        self.assertEqual(len(self.bot.remind_tick(at("07:32"))), 1)     # 다시 연결되면 아침 알림이 감
        self.assertEqual(self.bot.remind_tick(at("07:33")), [])
        with patch.object(self.bot, "send", side_effect=OSError("인터넷 끊김")):
            with self.assertRaises(OSError):
                self.bot.remind_tick(at("13:30"))
        sent = self.bot.remind_tick(at("13:40"))                         # 14:00 회의 알림을 늦게라도 보냄
        self.assertEqual(len(sent), 1)
        self.assertIn("20분 뒤 (14:00)", sent[0])
        self.assertEqual(self.bot.remind_tick(at("13:41")), [])

    def test_two_alerts_one_fails_only_that_one_is_sent_again(self):
        from unittest.mock import patch
        self.env.db.execute("INSERT INTO events(date, time, kind, category, text) VALUES(?, '14:00', 'event', '회의', '학년 협의회')", (DAY,))
        self.bot.remind_tick(at("07:31"))
        real, calls = self.bot.send, []

        def second_fails(text, *a, **k):
            calls.append(text)
            if len(calls) == 2:
                raise OSError("인터넷 끊김")
            return real(text, *a, **k)

        with patch.object(self.bot, "send", side_effect=second_fails):
            with self.assertRaises(OSError):
                self.bot.remind_tick(at("13:30"))
        again = self.bot.remind_tick(at("13:31"))
        self.assertEqual(again, [calls[1].replace("30분 뒤", "29분 뒤")])   # 못 보낸 것만 다시, 보낸 것은 두 번 안 감

    def test_late_start_still_sends_morning_and_done_items_skipped(self):
        self.env.db.execute("UPDATE todos SET done = 1 WHERE text = '김가온 상담'")
        sent = self.bot.remind_tick(at("13:40"))   # PC 를 늦게 켬: 아침 묶음 + 곧 시작할 협의회
        self.assertEqual(len(sent), 2)
        self.assertIn("1건은 30분 전", sent[0])
        self.assertEqual(self.bot.remind_tick(at("15:10")), [])     # 끝낸 할 일은 알리지 않음
        self.assertEqual(self.bot.remind_tick(at("17:30", "2026-12-09")), [])   # 다음 날 저녁: 아침 알림 시간 지남

    def test_off_or_unpaired_sends_nothing(self):
        self.env.config.values["telegram_remind"] = False
        self.assertEqual(self.bot.remind_tick(at("07:31")), [])
        self.env.config.values["telegram_remind"] = True
        self.env.db.set_meta("telegram_chat_id", None)
        self.assertEqual(self.bot.remind_tick(at("07:31")), [])
        self.assertEqual(self.fake.sent, [])

    def test_old_records_are_pruned(self):
        self.bot.remind_tick(at("07:31"))
        self.bot.remind_tick(at("07:31", "2026-12-20"))
        self.assertFalse([k for k, v in self.bot.reminded().items() if v == DAY])

    def test_remind_command_shows_and_toggles(self):
        self.assertEqual(COMMANDS["알림"], "remind")
        self.assertEqual(COMMANDS["/remind"], "remind")   # '/' 목록 8개에서는 빠졌지만 (T5) 쳐서 보내면 됨
        self.assertIn("remind", [a for _, rows in SUBMENUS.values() for row in rows for _, a in row])
        self.assertEqual(MENU_ACTIONS["remind"], "알림")
        self.assertIn("알림 —", HELP)
        self.bot.handle_update(msg("/remind"))
        last = self.fake.sent[-1]
        self.assertIn("켜짐", last["text"])
        button = last["reply_markup"]["inline_keyboard"][0][0]
        self.assertEqual(button["callback_data"], "rm:off")
        self.bot.handle_update(press("rm:off"))
        self.assertFalse(self.env.config["telegram_remind"])
        self.bot.handle_update(press("mn:remind"))
        self.assertIn("꺼짐", self.fake.sent[-1]["text"])
        self.bot.handle_update(press("rm:on"))
        self.assertTrue(self.env.config["telegram_remind"])
        self.assertIsNone(self.bot.handle_update(press("rm:x")))

    def test_hhmm(self):
        self.assertEqual(remind.hhmm("9:05~10:00"), (9, 5))
        self.assertIsNone(remind.hhmm("오후"))
        self.assertIsNone(remind.hhmm("25:00"))


class RemindDuplicateTests(unittest.TestCase):
    """같은 일이 여러 출처(쪽지·공문·AI 요약·할 일로 옮김)에서 와도 텔레그램 알림은 한 번 (선생님 12-08 "중복 정보가 계속 와")."""

    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.env.db.set_meta("telegram_chat_id", CHAT)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def item(self, source, title):
        return self.env.db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at, registered) VALUES(?, ?, '본문', ?, ?, 1)",
            (source, title, DAY, DAY))

    def event(self, text, kind="deadline", time=None, item_id=None):
        return self.env.db.execute("INSERT INTO events(item_id, date, time, kind, category, text) VALUES(?, ?, ?, ?, '제출', ?)",
                                   (item_id, DAY, time, kind, text))

    def test_same_deadline_from_memo_doc_and_ai_listed_once(self):
        cool = self.item("cool", "[교무부] 학업성적관리 계획 제출")
        edu = self.item("edufine", "학업성적관리 계획 제출")
        self.event("학업성적관리 계획 제출", item_id=cool)
        self.event("학업성적관리 계획 제출", item_id=edu)
        other = self.item("cool", "방과후 신청서")
        self.env.db.set_meta("ai_weekly", {
            "text": "## 꼭 할 일\n- 12/8(화) · 학업성적관리 계획 제출 [1]\n- 12/8(화) · 학업성적관리계획 제출\n- 12/8 · 다른 일 [2]\n",
            "ids": [cool, other],
            "updates": [{"text": "## 꼭 할 일\n- 12/8 · 학업성적관리 계획 제출\n", "ids": [edu]}]})
        text = self.bot.remind_tick(at("07:31"))[0]
        self.assertEqual(text.count("학업성적관리"), 1, text)
        self.assertIn("다른 일", text)
        self.assertIn("해야 할 일 2건", text)

    def test_event_moved_to_todo_listed_once(self):
        eid = self.event("과학 보고서 제출")
        self.env.db.execute("INSERT INTO todos(text, date, event_id, origin, created_at) VALUES('과학 보고서 제출', ?, ?, 'event', ?)",
                            (DAY, eid, DAY))
        ai_key = "todo|12/8|가정통신문걷기"
        self.env.db.execute("INSERT INTO todos(text, date, origin, hide_key, created_at) VALUES('통신문 걷기', ?, 'ai', ?, ?)",
                            (DAY, ai_key, DAY))
        self.env.db.set_meta("ai_weekly", {"text": "## 꼭 할 일\n- 12/8 · 가정통신문 걷기\n", "ids": []})
        text = self.bot.remind_tick(at("07:31"))[0]
        self.assertEqual(text.count("과학 보고서"), 1, text)
        self.assertNotIn("가정통신문", text)     # AI 줄은 할 일로 옮겼으니 할 일 줄('통신문 걷기')만
        self.assertIn("통신문 걷기", text)
        self.assertIn("☑ 할 일 · 과학 보고서", text)

    def test_timed_same_meeting_from_two_sources_once(self):
        a, b = self.item("cool", "협의회 안내"), self.item("edufine", "협의회 안내 공문")
        eid = self.event("과학과 협의회", kind="event", time="14:00", item_id=a)
        self.event("과학과 협의회", kind="event", time="14:00", item_id=b)
        sent = self.bot.remind_tick(at("13:30"))
        self.assertEqual(sum("과학과 협의회" in t for t in sent), 1, sent)
        # 알림을 받은 뒤 그 일정을 할 일로 옮겨도 같은 시각·같은 글은 다시 안 옴
        self.env.db.execute("INSERT INTO todos(text, date, time, event_id, origin, created_at) VALUES('과학과 협의회', ?, '14:00', ?, 'event', ?)",
                            (DAY, eid, DAY))
        self.assertEqual(self.bot.remind_tick(at("13:40")), [])


if __name__ == "__main__":
    unittest.main()
