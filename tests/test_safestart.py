"""깨진 설정·자료 파일로도 켜지는지 (코드 분석 리포트 ④). 자료는 모두 가짜(김가온·이하늘)."""
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from desk import background, cloudsync, dbread, safestart
from desk import config as config_mod
from desk.config import Config
from desk.db import DB
from tests.test_classroom_api import ApiBase

ROOT = Path(__file__).resolve().parents[1]
GARBAGE = b"this is not a database at all " * 50
WHEN = datetime(2026, 12, 14, 8, 10, 5)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.path = self.dir / "config.json"
        self.data = self.dir / "data"

    def write_config(self, **more):
        self.path.write_text(json.dumps({"data_dir": str(self.data), "auto_update": False, **more}), encoding="utf-8")

    def config(self):
        return Config(self.path)

    def make_db(self, *names):
        """가짜 학생이 든 자료 파일을 만들고 닫음."""
        self.data.mkdir(exist_ok=True)
        db = DB(self.data / "desk.db")
        for i, name in enumerate(names, 1):
            db.conn.execute("INSERT INTO students (number, name) VALUES (?, ?)", (i, name))
        db.conn.commit()
        return db

    def save_backup(self, db, name):
        folder = self.data / "backups"
        folder.mkdir(exist_ok=True)
        dbread.backup_to(db, folder / name)
        return folder / name

    def students(self):
        con = sqlite3.connect(self.data / "desk.db")
        try:
            return [r[0] for r in con.execute("SELECT name FROM students ORDER BY number")]
        finally:
            con.close()

    def broken_files(self, pattern="desk.broken-*"):
        return sorted(p.name for p in self.data.glob(pattern))


class ConfigTests(Base):
    def test_healthy_file_keeps_a_spare_copy_and_saving_refreshes_it(self):
        self.write_config(school_name="가온고")
        c = self.config()
        self.assertIsNone(c.recovered)
        spare = self.dir / "config.bak.json"
        self.assertEqual(json.loads(spare.read_text(encoding="utf-8")), json.loads(self.path.read_text(encoding="utf-8")))
        c.set_value("school_name", "하늘고")
        self.assertEqual(json.loads(spare.read_text(encoding="utf-8"))["school_name"], "하늘고")

    def test_broken_file_starts_from_the_spare_copy_and_is_kept_aside(self):
        self.write_config(school_name="가온고", port=18990)
        self.config()                                   # 잘 읽힌 설정이 한 벌 남음
        self.path.write_text('{"school_name": "가온고", "port": 18990,', encoding="utf-8")   # 손으로 고치다 깨뜨림
        c = self.config()
        self.assertEqual((c["school_name"], c["port"]), ("가온고", 18990))
        self.assertEqual(c.recovered["source"], "backup")
        moved = self.dir / c.recovered["moved"]
        self.assertRegex(moved.name, r"^config\.broken-\d{8}-\d{6}\.json$")
        self.assertEqual(moved.read_text(encoding="utf-8"), '{"school_name": "가온고", "port": 18990,')   # 지우지 않음
        self.assertEqual(json.loads(self.path.read_text(encoding="utf-8"))["port"], 18990)   # 다음엔 그냥 켜짐
        self.assertIsNone(self.config().recovered)

    def test_broken_file_without_a_spare_copy_starts_like_a_new_install(self):
        for text in ("{깨짐", "[]", "", "\xff\xfe"):
            with self.subTest(text=text):
                for old in self.dir.glob("config*"):
                    old.unlink()
                self.path.write_bytes(text.encode("latin-1") if text.startswith("\xff") else text.encode("utf-8"))
                c = self.config()
                self.assertEqual(c.recovered["source"], "defaults")
                self.assertEqual(c["port"], config_mod.DEFAULTS["port"])
                self.assertTrue(all(c.values.get(flag) for flag in config_mod.MIGRATIONS))   # 새 설치와 같은 기본값
                self.assertFalse(self.path.exists())
                self.assertTrue((self.dir / c.recovered["moved"]).exists())

    def test_notepad_mark_at_the_front_is_not_broken(self):
        self.path.write_bytes(b"\xef\xbb\xbf" + json.dumps({"school_name": "가온고"}, ensure_ascii=False).encode("utf-8"))
        c = self.config()
        self.assertIsNone(c.recovered)
        self.assertEqual(c["school_name"], "가온고")

    def test_a_file_that_cannot_be_opened_is_left_alone(self):
        self.write_config()
        before = self.path.read_bytes()
        with patch.object(config_mod, "_read", side_effect=PermissionError("잠김")):
            with self.assertRaises(OSError):
                self.config()
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(sorted(p.name for p in self.dir.glob("config*")), ["config.json"])

    def test_recovered_settings_leave_one_notice(self):
        self.write_config()
        self.config()
        self.path.write_text("{", encoding="utf-8")
        c = self.config()
        said = []
        note = safestart.note_config(c, say=said.append, now=WHEN)
        self.assertEqual((note["kind"], note["source"], note["at"]), ("config", "backup", "2026-12-14 08:10"))
        self.assertIsNone(c.recovered)
        self.assertIsNone(safestart.note_config(c, say=said.append))   # 두 번 남기지 않음
        shown = safestart.shown(self.data)
        self.assertEqual(len(shown), 1)
        self.assertIn("직전 설정으로 켰습니다", shown[0]["title"])
        self.assertTrue(any(note["moved"] in line for line in shown[0]["lines"]))
        self.assertIn(shown[0]["title"], said)


