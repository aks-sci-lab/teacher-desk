"""F1(2026-12-08 '파일 정리 한 곳' 고장 고침) 시험.

- 쿨메신저 받은 파일 폴더가 업무 폴더 안이면 새 파일 자동 정리가 그 폴더를 감시 (쌓여 있던 파일은 그대로)
- AI 가 고른 자리는 정리 기다림, 옮기면 색인·첨부 기록 경로가 따라감, '옮기는 중' 표시
- 오래된 문서는 정리 대상에서 뺌, 폴더 이름으로 학년도 읽는 규칙 하나
- 채팅 '파일 정리 화면' 길
가짜 자료만 씀 (가짜 이름 가짜하나).
"""

import os
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import attachfile, chatact, fileorg, folderdoc, foldersearch, tidy, tidycool
from desk.server import fileorg_moved   # 서버가 쓰는 경로 따라가기 그대로
from desk.extract import analyze
from tests.test_collect import Env
from tests.tidy_dirs import make_category_dirs


class FakeAI:
    def __init__(self, answer):
        self.answer, self.prompts = answer, []

    def __call__(self, prompt, system, max_tokens):
        self.prompts.append(prompt)
        return self.answer


class Base(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.db.replace_students([{"number": 1, "name": "가짜하나"}])
        tmp = Path(self.env.tmp.name).resolve()
        self.work = tmp / "업무"
        self.cool = self.work / "쿨메신저 받은파일"
        self.cool.mkdir(parents=True)
        make_category_dirs(self.work)   # F-c: 분류 폴더가 이미 있는 업무 폴더 (없는 폴더는 만들지 않고 물음)
        self.env.config.values.update(folderdoc_folder=str(self.work), ai_enabled=True, tidy_use=True)
        self.org = fileorg.Organizer(self.db, self.env.config, tmp / "fo",
                                     on_moved=lambda root, pairs: fileorg_moved(self.db, self.env.config, root, pairs))
        self.ai = FakeAI("1: 행사·체험학습")
        self.auto = tidy.AutoTidy(self.db, self.env.config, self.org, ask_factory=lambda: self.ai,
                                  download_dir=lambda: self.cool)
        self.filer = attachfile.Filer(self.db, self.env.config, self.org, ask_factory=lambda: self.ai,
                                      download_dir=lambda: self.cool)
        folderdoc.ensure_schema(self.db)
        attachfile.ensure_schema(self.db)
        body = "가짜하나 학생 체험학습 안내입니다 (첨부 파일: 수행평가 기준.hwp, 일정표.pdf)"
        self.iid = self.db.add_item("cool", "11월 일정", body, "2026-11-30 10:00:00", analyze(body))
        self.year = fileorg.school_year(time.time())
        tidy._summary_cache.clear()

    def tearDown(self):
        self.env.close()

    def put(self, rel, data=b"x", age=10 * 86400):
        p = self.work / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        t = time.time() - age
        os.utime(p, (t, t))
        return p


class CoolInsideWorkTests(Base):
    def test_piled_files_stay_after_update(self):
        """업데이트 직후 0개 옮김: 감시를 시작할 때 이미 있던 파일(학교 PC 50여 개)은 그대로."""
        self.db.set_meta(attachfile.START_META, 0)   # 첨부 자동 분류를 오래전에 켠 PC
        for i in range(50):
            self.put(f"쿨메신저 받은파일/평가 자료 {i}.hwp", age=20 * 86400)
        self.assertEqual(self.filer.scan(), 0)        # 업무 폴더 안 폴더는 Filer 가 건너뜀 (주인은 하나)
        self.assertEqual(self.auto.scan(), 0)
        self.assertEqual(self.auto.scan(), 0)
        self.assertEqual(len(list(self.cool.iterdir())), 50)
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM auto_tidy WHERE state = 'base'")["n"], 50)
        self.assertEqual(self.ai.prompts, [])

    def test_work_folder_written_another_way_is_still_inside(self):
        """설정의 업무 폴더 경로 모양이 실제와 달라도(윈도우 짧은 이름 'RUNNER~1' 등) 업무 폴더 안으로 알아봄.
        여기서는 바로가기(링크) 경로로 흉내 냄 — 예전 비교는 쌓인 파일을 Filer 가 모두 옮길 뻔함."""
        link = Path(self.env.tmp.name).resolve() / "업무 바로가기"
        try:
            link.symlink_to(self.work, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("이 PC 에서는 링크를 만들 수 없음")
        self.env.config.values["folderdoc_folder"] = str(link)
        self.db.set_meta(attachfile.START_META, 0)
        for i in range(3):
            self.put(f"쿨메신저 받은파일/평가 자료 {i}.hwp", age=20 * 86400)
        self.assertEqual(self.filer.scan(), 0)
        self.assertEqual(len(list(self.cool.iterdir())), 3)

    def test_rejected_waiting_attachment_is_settled(self):
        self.auto.scan()
        self.put("쿨메신저 받은파일/일정표.pdf", age=600)
        self.auto.scan()
        pend = self.auto.pending()
        self.auto.reject([pend[0]["id"]])
        rec = {r["name"]: r for r in attachfile.for_item(self.db, self.iid)}["일정표.pdf"]
        self.assertEqual(rec["how"], "그대로")
        self.assertTrue((self.cool / "일정표.pdf").exists())

    def test_new_attachment_moves_by_word_and_ai_waits(self):
        self.auto.scan()                               # 기준 목록 (비어 있음)
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        self.put("쿨메신저 받은파일/일정표.pdf", age=600)
        self.put("쿨메신저 받은파일/방금.hwp", age=10)   # 아직 받는 중
        self.put("맨위 평가 계획.hwp", age=600)          # F4: 자료 정리 하나로 맨 위도 같이 살핌
        self.assertEqual(self.auto.scan(), 2)
        self.assertTrue((self.work / f"{self.year}학년도/평가/수행평가 기준.hwp").exists())
        self.assertTrue((self.cool / "일정표.pdf").exists())
        self.assertTrue((self.cool / "방금.hwp").exists())
        self.assertTrue((self.work / f"{self.year}학년도/평가/맨위 평가 계획.hwp").exists())
        recs = {r["name"]: r for r in attachfile.for_item(self.db, self.iid)}   # 쪽지에 '어디로 갔는지'
        self.assertEqual(recs["수행평가 기준.hwp"]["category"], "평가")
        self.assertEqual(recs["일정표.pdf"]["how"], attachfile.PENDING)
        pend = self.auto.pending()
        self.assertEqual([p["src"] for p in pend], ["쿨메신저 받은파일/일정표.pdf"])
        self.assertIn("11월 일정", self.ai.prompts[0])   # 쪽지 제목이 AI 힌트로
        self.assertEqual(self.auto.approve([pend[0]["id"]])["done"], 1)
        rec = {r["name"]: r for r in attachfile.for_item(self.db, self.iid)}["일정표.pdf"]
        self.assertEqual(Path(rec["path"]).resolve(), (self.work / f"{self.year}학년도/행사·체험학습/일정표.pdf").resolve())
        self.assertEqual(rec["how"], "AI(승인)")
        self.assertEqual(self.auto.scan(), 0)          # 두 번 옮기지 않음

    def test_moved_file_keeps_its_index_row(self):
        """옮긴 파일을 새 파일로 다시 읽지 않게 색인 경로가 따라감 (11월 30일 다시 읽기 과부하)."""
        self.auto.scan()
        p = self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        key = folderdoc.index_key(str(self.work))
        st = p.stat()
        self.db.execute("INSERT INTO folder_files(path, folder, size, mtime, hash, text, summary) VALUES(?,?,?,?,?,?,?)",
                        ("쿨메신저 받은파일/수행평가 기준.hwp", key, st.st_size, st.st_mtime, "h1", "본문", "요약"))
        self.assertEqual(self.auto.scan(), 1)
        rows = {r["path"]: r["summary"] for r in self.db.query("SELECT path, summary FROM folder_files")}
        self.assertEqual(rows, {f"{self.year}학년도/평가/수행평가 기준.hwp": "요약"})

    def test_turning_tidy_on_later_keeps_files_already_there(self):
        self.env.config.values["tidy_use"] = False
        self.auto.scan()
        self.put("평가 계획.hwp", age=600)
        self.put("쿨메신저 받은파일/평가 안내.hwp", age=600)
        self.assertEqual(self.auto.scan(), 0)           # 자료 정리 꺼짐
        self.env.config.values["tidy_use"] = True
        self.assertEqual(self.auto.scan(), 0)           # 켤 때 있던 파일은 그대로 (맨 위·쿨메신저 폴더 둘 다)
        self.assertTrue((self.cool / "평가 안내.hwp").exists())
        self.assertTrue((self.work / "평가 계획.hwp").exists())
        self.put("평가 기준표.hwp", age=600)
        self.assertEqual(self.auto.scan(), 1)
        self.assertTrue((self.work / f"{self.year}학년도/평가/평가 기준표.hwp").exists())

    def test_off_or_outside_is_not_watched(self):
        self.auto.scan()
        self.assertIsNotNone(self.db.get_meta(tidycool.COOL_META))
        self.env.config.values["tidy_use"] = False
        self.assertFalse(self.auto.sync())
        self.assertIsNone(self.db.get_meta(tidycool.COOL_META))
        self.env.config.values["tidy_use"] = True
        outside = Path(self.env.tmp.name).resolve() / "밖"
        outside.mkdir()
        self.assertIsNone(tidycool.cool_sub(self.env.config, lambda: outside, self.work))
        self.assertEqual(tidycool.cool_sub(self.env.config, lambda: self.cool, self.work), "쿨메신저 받은파일")

    def test_file_fetched_by_desk_is_not_handled_twice(self):
        """텔레그램 '첨부 n' 처럼 업무 데스크가 받은 첨부: AI 자리는 제자리에서 기다리고 자동 정리가 다시 묻지 않음."""
        self.auto.scan()
        p = self.put("쿨메신저 받은파일/일정표.pdf", age=600)
        recs = self.filer.file([p], self.db.one("SELECT id, title, ai_summary FROM items WHERE id = ?", (self.iid,)))
        self.assertEqual(recs[0]["how"], attachfile.PENDING)
        self.assertEqual(recs[0]["wait_for"], f"{self.year}학년도/행사·체험학습")   # F2: 실제 폴더 경로
        self.assertTrue(p.exists())
        self.assertEqual(self.auto.scan(), 0)
        self.assertEqual(len(self.auto.pending()), 1)
        self.assertEqual(len(self.ai.prompts), 1)

    def test_word_move_inside_work_follows_index(self):
        p = self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        key = folderdoc.index_key(str(self.work))
        st = p.stat()
        self.db.execute("INSERT INTO folder_files(path, folder, size, mtime, hash, text) VALUES(?,?,?,?,?,?)",
                        ("쿨메신저 받은파일/수행평가 기준.hwp", key, st.st_size, st.st_mtime, "h1", "본문"))
        self.filer.file([p], None)
        paths = [r["path"] for r in self.db.query("SELECT path FROM folder_files")]
        self.assertEqual(paths, [f"{self.year}학년도/평가/수행평가 기준.hwp"])

    def test_filer_waits_while_another_tidy_is_moving(self):
        p = self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        self.org.running = True
        with patch.object(attachfile, "HOLD_WAIT", 0):
            self.assertEqual(self.filer.file([p], None), [])
        self.assertTrue(p.exists())
        self.org.running = False
        self.assertEqual(len(self.filer.file([p], None)), 1)
        self.assertFalse(self.org.running)              # 끝나면 표시를 끔


class EdufinePendingTests(Base):
    def test_waiting_notice_file_is_not_read_again(self):
        p = self.put(f"{attachfile.EDU_DIR}/(가짜고등학교-1 (붙임1)) 일정표.pdf", age=600)
        calls = []
        real = attachfile.Filer._edufine_item
        with patch.object(attachfile.Filer, "_edufine_item", lambda s, files: calls.append(files) or real(s, files)):
            self.assertEqual(self.filer.scan_edufine(), 1)
            self.assertEqual(self.filer.scan_edufine(), 0)
        self.assertEqual(len(calls), 1)                 # 제자리에서 기다리는 파일은 1분마다 다시 읽지 않음
        self.assertTrue(p.exists())
        self.assertEqual(len(self.auto.pending()), 1)


class OldDocumentTests(Base):
    def test_folder_year_rule(self):
        self.assertEqual(fileorg.folder_year("2026학년도"), 2026)
        self.assertEqual(fileorg.folder_year("2026 수행평가"), 2026)
        self.assertEqual(fileorg.folder_year("2026-11"), 2026)
        self.assertIsNone(fileorg.folder_year("20261 묶음"))
        self.assertIsNone(fileorg.folder_year("수행평가 2026"))
        self.assertTrue(fileorg.old_place(["오래된 문서"], 2026))
        self.assertTrue(fileorg.old_place(["2024 수행평가"], 2026))
        self.assertFalse(fileorg.old_place(["2025학년도"], 2026))
        self.assertFalse(fileorg.old_place(["2026학년도", "2023 자료"], 2026))   # 가장 바깥 연도 폴더가 정함
        self.assertEqual(foldersearch.file_year("2024 수행평가/채점.hwp", 0), (2024, "폴더"))
        self.assertTrue(folderdoc._old_place("2024 수행평가/채점.hwp", 2026))

    def test_tidy_tools_do_not_walk_into_old_documents(self):
        old = self.year - fileorg.OLD_AFTER
        for rel in ("오래된 문서/a.hwp", f"{old}학년도/b.hwp", f"{old} 수행평가/c.hwp",
                    f"{self.year - 1}학년도/d.hwp", "e.hwp", "이동기록_1.bat"):
            self.put(rel)
        names = sorted(Path(rel).name for rel, _, _ in tidy.listing(self.work))
        self.assertEqual(names, ["d.hwp", "e.hwp"])
        self.assertEqual(tidy.listing(self.work, "오래된 문서", recursive=False), [])
        with self.assertRaises(fileorg.OrgError):
            tidy.preview_folder(self.db, self.org, "오래된 문서")
        self.auto.set_dirs(["오래된 문서", f"{old}학년도", f"{self.year - 1}학년도"])
        self.assertEqual(self.auto.dirs(), [f"{self.year - 1}학년도"])

    def test_bulk_organizer_skips_old_documents_and_move_logs(self):
        old = self.year - fileorg.OLD_AFTER
        for rel in ("오래된 문서/a.hwp", f"{old}학년도/b.hwp", "평가/e.hwp", "이동기록_1.bat", "정리기록.txt"):
            self.put(rel)
        plan = self.org.preview("type", recursive=True)
        self.assertEqual(sorted(Path(m["src"]).name for m in plan["moves"]), ["e.hwp"])
        with self.assertRaises(fileorg.OrgError):
            self.org.preview("type", folder=str(self.work / "오래된 문서"))


class ChatRouteTests(unittest.TestCase):
    def test_file_tidy_screen_opens_tidy_helper(self):
        self.assertEqual(chatact.plan_open("파일 정리 화면 열어줘")["view"], "tidy")
        self.assertEqual(chatact.plan_open("정리 도우미 열어")["view"], "tidy")
        self.assertEqual(chatact.plan_open("문서 작성 열어줘")["view"], "documents")


if __name__ == "__main__":
    unittest.main()
