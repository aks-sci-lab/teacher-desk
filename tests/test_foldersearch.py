"""0.6.176 업무 비서 폴더 검색 개선 시험 (가짜 자료만): 올해 학년도만·학생 개인 자료 빼기·시수표 표 전체·
고른 까닭·화면 목록·답에 쓴 파일만."""

import os
import time
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

from desk import ai, folderdoc, foldersearch, sidechat
from tests.test_collect import Env

STUDENTS = [{"number": 1, "name": "김가온"}, {"number": 2, "name": "이하늘"}, {"number": 3, "name": "박나래"}]
T_2026 = time.mktime((2026, 4, 10, 12, 0, 0, 0, 0, -1))
T_2025 = time.mktime((2025, 9, 10, 12, 0, 0, 0, 0, -1))
TABLE_2026 = ("2026학년도 교과별 시수표\n과목\t담당 교사\t주당 시수\n"
              "통합과학\t강다온\t12\n물리학\t윤서진\t10\n화학\t조하람\t14\n국어\t최바다\t16\n"
              "생명과학\t문가람\t12\n지구과학\t오누리\t10\n수학\t배한결\t18")


def put(root, rel, text, ts):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")
    os.utime(p, (ts, ts))


class FolderSearchTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.db.replace_students(STUDENTS)
        self.root = Path(self.env.tmp.name) / "천상고 업무"
        put(self.root, "교과별 시수표.txt", TABLE_2026, T_2026)
        # 2026년 1월에 고쳤지만 본문은 2025학년도
        put(self.root, "2025 시수표.txt", TABLE_2026.replace("2026학년도", "2025학년도").replace("강다온", "옛교사"), T_2026)
        put(self.root, "과학과 협의회 회의록.txt", "2024학년도 과학과 교사 협의회 회의록\n과학과 교사 명단 확인", T_2025)
        put(self.root, "과학과 교사 연수 안내.txt", "과학과 교사 연수 안내\n시행일 2025. 9. 1.\n과학 교사 명단 제출", T_2026)
        put(self.root, "1학년 자기평가서.txt",
            "과학 자기평가서\n김가온 과학 실험 열심히 함\n이하늘 과학 교사 도움\n박나래 과학 명단", T_2026)
        put(self.root, "과학과 운영 계획.txt", "2026학년도 과학과 교육과정 운영 계획\n과학과 교사 4명이 협의", T_2026)
        folderdoc.index_folder(self.db, self.root)
        self.folder = str(self.root)

    def tearDown(self):
        self.env.close()

    def gather(self, q, **kw):
        names = [s["name"] for s in STUDENTS]
        return foldersearch.gather(self.db, q, self.folder, files=8, budget=6000, table_budget=14000,
                                   this_year=2026, names=names, **kw)

    def test_text_year(self):
        self.assertEqual(foldersearch.text_year("2025학년도 1학기 계획"), (2025, "본문 학년도"))
        self.assertEqual(foldersearch.text_year("안내\n시행일 2026. 2. 10."), (2025, "발행일"))   # 3월 전은 앞 학년도
        self.assertEqual(foldersearch.text_year("날짜 없음"), (None, ""))
        self.assertEqual(foldersearch.file_year("2026학년도/a.txt", None), (2026, "폴더"))
        self.assertEqual(foldersearch.target_year("작년 시수표", 2026), 2025)
        self.assertIsNone(foldersearch.target_year("지난 학년도 자료도 같이 찾아 줘", 2026))
        self.assertEqual(foldersearch.target_year("과학과 교사 명단", 2026), 2026)

    def test_science_teachers_this_year_whole_table(self):
        r = self.gather("과학과 교사 명단")
        paths = r["paths"]
        self.assertEqual(paths[0], "교과별 시수표.txt")           # 표가 맨 앞
        self.assertIn("과학과 운영 계획.txt", paths)
        for old in ("2025 시수표.txt", "과학과 협의회 회의록.txt", "과학과 교사 연수 안내.txt"):
            self.assertNotIn(old, paths)                         # 다른 학년도는 뺌 (본문 학년도·발행일 기준)
        self.assertNotIn("1학년 자기평가서.txt", paths)          # 학생 개인 자료는 뺌
        self.assertGreaterEqual(r["excluded"]["old"], 3)
        self.assertEqual(r["excluded"]["personal"], 1)
        for name in ("강다온", "윤서진", "조하람", "문가람", "오누리"):   # 표 전체 → 과학 교사가 모두 들어감
            self.assertIn(name, r["text"])
        self.assertIn("표 전체", r["text"])
        self.assertNotIn("옛교사", r["text"])
        table = r["files"][0]
        self.assertEqual((table["year"], table["year_from"]), (2026, "본문 학년도"))
        self.assertIn("표 전체", table["why"])
        self.assertTrue(table["match"])
        self.assertEqual(r["missing"], "")
        self.assertTrue(any("2026학년도 자료만" in n for n in r["notes"]))

    def test_missing_table_and_opt_ins(self):
        (self.root / "교과별 시수표.txt").unlink()
        folderdoc.index_folder(self.db, self.root)
        r = self.gather("과학과 교사 명단")
        self.assertIn("2026학년도 시수표", r["missing"])
        self.assertTrue(any("모자란 파일" in n for n in r["notes"]))
        self.assertIn("모자란 자료", foldersearch.prompt_block(r))
        # 지난 학년도도 · 학생 자료도 (요청할 때만)
        r2 = self.gather("과학과 교사 명단", all_years=True)
        self.assertIn("2025 시수표.txt", r2["paths"])
        r3 = self.gather("학생 자기평가 과학")
        self.assertIn("1학년 자기평가서.txt", r3["paths"])

    def test_listed_and_cited(self):
        text = foldersearch.listed_context(self.db, [{"path": "2025 시수표.txt", "why": "이름에 '시수'"},
                                                     "1학년 자기평가서.txt", "없는 파일.txt"], names=["김가온", "이하늘", "박나래"])
        self.assertIn("2025학년도(본문 학년도)", text)
        self.assertIn("고른 까닭: 이름에 '시수'", text)
        self.assertIn("학생 개인 자료", text)
        self.assertIn("3. 없는 파일.txt", text)
        paths = ["교과별 시수표.txt", "과학과 운영 계획.txt"]
        self.assertEqual(foldersearch.cited("과학 교사는 5명입니다.\n참고: 교과별 시수표", paths), ["교과별 시수표.txt"])
        self.assertEqual(foldersearch.cited("내일 일정은 없습니다.", paths), [])

    def test_ask_sends_whole_table_and_reports_cited_only(self):
        cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_work_provider": "cli",
               "folderdoc_folder": self.folder}
        sent = {}

        def fake_ask(base, model, prompt, **kw):
            sent["prompt"] = prompt
            return "과학 교사 5명: 강다온·윤서진·조하람·문가람·오누리\n참고: 교과별 시수표"

        info = {}
        with patch.object(ai, "pick_model", return_value="m"), patch.object(ai, "ask", side_effect=fake_ask), \
                patch.object(ai, "work_provider", return_value="cli"):
            _, _, paths = sidechat.ask(self.db, cfg, "과학과 교사 명단", use_folder=True, today=date(2026, 12, 7), info=info,
                                       listed=["과학과 협의회 회의록.txt"])
        self.assertIn("2026학년도 자료만 골랐다", sent["prompt"])
        self.assertIn("오누리", sent["prompt"])
        self.assertIn("[지금 화면·바로 앞 답에 있던 파일 목록", sent["prompt"])
        self.assertNotIn("김가온", sent["prompt"])
        self.assertIn("과학과 운영 계획.txt", paths)                       # 읽은 것
        self.assertEqual([f["path"] for f in info["folder"]["files"]], ["교과별 시수표.txt"])   # 답에 쓴 것만 추천


if __name__ == "__main__":
    unittest.main()