class DbTests(Base):
    def setUp(self):
        super().setUp()
        self.write_config()
        self.cfg = self.config()

    def rescue(self, **kw):
        self.said = []
        return safestart.rescue_db(self.cfg, say=self.said.append, now=WHEN, **kw)

    def test_healthy_or_missing_file_is_not_touched(self):
        self.assertIsNone(self.rescue())               # 처음 켜는 PC: 자료 파일이 아직 없음
        self.make_db("김가온").close()
        before = (self.data / "desk.db").read_bytes()
        self.assertIsNone(self.rescue())
        self.assertEqual((self.data / "desk.db").read_bytes(), before)
        self.assertEqual(self.broken_files(), [])
        self.assertEqual(safestart.pending(self.data), [])

    def test_broken_file_is_kept_aside_and_newest_good_backup_opens(self):
        db = self.make_db("김가온")
        old = self.save_backup(db, "auto-20261212.db")
        db.conn.execute("INSERT INTO students (number, name) VALUES (2, '이하늘')")
        db.conn.commit()
        new = self.save_backup(db, "auto-20261213.db")
        db.close()
        kept = (old.read_bytes(), new.read_bytes())
        (self.data / "desk.db").write_bytes(GARBAGE)
        note = self.rescue()
        self.assertEqual((note["kind"], note["source"], note["moved"]), ("db", "backup", "desk.broken-20261214-081005.db"))
        self.assertEqual(self.students(), ["김가온", "이하늘"])
        self.assertEqual((self.data / note["moved"]).read_bytes(), GARBAGE)       # 깨진 파일은 그대로 남음
        self.assertEqual((old.read_bytes(), new.read_bytes()), kept)              # 백업 파일은 안 바뀜
        self.assertFalse((self.data / "desk.db.rescue.tmp").exists())
        DB(self.data / "desk.db").close()                                         # 앱이 여는 방식으로도 열림
        shown = safestart.shown(self.data)
        self.assertIn("백업으로 열었습니다", shown[0]["title"])
        self.assertTrue(any("자동 백업" in line for line in shown[0]["lines"]))
        self.assertIn(shown[0]["title"], self.said)
        self.assertIsNone(self.rescue())                                          # 다음에 켤 때는 할 일 없음

    def test_emptied_file_opens_the_backup_but_only_when_one_exists(self):
        self.data.mkdir()
        (self.data / "desk.db").write_bytes(b"")           # 처음 켜다 만 PC: 백업이 없으면 그대로 둠
        self.assertIsNone(self.rescue())
        self.assertEqual((self.broken_files(), safestart.pending(self.data)), ([], []))
        (self.data / "desk.db").unlink()
        db = self.make_db("김가온", "이하늘")
        self.save_backup(db, "auto-20261213.db")
        db.close()
        (self.data / "desk.db").write_bytes(b"")           # 전원이 꺼져 속이 통째로 사라진 모양 (sqlite 는 빈 자료로 엶)
        self.assertFalse(safestart.looks_broken(self.data / "desk.db"))
        note = self.rescue()
        self.assertEqual((note["source"], note["moved"]), ("backup", "desk.broken-20261214-081005.db"))
        self.assertEqual(self.students(), ["김가온", "이하늘"])
        self.assertTrue(any("비어 있었습니다" in line for line in safestart.shown(self.data)[0]["lines"]))

    def test_broken_newest_backup_is_skipped(self):
        db = self.make_db("김가온")
        self.save_backup(db, "auto-20261212.db")
        db.close()
        (self.data / "backups" / "auto-20261213.db").write_bytes(GARBAGE)
        (self.data / "desk.db").write_bytes(GARBAGE)
        self.assertEqual(self.rescue()["source"], "backup")
        self.assertEqual(self.students(), ["김가온"])

    def test_backups_the_teacher_replaced_or_cleaned_are_not_used_by_themselves(self):
        db = self.make_db("김가온")
        self.save_backup(db, "before-restore-20261213-101010.db")
        self.save_backup(db, "before-clean-2025-20261213-101010.db")
        db.close()
        (self.data / "desk.db").write_bytes(GARBAGE)
        note = self.rescue()
        self.assertEqual(note["source"], "empty")
        self.assertFalse((self.data / "desk.db").exists())      # 빈 자료로 새로 만들어짐
        DB(self.data / "desk.db").close()
        self.assertEqual(self.students(), [])
        self.assertIn("빈 자료로 시작했습니다", safestart.shown(self.data)[0]["title"])
        self.assertEqual(self.broken_files(), [note["moved"]])

    def test_running_app_or_failed_copy_changes_nothing(self):
        db = self.make_db("김가온")
        self.save_backup(db, "auto-20261213.db")
        db.close()
        (self.data / "desk.db").write_bytes(GARBAGE)
        self.assertIsNone(self.rescue(busy=lambda: True))       # 이미 켜진 앱이 쓰는 중
        with patch.object(safestart.shutil, "copyfile", side_effect=OSError(28, "No space left on device")):
            with self.assertRaises(OSError):
                self.rescue()
        self.assertEqual((self.data / "desk.db").read_bytes(), GARBAGE)
        self.assertEqual(self.broken_files(), [])
        self.assertEqual(safestart.pending(self.data), [])

    def test_only_a_broken_answer_counts_as_broken(self):
        self.make_db("김가온").close()
        path = self.data / "desk.db"
        holder = sqlite3.connect(path)
        try:
            holder.execute("PRAGMA journal_mode = DELETE")
            holder.execute("BEGIN EXCLUSIVE")           # 다른 프로그램이 쥐고 있음 = 잠김 (깨진 것이 아님)
            with patch.object(safestart, "PROBE_WAIT", 0):
                self.assertFalse(safestart.looks_broken(path))
                self.assertIsNone(self.rescue())
        finally:
            holder.rollback()
            holder.close()
        self.assertFalse(safestart.is_broken(sqlite3.OperationalError("database is locked")))
        self.assertFalse(safestart.is_broken(sqlite3.OperationalError("unable to open database file")))
        self.assertTrue(safestart.is_broken(sqlite3.DatabaseError("file is not a database")))
        self.assertTrue(safestart.is_broken(sqlite3.DatabaseError("database disk image is malformed")))
        path.write_bytes(GARBAGE)
        self.assertTrue(safestart.looks_broken(path))

    def test_side_files_move_with_the_broken_file(self):
        self.data.mkdir()
        path = self.data / "desk.db"
        for tail in ("", "-wal", "-shm"):
            Path(str(path) + tail).write_bytes(b"x" + tail.encode())
        name = safestart.set_aside(path, WHEN)
        self.assertEqual(self.broken_files(), [name, name + "-shm", name + "-wal"])
        self.assertEqual(sorted(p.name for p in self.data.glob("desk.db*")), [])   # 옛 -wal 이 새 자료에 섞이지 않음

    def test_drive_sync_is_told_to_ask_instead_of_overwriting(self):
        db = self.make_db("김가온")
        self.save_backup(db, "auto-20261213.db")
        db.close()
        state = self.data / "cloud-sync.json"
        state.write_text(json.dumps({"pc_id": "abc", "base_rev": 7, "dirty": True}), encoding="utf-8")
        (self.data / "desk.db").write_bytes(GARBAGE)
        note = self.rescue()
        self.assertTrue(note["drive"])
        self.assertEqual(json.loads(state.read_text(encoding="utf-8")), {"pc_id": "abc", "base_rev": None, "dirty": False})
        self.assertTrue(any("드라이브" in line for line in safestart.lines(note)))
        self.assertFalse(safestart.forget_drive_base(self.data))    # 이미 지움
        self.assertFalse(safestart.forget_drive_base(self.dir))     # 드라이브를 안 쓰는 PC

    def test_notice_is_logged_once_and_cleared_when_seen(self):
        safestart.add_notice(self.cfg.data_dir, {"kind": "db", "at": "2026-12-14 08:10", "moved": "desk.broken-x.db", "source": "empty"})
        first = safestart.log_lines(self.data)
        self.assertEqual(len(first), 1)
        self.assertIn("desk.broken-x.db", first[0])
        self.assertEqual(safestart.log_lines(self.data), [])     # 켤 때마다 기록에 다시 쌓이지 않음
        self.assertEqual(len(safestart.shown(self.data)), 1)     # 확인하기 전에는 계속 보임
        safestart.clear(self.data)
        self.assertEqual(safestart.shown(self.data), [])
        safestart.clear(self.data)                               # 두 번 눌러도 오류 없음
        (self.data / safestart.NOTICE).write_text("{깨짐", encoding="utf-8")
        self.assertEqual(safestart.pending(self.data), [])


