"""브리핑 AI 요약: 날이 바뀌어 새로 요약해도 앞 요약의 안 지난 마감·할 일이 남는지 (가짜 자료·가짜 AI 답)."""
import unittest
from datetime import date, timedelta
from unittest import mock

from desk import ai, aicarry
from desk.collect import add_text_item
from desk.tg.aitodo import ai_todos
from tests.test_collect import Env

THU, FRI = date(2026, 12, 10), date(2026, 12, 11)
EVENING = """## 꼭 할 일 (마감 순)
- 12/10(목) · 출석부 확인 [1]
- 12/11(금) · 가정통신문 회신 수합 [2]
- 12/14(월) · 방과후 신청서 제출 [3]
- 12/16(수) · 성적 처리 계획서 제출 [1, 3]
- 상시 · 교실 비품 점검 [2]
- 상시 · 학급 문고 정리 [1]
## 다가오는 행사·회의
- 12/9(수)~12/12(토) · 과학 주간 [2]
- 12/15(화) 15:30 · 교과협의회 [3]
- 12/8(화) · 지난 회의 [3]
## 알아 둘 내용
- 급식 메뉴 바뀜 [1]"""
MORNING = "## 꼭 할 일\n- 12/17(목) · 연수 이수증 내기 [1]\n- 12/14(월) · 방과후 신청서 학년부 제출 [2]\n## 다가오는 행사·회의\n- 없음\n## 알아 둘 내용\n- 없음"


class CarryTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.env.config.values.update(ai_enabled=True, ai_model="가짜")
        self.old = [self.memo(f"어제 쪽지 {n}", f"2026-12-10 1{n}:00:00") for n in (3, 2, 1)]   # 새것부터 [1][2][3]

    def tearDown(self):
        self.env.close()

    def memo(self, title, at):
        return add_text_item(self.db, "cool", title + " 내용입니다 확인 부탁드립니다", title=title, received_at=at)["id"]

    def run_ai(self, reply, today, since=None, new=False):
        with mock.patch.object(ai, "ask", return_value=reply) as m:
            r = (ai.update_summary if new else ai.weekly_summary)(self.db, self.env.config, today=today, since=since)
        self.prompt = m.call_args and m.call_args[0][2]
        return r

    def evening(self, text=EVENING):
        r = self.run_ai(text, THU, "2026-12-10 08:00")
        r["at"] = "2026-12-10 18:00"
        self.db.set_meta("ai_weekly", r)
        return r

    def morning(self, text=MORNING, today=FRI):
        n = len(self.db.query("SELECT id FROM items"))
        self.night = [self.memo(f"밤 쪽지 {n}{k}", f"{today - timedelta(days=1)} 2{k}:00:00") for k in (1, 0)]
        r = self.run_ai(text, today, f"{today - timedelta(days=1)} 19:00")
        r["at"] = f"{today} 08:00"
        self.db.set_meta("ai_weekly", r)
        return r

    def rows(self, today=FRI):
        res = self.db.get_meta("ai_weekly")
        hidden = self.db.get_meta("ai_hidden", [])
        return [r for b in [*res["updates"], res] for r in aicarry.rows_of(b, today) if r["key"] not in hidden]

    def whats(self, today=FRI):
        return [r["what"] for r in self.rows(today)]

    def test_rows_of_finished_items_are_gone_in_app_and_telegram(self):
        """12-28 업무 잇기 가5: 자료를 끝내면 그 자료의 AI 할 일이 브리핑·텔레그램에 다시 나오지 않고, 끝냄을 풀면 돌아옴."""
        from desk.tg.remind import RemindMixin
        self.evening()
        one, two, three = self.old
        tg = RemindMixin()
        tg.db = self.db
        remind = lambda: [r["text"] for r in tg.remind_ai_todos(date(2026, 12, 14))]   # noqa: E731
        todos = lambda: [t["text"] for t in ai_todos(self.db, FRI)]                    # noqa: E731
        self.assertEqual((aicarry.finished_keys(self.db, FRI), remind()), (set(), ["방과후 신청서 제출"]))
        self.db.execute("UPDATE items SET status = 'done' WHERE id = ?", (three,))
        self.assertEqual(aicarry.finished_keys(self.db, FRI), {"todo|12/14(월)|방과후신청서제출"})   # 행사는 남고, [1, 3] 은 1 이 안 끝나 남음
        self.assertEqual(remind(), [])
        self.assertNotIn("방과후 신청서 제출", todos())
        self.assertIn("성적 처리 계획서 제출", todos())
        self.db.execute("UPDATE items SET status = 'read' WHERE id = ?", (three,))
        self.assertIn("방과후 신청서 제출", todos())

    def test_period_row_is_reminded_on_its_last_day(self):
        """기간으로 쓴 할 일은 시작하는 날이 아니라 끝나는 날(마감) 아침에 알림 — 브리핑·'할 일' 과 같은 날."""
        from desk.tg.remind import RemindMixin
        tg = RemindMixin()
        tg.db = self.db
        self.db.set_meta("ai_weekly", {"text": "## 꼭 할 일\n- 12/7(월)~12/16(수) · 가짜 조사 내기 [1]", "ids": [self.old[0]]})
        self.assertEqual(tg.remind_ai_todos(date(2026, 12, 7)), [])
        self.assertEqual([r["text"] for r in tg.remind_ai_todos(date(2026, 12, 16))], ["가짜 조사 내기"])

    def test_same_row_from_an_open_item_stays(self):
        self.evening()
        week = self.db.get_meta("ai_weekly")
        week["updates"] = [{"at": "2026-12-10 19:00", "text": "## 꼭 할 일\n- 12/14(월) · 방과후 신청서 제출 [1]", "ids": [self.old[0]]}]
        self.db.set_meta("ai_weekly", week)
        self.db.execute("UPDATE items SET status = 'done' WHERE id = ?", (self.old[2],))
        self.assertEqual(aicarry.finished_keys(self.db, FRI), set())

    def test_next_morning_keeps_open_deadlines_and_undated(self):
        self.evening()
        r = self.morning()
        self.assertEqual(r["used"], 2)                                        # AI 에는 밤사이 쪽지만
        self.assertNotIn("어제 쪽지", self.prompt)
        self.assertCountEqual(self.whats(), [
            "연수 이수증 내기", "방과후 신청서 학년부 제출",                       # 새 요약. 같은 날 같은 일은 새 줄 하나로
            "가정통신문 회신 수합", "성적 처리 계획서 제출", "교실 비품 점검", "학급 문고 정리",
            "출석부 확인",                                                      # 못 끝낸 어제 할 일은 '지남'으로 며칠 더 (12-28 B22)
            "과학 주간", "교과협의회"])                                         # 지난 행사(12/8)와 '없음' 은 빠짐
        items = {x["what"]: x["items"] for x in self.rows()}
        self.assertEqual(items["성적 처리 계획서 제출"], [self.old[0], self.old[2]])   # 번호를 다시 매겨도 같은 자료
        self.assertEqual(items["연수 이수증 내기"], [self.night[0]])
        self.assertIn("교실 비품 점검", [t["text"] for t in ai_todos(self.db, FRI)])   # 텔레그램 '오늘' 도
        # 셋째 날에도 한 번 더 이어지고 겹치지 않음
        self.morning("## 꼭 할 일\n- 없음", FRI + timedelta(days=1))
        got = self.whats(FRI + timedelta(days=1))
        self.assertEqual(len(got), len(set(got)))
        self.assertIn("연수 이수증 내기", got)
        self.assertIn("가정통신문 회신 수합", got)
        self.morning("## 꼭 할 일\n- 없음", date(2026, 12, 17))
        self.assertIn("출석부 확인", self.whats(date(2026, 12, 17)))
        self.morning("## 꼭 할 일\n- 없음", date(2026, 12, 18))
        self.assertNotIn("출석부 확인", self.whats(date(2026, 12, 18)))           # 7일 지나면 뺌

    def test_finished_and_hidden_do_not_come_back(self):
        self.evening()
        ai.set_hidden(self.db, "todo|상시|교실비품점검")
        self.db.execute("INSERT INTO todos(text, origin, hide_key, done, created_at) VALUES('x', 'ai', ?, 1, '2026-12-10 18:00')",
                        ("todo|12/11(금)|가정통신문회신수합",))
        ai.set_hidden(self.db, "todo|12/11(금)|가정통신문회신수합")
        self.db.execute("UPDATE items SET status = 'done' WHERE id = ?", (self.old[2],))   # [3] 만 근거인 할 일은 끝난 일
        self.morning("## 꼭 할 일\n- 없음")
        got = self.whats()
        self.assertCountEqual(got, ["출석부 확인", "성적 처리 계획서 제출", "학급 문고 정리", "과학 주간", "교과협의회"])
        ai.set_hidden(self.db, "todo|상시|교실비품점검", False)                    # [숨긴 줄 보기] 에서 되돌리면 다시 나옴
        self.assertIn("교실 비품 점검", self.whats())

    def test_reworded_line_of_finished_task_stays_hidden(self):
        self.evening()
        ai.set_hidden(self.db, "todo|12/14(월)|방과후신청서제출")
        self.run_ai("## 꼭 할 일\n- 12/14(월) · 방과후 신청서 담임 제출 [3]\n- 12/18(금) · 새로 찾은 일 [1]", FRI, "2026-12-10 08:00")
        got = self.whats()                                                    # 같은 자료를 다시 읽음: 새 요약을 따름
        self.assertEqual(got, ["새로 찾은 일"])

    def test_undated_do_not_pile_up(self):
        self.evening()
        day = THU
        for _ in range(4):
            day += timedelta(days=4)
            self.morning("## 꼭 할 일\n- 없음", day)
            self.assertEqual("학급 문고 정리" in self.whats(day), day < THU + timedelta(days=14))
        many = "## 꼭 할 일\n" + "\n".join(f"- 상시 · 할일{n}번 [1]" for n in range(15))
        self.morning(many, day + timedelta(days=1))
        self.morning("## 꼭 할 일\n- 없음", day + timedelta(days=2))
        self.assertEqual(len(self.whats(day + timedelta(days=2))), aicarry.UNDATED_MAX)

    def test_bad_reply_keeps_previous(self):
        before = self.evening()
        self.memo("밤 쪽지", "2026-12-10 21:00:00")
        for reply in ("", "죄송하지만 요약할 수 없습니다."):
            for new in (False, True):
                with self.assertRaises(ai.AIError):
                    self.run_ai(reply, FRI, "2026-12-10 19:00", new=new)
                self.assertEqual(self.db.get_meta("ai_weekly"), before)
        self.assertEqual(len(ai.new_items(self.db, before)), 1)               # 못 읽은 쪽지는 다음에 다시 요약

    def test_overflowing_updates_keep_their_todos(self):
        self.evening()
        for n in range(ai.MAX_UPDATES + 2):
            self.memo(f"낮 쪽지 {n}", f"2026-12-10 19:{n:02d}:00")
            self.run_ai(f"## 꼭 할 일\n- 12/18(금) · 서류{n}번 [1]", THU, new=True)
        got = self.whats(THU)
        self.assertEqual(len(self.db.get_meta("ai_weekly")["updates"]), ai.MAX_UPDATES)
        self.assertEqual(sum(w.startswith("서류") for w in got), ai.MAX_UPDATES + 2)

    def test_relative_words_become_dates(self):
        def pin(line, head="## 꼭 할 일", today=THU, ids=(self.old[0],)):
            return aicarry.pin(self.db, f"{head}\n{line}", list(ids), today).split("\n")[1]
        self.assertEqual(pin("- 내일 · 신청서 제출 [1]"), "- 12/11(금) · 신청서 제출 [1]")
        self.assertEqual(pin("- 상시 · 다음 주 화요일까지 신청서 제출 [1]"), "- 12/15(화) · 신청서 제출 [1]")
        self.assertEqual(pin("- 상시 · 이번 주까지 명단 확인 [1]"), "- 12/11(금) · 명단 확인 [1]")
        self.assertEqual(pin("- 이번 주 · 명단 확인"), "- 12/11(금) · 명단 확인")
        self.assertEqual(pin("- 금요일까지 명단 확인"), "- 12/11(금) · 명단 확인")
        self.assertEqual(pin("- 12/11(금) · 내일까지 명단 확인 [1]"), "- 12/11(금) · 명단 확인 [1]")
        self.assertEqual(pin("- 다음 주 · 과학 주간 [1]", "## 다가오는 행사·회의"), "- 과학 주간 (12/14(월) 주) [1]")
        self.assertEqual(pin("- 내일 급식 없음 [1]", "## 알아 둘 내용"), "- 12/11(금) 급식 없음 [1]")
        self.assertEqual(pin("- 내일까지 제출 [1]", today=FRI), "- 12/11(금) · 제출 [1]")    # 어제 받은 쪽지의 '내일' = 오늘
        self.assertEqual(pin("- 오늘 · 제출 [1]", today=FRI), "- 12/11(금) · 제출 [1]")      # 받은 날로 세면 지난 날 → 오늘 기준
        for same in ("- 매주 금요일까지 일지 쓰기 [1]", "- 12/11(금) · 협의록 제출 [1]", "- 내일을 여는 교육 자료 [1]", "- 상시 · 비품 점검"):
            self.assertEqual(pin(same), same)

    def test_periods_last_until_end_day(self):
        for when, keep in (("12/9(수)~12/12(토)", True), ("12/9~12", True), ("12/9(수)~12/10(목)", True), ("12/1(화)~12/3(목)", False)):
            r = {"text": "", "ids": []}
            aicarry.carry(self.db, r, [{"at": "2026-12-10 18:00", "text": f"## 꼭 할 일\n- {when} · 신청", "ids": []}], today=FRI)
            self.assertEqual("신청" in r["text"], keep, when)


if __name__ == "__main__":
    unittest.main()
