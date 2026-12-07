"""에듀파인 공문 폴더 설정을 업무 폴더와 맞추기 (선생님 2026-12-07 "폴더 자동 정렬 시 공문 폴더와 일치화"). 가짜 폴더만 씀."""
import tempfile
import unittest
from pathlib import Path

from desk import edufolder
from desk.collect import Collector
from desk.config import Config
from desk.db import DB


class EduFolderTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.work = self.root / "가짜고 업무"
        self.work.mkdir()
        self.config = Config(self.root / "config.json")
        self.config.values.update(data_dir=str(self.root / "data"), folderdoc_folder=str(self.work),
                                  edufine_folder=str(self.root / "2026 가짜고 업무" / "공문 모음"), edufine_sort=True)

    def tearDown(self):
        self.tmp.cleanup()

    def test_existing_folder_is_left_alone(self):
        ok = self.root / "공문"
        ok.mkdir()
        self.config.values["edufine_folder"] = str(ok)
        self.assertIsNone(edufolder.heal(self.config))
        self.assertEqual(self.config["edufine_folder"], str(ok))

    def test_moved_folder_with_same_name_is_found(self):
        moved = self.work / "행정" / "공문 모음"
        moved.mkdir(parents=True)
        (self.work / "오래된 문서" / "공문 모음").mkdir(parents=True)   # 오래된 문서 안은 찾지 않음
        old, new = edufolder.heal(self.config)
        self.assertEqual(new, str(moved))
        self.assertEqual(self.config["edufine_folder"], str(moved))
        self.assertIn("edufine_folder", (self.root / "config.json").read_text(encoding="utf-8"))   # 저장됨

    def test_missing_folder_falls_back_to_auto_sort_folder(self):
        _old, new = edufolder.heal(self.config)
        self.assertEqual(Path(new), self.work / "에듀파인 받은 공문")
        self.assertTrue(Path(new).is_dir())
        self.assertTrue(edufolder.is_edu_dir(self.config, new))

    def test_two_same_names_are_not_guessed(self):
        (self.work / "가" / "공문 모음").mkdir(parents=True)
        (self.work / "나" / "공문 모음").mkdir(parents=True)
        _old, new = edufolder.heal(self.config)
        self.assertEqual(Path(new), self.work / "에듀파인 받은 공문")

    def test_no_work_folder_changes_nothing(self):
        self.config.values["folderdoc_folder"] = ""
        before = self.config["edufine_folder"]
        self.assertIsNone(edufolder.heal(self.config))
        self.assertEqual(self.config["edufine_folder"], before)

    def test_collect_heals_and_stops_folder_error(self):
        db = DB(self.config.data_dir / "desk.db")
        try:
            s = Collector(db, self.config).run("manual")
            self.assertFalse([x for x in s["errors"] if "찾을 수 없습니다" in x])
            self.assertIn("edufine", s["sources"])
            self.assertEqual(Path(self.config["edufine_folder"]), self.work / "에듀파인 받은 공문")
            self.assertTrue(db.one("SELECT COUNT(*) AS n FROM logs WHERE message LIKE '%공문 폴더가 없어%'")["n"])
        finally:
            db.conn.close()


if __name__ == "__main__":
    unittest.main()
