"""12-21 학교 PC '확인해 주실 것' 메모 7개 고침 시험 (가짜 창·정적 검사, 학생 정보 없음)."""
import contextlib
import unittest
from pathlib import Path
from unittest import mock

from desk import coolfetch, winui

ROOT = Path(__file__).resolve().parents[1]


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class Attendance(unittest.TestCase):
    def test_week_button_works_from_month(self):
        # '한 달 전체'를 보는 중(week=false)에 '이번 주만'을 누르면 setScope('week') 가 불려야 함 (예전엔 !week || … 로 막힘)
        src = read("web/js/views/attregister.js")
        self.assertIn("onclick: () => week || setScope('week') }, '이번 주만')", src)
        self.assertIn("onclick: () => week && setScope('month') }, '한 달 전체')", src)


class Messenger(unittest.TestCase):
    def test_read_memo_leaves_unread_list(self):
        src = read("web/js/views/messenger.js")
        self.assertNotIn("keepShown", src)   # 읽은 쪽지를 칩을 끌 때까지 남기던 것
        self.assertIn("if (onlyUnread) shown = shown.filter(m => m.status === 'new');", src)
        self.assertIn("markRead(id)", src)
        self.assertIn("row.remove()", src)

    def test_attach_chip_full_name(self):
        src = read("web/js/views/msgattach.js")
        self.assertIn("title: bar ? name : tip", src)
        self.assertIn("el('span.md-act-name', name)", src)
        self.assertIn(".md-act-name", read("web/css/messenger.css"))


class FolderWin(unittest.TestCase):
    def test_folder_button_opens_only_folder(self):
        src = read("web/js/leftmenu.js")
        self.assertIn("onclick: async () => (await import('./views/files.js')).openFolderWin(),", src)
        self.assertNotIn("openTidyPop", src)


class XlsxSelection(unittest.TestCase):
    def test_selection_drawn_over_fill(self):
        css = read("web/css/xlsxedit.css")
        self.assertIn(".xlsx-cell.in-range::after, .xlsx-cell.sel::after", css)
        self.assertIn("inset 0 0 0 2px var(--accent)", css)


class Settings(unittest.TestCase):
    def test_gemini_cli_hidden(self):
        src = read("web/js/views/settings.js")
        self.assertIn("const HIDE_CLI = new Set(['gemini_cli']);", src)
        self.assertIn("shownCli(p).map(", src)
        self.assertIn("!HIDE_CLI.has(t.provider) || t.provider === r.work", src)


class QuietAttach(unittest.TestCase):
    """첨부 받는 동안 새로 뜬 쿨메신저 창은 화면 밖 → 끝나면 뒤로, 받은 파일 폴더 탐색기 창만 닫음."""

    def run_quiet(self, fail=False):
        cool = [1, 2]            # 1 메인, 2 관리함
        explorer = [50]          # 선생님이 먼저 열어 둔 탐색기
        titles = {50: "받은 파일", 60: "받은 파일", 61: "다른 폴더"}
        moves, closed = [], []
        ui = coolfetch.WinAttachUI()
        ui.foreground = lambda: 100
        ui.cover = lambda window=None: contextlib.nullcontext()
        patches = [
            mock.patch.object(winui, "IS_WINDOWS", True),
            mock.patch.object(winui, "top_windows", lambda exe, visible_only=True: list(cool if exe == coolfetch.EXE else explorer)),
            mock.patch.object(winui, "rect", lambda h: (10, 20, 300, 200)),
            mock.patch.object(winui, "off_screen_spot", lambda h: (-9000, -9000)),
            mock.patch.object(winui, "move_to", lambda h, x, y: moves.append((h, x, y)) or True),
            mock.patch.object(winui, "move_behind", lambda h, x, y: moves.append((h, x, y, "뒤")) or True),
            mock.patch.object(winui, "class_name", lambda h: "CabinetWClass"),
            mock.patch.object(winui, "text", lambda h: titles.get(h, "")),
            mock.patch.object(winui, "close_window", lambda h: closed.append(h) or True),
            mock.patch.object(winui, "foreground", lambda: 100),
            mock.patch.object(winui, "is_window", lambda h: True),
            mock.patch.object(coolfetch, "QUIET_POLL", 0.005),
            mock.patch.object(coolfetch, "QUIET_TAIL", 0.05),
        ]
        with contextlib.ExitStack() as stack:
            for p in patches:
                stack.enter_context(p)
            try:
                with ui.quiet(2, "C:/쿨/받은 파일"):
                    cool.append(3)            # 받기 진행 창
                    explorer.extend([60, 61])  # 쿨메신저가 연 폴더 창, 이름이 다른 창
                    coolfetch.time.sleep(0.05)
                    if fail:
                        raise coolfetch.SendError("멈춤")
            except coolfetch.SendError:
                pass
        return moves, closed

    def test_new_windows_kept_back(self):
        moves, closed = self.run_quiet()
        self.assertIn((3, -9000, -9000), moves)        # 뜨자마자 화면 밖
        self.assertEqual(moves[-1], (3, 10, 20, "뒤"))  # 끝나면 제자리로, 다른 창들 뒤에
        self.assertEqual(closed, [60])                  # 받은 파일 폴더 새 창만 닫음 (먼저 연 50·이름 다른 61 은 그대로)
        self.assertFalse(any(m[0] in (1, 2) for m in moves))   # 메인·관리함은 건드리지 않음

    def test_failed_save_shows_window(self):
        moves, _ = self.run_quiet(fail=True)
        self.assertEqual(moves[-1], (3, 10, 20))   # 멈췄으면(질문 창 등) 선생님이 보도록 앞에 그대로

    def test_not_windows_does_nothing(self):
        ui = coolfetch.WinAttachUI()
        with mock.patch.object(winui, "IS_WINDOWS", False):
            with ui.quiet(2, "x"):
                pass


if __name__ == "__main__":
    unittest.main()
