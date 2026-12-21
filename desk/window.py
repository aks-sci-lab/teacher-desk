"""업무 데스크 화면을 '전용 창' 하나로 열기 (0.5.43).

- 주소창 없는 전용 창(크롬, 없으면 엣지의 --app)으로 열면, 다른 브라우저 창을 닫을 때 같이 닫히지 않습니다.
- 화면이 이미 열려 있으면 새로 열지 않고 그 창을 앞으로 가져옵니다 (윈도우). 못 찾으면 새로 엽니다.
- 열려 있는 화면은 서버가 압니다: 화면이 몇 초마다 보내는 신호(X-Desk-Client)로 확인하고, 창이 닫힐 때 알려 줍니다.
- 그래도 두 화면이 열리면 나중에 연 화면이 이기고, 먼저 열린 화면에는 안내가 덮입니다 (화면 쪽 web/js/singleton.js).
- 웹 게시 H4: 설정 '웹 화면으로 열기'(ui_web, 기본 켬)이면 도우미의 /open 으로 열어 공식 웹 주소의 같은 판 화면을 씀.
  그 판 화면이 웹에 없거나 인터넷이 안 되면(3초 안에 답 없음) 지금처럼 PC 화면. 처음 한 번은 PC 화면의 칸 크기 등
  브라우저 저장값을 웹 화면으로 넘겨주고 감(?to-web=1 → /api/ui/handoff, 이 PC 안에서만).
"""

import json
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

from . import webhost

WINDOW_TITLE = "교사 업무 데스크"   # web/index.html 의 <title> 과 같아야 앞으로 가져올 수 있음
# 창을 가려 두면 브라우저가 신호를 1분에 한 번으로 줄이므로 넉넉히 (창이 닫힐 때는 바로 알려 줌)
ALIVE_SECONDS = 180
CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
WEB_CHECK_SECONDS = 3            # 웹 화면이 있는지 이만큼만 기다리고, 답이 없으면 PC 화면
# 업무 데스크가 스스로 여는 웹 화면 주소: home=1 이면 화면이 '이 브라우저가 업무 데스크 창(교육과정·채점 자료가 있는 곳)'을 기억
HOME_OPEN = webhost.OPEN_PATH + "?home=1"
MOVED_MARK = "web-moved"         # 이 파일이 있으면 PC 화면 저장값을 이미 웹 화면으로 넘겨준 것
HANDOFF_MAX = 1_000_000          # 넘겨줄 저장값 전체 크기 상한 (글자 수)
# 넘겨줄 저장값은 데스크 화면 것만: 'desk.' 로 시작(desk.link.* 빼고) + 옛 이름 몇 개.
# 같은 주소를 쓰는 교육과정 앱(교사 로그인·작업 자료) 등은 넘기지 않음. web/js/desk-link.js HANDOFF_OLD_KEYS 와 같게.
HANDOFF_OLD_KEYS = ("hwpAutoSave", "hwpShrinkPictures", "td-hwp-shelf", "td-hwp-shelf-list", "td.brief.notesOpen",
                    "td-mpop-pos", "td-mpop-pos-size", "td-mrel-open")


def handoff_key(k):
    """처음 웹 화면으로 넘겨줘도 되는 저장값 이름인지 (데스크 화면 것만)."""
    if not isinstance(k, str) or not 0 < len(k) <= 200 or k.startswith("desk.link."):
        return False
    return k.startswith("desk.") or k in HANDOFF_OLD_KEYS


class UiTracker:
    """지금 열려 있는 업무 데스크 화면들과, 그중 '쓰는 화면'(가장 나중에 연 화면)."""

    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.lock = threading.Lock()
        self.seen = {}
        self.active = None

    def touch(self, cid):
        with self.lock:
            self.seen[cid] = self.clock()

    def claim(self, cid):
        with self.lock:
            self.seen[cid] = self.clock()
            self.active = cid

    def bye(self, cid):
        with self.lock:
            self.seen.pop(cid, None)
            if self.active == cid:
                self.active = None

    def state(self):
        with self.lock:
            now = self.clock()
            for cid in [c for c, t in self.seen.items() if now - t > ALIVE_SECONDS]:
                del self.seen[cid]
            if self.active not in self.seen:
                self.active = None
            return {"open": bool(self.seen), "active": self.active, "count": len(self.seen)}


