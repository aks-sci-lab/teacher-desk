"""규칙 지킴이: 에이전트가 먼저 읽는 문서가 다시 길어지거나 깨지지 않게 지킨다.

- 합치기 겹침 표시(<<<<<<< / >>>>>>>)가 커밋된 채 남지 않게(12-09 한 PR 에서 CHANGELOG·DESIGN·HANDOFF 에 남았던 일).
- AGENTS.md 는 10KB 안쪽(모든 도구가 일을 시작할 때마다 읽음).
- 저장소 스킬(.claude/skills/*/SKILL.md)은 맨 위에 name·description 이 있어야 도구가 찾음.

.md 만 바꾼 PR 에서도 .github/workflows/docs.yml 이 이 시험을 돌린다.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEXT_EXT = {".md", ".py", ".js", ".mjs", ".cjs", ".css", ".html", ".json", ".yml", ".yaml", ".txt", ".bat"}
SKIP_DIRS = {".git", "data", "node_modules", "vendor", "dist", "build", "__pycache__"}
AGENTS_MAX_BYTES = 10 * 1024
MARKER = re.compile(r"^(<<<<<<< |>>>>>>> )", re.M)


def text_files():
    for p in ROOT.rglob("*"):
        if p.suffix in TEXT_EXT and p.is_file() and not SKIP_DIRS.intersection(p.relative_to(ROOT).parts):
            yield p


class DocsGuardTests(unittest.TestCase):
    def test_no_merge_conflict_markers(self):
        bad = []
        for p in text_files():
            text = p.read_text(encoding="utf-8", errors="replace")
            for m in MARKER.finditer(text):
                bad.append(f"{p.relative_to(ROOT).as_posix()}:{text.count(chr(10), 0, m.start()) + 1}")
        self.assertEqual(bad, [], "합치기 겹침 표시가 남아 있음 — 양쪽 줄을 살려 풀기\n" + "\n".join(bad))

    def test_agents_md_short(self):
        size = len((ROOT / "AGENTS.md").read_bytes())
        self.assertLessEqual(size, AGENTS_MAX_BYTES, f"AGENTS.md {size}B — 10KB 안쪽으로(세부는 DESIGN·스킬로)")

    def test_skills_have_front_matter(self):
        skills = sorted((ROOT / ".claude" / "skills").glob("*/SKILL.md"))
        self.assertTrue(skills)
        for p in skills:
            head = p.read_text(encoding="utf-8").split("\n---", 1)[0]
            self.assertTrue(head.startswith("---"), f"{p.parent.name}: 맨 위 --- 머리말")
            self.assertRegex(head, r"(?m)^name:\s*\S", f"{p.parent.name}: name")
            self.assertRegex(head, r"(?m)^description:\s*\S", f"{p.parent.name}: description")


if __name__ == "__main__":
    unittest.main()
