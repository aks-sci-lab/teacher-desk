"""2026-12-25 점검 16·35·44번: 앱이 만든 문서('만든 문서')는 사본 없이 그 파일에 이어 저장, 고치기 전 내용은 판 기록에."""

import base64
import json
import os
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import quote

from desk import docwrite, xlsxedit
from desk.api.hwpedit import _sha
from tests.test_hwpedit_api import HWP, HwpEditBase, put

b64 = lambda d: base64.b64encode(d).decode()


def doc(text):
    return docwrite.hwpx_bytes(text, title="가짜 문서")


class OwnHwpTests(HwpEditBase):
    def setUp(self):
        super().setUp()
        self.out = Path(self.env.config.data_dir) / "documents"
        self.out.mkdir(parents=True, exist_ok=True)
        self.draft = doc("AI 가 쓴 초안")
        (self.out / "초안.hwpx").write_bytes(self.draft)

    def save(self, data, **kw):
        return self.req("POST", "/api/hwpedit/save", {"name": "초안.hwpx", "output": "초안.hwpx", "data": b64(data), **kw})

    def names(self):
        return sorted(p.name for p in self.out.iterdir() if p.is_file())

    def test_ai_draft_saves_into_same_file_and_keeps_first_version(self):
        new = doc("고친 글")
        st, r = self.save(new, base_sha=_sha(self.draft))
        self.assertEqual((st, r["name"], r["where"], r["own"]), (200, "초안.hwpx", "outputs", True))
        self.assertEqual(self.names(), ["초안.hwpx"])
        self.assertEqual((self.out / "초안.hwpx").read_bytes(), new)
        st, v = self.req("GET", "/api/hwpedit/versions?output=" + quote("초안.hwpx"))
        self.assertEqual((v["doc"], [x["note"] for x in v["versions"]]), (r["doc"], ["", "고치기 전"]))
        st, old = self.raw(f"/api/hwpedit/version?doc={r['doc']}&n=1")
        self.assertEqual(old, self.draft)

    def test_changed_elsewhere_is_not_overwritten(self):
        other = doc("한컴에서 고침")
        (self.out / "초안.hwpx").write_bytes(other)
        st, r = self.save(doc("앱에서 고침"), base_sha=_sha(self.draft))
        self.assertEqual((st, r["changed"]), (409, True))
        self.assertEqual((self.out / "초안.hwpx").read_bytes(), other)

    def test_not_sure_makes_a_copy(self):
        """연 때의 지문이 없으면(옛 화면·[사본으로 저장]) 그대로 두고 새 파일. 지워진 문서·형식이 다른 것도."""
        self.assertEqual(self.save(doc("하나"))[1]["name"], "초안_고침.hwpx")
        self.assertEqual((self.out / "초안.hwpx").read_bytes(), self.draft)
        st, r = self.req("POST", "/api/hwpedit/save", {"name": "초안.hwp", "output": "초안.hwpx", "data": b64(HWP), "base_sha": _sha(self.draft)})
        self.assertEqual(r["name"], "초안_고침.hwp")
        (self.out / "초안.hwpx").unlink()
        self.assertEqual(self.save(doc("둘"), base_sha=_sha(self.draft))[1]["name"], "초안_고침2.hwpx")

    def test_work_folder_original_still_kept(self):
        rel = "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx"
        st, r = self.req("POST", "/api/hwpedit/save", {"name": "2학기 협의회 회의록.hwpx", "path": rel, "output": "초안.hwpx",
                                                       "data": b64(doc("고침")), "base_sha": _sha(self.form)})
        self.assertEqual(r["name"], "2학기 협의회 회의록_고침.hwpx")
        self.assertEqual((self.root / rel).read_bytes(), self.form)
        self.assertEqual((self.out / "초안.hwpx").read_bytes(), self.draft)

    def test_outside_edit_kept_as_version(self):
        """앱이 저장한 _고침 파일을 한컴에서 고친 뒤 앱에서 다시 저장해도 한컴에서 고친 것이 판 기록에 남음."""
        rel = "2026학년도/과학과·협의회/2학기 협의회 회의록.hwpx"
        _, r = self.req("POST", "/api/hwpedit/save", {"name": "2학기 협의회 회의록.hwpx", "path": rel, "data": b64(doc("앱"))})
        hancom = doc("한컴에서 고침")
        put(self.root, r["path"], hancom)
        st, r2 = self.req("POST", "/api/hwpedit/save", {"name": r["name"], "path": r["path"], "doc": r["doc"], "data": b64(doc("다시 앱")), "base_sha": _sha(hancom)})
        self.assertEqual((st, r2["name"]), (200, r["name"]))
        st, v = self.req("GET", f"/api/hwpedit/versions?doc={r['doc']}")
        self.assertEqual([x["note"] for x in v["versions"]], ["", "고치기 전", ""])
        self.assertEqual(self.raw(f"/api/hwpedit/version?doc={r['doc']}&n=2")[1], hancom)

    def made_in(self, dir_):
        """앱에서 만들어 업무 폴더 dir_ 에 넣은 문서 → (경로, 문서 번호, 내용)"""
        data = doc("앱에서 만든 안내")
        _, r = self.req("POST", "/api/hwpedit/save", {"name": "안내.hwpx", "new": True, "data": b64(data)})
        st, p = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": dir_, "make": True})
        self.assertEqual(st, 200)
        return p["path"], r["doc"], data

    def reopen_doc(self, rel):
        return self.req("GET", "/api/hwpedit/versions?path=" + quote(rel))[1]["doc"]

    def test_own_form_is_still_a_form(self):
        """12-28: 앱에서 만들어 '서식' 폴더에 넣은 것도 다시 열어 채우면 서식은 그대로, 채운 글은 '만든 문서'에."""
        rel, _, data = self.made_in("교육연구부/서식")
        self.assertIsNone(self.reopen_doc(rel))
        st, r = self.req("POST", "/api/hwpedit/save", {"name": "안내.hwpx", "path": rel, "title": "김가온 안내", "data": b64(doc("김가온")), "base_sha": _sha(data), "auto": True})
        self.assertEqual((st, r["where"], r["name"]), (200, "outputs", "김가온 안내.hwpx"))
        self.assertEqual((self.root / rel).read_bytes(), data)

    def test_other_file_with_same_name_is_original(self):
        """12-28: 앱이 만든 문서 자리에 같은 이름의 다른 파일이 들어오면 원본으로 보고 '_고침' 으로."""
        rel, num, data = self.made_in("2026학년도/학급")
        self.assertEqual(self.reopen_doc(rel), num)   # 앱이 저장한 그대로면 이어 저장
        other = doc("다른 선생님이 준 안내")
        put(self.root, rel, other)
        self.assertIsNone(self.reopen_doc(rel))
        st, r = self.req("POST", "/api/hwpedit/save", {"name": "안내.hwpx", "path": rel, "data": b64(doc("고침")), "base_sha": _sha(other)})
        self.assertEqual((st, r["name"], (self.root / rel).read_bytes()), (200, "안내_고침.hwpx", other))
        self.assertIsNone(self.reopen_doc("../안내.hwpx"))

    def test_manual_save_after_autosave_is_kept(self):
        """12-28 점검 33: 자동 저장한 내용을 그대로 직접 저장하면 '직접 저장' 판이 됨 (자동 판은 30개만 남으므로). 거꾸로는 그대로."""
        data = b64(doc("안내"))
        _, r = self.req("POST", "/api/hwpedit/save", {"name": "안내.hwpx", "new": True, "data": data, "auto": True})
        auto = lambda: [v["auto"] for v in self.req("GET", f"/api/hwpedit/versions?doc={r['doc']}")[1]["versions"]]
        self.assertEqual(auto(), [True])
        for kw in ({}, {"auto": True}):
            self.assertEqual(self.req("POST", "/api/hwpedit/save", {"name": "안내.hwpx", "doc": r["doc"], "data": data, "base_sha": r["sha"], **kw})[0], 200)
            self.assertEqual(auto(), [False])

    def test_deleted_doc_versions_do_not_mix(self):
        """12-28 점검 72: 지운 문서와 같은 이름으로 새 문서를 만들면 판 기록이 섞이지 않음."""
        _, old = self.req("POST", "/api/hwpedit/save", {"name": "월간 계획.hwpx", "new": True, "data": b64(doc("지난달"))})
        (self.out / old["name"]).unlink()
        _, new = self.req("POST", "/api/hwpedit/save", {"name": "월간 계획.hwpx", "new": True, "data": b64(doc("이번 달"))})
        self.assertEqual(new["name"], old["name"])
        _, v = self.req("GET", "/api/hwpedit/versions?output=" + quote(new["name"]))
        self.assertEqual((v["doc"], len(v["versions"])), (new["doc"], 1))
        # 제목을 치다 자동 저장된 뒤 파일 이름이 지운 문서와 같아질 때도 (3차 점검 3)
        (self.out / new["name"]).unlink()
        _, a = self.req("POST", "/api/hwpedit/save", {"name": "월간.hwpx", "new": True, "data": b64(doc("다음"))})
        _, b = self.req("POST", "/api/hwpedit/save", {"name": "월간 계획.hwpx", "doc": a["doc"], "base_sha": a["sha"], "data": b64(doc("다음 달"))})
        _, v = self.req("GET", "/api/hwpedit/versions?output=" + quote(b["name"]))
        self.assertEqual((b["name"], v["doc"], len(v["versions"])), ("월간 계획.hwpx", a["doc"], 2))
        metas = [json.loads(p.read_text(encoding="utf-8")) for p in Path(self.env.config.data_dir).glob("hwpedit_versions/*/meta.json")]
        self.assertEqual(sum(m["rel"] == b["name"] and not m.get("gone") for m in metas), 1)   # 옛 기록은 이름으로 찾지 않음

    def test_blocked_save_leaves_no_tmp_file(self):
        """12-28 점검 39: 다른 프로그램이 잡고 있어 저장하지 못하면 '.tmp' 파일을 남기지 않음."""
        real = os.replace

        def locked(src, dst):
            if Path(dst).name == "초안.hwpx":
                raise PermissionError(13, "잠김")
            return real(src, dst)
        with mock.patch("desk.hwpown.os.replace", side_effect=locked):
            st, _ = self.save(doc("고친 글"), base_sha=_sha(self.draft))
        self.assertNotEqual(st, 200)
        self.assertEqual(self.names(), ["초안.hwpx"])
        self.assertEqual((self.out / "초안.hwpx").read_bytes(), self.draft)

    def test_reopened_new_doc_keeps_its_name(self):
        """'제목 (2).hwpx' 를 다시 열어 저장해도 이름이 '제목 (2) (2)' 로 바뀌지 않음."""
        for _ in range(2):
            _, r = self.req("POST", "/api/hwpedit/save", {"name": "안내.hwpx", "new": True, "data": b64(doc("안내"))})
        self.assertEqual(r["name"], "안내 (2).hwpx")
        _, r2 = self.req("POST", "/api/hwpedit/save", {"name": "안내 (2).hwpx", "output": "안내 (2).hwpx", "doc": r["doc"], "base_sha": r["sha"], "data": b64(doc("고침"))})
        self.assertEqual(r2["name"], "안내 (2).hwpx")


