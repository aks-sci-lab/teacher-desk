"""0.6.46·0.6.54 한글 편집기 서버 쪽 시험 (가짜 자료만): 파일 주기·양식 목록·새 이름으로만 저장."""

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


class HwpEditBase(ApiBase):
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


class HwpEditApiTests(HwpEditBase):
    def test_forms_list_only_hwp_in_form_folder(self):
        st, r = self.req("GET", "/api/hwpedit/forms")
        self.assertEqual(st, 200)
        names = sorted(f["name"] for f in r["forms"])
        self.assertEqual(names, ["출장 신청서.hwpx", "협의회 회의록 서식.hwpx"])   # 학년도 폴더 안 '양식' 도, 회의록 폴더는 아님
        # 양식이 아닌 한글 파일은 '최근 한글 파일' 로 (서식처럼 복사본으로 열기)
        self.assertEqual([(f["name"], f["dir"]) for f in r["recent"]], [("2학기 협의회 회의록.hwpx", "2026학년도/과학과·협의회")])

    def test_forms_before_folder_index(self):
        """12-15 고-3: 업무 폴더를 아직 한 번도 안 읽었어도(색인 표 없음) 500 대신 빈 목록."""
        self.env.db.execute("DROP TABLE IF EXISTS folder_files")
        st, r = self.req("GET", "/api/hwpedit/forms")
        self.assertEqual(st, 200)
        self.assertEqual(r["recent"], [])

    def test_form_folder_read_without_reindex(self):
        """0.6.54: '양식' 폴더에 막 넣은 서식도 색인을 다시 만들지 않고 바로 목록·열기."""
        put(self.root, "양식/새로 넣은 서식.hwp", HWP)
        st, r = self.req("GET", "/api/hwpedit/forms")
        self.assertIn("새로 넣은 서식.hwp", [f["name"] for f in r["forms"]])
        st, data = self.raw("/api/hwpedit/file?path=" + quote("양식/새로 넣은 서식.hwp"))
        self.assertEqual((st, data), (200, HWP))
        put(self.root, "다른 폴더/색인 안 된.hwp", HWP)   # 양식 폴더 밖은 여전히 색인에 있는 것만
        st, _ = self.raw("/api/hwpedit/file?path=" + quote("다른 폴더/색인 안 된.hwp"))
        self.assertEqual(st, 400)

    def test_seosik_folder_and_named_forms(self):   # 12-10 점검 부장 어-6·담임 어-27
        put(self.root, "교육연구부/서식/내부결재 기안문 서식.hwp", HWP)
        st, r = self.req("GET", "/api/hwpedit/forms")
        self.assertIn("내부결재 기안문 서식.hwp", [f["name"] for f in r["forms"]])
        st, data = self.raw("/api/hwpedit/file?path=" + quote("교육연구부/서식/내부결재 기안문 서식.hwp"))
        self.assertEqual((st, data), (200, HWP))

    def test_blank_is_hwpx(self):
        st, data = self.raw("/api/hwpedit/blank")
        self.assertEqual(st, 200)
        self.assertEqual(data[:4], b"PK\x03\x04")
        import io, zipfile
        body = zipfile.ZipFile(io.BytesIO(data)).read("Contents/section0.xml").decode("utf-8")
        self.assertNotIn("제목", body)   # 0.6.56 빈 문서는 제목 없이
        self.assertNotIn("내용", body)

    def test_form_dir_created(self):
        """12-11: 시험이 학교 PC 에서 진짜 탐색기로 임시 폴더를 열어 '…\\업무\\양식을(를) 사용할 수 없습니다' 창이 떴음 → 가짜로 바꿔 끼움."""
        import shutil
        from unittest.mock import patch
        from desk.api import hwpedit
        shutil.rmtree(self.root / "양식")
        opened = []
        with patch.object(hwpedit, "OPEN_DIR", opened.append), \
                patch("subprocess.Popen", side_effect=AssertionError("시험에서 진짜 프로그램을 띄우면 안 됨")):
            st, r = self.req("POST", "/api/hwpedit/form-dir", {})
        self.assertEqual(st, 200, r)
        self.assertTrue((self.root / "양식").is_dir())
        self.assertTrue(r["opened"])
        self.assertEqual(opened, [self.root / "양식"])

    def test_save_as_form(self):
        body = {"name": "회의록_고침.hwp", "data": base64.b64encode(HWP).decode(), "as_form": True}
        st, r = self.req("POST", "/api/hwpedit/save", body)
        self.assertEqual(st, 200, r)
        self.assertEqual((r["where"], r["path"]), ("form", "양식/회의록.hwp"))
        st, r = self.req("POST", "/api/hwpedit/save", body)
        self.assertEqual(r["path"], "양식/회의록 (2).hwp")   # 있던 양식은 덮지 않음
        st, r = self.req("GET", "/api/hwpedit/forms")
        self.assertIn("회의록.hwp", [f["name"] for f in r["forms"]])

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

    def test_filled_form_saves_as_titled_new_doc(self):
        """12-10 점검 부장 어-7: 서식을 채워 저장하면 서식 폴더에 '서식_고침' 대신 만든 문서에 제목 이름으로 (그 뒤 넣을 폴더를 물음)."""
        rel = "양식/협의회 회의록 서식.hwpx"
        body = {"name": "협의회 회의록 서식.hwpx", "data": base64.b64encode(self.form + b"x").decode(), "path": rel,
                "title": "2학기 과학과 협의회 회의록"}
        st, r = self.req("POST", "/api/hwpedit/save", body)
        self.assertEqual(st, 200, r)
        self.assertEqual((r["where"], r["name"]), ("outputs", "2학기 과학과 협의회 회의록.hwpx"))
        self.assertTrue(r.get("doc"))                                        # 판 기록 → 편집기가 넣을 폴더를 한 번 물음
        self.assertEqual((self.root / rel).read_bytes(), self.form)          # 서식 그대로
        self.assertFalse(list((self.root / "양식").glob("*_고침*")))
        st, r = self.req("POST", "/api/hwpedit/save", {**body, "name": "출장 신청서.hwpx", "path": "2026학년도/양식/출장 신청서.hwpx", "title": "출장 신청서 양식"})
        self.assertRegex(r["name"], r"^출장 신청서 \d{4}\.hwpx$")            # 제목이 서식 이름이면 '서식·양식'을 빼고 날짜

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

    def test_new_document_named_by_title(self):
        body = {"name": "가을 체험학습 안내.hwpx", "data": base64.b64encode(self.form).decode(), "new": True}
        st, r = self.req("POST", "/api/hwpedit/save", body)
        self.assertEqual((st, r["where"], r["name"]), (200, "outputs", "가을 체험학습 안내.hwpx"))
        st, r = self.req("POST", "/api/hwpedit/save", body)
        self.assertEqual(r["name"], "가을 체험학습 안내 (2).hwpx")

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


