"""0.6.29 외부 침입 점검으로 고친 것들."""
import io
import time
import unittest
import zipfile
import zlib
from unittest.mock import patch

from desk import server, safezip, updater
from desk.telegram import Bot
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env


def msg(text, cid):
    return {"message": {"text": text, "chat": {"id": cid, "type": "private"}}}


class PairingTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def test_linked_bot_ignores_codes_from_others(self):
        self.bot.handle_update(msg(f"/start {self.bot.pair_code()}", 5))
        self.assertEqual(self.bot.chat_id, 5)
        # 다른 사람이 지금 코드를 맞혀도 연결을 빼앗지 못하고, 답도 받지 못함
        self.assertIsNone(self.bot.handle_update(msg(f"/start {self.bot.pair_code()}", 6)))
        self.assertEqual(self.bot.chat_id, 5)
        self.assertIn("이미", self.bot.handle_update(msg(f"/start {self.bot.pair_code()}", 5)))
        # 선생님이 [연결 끊기]를 누르면 새 코드로 다시 연결
        self.bot.unpair()
        self.bot.handle_update(msg(f"/start {self.bot.pair_code()}", 6))
        self.assertEqual(self.bot.chat_id, 6)

    def test_five_wrong_codes_lock_pairing(self):
        wrong = lambda: "/start 000000" if self.bot.pair_code() != "000000" else "/start 111111"
        for _ in range(5):
            self.bot.handle_update(msg(wrong(), 7))
        code = self.bot.pair_code()
        self.assertIn("분 동안", self.bot.handle_update(msg(f"/start {code}", 7)))   # 맞는 코드도 잠시 받지 않음
        self.assertIsNone(self.bot.chat_id)
        self.env.db.set_meta("telegram_pair_lock_until", time.time() - 1)   # 잠금이 풀린 뒤
        self.bot.handle_update(msg(f"/start {code}", 7))
        self.assertEqual(self.bot.chat_id, 7)


class NetworkPathTests(unittest.TestCase):
    def test_share_paths_are_never_opened(self):
        for src in (r"\\evil\share\a.png", "//evil/share/a.png", "file://evil/share/a.png",
                    "file:////evil/share/a.png", r"\\?\UNC\evil\share\a.png"):
            self.assertTrue(server._is_network_path(src), src)
            with patch.object(server, "_image_roots", return_value=(None, [])), \
                    patch.object(server.Path, "resolve", side_effect=AssertionError("열면 안 됨")):
                self.assertIsNone(server._local_image(None, src))
        for src in ("file:///C:/a.png", r"C:\a.png", "a.png", "img/a.png"):
            self.assertFalse(server._is_network_path(src), src)

    def test_school_network_addresses_are_not_fetched(self):
        for host in ("127.0.0.1", "localhost", "192.168.0.1", "10.0.0.5", "172.16.3.4", "169.254.169.254",
                     "::1", "::ffff:10.0.0.1", "0.0.0.0"):
            self.assertTrue(server._is_loopback(host), host)
        self.assertFalse(server._is_loopback("8.8.8.8"))
        with patch.object(server, "_open_web_image") as opened:
            self.assertIsNone(server.fetch_web_image("http://192.168.0.1/router.png"))
            opened.assert_not_called()


class UnpackLimitTests(unittest.TestCase):
    def test_inflate_limit(self):
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        raw = c.compress(b"a" * 1000) + c.flush()
        self.assertEqual(safezip.inflate(raw), b"a" * 1000)
        with self.assertRaises(ValueError):
            safezip.inflate(raw, limit=100)
        with self.assertRaises(zlib.error):
            safezip.inflate(raw[:-2])

    def test_zip_member_limit(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("word/document.xml", b"x" * 5000)
        z = zipfile.ZipFile(io.BytesIO(buf.getvalue()))
        self.assertEqual(len(safezip.read(z, "word/document.xml")), 5000)
        with self.assertRaises(ValueError):
            safezip.read(z, "word/document.xml", limit=100)


class UpdateHashTests(unittest.TestCase):
    def test_script_checks_sha256_and_has_no_old_mirror(self):
        s = updater.build_script("C:/d", 1, updater.ZIP_URLS, sha_url=updater.LATEST_JSON)
        self.assertIn("SHA256]::Create()", s)
        self.assertNotIn("Get-FileHash", s)   # PowerShell 7 에서 불리면 못 찾음 (CI)
        self.assertIn(updater.LATEST_JSON, s)
        self.assertNotIn("arduino_experiments", s)
        self.assertNotIn("SHA256", updater.build_script("C:/d", 1, ["u"]))   # 개발용 시험 ZIP 은 확인 없이
        from tools import make_bats   # update-desk.bat 안의 PowerShell (인코딩되어 들어감)
        self.assertIn("SHA256]::Create()", make_bats.UPDATE_PS)
        self.assertNotIn("arduino_experiments", make_bats.UPDATE_PS)


if __name__ == "__main__":
    unittest.main()
