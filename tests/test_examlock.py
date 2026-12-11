"""🔒 시험 잠금 폴더(desk/examlock.py) 시험: 색인·열기 길에서 빠지는지, 비밀번호·기록, 창 API. 가짜 자료만."""
import time
import unittest
from pathlib import Path

from desk import examlock, filetags, folderdoc, indexone, tidybase
from tests.test_classroom_api import ApiBase


def make_work(root):
    (root / "협의회").mkdir(parents=True)
    (root / "협의회" / "회의록.txt").write_text("과학과 협의회 회의록 수행평가 기준", encoding="utf-8")
    (root / "시험(잠금)").mkdir()
    (root / "시험(잠금)" / "2학기 기말 과학 문항.txt").write_text("1번 문항 정답은 3번 기말 시험", encoding="utf-8")
    (root / "2026학년도" / "시험(잠금)").mkdir(parents=True)
    (root / "2026학년도" / "시험(잠금)" / "중간 문항.txt").write_text("중간 시험 문항", encoding="utf-8")


class RuleTests(unittest.TestCase):
    def test_locked_rel(self):
        name = "시험(잠금)"
        self.assertTrue(examlock.is_locked_rel("시험(잠금)/a.hwp", name))
        self.assertTrue(examlock.is_locked_rel("2026학년도/시험(잠금)/b/a.hwp", name))
        self.assertFalse(examlock.is_locked_rel("시험(잠금).hwp", name))
        self.assertFalse(examlock.is_locked_rel("협의회/a.hwp", name))
        self.assertTrue(examlock.is_locked_rel("2026/시험/a.hwp", "2026/시험"))
        self.assertFalse(examlock.is_locked_rel("2025/시험/a.hwp", "2026/시험"))
        self.assertFalse(examlock.is_locked_rel("시험(잠금)/a.hwp", ""))   # 빈 값 = 끔


class IndexTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.folder = Path(self.env.tmp.name) / "work"
        make_work(self.folder)
        self.env.config.values["folderdoc_folder"] = str(self.folder)
        examlock.lock()

    def test_index_skips_locked_and_purges_old_rows(self):
        db = self.env.db
        folderdoc.index_folder(db, self.folder)
        paths = {r["path"] for r in db.query("SELECT path FROM folder_files")}
        self.assertEqual(paths, {"협의회/회의록.txt"})
        # 예전에 읽어 둔 시험 파일 줄이 남아 있어도 다음 색인 때 지움
        db.execute("INSERT INTO folder_files(path, folder, size, mtime, text, chars, indexed_at) VALUES(?,?,?,?,?,?,?)",
                   ("시험(잠금)/2학기 기말 과학 문항.txt", str(self.folder), 1, 1, "정답", 2, "x"))
        folderdoc.index_folder(db, self.folder)
        self.assertIsNone(db.one("SELECT 1 FROM folder_files WHERE path LIKE '시험(잠금)/%'"))
        self.assertFalse(indexone.add(db, str(self.folder), self.folder / "시험(잠금)" / "2학기 기말 과학 문항.txt"))
        with self.assertRaises(filetags.TagError) as e:
            filetags.file_path(db, str(self.folder), "시험(잠금)/2학기 기말 과학 문항.txt")
        self.assertIn("시험 잠금", str(e.exception))

    def test_tidy_listing_skips_locked(self):
        names = [r[0] for r in tidybase.listing(self.folder)]
        self.assertIn("협의회/회의록.txt", names)
        self.assertFalse([n for n in names if "시험(잠금)" in n])

    def test_open_paths_blocked(self):
        folderdoc.index_folder(self.env.db, self.folder)
        st, r = self.req("GET", "/api/hwpedit/file?path=" + "%EC%8B%9C%ED%97%98(%EC%9E%A0%EA%B8%88)/a.hwp")
        self.assertEqual(st, 403)
        st, r = self.req("POST", "/api/messenger/attach-work", {"path": "시험(잠금)/2학기 기말 과학 문항.txt"})
        self.assertEqual(st, 400)
        st, r = self.req("POST", "/api/filetags/open", {"path": "시험(잠금)/2학기 기말 과학 문항.txt"})
        self.assertEqual(st, 400)

    def test_window_without_password_lists_files(self):
        st, r = self.req("GET", "/api/examlock")
        self.assertEqual(st, 200)
        self.assertTrue(r["open"] and r["exists"] and not r["has_password"])
        self.assertEqual({f["path"] for f in r["files"]},
                         {"시험(잠금)/2학기 기말 과학 문항.txt", "2026학년도/시험(잠금)/중간 문항.txt"})

    def test_password_unlock_lock_and_log(self):
        st, r = self.req("POST", "/api/examlock/password", {"new": "abc"})
        self.assertEqual(st, 400)   # 4글자 아래
        st, r = self.req("POST", "/api/examlock/password", {"new": "1234abcd"})
        self.assertTrue(r["has_password"])
        self.assertFalse(r["open"])
        self.assertEqual(r["files"], [])   # 잠겨 있으면 이름도 안 보임
        saved = (self.env.config.data_dir / "examlock.json").read_text(encoding="utf-8")
        self.assertNotIn("1234abcd", saved)
        st, r = self.req("POST", "/api/examlock/unlock", {"password": "틀림"})
        self.assertEqual(st, 400)
        st, r = self.req("POST", "/api/examlock/open", {"path": "시험(잠금)/2학기 기말 과학 문항.txt"})
        self.assertEqual(st, 400)   # 잠긴 채로는 못 엶
        st, r = self.req("POST", "/api/examlock/unlock", {"password": "1234abcd"})
        self.assertTrue(r["open"])
        self.assertGreater(r["until"], time.time())
        self.assertEqual(len(r["files"]), 2)
        whats = [x["what"] for x in r["log"]]
        self.assertEqual(whats[:3], ["풀기", "풀기 실패", "비밀번호 정함"])
        st, r = self.req("POST", "/api/examlock/lock", {})
        self.assertFalse(r["open"])
        # 바꾸기는 지금 비밀번호가 맞아야
        st, r = self.req("POST", "/api/examlock/password", {"old": "x", "new": ""})
        self.assertEqual(st, 400)
        st, r = self.req("POST", "/api/examlock/password", {"old": "1234abcd", "new": ""})
        self.assertFalse(r["has_password"])

    def test_too_many_wrong_tries_wait(self):
        examlock.set_password(self.env.config.data_dir, "", "1234abcd")
        d = self.env.config.data_dir
        now = 1000.0
        for _ in range(examlock.MAX_TRIES):
            with self.assertRaises(examlock.LockError):
                examlock.unlock(d, "x", now=now)
        with self.assertRaises(examlock.LockError) as e:
            examlock.unlock(d, "1234abcd", now=now + 1)
        self.assertIn("뒤에 다시", str(e.exception))
        self.assertTrue(examlock.unlock(d, "1234abcd", now=now + examlock.TRY_WAIT + 1))
        examlock.lock()
        examlock._state["wait_until"] = 0.0

    def test_change_dir_purges_and_can_turn_off(self):
        db = self.env.db
        st, r = self.req("POST", "/api/examlock/dir", {"dir": ""})
        self.assertEqual(r["dir"], "")
        folderdoc.index_folder(db, self.folder)
        self.assertTrue(db.one("SELECT 1 FROM folder_files WHERE path LIKE '시험(잠금)/%'"))   # 끄면 색인됨
        st, r = self.req("POST", "/api/examlock/dir", {"dir": "시험(잠금)"})
        self.assertEqual(r["removed"], 2)
        self.assertIsNone(db.one("SELECT 1 FROM folder_files WHERE path LIKE '%시험(잠금)/%'"))
        st, r = self.req("POST", "/api/examlock/dir", {"dir": "../밖"})
        self.assertEqual(st, 400)


if __name__ == "__main__":
    unittest.main()
