"""한글·엑셀 편집기 '다른 폴더에 저장' (선생님 2026-12-22 "문서 작성에서 다른 폴더에 저장하는 기능도 추가") — 가짜 자료만.

고른 폴더에 고른 이름으로 새 파일을 만들고(원래 파일 그대로), 같은 이름이면 덮어쓰지 않고 되물음, 그 뒤 저장은 새 파일에 이어서.
"""

import base64

from desk import docwrite, examlock, folderdoc, xlsxedit
from tests.test_hwpedit_api import HwpEditBase, put

SRC = "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx"


class SaveAsTests(HwpEditBase):
    def setUp(self):
        super().setUp()
        (self.root / "2026학년도/행사").mkdir(parents=True)
        self.new = docwrite.hwpx_bytes("겨울 행사 회의록\n장소: 과학실", title="t")

    def hwp(self, name="회의록", dir="2026학년도/행사", data=None, **kw):
        return self.req("POST", "/api/hwpedit/saveas",
                        {"name": name, "ext": "hwpx", "dir": dir, "data": base64.b64encode(data or self.new).decode(), **kw})

    def test_suggest_with_here(self):
        st, r = self.req("POST", "/api/saveas/suggest", {"name": "2학기 협의회 회의록.hwpx", "path": SRC})
        self.assertEqual(st, 200, r)
        self.assertEqual(r["here"], "2026학년도/과학과·협의회")
        self.assertNotIn(r["here"], [s["dir"] for s in r["suggest"]])   # 지금 폴더는 따로 한 줄
        self.assertIn("2026학년도/행사", r["dirs"])
        st, r = self.req("POST", "/api/saveas/suggest", {"name": "새 문서.hwpx"})   # 아직 저장 안 한 새 문서
        self.assertEqual((st, r["here"]), (200, None))
        st, _ = self.req("POST", "/api/saveas/suggest", {"name": "a.hwpx", "path": "../밖.hwpx"})   # 밖은 읽지 않고 이름만으로
        self.assertEqual(st, 200)

    def test_hwp_new_file_then_follow(self):
        before = (self.root / SRC).read_bytes()
        st, r = self.hwp("겨울 행사 회의록.hwpx")   # 확장자를 같이 적어도 두 번 붙지 않음
        self.assertEqual((st, r["path"]), (200, "2026학년도/행사/겨울 행사 회의록.hwpx"), r)
        self.assertEqual((self.root / SRC).read_bytes(), before)
        again = docwrite.hwpx_bytes("고친 글", title="t")
        st, r2 = self.req("POST", "/api/hwpedit/save", {"name": "첫 줄이 다름.hwpx", "new": True, "doc": r["doc"], "data": base64.b64encode(again).decode()})
        self.assertEqual((st, r2["path"]), (200, r["path"]), r2)   # 이름을 바꾸지 않고 그 파일에 이어서
        self.assertEqual((self.root / r["path"]).read_bytes(), again)
        self.assertEqual(self.raw("/api/hwpedit/versions?doc=" + r["doc"])[0], 200)

    def test_same_name_asks(self):
        old = put(self.root, "2026학년도/행사/회의록.hwpx", self.form)
        st, r = self.hwp()
        self.assertEqual((st, r["ok"], r["exists"], r["free"], r["dir"]), (200, False, True, "회의록 (2)", "2026학년도/행사"))
        p = self.root / "2026학년도/행사/회의록.hwpx"
        self.assertEqual(p.read_bytes(), self.form)
        self.assertEqual([x.name for x in p.parent.iterdir()], ["회의록.hwpx"])   # 임시 파일도 안 남음
        st, r = self.hwp(r["free"], r["dir"])
        self.assertEqual((st, r["path"]), (200, "2026학년도/행사/회의록 (2).hwpx"), r)

    def test_new_folder_and_root(self):
        st, r = self.hwp(dir="", new_name="겨울방학")
        self.assertTrue(st == 200 and r["path"].endswith("겨울방학/회의록.hwpx"), r)
        st, r = self.hwp(dir="")
        self.assertEqual((st, r["path"]), (200, "회의록.hwpx"), r)

    def test_refused(self):
        for d in ("../밖", "없는 폴더"):
            self.assertEqual(self.hwp(dir=d)[0], 400, d)
        for n in ("", "a/b", "..", "끝점.", "a:b", ".hwpx"):
            self.assertEqual(self.hwp(n)[0], 400, n)
        self.assertEqual(self.hwp(data=b"not hwpx")[0], 400)
        self.assertEqual(self.hwp(ext="txt")[0], 400)
        lock = examlock.lock_dir(self.env.db)
        (self.root / lock).mkdir(parents=True, exist_ok=True)
        self.assertEqual(self.hwp(dir=lock)[0], 403)

    def test_xlsx_existing(self):
        data = xlsxedit.write_blank([{"name": "명단", "rows": [["김가온", "1"]]}])
        put(self.root, "2026학년도/명단.xlsx", data)
        folderdoc.index_folder(self.env.db, self.root)
        st, f = self.req("GET", "/api/xlsxedit/file?path=2026%ED%95%99%EB%85%84%EB%8F%84/%EB%AA%85%EB%8B%A8.xlsx")
        self.assertEqual(st, 200, f)
        body = {"source": "folder", "path": "2026학년도/명단.xlsx", "base_sha": f["sha"],
                "diffs": [{"part": f["sheets"][0]["part"], "r": 0, "c": 1, "v": "2"}], "saveas": {"name": "명단 사본", "dir": "2026학년도/행사"}}
        st, r = self.req("POST", "/api/xlsxedit/saveas", body)
        self.assertEqual((st, r["path"]), (200, "2026학년도/행사/명단 사본.xlsx"), r)
        self.assertEqual((self.root / "2026학년도/명단.xlsx").read_bytes(), data)
        self.assertEqual(xlsxedit.read_editable((self.root / r["path"]).read_bytes())[0]["rows"][0], ["김가온", "2"])
        st, e = self.req("POST", "/api/xlsxedit/saveas", body)
        self.assertEqual((st, e["exists"], e["free"]), (200, True, "명단 사본 (2)"))
        st, r2 = self.req("POST", "/api/xlsxedit/save", {"source": "folder", "path": r["path"], "base_sha": r["sha"], "diffs": []})   # 색인 전이라도 이어 저장
        self.assertEqual((st, r2["path"]), (200, r["path"]), r2)

    def test_xlsx_blank_follows(self):
        body = {"source": "blank", "name": "새 엑셀.xlsx", "sheets": [{"name": "Sheet1", "rows": [["가"]]}], "saveas": {"name": "표", "dir": "2026학년도/행사"}}
        st, r = self.req("POST", "/api/xlsxedit/saveas", body)
        self.assertEqual(st, 200, r)
        nxt = {"source": "blank", "name": "새 엑셀.xlsx", "sheets": [{"name": "Sheet1", "rows": [["나"]]}], "target_path": r["path"], "base_sha": r["sha"]}
        st, r2 = self.req("POST", "/api/xlsxedit/save", nxt)
        self.assertEqual((st, r2["path"]), (200, r["path"]), r2)
        self.assertEqual(xlsxedit.read_editable((self.root / r["path"]).read_bytes())[0]["rows"][0][0], "나")
        self.assertEqual(self.req("POST", "/api/xlsxedit/save", nxt)[0], 409)   # 그 사이 파일이 바뀌었으면 덮지 않음


if __name__ == "__main__":
    import unittest
    unittest.main()
