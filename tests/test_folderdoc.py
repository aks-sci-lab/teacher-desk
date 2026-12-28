"""문서 작성(desk/folderdoc.py) 시험: 폴더 색인(누를 때만)·관련 파일 찾기·참고 자료 줄이기·문서 만들기·API."""
import base64
import os
import time
import unittest
import unittest.mock
from datetime import date
from pathlib import Path
from urllib.parse import quote

from desk import folderdoc, formfill
from desk import docs
from desk.docwrite import docx_bytes
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env
from tests.test_formfill import ROWS, build_hwp, section

FAKE = [{"number": 1, "name": "가짜하나"}, {"number": 2, "name": "가짜두리"}]


def make_folder(root):
    (root / "협의회").mkdir()
    (root / "협의회" / "1학기 과학과 협의회 회의록.docx").write_bytes(docx_bytes(
        "# 1학기 과학과 협의회 회의록\n- 일시: 2026. 4. 8. 15:00\n- 장소: 과학실 1\n"
        "- 수행평가 비율 40% 로 결정\n- 가짜하나 학생 실험 보조 선정\n그 밖의 잡담 줄입니다"))
    (root / "협의회" / "2학기 과학과 협의회 계획.txt").write_text(
        "2학기 과학과 협의회는 10월 15일 과학실 2 에서 연다.\n참석 대상: 과학과 교사 5명\n안건: 수행평가 기준", encoding="utf-8")
    (root / "급식 안내.txt").write_text("11월 급식 식단표 안내입니다. 알레르기 표시 확인", encoding="utf-8")
    (root / "~$잠김.docx").write_bytes(b"x")
    (root / "깨진.hwp").write_bytes(b"not hwp")


class FolderDocTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.env.db.replace_students(FAKE)
        self.folder = Path(self.env.tmp.name) / "work"
        self.folder.mkdir()
        make_folder(self.folder)
        self.out = Path(self.env.tmp.name) / "out"

    def tearDown(self):
        self.env.close()

    def test_index_skips_unchanged_and_removes_deleted(self):
        db = self.env.db
        st = folderdoc.index_folder(db, self.folder)
        self.assertEqual((st["files"], st["new"], st["errors"]), (4, 4, 1))   # 잠금 파일은 건너뜀
        st = folderdoc.index_folder(db, self.folder)
        self.assertEqual((st["new"], st["unchanged"]), (0, 4))
        (self.folder / "급식 안내.txt").unlink()
        st = folderdoc.index_folder(db, self.folder)
        self.assertEqual(st["removed"], 1)
        self.assertEqual(folderdoc.counts(db)["files"], 3)

    def test_old_docs_names_only_and_limit_count(self):
        """선생님 2026-12-08 "전체는 2191 인데 왜 읽는게 계속 올라가?": 오래된 문서는 이름만, 3000 상한에 안 셈, 넘친 수는 알려 줌."""
        db = self.env.db
        old = self.folder / "오래된 문서" / "2019학년도"
        old.mkdir(parents=True)
        (old / "옛 회의록.txt").write_text("옛 회의 내용", encoding="utf-8")
        y = folderdoc.school_year() - 3
        (self.folder / f"{y}학년도").mkdir()
        (self.folder / f"{y}학년도" / "삼년 전 계획.txt").write_text("삼년 전", encoding="utf-8")
        with unittest.mock.patch.object(folderdoc, "MAX_FILES", 2):
            st = folderdoc.index_folder(db, self.folder)
        self.assertEqual(st["old_names"], 2)          # 오래된 문서 두 개는 이름만
        self.assertEqual(st["over"], 2)               # 지금 문서 4개 중 2개는 상한에 걸림
        self.assertTrue(st["limit"])
        row = db.one("SELECT text, hash FROM folder_files WHERE path = ?", ("오래된 문서/2019학년도/옛 회의록.txt",))
        self.assertEqual((row["text"], row["hash"]), ("", None))
        st = folderdoc.index_folder(db, self.folder)
        self.assertEqual((st["over"], st["old_names"], st["limit"]), (0, 0, False))   # 이름만 올린 것은 다시 안 함
        self.assertEqual(folderdoc.counts(db)["files"], 6)

    def test_empty_files_counted_apart_from_errors(self):
        """선생님 2026-12-08 사진 '읽지 못한 파일 102개': 글자 없는 파일(스캔 PDF·빈 파일)은 오류 목록 말고 수만."""
        (self.folder / "빈 메모.txt").write_text("   ", encoding="utf-8")
        st = folderdoc.index_folder(self.env.db, self.folder)
        self.assertEqual((st["empty"], st["errors"]), (1, 1))      # 빈 메모 → empty, 깨진.hwp → errors
        self.assertEqual([f["path"] for f in st["error_files"]], ["깨진.hwp"])

    def test_index_with_summary_and_stop(self):
        calls = []
        st = folderdoc.index_folder(self.env.db, self.folder, summarize=lambda rel, t: calls.append(rel) or f"요약 {rel}")
        self.assertEqual(st["summarized"], 3)      # 못 읽은 파일은 요약 안 함
        st = folderdoc.index_folder(self.env.db, self.folder, summarize=lambda rel, t: calls.append(rel))
        self.assertEqual(st["summarized"], 0)      # 이미 요약된 파일은 다시 안 함
        st = folderdoc.index_folder(self.env.db, self.folder, stop=lambda: True)
        self.assertTrue(st["stopped"])

    def test_failed_summary_not_counted(self):
        st = folderdoc.index_folder(self.env.db, self.folder, summarize=lambda rel, t: None)
        self.assertEqual(st["summarized"], 0)      # 0.6.55 실패한(빈) 요약은 요약 수에 넣지 않음

    def test_index_ai_stops_after_repeated_failures_with_external_ai(self):
        """0.6.55 CLI 로그인 풀림처럼 모든 파일 요약이 실패하면 조용히 건너뛰지 않고 까닭을 보이며 멈춤.
        외부(CLI)일 때는 LM Studio 주소 검사를 하지 않음 (채팅창과 같게)."""
        from unittest import mock
        from desk import ai
        self.env.config.values.update({"folderdoc_folder": str(self.folder), "ai_enabled": True,
                                       "ai_work_provider": "claude_cli"})
        job = folderdoc.Job(self.env.db, self.env.config, self.out)
        calls = []

        def fail(*a, **k):
            calls.append(1)
            raise ai.AIError("Claude Code CLI 가 답하지 못했습니다 (종료 코드 1). 로그인을 확인하세요.")
        with mock.patch.object(ai, "summarize_item", fail), mock.patch.object(ai, "check_local") as local:
            job.start_index(with_ai=True)
            job.thread.join(10)
            local.assert_not_called()
        st = job.status()
        self.assertEqual(len(calls), folderdoc.SUMMARY_FAIL_STOP)
        self.assertEqual(st["failed"], "index")
        self.assertIn("잇달아 실패", st["error"])
        self.assertIn("로그인을 확인", st["error"])

    def test_broken_file_skipped_and_resume(self):
        """0.6.49 깨진 hwpx(ParseError)·암호 hwpx·빈 파일 하나 때문에 색인 전체가 멈추지 않고, 다시 누르면 이어서."""
        import io, zipfile
        def hwpx(section, manifest=None):
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as z:
                z.writestr("Contents/section0.xml", section)
                if manifest:
                    z.writestr("META-INF/manifest.xml", manifest)
            return buf.getvalue()
        (self.folder / "가_깨진.hwpx").write_bytes(hwpx("<s><p><t>열린 태그만"))
        (self.folder / "나_암호.hwpx").write_bytes(hwpx(b"\x93\x11garbage", "<m><encryption-data/></m>"))
        (self.folder / "다_빈파일.hwpx").write_bytes(b"")
        calls = []
        st = folderdoc.index_folder(self.env.db, self.folder, summarize=lambda rel, t: calls.append(rel) or "요약")
        self.assertEqual(st["files"], 7)
        self.assertEqual(st["errors"], 4)          # 원래 못 읽는 파일 1 + 새 3
        errs = {f["path"]: f["error"] for f in st["error_files"]}
        self.assertIn("ParseError", errs["가_깨진.hwpx"])
        self.assertIn("암호", errs["나_암호.hwpx"])
        self.assertIn("비어", errs["다_빈파일.hwpx"])
        self.assertEqual(len(calls), 3)            # 뒤의 정상 파일도 요약됨
        # 요약하다 예상 못 한 오류가 나도 그 파일만 건너뜀
        self.env.db.execute("UPDATE folder_files SET summary = NULL")
        st = folderdoc.index_folder(self.env.db, self.folder, summarize=lambda rel, t: 1 / 0)
        self.assertEqual(st["summarized"], 0)
        # 다시 누르면 이미 읽은 파일은 다시 읽지 않음
        st = folderdoc.index_folder(self.env.db, self.folder)
        self.assertEqual((st["new"], st["unchanged"]), (0, 7))

    def test_big_file_with_pictures_is_read(self):
        """0.6.60 그림 때문에 50MB 가 넘는 hwpx·docx 도 글만 읽음 (통째로 메모리에 올리지 않음).
        예전 크기 한도로 건너뛴 기록은 다시 읽어 봄."""
        import io, os, zipfile
        from desk import docs
        pic = os.urandom(55 * 1024 * 1024)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
            z.writestr("Contents/section0.xml", '<s xmlns:hp="urn:hp"><hp:p><hp:t>사진 많은 체험학습 보고서</hp:t></hp:p></s>')
            z.writestr("BinData/image1.jpg", pic)
        (self.folder / "큰 보고서.hwpx").write_bytes(buf.getvalue())
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
            z.writestr("word/document.xml", docx_bytes_xml("사진 많은 워드 문서"))
            z.writestr("word/media/image1.jpg", pic)
        (self.folder / "큰 워드.docx").write_bytes(buf.getvalue())
        del pic, buf
        folderdoc.index_folder(self.env.db, self.folder)
        self.env.db.execute("UPDATE folder_files SET text = '', error = '30MB 넘는 동기화 파일이라 읽지 않음' "
                            "WHERE path = '큰 보고서.hwpx'")
        st = folderdoc.index_folder(self.env.db, self.folder)
        self.assertEqual(st["new"], 1)     # 예전 한도로 건너뛴 파일은 다시 읽음
        rows = {r["path"]: r for r in self.env.db.query("SELECT path, text, error FROM folder_files")}
        self.assertIn("체험학습 보고서", rows["큰 보고서.hwpx"]["text"])
        self.assertIsNone(rows["큰 보고서.hwpx"]["error"])
        self.assertIn("워드 문서", rows["큰 워드.docx"]["text"])
        with unittest.mock.patch.object(docs, "FILE_MAX_BYTES", 1024):
            with self.assertRaises(docs.DocError):
                docs.read_document(self.folder / "큰 보고서.hwpx")

    def test_search_ranks_related_files(self):
        folderdoc.index_folder(self.env.db, self.folder)
        found = folderdoc.search(self.env.db, "2학기 과학과 협의회 회의록 작성")
        self.assertEqual({Path(f["path"]).stem for f in found[:2]},
                         {"1학기 과학과 협의회 회의록", "2학기 과학과 협의회 계획"})
        self.assertNotIn("급식 안내.txt", [f["path"] for f in found[:2]])
        self.assertEqual(folderdoc.search(self.env.db, ""), [])

    def test_compact_materials_short_relevant_masked(self):
        db = self.env.db
        folderdoc.index_folder(db, self.folder)
        paths = [f["path"] for f in folderdoc.search(db, "과학과 협의회")[:2]]
        m = folderdoc.compact_materials(db, paths, "과학과 협의회 수행평가", ["가짜하나"])
        self.assertLessEqual(len(m), folderdoc.COMPACT_CHARS + 40)
        self.assertIn("40%", m)
        self.assertIn("10월 15일", m)
        self.assertNotIn("가짜하나", m)
        self.assertNotIn("잡담", m)

    def test_make_document_new_hwpx_masks_names(self):
        db = self.env.db
        folderdoc.index_folder(db, self.folder)
        sent = []

        def ask(prompt, system, max_tokens):
            sent.append(prompt)
            return "# 2학기 과학과 협의회 회의록\n- 일시: 2026. 10. 15.\n- 가짜두리 학생 발표"
        paths = ["협의회/2학기 과학과 협의회 계획.txt", "협의회/1학기 과학과 협의회 회의록.docx"]
        res = folderdoc.make_document(db, self.env.config, "2학기 과학과 협의회 회의록", paths,
                                      out_dir=self.out, ask=ask, today=date(2026, 11, 16))
        self.assertNotIn("가짜하나", sent[0])
        self.assertTrue(res["file"].endswith(".hwpx"))      # 0.6.92 새 초안은 한글만
        self.assertTrue(res["file"].startswith("2학기_과학과_협의회_회의록_") or res["file"].startswith("2학기 과학과 협의회 회의록_"), res["file"])   # AI 첫 제목 줄
        text = docs.hwpx_text((self.out / res["file"]).read_bytes())
        self.assertIn("2026. 10. 15.", text)
        self.assertNotIn("가짜두리", text)           # AI 답에 이름이 나와도 가림
        self.assertNotIn("참고한 파일", text)        # 12-10 어-8: 참고 목록·'AI 초안' 줄은 문서 밖으로
        self.assertNotIn("AI 로 만든 초안", text)
        self.assertEqual(res["refs"], paths)
        self.assertEqual(folderdoc.list_outputs(self.out)[0]["name"], res["file"])

    def test_gian_task_uses_gian_shape(self):
        """12-10 점검 부장 어-1: '기안문'을 시키면 기안문 모양으로 시키고, 들여쓴 '가.' 줄과 '끝.' 이 문서에 남음."""
        db = self.env.db
        folderdoc.index_folder(db, self.folder)
        sent = []

        def ask(prompt, system, max_tokens):
            sent.append(prompt)
            return "# 2학기 협의회 운영 계획\n수신  내부결재\n1. 협의회를 아래와 같이 운영하고자 합니다.\n  가. 일시: 2026.10.15."
        res = folderdoc.make_document(db, self.env.config, "2학기 협의회 운영 기안문", ["협의회/2학기 과학과 협의회 계획.txt"],
                                      out_dir=self.out, ask=ask, today=date(2026, 11, 16))
        self.assertIn("[기안문 작성]", sent[0])
        self.assertTrue(res["file"].startswith("2학기_협의회_운영_계획_"), res["file"])
        text = docs.hwpx_text((self.out / res["file"]).read_bytes())
        self.assertIn("제목  2학기 협의회 운영 계획", text)
        self.assertIn("  가. 일시: 2026. 10. 15.  끝.", text)

    def test_make_document_fills_hwp_form(self):
        db = self.env.db
        folderdoc.index_folder(db, self.folder)
        form = ("서식.hwp", build_hwp(section(ROWS)))
        ids = {x["label"]: x["id"] for x in formfill.Form(*form).fields()}
        ans = f"{ids['일시']}: 2026. 10. 15.(목) 15:00\n{ids['장소']}: 과학실 2\n{ids['협의내용']}: 수행평가 기준 확정"
        res = folderdoc.make_document(db, self.env.config, "2학기 협의록", ["협의회/2학기 과학과 협의회 계획.txt"],
                                      form=form, out_dir=self.out, ask=lambda *a: ans)
        self.assertTrue(res["file"].endswith(".hwp"))
        self.assertEqual(len(res["filled"]), 3)
        text = formfill.Form(res["file"], (self.out / res["file"]).read_bytes()).text()
        self.assertIn("과학실 2", text)
        self.assertIn("2025학년도 과학과 협의록", text)    # 고르지 않은 제목은 그대로
        with self.assertRaises(folderdoc.FolderDocError):
            folderdoc.make_document(db, self.env.config, "x", ["a"], form=form, out_dir=self.out, ask=lambda *a: "모르겠어요")

    def test_output_path_blocks_escape(self):
        self.out.mkdir()
        (self.out / "a.docx").write_bytes(b"x")
        self.assertEqual(folderdoc.output_path(self.out, "a.docx").name, "a.docx")
        for bad in ("../desk.db", "..\\x.docx", ".hidden.docx", "", "없음.docx"):
            with self.assertRaises(folderdoc.FolderDocError):
                folderdoc.output_path(self.out, bad)