class OwnXlsxTests(HwpEditBase):
    def setUp(self):
        super().setUp()
        self.out = Path(self.env.config.data_dir) / "documents"
        self.out.mkdir(parents=True, exist_ok=True)
        self.p = self.out / "예산.xlsx"
        self.p.write_bytes(xlsxedit.write_blank([{"name": "표", "rows": [["항목", "10"]]}]))

    def cell(self, p=None):
        return xlsxedit.read_editable((p or self.p).read_bytes())[0]["rows"][0][1]

    def save(self, v, sha, **kw):
        return self.req("POST", "/api/xlsxedit/save", {"source": "output", "output": "예산.xlsx", "name": "예산.xlsx", "base_sha": sha,
                                                       "diffs": [{"part": "xl/worksheets/sheet1.xml", "r": 0, "c": 1, "v": v}], **kw})

    def test_made_xlsx_in_place_versions_and_restore(self):
        q = "?output=" + quote("예산.xlsx")
        _, f = self.req("GET", "/api/xlsxedit/file" + q)
        st, r = self.save("20", f["sha"])
        self.assertEqual((st, r["saved_as"], r["in_place"], self.cell()), (200, "예산.xlsx", True, "20"))
        self.assertEqual([p.name for p in self.out.glob("*.xlsx")], ["예산.xlsx"])
        _, v = self.req("GET", "/api/xlsxedit/versions" + q)
        self.assertEqual(len(v["versions"]), 1)
        self.assertEqual(self.req("POST", "/api/xlsxedit/restore", {"output": "예산.xlsx", "id": v["versions"][0]["id"]})[0], 200)
        self.assertEqual(self.cell(), "10")
        self.assertEqual(self.save("30", r["sha"])[0], 409)   # 그 사이 바뀐 파일은 덮지 않음
        self.assertEqual(self.req("POST", "/api/xlsxedit/restore", {"output": "../x.xlsx", "id": v["versions"][0]["id"]})[0], 404)

    def test_copy_and_unknown_make_new_file(self):
        _, f = self.req("GET", "/api/xlsxedit/file?output=" + quote("예산.xlsx"))
        self.assertEqual(self.save("20", f["sha"], as_copy=True)[1]["saved_as"], "예산_고침.xlsx")
        self.assertEqual(self.save("20", "")[1]["saved_as"], "예산_고침2.xlsx")
        self.assertEqual(self.cell(), "10")

    def test_new_xlsx_tab_does_not_overwrite_other_window(self):
        """12-27: 새 엑셀을 저장한 탭에서 다시 저장할 때도 다른 창이 고친 것은 덮지 않고, 옛 내용은 판 기록에."""
        def blank(v, **kw):
            return self.req("POST", "/api/xlsxedit/save", {"source": "blank", "name": "새 표.xlsx", "sheets": [{"name": "표", "rows": [["항목", v]]}], **kw})
        new = self.out / "새 표.xlsx"
        q = "?output=" + quote("새 표.xlsx")
        _, r = blank("1")
        st, r2 = blank("2", target_output="새 표.xlsx", base_sha=r["sha"])
        self.assertEqual((st, r2["saved_as"], r2["in_place"], self.cell(new)), (200, "새 표.xlsx", True, "2"))
        self.assertEqual(len(self.req("GET", "/api/xlsxedit/versions" + q)[1]["versions"]), 1)
        st, _ = self.save("둘째 창", r2["sha"], output="새 표.xlsx", name="새 표.xlsx")
        self.assertEqual((st, self.cell(new)), (200, "둘째 창"))
        for sha in (r2["sha"], ""):
            self.assertEqual(blank("3", target_output="새 표.xlsx", base_sha=sha)[0], 409)
        self.assertEqual(self.cell(new), "둘째 창")
        st, c = blank("3", target_output="새 표.xlsx", base_sha=r2["sha"], as_copy=True)
        self.assertEqual((st, c["saved_as"], self.cell(new)), (200, "새 표_2.xlsx", "둘째 창"))
        new.unlink()   # 지운 파일은 같은 이름으로 다시 만듦
        self.assertEqual(blank("4", target_output="새 표.xlsx", base_sha=r2["sha"])[1]["saved_as"], "새 표.xlsx")

    def test_renamed_title_renames_new_xlsx(self):
        """12-28 점검 15: 저장한 새 엑셀의 이름 칸을 고치고 다시 저장하면 파일 이름이 바뀌고 판 기록도 따라감. 잠겨 있으면 내용만 저장하고 알림."""
        def blank(v, name, **kw):
            return self.req("POST", "/api/xlsxedit/save", {"source": "blank", "name": name, "sheets": [{"name": "표", "rows": [["항목", v]]}], **kw})[1]
        r = blank("1", "새 엑셀.xlsx")
        r2 = blank("2", "학급 명단.xlsx", target_output=r["saved_as"], base_sha=r["sha"], rename=True)
        self.assertEqual((r2["saved_as"], r2["renamed_from"]), ("학급 명단.xlsx", "새 엑셀.xlsx"))
        self.assertFalse((self.out / "새 엑셀.xlsx").exists())
        self.assertEqual(self.cell(self.out / "학급 명단.xlsx"), "2")
        vers = lambda n: len(self.req("GET", "/api/xlsxedit/versions?output=" + quote(n))[1]["versions"])
        self.assertEqual((vers("학급 명단.xlsx"), vers("새 엑셀.xlsx")), (1, 1))   # 옛 이름으로 연 다른 창도 같은 기록을 봄
        with mock.patch("pathlib.Path.rename", side_effect=PermissionError(13, "잠김")):
            r3 = blank("3", "명단.xlsx", target_output=r2["saved_as"], base_sha=r2["sha"], rename=True)
        self.assertEqual((r3["saved_as"], r3["rename_failed"], self.cell(self.out / "학급 명단.xlsx")), ("학급 명단.xlsx", True, "3"))

    def test_other_window_follows_renamed_xlsx(self):
        """12-28 3차 점검 7: 두 창 가운데 하나가 이름을 바꿔 저장해도 다른 창의 저장·사본·받기가 됨. 지운 파일이면 연 때의 내용으로 사본·받기."""
        def blank(v, name, **kw):
            return self.req("POST", "/api/xlsxedit/save", {"source": "blank", "name": name, "sheets": [{"name": "표", "rows": [["항목", v]]}], **kw})[1]
        r = blank("1", "새 엑셀.xlsx")
        opened = self.req("GET", "/api/xlsxedit/file?output=" + quote(r["saved_as"]))[1]
        r2 = blank("1", "명단.xlsx", target_output=r["saved_as"], base_sha=r["sha"], rename=True)
        old = {"output": "새 엑셀.xlsx", "name": "새 엑셀.xlsx"}
        st, two = self.save("둘째 창", r2["sha"], **old)
        self.assertEqual((st, two["saved_as"], self.cell(self.out / "명단.xlsx")), (200, "명단.xlsx", "둘째 창"))
        self.assertFalse((self.out / "새 엑셀.xlsx").exists())
        self.assertEqual(self.save("셋째", opened["sha"], **old)[0], 200 if opened["sha"] == two["sha"] else 409)   # 내용이 바뀌었으면 묻기
        st, c = self.save("셋째", opened["sha"], as_copy=True, **old)
        self.assertEqual((st, self.cell(self.out / c["saved_as"]), self.cell(self.out / "명단.xlsx")), (200, "셋째", "둘째 창"))
        self.assertEqual(self.req("GET", "/api/xlsxedit/file?output=" + quote("새 엑셀.xlsx"))[1]["output"], "명단.xlsx")   # [다시 열기]
        (self.out / "명단.xlsx").unlink()
        st, e = self.save("넷째", opened["sha"], **old)
        self.assertEqual((st, "그 자리에 없어요" in e["error"]), (404, True))
        self.assertEqual(self.save("넷째", opened["sha"], as_copy=True, **old)[0], 200)

    def test_locked_xlsx_is_not_told_as_changed(self):
        """12-28 점검 20: 엑셀에서 열어 둔 파일은 '바뀐 파일'과 다르게 알림(화면이 고친 것을 버리는 단추를 안 보이게)."""
        r = self.save("20", self.req("GET", "/api/xlsxedit/file?output=" + quote("예산.xlsx"))[1]["sha"])[1]
        real = os.replace

        def locked(src, dst):
            if Path(dst).name == r["saved_as"]:
                raise PermissionError(13, "Permission denied")
            return real(src, dst)
        with mock.patch("desk.api.xlsxedit.os.replace", side_effect=locked):
            st, e = self.save("21", r["sha"])
        self.assertEqual((st, e.get("locked")), (409, True))
        st, e = self.save("21", "다른지문")
        self.assertEqual((st, e.get("locked")), (409, None))


if __name__ == "__main__":
    unittest.main()
