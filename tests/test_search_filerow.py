"""찾기 결과 '업무 폴더 파일' 줄 (선생님 2026-12-08 "이것도 정작 보여야 할 파일 이름이 안보여").

화면 동작은 Playwright 로 따로 확인했고, 여기서는 연결이 빠지지 않았는지만 봅니다.
"""

import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class SearchFileRowTests(unittest.TestCase):
    def test_row(self):
        js = read("js/views/search-filerow.js")
        self.assertIn("export function middleName", js)          # 긴 이름은 가운데를 줄임
        self.assertIn("sr-name-tail", js)                         # 뒤쪽(날짜·확장자)은 늘 보임
        self.assertIn("oncontextmenu", js)                        # 오른쪽 클릭 메뉴
        self.assertIn("onclick: open", js)                        # 줄 누르면 열기
        for label in ("쪽지로", "AI 채팅에 첨부", "경로 복사", "폴더 열기"):
            self.assertIn(label, js)

    def test_wired(self):
        self.assertIn("fileRow(f,", read("js/views/search.js"))
        css = read("css/desk.css")
        self.assertIn(".sr-file-row:hover .sr-row-acts", css)     # 단추는 마우스를 올릴 때만
        self.assertIn(".sr-row-top .ttl.sr-name", css)            # .list .ttl 두 줄 규칙보다 앞서야 함


if __name__ == "__main__":
    unittest.main()