class RealStartTests(Base):
    """진짜 프로그램을 한 번 돌려 봄 (--collect: 화면 없이 한 번 수집하고 끝냄)."""

    def run_desk(self):
        return subprocess.run([sys.executable, str(ROOT / "desk.py"), "--collect", "--config", str(self.path)],
                              capture_output=True, timeout=120, cwd=ROOT,
                              env={**os.environ, "PYTHONUTF8": "1"})

    def test_program_starts_with_broken_settings_and_data(self):
        self.write_config(watch_enabled=False)
        self.assertEqual(self.run_desk().returncode, 0)
        db = DB(self.data / "desk.db")
        db.conn.execute("INSERT INTO students (number, name) VALUES (1, '김가온')")
        db.conn.commit()
        self.save_backup(db, "auto-20261213.db")
        db.close()
        (self.data / "desk.db").write_bytes(GARBAGE)
        self.path.write_text("{", encoding="utf-8")
        done = self.run_desk()
        self.assertEqual(done.returncode, 0, done.stderr.decode("utf-8", "replace"))
        self.assertEqual(self.students(), ["김가온"])
        self.assertEqual(sorted(n["kind"] for n in safestart.pending(self.data)), ["config", "db"])
        out = done.stdout.decode("utf-8", "replace")
        self.assertIn("설정 파일이 깨져 있어", out)
        self.assertIn("자료 파일이 깨져 있어", out)

    def test_unreadable_data_file_stops_with_the_real_reason(self):
        self.write_config(watch_enabled=False)
        (self.data / "desk.db").mkdir(parents=True)      # 파일 자리에 폴더 = 열 수 없음 (깨진 것은 아님)
        done = self.run_desk()
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("unable to open database", done.stderr.decode("utf-8", "replace"))
        self.assertTrue((self.data / "desk.db").is_dir())            # 건드리지 않음
        self.assertEqual(safestart.pending(self.data), [])


