"""F2 한글 편집기 '만든 문서 → 업무 폴더' 시험 (가짜 자료만, 선생님 2026-12-08 "외부에서 드래그 해서 가져온 문서야").

밖에서 끌어 온 문서는 '만든 문서'(data/documents)에 저장됨 → 추천 폴더(place-suggest)를 받고, 고른 폴더로 옮기면(place)
판 기록이 새 자리를 가리켜 그 뒤 저장도 거기에 이어서 됨. 업무 폴더 밖·없는 문서·이미 옮긴 문서는 거절.
"""

import base64
from pathlib import Path
from urllib.parse import quote

from desk import docwrite, folderdoc
from tests.test_hwpedit_api import HwpEditBase, put


class HwpPlaceTests(HwpEditBase):
    def setUp(self):
        super().setUp()
        # 비슷한 파일이 있는 폴더 (이름·글이 닮음) — 추천 칩에 나와야 함
        put(self.root, "2026학년도/현장체험학습/가을 현장체험학습 안내.hwpx",
            docwrite.hwpx_bytes("가을 현장체험학습 안내\n일시: 10월\n장소: 국립과천과학관", title="t"))
        folderdoc.index_folder(self.env.db, self.root)

    def save(self, data, **kw):
        st, r = self.req("POST", "/api/hwpedit/save", {"data": base64.b64encode(data).decode(), **kw})
        self.assertEqual(st, 200, r)
        return r

    def dragged(self):
        """밖에서 끌어 온 문서를 처음 저장 (원본 경로 없음 → 만든 문서)."""
        data = docwrite.hwpx_bytes("겨울 현장체험학습 안내\n일시: 12월\n장소: 과학관", title="t")
        r = self.save(data, name="겨울 현장체험학습 안내.hwpx")
        self.assertEqual(r["where"], "outputs")
        return r

    def test_suggest_similar_folder(self):
        r = self.dragged()
        st, info = self.req("POST", "/api/hwpedit/place-suggest", {"doc": r["doc"]})
        self.assertEqual(st, 200, info)
        dirs = [s["dir"] for s in info["suggest"]]
        self.assertIn("2026학년도/현장체험학습", dirs)
        self.assertIn("2026학년도/현장체험학습", info["dirs"])   # [다른 곳…] 폴더 고르기 목록도 같이

    def test_memo_attachment_folder_comes_first(self):
        """12-28 업무 잇기 가10: 쪽지에서 만든 문서면 그 쪽지 첨부를 둔 폴더가 첫 칩."""
        from desk import attachfile
        attachfile.ensure_schema(self.env.db)
        put(self.root, "2026학년도/가짜 협조/가짜 신청서.hwpx", docwrite.hwpx_bytes("가짜 신청서", title="t"))
        item = self.env.db.execute("INSERT INTO items(source, created_at, title, body, received_at)"
                                   "VALUES('cool', 'x', '가짜 자료 부탁', '내 주세요', '2026-12-10 09:00')")
        self.env.db.execute("INSERT INTO attach_files(item_id, name, path, category, how, at) VALUES(?, '가짜 신청서.hwpx', ?, '', '직접', '2026-12-10 09:10')",
                            (item, str(self.root / "2026학년도/가짜 협조/가짜 신청서.hwpx")))
        folderdoc.index_folder(self.env.db, self.root)
        r = self.dragged()
        first = lambda **kw: self.req("POST", "/api/hwpedit/place-suggest", {"doc": r["doc"], **kw})[1]["suggest"][0]["dir"]   # noqa: E731
        self.assertEqual(first(item=item), "2026학년도/가짜 협조")
        for other in ({}, {"item": 9999}, {"item": "1"}):   # 쪽지가 없으면 지금까지처럼 닮은 폴더
            self.assertEqual(first(**other), "2026학년도/현장체험학습")

    def test_place_moves_and_later_saves_follow(self):
        r = self.dragged()
        out = Path(self.env.config.data_dir) / "documents" / r["name"]
        self.assertTrue(out.is_file())
        st, p = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": "2026학년도/현장체험학습"})
        self.assertEqual(st, 200, p)
        self.assertEqual((p["where"], p["path"], p["doc"]), ("folder", "2026학년도/현장체험학습/겨울 현장체험학습 안내_고침.hwpx", r["doc"]))
        self.assertFalse(out.exists())                                   # 만든 문서에서는 빠지고
        dst = self.root / p["path"]
        self.assertTrue(dst.is_file())                                   # 업무 폴더 그 자리에
        # 그 뒤 저장은 새 자리에 이어서 (판 기록 그대로)
        again = docwrite.hwpx_bytes("겨울 현장체험학습 안내\n일시: 12월 20일", title="t")
        r2 = self.save(again, name="겨울 현장체험학습 안내.hwpx", doc=r["doc"])
        self.assertEqual((r2["where"], r2["path"]), ("folder", p["path"]))
        self.assertEqual(dst.read_bytes(), again)
        st, v = self.req("GET", "/api/hwpedit/versions?path=" + quote(p["path"]))
        self.assertEqual((v["doc"], len(v["versions"])), (r["doc"], 2))
        # 이미 옮긴 문서는 다시 못 옮김
        st, e = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": "양식"})
        self.assertEqual(st, 400, e)

    def test_same_name_not_overwritten_and_new_folder(self):
        r = self.dragged()
        put(self.root, "2026학년도/현장체험학습/겨울 현장체험학습 안내_고침.hwpx", b"PK\x03\x04 old")
        st, p = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": "2026학년도/현장체험학습"})
        self.assertEqual(st, 200, p)
        self.assertNotEqual(p["path"], "2026학년도/현장체험학습/겨울 현장체험학습 안내_고침.hwpx")
        self.assertEqual((self.root / "2026학년도/현장체험학습/겨울 현장체험학습 안내_고침.hwpx").read_bytes(), b"PK\x03\x04 old")
        # [＋ 새 폴더 만들어 저장]
        r = self.save(docwrite.hwpx_bytes("방학 안내", title="t"), name="방학 안내.hwpx")
        st, p = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "new_name": "겨울방학"})
        self.assertEqual(st, 200, p)
        self.assertTrue(p["path"].endswith("겨울방학/방학 안내_고침.hwpx"), p["path"])

    def test_new_chip_makes_missing_folder(self):
        """추천 칩 '+ 새 폴더'(make): 없는 올해 폴더를 만들어 옮김. make 없으면 그대로 거절."""
        r = self.dragged()
        st, e = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": "2026학년도/행사"})
        self.assertEqual(st, 400, e)
        st, p = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": "2026학년도/행사", "make": True})
        self.assertEqual(st, 200, p)
        self.assertEqual(p["path"], "2026학년도/행사/겨울 현장체험학습 안내_고침.hwpx")
        self.assertTrue((self.root / p["path"]).is_file())

    def test_refuses_outside_and_bad_doc(self):
        r = self.dragged()
        for d in ("../밖", "없는 폴더"):
            st, e = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": d})
            self.assertEqual(st, 400, (d, e))
        self.assertTrue((Path(self.env.config.data_dir) / "documents" / r["name"]).is_file())   # 거절이면 그대로
        st, _ = self.req("POST", "/api/hwpedit/place", {"doc": "0" * 16, "dir": "양식"})
        self.assertEqual(st, 404)
        st, _ = self.req("POST", "/api/hwpedit/place-suggest", {"doc": "나쁜 번호"})
        self.assertEqual(st, 400)
        # 업무 폴더에서 연 파일을 고쳐 저장한 것(이미 업무 폴더)은 옮기기 대상이 아님
        src = "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx"
        f = self.save(docwrite.hwpx_bytes("고친 판", title="t"), name="2학기 협의회 회의록.hwpx", path=src)
        st, e = self.req("POST", "/api/hwpedit/place", {"doc": f["doc"], "dir": "양식"})
        self.assertEqual(st, 400, e)

    def test_work_folder_off(self):
        r = self.dragged()
        self.env.config.values["folderdoc_folder"] = ""
        st, info = self.req("POST", "/api/hwpedit/place-suggest", {"doc": r["doc"]})
        self.assertEqual((st, info["suggest"]), (200, []))
        st, e = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": "양식"})
        self.assertEqual(st, 400, e)


