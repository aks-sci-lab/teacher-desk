"""파일 줄 한 부품 (선생님 2026-12-08 "이것도 정작 보여야 할 파일 이름이 안보여",
2026-12-09 업무 흐름 검토 공통 규칙 7: 모든 파일 목록이 같은 '파일 줄' 부품·같은 단추 이름).

화면 동작은 Playwright 로 따로 확인했고, 여기서는 연결이 빠지지 않았는지·옛 이름이 돌아오지 않았는지만 봅니다.
"""

import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class SearchFileRowTests(unittest.TestCase):
    def test_row(self):
        js = read("js/filerow.js")
        self.assertIn("export function middleName", js)          # 긴 이름은 가운데를 줄임
        self.assertIn("sr-name-tail", js)                         # 뒤쪽(날짜·확장자)은 늘 보임
        self.assertIn("oncontextmenu: a.menu", js)                # 오른쪽 클릭 메뉴
        self.assertIn("onclick: a.open", js)                      # 줄 누르면 열기
        # 낱말표: 열기 / 쪽지로 / AI 채팅에 / 폴더에서 보기 / 경로 복사 (디자인 개편 P3: 이모지는 선 아이콘으로)
        for label in ("'열기'", "'쪽지로'", "'AI 채팅에'", "'폴더에서 보기'", "'경로 복사'"):
            self.assertIn(label, js)
        self.assertIn("openFolderWin({ folder", js)               # 폴더 칩은 앱 안 업무 폴더 창으로

    def test_wired(self):
        self.assertIn("from '../filerow.js'", read("js/views/search.js"))
        self.assertIn("fileRow(f,", read("js/views/search.js"))
        self.assertIn("from './filerow.js'", read("js/aidock-files.js"))      # AI 채팅 '찾은 파일'
        self.assertIn("from '../filerow.js'", read("js/views/msgrelated.js"))  # 쪽지 창 '자료' 칸
        css = read("css/desk.css")
        self.assertIn(".sr-file-row:hover .sr-row-acts", css)     # 단추는 마우스를 올릴 때만
        self.assertIn(".sr-row-top .ttl.sr-name", css)            # .list .ttl 두 줄 규칙보다 앞서야 함

    def test_old_words_gone(self):
        # 12-09 낱말표 '없앨 옛 이름': 폴더 열기·탐색기에서 위치 보기·AI 채팅에 첨부·쪽지로 보내기·🧹 이 폴더 정리
        for rel in ("js/filerow.js", "js/aidock-files.js", "js/views/files.js", "js/sendbar.js", "js/views/files-preview.js"):
            js = read(rel)
            for old in ("'📁 폴더 열기", "탐색기에서 위치 보기", "AI 채팅에 첨부'", "'✉ 쪽지로 보내기", "🧹 이 폴더 정리", "'📎 AI')"):
                self.assertNotIn(old, js, f"{rel}: {old}")
        self.assertNotIn("색인·태그", read("js/aidock.js"))

    def test_one_tidy_place(self):
        files = read("js/views/files.js")
        self.assertEqual(len(re.findall(r"tidyButton\(", files)), 1)      # 업무 폴더 창의 🧹 단추는 하나
        self.assertIn("{ folder }", files)                                 # 기다리는 파일이 없으면 이 폴더 정리로
        tidy = read("js/views/tidy.js")
        self.assertNotIn("td-switch', toggle", tidy)                       # 켜고 끄기는 ⚙ 설정 한 곳
        self.assertIn("openSettings('folder')", tidy)
        self.assertIn("openTidyPop", read("js/views/search-actions.js"))   # Ctrl+K '정리'
        self.assertNotIn("openTidyPop", read("js/leftmenu.js"))            # 12-21 숫자를 눌러도 업무 폴더 창만 (정리는 [정리] 단추로)
        self.assertIn("icon('tidy'), '정리')", read("js/views/settings-folder.js"))
        self.assertNotIn("정리 열기'", read("js/aidock-actions.js"))       # AI 채팅 카드도 같은 이름

    def test_esc_top_first(self):
        js = read("js/views/folderwin.js")
        self.assertIn("export function topWin", js)
        self.assertIn("top?.id === 'tidy'", js)                            # 정리 팝업이 위면 그것부터


if __name__ == "__main__":
    unittest.main()
