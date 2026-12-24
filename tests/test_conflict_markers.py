"""규칙 지킴이: 합치기 겹침 표시(<<<<<<< / >>>>>>>)가 커밋된 채 남지 않게(12-09 한 PR 에서 CHANGELOG·DESIGN·HANDOFF 에 남았던 일).

프로그램 파일에 남으면 앱이 안 켜지므로, 문서만 보는 tests/test_docs_guard.py 와 달리 배포 관문에서도 돈다.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEXT_EXT = {".md", ".py", ".js", ".mjs", ".cjs", ".css", ".html", ".json", ".yml", ".yaml", ".txt", ".bat"}
SKIP_DIRS = {".git", "data", "node_modules", "vendor", "dist", "build", "__pycache__"}
MARKER = re.compile(r"^(<<<<<<< |>>>>>>> )", re.M)


def text_files():
    for p in ROOT.rglob("*"):
        if p.suffix in TEXT_EXT and p.is_file() and not SKIP_DIRS.intersection(p.relative_to(ROOT).parts):
            yield p


class ConflictMarkerTests(unittest.TestCase):
    def test_no_merge_conflict_markers(self):
        bad = []
        for p in text_files():
            text = p.read_text(encoding="utf-8", errors="replace")
            for m in MARKER.finditer(text):
                bad.append(f"{p.relative_to(ROOT).as_posix()}:{text.count(chr(10), 0, m.start()) + 1}")
        self.assertEqual(bad, [], "합치기 겹침 표시가 남아 있음 — 양쪽 줄을 살려 풀기\n" + "\n".join(bad))


if __name__ == "__main__":
    unittest.main()
