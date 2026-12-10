"""공문서 규칙 검사기 R0 (desk/gongmun.py).

2020 행정업무운영 편람 예문 모양(항목 기호·날짜·시간·금액·'끝.'·붙임)으로 고칠 곳과 고친 글을 고정한다.
'1.5배' 같은 숫자, 표·인용문·따옴표 안 글을 건드리지 않는지도. 이름은 가짜(김가온).
"""

import unittest

from desk import gongmun as g

GOOD = """1. 관련: 교육과정부-1234(2026. 3. 2.)
2. 2026학년도 과학 실험 물품 구입을 다음과 같이 하고자 합니다.
  가. 일시: 2026. 12. 22.(화) 14:00~16:00
  나. 장소: 과학실
    1) 예산: 금113,560원(금일십일만삼천오백육십원)
    2) 사는 곳: 학교장터
      가) 1.5배 늘어난 양

붙임  1. 산출기초조사서 1부.
      2. 견적서 1부.  끝."""


def kinds(text):
    return [i["kind"] for i in g.check(text)["issues"]]


class GongmunTests(unittest.TestCase):
    def test_good_text_has_no_issues(self):
        r = g.check(GOOD)
        self.assertEqual(r["issues"], [])
        self.assertEqual(r["fixed"], GOOD)

    def test_fixed_text_is_stable(self):
        bad = "1.관련:2026.3.2.\n2. 오후 2시 협의회 금10000원\n붙임 1. 계획서 1부. 끝"
        once = g.fix(bad)
        again = g.check(once)
        self.assertEqual([i for i in again["issues"] if i["after"] is not None], [])
        self.assertEqual(g.fix(once), once)

    def test_korean_money(self):
        self.assertEqual(g.won_korean(10000), "일만")
        self.assertEqual(g.won_korean(113560), "일십일만삼천오백육십")
        self.assertEqual(g.won_korean(100020003), "일억이만삼")
        self.assertEqual(g.won_korean(0), "영")
        r = g.check("1. 예산: 금 10,000 원")
        self.assertIn("금10,000원(금일만원)", r["fixed"])
        # 이미 괄호가 있으면 그대로
        self.assertNotIn("money", kinds("1. 예산: 금10,000원(금일만원)  끝."))

    def test_dates(self):
        for raw in ("2026.12.9", "2026-12-09", "2026/12/09", "2026년 12월 9일", "2026. 12. 9"):
            with self.subTest(raw=raw):
                self.assertIn("2026. 12. 9.", g.fix(f"1. 날짜 {raw} 회의"))
        # 달이 13 같은 숫자는 날짜가 아님
        self.assertNotIn("date", kinds("1. 번호 2026.13.40 입니다  끝."))

    def test_times(self):
        self.assertIn("14:00", g.fix("1. 오후 2시 모임"))
        self.assertIn("09:30", g.fix("1. 오전 9시 반 모임"))
        self.assertIn("00:00", g.fix("1. 오전 12시 모임"))
        self.assertIn("12:00", g.fix("1. 오후 12시 모임"))
        self.assertIn("14:30", g.fix("1. 14시 30분 모임"))
        self.assertIn("16:00까지", g.fix("1. 16시까지 모임"))
        self.assertIn("09:00", g.fix("1. 9:00 모임"))
        # 오전·오후 모르는 3시는 알리기만
        r = g.check("1. 3시 모임  끝.")
        warn = [i for i in r["issues"] if i["kind"] == "time"]
        self.assertEqual(len(warn), 1)
        self.assertIsNone(warn[0]["after"])
        self.assertIn("3시 모임", r["fixed"])
        # '3시간'·'시작'은 시간이 아님
        self.assertNotIn("time", kinds("1. 3시간 걸림, 14시작 아님  끝."))

    def test_item_levels(self):
        r = g.check("1. 첫째\n  가. 둘째\n        (1) 단계 건너뜀\n  다. 순서 틀림  끝.")
        ks = kinds("1. 첫째\n  가. 둘째\n        (1) 단계 건너뜀\n  다. 순서 틀림  끝.")
        self.assertIn("item_skip", ks)
        self.assertIn("item_order", ks)
        self.assertTrue(all(i["after"] is None for i in r["issues"] if i["kind"] in ("item_skip", "item_order")))

    def test_item_space_and_indent(self):
        r = g.check("1.첫째\n가.  둘째\n      1) 셋째  끝.")
        self.assertEqual(r["fixed"], "1. 첫째\n  가. 둘째\n    1) 셋째  끝.")
        self.assertIn("item_indent", kinds("1.첫째\n가.  둘째"))

    def test_all_eight_levels(self):
        text = "1. 가\n  가. 나\n    1) 다\n      가) 라\n        (1) 마\n          (가) 바\n            ① 사\n              ㉮ 아  끝."
        self.assertEqual(g.check(text)["issues"], [])

    def test_numbers_are_not_items(self):
        self.assertEqual(kinds("1.5배 늘었습니다.  끝."), [])
        self.assertEqual(kinds("3.14 는 원주율입니다.  끝."), [])

    def test_report_style(self):
        self.assertEqual(kinds("□ 추진 배경\n ○ 실험 물품 부족\n  - 비커 10개  끝."), [])
        self.assertIn("□ 추진", g.fix("□추진 배경"))

    def test_end_mark(self):
        self.assertEqual(g.fix("1. 내용입니다."), "1. 내용입니다.  끝.")
        self.assertEqual(g.fix("1. 내용입니다. 끝"), "1. 내용입니다.  끝.")
        self.assertEqual(g.fix("1. 내용입니다.   끝 ."), "1. 내용입니다.  끝.")
        self.assertEqual(g.fix("1. 내용\n\n"), "1. 내용  끝.\n\n")
        # 표로 끝나면 다음 줄에 한 칸 띄우고 끝.
        self.assertEqual(g.fix("1. 표\n| 품명 | 수량 |"), "1. 표\n| 품명 | 수량 |\n 끝.")
        self.assertEqual(kinds("1. 표\n| 품명 | 수량 |\n 끝."), [])
        self.assertEqual(kinds("1. 내용\n이하 빈칸"), [])

    def test_attachments(self):
        self.assertEqual(g.fix("1. 내용\n붙임 1. 계획서 1부."), "1. 내용\n붙임  계획서 1부.  끝.")
        r = g.check("1. 내용\n붙임  1. 계획서\n      2. 명단 1부")
        warn = [i for i in r["issues"] if i["kind"] == "attach_count"]
        self.assertEqual(len(warn), 2)  # 1부 없음(알리기만), 온점 없음(고침)
        self.assertIn("2. 명단 1부.  끝.", r["fixed"])

    def test_tables_quotes_untouched(self):
        text = "1. 인용 “2026.1.2 오후 2시” 그대로\n| 2026.1.2 | 금100원 |\n\t2026.1.2\t오후 2시\n> 2026.1.2 인용"
        r = g.check(text)
        self.assertIn("“2026.1.2 오후 2시”", r["fixed"])
        self.assertIn("| 2026.1.2 | 금100원 |", r["fixed"])
        self.assertIn("\t2026.1.2\t오후 2시", r["fixed"])
        self.assertIn("> 2026.1.2 인용", r["fixed"])

    def test_issue_shape(self):
        i = g.check("1.관련")["issues"][0]
        self.assertEqual(set(i), {"line", "kind", "msg", "before", "after"})
        self.assertEqual(i["line"], 1)

    def test_empty(self):
        self.assertEqual(g.check(""), {"issues": [], "fixed": ""})


    def test_gian_draft_shape(self):
        """12-10 점검 부장 어-1: '기안문'·'품의'면 기안문 모양 — 제목 줄은 '제목  …', 본문은 규칙대로, 끝에 '끝.'."""
        self.assertTrue(g.is_gian("2027 연수 운영 계획 기안문 만들어"))
        self.assertTrue(g.is_gian("도서 구입 품의"))
        self.assertFalse(g.is_gian("과학과 협의회 회의록"))
        self.assertIn("{materials}", g.GIAN_INSTRUCTION)
        title, text = g.gian_draft("# 2027학년도 교원 연수 운영 계획\n수신  내부결재\n"
                                   "1. 2027학년도 연수를 아래와 같이 운영하고자 합니다.\n  가. 기간: 2027.3.2.\n  나. 예산: 금 250,000원")
        self.assertEqual(title, "2027학년도 교원 연수 운영 계획")
        rows = text.split("\n")
        self.assertEqual(rows[:2], ["수신  내부결재", "제목  2027학년도 교원 연수 운영 계획"])
        self.assertIn("  가. 기간: 2027. 3. 2.", rows)
        self.assertTrue(rows[-1].endswith("금250,000원(금이십오만원).  끝.") or rows[-1].endswith("  끝."), rows[-1])
        self.assertEqual(g.gian_draft("수신  내부결재\n1. 알림")[0], None)


if __name__ == "__main__":
    unittest.main()
