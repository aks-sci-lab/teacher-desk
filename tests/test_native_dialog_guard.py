"""규칙 지킴이: 브라우저 기본 창(alert·confirm·prompt) 대신 앱 팝업(AGENTS.md '화면', UI-RULES 13).

선생님 12-09 "모든 팝업은 크롬 팝업이 아니라 앱 팝업".
- 업무 데스크 화면(web/js)·채점 앱(web/exam/js)·학생 페이지(pass)는 0. 채점 앱은 web/exam/js/00-dialog.js 의
  appAlert·appConfirm·appPrompt(await 로 기다림), 데스크는 ui.js askConfirm·appdialog.js askText.
- 교육과정 앱(web/curriculum)도 0(2026-12-11 선생님 "모두 앱 팝업으로"). app.js 의 appConfirm·appPrompt(await)를 쓴다.
  앱 확인 창이 없는 시험(vm)에서만 쓰는 대체 길은 같은 줄에 `native-dialog-ok` 와 '대체 길'을 적는다.
- 꼭 기본 창이어야 하는 곳(앱 확인 창이 없는 시험·옛 화면의 대체 길 등)은 같은 줄에 `native-dialog-ok` 주석과 까닭을 적는다.
- 설명 주석 줄과 이름이 같은 메서드 정의(`prompt(it){`)는 세지 않는다. 화면 글(onclick="…")에 든 호출은 센다.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ZERO = ("web/js", "web/exam/js", "pass", "web/curriculum")
CURRICULUM = "web/curriculum"
ALLOW = "native-dialog-ok"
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

    def test_curriculum_fallbacks_only(self):
        """교육과정 앱에서 기본 창을 남긴 줄은 '앱 확인 창이 없을 때의 대체 길'뿐."""
        bad = []
        for p in scripts(CURRICULUM):
            for no, ln in enumerate(p.read_text(encoding="utf-8").split("\n"), 1):
                if ALLOW in ln and CALL.search(ln) and "대체 길" not in ln:
                    bad.append(f"{p.name}:{no}: {ln.strip()[:100]}")
        self.assertEqual(bad, [], "교육과정 앱의 기본 창은 앱 확인 창이 없는 시험의 대체 길로만 남김\n" + "\n".join(bad))

    def test_curriculum_dialogs_exist(self):
        app = (ROOT / CURRICULUM / "app.js").read_text(encoding="utf-8")
        for name in ("function appConfirm(", "function appPrompt(", "window.appConfirm = appConfirm", "window.appPrompt = appPrompt"):
            self.assertIn(name, app)
        html = (ROOT / CURRICULUM / "index.html").read_text(encoding="utf-8")
        for dialog_id in ("appConfirmDialog", "appPromptDialog", "appPromptInput"):
            self.assertIn(f'id="{dialog_id}"', html)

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
