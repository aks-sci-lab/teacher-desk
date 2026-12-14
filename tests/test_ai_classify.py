import unittest
from datetime import date

from desk import ai, extract
from desk.collect import add_text_item
from tests.test_collect import Env

FUNERAL = """[부고] 교무부 ○○○ 선생님 부친상
1. 별세일: 2026. 10. 27.(화)
2. 발인일시: 2026. 10. 29.(목) 06:00
※ 직무연수 일정과 겹치시는 분은 참고 바랍니다"""


class RuleTests(unittest.TestCase):
    def test_family_events_and_clean_text(self):
        a = extract.analyze(FUNERAL, ref=date(2026, 10, 27))
        self.assertEqual(a["category"], "경조사")
        self.assertEqual({e["category"] for e in a["events"]}, {"경조사"})          # '연수'가 섞여 있어도
        self.assertEqual([e["text"] for e in a["events"]], ["별세일: 2026. 10. 27.(화)", "발인일시: 2026. 10. 29.(목) 06:00"])
        self.assertEqual(extract.event_text("♥ 일시: 11월 15일 오후 2시"), "일시: 11월 15일 오후 2시")
        self.assertEqual(extract.event_text("2026. 11. 4. 제출"), "2026. 11. 4. 제출")   # 날짜 숫자는 번호가 아님


class ApplyTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        db = self.env.db
        self.a = add_text_item(db, "cool", "체육대회 안내\n일시: 11월 20일", title="체육대회", received_at="2026-10-28 09:00:00")["id"]
        self.b = add_text_item(db, "edufine", "연수 신청 안내\n신청은 공문 참고", title="연수 신청", received_at="2026-10-28 09:00:00")["id"]
        self.c = add_text_item(db, "cool", "협의록 제출 11월 3일까지", title="협의록", received_at="2026-10-28 09:00:00")["id"]
        db.execute("UPDATE items SET registered = 1 WHERE id = ?", (self.c,))   # 선생님이 달력에 넣은 것

    def tearDown(self):
        self.env.close()

    def test_summary_rows_fix_categories_and_events(self):
        db = self.env.db
        text = ("## 꼭 할 일 (마감 순)\n- 11/07(금) · 연수 신청 [2]\n- 11/20(금) · 체육대회 참가 신청 [1]\n"
                "- 11/03(화) · 협의록 제출 [3]\n## 다가오는 행사·회의\n- 11/20(금) 13:30 · 체육대회 [1]\n"
                "## 알아 둘 내용\n- 교과서 주문 완료 [9]")
        r = ai.apply_summary(db, text, [self.a, self.b, self.c], today=date(2026, 10, 28))
        self.assertEqual(r, {"added": 1, "changed": 2, "items": 2})
        b = db.item(self.b)
        self.assertEqual(b["category"], "제출·마감")
        self.assertEqual([(e["date"], e["kind"], e["source"]) for e in b["events"]], [("2026-11-07", "deadline", "ai")])
        a = db.item(self.a)
        self.assertEqual(a["category"], "제출·마감")                          # 처음 나온 칸을 따름
        self.assertEqual([(e["date"], e["kind"], e["time"], e["source"]) for e in a["events"]],
                         [("2026-11-20", "deadline", "13:30", None)])           # 마감은 그대로, 시각만 더함
        c = db.item(self.c)
        self.assertEqual(c["category"], "제출·마감")
        self.assertEqual(len(c["events"]), 1)                                  # 달력에 넣은 것은 그대로
        self.assertIsNone(c["events"][0]["source"])

    def test_parse_and_year(self):
        rows = ai.parse_summary("## 꼭 할 일\n- **01/05(월)** · 결과 보고 [1, 2]\n- 상시 · 이수증 제출 [3]\n- 없음")
        self.assertEqual(rows, [("todo", "01/05(월)", "결과 보고", [1, 2]), ("todo", "상시", "이수증 제출", [3]),
                                ("todo", "", "없음", [])])
        self.assertEqual(ai.row_date("01/05(월)", date(2026, 12, 20)), date(2027, 1, 5))   # 12월에 받은 1월은 다음 해
        self.assertIsNone(ai.row_date("상시", date(2026, 12, 20)))

    def test_feb_29_never_stops_the_summary(self):
        """'2/29' 의 해를 바꿔 붙이다 오류로 요약 처리 전체가 멈추던 것 (코드 분석 리포트 '그다음으로 볼 것')."""
        db = self.env.db
        self.assertIsNone(ai.row_date("2/29(목)", date(2028, 9, 10)))                       # 다음 해(2029)엔 없는 날 — 지어내지 않음
        self.assertEqual(ai.row_date("2/29", date(2028, 1, 10)), date(2028, 2, 29))
        self.assertEqual(ai.row_date("02/29", date(2027, 12, 20)), date(2028, 2, 29))      # 12월에 받은 윤년 2월 29일은 다음 해
        self.assertIsNone(ai.row_date("2/29", date(2027, 3, 1)))                           # 평년엔 없는 날
        self.assertEqual(ai.row_date("12/28", date(2027, 1, 3)), date(2026, 12, 28))       # 1월에 본 지난 12월
        self.assertEqual(ai.md_date(12, 28, date(2027, 1, 3)), date(2027, 12, 28))         # 텔레그램 할 일은 지난해로 안 감
        text = "## 꼭 할 일 (마감 순)\n- 2/29(목) · 협의록 제출 [1]\n- 11/07(화) · 연수 신청 [2]"
        r = ai.apply_summary(db, text, [self.a, self.b], today=date(2028, 9, 10))
        self.assertEqual(r, {"added": 1, "changed": 0, "items": 2})                         # 뒤 줄은 그대로 처리
        self.assertEqual([e["date"] for e in db.item(self.b)["events"] if e["source"] == "ai"], ["2028-11-07"])

    def test_feb_29_never_stops_telegram_todos(self):
        from desk.tg import aitodo
        db = self.env.db
        db.set_meta("ai_weekly", {"text": "## 꼭 할 일\n- 2/29(목) · 협의록 내기\n- 9/12(화) · 연수 신청\n", "ids": []})
        self.assertEqual(aitodo.ai_todos(db, date(2028, 9, 10)),
                         [{"date": "2028-09-12", "time": "", "text": "연수 신청"}, {"date": None, "time": "", "text": "협의록 내기"}])
        self.assertEqual(aitodo._day("1/5 09:30", date(2026, 12, 20)), (date(2027, 1, 5), "09:30"))
        self.assertEqual(aitodo._day("13/40", date(2026, 12, 20)), (None, ""))


if __name__ == "__main__":
    unittest.main()
