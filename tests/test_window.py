"""업무 데스크 화면을 전용 창 하나로 (0.5.43)."""
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import VERSION, updater, webhost, window
from tests import test_server

CID_A = "aaaaaaaa-1111-4222-8333-444444444444"
CID_B = "bbbbbbbb-1111-4222-8333-444444444444"


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


class TrackerTests(unittest.TestCase):
    def test_newest_claim_wins_and_bye_frees_it(self):
        clock = Clock()
        t = window.UiTracker(clock)
        self.assertEqual(t.state(), {"open": False, "active": None, "count": 0})
        t.claim(CID_A)
        t.claim(CID_B)                       # 나중에 연 화면이 쓰는 화면
        self.assertEqual(t.state(), {"open": True, "active": CID_B, "count": 2})
        t.bye(CID_B)                         # 쓰던 화면이 닫히면 비어 있음 → 남은 화면이 이어받을 수 있음
        self.assertEqual(t.state(), {"open": True, "active": None, "count": 1})
        t.bye(CID_A)
        self.assertFalse(t.state()["open"])

    def test_screens_expire_without_signals(self):
        clock = Clock()
        t = window.UiTracker(clock)
        t.claim(CID_A)
        clock.now += window.ALIVE_SECONDS - 1
        t.touch(CID_B)
        self.assertEqual(t.state()["count"], 2)
        clock.now += 2                       # A 만 신호가 끊김 (브라우저가 갑자기 꺼짐)
        self.assertEqual(t.state(), {"open": True, "active": None, "count": 1})

    def test_client_id_format(self):
        self.assertTrue(window.CLIENT_ID_RE.match(CID_A))
        for bad in ("", "short", "x" * 65, "has space 12345678", "../../etc/passwd1"):
            self.assertFalse(window.CLIENT_ID_RE.match(bad), bad)


