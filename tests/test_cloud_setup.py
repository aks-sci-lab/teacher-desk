"""0.5.100 구글 로그인: 로그인 한 번으로 켜기 · 배포본에 든 로그인 앱 · 받은 클라이언트 JSON 넣기 · 연결 시험 · Drive API 꺼짐 안내 (가짜 드라이브)."""
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from desk import cloudcrypt, cloudlogin, cloudsync, gdrive
from tests import test_server
from tests.fake_gdrive import FakeDrive
from tests.test_collect import Env
from tools import build_portable

CID = "123456789012-abcdefghij0123456789klmnopqrstuv.apps.googleusercontent.com"
FILE = json.dumps({"installed": {"client_id": CID, "project_id": "teacher-desk-1", "client_secret": "GOCSPX-abc_DEF-123",
                                 "redirect_uris": ["http://localhost"]}})


class ParseTests(unittest.TestCase):
    def test_desktop_file_and_typed_values(self):
        self.assertEqual(gdrive.parse_client(FILE), (CID, "GOCSPX-abc_DEF-123"))
        self.assertEqual(gdrive.parse_client("", f"  {CID} ", " GOCSPX-x1234567 "), (CID, "GOCSPX-x1234567"))

    def test_rejects_wrong_files(self):
        with self.assertRaisesRegex(ValueError, "데스크톱 앱"):
            gdrive.parse_client(json.dumps({"web": {"client_id": CID, "client_secret": "GOCSPX-abcdefgh"}}))
        for bad in ("not json", "[]", json.dumps({"type": "service_account"}),
                    json.dumps({"installed": {"client_id": "evil.example.com", "client_secret": "GOCSPX-abcdefgh"}}),
                    json.dumps({"installed": {"client_id": CID}})):
            with self.assertRaises(ValueError):
                gdrive.parse_client(bad)


class ShippedClientTests(unittest.TestCase):
    """로그인 앱 정보는 배포할 때 ZIP 에만 들어가고 저장소에는 없음."""

    def test_build_puts_it_in_and_app_reads_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            z = Path(tmp) / "teacher-desk.zip"
            with zipfile.ZipFile(z, "w") as f:
                f.writestr("TeacherDesk/teacher-desk/desk/gdrive.py", "x")
            before = z.read_bytes()
            self.assertFalse(build_portable.add_google_login(z, ""))         # 비밀값을 아직 안 넣음
            with self.assertRaises(ValueError):
                build_portable.add_google_login(z, "잘못 붙여 넣음")
            self.assertEqual(z.read_bytes(), before)
            self.assertTrue(build_portable.add_google_login(z, FILE))
            with zipfile.ZipFile(z) as f:
                f.extractall(tmp)
            shipped = Path(tmp) / "TeacherDesk" / "teacher-desk" / "desk" / build_portable.LOGIN_FILE
            none = {"gdrive_client_id": "", "gdrive_client_secret": ""}
            with patch.object(gdrive, "SHIPPED", shipped):
                self.assertEqual(gdrive.client(none), (CID, "GOCSPX-abc_DEF-123"))
                own = {"gdrive_client_id": "own", "gdrive_client_secret": "mine"}
                self.assertEqual(gdrive.client(own), ("own", "mine"))          # 이미 직접 넣어 쓰던 PC 는 그대로
                self.assertEqual(gdrive.client({**own, "gdrive_client_secret": ""}), (CID, "GOCSPX-abc_DEF-123"))
            with patch.object(gdrive, "SHIPPED", Path(tmp) / "none.json"):
                self.assertEqual(gdrive.client(none), ("", ""))

    def test_never_in_the_repo(self):
        root = Path(__file__).resolve().parents[1]
        self.assertIn(build_portable.LOGIN_FILE, build_portable.SKIP_NAMES)
        if (root / ".gitignore").exists():
            self.assertIn(build_portable.LOGIN_FILE, (root / ".gitignore").read_text(encoding="utf-8").splitlines())


