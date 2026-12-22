"""쿨메신저 쓰기 창 채우기 (0.6.115, 메신저 개편 0단계): 창 조작은 가짜로 바꿔 순서·안전 확인만 시험.
실제 쿨메신저에서 [파일첨부]·이름 넣기·[회신]이 되는지는 학교 PC 점검(tools/cool_probe.py)으로만 알 수 있음."""

import json
import os
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from unittest import mock

from desk import coolcompose, coolsend, coolwin, winui
from tests.test_coolsend import FakeAttachUI

ROOT = Path(__file__).resolve().parent.parent
TREE = [(11, "(김가온)1234", "과학과"), (12, "(이하늘)2345(2-3, 담임)", "2학년"), (13, "(김가온)5555", "행정실")]
ROWS = [["(박서준)", "다른 쪽지", "2026/11/17 09:00:00 (화)", ""],
        ["(이하늘)", "협의회 안내 자료입니다", "2026/11/17 13:45:10 (화)", "안내문.hwp"]]
GAON = {"label": "(김가온)1234", "dept": "과학과", "name": "김가온"}
HANUL = {"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년", "name": "이하늘"}
MEMO = {"title": "협의회 안내 자료입니다", "received_at": "2026-11-17 13:45:00", "sender": "(이하늘)"}


class FakeComposeUI(FakeAttachUI):
    """FakeUI(쓰기 창) + 메시지관리함 + 받는 사람 더하기·첨부·[회신]."""

    def __init__(self, folder=".", rows=ROWS):
        super().__init__(folder, rows)
        self.tree = list(TREE)
        self.files, self.titles = {}, {}
        self.attach_method, self.opened_manager, self.mgrs, self.top = "", None, [], {900}

    def set_title(self, compose, title):
        self.titles[compose] = title
        return super().set_title(compose, title)

    def add_recipient(self, compose, person):
        self.calls.append(("add", person["label"]))
        if "add" in self.fail:
            return False
        self.chips[compose].append(person["name"] + "(부서)")
        return True

    def attach_file(self, compose, path):
        self.calls.append("attach")
        if "attach" in self.fail:
            raise coolsend.SendError("파일 고르는 창이 열리지 않았습니다.", left_open=True)
        self.attach_method = "열기 단추"
        if "lost" not in self.fail:
            self.files.setdefault(compose, []).append(Path(path).name)
        return True

    def attached_names(self, compose):
        return None if "unreadable" in self.fail else list(self.files.get(compose, []))

    def manager_window(self, main):
        if 2 not in self.mgrs:
            self.mgrs.append(2)
            self.opened_manager = 2
        else:
            self.opened_manager = None
        return 2

    def managers(self, visible_only=True):
        return list(self.mgrs)

    def close_manager(self, manager):
        self.calls.append(("close_manager", manager))
        self.mgrs.remove(manager)
        return True

    def find_row(self, main, title, received_at, sender):
        manager = self.manager_window(main)
        found = coolsend.match_rows(self.rows(manager), title, received_at, sender)
        if len(found) != 1:
            raise coolsend.SendError("메시지관리함에서 그 쪽지를 찾지 못했습니다.")
        return manager, found[0]

    def open_reply(self, main, reply_to):
        manager, i = self.find_row(main, reply_to["title"], reply_to["received_at"], reply_to["sender"])
        self.calls.append(("reply", i))
        if "reply" in self.fail:
            raise coolsend.SendError("[회신] 쪽지 창이 열리지 않았습니다.")
        h = 100 + len(self.calls)
        self.open.append(h)
        self.chips[h] = [coolsend.clean_name(reply_to["sender"]) + "(2학년)"]
        self.titles[h] = ""   # 학교 PC: 쿨메신저 [회신] 창은 제목이 빈 칸
        self.draft = {"to": "reply", "title": self.titles[h]}
        return h, manager

    def show_memo(self, main, title, received_at, sender):
        self.find_row(main, title, received_at, sender)
        return True

    def extra_button(self, window, name, left_open=False):
        return 1

    # 점검 도구(ProbeUI)용
    def tree_depths(self, main):
        return Counter({0: 1, 1: 2, 2: len(self.tree)})

    def title_text(self, compose):
        return self.titles.get(compose, "")

    def controls(self, window):
        return [(3249, "Button")] + ([(1533, "SysListView32")] if self.files.get(window) else [])

    def tops(self):
        return set(self.top) | set(self.open)

    def kinds(self, handles):
        return ["#32770" for _ in handles]

    def tree_double_click(self, main, handle):
        self.calls.append(("tree_click", handle))
        return True

    def open_row(self, manager, i):
        self.top.add(555)
        return True

    def close_other(self, h):
        self.top.discard(h)
        return True

    def body_widgets(self, compose):
        return 1

    def web_outline(self, compose):
        return {"body": {"root_role": 10, "root_children": 0, "nodes": []}, "parent": None, "foreground": False}

    def close_with_report(self, h):
        return {"closed": self.close_compose(h)}

    def finish_own_window(self, h):
        return self.close_with_report(h)

    def window_shapes(self):
        return [{"class": "#32770", "compose": True} for _ in self.open]