class LauncherMessageTests(Base):
    def message(self, raw):
        f = self.dir / background.ERROR_FILE
        f.write_bytes(raw)
        return background.failure_message(f)

    def test_no_error_text_means_the_port(self):
        self.assertIn("같은 포트", background.failure_message(self.dir / "없는 파일.txt"))
        self.assertIn("같은 포트", self.message(b"\r\n  \r\n"))

    def test_known_reasons_are_said_in_easy_words_with_the_last_line(self):
        trace = ("Traceback (most recent call last):\n  File \"desk.py\", line 71, in main\n"
                 "sqlite3.OperationalError: database is locked\n").encode("utf-8")
        msg = self.message(trace)
        self.assertNotIn("같은 포트", msg)
        self.assertIn("다른 프로그램이 쓰고 있습니다", msg)
        self.assertIn("오류: sqlite3.OperationalError: database is locked", msg)
        self.assertIn(background.ERROR_FILE, msg)
        self.assertIn("update-desk.bat", self.message(b"ModuleNotFoundError: No module named 'desk.updapply'\n"))
        self.assertIn("빈 곳이 없습니다", self.message(b"OSError: [Errno 28] No space left on device\n"))

    def test_unknown_reason_shows_the_last_line_even_in_cp949(self):
        msg = self.message("[오류] 설정·자료 파일을 열지 못했습니다: 잠김\n".encode("cp949"))
        self.assertIn("오류: [오류] 설정·자료 파일을 열지 못했습니다: 잠김", msg)
        self.assertEqual(len(msg.splitlines()), 3)     # 켜지 못했습니다 · 오류 줄 · 자세한 내용

    def test_error_file_is_let_go_after_startup(self):
        self.assertFalse(background.startup_done())    # 명령 창에서 직접 켠 경우는 그대로 둠
        code = ("import sys\nfrom desk import background\n"
                "sys.stderr.write('before\\n')\nprint(background.startup_done())\nsys.stderr.write('after\\n')\n")
        f = self.dir / background.ERROR_FILE
        with open(f, "wb") as errors:
            done = subprocess.run([sys.executable, "-c", code], cwd=ROOT, stdout=subprocess.PIPE, stderr=errors,
                                  env={**os.environ, background.CHILD_ENV: "1"}, timeout=60)
        self.assertEqual(done.stdout.decode().strip(), "True")
        self.assertEqual(f.read_bytes().decode().split(), ["before"])


