"""0.6.93 정리 규칙 키우기(채팅 의견 → 규칙 제안 → 적용·되돌리기), AI 분류 승인, 삭제(휴지통), 중복 격리 시험."""

import json
import os
import time
import unittest

from desk import fileorg, folderdoc, tidy, tidyrules
from tests.test_tidy import Base, FakeAI


def ops_answer(say, ops):
    return json.dumps({"say": say, "ops": ops}, ensure_ascii=False)


class RulesTests(Base):
    def test_apply_ops_validates_and_rolls_back_whole(self):
        rules = fileorg.parse_rules("평가: 평가, 수행\n출결: 출결")
        new, notes = tidyrules.apply_ops(rules, [
            {"op": "add_words", "folder": "평가", "words": ["채점", "수행"]},
            {"op": "add_folder", "folder": "동아리", "words": ["동아리"]},
            {"op": "move_first", "folder": "출결"}])
        self.assertEqual([n for n, _ in new], ["출결", "평가", "동아리"])
        self.assertEqual(dict(new)["평가"], ["평가", "수행", "채점"])
        self.assertEqual(len(notes), 3)
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.apply_ops(rules, [{"op": "add_folder", "folder": "새폴더", "words": ["가"]},
                                        {"op": "remove_folder", "folder": "없는폴더"}])
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.apply_ops(rules, [{"op": "add_folder", "folder": "a/b", "words": ["가"]}])
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.apply_ops(rules, [{"op": "remove_words", "folder": "출결", "words": ["출결"]}])   # 낱말이 모두 사라짐
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.apply_ops(rules, [{"op": "format_disk"}])
        self.assertEqual(dict(rules)["평가"], ["평가", "수행"])                                          # 원본은 안 바뀜

    def test_effect_counts_changes(self):
        old = fileorg.parse_rules("평가: 평가")
        new = fileorg.parse_rules("평가: 평가, 동아리")
        e = tidyrules.effect(old, new, ["동아리 명단.hwp", "평가 계획.hwp", "메모.txt"])
        self.assertEqual((e["matched_before"], e["matched_after"], e["changed"]), (1, 2, 1))
        self.assertEqual(e["examples"][0], {"file": "동아리 명단.hwp", "from": "", "to": "평가"})

    def test_propose_apply_undo_and_privacy(self):
        self.put("가짜하나 동아리 명단.hwp", age=86400 * 10)
        ai = FakeAI(ops_answer("동아리 파일을 평가가 아닌 새 폴더로 모아요",
                               [{"op": "add_folder", "folder": "동아리", "words": ["동아리"]}]))
        p = tidyrules.propose(self.env.db, self.org, "동아리 파일이 안 모여요. 새 폴더로", ai, names=["가짜하나"])
        self.assertNotIn("가짜하나", ai.prompts[0])                      # 학생 이름은 가려서 보냄
        self.assertIn("동아리 파일이 안 모여요", ai.prompts[0])
        self.assertTrue(p["changed"])
        self.assertEqual(p["effect"]["changed"], 1)
        self.assertNotIn("동아리", tidyrules.rules_text(self.org))      # 제안만으로는 안 바뀜
        res = tidyrules.apply(self.env.db, self.org, p["id"])
        self.assertTrue(res["ok"])
        self.assertIn("동아리: 동아리", tidyrules.rules_text(self.org))
        self.assertEqual(tidyrules.history(self.env.db)[0]["notes"], p["notes"])
        self.assertEqual(tidyrules.feedback_rows(self.env.db)[-1]["kind"], "like")   # 적용한 말은 '좋음' 기록
        with self.assertRaises(tidyrules.RuleError):                                  # 같은 제안 두 번 적용 불가
            tidyrules.apply(self.env.db, self.org, p["id"])
        tidyrules.undo(self.env.db, self.org)
        self.assertNotIn("동아리: 동아리", tidyrules.rules_text(self.org))
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.undo(self.env.db, self.org)

    def test_apply_refuses_when_rules_changed_meanwhile(self):
        ai = FakeAI(ops_answer("", [{"op": "add_folder", "folder": "동아리", "words": ["동아리"]}]))
        p = tidyrules.propose(self.env.db, self.org, "새 폴더", ai)
        self.org.set_ai_settings(folders="평가: 평가")
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.apply(self.env.db, self.org, p["id"])

    def test_bad_ai_answer_and_empty_text(self):
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.propose(self.env.db, self.org, "x", FakeAI("모르겠어요"))
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.propose(self.env.db, self.org, "  ", FakeAI("{}"))
        p = tidyrules.propose(self.env.db, self.org, "의견 줘", FakeAI(ops_answer("지금도 괜찮아요", [])))
        self.assertFalse(p["changed"])
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.apply(self.env.db, self.org, p["id"])

    def test_feedback_and_corrections_go_into_prompt(self):
        tidyrules.record_feedback(self.env.db, "dislike", "평가 폴더에 상담 파일이 섞여요")
        ai = FakeAI(ops_answer("", []))
        tidyrules.propose(self.env.db, self.org, "다시 봐 줘", ai)
        self.assertIn("별로: 평가 폴더에 상담 파일이 섞여요", ai.prompts[0])
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.record_feedback(self.env.db, "bogus", "x")

    def test_image_needs_local_image_ask_and_goes_only_there(self):
        sent = {}

        def image_ask(prompt, system, max_tokens, data):
            sent["data"], sent["prompt"] = data, prompt
            return ops_answer("사진을 보니 공문이에요", [])
        p = tidyrules.propose(self.env.db, self.org, "", lambda *a: self.fail("글 AI 로 사진을 보내면 안 됨"),
                              image_ask=image_ask, image=b"\xff\xd8fake")
        self.assertEqual(sent["data"], b"\xff\xd8fake")
        self.assertIn("[사진]", sent["prompt"])
        self.assertEqual(p["say"], "사진을 보니 공문이에요")
        with self.assertRaises(tidyrules.RuleError):
            tidyrules.propose(self.env.db, self.org, "x", FakeAI("{}"), image=b"x")      # image_ask 없으면 거절


