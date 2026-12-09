"""12-09 출석부 주·달 보기·이달 통계, 앱 안 글 묻기 창 시험 (정적 검사, 학생 정보 없음)."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class AttendanceWeek(unittest.TestCase):
    def test_week_default_and_expand(self):
        src = read("web/js/views/attregister.js")
        self.assertIn("localStorage.getItem(SCOPE_KEY) === 'month' ? 'month' : 'week'", src)   # 기본은 주
        self.assertIn("'한 달로 펼치기 ▾'", src)
        self.assertIn("'이번 주로 접기 ▴'", src)
        self.assertIn("const SCOPE_KEY = 'desk.att.scope'", src)   # 저장 이름은 desk. 로 시작
        self.assertIn("expanding = next === 'month'", src)

    def test_month_stats_columns(self):
        src = read("web/js/views/attregister.js")
        self.assertIn("[['absent', '결석'], ['late', '지각'], ['early', '조퇴'], ['out', '외출']]", src)
        self.assertIn("statCells(row)", src)
        css = read("web/css/attendance.css")
        self.assertIn(".reg-stat.on.k-absent", css)
        self.assertIn("@media (prefers-reduced-motion: reduce) { .reg-new, .reg-fold { animation: none; } }", css)

    def test_week_crosses_month(self):
        self.assertIn("renderRegister(body, { onMonth: key => goMonth(key) })", read("web/js/views/attendance.js"))


class NoBrowserDialogs(unittest.TestCase):
    def test_no_native_dialogs_in_desk_screens(self):
        bad = []
        for p in sorted((ROOT / "web" / "js").rglob("*.js")):
            for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
                code = line.split("//")[0]
                if re.search(r"(?<![\w.])(?:window\.)?(alert|confirm|prompt)\(", code):
                    bad.append(f"{p.relative_to(ROOT)}:{i}")
        self.assertEqual(bad, [], "브라우저 기본 창 대신 askConfirm·askText(appdialog.js)·toast 를 쓰세요")

    def test_ask_text(self):
        src = read("web/js/appdialog.js")
        self.assertIn("export function askText", src)
        self.assertIn("size: 'small'", src)
        self.assertIn("askText({ title: '메모 고치기'", read("web/js/views/today-todo.js"))


if __name__ == "__main__":
    unittest.main()
