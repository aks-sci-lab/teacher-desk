"""수신함 쿨메신저 표시 다듬기 (0.6.34): 학교 PC 쿨메신저 쪽지 모양(가짜 이름·내용)으로 확인."""
import unittest
from datetime import date
from types import SimpleNamespace

from desk import extract, server
from desk.collect import (add_text_item, drop_head_events, retitle_cool_files, archive_resent, archive_resent_all, archive_tool_items, cool_text,
                          cool_title, folder_title, is_tool_file, scan_folder)
from tests.test_collect import Env


def memo(body, sender="김교사(김교사)"):
    return cool_text({"body": body, "sender": sender, "files": []})


class CoolTitleTests(unittest.TestCase):
    def test_cut_title_becomes_first_line(self):
        # 쿨메신저가 본문 앞 30글자를 이어 붙여 만든 제목 → 첫 줄
        body = "2027년 인사자문위원 선출 안내\n 안녕하세요~ 안내드립니다\n-기존 인사자문위원 임기는 12월 31일로 종료됩니다."
        self.assertEqual(cool_title("2027년 인사자문위원 선출 안내 안녕하세요~ 안내드립", body), "2027년 인사자문위원 선출 안내")

    def test_short_first_line_joins_next(self):
        body = "설문부탁드립니다~~\n\n[설문] 2027년 과학교과군 인사자문위원 선출\n\n아래 '설문' 버튼을 누르면 이동합니다."
        self.assertEqual(cool_title("설문부탁드립니다~~ [설문] 2027년 과학교과군 인사", body),
                         "설문부탁드립니다~~ [설문] 2027년 과학교과군 인사자문위원 선출")

    def test_greeting_line_joins_next(self):
        body = "안녕하세요 선생님들 ~ 김교사 입니다.\n\n시험지 검토해보셨나요 오늘 3교시까지 받고\n이상없으면 제출하겠습니다."
        self.assertEqual(cool_title("안녕하세요 선생님들 ~ 김교사 입니다. 시험지 검토해보", body),
                         "안녕하세요 선생님들 ~ 김교사 입니다. 시험지 검토해보셨나요 오늘 3교시까지 받고")

    def test_reply_header_is_not_title(self):
        only_quote = "\n\n\n나교사님이 보낸글 >>2026/11/30 15:35:49 (월)\n공람 처리 했습니다~"
        self.assertEqual(cool_title("나교사님이 보낸글 >>2026/11/30 15:35:4", only_quote), "답장: 공람 처리 했습니다~")
        with_text = "네~ 확인했습니다.\n\n나교사님이 보낸글 >>2026/11/30 09:40:06 (월)\n시험지 오늘 3교시까지 제출"
        self.assertEqual(cool_title("네~ 확인했습니다. 나교사님이 보낸글 >>2026/11", with_text), "네~ 확인했습니다.")

    def test_typed_title_kept(self):
        self.assertEqual(cool_title("[협조] 가족과 함께하는 과학", "관련 공문 공람해두었습니다~"), "[협조] 가족과 함께하는 과학")
        self.assertEqual(cool_title("설문", "[설문] 2027년 인사자문위원 선출"), "설문")


class CoolEventsTests(unittest.TestCase):
    def test_reply_header_and_quote_are_not_events(self):
        text = "네~ 확인했습니다.\n\n나교사님이 보낸글 >>2026/11/30 09:40:06 (월)\n시험지 검토 오늘 3교시까지 받고 제출하겠습니다."
        a = extract.analyze(text, ref=date(2026, 11, 30))
        self.assertEqual(a["events"], [])
        self.assertEqual(a["category"], "참고")

    def test_forward_header_skipped_but_content_kept(self):
        text = ("급식신청 기간이 오늘까지니 꼭 전달 부탁드립니다!\n\n"
                "오수민님의 보낸 메시지 전달 >> 2026/11/24 10:00:00 (화)\n조사기간: 2026. 11. 25.(수) ~ 2026. 12. 10.(목)")
        a = extract.analyze(text, ref=date(2026, 12, 1))
        dates = [e["date"] for e in a["events"]]
        self.assertNotIn("2026-11-24", dates)
        self.assertIn("2026-11-25", dates)
        self.assertFalse(any("보낸 메시지 전달" in s for s in a["summary"]))

    def test_meeting_room_is_not_meeting(self):
        text = "2027학년도 파견교사 선발 계획 안내\n면접심사 2026. 12. 17.(목) 15:00\n장소: 과학관 3층 회의실"
        a = extract.analyze(text, ref=date(2026, 11, 30))
        self.assertNotEqual(a["category"], "회의")


class ResentTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def status(self, item_id):
        return self.env.db.one("SELECT status FROM items WHERE id = ?", (item_id,))["status"]

    def test_resent_memo_archives_older(self):
        db = self.env.db
        first = memo("[설문] 2027년 과학교과군 인사자문위원 선출\n\n아래 '설문' 버튼을 누르면 이동합니다.")
        second = memo("설문부탁드립니다~~\n\n[설문] 2027년 과학교과군 인사자문위원 선출\n\n아래 '설문' 버튼을 누르면 이동합니다.")
        a = add_text_item(db, "cool", first, title="설문", received_at="2026-12-01 09:08:45")
        b = add_text_item(db, "cool", second, title="설문부탁드립니다~~", received_at="2026-12-01 09:09:02")
        self.assertEqual(archive_resent(db, b["id"], second, "2026-12-01 09:09:02"), 1)
        self.assertEqual(self.status(a["id"]), "archived")
        self.assertEqual(self.status(b["id"]), "new")

    def test_other_sender_or_late_is_kept(self):
        db = self.env.db
        body = "[설문] 2027년 과학교과군 인사자문위원 선출"
        a = add_text_item(db, "cool", memo(body, "박교사(박교사)"), received_at="2026-12-01 09:08:45")
        c = add_text_item(db, "cool", memo(body + "\n어제 보낸 설문입니다", "김교사(김교사)"), received_at="2026-12-01 09:00:00")
        late = memo("다시 부탁드립니다\n" + body + "\n어제 보낸 설문입니다")
        d = add_text_item(db, "cool", late, received_at="2026-12-01 10:00:00")
        archive_resent(db, d["id"], late, "2026-12-01 10:00:00")
        self.assertEqual(self.status(a["id"]), "new")   # 다른 사람
        self.assertEqual(self.status(c["id"]), "new")   # 1시간 뒤에 다시 보냄 → 따로 둠

    def test_reply_quoting_notice_keeps_notice(self):
        db = self.env.db
        notice = memo("인사자문위원 설문 12월 3일(목)까지 제출 부탁드립니다")
        a = add_text_item(db, "cool", notice, received_at="2026-12-01 09:00:00")
        reply = memo("빠진 분 부탁드려요\n\n나교사님이 보낸글 >>2026/12/01 09:00:00 (화)\n인사자문위원 설문 12월 3일(목)까지 제출 부탁드립니다")
        b = add_text_item(db, "cool", reply, received_at="2026-12-01 09:05:00")
        self.assertEqual(archive_resent(db, b["id"], reply, "2026-12-01 09:05:00"), 0)
        self.assertEqual(self.status(a["id"]), "new")

    def test_registered_or_other_files_kept(self):
        db = self.env.db
        body = "수행평가 명렬표 보냅니다 확인 부탁드립니다"
        reg = add_text_item(db, "cool", memo(body), received_at="2026-12-01 09:00:00")
        db.execute("UPDATE items SET registered = 1 WHERE id = ?", (reg["id"],))
        f1 = cool_text({"body": body + " 1반", "sender": "김교사(김교사)", "files": ["1반.hwp"]})
        one = add_text_item(db, "cool", f1, received_at="2026-12-01 09:01:00")
        f2 = cool_text({"body": body + " 1반 2반", "sender": "김교사(김교사)", "files": ["2반.hwp"]})
        two = add_text_item(db, "cool", f2, received_at="2026-12-01 09:02:00")
        self.assertEqual(archive_resent(db, two["id"], f2, "2026-12-01 09:02:00"), 0)
        self.assertEqual(self.status(reg["id"]), "new")   # 달력에 넣은 쪽지
        self.assertEqual(self.status(one["id"]), "new")   # 첨부가 다름

    def test_same_time_keeps_one_and_photo_kept(self):
        db = self.env.db
        a = add_text_item(db, "cool", memo("설문 부탁드립니다 인사자문위원"), received_at="2026-12-01 09:00:00")
        b = add_text_item(db, "cool", memo("설문부탁드립니다 인사자문위원"), received_at="2026-12-01 09:00:00")
        archive_resent(db, a["id"], memo("설문 부탁드립니다 인사자문위원"), "2026-12-01 09:00:00")
        archive_resent(db, b["id"], memo("설문부탁드립니다 인사자문위원"), "2026-12-01 09:00:00")
        self.assertEqual(sorted([self.status(a["id"]), self.status(b["id"])]), ["archived", "new"])
        pic = add_text_item(db, "cool", memo("사진 보내드립니다 확인해주세요"), received_at="2026-12-01 10:00:00",
                            images=[{"src": "a.png"}])
        new = memo("사진 보내드립니다 확인해주세요 하나 더")
        c = add_text_item(db, "cool", new, received_at="2026-12-01 10:01:00")
        self.assertEqual(archive_resent(db, c["id"], new, "2026-12-01 10:01:00"), 0)
        self.assertEqual(self.status(pic["id"]), "new")

    def test_existing_items_once(self):
        db = self.env.db
        from datetime import datetime
        day = datetime.now().strftime("%Y-%m-%d")
        a = add_text_item(db, "cool", memo("[설문] 인사자문위원 선출 설문"), received_at=f"{day} 09:08:45")
        add_text_item(db, "cool", memo("설문 부탁드립니다\n[설문] 인사자문위원 선출 설문"), received_at=f"{day} 09:09:02")
        self.assertEqual(archive_resent_all(db), 1)
        self.assertEqual(self.status(a["id"]), "archived")
        self.assertEqual(archive_resent_all(db), 0)


class ToolFileTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_file_organizer_logs_are_skipped(self):
        e = self.env
        tool = e.cool / "_파일정리도구"
        tool.mkdir()
        (tool / "이동기록_2026-11-30.txt").write_text("이동 1718 / 건너뜀 0 / 실패 1\n기록: C:\\a\\b", encoding="utf-8")
        (e.cool / "이동기록_예전.txt").write_text("이동 5 / 건너뜀 0 / 실패 0", encoding="utf-8")
        (e.cool / "회의 안내.txt").write_text("교과 협의회 안내\n12월 3일(목) 15시", encoding="utf-8")
        stats = {"items": 0, "events": 0, "deadlines": 0, "errors": [], "new_ids": []}
        scan_folder(e.db, "cool", e.cool, stats)
        titles = [r["title"] for r in e.db.query("SELECT title FROM items")]
        self.assertEqual(titles, ["교과 협의회 안내"])

    def test_old_tool_items_archived_once(self):
        db = self.env.db
        log = add_text_item(db, "cool", "이동 1718 / 건너뜀 0 / 실패 1",
                            file_path="C:/Users/t/SynologyDrive/업무/_파일정리도구/이동기록_2026.txt")
        memo_item = add_text_item(db, "cool", memo("파일정리 부탁드립니다"), file_path="C:/x/me.udb#12")
        self.assertEqual(archive_tool_items(db), 1)
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (log["id"],))["status"], "archived")
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (memo_item["id"],))["status"], "new")
        self.assertTrue(is_tool_file("D:/업무/파일 정리 도구/a.txt"))
        self.assertFalse(is_tool_file("D:/업무/공문/a.txt"))

    def test_short_first_line_uses_file_name(self):
        from pathlib import Path
        self.assertEqual(folder_title("2027년 울산과학관\n열린과학실험교실 연구회 모집",
                                      Path("(붙임) 2027년 울산과학관 열린과학실험교실 연구회 모집 계획.hwp")),
                         "(붙임) 2027년 울산과학관 열린과학실험교실 연구회 모집 계획")
        self.assertEqual(folder_title("교과 협의회 개최 안내 드립니다\n본문", Path("a.hwp")), "교과 협의회 개최 안내 드립니다")


class OldItemsTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_head_events_dropped_but_edited_kept(self):
        db = self.env.db
        it = add_text_item(db, "cool", memo("공람 했어요"), received_at="2026-11-30 15:44:00")
        db.replace_events(it["id"], [
            {"date": "2026-11-30", "end_date": None, "time": None, "kind": "event", "category": "참고",
             "text": "나교사님이 보낸글 >> 2026/11/30 15:35:"},
            {"date": "2026-12-03", "end_date": None, "time": None, "kind": "deadline", "category": "제출·마감",
             "text": "12월 3일까지 제출"},
            {"date": "2026-12-05", "end_date": None, "time": None, "kind": "event", "category": "참고",
             "text": "다교사님이 보낸글 >> 2026/11/29 10:00:"}])   # 날짜를 손으로 고친 후보
        self.assertEqual(drop_head_events(db), 1)
        left = [e["text"] for e in db.query("SELECT text FROM events WHERE item_id = ?", (it["id"],))]
        self.assertEqual(left, ["12월 3일까지 제출", "다교사님이 보낸글 >> 2026/11/29 10:00:"])

    def test_cool_file_titles_once(self):
        db = self.env.db
        body = "2027년 울산과학관\n열린과학실험교실 연구회 모집"
        a = add_text_item(db, "cool", body, file_path="C:/cool/2027 열린과학실험교실 연구회 모집 계획.hwp")
        b = add_text_item(db, "cool", "짧음\n다른 글", file_path="C:/cool/긴 파일 이름 손으로 고친 제목.hwp")
        db.execute("UPDATE items SET title = '손으로 고침' WHERE id = ?", (b["id"],))
        self.assertEqual(retitle_cool_files(db), 1)
        self.assertEqual(db.one("SELECT title FROM items WHERE id = ?", (a["id"],))["title"], "2027 열린과학실험교실 연구회 모집 계획")
        self.assertEqual(db.one("SELECT title FROM items WHERE id = ?", (b["id"],))["title"], "손으로 고침")


class InboxListTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.app = SimpleNamespace(db=self.env.db, config={"ai_enabled": False})

    def tearDown(self):
        self.env.close()

    def test_sent_memos_only_in_sent_filter(self):
        db = self.env.db
        add_text_item(db, "cool", memo("받은 쪽지입니다"))
        add_text_item(db, "cool_sent", "공람 처리 했습니다~\n\n(받는 사람: 김교사(김교사);)")
        all_rows = server.list_items(self.app, {}, None)
        self.assertEqual([r["source"] for r in all_rows], ["cool"])
        sent = server.list_items(self.app, {"source": "cool_sent", "status": "all"}, None)
        self.assertEqual([r["source"] for r in sent], ["cool_sent"])


if __name__ == "__main__":
    unittest.main()