class OpenTests(unittest.TestCase):
    def fake_install(self, root, *parts):
        p = Path(root).joinpath(*parts)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"")
        return str(p)

    def test_find_browser_prefers_chrome_then_edge(self):
        with tempfile.TemporaryDirectory() as pf, tempfile.TemporaryDirectory() as empty:
            env = {"ProgramFiles": pf, "ProgramFiles(x86)": empty, "LOCALAPPDATA": empty}
            edge = self.fake_install(pf, "Microsoft", "Edge", "Application", "msedge.exe")
            with patch.dict("os.environ", env, clear=True), patch("shutil.which", return_value=None):
                self.assertEqual(window.find_browser(), edge)                 # 크롬이 없으면 엣지
                chrome = self.fake_install(empty, "Google", "Chrome", "Application", "chrome.exe")
                self.assertEqual(window.find_browser(), chrome)               # 0.6.180 크롬이 있으면 크롬 먼저
        with patch.dict("os.environ", {}, clear=True), patch("shutil.which", return_value=None):
            self.assertIsNone(window.find_browser())

    def test_each_browser_has_own_profile(self):
        self.assertEqual(window.profile_dir(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe", "D"),
                         Path("D") / "app-window")                             # 엣지는 예전 폴더 그대로
        for exe in (r"C:\Program Files\Google\Chrome\Application\chrome.exe", "/usr/bin/chromium"):
            self.assertEqual(window.profile_dir(exe, "D"), Path("D") / "app-window-chrome")

    def write(self, path, text="x"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def test_first_chrome_window_carries_screen_data_from_edge(self):
        with tempfile.TemporaryDirectory() as data:
            old = Path(data) / "app-window" / "Default"
            self.write(old / "IndexedDB" / "http_127.0.0.1_8771.indexeddb.leveldb" / "000003.log", "채점")
            self.write(old / "IndexedDB" / "http_127.0.0.1_8771.indexeddb.leveldb" / "LOCK", "")
            self.write(old / "Local Storage" / "leveldb" / "CURRENT", "MANIFEST-000001")
            self.write(old / "Preferences", "{}")                              # 엣지 고유 설정은 안 옮김
            self.write(old.parent / "Local State", "{}")
            with patch.object(window, "find_browser", return_value="/b/chrome"), \
                 patch.object(window.subprocess, "Popen") as popen, patch.object(window.webbrowser, "open"):
                self.assertEqual(window.open_ui(8770, data, True), "window")
            new = Path(data) / "app-window-chrome" / "Default"
            self.assertIn(f"--user-data-dir={new.parent}", popen.call_args[0][0])
            self.assertEqual((new / "IndexedDB" / "http_127.0.0.1_8771.indexeddb.leveldb" / "000003.log")
                             .read_text(encoding="utf-8"), "채점")
            self.assertFalse((new / "IndexedDB" / "http_127.0.0.1_8771.indexeddb.leveldb" / "LOCK").exists())
            self.assertTrue((new / "Local Storage" / "leveldb" / "CURRENT").is_file())
            self.assertFalse((new / "Preferences").exists())
            self.assertFalse((new.parent / "Local State").exists())
            self.assertTrue((old / "IndexedDB").is_dir())                       # 원본은 그대로

            # 두 번째부터는 다시 복사하지 않음 (크롬에서 쓴 자료를 엣지 옛 자료로 덮지 않게)
            self.write(new / "Local Storage" / "leveldb" / "CURRENT", "크롬에서 씀")
            self.write(old / "Local Storage" / "leveldb" / "CURRENT", "엣지 옛 자료")
            with patch.object(window, "find_browser", return_value="/b/chrome"), \
                 patch.object(window.subprocess, "Popen"), patch.object(window.webbrowser, "open"):
                window.open_ui(8770, data, True)
            self.assertEqual((new / "Local Storage" / "leveldb" / "CURRENT").read_text(encoding="utf-8"), "크롬에서 씀")

    def test_carry_skips_missing_edge_profile_and_cleans_failed_copy(self):
        with tempfile.TemporaryDirectory() as data:
            self.assertEqual(window.carry_web_storage(Path(data) / "없음", Path(data) / "새"), [])
            old = Path(data) / "app-window" / "Default"
            self.write(old / "IndexedDB" / "a" / "1.ldb")
            self.write(old / "Local Storage" / "leveldb" / "CURRENT")
            real = window.shutil.copytree

            def flaky(src, dst, *a, **kw):                                      # IndexedDB 는 반쯤 복사하다 실패
                if Path(src).name == "IndexedDB":
                    Path(dst).mkdir(parents=True)
                    raise OSError("다른 프로그램이 쓰는 중")
                return real(src, dst, *a, **kw)

            with patch.object(window.shutil, "copytree", side_effect=flaky):
                done = window.carry_web_storage(Path(data) / "app-window", Path(data) / "app-window-chrome")
            self.assertEqual(done, ["Local Storage"])
            self.assertFalse((Path(data) / "app-window-chrome" / "Default" / "IndexedDB").exists())

        with tempfile.TemporaryDirectory() as data:                            # 엣지 전용 창은 복사 없이 예전 폴더
            self.write(Path(data) / "app-window" / "Default" / "IndexedDB" / "a" / "1.ldb")
            with patch.object(window, "find_browser", return_value="/b/msedge.exe"), \
                 patch.object(window.subprocess, "Popen"), patch.object(window.webbrowser, "open"):
                window.open_ui(8770, data, True)
            self.assertFalse((Path(data) / "app-window-chrome").exists())

    def test_app_command_uses_own_profile_and_app_mode(self):
        cmd = window.app_command("edge.exe", "http://127.0.0.1:8770/", "P")
        self.assertEqual(cmd[0], "edge.exe")
        self.assertIn("--app=http://127.0.0.1:8770/", cmd)
        self.assertIn("--user-data-dir=P", cmd)        # 다른 브라우저 창과 따로 도는 설정 폴더
        self.assertIn("--no-first-run", cmd)
        for flag in ("--disable-extensions", "--disable-sync", "--disable-component-update"):
            self.assertIn(flag, cmd)                     # 0.6.39 확장·동기화·부품 받기 없이 가볍게

    def test_open_ui_window_tab_and_fallbacks(self):
        with tempfile.TemporaryDirectory() as data:
            with patch.object(window, "find_browser", return_value="/b/edge"), \
                 patch.object(window.subprocess, "Popen") as popen, patch.object(window.webbrowser, "open") as web:
                self.assertEqual(window.open_ui(8770, data, True), "window")
                self.assertIn("--app=http://127.0.0.1:8770/", popen.call_args[0][0])
                self.assertTrue((Path(data) / "app-window").is_dir())
                web.assert_not_called()
                popen.reset_mock()
                self.assertEqual(window.open_ui(8770, data, False), "tab")      # 설정에서 끔
                popen.assert_not_called()
                web.assert_called_once_with("http://127.0.0.1:8770/")
            with patch.object(window, "find_browser", return_value=None), \
                 patch.object(window.webbrowser, "open") as web:
                self.assertEqual(window.open_ui(8770, data, True), "tab")       # 크롬·엣지가 없음
                web.assert_called_once()
            with patch.object(window, "find_browser", return_value="/b/edge"), \
                 patch.object(window.subprocess, "Popen", side_effect=OSError("no")), \
                 patch.object(window.webbrowser, "open") as web:
                self.assertEqual(window.open_ui(8770, data, True), "tab")       # 실행 실패
                web.assert_called_once()


class WebScreenTests(unittest.TestCase):
    """웹 게시 H4: 설정이 켜져 있고 웹에 같은 판 화면이 있으면 도우미 /open 으로, 아니면 PC 화면."""

    def test_start_url_web_pc_and_first_handoff(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(window.start_url(8770, d, web=False, ready=lambda: True), "http://127.0.0.1:8770/")
            self.assertEqual(window.start_url(8770, d, web=True, ready=lambda: False), "http://127.0.0.1:8770/")
            self.assertFalse((Path(d) / window.MOVED_MARK).exists())        # PC 화면으로 열면 넘겨주기 표시 안 함
            # 처음 한 번은 PC 화면을 거쳐 저장값을 넘겨주고, 그다음부터는 바로 /open (업무 데스크가 연 창 표시 home=1)
            self.assertEqual(window.start_url(8770, d, web=True, ready=lambda: True), "http://127.0.0.1:8770/?to-web=1")
            self.assertTrue((Path(d) / window.MOVED_MARK).is_file())
            self.assertEqual(window.start_url(8770, d, web=True, ready=lambda: True), "http://127.0.0.1:8770/open?home=1")

    def test_open_ui_uses_web_address_in_app_window(self):
        with tempfile.TemporaryDirectory() as data:
            with patch.object(window, "find_browser", return_value="/b/chrome"), \
                 patch.object(window.subprocess, "Popen") as popen, patch.object(window.webbrowser, "open") as web:
                (Path(data) / "app-window-chrome").mkdir()
                (Path(data) / "app-window-chrome" / window.MOVED_MARK).write_text("x", encoding="utf-8")
                self.assertEqual(window.open_ui(8770, data, True, web=True, ready=lambda: True), "window")
                self.assertIn("--app=http://127.0.0.1:8770/open?home=1", popen.call_args[0][0])
                self.assertEqual(window.open_ui(8770, data, True, web=True, ready=lambda: False), "window")
                self.assertIn("--app=http://127.0.0.1:8770/", popen.call_args[0][0])        # 웹이 안 되면 PC 화면
                self.assertEqual(window.open_ui(8770, data, False, web=True, ready=lambda: True), "tab")
                web.assert_called_once_with("http://127.0.0.1:8770/?to-web=1")             # 새 탭은 data 폴더에 표시

    def test_web_ready_asks_only_for_this_version_screen_file(self):
        seen = []
        boot = (Path(window.__file__).resolve().parent.parent / "web" / "js" / "boot.js").read_bytes()
        self.assertIn(window.WEB_MARK.encode(), boot)          # 표식 낱말이 실제 화면 파일에 있어야 함

        class Resp:
            status = 200
            body = boot
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, n=-1): return self.body[:n]

        def fake(req, timeout):
            seen.append((req.full_url, req.get_method(), timeout))
            return Resp()
        self.assertTrue(window.web_ready(urlopen=fake))
        url, method, timeout = seen[0]
        self.assertEqual(url, f"{webhost.OFFICIAL_ORIGIN}/v/{VERSION}/js/boot.js")
        self.assertEqual((method, timeout), ("GET", window.WEB_CHECK_SECONDS))

        def down(req, timeout):
            raise OSError("인터넷 끊김")
        self.assertFalse(window.web_ready(urlopen=down))

    def test_web_ready_is_not_fooled_by_a_block_page(self):
        """코드 분석 리포트: 학교 망 차단 안내 페이지는 번호 200 으로 와서, 번호만 보면 웹 화면이 된다고 믿고 빈 화면을 띄움."""
        class Resp:
            status = 200
            def __init__(self, body): self.body = body
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, n=-1): return self.body[:n]

        page = "<html><body><h1>접속이 차단된 사이트입니다</h1></body></html>".encode("utf-8")
        self.assertFalse(window.web_ready(urlopen=lambda req, timeout: Resp(page)))
        self.assertFalse(window.web_ready(urlopen=lambda req, timeout: Resp(b"\xff\xfe\x00")))   # 글이 아닌 것
        self.assertFalse(window.web_ready(urlopen=lambda req, timeout: Resp(b"")))

    def test_handoff_once_within_limits(self):
        clock = [0.0]
        h = window.Handoff(clock=lambda: clock[0])
        n = h.put({"desk.cal.mode": "week", "desk.link.port": "8770", "": "x", "num": 1, "big": "x" * 2_000_000})
        self.assertEqual(n, 1)                                               # 연결 열쇠·이상한 값·너무 큰 값은 뺌
        self.assertEqual(h.take(), {"desk.cal.mode": "week"})
        self.assertEqual(h.take(), {})                                       # 한 번만
        h.put({"desk.a": "1"}); clock[0] = 601
        self.assertEqual(h.take(), {})                                       # 10분 지나면 버림

    def test_handoff_only_desk_screen_values(self):
        """같은 주소의 교육과정 앱(교사 로그인·작업 자료)·학생 화면 값은 웹 화면으로 넘기지 않음 (데스크 값만)."""
        h = window.Handoff()
        h.put({"desk.cal.mode": "week", "td-mpop-pos": '{"x":1}', "hwpAutoSave": "off",
               "curriculum-teacher-session-v1": "로그인", "course-certificate-studio-v1": "{}",
               "curriculum-cloud-links:a@b": "x", "sb-abc-auth-token": "x", "td-eval:auth:v1": "x", "desk.link.token": "t", "desk.link.port": "8770"})
        self.assertEqual(h.take(), {"desk.cal.mode": "week", "td-mpop-pos": '{"x":1}', "hwpAutoSave": "off"})

    def test_launcher_paths_mark_home_window(self):
        """업무 데스크가 여는 길(바로 /open, 처음 넘겨주기 뒤)은 모두 home=1 — 다른 브라우저와 가려 교육과정·채점을 막음."""
        boot = (Path(__file__).resolve().parent.parent / "web" / "js" / "boot.js").read_text(encoding="utf-8")
        self.assertIn("location.replace('/open?home=1')", boot)
        self.assertEqual(window.HOME_OPEN, "/open?home=1")

    def test_handoff_rule_same_in_screen_and_covers_every_desk_key(self):
        """화면(desk-link.js)과 도우미가 같은 옛 이름 목록을 쓰고, 데스크 화면이 쓰는 저장값 이름은 모두 넘길 수 있음."""
        web = Path(__file__).resolve().parent.parent / "web" / "js"
        src = (web / "desk-link.js").read_text(encoding="utf-8")
        m = re.search(r"HANDOFF_OLD_KEYS = \[([^\]]*)\]", src)
        self.assertEqual(tuple(re.findall(r"'([^']+)'", m.group(1))), window.HANDOFF_OLD_KEYS)
        keys = set()
        for f in web.rglob("*.js"):
            s = f.read_text(encoding="utf-8")
            keys |= set(re.findall(r"\b[A-Z_]*KEY\s*=\s*'([^']+)'", s))      # const MODE_KEY = 'desk.cal.mode'
            keys |= set(re.findall(r"floatNote\([^)]*?key:\s*'([^']+)'", s))  # 떠 있는 칸 자리
            keys |= set(re.findall(r"modeKey:\s*'([^']+)'", s))                # 문서 창 크기
        keys.discard("__archive__")                                           # 저장값 이름이 아닌 상수 (파일 화면 '오래된 폴더')
        self.assertGreater(len(keys), 20)
        missed = sorted(k for k in keys if not k.startswith("desk.link.") and not window.handoff_key(k))
        self.assertEqual(missed, [], "새 저장값 이름은 'desk.' 로 시작하게 (웹 화면으로 넘어가도록)")


class ShowUiTests(unittest.TestCase):
    def run_show(self, state, focus, windows):
        calls = []
        result = window.show_ui(8770, "d", True, fetch=lambda port: state, focus=lambda: focus,
                                opener=lambda *a: calls.append(a) or "window", is_windows=windows)
        return result, calls

    def test_open_screen_is_brought_to_front_not_reopened(self):
        self.assertEqual(self.run_show({"open": True}, True, True), ("focused", []))

    def test_open_but_window_not_found(self):
        result, calls = self.run_show({"open": True}, False, True)
        self.assertEqual((result, len(calls)), ("window", 1))           # 윈도우: 못 찾으면 새로 엶
        self.assertEqual(self.run_show({"open": True}, False, False), ("already-open", []))   # 개발용: 다시 열지 않음

    def test_not_open_or_unknown_opens_new(self):
        for state in ({"open": False}, None):
            result, calls = self.run_show(state, True, True)
            self.assertEqual((result, len(calls)), ("window", 1))


class LauncherAndUpdaterTests(unittest.TestCase):
    def test_update_restart_does_not_open_a_second_window(self):
        self.assertNotIn("--no-browser", updater.build_script("C:/d", 1, ["u"]))                      # 켤 때 업데이트는 화면을 엶
        s = updater.build_script("C:/d", 1, ["u"], open_browser=False)                                # 화면에서 업데이트하면 열려 있던 화면이 새로 고침
        self.assertIn("'--no-update-check --no-browser'", s)


class ServerUiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_client_header_claim_bye_and_state(self):
        self.req("POST", "/api/ui/bye", {"id": CID_A})
        self.req("POST", "/api/ui/bye", {"id": CID_B})
        st, s = self.req("GET", "/api/state", headers={"X-Desk-Client": CID_A})      # 신호만으로 '열려 있음'
        self.assertEqual((st, s["ui"]["open"], s["ui"]["active"]), (200, True, None))
        self.assertEqual(self.req("POST", "/api/ui/claim", {"id": CID_A})[1]["active"], CID_A)
        self.assertEqual(self.req("POST", "/api/ui/claim", {"id": CID_B})[1]["active"], CID_B)   # 나중에 연 창이 이김
        self.assertEqual(self.req("GET", "/api/state", headers={"X-Desk-Client": CID_A})[1]["ui"]["active"], CID_B)
        self.assertEqual(self.req("POST", "/api/ui/bye", {"id": CID_B})[0], 200)
        self.assertIsNone(self.req("GET", "/api/ui")[1]["active"])
        self.req("POST", "/api/ui/bye", {"id": CID_A})
        self.assertFalse(self.req("GET", "/api/ui")[1]["open"])

    def test_bad_ids_and_token(self):
        self.assertEqual(self.req("POST", "/api/ui/claim", {"id": "x"})[0], 400)
        self.assertEqual(self.req("POST", "/api/ui/claim", {})[0], 400)
        self.assertEqual(self.req("POST", "/api/ui/bye", {"id": 5})[0], 400)
        self.assertEqual(self.req("GET", "/api/ui", token=False)[0], 401)
        # 이상한 번호의 머리글은 무시 (오류 없이 지나감)
        self.assertEqual(self.req("GET", "/api/state", headers={"X-Desk-Client": "../x"})[0], 200)

    def test_launcher_can_ask_a_running_desk(self):
        self.req("POST", "/api/ui/claim", {"id": CID_A})
        state = window.fetch_ui_state(self.port)                    # 화면을 열 때와 같은 방법으로 토큰을 받아 물어봄
        self.assertEqual((state["open"], state["active"]), (True, CID_A))
        self.req("POST", "/api/ui/bye", {"id": CID_A})
        self.assertFalse(window.fetch_ui_state(self.port)["open"])
        self.assertIsNone(window.fetch_ui_state(1))                  # 꺼져 있으면 None

    def test_app_window_setting(self):
        self.assertTrue(self.env.config["app_window"])               # 기본으로 전용 창
        self.assertEqual(self.req("PUT", "/api/settings", {"app_window": False})[0], 200)
        self.assertFalse(self.env.config["app_window"])
        self.assertEqual(self.req("PUT", "/api/settings", {"app_window": "예"})[0], 400)
        self.req("PUT", "/api/settings", {"app_window": True})

    def test_web_screen_setting_and_handoff(self):
        self.assertTrue(self.env.config["ui_web"])                   # 웹 게시 H4: 기본으로 웹 화면
        self.assertEqual(self.req("PUT", "/api/settings", {"ui_web": False})[0], 200)
        self.assertFalse(self.env.config["ui_web"])
        self.req("PUT", "/api/settings", {"ui_web": True})
        # PC 화면이 맡긴 저장값을 웹 화면이 한 번 꺼냄 (토큰 필요)
        st, r = self.req("POST", "/api/ui/handoff", {"items": {"desk.cal.mode": "week", "desk.link.port": "1"}})
        self.assertEqual((st, r["count"]), (200, 1))
        self.assertEqual(self.req("GET", "/api/ui/handoff", token=False)[0], 401)
        self.assertEqual(self.req("GET", "/api/ui/handoff")[1], {"items": {"desk.cal.mode": "week"}})
        self.assertEqual(self.req("GET", "/api/ui/handoff")[1], {"items": {}})


if __name__ == "__main__":
    unittest.main()
