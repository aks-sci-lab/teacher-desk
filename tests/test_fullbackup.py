"""모두 담는 백업(.zip): 다른 사본에 되살리기, 중간 실패·꺼짐 뒤 되돌리기, 나쁜 압축 막기 (2026-12-25). 가짜 자료만."""
import io
import json
import stat
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from desk import fullbackup, mydata
from desk.config import SECRET_KEYS
from desk.db import DB
from tests.test_mydata import Env


def tree(data):
    return {p.relative_to(data).as_posix(): p.read_bytes() for n in fullbackup.NAMES for p in [data / n, *(data / n).rglob("*")]
            if p.is_file() and p.name != ".hold" and "hold" not in p.name.lower()}


class FullBackupTests(unittest.TestCase):
    def setUp(self):
        self.old, self.new = Env(), Env()
        self.addCleanup(self.old.close)
        self.addCleanup(self.new.close)
        self.old.add_student("김가온")
        self.new.add_student("이하늘")
        self.put(self.old, {"exam-img/a.png": b"A" * 3000, "exam-img/.trash/2026-12-20/b.png": b"B", "documents/안내문.hwpx": "가정".encode(),
                            "eval_plan_src/3/계획서.hwp": b"plan", "xlsxedit_created.json": b"{}", "lesson-slides/1/그림.webp": b"w",
                            "books/책.pdf": b"book", "logs/desk.log": b"log", "examlock.json": b"secret", "app-window/Cookies": b"secret"})
        self.put(self.new, {"exam-img/z.png": b"Z", "documents/새 PC 문서.hwpx": b"new", "books/딴책.pdf": b"x"})
        c = self.old.config
        c.update({"school_name": "가짜고등학교", "grade": "2", "class_no": "3", "ai_external_ok": True, "folderdoc_folder": ""})
        for k in SECRET_KEYS:
            c.set_value(k, f"SECRET-{k}")

    @staticmethod
    def put(env, files):
        for name, body in files.items():
            p = env.config.data_dir / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(body)

    def make(self):
        path, name = mydata.backup_file(self.old.db, self.old.config)
        self.assertTrue(name.endswith(".zip"))
        return path

    def restore(self, path):
        return mydata.restore(self.new.db, self.new.config, path)

    def clean(self):
        d = self.new.config.data_dir
        self.assertFalse((d / fullbackup.WORK).exists())
        self.assertFalse((d / fullbackup.JOURNAL).exists())

    def test_moves_everything_to_another_copy(self):
        want = tree(self.old.config.data_dir)
        self.assertEqual(len(want), 6)
        kept = self.restore(self.make())
        self.assertEqual(self.new.names(), ["김가온"])
        self.assertEqual(tree(self.new.config.data_dir), want)
        c = self.new.config
        self.assertEqual((c["school_name"], c["grade"], c["class_no"]), ("가짜고등학교", "2", "3"))
        self.assertFalse(c["ai_external_ok"])                       # 밖으로 보내는 동의는 새 PC 에서 다시 물음
        self.assertTrue((c.data_dir / "books" / "딴책.pdf").exists())   # 백업이 다루지 않는 것은 그대로
        self.clean()
        self.assertEqual(list(self.old.config.data_dir.glob("*-db.tmp")), [])
        # 마음이 바뀌면 [저장된 백업]에서 파일·설정까지 바꾸기 전으로. 그 백업은 남아 있음
        for _ in range(2):
            mydata.restore_saved(self.new.db, c, kept)
            self.assertEqual(self.new.names(), ["이하늘"])
            self.assertEqual(sorted(tree(c.data_dir)), ["documents/새 PC 문서.hwpx", "exam-img/z.png"])
            self.assertNotEqual(c["school_name"], "가짜고등학교")
        self.clean()

    def test_no_secret_goes_into_the_file(self):
        with zipfile.ZipFile(self.make()) as z:
            self.assertEqual([n for n in z.namelist() if b"SECRET-" in z.read(n) or z.read(n) == b"secret"], [])
            self.assertFalse(set(json.loads(z.read("settings.json"))) & SECRET_KEYS)
            self.assertFalse([n for n in z.namelist() if "books" in n or "logs" in n or "app-window" in n])

    def test_old_db_backup_still_works_and_leaves_files(self):
        snap = Path(self.old.tmp.name) / "old.db"
        from desk import dbread
        dbread.backup_to(self.old.db, snap)
        before = tree(self.new.config.data_dir)
        self.restore(snap)
        self.assertEqual(self.new.names(), ["김가온"])
        self.assertEqual(tree(self.new.config.data_dir), before)

    def untouched(self, path, error=mydata.MyDataError):
        before = tree(self.new.config.data_dir)
        with self.assertRaises(error):
            self.restore(path)
        self.assertEqual(self.new.names(), ["이하늘"])
        self.assertEqual(tree(self.new.config.data_dir), before)
        self.assertNotEqual(self.new.config["school_name"], "가짜고등학교")
        self.clean()

    def test_failure_at_any_step_puts_everything_back(self):
        path = self.make()
        real, n = fullbackup._move, 0
        for stop in range(1, 9):
            calls = []

            def move(a, b):
                calls.append(a)
                if len(calls) == stop:
                    raise PermissionError("다른 프로그램이 씀")
                return real(a, b)
            with patch.object(fullbackup, "_move", move), patch("desk.applog.exception"):
                try:
                    self.untouched(path)
                    n += 1
                except AssertionError:
                    if len(calls) >= stop:
                        raise
                    break
        self.assertGreaterEqual(n, 6)

    def test_failure_while_changing_db_or_settings(self):
        path = self.make()
        real = self.new.db.refresh_schema
        once = [RuntimeError("멈춤")]

        def refresh():
            if once:
                raise once.pop()
            return real()
        with patch.object(self.new.db, "refresh_schema", refresh), patch("desk.applog.exception"):
            self.untouched(path, RuntimeError)
        with patch.object(fullbackup, "_settings", side_effect=OSError("디스크")), patch("desk.applog.exception"):
            self.untouched(path)

    def test_power_cut_is_rolled_back_at_next_start(self):
        """폴더를 바꾸는 도중·DB 까지 바꾼 뒤 꺼진 경우 모두 다음에 켤 때 바꾸기 전으로."""
        class Cut(BaseException):
            pass
        path = self.make()
        before = tree(self.new.config.data_dir)
        for where in ("_move", "_settings"):
            with self.subTest(where):
                real, calls = getattr(fullbackup, where), []

                def cut(*a):
                    calls.append(a)
                    if where == "_settings" or len(calls) == 3:
                        raise Cut()
                    return real(*a)
                # 꺼지면 뒷정리도 돌지 않음
                with patch.object(fullbackup, where, cut), patch.object(fullbackup, "_put_back", side_effect=Cut()), \
                        patch("desk.applog.exception"), self.assertRaises(Cut):
                    self.restore(path)
                self.new.db.close()
                self.assertFalse(fullbackup.finish_interrupted(self.new.config, busy=lambda: True))   # 이미 켜져 있으면 건드리지 않음
                self.assertTrue(fullbackup.finish_interrupted(self.new.config, say=lambda t: None))
                self.new.db = DB(self.new.config.data_dir / "desk.db")
                self.assertEqual(self.new.names(), ["이하늘"])
                self.assertEqual(tree(self.new.config.data_dir), before)
                self.clean()
        self.assertFalse(fullbackup.finish_interrupted(self.new.config))

    def test_bad_zips_change_nothing(self):
        good = self.make().read_bytes()

        def change(add=(), drop=(), swap=None):
            out = Path(self.old.tmp.name) / "bad.zip"
            with zipfile.ZipFile(io.BytesIO(good)) as a, zipfile.ZipFile(out, "w") as b:
                for i in a.infolist():
                    if i.filename not in drop:
                        b.writestr(i.filename, (swap or {}).get(i.filename, a.read(i)))
                for name, body in add:
                    b.writestr(name, body)
            return out
        link = zipfile.ZipInfo("files/documents/link")
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        for name in ("files/documents/../../../밖.txt", "../밖.txt", "/etc/x", "files/documents//x", "files/documents/C:\\x", "files/documents/a:b",
                     "files/documents/..\\..\\밖.txt", "files/logs/x", "files/documents/nul.txt", "files/documents/x.", "config.json", link):
            with self.subTest(name=str(name)):
                self.untouched(change(add=[(name, b"x")]))
        self.assertFalse(list(Path(self.new.tmp.name).rglob("밖.txt")))
        self.untouched(change(drop=["manifest.json"]))
        self.untouched(change(drop=["desk.db"]))
        self.untouched(change(swap={"desk.db": b"not a database"}))
        self.untouched(change(swap={"manifest.json": b'{"format": 99}'}))
        self.untouched(change(swap={"manifest.json": b'{"format": 1, "app": "99.0.0"}'}))
        self.untouched(change(add=[("files/DOCUMENTS/x", b"x")]))
        cut = Path(self.old.tmp.name) / "cut.zip"
        cut.write_bytes(good[:len(good) // 2])
        self.untouched(cut)
        i = good.index(b"A" * 100)
        cut.write_bytes(good[:i] + b"X" + good[i + 1:])   # 한 글자만 바뀜(CRC)
        self.untouched(cut)

    def test_full_disk_is_refused_first(self):
        path = self.make()
        with patch("desk.fullbackup.shutil.disk_usage", return_value=type("U", (), {"free": 1000})()):
            self.untouched(path)
            with self.assertRaises(mydata.MyDataError):
                self.make()


if __name__ == "__main__":
    unittest.main()
