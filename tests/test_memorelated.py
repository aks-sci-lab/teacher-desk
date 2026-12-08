"""🔗 쪽지 창 '관련 자료' (선생님 2026-12-07 "관련 문서나 파일이 나오게").

쪽지 낱말이 파일 이름에 든 업무 폴더 파일만 고르는지, 올해 먼저·학생 개인 자료·오래된 문서·이 쪽지 첨부는 빼는지,
맞는 파일이 없으면 빈 목록(화면은 줄을 안 보임)인지 봅니다. 이름은 가짜(김가온·이하늘).
"""

import unittest
from pathlib import Path

from desk import folderdoc, memorelated
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

NOW = 1796515200.0          # 2026-12-06 (2026학년도)
DAY = 86400


def index(db, rows):
    folderdoc.ensure_schema(db)
    for path, mtime, text, summary in rows:
        db.execute("INSERT OR REPLACE INTO folder_files(path, folder, mtime, text, summary, indexed_at) VALUES(?, ?, ?, ?, ?, '2026-12-04')",
                   (path, folderdoc.index_key("/w"), mtime, text, summary))


MEMO_TITLE = "2027 편제표 행성우주과학 개설 여부"
MEMO_BODY = ("안녕하세요 선생님. 2027학년도 교육과정 편제표에 행성우주과학 과목을 넣을지 과학과 의견 부탁드립니다.\n"
             "(첨부 파일: 2027 편제표(안).hwpx)\n(보낸 사람: 김가온)")


class RelatedTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        index(self.db, [
            ("2026학년도/교육과정/2027 교육과정 편제표 초안.xlsx", NOW - 20 * DAY, "2026학년도 2027 입학생 편제표 행성우주과학 물리학", ""),
            ("2026학년도/과학과/행성우주과학 개설 협의록.hwpx", NOW - 40 * DAY, "2026학년도 과학과 협의 행성우주과학 편제표 반영", ""),
            ("2026학년도/교육과정/2027 편제표(안).hwpx", NOW - DAY, "편제표 안", ""),          # 이 쪽지의 첨부 → 뺌
            ("2023학년도/교육과정/옛 편제표.xlsx", NOW - 1100 * DAY, "2023학년도 편제표 행성우주과학", ""),   # 오래된 문서
            ("2026학년도/과학과/행성우주과학 수강 학생 명렬.xlsx", NOW - 5 * DAY,
             "학번 이름\n" + "\n".join(f"{20100 + i} 학생{i}" for i in range(1, 12)), ""),          # 학생 개인 자료
            ("2026학년도/교무/회의록 모음.hwpx", NOW - 3 * DAY, "회의 안내 행성우주과학 편제표 이야기가 잠깐 나옴", ""),  # 이름엔 낱말 없음
            ("2026학년도/행정/급식 안내.hwpx", NOW - 2 * DAY, "급식 안내", ""),
        ])

    def tearDown(self):
        self.env.close()

    def ask(self, title=MEMO_TITLE, body=MEMO_BODY, **kw):
        return memorelated.related(self.db, "/w", title, body, this_year=2026, **kw)

    def test_picks_files_named_with_memo_words(self):
        r = self.ask(attach_names=["2027 편제표(안).hwpx"], sender="김가온")
        names = [f["name"] for f in r["files"]]
        self.assertIn("2027 교육과정 편제표 초안.xlsx", names)
        self.assertIn("행성우주과학 개설 협의록.hwpx", names)
        self.assertLessEqual(len(names), memorelated.LIMIT)
        self.assertNotIn("2027 편제표(안).hwpx", names)            # 쪽지 첨부는 이미 보임
        self.assertNotIn("옛 편제표.xlsx", names)                   # 2년 넘은 오래된 문서
        self.assertNotIn("행성우주과학 수강 학생 명렬.xlsx", names)  # 학생 개인 자료
        self.assertNotIn("회의록 모음.hwpx", names)                 # 본문에만 우연히 겹침
        f = r["files"][0]
        self.assertIn("이름에", f["why"])
        self.assertIn("2026학년도", f["why"])   # 12-08 쪽지가 2027 을 찾으면 2026 을 '올해 자료'라 하지 않음
        self.assertTrue(f["dir"].startswith("2026학년도/"))

    def test_this_year_only_like_assistant(self):
        index(self.db, [("2025학년도/교육과정/2026 편제표 행성우주과학 최종.xlsx", NOW - 300 * DAY, "2025학년도 편제표 행성우주과학", "")])
        last = "2026 편제표 행성우주과학 최종.xlsx"
        self.assertNotIn(last, [f["name"] for f in self.ask()["files"]])          # 올해 학년도만
        r = self.ask(body=MEMO_BODY.replace("의견 부탁드립니다", "작년 편제표도 같이 보고 의견 부탁드립니다"))
        self.assertIn(last, [f["name"] for f in memorelated.related(
            self.db, "/w", MEMO_TITLE, "작년 편제표 행성우주과학 참고", this_year=2026, limit=5)["files"]])
        self.assertIsInstance(r["files"], list)

    def test_nothing_fits_gives_empty(self):
        r = self.ask(title="내일 회의 안내", body="선생님 내일 3시 회의 참석 부탁드립니다.\n(보낸 사람: 이하늘)")
        self.assertEqual(r, {"files": []})

    def test_terms_skip_generic_and_sender(self):
        terms, title_n, years = memorelated.memo_terms(MEMO_TITLE, MEMO_BODY, skip=("김가온",))
        self.assertIn("편제표", terms)
        self.assertIn("행성우주과학", terms)
        self.assertNotIn("선생님", terms)
        self.assertNotIn("김가온", terms)
        self.assertNotIn("2027", terms)
        self.assertIn(2027, years)
        self.assertIn("편제표", title_n)

    def test_no_folder_or_other_index(self):
        self.assertEqual(memorelated.related(self.db, "", MEMO_TITLE, MEMO_BODY), {"files": []})
        self.assertEqual(memorelated.related(self.db, "/다른", MEMO_TITLE, MEMO_BODY, this_year=2026), {"files": []})


class RelatedApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.root = Path(self.env.tmp.name) / "업무"
        d = self.root / "2026학년도" / "교육과정"
        d.mkdir(parents=True)
        (d / "2027 편제표 초안.txt").write_text("2026학년도 2027 편제표 행성우주과학 물리학\n", encoding="utf-8")
        self.env.config.values["folderdoc_folder"] = str(self.root)
        folderdoc.index_folder(self.env.db, self.root)
        self.cool = self.env.db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool', ?, ?, '2026-12-07 09:00', 'x')",
            (MEMO_TITLE, MEMO_BODY))
        self.mail = self.env.db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at) VALUES('manual', ?, ?, '2026-12-07 09:00', 'x')",
            (MEMO_TITLE, MEMO_BODY))

    def test_related_api(self):
        st, r = self.req("POST", "/api/messenger/related", {"item_id": self.cool})
        self.assertEqual(st, 200)
        self.assertEqual([f["path"] for f in r["files"]], ["2026학년도/교육과정/2027 편제표 초안.txt"])

    def test_only_cool_memos(self):
        self.assertEqual(self.req("POST", "/api/messenger/related", {"item_id": self.mail})[0], 400)
        self.assertEqual(self.req("POST", "/api/messenger/related", {"item_id": 99999})[0], 404)
        self.assertEqual(self.req("POST", "/api/messenger/related", {"item_id": "1"})[0], 400)


class SizedComposerCssTests(unittest.TestCase):
    """선생님 2026-12-08 "키워도 입력 창이 내려가진 않아": 쪽지 창 높이를 정하면 쓰기·답장 칸이 남는 높이를 채움."""

    def test_sized_popup_grows_composer(self):
        css = (Path(__file__).resolve().parent.parent / "web" / "css" / "messenger.css").read_text(encoding="utf-8")
        self.assertRegex(css, r"#mpop\.sized \.mc, #mpop\.sized \.mc\.tall \{[^}]*flex: 1 1 auto")
        self.assertRegex(css, r"#mpop\.sized \.mc \.mc-body, #mpop\.sized \.mc\.tall \.mc-body \{[^}]*flex: 1 1 auto")


if __name__ == "__main__":
    unittest.main()
