"""점검 문서(0.6.164)에서 나온 작은 화면 고침이 빠지지 않았는지 (0.6.177). 실제 모양은 브라우저 캡처로 확인."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class AuditFixTests(unittest.TestCase):
    def test_ctrl_k_works_with_korean_keyboard(self):
        # 한글 입력 중엔 e.key 가 'ㅏ' → 자판 자리(e.code) 로도 알아들어야 AI 채팅창에 글자가 안 들어감
        self.assertIn("e.code === 'KeyK'", read("js/main.js"))

    def test_folded_menu_find_input_stays_focusable(self):
        # 접힌 왼쪽 메뉴에서 찾기 칸을 display:none 으로 숨기면 Ctrl+K·누르기로 커서가 못 감
        css = read("css/leftmenu.css")
        for rule in re.findall(r"([^{}]*)\{([^}]*)\}", css):
            if "lm-folded" in rule[0] and "#find-input" in rule[0]:
                self.assertNotIn("display: none", rule[1], rule[0])

    def test_text_only_modal_has_padding(self):
        self.assertRegex(read("css/desk.css"), r"\.modal-body > \.modal-pad \{ padding:")
        self.assertIn("el('div.modal-pad'", read("js/aidock-consent.js"))

    def test_brief_card_title_does_not_wrap(self):
        css = read("css/brief.css")
        self.assertRegex(css, r"\.brief3 \.card h3 > span:first-child[^{]*\{[^}]*white-space: nowrap")
        self.assertRegex(css, r"\.brief3 \.card-side \{[^}]*text-overflow: ellipsis")
        self.assertRegex(css, r"\.up-row > \.to-todo \{ position: absolute")

    def test_eval_preview_empty_message_is_friendly(self):
        js = read("js/evalprev.js")
        self.assertNotIn("미리 볼 수 없는 모양", js)
        self.assertIn("학생 화면이 여기에 나타나요", js)

    def test_attendance_empty_has_roster_button(self):
        js = read("js/views/attregister.js")
        self.assertNotIn("위 오른쪽 [학생 명단] 단추", js)
        self.assertIn("icon('users'), '학생 명단 넣기'", js)   # 디자인 개편 P3: 이모지 대신 선 아이콘
        self.assertIn("openRoster", js)

    def test_hangul_engine_preloads_when_idle(self):
        js = read("js/main.js")
        self.assertIn("import('./hwp/core.js').then(m => m.loadRhwp())", js)
        self.assertIn("requestIdleCallback", js)


if __name__ == "__main__":
    unittest.main()
