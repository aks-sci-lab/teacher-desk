"""12-09 가상 교사 점검에서 찾은 고장 (가짜 자료·가짜 텔레그램, 진짜 서버 접속 없음)."""
import unittest
from unittest.mock import patch
from datetime import date, datetime

from desk import queries, sidechat
from desk import timetable as T
from desk.telegram import Bot
from tests.fake_telegram import FakeTelegram
from tests.test_bell import PERIODS
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg
from tests.test_timetable import sample_xlsx

FRI = date(2026, 11, 6)


def add_item(db, title, status="new", at="2026-11-06 09:00:00"):
    db.execute("INSERT INTO items(source, title, body, received_at, created_at, status, category, summary) "
               "VALUES('cool', ?, ?, ?, ?, ?, '안내', '[]')", (title, f"{title} 본문", at, at, status))


class ServerFixTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_briefing_counts_all_unread_not_only_ten(self):
        """고-3: 12개 안 읽었는데 브리핑 칸 수가 10 이던 것 (보여 주는 줄은 10개 그대로)."""
        for n in range(12):
            add_item(self.env.db, f"안내 {n}", at=f"2026-11-06 09:{n:02d}:00")
        add_item(self.env.db, "읽은 안내", status="read")
        s = queries.today_summary(self.env.db, FRI)
        self.assertEqual(len(s["new_items"]), 10)
        self.assertEqual(s["new_total"], 12)

    def test_chat_log_column_added_twice_is_fine(self):
        """고-2: 처음 켤 때 두 요청이 같이 칸을 더하면 'duplicate column' 으로 500 이던 것."""
        db = self.env.db
        db.execute("CREATE TABLE chat_log (id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, at TEXT NOT NULL, "
                   "q TEXT NOT NULL DEFAULT '', a TEXT NOT NULL DEFAULT '', screen INTEGER NOT NULL DEFAULT 0, "
                   "note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'ai')")
        sidechat._add_col(db, "menu")
        sidechat._add_col(db, "menu")   # 다른 요청이 먼저 더한 뒤 — 오류 없이 넘김
        sidechat.ensure_log(db)
        cols = {r["name"] for r in db.query("PRAGMA table_info(chat_log)")}
        self.assertLessEqual({"menu", "doc_key", "doc_title"}, cols)


class DecisionTests(unittest.TestCase):
    """12-09 선생님 '정할 것은 모두 추천대로' (가~마)."""
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_na_cool_folder_file_joins_its_memo(self):
        """나: 쿨메신저로 받은 첨부 파일이 따로 한 줄(자료)이 되지 않고 그 쪽지에 붙음."""
        from desk.collect import add_text_item, scan_folder
        e = self.env
        memo = add_text_item(e.db, "cool", "감독 배정표를 보내 드립니다.\n\n(첨부 파일: 감독배정표.txt, 양식.hwp)\n\n(보낸 사람: 이하늘)",
                             file_path="C:/x/me.udb#3")["id"]
        (e.cool / "감독배정표.txt").write_text("2학기 기말고사 감독 배정표\n12월 14일", encoding="utf-8")
        (e.cool / "감독배정표(1).txt").write_text("2학기 기말고사 감독 배정표 다시\n12월 14일", encoding="utf-8")
        (e.cool / "회의 안내.txt").write_text("교과 협의회 안내\n12월 3일(목) 15시", encoding="utf-8")
        stats = {"items": 0, "events": 0, "deadlines": 0, "errors": [], "new_ids": []}
        scan_folder(e.db, "cool", e.cool, stats)
        titles = sorted(r["title"] for r in e.db.query("SELECT title FROM items WHERE id != ?", (memo,)))
        self.assertEqual(titles, ["교과 협의회 안내"])   # 쪽지에 없는 파일은 지금처럼
        self.assertEqual(stats["attached"], 2)
        seen = e.db.one("SELECT item_id FROM files_seen WHERE path LIKE ?", ("%감독배정표.txt",))
        self.assertEqual(seen["item_id"], memo)

    def test_ga_briefing_rows_carry_sender(self):
        """가: 브리핑 '새로 받은 자료' 줄에 보낸 사람 (얼굴 두 글자는 화면에서)."""
        from types import SimpleNamespace
        from desk.api.today import get_today
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")   # 14일 넘은 것은 '오래된 N' 으로 접히므로 (12-09 A1) 오늘 받은 것으로
        add_item(self.env.db, "회의 안내", at=now)
        self.env.db.execute("UPDATE items SET body = ? WHERE title = '회의 안내'", ("회의 안내\n\n(보낸 사람: 이하늘)",))
        add_item(self.env.db, "공문 안내", at=now)
        self.env.db.execute("UPDATE items SET source = 'edufine', body = '(보낸 사람: 누구)' WHERE title = '공문 안내'")
        s = get_today(SimpleNamespace(db=self.env.db, config=self.env.config), {}, None)
        who = {it["title"]: it["sender"] for it in s["new_items"]}
        self.assertEqual(who, {"회의 안내": "이하늘", "공문 안내": ""})
        self.assertTrue(all("body" not in it for it in s["new_items"]))   # 본문은 화면으로 보내지 않음