class Handoff:
    """PC 화면 → 웹 화면으로 한 번 넘겨줄 브라우저 저장값(칸 크기·보기 방식 등). 메모리에만, 한 번 꺼내면 지움."""

    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.lock = threading.Lock()
        self.items, self.at = None, 0.0

    @staticmethod
    def clean(items):
        out, size = {}, 0
        if not isinstance(items, dict):
            return out
        for k, v in items.items():
            if not (handoff_key(k) and isinstance(v, str)):
                continue
            size += len(k) + len(v)
            if size > HANDOFF_MAX:
                break
            out[k] = v
        return out

    def put(self, items):
        with self.lock:
            self.items, self.at = self.clean(items), self.clock()
            return len(self.items)

    def take(self):
        with self.lock:
            items = self.items if self.items is not None and self.clock() - self.at < 600 else None   # 10분 안에만
            self.items = None
            return items or {}


# ---------------------------------------------------------------- 전용 창
def _candidates():
    env = os.environ.get
    roots = [env("ProgramFiles(x86)"), env("ProgramFiles"), env("LOCALAPPDATA")]
    out = []
    for root in filter(None, roots):   # 0.6.180 크롬 먼저 (선생님 요청)
        out.append(Path(root) / "Google" / "Chrome" / "Application" / "chrome.exe")
    for root in filter(None, roots):   # 크롬이 없으면 윈도우에 기본으로 있는 엣지
        out.append(Path(root) / "Microsoft" / "Edge" / "Application" / "msedge.exe")
    return out


def find_browser():
    """전용 창으로 열 수 있는 브라우저(크롬, 없으면 엣지) 실행 파일. 없으면 None."""
    for p in _candidates():
        if p.is_file():
            return str(p)
    for name in ("google-chrome", "chrome", "chromium", "chromium-browser", "msedge", "microsoft-edge"):
        found = shutil.which(name)
        if found:
            return found
    return None


def is_edge(exe):
    return "edge" in Path(exe).name.lower()


def profile_dir(exe, data_dir):
    """전용 창 설정 폴더. 브라우저마다 따로 (엣지는 예전 그대로 data/app-window, 크롬은 data/app-window-chrome).
    한 폴더를 두 브라우저가 번갈아 쓰면 서로 설정 파일을 덮어써 망가질 수 있음."""
    return Path(data_dir) / ("app-window" if is_edge(exe) else "app-window-chrome")


# 화면이 브라우저 안에 저장한 자료: 평가 채점 앱(IndexedDB 'essay-grader')·교육과정 앱 자료, 화면 설정(localStorage).
# 브라우저 고유 파일(Preferences·Local State·쿠키·방문 기록)은 옮기지 않음.
WEB_STORAGE = ("Local Storage", "IndexedDB", "WebStorage", "QuotaManager", "QuotaManager-journal", "File System")


def carry_web_storage(src, dst):
    """0.6.180 엣지 전용 창에 쌓인 화면 자료를 새 크롬 전용 창 폴더로 한 번 복사 (원본은 그대로 둠).
    잠금 파일(LOCK)은 빼고, 복사하다 실패한 항목은 반쯤 복사된 것을 지움 (망가진 자료보다 빈 자료가 나음).
    복사한 항목 이름 목록을 돌려줌."""
    src_d, dst_d = Path(src) / "Default", Path(dst) / "Default"
    done = []
    if not src_d.is_dir():
        return done
    for name in WEB_STORAGE:
        s, d = src_d / name, dst_d / name
        if not s.exists() or d.exists():
            continue
        try:
            dst_d.mkdir(parents=True, exist_ok=True)
            if s.is_dir():
                shutil.copytree(s, d, ignore=shutil.ignore_patterns("LOCK"))
            else:
                shutil.copy2(s, d)
            done.append(name)
        except OSError:
            if d.is_dir():
                shutil.rmtree(d, ignore_errors=True)
            elif d.exists():
                try:
                    d.unlink()
                except OSError:
                    pass
    return done


