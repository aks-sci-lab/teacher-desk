"""12-08 가상 교사 점검 평가 화면 작은 고침 (보고서 어-9·어-14)."""

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "web"


class AuditEval1208(unittest.TestCase):
    def test_mode_chip_says_mode(self):
        # 어-9: 평가 이름 옆 칩이 이름과 같아 보이지 않게 '방식:' 을 붙임 (자기 평가서 → '📝 방식: 자기 평가서 ▾')
        s = (ROOT / "js" / "views" / "evalwb.js").read_text(encoding="utf-8")
        self.assertIn("방식: ${MODES[evalMode()].name} ▾", s)

    def test_mode_step_chips_not_tiny(self):
        # 어-14: '새로 만들기' 팝업의 단계 칩 글자 13px 이상(var(--t-sm))
        css = (ROOT / "css" / "evalwb.css").read_text(encoding="utf-8")
        line = next(l for l in css.splitlines() if l.startswith(".wbm-chip {"))
        self.assertIn("font-size: var(--t-sm)", line)


if __name__ == "__main__":
    unittest.main()
