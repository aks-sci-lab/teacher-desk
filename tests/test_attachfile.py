"""0.6.36 쿨메신저 첨부 자동 분류(업무 폴더/학년도/분류)·위치 표시·'양식' 폴더와 서식 추천 시험."""

import os
import time
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from desk import server
from desk.collect import item_file
from desk import attachfile, cloudsync, fileorg, folderdoc
from desk.extract import analyze
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env
from tests.tidy_dirs import make_category_dirs


class FakeAI:
    def __init__(self, answer):
        self.answer, self.prompts = answer, []

    def __call__(self, prompt, system, max_tokens):
        self.prompts.append(prompt)
        return self.answer


class FilerTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.env.db.replace_students([{"number": 1, "name": "가짜하나"}])
        tmp = Path(self.env.tmp.name)
        self.down, self.work = tmp / "받은파일", tmp / "업무"
        self.down.mkdir()
        self.work.mkdir()
        make_category_dirs(self.work)   # F-c: 선생님 분류 폴더가 이미 있는 업무 폴더 (없는 폴더는 만들지 않고 물음)
        self.env.config.values.update(folderdoc_folder=str(self.work), ai_enabled=True, tidy_use=True)
        self.org = fileorg.Organizer(self.env.db, self.env.config, tmp / "fo")
        self.ai = FakeAI("1: 행사·체험학습")
        self.filer = attachfile.Filer(self.env.db, self.env.config, self.org, ask_factory=lambda: self.ai,
                                      download_dir=lambda: self.down)
        body = "가짜하나 학생 체험학습 안내입니다 (첨부 파일: 수행평가 기준.hwp, 일정표.pdf)"
        self.iid = self.env.db.add_item("cool", "11월 일정", body, "2026-11-30 10:00:00", analyze(body))
        self.year = fileorg.school_year(time.time())

    def tearDown(self):
        self.env.close()

    def item(self):
        return self.env.db.one("SELECT id, title, ai_summary FROM items WHERE id = ?", (self.iid,))

    def test_files_by_word_then_ai_and_records_where(self):
        a, b, c = self.down / "수행평가 기준.hwp", self.down / "일정표.pdf", self.down / "신청서 양식.hwp"
        for p in (a, b, c):
            p.write_bytes(b"x")
        recs = self.filer.file([a, b, c], self.item())
        where = {r["name"]: (r["where"], r["how"]) for r in recs}
        self.assertEqual(where["수행평가 기준.hwp"], (f"{self.year}학년도/평가/수행평가 기준.hwp", "낱말"))
        self.assertEqual(where["신청서 양식.hwp"], (f"{self.year}학년도/양식/신청서 양식.hwp", "낱말"))
        # F1(정할 것 ④): AI 가 고른 자리는 바로 옮기지 않고 '받은 파일' 에서 정리 기다림
        self.assertEqual(where["일정표.pdf"], (f"{self.year}학년도/받은 파일/일정표.pdf", attachfile.PENDING))
        self.assertEqual({r["name"]: r["wait_for"] for r in recs}["일정표.pdf"], f"{self.year}학년도/행사·체험학습")   # F2: 실제 폴더 경로
        pend = self.env.db.one("SELECT src, dst FROM auto_tidy WHERE state = 'pending'")
        self.assertEqual((pend["src"], pend["dst"]), (f"{self.year}학년도/받은 파일/일정표.pdf",
                                                      f"{self.year}학년도/행사·체험학습/일정표.pdf"))
        self.assertFalse(a.exists())
        self.assertTrue((self.work / f"{self.year}학년도" / "평가" / "수행평가 기준.hwp").exists())
        self.assertEqual(len(self.ai.prompts), 1)                 # 낱말로 정한 것은 AI 에 묻지 않음
        self.assertIn("일정표.pdf", self.ai.prompts[0])
        self.assertNotIn("수행평가 기준", self.ai.prompts[0])
        self.assertEqual(len(attachfile.for_item(self.env.db, self.iid)), 3)
        self.assertEqual(self.filer.file([a], self.item()), [])  # 같은 파일은 두 번 옮기지 않음

    def test_unknown_goes_to_inbox_folder_and_never_overwrites(self):
        self.ai.answer = "1: 모름"
        (self.work / f"{self.year}학년도" / "받은 파일").mkdir(parents=True)
        (self.work / f"{self.year}학년도" / "받은 파일" / "메모.txt").write_bytes(b"old")
        p = self.down / "메모.txt"
        p.write_bytes(b"new")
        rec = self.filer.file([p], None)[0]
        self.assertEqual(rec["where"], f"{self.year}학년도/받은 파일/메모 (2).txt")
        self.assertEqual((self.work / f"{self.year}학년도" / "받은 파일" / "메모.txt").read_bytes(), b"old")
        self.env.config.values["tidy_use"] = False
        q = self.down / "다른.txt"
        q.write_bytes(b"x")
        self.assertEqual(self.filer.file([q], None), [])          # 끄면 옮기지 않음
        self.assertTrue(q.exists())

    def test_scan_only_new_settled_files_and_links_item(self):
        old = self.down / "예전 파일.hwp"
        old.write_bytes(b"x")
        self.assertEqual(self.filer.scan(), 0)                   # 처음: 켠 시각만 기록 (예전 파일은 그대로)
        since = self.env.db.get_meta(attachfile.START_META)
        os.utime(old, (since - 10, since - 10))
        new = self.down / "수행평가 기준_2026-12-01.hwp"          # 같은 이름이 있어 날짜가 붙은 파일
        new.write_bytes(b"y")
        busy = self.down / "받는중.hwp"
        busy.write_bytes(b"z")
        os.utime(new, (since + 5, since + 5))
        os.utime(busy, (since + 200, since + 200))
        self.assertEqual(self.filer.scan(now=since + 210), 1)    # 받는 중(2분 안)인 파일은 기다림
        self.assertTrue(old.exists() and busy.exists())
        rec = attachfile.for_item(self.env.db, self.iid)          # 쪽지 글의 첨부 이름으로 그 쪽지에 연결
        self.assertEqual(rec[0]["name"], "수행평가 기준_2026-12-01.hwp")

    def test_form_folder_first_and_old_default_upgraded(self):
        self.env.db.set_meta(fileorg.AI_META, {"folders": fileorg.OLD_EXAMPLE_AI_FOLDERS})
        self.assertTrue(self.org.ai_settings()["folders"].startswith("양식:"))
        folders = fileorg.parse_rules(fileorg.EXAMPLE_AI_FOLDERS)
        self.assertEqual(fileorg.match_folder("협의회 회의록 양식", folders), "양식")

    def test_same_name_again_paused_and_wildcards(self):
        a = self.down / "평가 안내.hwp"
        a.write_bytes(b"x")
        self.assertEqual(len(self.filer.file([a], self.item())), 1)
        a.write_bytes(b"new one")                                  # 옮긴 뒤 같은 이름으로 새로 받음
        rec = self.filer.file([a], self.item())
        self.assertEqual(rec[0]["where"], f"{self.year}학년도/평가/평가 안내 (2).hwp")
        b = self.down / "평가표.hwp"
        b.write_bytes(b"x")
        with patch.object(cloudsync, "paused", return_value=True):   # 다른 PC 가 쓰는 중: 옮기지 않음
            self.assertEqual(self.filer.file([b], None), [])
        self.assertTrue(b.exists())
        self.env.db.add_item("cool", "다른 쪽지", "(첨부 파일: 안내A1.hwp)", "2026-11-30 11:00:00", analyze("x"))
        self.assertIsNone(self.filer.find_item("안내_1.hwp"))        # _ 가 아무 글자로 읽히지 않음

    def test_turning_off_and_on_starts_from_then(self):
        self.filer.scan(now=1000)
        self.assertEqual(self.env.db.get_meta(attachfile.START_META), 1000)
        self.env.config.values["tidy_use"] = False
        self.filer.scan(now=2000)
        self.assertIsNone(self.env.db.get_meta(attachfile.START_META))
        self.env.config.values["tidy_use"] = True
        self.filer.scan(now=3000)
        self.assertEqual(self.env.db.get_meta(attachfile.START_META), 3000)

    def test_failed_move_is_retried_once_recorded(self):
        a = self.down / "평가 계획.hwp"
        a.write_bytes(b"x")
        real = attachfile.shutil.move
        with patch.object(attachfile.shutil, "move", side_effect=PermissionError(13, "쓰는 중")):
            self.assertEqual(self.filer.file([a], None)[0]["how"], attachfile.FAILED)
            self.assertEqual(self.filer.file([a], None), [])         # 같은 실패는 다시 기록하지 않음
        rec = self.filer.file([a], None)                               # 다음엔 옮김
        self.assertEqual(rec[0]["how"], "낱말")
        self.assertEqual(self.env.db.one("SELECT COUNT(*) n FROM attach_files")["n"], 1)
        self.assertIs(attachfile.shutil.move, real)

    def test_copy_done_but_source_locked_is_kept_once(self):
        a = self.down / "평가 기준표.hwp"
        a.write_bytes(b"abc")
        def copy_then_fail(src, dst):
            Path(dst).write_bytes(Path(src).read_bytes())
            raise PermissionError(13, "원본을 쓰는 중")
        with patch.object(attachfile.shutil, "move", side_effect=copy_then_fail):
            rec = self.filer.file([a], None)
            self.assertEqual(rec[0]["where"], f"{self.year}학년도/평가/평가 기준표.hwp")
            self.assertEqual(self.filer.file([a], None), [])          # 다시 복사하지 않음 ('(2)' 안 생김)
        self.assertEqual(len(list((self.work / f"{self.year}학년도" / "평가").iterdir())), 1)


