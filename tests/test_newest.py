"""비슷한 파일 가운데 최신 먼저 (desk/newest.py, 선생님 2026-12-22)."""
import unittest
from unittest.mock import patch

from desk import filegroup, folderdoc, memorelated, newest, uploadsuggest
from tests.test_reply_pick import DAY, NOW, Env, index


def order(paths, **kw):
    return newest.order(paths, lambda p: p, lambda p: None, lambda p: 0, **kw)


class OrderTests(unittest.TestCase):
    def test_only_same_document_moves(self):
        a25, a26 = "2025학년도 1학기 협의회 회의록.hwp", "2026학년도 2학기 협의회 회의록(수정).hwp"
        other = "2027학년도 급식 안내문.hwp"   # 관련 없는 최신은 제자리
        self.assertEqual(order([a25, other, a26]), [a26, other, a25])
        self.assertEqual(order([a25, other, a26], keep_year=True), [a25, other, a26])   # 해를 정해 찾을 때
        self.assertEqual(order([a25, other, a26], fixed=lambda p: p == a25), [a25, other, a26])   # 전에 고른 파일

    def test_term_in_words_keeps_terms_apart(self):
        a, b = "2025학년도 2학기 협의회 회의록.hwp", "2026학년도 1학기 협의회 회의록.hwp"
        self.assertEqual(order([a, b]), [b, a])
        self.assertEqual(order([a, b], text="2학기 협의회 회의록"), [a, b])

    def test_key_date_before_final_mark(self):
        k = lambda n, d: newest.key(n, 2026, d * DAY)   # noqa: E731
        self.assertGreater(k("계획서(수정).hwp", 20), k("계획서(최종수정).hwp", 10))
        self.assertGreater(k("계획서(최종).hwp", 20), k("계획서(수정).hwp", 20.4))   # 같은 날이면 '최종'
        self.assertGreater(k("2026학년도 2학기 계획서.hwp", 1), k("2026학년도 1학기 계획서.hwp", 99))
        self.assertGreater(k("계획서.hwp", 1), k("2025학년도 계획서.hwp", 99))   # 이름의 학년도가 먼저

    def test_short_names_not_grouped(self):
        self.assertIsNone(newest.family("2026학년도 1학기.hwp"))
        self.assertNotEqual(newest.family("1학년 평가계획서.hwp"), newest.family("2학년 평가계획서.hwp"))

    def test_collapse_keeps_file_with_content(self):
        files = [{"path": "가 시수표(최종).xlsx", "name": "가 시수표(최종).xlsx", "mtime": 9 * DAY, "empty": True},
                 {"path": "가 시수표.xlsx", "name": "가 시수표.xlsx", "mtime": DAY}]
        self.assertEqual(filegroup.collapse(None, files)[0]["name"], "가 시수표.xlsx")


class PlacesTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        self.db = self.env.db
        index(self.db, [("2025학년도/과학과/2025학년도 과학과 협의회 회의록.hwp", NOW - 400 * DAY, "a"),
                        ("2026학년도/과학과/2026학년도 과학과 협의회 회의록.hwp", NOW - 30 * DAY, "b"),
                        ("2026학년도/교무/2026학년도 급식 안내.hwp", NOW - DAY, "c")])

    def names(self, files):
        return [f["name"] if "name" in f else f["path"].rsplit("/", 1)[1] for f in files]

    def test_doc_reference_search(self):
        got = folderdoc.search(self.db, "과학과 협의회 회의록", this_year=2026)
        self.assertEqual(self.names(got)[0], "2026학년도 과학과 협의회 회의록.hwp")
        self.assertEqual([f["score"] for f in got], sorted((f["score"] for f in got), reverse=True))

    def test_upload_empty_file_goes_last(self):
        q = {"kind": "msg", "q": "회의록", "now": NOW, "this_year": 2026}
        self.assertEqual(self.names(uploadsuggest.suggest(self.db, "/w", **q)["files"])[0], "2026학년도 과학과 협의회 회의록.hwp")
        self.db.execute("UPDATE folder_files SET error = '열지 못함 (Invalid argument)' WHERE hash = 'b'")
        files = uploadsuggest.suggest(self.db, "/w", **q)["files"]
        self.assertEqual(self.names(files), ["2025학년도 과학과 협의회 회의록.hwp", "2026학년도 과학과 협의회 회의록.hwp"])
        self.assertEqual((files[1]["empty"], files[1]["why"]), (True, ["내용이 이 PC 에 없음"]))

    def test_last_year_place_keeps_last_year(self):
        index(self.db, [("2026학년도/교무/2026학년도 교사 시수표.xlsx", NOW - DAY, "x"), ("2025학년도/교무/2025학년도 교사 시수표.xlsx", NOW - 400 * DAY, "y")])
        got = uploadsuggest.suggest(self.db, "/w", kind="cur-hours", now=NOW, this_year=2026)["files"]
        self.assertEqual(self.names(got)[0], "2025학년도 교사 시수표.xlsx")   # 작년 것을 찾는 자리는 그대로

    def test_memo_that_names_a_year(self):
        with patch.object(newest, "order", wraps=newest.order) as o:
            memorelated.related(self.db, "/w", "2025학년도 과학과 협의회 회의록", "2025학년도 회의록 파일이 필요해요", this_year=2026)
        self.assertTrue(o.call_args.kwargs["keep_year"])


if __name__ == "__main__":
    unittest.main()
