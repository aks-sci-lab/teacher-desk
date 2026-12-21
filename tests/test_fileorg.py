"""0.6.32 파일 정리(desk/fileorg.py)와 과부하 막기(옮긴 파일 다시 읽지 않기·CLI 한 번에 하나) 시험."""

import os
import subprocess
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import cliai, collect, fileorg, folderdoc
from desk.telegram import Bot
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg, press


class FileOrgTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.root = Path(self.env.tmp.name) / "업무"
        self.root.mkdir()
        (self.root / "협의회 회의록.hwp").write_bytes(b"a" * 10)
        (self.root / "성적 일람.xlsx").write_bytes(b"b" * 20)
        (self.root / "안내.pdf").write_bytes(b"c" * 30)
        (self.root / "메모.xyz").write_bytes(b"d")            # 모르는 종류는 그대로
        (self.root / "~$잠김.hwp").write_bytes(b"x")          # 임시 파일은 건너뜀
        (self.root / "기존").mkdir()
        (self.root / "기존" / "안쪽.hwp").write_bytes(b"e")
        self.env.config.values["folderdoc_folder"] = str(self.root)
        self.moved = []
        self.org = fileorg.Organizer(self.env.db, self.env.config, Path(self.env.tmp.name) / "data" / "fileorg",
                                     on_moved=lambda root, pairs: self.moved.extend(pairs))

    def tearDown(self):
        self.env.close()

    def names(self):
        return sorted(p.relative_to(self.root).as_posix() for p in self.root.rglob("*") if p.is_file())

    def test_preview_touches_nothing_then_apply_and_undo(self):
        before = self.names()
        plan = self.org.preview("type")
        self.assertEqual(self.names(), before)                 # 미리보기는 옮기지 않음
        self.assertEqual({m["src"] for m in plan["moves"]}, {"협의회 회의록.hwp", "성적 일람.xlsx", "안내.pdf"})
        r = self.org.apply(plan["id"])
        self.assertEqual(r["moved"], 3)
        self.assertIn("한글 문서/협의회 회의록.hwp", self.names())
        self.assertIn("기존/안쪽.hwp", self.names())           # 하위 폴더는 그대로
        self.assertIn("메모.xyz", self.names())
        self.assertEqual(len(self.moved), 3)
        with self.assertRaises(fileorg.OrgError):              # 같은 미리보기로 두 번 옮기지 않음
            self.org.apply(plan["id"])
        u = self.org.undo()
        self.assertEqual(u["restored"], 3)
        self.assertEqual(self.names(), before)
        self.assertFalse((self.root / "한글 문서").exists())   # 새로 만든 빈 폴더는 지움
        with self.assertRaises(fileorg.OrgError):
            self.org.undo()

    def test_never_overwrites_and_skips_changed_files(self):
        (self.root / "한글 문서").mkdir()
        (self.root / "한글 문서" / "협의회 회의록.hwp").write_bytes(b"old")
        plan = self.org.preview("type")
        dst = {m["src"]: m["dst"] for m in plan["moves"]}
        self.assertEqual(dst["협의회 회의록.hwp"], "한글 문서/협의회 회의록 (2).hwp")
        (self.root / "안내.pdf").write_bytes(b"changed!")      # 미리보기 뒤에 바뀜
        r = self.org.apply(plan["id"])
        self.assertEqual(r["moved"], 2)
        self.assertEqual(r["skipped"][0]["file"], "안내.pdf")
        self.assertEqual((self.root / "한글 문서" / "협의회 회의록.hwp").read_bytes(), b"old")

    def test_keyword_and_month_modes(self):
        with self.assertRaises(fileorg.OrgError):
            self.org.preview("keyword", rules_text="")
        plan = self.org.preview("keyword", rules_text="협의회: 회의록, 협의\n성적: 성적")
        self.assertEqual({m["dst"] for m in plan["moves"]}, {"협의회/협의회 회의록.hwp", "성적/성적 일람.xlsx"})
        self.assertIn("협의회", self.org.rules())
        with self.assertRaises(fileorg.OrgError):
            fileorg.parse_rules("나쁜/이름: 낱말")
        os.utime(self.root / "안내.pdf", (1700000000, 1700000000))   # 2023-11
        plan = self.org.preview("month")
        self.assertIn("2023-11/안내.pdf", {m["dst"] for m in plan["moves"]})
        plan = self.org.preview("type", recursive=True)
        self.assertIn("기존/안쪽.hwp", {m["src"] for m in plan["moves"]})

    # ---- 옮기는 도중 기록 (코드 분석 리포트: 기록을 끝에 한 번만 써서, 도중에 꺼지면 되돌릴 수 없었음)
    def stop_after(self, count):
        """count 개를 옮긴 다음 파일에서 앱이 꺼진 것처럼 (OSError 가 아닌 오류)."""
        real, calls = os.rename, []

        def rename(src, dst):
            if len(calls) >= count:
                raise RuntimeError("꺼짐")
            calls.append(dst)
            return real(src, dst)
        return patch.object(fileorg.os, "rename", rename)

    def parts(self):
        return sorted(p.name for p in self.org.log_dir.glob("*.part"))

    def test_moves_made_before_a_crash_can_still_be_undone(self):
        before = self.names()
        plan = self.org.preview("type")
        with self.stop_after(2), self.assertRaises(RuntimeError):
            self.org.apply(plan["id"])
        self.assertEqual(len(set(before) - set(self.names())), 2)   # 두 개는 이미 옮겨진 채
        self.assertFalse(self.org.running)
        again = fileorg.Organizer(self.env.db, self.env.config, self.org.log_dir)   # 앱을 다시 켠 것처럼
        hist = again.history()
        self.assertEqual([(h["moved"], h["undone"]) for h in hist], [(2, False)])
        self.assertEqual(self.parts(), [])                     # 도중 기록은 보통 기록으로 바뀜
        self.assertEqual(again.undo()["restored"], 2)
        self.assertEqual(self.names(), before)
        self.assertEqual([p.name for p in self.root.iterdir() if p.is_dir()], ["기존"])   # 새로 만든 빈 폴더도 지움
        self.assertEqual(len(again.history()), 1)              # 다시 읽어도 기록이 늘지 않음

    def test_finished_move_leaves_one_record_and_no_half_record(self):
        plan = self.org.preview("type")
        seen = []
        real = os.rename

        def rename(src, dst):
            seen.append((len(self.org.history()), self.parts()))   # 옮기는 중에 목록을 읽어도 도중 기록은 그대로
            return real(src, dst)
        with patch.object(fileorg.os, "rename", rename):
            self.assertEqual(self.org.apply(plan["id"])["moved"], 3)
        self.assertEqual([n for n, _parts in seen], [0, 0, 0])
        self.assertTrue(all(len(parts) == 1 for _n, parts in seen))
        self.assertEqual(self.parts(), [])
        self.assertEqual([h["moved"] for h in self.org.history()], [3])

    def test_half_record_keeps_only_files_that_really_moved(self):
        from desk import tidyhist
        jr = tidyhist.Journal(self.org.log_dir, {"id": "가짜기록", "at": "2026-12-14 10:00:00",
                                                 "folder": str(self.root), "mode": "type"})
        jr.add(dir="한글 문서")
        jr.add(src="협의회 회의록.hwp", dst="한글 문서/협의회 회의록.hwp")
        jr.add(src="안내.pdf", dst="PDF/안내.pdf")           # 적기만 하고 옮기기 전에 꺼짐
        jr.close()
        with open(jr.path, "a", encoding="utf-8") as f:
            f.write('{"src": "성적 일')                         # 쓰다 끊긴 줄
        (self.root / "한글 문서").mkdir()
        os.rename(self.root / "협의회 회의록.hwp", self.root / "한글 문서" / "협의회 회의록.hwp")
        gone = self.root.with_name("없는 폴더")
        other = tidyhist.Journal(self.org.log_dir, {"id": "다른폴더", "at": "2026-12-14 09:00:00",
                                                    "folder": str(gone), "mode": "type"})
        other.add(src="가.hwp", dst="한글 문서/가.hwp")
        other.close()
        records = [r for _p, r in self.org.records()]
        self.assertEqual([(r["id"], r["moves"], r.get("partial")) for r in records],
                         [("가짜기록", [{"src": "협의회 회의록.hwp", "dst": "한글 문서/협의회 회의록.hwp"}], True)])
        self.assertEqual(self.parts(), [other.path.name])      # 폴더가 안 보이는 기록은 지우지 않고 둠
        self.assertEqual(self.org.undo("가짜기록")["restored"], 1)
        self.assertTrue((self.root / "협의회 회의록.hwp").exists())
        self.assertFalse((self.root / "한글 문서").exists())

    def test_file_is_not_moved_when_the_record_cannot_be_written(self):
        from desk import tidyhist
        plan = self.org.preview("type")
        real = tidyhist.Journal.add

        def add(jr, **row):
            if row.get("src") == "안내.pdf":
                raise OSError(28, "No space left on device")
            return real(jr, **row)
        with patch.object(tidyhist.Journal, "add", add):
            r = self.org.apply(plan["id"])
        self.assertEqual((r["moved"], [x["file"] for x in r["skipped"]]), (2, ["안내.pdf"]))
        self.assertTrue((self.root / "안내.pdf").exists())     # 되돌릴 기록 없이 옮기지 않음
        self.assertEqual(self.org.undo()["restored"], 2)

    def test_refuses_big_or_app_folders(self):
        with self.assertRaises(fileorg.OrgError):
            fileorg.check_folder(Path.home())
        with self.assertRaises(fileorg.OrgError):
            fileorg.check_folder(self.root, app_dir=self.root / "기존")
        with patch.dict(os.environ, {"ProgramFiles": str(self.root / "기존")}):
            with self.assertRaisesRegex(fileorg.OrgError, "시스템"):
                fileorg.check_folder(self.root / "기존")
        busy = fileorg.Organizer(self.env.db, self.env.config, Path(self.env.tmp.name) / "x", busy=lambda: "index")
        plan = busy.preview("type")
        with self.assertRaisesRegex(fileorg.OrgError, "색인"):
            busy.apply(plan["id"])


