"""규칙 지킴이: 에이전트가 먼저 읽는 문서가 다시 길어지거나 깨지지 않게 지킨다.

- AGENTS.md 는 10KB 안쪽(모든 도구가 일을 시작할 때마다 읽음). 9KB 를 넘으면 막지 않고 알림만.
- 저장소 스킬(.claude/skills/*/SKILL.md)은 맨 위에 name·description 이 있어야 도구가 찾음.
- docs/HANDOFF.md 는 8KB 안쪽(7KB 부터 알림), 줄기 칸마다 3줄·500바이트까지, PR 상태 꼬리표 없이(2026-12-09 새 틀: 줄을 더하지 않고 바꿔 씀).
  칸마다 재는 까닭(2026-12-28): 전체만 재면 길게 쓴 칸이 아니라 마지막에 고친 PR 이 막혔다.
- docs/UI-RULES.md 는 26KB, 스킬 SKILL.md 는 18KB 안쪽(24KB·15KB 부터 알림).
- docs/PC-CHECKS.md 줄 수는 120줄을 넘으면 알림만. 막으면 판 올리는 PR 이 멈추고, 꼭 볼 줄을 지워 맞추게 되기 때문.
- docs/PC-CHECKS.md 는 같은 줄 두 번·PR 상태 꼬리표 없이, '지금 꼭 볼 것' 10개까지, '### 소제목'은 '나중에 한꺼번에' 아래만(앱 '확인해 주실 것' 창이 그대로 읽음).
- AGENTS.md·HANDOFF.md 가 가리키는 저장소 파일이 실제로 있는지, CI 가 node 시험을 빠짐없이 돌리는지.
- 바뀐 점 조각(docs/changes/*.md)이 판 올리기 도구(tools/bump.py)가 읽을 수 있는 모양인지(뼈대 줄기 S0).

- docs/UI-RULES.md 에 꼭 있어야 할 낱말.

이 시험은 **PR 에서만** 막는다: 모든 PR 에서 .github/workflows/docs.yml 이 돌리고, 앱 배포가 기다리는 갈래에서는
뺀다(tests/docs_only.txt, 2026-12-24 — 안내 글이 47바이트 넘쳐 앱 배포가 멈췄던 일). 앱이 망가질 수 있는 검사는 여기 넣지 않는다.
"""
import importlib.util
import re
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AGENTS_WARN_BYTES, AGENTS_MAX_BYTES = 9 * 1024, 10 * 1024
HANDOFF_WARN_BYTES, HANDOFF_MAX_BYTES = 7 * 1024, 8 * 1024
HANDOFF_SECTION_MAX_BYTES = 500
UI_RULES_WARN_BYTES, UI_RULES_MAX_BYTES = 24 * 1024, 26 * 1024
SKILL_WARN_BYTES, SKILL_MAX_BYTES = 15 * 1024, 18 * 1024
PC_CHECKS_WARN_LINES = 120
PR_TAG = re.compile(r"\((?:[^()]*?(?:묶음 대기|따로 머지|다음 판)[^()]*?)\)")
REPO_TOPS = ("desk/", "web/", "tests/", "tools/", "docs/", "pass/", "neis-work-auto/", "browser-extension/", ".github/", ".claude/")


def doc_size(path):
    """문서 크기(바이트). 윈도우에서 받으면 줄 끝이 CRLF 라 줄마다 1바이트 커지므로 LF 로 맞춰 어디서나 같게 잰다."""
    return len(path.read_bytes().replace(b"\r\n", b"\n"))


def size_warning(name, size, warn, limit):
    """한도에 가까워지면 알림 글(막지 않음), 넉넉하면 None. GitHub 에서는 ::warning 이 PR 화면에 노란 줄로 보임."""
    if size <= warn:
        return None
    return (f"::warning file={name}::{name} {size}B — {warn}B 를 넘었어요(한도 {limit}B). "
            "몇 글자씩 줄이지 말고 한 번에 정리하기: 시험이 잡는 규칙은 빼고, 한 기능 규칙은 그 스킬·문서로")


def section_sizes(text):
    """'## 칸' 마다 [(제목, 바이트)]. 제목 줄까지 넣고 칸 사이 빈 줄은 뺀다. 맨 위 머리글은 세지 않음."""
    parts = re.split(r"(?m)^(?=## )", text.replace("\r\n", "\n"))
    return [(p.splitlines()[0][3:], len(p.strip().encode("utf-8"))) for p in parts if p.startswith("## ")]


def pc_checks_warning(count):
    if count <= PC_CHECKS_WARN_LINES:
        return None
    return (f"::warning file=docs/PC-CHECKS.md::docs/PC-CHECKS.md 확인 줄 {count}개 — {PC_CHECKS_WARN_LINES}개를 넘었어요. "
            "막지는 않아요. 주 1회 정리 때 확인이 끝난 줄·화면에서 눌러 볼 수 있는 줄을 빼기")