class EdufineSaveTests(FilerTests):
    """0.6.114 에듀파인 [PC 저장] → 업무 폴더/에듀파인 받은 공문/ → 수신함 공문 + 학년도/분류 폴더."""

    def test_saved_document_goes_to_inbox_and_files_are_sorted(self):
        self.env.config.values.update(tidy_use=True)
        self.assertEqual(self.filer.scan_edufine(), 0)
        box = self.work / attachfile.EDU_DIR
        self.assertTrue(box.is_dir())                                   # PC 저장에서 고를 수 있게 미리 만듦
        sub = box / "공문1"                                              # 공문마다 폴더를 만들어도 됨
        sub.mkdir()
        body = sub / "(가짜고등학교-123 (본문) 가짜교육청 중등교육과) 2026학년도 수행평가 운영 안내.txt"
        body.write_text("가짜교육청\n제목 2026학년도 수행평가 운영 안내\n계획서를 12월 10일까지 제출하여 주시기 바랍니다.", encoding="utf-8")
        att = sub / "(가짜고등학교-123 (붙임1) 가짜교육청 중등교육과) 평가 계획서.hwp"
        att.write_bytes(b"x")
        new = box / "(가짜고등학교-999 (본문) 가짜교육청) 저장 중인 공문.txt"
        new.write_text("제목 저장 중", encoding="utf-8")
        old = time.time() - 120
        for p in (body, att):
            os.utime(p, (old, old))
        told = []
        self.filer.notify = lambda stats, reason: told.append((stats, reason))
        self.assertEqual(self.filer.scan_edufine(), 2)
        it = self.env.db.one("SELECT id, title, source, file_path FROM items WHERE source = 'edufine'")
        self.assertEqual(it["title"], "2026학년도 수행평가 운영 안내")
        recs = {r["name"]: r for r in attachfile.for_item(self.env.db, it["id"])}
        self.assertEqual(set(recs), {body.name, att.name})
        # 선생님 12-10 카드: 본문·붙임을 '<학년도> 공문모음/<제목>/' 한 폴더로 (없으면 만듦, 묻지 않음)
        want = attachfile.gongmun_dir(it["title"], datetime.fromtimestamp(old))
        self.assertTrue(want.endswith(" 공문모음/수행평가 운영 안내"), want)
        self.assertEqual({r["how"] for r in recs.values()}, {attachfile.GONGMUN})
        self.assertTrue((self.work / want / att.name).exists())
        self.assertTrue((self.work / want / body.name).exists())
        self.assertEqual(it["file_path"], recs[body.name]["path"])       # 수신함의 원본 열기는 옮긴 곳
        self.assertEqual(told, [({"items": 1, "new_ids": [it["id"]], "deadlines": 1}, "watch")])   # 텔레그램에도 (12-28 TG21)
        # 12-28 G12: 옮긴 공문의 원본이 열림. 정리 도우미로 또 옮겨도 따라가고, 업무 폴더 밖은 안 됨
        now_at = Path(it["file_path"])
        app = type("App", (), {"db": self.env.db, "config": self.env.config})
        r = server.open_attach_folder(app, {}, {"view": True}, self.env.db.one("SELECT id FROM attach_files WHERE name = ?", (body.name,))["id"])
        self.assertEqual((r["path"], r["viewable"]), (f"{want}/{body.name}", True))   # 색인 전이어도 앱에서 열림 (G13)
        self.assertTrue(self.env.db.one("SELECT 1 FROM folder_files WHERE path = ?", (r["path"],)))
        self.assertEqual(item_file(self.env.config, it["file_path"], self.env.db), now_at.resolve())
        moved = self.work / "다른 폴더" / now_at.name
        moved.parent.mkdir()
        now_at.rename(moved)
        self.env.db.execute("UPDATE attach_files SET path = ? WHERE name = ?", (str(moved), body.name))
        self.assertEqual(item_file(self.env.config, it["file_path"], self.env.db), moved.resolve())
        away = Path(self.env.tmp.name) / body.name
        moved.rename(away)
        self.env.db.execute("UPDATE attach_files SET path = ? WHERE name = ?", (str(away), body.name))
        self.assertIsNone(item_file(self.env.config, it["file_path"], self.env.db))
        self.assertFalse(sub.exists())                                   # 빈 폴더는 지움
        self.assertTrue(new.exists())                                    # 아직 저장 중인 공문은 기다림
        self.assertEqual(self.filer.scan_edufine(), 0)
        self.env.config.values.update(tidy_use=False)
        os.utime(new, (old, old))
        self.assertEqual(self.filer.scan_edufine(), 0)                   # 끄면 안 함
        self.assertTrue(new.exists())

    def test_gongmun_dir_name(self):
        g = attachfile.gongmun_dir
        self.assertEqual(g("[안내] 2026학년도 고교학점제 운영 결과 보고서 제출", datetime(2026, 12, 8)), "2026 공문모음/고교학점제 운영 결과 보고서 제출")
        self.assertEqual(g("(수정) [알림] 2027년 교육과정: 편성/안내?", datetime(2027, 2, 1)), "2026 공문모음/교육과정 편성 안내")   # 3월 전은 지난 학년도
        self.assertEqual(g("[안내]", datetime(2026, 5, 1)), "2026 공문모음/제목 없는 공문")

    def test_key(self):
        k = attachfile.edufine_key
        self.assertEqual(k("(한결고등학교-13551 (붙임2) 한결광역시교육청) 서식.hwp"), "한결고등학교-13551")
        # PC 저장 실제 이름(2026-12-04 학교 PC): '(번호 (본문)) 제목.odt' · '(번호 (첨부)) 이름.ozd' 와 다른 저장형식 둘
        self.assertEqual(k("(한결고등학교-15315 (본문)) 정기고사 운영 관련 물품.odt"), "한결고등학교-15315")
        self.assertEqual(k("(한결고등학교-15315 (첨부)) 지출품의서.ozd"), "한결고등학교-15315")
        self.assertEqual(k("발신부서명_제목 [테스트과-100 (본문)].pdf"), "테스트과-100")
        self.assertEqual(k("제목 (테스트과-100 (본문)).odt"), "테스트과-100")
        self.assertIsNone(k("그냥 파일.hwp"))

    def test_pc_save_odt_body_and_ozd_attachment(self):
        import zipfile
        self.env.config.values.update(tidy_use=True)
        box = self.work / attachfile.EDU_DIR
        box.mkdir()
        body = box / "(가짜고등학교-15315 (본문)) 정기고사 운영 관련 물품.odt"
        ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"'
        xml = (f'<office:document-content {ns}><office:body><office:text>'
               '<text:p>가짜고등학교</text:p><text:p>제목<text:s/>정기고사 운영 관련 물품 구입</text:p>'
               '<table:table><table:table-row><table:table-cell><text:p>품명</text:p></table:table-cell>'
               '<table:table-cell><text:p>시험지 봉투</text:p></table:table-cell></table:table-row></table:table>'
               '<text:p>12월 10일까지 제출</text:p></office:text></office:body></office:document-content>')
        with zipfile.ZipFile(body, "w") as z:
            z.writestr("mimetype", "application/vnd.oasis.opendocument.text")
            z.writestr("content.xml", xml)
        att = box / "(가짜고등학교-15315 (첨부)) 지출품의서.ozd"
        att.write_bytes(b"oz")
        old = time.time() - 120
        for p in (body, att):
            os.utime(p, (old, old))
        self.assertEqual(self.filer.scan_edufine(), 1)                   # .ozd 는 옮기지 않음 (선생님 "필요 없어")
        self.assertTrue(att.exists())
        it = self.env.db.one("SELECT id, title, body FROM items WHERE source = 'edufine'")
        self.assertEqual(it["title"], "정기고사 운영 관련 물품 구입")
        self.assertRegex(it["body"], r"품명\s+시험지 봉투")   # 표 칸은 한 줄로
        self.assertEqual({r["name"] for r in attachfile.for_item(self.env.db, it["id"])}, {body.name})
        self.assertEqual(self.filer.scan_edufine(), 0)


class FormSuggestTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        folderdoc.ensure_schema(self.env.db)
        old = time.mktime((2025, 10, 1, 0, 0, 0, 0, 0, -1))
        for path, text in (("2026학년도/양식/협의회 회의록 양식.hwp", "협의회 회의록 일시 장소 참석자"),
                           ("2025학년도/과학과·협의회/2학기 협의회 회의록.hwp", "협의회 회의록 수행평가"),
                           ("2025학년도/과학과·협의회/1학기 협의회 회의록.hwp", "협의회 회의록 실험")):
            self.env.db.execute("INSERT INTO folder_files(path, folder, text, mtime) VALUES(?,?,?,?)", (path, "x", text, old))

    def tearDown(self):
        self.env.close()

    def test_form_folder_is_suggested_but_not_the_work_category(self):
        r = folderdoc.search(self.env.db, "협의회 회의록 작성", detail=True)
        self.assertEqual(r["category"], "과학과·협의회")            # 양식 폴더는 업무 분류로 보지 않음
        self.assertEqual(r["form_suggest"]["path"], "2026학년도/양식/협의회 회의록 양식.hwp")
        self.assertTrue(r["form_suggest"]["form"])


class ItemApiTests(ApiBase):
    def test_item_shows_where_attachments_went(self):
        work = Path(self.env.tmp.name) / "업무"
        down = Path(self.env.tmp.name) / "받은파일"
        work.mkdir()
        down.mkdir()
        make_category_dirs(work)
        self.env.config.values.update(folderdoc_folder=str(work), tidy_use=True)
        iid = self.env.db.add_item("cool", "평가 안내", "본문 (첨부 파일: 수행평가.hwp)", "2026-11-30 10:00:00", analyze("본문"))
        (down / "수행평가.hwp").write_bytes(b"x")
        self.app.attach_filer.file([down / "수행평가.hwp"], {"id": iid, "title": "평가 안내"})
        code, it = self.req("GET", f"/api/items/{iid}")
        self.assertEqual(code, 200)
        f = it["attach_files"][0]
        self.assertTrue(f["where"].endswith("/평가/수행평가.hwp"))
        self.assertTrue(f["exists"])
        self.assertFalse(f["incoming"])                 # 정리된 자리
        self.assertEqual(self.req("POST", "/api/attach-files/999/open")[0], 404)

    def test_file_in_cool_folder_inside_work_folder_is_incoming(self):
        """업무 폴더 안 '쿨메신저 받은파일' 에 그대로 있는 첨부는 아직 저장 전(incoming) → 화면이 저장 칩을 띄움 (가상 교사 점검 378-2)."""
        work = Path(self.env.tmp.name) / "업무"
        cool = work / "쿨메신저 받은파일"
        cool.mkdir(parents=True)
        self.env.config.values.update(folderdoc_folder=str(work))
        iid = self.env.db.add_item("cool", "평가 안내", "본문 (첨부 파일: 수행평가.hwp)", "2026-11-30 10:00:00", analyze("본문"))
        (cool / "수행평가.hwp").write_bytes(b"x")
        attachfile.ensure_schema(self.env.db)
        self.env.db.execute("INSERT INTO attach_files(item_id, name, path, category, how, at) VALUES(?, '수행평가.hwp', ?, '', '받은 파일', '2026-11-30 10:01')",
                            (iid, str(cool / "수행평가.hwp")))
        code, it = self.req("GET", f"/api/items/{iid}")
        self.assertEqual(code, 200)
        f = it["attach_files"][0]
        self.assertEqual(f["where"], "쿨메신저 받은파일/수행평가.hwp")
        self.assertTrue(f["incoming"])


if __name__ == "__main__":
    unittest.main()
