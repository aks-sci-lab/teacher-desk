"""업무 폴더에서 문서 만들기 (선생님 2026-12-08 '파일·폴더 둘 다').

[이 파일처럼 새로 만들기]·[이 폴더 자료로 문서 만들기] 가 색인 글로 '자료' 를 만드는지,
폴더는 오래된 문서·학생 개인 자료·임시 파일을 빼는지 봅니다. 이름은 가짜(김가온·이하늘).
"""

import unittest
from pathlib import Path

from desk import docsource, folderdoc
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

NOW = 1796515200.0          # 2026-12-06 (2026학년도)
DAY = 86400


def index(db, rows):
    folderdoc.ensure_schema(db)
    for path, mtime, text in rows:
        db.execute("INSERT OR REPLACE INTO folder_files(path, folder, mtime, text, summary, indexed_at) VALUES(?, ?, ?, ?, '', '2026-12-04')",
                   (path, folderdoc.index_key("/w"), mtime, text))


class SourceTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        index(self.db, [
            ("2026학년도/과학과/과학실 운영 계획.hwpx", NOW - 10 * DAY, "2026학년도 과학실 운영 계획\n1. 목적\n2. 운영 기간\n3. 담당 이하늘"),
            ("2026학년도/과학과/실험 기구 점검표.hwpx", NOW - 5 * DAY, "2026학년도 실험 기구 점검 결과 비커 20개"),
            ("2026학년도/과학과/~$임시.hwpx", NOW - DAY, "임시"),
            ("2026학년도/과학과/과학 수강 학생 명렬.xlsx", NOW - 3 * DAY,
             "학번 이름\n" + "\n".join(f"{20100 + i} 학생{i}" for i in range(1, 12))),
            ("2022학년도/과학과/옛 계획.hwpx", NOW - 1500 * DAY, "2022학년도 과학실 운영"),
            ("2026학년도/행정/급식 안내.hwpx", NOW - 2 * DAY, "급식 안내"),
        ])

    def tearDown(self):
        self.env.close()

    def test_file_source(self):
        s = docsource.file_source(self.db, "/w", "2026학년도/과학과/과학실 운영 계획.hwpx")
        self.assertEqual((s["kind"], s["title"]), ("파일", "과학실 운영 계획"))
        self.assertIn("2. 운영 기간", s["body"])
        with self.assertRaises(docsource.SourceError):
            docsource.file_source(self.db, "/w", "없는 파일.hwpx")
        with self.assertRaises(docsource.SourceError):
            docsource.file_source(self.db, "", "2026학년도/과학과/과학실 운영 계획.hwpx")

    def test_folder_source_skips_old_personal_temp(self):
        s = docsource.folder_source(self.db, "/w", "2026학년도/과학과", this_year=2026)
        self.assertEqual(s["kind"], "폴더")
        self.assertEqual(s["title"], "과학과")
        self.assertEqual(s["files"], ["실험 기구 점검표.hwpx", "과학실 운영 계획.hwpx"])   # 최근 것 먼저
        self.assertEqual(s["skipped"], 1)                                                  # 학생 명렬
        self.assertNotIn("급식", s["body"])
        self.assertLessEqual(len(s["body"]), docsource.BODY_MAX)

    def test_student_files_shown_and_picked_by_hand(self):
        roster = "2026학년도/과학과/수행평가 1차.xlsx"
        index(self.db, [(roster, NOW, "번호\t이름\n" + "\n".join(f"{i}.0\t{n}" for i, n in enumerate(
            ("김가온", "이하늘", "박서준", "최유나", "정도윤", "강지우"), 1)))])
        c = docsource.folder_choices(self.db, "/w", "2026학년도/과학과", this_year=2026)
        self.assertEqual(c["student"], 2)
        by = {f["path"]: f for f in c["files"]}
        self.assertEqual((by[roster]["preset"], by[roster]["why"]), (False, ["학생 정보가 있을 수 있음"]))
        self.assertNotIn("김가온", docsource.folder_source(self.db, "/w", "2026학년도/과학과", this_year=2026)["body"])
        s = docsource.folder_source(self.db, "/w", "2026학년도/과학과", files=[roster])   # 직접 고르면 씀
        self.assertEqual([u["path"] for u in s["used"]], [roster])
        self.assertIn("김가온", s["body"])
        with self.assertRaises(docsource.SourceError):
            docsource.folder_source(self.db, "/w", "2026학년도/과학과", files=[])

    def test_folder_with_only_old_files(self):
        with self.assertRaises(docsource.SourceError) as c:
            docsource.folder_source(self.db, "/w", "2022학년도", this_year=2026)
        self.assertIn("올해", str(c.exception))


class SourceApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.root = Path(self.env.tmp.name) / "업무"
        d = self.root / "2026학년도" / "과학과"
        d.mkdir(parents=True)
        (d / "과학실 운영 계획.txt").write_text("2026학년도 과학실 운영 계획\n1. 목적\n", encoding="utf-8")
        self.env.config.values["folderdoc_folder"] = str(self.root)
        folderdoc.index_folder(self.env.db, self.root)

    def test_file_and_folder(self):
        st, r = self.req("POST", "/api/docmake/source", {"path": "2026학년도/과학과/과학실 운영 계획.txt"})
        self.assertEqual(st, 200)
        self.assertIn("1. 목적", r["body"])
        st, r = self.req("POST", "/api/docmake/source", {"dir": "2026학년도/과학과"})
        self.assertEqual(st, 200)
        self.assertEqual(r["files"], ["과학실 운영 계획.txt"])
        st, r = self.req("POST", "/api/docmake/folder", {"dir": "2026학년도/과학과"})
        self.assertEqual((st, [f["preset"] for f in r["files"]], r["student"], r["old"]), (200, [True], 0, 0))
        st, r = self.req("POST", "/api/docmake/source", {"dir": "2026학년도/과학과", "files": [r["files"][0]["path"]]})
        self.assertEqual((st, r["used"][0]["name"]), (200, "과학실 운영 계획.txt"))
        self.assertEqual(self.req("POST", "/api/docmake/source", {"path": "없음.txt"})[0], 400)


if __name__ == "__main__":
    unittest.main()
