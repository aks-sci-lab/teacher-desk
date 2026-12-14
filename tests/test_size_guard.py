"""규칙 지킴이: 600줄·4만 자 넘는 파일은 나눈다(AGENTS.md '코드').

- 600줄 아래 파일이 600줄을 넘으면 빨간불 → 새 파일로 나눠서 불러온다.
- 이미 넘은 파일(CEILING)은 '지금 줄 수 + 20' 을 50 단위로 올린 값이 천장. 그보다 길어지면 빨간불.
  고쳐서 많이 줄었으면 숫자도 낮춰 둔다(줄이기만 하는 목록).
- 글자 수도 같은 방식(뼈대 S5, 2026-12-10): 줄이 600 아래여도 한 줄이 아주 길면(채점 앱 web/exam 은 400줄에 8만 자)
  줄 수 지킴이를 비껴가므로 4만 자(600줄 × 평균 66자)를 한도로. 이미 넘은 파일(CHAR_CEILING)은 '지금 글자 수 + 3,000' 을
  1,000 단위로 올린 값이 천장.
- 남이 만든 파일(vendor 폴더)·시험 파일(tests/)은 세지 않는다.
"""
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIMIT = 600
CHAR_LIMIT = 40_000
SCAN = ("desk", "web", "pass", "tools", "browser-extension", "neis-work-auto")
EXT = {".py", ".js", ".mjs", ".cjs", ".css", ".html"}

# 이미 600줄을 넘은 파일: 줄 수 천장(2026-12-09, main 0.6.226 기준)
CEILING = {
    "desk/ai.py": 1150,
    "desk/api/files.py": 950,
    "desk/api/messenger.py": 650,     # 지금 582줄, 열린 PR #428·#437 을 함께 넣으면 600 을 조금 넘음 → 다음에 고칠 때 나누기
    "desk/classroom.py": 850,
    "desk/collect.py": 850,
    "desk/fileorg.py": 850,
    "desk/filetags.py": 950,
    "desk/folderdoc.py": 1250,
    "desk/formfill.py": 900,
    "desk/gcal.py": 700,
    "desk/server.py": 1200,
    "desk/telegram.py": 750,
    "desk/tg/menu.py": 800,
    "desk/winui.py": 850,
    "neis-work-auto/page-bridge.js": 1350,
    "neis-work-auto/popup.js": 800,
    "pass/timetable/index.html": 1550,
    "web/css/desk.css": 2650,
    "web/js/hwp/core.js": 800,
    "web/js/views/classroom.js": 700,
    "web/js/views/hwpedit.js": 2050,   # K0(12-14) 막대·단축키·작은 창을 hwpbar·hwpkeys·hwpdlg 로 나눠 1,988줄
    "web/js/views/messenger.js": 650,
    "web/js/views/settings.js": 1100,
    # 교육과정 앱(예전 curriculum-planner 에서 들여온 그대로, 고칠 때 조금씩 나눔)
    "web/curriculum/app.js": 9550,
    "web/curriculum/class-sections-print.js": 1750,
    "web/curriculum/class-sections-view.js": 2100,
    "web/curriculum/class-sections.js": 3150,
    "web/curriculum/course-checks.js": 1700,
    "web/curriculum/course-groups.js": 750,
    "web/curriculum/curriculum-annual.js": 750,
    "web/curriculum/curriculum-compliance.js": 1800,
    "web/curriculum/curriculum-data-view.js": 1000,
    "web/curriculum/curriculum-data.js": 2100,
    "web/curriculum/curriculum-office-format.js": 1050,
    "web/curriculum/curriculum-subject-actions.js": 650,
    "web/curriculum/curriculum-subject-list.js": 1150,
    "web/curriculum/hours-stats.js": 2900,
    "web/curriculum/index.html": 1150,
    "web/curriculum/result-import.js": 650,
    "web/curriculum/supabase-client.js": 2150,
    "web/curriculum/test-bot-core.js": 1400,
    "web/curriculum/test-bot.js": 700,
    "web/curriculum/timetable-solve.js": 1800,
    "web/curriculum/timetable-view.js": 2400,
    "web/curriculum/timetable.js": 1100,
}

