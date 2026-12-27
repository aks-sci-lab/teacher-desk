"""받은 자료·메신저 점검(12-28): 찾기(S2~S5·S8·MN2)·여러 날 일정 날짜(TG3)·오늘 할 일(A10)·쉼표 든 첨부 이름(M6)."""
import unittest
from datetime import date, timedelta

from desk import collect, coolmsg, folderdoc, memodates, queries, weekplan, wordfiles
from desk.telegram import Bot
from desk.tg.common import fmt_event
from tests.test_collect import Env

TODAY = date(2026, 12, 9)   # 수요일


class FindTodoDaysTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        self.db = self.env.db

    def todo(self, text, day=None, done=0, note=None):
        with self.db.lock, self.db.conn:
            tid = self.db.conn.execute("INSERT INTO todos (text, date, done, created_at) VALUES (?, ?, ?, '2026-12-01 09:00')",
                                       (text, day, done)).lastrowid
            if note:
                self.db.conn.execute("INSERT INTO todo_notes (todo_id, text, created_at) VALUES (?, ?, '2026-12-01 09:00')", (tid, note))
        return tid

    def test_search_finds_my_todos_and_notes(self):
        done = self.todo("협의록 양식 받기", done=1)
        mine = self.todo("협의록 제출", "2026-12-10")
        noted = self.todo("부장님께 여쭙기", note="협의록 도장은 누가?")
        got = queries.search(self.db, "협의록")["todos"]
        self.assertEqual([t["id"] for t in got], [mine, noted, done])   # 안 끝낸 것 먼저
        self.assertEqual(got[1]["note"], "협의록 도장은 누가?")
        self.assertEqual(queries.search(self.db, "없는말")["todos"], [])
        self.assertEqual(queries.search(self.db, " ")["todos"], [])

    def item(self, title, body="", source="cool", n=1):
        for i in range(n):
            self.db.execute("INSERT INTO items(source, title, body, received_at, created_at, status, summary) VALUES(?, ?, ?, ?, ?, 'new', '[]')",
                            (source, title, body, f"2026-12-{i % 28 + 1:02d} 09:00:00", "2026-12-01 09:00:00"))

    def test_search_joined_words(self):
        self.item("기말고사 감독 배정")
        self.assertEqual(len(queries.search(self.db, "기말고사감독")["items"]), 1)
        self.assertEqual(len(queries.search(self.db, "기말고사감독표")["items"]), 0)

    def test_search_day(self):
        this = date.today().year
        queries.insert_event(self.db, {"date": f"{this}-06-20", "end_date": f"{this}-06-24", "kind": "event", "text": "현장 체험"})
        queries.insert_event(self.db, {"date": f"{this}-06-22", "kind": "event", "text": "협의회"})
        queries.insert_event(self.db, {"date": f"{this}-07-22", "kind": "event", "text": "다른 달"})
        for q in ("6/22", "6월 22일", "6월22일", "06/22"):
            self.assertTrue({"협의회"} <= {e["text"] for e in queries.search(self.db, q)["events"]} <= {"현장 체험", "협의회"}, q)
        self.assertEqual([e["text"] for e in queries.search(self.db, "6/22 협의회")["events"]], ["협의회"])
        self.assertEqual(queries.search(self.db, "13/45")["events"], [])

    def test_search_day_inside_long_event(self):
        near = date.today() + timedelta(days=10)
        queries.insert_event(self.db, {"date": (near - timedelta(days=2)).isoformat(), "end_date": (near + timedelta(days=2)).isoformat(),
                                       "kind": "event", "text": "현장 체험"})
        self.assertEqual([e["text"] for e in queries.search(self.db, f"{near.month}/{near.day}")["events"]], ["현장 체험"])

    def test_search_total_and_sender(self):
        self.item("안내", "내용\n\n(보낸 사람: 이하늘(이하늘))", n=35)
        r = queries.search(self.db, "안내")
        self.assertEqual((len(r["items"]), r["totals"]["items"]), (30, 35))
        self.assertEqual(r["items"][0]["sender"], "이하늘")
        self.assertNotIn("tail", r["items"][0])
        r = queries.search(self.db, "안내", limit=300)
        self.assertEqual((len(r["items"]), r["totals"]), (35, {}))
        self.item("보낸 것", "내용\n\n(받는 사람: 김가온(김가온))", source="cool_sent")
        self.assertEqual(queries.search(self.db, "보낸 것")["items"][0]["sender"], "→ 김가온")

    def test_files_must_have_the_word(self):
        folderdoc.ensure_schema(self.db)
        for path, text in (("가/감독 배정.hwp", "12/22 기말 고사"), ("가/예산.xlsx", "1222 원, 100 명"), ("가/달성률.hwp", "달성 100% 목표")):
            self.db.execute("INSERT INTO folder_files(folder, path, mtime, size, text, summary) VALUES('x', ?, 0, 0, ?, '')", (path, text))
        files = [{"path": p} for p in ("가/감독 배정.hwp", "가/예산.xlsx", "가/달성률.hwp")]
        find = lambda q: [f["path"] for f in wordfiles.having_word(self.db, q, files)]
        self.assertEqual(find("12/22"), ["가/감독 배정.hwp"])
        self.assertEqual(find("100%"), ["가/달성률.hwp"])
        self.assertEqual(find("기말고사"), ["가/감독 배정.hwp"])   # 띄어쓰기는 달라도
        self.assertEqual(find("예산을"), ["가/예산.xlsx"])
        # 기호가 붙은 낱말 (12-28: 파일이 0개였음)
        self.assertEqual(find("감독·예산"), ["가/감독 배정.hwp", "가/예산.xlsx"])
        self.assertEqual(find("예산(가짜)"), ["가/예산.xlsx"])
        self.assertEqual(find("달성률?"), ["가/달성률.hwp"])
        self.assertEqual(find("없는·낱말"), [])

    def test_many_day_dates(self):
        e = {"date": "2026-12-07", "end_date": "2026-12-16", "time": None, "category": "", "text": "원서 접수", "item_title": None}
        self.assertEqual(fmt_event({**e, "kind": "deadline"}, TODAY, "titles"), "⏰ 12/16(수) 원서 접수")
        self.assertEqual(fmt_event({**e, "kind": "event"}, TODAY, "titles"), "• 12/7~12/16 원서 접수")
        self.assertEqual(fmt_event({**e, "kind": "event", "end_date": None}, TODAY, "titles"), "• 12/7(월) 원서 접수")

    def test_week_shows_deadline_only_on_its_last_day(self):
        queries.insert_event(self.db, {"date": "2026-12-07", "end_date": "2026-12-16", "kind": "deadline", "text": "원서 접수"})
        find = lambda w: [c["date"] for c in w["cols"] + w["other"] for e in c["events"] if e["text"] == "원서 접수"]
        self.assertEqual(find(weekplan.week_plan(self.db, date(2026, 12, 7), 7)), [])   # 이번 주 일요일 마감으로 보였음
        self.assertEqual(find(weekplan.week_plan(self.db, date(2026, 12, 14), 7)), ["2026-12-16"])

    def test_today_answer_has_my_todos(self):
        self.todo("협의록 제출", TODAY.isoformat())
        self.todo("끝낸 것", done=1)
        bot = Bot(self.db, self.env.config)
        text = bot.answer("today", TODAY)
        self.assertIn("✅ 내 할 일 1건", text)
        self.assertIn("협의록 제출", text)
        self.assertNotIn("끝낸 것", text)
        self.assertEqual(bot.brief_text(TODAY).count("협의록 제출"), 1)   # 브리핑에 두 번 나오지 않음
        self.env.config.values["telegram_detail"] = "counts"
        text = bot.answer("today", TODAY)
        self.assertIn("✅ 내 할 일 1건", text)
        self.assertNotIn("협의록 제출", text)

    def test_long_memo_line_makes_short_title(self):
        """M20: 한 줄로 길게 쓴 쪽지는 그 날짜가 든 마디만 일정 제목으로."""
        line = ("선생님들 기말고사 문항 출제 관련하여 안내드립니다 원안지는 12/15(화) 16시까지 평가계에 직접 제출해 주시고, "
                "교차 검토는 12/17(목)에 과별로 진행하겠습니다")
        got = memodates.memo_dates(self.db, {"id": 0, "title": "안내", "body": line, "received_at": "2026-12-09 10:00:00", "source": "cool"})
        self.assertEqual([(d["date"], d["text"]) for d in got],
                         [("2026-12-15", "원안지는 평가계에 직접 제출"), ("2026-12-17", "교차 검토는 과별로 진행하겠습니다")])
        long = "수업 나눔 자료집 " * 12 + "12/20 제출"
        s = long.index("12/20")
        title = memodates.short_title(long, s, s + 5, TODAY)
        self.assertTrue(title.endswith("…") and len(title) <= 31, title)

    def test_file_names_with_commas(self):
        names = ["1, 2학년 고사 시간표.hwp", "고사장 배치, 최종.xlsx", "자료.7z"]
        body = f"확인 부탁드립니다.\n\n{coolmsg.FILES_LABEL} {', '.join(names)})\n\n(보낸 사람: 김가온)"
        self.assertEqual(coolmsg.files_in_text(body), names)
        self.assertEqual(collect.memo_files(body), set(names))
        self.assertEqual(coolmsg.split_names("안내 v1.2, 최종.hwp, 이름만"), ["안내 v1.2, 최종.hwp", "이름만"])


if __name__ == "__main__":
    unittest.main()
