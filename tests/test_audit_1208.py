"""12-08 가상 교사 점검에서 나온 작은 화면 고침 (보고서 고-1~4, 어-4·11·13) — 화면 파일에 고친 모양이 남아 있는지."""

import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web" / "js"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class AuditFixes1208(unittest.TestCase):
    def test_whatsnew_button_in_foot(self):
        # 고-1: [확인] 은 아래 단추 줄(foot)에 — 노트북 150% 에서 잘리지 않게
        s = read("whatsnew.js")
        self.assertIn("foot: [", s)
        self.assertNotIn("whatsnew-foot", s)

    def test_search_summary_list_text(self):
        # 고-2: ["…", "…"] 로 저장된 요약을 괄호째 보이지 않게
        s = read("views/search.js")
        self.assertIn("JSON.parse(s)", s)

    def test_files_chat_label(self):
        # 고-3: 정리 도우미 화면의 AI 대화 이름이 'files' 로 뜨지 않게
        self.assertIn("files: '업무 폴더'", read("aidock-scope.js"))

    def test_folder_window_title_once(self):
        # 고-4: 폴더 창은 아이콘을 따로 그리므로 제목에 📂 를 또 넣지 않음
        s = read("views/files.js")
        self.assertIn("title: asWindow ? '업무 폴더'", s)
        self.assertNotIn("구글 드라이브 폴더는 PC 가 느려지지", s)   # 어-11 (G: 안 씀)

    def test_put_button_names(self):
        # 어-4: AI 가 칸을 골라 나눠 넣기 / 고른 칸에 통째로 넣기 — 이름으로 구분
        self.assertIn("'📝 여러 칸에 나눠 넣기'", read("aidock-docput.js"))
        self.assertIn("칸에 통째로 넣기", read("aidock.js"))

    def test_cancel_same_name(self):
        # 어-13: 출석부 옆 칸도 이달 증 목록처럼 [발급 취소]
        s = read("views/attregister.js")
        self.assertIn("'발급 취소'", s)
        self.assertNotIn("'조퇴증 취소'", s)


if __name__ == "__main__":
    unittest.main()
