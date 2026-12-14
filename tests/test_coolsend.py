"""쿨메신저 쪽지 보내기 (0.6.5): 창 조작은 가짜(FakeUI)로 바꿔 순서·안전 확인만 시험.
실제 쿨메신저 창에서 되는지는 학교 PC 에서만 알 수 있음 (조직도 두 번 클릭·[보내기] 마우스 클릭 시험은 2026-11-17 확인)."""

from datetime import datetime
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from desk import coolfetch, coolsend
from desk.collect import add_text_item
from desk.telegram import Bot
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg, press


def fast_save_wait(test):
    """첨부 받기의 기다림(저장 뒤 파일 확인 SAVE_POLL·SETTLE, 관리함 다시 열기 전 REOPEN_PAUSE)을 시험에서만 짧게
    — 앱 값은 그대로, 시험 끝나면 되돌림."""
    for name, value in (("SAVE_POLL", 0.01), ("SETTLE", 0.02), ("REOPEN_PAUSE", 0)):
        patcher = mock.patch.object(coolfetch, name, value)
        patcher.start()
        test.addCleanup(patcher.stop)


class FakeUI:
    def __init__(self, people=None, locked=False):
        self.tree = people if people is not None else [
            (11, "(김철수)1234", "과학과"), (12, "(이영희)2345(2-3, 담임)", "2학년"), (13, "(김철수)5555", "행정실")]
        self.locked = locked
        self.open = []          # 열린 쓰기 창
        self.chips = {}
        self.calls = []
        self.sent = []
        self.fail = set()       # 'title'·'body'·'send'·'chips'

    def require(self, allow_locked=False):
        self.calls.append("require")
        if self.locked and not allow_locked:
            raise coolsend.Locked("PC 화면이 잠겨 있어 보낼 수 없습니다.")

    def is_locked(self):
        return self.locked

    def wake(self):
        self.calls.append("wake")

    def ready(self):
        return not self.locked and not getattr(self, "busy_hands", False)

    def main_window(self):
        return 1

    # 0.6.106 업데이트 대응 점검 (가짜: 기본은 통과, version 을 바꾸면 처음 보는 버전처럼)
    version = "5.75.80.2"

    def preflight(self, main):
        self.calls.append("preflight")
        if "main_sig" in self.fail:
            raise coolsend.Mismatch(coolsend.mismatch_text(["메인 창에 tree(3013) 칸이 없음"]))
        from desk import coolprofile
        return coolprofile.profile_for(self.version)

    def check_compose(self, compose):
        if "compose_sig" in self.fail:
            raise coolsend.Mismatch("쓰기 창 모양이 다름", left_open=True)

    def check_manager(self, manager):
        if "manager_sig" in self.fail:
            raise coolsend.Mismatch("관리함 모양이 다름")

    def compose_windows(self):
        return list(self.open)

    def people(self, main):
        return list(self.tree)

    def open_compose(self, main, handle, label):
        self.calls.append(("open", handle))
        if "front" in self.fail:
            raise coolsend.Away("쿨메신저 창을 앞으로 가져오지 못했습니다.")
        h = 100 + len(self.calls)
        self.open.append(h)
        self.chips[h] = [] if "chips" in self.fail else [coolsend.label_name(label) + " 선생님"]
        self.draft = {"to": label}
        return h

    def recipients(self, compose):
        return self.chips[compose]

    def set_title(self, compose, title):
        self.draft["title"] = title
        return "title" not in self.fail

    def paste_body(self, compose, body):
        self.draft["body"] = body
        return "body" not in self.fail

    def compose_busy(self, compose):
        return compose in getattr(self, "busy", ())

    def close_compose(self, compose):
        self.calls.append(("close", compose))
        if "close" in self.fail:
            return False
        self.open.remove(compose)
        return True

    def press_send(self, compose):
        if "send" in self.fail:
            return False
        self.open.remove(compose)
        self.sent.append(self.draft)
        return True


class FakeAttachUI(FakeUI):
    def __init__(self, folder, rows):
        super().__init__()
        self.folder, self.list, self.picked = folder, rows, []

    def download_dir(self):
        return self.folder

    def manager_window(self, main):
        return 2

    def show_inbox(self, manager):
        self.calls.append("inbox")

    def rows(self, manager):
        return [list(r) for r in self.list]

    def select_row(self, manager, i):
        self.picked.append(i)
        return True

    def save_all(self, manager):
        (Path(self.folder) / "안내문.pdf").write_bytes(b"%PDF-1.4 test")
        return True