class DocsGuardTests(unittest.TestCase):
    def test_agents_md_short(self):
        size = doc_size(ROOT / "AGENTS.md")
        self.assertLessEqual(size, AGENTS_MAX_BYTES, f"AGENTS.md {size}B — 10KB 안쪽으로(세부는 DESIGN·스킬로)")
        self.warn_if_near("AGENTS.md", size, AGENTS_WARN_BYTES, AGENTS_MAX_BYTES)

    def warn_if_near(self, name, size, warn, limit):
        msg = size_warning(name, size, warn, limit)
        if msg:
            print("\n" + msg, flush=True)

    def test_size_same_on_windows_and_linux(self):
        with tempfile.TemporaryDirectory() as d:
            lf, crlf = Path(d) / "lf.md", Path(d) / "crlf.md"
            lf.write_bytes("가\n나\n".encode())
            crlf.write_bytes("가\r\n나\r\n".encode())
            self.assertEqual(doc_size(lf), doc_size(crlf))

    def test_warning_before_limit(self):
        self.assertIsNone(size_warning("A.md", 9216, 9216, 10240))
        self.assertTrue(size_warning("A.md", 9217, 9216, 10240).startswith("::warning file=A.md::A.md 9217B"))

    def test_skills_have_front_matter(self):
        skills = sorted((ROOT / ".claude" / "skills").glob("*/SKILL.md"))
        self.assertTrue(skills)
        for p in skills:
            head = p.read_text(encoding="utf-8").split("\n---", 1)[0]
            self.assertTrue(head.startswith("---"), f"{p.parent.name}: 맨 위 --- 머리말")
            self.assertRegex(head, r"(?m)^name:\s*\S", f"{p.parent.name}: name")
            self.assertRegex(head, r"(?m)^description:\s*\S", f"{p.parent.name}: description")

    def test_skills_and_ui_rules_short(self):
        for p in sorted((ROOT / ".claude" / "skills").glob("*/SKILL.md")):
            name, size = f".claude/skills/{p.parent.name}/SKILL.md", doc_size(p)
            self.warn_if_near(name, size, SKILL_WARN_BYTES, SKILL_MAX_BYTES)
            self.assertLessEqual(size, SKILL_MAX_BYTES, f"{name} {size}B — 긴 참고는 같은 폴더의 다른 파일로")
        size = doc_size(ROOT / "docs" / "UI-RULES.md")
        self.warn_if_near("docs/UI-RULES.md", size, UI_RULES_WARN_BYTES, UI_RULES_MAX_BYTES)
        self.assertLessEqual(size, UI_RULES_MAX_BYTES, f"UI-RULES {size}B — 시험이 막는 규칙은 빼고, 까닭은 DESIGN 으로")

    def test_handoff_short_and_rewritten(self):
        path = ROOT / "docs" / "HANDOFF.md"
        size = doc_size(path)
        self.warn_if_near("docs/HANDOFF.md", size, HANDOFF_WARN_BYTES, HANDOFF_MAX_BYTES)
        self.assertLessEqual(size, HANDOFF_MAX_BYTES, "HANDOFF 는 8KB 안쪽 — 끝난 줄은 지우고 그 줄기 칸을 바꿔 쓰기")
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
        for name, size in section_sizes(path.read_text(encoding="utf-8")):
            self.assertLessEqual(size, HANDOFF_SECTION_MAX_BYTES,
                                 f"HANDOFF '{name}' 칸이 {size}B — {HANDOFF_SECTION_MAX_BYTES}B 까지. 이 칸만 줄이기(된 일은 지우고 세부는 스킬·DESIGN 으로)")

    def test_section_sizes(self):
        text = "# 머리\n긴 머리글\n\n## 가\n- 지금: 나\n\n## 다\n"
        want = [("가", len("## 가\n- 지금: 나".encode())), ("다", len("## 다".encode()))]
        self.assertEqual(section_sizes(text), want)
        self.assertEqual(section_sizes(text.replace("\n", "\r\n")), want)

    def test_pc_checks_only_warns(self):
        self.assertIsNone(pc_checks_warning(PC_CHECKS_WARN_LINES))
        self.assertTrue(pc_checks_warning(PC_CHECKS_WARN_LINES + 1).startswith("::warning file=docs/PC-CHECKS.md::"))

    def test_pc_checks_tidy(self):
        lines = (ROOT / "docs" / "PC-CHECKS.md").read_text(encoding="utf-8").splitlines()
        items = [ln for ln in lines if re.match(r"(- |\d+\. )", ln)]
        self.assertEqual(len(items), len(set(items)), "PC-CHECKS 에 같은 줄이 두 번 — 같은 기능 줄은 하나로")
        msg = pc_checks_warning(len(items))
        if msg:
            print("\n" + msg, flush=True)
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

    def test_ui_rules_words(self):
        doc = (ROOT / "docs" / "UI-RULES.md").read_text(encoding="utf-8")
        for word in ("글자 5단계", "하지 말 것", "접근성", "10가지 점검", "공통 부품"):
            self.assertIn(word, doc)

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
