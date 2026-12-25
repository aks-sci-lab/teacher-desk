"""스마트폰식 사용성 묶음 1 — 찾기(Ctrl+K) '할 수 있는 일'·설정, 마우스 뒤로 단추 (12-08 갤럭시·아이폰식 사용성 점검 ①⑤).

화면 동작은 Playwright 로 눌러 봤고, 여기서는 고칠 때 깨지기 쉬운 이음새만 봄:
- search-actions.js 가 불러 쓰는 함수가 그 파일에 정말 export 되어 있는지 (이름을 바꾸면 찾기가 통째로 멈춤)
- 찾기(Ctrl+K)가 설정 화면과 같은 표(setrows.js)를 보는지 (줄 이름·찾는 말 시험은 setrows.test.mjs)
- 찾기 결과에 '할 수 있는 일' 칸이 붙고, main.js 가 goback.js 를 켜는지
"""

import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web" / "js"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class PhoneUxTests(unittest.TestCase):
    def test_action_imports_exist(self):
        src = read("views/search-actions.js")
        for names, mod in re.findall(r"^import \{ ([^}]+) \} from '([^']+)';", src, re.M):
            target = (WEB / "views" / mod).resolve()
            body = target.read_text(encoding="utf-8")
            for name in [n.strip() for n in names.split(",")]:
                self.assertRegex(body, rf"export (?:async )?(?:function|const|let) {name}\b|export \{{[^}}]*\b{name}\b",
                                 f"{mod} 에 {name} 이 없음")

    def test_search_uses_setting_rows(self):
        src = read("views/search-actions.js")
        self.assertIn("findRows(q)", src)
        self.assertNotIn("SET_WORDS", src)                                 # 찾는 말을 두 곳에 적지 않음
        self.assertIn("openSettings(h.row, h.mark)", src)                  # 고르면 그 창이 바로 뜨고 그 칸이 밝아짐
        self.assertIn("export function openSettings(id = '', mark = '')", read("views/settings.js"))

    def test_wired(self):
        search = read("views/search.js")
        self.assertIn("findActions(q)", search)
        self.assertIn("'할 수 있는 일'", search)
        self.assertIn("import './goback.js';", read("main.js"))
        back = read("goback.js")
        self.assertIn("e.defaultPrevented", back)      # 한글 편집기 Alt+← (표 칸 너비)가 먼저
        self.assertIn("e.button === 3", back)
        self.assertIn("newMemo()", read("msgdock.js"))


if __name__ == "__main__":
    unittest.main()
