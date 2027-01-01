"""0.6.43 정리 도우미(같은 문서 여러 판·받은 파일 출처로·이 폴더 정리)와 새 파일 자동 정리 시험."""

import json
import os
import time
import unittest
from pathlib import Path
from unittest import mock

from desk import attachfile, fileorg, folderdoc, tidy
from desk.extract import analyze
from tests.test_collect import Env
from tests.tidy_dirs import make_category_dirs


class FakeAI:
    def __init__(self, answer):
        self.answer, self.prompts = answer, []

    def __call__(self, prompt, system, max_tokens):
        self.prompts.append(prompt)
        return self.answer


TEXT_A = "2학기 과학과 교과협의회 회의록 일시 장소 참석자 협의 내용 수행평가 기준 결정 사항 다음 협의 일정" * 3


class Base(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.env.db.replace_students([{"number": 1, "name": "가짜하나"}])
        tmp = Path(self.env.tmp.name)
        self.work = tmp / "업무"
        self.work.mkdir()
        self.env.config.values.update(folderdoc_folder=str(self.work), ai_enabled=True, tidy_use=True)
        self.org = fileorg.Organizer(self.env.db, self.env.config, tmp / "fo")
        self.year = fileorg.school_year(time.time())
        folderdoc.ensure_schema(self.env.db)
        attachfile.ensure_schema(self.env.db)
        tidy._summary_cache.clear()

    def tearDown(self):
        self.env.close()

    def put(self, rel, data=b"x", age=10 * 86400, text=None, h=None):
        p = self.work / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        t = time.time() - age
        os.utime(p, (t, t))
        if text is not None or h is not None:
            self.env.db.execute("INSERT OR REPLACE INTO folder_files(path, folder, size, mtime, hash, text) VALUES(?,?,?,?,?,?)",
                                (rel, folderdoc.index_key(str(self.work)), len(data), t, h or rel, text or ""))
        return p


class NameTests(unittest.TestCase):
    def test_base_name_strips_version_marks(self):
        for stem in ("회의록_최종", "회의록_최종2", "회의록(수정)", "회의록 최최종", "회의록_2026-03-06", "회의록_2026-03-06_2",
                     "회의록 v2", "복사본 - 회의록", "회의록 (1)", "회의록_진짜최종_수정본"):
            self.assertEqual(tidy.base_name(stem), "회의록", stem)
        self.assertEqual(tidy.base_name("붙임1. 운영 계획"), "붙임1.운영계획")    # 붙임 번호는 그대로 (다른 문서)
        self.assertNotEqual(tidy.base_name("붙임_1"), tidy.base_name("붙임_2"))
        self.assertTrue(tidy.has_mark("회의록_최종2"))
        self.assertFalse(tidy.has_mark("회의록 (1)"))


class VersionTests(Base):
    def test_groups_versions_keeps_latest_and_moves_old_to_prev_dir(self):
        d = f"{self.year}학년도/과학과·협의회"
        self.put(f"{d}/회의록_최종.hwp", age=3 * 86400, text=TEXT_A)
        self.put(f"{d}/회의록_최종2.hwp", age=2 * 86400, text=TEXT_A + " 추가")
        self.put(f"{d}/회의록(수정).hwp", age=4 * 86400, text=TEXT_A)
        self.put(f"{d}/계획서.hwp", age=4 * 86400, text="다른 문서")
        plan = tidy.preview_versions(self.env.db, self.org)
        g = [x for x in plan["vgroups"] if x["kind"] == "versions"]
        self.assertEqual(len(g), 1)
        self.assertTrue(g[0]["selected"])
        self.assertGreater(g[0]["sim"], 0.8)
        keep = [f["name"] for f in g[0]["files"] if f["keep"]]
        self.assertEqual(keep, ["회의록_최종2.hwp"])
        self.assertEqual(sorted(m["dst"] for m in plan["moves"]),
                         sorted([f"{d}/이전 판/회의록_최종.hwp", f"{d}/이전 판/회의록(수정).hwp"]))
        r = tidy.apply(self.env.db, self.org, plan["id"])
        self.assertEqual(r["moved"], 2)
        self.assertTrue((self.work / d / "이전 판" / "회의록_최종.hwp").exists())
        self.assertTrue((self.work / d / "회의록_최종2.hwp").exists())
        # 옮긴 경로는 색인에서도 바뀜 (다시 읽지 않게) — on_moved 가 없는 시험이라 여기선 되돌리기만 확인
        self.org.undo(r["record"])
        self.assertTrue((self.work / d / "회의록_최종.hwp").exists())
        self.assertFalse((self.work / d / "이전 판").exists())   # 새로 만든 폴더는 비면 지움

    def test_screenshots_with_similar_names_are_not_versions(self):
        d = f"{self.year}학년도/전자기유도"
        self.put(f"{d}/스크린샷 2026-11-25 191016.png", age=3 * 86400, text="")
        self.put(f"{d}/스크린샷 2026-11-25 191029.png", age=2 * 86400, text="")
        plan = tidy.preview_versions(self.env.db, self.org)
        self.assertEqual([x for x in plan["vgroups"] if x["kind"] == "versions"], [])
        self.assertEqual(plan["moves"], [])

    def test_same_content_keeps_name_without_copy_mark(self):
        self.put("받은 파일/중복의심/시간표(안) (1).hwpx", age=1 * 86400, data=b"s", h="H2")
        self.put("받은 파일/시험/시간표(안).hwpx", age=5 * 86400, data=b"s", h="H2")
        plan = tidy.preview_versions(self.env.db, self.org)
        g = [x for x in plan["vgroups"] if x["kind"] == "same"]
        self.assertEqual(len(g), 1)
        self.assertEqual([f["name"] for f in g[0]["files"] if f["keep"]], ["시간표(안).hwpx"])

    def test_different_content_not_selected_and_picks_choose_keep(self):
        self.put("계획서_최종.hwp", age=3 * 86400, text="1학년 현장체험학습 계획 버스 출발 시간 장소")
        self.put("계획서_수정.hwp", age=2 * 86400, text="3학년 진로 박람회 안내 대학 학과 체험 신청")
        plan = tidy.preview_versions(self.env.db, self.org)
        g = plan["vgroups"][0]
        self.assertFalse(g["selected"])
        self.assertEqual(plan["moves"], [])
        r = tidy.apply(self.env.db, self.org, plan["id"], {"0": "계획서_최종.hwp"})   # 선생님이 골라 남길 판을 바꿈
        self.assertEqual(r["moved"], 1)
        self.assertTrue((self.work / "이전 판" / "계획서_수정.hwp").exists())

    def test_bad_keep_rejected(self):
        self.put("a_최종.hwp", text=TEXT_A)
        self.put("a_최종2.hwp", age=86400, text=TEXT_A)
        plan = tidy.preview_versions(self.env.db, self.org)
        with self.assertRaises(fileorg.OrgError):
            tidy.apply(self.env.db, self.org, plan["id"], {"0": "../밖.hwp"})

    def test_same_content_files_found_by_hash(self):
        self.put(f"{self.year}학년도/평가/평가계획.pdf", data=b"same", h="H1")
        self.put(f"{self.year}학년도/받은 파일/붙임2 평가계획.pdf", data=b"same", age=86400, h="H1")
        groups = tidy.find_versions(self.env.db, self.work)
        same = [g for g in groups if g["kind"] == "same"]
        self.assertEqual(len(same), 1)
        keep = [f["path"] for f in same[0]["files"] if f["keep"]]
        self.assertEqual(keep, [f"{self.year}학년도/평가/평가계획.pdf"])   # 분류된 곳에 있는 것을 남김

    def test_index_found_when_setting_path_looks_different(self):
        # 윈도우의 짧은 이름(RUNNER~1)처럼 설정에 적힌 모양과 실제 경로가 달라도 색인을 찾음
        link = Path(self.env.tmp.name) / "링크"
        try:
            link.symlink_to(self.work, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("연결 폴더를 만들 수 없음")
        self.env.config.values["folderdoc_folder"] = str(link)
        rows = [("a_최종.hwp", 2), ("a_최종2.hwp", 1)]
        for rel, age in rows:
            p = self.work / rel
            p.write_bytes(b"x")
            t = time.time() - age * 86400
            os.utime(p, (t, t))
            self.env.db.execute("INSERT INTO folder_files(path, folder, size, mtime, hash, text) VALUES(?,?,?,?,?,?)",
                                (rel, folderdoc.index_key(str(link)), 1, t, rel, TEXT_A))
        plan = tidy.preview_versions(self.env.db, self.org)
        self.assertEqual(plan["vgroups"][0]["sim"], 1.0)

    def test_stale_index_not_trusted(self):
        a = self.put("평가표.hwp", data=b"one", h="H")
        self.put("붙임 평가표 사본본.hwp", data=b"one", age=86400, h="H")
        a.write_bytes(b"changed")                           # 색인한 뒤 고침 (다시 읽지 않음)
        same = [g for g in tidy.find_versions(self.env.db, self.work) if g["kind"] == "same"]
        self.assertEqual(same, [])

    def test_name_only_groups_select_only_strong_marks(self):
        self.put("붙임 (1).hwp")
        self.put("붙임 (2).hwp", age=86400)
        self.put("안내_최종.hwp")
        self.put("안내.hwp", age=86400)
        groups = {tidy.base_name(g["title"]): g for g in tidy.find_versions(self.env.db, self.work)}
        self.assertFalse(groups["붙임"]["selected"])
        self.assertTrue(groups["안내"]["selected"])


class SourceTests(Base):
    def setUp(self):
        super().setUp()
        db = self.env.db
        body = "교과협의회 개최 안내 (첨부 파일: 운영 계획.pdf, 참석 명단.xlsx)"
        self.iid = db.add_item("cool", "2학기 교과협의회 개최 안내", body, "2026-11-20 10:00:00", analyze(body))
        a = self.put(f"{self.year}학년도/과학과·협의회/운영 계획.pdf")
        b = self.put(f"{self.year}학년도/받은 파일/참석 명단.xlsx")
        for p, cat in ((a, "과학과·협의회"), (b, "")):
            db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?,?,?,?,?,?,?)",
                       (self.iid, p.name, "x", str(p), cat, "낱말", "2026-11-20 10:00"))

    def test_same_message_files_go_together(self):
        self.put("메모.txt")   # 맨 위의 출처 모르는 파일: AI 에 이름만
        ai = FakeAI("1: 담임·학급")
        plan = tidy.preview_source(self.env.db, self.org, ask=ai)
        by = {e["name"]: e for e in plan["entries"]}
        self.assertEqual(by["참석 명단.xlsx"]["target"], f"{self.year}학년도/과학과·협의회")
        self.assertEqual(by["참석 명단.xlsx"]["how"], "출처")
        self.assertIn("교과협의회 개최 안내", by["참석 명단.xlsx"]["label"])
        self.assertEqual(by["메모.txt"]["how"], "AI")
        self.assertEqual(len(ai.prompts), 1)
        self.assertNotIn("참석 명단", ai.prompts[0])        # 출처로 정한 것은 AI 에 묻지 않음
        r = tidy.apply(self.env.db, self.org, plan["id"],
                       {by["참석 명단.xlsx"]["path"]: f"{self.year}학년도/과학과·협의회", by["메모.txt"]["path"]: ""})
        self.assertEqual(r["moved"], 1)
        self.assertTrue((self.work / f"{self.year}학년도/과학과·협의회/참석 명단.xlsx").exists())
        self.assertTrue((self.work / "메모.txt").exists())   # 선생님이 '그대로' 고름

    def test_doc_number_must_match_exactly(self):
        db = self.env.db
        a = db.add_item("edufine", "가 안내", "가", "2026-11-01 10:00:00", analyze("가"))
        db.execute("UPDATE items SET doc_numbers = ? WHERE id = ?", (json.dumps(["학교혁신과-1234"]), a))
        p = self.put(f"{self.year}학년도/평가/가 붙임.hwp")
        db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?,?,?,?,?,?,?)",
                   (a, p.name, "x", str(p), "평가", "낱말", "2026-11-01 10:00"))
        b = db.add_item("edufine", "나 알림", "나", "2026-11-02 10:00:00", analyze("나"))
        db.execute("UPDATE items SET doc_numbers = ? WHERE id = ?", (json.dumps(["학교혁신과-123"]), b))
        q = self.put("나 붙임.dat")
        db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?,?,?,?,?,?,?)",
                   (b, q.name, "x", str(q), "", "받은 파일", "2026-11-02 10:00"))
        dec = tidy.Decider(db, self.env.config, self.org, self.work)
        self.assertEqual(dec.by_source("나 붙임.dat"), "")

    def test_pick_outside_folder_list_rejected(self):
        plan = tidy.preview_source(self.env.db, self.org)
        path = plan["entries"][0]["path"]
        for bad in ("../밖", "C:/Windows", f"{self.year}학년도/없는폴더", "아무폴더"):
            with self.assertRaises(fileorg.OrgError, msg=bad):
                tidy.apply(self.env.db, self.org, plan["id"], {path: bad})

    def test_last_year_same_notice_suggests_same_folder(self):
        db = self.env.db
        body = "작년 협의회 안내"
        old = db.add_item("cool", "2025학년도 2학기 교과협의회 개최 안내", body, "2025-11-18 10:00:00", analyze(body))
        p = self.put("2025학년도/과학과·협의회/작년 명단.xlsx")
        db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?,?,?,?,?,?,?)",
                   (old, p.name, "x", str(p), "과학과·협의회", "낱말", "2025-11-18 10:00"))
        new = db.add_item("cool", "2026학년도 2학기 교과협의회 개최 안내", "새 안내", "2026-11-21 10:00:00", analyze("새 안내"))
        q = self.put("붙임.hwp")
        db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?,?,?,?,?,?,?)",
                   (new, q.name, "x", str(q), "", "받은 파일", "2026-11-21 10:00"))
        dec = tidy.Decider(db, self.env.config, self.org, self.work)
        got = dec.decide(["붙임.hwp"])
        self.assertEqual(got["붙임.hwp"][1], "출처")
        self.assertTrue(got["붙임.hwp"][0].endswith("과학과·협의회"))

    def test_official_doc_files_bundled_into_subfolder(self):
        # 0.6.87: 에듀파인 공문 본문과 [붙임] 양식 파일이 하나의 공문 묶음 폴더로 함께 정리됨
        db = self.env.db
        iid = db.add_item("edufine", "2026학년도 과학과 영재학급 운영 계획 안내", "영재학급 운영 안내", "2026-10-15 09:00:00", analyze("영재학급"))
        f1 = self.put("받은 파일/2026학년도 과학과 영재학급 운영 계획 안내.pdf")
        f2 = self.put("받은 파일/[붙임1] 영재학급 운영 계획서.hwp")
        f3 = self.put("받은 파일/[붙임2] 참가 신청서 양식.hwpx")
        for fp in (f1, f2, f3):
            db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?,?,?,?,?,?,?)",
                       (iid, fp.name, "x", str(fp), "", "받은 파일", "2026-10-15 09:00"))
        dec = tidy.Decider(db, self.env.config, self.org, self.work)
        rels = [f"받은 파일/{fp.name}" for fp in (f1, f2, f3)]
        got = dec.decide(rels)
        dirs = {got[r][0] for r in rels}
        self.assertEqual(len(dirs), 1)
        bundle = next(iter(dirs))
        self.assertIn("2026학년도 과학과 영재학급 운영 계획 안내", bundle)
        self.assertTrue(tidy._allowed_dst(dec, rels[0], bundle))


