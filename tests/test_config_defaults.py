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


class ExamAiConsentDefaultTests(unittest.TestCase):
    """공유 준비 ③: 평가 채점 AI 동의 — 새 설치는 끔, 이미 쓰던 PC 는 한 번 켬(선생님 2026-12-04 허락 그대로)."""

    def test_new_install_off_and_old_pc_on(self):
        import json
        import tempfile
        from pathlib import Path
        from desk.config import Config
        with tempfile.TemporaryDirectory() as t:
            path = Path(t) / "config.json"
            c = Config(path)                      # 새 설치(파일 없음)
            self.assertFalse(c["exam_ai_ok"])
            c.update({"school_name": "가짜고"})   # 첫 저장 → 옮기기 표시도 같이 적힘
            self.assertFalse(Config(path)["exam_ai_ok"])   # 다시 켜도 끈 그대로
            path.write_text(json.dumps({"school_name": "가짜고", "ai_enabled": True}), encoding="utf-8")   # 예전 PC
            old = Config(path)
            self.assertTrue(old["exam_ai_ok"])
            self.assertEqual(old.notes, [])
            old.update({"exam_ai_ok": False})     # 선생님이 끄면 그대로
            self.assertFalse(Config(path)["exam_ai_ok"])
