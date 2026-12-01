"""0.6.46 한글 편집기 서버 쪽 시험 (가짜 자료만): 파일 주기·양식 목록·새 이름으로만 저장."""

import base64
import http.client
import os
import time
from pathlib import Path
from urllib.parse import quote

from desk import docwrite, folderdoc
from tests.test_classroom_api import ApiBase

Y2026 = time.mktime((2026, 10, 15, 12, 0, 0, 0, 0, -1))
HWP = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 504


def put(root, rel, data):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    os.utime(p, (Y2026, Y2026))
    return p


class HwpEditApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.root = Path(self.env.tmp.name) / "업무"
        self.form = docwrite.hwpx_bytes("교과협의회 회의록\n일시:\n장소:", title="협의회 회의록")
        put(self.root, "양식/협의회 회의록 서식.hwpx", self.form)
        put(self.root, "2026학년도/양식/출장 신청서.hwpx", self.form)
        put(self.root, "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx", self.form)
        put(self.root, "2026학년도/과학과·협의회/메모.txt", "가짜 메모".encode())
        self.env.config.values["folderdoc_folder"] = str(self.root)
        folderdoc.index_folder(self.env.db, self.root)

    def raw(self, path):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", path, headers={"Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token})
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, data

    def test_forms_list_only_hwp_in_form_folder(self):
        st, r = self.req("GET", "/api/hwpedit/forms")
        self.assertEqual(st, 200)
        names = sorted(f["name"] for f in r["forms"])
        self.assertEqual(names, ["출장 신청서.hwpx", "협의회 회의록 서식.hwpx"])   # 학년도 폴더 안 '양식' 도, 회의록 폴더는 아님

    def test_file_only_indexed_hwp(self):
        st, data = self.raw("/api/hwpedit/file?path=" + quote("양식/협의회 회의록 서식.hwpx"))
        self.assertEqual(st, 200)
        self.assertEqual(data, self.form)
        st, _ = self.raw("/api/hwpedit/file?path=" + quote("2026학년도/과학과·협의회/메모.txt"))
        self.assertEqual(st, 400)   # 한글 파일만
        st, _ = self.raw("/api/hwpedit/file?path=" + quote("../밖.hwpx"))
        self.assertEqual(st, 400)   # 색인·업무 폴더 밖은 안 됨

    def test_save_next_to_original_never_overwrites(self):
        rel = "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx"
        body = {"name": "2학기 협의회 회의록.hwpx", "data": base64.b64encode(self.form + b"x").decode(), "path": rel}
        st, r = self.req("POST", "/api/hwpedit/save", body)
        self.assertEqual(st, 200, r)
        self.assertEqual(r["where"], "folder")
        self.assertEqual(r["path"], "2026학년도/과학과·협의회/2학기 협의회 회의록_고침.hwpx")
        self.assertEqual((self.root / rel).read_bytes(), self.form)   # 원본 그대로
        st, r = self.req("POST", "/api/hwpedit/save", body)
        self.assertEqual(r["name"], "2학기 협의회 회의록_고침2.hwpx")
        # 고친 파일을 다시 고쳐도 _고침_고침 이 되지 않음
        st, r = self.req("POST", "/api/hwpedit/save", {**body, "name": "2학기 협의회 회의록_고침.hwpx"})
        self.assertEqual(r["name"], "2학기 협의회 회의록_고침3.hwpx")

    def test_save_copy_goes_to_outputs_and_checks_shape(self):
        st, r = self.req("POST", "/api/hwpedit/save", {"name": "../../나쁜/이름.hwp", "data": base64.b64encode(HWP).decode()})
        self.assertEqual(st, 200, r)
        self.assertEqual(r["where"], "outputs")
        self.assertEqual(r["name"], "이름_고침.hwp")
        out = Path(self.env.config.data_dir) / "documents" / "이름_고침.hwp"
        self.assertTrue(out.is_file())
        st, r = self.req("GET", "/api/hwpedit/forms")
        self.assertIn("이름_고침.hwp", [o["name"] for o in r["outputs"]])
        st, data = self.raw("/api/hwpedit/file?output=" + quote("이름_고침.hwp"))
        self.assertEqual((st, data), (200, HWP))
        # 확장자와 내용 모양이 다르면 거절
        st, r = self.req("POST", "/api/hwpedit/save", {"name": "a.hwp", "data": base64.b64encode(self.form).decode()})
        self.assertEqual(st, 400)
        st, r = self.req("POST", "/api/hwpedit/save", {"name": "a.docx", "data": base64.b64encode(self.form).decode()})
        self.assertEqual(st, 400)

    def test_saves_at_once_get_different_names(self):
        import threading
        body = {"name": "동시.hwp", "data": base64.b64encode(HWP).decode()}
        names, errs = [], []

        def go():
            st, r = self.req("POST", "/api/hwpedit/save", body)
            (names if st == 200 else errs).append(r.get("name") if st == 200 else r)
        ts = [threading.Thread(target=go) for _ in range(4)]
        for t in ts:
            t.start()
        for t in ts:
            t.join()
        self.assertEqual(errs, [])
        self.assertEqual(sorted(names), ["동시_고침.hwp", "동시_고침2.hwp", "동시_고침3.hwp", "동시_고침4.hwp"])


if __name__ == "__main__":
    import unittest
    unittest.main()
