"""📂 업무 폴더 창에서 이름만 보이는 파일 (2026-12-25 점검 54). 가짜 자료만."""

import os
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import quote

from desk import folderdoc, otherfiles
from tests.test_classroom_api import ApiBase
from tests.test_filetags import Y2026, make_folder, put
from desk.api import files as api_files  # noqa: E402  서버(위 ApiBase)를 먼저 불러온 뒤에

D = "2026학년도/과학과·협의회"


class OtherFilesTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.root = Path(self.env.tmp.name) / "업무"
        make_folder(self.root)
        for n in ("예산.xls", "명단.CSV", "사진.png", "자료.zip", "발표.pptx", "옛 문서.doc", "설치.exe", "돌리기.bat", "바로 가기.lnk"):
            put(self.root, f"{D}/{n}", "x", Y2026)
        for n in (f"{D}/~$예산.xls", f"{D}/desktop.ini", f"{D}/.숨김.png", "시험(잠금)/원안.png", "_중복격리/사본.png"):
            put(self.root, n, "x", Y2026)
        self.env.config.values["folderdoc_folder"] = str(self.root)
        folderdoc.index_folder(self.env.db, self.root)
        otherfiles.forget()

    def files(self, folder="", **kw):
        q = "&".join(f"{k}={quote(v)}" for k, v in {"folder": folder, "others": "1", **kw}.items())
        st, r = self.req("GET", "/api/filetags/files?" + q)
        self.assertEqual(st, 200, r)
        return r

    def test_names_and_counts(self):
        r = self.files(D, sort="name", desc="0")
        self.assertEqual([f["name"] for f in r["files"]], ["2학기 협의회 회의록.txt", "돌리기.bat", "명단.CSV", "바로 가기.lnk", "발표.pptx",
                                                          "사진.png", "설치.exe", "예산.xls", "옛 문서.doc", "자료.zip"])
        self.assertEqual(r["total"], 10)
        self.assertEqual({f["name"] for f in r["files"] if f.get("other") and not f["openable"]}, {"설치.exe", "돌리기.bat", "바로 가기.lnk"})
        self.assertEqual(self.files()["total"], 14)   # 잠금·격리·숨은 파일은 안 셈
        st, t = self.req("GET", "/api/filetags/folders?others=1")
        self.assertEqual((t["total"], t["folders"][0]["n"]), (14, 11))
        self.assertEqual([f["name"] for f in self.files(q="예산")["files"]], ["예산.xls"])

    def test_others_only_when_asked(self):
        """추천·첫 화면처럼 부르지 않은 곳과 AI 가 보는 색인은 그대로."""
        st, r = self.req("GET", "/api/filetags/files?folder=" + quote(D))
        self.assertEqual(r["total"], 1)
        st, t = self.req("GET", "/api/filetags/folders")
        self.assertEqual(t["total"], 5)
        self.assertFalse(self.env.db.query("SELECT 1 FROM folder_files WHERE path LIKE '%.xls'"))

    def open(self, path, **kw):
        started = []
        with patch.object(api_files, "os", SimpleNamespace(name="nt", startfile=started.append)):   # 진짜 os 를 바꾸면 경로 다루기가 깨짐
            st, r = self.req("POST", "/api/filetags/open", {"path": path, "other": True, **kw})
        return st, r, started

    def test_open_only_allowed_kinds(self):
        for n in ("예산.xls", "명단.CSV", "사진.png"):
            st, r, started = self.open(f"{D}/{n}")
            self.assertEqual((st, [Path(x).name for x in started]), (200, [n]), r)
        for bad in (f"{D}/설치.exe", f"{D}/돌리기.bat", f"{D}/바로 가기.lnk", "시험(잠금)/원안.png", "_중복격리/사본.png", "../밖.png",
                    f"{D}/../../../밖.png", f"{D}/없음.png", f"{D}/사진.png:x.png", "메모.txt"):
            st, r, started = self.open(bad)
            self.assertEqual((st, started), (400, []), bad)

    @unittest.skipIf(os.name == "nt", "윈도우는 링크 만들기에 관리자 권한이 필요함")
    def test_link_to_program_or_outside_not_opened(self):
        out = Path(self.env.tmp.name) / "밖.png"
        out.write_text("x", encoding="utf-8")
        (self.root / "겉.png").symlink_to(self.root / D / "설치.exe")
        (self.root / "밖으로.png").symlink_to(out)
        for n in ("겉.png", "밖으로.png"):
            st, r, started = self.open(n)
            self.assertEqual((st, started), (400, []), n)


if __name__ == "__main__":
    unittest.main()
