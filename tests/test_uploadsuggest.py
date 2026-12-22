"""📎 파일 올리는 곳에 업무 폴더 파일 추천 (선생님 2026-12-07 "업로드할 파일이 있으면 자동으로 파일 추천").

어디서 올리는지에 맞는 이름·올해 학년도·받는 확장자로 고르는지, 찾기·내려받기 API 가 업무 폴더 안 파일만 주는지 봅니다.
"""

import http.client
import time
import unittest
from pathlib import Path
from urllib.parse import quote

from desk import fileopened, folderdoc, uploadsuggest
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

NOW = 1796515200.0          # 2026-12-06 (2026학년도)
DAY = 86400


def index(db, rows):
    folderdoc.ensure_schema(db)
    for path, mtime in rows:
        db.execute("INSERT OR REPLACE INTO folder_files(path, folder, mtime, summary, indexed_at) VALUES(?, ?, ?, '', '2026-12-04')",
                   (path, folderdoc.index_key("/w"), mtime))


class SuggestTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        index(self.db, [
            ("2026학년도/교무/2026 2학기 시간표.xlsx", NOW - 30 * DAY),
            ("2025학년도/교무/2025 시간표.xlsx", NOW - 400 * DAY),
            ("2023학년도/교무/옛 시간표.xlsx", NOW - 1100 * DAY),
            ("2026학년도/교무/학사일정 2학기.pdf", NOW - 20 * DAY),
            ("2026학년도/교무/학사일정 2학기.xlsx", NOW - 20 * DAY),
            ("2026학년도/교육과정/교사 시수표.xlsx", NOW - 10 * DAY),
            ("2025학년도/교육과정/교사 시수표.xlsx", NOW - 300 * DAY),
            ("2026학년도/평가/1학기 수행평가 계획.hwpx", NOW - 200 * DAY),
            ("2026학년도/평가/~$임시.hwpx", NOW),
            ("2026학년도/담임·학급/상담 기록.xlsx", NOW - 2 * DAY),
        ])

    def tearDown(self):
        self.env.close()

    def ask(self, **kw):
        return uploadsuggest.suggest(self.db, "/w", now=NOW, this_year=2026, **kw)

    def test_name_word_and_this_year_first(self):
        r = self.ask(kind="timetable", accept=".xlsx,.xlsm")
        names = [f["name"] for f in r["files"]]
        self.assertTrue(r["indexed"])
        self.assertTrue(r["matched"])
        self.assertEqual(names[0], "2026 2학기 시간표.xlsx")
        self.assertIn("2025 시간표.xlsx", names)          # 작년 것은 뒤에
        self.assertNotIn("옛 시간표.xlsx", names)          # 오래된 문서는 추천 안 함
        self.assertNotIn("상담 기록.xlsx", names)          # 낱말이 맞는 파일이 있으면 그것만
        self.assertIn("이름에 '시간표'", r["files"][0]["why"])
        self.assertIn("올해 자료", r["files"][0]["why"])

    def test_accept_filters_extension(self):
        r = self.ask(kind="schoolcal", accept=".xlsx,.csv")
        self.assertEqual([f["name"] for f in r["files"]], ["학사일정 2학기.xlsx"])

    def test_last_year_kind_prefers_last_year(self):
        r = self.ask(kind="cur-hours", accept=".xlsx")
        self.assertEqual(r["files"][0]["path"], "2025학년도/교육과정/교사 시수표.xlsx")
        self.assertIn("2025학년도 자료", r["files"][0]["why"])

    def test_curriculum_plan_by_entry_year(self):
        """12-22 편제표: 그 입학생 편제표가 먼저, 종류를 적어 주고, 폴더만 '교육과정'인 다른 엑셀은 안 올림."""
        index(self.db, [
            ("2026학년도/교육과정/2026학년도 입학생 편제표.xlsx", NOW - 40 * DAY),
            ("2026학년도/교육과정/2027학년도 신입생 편제표.xlsx", NOW - 5 * DAY),
            ("2026학년도/교육과정/2026학년도 전학년 편제표.xlsx", NOW - 3 * DAY),
            ("2023학년도/교육과정/2023학년도 입학생 편제표.xlsx", NOW - 1100 * DAY),
        ])
        r = self.ask(kind="cur-plan", accept=".xlsx,.xlsb", year=2026)
        self.assertEqual([f["label"] for f in r["files"]], ["2026학년도 입학생", "2026학년도 전학년", "2027학년도 입학생"])
        self.assertEqual(r["files"][0]["why"][0], "입학생이 맞음")
        r = self.ask(kind="cur-plan", accept=".xlsx,.xlsb", year=2027)
        self.assertEqual(r["files"][0]["label"], "2027학년도 입학생")

    def test_curriculum_shows_only_fitting_files(self):
        """12-22 교육과정 자리: 맞는 파일이 없으면 엉뚱한 최근 파일 대신 빈 목록. 찾기는 그대로."""
        r = self.ask(kind="cur-roster", accept=".xlsx")
        self.assertEqual((r["matched"], r["files"]), (False, []))
        self.assertTrue(self.ask(kind="cur-roster", accept=".xlsx", q="상담")["files"])
        index(self.db, [("2026학년도/교육과정/1차 수강신청 결과.xlsx", NOW - DAY), ("2026학년도/교육과정/1학년 명렬.xlsx", NOW - DAY)])
        self.assertEqual([f["name"] for f in self.ask(kind="cur-result", accept=".xlsx")["files"]], ["1차 수강신청 결과.xlsx"])
        self.assertEqual([f["name"] for f in self.ask(kind="cur-roster", accept=".xlsx")["files"]], ["1학년 명렬.xlsx"])

    def test_no_words_uses_recent_opened(self):
        fileopened.record(self.db, "2026학년도/평가/1학기 수행평가 계획.hwpx", "app", now=NOW - DAY)
        r = self.ask(kind="msg")
        self.assertEqual(r["files"][0]["name"], "1학기 수행평가 계획.hwpx")
        self.assertIn("최근 연 파일", r["files"][0]["why"])
        self.assertFalse(r["matched"])
        self.assertFalse(any(f["name"].startswith("~$") for f in r["files"]))

    def test_search_all_years(self):
        r = self.ask(kind="timetable", accept=".xlsx", q="옛 시간표")
        self.assertEqual([f["name"] for f in r["files"]], ["옛 시간표.xlsx"])

    def test_no_folder_or_index(self):
        self.assertEqual(uploadsuggest.suggest(self.db, "", kind="timetable"), {"indexed": False, "files": []})
        self.assertFalse(uploadsuggest.suggest(self.db, "/다른", kind="timetable", now=NOW)["indexed"])


class UploadPickApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.root = Path(self.env.tmp.name) / "업무"
        (self.root / "2026학년도" / "교무").mkdir(parents=True)
        (self.root / "2026학년도" / "교무" / "시간표.txt").write_text("월,화\n국어,수학\n", encoding="utf-8")
        self.env.config.values["folderdoc_folder"] = str(self.root)
        folderdoc.index_folder(self.env.db, self.root)

    def raw(self, path):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", path, headers={"Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token})
        res = c.getresponse()
        out = (res.status, res.getheader("Content-Type"), res.getheader("Content-Disposition"), res.read())
        c.close()
        return out

    def test_suggest_and_file(self):
        st, r = self.req("GET", "/api/uploadpick/suggest?kind=timetable&accept=.txt")
        self.assertEqual(st, 200)
        self.assertEqual(r["files"][0]["path"], "2026학년도/교무/시간표.txt")
        st, ctype, disp, data = self.raw("/api/uploadpick/file?path=" + quote("2026학년도/교무/시간표.txt"))
        self.assertEqual(st, 200)
        self.assertEqual(ctype, "application/octet-stream")
        self.assertIn("attachment", disp)
        self.assertIn("국어".encode(), data)
        self.assertTrue(self.env.db.one("SELECT 1 FROM file_opened WHERE path = ?", ("2026학년도/교무/시간표.txt",)))

    def test_unreadable_file_says_why(self):
        """12-22 이름만 남은 동기화 파일: 'OSError' 가 아니라 까닭과 할 일을, '연 파일' 기록은 안 남김."""
        import json
        from unittest.mock import patch
        path = "/api/uploadpick/file?kind=eval-plan&path=" + quote("2026학년도/교무/시간표.txt")
        for err, words in ((OSError(22, "Invalid argument"), "내용이 이 PC 에 없어요"), (PermissionError(13, "x"), "다른 프로그램이 쓰고 있거나"),
                           (OSError(5, "x"), "파일을 읽지 못했어요")):
            with patch.object(Path, "read_bytes", side_effect=err):
                st, _t, _d, data = self.raw(path)
            msg = json.loads(data)["error"]
            self.assertEqual(st, 409)
            self.assertIn(words, msg)
            self.assertNotIn("Error", msg)
        self.assertFalse(self.env.db.one("SELECT 1 FROM sqlite_master WHERE name = 'file_opened'"))   # 표는 처음 적을 때 생김

    def test_other_file_error_has_no_english_name(self):
        import json
        from unittest.mock import patch
        with patch("desk.uploadsuggest.suggest", side_effect=OSError(28, "No space left")):
            st, _t, _d, data = self.raw("/api/uploadpick/suggest?kind=timetable")
        self.assertEqual(st, 500)
        self.assertNotIn("OSError", json.loads(data)["error"])

    def test_file_only_inside_index(self):
        self.assertEqual(self.raw("/api/uploadpick/file?path=" + quote("../밖.txt"))[0], 400)
        self.assertEqual(self.raw("/api/uploadpick/file?path=" + quote("없음.xlsx"))[0], 400)

    def test_needs_token(self):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", "/api/uploadpick/file?path=" + quote("2026학년도/교무/시간표.txt"), headers={"Host": f"127.0.0.1:{self.port}"})
        self.assertIn(c.getresponse().status, (401, 403))
        c.close()


if __name__ == "__main__":
    unittest.main()


class UploadPickScreenTests(unittest.TestCase):
    """12-08 학교 PC: 추천 파일 이름을 눌러도 PDF·엑셀 원본이 안 보이고 읽은 글자만 나옴 → 문서 창에 주는 ext 에 점이 빠졌던 것."""

    def test_preview_passes_ext_with_dot(self):
        js = (Path(__file__).resolve().parent.parent / "web" / "js" / "uploadpick.js").read_text(encoding="utf-8")
        self.assertIn("(f.name.match(/\\.[^.]+$/) || [''])[0].toLowerCase()", js)   # '.pdf' (fileview.js 가 '.pdf' 로 견줌)
        self.assertNotIn("[0].slice(1)", js)
        fv = (Path(__file__).resolve().parent.parent / "web" / "js" / "views" / "fileview.js").read_text(encoding="utf-8")
        self.assertIn("ext === '.pdf'", fv)
        self.assertIn("classList.add('dw-front')", js)      # 쪽지 창·팝업 뒤에 가려지지 않게
        self.assertIn("classList.remove('dw-front')", js)
