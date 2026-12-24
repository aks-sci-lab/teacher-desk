"""2026-12-24 기능 검증 — 사라지거나 새는 것: T1 잠금 중 맡긴 쪽지, TG16 /문서 의 학생 자료 체크, B2 할 일로 옮긴 자료의 마감."""

import unittest
from datetime import date, timedelta

from desk import itemdone, refpick
from desk.collect import add_text_item
from desk.telegram import Bot
from desk.tg import coolkeep
from tests import test_coolsend, test_tg_docwrite, test_todos
from tests.test_collect import Env
from tests.test_reply_pick import NOW, index
from tests.test_telegram_more import press


class WaitingMemoTests(test_coolsend.TelegramBase):
    queue_one = test_coolsend.CoolQueueTests.queue_one

    def restart(self):
        """앱을 껐다 켠 것처럼: 같은 DB 로 새 봇."""
        old, self.bot = self.bot, Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync, self.bot.cool_ui = True, old.cool_ui
        self.bot.tell_cool_left()

    def test_restart_asks_instead_of_sending(self):
        self.queue_one()
        self.restart()
        self.ui.locked = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual(self.ui.sent, [])                       # 저절로 보내지 않음
        text = self.fake.sent[-1]["text"]
        for word in ("못 보낸 쪽지가 있습니다", "이영희", "내일 회의 3시", "누르셔야 보냅니다"):
            self.assertIn(word, text)
        send, drop = [b["callback_data"] for b in self.buttons()]
        n = len(self.fake.sent)
        self.restart()                                           # 또 켜져도 두 번 알리지 않고, 단추는 그대로 됨
        self.assertEqual(len(self.fake.sent), n)
        self.bot.handle_update(press(send))
        self.assertEqual([m["body"] for m in self.ui.sent], ["내일 회의 3시"])
        self.bot.handle_update(press(send))
        self.assertEqual(len(self.ui.sent), 1)                   # 두 번 눌러도 한 번만
        self.assertIn("이미 보냈거나 버린", self.fake.edited[-1]["text"])
        self.assertEqual(self.env.db.get_meta(coolkeep.META), [])

    def test_drop_and_old_cancel_button(self):
        cancel = self.queue_one()
        self.restart()
        self.bot.handle_update(press(cancel))                    # 예전 글의 [대기 취소] 도 됨
        self.assertIn("버렸습니다", self.fake.edited[-1]["text"])
        self.restart()
        self.assertEqual((self.ui.sent, self.bot.cool_left), ([], []))

    def test_still_locked_goes_back_to_waiting(self):
        self.queue_one()
        self.restart()
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertIn("대기해 두었습니다", self.fake.sent[-1]["text"])
        self.assertEqual(len(self.env.db.get_meta(coolkeep.META)), 1)
        self.ui.locked = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual(len(self.ui.sent), 1)
        self.assertEqual(self.env.db.get_meta(coolkeep.META), [])

    def test_stopped_while_sending_says_check_first(self):
        self.queue_one()
        self.ui.locked = False
        orig, seen = self.ui.paste_body, []
        self.ui.paste_body = lambda c, b: seen.append(self.env.db.get_meta(coolkeep.META)) or orig(c, b)
        self.bot.flush_cool_queue()
        self.env.db.set_meta(coolkeep.META, seen[0])             # 보내는 순간 꺼졌다면 DB 에 남아 있을 것
        self.restart()
        self.assertIn("보낸 쪽지함을 먼저 확인", self.fake.sent[-1]["text"])

    def test_offline_at_start_tells_later_and_other_chat_never(self):
        self.queue_one()
        n = len(self.fake.sent)
        send, Bot.send = Bot.send, lambda *a, **k: (_ for _ in ()).throw(OSError("끊김"))
        try:
            self.restart()
        finally:
            Bot.send = send
        self.assertEqual(len(self.fake.sent), n)
        self.bot.tell_cool_left()
        self.assertIn("못 보낸 쪽지", self.fake.sent[-1]["text"])
        rows = self.env.db.get_meta(coolkeep.META)
        self.env.db.set_meta(coolkeep.META, [{**rows[0], "cid": 999, "told": False}])
        n = len(self.fake.sent)
        self.restart()
        self.assertEqual((len(self.fake.sent), self.bot.cool_left), (n, []))


