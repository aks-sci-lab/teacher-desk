"""텔레그램 개편 T5: 아래 단추 6개·'/' 명령 8개·도움말 한 화면·브리핑 AI 요약 접기·답장할 쪽지 먼저·찾기에 업무 폴더 파일.

가짜 텔레그램만 씀 (진짜 텔레그램 서버에는 접속하지 않음). 이름은 지어낸 것(김가온·이하늘).
"""
import unittest
from unittest.mock import patch

from desk import ttgroups
from desk.collect import add_text_item
from desk.telegram import ARG_COMMANDS, BOT_MENU, COMMANDS, HELP_SHORT, KEYBOARD, Bot
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg, press


class Menu6Tests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.db.set_meta("telegram_chat_id", CHAT)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    @staticmethod
    def labels(message):
        return {b["text"]: b["callback_data"] for row in message["reply_markup"]["inline_keyboard"] for b in row}

    def test_eight_slash_commands_all_work(self):
        for c in BOT_MENU:
            slash = "/" + c["command"]
            self.assertTrue(slash in COMMANDS or slash in ARG_COMMANDS or c["command"] == "progress", slash)
            self.assertLessEqual(len(c["description"]), 256)
        self.assertEqual(COMMANDS["/timetable"], "g-schedule")
        self.assertIn("진도표", self.bot.handle_update(msg("/progress")))

    def test_help_is_one_screen_with_more_button(self):
        self.assertEqual(len(HELP_SHORT.splitlines()), 9)   # 머리 한 줄 + 8줄
        self.bot.handle_update(msg("도움말"))
        self.assertEqual(self.fake.sent[-1]["text"], HELP_SHORT)
        self.bot.handle_update(press(self.labels(self.fake.sent[-1])["📖 자세히 (전체 명령)"], message_id=3))
        self.assertIn("업무 데스크 명령 (전체)", self.fake.edited[-1]["text"])
        self.bot.handle_update(press("mn:helpshort", message_id=3))
        self.assertEqual(self.fake.edited[-1]["text"], HELP_SHORT)

    def test_old_keyboard_gets_new_board_once(self):
        self.db.set_meta("telegram_menu_pending", True)
        self.bot.handle_update(msg("📅 달력"))                 # 옛 판 단추
        notice, hub = self.fake.sent[-2:]
        self.assertIn("6개로 바꿨습니다", notice["text"])
        self.assertEqual(notice["reply_markup"]["keyboard"], KEYBOARD)
        self.assertTrue(notice["disable_notification"])
        self.assertIn("🗓 시간표·일정", hub["text"])
        self.assertIsNone(self.db.get_meta("telegram_menu_pending"))
        before = len(self.fake.sent)
        self.bot.handle_update(msg("☑ 출결"))
        self.assertEqual(len(self.fake.sent), before + 1)      # 다시 알리지 않음

    def test_brief_folds_ai_summary_behind_button(self):
        a = add_text_item(self.db, "cool", "연수 신청은 금요일까지", title="연수 신청 안내", received_at="2026-12-09 09:00:00")["id"]
        self.db.set_meta("ai_weekly", {"at": "2026-12-09 11:00", "ids": [a], "text": "## 꼭 할 일 (마감 순)\n- 12/11(금) · 연수 신청 [1]"})
        out = self.bot.handle_update(msg("📋 브리핑"))
        self.assertNotIn("지난 1주일 요약", out)
        self.assertNotIn("지난 1주일 요약", self.fake.sent[-1]["text"])
        button = self.labels(self.fake.sent[-1])
        self.assertEqual(list(button), ["🧠 AI 요약 보기 (1줄)"])
        self.bot.handle_update(press(button["🧠 AI 요약 보기 (1줄)"], message_id=8))
        got = self.fake.edited[-1]
        self.assertEqual(got["message_id"], 8)
        self.assertIn("- 12/11(금) · 연수 신청 [1]", got["text"])
        self.assertEqual(got["reply_markup"]["inline_keyboard"], [])
        self.bot.handle_update(msg("원문 1"))                   # 번호는 펼칠 때 다시 매긴 대로
        self.assertIn("연수 신청은 금요일까지", self.fake.sent[-1]["text"])

    def test_messenger_puts_reply_memos_first(self):
        add_text_item(self.db, "cool", "복사기 수리가 끝났습니다\n(보낸 사람: 김가온)", title="복사기", received_at="2026-12-09 10:00:00")
        add_text_item(self.db, "cool", "내일 회의 참석 여부 회신 부탁드립니다.\n(보낸 사람: 이하늘)", title="회의 참석",
                      received_at="2026-12-09 09:00:00")
        self.bot.handle_update(msg("💬 메신저"))
        text = self.fake.sent[-1]["text"]
        self.assertIn("🔴 답장할 쪽지 1", text)
        self.assertLess(text.index("이하늘"), text.index("김가온"))   # 늦게 왔어도 답장할 쪽지가 위
        self.assertIn("1. 🔴", text)
        self.assertIn("✉ 새 쪽지 보내기", self.labels(self.fake.sent[-1]))

    def test_find_shows_work_folder_file_names_only(self):
        add_text_item(self.db, "cool", "연수 신청서를 내 주세요", title="연수 신청", received_at="2026-12-09 09:00:00")
        found = [{"path": "2026학년도/연수/김가온 연수 신청서.hwp", "score": 3.0}]
        with patch("desk.tg.reads.folder_on", return_value=True), patch("desk.tg.hubs.folder_on", return_value=True), \
                patch("desk.tg.reads.folderdoc.search", return_value=found):
            self.bot.handle_update(msg("🔍 찾기"))
            self.assertIn("업무 폴더 파일", self.fake.sent[-1]["text"])
            self.bot.handle_update(msg("연수 신청"))
        text = self.fake.sent[-1]["text"]
        self.assertIn("📂 업무 폴더 파일 1개", text)
        self.assertIn("연수 신청서.hwp", text)
        self.assertNotIn("2026학년도/", text)                      # 폴더 경로는 안 보냄
        self.assertEqual(self.fake.docs, [])                       # 파일은 보내지 않음
        with patch("desk.tg.reads.folder_on", return_value=False):
            self.assertNotIn("업무 폴더", self.bot.search_text("연수 신청")[0])

    def test_schedule_hub_and_saved_groups(self):
        self.bot.handle_update(msg("🗓 시간표·일정"))
        hub = self.fake.sent[-1]
        self.assertIn("불러온 시간표가 없습니다", hub["text"])
        self.assertEqual(list(self.labels(hub))[:4], ["📚 내일 수업", "🏫 우리 반 시간표", "👥 빈 시간", "📘 진도"])
        self.bot.handle_update(press("mn:free", message_id=4))      # 모임이 없으면 예전처럼 이름을 물음
        self.assertEqual(self.bot.dialog["kind"], "freenames")
        self.db.set_meta(ttgroups.META, [{"name": "과학과 협의회", "members": ["김철수"]}])
        self.bot.handle_update(press("mn:free", message_id=4))
        self.assertEqual(list(self.labels(self.fake.edited[-1])), ["👥 과학과 협의회", "← 시간표·일정"])
        with patch.object(Bot, "timetable_command", return_value="빈 시간") as tt:
            self.bot.handle_update(press("mn:fg:0", message_id=4))
        kind, args = tt.call_args.args[1:3]
        self.assertEqual((kind, "".join(args["names"])), ("free", "과학과협의회"))
        self.assertIn("모임 목록이 바뀌었습니다", self.bot.handle_update(press("mn:fg:7", message_id=4)))
        self.bot.handle_update(press("mn:tomorrow", message_id=4))   # 화면 안 단추는 그 자리에서
        self.assertEqual(list(self.labels(self.fake.edited[-1])), ["← 🗓 시간표·일정"])


if __name__ == "__main__":
    unittest.main()