# 0.6.39 전용 창을 가볍게: 학교 PC 전용 창 설정 폴더에 엣지 동기화로 확장 프로그램 15개·엣지 부품이 받아져
# 588MB 넘게 차지했음. 업무 데스크 화면에는 확장·동기화·부품 받기가 필요 없음 (선생님 평소 브라우저는 그대로).
LIGHT_FLAGS = ["--disable-extensions", "--disable-sync", "--disable-component-update",
               "--disable-background-networking", "--disable-default-apps"]


def app_command(exe, url, profile):
    """전용 창 실행 명령. 전용 설정 폴더를 따로 써서 다른 브라우저 창과 완전히 따로 돈다."""
    return [exe, f"--app={url}", f"--user-data-dir={profile}", "--no-first-run",
            "--no-default-browser-check", *LIGHT_FLAGS, "--window-size=1380,880"]


WEB_MARK = "desk-link-gate"       # web/js/boot.js 안에 늘 있는 낱말 (지킴이 tests/test_window.py)


def web_ready(timeout=WEB_CHECK_SECONDS, urlopen=urllib.request.urlopen):
    """공식 웹 주소에 이 판 화면이 올라가 있고 인터넷이 되는지 (학생 정보 없이 화면 파일 하나만 물어봄).
    받은 내용에 우리 화면의 표식이 있어야 함 — 학교 망 차단 안내 페이지도 '200 정상'으로 오므로 번호만 보면 빈 화면이 뜸."""
    url = f"{webhost.OFFICIAL_ORIGIN}{webhost.hosted_path()}js/boot.js"
    req = urllib.request.Request(url, headers={"User-Agent": "teacher-desk"})
    try:
        with urlopen(req, timeout=timeout) as r:
            if not 200 <= getattr(r, "status", 200) < 300:
                return False
            return WEB_MARK in r.read(200_000).decode("utf-8", "ignore")
    except (OSError, ValueError):
        return False


def start_url(port, mark_dir, web=False, ready=web_ready):
    """화면을 열 주소. 웹 화면이면 도우미의 /open(처음 한 번은 PC 화면을 거쳐 저장값 넘겨주기), 아니면 PC 화면."""
    base = f"http://127.0.0.1:{port}"
    if not web or not ready():
        return base + "/"
    mark = Path(mark_dir) / MOVED_MARK
    if mark.exists():
        return base + HOME_OPEN
    try:
        mark.parent.mkdir(parents=True, exist_ok=True)
        mark.write_text("PC 화면 저장값을 웹 화면으로 넘겨줌 (웹 게시 H4)\n", encoding="utf-8")
    except OSError:
        return base + HOME_OPEN
    return base + "/?to-web=1"


def open_ui(port, data_dir, app_window=True, web=False, ready=web_ready):
    """업무 데스크 화면을 새로 엶. 'window'(전용 창) 또는 'tab'(기본 브라우저 새 탭)을 돌려줌."""
    exe = find_browser() if app_window else None
    url = None
    if exe:
        profile = profile_dir(exe, data_dir)
        if not is_edge(exe) and not profile.exists():   # 크롬 전용 창을 처음 열 때 엣지 쪽 자료를 가져옴
            carry_web_storage(Path(data_dir) / "app-window", profile)
        profile.mkdir(parents=True, exist_ok=True)
        url = start_url(port, profile, web, ready)
        flags = 0
        if os.name == "nt":
            flags = subprocess.CREATE_NEW_PROCESS_GROUP | getattr(subprocess, "DETACHED_PROCESS", 0)
        try:
            subprocess.Popen(app_command(exe, url, profile), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, creationflags=flags, close_fds=True)
            return "window"
        except OSError:
            pass   # 못 열면 기본 브라우저로
    webbrowser.open(url or start_url(port, data_dir, web, ready))
    return "tab"


