"""E1(2026-12-14) 한글 편집기 서버 쪽 시험 (가짜 자료만): 저장 때 엔진 손실 보고 기록, 만든 문서를 한컴으로 열기."""

import base64
from unittest.mock import patch

from desk import applog, docwrite
from tests.test_hwpedit_api import HwpEditBase


class HwpEditE1Tests(HwpEditBase):
    def save(self, **kw):
        data = docwrite.hwpx_bytes("한컴 확인용 문서\n김가온 이하늘", title="t")
        st, r = self.req("POST", "/api/hwpedit/save", {"data": base64.b64encode(data).decode(), **kw})
        self.assertEqual(st, 200, r)
        return r

    def test_loss_is_logged_by_kind_and_count_only(self):
        seen = []
        with patch.object(applog, "event", lambda cat, what, level="info", **f: seen.append((cat, what, {"level": level, **f}))):
            r = self.save(name="한컴 확인용 문서.hwpx", new=True, loss=2, lost="binaryContentEmptied,나쁜 글!,controlOmitted")
            self.save(name="한컴 확인용 문서.hwpx", doc=r["doc"], auto=True, loss=1, lost="metadataReduced")
            self.save(name="한컴 확인용 문서.hwpx", doc=r["doc"])
        saves = [f for cat, what, f in seen if cat == "hwpedit" and "저장" in what]
        self.assertEqual((saves[0]["level"], saves[0]["loss"], saves[0]["lost"]), ("warn", 2, "binaryContentEmptied,controlOmitted"))
        self.assertEqual((saves[1]["level"], saves[1]["loss"]), ("warn", 1))
        self.assertNotIn("loss", saves[2])
        self.assertEqual(saves[2]["level"], "info")
        self.assertTrue(all("김가온" not in str(f) for f in saves), "기록에 글 내용이 들어가지 않음")

    def test_bad_loss_field_is_ignored(self):
        seen = []
        with patch.object(applog, "event", lambda cat, what, level="info", **f: seen.append({"level": level, **f}) if cat == "hwpedit" else None):
            self.save(name="손실 글자.hwpx", new=True, loss="많이", lost="x")
        self.assertNotIn("loss", seen[0])

    def test_open_output_in_hancom(self):
        r = self.save(name="한컴 확인용 문서.hwpx", new=True)
        from desk.api import hwpedit
        opened = []
        with patch.object(hwpedit, "OPEN_FILE", lambda p, sel: opened.append((p.name, p.parent.name, sel))), \
                patch("subprocess.Popen", side_effect=AssertionError("시험에서 진짜 프로그램을 띄우면 안 됨")):
            st, _ = self.req("POST", "/api/hwpedit/open-output", {"name": r["name"]})
            self.assertEqual(st, 200)
            st, _ = self.req("POST", "/api/hwpedit/open-output", {"name": r["name"], "select": True})
            self.assertEqual(st, 200)
            for bad in ("../밖.hwpx", "a/b.hwpx", "메모.txt", "없는 파일.hwpx", ""):
                st, _ = self.req("POST", "/api/hwpedit/open-output", {"name": bad})
                self.assertIn(st, (400, 404), bad)
        self.assertEqual(opened, [(r["name"], "documents", False), (r["name"], "documents", True)])
