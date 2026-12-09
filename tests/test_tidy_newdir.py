"""F-c (선생님 2026-12-09 06:55 KST 카드 '아니요, 있는 폴더로만'): 자동 정리·첨부 분류는 없는 폴더를 만들지 않음.

들어갈 곳이 업무 폴더에 아직 없는 폴더면 옮기지 않고 정리 목록에 '새 폴더 만들까요?' 로 남김.
[옮기기](승인)를 누를 때만 그 폴더를 만들고 옮김. 앱이 받는 자리 '학년도/받은 파일' 은 예전처럼 만들어도 됨.
가짜 자료만 씀 (가짜 이름 가짜하나).
"""

import time
import unittest

from desk import attachfile, fileorg, tidy, tidywait
from desk.tidydecide import NEW_DIR, ask_new_dir
from tests.test_tidy import Base, FakeAI


class NewDirRuleTests(unittest.TestCase):
    def test_rule(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "2026학년도" / "평가").mkdir(parents=True)
            self.assertEqual(ask_new_dir(root, "2026학년도/평가", "낱말"), "낱말")          # 있는 폴더: 그대로 옮김
            self.assertEqual(ask_new_dir(root, "2026학년도/공문·안내", "낱말"), NEW_DIR)    # 없는 폴더: 물음
            self.assertEqual(ask_new_dir(root, "2026학년도/공문·안내", "AI"), "AI")          # 이미 묻는 자리는 그대로
            self.assertEqual(ask_new_dir(root, "2026학년도/받은 파일", "모름", inbox="2026학년도/받은 파일"), "모름")


class AutoTidyNewDirTests(Base):
    def setUp(self):
        super().setUp()
        self.ai = FakeAI("모름")
        self.auto = tidy.AutoTidy(self.env.db, self.env.config, self.org, ask_factory=lambda: self.ai)
        self.auto.scan(time.time() - 3600)   # 처음 켬: 기준 시각만

    def test_missing_folder_waits_and_is_made_only_on_approve(self):
        (self.work / f"{self.year}학년도").mkdir()
        self.put("수행평가 기준.hwp", age=600)
        self.assertEqual(self.auto.scan(), 0)                                   # 옮기지 않음
        self.assertTrue((self.work / "수행평가 기준.hwp").exists())
        self.assertFalse((self.work / f"{self.year}학년도/평가").exists())     # 폴더도 만들지 않음
        pend = self.auto.pending()
        self.assertEqual([(p["src"], p["dst"]) for p in pend],
                         [("수행평가 기준.hwp", f"{self.year}학년도/평가/수행평가 기준.hwp")])
        row = self.env.db.one("SELECT how FROM auto_tidy WHERE state = 'pending'")
        self.assertEqual(row["how"], NEW_DIR)
        # 정리 목록: '새 폴더' 로 보이고 new_dir 표시
        info = tidywait.waiting(self.env.db, self.org, self.auto)
        self.assertEqual(info["pending"][0]["how"], "새 폴더")
        self.assertTrue(info["pending"][0]["new_dir"])
        self.assertEqual(tidywait.count(self.env.db, self.org, self.auto)["n"], 1)
        # 선생님이 [옮기기]: 그때 폴더를 만들고 옮김
        self.assertEqual(self.auto.approve([pend[0]["id"]])["done"], 1)
        self.assertTrue((self.work / f"{self.year}학년도/평가/수행평가 기준.hwp").exists())
        row = self.env.db.one("SELECT how FROM auto_tidy WHERE state = 'moved' ORDER BY id DESC LIMIT 1")
        self.assertEqual(row["how"], "새 폴더(승인)")

    def test_reject_keeps_file_and_folder_absent(self):
        self.put("수행평가 기준.hwp", age=600)
        self.auto.scan()
        pend = self.auto.pending()
        self.auto.reject([pend[0]["id"]])
        self.assertTrue((self.work / "수행평가 기준.hwp").exists())
        self.assertFalse((self.work / f"{self.year}학년도/평가").exists())
        self.assertEqual(self.auto.scan(), 0)                                   # 다시 묻지 않음
        self.assertEqual(self.auto.pending(), [])

    def test_existing_folder_moves_right_away(self):
        (self.work / f"{self.year}학년도/평가").mkdir(parents=True)
        self.put("수행평가 기준.hwp", age=600)
        self.assertEqual(self.auto.scan(), 1)
        self.assertTrue((self.work / f"{self.year}학년도/평가/수행평가 기준.hwp").exists())

    def test_unknown_file_still_goes_to_inbox(self):
        self.put("무엇.dat", age=600)
        self.auto.scan()
        self.assertTrue((self.work / f"{self.year}학년도/받은 파일/무엇.dat").exists())   # 받는 자리는 예전대로 만들어도 됨


class FilerNewDirTests(Base):
    def setUp(self):
        super().setUp()
        from pathlib import Path
        self.down = Path(self.env.tmp.name) / "받은파일"
        self.down.mkdir()
        self.ai = FakeAI("모름")
        self.filer = attachfile.Filer(self.env.db, self.env.config, self.org, ask_factory=lambda: self.ai,
                                      download_dir=lambda: self.down)

    def test_attachment_for_missing_folder_waits_in_inbox(self):
        a = self.down / "수행평가 기준.hwp"
        a.write_bytes(b"x")
        recs = self.filer.file([a], {"id": None, "title": "평가 안내"})
        self.assertEqual(recs[0]["how"], attachfile.PENDING)
        self.assertEqual(recs[0]["wait_for"], f"{self.year}학년도/평가")
        self.assertTrue((self.work / f"{self.year}학년도/받은 파일/수행평가 기준.hwp").exists())
        self.assertFalse((self.work / f"{self.year}학년도/평가").exists())
        row = self.env.db.one("SELECT how FROM auto_tidy WHERE state = 'pending'")
        self.assertEqual(row["how"], NEW_DIR)


if __name__ == "__main__":
    unittest.main()
