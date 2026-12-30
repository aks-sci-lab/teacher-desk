"""F3(2026-12-09 '파일 정리 한 곳' 안 A) '🧹 정리 N' 팝업 시험.

- N 은 새로 온 것만 (자료 정리를 켤 때 있던 파일·그보다 먼저 고친 파일은 예전 파일, 숫자에 안 셈)
- 들어오는 자리 = 업무 폴더 맨 위 · 학년도 폴더 안 '받은 파일' · 쿨메신저 받은 파일 폴더(레지스트리를 못 읽어도 이름으로)
- 묻는 파일(AI·비슷한 파일로 정해 승인 기다림)도 셈, [그대로]·직접 옮긴 파일은 다시 안 셈, 되돌린 파일은 다시 셈
- 줄마다 추천 폴더 칩은 업무 폴더에 실제 있는 폴더 2개까지 (AI 없이)
- 옮기기(끌어 놓기·칩·추천대로 모두)는 '직접 옮김'으로 적혀 다음 추천이 배우고 되돌리기 기록에서 되돌림
- 금요일 알림은 AI 미리보기 대신 '정리 기다리는 파일 N개' (정할 것 ③)
가짜 자료만 씀 (가짜 이름 김가온).
"""

import os
import time
import unittest
from datetime import datetime
from pathlib import Path

from desk import fileorg, folderdoc, tidy, tidywait
from desk.tidybase import AUTO_META_SINCE
from tests.test_classroom_api import ApiBase
from tests.test_tidy_f1 import Base


class Waiting(Base):
    def setUp(self):
        super().setUp()
        self.ai.answer = ""   # AI 는 안 부름 (불리면 빈 답)

    def start(self):
        """자료 정리를 켠 때: 그때 있던 파일은 기준 목록 (예전 파일)."""
        self.assertTrue(self.auto.sync())

    def count(self):
        return tidywait.count(self.db, self.org, self.auto)