class HwpEditVersionTests(HwpEditBase):
    """0.6.57 자동 저장·판 기록: 처음만 새 파일, 그 뒤로는 그 파일에 이어 저장 + 판."""

    def save(self, data, **kw):
        st, r = self.req("POST", "/api/hwpedit/save", {"data": base64.b64encode(data).decode(), **kw})
        self.assertEqual(st, 200, r)
        return r

    def test_folder_file_saves_into_same_copy_with_versions(self):
        src = "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx"
        a = docwrite.hwpx_bytes("첫 판", title="t")
        b = docwrite.hwpx_bytes("둘째 판", title="t")
        r1 = self.save(a, name="2학기 협의회 회의록.hwpx", path=src, auto=True)
        self.assertTrue(r1["doc"])
        r2 = self.save(b, name="2학기 협의회 회의록.hwpx", path=src, doc=r1["doc"])
        self.assertEqual(r2["name"], r1["name"])   # _고침2 가 새로 생기지 않음
        folder = self.root / "2026학년도/과학과·협의회"
        self.assertEqual(sorted(p.name for p in folder.glob("*_고침*")), ["2학기 협의회 회의록_고침.hwpx"])
        self.assertEqual((folder / r1["name"]).read_bytes(), b)
        self.assertEqual((folder / "2학기 협의회 회의록.hwpx").read_bytes(), self.form)   # 원본은 그대로
        # 같은 내용 다시 저장 → 판이 늘지 않음
        self.save(b, name="x.hwpx", doc=r1["doc"], auto=True)
        st, v = self.req("GET", f"/api/hwpedit/versions?doc={r1['doc']}")
        self.assertEqual([(x["n"], x["auto"]) for x in v["versions"]], [(2, False), (1, True)])
        st, data = self.raw(f"/api/hwpedit/version?doc={r1['doc']}&n=1")
        self.assertEqual(data, a)
        # 다시 열 때 그 파일의 판 기록을 찾음
        st, f = self.req("GET", "/api/hwpedit/versions?path=" + quote(f"2026학년도/과학과·협의회/{r1['name']}"))
        self.assertEqual(f["doc"], r1["doc"])
        st, f = self.req("GET", "/api/hwpedit/versions?path=" + quote(src))
        self.assertIsNone(f["doc"])   # 원본은 판 기록 없음 (덮어쓰지 않음)

    def test_other_window_saved_first_is_not_overwritten(self):   # 2026-12-24 점검 C1
        kw = {"name": "가짜 회의록.hwp"}
        r = self.save(HWP + b"1", **kw)
        self.assertEqual(r["sha"], self.save(HWP + b"1", **kw, doc=r["doc"], base_sha=r["sha"])["sha"])
        b = self.save(HWP + b"B", **kw, doc=r["doc"], base_sha=r["sha"])   # 다른 창이 먼저 저장
        st, e = self.req("POST", "/api/hwpedit/save", {"data": base64.b64encode(HWP + b"A").decode(), **kw, "doc": r["doc"], "base_sha": r["sha"]})
        self.assertEqual((st, e["changed"]), (409, True))
        self.assertTrue(self.save(HWP + b"B", **kw, doc=r["doc"], base_sha=r["sha"])["ok"])   # 내용이 같으면 그냥 저장
        self.assertTrue(self.save(HWP + b"C", **kw, doc=r["doc"], base_sha=b["sha"])["ok"])
        copy = self.save(HWP + b"A", **kw)   # [사본으로 저장] = 문서 번호 없이
        self.assertNotEqual(copy["path"], r["path"])

    def test_new_doc_follows_first_line_name(self):
        r1 = self.save(docwrite.hwpx_bytes("가"), name="가.hwpx", new=True, auto=True)
        r2 = self.save(docwrite.hwpx_bytes("가을 체험학습"), name="가을 체험학습.hwpx", new=True, doc=r1["doc"], auto=True)
        self.assertEqual(r2["name"], "가을 체험학습.hwpx")
        out = Path(self.env.config.data_dir) / "documents"
        self.assertFalse((out / "가.hwpx").exists())
        self.assertTrue((out / "가을 체험학습.hwpx").exists())
        st, f = self.req("GET", "/api/hwpedit/versions?output=" + quote("가을 체험학습.hwpx"))
        self.assertEqual(f["doc"], r1["doc"])

    def test_auto_versions_trimmed_and_bad_doc(self):
        from desk.api import hwpedit
        r = self.save(docwrite.hwpx_bytes("0"), name="n.hwpx", new=True)
        for i in range(1, hwpedit.AUTO_KEEP + 5):
            self.save(docwrite.hwpx_bytes(f"판 {i}"), name="n.hwpx", new=True, doc=r["doc"], auto=True)
        st, v = self.req("GET", f"/api/hwpedit/versions?doc={r['doc']}")
        autos = [x for x in v["versions"] if x["auto"]]
        self.assertEqual(len(autos), hwpedit.AUTO_KEEP)
        self.assertIn(1, [x["n"] for x in v["versions"]])   # 직접 저장 판은 남음
        st, _ = self.req("GET", "/api/hwpedit/versions?doc=../../etc")
        self.assertEqual(st, 400)
        st, _ = self.req("POST", "/api/hwpedit/save", {"name": "n.hwpx", "doc": "0123456789abcdef",
                                                       "data": base64.b64encode(docwrite.hwpx_bytes("x")).decode()})
        self.assertEqual(st, 404)