class FolderDocApiTests(ApiBase):
    def wait_idle(self):
        for _ in range(100):
            st = self.req("GET", "/api/folderdoc")[1]
            if not st["job"]["running"]:
                return st
            time.sleep(0.05)
        self.fail("작업이 끝나지 않음")

    def test_index_with_ai_also_resummarizes_old(self):
        """0.6.55 '예전 모양 요약도 다시' 체크 칸을 없애고, AI 요약을 켜면 함께."""
        seen = []
        self.app.folderdoc.start_index = lambda with_ai=False, on_done=None, resummarize=False, confirm=False: seen.append((with_ai, resummarize))
        self.env.config.values["folderdoc_folder"] = self.env.tmp.name
        self.assertEqual(self.req("POST", "/api/folderdoc/index", {"ai": True})[0], 200)
        self.assertEqual(self.req("POST", "/api/folderdoc/index", {})[0], 200)
        self.assertEqual(seen, [(True, True), (False, False)])

    def test_form_from_unindexed_form_folder_file(self):
        """0.6.55 '양식' 폴더 서식은 색인 없이도 [📄 양식 폴더에서]로 서식이 됨 (업무 폴더 밖·다른 형식은 막음)."""
        folder = Path(self.env.tmp.name) / "work2"
        (folder / "양식").mkdir(parents=True)
        (folder / "양식" / "회의록 양식.docx").write_bytes(docx_bytes("# 회의록\n- 일시: {{일시}}"))
        (folder / "메모.txt").write_text("x", encoding="utf-8")
        self.env.config.values["folderdoc_folder"] = str(folder)
        code, r = self.req("POST", "/api/folderdoc/form-from-file", {"path": "양식/회의록 양식.docx"})
        self.assertEqual(code, 200, r)
        self.assertEqual(self.req("GET", "/api/folderdoc")[1]["form"]["name"], "회의록 양식.docx")
        self.assertEqual(self.req("POST", "/api/folderdoc/form-from-file", {"path": "메모.txt"})[0], 400)
        self.assertEqual(self.req("POST", "/api/folderdoc/form-from-file", {"path": "../work/x.docx"})[0], 404)

    def test_fileorg_folder_list_saved_without_preview(self):
        code, r = self.req("POST", "/api/fileorg/ai-settings", {"folders": "협의회: 협의회, 회의록\n행사: 체험", "by_year": False})
        self.assertEqual(code, 200, r)
        self.assertTrue(r["saved"])
        self.assertFalse(r["by_year"])
        self.assertIn("행사: 체험", self.req("GET", "/api/fileorg")[1]["ai"]["folders"])
        self.assertEqual(self.req("POST", "/api/fileorg/ai-settings", {"folders": "   "})[0], 400)
        self.assertEqual(self.req("POST", "/api/fileorg/ai-settings", {"folders": 3})[0], 400)

    def test_old_outputs_are_listed_and_searchable(self):
        """만든 문서가 20개를 넘어도 목록·찾기(Ctrl+K)에 나옴 (2026-12-24: 그 앞 문서를 앱 어디서도 못 찾았음)."""
        out = Path(self.env.config.data_dir) / "documents"
        out.mkdir(parents=True, exist_ok=True)
        for i in range(30):
            p = out / f"가정통신문 {i:02d}.hwpx"
            p.write_bytes(b"x")
            os.utime(p, (1_700_000_000 + i, 1_700_000_000 + i))
        self.assertEqual(len(self.req("GET", "/api/folderdoc")[1]["outputs"]), 30)
        self.assertEqual(len(self.req("GET", "/api/hwpedit/forms")[1]["outputs"]), 30)
        code, r = self.req("GET", "/api/folderdoc/search?q=" + quote("통신문 00"))   # 가장 오래된 것
        self.assertEqual(code, 200)
        self.assertEqual([o["name"] for o in r["outputs"]], ["가정통신문 00.hwpx"])
        self.assertEqual(self.req("GET", "/api/folderdoc/search?q=" + quote("없는문서"))[1]["outputs"], [])

    def test_index_only_when_pressed_then_search_and_form(self):
        folder = Path(self.env.tmp.name) / "work"
        folder.mkdir()
        make_folder(folder)
        st = self.req("GET", "/api/folderdoc")[1]
        self.assertEqual(st["index"]["files"], 0)          # 폴더를 골라도 자동으로 돌지 않음
        self.assertEqual(self.req("POST", "/api/folderdoc/index", {})[0], 400)   # 폴더 없음
        self.env.config.values["folderdoc_folder"] = str(folder)
        self.assertEqual(self.req("GET", "/api/folderdoc")[1]["index"]["files"], 0)
        self.assertEqual(self.req("POST", "/api/folderdoc/index", {"ai": True})[0], 400)   # AI 꺼져 있음
        self.assertEqual(self.req("POST", "/api/folderdoc/index", {})[0], 200)
        st = self.wait_idle()
        self.assertEqual(st["index"]["files"], 4)
        self.assertEqual(st["job"]["result"]["kind"], "index")
        code, r = self.req("GET", "/api/folderdoc/search?q=" + quote("과학과 협의회"))
        self.assertEqual(code, 200)
        self.assertTrue(r["files"])
        # 서식 올리기 → 미리보기 → 빼기
        data = base64.b64encode(build_hwp(section(ROWS))).decode()
        code, meta = self.req("POST", "/api/folderdoc/form", {"name": "서식.hwp", "data": data})
        self.assertEqual(code, 200)
        self.assertTrue(meta["preview"])
        self.assertEqual(self.req("GET", "/api/folderdoc")[1]["form"]["name"], "서식.hwp")
        self.assertEqual(self.req("POST", "/api/folderdoc/form", {"name": "x.hwp", "data": "!!"})[0], 400)
        self.assertEqual(self.req("DELETE", "/api/folderdoc/form")[0], 200)
        self.assertIsNone(self.req("GET", "/api/folderdoc")[1]["form"])
        # AI 가 꺼져 있으면 문서 만들기도 안 됨, 받기는 경로를 벗어나지 못함
        self.assertEqual(self.req("POST", "/api/folderdoc/draft", {"task": "회의록", "files": ["a"]})[0], 400)
        self.assertEqual(self.req("POST", "/api/folderdoc/draft", {"task": "회의록", "files": []})[0], 400)
        self.assertEqual(self.req("GET", "/api/folderdoc/output?name=..%2Fdesk.db")[0], 404)
        # 받기가 되는 형식은 모두 형식 이름이 있어야 함 (.xlsx 가 빠져 앱이 만든 엑셀 받기가 오류였음)
        from desk.api import files
        out = files._folderdoc_dir(self.app)
        out.mkdir(parents=True, exist_ok=True)
        for ext in (".docx", ".hwpx", ".hwp", ".xlsx"):
            (out / f"a{ext}").write_bytes(b"x")
            self.assertEqual(files.get_folderdoc_output(self.app, {"name": f"a{ext}"}, None)[0], 200, ext)


if __name__ == "__main__":
    unittest.main()


def docx_bytes_xml(text):
    return ('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            f'<w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>')