PAGE_URL_RE = re.compile(r"^https?://[^\s\x00-\x1f\x7f\"<>\\^`{|}]{1,490}\Z", re.I)


def open_normal(url, find=find_browser, popen=subprocess.Popen, web=webbrowser.open):
    """주소를 선생님 평소 크롬(확장·쇼핑 로그인이 있는 창)의 새 탭으로 엶 (품의 바구니 출처 칩, 2026-12-09).
    업무 데스크 전용 창은 따로 만든 크롬 설정 폴더라 확장이 없으므로 --user-data-dir 없이 크롬을 부름.
    크롬이 없으면(엣지만) 기본 브라우저로. http(s) 주소만 열고, 열었으면 True."""
    if not isinstance(url, str) or not PAGE_URL_RE.match(url):
        return False
    exe = find()
    if exe and not is_edge(exe):
        flags = 0
        if os.name == "nt":
            flags = subprocess.CREATE_NEW_PROCESS_GROUP | getattr(subprocess, "DETACHED_PROCESS", 0)
        try:
            popen([exe, url], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                  creationflags=flags, close_fds=True)
            return True
        except OSError:
            pass
    return bool(web(url))


def focus_window(title=WINDOW_TITLE):
    """윈도우: 제목에 title 이 든 창(전용 창 또는 브라우저 탭)을 앞으로 가져옴. 찾아서 가져왔으면 True."""
    if os.name != "nt":
        return False
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    proc_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    found = []

    def visit(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        n = user32.GetWindowTextLengthW(hwnd)
        if not n:
            return True
        text = ctypes.create_unicode_buffer(n + 1)
        user32.GetWindowTextW(hwnd, text, n + 1)
        if title not in text.value:
            return True
        cls = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, cls, 256)
        if "Console" in cls.value or "CASCADIA" in cls.value:   # start-desk.bat 이 열었던 검은 창은 제외
            return True
        found.append(hwnd)
        return True

    user32.EnumWindows(proc_type(visit), 0)
    if not found:
        return False
    hwnd = found[0]
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, 9)   # SW_RESTORE
    user32.keybd_event(0x12, 0, 0, 0)   # Alt 를 한 번 눌러야 윈도우가 앞으로 가져오기를 허락함
    user32.keybd_event(0x12, 0, 2, 0)
    user32.SetForegroundWindow(hwnd)
    return True


def fetch_ui_state(port):
    """이미 켜진 업무 데스크에 지금 열린 화면이 있는지 물어봄 (화면을 열 때와 같은 방법으로 토큰을 받음). 실패하면 None."""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    base = f"http://127.0.0.1:{port}"
    try:
        with opener.open(base + "/", timeout=2) as r:
            m = re.search(rb'name="desk-token" content="([^"]+)"', r.read(100000))
        if not m:
            return None
        req = urllib.request.Request(base + "/api/ui", headers={"X-Desk-Token": m.group(1).decode()})
        with opener.open(req, timeout=2) as r:
            return json.loads(r.read().decode("utf-8"))
    except (OSError, ValueError):
        return None


def show_ui(port, data_dir, app_window=True, web=False, *, fetch=fetch_ui_state, focus=focus_window, opener=open_ui,
            is_windows=os.name == "nt"):
    """켜져 있는 업무 데스크의 화면을 보여 줌. 'focused'(열려 있는 창을 앞으로) · 'already-open'(개발용: 이미 열려 있음) ·
    'window'/'tab'(새로 열었음)."""
    state = fetch(port)
    if state and state.get("open"):
        if focus():
            return "focused"
        if not is_windows:
            return "already-open"
        # 열려 있다는 신호는 있는데 창을 못 찾으면(브라우저가 갑자기 꺼진 경우 등) 새로 엶
    return opener(port, data_dir, app_window, web)