class SavedFileFollowsTests(HwpEditBase):
    """2026-12-24 점검: 저장한 문서가 [다시 읽기] 전에도 목록·찾기에 나오고, 열어 둔 채 옮기거나 이름을 바꿔도 새 자리에 이어 저장."""
    SRC = "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx"

    def save(self, text, **kw):
        data = docwrite.hwpx_bytes(text, title="t")
        st, r = self.req("POST", "/api/hwpedit/save", {"data": base64.b64encode(data).decode(), "name": "2학기 협의회 회의록.hwpx", **kw})
        self.assertEqual(st, 200, r)
        return r

    def found(self, word):
        st, r = self.req("GET", "/api/folderdoc/search?q=" + quote(word))
        self.assertEqual(st, 200)
        return [f["path"] for f in r["files"]]

    def test_saved_file_is_listed_right_away(self):
        r = self.save("무지개 탐구 결과", path=self.SRC)
        self.assertIn(r["path"], self.found("무지개 탐구"))
        st, forms = self.req("GET", "/api/hwpedit/forms")
        self.assertIn(r["path"], [f["path"] for f in forms["recent"]])
        self.save("소금쟁이 관찰", doc=r["doc"])             # 직접 저장하면 바뀐 글로도 찾음
        self.assertIn(r["path"], self.found("소금쟁이 관찰"))

    def test_never_read_folder_keeps_waiting_for_first_read(self):
        from desk import folderauto
        self.env.db.execute("DELETE FROM folder_files")
        from desk import indexone
        self.assertFalse(indexone.saved(self.env.db, self.env.config, self.SRC))
        self.assertTrue(folderauto.needs_index(self.env.db, self.env.config))   # 한 줄만 넣어 처음 읽기를 막지 않음

    def test_rename_and_move_while_open(self):
        r = self.save("처음", path=self.SRC)
        st, x = self.req("POST", "/api/tidy/rename", {"path": r["path"], "name": "새 이름.hwpx"})
        self.assertEqual(st, 200, x)
        two = self.save("두 번째", doc=r["doc"], base_sha=r["sha"])
        self.assertEqual(two["path"], "2026학년도/과학과·협의회/새 이름.hwpx")
        self.assertFalse((self.root / r["path"]).exists())      # 옛 이름 파일이 다시 생기지 않음
        (self.root / "2026학년도/학급").mkdir(exist_ok=True)   # '양식' 폴더로 옮긴 것은 서식이라 다시 열면 이어 쓰지 않음 (12-28)
        st, x = self.req("POST", "/api/tidy/move-file", {"path": two["path"], "dir": "2026학년도/학급"})
        self.assertEqual(st, 200, x)
        three = self.save("세 번째", doc=r["doc"], base_sha=two["sha"])
        self.assertEqual(three["path"], "2026학년도/학급/새 이름.hwpx")
        self.assertFalse((self.root / two["path"]).exists())
        self.assertEqual(self.req("GET", "/api/hwpedit/versions?path=" + quote(three["path"]))[1]["doc"], r["doc"])

    def test_deleted_file_is_not_followed_into_quarantine(self):
        r = self.save("처음", path=self.SRC)
        st, x = self.req("POST", "/api/tidy/trash", {"paths": [r["path"]]})
        self.assertEqual(st, 200, x)
        self.assertEqual(self.save("더 씀", doc=r["doc"])["path"], r["path"])

    def test_original_renamed_before_first_save(self):
        st, x = self.req("POST", "/api/tidy/rename", {"path": self.SRC, "name": "새 회의록.hwpx"})
        self.assertEqual(st, 200, x)
        r = self.save("고친 글", path=self.SRC)             # 화면은 아직 옛 자리로 보냄
        self.assertEqual(r["path"], "2026학년도/과학과·협의회/새 회의록_고침.hwpx")

    def test_moved_in_explorer_then_indexed(self):
        r = self.save("탐색기에서 옮길 글", path=self.SRC)
        new = "2026학년도/학급/탐색기에서 바꾼 이름.hwpx"
        (self.root / new).parent.mkdir(exist_ok=True)
        (self.root / r["path"]).rename(self.root / new)
        folderdoc.index_folder(self.env.db, self.root)       # [다시 읽기]
        self.assertEqual(self.req("GET", "/api/hwpedit/versions?path=" + quote(new))[1]["doc"], r["doc"])
        two = self.save("이어 씀", doc=r["doc"], base_sha=r["sha"])
        self.assertEqual(two["path"], new)
        self.assertFalse((self.root / r["path"]).exists())

    def test_excel_saved_file_is_listed_right_away(self):
        st, r = self.req("POST", "/api/xlsxedit/saveas", {"source": "blank", "sheets": [{"name": "Sheet1", "rows": [["너구리 관찰표"]]}],
                                                          "saveas": {"name": "관찰", "dir": "2026학년도/양식"}})
        self.assertEqual(st, 200, r)
        self.assertIn(r["path"], self.found("너구리 관찰표"))
        st, r = self.req("POST", "/api/xlsxedit/save", {"source": "blank", "sheets": [{"name": "Sheet1", "rows": [["두더지 관찰표"]]}],
                                                        "target_path": r["path"], "base_sha": r["sha"]})
        self.assertEqual(st, 200, r)
        self.assertIn(r["path"], self.found("두더지 관찰표"))

    def test_auto_tidy_moves_open_file(self):
        """새 파일 자동 정리가 열어 둔 문서를 옮긴 뒤: 처음 저장도, 이어 저장도 옮긴 자리로 (자동 정리와 같은 FileOrg._moved 길)."""
        def tidy(a, b):
            (self.root / b).parent.mkdir(parents=True, exist_ok=True)
            (self.root / a).rename(self.root / b)
            self.app.fileorg._moved(self.root, [(a, b)])
        tidy(self.SRC, "2026학년도/정리됨/2학기 협의회 회의록.hwpx")
        r = self.save("처음", path=self.SRC)
        self.assertEqual(r["path"], "2026학년도/정리됨/2학기 협의회 회의록_고침.hwpx")
        tidy(r["path"], "2026학년도/또 정리/회의록.hwpx")
        two = self.save("이어", doc=r["doc"], base_sha=r["sha"], auto=True)
        self.assertEqual(two["path"], "2026학년도/또 정리/회의록.hwpx")
        self.assertFalse((self.root / r["path"]).exists())