class ApprovalTests(Base):
    def setUp(self):
        super().setUp()
        self.ai = FakeAI("1: 행사·체험학습")
        self.auto = tidy.AutoTidy(self.env.db, self.env.config, self.org, ask_factory=lambda: self.ai)
        self.auto.scan(time.time() - 3600)

    def test_ai_choice_waits_then_reject_keeps_and_feeds_back(self):
        self.put("일정표.pdf", age=600)
        self.assertEqual(self.auto.scan(), 0)
        pend = self.auto.pending()
        self.assertEqual(len(pend), 1)
        self.assertEqual(self.auto.scan(), 0)
        self.assertEqual(len(self.ai.prompts), 1)                    # 승인 대기 파일은 다시 묻지 않음
        self.assertEqual(self.auto.reject([pend[0]["id"]])["done"], 1)
        self.assertTrue((self.work / "일정표.pdf").exists())
        self.assertEqual(self.auto.pending(), [])
        self.assertEqual(self.auto.scan(), 0)
        self.assertEqual(tidyrules.corrections(self.env.db)[0]["how"], "AI 가 옮기려던 것을 승인 안 함")

    def test_approve_skips_changed_file(self):
        p = self.put("일정표.pdf", age=600)
        self.auto.scan()
        rid = self.auto.pending()[0]["id"]
        p.write_bytes(b"changed content")
        os.utime(p, (time.time() - 600, time.time() - 500))
        res = self.auto.approve([rid])
        self.assertEqual((res["done"], res["skipped"]), (0, 1))
        self.assertTrue(p.exists())

    def test_approved_move_can_be_undone(self):
        self.put("일정표.pdf", age=600)
        self.auto.scan()
        self.auto.approve([self.auto.pending()[0]["id"]])
        rec = self.auto.recent()[0]
        self.assertEqual(rec["how"], "AI(승인)")
        self.auto.undo(rec["id"])
        self.assertTrue((self.work / "일정표.pdf").exists())