@unittest.skipUnless(cloudcrypt.available(), "cryptography 가 없는 환경")
class OneLoginTests(unittest.TestCase):
    """로그인 한 번 → 복구 키가 저절로 맞춰지고 이어 쓰기가 켜짐."""

    def setUp(self):
        self.fake, self.envs = FakeDrive(), []

    def tearDown(self):
        for env in self.envs:
            env.close()
        self.fake.close()
        cloudsync._paused.clear()

    def pc(self, name, **values):
        env = Env()
        self.envs.append(env)
        env.config.values.update(self.fake.config_values(), gdrive_token="RT", gdrive_pc_name=name, **values)
        return env, cloudsync.Sync(env.db, env.config)

    def test_second_pc_only_logs_in(self):
        a, sa = self.pc("학교")
        a.db.replace_students([{"number": 1, "name": "김가온"}])
        self.assertTrue(cloudlogin.prepare(sa))
        self.assertEqual((sa.connect(), a.config["gdrive_enabled"]), ("ok", True))
        self.assertNotIn("김가온".encode(), self.fake.by_name(cloudsync.DATA))   # 자료는 여전히 잠겨서 올라감
        sa.shutdown()
        b, sb = self.pc("집")
        self.assertTrue(cloudlogin.prepare(sb))
        self.assertEqual(sb.connect(), "ok")
        self.assertEqual([r["name"] for r in b.db.query("SELECT name FROM students")], ["김가온"])
        self.assertEqual(a.config["gdrive_passphrase"], b.config["gdrive_passphrase"])

    def test_paper_key_drive_asks_once_and_is_not_uploaded(self):
        key = cloudcrypt.new_recovery_key()
        a, sa = self.pc("학교", gdrive_enabled=True, gdrive_passphrase=key)   # 예전 방식: 키는 종이에만
        sa.startup()
        sa.shutdown()
        b, sb = self.pc("집")
        self.assertFalse(cloudlogin.prepare(sb))
        self.assertEqual((sb.status()["need_key"], b.config["gdrive_enabled"], b.config["gdrive_passphrase"]), (True, False, ""))
        sb.set_key(key)
        self.assertTrue(cloudlogin.prepare(sb))
        self.assertFalse(sb.need_key)
        self.assertIsNone(self.fake.by_name(cloudlogin.KEY))

    def test_already_running_pc_keeps_its_key_when_logging_in_again(self):
        key = cloudcrypt.new_recovery_key()
        a, sa = self.pc("학교", gdrive_enabled=True, gdrive_passphrase=key)
        sa.startup()
        self.fake.fail = "auth"
        sa.drive._access = None
        sa.sync_now()
        self.assertTrue(sa.status()["relogin"])                    # 화면에 [구글로 다시 로그인]
        self.fake.fail = None
        self.assertTrue(cloudlogin.prepare(sa))
        self.assertEqual((a.config["gdrive_passphrase"], sa.connect(), sa.status()["relogin"]), (key, "ok", False))

    def test_offline_during_login_can_be_finished_later(self):
        a, sa = self.pc("학교")
        self.fake.fail = "500"
        self.assertIn("켜지 못했습니다", cloudlogin.finish(sa))
        self.assertFalse(a.config["gdrive_enabled"])
        self.fake.fail = None
        self.assertTrue(cloudlogin.prepare(sa))


class SetupServerTests(test_server.ServerTests):
    def test_client_file_then_login_and_check(self):
        fake = FakeDrive()
        try:
            vals = fake.config_values()
            vals.update(gdrive_client_id="", gdrive_client_secret="")
            self.env.config.values.update(vals)
            self.assertFalse(self.req("GET", "/api/cloud")[1]["client"])
            st, r = self.req("POST", "/api/cloud", {"action": "client", "json": json.dumps({"web": {}})})
            self.assertEqual(st, 400)
            self.assertIn("데스크톱 앱", r["error"])
            st, r = self.req("POST", "/api/cloud", {"action": "client", "json": FILE})
            self.assertEqual((st, r["client"]), (200, True))
            self.assertEqual(self.env.config["gdrive_client_id"], CID)
            text = json.dumps(self.req("GET", "/api/state")[1], ensure_ascii=False)
            self.assertNotIn("GOCSPX-abc_DEF-123", text)                    # 보안 비밀은 화면으로 돌려주지 않음
            st, r = self.req("POST", "/api/cloud", {"action": "login"})
            self.assertEqual(st, 200)
            self.assertIn("client_id=" + CID, r["url"])
            # 시험: 로그인 전이면 안내
            self.assertEqual(self.req("POST", "/api/cloud", {"action": "check"})[0], 400)
            self.env.config.values.update(gdrive_token="RT")
            st, r = self.req("POST", "/api/cloud", {"action": "check"})
            self.assertEqual((st, r["check"]["ok"]), (200, True))
            fake.fail = "disabled"
            self.app.cloud.drive._access = None
            st, r = self.req("POST", "/api/cloud", {"action": "check"})
            self.assertEqual(st, 400)
            self.assertIn("Drive API", r["error"])
            fake.fail = None
            # 다른 클라이언트로 바꾸면 예전 로그인은 풀림
            other = "999999999999-zzzzzzzzzz0123456789zzzzzzzzzzzz.apps.googleusercontent.com"
            st, r = self.req("POST", "/api/cloud", {"action": "client", "client_id": other, "client_secret": "GOCSPX-other123"})
            self.assertEqual((st, r["logged_in"], self.env.config["gdrive_token"]), (200, False, ""))
        finally:
            self.env.config.values.update(gdrive_token="", gdrive_enabled=False, gdrive_client_id="", gdrive_client_secret="")
            fake.close()


for _name in [n for n in dir(test_server.ServerTests) if n.startswith("test_")]:
    if getattr(SetupServerTests, _name) is getattr(test_server.ServerTests, _name):
        setattr(SetupServerTests, _name, None)

if __name__ == "__main__":
    unittest.main()
