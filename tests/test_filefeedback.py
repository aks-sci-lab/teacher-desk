"""추천 파일 배우기 (선생님 2026-12-08 "관련자료가 표시되면 관련도를 평가하게 해서 학습시키는건 가능해?").

열어 봄·붙임 = 맞음, ✕ = 관련 없음을 이 PC 에만 적고, 비슷한 쪽지·같은 올리는 곳의 다음 추천 순서에 반영하는지 봅니다.
이름은 가짜(김가온·이하늘).
"""

import unittest

from desk import filefeedback, folderdoc, memorelated, uploadsuggest
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env
from tests.test_memorelated import index

NOW = 1796515200.0
DAY = 86400
T1, B1 = "2027 편제표 행성우주과학 개설", "2027학년도 편제표에 행성우주과학 넣을지 의견 부탁드립니다.\n(보낸 사람: 김가온)"
T2, B2 = "2027 편제표 행성우주과학 수정", "편제표 행성우주과학 학기 바꿔 주세요.\n(보낸 사람: 김가온)"
T3, B3 = "2027 편제표 행성우주과학 최종", "편제표 행성우주과학 최종본 확인 부탁.\n(보낸 사람: 김가온)"
FILES = [
    ("2026학년도/교육과정/2027 편제표 초안.xlsx", NOW - 20 * DAY, "2026학년도 2027 편제표 행성우주과학", ""),
    ("2026학년도/과학과/행성우주과학 개설 협의록.hwpx", NOW - 40 * DAY, "2026학년도 행성우주과학 편제표 협의", ""),
    ("2026학년도/과학과/교과협의회 회의록 11월.hwpx", NOW - 30 * DAY, "2026학년도 과학과 협의회", ""),   # 이름에 쪽지 낱말 없음
]


class FeedbackTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        index(self.db, FILES)

    def tearDown(self):
        self.env.close()

    def rel(self, title, body, item_id):
        r = memorelated.related(self.db, "/w", title, body, sender="김가온", item_id=item_id, this_year=2026)
        return {f["path"]: f for f in r["files"]}

    def mark(self, title, body, item_id, path, good, how):
        terms, _, _ = memorelated.memo_terms(title, body, skip=("김가온",))
        return filefeedback.record(self.db, path, good, "memo", terms, sender="김가온", item_id=item_id, how=how)

    def test_record_only_indexed_once_and_flip(self):
        self.assertFalse(filefeedback.record(self.db, "없는/파일.hwpx", True, "memo", ["편제표"], item_id=1))
        p = FILES[0][0]
        self.assertTrue(self.mark(T1, B1, 1, p, True, "open"))
        self.assertTrue(self.mark(T1, B1, 1, p, True, "attach"))
        self.assertEqual(self.db.one("SELECT COUNT(*) n FROM file_feedback")["n"], 1)
        self.mark(T1, B1, 1, p, False, "dismiss")   # 마음을 바꾸면 반대 기록은 지움
        rows = self.db.query("SELECT good FROM file_feedback")
        self.assertEqual([r["good"] for r in rows], [0])

    def test_dismiss_hides_here_and_lowers_similar_after_several(self):
        x = FILES[1][0]
        self.assertIn(x, self.rel(T1, B1, 1))
        self.mark(T1, B1, 1, x, False, "dismiss")
        self.assertNotIn(x, self.rel(T1, B1, 1))          # 그 쪽지에서는 바로 빠짐
        self.assertIn(x, self.rel(T3, B3, 3))             # 한 번으로는 비슷한 쪽지에서 아주 빼지 않음
        self.mark(T2, B2, 2, x, False, "dismiss")
        self.mark(T1, B1, 1, x, False, "dismiss")
        self.mark(T3, B3, 30, x, False, "dismiss")
        self.assertNotIn(x, self.rel(T3, B3, 3))          # 여러 번 쌓이면 빠짐

    def test_opened_file_learned_for_similar_memo(self):
        y = FILES[2][0]
        self.assertNotIn(y, self.rel(T1, B1, 1))          # 이름이 안 맞아 처음엔 없음
        self.mark(T1, B1, 1, y, True, "open")
        self.mark(T2, B2, 2, y, True, "attach")
        got = self.rel(T3, B3, 3)
        self.assertIn(y, got)
        self.assertIn("전에 비슷한 쪽지에서 씀", got[y]["why"])

    def test_unrelated_memo_not_affected(self):
        y = FILES[2][0]
        self.mark(T1, B1, 1, y, True, "open")
        self.mark(T2, B2, 2, y, True, "open")
        r = memorelated.related(self.db, "/w", "급식 메뉴 안내", "내일 급식 바뀝니다.\n(보낸 사람: 이하늘)",
                                sender="이하늘", item_id=9, this_year=2026)
        self.assertEqual(r["files"], [])

    def test_upload_pick_moves_file_up(self):
        # 12-08 '최종'·'초안'은 같은 문서의 판으로 묶이므로(desk/filegroup.py) 서로 다른 문서 둘로 봄
        index(self.db, [("2026학년도/교무/2학기 교사별 시간표.xlsx", NOW - 90 * DAY, "", ""),
                        ("2026학년도/교무/2학기 학급 시간표.xlsx", NOW - 10 * DAY, "", "")])
        first = uploadsuggest.suggest(self.db, "/w", kind="timetable", accept=".xlsx", now=NOW, this_year=2026)["files"]
        self.assertEqual(first[0]["name"], "2학기 학급 시간표.xlsx")
        pick = "2026학년도/교무/2학기 교사별 시간표.xlsx"
        filefeedback.record(self.db, pick, True, "upload", uploadsuggest.feedback_terms("timetable"), how="pick")
        after = uploadsuggest.suggest(self.db, "/w", kind="timetable", accept=".xlsx", now=NOW, this_year=2026)["files"]
        self.assertEqual(after[0]["path"], pick)
        self.assertIn("전에 고른 파일", after[0]["why"])


class FeedbackApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        from pathlib import Path
        root = Path(self.env.tmp.name) / "업무"
        d = root / "2026학년도" / "교육과정"
        d.mkdir(parents=True)
        (d / "2027 편제표 초안.txt").write_text("2026학년도 2027 편제표 행성우주과학\n", encoding="utf-8")
        self.env.config.values["folderdoc_folder"] = str(root)
        folderdoc.index_folder(self.env.db, root)
        self.item = self.env.db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool', ?, ?, '2026-12-07 09:00', 'x')", (T1, B1))
        self.path = "2026학년도/교육과정/2027 편제표 초안.txt"

    def test_dismiss_then_gone(self):
        st, r = self.req("POST", "/api/messenger/related", {"item_id": self.item})
        self.assertEqual([f["path"] for f in r["files"]], [self.path])
        st, r = self.req("POST", "/api/messenger/related-feedback", {"item_id": self.item, "path": self.path, "how": "dismiss"})
        self.assertEqual((st, r["ok"]), (200, True))
        row = self.env.db.one("SELECT sender, terms, good FROM file_feedback")
        self.assertEqual((row["sender"], row["good"]), ("김가온", 0))
        self.assertIn("편제표", row["terms"])
        self.assertNotIn("의견", row["terms"].split())        # 흔한 말은 안 적음
        st, r = self.req("POST", "/api/messenger/related", {"item_id": self.item})
        self.assertEqual(r["files"], [])

    def test_bad_how(self):
        st, _ = self.req("POST", "/api/messenger/related-feedback", {"item_id": self.item, "path": self.path, "how": "별점"})
        self.assertEqual(st, 400)

    def test_upload_file_records_pick(self):
        from urllib.parse import quote
        import http.client
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", f"/api/uploadpick/file?path={quote(self.path)}&kind=cur-plan",
                  headers={"Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token})
        self.assertEqual(c.getresponse().status, 200)
        c.close()
        row = self.env.db.one("SELECT source, good, how FROM file_feedback")
        self.assertEqual((row["source"], row["good"], row["how"]), ("upload", 1, "pick"))


if __name__ == "__main__":
    unittest.main()