class MovedFilesTests(unittest.TestCase):
    """파일을 옮기거나 이름만 바꾸면 다시 읽지 않음 (2026-11-30 재부팅 전 수집이 옮긴 파일을 모두 다시 읽어 1분 50초)."""

    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_collect_does_not_reread_moved_file(self):
        e = self.env
        (e.cool / "회의 안내.txt").write_text("내일 오후 4시 협의회", encoding="utf-8")
        self.assertEqual(e.collector.run("manual")["items"], 1)
        (e.cool / "협의회").mkdir()
        os.rename(e.cool / "회의 안내.txt", e.cool / "협의회" / "회의 안내.txt")
        with patch("desk.collect.read_document", side_effect=AssertionError("다시 읽음")):
            s = e.collector.run("manual")
        self.assertEqual(s["items"], 0)
        row = e.db.one("SELECT file_path FROM items")
        self.assertTrue(row["file_path"].endswith(os.path.join("협의회", "회의 안내.txt")))

    def test_cloud_only_files_read_a_few_at_a_time(self):
        e = self.env
        for n in range(8):
            (e.cool / f"자료{n}.txt").write_text(f"자료 {n} 내용입니다", encoding="utf-8")
        with patch("desk.collect.cloud_only", return_value=True):
            s = e.collector.run("manual")
        self.assertEqual(s["items"], collect.CLOUD_READS_PER_RUN)
        self.assertEqual(e.collector.run("manual")["items"], 8 - collect.CLOUD_READS_PER_RUN)

    def test_folder_index_keeps_summary_of_moved_file(self):
        root = Path(self.env.tmp.name) / "업무"
        root.mkdir()
        (root / "계획.txt").write_text("체험학습 계획", encoding="utf-8")
        calls = []
        folderdoc.index_folder(self.env.db, root, summarize=lambda rel, text: calls.append(rel) or "요약")
        (root / "행사").mkdir()
        os.rename(root / "계획.txt", root / "행사" / "계획.txt")
        st = folderdoc.index_folder(self.env.db, root, summarize=lambda rel, text: calls.append(rel) or "요약")
        self.assertEqual(calls, ["계획.txt"])                  # AI 로 다시 요약하지 않음
        self.assertEqual(st.get("moved"), 1)
        row = self.env.db.one("SELECT path, summary FROM folder_files")
        self.assertEqual((row["path"], row["summary"]), ("행사/계획.txt", "요약"))


