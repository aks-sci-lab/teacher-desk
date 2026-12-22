"""업데이트 때 프로그램 파일 바꾸기 (desk/updapply.py): 바뀐 파일만·쓰는 중이면 안 바꿈·실패하면 되돌림."""

import errno
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import updapply

DESK = Path(__file__).resolve().parents[1]


def put(root, files):
    for rel, text in files.items():
        p = Path(root) / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")


def tree(root):
    """폴더 안 파일 내용 모두 (작업 자리 .update 는 빼고)."""
    root = Path(root)
    return {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8") for p in sorted(root.rglob("*"))
            if p.is_file() and updapply.WORK not in p.relative_to(root).parts}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.app, self.new = Path(self.tmp.name) / "app", Path(self.tmp.name) / "new"
        self.log = Path(self.tmp.name) / "update.log"
        put(self.app, {
            "desk.py": "old main", "desk/__init__.py": 'VERSION = "0.1.0"\n', "desk/a.py": "old a", "desk/same.py": "same",
            "web/z.js": "old z", "config.json": '{"school_name": "keep"}', "data/keep.txt": "keep", "gone.py": "left alone",
        })
        put(self.new, {
            "desk.py": "new main", "desk/__init__.py": 'VERSION = "0.2.0"\n', "desk/a.py": "new a", "desk/same.py": "same",
            "web/z.js": "new z", "desk/added.py": "added", "web/data/table.js": "nested data", "web/sub/config.json": "nested",
            "config.json": '{"school_name": "from zip"}', "data/keep.txt": "from zip",
        })
        self.before = tree(self.app)

    def tearDown(self):
        self.tmp.cleanup()

    def run_apply(self, **kw):
        return updapply.apply(self.new, self.app, self.log, tries=kw.pop("tries", 1), wait=0, **kw)

    def work(self, *parts):
        return self.app.joinpath(updapply.WORK, *parts)