class CoolSendTests(unittest.TestCase):
    def test_names(self):
        self.assertEqual(coolsend.label_name("이영희 2345 (2-3, 담임)"), "이영희")
        self.assertEqual(coolsend.label_name("(이영희)8605(교무기획2)"), "이영희")   # 학교 PC 조직도 모양
        self.assertEqual(coolsend.label_name("(이영희)"), "이영희")
        self.assertEqual(coolsend.clean_name("(이영희)8605"), "이영희")
        self.assertEqual(coolsend.clean_name("김철수(과학과)"), "김철수")
        self.assertEqual(coolsend.clean_name("김철수 선생님"), "김철수")
        self.assertEqual(coolsend.reply_title("회의 안내"), "RE: 회의 안내")
        self.assertEqual(coolsend.reply_title("RE: 회의 안내"), "RE: 회의 안내")

    def test_find_people_by_department(self):
        ui = FakeUI()
        found = coolsend.find_people("김철수 선생님", ui=ui)
        self.assertEqual([p["dept"] for p in found], ["과학과", "행정실"])
        self.assertEqual(coolsend.find_people("박없음", ui=ui), [])

    def test_find_dept_all_but_me(self):   # 12-10 선생님 '○○부 선생님들께' 한번에 보내기
        ui = FakeUI(people=[(11, "(김철수)1234", "교육연구부"), (12, "(이영희)2345", "교육연구부"),
                            (13, "(한서진)3456", "교육연구부"), (14, "(박나래)4567", "교무부")])
        self.assertEqual([p["name"] for p in coolsend.find_dept("교육연구부", "한서진", ui=ui)], ["김철수", "이영희"])
        self.assertEqual(coolsend.find_dept("없는부", ui=ui), [])

    def test_send_many_one_memo_checks_every_chip(self):
        class ManyUI(FakeUI):
            def add_recipient(self, compose, person):
                self.chips[compose].append(person["name"] + " 선생님")
                return True
        ui = ManyUI(people=[(11, "(김철수)1234", "교육연구부"), (12, "(이영희)2345", "교육연구부")])
        group = coolsend.find_dept("교육연구부", ui=ui)
        self.assertIn("보냈습니다", coolsend.send_many(group, "협의회", "3시입니다", ui=ui))
        self.assertEqual(len(ui.sent), 1)   # 한 통
        self.assertEqual(list(ui.chips.values()), [["김철수 선생님", "이영희 선생님"]])   # 받는 사람 둘 다 칩으로 확인

    def test_send_checks_and_sends_once(self):
        ui = FakeUI()
        person = coolsend.find_people("이영희", ui=ui)[0]
        self.assertIn("보냈습니다", coolsend.send(person, "RE: 안내", "확인했습니다", ui=ui))
        self.assertEqual(ui.sent, [{"to": "(이영희)2345(2-3, 담임)", "title": "RE: 안내", "body": "확인했습니다"}])

    def test_stops_without_sending(self):
        from desk import coolcompose
        self.addCleanup(setattr, coolcompose, "CHIP_WAIT", coolcompose.CHIP_WAIT)
        coolcompose.CHIP_WAIT = 0.05   # 칩 기다림(앱 1초)을 시험에서만 짧게 — 기다린 뒤 멈추는 길은 그대로 지남
        for fail, left_open in (("chips", True), ("title", True), ("body", True), ("send", True)):
            ui = FakeUI()
            ui.fail.add(fail)
            person = coolsend.find_people("이영희", ui=ui)[0]
            with self.assertRaises(coolsend.SendError) as e:
                coolsend.send(person, "제목", "내용", ui=ui)
            self.assertEqual(e.exception.left_open, left_open, fail)
            self.assertEqual(ui.sent, [], fail)

    def test_refuses_when_locked_or_draft_open_or_tree_changed(self):
        person = {"label": "(이영희)2345(2-3, 담임)", "dept": "2학년", "name": "이영희"}
        with self.assertRaises(coolsend.SendError):
            coolsend.send(person, "t", "b", ui=FakeUI(locked=True))
        ui = FakeUI()
        ui.open.append(99)   # 열려 있던 쪽지 창은 닫고 보냄 (선생님 결정)
        coolsend.send(person, "t", "b", ui=ui)
        self.assertEqual(ui.calls[3:6], ["preflight", ("close", 99), ("open", 12)])   # require·wake·require 다음
        self.assertEqual(len(ui.sent), 1)
        ui = FakeUI()
        ui.open.append(99)
        ui.fail.add("close")   # 닫지 못하면 시작하지 않음
        with self.assertRaises(coolsend.SendError):
            coolsend.send(person, "t", "b", ui=ui)
        self.assertNotIn(("open", 12), ui.calls)
        with self.assertRaises(coolsend.SendError):
            coolsend.send(dict(person, dept="3학년"), "t", "b", ui=FakeUI())
        with self.assertRaises(coolsend.SendError):
            coolsend.send(person, "t", "  ", ui=FakeUI())


class MainWindowTests(unittest.TestCase):
    def test_skips_hidden_manager_with_tree(self):
        """0.6.40 숨은 메시지관리함(조직도 3013 + 쪽지 목록 3195)을 메인 창으로 고르지 않음, 보이는 창을 먼저."""
        kids = {1: {3013: "SysTreeView32", 3195: "SysListView32"},   # 숨은 메시지관리함 (z 순서상 먼저)
                2: {3013: "SysTreeView32"},                          # 숨은 다른 창
                3: {3013: "SysTreeView32"}}                          # 보이는 메인 창
        visible = {3}
        from unittest import mock
        w = coolsend.winui
        with mock.patch.object(w, "top_windows", lambda exe, visible_only=True: [1, 2, 3]), \
                mock.patch.object(w, "item", lambda h, i: (h, i) if i in kids[h] else None), \
                mock.patch.object(w, "class_name", lambda c: kids[c[0]][c[1]]), \
                mock.patch.object(w, "is_visible", lambda h: h in visible):
            self.assertEqual(coolsend.WinUI().main_window(), 3)
            visible.clear()   # 메인 창이 트레이로 숨어 있으면 숨은 메인 창 (관리함은 아님)
            self.assertEqual(coolsend.WinUI().main_window(), 2)
            del kids[2], kids[3]
            with mock.patch.object(w, "top_windows", lambda exe, visible_only=True: [1]):
                with self.assertRaises(coolsend.SendError):
                    coolsend.WinUI().main_window()