class TrashAndDupTests(Base):
    def setUp(self):
        super().setUp()
        self.auto = tidy.AutoTidy(self.env.db, self.env.config, self.org)

    def test_trash_moves_not_deletes_and_undoes(self):
        self.put("옛 자료.hwp", age=86400 * 30)
        res = self.auto.trash(["옛 자료.hwp", "../밖.txt", "없는파일.hwp"])
        self.assertEqual((res["done"], res["skipped"]), (1, 2))
        self.assertFalse((self.work / "옛 자료.hwp").exists())
        moved = list((self.work / fileorg.QUARANTINE_DIR).rglob("옛 자료.hwp"))
        self.assertEqual(len(moved), 1)                              # 영구 삭제가 아니라 격리 폴더로 (0.6.107)
        self.assertFalse((self.work / fileorg.TRASH_DIR).exists())   # 옛 휴지통 폴더는 더 안 만듦
        rec = self.auto.recent()[0]
        self.assertEqual(rec["how"], "삭제")
        self.auto.undo(rec["id"])
        self.assertTrue((self.work / "옛 자료.hwp").exists())

    def test_rename_and_move_file_by_right_click(self):
        self.put("공문.hwp", age=86400 * 30)
        (self.work / "평가").mkdir(exist_ok=True)
        with self.assertRaises(tidy.TidyError):
            self.auto.rename_file("공문.hwp", "a/b.hwp")          # 폴더 구분 글자 거절
        with self.assertRaises(tidy.TidyError):
            self.auto.rename_file("공문.hwp", "공문.hwp")         # 그대로
        with self.assertRaises(tidy.TidyError):
            self.auto.rename_file("공문.hwp", ".hwp")
        r = self.auto.rename_file("공문.hwp", "2학기 공문")          # 끝 글자를 지워도 지킴 (49)
        self.assertEqual(r["path"], "2학기 공문.hwp")
        self.assertTrue((self.work / "2학기 공문.hwp").exists())
        self.auto.undo(int(r["undo"].split(":")[1]))                # 알림의 [되돌리기] (12-28 점검 52)
        self.assertTrue((self.work / "공문.hwp").exists())
        self.put("남은 것.hwp", text="x")   # 색인한 폴더
        t = self.auto.trash(["공문.hwp"])
        self.assertFalse((self.work / "공문.hwp").exists())
        self.assertIsNone(self.env.db.one("SELECT 1 FROM folder_files WHERE path = '공문.hwp'"))
        self.auto.undo(int(t["undo"][0].split(":")[1]))
        self.assertTrue(self.env.db.one("SELECT 1 FROM folder_files WHERE path = '공문.hwp'"))   # 꺼내면 목록·찾기에도 다시
        self.auto.rename_file("공문.hwp", "2학기 공문")
        self.put("다른.hwp")
        with self.assertRaises(tidy.TidyError):
            self.auto.rename_file("다른.hwp", "2학기 공문.hwp")   # 덮어쓰지 않음
        self.assertTrue((self.work / "다른.hwp").exists())
        m = self.auto.move_file("2학기 공문.hwp", "평가")
        self.assertEqual(m["path"], "평가/2학기 공문.hwp")
        for bad in ("../밖", fileorg.TRASH_DIR, "없는폴더"):
            with self.assertRaises(tidy.TidyError):
                self.auto.move_file("평가/2학기 공문.hwp", bad)
        self.assertIn("2학기 공문.hwp", self.auto._known(self.work.resolve()) | self.auto._known(self.work))   # 자동 정리가 다시 안 옮김
        hows = [r["how"] for r in self.auto.recent()]
        self.assertIn("이름변경", hows)
        self.assertIn("직접", hows)
        self.auto.undo(self.auto.recent()[0]["id"])              # 옮김 되돌리기
        self.assertTrue((self.work / "2학기 공문.hwp").exists())

    def test_ask_first_makes_word_moves_wait_for_choice(self):
        self.auto.set_ask_first(True)
        self.put("평가 계획.hwp", age=86400 * 30)
        self.auto.sync()
        self.put("평가 결과.hwp", age=60 * 10)
        self.auto.scan(now=time.time() + 400)
        self.assertTrue((self.work / "평가 결과.hwp").exists())      # 바로 옮기지 않음
        pend = self.auto.pending()
        self.assertTrue(any(p["src"] == "평가 결과.hwp" for p in pend))
        self.auto.reject([p["id"] for p in pend])
        self.assertTrue((self.work / "평가 결과.hwp").exists())      # '그대로 두기'

    def test_find_files_by_name(self):
        self.put("2학기 협의회.hwp")
        self.put("협의회 사본.hwp")
        self.put("출결.xlsx")
        got = tidyrules.find_files(self.org, "협의회 사본")
        self.assertEqual([g["name"] for g in got], ["협의회 사본.hwp"])
        self.assertEqual(len(tidyrules.find_files(self.org, "협의회")), 2)

    def test_duplicates_keep_one_quarantine_rest_and_leave_index(self):
        for rel in ("공문.hwp", "받은 파일/공문 사본.hwp", "다른이름.hwp"):
            self.put(rel, age=86400 * 20)
        for rel in ("공문.hwp", "받은 파일/공문 사본.hwp", "다른이름.hwp"):
            (self.work / rel).write_bytes(b"same content" * 10)
        (self.work / "고유.hwp").write_bytes(b"different" * 10)
        found = tidy.find_duplicates(self.work)
        self.assertEqual(len(found["groups"]), 1)
        g = found["groups"][0]
        self.assertEqual(len(g["files"]), 3)
        self.assertEqual(g["keep"], "공문.hwp")                       # 맨 위·사본 표시 없는 것을 남김
        folderdoc.index_folder(self.env.db, self.work)
        self.assertEqual(self.env.db.one("SELECT COUNT(*) n FROM folder_files")["n"], 4)
        drop = [f["path"] for f in g["files"] if not f["keep"]]
        res = self.auto.quarantine([{"keep": g["keep"], "drop": drop}])
        self.assertEqual((res["done"], res["skipped"]), (2, 0))
        self.assertTrue((self.work / "공문.hwp").exists())
        self.assertTrue((self.work / "고유.hwp").exists())
        self.assertEqual(len(list((self.work / fileorg.QUARANTINE_DIR).rglob("*.hwp"))), 2)
        self.assertEqual(self.env.db.one("SELECT COUNT(*) n FROM folder_files WHERE path LIKE ?", (fileorg.QUARANTINE_DIR + "/%",))["n"], 0)
        folderdoc.index_folder(self.env.db, self.work)               # 다시 색인해도 격리 폴더는 안 들어감
        self.assertEqual(self.env.db.one("SELECT COUNT(*) n FROM folder_files")["n"], 2)
        self.assertEqual(tidy.find_duplicates(self.work)["groups"], [])
        self.assertEqual([r for r, _, _ in tidy.listing(self.work) if r.startswith(fileorg.QUARANTINE_DIR)], [])

    def test_quarantine_refuses_if_content_differs(self):
        (self.work / "가.hwp").write_bytes(b"aaaa")
        (self.work / "나.hwp").write_bytes(b"bbbb")
        res = self.auto.quarantine([{"keep": "가.hwp", "drop": ["나.hwp", "../x"]}])
        self.assertEqual((res["done"], res["skipped"]), (0, 2))
        self.assertTrue((self.work / "나.hwp").exists())