class HwpEditBigFileTests(HwpEditBase):
    """0.6.60 15MB 넘는 한글 파일(그림이 많은 문서)도 열고, 파일 그대로(octet-stream) 저장. 그림은 원본 그대로."""

    def post_raw(self, fields, data, path="/api/hwpedit/save"):
        import json
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        c.request("POST", path, body=data, headers={
            "Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token,
            "Content-Type": "application/octet-stream", "X-Desk-Meta": quote(json.dumps(fields, ensure_ascii=False))})
        r = c.getresponse()
        body = json.loads(r.read())
        c.close()
        return r.status, body

    def test_big_file_open_and_raw_save_keeps_pictures(self):
        import io, zipfile
        pic = os.urandom(20 * 1024 * 1024)
        buf = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(self.form)) as src, zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
            for i in src.infolist():
                z.writestr(i, src.read(i))
            z.writestr("BinData/image1.jpg", pic)
        big = buf.getvalue()
        rel = "2026학년도/과학과·협의회/사진 많은 보고서.hwpx"
        put(self.root, rel, big)
        folderdoc.index_folder(self.env.db, self.root)
        st, data = self.raw("/api/hwpedit/file?path=" + quote(rel))
        self.assertEqual((st, len(data)), (200, len(big)))
        st, r = self.post_raw({"name": "사진 많은 보고서.hwpx", "path": rel}, big)
        self.assertEqual(st, 200, r)
        saved = self.root / "2026학년도/과학과·협의회" / r["name"]
        self.assertEqual(r["name"], "사진 많은 보고서_고침.hwpx")
        with zipfile.ZipFile(saved) as z:
            self.assertEqual(z.read("BinData/image1.jpg"), pic)   # 그림 원본 그대로
        self.assertEqual((self.root / rel).read_bytes(), big)      # 원본 파일도 그대로
        # 이어 저장(자동) — 판 기록 전체 크기 한도를 넘으면 오래된 판부터 정리
        from desk.api import hwpedit
        from unittest.mock import patch
        with patch.object(hwpedit, "VERSIONS_MAX_BYTES", len(big) * 2 + 100):
            for i in range(3):
                st, r2 = self.post_raw({"name": "사진 많은 보고서.hwpx", "doc": r["doc"], "auto": True}, big + bytes([i]))
                self.assertEqual(st, 200, r2)
            st, v = self.req("GET", f"/api/hwpedit/versions?doc={r['doc']}")
            self.assertEqual(len(v["versions"]), 2)

    def test_raw_only_on_allowed_path(self):
        st, r = self.post_raw({}, b"PK\x03\x04", path="/api/hwpedit/form-dir")
        self.assertEqual(st, 415)

    def test_saved_folder_file_reopens_without_reindex(self):
        """0.6.77: 편집기가 업무 폴더에 방금 저장한(_고침) 파일은 색인을 다시 만들기 전에도 다시 열리고 판 기록도 이어짐."""
        rel = "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx"
        edited = self.form + b"edited"
        st, r = self.req("POST", "/api/hwpedit/save", {
            "name": "2학기 협의회 회의록.hwpx",
            "data": base64.b64encode(edited).decode(),
            "path": rel,
        })
        self.assertEqual(st, 200, r)
        saved_rel = r["path"]
        self.assertEqual(saved_rel, "2026학년도/과학과·협의회/2학기 협의회 회의록_고침.hwpx")
        # 색인을 다시 만들지 않은 상태에서 바로 다시 열기
        st, data = self.raw("/api/hwpedit/file?path=" + quote(saved_rel))
        self.assertEqual((st, data), (200, edited))
        # 판 기록도 같은 문서 번호(doc)로 찾아짐
        st, v = self.req("GET", "/api/hwpedit/versions?path=" + quote(saved_rel))
        self.assertEqual(st, 200)
        self.assertEqual(v["doc"], r["doc"])
        # 편집기가 저장하지 않은 색인 밖 파일은 여전히 거절
        put(self.root, "2026학년도/과학과·협의회/색인없는파일.hwpx", self.form)
        st, _ = self.raw("/api/hwpedit/file?path=" + quote("2026학년도/과학과·협의회/색인없는파일.hwpx"))
        self.assertEqual(st, 400)

