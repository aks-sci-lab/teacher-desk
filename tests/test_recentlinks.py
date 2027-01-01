"""'_최근 정리된 파일' 바로 가기 폴더 시험 (12-16 선생님 "파일 정리가 저절로 되는데 윈도우에서 정리된 파일을 찾기가 어려워서").

- 저절로 옮긴 파일(자동 정리·첨부 자동 분류)만 바로 가기 목록에 (손으로 한 폴더 정리·격리는 안 넣음)
- 되돌린 것·지금 그 자리에 없는 것·7일 지난 것은 빠지고, 그 바로 가기는 지움 — 원본·다른 파일은 손대지 않음
- 끄면 바로 가기와 빈 폴더를 지움, 색인·정리는 이 폴더를 건너뜀
바로 가기 만들기(PowerShell)는 가짜 make 로 바꿔 끼움 (가짜 이름 가짜하나).
"""

import time
from pathlib import Path

from desk import fileorg, recentlinks, tidybase
from tests.test_tidy_f5 import OneListBase


class RecentLinksTests(OneListBase):
    def setUp(self):
        super().setUp()
        recentlinks._last["sig"] = None
        self.made = []

    def make(self, pairs):
        for lnk, target in pairs:
            self.made.append((Path(lnk).name, target))
            Path(lnk).write_text(target, encoding="utf-8")   # 가짜 바로 가기: 안에 원본 경로만

    def refresh(self, **kw):
        return recentlinks.refresh(self.db, self.env.config, self.work, make=self.make, **kw)

    @property
    def folder(self):
        return self.work / recentlinks.DIR_NAME

    def links(self):
        return sorted(p.name for p in self.folder.glob("*.lnk")) if self.folder.is_dir() else []

    def test_auto_and_attach_moves_get_links(self):
        self.org_move("회의록.hwp")                                   # 손으로 한 폴더 정리: 넣지 않음
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)       # 업무 폴더 안 쿨 폴더 → 자동 정리
        self.assertEqual(self.auto.scan(), 1)
        _src, dst = self.attach_move()                               # 업무 폴더 밖 → 첨부 자동 분류
        r = self.refresh()
        self.assertEqual(r["made"], 2)
        day = time.strftime("%m-%d")
        self.assertEqual(self.links(), sorted([f"{day} 수행평가 기준.hwp.lnk", f"{day} 수행평가 채점표.hwp.lnk"]))
        targets = {Path(t).name for _, t in self.made}
        self.assertEqual(targets, {"수행평가 기준.hwp", "수행평가 채점표.hwp"})
        self.assertIn(str(dst), [t for _, t in self.made])
        self.assertTrue((self.folder / recentlinks.README).exists())
        self.assertEqual(self.refresh()["made"], 0)                  # 바뀐 것이 없으면 다시 안 만듦
        self.assertEqual(len(self.made), 2)
        self.assertTrue(self.db.one("SELECT 1 FROM logs WHERE message = '최근 정리된 파일 바로 가기 2개 만듦'"))   # 앱 점검이 읽는 줄

    def test_links_not_made_is_told(self):
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        self.auto.scan()
        recentlinks.refresh(self.db, self.env.config, self.work, make=lambda pairs: None)   # 시켰지만 안 생김
        self.assertTrue(self.db.one("SELECT 1 FROM logs WHERE message = '최근 정리된 파일 바로 가기 1개 못 만듦'"))

    def test_undo_removes_link_only(self):
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        self.auto.scan()
        self.refresh()
        self.assertEqual(len(self.links()), 1)
        (self.folder / "선생님 메모.txt").write_text("손대지 마", encoding="utf-8")
        e = self.one("auto")
        self.undo(e["id"])
        r = self.refresh()
        self.assertEqual((r["removed"], self.links()), (1, []))
        self.assertTrue((self.work / "쿨메신저 받은파일/수행평가 기준.hwp").exists())   # 원본은 제자리
        self.assertTrue((self.folder / "선생님 메모.txt").exists())                  # 앱이 만든 .lnk 만 지움
        self.assertTrue(self.folder.is_dir())                                         # 다른 파일이 있으면 폴더도 둠

    def test_old_and_missing_drop_and_off_cleans(self):
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        self.auto.scan()
        self.refresh()
        self.assertEqual(len(self.links()), 1)
        self.assertEqual(self.refresh(now=time.time() + 8 * 86400)["removed"], 1)   # 7일 지남
        self.assertFalse(self.folder.exists())                                       # 안내 파일만 남은 빈 폴더째 지움
        self.refresh()
        self.assertEqual(len(self.links()), 1)
        self.env.config.values["tidy_recent_links"] = False                           # 끄기
        self.refresh()
        self.assertFalse(self.folder.exists())
        self.env.config.values["tidy_recent_links"] = True
        e = self.one("auto")
        Path(self.work / e["files"][0]["dst"]).unlink()                               # 선생님이 지움
        self.refresh()
        self.assertFalse(self.folder.exists())

    def test_same_name_gets_number(self):
        taken = set()
        a = recentlinks._link_name("2026-12-16 09:00:00", "안내.hwp", taken)
        taken.add(a.lower())
        b = recentlinks._link_name("2026-12-16 10:00:00", "안내.hwp", taken)
        self.assertEqual((a, b), ("12-16 안내.hwp.lnk", "12-16 안내 (2).hwp.lnk"))

    def test_not_windows_does_nothing(self):
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        self.auto.scan()
        if recentlinks.os.name != "nt":
            self.assertEqual(recentlinks.refresh(self.db, self.env.config, self.work), {"made": 0, "removed": 0})
            self.assertFalse(self.folder.exists())

    def test_folder_skipped_by_index_and_tidy(self):
        self.assertIn(recentlinks.DIR_NAME, fileorg.EXCLUDED_DIRS)
        self.assertTrue(tidybase._skip_dir(recentlinks.DIR_NAME))

    def test_script_quotes_paths(self):
        s = recentlinks._script([(r"C:\업무\_최근 정리된 파일\12-16 교사's 안내.hwp.lnk", r"C:\업무\2026학년도\교사's 안내.hwp")])
        self.assertIn("'C:\\업무\\2026학년도\\교사''s 안내.hwp'", s)
        self.assertIn("CreateShortcut", s)


if __name__ == "__main__":
    import unittest
    unittest.main()