class DocPresetTests(test_tg_docwrite.TelegramDocWriteTests):
    def test_student_record_is_not_checked_and_unrelated_not_checked(self):
        (self.folder / "상담").mkdir()
        (self.folder / "상담" / "가짜하나 학생 상담 기록.txt").write_text("학생: 가짜하나\n상담 내용: 진로 고민", encoding="utf-8")
        (self.folder / "학부모 상담 주간 안내문.txt").write_text("학부모 상담 주간 안내드립니다. 신청서를 내 주세요.", encoding="utf-8")
        self.env.config.values["folderdoc_folder"] = str(self.folder)
        self.say("/색인")
        view = self.say("/문서 상담 안내문")
        lines = [x for x in view.splitlines() if "상담 기록" in x]
        self.assertTrue(lines and all(x.startswith("▫️") and x.endswith("학생 자료") for x in lines), view)
        self.assertTrue(any(x.startswith("✅") and "주간 안내문" in x for x in view.splitlines()), view)
        view = self.say("/문서 불조심 표어")
        self.assertNotIn("✅ ", view.replace("(✅ ", ""))
        did = self.bot.dialog["id"]
        self.assertIn("하나 이상 고르거나", self.press(f"dlg:{did}:dn"))
        self.assertEqual(self.prompts, [])


# 물려받은 시험은 그 파일에서 이미 돎
for _name in [n for n in dir(test_tg_docwrite.TelegramDocWriteTests) if n.startswith("test_")]:
    setattr(DocPresetTests, _name, None)


class RefpickMakeTests(unittest.TestCase):
    def test_chat_still_allows_student_file_when_asked(self):
        env = Env()
        try:
            index(env.db, [("2026학년도/상담/학생 상담 기록.txt", NOW, "a")])
            got = lambda **k: [f["preset"] for f in refpick.suggest(env.db, "/w", "학생 상담 기록 정리해줘", this_year=2026, **k)["files"]]   # noqa: E731
            self.assertEqual((got(), got(make=True)), ([True], [False]))
        finally:
            env.close()


class TodoDeadlineTests(unittest.TestCase):
    setUpClass = classmethod(test_todos.TodoApiTests.setUpClass.__func__)
    tearDownClass = classmethod(test_todos.TodoApiTests.tearDownClass.__func__)
    req = test_todos.TodoApiTests.req

    def test_deadline_comes_along(self):
        db = self.env.db
        day = lambda n: (date.today() + timedelta(days=n)).isoformat()   # noqa: E731
        it = add_text_item(db, "cool", "설문 부탁드립니다", title="설문", received_at=f"{day(-1)} 09:00:00")["id"]
        add = lambda d, kind, end=None, time=None, done=0: db.execute(   # noqa: E731
            "INSERT INTO events(item_id, date, end_date, time, kind, text, done) VALUES(?, ?, ?, ?, ?, '설문', ?)", (it, d, end, time, kind, done))
        self.assertEqual(itemdone.next_deadline(db, it), {})
        add(day(-3), "deadline")                 # 지난 마감
        add(day(1), "event")                     # 행사
        add(day(2), "deadline", done=1)          # 끝낸 마감
        add(day(9), "deadline")
        add(day(-2), "deadline", end=day(5), time="17:00")   # 기간 마감은 끝나는 날
        t = self.req("POST", "/api/todos", {"text": "설문", "item_id": it, "origin": "item"})[1]
        self.assertEqual((t["date"], t["time"]), (day(5), "17:00"))
        t2 = self.req("POST", "/api/todos", {"text": "직접 쓴 일", "origin": "manual"})[1]
        self.assertIsNone(t2["date"])

    def test_dateless_todo_does_not_hide_deadline_reminder(self):
        db, today = self.env.db, date.today()
        it = add_text_item(db, "cool", "이수증 부탁", title="이수증 제출", received_at=f"{today} 08:00:00")["id"]
        db.execute("UPDATE items SET registered = 1 WHERE id = ?", (it,))
        db.execute("INSERT INTO events(item_id, date, kind, text) VALUES(?, ?, 'deadline', '이수증')", (it, today.isoformat()))
        tid = db.execute("INSERT INTO todos(text, item_id, origin, created_at) VALUES('이수증 챙기기', ?, 'item', '')", (it,))
        bot = Bot(db, self.env.config, None)
        self.assertIn("이수증 제출", [x["text"] for x in bot.remind_items(today)])
        db.execute("UPDATE todos SET date = ? WHERE id = ?", (today.isoformat(), tid))
        self.assertEqual([x["text"] for x in bot.remind_items(today) if "이수증" in x["text"]], ["이수증 챙기기"])   # 날짜가 있으면 한 번만


if __name__ == "__main__":
    unittest.main()
