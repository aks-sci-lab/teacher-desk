"""켤 때 화면 나눠 받기 (선생님 2026-12-11).

main.js 에서 정적 import 를 따라가 켤 때 받는 화면 코드를 모으고, 무거운 화면(평가·업무 폴더·설정·메신저·학사·정리 칸)이
그 안에 다시 들어오지 않았는지 봅니다. 누가 `import { openSettings } from './settings.js'` 처럼 진짜 파일을 바로 가져오면 실패합니다
— 여는 함수는 web/js/lazyviews.js 에서 가져다 쓰기.
"""

import re
import unittest
from pathlib import Path

JS = Path(__file__).resolve().parent.parent / "web" / "js"
STATIC = re.compile(r"""(?:^|[;\n}])\s*(?:import\s+(?:[\w*{}\s,$]+\s+from\s+)?|export\s+(?:\*|\{[^}]*\})\s+from\s+)['"]([^'"]+)['"]""", re.M)
LAZY = ["views/exam.js", "views/evalwb.js", "views/evalhome.js", "views/files.js", "views/settings.js",
        "views/messenger.js", "views/classroom.js", "views/tidy.js", "views/tidywait-ui.js"]


def startup_closure():
    seen, stack = set(), [(JS / "main.js").resolve()]
    while stack:
        p = stack.pop()
        if p in seen or not p.exists():
            continue
        seen.add(p)
        for m in STATIC.finditer(p.read_text(encoding="utf-8")):
            if m.group(1).startswith("."):
                stack.append((p.parent / m.group(1)).resolve())
    return {p.relative_to(JS).as_posix() for p in seen}


class StartupSplitTests(unittest.TestCase):
    def test_heavy_views_not_loaded_at_start(self):
        mods = startup_closure()
        self.assertIn("lazyviews.js", mods)
        self.assertIn("views/folderwin.js", mods)   # 업무 폴더 창 Esc 는 켤 때 등록 (팝업 Esc 보다 먼저)
        self.assertEqual([m for m in LAZY if m in mods], [], "켤 때 받게 된 무거운 화면 — lazyviews.js 의 여는 함수를 쓰세요")

    def test_each_view_registered_once(self):
        lazy = (JS / "lazyviews.js").read_text(encoding="utf-8")
        for vid, path in [("exam", "views/exam.js"), ("files", "views/files.js"), ("settings", "views/settings.js"),
                          ("messenger", "views/messenger.js"), ("classroom", "views/classroom.js")]:
            self.assertRegex(lazy, r"registerView\(\{\s*id: '%s'" % vid)
            self.assertIn(f"import('./{path}')", lazy)
            self.assertNotIn("registerView(", (JS / path).read_text(encoding="utf-8"), path)   # 두 번 등록하면 메뉴 단추가 둘

    def test_load_error_shows_toast(self):
        lazy = (JS / "lazyviews.js").read_text(encoding="utf-8")
        self.assertIn("화면을 불러오지 못했어요", lazy)
        self.assertIn("toast(e.message || String(e), 'error', 6000)", lazy)


if __name__ == "__main__":
    unittest.main()