class FolderTests(Base):
    def test_folder_preview_classifies_unsorted_folder_only(self):
        self.put("내려받은것/수행평가 기준.hwp")
        self.put("내려받은것/회의록_최종.hwp", text=TEXT_A)
        self.put("내려받은것/회의록_최종2.hwp", age=86400 * 2, text=TEXT_A)
        plan = tidy.preview_folder(self.env.db, self.org, "내려받은것")
        dst = {m["src"]: m["dst"] for m in plan["moves"]}
        self.assertTrue(dst["내려받은것/수행평가 기준.hwp"].endswith("평가/수행평가 기준.hwp"))
        self.assertEqual(dst["내려받은것/회의록_최종.hwp"], "내려받은것/이전 판/회의록_최종.hwp")   # 더 오래된 판
        self.assertTrue(dst["내려받은것/회의록_최종2.hwp"].endswith("과학과·협의회/회의록_최종2.hwp"))   # 남길 판은 분류로

    def test_category_folder_only_versions(self):
        d = f"{self.year}학년도/평가"
        self.put(f"{d}/협의회 메모.hwp")       # 분류 폴더 안: 낱말이 달라도 옮기지 않음
        plan = tidy.preview_folder(self.env.db, self.org, d)
        self.assertEqual(plan["moves"], [])

    def test_bad_folder(self):
        with self.assertRaises(fileorg.OrgError):
            tidy.preview_folder(self.env.db, self.org, "../밖")

    def test_symlinked_folder_rejected_and_apply_skips_outside(self):
        outside = Path(self.env.tmp.name) / "밖"
        outside.mkdir()
        try:
            (self.work / "연결").symlink_to(outside, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("연결 폴더를 만들 수 없음")
        with self.assertRaises(fileorg.OrgError):
            tidy.preview_folder(self.env.db, self.org, "연결")
        p = self.put("회의록.hwp")
        st = p.stat()
        plan = tidy._set_plan(self.org, tidy._plan(self.work, "folder", [
            {"src": "회의록.hwp", "dst": "연결/회의록.hwp", "size": st.st_size, "mtime": st.st_mtime}]))
        res = self.org.apply(plan["id"])
        self.assertTrue(p.exists())
        self.assertFalse((outside / "회의록.hwp").exists())
        self.assertIn("바로가기", json.dumps(res, ensure_ascii=False))


class AutoTests(Base):
    def setUp(self):
        super().setUp()
        self.ai = FakeAI("1: 행사·체험학습")
        self.auto = tidy.AutoTidy(self.env.db, self.env.config, self.org, ask_factory=lambda: self.ai)
        make_category_dirs(self.work)   # F-c: 분류 폴더가 이미 있는 업무 폴더 (없는 폴더는 만들지 않고 물음)

    def test_only_new_settled_top_files_move(self):
        self.put("예전 파일.hwp", age=86400)
        now = time.time()
        self.assertEqual(self.auto.scan(now - 3600), 0)          # 처음 켬: 기준 시각만
        self.put("수행평가 기준.hwp", age=600)
        self.put("방금 받는 중.hwp", age=10)
        self.put("일정표.pdf", age=600)
        self.put("~$열린문서.hwp", age=600)
        n = self.auto.scan(now)
        self.assertEqual(n, 1)                                  # 낱말로 정한 것만 바로, AI 가 정한 것은 승인 대기 (0.6.93)
        self.assertTrue((self.work / "예전 파일.hwp").exists())
        self.assertTrue((self.work / "방금 받는 중.hwp").exists())
        self.assertTrue((self.work / f"{self.year}학년도/평가/수행평가 기준.hwp").exists())
        self.assertTrue((self.work / "일정표.pdf").exists())
        pend = self.auto.pending()
        self.assertEqual([p["src"] for p in pend], ["일정표.pdf"])
        self.assertEqual(self.auto.approve([pend[0]["id"]])["done"], 1)
        self.assertTrue((self.work / f"{self.year}학년도/행사·체험학습/일정표.pdf").exists())
        self.assertEqual(len(self.ai.prompts), 1)
        self.assertNotIn("수행평가", self.ai.prompts[0])
        self.assertEqual(self.auto.scan(now + 5), 0)           # 두 번 옮기지 않음
        hows = {r["dst"]: r["how"] for r in self.auto.recent()}
        self.assertEqual(hows[f"{self.year}학년도/평가/수행평가 기준.hwp"], "낱말")

    def test_unknown_top_file_goes_to_inbox_but_subfolder_file_stays(self):
        self.ai.answer = "모름"
        self.auto.scan(time.time() - 3600)
        self.env.db.set_meta(tidy.AUTO_META_DIRS, ["내려받기"])
        self.put("무엇.dat", age=600)
        self.put("내려받기/무엇2.dat", age=600)
        self.put("다른폴더/무엇3.dat", age=600)
        self.auto.scan()
        self.assertTrue((self.work / f"{self.year}학년도/받은 파일/무엇.dat").exists())
        self.assertTrue((self.work / "내려받기/무엇2.dat").exists())
        self.assertTrue((self.work / "다른폴더/무엇3.dat").exists())

    def test_selected_subfolder_files_move(self):
        self.auto.scan(time.time() - 3600)
        (self.work / "내려받기").mkdir()
        self.auto.set_dirs(["내려받기", "../밖", "없는폴더"])
        self.assertEqual(self.auto.dirs(), ["내려받기"])
        self.put("내려받기/평가 계획.hwp", age=600)
        self.assertEqual(self.auto.scan(), 1)
        self.assertTrue((self.work / f"{self.year}학년도/평가/평가 계획.hwp").exists())

    def test_undo_and_move_one_file(self):
        self.auto.scan(time.time() - 3600)
        self.put("평가 계획.hwp", age=600)
        self.auto.scan()
        rid = self.auto.recent()[0]["id"]
        r = self.auto.move(rid, f"{self.year}학년도/양식")
        self.assertTrue((self.work / r["path"]).exists())
        with self.assertRaises(fileorg.OrgError):
            self.auto.move(rid, "C:/Windows")
        self.auto.undo(rid)
        self.assertTrue((self.work / "평가 계획.hwp").exists())
        self.assertEqual(self.auto.scan(), 0)                   # 되돌린 파일은 다시 자동으로 옮기지 않음
        self.assertTrue((self.work / "평가 계획.hwp").exists())
        with self.assertRaises(fileorg.OrgError):
            self.auto.undo(rid)

    def test_off_clears_since_and_waits_for_other_work(self):
        self.auto.scan(time.time() - 3600)
        self.env.config.values["tidy_use"] = False
        self.put("평가 계획.hwp", age=600)
        self.assertEqual(self.auto.scan(), 0)
        self.assertIsNone(self.env.db.get_meta(tidy.AUTO_META_SINCE))
        self.env.config.values["tidy_use"] = True
        self.auto.sync()                                      # 다시 켬: 꺼진 동안 생긴 파일은 '이미 있던 파일'
        self.put("수행평가 안내.hwp", age=600)
        self.org.running = True
        self.assertEqual(self.auto.scan(), 0)
        self.org.running = False
        self.assertEqual(self.auto.scan(), 1)
        self.assertTrue((self.work / "평가 계획.hwp").exists())

    def test_new_means_not_in_list_not_mtime(self):
        self.put("예전 평가 계획.hwp", age=86400)
        self.auto.sync()
        p = self.work / "예전 평가 계획.hwp"                   # 켜기 전 파일을 고쳐도 옮기지 않음
        t = time.time() - 600
        os.utime(p, (t, t))
        self.put("복사해 온 평가표.hwp", age=400 * 86400)       # 옛 시각 그대로 복사해 온 파일은 새 파일
        self.assertEqual(self.auto.scan(), 1)
        self.assertTrue(p.exists())
        self.assertTrue((self.work / f"{self.year}학년도/평가/복사해 온 평가표.hwp").exists())

    def test_file_changed_while_waiting_is_left_for_next_time(self):
        self.auto.sync()
        p = self.put("평가 계획.hwp", age=600)
        real = tidy.Decider.decide

        def touch_then_decide(dec, rels, **kw):
            os.utime(p, None)                                   # AI 를 기다리는 사이 다시 저장됨
            return real(dec, rels, **kw)
        tidy.Decider.decide = touch_then_decide
        try:
            self.assertEqual(self.auto.scan(), 0)
        finally:
            tidy.Decider.decide = real
        self.assertTrue(p.exists())

    def stuck(self, word):
        """이름에 word 가 든 파일은 열려 있는 것처럼 옮기기를 막음 (막힌 횟수는 .tries, .on 을 끄면 닫은 것)."""
        real = os.rename

        def rename(src, dst):
            if rename.on and word in str(src):
                rename.tries += 1
                raise PermissionError("열려 있는 파일")
            return real(src, dst)
        rename.tries, rename.on = 0, True
        patcher = mock.patch.object(os, "rename", rename)
        patcher.start()
        self.addCleanup(patcher.stop)
        return rename

    def test_closed_file_move_is_logged(self):
        """열려 있어 못 옮긴 파일을 닫은 뒤 옮기면 앱 점검이 읽는 줄이 남음(처음부터 옮겨진 파일은 안 남음)."""
        self.ai.answer = "모름"
        now = time.time()
        self.auto.scan(now - 3600)
        said = lambda: self.env.db.one("SELECT 1 FROM logs WHERE message = '열려 있던 새 파일 1개를 닫으신 뒤 옮김'")
        self.put("그냥 메모.dat", age=600)
        self.assertEqual(self.auto.scan(now), 1)
        self.put("잠긴 메모.dat", age=600)
        rename = self.stuck("잠긴")
        self.assertEqual(self.auto.scan(now), 0)
        self.assertFalse(said())
        rename.on = False
        self.assertEqual(self.auto.scan(now + 600), 1)
        self.assertTrue(said())

    def test_file_that_cannot_move_waits_longer_each_time(self):
        self.ai.answer = "모름"                                  # 낱말로 못 정해 AI 에 묻고, 모른다 해 '받은 파일' 로 가는 파일
        now = time.time()
        self.auto.scan(now - 3600)
        p = self.put("잠긴 메모.dat", age=600)
        rename = self.stuck("잠긴")
        self.assertEqual(self.auto.scan(now), 0)
        self.assertEqual((rename.tries, len(self.ai.prompts)), (1, 1))
        self.assertEqual(self.auto.scan(now + 60), 0)           # 1분 뒤: 다시 해 보지 않고 AI 에도 다시 묻지 않음
        self.assertEqual((rename.tries, len(self.ai.prompts)), (1, 1))
        self.assertEqual(self.auto.scan(now + 125), 0)          # 2분 뒤 한 번 더
        self.assertEqual(rename.tries, 2)
        self.assertEqual(self.auto.scan(now + 125 + 240), 0)    # 그다음은 5분을 기다림
        self.assertEqual(rename.tries, 2)
        rename.on = False                                       # 파일을 닫음
        self.assertEqual(self.auto.scan(now + 125 + 305), 1)
        self.assertFalse(p.exists())
        self.assertTrue((self.work / f"{self.year}학년도/받은 파일/잠긴 메모.dat").exists())
        self.assertEqual(self.auto.scan(now + 125 + 400), 0)
        self.assertEqual(self.auto.retry, {})                   # 옮긴 파일의 기다림은 잊음

    def test_stuck_files_do_not_hold_back_new_files(self):
        now = time.time()
        self.auto.scan(now - 3600)
        for i in range(tidy.AUTO_BATCH):
            self.put(f"가 잠긴 평가 계획 {i:02d}.hwp", age=600)
        self.put("평가 기준.hwp", age=600)                       # 이름 차례로 한 묶음(20개) 뒤에 오는 새 파일
        rename = self.stuck("잠긴")
        self.assertEqual(self.auto.scan(now), 0)
        self.assertEqual(rename.tries, tidy.AUTO_BATCH)
        self.assertEqual(self.auto.scan(now + 60), 1)           # 못 옮긴 20개가 자리를 차지하지 않아 새 파일이 옮겨짐
        self.assertEqual(rename.tries, tidy.AUTO_BATCH)
        self.assertTrue((self.work / f"{self.year}학년도/평가/평가 기준.hwp").exists())

    def test_edited_file_is_tried_again_without_waiting(self):
        now = time.time()
        self.auto.scan(now - 3600)
        p = self.put("잠긴 평가 계획.hwp", age=600)
        rename = self.stuck("잠긴")
        self.auto.scan(now)
        t = now - 300
        os.utime(p, (t, t))                                     # 그 사이 다시 저장한 파일 (2분은 지남)
        self.auto.scan(now + 60)
        self.assertEqual(rename.tries, 2)
        self.assertEqual(len(self.auto.retry), 1)               # 예전 시각으로 적어 둔 기다림은 남지 않음

    def test_subfolder_outside_work_folder_rejected(self):
        outside = Path(self.env.tmp.name) / "밖"
        outside.mkdir()
        try:
            (self.work / "연결").symlink_to(outside, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("연결 폴더를 만들 수 없음")
        self.auto.set_dirs(["연결", "..\\밖", "../밖"])
        self.assertEqual(self.auto.dirs(), [])

    def test_undone_file_left_out_of_friday_ai_plan(self):
        self.auto.sync()
        self.put("평가 계획.hwp", age=600)
        self.auto.scan()
        self.auto.undo(self.auto.recent()[0]["id"])
        self.assertIn("평가 계획.hwp", tidy.kept_paths(self.env.db, tidy._root(self.org)))
        self.assertFalse(self.org.running)                     # 옮기는 중 표시는 끝나면 풀림

    def test_undo_waits_for_other_tidy(self):
        self.auto.sync()
        self.put("평가 계획.hwp", age=600)
        self.auto.scan()
        rid = self.auto.recent()[0]["id"]
        self.org.running = True
        with self.assertRaises(fileorg.OrgError):
            self.auto.undo(rid)
        self.org.running = False
        self.auto.undo(rid)
        self.assertFalse(self.org.running)

    def test_records_belong_to_their_work_folder(self):
        self.auto.sync()
        self.put("평가 계획.hwp", age=600)
        self.auto.scan()
        rid = self.auto.recent()[0]["id"]
        other = Path(self.env.tmp.name) / "다른업무"
        other.mkdir()
        self.env.config.values["folderdoc_folder"] = str(other)
        self.assertEqual(self.auto.recent(), [])
        with self.assertRaises(fileorg.OrgError):
            self.auto.undo(rid)

    def test_same_document_goes_to_existing_version_folder(self):
        self.put(f"{self.year}학년도/과학과·협의회/회의록_최종.hwp", age=86400)
        self.auto.scan(time.time() - 3600)
        self.put("회의록_최종2.hwp", age=600)
        self.auto.scan()
        self.assertTrue((self.work / f"{self.year}학년도/과학과·협의회/회의록_최종2.hwp").exists())
        self.assertEqual(self.auto.recent()[0]["how"], "같은 문서")


class SummaryTests(Base):
    def test_summary_counts(self):
        self.put("a_최종.hwp", text=TEXT_A)
        self.put("a_최종2.hwp", age=86400, text=TEXT_A)
        self.put(f"{self.year - 1}학년도/평가/작년.hwp")
        s = tidy.summary(self.env.db, self.org, fresh=True)
        self.assertEqual(s["versions"], 1)
        self.assertEqual(s["old_files"], 1)
        self.assertEqual(s["inbox"], 2)
        self.assertEqual(s["last_year"], 1)


if __name__ == "__main__":
    unittest.main()


from tests.test_classroom_api import ApiBase  # noqa: E402


class TidyApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.work = Path(self.env.tmp.name) / "업무"
        self.work.mkdir()
        self.env.config.values.update(folderdoc_folder=str(self.work), ai_enabled=False)
        tidy._summary_cache.clear()
        for name, age in (("안내_최종.hwp", 3), ("안내_최종2.hwp", 1)):
            p = self.work / name
            p.write_bytes(b"x")
            t = time.time() - age * 86400
            os.utime(p, (t, t))
        (self.work / "내려받기").mkdir()

    def test_summary_preview_apply_undo_and_auto_settings(self):
        code, r = self.req("GET", "/api/tidy")
        self.assertEqual(code, 200)
        self.assertEqual(r["summary"]["versions"], 1)
        self.assertIn("내려받기", r["auto"]["all_dirs"])
        code, plan = self.req("POST", "/api/tidy/preview", {"kind": "versions"})
        self.assertEqual(code, 200)
        self.assertEqual(plan["count"], 1)
        code, done = self.req("POST", "/api/tidy/apply", {"id": plan["id"], "picks": {"0": "안내_최종2.hwp"}})
        self.assertEqual((code, done["moved"]), (200, 1))
        self.assertTrue((self.work / "이전 판" / "안내_최종.hwp").exists())
        self.assertEqual(self.req("POST", "/api/fileorg/undo", {"id": done["record"]})[0], 200)
        self.assertTrue((self.work / "안내_최종.hwp").exists())
        code, a = self.req("POST", "/api/tidy/auto", {"on": False, "dirs": ["내려받기", "../밖"]})
        self.assertEqual((code, a["on"], a["dirs"]), (200, False, ["내려받기"]))
        self.assertEqual(self.req("POST", "/api/tidy/preview", {"kind": "folder", "folder": "../밖"})[0], 400)
        self.assertEqual(self.req("POST", "/api/tidy/preview", {"kind": "이상한것"})[0], 400)
        self.assertEqual(self.req("POST", "/api/tidy/open", {"path": "../../etc/passwd"})[0], 400)
        self.assertEqual(self.req("POST", "/api/tidy/auto/undo", {"id": 999})[0], 400)

    def test_moving_attachment_updates_inbox_record(self):
        attachfile.ensure_schema(self.env.db)
        p = self.work / "받은 파일" / "수행평가 기준.hwp"
        p.parent.mkdir()
        p.write_bytes(b"x")
        t = time.time() - 86400
        os.utime(p, (t, t))
        iid = self.env.db.add_item("cool", "평가 안내", "본문", "2026-11-30 10:00:00", analyze("본문"))
        self.env.db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?,?,?,?,?,?,?)",
                            (iid, p.name, "x", str(p), "", "받은 파일", "2026-11-30 10:00"))
        code, plan = self.req("POST", "/api/tidy/preview", {"kind": "source"})
        self.assertEqual(code, 200)
        code, done = self.req("POST", "/api/tidy/apply", {"id": plan["id"]})
        self.assertEqual(done["moved"], plan["count"])
        row = self.env.db.one("SELECT path, category FROM attach_files WHERE item_id = ?", (iid,))
        self.assertTrue(Path(row["path"]).exists())
        self.assertEqual(row["category"], "평가")

    def test_quarantine_api_delete_needs_confirm_and_stays_inside(self):
        # 0.6.107: '삭제' 는 격리 폴더로, 영구 삭제는 격리 폴더 안 파일만 + 확인 표시가 있어야
        code, r = self.req("POST", "/api/tidy/trash", {"paths": ["안내_최종.hwp"]})
        self.assertEqual((code, r["done"]), (200, 1))
        code, info = self.req("GET", "/api/tidy")
        self.assertEqual(info["quarantine"], 1)
        code, q = self.req("GET", "/api/tidy/quarantine")
        self.assertEqual((code, q["count"]), (200, 1))
        item = q["items"][0]
        self.assertEqual(item["orig"], "안내_최종.hwp")
        self.assertEqual(self.req("POST", "/api/tidy/quarantine/delete", {"paths": [item["path"]]})[0], 400)       # 확인 없음
        self.assertEqual(self.req("POST", "/api/tidy/quarantine/delete", {"paths": "x", "confirm": True})[0], 400)
        code, r = self.req("POST", "/api/tidy/quarantine/delete", {"paths": ["안내_최종2.hwp", "../업무/안내_최종2.hwp"], "confirm": True})
        self.assertEqual((code, r["done"], r["skipped"]), (200, 0, 2))
        self.assertTrue((self.work / "안내_최종2.hwp").exists())
        code, r = self.req("POST", "/api/tidy/quarantine/restore", {"paths": [item["path"]]})
        self.assertEqual((code, r["done"]), (200, 1))
        self.assertTrue((self.work / "안내_최종.hwp").exists())
        self.req("POST", "/api/tidy/trash", {"paths": ["안내_최종.hwp"]})
        code, r = self.req("POST", "/api/tidy/quarantine/delete", {"all": True, "confirm": True})
        self.assertEqual((code, r["done"]), (200, 1))
        self.assertFalse((self.work / "안내_최종.hwp").exists())
        self.assertTrue((self.work / "안내_최종2.hwp").exists())
        self.assertEqual(self.req("GET", "/api/tidy/quarantine")[1]["count"], 0)