class ApplyTests(Base):
    def test_replaces_only_changed_and_keeps_data(self):
        same = self.app / "desk/same.py"
        os.utime(same, (1_000_000_000, 1_000_000_000))
        info = self.run_apply()
        now = tree(self.app)
        self.assertEqual(now["desk.py"], "new main")
        self.assertEqual(now["desk/a.py"], "new a")
        self.assertEqual(now["desk/added.py"], "added")                       # 새 파일
        self.assertEqual(now["web/data/table.js"], "nested data")             # 아래 폴더의 data·config.json 은 프로그램 파일
        self.assertEqual(now["web/sub/config.json"], "nested")
        self.assertEqual(now["config.json"], '{"school_name": "keep"}')       # 맨 위 설정·자료는 그대로
        self.assertEqual(now["data/keep.txt"], "keep")
        self.assertEqual(now["gone.py"], "left alone")                        # 새 버전에 없는 파일도 지우지 않음
        self.assertEqual(int(same.stat().st_mtime), 1_000_000_000)            # 같은 파일은 건드리지 않음
        self.assertEqual(sorted(info["replaced"]), ["desk.py", "desk/__init__.py", "desk/a.py", "web/z.js"])
        self.assertEqual(sorted(info["created"]), ["desk/added.py", "web/data/table.js", "web/sub/config.json"])

    def test_keeps_one_previous_copy(self):
        self.run_apply()
        prev = self.work("previous")
        self.assertEqual((prev / "desk/a.py").read_text(encoding="utf-8"), "old a")
        self.assertEqual((prev / "desk.py").read_text(encoding="utf-8"), "old main")
        m = json.loads((prev / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual((m["from"], m["to"]), ("0.1.0", "0.2.0"))
        self.assertFalse(self.work("staging").exists())
        self.assertFalse(self.work("previous.new").exists())
        put(self.new, {"desk/a.py": "newer a", "desk/__init__.py": 'VERSION = "0.3.0"\n'})   # 다음 업데이트: 옛 판은 한 개만
        self.run_apply()
        self.assertEqual((prev / "desk/a.py").read_text(encoding="utf-8"), "new a")
        self.assertFalse((prev / "desk.py").exists())
        text = self.log.read_text(encoding="utf-8")
        self.assertIn("0.1.0 → 0.2.0", text)
        self.assertIn("바뀐 파일 4개, 새 파일 3개, 같은 파일 1개", text)

    def test_nothing_to_do_keeps_previous(self):
        self.run_apply()
        kept = tree(self.work("previous"))
        info = self.run_apply()
        self.assertEqual((info["replaced"], info["created"]), ([], []))
        self.assertEqual(tree(self.work("previous")), kept)

    def test_compares_contents_again_even_if_size_and_time_match(self):
        """filecmp 는 크기·고친 시각이 그대로면 앞서 견준 결과를 다시 냄 → 내용이 바뀐 것을 놓침(12-22 windows-zip 이 가끔 실패)."""
        a, b = self.new / "desk/a.py", self.app / "desk/a.py"
        for before, after, want in (("old a", "new a", True), ("new a", "old a", False)):
            a.write_text("new a", encoding="utf-8")
            for text, expect in ((before, not want), (after, want)):
                b.write_text(text, encoding="utf-8")
                for f in (a, b):
                    os.utime(f, (1_000_000_000, 1_000_000_000))
                self.assertEqual(updapply.alike(a, b), expect, (before, after, text))

    def test_busy_file_changes_nothing(self):
        with patch.object(updapply, "writable", side_effect=lambda p, *a: not str(p).endswith("z.js")):
            with self.assertRaises(updapply.Unchanged) as cm:
                self.run_apply()
        self.assertIn("web/z.js", str(cm.exception))
        self.assertEqual(tree(self.app), self.before)
        self.assertFalse(self.work("staging").exists())
        self.assertFalse(self.work("previous.new").exists())

    def fail_on(self, name, undo_too=False):
        """name 으로 끝나는 앱 파일을 바꾸려 하면 잠긴 것처럼 실패."""
        real = os.replace

        def fake(src, dst):
            if str(dst).endswith(name) and (undo_too or "undo.tmp" not in str(src)):
                raise PermissionError(errno.EACCES, "쓰는 중")
            return real(src, dst)
        return patch.object(updapply.os, "replace", side_effect=fake)

    def test_failure_midway_puts_everything_back(self):
        self.run_apply()                                     # 앞선 업데이트의 옛 판이 있는 상태에서
        put(self.new, {"desk/a.py": "third a", "web/z.js": "third z", "web/new2.js": "n2", "desk/__init__.py": 'VERSION = "0.3.0"\n'})
        before, kept = tree(self.app), tree(self.work("previous"))
        with self.fail_on("z.js"):
            with self.assertRaises(updapply.Unchanged) as cm:
                self.run_apply()
        self.assertIn("web/z.js", str(cm.exception))
        self.assertEqual(tree(self.app), before)             # 먼저 바뀐 desk/a.py 도 되돌아옴, 새 파일도 없음
        self.assertEqual(tree(self.work("previous")), kept)  # 앞선 옛 판은 그대로
        self.assertFalse(self.work("previous.new").exists())
        self.assertFalse(self.work("staging").exists())

    def test_new_file_failure_removes_new_files(self):
        put(self.new, {"web/zz-last.js": "last"})
        with self.fail_on("zz-last.js"):
            with self.assertRaises(updapply.Unchanged):
                self.run_apply()
        self.assertEqual(tree(self.app), self.before)

    def test_reports_when_it_cannot_put_back(self):
        real = os.replace

        def fake(src, dst):
            if str(dst).endswith("z.js") or (str(dst).endswith("a.py") and "undo.tmp" in str(src)):
                raise PermissionError(errno.EACCES, "쓰는 중")
            return real(src, dst)
        with patch.object(updapply.os, "replace", side_effect=fake):
            with self.assertRaises(updapply.Mixed) as cm:
                self.run_apply()
        self.assertIn("desk/a.py", str(cm.exception))
        self.assertEqual((self.work("previous.new") / "desk/a.py").read_text(encoding="utf-8"), "old a")   # 옛 파일은 남아 있음

    def test_full_disk_changes_nothing_and_other_errors_go_up(self):
        for err, expect in ((errno.ENOSPC, updapply.Unchanged), (errno.EIO, OSError)):
            with patch.object(updapply.shutil, "copy2", side_effect=OSError(err, "x")):
                with self.assertRaises(expect):
                    self.run_apply()
            self.assertEqual(tree(self.app), self.before)
            self.assertFalse(self.work("staging").exists())
            self.assertFalse(self.work("previous.new").exists())

    def test_leftover_from_a_stopped_run_is_not_used(self):
        put(self.work("previous.new"), {"desk/a.py": "very old a", "manifest.json": "{}"})
        put(self.work("staging"), {"junk.py": "junk"})
        self.run_apply()
        self.assertEqual((self.work("previous") / "desk/a.py").read_text(encoding="utf-8"), "old a")
        self.assertNotIn("junk.py", tree(self.app))

    def test_read_only_file_is_replaced(self):
        target = self.app / "desk/a.py"
        target.chmod(0o444)
        self.run_apply()
        self.assertEqual(target.read_text(encoding="utf-8"), "new a")

    def test_refuses_wrong_folders(self):
        for new, app in ((self.app, self.app), (Path(self.tmp.name) / "none", self.app), (self.new, Path(self.tmp.name))):
            with self.assertRaises(ValueError):
                updapply.apply(new, app)


class RestoreTests(Base):
    def test_restore_goes_back_one_version(self):
        self.run_apply()
        self.assertEqual(updapply.restore(self.app, self.log, tries=1, wait=0), 4)
        self.assertEqual(tree(self.app), self.before)
        self.assertIn("0.2.0 → 0.1.0", self.log.read_text(encoding="utf-8"))

    def test_restore_refuses_when_it_does_not_match(self):
        with self.assertRaises(updapply.Unchanged):
            updapply.restore(self.app)                       # 남겨 둔 옛 판 없음
        self.run_apply()
        put(self.app, {"desk/__init__.py": 'VERSION = "0.9.0"\n'})   # 그 뒤 다른 길로 또 바뀜
        now = tree(self.app)
        with self.assertRaises(updapply.Unchanged):
            updapply.restore(self.app)
        self.assertEqual(tree(self.app), now)


class CommandTests(Base):
    def call(self, *args):
        return subprocess.run([sys.executable, "-X", "utf8", str(DESK / "desk" / "updapply.py"), *map(str, args)],
                              capture_output=True, timeout=60)

    def test_runs_alone_as_a_file(self):
        """업데이트 창이 부르는 그대로: 파일 하나만 실행(다른 desk 파일을 불러오지 않음)."""
        alone = Path(self.tmp.name) / "alone" / "updapply.py"
        alone.parent.mkdir()
        shutil.copy(DESK / "desk" / "updapply.py", alone)
        r = subprocess.run([sys.executable, "-X", "utf8", "-I", str(alone), "apply", str(self.new), str(self.app),
                            "--log", str(self.log)], capture_output=True, timeout=60)
        self.assertEqual(r.returncode, updapply.DONE, r.stderr.decode("utf-8", "replace"))
        self.assertEqual(r.stdout, b"")                      # 창에는 아무것도 안 찍음(글자 깨짐 방지), 기록은 update.log 에
        self.assertEqual(tree(self.app)["desk/a.py"], "new a")
        self.assertIn("프로그램 파일 7개를 바꿨습니다", self.log.read_text(encoding="utf-8"))

    def test_exit_codes(self):
        self.assertEqual(updapply.main(["apply", str(self.new), str(self.new), "--log", str(self.log)]), updapply.BROKEN)
        self.assertIn("바꾸기 도구가 멈췄습니다", self.log.read_text(encoding="utf-8"))
        with patch.object(updapply, "writable", return_value=False):
            self.assertEqual(updapply.main(["apply", str(self.new), str(self.app), "--log", str(self.log)]), updapply.UNCHANGED)
        self.assertIn("쓰는 중인 파일이 있어 바꾸지 않았습니다", self.log.read_text(encoding="utf-8"))
        with patch.object(updapply, "apply", side_effect=updapply.Mixed("섞임")):
            self.assertEqual(updapply.main(["apply", str(self.new), str(self.app)]), updapply.MIXED)
        self.assertEqual(self.call("apply", self.new).returncode, 2)          # 인자가 틀리면 40·41 이 아닌 값 → 예전 방식으로
        self.assertNotIn(self.call("nope").returncode, (updapply.DONE, updapply.UNCHANGED, updapply.MIXED))
        self.assertEqual(tree(self.app), self.before)

    def test_restore_command(self):
        self.run_apply()
        r = self.call("restore", self.app)
        self.assertEqual(r.returncode, updapply.DONE, r.stderr.decode("utf-8", "replace"))
        self.assertEqual(tree(self.app)["desk/a.py"], "old a")


@unittest.skipUnless(os.name == "nt", "윈도우의 파일 잠금 (CI windows-zip 짧은 묶음이 돌림)")
class WindowsLockTests(Base):
    def test_exclusively_open_file_changes_nothing(self):
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                                  wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
        k.CreateFileW.restype = wintypes.HANDLE
        k.CloseHandle.argtypes = [wintypes.HANDLE]
        h = k.CreateFileW(str(self.app / "web" / "z.js"), 0x80000000, 0, None, 3, 0, None)   # 읽기, 아무와도 나눠 쓰지 않음
        self.assertNotEqual(h, wintypes.HANDLE(-1).value)
        try:
            with self.assertRaises(updapply.Unchanged) as cm:
                self.run_apply()
        finally:
            k.CloseHandle(h)
        self.assertIn("web/z.js", str(cm.exception))
        self.assertEqual(tree(self.app), self.before)
        self.run_apply()                                     # 풀린 뒤에는 바뀜
        self.assertEqual(tree(self.app)["web/z.js"], "new z")

    def test_file_open_elsewhere_is_put_back(self):
        with open(self.app / "web" / "z.js", "rb"):          # 열어만 둔 파일: 미리 보기에는 안 걸리고 바꿀 때 실패
            with self.assertRaises(updapply.Unchanged):
                self.run_apply()
        self.assertEqual(tree(self.app), self.before)        # 먼저 바뀐 파일들도 되돌아옴
        self.assertFalse(self.work("previous.new").exists())


if __name__ == "__main__":
    unittest.main()