class QuarantineFolderTests(Base):
    """0.6.107 선생님 2026-12-03 "파일 정리는 웹앱에서는 격리하는 방향(격리된 폴더 내부에서만 삭제 기능 활성화)"."""

    def setUp(self):
        super().setUp()
        self.auto = tidy.AutoTidy(self.env.db, self.env.config, self.org)
        self.q = self.work / fileorg.QUARANTINE_DIR

    def test_delete_goes_to_quarantine_keeping_original_path(self):
        self.put("평가/1학기/계획.hwp")
        self.put("평가/2학기/계획.hwp")
        res = self.auto.trash(["평가/1학기/계획.hwp", "평가/2학기/계획.hwp", f"{fileorg.QUARANTINE_DIR}/x.hwp"])
        self.assertEqual((res["done"], res["skipped"]), (2, 1))   # 격리 폴더 안 파일을 또 '삭제' 하지는 않음
        got = self.auto.quarantine_list()
        self.assertEqual(got["count"], 2)
        self.assertEqual(sorted(i["orig"] for i in got["items"]), ["평가/1학기/계획.hwp", "평가/2학기/계획.hwp"])
        self.assertTrue(all(i["how"] == "삭제" and i["day"] for i in got["items"]))

    def test_restore_never_overwrites(self):
        self.put("공문.hwp", data=b"old")
        self.auto.trash(["공문.hwp"])
        self.put("공문.hwp", data=b"new")                         # 그 사이 같은 이름 파일이 생김
        item = self.auto.quarantine_list()["items"][0]
        res = self.auto.quarantine_restore([item["path"]])
        self.assertEqual(res["done"], 1)
        self.assertEqual((self.work / "공문.hwp").read_bytes(), b"new")       # 덮어쓰지 않음
        self.assertEqual((self.work / "공문 (2).hwp").read_bytes(), b"old")
        self.assertEqual(self.auto.quarantine_list()["count"], 0)
        self.assertEqual([p for p in self.q.rglob("*")], [])       # 빈 날짜 폴더도 정리
        self.assertNotIn("삭제", [r["how"] for r in self.auto.recent() if r["state"] == "moved"])

    def test_restore_without_record_uses_folder_layout(self):
        self.put(f"{fileorg.QUARANTINE_DIR}/2026-11-01/수업/자료.hwp")   # 기록이 지워진(30일 지난) 격리 파일
        res = self.auto.quarantine_restore([f"{fileorg.QUARANTINE_DIR}/2026-11-01/수업/자료.hwp"])
        self.assertEqual(res["paths"], ["수업/자료.hwp"])
        self.assertTrue((self.work / "수업/자료.hwp").exists())

    def test_purge_only_inside_quarantine(self):
        self.put("남길.hwp")
        self.put("지울.hwp")
        self.auto.trash(["지울.hwp"])
        item = self.auto.quarantine_list()["items"][0]
        res = self.auto.purge([item["path"]])
        self.assertEqual((res["done"], res["skipped"]), (1, 0))
        self.assertEqual(list(self.q.rglob("*.hwp")), [])          # 진짜로 지워짐
        self.assertTrue((self.work / "남길.hwp").exists())
        self.assertNotIn("지울.hwp", [r["src"] for r in self.auto.recent()])   # 되돌리기 목록에서도 빠짐
        res = self.auto.purge(["남길.hwp", "/남길.hwp", str(self.work / "남길.hwp")])
        self.assertEqual((res["done"], res["skipped"]), (0, 3))
        self.assertTrue((self.work / "남길.hwp").exists())

    def test_quarantine_path_refusals(self):
        Q = fileorg.QUARANTINE_DIR
        self.put("밖.hwp")
        self.put(f"{Q}/2026-12-01/안.hwp")
        (self.q / "2026-12-01" / "폴더").mkdir()
        outside = self.work.parent / "업무밖"
        outside.mkdir()
        (outside / "남의 파일.hwp").write_bytes(b"x")
        bad = ["", Q, f"{Q}/", f"{Q}/.", f"{Q}/../밖.hwp", f"{Q}/2026-12-01/../../밖.hwp", "밖.hwp",
               f"/{Q}/2026-12-01/안.hwp", str(self.q / "2026-12-01" / "안.hwp"), f"C:/{Q}/2026-12-01/안.hwp",
               f"{Q}\\..\\밖.hwp", f"{Q}/2026-12-01/폴더", f"{Q}/2026-12-01/없는.hwp", f"{Q}/a.udb", None, 3]
        links = False
        try:
            os.symlink(outside / "남의 파일.hwp", self.q / "링크.hwp")
            os.symlink(outside, self.q / "링크폴더", target_is_directory=True)
            links = True
            bad += [f"{Q}/링크.hwp", f"{Q}/링크폴더/남의 파일.hwp"]
        except (OSError, NotImplementedError):
            pass                                                       # 윈도우에서 링크를 못 만들면 링크 시험만 건너뜀
        for rel in bad:
            with self.assertRaises(tidy.TidyError, msg=repr(rel)):
                tidy.quarantine_path(self.work, rel)
        res = self.auto.purge([r for r in bad if isinstance(r, str)])
        self.assertEqual(res["done"], 0)
        self.assertTrue((self.work / "밖.hwp").exists())
        self.assertTrue((outside / "남의 파일.hwp").exists())
        self.assertTrue((self.q / "2026-12-01" / "폴더").is_dir())
        self.assertEqual(tidy.quarantine_path(self.work, f"{Q}/2026-12-01/안.hwp"), self.q / "2026-12-01" / "안.hwp")
        if links:   # 목록·비우기도 링크는 건드리지 않음
            self.assertNotIn(f"{Q}/링크.hwp", [i["path"] for i in self.auto.quarantine_list()["items"]])
            self.auto.purge_all()
            self.assertTrue((outside / "남의 파일.hwp").exists())
            self.assertTrue(os.path.islink(self.q / "링크.hwp"))

    def test_quarantine_root_symlink_is_refused(self):
        outside = self.work.parent / "다른곳"
        (outside / "2026-12-01").mkdir(parents=True)
        (outside / "2026-12-01" / "중요.hwp").write_bytes(b"x")
        try:
            os.symlink(outside, self.q, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("링크를 만들 수 없는 환경")
        with self.assertRaises(tidy.TidyError):
            tidy.quarantine_path(self.work, f"{fileorg.QUARANTINE_DIR}/2026-12-01/중요.hwp")
        self.assertEqual(self.auto.quarantine_list()["count"], 0)
        self.auto.purge_all()
        self.assertTrue((outside / "2026-12-01" / "중요.hwp").exists())

    def test_empty_all_and_old_trash_folder_merges(self):
        old = self.work / fileorg.TRASH_DIR / "2026-12-02"
        old.mkdir(parents=True)
        (old / "옛 휴지통 파일.hwp").write_bytes(b"x")
        self.auto._record(tidy._root(self.org), "평가/옛 휴지통 파일.hwp", f"{fileorg.TRASH_DIR}/2026-12-02/옛 휴지통 파일.hwp",
                          1, 0, "삭제", "moved", "2026-12-02 10:00")
        self.put("중복.hwp")
        self.auto.trash(["중복.hwp"])
        got = self.auto.quarantine_list()
        self.assertEqual(got["count"], 2)
        self.assertFalse((self.work / fileorg.TRASH_DIR).exists())    # 빈 옛 폴더는 없어짐
        self.assertIn("평가/옛 휴지통 파일.hwp", [i["orig"] for i in got["items"]])   # 기록의 원래 자리 그대로
        self.put("남길.hwp")
        res = self.auto.purge_all()
        self.assertEqual((res["done"], res["skipped"]), (2, 0))
        self.assertEqual(self.auto.quarantine_list()["count"], 0)
        self.assertTrue((self.work / "남길.hwp").exists())


if __name__ == "__main__":
    unittest.main()
