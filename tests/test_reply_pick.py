"""📎 쪽지 답장 [어떤 파일을 붙일까요?] (선생님 2026-12-08 "쿨메신저 답장 관련 파일 보내는게 많이 미흡").

- 같은 파일(지문 같음)은 한 줄, 쿨메신저 받은 폴더보다 정리된 폴더 쪽을 보여 줌
- 같은 문서의 여러 판(0202·0204(배부)·3차 수정·최종)은 최신 하나 + 다른 판(others)
- 쪽지에 2027 이 적혀 있으면 2027 이 아닌 '올해(2026)' 파일에 해 점수를 주지 않고, 한 해 차이가 그다음
- 답장 칸 API 에 쪽지 번호(item)를 주면 그 쪽지 관련 자료가 맨 위(memo), 아래 목록에서는 빠짐
- 화면: 정렬 칩(관련도 순·최신 순·이름순), '아직 없어요' 같은 안내 줄은 없음 (선생님 "멘트도 필요 없어")
이름은 가짜(김가온).
"""

import unittest
from pathlib import Path

from desk import filegroup, folderdoc, memorelated, uploadsuggest
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

NOW = 1796515200.0          # 2026-12-06 (2026학년도)
DAY = 86400
ROOT = Path(__file__).resolve().parent.parent


def index(db, rows, folder="/w"):
    folderdoc.ensure_schema(db)
    for path, mtime, hsh in rows:
        db.execute("INSERT OR REPLACE INTO folder_files(path, folder, mtime, hash, text, summary, indexed_at) "
                   "VALUES(?, ?, ?, ?, '', '', '2026-12-04')", (path, folderdoc.index_key(folder), mtime, hsh))


ROWS = [
    ("쿨메신저 받은파일/2026학년도 교과 및 창체 시수표-0204(배부).xlsx", NOW - 300 * DAY, "h1"),
    ("2026학년도/과학과·협의회/2026학년도 교과 및 창체 시수표-0204(배부).xlsx", NOW - 300 * DAY, "h1"),   # 같은 파일
    ("2026학년도/과학과·협의회/2026학년도 교과 및 창체 시수표-0202.xlsx", NOW - 302 * DAY, "h2"),           # 예전 판
    ("2026학년도/과학과·협의회/2026학년도 교과별 시수표(3차 수정).xlsx", NOW - 304 * DAY, "h3"),
    ("2026학년도/과학과·협의회/2026학년도 교과별 시수표(최종).xlsx", NOW - 306 * DAY, "h4"),                # 이름은 최종이어도 3차 수정이 더 최신
    ("2025학년도/과학과·협의회/2025학년도 교과 및 창체 시수표-0206.xlsx", NOW - 520 * DAY, "h5"),
    ("2026학년도/교무/급식 안내.hwpx", NOW - 2 * DAY, "h6"),
]
MEMO_TITLE = "선생님 ^^ 순회 지원 교사 신청 등 업무에 필요해서요~"
MEMO_BODY = "2027학년도 교과 및 창체 시수 배정표 최종 파일 하나 보내주시면 정말 감사하겠습니다 ^^\n(보낸 사람: 김가온)"


class FileGroupTests(unittest.TestCase):
    def test_version_key(self):
        k = filegroup.version_key
        self.assertEqual(k("a/2026학년도 교과 및 창체 시수표-0202.xlsx"), k("b/2026학년도 교과 및 창체 시수표-0204(배부).xlsx"))
        self.assertEqual(k("2026학년도 교과별 시수표(최종).xlsx"), k("2026학년도 교과별 시수표(3차 수정).xlsx"))
        self.assertEqual(k("♥2025학년도 2학기 시수표.xlsx"), k("♥2025학년도 2학기 시수표 4.16..xlsx"))
        self.assertNotEqual(k("2026학년도 교과별 시수표.xlsx"), k("2025학년도 교과별 시수표.xlsx"))   # 해가 다르면 다른 문서
        self.assertNotEqual(k("2026학년도 1학기 시수표.xlsx"), k("2026학년도 2학기 시수표.xlsx"))
        self.assertNotEqual(k("시수표.xlsx"), k("시수표.hwpx"))

    def test_same_name_other_year_folder_not_merged(self):
        files = [{"path": "2026학년도/교사 시수표.xlsx", "name": "교사 시수표.xlsx", "year": 2026},
                 {"path": "2025학년도/교사 시수표.xlsx", "name": "교사 시수표.xlsx", "year": 2025}]
        self.assertEqual(len(filegroup.collapse(None, files)), 2)


class ReplyPickTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        index(self.db, ROWS)

    def tearDown(self):
        self.env.close()

    def test_search_dedups_and_folds_versions(self):
        r = uploadsuggest.suggest(self.db, "/w", kind="msg", q="시수표", now=NOW, this_year=2026)
        paths = [f["path"] for f in r["files"]]
        self.assertNotIn("쿨메신저 받은파일/2026학년도 교과 및 창체 시수표-0204(배부).xlsx", paths)   # 같은 파일은 정리된 쪽만
        self.assertIn("2026학년도/과학과·협의회/2026학년도 교과 및 창체 시수표-0204(배부).xlsx", paths)
        self.assertNotIn("2026학년도/과학과·협의회/2026학년도 교과 및 창체 시수표-0202.xlsx", paths)
        self.assertIn("2026학년도/과학과·협의회/2026학년도 교과별 시수표(3차 수정).xlsx", paths)   # 12-22 '최종'보다 최신이 먼저
        self.assertNotIn("2026학년도/과학과·협의회/2026학년도 교과별 시수표(최종).xlsx", paths)
        rep = next(f for f in r["files"] if f["name"].endswith("-0204(배부).xlsx"))
        self.assertEqual([o["name"] for o in rep["others"]], ["2026학년도 교과 및 창체 시수표-0202.xlsx"])
        self.assertEqual(len(paths), 3)   # 2026 두 문서 + 2025 하나

    def test_memo_year_and_top(self):
        rel = memorelated.related(self.db, "/w", MEMO_TITLE, MEMO_BODY, sender="김가온", this_year=2026)
        self.assertNotIn("missing", rel)      # 안내 줄 없음
        self.assertTrue(rel["files"])
        self.assertEqual(rel["files"][0]["name"], "2026학년도 교과 및 창체 시수표-0204(배부).xlsx")
        self.assertNotIn("올해 자료", rel["files"][0]["why"])   # 쪽지는 2027 을 찾음 → 2026 을 '올해 자료'라 맞춘 척 안 함
        self.assertIn("2026학년도", rel["files"][0]["why"])
        names = [f["name"] for f in rel["files"]]
        self.assertEqual(len(names), len(set(names)))
        r = uploadsuggest.suggest(self.db, "/w", kind="msg", now=NOW, this_year=2026, memo=rel)
        top = {f["path"] for f in r["memo"]["files"]} | {o["path"] for f in r["memo"]["files"] for o in f["others"]}
        self.assertTrue(top)
        self.assertFalse(top & {f["path"] for f in r["files"]})   # 맨 위에 있는 것은 아래 목록에서 뺌
        below = [f["name"] for f in r["files"]]
        self.assertNotIn("2026학년도 교과 및 창체 시수표-0204(배부).xlsx", below)   # 쿨메신저 받은 폴더 사본도
        self.assertNotIn("2026학년도 교과 및 창체 시수표-0202.xlsx", below)        # 같은 문서의 다른 판도


class ReplyPickApiTests(ApiBase):
    def test_item_param_adds_memo(self):
        index(self.env.db, ROWS, folder=str(Path(self.env.tmp.name) / "업무"))
        self.env.config.values["folderdoc_folder"] = str(Path(self.env.tmp.name) / "업무")
        self.env.db.execute("INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool', ?, ?, '2026-12-08 09:38', 'x')",
                            (MEMO_TITLE, MEMO_BODY))
        iid = self.env.db.one("SELECT id FROM items WHERE title = ?", (MEMO_TITLE,))["id"]
        st, r = self.req("GET", f"/api/uploadpick/suggest?kind=msg&accept=&q=&item={iid}")
        self.assertEqual(st, 200)
        self.assertIn("files", r["memo"])   # 맞는 파일 수는 날짜(올해 학년도)에 따라 달라 개수는 위 시험에서 봄
        st, r = self.req("GET", "/api/uploadpick/suggest?kind=msg&accept=&q=&item=999999")   # 없는 쪽지면 추천만
        self.assertEqual(st, 200)
        self.assertNotIn("memo", r)


class ReplyPickScreenTests(unittest.TestCase):
    def test_screen(self):
        js = (ROOT / "web" / "js" / "uploadpick.js").read_text(encoding="utf-8")
        self.assertIn("['rel', 'new', 'name']", js)
        sort = (ROOT / "web" / "js" / "recsort.js").read_text(encoding="utf-8")   # 12-22 줄 세우기는 추천 목록 공통
        for name in ("'관련도 순'", "'최신 순'", "'이름순'"):
            self.assertIn(name, sort)
        self.assertIn("item: input.dataset.suggestItem", js)
        self.assertIn("kind, accept, q, item, year })", js)
        self.assertIn("다른 판", js)
        self.assertNotIn("아직 없어요", js)
        mc = (ROOT / "web" / "js" / "views" / "msgcompose.js").read_text(encoding="utf-8")
        self.assertIn("suggestItem: String(reply.id)", mc)
        # 12-09 새 쪽지 칸에 'null' 글자: 답장이 아니면 빠른 답 칩(quick)이 null 인데 DOM append 는 null 을 글자로 넣음
        block = mc[mc.index("box.append("):]
        block = block[:block.index("paint();")]
        self.assertIn("quick, text, files", block)
        self.assertIn(".filter(Boolean)", block)


if __name__ == "__main__":
    unittest.main()
