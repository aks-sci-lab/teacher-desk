"""AI 참고 파일 고르기 (desk/refpick.py, 선생님 2026-12-22 공통 규칙) — 언제 묻고, 무엇을 미리 골라 두는지."""
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import chatattach, refpick
from tests.test_reply_pick import DAY, NOW, Env, index

FILES = [("2026학년도/교육과정/2026학년도 입학생 편제표.xlsx", NOW - 120 * DAY, "a"),
         ("2026학년도/교육과정/2027학년도 전학년 편제표.xlsx", NOW - 3 * DAY, "b"),
         ("2025학년도/교육과정/2025학년도 입학생 편제표.xlsx", NOW - 400 * DAY, "c"),
         ("2026학년도/평가/물리학 수행평가 계획서.hwp", NOW - 20 * DAY, "d"),
         ("2026학년도/담임/수행평가 성적 명렬.xlsx", NOW - DAY, "e"),
         ("2026학년도/행사/급식 안내문.hwp", NOW, "f"),
         ("2026학년도/교육과정/편제표 사진.jpg", NOW, "g")]


class RefPickTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        index(self.env.db, FILES)

    def ask(self, q, menu=""):
        return refpick.suggest(self.env.db, "/w", q, menu, this_year=2026)

    def names(self, r, preset=False):
        return [f["name"] for f in r["files"] if f["preset"] or not preset]

    def test_analysis_asks_and_presets_latest_of_same_document(self):
        r = self.ask("편제표 분석해줘")
        self.assertTrue(r["need"])
        self.assertEqual(set(self.names(r, True)), {"2027학년도 전학년 편제표.xlsx", "2026학년도 입학생 편제표.xlsx"})
        self.assertIn("2025학년도 입학생 편제표.xlsx", self.names(r))    # 보이지만 미리 고르지 않음
        self.assertNotIn("급식 안내문.hwp", self.names(r))              # 관계없는 최신 파일은 목록에 없음
        self.assertNotIn("편제표 사진.jpg", self.names(r))              # AI 가 이 길로 못 읽는 종류

    def test_named_year(self):
        self.assertEqual(self.names(self.ask("2025학년도 입학생 편제표 검토해줘"), True), ["2025학년도 입학생 편제표.xlsx"])

    def test_plain_talk_does_not_ask(self):
        for q in ("안녕", "오늘 할 일 정리해줘", "이 쪽지 요약해줘", "이거 분석해줘", "문장 다듬어줘"):
            self.assertFalse(self.ask(q)["need"], q)

    def test_personal_file_not_preset(self):
        r = self.ask("수행평가 계획 검토해줘")
        self.assertEqual(self.names(r, True), ["물리학 수행평가 계획서.hwp"])
        self.assertIn("수행평가 성적 명렬.xlsx", self.names(r))
        self.assertIn("수행평가 성적 명렬.xlsx", self.names(self.ask("수행평가 성적 분석해줘"), True))   # 말로 꼭 집으면

    def test_menu_words(self):
        self.assertFalse(self.ask("학점 구조 점검해줘")["need"])
        self.assertIn("2027학년도 전학년 편제표.xlsx", self.names(self.ask("학점 구조 점검해줘", "curriculum"), True))

    def test_missing_content_goes_last_and_not_preset(self):
        with patch("desk.newest.no_content", lambda p, e, c: "2027" in Path(p).name):
            r = self.ask("편제표 분석해줘")
        self.assertEqual(r["files"][-1]["name"], "2027학년도 전학년 편제표.xlsx")
        self.assertTrue(r["files"][-1]["empty"])
        self.assertFalse(r["files"][-1]["preset"])

    def test_no_folder(self):
        self.assertEqual(refpick.suggest(self.env.db, "", "편제표 분석해줘")["files"], [])


class AttachShareTests(unittest.TestCase):
    def test_every_sheet_gets_room(self):
        text = "\n".join(f"[시트: {k}학년]\n" + "\n".join(f"{k}학년 과목{i}\t4" for i in range(500)) for k in (1, 2, 3))
        out, sent = chatattach.attach_blocks([{"name": "편제표.xlsx", "text": text, "kind": "엑셀"}], "분석해줘", 3000)
        for k in (1, 2, 3):
            self.assertIn(f"[시트: {k}학년]", out)
        self.assertLess(len(out), 3200)
        self.assertLess(sent[0]["sent"], sent[0]["chars"])

    def test_short_file_whole_and_rest_to_long(self):
        out, sent = chatattach.attach_blocks([{"name": "가.txt", "text": "짧은 글"}, {"name": "나.txt", "text": "긴 줄\n" * 2000}], "", 4000)
        self.assertEqual(sent[0]["sent"], sent[0]["chars"])
        self.assertGreater(sent[1]["sent"], 3500)


if __name__ == "__main__":
    unittest.main()