class CountTests(Waiting):
    def test_only_new_files_counted(self):
        for i in range(5):
            self.put(f"쿨메신저 받은파일/쌓인 첨부 {i}.hwp", age=20 * 86400)
        self.put("맨 위 예전 파일.hwp", age=30 * 86400)
        self.start()
        c = self.count()
        self.assertEqual((c["n"], c["new"], c["old"]), (0, 0, 6))       # 쌓여 있던 50개 같은 것은 숫자에 안 셈
        self.put("쿨메신저 받은파일/새 공문 첨부.hwp", age=0)
        self.put("새 안내문.pdf", age=0)
        self.put(f"{self.year}학년도/받은 파일/받은 서식.hwpx", age=0)
        self.put(f"{self.year}학년도/평가/평가 자료.hwp", age=0)         # 들어오는 자리가 아닌 폴더는 안 셈
        c = self.count()
        self.assertEqual((c["n"], c["new"], c["old"]), (3, 3, 6))

    def test_never_turned_on_counts_nothing(self):
        """자료 정리를 켠 적이 없으면(기준 시각 없음) 모두 예전 파일 — 숫자가 갑자기 커지지 않게."""
        self.put("새 안내문.pdf", age=0)
        self.assertIsNone(self.db.get_meta(AUTO_META_SINCE))
        c = self.count()
        self.assertEqual((c["n"], c["old"]), (0, 1))

    def test_arrival_time_not_edit_time(self):
        """쿨메신저 첨부·USB 복사처럼 고친 날이 옛날이어도 켠 뒤에 들어오면 새 파일 (윈도우는 만든 시각이 새로 잡힘)."""
        self.start()
        # 파일 시각은 몇 ms 단위로 끊겨 켠 시각보다 살짝 앞설 수 있으므로 켠 때를 1초 앞으로
        self.db.set_meta(AUTO_META_SINCE, {**self.db.get_meta(AUTO_META_SINCE), "at": time.time() - 1})
        self.put("쿨메신저 받은파일/작년에 만든 서식.hwp", age=400 * 86400)
        self.assertEqual(self.count()["new"], 1)

    def test_files_before_switch_on_in_unwatched_inbox_are_old(self):
        """자동 정리가 보지 않는 '받은 파일' 폴더는 기준 목록이 없음: 켜기 전에 들어온 파일은 들어온 시각으로 예전 파일."""
        self.put(f"{self.year}학년도/받은 파일/전에 받은 서식.hwp", age=40 * 86400)
        self.start()
        self.db.set_meta(AUTO_META_SINCE, {**self.db.get_meta(AUTO_META_SINCE), "at": time.time() + 5})   # 만든 시각도 켜기 전
        c = self.count()
        self.assertEqual((c["n"], c["old"]), (0, 1))

    def test_cool_folder_by_name_without_registry(self):
        """학교 PC 처럼 쿨메신저 받은 폴더가 업무 폴더 안: 레지스트리를 못 읽어도 이름 규칙으로 들어오는 자리."""
        auto = tidy.AutoTidy(self.db, self.env.config, self.org, ask_factory=lambda: self.ai, download_dir=lambda: None)
        auto.sync()
        self.put("쿨메신저 받은 파일 2/새 첨부.hwp", age=0)
        self.put(f"{self.year - 2}학년도/받은 파일/옛 서식.hwp", age=0)   # 오래된 문서 자리는 안 봄
        c = tidywait.count(self.db, self.org, auto)
        self.assertEqual(c["new"], 1)

    def test_no_folder_gives_zero(self):
        self.env.config.values["folderdoc_folder"] = str(self.work / "없는 폴더")
        self.assertEqual(self.count(), {"n": 0, "pending": 0, "new": 0, "old": 0})

    def test_pending_counted_while_file_exists(self):
        self.start()
        root = tidy._root(self.org)
        p = self.put("쿨메신저 받은파일/체험학습 계획.hwp", age=0)
        self.auto._record(root, "쿨메신저 받은파일/체험학습 계획.hwp", f"{self.year}학년도/행사/체험학습 계획.hwp",
                          1, p.stat().st_mtime, "AI", "pending", "2026-12-09 10:00")
        c = self.count()
        self.assertEqual((c["n"], c["pending"], c["new"]), (1, 1, 0))   # 묻는 파일은 새 파일로 두 번 세지 않음
        w = tidywait.waiting(self.db, self.org, self.auto)
        self.assertEqual(w["pending"][0]["how"], "AI 가 고름")
        self.assertEqual(w["pending"][0]["dst"], f"{self.year}학년도/행사")
        self.assertEqual(w["pending"][0]["where"], "쿨메신저 받은파일")
        p.unlink()
        self.assertEqual(self.count()["n"], 0)                           # 파일이 없어지면 안 셈


