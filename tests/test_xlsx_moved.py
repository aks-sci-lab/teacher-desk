"""엑셀을 연 채로 그 파일을 옮기거나 이름을 바꾸거나 지워도 고친 것을 저장할 수 있는지 (12-24 기능 검증) — 가짜 자료만.

전에는 저장·다른 폴더에 저장·받기가 모두 '색인에 없는 파일입니다'로 실패해 고친 것을 건질 길이 없었음.
"""

from desk import examlock, folderdoc, movedpaths, server, xlsxedit
from tests.test_hwpedit_api import HwpEditBase, put

A, B, C = "2026학년도/명단.xlsx", "2026학년도/행사/겨울 명단.xlsx", "2026학년도/보관/명단.xlsx"


def book(v):
    return xlsxedit.write_blank([{"name": "명단", "rows": [["김가온", v]]}])


class XlsxMovedTests(HwpEditBase):
    def setUp(self):
        super().setUp()
        put(self.root, A, book("1"))
        folderdoc.index_folder(self.env.db, self.root)
        self.f = self.call("GET", "file", path=A)

    def call(self, method, what, **kw):
        return server.route(self.app, method, f"/api/xlsxedit/{what}", kw if method == "GET" else {}, {} if method == "GET" else kw)

    def move(self, a, b):
        """앱이 옮길 때와 같은 길 (정리·이름 바꾸기 → fileorg_moved)."""
        (self.root / b).parent.mkdir(parents=True, exist_ok=True)
        (self.root / a).rename(self.root / b)
        server.fileorg_moved(self.env.db, self.env.config, self.root, [(a, b)])

    def body(self, v, path=A, sha=None, **kw):
        return {"source": "folder", "path": path, "name": "명단.xlsx", "base_sha": sha or self.f["sha"],
                "diffs": [{"part": self.f["sheets"][0]["part"], "r": 0, "c": 1, "v": v}], **kw}

    def value(self, rel):
        return xlsxedit.read_editable((self.root / rel).read_bytes())[0]["rows"][0][1]

    def test_save_follows_and_keeps_versions(self):
        r = self.call("POST", "save", **self.body("2"))
        self.assertFalse(r["moved"])
        self.move(A, C)
        self.move(C, B)   # 두 번 옮겨도
        r = self.call("POST", "save", **self.body("3", sha=r["sha"], target_path=A))
        self.assertEqual((r["path"], r["target_path"], r["in_place"], r["moved"]), (B, B, True, True))
        self.assertEqual(self.value(B), "3")
        self.assertFalse((self.root / A).exists())                      # 옛 자리에 새로 만들지 않음
        vs = self.call("GET", "versions", path=B)["versions"]
        self.assertEqual(len(vs), 2)                                    # 옮기기 전 판도 이어짐
        self.call("POST", "restore", path=A, id=vs[-1]["id"])
        self.assertEqual(self.value(B), "1")
        self.assertEqual(self.call("GET", "file", path=A)["path"], B)   # 옛 경로로 다시 열기

    def test_undo_and_moved_outside_app(self):
        self.move(A, B)
        self.move(B, A)
        self.assertEqual(self.call("POST", "save", **self.body("2"))["path"], A)
        folderdoc.index_folder(self.env.db, self.root)
        sha = self.call("GET", "file", path=A)["sha"]
        (self.root / A).rename(self.root / "2026학년도/바깥에서.xlsx")   # 탐색기에서 이름 바꿈 → 색인이 알아봄
        folderdoc.index_folder(self.env.db, self.root)
        self.assertEqual(self.call("POST", "save", **self.body("3", sha=sha))["path"], "2026학년도/바깥에서.xlsx")

    def test_other_file_took_the_old_place(self):
        self.move(A, B)
        put(self.root, A, book("남의 것"))
        folderdoc.index_folder(self.env.db, self.root)
        self.assertEqual(self.call("POST", "save", **self.body("2", target_path=A))["path"], B)
        self.assertEqual((self.value(A), self.value(B)), ("남의 것", "2"))

    def test_deleted_file_can_be_rescued(self):
        self.move(A, "_중복격리/2026-12-24/" + A)
        with self.assertRaises(server.ApiError) as ctx:
            self.call("POST", "save", **self.body("2"))
        self.assertEqual(ctx.exception.status, 400)
        self.assertIn("[다른 폴더에]", str(ctx.exception))
        out = self.call("POST", "export", **self.body("2"))
        self.assertEqual(xlsxedit.read_editable(out[1])[0]["rows"][0], ["김가온", "2"])
        r = self.call("POST", "saveas", **self.body("2", saveas={"name": "건진 명단", "dir": "2026학년도"}))
        self.assertEqual(self.value(r["path"]), "2")
        self.assertEqual(self.call("POST", "save", **self.body("4", path=r["path"], sha=r["sha"]))["path"], r["path"])
        self.move("_중복격리/2026-12-24/" + A, A)   # 되돌리면 다시 그 파일에
        self.assertEqual(self.call("POST", "save", **self.body("5"))["path"], A)

    def test_file_not_in_index_yet(self):
        r = self.call("POST", "saveas", **self.body("2", saveas={"name": "새 명단", "dir": "2026학년도"}))
        self.move(r["path"], C)
        r2 = self.call("POST", "save", **self.body("3", path=r["path"], sha=r["sha"]))
        self.assertEqual((r2["path"], self.value(C)), (C, "3"))

    def test_exam_lock_folder_stays_closed(self):
        r = self.call("POST", "saveas", **self.body("2", saveas={"name": "새 명단", "dir": "2026학년도"}))
        dst = examlock.lock_dir(self.env.db) + "/새 명단.xlsx"
        self.move(r["path"], dst)
        with self.assertRaises(server.ApiError):
            self.call("GET", "file", path=r["path"])
        with self.assertRaises(server.ApiError):
            self.call("POST", "save", **self.body("3", path=r["path"], sha=r["sha"]))

    def test_note_and_follow(self):
        db = self.env.db
        self.assertIsNone(movedpaths.follow(db, self.root, "없는.xlsx"))
        self.assertEqual(movedpaths.follow(db, self.root, A), A)
        movedpaths.note(db, "가.xlsx", "나.xlsx")
        movedpaths.note(db, "나.xlsx", A)
        self.assertEqual(movedpaths.follow(db, self.root, "가.xlsx"), A)
        self.assertEqual(movedpaths.olds(db, A), ["나.xlsx", "가.xlsx"])
        with self.assertRaises(server.ApiError):   # 적힌 자리라도 업무 폴더 밖은 안 됨
            movedpaths.note(db, "다.xlsx", "../밖.xlsx")
            (self.root.parent / "밖.xlsx").write_bytes(book("1"))
            self.call("GET", "file", path="다.xlsx")
