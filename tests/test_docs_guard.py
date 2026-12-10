"""규칙 지킴이: 에이전트가 먼저 읽는 문서가 다시 길어지거나 깨지지 않게 지킨다.

- 합치기 겹침 표시(<<<<<<< / >>>>>>>)가 커밋된 채 남지 않게(12-09 한 PR 에서 CHANGELOG·DESIGN·HANDOFF 에 남았던 일).
- AGENTS.md 는 10KB 안쪽(모든 도구가 일을 시작할 때마다 읽음).
- 저장소 스킬(.claude/skills/*/SKILL.md)은 맨 위에 name·description 이 있어야 도구가 찾음.
- docs/HANDOFF.md 는 8KB 안쪽, 줄기 칸마다 3줄까지, PR 상태 꼬리표 없이(2026-12-09 새 틀: 줄을 더하지 않고 바꿔 씀).
- docs/PC-CHECKS.md 는 같은 줄 두 번·PR 상태 꼬리표 없이, '지금 꼭 볼 것' 10개까지, '### 소제목'은 '나중에 한꺼번에' 아래만(앱 '확인해 주실 것' 창이 그대로 읽음).
- AGENTS.md·HANDOFF.md 가 가리키는 저장소 파일이 실제로 있는지, CI 가 node 시험을 빠짐없이 돌리는지.
- 바뀐 점 조각(docs/changes/*.md)이 판 올리기 도구(tools/bump.py)가 읽을 수 있는 모양인지(뼈대 줄기 S0).

.md 만 바꾼 PR 에서도 .github/workflows/docs.yml 이 이 시험을 돌린다.
"""
import importlib.util
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEXT_EXT = {".md", ".py", ".js", ".mjs", ".cjs", ".css", ".html", ".json", ".yml", ".yaml", ".txt", ".bat"}
SKIP_DIRS = {".git", "data", "node_modules", "vendor", "dist", "build", "__pycache__"}
AGENTS_MAX_BYTES = 10 * 1024
HANDOFF_MAX_BYTES = 8 * 1024
PR_TAG = re.compile(r"\((?:[^()]*?(?:묶음 대기|따로 머지|다음 판)[^()]*?)\)")
REPO_TOPS = ("desk/", "web/", "tests/", "tools/", "docs/", "pass/", "neis-work-auto/", "browser-extension/", ".github/", ".claude/")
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


    def test_handoff_short_and_rewritten(self):
        path = ROOT / "docs" / "HANDOFF.md"
        self.assertLessEqual(len(path.read_bytes().replace(b"\r\n", b"\n")), HANDOFF_MAX_BYTES, "HANDOFF 는 8KB 안쪽 — 끝난 줄은 지우고 그 줄기 칸을 바꿔 쓰기")
        section, rows = None, {}
        for ln in path.read_text(encoding="utf-8").splitlines():
            if ln.startswith("## "):
                section = ln[3:]
                rows[section] = 0
            elif section and ln.startswith("- "):
                rows[section] += 1
                self.assertNotRegex(ln, PR_TAG, f"HANDOFF '{section}': PR 상태는 라벨로, 여기엔 적지 않음")
        self.assertGreaterEqual(len(rows), 5, "줄기 칸('## ')이 있어야 함")
        for name, n in rows.items():
            self.assertLessEqual(n, 3, f"HANDOFF '{name}' 칸이 {n}줄 — 지금·다음·주의 세 줄까지")

    def test_pc_checks_tidy(self):
        lines = (ROOT / "docs" / "PC-CHECKS.md").read_text(encoding="utf-8").splitlines()
        items = [ln for ln in lines if re.match(r"(- |\d+\. )", ln)]
        self.assertEqual(len(items), len(set(items)), "PC-CHECKS 에 같은 줄이 두 번 — 같은 기능 줄은 하나로")
        for ln in items:
            self.assertNotRegex(ln, PR_TAG, "PC-CHECKS 에 PR 상태 꼬리표 — 라벨로: " + ln[:60])
        top, urgent = "", 0
        for ln in lines:
            if ln.startswith("## "):
                top = ln[3:]
            elif ln.startswith("### "):
                # 앱은 항목을 '## 칸 · ### 소제목' 으로 묶음. 소제목 사이에 다른 '## ' 칸이 끼면
                # 뒤 소제목이 그 칸 밑으로 들어감(12-09 '평가 · AI' 로 보이던 일) → 소제목은 '나중에 한꺼번에' 아래만
                self.assertTrue(top.startswith("나중에 한꺼번에"), f"PC-CHECKS '{ln}' 가 '## {top}' 밑에 있음")
            elif top.startswith("지금 꼭 볼 것") and re.match(r"(- |\d+\. )", ln):
                urgent += 1
        self.assertTrue(any(ln.startswith("## 지금 꼭 볼 것") for ln in lines))
        self.assertLessEqual(urgent, 10, "'지금 꼭 볼 것'은 10개까지(넘으면 선생님께 먼저 알림, 지침 규칙 3)")

    def test_paths_in_agents_and_handoff_exist(self):
        # 윈도우 ZIP(windows-zip 시험)은 저장소와 모양이 다름: pass/ 는 teacher-desk 옆, .github/ 는 없음
        # (tools/build_portable.py SKIP_NAMES). .github/ 줄은 저장소 시험(tests·docs)에서 확인한다.
        in_zip = not (ROOT / ".github").is_dir()
        for name in ("AGENTS.md", "docs/HANDOFF.md"):
            for ref in re.findall(r"`([^`\s]+)`", (ROOT / name).read_text(encoding="utf-8")):
                if not ref.startswith(REPO_TOPS) or "<" in ref or (in_zip and ref.startswith(".github/")):
                    continue
                base = ROOT.parent if in_zip and ref.startswith("pass/") else ROOT
                hits = list(base.glob(ref.rstrip("/"))) if "*" in ref else [base / ref.rstrip("/")]
                self.assertTrue(hits and all(h.exists() for h in hits), f"{name}: `{ref}` 가 저장소에 없음")

    def test_ci_runs_every_node_test(self):
        wf_path = ROOT / ".github" / "workflows" / "desk-portable.yml"
        if not wf_path.is_file():
            self.skipTest("윈도우 ZIP 안에는 .github 가 없음 (저장소 시험에서 확인)")
        wf = wf_path.read_text(encoding="utf-8")
        self.assertIn("node --test tests/*.test.cjs tests/*.test.mjs", wf, "CI 가 tests 의 node 시험을 빠짐없이 돌려야 함")

    def test_change_fragments(self):
        # 조각 모양이 틀리면 판을 올리는 날 도구가 멈춤 → PR 에서 미리 잡는다(모양: docs/changes/README.md)
        spec = importlib.util.spec_from_file_location("td_bump", ROOT / "tools" / "bump.py")
        bump = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(bump)
        errs = bump.check(ROOT)
        self.assertEqual(errs, [], "바뀐 점 조각 모양 — docs/changes/README.md 대로\n" + "\n".join(errs))


if __name__ == "__main__":
    unittest.main()
