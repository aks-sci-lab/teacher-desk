"""쓰던 쪽지 저장·되살리기 (desk/msgdrafts.py, 12-28 점검 M3). 가짜 이름(김가온)만."""

import os
import time
import unittest

from desk import msgdrafts
from desk import server  # noqa: F401  API 를 모두 불러 둠 (먼저)
from desk.api import messenger as msgr
from desk.server import ApiError
from tests.test_collect import Env

KEY = "0123456789ab"
MEMO = {"to": [{"label": "(김가온)1", "dept": "교무부", "name": "김가온"}], "ask": [], "title": "회의", "body": "내일 3시",
        "files": [{"id": f"{KEY}/계획.hwp", "name": "계획.hwp", "size": 3}], "fail": None, "joined": False}


class DraftTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        self.db = self.env.db
        self.app = type("App", (), {"db": self.db, "config": type("C", (), {"data_dir": self.env.config.data_dir})})
        self.box = msgr._outbox(self.app)
        (self.box / KEY).mkdir(parents=True)
        (self.box / KEY / "계획.hwp").write_bytes(b"abc")

    def test_comes_back_and_clears(self):
        msgdrafts.save(self.db, "new", MEMO, [{**MEMO, "kind": "failed", "x": 1}])
        got = msgdrafts.load(self.db, self.box)["new"]
        self.assertEqual(got["draft"], MEMO)
        self.assertEqual(got["waiting"], [{**MEMO, "kind": "failed"}])
        msgdrafts.save(self.db, "new", None, [])
        self.assertEqual(msgdrafts.load(self.db, self.box), {})

    def test_attached_files_are_kept_a_day_later(self):
        """하루 지난 꾸러미를 지울 때 쓰던 쪽지에 붙은 것은 두고, 파일이 없어졌으면 빼고 알림."""
        msgdrafts.save(self.db, "reply:7", MEMO, [])
        other = self.box / "ffffffffffff"
        other.mkdir()
        old = time.time() - 2 * 86400
        for d in (self.box / KEY, other):
            os.utime(d, (old, old))
        msgr._clean_outbox(self.app)
        self.assertTrue((self.box / KEY / "계획.hwp").is_file())
        self.assertFalse(other.exists())
        (self.box / KEY / "계획.hwp").unlink()
        got = msgdrafts.load(self.db, self.box)["reply:7"]
        self.assertEqual((got["draft"]["files"], got["lost"]), ([], ["계획.hwp"]))

    def test_old_and_wrong(self):
        now = time.time()
        msgdrafts.save(self.db, "new", MEMO, [], now=now - 15 * 86400)
        self.assertEqual(msgdrafts.load(self.db, self.box, now=now), {})
        with self.assertRaises(ValueError):
            msgdrafts.save(self.db, "../x", MEMO, [])
        with self.assertRaises(ValueError):
            msgdrafts.save(self.db, "new", {**MEMO, "body": "가" * 400_000}, [])
        msgdrafts.save(self.db, "new", {**MEMO, "files": [{"id": "../../desk.db", "name": "x"}]}, [])
        self.assertEqual(msgdrafts.load(self.db, self.box)["new"]["draft"]["files"], [])


class ApiTests(unittest.TestCase):
    def test_bad_key_is_told(self):
        from desk.api import msgdrafts as routes
        env = Env()
        self.addCleanup(env.close)
        app = type("App", (), {"db": env.db, "config": type("C", (), {"data_dir": env.config.data_dir})})
        with self.assertRaises(ApiError):
            routes.messenger_drafts_save(app, {}, {"key": "x", "draft": MEMO})
        routes.messenger_drafts_save(app, {}, {"key": "new", "draft": MEMO, "waiting": []})
        self.assertEqual(routes.messenger_drafts(app, {}, {})["drafts"]["new"]["lost"], ["계획.hwp"])


if __name__ == "__main__":
    unittest.main()