class AutoIndexTests(unittest.TestCase):
    """라: 업무 폴더를 정하면 읽기를 저절로 (AI 요약 없이, 한 번 읽은 폴더는 다시 안 함)."""
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_starts_once_for_unread_folder(self):
        from pathlib import Path
        from desk import folderdoc
        from desk.folderauto import AutoIndex
        e = self.env
        work = Path(e.tmp.name) / "업무"
        (work / "2026학년도").mkdir(parents=True)
        (work / "2026학년도" / "회의록.txt").write_text("교과협의회 회의록\n안건: 수행평가", encoding="utf-8")
        job = folderdoc.Job(e.db, e.config, Path(e.tmp.name) / "documents")
        auto = AutoIndex(e.db, e.config, job)
        e.config.values.update(folderdoc_folder="")
        self.assertFalse(auto.check())               # 폴더를 정하기 전
        e.config.values.update(folderdoc_folder=str(work), folder_use=True)
        auto.hold = lambda: True
        self.assertFalse(auto.check())               # 파일 옮기는 중이면 기다림
        auto.hold = lambda: False
        self.assertTrue(auto.check())
        job.thread.join(30)
        self.assertEqual(folderdoc.counts(e.db)["files"], 1)
        self.assertEqual(folderdoc.counts(e.db)["summarized"], 0)   # AI 요약은 하지 않음
        self.assertFalse(auto.check())               # 이미 읽은 폴더
        e.db.execute("DELETE FROM folder_files")      # 읽다가 실패해 비어 있어도 켠 동안 다시 돌지 않음
        self.assertFalse(auto.check())


class EvalPlanTitleTests(unittest.TestCase):
    def test_bracket_in_written_exam_title_kept_whole(self):
        """고-7: 작년 계획서 '지필평가(중간)' 이 '(중간' 으로 깨지던 것."""
        from desk.evalplan_src import _clean_title
        self.assertEqual(_clean_title("지필평가(중간)"), "중간")
        self.assertEqual(_clean_title("지필평가(기말) 30%"), "기말")
        self.assertEqual(_clean_title("보고서(개인)"), "보고서(개인)")
        self.assertEqual(_clean_title("토론 ("), "토론")


class TelegramFixTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        db = self.env.db
        db.set_meta("telegram_chat_id", CHAT)
        db.set_meta("timetable", T.parse_file(sample_xlsx())[0])
        db.set_meta("timetable_me", 0)
        db.set_meta("timetable_periods", PERIODS)
        db.replace_students([{"number": 7, "name": "김가온"}])

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def test_ma_saved_group_by_name_in_telegram(self):
        """마: 화면에서 저장한 모임을 텔레그램 '빈 시간 과학과 협의회' 로 부름. 시간표를 다시 불러와 번호가 바뀌어도 이름으로."""
        from desk import ttgroups
        tt = self.env.db.get_meta("timetable")
        names = [t["name"] for t in tt["teachers"]]
        me = 0
        others = [i for i in range(len(names)) if i != me][:2]
        ttgroups.save(self.env.db, tt, "과학과 협의회", [me, *others])
        with self.assertRaises(ttgroups.GroupError):
            ttgroups.save(self.env.db, tt, " ", others)
        g = ttgroups.listing(self.env.db, tt)
        self.assertEqual(g[0]["name"], "과학과 협의회")
        self.assertEqual(g[0]["tids"], [me, *others])
        reply = self.bot.handle_update(msg("빈 시간 과학과 협의회"))
        self.assertIn("모임 '과학과 협의회'", reply)
        for i in others:
            self.assertIn(names[i], reply)
        # 시간표를 다시 불러와 번호가 바뀐 경우: 이름으로 다시 찾음
        saved = self.env.db.get_meta(ttgroups.META)
        saved[0]["members"][1]["id"] = 99
        self.env.db.set_meta(ttgroups.META, saved)
        self.assertEqual(ttgroups.listing(self.env.db, tt)[0]["tids"], [me, *others])
        ttgroups.delete(self.env.db, tt, "과학과 협의회")
        self.assertEqual(ttgroups.listing(self.env.db, tt), [])

    def test_friday_tomorrow_lessons_shows_monday_not_today(self):
        """고-5: 금요일 '내일 수업' 이 오늘(금) 수업을 보여 주던 것."""
        text = self.bot.lessons_text("내일 수업", today=FRI)
        self.assertIn("주말이라 다음 월요일", text)
        self.assertIn("11/9(월)", text)
        self.assertNotIn("11/6(금)", text)

    def test_single_word_searches_like_help_says(self):
        """고-4: 도움말은 '낱말만 보내면 검색' 인데 '알아듣지 못했습니다' + 40줄 도움말이 오던 것."""
        add_item(self.env.db, "기말고사 감독 배정표 안내")
        reply = self.bot.handle_update(msg("감독"))
        self.assertIn("🔍 '감독'", reply)
        self.assertIn("감독 배정표", reply)
        data = [b["callback_data"] for row in self.fake.sent[-1]["reply_markup"]["inline_keyboard"] for b in row]
        self.assertTrue(any(d.startswith("choice:") and d.endswith(":ai") for d in data))   # AI 로도 물을 수 있게
        reply = self.bot.handle_update(msg("학업성적"))
        self.assertIn("찾은 자료가 없습니다", reply)
        self.assertNotIn("업무 데스크 명령", reply)   # 긴 도움말을 붙이지 않음

    def test_other_words_end_pass_dialog(self):
        """고-6: '조퇴' 뒤에 '할 일' 을 보내면 10분 동안 '학생 번호만 보내세요' 만 되풀이하던 것."""
        self.bot.handle_update(msg("조퇴증"))
        self.assertIn("번호만", self.bot.handle_update(msg("잘못된 번호")))   # 답하려던 말은 다시 물음
        self.assertIsNotNone(self.bot.dialog)
        self.bot.handle_update(msg("감독"))
        self.assertIsNone(self.bot.dialog)
        self.assertTrue(any("조퇴증 작성은 그만두었습니다" in m.get("text", "") for m in self.fake.sent))

    def test_todo_word_lists_todos(self):
        """2차 점검: '할 일' 을 보내면 '찾은 자료가 없습니다' 대신 꼭 할 일 목록 (조퇴 작성 중이어도)."""
        self.env.db.execute("INSERT INTO todos(text, date, created_at) VALUES('상담 일지 정리', NULL, '2026-01-01 08:00')")
        self.env.db.execute("INSERT INTO todos(text, date, done, done_at, created_at) VALUES('끝낸 일', NULL, 1, '2026-01-01 09:00', '2026-01-01 08:00')")
        self.bot.handle_update(msg("조퇴증"))
        reply = self.bot.handle_update(msg("할 일"))
        self.assertIn("꼭 할 일 1건", reply)
        self.assertIn("상담 일지 정리", reply)
        self.assertNotIn("끝낸 일", reply)
        self.assertIsNone(self.bot.dialog)
        self.assertIsNone(self.env.db.one("SELECT * FROM passes"))


if __name__ == "__main__":
    unittest.main()


