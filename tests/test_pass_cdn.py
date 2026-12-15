"""학생 페이지(pass/)가 부르는 바깥 주소 지킴이 (12-15 전체 점검 고-10: 시간표 교체가 cdnjs·구글 글꼴을 쓰던 것).

AGENTS.md '외부는 jsdelivr CDN 만'. 학생 페이지가 쓰는 Firebase 주소(googleapis.com)는 데이터 연결이라 따로 허용.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "pass"
ALLOWED = ("cdn.jsdelivr.net", "www.gstatic.com")   # www.gstatic.com: Firebase SDK
SRC = re.compile(r"""<(?:script|link)\b[^>]*\b(?:src|href)=["'](https?://[^"'/]+)""", re.I)


class PassCdnTests(unittest.TestCase):
    def test_only_allowed_hosts_for_scripts_and_styles(self):
        bad = []
        for f in sorted(ROOT.rglob("*.html")):
            for m in SRC.finditer(f.read_text(encoding="utf-8")):
                host = m.group(1).split("://", 1)[1]
                if host not in ALLOWED:
                    bad.append(f"{f.relative_to(ROOT)}: {host}")
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