class CliLoadTests(unittest.TestCase):
    def test_one_cli_at_a_time(self):
        active, most = [0], [0]
        lock = threading.Lock()

        def fake_run(cmd, **kw):
            with lock:
                active[0] += 1
                most[0] = max(most[0], active[0])
            time.sleep(0.05)
            with lock:
                active[0] -= 1
            return subprocess.CompletedProcess(cmd, 0, "답", "")

        with patch("desk.cliai.find", return_value="claude"), patch("desk.cliai._run", side_effect=fake_run), \
                patch("desk.cliai.GAP_SECONDS", 0):
            ts = [threading.Thread(target=cliai.ask, args=("claude_cli", "", "질문", "시스템")) for _ in range(4)]
            for t in ts:
                t.start()
            for t in ts:
                t.join()
        self.assertEqual(most[0], 1)

    def test_timeout_kills_process(self):
        cmd = [sys.executable, "-c", "import time; time.sleep(30)"]
        t0 = time.monotonic()
        with tempfile_dir() as cwd:
            with self.assertRaises(subprocess.TimeoutExpired):
                cliai._run(cmd, input="", timeout=0.5, cwd=cwd, env=dict(os.environ))
        self.assertLess(time.monotonic() - t0, 15)


def tempfile_dir():
    import tempfile
    return tempfile.TemporaryDirectory()


class TelegramTidyTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.root = Path(self.env.tmp.name) / "업무"
        self.root.mkdir()
        (self.root / "안내.pdf").write_bytes(b"x")
        self.env.config.values.update(folderdoc_folder=str(self.root), tidy_use=True)   # F4 자료 정리 켬
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.bot.fileorg = fileorg.Organizer(self.env.db, self.env.config, Path(self.env.tmp.name) / "fo")
        self.env.db.set_meta("telegram_chat_id", CHAT)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def test_tidy_preview_apply_undo(self):
        first = self.bot.handle_update(msg("/정리"))
        self.assertIn("AI 분류 — 파일 이름과 색인 요약만 보고", first)   # F2 ②: 종류·연월·주제 단추는 숨김
        self.assertNotIn("종류별", first)
        self.assertNotIn("fo:p:type", str(self.fake.sent[-1]))
        text = self.bot.handle_update(press("fo:p:type"))
        self.assertIn("안내.pdf → PDF/안내.pdf", text)
        self.assertTrue((self.root / "안내.pdf").exists())     # 미리보기만
        plan_id = self.bot.fileorg.plan["id"]
        self.assertIn("1개를 옮겼습니다", self.bot.handle_update(press(f"fo:a:{plan_id}")))
        self.assertTrue((self.root / "PDF" / "안내.pdf").exists())
        self.assertIn("되돌릴까요", self.bot.handle_update(msg("/정리 되돌리기")))
        rec = self.bot.fileorg.history()[0]["id"]
        self.assertIn("제자리로", self.bot.handle_update(press(f"fo:u:{rec}")))
        self.assertTrue((self.root / "안내.pdf").exists())


if __name__ == "__main__":
    unittest.main()
