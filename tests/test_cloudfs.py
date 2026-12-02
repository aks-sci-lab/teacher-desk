"""0.6.36 구글 드라이브(데스크톱용 Drive) 동기화 폴더: 스트리밍 드라이브 알아보기·수집/색인 조금씩 읽기·드라이브 전체 정리 막기."""

import os
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import cloudfs, collect, fileorg, folderdoc
from tests.test_collect import Env


class CloudFsTests(unittest.TestCase):
    def test_stream_by_path_only(self):
        self.assertTrue(cloudfs.is_stream(r"G:\내 드라이브\호계고 업무"))
        self.assertTrue(cloudfs.is_stream(r"G:\My Drive\work\a.hwp"))
        self.assertTrue(cloudfs.is_stream(r"H:\공유 드라이브\과학과"))
        self.assertTrue(cloudfs.is_stream(r"G:\.shortcut-targets-by-id\abc\업무"))
        self.assertFalse(cloudfs.is_stream(r"C:\Users\user\My Drive\업무"))     # 미러: 파일이 이 PC 에 있음
        self.assertFalse(cloudfs.is_stream(r"D:\업무"))
        self.assertFalse(cloudfs.is_stream("/tmp/내 드라이브/x"))
        self.assertTrue(cloudfs.is_drive_top(r"G:\내 드라이브"))
        self.assertFalse(cloudfs.is_drive_top(r"G:\내 드라이브\업무"))

    def test_tidy_refuses_whole_drive(self):
        with self.assertRaises(fileorg.OrgError) as e:
            fileorg.check_folder(r"G:\내 드라이브")
        self.assertIn("구글 드라이브 전체", str(e.exception))


class StreamReadTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_collect_reads_a_few_new_files_per_run(self):
        for i in range(collect.STREAM_READS_PER_RUN + 5):
            (self.env.edu / f"공문{i}.txt").write_text(f"공문 {i} 내용입니다", encoding="utf-8")
        stats = {"items": 0, "events": 0, "deadlines": 0, "new_ids": [], "errors": []}
        with patch.object(cloudfs, "is_stream", return_value=True):
            collect.scan_folder(self.env.db, "edufine", self.env.edu, stats)
        self.assertEqual(stats["items"], collect.STREAM_READS_PER_RUN)
        self.assertEqual(stats["cloud_later"], 5)
        stats = {"items": 0, "events": 0, "deadlines": 0, "new_ids": [], "errors": []}
        with patch.object(cloudfs, "is_stream", return_value=True):
            collect.scan_folder(self.env.db, "edufine", self.env.edu, stats)
        self.assertEqual(stats["items"], 5)                    # 다음 수집에 이어서

    def test_index_reads_a_few_and_knows_moved_files_without_opening(self):
        folder = Path(self.env.tmp.name) / "drive"
        folder.mkdir()
        n = 12
        for i in range(n):
            (folder / f"문서{i}.txt").write_text(f"협의회 문서 {i}", encoding="utf-8")
        (folder / "큰 파일.txt").write_text("x" * 50, encoding="utf-8")
        with patch.object(cloudfs, "is_stream", return_value=True), \
                patch.object(folderdoc, "STREAM_READS_PER_INDEX", 10), patch.object(folderdoc, "STREAM_MAX_BYTES", 40), \
                patch.object(folderdoc, "STREAM_PAUSE", 0):
            st = folderdoc.index_folder(self.env.db, folder)
            self.assertTrue(st["stream"])
            self.assertEqual((st["new"], st["cloud_later"]), (10, n + 1 - 10))
            folderdoc.index_folder(self.env.db, folder)
            self.assertEqual(folderdoc.counts(self.env.db)["files"], n)   # 큰 파일만 빠짐
            (folder / "옮김").mkdir()
            (folder / "문서0.txt").rename(folder / "옮김" / "문서0.txt")
            with patch.object(folderdoc, "_file_hash", side_effect=AssertionError("열면 안 됨")):
                st = folderdoc.index_folder(self.env.db, folder)
            self.assertEqual(st["moved"], 1)
            self.assertIsNotNone(self.env.db.one("SELECT 1 FROM folder_files WHERE path = '옮김/문서0.txt'"))

    def test_failed_reads_do_not_block_later_files_and_ambiguous_moves_are_read(self):
        folder = Path(self.env.tmp.name) / "drive2"
        folder.mkdir()
        for i in range(4):
            (folder / f"{i}.txt").write_text(f"문서 {i}", encoding="utf-8")
        real = folderdoc._file_hash
        bad = lambda p: (_ for _ in ()).throw(PermissionError(13, "막힘")) if p.name in ("0.txt", "1.txt") else real(p)
        with patch.object(cloudfs, "is_stream", return_value=True), patch.object(folderdoc, "STREAM_PAUSE", 0), \
                patch.object(folderdoc, "STREAM_READS_PER_INDEX", 2), patch.object(folderdoc, "_file_hash", bad):
            st = folderdoc.index_folder(self.env.db, folder)
            self.assertEqual((st["new"], st["errors"]), (0, 2))       # 앞 두 개가 막힘 → 기록
            st = folderdoc.index_folder(self.env.db, folder)
            self.assertEqual(st["new"], 2)                            # 다음엔 뒤의 정상 파일을 읽음
        # 크기·시각이 같은 후보가 둘이면 크기·시각만으로 정하지 않음
        rows = self.env.db.query("SELECT size, mtime FROM folder_files WHERE path IN ('2.txt', '3.txt')")
        class S:
            st_size, st_mtime = rows[0]["size"], rows[0]["mtime"]
        self.env.db.execute("UPDATE folder_files SET size = ?, mtime = ?", (S.st_size, S.st_mtime))
        self.assertIsNone(folderdoc._moved_by_stat(self.env.db, S, "new.txt", set()))

    def test_changed_file_that_fails_or_grows_drops_old_content(self):
        folder = Path(self.env.tmp.name) / "drive3"
        folder.mkdir()
        f = folder / "계획.txt"
        f.write_text("예전 기한 3월 2일", encoding="utf-8")
        with patch.object(cloudfs, "is_stream", return_value=True), patch.object(folderdoc, "STREAM_PAUSE", 0):
            folderdoc.index_folder(self.env.db, folder)
            f.write_text("바뀐 기한 4월 1일 입니다", encoding="utf-8")
            with patch.object(folderdoc, "_file_hash", side_effect=PermissionError(13, "막힘")):
                folderdoc.index_folder(self.env.db, folder)
            row = self.env.db.one("SELECT hash, text, error FROM folder_files WHERE path = '계획.txt'")
            self.assertEqual((row["hash"], row["text"]), (None, ""))     # 예전 내용은 남지 않음
            f.write_text("예전 기한 3월 2일", encoding="utf-8")          # 예전과 같은 내용으로 돌아와도
            os.utime(f, (1, 1))
            folderdoc.index_folder(self.env.db, folder)
            row = self.env.db.one("SELECT text, error FROM folder_files WHERE path = '계획.txt'")
            self.assertEqual((row["text"].strip(), row["error"]), ("예전 기한 3월 2일", None))   # 다시 정상 색인
            f.write_text("x" * 60, encoding="utf-8")
            with patch.object(folderdoc, "STREAM_MAX_BYTES", 40):
                folderdoc.index_folder(self.env.db, folder)
            row = self.env.db.one("SELECT text, error FROM folder_files WHERE path = '계획.txt'")
            self.assertEqual(row["text"], "")
            self.assertIn("MB", row["error"])

    def test_unreadable_file_is_tried_again_later(self):
        folder = Path(self.env.tmp.name) / "drive4"
        folder.mkdir()
        (folder / "a.txt").write_text("협의회 문서", encoding="utf-8")
        with patch.object(cloudfs, "is_stream", return_value=True), patch.object(folderdoc, "STREAM_PAUSE", 0):
            with patch.object(folderdoc, "_file_hash", side_effect=PermissionError(13, "막힘")):
                folderdoc.index_folder(self.env.db, folder)
            self.assertEqual(folderdoc.index_folder(self.env.db, folder)["new"], 0)   # 바로는 다시 열지 않음
            self.env.db.execute("UPDATE folder_files SET indexed_at = '2000-01-01 00:00'")
            self.assertEqual(folderdoc.index_folder(self.env.db, folder)["new"], 1)   # 시간이 지나면 다시 읽음


if __name__ == "__main__":
    unittest.main()