class CoolAttachTests(unittest.TestCase):
    ROWS = [["(박민수)", "다른 쪽지", "2026/11/17 09:00:00 (화)", ""],
            ["(이영희)", "협의회 안내 자료입니다", "2026/11/17 13:45:10 (화)", "안내문.pdf"]]

    def setUp(self):
        fast_save_wait(self)
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_match_rows(self):
        self.assertEqual(coolsend.match_rows(self.ROWS, "협의회 안내 자료입니다 첨부 확인", "2026-11-17 13:45:00", "이영희"), [1])
        self.assertEqual(coolsend.match_rows(self.ROWS, "협의회 안내 자료입니다", "2026-11-17 13:50:00"), [])   # 시각이 다름
        self.assertEqual(coolsend.match_rows(self.ROWS, "협의회 안내 자료입니다", "2026-11-17 13:45:00", "김철수"), [])

    def test_match_rows_wider_steps(self):
        """0.6.166 '메시지관리함에서 그 쪽지를 찾지 못했습니다' (학교 PC 2026-12-07): 넓혀 찾되 보낸 사람이 맞고 하나일 때만."""
        rows = [["(박민수)", "다른 쪽지", "2026/12/04 19:53:00 (금)", ""],
                ["(이하늘)", "[시험] 업무 데스크 첨부 보내기 시험", "2026/12/04 19:53:20 (금)", "시험.txt"],
                ["(이하늘)", "안녕하세요 내일 회의는 3시입니다", "2026/12/04 21:00:05 (금)", ""]]
        m = coolsend.match_rows
        # 예약전송처럼 목록 시각(19:53)과 받은 시각(20:02)이 다름 → 제목이 통째로 같고 보낸 사람이 맞으면
        self.assertEqual(m(rows, "[시험] 업무 데스크 첨부 보내기 시험", "2026-12-04 20:02:11", "이하늘(이하늘)"), [1])
        self.assertEqual(m(rows, "[시험] 업무 데스크 첨부 보내기 시험", "2026-12-04 20:02:11", "김가온"), [])
        self.assertEqual(m(rows, "[시험] 업무 데스크 첨부 보내기 시험", "2026-12-04 20:02:11"), [])   # 보낸 사람 모름
        self.assertEqual(m(rows, "[시험] 업무 데스크 첨부 보내기 시험", "2026-12-06 20:02:11", "이하늘"), [])   # 하루 넘게 차이
        self.assertEqual(m(rows, "시험", "2026-12-04 20:02:11", "이하늘"), [])   # 너무 짧은 제목은 시각 없이 맞추지 않음
        # 업무 데스크가 제목을 본문 첫 줄로 바꿔 둔 쪽지: 시각 1분 안 + 보낸 사람
        self.assertEqual(m(rows, "내일 회의는 3시입니다", "2026-12-04 21:00:00", "이하늘"), [2])
        self.assertEqual(m(rows, "내일 회의는 3시입니다", "2026-12-04 21:00:00"), [])
        # 30자에서 잘린 목록 제목
        cut = [["(이하늘)", "2027학년도 교육과정 편성 협의회 개최 안내 및 참석...", "2026/12/04 08:00:00 (금)", ""]]
        self.assertEqual(m(cut, "2027학년도 교육과정 편성 협의회 개최 안내 및 참석 요청", "2026-12-04 09:30:00", "이하늘"), [0])

    def test_find_memo_refills_partial_list(self):
        """0.6.166 학교 PC 진단: 새로 연 관리함 목록이 1줄(가장 최근 쪽지)만인 때가 있음 → [보낸메시지]→[받은메시지] 로
        다시 채우고, 그래도 없으면 이 앱이 연 창을 닫았다 다시 열어 찾음."""
        ui = FakeAttachUI(self.tmp.name, [self.ROWS[0]])
        def refresh(m):
            ui.list = list(self.ROWS)
            return True
        ui.refresh_inbox = refresh
        _, _, found = coolfetch.find_memo(ui, 1, "협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희")
        self.assertEqual(found, [1])
        ui = FakeAttachUI(self.tmp.name, [self.ROWS[0]])   # 다시 채우기 단추가 안 먹으면 닫았다 다시 엶
        ui.refresh_inbox = lambda m: False
        def opened(main):
            ui.opened_manager = 2
            return 2
        def close(m):
            ui.list = list(self.ROWS)
            return True
        ui.manager_window, ui.close_manager = opened, close
        _, _, found = coolfetch.find_memo(ui, 1, "협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희")
        self.assertEqual(found, [1])

    def test_opened_manager_moved_off_screen_and_back(self):
        """0.6.166 선생님 "백그라운드가 아니라 실제로 창을 또 호출": 이 앱이 연 관리함은 화면 밖으로, 닫기 전·보여 줄 때 제자리로."""
        from unittest import mock
        from desk import coolfetch, winui
        moves = []
        with mock.patch.object(winui, "rect", lambda h: (100, 50, 900, 650)), \
                mock.patch.object(winui, "off_screen_spot", lambda h: (-9000, -9000)), \
                mock.patch.object(winui, "move_to", lambda h, x, y: moves.append((h, x, y)) or True), \
                mock.patch.object(winui, "move_behind", lambda h, x, y: moves.append((h, x, y, "뒤")) or True), \
                mock.patch.object(winui, "close_window", lambda h: True):
            ui = coolfetch.WinAttachUI.__new__(coolfetch.WinAttachUI)
            ui._wait_gone = lambda h, s: True
            ui.hide_manager(7)
            self.assertEqual(moves, [(7, -9000, -9000)])
            ui.close_manager(7)
            self.assertEqual(moves[-1], (7, 100, 50, "뒤"))   # 쿨메신저가 화면 밖 자리를 기억하지 않게 제자리(다른 창 뒤)로 옮긴 뒤 닫음
            ui.restore_manager(7)                        # 이미 제자리면 더 옮기지 않음
            self.assertEqual(len(moves), 2)

    def test_older_stop_reads_only_recent_rows(self):
        """0.6.173 보내기 빠르게: 관리함은 최근 쪽지가 위 → 찾는 쪽지보다 하루 넘게 오래된 줄에서 읽기를 멈춤."""
        from desk import coolfetch
        def run(times):
            stop = coolfetch.older_stop("2026-12-04 20:02:11")
            return [stop(["a", "t", t, ""]) for t in times]
        self.assertEqual(run(["2026/12/07 11:00:00", "2026/12/05 11:00:00", "2026/12/03 19:00:00"]), [False, False, True])
        self.assertEqual(run(["2026/12/01 11:00:00", "2026/12/05 11:00:00", "2026/12/02 19:00:00"]), [False] * 3)   # 다른 순서면 끝까지
        self.assertEqual(run(["2026/12/01 11:00:00"]), [False])   # 첫 줄에서는 멈추지 않음
        self.assertIsNone(coolfetch.older_stop("모름"))

    def test_fetch_saves_and_returns_new_files(self):
        ui = FakeAttachUI(self.tmp.name, self.ROWS)
        (Path(self.tmp.name) / "예전.hwp").write_bytes(b"old")
        files = coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui)
        self.assertEqual([p.name for p in files], ["안내문.pdf"])
        self.assertEqual(ui.picked, [1])
        self.assertEqual(ui.picked, [1])

    def test_empty_manager_closed_and_reopened(self):
        """0.6.40 빈 목록 메시지관리함(억지로 띄운 숨은 창)이면 닫고 쿨메신저가 새로 연 창에서 받음."""
        ui = FakeAttachUI(self.tmp.name, [])
        full = self.ROWS
        closed = []

        def close_manager(m):
            closed.append(m)
            ui.list = full
            return True
        ui.close_manager = close_manager
        files = coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui)
        self.assertEqual(closed, [2])
        self.assertEqual([p.name for p in files], ["안내문.pdf"])

    def test_stop_reason_logged(self):
        ui = FakeAttachUI(self.tmp.name, [])
        ui.close_manager = lambda m: True   # 다시 열어도 비어 있음
        ui.state = lambda: "관리함 보임 1·숨음 0, 목록 0줄"
        logs = []
        with self.assertRaises(coolsend.SendError) as e:
            coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui,
                                       log=lambda m, level="info": logs.append((m, level)))
        self.assertIn("비어 있습니다", str(e.exception))
        self.assertEqual(len(logs), 1)
        self.assertIn("쿨메신저 첨부 받기 멈춤", logs[0][0])
        self.assertIn("목록 0줄", logs[0][0])
        self.assertEqual(logs[0][1], "warn")

    def test_same_name_saved_with_today(self):
        """같은 이름이 이미 있으면 예전 파일은 그대로, 새 파일은 '이름_오늘날짜' (선생님 요청 2026-11-23)."""
        folder = Path(self.tmp.name)
        day = datetime(2026, 11, 23)
        (folder / "안내문.pdf").write_bytes(b"old")

        def save_all(m):   # 쿨메신저는 원래 이름으로 저장. 그 이름에 예전 파일이 있으면 안 됨 (덮어쓰기·질문 창)
            target = folder / "안내문.pdf"
            if target.exists():
                raise AssertionError("예전 파일이 비켜 있지 않음")
            target.write_bytes(b"%PDF new")
            return True
        ui = FakeAttachUI(self.tmp.name, self.ROWS)
        ui.save_all = save_all
        renamed = {}
        files = coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui,
                                           names=["안내문.pdf"], today=day, renamed=renamed)
        self.assertEqual([p.name for p in files], ["안내문_2026-11-23.pdf"])
        self.assertEqual(files[0].read_bytes(), b"%PDF new")
        self.assertEqual((folder / "안내문.pdf").read_bytes(), b"old")   # 예전 파일은 그대로
        self.assertEqual({a.name: b.name for a, b in renamed.items()}, {"안내문.pdf": "안내문_2026-11-23.pdf"})
        # 한 번 더 받으면 번호를 덧붙임
        files = coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui,
                                           names=["안내문.pdf"], today=day)
        self.assertEqual([p.name for p in files], ["안내문_2026-11-23_2.pdf"])
        self.assertEqual(sorted(p.name for p in folder.iterdir()),
                         ["안내문.pdf", "안내문_2026-11-23.pdf", "안내문_2026-11-23_2.pdf"])   # 비켜 둔 임시 파일은 남지 않음

    def test_same_name_restored_when_save_fails(self):
        folder = Path(self.tmp.name)
        (folder / "안내문.pdf").write_bytes(b"old")
        ui = FakeAttachUI(self.tmp.name, self.ROWS)
        ui.save_all = lambda m: False
        with self.assertRaises(coolsend.SendError):
            coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui, names=["안내문.pdf"])
        self.assertEqual([p.name for p in folder.iterdir()], ["안내문.pdf"])
        self.assertEqual((folder / "안내문.pdf").read_bytes(), b"old")

    # ---- 임시 이름으로 남은 예전 파일 (코드 분석 리포트: 되돌리기 실패를 삼키고 다시 청소하지 않아 파일이 숨음)
    def hidden(self, folder):
        return sorted(p.name for p in folder.iterdir() if p.name.startswith(coolfetch.KEEP_PREFIX))

    def test_old_file_left_under_temp_name_is_reported_and_comes_back_next_time(self):
        folder = Path(self.tmp.name)
        (folder / "안내문.pdf").write_bytes(b"old")
        ui, logs = FakeAttachUI(self.tmp.name, self.ROWS), []
        args = ("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희")
        with mock.patch.object(coolfetch, "_put_back", lambda *a, **k: None):   # 되돌리기가 통째로 실패한 것처럼
            coolsend.fetch_attachments(*args, ui=ui, names=["안내문.pdf"], log=lambda m, level="info": logs.append((level, m)))
        self.assertEqual(self.hidden(folder), [coolfetch.KEEP_PREFIX + "안내문.pdf"])
        self.assertEqual(len([m for level, m in logs if level == "warn" and "되돌리지 못했습니다" in m and "1개" in m]), 1)
        logs.clear()
        coolsend.fetch_attachments(*args, ui=ui, names=["안내문.pdf"], today=datetime(2026, 11, 23),
                                   log=lambda m, level="info": logs.append((level, m)))
        self.assertEqual(self.hidden(folder), [])              # 숨은 파일이 남지 않음
        self.assertTrue(any("다시 보이게" in m for _level, m in logs))
        kept = [p for p in folder.iterdir() if p.read_bytes() == b"old"]
        self.assertEqual(len(kept), 1)                         # 예전 파일은 지워지지도 덮어써지지도 않음
        self.assertRegex(kept[0].name, r"^안내문_\d{4}-\d{2}-\d{2}\.pdf$")   # 그 사이 새 파일이 원래 이름을 써서 날짜를 붙임
        self.assertEqual(len(list(folder.iterdir())), 3)       # 예전 것 + 두 번 받은 것

    def test_rescue_puts_back_original_name_and_waits_while_downloading(self):
        folder = Path(self.tmp.name)
        tmp = folder / (coolfetch.KEEP_PREFIX + "명단.xlsx")
        tmp.write_bytes(b"old")
        (folder / "~$열린 문서.hwp").write_bytes(b"x")          # 한글이 만든 잠금 파일은 건드리지 않음
        self.assertTrue(coolfetch._lock.acquire(blocking=False))   # 받는 중
        try:
            self.assertEqual(coolfetch.rescue_idle(folder), 0)
            self.assertTrue(tmp.exists())
        finally:
            coolfetch._lock.release()
        self.assertEqual(coolfetch.rescue_idle(folder), 1)
        self.assertEqual(sorted(p.name for p in folder.iterdir()), ["~$열린 문서.hwp", "명단.xlsx"])
        self.assertEqual((folder / "명단.xlsx").read_bytes(), b"old")
        self.assertEqual(coolfetch.rescue_idle(folder / "없는 폴더"), 0)

    def test_app_start_brings_hidden_file_back_even_when_tidy_is_off(self):
        from desk import attachfile
        env = Env()
        self.addCleanup(env.close)
        folder = Path(self.tmp.name)
        (folder / (coolfetch.KEEP_PREFIX + "명단.xlsx")).write_bytes(b"old")
        env.config.values["tidy_use"] = False
        filer = attachfile.Filer(env.db, env.config, mock.Mock(), download_dir=lambda: folder)
        filer.stop_event.set()                                 # 도는 일은 켤 때 한 번 살피고 바로 끝
        filer.loop()
        self.assertEqual([p.name for p in folder.iterdir()], ["명단.xlsx"])
        self.assertTrue(env.db.query("SELECT 1 FROM logs WHERE message LIKE '%다시 보이게%'"))

    def test_first_attachment_name_from_list_row(self):
        """수신함 글에 첨부 이름이 없어도 메시지관리함 목록의 첫 첨부 이름으로 같은 이름을 찾음."""
        folder = Path(self.tmp.name)
        (folder / "안내문.pdf").write_bytes(b"old")
        ui = FakeAttachUI(self.tmp.name, self.ROWS)
        files = coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui,
                                           today=datetime(2026, 11, 23))
        self.assertEqual([p.name for p in files], ["안내문_2026-11-23.pdf"])
        self.assertEqual((folder / "안내문.pdf").read_bytes(), b"old")

    def test_manager_closed_only_when_app_opened_it(self):
        """0.6.109 받은 뒤 메시지관리함은 이 앱이 연 것만 닫음. 선생님이 열어 둔 창은 그대로."""
        closed = []
        ui = FakeAttachUI(self.tmp.name, self.ROWS)
        ui.close_manager = lambda m: closed.append(m) or True
        coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui)
        self.assertEqual(closed, [])                 # 선생님이 열어 둔 창 (opened_manager 없음)

        ui = FakeAttachUI(self.tmp.name, self.ROWS)
        ui.close_manager = lambda m: closed.append(m) or True

        def opened(main):                            # 앱이 [메시지관리함] 단추로 연 창
            ui.opened_manager = 2
            return 2
        ui.manager_window = opened
        logs = []
        coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui,
                                   log=lambda m, level="info": logs.append(m))
        self.assertEqual(closed, [2])
        self.assertIn("연 메시지관리함은 닫음", logs[-1])

        closed.clear()                               # 쪽지를 누르기 전에 멈춰도 앱이 연 창은 닫음
        with self.assertRaises(coolsend.SendError):
            coolsend.fetch_attachments("없는 쪽지", "2026-11-17 09:00:00", ui=ui)
        self.assertEqual(closed, [2, 2])   # 0.6.166: 못 찾으면 한 번 닫았다 다시 열어 보고, 그래도 없으면 닫음
        closed.clear()                               # 쪽지를 누른 뒤 멈추면 열어 둠 (PC 에서 확인하도록)
        ui.save_all = lambda m: False
        with self.assertRaises(coolsend.SendError):
            coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui)
        self.assertEqual(closed, [])

    def test_real_manager_window_remembers_only_what_it_opened(self):
        """WinAttachUI.manager_window: 보이는 창이 있으면 그것(연 것 아님), 없으면 단추로 열고 기억."""
        from unittest import mock
        w = coolsend.winui
        shown = [7]
        ui = coolsend.WinAttachUI()
        with mock.patch.object(ui, "managers", lambda visible_only=True: list(shown)), \
                mock.patch.object(w, "item", lambda h, i: (h, i)), \
                mock.patch.object(w, "post_button", lambda h, c: shown.append(9) or True), \
                mock.patch.object(coolsend.time, "sleep", lambda s: None), \
                mock.patch.object(coolsend.WinUI, "ids", {"manager_open": 3016}):
            self.assertEqual(ui.manager_window(1), 7)
            self.assertIsNone(ui.opened_manager)
            shown.clear()
            self.assertEqual(ui.manager_window(1), 9)
            self.assertEqual(ui.opened_manager, 9)

    def test_auto_fetch_waits_until_hands_are_idle(self):
        """0.6.109 자동 받기(auto)는 선생님이 마우스·키보드를 쓰는 중이면 아무것도 하지 않음. 텔레그램 요청은 바로."""
        ui = FakeAttachUI(self.tmp.name, self.ROWS)
        ui.busy_hands = True
        logs = []
        with self.assertRaises(coolsend.Active):
            coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui, auto=True,
                                       log=lambda m, level="info": logs.append(m))
        self.assertEqual((ui.calls, ui.picked, logs), ([], [], []))   # 깨우기·고르기 없음, 경고 기록 없음
        files = coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui)
        self.assertEqual([p.name for p in files], ["안내문.pdf"])    # 선생님이 시킨 것은 바로
        ui.busy_hands = False
        (Path(self.tmp.name) / "안내문.pdf").unlink()
        files = coolsend.fetch_attachments("협의회 안내 자료입니다", "2026-11-17 13:45:00", "이영희", ui=ui, auto=True)
        self.assertEqual([p.name for p in files], ["안내문.pdf"])

    def test_dated_name(self):
        folder = Path(self.tmp.name)
        day = datetime(2026, 11, 23)
        self.assertEqual(coolsend.dated_name(folder, "계획.hwp", day).name, "계획_2026-11-23.hwp")
        (folder / "계획_2026-11-23.hwp").write_bytes(b"x")
        self.assertEqual(coolsend.dated_name(folder, "계획.hwp", day).name, "계획_2026-11-23_2.hwp")

    def test_no_attachment_or_not_found(self):
        ui = FakeAttachUI(self.tmp.name, self.ROWS)
        with self.assertRaises(coolsend.SendError) as e:
            coolsend.fetch_attachments("다른 쪽지", "2026-11-17 09:00:00", ui=ui)
        self.assertIn("첨부 파일이 없습니다", str(e.exception))
        with self.assertRaises(coolsend.SendError):
            coolsend.fetch_attachments("없는 쪽지", "2026-11-17 09:00:00", ui=ui)
        self.assertEqual(ui.picked, [])


