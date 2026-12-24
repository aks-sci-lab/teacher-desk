"""앱에서 열어 고치는 파일과 자동 정리 (12-24 기능 검증: 받은 첨부를 열어 고치는 사이 자동 정리가 옮겨 저장이 모두 실패).

- 연 지 30분 안 된 파일은 자동 정리가 옮기지 않음, 그 뒤에는 정리함
- 자동 정리·받은 파일 분류가 옮긴 파일은 옛 자리로도 찾음(movedpaths) → 열어 둔 편집기가 그 자리에 저장
"""

import time
from unittest.mock import patch

from desk import fileopened, folderdoc, movedpaths
from tests.test_tidy_f1 import Base

REL = "쿨메신저 받은파일/수행평가 기준.hwp"


class OpenFileTests(Base):
    def setUp(self):
        super().setUp()
        self.auto.scan()   # 감시 시작
        self.put(REL, age=600)
        folderdoc.index_folder(self.db, self.work)

    def test_open_file_waits_then_moves_and_is_followed(self):
        self.assertTrue(fileopened.record(self.db, REL))
        self.assertEqual(self.auto.scan(), 0)
        self.assertTrue((self.work / REL).is_file())
        self.assertEqual(self.auto.pending(), [])
        fileopened.record(self.db, REL, now=time.time() - 31 * 60)
        self.assertEqual(self.auto.scan(), 1)
        now = movedpaths.follow(self.db, self.work, REL)
        self.assertTrue(now and now != REL and (self.work / now).is_file(), now)

    def test_opened_while_ai_is_thinking(self):
        real = self.auto._hold

        def hold():
            fileopened.record(self.db, REL)
            return real()
        with patch.object(self.auto, "_hold", hold):
            self.assertEqual(self.auto.scan(), 0)
        self.assertTrue((self.work / REL).is_file())

    def test_received_file_sorter_is_followed(self):
        """에듀파인 받은 공문처럼 받은 폴더가 업무 폴더 안일 때 받은 파일 분류(attachfile.Filer)가 옮긴 것."""
        rec = self.filer.file([self.work / REL], fixed="2026학년도/공문")
        self.assertEqual(movedpaths.follow(self.db, self.work, REL), "2026학년도/공문/수행평가 기준.hwp", rec)
