"""규칙 지킴이: 브라우저 기본 창(alert·confirm·prompt) 대신 앱 팝업(AGENTS.md '화면', UI-RULES 13).

선생님 12-09 "모든 팝업은 크롬 팝업이 아니라 앱 팝업".
- 업무 데스크 화면(web/js)·채점 앱(web/exam/js)·학생 페이지(pass)는 0. 채점 앱은 web/exam/js/00-dialog.js 의
  appAlert·appConfirm·appPrompt(await 로 기다림), 데스크는 ui.js askConfirm·appdialog.js askText.
- 교육과정 앱(web/curriculum)은 들여온 그대로 남은 곳이 있어 파일마다 '지금 수'까지만(줄이기만 하는 목록).
  고쳐서 줄면 숫자를 낮춰 둔다. 앱 확인 창(appConfirm)을 쓴다.
- 꼭 기본 창이어야 하는 곳(앱 확인 창이 없는 시험·옛 화면의 대체 길 등)은 같은 줄에 `native-dialog-ok` 주석과 까닭을 적는다.
- 설명 주석 줄과 이름이 같은 메서드 정의(`prompt(it){`)는 세지 않는다. 화면 글(onclick="…")에 든 호출은 센다.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ZERO = ("web/js", "web/exam/js", "pass")
CURRICULUM = "web/curriculum"
ALLOW = "native-dialog-ok"
# 교육과정 앱에 아직 남은 기본 창(2026-12-11). 파일 이름: 개수 — 늘면 빨간불, 고치면 낮춤
CURRICULUM_LEFT = {
    "app.js": 15,
    "class-sections-view.js": 1,
    "course-groups.js": 2,
    "course-semester-picks.js": 1,
    "curriculum-compliance.js": 2,
    "curriculum-data-view.js": 1,
    "curriculum-subject-actions.js": 2,
    "desk-backup.js": 1,
    "desk-course.js": 1,
    "hours-stats.js": 5,
    "result-import.js": 2,
    "round-status.js": 3,
    "workspace-file.js": 2,
}
CALL = re.compile(r"(?<![\w.$])(?:window\.)?(?:alert|confirm|prompt)\(")
METHOD_DEF = re.compile(r"[^()]*\)\s*\{")      # prompt(it){ … — 이름만 같은 메서드


def native_calls(path):
    """(줄 번호, 줄) 목록: 기본 창을 부르는 곳."""
    out = []
    for no, ln in enumerate(path.read_text(encoding="utf-8", errors="replace").split("\n"), 1):
        if ln.lstrip().startswith(("//", "*", "/*")) or ALLOW in ln:
            continue
        for m in CALL.finditer(ln):
            if not METHOD_DEF.match(ln, m.end()):
                out.append((no, ln.strip()[:120]))
    return out


def scripts(folder):
    for p in sorted((ROOT / folder).rglob("*")):
        if p.suffix in (".js", ".mjs", ".html") and p.is_file() and "vendor" not in p.parts:
            yield p


class NativeDialogGuardTests(unittest.TestCase):
    def test_desk_and_exam_have_none(self):
        bad = []
        for folder in ZERO:
            for p in scripts(folder):
                bad += [f"{p.relative_to(ROOT).as_posix()}:{no}: {ln}" for no, ln in native_calls(p)]
        self.assertEqual(bad, [], "브라우저 기본 창(alert·confirm·prompt) 대신 앱 팝업을 쓰세요 — 채점 앱은 "
                                  "await appAlert·appConfirm·appPrompt(web/exam/js/00-dialog.js), 데스크는 ui.js askConfirm·"
                                  f"appdialog.js askText. 꼭 기본 창이어야 하면 그 줄에 '{ALLOW}' 주석과 까닭\n" + "\n".join(bad))

    def test_curriculum_not_growing(self):
        bad = []
        for p in scripts(CURRICULUM):
            rel = p.relative_to(ROOT / CURRICULUM).as_posix()
            n = len(native_calls(p))
            if n > CURRICULUM_LEFT.get(rel, 0):
                bad.append(f"{CURRICULUM}/{rel}: {n}곳 (한도 {CURRICULUM_LEFT.get(rel, 0)})")
        self.assertEqual(bad, [], "교육과정 앱에 브라우저 기본 창이 늘었습니다 — 앱 확인 창 appConfirm 을 await 로 쓰세요\n" + "\n".join(bad))

    def test_curriculum_list_is_current(self):
        """고쳐서 줄었으면 목록 숫자도 낮춤(목록이 실제보다 크면 다시 늘어도 모름)."""
        for rel, cap in CURRICULUM_LEFT.items():
            p = ROOT / CURRICULUM / rel
            self.assertTrue(p.exists(), f"{CURRICULUM}/{rel}: 없는 파일은 목록에서 빼세요")
            self.assertEqual(len(native_calls(p)), cap, f"{CURRICULUM}/{rel}: 남은 기본 창 수가 바뀌었으면 목록 숫자를 맞추세요")

    def test_exam_helper_loads_first(self):
        html = (ROOT / "web/exam/index.html").read_text(encoding="utf-8")
        first = re.search(r'<script src="/exam/js/([^"]+)"></script>', html).group(1)
        self.assertEqual(first, "00-dialog.js", "앱 팝업 도우미는 다른 채점 앱 파일보다 먼저 불러옴")
        src = (ROOT / "web/exam/js/00-dialog.js").read_text(encoding="utf-8")
        for name in ("function appAlert(", "function appConfirm(", "function appPrompt("):
            self.assertIn(name, src)

    def test_matcher(self):
        tmp = ROOT / "tests" / "_native_dialog_probe.js"
        try:
            tmp.write_text("if(!confirm('a'))return;\n prompt(it){return 1},\n// alert('설명')\n"
                           "x=window.prompt('b'); // native-dialog-ok: 시험\n<button onclick=\"alert(1)\">\n"
                           "await appConfirm('c');\n", encoding="utf-8")
            self.assertEqual([no for no, _ in native_calls(tmp)], [1, 5])
        finally:
            tmp.unlink(missing_ok=True)


if __name__ == "__main__":
    unittest.main()
