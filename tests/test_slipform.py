"""증 쓰기 한 장 (2026-12-09 업무 흐름 검토 '출결과 증 쓰기'): 조퇴증·외출증·결석계가 같은 종류 줄·같은 끝 단추를 쓰고,
학부모 확인은 연락처 옆 [확인함] 을 눌러야 저장되며, AI 채팅 결석계도 채운 칸을 열어 선생님이 저장한다."""
import re
import unittest
from pathlib import Path

VIEWS = Path(__file__).resolve().parent.parent / "web" / "js" / "views"
JS = Path(__file__).resolve().parent.parent / "web" / "js"


def read(p):
    return p.read_text(encoding="utf-8")


class SlipFormTests(unittest.TestCase):
    def test_same_kind_switch_in_both_forms(self):
        self.assertIn("slipKindSeg(p.kind", read(VIEWS / "passes.js"))
        self.assertIn("slipKindSeg('absence'", read(VIEWS / "absence.js"))
        self.assertIn("['absence', '결석계']", read(VIEWS / "slipform.js"))

    def test_same_save_buttons_everywhere(self):
        for name in ("passes.js", "absence.js"):
            js = read(VIEWS / name)
            for old in ("'발급만'", "'발급하고 인쇄'", "'저장만'"):
                self.assertNotIn(old, js, name)
            self.assertIn("'저장하고 인쇄'", js, name)

    def test_new_pass_needs_guardian_ok(self):
        js = read(VIEWS / "passes.js")
        self.assertRegex(js, r"if \(!editing && !p\.guardian_ok\) return toast\(")
        self.assertNotIn("type: 'checkbox', checked: p.guardian_ok", js)   # 체크 칸 대신 [확인함] 칩
        self.assertIn("'확인함'", read(VIEWS / "slipform.js"))

    def test_ai_absence_card_opens_form_instead_of_saving(self):
        js = read(JS / "aidock-actions.js")
        body = js[js.index("function absenceCard"):js.index("function passCard")]
        self.assertNotIn("api.post('/api/absences'", body)
        self.assertIn("openAbsenceForm(values())", body)


if __name__ == "__main__":
    unittest.main()