class ComposeDetectTests(unittest.TestCase):
    """2026-12-04 학교 PC 점검에서 쿨메신저가 꺼짐: 쓰기 창이 아닌 창에 [닫기] 신호를 보내지 않게.
    가짜 창 표: 창 → {번호: (종류, 보임)}."""

    WINDOWS = {
        1: {3013: ("SysTreeView32", True), 3249: ("Button", False), 1440: ("Button", True)},          # 메인 창
        2: {3195: ("SysListView32", True), 3249: ("Button", True), 1440: ("Button", True),
            4362: ("Edit", True)},                                                                  # 관리함
        3: {3249: ("Button", False), 1440: ("Button", True), 4362: ("Edit", True)},                 # 보내기 숨은 창
        4: {3249: ("Button", True), 1440: ("Button", True), 4362: ("Edit", True)},                  # 진짜 쓰기 창
    }

    def setUp(self):
        self.pressed = []
        self.texts = {}
        self.disabled, self.owners = set(), {}
        kids = {}
        for w, ctrls in self.WINDOWS.items():
            for cid, (kind, vis) in ctrls.items():
                kids[(w, cid)] = (w * 10000 + cid, kind, vis)
        self.kids = kids
        by_handle = {h: (kind, vis) for h, kind, vis in kids.values()}
        patches = [
            mock.patch.object(winui, "top_windows", lambda exe, visible_only=True: list(self.WINDOWS)),
            mock.patch.object(winui, "item", lambda w, cid: kids.get((w, cid), (None,))[0]),
            mock.patch.object(winui, "class_name", lambda h: by_handle.get(h, ("#32770",))[0]),
            mock.patch.object(winui, "is_visible", lambda h: by_handle.get(h, (None, True))[1]),
            mock.patch.object(winui, "is_window", lambda h: True),
            mock.patch.object(winui, "post_button", lambda w, b: self.pressed.append((w, b)) or True),
            mock.patch.object(winui, "text", lambda h: self.texts.get(h, "")),
            mock.patch.object(winui, "children", lambda w: [h for (ww, _), (h, _, _) in kids.items() if ww == w]),
            mock.patch.object(winui, "user32", mock.Mock(IsWindowEnabled=lambda h: h not in self.disabled), create=True),
            mock.patch.object(winui, "owner", lambda h: self.owners.get(h)),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.ui = coolwin.WinUI()

    def test_only_real_compose_window(self):
        self.assertEqual(self.ui.compose_windows(), [4])
        self.assertEqual([w for w in self.WINDOWS if self.ui.is_compose(w)], [4])

    def test_never_presses_close_on_other_windows(self):
        for w in (1, 2, 3):
            self.assertFalse(self.ui.close_compose(w))
        self.assertEqual(self.pressed, [])

    def test_presses_close_on_real_compose(self):
        with mock.patch.object(winui, "is_window", lambda h: not self.pressed):
            self.assertTrue(self.ui.close_compose(4))
        self.assertEqual(self.pressed, [(4, 41440)])

    def test_busy_compose_not_closed(self):
        """쓰기 창 위에 파일 고르기 창이 떠 있으면(쓰기 창이 잠김) [닫기]를 보내지 않음."""
        self.disabled.add(4)
        self.assertTrue(self.ui.compose_busy(4))
        self.assertFalse(self.ui.close_compose(4))
        self.disabled.clear()
        self.owners[3] = 4          # 3번 창의 주인이 쓰기 창
        self.assertTrue(self.ui.compose_busy(4))
        self.assertFalse(self.ui.close_compose(4))
        self.assertEqual(self.pressed, [])

    def test_confirm_dialog_needs_close_words(self):
        self.kids[(7, coolwin.CONFIRM_OK)] = (75025, "Button", True)
        self.kids[(7, 65535)] = (70001, "Static", True)
        self.texts[7] = "쿨메신저"
        self.texts[70001] = "종료하시겠습니까?"
        self.assertFalse(self.ui._asks_close(7))
        self.texts[70001] = "이 창을 닫으시겠습니까?"
        self.assertTrue(self.ui._asks_close(7))
        self.assertFalse(self.ui._asks_close(4))   # [확인] 5025 가 없는 창
        self.texts[70001] = ""                       # 글이 안 읽혀도 방금 닫으려 한 쓰기 창이 주인이면 닫기 확인
        self.assertFalse(self.ui._asks_close(7, 4))
        self.owners[7] = 4
        self.assertTrue(self.ui._asks_close(7, 4))
        self.assertFalse(self.ui._asks_close(7, 3))


class FillTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.file = Path(self.tmp.name) / "계획서.hwp"
        self.file.write_bytes(b"hwp")
        self.logs = []

    def tearDown(self):
        self.tmp.cleanup()

    def log(self, text, level="info"):
        self.logs.append(text)

    def fill(self, ui, **kw):
        draft = coolcompose.Draft(**{k: kw.pop(k) for k in ("people", "title", "body", "files", "reply_to") if k in kw})
        return coolcompose.fill(draft, ui=ui, log=self.log, **kw)

    def test_fills_without_sending(self):
        ui = FakeComposeUI()
        ui.open.append(99)   # 열려 있던 쓰기 창은 닫고 시작 (선생님: 동시에 쓰는 일 없음)
        got = self.fill(ui, people=[GAON, HANUL], title="회의 자료", body="보내 드립니다", files=[self.file])
        self.assertFalse(got["sent"])
        self.assertEqual(got["attached"], 1)
        self.assertEqual(ui.sent, [])
        self.assertIn(got["window"], ui.open)
        self.assertEqual(ui.chips[got["window"]], ["김가온 선생님", "이하늘(부서)"])
        self.assertEqual(ui.calls[3:6], ["preflight", ("close", 99), ("open", 11)])
        self.assertIn(("add", HANUL["label"]), ui.calls)
        self.assertEqual(ui.files[got["window"]], ["계획서.hwp"])
        self.assertTrue(any("[보내기]는 선생님이" in t for t in self.logs))
        for t in self.logs:   # 기록에 이름·제목·파일 이름 없음
            for word in ("김가온", "이하늘", "회의 자료", "계획서"):
                self.assertNotIn(word, t)

    def test_body_optional_when_not_sending(self):
        got = self.fill(FakeComposeUI(), people=[GAON])
        self.assertFalse(got["sent"])

    def test_fill_returns_steps(self):
        """개발 중 '쿨메신저 보내기 시험'이 보여 줄 단계별 걸린 초 (res['steps'])."""
        got = self.fill(FakeComposeUI(), people=[GAON], title="t", body="내용")
        self.assertIsInstance(got["steps"], list)
        self.assertTrue(got["steps"])   # 준비·창 열기·받는 사람·본문·첨부 가 적힘
        sent = self.fill(FakeComposeUI(), people=[GAON], title="t", body="내용", send=True)
        self.assertTrue(sent["sent"])
        self.assertTrue(sent["steps"])

    def test_send_only_one_person_no_files(self):
        for kw in ({"people": [GAON, HANUL]}, {"people": [GAON], "files": [self.file]},
                   {"people": [GAON], "reply_to": MEMO}):
            ui = FakeComposeUI()
            with self.assertRaises(coolsend.SendError):
                self.fill(ui, body="내용", send=True, **kw)
            self.assertEqual(ui.calls, [], kw)   # 창은 건드리지 않음
        ui = FakeComposeUI()
        got = self.fill(ui, people=[GAON], title="t", body="내용", send=True)
        self.assertTrue(got["sent"])
        self.assertEqual(len(ui.sent), 1)

    def test_bad_file_stops_before_windows(self):
        ui = FakeComposeUI()
        with self.assertRaises(coolsend.SendError) as e:
            self.fill(ui, people=[GAON], files=[Path(self.tmp.name) / "없는파일.hwp"])
        self.assertIn("1번째 첨부 파일", str(e.exception))
        self.assertEqual(ui.calls, [])

    def test_second_person_failure_leaves_window(self):
        ui = FakeComposeUI()
        ui.fail.add("add")
        with self.assertRaises(coolsend.SendError) as e:
            self.fill(ui, people=[GAON, HANUL], title="t")
        self.assertTrue(e.exception.left_open)
        self.assertIn("2번째 받는 사람", str(e.exception))
        self.assertNotIn("이하늘", str(e.exception))

    def test_attachment_checks(self):
        ui = FakeComposeUI()
        ui.fail.add("lost")   # 첨부 목록에 안 보이면 (잠깐 기다린 뒤) 멈춤
        with mock.patch.object(coolcompose, "ATTACH_SEEN_WAIT", 0), self.assertRaises(coolsend.SendError) as e:
            self.fill(ui, people=[GAON], files=[self.file])
        self.assertTrue(e.exception.left_open)
        ui = FakeComposeUI()
        ui.fail.add("unreadable")   # 목록을 못 읽는 창이면 알림만
        got = self.fill(ui, people=[GAON], files=[self.file, self.file])
        self.assertEqual(got["attached"], 2)
        self.assertTrue(got["notes"])
        ui = FakeComposeUI()
        ui.fail.add("attach")
        with self.assertRaises(coolsend.SendError):
            self.fill(ui, people=[GAON], files=[self.file])

    def _files(self, n):
        out = []
        for i in range(1, n + 1):
            f = Path(self.tmp.name) / f"2026학년도 협의회 안내 자료 {i}번.hwp"
            f.write_bytes(b"hwp")
            out.append(f)
        return out

    def test_three_files_names_shortened(self):
        """12-14 선생님 "파일 3개부터 전송 안 됨": 칩이 좁아져 이름 가운데가 '…'로 줄어 보여도 들어간 것으로 봄."""
        ui = FakeComposeUI()
        real = ui.attach_file

        def attach(compose, path):
            real(compose, path)
            names = ui.files[compose]
            if len(names) >= 3:   # 셋째부터 칩이 좁아져 모두 가운데 줄임
                ui.files[compose] = [n[:6] + "…" + n[-6:] if "…" not in n else n for n in names]
            return True
        ui.attach_file = attach
        files = self._files(4)
        with mock.patch.object(coolcompose, "ATTACH_SEEN_WAIT", 0), mock.patch.object(coolcompose, "ATTACH_SEEN_MORE", 0):
            got = self.fill(ui, people=[GAON], body="자료 보내 드립니다", files=files, send=True, full=True)
        self.assertTrue(got["sent"])
        self.assertEqual(got["attached"], 4)
        self.assertGreater(ui.send_wait, coolwin.CLOSE_WAIT)   # 첨부가 많으면 [보내기] 뒤 더 기다림

    def test_three_files_chip_row_folded(self):
        """보이는 칸이 둘까지만이고 나머지는 숨은 칸이어도, 숨은 칸까지 세어 확인."""
        ui = FakeComposeUI()
        ui.attached_names = lambda c: list(ui.files.get(c, []))[:2]
        ui.attached_names_all = lambda c: list(ui.files.get(c, []))
        with mock.patch.object(coolcompose, "ATTACH_SEEN_WAIT", 0), mock.patch.object(coolcompose, "ATTACH_SEEN_MORE", 0):
            got = self.fill(ui, people=[GAON], files=self._files(3))
        self.assertEqual(got["attached"], 3)

    def test_new_chip_counts_even_if_name_unreadable(self):
        """이름을 못 알아봐도 첨부 칸이 하나 늘면 들어간 것. 늘지 않으면 그대로 멈춤."""
        ui = FakeComposeUI()
        real = ui.attach_file
        ui.attach_file = lambda c, p: (real(c, p), ui.files[c].__setitem__(-1, "알 수 없는 칸"))[0]
        with mock.patch.object(coolcompose, "ATTACH_SEEN_WAIT", 0), mock.patch.object(coolcompose, "ATTACH_SEEN_MORE", 0):
            self.assertEqual(self.fill(ui, people=[GAON], files=self._files(3))["attached"], 3)
        self.assertTrue(coolcompose._has_file(["2026학년…3번.hwp"], "2026학년도 협의회 안내 자료 3번.hwp"))
        self.assertFalse(coolcompose._has_file(["2026학년…4번.hwp"], "2026학년도 협의회 안내 자료 3번.hwp"))
        self.assertFalse(coolcompose._has_file(["a…b"], "a자료b"))   # 너무 짧게 줄인 것은 같다고 보지 않음

    def test_reply_window_and_manager_closed(self):
        ui = FakeComposeUI()
        got = self.fill(ui, reply_to=MEMO, people=[HANUL, GAON], body="확인했습니다")
        self.assertIn(("reply", 1), ui.calls)
        self.assertIn(("close_manager", 2), ui.calls)   # 이 앱이 연 메시지관리함은 닫음
        self.assertEqual(ui.titles[got["window"]], "RE: 협의회 안내 자료입니다")   # 쿨메신저 [회신] 창은 제목이 비어 fill 이 넣음
        self.assertEqual(ui.chips[got["window"]], ["이하늘(2학년)", "김가온(부서)"])
        self.assertEqual(got["notes"], [])
        ui = FakeComposeUI()   # 받는 사람을 따로 안 주면 보낸 분만
        got = self.fill(ui, reply_to=MEMO)
        self.assertEqual(len(ui.chips[got["window"]]), 1)
        self.assertEqual(ui.titles[got["window"]], "RE: 협의회 안내 자료입니다")

    def test_reply_falls_back_to_new_window(self):
        ui = FakeComposeUI()
        ui.fail.add("reply")
        got = self.fill(ui, reply_to=MEMO, people=[HANUL])
        self.assertIn(("open", 12), ui.calls)
        self.assertEqual(ui.titles[got["window"]], "RE: 협의회 안내 자료입니다")
        self.assertTrue(got["notes"])
        self.assertIn(("close_manager", 2), ui.calls)   # 고르다 멈춘 관리함도 닫음
        ui = FakeComposeUI()
        ui.fail.add("reply")
        with self.assertRaises(coolsend.SendError):
            self.fill(ui, reply_to=MEMO)   # 보낸 분을 조직도에서 못 찾았으면 멈춤
        self.assertEqual(ui.mgrs, [])

    def test_busy_window_is_left_alone(self):
        ui = FakeComposeUI()
        ui.open.append(99)
        ui.busy = {99}
        with self.assertRaises(coolsend.SendError) as e:
            self.fill(ui, people=[HANUL], title="회의")
        self.assertIn("파일 고르기", str(e.exception))
        self.assertNotIn(("close", 99), ui.calls)
        self.assertEqual(ui.open, [99])

    def test_accessibility_off_closes_own_window(self):
        """0.6.125: 본문 문서가 빔(쿨메신저 접근성 꺼짐) → 이 앱이 연 창은 닫아 두어 [쿨메신저 다시 켜기]가 바로 되게."""
        ui = FakeComposeUI()

        def no_body(compose, body):
            raise coolwin.A11yOff(coolwin.A11Y_TEXT, left_open=True)
        ui.paste_body = no_body
        with self.assertRaises(coolwin.A11yOff) as e:
            self.fill(ui, people=[GAON], title="t", body="내용", send=True)
        self.assertFalse(e.exception.left_open)
        self.assertEqual(ui.open, [])
        self.assertEqual(ui.sent, [])
        self.assertIsInstance(e.exception, coolsend.SendError)   # 예전 받는 곳(SendError)도 그대로 잡힘

    def test_names_ok(self):
        ok = coolcompose._names_ok
        self.assertTrue(ok(["김가온 선생님"], ["김가온"]))
        self.assertTrue(ok([""], ["김가온"]))   # 칩 글을 못 읽으면 수만
        self.assertFalse(ok(["이하늘"], ["김가온"]))
        self.assertFalse(ok(["김가온"], ["김가온", "이하늘"]))
        self.assertFalse(ok(["김가온", "김가온"], ["김가온", "이하늘"]))
        self.assertTrue(ok(["이하늘", "김가온"], ["김가온", "이하늘"]))


class PrepareFileTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.src = Path(self.tmp.name) / "양식_고침.hwp"
        self.src.write_bytes(b"hwp body")
        self.out = Path(self.tmp.name) / "보낸 파일"

    def tearDown(self):
        self.tmp.cleanup()

    def test_typed_name(self):
        """선생님 결정 2026-12-04: 보낼 파일 이름은 직접 입력, 원본은 그대로."""
        p = coolcompose.prepare_file(self.src, "2학년 3반 제출", self.out)
        self.assertEqual(p.name, "2학년 3반 제출.hwp")
        self.assertEqual(p.read_bytes(), b"hwp body")
        self.assertTrue(self.src.exists())
        self.assertEqual(coolcompose.prepare_file(self.src, "제출.hwp", self.out).name, "제출.hwp")
        self.assertEqual(coolcompose.prepare_file(self.src, "보고.hwpx", self.out).name, "보고.hwpx.hwp")
        self.assertEqual(coolcompose.prepare_file(self.src, '나쁜:이름?/', self.out).name, "나쁜이름.hwp")
        self.assertEqual(coolcompose.prepare_file(self.src, "  ", self.out).name, "양식_고침.hwp")
        again = coolcompose.prepare_file(self.src, "제출", self.out, today=__import__("datetime").datetime(2026, 12, 4))
        self.assertEqual(again.name, "제출_2026-12-04.hwp")   # 이미 있으면 덮어쓰지 않음
        self.assertEqual(coolcompose.clean_file_name("CON.txt"), "_CON.txt")

    def test_refuses_cool_folder_and_bad_source(self):
        with self.assertRaises(coolsend.SendError):
            coolcompose.prepare_file(self.src, "a", Path(self.tmp.name) / "CoolMessenger Gentoo")
        with self.assertRaises(coolsend.SendError):
            coolcompose.prepare_file(Path(self.tmp.name) / "없음.hwp", "a", self.out)


class ProbeTests(unittest.TestCase):
    """학교 PC 점검 도구: 앱과 같은 fill 을 부르고, [보내기]는 누르지 않고, 파일에 이름·제목이 없음."""

    def setUp(self):
        sys.path.insert(0, str(ROOT / "tools"))
        import cool_probe
        self.mod = cool_probe
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        sys.path.remove(str(ROOT / "tools"))
        self.tmp.cleanup()

    def run_probe(self, answers):
        ui = FakeComposeUI()
        ui.open.append(99)
        said = []
        it = iter(answers)
        probe = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: next(it, ""), say=said.append, wait=0)
        code = probe.run()
        return ui, probe, code, said

    def test_runs_all_steps_without_sending(self):
        ui, probe, code, said = self.run_probe(["y", "y", "김가온", "1", "y", "이하늘", "y", "y", "y", "y"])
        self.assertEqual(code, 0)
        steps = probe.result["steps"]
        self.assertEqual(list(steps), ["tree", "compose", "second", "reply", "show"])
        self.assertTrue(all(s["ok"] for s in steps.values()), steps)
        self.assertEqual(ui.sent, [])                 # [보내기]는 한 번도 안 누름
        self.assertEqual(ui.open, [])                 # 연 쓰기 창은 모두 닫음
        self.assertEqual(ui.mgrs, [])                 # 점검 중에 연 메시지관리함도 닫음
        self.assertNotIn(555, ui.top)                 # 따로 뜬 쪽지 창도 닫음
        self.assertTrue(steps["compose"]["attach_name_seen"])
        self.assertTrue(steps["reply"]["title_starts_re"])
        out = Path(self.tmp.name) / "data" / self.mod.OUT_NAME
        text = out.read_text(encoding="utf-8")
        json.loads(text)
        for word in ("김가온", "이하늘", "박서준", "협의회", "안내문", self.mod.TEST_NAME):
            self.assertNotIn(word, text)

    def test_stop_and_skip(self):
        ui, probe, code, said = self.run_probe(["n"])
        self.assertEqual(code, 1)
        self.assertEqual(ui.calls, [])
        self.assertFalse((Path(self.tmp.name) / "data" / self.mod.OUT_NAME).exists())
        ui, probe, code, said = self.run_probe(["y", "y", "", "", "n"])
        steps = probe.result["steps"]
        self.assertEqual(code, 0)
        self.assertFalse(steps["compose"]["ok"])
        self.assertIn("skip", steps["second"])
        self.assertIn("skip", steps["show"])
        self.assertEqual(ui.sent, [])

    def test_auto_mode_asks_nothing(self):
        """선생님이 맡긴 원격 점검(--auto): 묻지 않고 조직도 첫 두 사람으로, 확인은 앱이 다시 읽어서. 보내지 않음."""
        ui = FakeComposeUI()
        said = []
        probe = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: self.fail("물으면 안 됨"), say=said.append,
                               wait=0, auto=True)
        self.assertEqual(probe.run(), 0)
        steps = probe.result["steps"]
        self.assertTrue(all(s["ok"] for s in steps.values()), steps)
        self.assertIsNone(steps["compose"]["teacher_saw"])
        self.assertEqual(steps["second"]["chips"], 2)
        self.assertEqual(ui.sent, [])
        self.assertEqual(ui.open, [])
        text = (Path(self.tmp.name) / "data" / self.mod.OUT_NAME).read_text(encoding="utf-8")
        self.assertTrue(json.loads(text)["auto"])
        for word in ("김가온", "이하늘", "협의회"):
            self.assertNotIn(word, text)
            self.assertFalse(any(word in line for line in said))

    def test_stops_when_old_window_wont_close(self):
        """열려 있던 창을 못 닫으면 한 번만 눌러 보고 남은 단계는 건너뜀 (2026-12-04 쿨메신저가 꺼진 일 뒤)."""
        ui = FakeComposeUI()
        ui.open.append(99)
        ui.fail.add("close")
        it = iter(["y", "y", "김가온", "1"])
        probe = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: next(it), say=lambda t: None, wait=0)
        self.assertEqual(probe.run(), 0)
        steps = probe.result["steps"]
        self.assertTrue(steps["tree"]["ok"])
        self.assertIn("닫지 못했습니다", steps["compose"]["stop"])
        for key in ("second", "reply", "show"):
            self.assertIn("skip", steps[key])
        self.assertEqual(ui.calls.count(("close", 99)), 1)
        self.assertEqual(ui.sent, [])
        self.assertIsInstance(probe.result["windows_at_start"], list)

    def test_own_window_left_open_is_not_called_teachers(self):
        """본문에서 멈추고 점검이 연 창을 못 닫으면: '점검이 연 창'으로 적고 멈춤 (2026-12-04 두 번째 점검)."""
        ui = FakeComposeUI()
        ui.fail.add("close")

        def no_body(compose, body):   # 실제 WinUI.paste_body 가 커서를 못 넣을 때와 같은 멈춤
            raise coolsend.SendError("쪽지 창의 본문 칸에 글 넣을 자리를 잡지 못해 보내지 않았습니다.", left_open=True)
        ui.paste_body = no_body
        said = []
        probe = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: self.fail("물으면 안 됨"), say=said.append,
                               wait=0, auto=True)
        self.assertEqual(probe.run(), 0)
        steps = probe.result["steps"]
        self.assertIn("본문", steps["compose"]["stop"])
        self.assertEqual(steps["compose"]["left_open"], 1)
        self.assertEqual(steps["compose"]["body_widgets"], 1)
        for key in ("second", "reply", "show"):
            self.assertEqual(steps[key]["skip"], "점검이 연 쪽지 창을 닫지 못해 멈춤")
        self.assertTrue(any("[보내기]를 누르지 말고" in line for line in said))
        self.assertEqual(ui.sent, [])
        # 다음 점검은 남긴 창 번호를 기억해 두었다가 (제목이 없어도) 먼저 닫음
        left = json.loads((Path(self.tmp.name) / "data" / self.mod.OPEN_NAME).read_text(encoding="utf-8"))
        self.assertEqual(left, list(ui.open))
        ui.fail.discard("close")
        ui.paste_body = lambda compose, body: True
        again = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: self.fail("물으면 안 됨"), say=lambda t: None,
                               wait=0, auto=True)
        self.assertEqual(again.run(), 0)
        self.assertNotIn("stopped", again.result)
        self.assertEqual(ui.sent, [])

    def test_records_accessibility_off(self):
        """10차 점검 뒤 (0.6.125): 쿨메신저가 접근성 옵션 없이 켜져 본문 문서가 비면 a11y_off 로 적음."""
        ui = FakeComposeUI()

        def no_body(compose, body):
            raise coolwin.A11yOff(coolwin.A11Y_TEXT, left_open=True)
        ui.paste_body = no_body
        probe = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: self.fail("물으면 안 됨"), say=lambda t: None,
                               wait=0, auto=True)
        probe.run()
        self.assertTrue(probe.result["steps"]["compose"]["a11y_off"])
        self.assertNotIn("a11y_off", probe.result["steps"]["tree"])
        self.assertEqual(ui.sent, [])

    def test_reply_reopens_empty_manager(self):
        """8차 점검: 미리 열려 있던 메시지관리함이 빈 목록 → 첨부 받기처럼 닫고 쿨메신저가 새로 열게 한 번 더."""
        ui = FakeComposeUI()
        full, ui.list = ui.list, []
        close = ui.close_manager

        def reopen(manager):
            ui.list = full
            return close(manager)
        ui.close_manager = reopen
        probe = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: self.fail("물으면 안 됨"), say=lambda t: None,
                               wait=0, auto=True)
        probe.run()
        self.assertTrue(probe.result["steps"]["reply"]["ok"], probe.result["steps"]["reply"])
        self.assertIn(("close_manager", 2), ui.calls)
        self.assertEqual(ui.sent, [])

    def test_closes_old_probe_window_first(self):
        ui = FakeComposeUI()
        ui.open.append(98)
        ui.titles[98] = self.mod.TITLE
        probe = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: self.fail("물으면 안 됨"), say=lambda t: None,
                               wait=0, auto=True)
        self.assertEqual(probe.run(), 0)
        self.assertIn(("close", 98), ui.calls)
        self.assertTrue(all(s["ok"] for s in probe.result["steps"].values()), probe.result["steps"])

    def test_auto_does_not_start_with_open_window(self):
        ui = FakeComposeUI()
        ui.open.append(99)
        probe = self.mod.Probe(ui=ui, root=self.tmp.name, ask=lambda q: self.fail("물으면 안 됨"), say=lambda t: None,
                               wait=0, auto=True)
        self.assertEqual(probe.run(), 1)
        self.assertEqual(ui.calls, [])
        self.assertEqual(ui.open, [99])
        saved = json.loads((Path(self.tmp.name) / "data" / self.mod.OUT_NAME).read_text(encoding="utf-8"))
        self.assertIn("stopped", saved)

    def test_diag_dispatch(self):
        src = (ROOT / "tools" / "cool_diag.py").read_text(encoding="utf-8")
        self.assertIn('("메신저", "messenger")', src)
        probe = (ROOT / "tools" / "cool_probe.py").read_text(encoding="utf-8")
        self.assertNotIn("press_send", probe)
        self.assertNotIn("send=True", probe)


if __name__ == "__main__":
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    unittest.main()