class AIChatContextTests(unittest.TestCase):
    """2차 점검 'AI 채팅 성능': 질문 10개 중 2개만 답에 필요한 자료가 AI 에게 갔던 것."""
    config = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
              "ai_work_provider": "local", "folderdoc_folder": "", "ai_chat_save": False}

    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_received_memo_goes_with_question(self):
        """받은 쪽지에 답이 있는 질문: 그 쪽지 본문이 AI 에게 가고, 답에 쓴 쪽지는 화면 단추로."""
        db = self.env.db
        db.execute("INSERT INTO items(source, title, body, received_at, created_at, status, category, summary) VALUES"
                   "('cool', '2학년 기말고사 감독 배정표 안내', '12월 9일(수)까지 바꾸실 분은 교무부로 알려 주세요.',"
                   " '2026-12-02 09:00:00', '2026-12-02 09:00:00', 'new', '안내', '[]')")
        add_item(db, "급식 안내")
        info = {}
        with patch("desk.ai.ask", return_value="12/9(수)까지 교무부로.\n참고: 2학년 기말고사 감독 배정표 안내") as m:
            sidechat.ask(db, self.config, "기말고사 감독 바꾸기 신청 언제까지야?", today=date(2026, 12, 4), info=info)
        prompt = m.call_args[0][2]
        self.assertIn("[받은 쪽지·공문에서 찾은 것", prompt)
        self.assertIn("12월 9일(수)까지", prompt)
        self.assertNotIn("급식 안내", prompt)
        self.assertEqual([x["title"] for x in info["inbox"]], ["2학년 기말고사 감독 배정표 안내"])

    def test_no_match_no_inbox_block(self):
        add_item(self.env.db, "급식 안내")
        with patch("desk.ai.ask", return_value="답") as m:
            sidechat.ask(self.env.db, self.config, "물리학 단위 수", today=date(2026, 12, 4))
        self.assertNotIn("받은 쪽지·공문", m.call_args[0][2])

    def test_year_without_haknyeon_word(self):
        """'2027 편성안' 이 올해(2026) 자료만 찾아 엉뚱한 회의록을 주던 것."""
        from desk.foldersearch import target_year
        self.assertEqual(target_year("2027 과학과 교육과정 편성안에서 물리학은 몇 단위야?", 2026), 2027)
        self.assertEqual(target_year("내년 교육과정 편성", 2026), 2027)
        self.assertEqual(target_year("2026-11-17 회의록 내용", 2026), 2026)
        self.assertEqual(target_year("2025. 3. 2. 공문", 2026), 2026)
        self.assertEqual(target_year("작년 평가계획서", 2026), 2025)

    def test_table_cells_kept_for_chat(self):
        """한글 표는 칸마다 한 줄 → '30%' 같은 짧은 값 줄이 빠져 '지필평가 비율' 을 못 답하던 것."""
        from desk import folderdoc

        class OneDB:
            def one(self, sql, args):
                return {"path": args[0], "summary": "", "text": "2025학년도 물리학 평가계획서\n평가 영역\n반영 비율\n"
                        "지필평가(중간)\n30%\n10월\n지필평가(기말)\n30%\n12월\n" + "기타 안내 문장입니다 " * 40}
        chat = folderdoc.compact_materials(OneDB(), ["a.hwp"], "지필평가 비율", budget=500, cap=500, cells=True)
        self.assertEqual(chat.count("30%"), 2)
        self.assertIn("10월", chat)
        old = folderdoc.compact_materials(OneDB(), ["a.hwp"], "지필평가 비율", budget=500, cap=500)
        self.assertNotIn("30%", old)   # 문서 만들기 쪽은 그대로 (짧게)

        class GapDB:   # 칸 사이에 빈 줄이 있는 한글 표
            def one(self, sql, args):
                return {"path": args[0], "summary": "", "text": "지필평가(중간)\n\n30%\n\n10월\n" + "기타 안내 문장입니다 " * 60}
        self.assertIn("30%", folderdoc.compact_materials(GapDB(), ["b.hwp"], "지필평가 비율", budget=500, cap=500, cells=True))

    def test_summary_request_is_not_an_add_card(self):
        """진짜 PC 점검: '이번 주 마감 … 정리해 줘' 가 [달력에 일정 넣기] 카드로 뜨던 것 → AI 가 답하게."""
        from desk import chatact
        self.assertIsNone(chatact.plan(None, {}, "이번 주에 내가 마감 지켜야 할 것 급한 순서대로 정리해 줘"))
        self.assertIsNone(chatact.plan(None, {}, "이번 주 할 일 정리해 줘"))
        self.assertIsNone(chatact.plan(None, {}, "일정 보여 줘"))
        self.assertEqual(chatact.plan(None, {}, "12/20 과학 보고서 마감 넣어 줘")["kind"], "event")
        self.assertEqual(chatact.plan(None, {}, "할 일에 보고서 정리 추가")["kind"], "todo")

    def test_real_pc_work_round(self):
        """진짜 PC 에서 AI 채팅으로 실제 업무 시켜 보기(12-09): '나에게' 쪽지·설명 붙은 문서 요청·문서 파일 이름."""
        from desk import chatact, folderdoc
        p = chatact.plan(None, {"teacher_name": "김가온"}, '나에게 "시험 쪽지" 쪽지 보내 줘')
        self.assertEqual((p["kind"], p["to"], p["body"], p["warn"]), ("cool", "김가온", "시험 쪽지", []))
        self.assertIn("내 이름", chatact.plan(None, {}, '나에게 "시험" 쪽지 보내 줘')["warn"][0])
        self.assertEqual(chatact.plan(None, {}, '김철수 선생님께 "회의 자료" 쪽지 보내 줘')["to"], "김철수")
        d = chatact.plan(None, {"folderdoc_on": False}, "과학과 협의회 회의록 초안 써 줘. 안건은 기말고사 감독")
        self.assertEqual(d["kind"], "doc")
        self.assertIn("기말고사 감독", d["task"])
        self.assertIsNone(chatact.plan(None, {}, "회의록 써 줘. 이거 어떻게 해?"))
        self.assertEqual(folderdoc.doc_title("2027 교육과정 편성과 기말고사 감독을 안건으로 과학과 협의회 회의록"), "과학과 협의회 회의록")
        self.assertEqual(folderdoc.doc_title("내일 회의 정리"), "내일 회의 정리")

    def test_copy_files_picked_once(self):
        """실제 업무 점검(12-09): 문서 카드 참고 파일에 '회의록 (2)' 사본이 원본과 같이 골라짐 → 하나만(원래 이름)."""
        import tempfile
        from pathlib import Path
        from desk import chatact, copyname, folderdoc
        self.assertEqual(copyname.copy_key("협의회/회의록 (2).hwpx"), copyname.copy_key("협의회/회의록 - 복사본.hwpx"))
        self.assertNotEqual(copyname.copy_key("협의회/회의록_최종.hwpx"), copyname.copy_key("협의회/회의록.hwpx"))   # 판은 그대로
        self.assertNotEqual(copyname.copy_key("가/회의록 (1).txt"), copyname.copy_key("나/회의록.txt"))   # 다른 폴더는 그대로
        self.assertEqual(copyname.copy_key("등사본.txt"), "/등사본.txt")
        env = Env()
        try:
            root = Path(env.tmp.name) / "work" / "협의회"
            root.mkdir(parents=True)
            body = "과학과 협의회 회의록\n안건: 기말고사 감독 배정\n참석: 과학과 교사"
            for n in ("과학과 협의회 회의록 (2).txt", "과학과 협의회 회의록.txt", "과학과 협의회 회의록 - 복사본.txt"):
                (root / n).write_text(body, encoding="utf-8")
            (root / "과학과 협의회 계획.txt").write_text("과학과 협의회 계획\n기말고사 일정", encoding="utf-8")
            folderdoc.index_folder(env.db, root.parent)
            names = [f["name"] for f in chatact.plan(env.db, {"folderdoc_folder": str(root.parent)}, "과학과 협의회 회의록 초안 써 줘")["files"]]
            self.assertEqual(sum("회의록" in n for n in names), 1, names)
            self.assertIn("과학과 협의회 회의록.txt", names)
            self.assertIn("과학과 협의회 계획.txt", names)
            self.assertEqual(len(folderdoc.search(env.db, "과학과 협의회 회의록")), 4)   # 기본(태그 찾기 등)은 그대로
        finally:
            env.close()
