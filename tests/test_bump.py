"""판 올리기 도구(tools/bump.py, 뼈대 줄기 S0) 시험 — 가짜 저장소 폴더에서만 돌림."""
import importlib.util
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("td_bump", ROOT / "tools" / "bump.py")
bump = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bump)

PC = """# 학교 PC 에서 아직 확인 못 한 것

설명 줄

## 지금 꼭 볼 것 (10개 이하, 업데이트 뒤 먼저)
1. **첫째**: 본다.
2. **둘째**: 본다.

## 수업 진도표
- 진도 하나.

## 쿨메신저
- **쪽지 하나**: 화면 — 기능. ① 본다 → 되면 됨

## 나중에 한꺼번에 (노트북·태블릿)
### 태블릿·수업 때 (학생 쪽)
- 태블릿 하나.
"""


class BumpTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "desk").mkdir()
        (self.root / "docs" / "changes").mkdir(parents=True)
        self.w("desk/__init__.py", '"""앱"""\n\nVERSION = "0.6.235"\n')
        self.w("docs/CHANGELOG.md", "# 기록\n- 2026-12-09: 0.6.235 지난 일 — Claude Code\n")
        self.w("docs/WHATSNEW.md", "# 새로 바뀐 것\n- 0.6.235: 지난 판이에요.\n")
        self.w("docs/PC-CHECKS.md", PC)
        self.w("docs/changes/README.md", "# 안내\n아무 모양이나 됨\n")

    def w(self, rel, text):
        (self.root / rel).write_text(text, encoding="utf-8")

    def r(self, rel):
        return (self.root / rel).read_text(encoding="utf-8")

    def frag(self, name, text):
        self.w(f"docs/changes/{name}", text)

    def run_bump(self, **kw):
        res = bump.plan(self.root, **kw)
        bump.apply(self.root, res)
        return res

    def test_collects_fragments_and_bumps_once(self):
        self.frag("2026-12-10-alpha.md", "## CHANGELOG\n- 알파 고침(선생님 \"해 줘\"): 됨 — Claude Code\n\n"
                  "## WHATSNEW\n- 알파 단추가 생겼어요.\n\n## PC-CHECKS 수업 진도표\n- **알파**: 화면 — 기능. ① 확인 → 되면 됨\n")
        self.frag("2026-12-11-beta.md", "## CHANGELOG\n- 베타 — Copilot\n\n## WHATSNEW\n- 베타도요.\n\n"
                  "## PC-CHECKS 지금 꼭 볼 것\n- **베타**: 화면 — 기능. ① 본다 → 되면 됨\n\n## PC-CHECKS 태블릿\n- **태블릿 둘**: 화면 — 기능. ① 본다 → 되면 됨\n")
        res = self.run_bump(note="#1·#2 를 한 번에 합침", today="2026-12-11")
        self.assertEqual(res["new"], "0.6.236")
        self.assertIn('VERSION = "0.6.236"', self.r("desk/__init__.py"))
        cl = self.r("docs/CHANGELOG.md").splitlines()
        self.assertEqual(cl[-3:], ['- 2026-12-10: 0.6.236 알파 고침(선생님 "해 줘"): 됨 — Claude Code',
                                   "- 2026-12-11: 0.6.236 베타 — Copilot",
                                   "- 2026-12-11: 0.6.236 #1·#2 를 한 번에 합침"])
        self.assertEqual(self.r("docs/WHATSNEW.md").splitlines()[-2:], ["- 0.6.236: 알파 단추가 생겼어요.", "- 0.6.236: 베타도요."])
        pc = self.r("docs/PC-CHECKS.md")
        self.assertIn("2. **둘째**: 본다.\n3. **베타**: 화면 — 기능. ① 본다 → 되면 됨\n\n## 수업 진도표", pc)
        self.assertIn("- 진도 하나.\n- **알파**: 화면 — 기능. ① 확인 → 되면 됨\n\n## 쿨메신저", pc)
        self.assertTrue(pc.endswith("- 태블릿 하나.\n- **태블릿 둘**: 화면 — 기능. ① 본다 → 되면 됨\n"))
        left = sorted(p.name for p in (self.root / "docs" / "changes").iterdir())
        self.assertEqual(left, ["README.md"], "조각은 지우고 안내는 남김")

    def test_design_toc_rebuilt(self):
        self.w("docs/DESIGN.md", "# 설계\n\n소개.\n\n## 텔레그램 알림 (0.6.1)\n- 내용\n")
        self.frag("2026-12-10-toc.md", "## CHANGELOG\n- 차례 — Claude Code\n")
        self.run_bump()
        d = self.r("docs/DESIGN.md")
        self.assertIn("- **텔레그램**: 텔레그램 알림\n", d)
        self.assertTrue(d.endswith("## 텔레그램 알림 (0.6.1)\n- 내용\n"), "항목 본문은 그대로")

    def test_whatsnew_line_readable_by_app(self):
        from desk import whatsnew
        self.frag("2026-12-10-a.md", "## CHANGELOG\n- 가 — Claude Code\n")
        self.run_bump()
        got = whatsnew.entries(self.root / "docs" / "WHATSNEW.md")
        self.assertEqual(got[-1], ("0.6.236", bump.DEFAULT_WHATSNEW), "WHATSNEW 줄이 없어도 지금 판 줄은 꼭 생김")

    def test_old_placeholders_converted(self):
        self.w("docs/CHANGELOG.md", "# 기록\n- 2026-12-08: (묶음 대기) 옛날에 안 바뀐 줄\n- 2026-12-09: 0.6.234 앞 판\n"
               "- 2026-12-09: 0.6.235 지난 판\n- 2026-12-09: (따로 머지, 버전은 머지 때) 빠른 배포 — Claude Code\n"
               "- 2026-12-09: (다음 판) 품의 — Claude Code\n")
        self.w("docs/WHATSNEW.md", "# 새로\n- 0.6.235: 지난 판.\n- (다음 판): 안내가 떠요.\n- (다음 판) 품의 칸.\n")
        self.frag("2026-12-10-c.md", "## CHANGELOG\n- 다 — Claude Code\n\n## WHATSNEW\n- 조각 줄.\n")
        res = self.run_bump()
        self.assertEqual(res["changelog_converted"], 2)
        cl = self.r("docs/CHANGELOG.md")
        self.assertIn("- 2026-12-09: 0.6.236 빠른 배포 — Claude Code\n- 2026-12-09: 0.6.236 품의 — Claude Code\n", cl)
        self.assertNotIn("다음 판", cl)
        self.assertIn("- 2026-12-08: (묶음 대기) 옛날에 안 바뀐 줄\n", cl, "지난 판 앞의 옛 줄은 그대로")
        self.assertEqual(res["leftover"], [])
        self.w("docs/CHANGELOG.md", self.r("docs/CHANGELOG.md") + "- 2026-12-10 (다음 판) 쌍점 빠짐\n")
        self.frag("2026-12-10-c2.md", "## CHANGELOG\n- 본문에 '(다음 판)' 이라는 말이 있어도 됨\n")
        self.assertEqual(bump.check(self.root), [])
        self.assertEqual(bump.plan(self.root)["leftover"], ["- 2026-12-10 (다음 판) 쌍점 빠짐"])
        self.assertEqual(self.r("docs/WHATSNEW.md"), "# 새로\n- 0.6.235: 지난 판.\n- 0.6.236: 안내가 떠요.\n- 0.6.236: 품의 칸.\n- 0.6.236: 조각 줄.\n")

    def test_no_fragments_still_marks_version(self):
        res = self.run_bump(today="2026-12-12")
        self.assertEqual(self.r("docs/CHANGELOG.md").splitlines()[-1],
                         "- 2026-12-12: 0.6.236 판 올리기(바뀐 점 조각 없음) — tools/bump.py")
        self.assertEqual(res["new"], "0.6.236")

    def test_existing_line_skipped(self):
        self.frag("2026-12-10-d.md", "## CHANGELOG\n- 라 — Claude Code\n\n## PC-CHECKS 쿨메신저\n- **쪽지 하나**: 화면 — 기능. ① 본다 → 되면 됨\n")
        res = self.run_bump()
        self.assertEqual(res["pc_skipped"], ["**쪽지 하나**: 화면 — 기능. ① 본다 → 되면 됨"])
        self.assertEqual(self.r("docs/PC-CHECKS.md").count("- **쪽지 하나**"), 1)

    def test_version_option_and_preview_changes_nothing(self):
        self.frag("2026-12-10-e.md", "## CHANGELOG\n- 마 — Claude Code\n")
        res = bump.plan(self.root, version="0.6.240")
        self.assertEqual(res["new"], "0.6.240")
        self.assertIn('"0.6.235"', self.r("desk/__init__.py"), "미리 보기는 파일을 안 바꿈")
        self.assertTrue((self.root / "docs/changes/2026-12-10-e.md").exists())
        with self.assertRaises(bump.BumpError):
            bump.plan(self.root, version="0.6.235")

    def test_urgent_limit(self):
        many = "".join(f"{i}. **칸{i}**: 본다.\n" for i in range(1, 11))
        self.w("docs/PC-CHECKS.md", PC.replace("1. **첫째**: 본다.\n2. **둘째**: 본다.\n", many))
        self.frag("2026-12-10-f.md", "## CHANGELOG\n- 바\n\n## PC-CHECKS 지금 꼭 볼 것\n- **열하나**: 화면 — 기능. ① 본다 → 되면 됨\n")
        with self.assertRaises(bump.BumpError):
            bump.plan(self.root)

    def test_bad_fragments_reported(self):
        self.frag("claude-project-thread.md", "## CHANGELOG\n- 이름이 틀림\n")
        self.frag("2026-12-10-g.md", "## WHATSNEW\n- CHANGELOG 없음\n")
        self.frag("2026-12-10-h.md", "## CHANGELOG\n- 2026-12-10: 날짜를 적음\n- (다음 판) 자리표\n이어지는 줄\n")
        self.frag("2026-12-10-i.md", "## CHANGELOG\n- 좋음\n\n## PC-CHECKS 없는 칸\n- 줄\n\n## 메모\n- 줄\n")
        self.frag("2026-12-10-j.md", "## CHANGELOG\n- 좋음\n\n## PC-CHECKS 쿨메신저\n- 옛 모양 긴 설명 줄\n")
        self.frag("2026-12-10-k.md", "## CHANGELOG\n- 좋음\n\n## PC-CHECKS 쿨메신저\n- **어디서 없음**: ① 본다 → 되면 됨\n")   # 12-11 ① 앞 한 줄 꼭
        errs = bump.check(self.root)
        joined = "\n".join(errs)
        for want in ("2026-12-10-j.md:5: PC-CHECKS 줄은", "2026-12-10-k.md:5: PC-CHECKS 줄은", "claude-project-thread.md: 이름", "2026-12-10-g.md: '## CHANGELOG'", "2026-12-10-h.md:2: 날짜",
                     "2026-12-10-h.md:3: 날짜", "2026-12-10-h.md:4: 한 줄에 하나", "'없는 칸'", "2026-12-10-i.md:7: 칸은"):
            self.assertIn(want, joined)
        with self.assertRaises(bump.BumpError):
            bump.plan(self.root)
        self.assertIn('"0.6.235"', self.r("desk/__init__.py"))

    def test_cli_check(self):
        self.assertEqual(bump.main(["--check"]), 0 if not bump.check(ROOT) else 1)


if __name__ == "__main__":
    unittest.main()
