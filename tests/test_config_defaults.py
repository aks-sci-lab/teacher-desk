"""새로 설치했을 때(config.json 없음) 위험한 기능이 꺼져 있는지 (0.6.143)."""
import json
import tempfile
import unittest
from pathlib import Path

from desk.config import Config


class SafeDefaultsTests(unittest.TestCase):
    def test_fresh_install_keeps_risky_features_off(self):
        with tempfile.TemporaryDirectory() as d:
            c = Config(Path(d) / "config.json")
            for key in ("telegram_cool_send", "cool_power", "ai_enabled", "gdrive_enabled", "gcal_push", "gcal_import",
                        "telegram_cool_photo_fetch", "telegram_cool_text", "telegram_calllog"):
                self.assertFalse(c[key], key)

    def test_saved_value_is_kept(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "config.json"
            p.write_text(json.dumps({"telegram_cool_send": True}), encoding="utf-8")
            self.assertTrue(Config(p)["telegram_cool_send"])


if __name__ == "__main__":
    unittest.main()