class ScreenTests(ApiBase):
    """화면 안내 창: 확인하기 전에는 켤 때마다 보이고, 확인하면 지워짐. 드라이브가 묻는 중에도 닫을 수 있음."""

    def test_notice_is_shown_until_the_teacher_confirms(self):
        self.assertEqual(self.req("GET", "/api/startnote"), (200, {"notes": [], "damaged": None}))
        data = self.env.config.data_dir
        safestart.add_notice(data, {"kind": "db", "at": "2026-12-14 08:10", "moved": "desk.broken-20261214-081005.db",
                                    "source": "backup", "backup_at": "2026-12-13 16:40"})
        st, r = self.req("GET", "/api/startnote")
        self.assertEqual(st, 200)
        self.assertEqual(r["notes"][0]["title"], "자료 파일이 깨져 있어 백업으로 열었습니다")
        self.assertTrue(any("2026-12-13 16:40 자동 백업" in line for line in r["notes"][0]["lines"]))
        self.assertEqual(len(self.req("GET", "/api/startnote")[1]["notes"]), 1)    # 보기만 해서는 안 지워짐
        with patch.object(cloudsync, "paused", return_value=True):                 # 드라이브가 '어느 것을 쓸지' 묻는 중
            self.assertEqual(self.req("POST", "/api/startnote/seen", {})[0], 200)
        self.assertEqual(self.req("GET", "/api/startnote")[1]["notes"], [])

    def test_popup_is_an_app_popup_called_at_startup(self):
        js = (ROOT / "web" / "js" / "startnote.js").read_text(encoding="utf-8")
        self.assertIn("modal(", js)
        self.assertIn("/api/startnote/seen", js)
        for word in ("confirm(", "alert(", "prompt("):
            self.assertNotIn(word, js)
        self.assertIn("maybeShowStartNote()", (ROOT / "web" / "js" / "main.js").read_text(encoding="utf-8"))

    def test_spare_and_broken_settings_never_go_into_the_zip_or_the_repo(self):
        from tools import build_portable
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = Path(tmp) / "src", Path(tmp) / "dst"
            src.mkdir()
            for name in ("desk.py", "config.json", "config.bak.json", "config.broken-20261214-081005.json", "config.example.json"):
                (src / name).write_text("{}", encoding="utf-8")
            build_portable.copy_tree(src, dst)
            self.assertEqual(sorted(p.name for p in dst.iterdir()), ["config.example.json", "desk.py"])
        ignore = (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
        self.assertIn("config.bak.json", ignore)
        self.assertIn("config.broken-*.json", ignore)


if __name__ == "__main__":
    unittest.main()
