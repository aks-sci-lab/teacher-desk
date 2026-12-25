"""출결 한 화면 (0.6.164, 선생님 2026-12-06 "출결도 하위메뉴 없애"): 하위 메뉴·왼쪽 목록 칸 없이
요약 칩·날짜별/합계·옆 칸·오른쪽 클릭·팝업 단추 고정이 빠지지 않았는지. 실제 모양은 브라우저 캡처로 확인."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
VIEWS = WEB / "js" / "views"


def read(name):
    return (VIEWS / name).read_text(encoding="utf-8")


class AttendanceScreenTests(unittest.TestCase):
    def test_one_screen_without_sub_menu_or_side_list(self):
        js = read("attendance.js")
        self.assertRegex(js, r"id: 'attendance'[^}]*noSide: true")      # 왼쪽 목록 칸 없음
        self.assertNotIn("SECTIONS", js)                                  # 출석부·조퇴외출·결석계·월별 통계 나눔 없음
        self.assertNotIn("subs", js)                                      # 왼쪽 메뉴 하위 메뉴 없음
        for name in ("passes.js", "absence.js"):
            self.assertNotIn("Side(body, actions)", read(name))          # 옛 왼쪽 목록 그리기 함수는 없앰

    def test_head_row_has_view_switch_and_write_buttons(self):
        js = read("attendance.js")
        for text in ("'날짜별'", "'합계'", "'+ 조퇴증'", "'+ 외출증'", "'+ 결석계'"):
            self.assertIn(text, js)
        self.assertEqual(js.count("button.btn.primary"), 1)              # 주 단추는 하나

    def test_summary_chips_open_popups(self):
        js = read("attendance.js")
        for text in ("오늘 조퇴 ", "아직 안 돌아온 외출", "월 증 ", "결석계 "):
            self.assertIn(text, js)
        self.assertIn("openPassList", js)
        self.assertIn("openAbsenceList", js)
        self.assertIn("export function openPassList", read("passes.js"))
        self.assertIn("export function openAbsenceList", read("absence.js"))
        # 목록에서 하나를 열면 목록 팝업을 닫고 엶 (팝업 위 팝업 없음)
        self.assertIn("tab.close(); openPass(p);", read("passes.js"))
        self.assertIn("tab.close(); openAbsence(a);", read("absence.js"))

    def test_cell_opens_side_detail_and_context_menu(self):
        js = read("attregister.js")
        self.assertIn("onclick: () => openDetail(s, day)", js)            # 칸 누르기 = 옆 칸
        self.assertIn("oncontextmenu", js)                                # 오른쪽 클릭 = 증·결석계 쓰기
        for text in ("'조퇴증 쓰기'", "'외출증 쓰기'", "'결석계 쓰기'", "'복귀 확인'"):
            self.assertIn(text, js)
        self.assertIn("ArrowDown", js)                                    # 화살표로 칸 옮기기
        css = (WEB / "css" / "attendance.css").read_text(encoding="utf-8")
        self.assertNotIn("체크 저장", js)                                # 누르면 바로 적용하고 [되돌리기] (12-25)
        self.assertIn("undoToast(", js)
        self.assertRegex(css, r"\.att-reg\.with-detail \{[^}]*grid-template-columns")   # 표를 덮지 않고 옆에

    def test_pass_popup_buttons_stay_visible(self):
        # B2(2026-12-07): sticky 임시 고침 대신 팝업 아래 단추 줄(.modal-foot, 몸통만 굴림)
        for name in ("passes.js", "absence.js"):
            self.assertIn("tab.setFoot(", read(name), name)
        css = (WEB / "css" / "parts.css").read_text(encoding="utf-8")
        self.assertRegex(css, r"\.modal-foot \{[^}]*flex-shrink: 0")

    def test_month_follows_one_header(self):
        js = read("attendance.js")
        self.assertIn("setPassesMonth(key), setAbsenceMonth(key)", js)   # 증·결석계·출석부가 같은 달

    def test_files_stay_short(self):
        for name in ("attendance.js", "attregister.js", "attreport.js", "passes.js", "absence.js"):
            self.assertLess(len(read(name).splitlines()), 600, name)


if __name__ == "__main__":
    unittest.main()