class TelegramBase(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.ui = self.bot.cool_ui = FakeUI()
        self.env.db.set_meta("telegram_chat_id", CHAT)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def buttons(self):
        return [b for row in self.fake.sent[-1]["reply_markup"]["inline_keyboard"] for b in row]


class TelegramCoolSendTests(TelegramBase):

    def test_new_memo_needs_button(self):
        self.bot.handle_update(msg("쪽지 이영희 내일 회의 3시로 바뀌었어요\n둘째 줄"))
        card = self.fake.sent[-1]["text"]
        self.assertIn("받는 사람: 이영희 (2학년)", card)
        self.assertIn("둘째 줄", card)
        self.assertEqual(self.ui.sent, [])          # 확인 전에는 보내지 않음
        send = self.buttons()[0]["callback_data"]
        self.bot.handle_update(press(send))
        self.assertEqual(self.ui.sent[0]["body"], "내일 회의 3시로 바뀌었어요\n둘째 줄")
        self.assertEqual(self.ui.sent[0]["title"], "내일 회의 3시로 바뀌었어요")
        self.assertIn("보냈습니다", self.fake.sent[-1]["text"])
        self.bot.handle_update(press(send))          # 두 번 눌러도 한 번만
        self.assertEqual(len(self.ui.sent), 1)

    def test_same_name_asks_department_and_cancel(self):
        self.bot.handle_update(msg("/쪽지 김철수 자료 보냈습니다"))
        labels = [b["text"] for b in self.buttons()]
        self.assertEqual(labels, ["📨 과학과", "📨 행정실", "✖ 취소"])
        self.bot.handle_update(press(self.buttons()[-1]["callback_data"]))
        self.assertEqual(self.ui.sent, [])
        self.bot.handle_update(msg("쪽지 김철수 자료 보냈습니다"))
        self.bot.handle_update(press(self.buttons()[1]["callback_data"]))
        self.assertEqual(self.ui.sent[0]["to"], "(김철수)5555")

    def test_reply_to_numbered_cool_item(self):
        item = add_text_item(self.env.db, "cool", "회의 자료 확인 부탁드립니다\n\n(보낸 사람: 이영희)", title="협의회 안내")["id"]
        self.env.db.set_meta("telegram_refs", [item])
        self.bot.handle_update(msg("답장 1 확인했습니다"))
        self.assertIn("제목: RE: 협의회 안내", self.fake.sent[-1]["text"])
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertEqual(self.ui.sent[0]["title"], "RE: 협의회 안내")
        self.bot.handle_update(msg("답장 2 확인"))
        self.assertIn("2번 자료가 없습니다", self.fake.sent[-1]["text"])

    def test_other_text_drops_pending_and_setting_off(self):
        self.bot.handle_update(msg("쪽지 이영희 안녕하세요"))
        send = self.buttons()[0]["callback_data"]
        self.bot.handle_update(msg("오늘"))
        self.bot.handle_update(press(send))
        self.assertEqual(self.ui.sent, [])
        self.env.config.values["telegram_cool_send"] = False
        self.bot.handle_update(msg("쪽지 이영희 안녕하세요"))
        self.assertIn("꺼져 있습니다", self.fake.sent[-1]["text"])

    def test_attach_command_sends_files(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        fast_save_wait(self)
        self.bot.cool_attach_ui = FakeAttachUI(tmp.name, CoolAttachTests.ROWS)
        item = add_text_item(self.env.db, "cool", "자료 첨부합니다\n\n(보낸 사람: 이영희)", title="협의회 안내 자료입니다",
                             received_at="2026-11-17 13:45:00")["id"]
        self.env.db.set_meta("telegram_refs", [item])
        self.bot.handle_update(msg("첨부 1"))
        self.assertIn("첨부 1개를 보냈습니다", self.fake.sent[-1]["text"])
        self.assertEqual(self.bot.cool_attach_ui.picked, [1])
        self.bot.handle_update(msg("파일 1"))   # '파일 n' 은 그대로, 첨부 안내만
        self.assertIn("'첨부 1'", self.fake.sent[-1]["text"])

    def test_attach_same_name_tells_new_name(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        fast_save_wait(self)
        (Path(tmp.name) / "안내문.pdf").write_bytes(b"old")
        self.bot.cool_attach_ui = FakeAttachUI(tmp.name, CoolAttachTests.ROWS)
        item = add_text_item(self.env.db, "cool", "자료 첨부합니다\n(첨부 파일: 안내문.pdf)\n\n(보낸 사람: 이영희)",
                             title="협의회 안내 자료입니다", received_at="2026-11-17 13:45:00")["id"]
        self.env.db.set_meta("telegram_refs", [item])
        self.bot.handle_update(msg("첨부 1"))
        text = self.fake.sent[-1]["text"]
        self.assertIn("첨부 1개를 보냈습니다", text)
        self.assertRegex(text, r"안내문\.pdf → 안내문_\d{4}-\d{2}-\d{2}\.pdf")
        self.assertEqual((Path(tmp.name) / "안내문.pdf").read_bytes(), b"old")

    def test_attach_is_sorted_into_work_folder_and_where_is_told(self):
        """0.6.36 받은 첨부를 업무 폴더/학년도/분류 로 옮기고, 텔레그램에 옮긴 곳을 알림."""
        from desk import attachfile, fileorg
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        fast_save_wait(self)
        work = Path(tmp.name) / "업무"
        work.mkdir()
        down = Path(tmp.name) / "down"
        down.mkdir()
        self.env.config.values.update(folderdoc_folder=str(work), tidy_use=True)   # F4 자료 정리 켬
        org = fileorg.Organizer(self.env.db, self.env.config, Path(tmp.name) / "fo")
        self.bot.attach_filer = attachfile.Filer(self.env.db, self.env.config, org)
        self.bot.cool_attach_ui = FakeAttachUI(str(down), CoolAttachTests.ROWS)
        item = add_text_item(self.env.db, "cool", "자료 첨부합니다\n\n(보낸 사람: 이영희)", title="협의회 안내 자료입니다",
                             received_at="2026-11-17 13:45:00")["id"]
        self.env.db.set_meta("telegram_refs", [item])
        self.bot.handle_update(msg("첨부 1"))
        text = self.fake.sent[-1]["text"]
        self.assertIn("첨부 1개를 보냈습니다", text)
        self.assertIn("업무 폴더에 분류해 두었습니다", text)
        self.assertIn("학년도/", text)
        self.assertEqual(len(attachfile.for_item(self.env.db, item)), 1)
        self.assertEqual([p for p in down.iterdir() if p.is_file()], [])

    def test_not_found_and_failure_message(self):
        self.bot.handle_update(msg("쪽지 박없음 안녕하세요"))
        self.assertIn("찾지 못했습니다", self.fake.sent[-1]["text"])
        self.ui.fail.add("send")
        self.bot.handle_update(msg("쪽지 이영희 안녕하세요"))
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertIn("보내지 못했습니다", self.fake.sent[-1]["text"])
        self.assertIn("열어 두었습니다", self.fake.sent[-1]["text"])


class CoolQueueTests(TelegramBase):
    """화면 잠금 중 [보내기]: 대기해 두었다가 잠금이 풀리면 보냄 (0.6.28)."""

    def queue_one(self, text="쪽지 이영희 내일 회의 3시"):
        self.ui.locked = True
        self.bot.handle_update(msg(text))
        self.assertIn("🔒 지금 PC 화면이 잠겨 있습니다", self.fake.sent[-1]["text"])   # 잠금 중에도 받는 사람은 찾음
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertIn("대기해 두었습니다", self.fake.sent[-1]["text"])
        return self.buttons()[0]["callback_data"]

    def real_like_locked(self, body_goes_in):
        """실제 WinUI 처럼 require 가 잠금으로 멈추지 않는 가짜(0.6.110~). 잠긴 동안 본문이 들어가는지는 body_goes_in."""
        self.ui.require = lambda allow_locked=False: None
        self.ui.ready = lambda: True   # 자동 일의 ready() 는 잠금 중에도 참
        orig = self.ui.paste_body
        closed = []

        def paste(compose, body):
            if self.ui.locked and not body_goes_in:
                raise coolsend.BodyEmpty("본문 칸에 글이 들어가지 않아 보내지 않았습니다.", left_open=True)
            return orig(compose, body)
        self.ui.paste_body = paste
        orig_close = self.ui.close_compose
        self.ui.close_compose = lambda c: closed.append(c) or orig_close(c)
        return closed

    def test_locked_and_body_stays_empty_closes_window_then_waits(self):
        """0.6.135: 잠겨 있어도 해 봄 → 본문이 하나도 안 들어가면 글이 없는 그 창을 닫고 대기,
        대기 쪽지는 잠금이 풀릴 때까지 다시 해 보지 않음."""
        closed = self.real_like_locked(body_goes_in=False)
        self.queue_one()
        self.assertEqual(len(closed), 1)              # 글이 없는 이 앱의 창은 닫음
        self.assertEqual(self.ui.sent, [])
        self.assertIn("본문을 넣지 못했습니다", self.fake.sent[-1]["text"])
        self.assertEqual(self.bot.flush_cool_queue(), 1)   # 아직 잠김: 창을 또 열지 않음
        self.assertEqual(len(closed), 1)
        self.ui.locked = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual(self.ui.sent[0]["body"], "내일 회의 3시")

    def test_locked_but_body_goes_in_sends_now(self):
        """잠긴 채로도 본문이 들어가면 바로 보냄 (잠금은 풀지 않음)."""
        closed = self.real_like_locked(body_goes_in=True)
        self.ui.locked = True
        self.bot.handle_update(msg("쪽지 이영희 내일 회의 3시"))
        self.assertIn("잠긴 채로 보내 보고", self.fake.sent[-1]["text"])
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertEqual(self.ui.sent[0]["body"], "내일 회의 3시")
        self.assertEqual(closed, [])
        self.assertEqual(self.bot.cool_queue, [])

    def test_locked_send_waits_then_sends_when_unlocked_and_idle(self):
        self.queue_one()
        self.assertEqual(self.ui.sent, [])
        self.assertEqual(self.bot.flush_cool_queue(), 1)   # 아직 잠김: 그대로
        self.ui.locked = False
        self.ui.busy_hands = True                          # 잠금을 풀고 바로 쓰는 중: 창을 뺏지 않음
        self.assertEqual(self.bot.flush_cool_queue(), 1)
        self.assertEqual(self.ui.sent, [])
        self.ui.busy_hands = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual(self.ui.sent[0]["body"], "내일 회의 3시")
        self.assertIn("대기해 둔 쪽지를 이영희 님께 보냈습니다", self.fake.sent[-1]["text"])
        self.assertEqual(self.bot.flush_cool_queue(), 0)   # 한 번만
        self.assertEqual(len(self.ui.sent), 1)

    def test_relocked_between_check_and_send_keeps_waiting(self):
        self.queue_one()
        self.ui.locked = False
        orig = self.ui.ready
        self.ui.ready = lambda: (orig(), setattr(self.ui, "locked", True))[0]   # 보내려는 순간 다시 잠김
        self.assertEqual(self.bot.flush_cool_queue(), 1)
        self.assertEqual(self.ui.sent, [])
        self.ui.ready = orig
        self.ui.locked = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual(len(self.ui.sent), 1)

    def test_cancel_and_failure_and_limit(self):
        cancel = self.queue_one()
        self.bot.handle_update(press(cancel))
        self.assertIn("취소했습니다", self.fake.edited[-1]["text"])
        self.ui.locked = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual(self.ui.sent, [])
        self.queue_one()
        self.ui.fail.add("send")
        self.ui.locked = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)   # 실패하면 알리고 대기에서 뺌 (다시 누르지 않음)
        self.assertIn("보내지 못했습니다", self.fake.sent[-1]["text"])
        self.ui.fail.clear()
        for _ in range(5):
            self.queue_one()
        self.ui.locked = True
        self.bot.handle_update(msg("쪽지 이영희 여섯째"))
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertIn("더 받지 않았습니다", self.fake.sent[-1]["text"])
        self.assertEqual(len(self.bot.cool_queue), 5)

    def test_background_loop_sends_and_ends(self):
        import time
        from desk.tg import cool   # 0.6.41: 쪽지 대기 처리는 desk/tg/cool.py 로 옮김
        old = cool.COOL_QUEUE_EVERY
        cool.COOL_QUEUE_EVERY = 0.05
        self.addCleanup(setattr, cool, "COOL_QUEUE_EVERY", old)
        self.queue_one()
        self.bot.sync = False
        self.bot.start_cool_queue()
        self.ui.locked = False
        end = time.monotonic() + 5
        while (self.ui.sent == [] or self.bot.cool_queue_thread) and time.monotonic() < end:
            time.sleep(0.05)
        self.assertEqual(len(self.ui.sent), 1)
        self.assertIsNone(self.bot.cool_queue_thread)   # 대기가 비면 스레드도 끝

    def test_window_not_brought_front_retries_every_minute(self):
        from desk import telegram
        self.ui.fail.add("front")
        self.bot.handle_update(msg("쪽지 이영희 내일 회의 3시"))
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        self.assertIn("앞으로 가져오지 못해", self.fake.sent[-1]["text"])
        self.assertIn("wake", self.ui.calls)                      # 누르기 전에 화면을 깨움
        self.assertEqual(self.bot.flush_cool_queue(), 1)          # 1분이 안 지났으면 다시 하지 않음
        self.assertEqual(self.ui.calls.count(("open", 12)), 1)
        self.bot.cool_queue[0]["retry_at"] = 0
        self.assertEqual(self.bot.flush_cool_queue(), 1)          # 또 실패: 대기 그대로
        self.assertEqual(self.ui.calls.count(("open", 12)), 2)
        self.ui.fail.discard("front")
        self.bot.cool_queue[0]["retry_at"] = 0
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual(self.ui.sent[0]["body"], "내일 회의 3시")
        self.assertIn("보냈습니다", self.fake.sent[-1]["text"])
        self.ui.fail.add("front")                                 # 정한 횟수를 넘으면 그만두고 알림
        self.bot.handle_update(msg("쪽지 이영희 두 번째"))
        self.bot.handle_update(press(self.buttons()[0]["callback_data"]))
        for _ in range(telegram.COOL_AWAY_TRIES):
            if not self.bot.cool_queue:
                break
            self.bot.cool_queue[0]["retry_at"] = 0
            self.bot.flush_cool_queue()
        self.assertEqual(self.bot.cool_queue, [])
        self.assertIn("그만두었습니다", self.fake.sent[-1]["text"])
        self.assertEqual(len(self.ui.sent), 1)

    def test_old_day_is_dropped(self):
        self.queue_one()
        self.bot.cool_queue[0]["day"] = "2000-01-01"
        self.ui.locked = False
        self.assertEqual(self.bot.flush_cool_queue(), 0)
        self.assertEqual(self.ui.sent, [])
        self.assertIn("버렸습니다", self.fake.sent[-1]["text"])


class KeepAwakeTests(unittest.TestCase):
    def test_follows_setting(self):
        from desk import power
        calls = []
        orig = power.nudge
        power.nudge = lambda: calls.append(1) or True
        try:
            cfg = {"keep_awake": True}
            k = power.KeepAwake(cfg)
            self.assertTrue(k.tick())
            cfg["keep_awake"] = False
            self.assertFalse(k.tick())
            self.assertEqual(len(calls), 1)
        finally:
            power.nudge = orig


if __name__ == "__main__":
    unittest.main()
