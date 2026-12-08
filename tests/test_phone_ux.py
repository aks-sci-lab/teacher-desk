"""스마트폰식 사용성 묶음 1 — 찾기(Ctrl+K) '할 수 있는 일'·설정, 마우스 뒤로 단추 (12-08 갤럭시·아이폰식 사용성 점검 ①⑤).

화면 동작은 Playwright 로 눌러 봤고, 여기서는 고칠 때 깨지기 쉬운 이음새만 봄:
- search-actions.js 가 불러 쓰는 함수가 그 파일에 정말 export 되어 있는지 (이름을 바꾸면 찾기가 통째로 멈춤)
- 설정 낱말 표(SET_WORDS)의 묶음 id 가 settings.js 의 실제 묶음 id 인지 (묶음 이름을 바꾸면 그 낱말로 못 찾음)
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

    def test_setting_words_match_groups(self):
        ids = set(re.findall(r"^\s+id: '([a-z]+)', icon:", read("views/settings.js"), re.M))
        ids |= set(re.findall(r"id: '([a-z]+)', icon:", read("views/settings-folder.js")))
        words = re.search(r"const SET_WORDS = \{(.+?)\n\};", read("views/search-actions.js"), re.S).group(1)
        keys = set(re.findall(r"^\s+([a-z]+):", words, re.M))
        self.assertTrue(keys)
        self.assertLessEqual(keys, ids, f"설정에 없는 묶음: {keys - ids}")
        self.assertIn("export const settingsIndex", read("views/settings.js"))
        self.assertIn("export function openSettings(group, query = '')", read("views/settings.js"))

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