class DecidedTests(Waiting):
    def test_keep_reject_and_undo(self):
        self.start()
        root = tidy._root(self.org)
        self.put("자주 쓰는 양식.hwp", age=0)
        self.put("새 안내문.pdf", age=0)
        self.assertEqual(self.count()["n"], 2)
        self.assertEqual(tidywait.keep(self.auto, ["자주 쓰는 양식.hwp", "../밖.hwp", "없는 파일.hwp"]), 1)
        self.assertEqual(self.count()["n"], 1)                           # [그대로] 는 다시 안 셈
        p = self.put("쿨메신저 받은파일/회의록.hwp", age=0)
        self.auto._record(root, "쿨메신저 받은파일/회의록.hwp", "회의/회의록.hwp", 1, p.stat().st_mtime, "AI", "pending", "x")
        rid = self.db.one("SELECT id FROM auto_tidy WHERE state = 'pending'")["id"]
        self.assertEqual(self.count()["n"], 2)
        self.auto.reject([rid])                                         # 묻는 파일 [그대로]
        self.assertEqual(self.count()["n"], 1)
        (self.work / "회의").mkdir()
        self.auto.move_file("새 안내문.pdf", "회의")                     # 직접 옮김 → 기다림에서 빠짐
        self.assertEqual(self.count()["n"], 0)
        mid = self.db.one("SELECT id FROM auto_tidy WHERE how = '직접' AND state = 'moved'")["id"]
        self.auto.undo(mid)                                             # 잘못 옮겨 되돌리면 다시 기다림
        self.assertTrue((self.work / "새 안내문.pdf").exists())
        self.assertEqual(self.count()["n"], 1)

    def _ask(self, name, dst):
        p = self.put(f"쿨메신저 받은파일/{name}", age=0)
        st = p.stat()
        self.auto._record(tidy._root(self.org), f"쿨메신저 받은파일/{name}", f"{dst}/{name}", st.st_size, st.st_mtime, "AI", "pending", "2026-12-25 10:00")
        return self.db.one("SELECT id FROM auto_tidy WHERE state = 'pending' ORDER BY id DESC LIMIT 1")["id"]

    def test_asked_file_goes_to_other_folder_and_back(self):
        """묻는 파일의 [다른 곳…]·폴더로 끌기 (12-25 기능 검증 59): 고른 폴더로 옮기고, 물음은 끝나고, 되돌리기 됨."""
        self.start()
        (self.work / "회의").mkdir()
        rid = self._ask("회의록.hwp", f"{self.year}학년도/행사")
        with self.assertRaises(tidy.TidyError):
            self.auto.move(rid, "없는 폴더")
        r = self.auto.move(rid, "회의")
        self.assertTrue((self.work / "회의/회의록.hwp").exists())
        self.assertEqual(self.count()["n"], 0)
        self.auto.undo(int(r["undo"].split(":")[1]))
        self.assertTrue((self.work / "쿨메신저 받은파일/회의록.hwp").exists())
        rid = self._ask("명단.hwp", "회의")
        self.auto.move(rid, "")                                         # 업무 폴더 맨 위로 끌기
        self.assertTrue((self.work / "명단.hwp").exists())

    def test_approve_keeps_rule_name(self):
        """12-28 점검 60: 규칙으로 고른 자리를 승인하면 'AI(승인)'이 아니라 그 규칙 이름으로 남음."""
        self.start()
        a, b = self._ask("가.hwp", "회의"), self._ask("나.hwp", "회의")
        self.db.execute("UPDATE auto_tidy SET how = '낱말' WHERE id = ?", (a,))
        self.auto.approve([a, b])
        self.assertEqual([self.db.one("SELECT how FROM auto_tidy WHERE id = ?", (i,))["how"] for i in (a, b)], ["낱말(승인)", "AI(승인)"])

    def test_approve_gives_undo_numbers(self):
        """[추천대로 모두 옮기기] 알림의 [되돌리기]가 묻는 파일도 되돌리게 번호를 돌려줌 (61)."""
        self.start()
        a, b = self._ask("가.hwp", "회의"), self._ask("나.hwp", "회의")
        r = self.auto.approve([a, b, 9999])
        self.assertEqual((r["done"], r["skipped"], r["undo"]), (2, 1, [f"auto:{a}", f"auto:{b}"]))
        for x in r["undo"]:
            self.auto.undo(int(x.split(":")[1]))
        self.assertTrue((self.work / "쿨메신저 받은파일/가.hwp").exists() and (self.work / "쿨메신저 받은파일/나.hwp").exists())


class SameFileKeepTests(Waiting):
    def test_filed_copy_is_kept_in_both_lists(self):
        """똑같은 파일은 '여러 판'·'똑같은 파일' 두 칸 모두 제자리 것을 남김 (57). 받은 쪽이 새것이어도 옛것이어도."""
        for i, (cool, home) in enumerate(((0, 9), (9, 0))):
            data = f"같은 내용 {i}".encode()
            for rel, days in ((f"쿨메신저 받은 파일/실험 안내{i}.hwp", cool), (f"과학과/실험 안내{i}.hwp", home)):
                p = self.put(rel, data=data, age=days * 86400)
                self.db.execute("INSERT INTO folder_files(path, folder, size, mtime, hash, text) VALUES(?,?,?,?,?,'')",
                                (rel, folderdoc.index_key(str(self.work)), len(data), p.stat().st_mtime, f"H{i}"))
        vers = [g for g in tidy.find_versions(self.db, self.work) if g["kind"] == "same"]
        dups = tidy.find_duplicates(self.work)["groups"]
        for groups in (vers, dups):
            keep = sorted(f["path"] for g in groups for f in g["files"] if f["keep"])
            self.assertEqual(keep, ["과학과/실험 안내0.hwp", "과학과/실험 안내1.hwp"])