# 이미 4만 자를 넘은 파일: 글자 수 천장(2026-12-10, main 0.6.239 뒤 #490 기준)
CHAR_CEILING = {
    "desk/ai.py": 50_000,
    "desk/folderdoc.py": 55_000,
    "desk/server.py": 52_000,
    "desk/tg/menu.py": 44_000,
    "neis-work-auto/page-bridge.js": 46_000,
    "pass/timetable/index.html": 98_000,
    "web/css/desk.css": 194_000,
    "web/curriculum/app.js": 563_000,
    "web/curriculum/class-sections-edit.js": 44_000,
    "web/curriculum/class-sections-print.js": 125_000,
    "web/curriculum/class-sections-view.js": 157_000,
    "web/curriculum/class-sections.js": 177_000,
    "web/curriculum/course-checks.js": 105_000,
    "web/curriculum/curriculum-annual.js": 47_000,
    "web/curriculum/curriculum-compliance.js": 112_000,
    "web/curriculum/curriculum-data-view.js": 62_000,
    "web/curriculum/curriculum-data.js": 109_000,
    "web/curriculum/curriculum-office-format.js": 61_000,
    "web/curriculum/hours-stats.js": 193_000,
    "web/curriculum/index.html": 73_000,
    "web/curriculum/styles.css": 172_000,
    "web/curriculum/timetable-solve.js": 118_000,
    "web/curriculum/timetable-view.js": 187_000,
    "web/curriculum/timetable.js": 80_000,
    "web/exam/css/app-1.css": 60_000,
    "web/exam/css/app-2.css": 46_000,
    "web/exam/index.html": 45_000,
    "web/exam/js/02-ai.js": 47_000,
    "web/exam/js/03-pages.js": 47_000,
    "web/exam/js/04-grade.js": 64_000,
    "web/exam/js/05-flow.js": 83_000,
    "web/exam/js/07-review.js": 56_000,
    "web/exam/js/08-perf.js": 62_000,
    "web/exam/js/09-home.js": 58_000,
    "web/exam/js/11-hwpx.js": 73_000,
    "web/exam/js/12-exam-editor.js": 101_000,
    "web/exam/js/13-exam-editor2.js": 81_000,
    "web/exam/js/14-exam-check.js": 64_000,
    "web/js/hwp/core.js": 46_000,
    "web/js/views/hwpedit.js": 102_000,   # K0(12-14) 나눠서 98,280자
    "web/js/views/settings.js": 64_000,
}


def source_files():
    for top in SCAN:
        for p in (ROOT / top).rglob("*"):
            if p.suffix in EXT and p.is_file() and "vendor" not in p.parts and "node_modules" not in p.parts:
                yield p


def line_count(p):
    return len(p.read_text(encoding="utf-8", errors="replace").splitlines())


class SizeGuardTests(unittest.TestCase):
    def test_files_not_over_limit(self):
        bad = []
        for p in source_files():
            rel = p.relative_to(ROOT).as_posix()
            n = line_count(p)
            cap = CEILING.get(rel, LIMIT)
            if n > cap:
                bad.append(f"{rel}: {n}줄 (한도 {cap})")
        self.assertEqual(bad, [], "600줄 넘는 파일은 새 파일로 나눠 불러오기, 이미 넘은 파일은 더 길어지지 않게\n" + "\n".join(bad))

    def test_files_not_over_char_limit(self):
        bad = []
        for p in source_files():
            rel = p.relative_to(ROOT).as_posix()
            n = len(p.read_text(encoding="utf-8", errors="replace"))
            cap = CHAR_CEILING.get(rel, CHAR_LIMIT)
            if n > cap:
                bad.append(f"{rel}: {n:,}자 (한도 {cap:,})")
        self.assertEqual(bad, [], "4만 자 넘는 파일은 새 파일로 나눠 불러오기(긴 줄도), 이미 넘은 파일은 더 커지지 않게\n" + "\n".join(bad))

    def test_char_ceiling_list_is_only_for_big_files(self):
        for rel, cap in CHAR_CEILING.items():
            self.assertGreater(cap, CHAR_LIMIT, f"{rel}: 4만 자 아래 파일은 목록에 넣지 않음")
            self.assertEqual(cap % 1000, 0, f"{rel}: 글자 천장은 1,000 단위")

    def test_ceiling_list_is_only_for_long_files(self):
        for rel, cap in CEILING.items():
            self.assertGreater(cap, LIMIT, f"{rel}: 600줄 아래 파일은 목록에 넣지 않음")
            self.assertEqual(cap % 50, 0, f"{rel}: 천장은 50 단위")


if __name__ == "__main__":
    unittest.main()