class ChipTests(Waiting):
    def test_chips_are_real_folders_learned_from_past(self):
        self.start()
        for n in ("1학기 수행평가 채점표.hwp", "수행평가 기준표.hwp", "2학기 수행평가 계획.hwp"):
            self.put(f"{self.year}학년도/평가/{n}")
        self.put(f"{self.year}학년도/행사/체험학습 안내.hwp")
        self.put("2학기 수행평가 채점표.hwp", age=0)
        w = tidywait.waiting(self.db, self.org, self.auto)
        self.assertEqual(w["n"], 1)
        f = w["files"][0]
        self.assertEqual((f["where"], f["kind"]), ("업무 폴더 맨 위", "top"))
        self.assertTrue(f["chips"])
        self.assertLessEqual(len(f["chips"]), tidywait.CHIPS)
        self.assertEqual(f["chips"][0]["dir"], f"{self.year}학년도/평가")
        for c in f["chips"]:
            self.assertTrue((self.work / c["dir"]).is_dir())
            self.assertTrue(c["why"])
        self.assertIn(f"{self.year}학년도/평가", w["dirs"])
        self.assertEqual(self.ai.prompts, [])                           # AI 안 부름

    def test_old_files_only_when_asked(self):
        self.put("예전 파일.hwp", age=30 * 86400)
        self.start()
        w = tidywait.waiting(self.db, self.org, self.auto)
        self.assertEqual((w["old"], w["old_files"]), (1, []))
        w = tidywait.waiting(self.db, self.org, self.auto, old=True)
        self.assertEqual(w["old_files"][0]["name"], "예전 파일.hwp")


class WeeklyTextTests(unittest.TestCase):
    def test_text(self):
        self.assertIsNone(tidywait.weekly_text({"n": 0, "pending": 0, "new": 0}))
        t = tidywait.weekly_text({"n": 3, "pending": 1, "new": 2})
        self.assertIn("정리 기다리는 파일 3개", t)
        self.assertIn("옮기기 전에 묻는 파일 1개", t)
        self.assertIn("새로 들어온 파일 2개", t)
        self.assertIn("[🧹 정리 3]", t)


class WeeklyTests(Waiting):
    def test_friday_sends_count_once(self):
        class Bot:
            token, chat_id = "t", 1

            def __init__(self):
                self.sent = []

            def send(self, text, chat_id=None, buttons=None, keyboard=False):
                self.sent.append(text)

        self.env.config.values["fileorg_weekly"] = True
        bot = Bot()
        weekly = fileorg.WeeklyTidy(self.db, self.env.config, self.org, bot, auto=self.auto)
        self.start()
        self.assertEqual(weekly.tick(datetime(2026, 12, 4, 17, 0)), "none")      # 기다리는 파일이 없으면 안 보냄
        self.put("쿨메신저 받은파일/새 첨부.hwp", age=0)
        self.assertIsNone(weekly.tick(datetime(2026, 12, 4, 18, 0)))             # 한 주에 한 번
        self.assertEqual(weekly.tick(datetime(2026, 12, 11, 17, 0)), "sent")
        self.assertIn("정리 기다리는 파일 1개", bot.sent[0])
        self.assertTrue((self.work / "쿨메신저 받은파일/새 첨부.hwp").exists())   # 알림만, 옮기지 않음
        self.assertEqual(self.ai.prompts, [])


class WaitingApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.work = Path(self.env.tmp.name).resolve() / "업무"
        self.year = fileorg.school_year(time.time())
        (self.work / f"{self.year}학년도" / "평가").mkdir(parents=True)
        self.env.config.values.update(folderdoc_folder=str(self.work), tidy_use=True)
        self.app.auto_tidy.sync()
        tidy._summary_cache.clear()

    def put(self, rel, age=0):
        p = self.work / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x")
        t = time.time() - age
        os.utime(p, (t, t))
        return p

    def test_off_when_switches_off(self):
        self.put("새 안내문.pdf")
        code, r = self.req("GET", "/api/tidy/waiting?count=1")
        self.assertEqual((code, r["n"]), (200, 1))
        self.env.config.values["tidy_use"] = False
        code, r = self.req("GET", "/api/tidy/waiting?count=1")
        self.assertEqual((r["n"], r["off"]), (0, True))
        code, r = self.req("GET", "/api/tidy/waiting")
        self.assertEqual((r["files"], r["off"]), ([], True))

    def test_move_records_direct_and_undo(self):
        self.put("김가온 수행평가 안내.hwp")
        code, r = self.req("GET", "/api/tidy/waiting")
        self.assertEqual((code, r["n"], r["files"][0]["path"]), (200, 1, "김가온 수행평가 안내.hwp"))
        dst = f"{self.year}학년도/평가"
        code, r = self.req("POST", "/api/tidy/waiting/move", {"moves": [{"path": "김가온 수행평가 안내.hwp", "dir": dst},
                                                                        {"path": "없는 파일.hwp", "dir": dst}]})
        self.assertEqual((code, r["moved"], len(r["failed"])), (200, 1, 1))
        self.assertTrue((self.work / dst / "김가온 수행평가 안내.hwp").exists())
        self.assertTrue(r["done"][0]["undo"].startswith("auto:"))
        row = self.env.db.one("SELECT how, state FROM auto_tidy WHERE dst = ? AND state = 'moved'", (f"{dst}/김가온 수행평가 안내.hwp",))
        self.assertEqual(row["how"], "직접")                                     # 다음 추천이 배움
        self.assertEqual(self.req("GET", "/api/tidy/waiting?count=1")[1]["n"], 0)
        code, r = self.req("POST", "/api/tidy/history/undo", {"id": r["done"][0]["undo"]})   # 알림의 [되돌리기]
        self.assertEqual(code, 200)
        self.assertTrue((self.work / "김가온 수행평가 안내.hwp").exists())

    def test_move_to_new_folder_and_bad_input(self):
        self.put("겨울방학 안내.hwp")
        code, r = self.req("POST", "/api/tidy/waiting/move", {"moves": [{"path": "겨울방학 안내.hwp", "new_name": "겨울방학"}]})
        self.assertEqual((code, r["moved"]), (200, 1))
        self.assertTrue((self.work / f"{self.year}학년도" / "겨울방학" / "겨울방학 안내.hwp").exists())
        self.put("또 안내.hwp")
        code, r = self.req("POST", "/api/tidy/waiting/move", {"moves": [{"path": "또 안내.hwp", "new_name": "a/b"}]})
        self.assertEqual((r["moved"], len(r["failed"])), (0, 1))                 # 쓸 수 없는 이름
        code, r = self.req("POST", "/api/tidy/waiting/move", {"moves": [{"path": "또 안내.hwp", "dir": "../밖"}]})
        self.assertEqual(r["moved"], 0)
        code, r = self.req("POST", "/api/tidy/waiting/move", {"moves": []})
        self.assertEqual(code, 400)
        self.assertTrue((self.work / "또 안내.hwp").exists())

    def test_keep(self):
        self.put("자주 쓰는 양식.hwp")
        code, r = self.req("POST", "/api/tidy/waiting/keep", {"paths": ["자주 쓰는 양식.hwp"]})
        self.assertEqual((code, r["kept"]), (200, 1))
        self.assertEqual(self.req("GET", "/api/tidy/waiting?count=1")[1]["n"], 0)
        code, r = self.req("POST", "/api/tidy/waiting/keep", {"paths": "x"})
        self.assertEqual(code, 400)


class ScreenTextTests(unittest.TestCase):
    """이름은 '정리 기다리는 파일' 하나 (검토 12), 텔레그램 도움말도 같이 (AGENTS: BOT_MENU·SUBMENUS·HELP)."""

    def test_names(self):
        from desk import chatact
        from desk.tg import common
        self.assertIn("정리 기다리는 파일", common.HELP)
        self.assertNotIn("AI 분류 미리보기가 옵니다", common.HELP)
        self.assertNotIn("정리 도우미", common.HELP)
        self.assertEqual(chatact.plan_open("정리 기다리는 파일 보여 줘")["view"], "tidy")
        web = Path(__file__).resolve().parent.parent / "web" / "js"
        pop = (web / "views" / "tidypop.js").read_text(encoding="utf-8")
        self.assertIn("'정리 기다리는 파일'", pop)
        self.assertIn("'겹친 파일'", pop)
        self.assertIn("'되돌리기'", pop)
        self.assertIn("openTidyPop", (web / "views" / "files.js").read_text(encoding="utf-8"))
        self.assertIn("TIDY_TYPE", (web / "attachdrag.js").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
