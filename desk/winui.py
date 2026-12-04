"""윈도우 창 다루기 (쿨메신저 쪽지 보내기용, 0.6.5).

파이썬 표준 라이브러리(ctypes)로 윈도우 기본 기능만 씁니다. 하는 일:
- 창 찾기(창 종류 이름·컨트롤 번호), 창 글 읽기·넣기
- 창에 신호만 보내 누르기·글 넣기 (0.6.110, 아래 '창을 앞으로 가져오지 않고 조작') — 쿨메신저 쪽지·첨부는 이것만 씀
- (예전 방식, 지금 쿨메신저에는 안 씀) 진짜 마우스 클릭·키 입력(SendInput)·클립보드
- 다른 프로그램(쿨메신저, 32비트)의 목록·조직도 글 읽기 (LVM_GETITEMTEXT·TVM_GETITEM)

윈도우가 아니면 Unsupported 를 냅니다. 화면이 잠겨 있으면 클릭·입력이 막히므로 먼저 확인합니다.
"""

import ctypes
import os
import struct
import time

IS_WINDOWS = os.name == "nt"


class Unsupported(Exception):
    pass


WM_SETTEXT, WM_GETTEXT, WM_GETTEXTLENGTH = 0x000C, 0x000D, 0x000E
GW_OWNER = 4
GWL_STYLE = -16
WS_VISIBLE, WS_DISABLED = 0x10000000, 0x08000000
INPUT_MOUSE, INPUT_KEYBOARD = 0, 1
KEYEVENTF_KEYUP, KEYEVENTF_UNICODE = 0x0002, 0x0004
MOUSEEVENTF_MOVE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP = 0x0001, 0x0002, 0x0004
MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_VIRTUALDESK = 0x8000, 0x4000
VK_CONTROL, VK_RETURN, VK_MENU = 0x11, 0x0D, 0x12
CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002
PROCESS_VM = 0x0008 | 0x0010 | 0x0020 | 0x0400   # VM_OPERATION | VM_READ | VM_WRITE | QUERY_INFORMATION
MEM_COMMIT_RESERVE, MEM_RELEASE, PAGE_READWRITE = 0x3000, 0x8000, 0x04
LVM_GETITEMCOUNT, LVM_GETITEMTEXTW = 0x1004, 0x1073
TVM_GETNEXTITEM, TVM_GETITEMW, TVM_ENSUREVISIBLE, TVM_GETITEMRECT, TVM_EXPAND = 0x110A, 0x113E, 0x1114, 0x1104, 0x1102
TVGN_ROOT, TVGN_NEXT, TVGN_CHILD = 0, 1, 4
TVIF_TEXT, TVE_EXPAND = 0x0001, 0x0002
SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN = 76, 77, 78, 79

if IS_WINDOWS:
    from ctypes import wintypes

    user32 = ctypes.WinDLL("user32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    ULONG_PTR = ctypes.c_size_t

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                    ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                    ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]

    class HARDWAREINPUT(ctypes.Structure):
        _fields_ = [("uMsg", wintypes.DWORD), ("wParamL", wintypes.WORD), ("wParamH", wintypes.WORD)]

    class _INPUTUNION(ctypes.Union):
        _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("hi", HARDWAREINPUT)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("u", _INPUTUNION)]

    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user32.SendMessageW.restype = ctypes.c_ssize_t
    user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, ctypes.c_size_t, ctypes.c_ssize_t]
    user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    user32.GetDlgItem.restype = wintypes.HWND
    user32.GetDlgItem.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.GetWindow.restype = wintypes.HWND
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.GetParent.restype = wintypes.HWND
    user32.GetWindowLongW.restype = wintypes.LONG
    user32.GetClipboardData.restype = wintypes.HANDLE
    user32.SetClipboardData.restype = wintypes.HANDLE
    user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    user32.OpenInputDesktop.restype = wintypes.HANDLE
    kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
    kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.VirtualAllocEx.restype = ctypes.c_void_p
    kernel32.VirtualAllocEx.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.c_size_t, wintypes.DWORD, wintypes.DWORD]
    kernel32.VirtualFreeEx.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.c_size_t, wintypes.DWORD]
    kernel32.WriteProcessMemory.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t,
                                            ctypes.POINTER(ctypes.c_size_t)]
    kernel32.ReadProcessMemory.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t,
                                           ctypes.POINTER(ctypes.c_size_t)]
    kernel32.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR,
                                                    ctypes.POINTER(wintypes.DWORD)]
    user32.GetWindow.argtypes = [wintypes.HWND, wintypes.UINT]
    kernel32.K32EnumProcesses.argtypes = [ctypes.POINTER(wintypes.DWORD), wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]


def need_windows():
    if not IS_WINDOWS:
        raise Unsupported("윈도우에서만 할 수 있습니다.")


# ---- 창 찾기 ----
def class_name(hwnd):
    buf = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, buf, 256)
    return buf.value


def text(hwnd):
    """창 글 (다른 프로그램의 창도 WM_GETTEXT 로)."""
    n = user32.SendMessageW(hwnd, WM_GETTEXTLENGTH, 0, 0)
    if n <= 0:
        return ""
    buf = ctypes.create_unicode_buffer(n + 2)
    user32.SendMessageW(hwnd, WM_GETTEXT, n + 1, ctypes.addressof(buf))
    return buf.value


def set_text(hwnd, value):
    buf = ctypes.create_unicode_buffer(value)
    user32.SendMessageW(hwnd, WM_SETTEXT, 0, ctypes.addressof(buf))
    return text(hwnd) == value


def pid_of(hwnd):
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def exe_path(pid):
    """프로그램 실행 파일의 전체 경로 (읽기만, 못 알아내면 '')."""
    h = kernel32.OpenProcess(0x1000, False, pid)   # PROCESS_QUERY_LIMITED_INFORMATION
    if not h:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(1024)
        size = wintypes.DWORD(1024)
        if kernel32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
            return buf.value
        return ""
    finally:
        kernel32.CloseHandle(h)


def exe_of(pid):
    return os.path.basename(exe_path(pid))


def ctrl_id(hwnd):
    """창의 컨트롤 번호 (쿨메신저 단추 번호 점검용, 0.6.106)."""
    return user32.GetDlgCtrlID(hwnd)


def processes(exe_name):
    """exe_name 으로 켜져 있는 프로세스 [(번호, 전체 경로)] — 이 PC 의 프로세스 목록을 읽기만 함 (0.6.108)."""
    need_windows()
    n = 4096
    while True:
        arr = (wintypes.DWORD * n)()
        got = wintypes.DWORD()
        if not kernel32.K32EnumProcesses(arr, ctypes.sizeof(arr), ctypes.byref(got)):
            return []
        count = got.value // ctypes.sizeof(wintypes.DWORD)
        if count < n:
            break
        n *= 2
    out = []
    for pid in arr[:count]:
        if pid:
            path = exe_path(pid)
            if path and os.path.basename(path).lower() == exe_name.lower():
                out.append((pid, path))
    return out


WM_COMMAND = 0x0111


def post_command(hwnd, command_id):
    """창에 메뉴 명령(WM_COMMAND)을 보내기만 함 (메뉴에서 그 항목을 고른 것과 같음)."""
    return bool(hwnd) and bool(user32.PostMessageW(hwnd, WM_COMMAND, command_id, 0))


def owner(hwnd):
    """창의 주인 창 (GW_OWNER, 없으면 None)."""
    return user32.GetWindow(hwnd, GW_OWNER) or None


def post_close(hwnd):
    """창에 '닫아 주세요'(WM_CLOSE) 를 보내기만 함 (그 프로그램이 스스로 닫음, 강제로 끝내지 않음)."""
    return close_window(hwnd)


def top_windows(exe_name, visible_only=True):
    """exe_name 프로그램의 (보이는) 최상위 창들."""
    need_windows()
    found, exes = [], {}

    def visit(hwnd, _):
        if not visible_only or user32.IsWindowVisible(hwnd):
            pid = pid_of(hwnd)
            if pid not in exes:
                exes[pid] = exe_of(pid).lower()
            if exes[pid] == exe_name.lower():
                found.append(hwnd)
        return True

    user32.EnumWindows(WNDENUMPROC(visit), 0)
    return found


def children(hwnd):
    out = []

    def visit(h, _):
        out.append(h)
        return True

    user32.EnumChildWindows(hwnd, WNDENUMPROC(visit), 0)
    return out


def item(hwnd, ctrl_id):
    """컨트롤 번호로 바로 아래 자식 찾기, 없으면 손자까지."""
    h = user32.GetDlgItem(hwnd, ctrl_id)
    if h:
        return h
    for c in children(hwnd):
        if user32.GetDlgCtrlID(c) == ctrl_id:
            return c
    return None


def is_visible(hwnd):
    return bool(hwnd) and bool(user32.IsWindowVisible(hwnd))


WM_CLOSE = 0x0010


def close_window(hwnd):
    """창의 X 를 누른 것과 같음 (WM_CLOSE 를 보내기만 하고 기다리지 않음)."""
    return bool(hwnd) and bool(user32.PostMessageW(hwnd, WM_CLOSE, 0, 0))


def is_window(hwnd):
    return bool(hwnd) and bool(user32.IsWindow(hwnd))


def rect(hwnd):
    r = wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return r.left, r.top, r.right, r.bottom


# ---- 화면 잠금 ----
def screen_locked():
    """화면이 잠겼으면(입력 데스크톱이 'Default' 가 아니면) True."""
    if not IS_WINDOWS:
        return False
    h = user32.OpenInputDesktop(0, False, 0x0001)   # DESKTOP_READOBJECTS
    if not h:
        return True
    try:
        buf = ctypes.create_unicode_buffer(256)
        need = wintypes.DWORD()
        user32.GetUserObjectInformationW(h, 2, buf, ctypes.sizeof(buf), ctypes.byref(need))   # UOI_NAME
        return buf.value.lower() != "default"
    finally:
        user32.CloseDesktop(h)


def idle_seconds():
    """선생님이 마지막으로 마우스·키보드를 쓴 뒤 지난 초 (윈도우가 아니면 아주 큰 값)."""
    if not IS_WINDOWS:
        return 1e9

    class LASTINPUTINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.UINT), ("dwTime", wintypes.DWORD)]

    info = LASTINPUTINFO(ctypes.sizeof(LASTINPUTINFO), 0)
    if not user32.GetLastInputInfo(ctypes.byref(info)):
        return 0.0
    now = kernel32.GetTickCount() & 0xFFFFFFFF
    return ((now - info.dwTime) & 0xFFFFFFFF) / 1000.0   # 49일마다 0 으로 돌아가는 값이라 차이만 씀


def wake_screen():
    """모니터가 꺼졌거나 화면 보호기가 돌면 깨움 (화면 켜기 알림 + 마우스를 0칸 움직임). 잠금을 풀지는 않음 —
    암호를 거는 화면 보호기였으면 깨운 뒤 잠금 화면이 되므로, 부르는 쪽이 screen_locked() 를 다시 봄 (0.6.28)."""
    if not IS_WINDOWS:
        return
    try:
        kernel32.SetThreadExecutionState(0x00000002 | 0x00000001)   # ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED (한 번만)
    except (AttributeError, OSError):
        pass
    _send([_mouse(MOUSEEVENTF_MOVE, 0, 0)])


# ---- 앞으로 가져오기·입력 ----
def bring_front(hwnd, wait=0.3):
    if user32.IsIconic(hwnd) or not user32.IsWindowVisible(hwnd):
        user32.ShowWindow(hwnd, 9)   # SW_RESTORE (트레이로 숨긴 창도 다시 띄움)
    if user32.GetForegroundWindow() != hwnd:
        user32.keybd_event(VK_MENU, 0, 0, 0)    # Alt 를 한 번 눌러야 윈도우가 앞으로 가져오기를 허락함
        user32.keybd_event(VK_MENU, 0, 2, 0)
        user32.SetForegroundWindow(hwnd)
    time.sleep(wait)
    if user32.GetForegroundWindow() != hwnd:   # 안 되면 맨 앞 창의 입력에 잠깐 붙어서 다시
        me = kernel32.GetCurrentThreadId()
        fg = user32.GetForegroundWindow()
        # 맨 앞 창이 없을 때(모니터 꺼짐·화면 보호기 뒤에 흔함)는 쿨메신저 창 자신의 입력에 붙음 (0.6.28)
        other = user32.GetWindowThreadProcessId(fg if fg else hwnd, None)
        if other and other != me and user32.AttachThreadInput(me, other, True):
            try:
                user32.BringWindowToTop(hwnd)
                user32.SetForegroundWindow(hwnd)
            finally:
                user32.AttachThreadInput(me, other, False)
            time.sleep(wait)
    if user32.GetForegroundWindow() != hwnd:   # 작업 전환(Alt+Tab)과 같은 길
        try:
            user32.SwitchToThisWindow(hwnd, True)
        except AttributeError:
            pass
        time.sleep(wait)
    if user32.GetForegroundWindow() != hwnd:   # 마지막 방법: 맨 위로 올린 뒤 빈 곳을 진짜로 한 번 클릭 (0.6.28)
        raise_and_click(hwnd, wait)
    return user32.GetForegroundWindow() == hwnd


WM_NCHITTEST, HTCLIENT, HTCAPTION = 0x0084, 1, 2
HWND_TOPMOST, HWND_NOTOPMOST = -1, -2
SWP_NOSIZE, SWP_NOMOVE, SWP_SHOWWINDOW = 0x0001, 0x0002, 0x0040


def safe_spot(hwnd):
    """창 안에서 눌러도 아무 일 없는 점: 제목 줄(HTCAPTION)을 먼저, 없으면 단추·글칸이 없는 빈 바탕(그 창 자신, HTCLIENT).
    그 점에 다른 창이 덮여 있으면 고르지 않음."""
    left, top, right, bottom = rect(hwnd)
    w, h = right - left, bottom - top
    if w < 40 or h < 40:
        return None
    user32.WindowFromPoint.restype = wintypes.HWND
    user32.WindowFromPoint.argtypes = [wintypes.POINT]
    caption = [(left + int(w * fx), top + dy) for dy in (6, 12, 20) for fx in (0.35, 0.5, 0.65, 0.2, 0.8)]
    grid = [(left + int(w * fx), top + int(h * fy)) for fy in (0.95, 0.5, 0.75, 0.25) for fx in (0.5, 0.25, 0.75, 0.05, 0.95)]
    for points, want in ((caption, HTCAPTION), (grid, HTCLIENT)):
        for x, y in points:
            if user32.WindowFromPoint(wintypes.POINT(x, y)) != hwnd:
                continue
            hit = user32.SendMessageW(hwnd, WM_NCHITTEST, 0, ((y & 0xFFFF) << 16) | (x & 0xFFFF))
            if hit == want:
                return x, y
    return None


def raise_and_click(hwnd, wait=0.3):
    """윈도우가 다른 프로그램의 '앞으로 가져오기'를 막을 때(선생님이 다른 창을 쓰는 중 등): 창을 맨 위 층으로 올렸다 되돌려
    화면 맨 위에 보이게 하고, 눌러도 아무 일 없는 곳을 진짜 마우스로 한 번 눌러 활성화. 사람이 누른 것과 같아 윈도우가 허락함."""
    flags = SWP_NOSIZE | SWP_NOMOVE | SWP_SHOWWINDOW
    user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                    ctypes.c_int, wintypes.UINT]
    user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags)
    user32.SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, flags)   # 늘 맨 위 창으로 남기지 않음 (보통 창 중 맨 위)
    time.sleep(wait)
    spot = safe_spot(hwnd)
    if not spot:
        return False
    click_at(*spot)
    time.sleep(wait)
    return user32.GetForegroundWindow() == hwnd


def _send(inputs):
    arr = (INPUT * len(inputs))(*inputs)
    return user32.SendInput(len(inputs), arr, ctypes.sizeof(INPUT)) == len(inputs)


def _mouse(flags, x=0, y=0):
    return INPUT(type=INPUT_MOUSE, u=_INPUTUNION(mi=MOUSEINPUT(x, y, 0, flags, 0, 0)))


def _key(vk=0, scan=0, flags=0):
    return INPUT(type=INPUT_KEYBOARD, u=_INPUTUNION(ki=KEYBDINPUT(vk, scan, flags, 0, 0)))


def click_at(x, y, double=False):
    vx, vy = user32.GetSystemMetrics(SM_XVIRTUALSCREEN), user32.GetSystemMetrics(SM_YVIRTUALSCREEN)
    vw, vh = user32.GetSystemMetrics(SM_CXVIRTUALSCREEN), user32.GetSystemMetrics(SM_CYVIRTUALSCREEN)
    ax = int((x - vx) * 65535 / max(vw - 1, 1))
    ay = int((y - vy) * 65535 / max(vh - 1, 1))
    absf = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK
    seq = [_mouse(MOUSEEVENTF_MOVE | absf, ax, ay), _mouse(MOUSEEVENTF_LEFTDOWN | absf, ax, ay),
           _mouse(MOUSEEVENTF_LEFTUP | absf, ax, ay)]
    ok = _send(seq)
    if double:
        time.sleep(0.05)
        ok = _send(seq[1:]) and ok
    return ok


def click(hwnd, double=False):
    left, top, right, bottom = rect(hwnd)
    return click_at((left + right) // 2, (top + bottom) // 2, double)


def hotkey(*vks):
    downs = [_key(vk) for vk in vks]
    ups = [_key(vk, flags=KEYEVENTF_KEYUP) for vk in reversed(vks)]
    return _send(downs + ups)


def type_text(value):
    seq = []
    for b in struct.unpack(f"<{len(value.encode('utf-16-le')) // 2}H", value.encode("utf-16-le")):
        seq += [_key(0, b, KEYEVENTF_UNICODE), _key(0, b, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)]
    return _send(seq) if seq else True


# ---- 클립보드 ----
def _open_clipboard():
    for _ in range(20):
        if user32.OpenClipboard(None):
            return True
        time.sleep(0.05)
    return False


def get_clipboard_text():
    """지금 클립보드의 글 (글이 아니면 None)."""
    if not _open_clipboard():
        return None
    try:
        h = user32.GetClipboardData(CF_UNICODETEXT)
        if not h:
            return None
        p = kernel32.GlobalLock(h)
        try:
            return ctypes.wstring_at(p) if p else None
        finally:
            kernel32.GlobalUnlock(h)
    finally:
        user32.CloseClipboard()


def set_clipboard_text(value):
    if not _open_clipboard():
        return False
    try:
        user32.EmptyClipboard()
        if value is None:
            return True
        data = value.encode("utf-16-le") + b"\x00\x00"
        h = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
        p = kernel32.GlobalLock(h)
        ctypes.memmove(p, data, len(data))
        kernel32.GlobalUnlock(h)
        return bool(user32.SetClipboardData(CF_UNICODETEXT, h))
    finally:
        user32.CloseClipboard()


# ---- 다른 프로그램의 목록·조직도 읽기 (쿨메신저는 32비트) ----
class Remote:
    """다른 프로세스 안에 잠깐 메모리를 잡아 목록·트리 글을 받아 옴. with 로 쓰면 끝나고 돌려줌."""

    SIZE = 8192

    def __init__(self, hwnd):
        self.h = kernel32.OpenProcess(PROCESS_VM, False, pid_of(hwnd))
        if not self.h:
            raise Unsupported("쿨메신저 창을 읽을 권한이 없습니다 (관리자 권한으로 켜져 있으면 안 됨).")
        self.base = kernel32.VirtualAllocEx(self.h, None, self.SIZE, MEM_COMMIT_RESERVE, PAGE_READWRITE)
        if not self.base or self.base >= 0xFFFFFFFF:
            self.close()
            raise Unsupported("쿨메신저 창 글을 읽을 자리를 잡지 못했습니다.")

    def write(self, offset, data):
        n = ctypes.c_size_t()
        kernel32.WriteProcessMemory(self.h, self.base + offset, data, len(data), ctypes.byref(n))

    def read(self, offset, size):
        buf = ctypes.create_string_buffer(size)
        n = ctypes.c_size_t()
        kernel32.ReadProcessMemory(self.h, self.base + offset, buf, size, ctypes.byref(n))
        return buf.raw[:n.value]

    def close(self):
        if self.h:
            if getattr(self, "base", None):
                kernel32.VirtualFreeEx(self.h, self.base, 0, MEM_RELEASE)
            kernel32.CloseHandle(self.h)
            self.h = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def wtext(self, offset, chars):
        raw = self.read(offset, chars * 2)
        return raw.decode("utf-16-le", "replace").split("\x00", 1)[0]


TEXT_AT, TEXT_CHARS = 1024, 2048


def list_rows(hwnd, columns=4, limit=200):
    """ListView(32비트 프로세스) 앞쪽 limit 줄의 글 [[열1, 열2, …], …]."""
    count = user32.SendMessageW(hwnd, LVM_GETITEMCOUNT, 0, 0)
    rows = []
    with Remote(hwnd) as r:
        for i in range(min(count, limit)):
            row = []
            for col in range(columns):
                # LVITEMW (32비트): mask, iItem, iSubItem, state, stateMask, pszText, cchTextMax, ...
                lv = struct.pack("<IiiIIIi", 0x0001, i, col, 0, 0, r.base + TEXT_AT, TEXT_CHARS) + b"\x00" * 32
                r.write(0, lv)
                r.write(TEXT_AT, b"\x00\x00")
                user32.SendMessageW(hwnd, LVM_GETITEMTEXTW, i, r.base)
                row.append(r.wtext(TEXT_AT, TEXT_CHARS))
            rows.append(row)
    return rows


def tree_items(hwnd, expand=False, limit=5000):
    """TreeView(32비트 프로세스) 항목 [(핸들, 글, 깊이)] (펼쳐진 것만, expand 면 펼치며)."""
    out = []
    with Remote(hwnd) as r:
        def label(h):
            # TVITEMW (32비트): mask, hItem, state, stateMask, pszText, cchTextMax, ...
            tv = struct.pack("<IIIIIi", TVIF_TEXT, h, 0, 0, r.base + TEXT_AT, TEXT_CHARS) + b"\x00" * 24
            r.write(0, tv)
            r.write(TEXT_AT, b"\x00\x00")
            user32.SendMessageW(hwnd, TVM_GETITEMW, 0, r.base)
            return r.wtext(TEXT_AT, TEXT_CHARS)

        def walk(h, depth):
            while h and len(out) < limit:
                out.append((h, label(h), depth))
                if expand:
                    user32.SendMessageW(hwnd, TVM_EXPAND, TVE_EXPAND, h)
                child = user32.SendMessageW(hwnd, TVM_GETNEXTITEM, TVGN_CHILD, h)
                if child:
                    walk(child, depth + 1)
                h = user32.SendMessageW(hwnd, TVM_GETNEXTITEM, TVGN_NEXT, h)

        walk(user32.SendMessageW(hwnd, TVM_GETNEXTITEM, TVGN_ROOT, 0), 0)
    return out


def tree_item_center(hwnd, h):
    """트리 항목을 보이게 한 뒤 화면 좌표 가운데."""
    user32.SendMessageW(hwnd, TVM_ENSUREVISIBLE, 0, h)
    with Remote(hwnd) as r:
        r.write(0, struct.pack("<I", h) + b"\x00" * 12)   # RECT 첫 칸에 항목 핸들을 넣어 보냄
        if not user32.SendMessageW(hwnd, TVM_GETITEMRECT, 1, r.base):   # 1: 글자 부분만
            return None
        left, top, right, bottom = struct.unpack("<iiii", r.read(0, 16))
    pt = wintypes.POINT((left + right) // 2, (top + bottom) // 2)
    user32.ClientToScreen(hwnd, ctypes.byref(pt))
    return pt.x, pt.y


TVM_HITTEST = 0x1111


def foreground():
    return user32.GetForegroundWindow()


def center(hwnd):
    left, top, right, bottom = rect(hwnd)
    return (left + right) // 2, (top + bottom) // 2


def item_direct(hwnd, ctrl_id):
    """바로 아래 자식 중 컨트롤 번호가 ctrl_id 인 것."""
    return user32.GetDlgItem(hwnd, ctrl_id) or None


def window_at(pt, expect):
    """화면 점 pt 에 있는 창이 expect 이거나 그 안의 창이면 True (클릭이 엉뚱한 창에 가지 않게)."""
    user32.WindowFromPoint.restype = wintypes.HWND
    user32.WindowFromPoint.argtypes = [wintypes.POINT]
    h = user32.WindowFromPoint(wintypes.POINT(*pt))
    while h:
        if h == expect:
            return True
        h = user32.GetParent(h)
    return False


def tree_hit(tree, pt, handle):
    """화면 점 pt 가 조직도에서 바로 그 항목 위인지 (TVM_HITTEST)."""
    p = wintypes.POINT(*pt)
    user32.ScreenToClient(tree, ctypes.byref(p))
    with Remote(tree) as r:
        # TVHITTESTINFO (32비트): POINT pt, UINT flags, HTREEITEM hItem
        r.write(0, struct.pack("<iiII", p.x, p.y, 0, 0))
        hit = user32.SendMessageW(tree, TVM_HITTEST, 0, r.base)
        flags, got = struct.unpack("<II", r.read(8, 8))
    return bool(hit) and got == handle and bool(flags & 0x0046)   # TVHT_ONITEM (아이콘·글·상태)


LVM_ENSUREVISIBLE, LVM_GETITEMRECT = 0x1013, 0x100E


def list_item_center(lv, i):
    """ListView 의 i 번째 줄을 보이게 한 뒤 글 부분 가운데 화면 좌표 (32비트 프로세스)."""
    user32.SendMessageW(lv, LVM_ENSUREVISIBLE, i, 0)
    with Remote(lv) as r:
        r.write(0, struct.pack("<iiii", 2, 0, 0, 0))   # left 칸에 LVIR_LABEL
        if not user32.SendMessageW(lv, LVM_GETITEMRECT, i, r.base):
            return None
        left, top, right, bottom = struct.unpack("<iiii", r.read(0, 16))
    pt = wintypes.POINT((left + right) // 2, (top + bottom) // 2)
    user32.ClientToScreen(lv, ctypes.byref(pt))
    return pt.x, pt.y


def click_checked(hwnd, top):
    """hwnd 가운데를 진짜 마우스로 클릭 — 그 자리가 hwnd 이고 맨 앞 창이 top 일 때만. 눌렀으면 True."""
    if not hwnd or not bring_front(top):
        return False
    pt = center(hwnd)
    if not window_at(pt, hwnd) or foreground() != top:
        return False
    return click_at(*pt)


def registry_value(path, name):
    """HKEY_CURRENT_USER 아래 값 (없으면 None)."""
    if not IS_WINDOWS:
        return None
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path) as k:
            return winreg.QueryValueEx(k, name)[0]
    except OSError:
        return None


# ---- 창을 앞으로 가져오지 않고 조작 (0.6.110, 학교 PC 실측 2026-12-01) ----
# 쿨메신저 단추는 표준 Button(직접 그리는 모양)이라 부모 창에 '눌렸다'(WM_COMMAND/BN_CLICKED) 신호를 보내면 눌린 것과 같음.
# 목록·조직도는 그 줄 자리에 클릭 신호(WM_LBUTTONDOWN/UP)를 보내면 쿨메신저가 반응함 (LVM_SETITEMSTATE 로 고르면 반응 안 함).
# 본문(크롬 편집기)은 접근성 기능(MSAA)으로 편집기 안에 커서를 넣은 뒤 글자(WM_CHAR)를 보내면 들어감.
# 모두 창에 신호만 보내므로 맨 앞 창·마우스·키보드·클립보드를 건드리지 않고, 화면이 잠겨 있어도 됨.
WM_KEYDOWN, WM_KEYUP, WM_CHAR = 0x0100, 0x0101, 0x0102
WM_LBUTTONDOWN, WM_LBUTTONUP, WM_LBUTTONDBLCLK = 0x0201, 0x0202, 0x0203
MK_LBUTTON = 0x0001
BN_CLICKED = 0
LVM_GETNEXTITEM, LVNI_SELECTED = 0x100C, 0x0002
LVIR_LABEL, TVHT_ONITEM = 2, 0x0046


def _lparam(x, y):
    return ((y & 0xFFFF) << 16) | (x & 0xFFFF)


def post_button(parent, button):
    """parent 창에 'button 이 눌렸다'(WM_COMMAND, BN_CLICKED) 를 보냄. 마우스·맨 앞 창과 관계없음."""
    if not parent or not button:
        return False
    wparam = (BN_CLICKED << 16) | (user32.GetDlgCtrlID(button) & 0xFFFF)
    return bool(user32.PostMessageW(parent, WM_COMMAND, wparam, button))


def post_click(hwnd, x, y, double=False):
    """창 안 좌표(x, y, 그 창 기준)에 왼쪽 클릭 신호를 보냄. 진짜 마우스는 움직이지 않음."""
    lp = _lparam(x, y)
    seq = [(WM_LBUTTONDOWN, MK_LBUTTON), (WM_LBUTTONUP, 0)]
    if double:
        seq += [(WM_LBUTTONDBLCLK, MK_LBUTTON), (WM_LBUTTONUP, 0)]
    return all(user32.PostMessageW(hwnd, m, w, lp) for m, w in seq)


def tree_item_point(tree, h):
    """조직도 항목을 보이게(펼쳐 스크롤)한 뒤 그 글자 가운데 좌표 (조직도 창 기준). 숨은 창이어도 됨."""
    user32.SendMessageW(tree, TVM_ENSUREVISIBLE, 0, h)
    with Remote(tree) as r:
        r.write(0, struct.pack("<I", h) + b"\x00" * 12)
        if not user32.SendMessageW(tree, TVM_GETITEMRECT, 1, r.base):
            return None
        left, top, right, bottom = struct.unpack("<iiii", r.read(0, 16))
    return (left + right) // 2, (top + bottom) // 2


def tree_hit_point(tree, pt, handle):
    """조직도 창 기준 점 pt 가 바로 그 항목 위인지 (TVM_HITTEST)."""
    with Remote(tree) as r:
        r.write(0, struct.pack("<iiII", pt[0], pt[1], 0, 0))
        hit = user32.SendMessageW(tree, TVM_HITTEST, 0, r.base)
        flags, got = struct.unpack("<II", r.read(8, 8))
    return bool(hit) and got == handle and bool(flags & TVHT_ONITEM)


def list_item_point(lv, i):
    """목록 i 번째 줄을 보이게 한 뒤 글자 가운데 좌표 (목록 창 기준)."""
    user32.SendMessageW(lv, LVM_ENSUREVISIBLE, i, 0)
    with Remote(lv) as r:
        r.write(0, struct.pack("<iiii", LVIR_LABEL, 0, 0, 0))
        if not user32.SendMessageW(lv, LVM_GETITEMRECT, i, r.base):
            return None
        left, top, right, bottom = struct.unpack("<iiii", r.read(0, 16))
    return (left + right) // 2, (top + bottom) // 2


def list_count(lv):
    """목록 줄 수."""
    return max(0, user32.SendMessageW(lv, LVM_GETITEMCOUNT, 0, 0)) if lv else 0


def list_selected(lv):
    """목록에서 골라진 첫 줄 번호 (없으면 -1)."""
    n = user32.SendMessageW(lv, LVM_GETNEXTITEM, ctypes.c_size_t(-1).value, LVNI_SELECTED)
    return -1 if n in (-1, 0xFFFFFFFF) else n


def key_messages(value):
    """글 → 보낼 신호 [(신호, wParam, lParam)]. 줄바꿈은 Enter 키(누름·뗌), 나머지는 글자(WM_CHAR, 한글·이모지 포함).
    탭은 다음 칸으로 넘어가지 않게 빈칸 4개로. Enter 뒤에는 쿨메신저가 글자 신호를 하나 더 만들어 내므로(TranslateMessage)
    글자 신호는 따로 보내지 않음."""
    out = []
    for ch in (value or "").replace("\r\n", "\n").replace("\r", "\n").replace("\t", "    "):
        if ch == "\n":
            out.append((WM_KEYDOWN, VK_RETURN, 0x001C0001))
            out.append((WM_KEYUP, VK_RETURN, 0xC01C0001))
            continue
        units = ch.encode("utf-16-le")
        for k in range(0, len(units), 2):   # 이모지 같은 큰 글자는 두 조각으로
            out.append((WM_CHAR, int.from_bytes(units[k:k + 2], "little"), 1))
    return out


def post_text(hwnd, value, pause=0.15):
    """hwnd 에 글을 신호로 보냄 (그 창이 먼저 입력 자리를 가지고 있어야 함 → web_focus). Enter 뒤에는 잠깐 쉼."""
    for msg, wparam, lparam in key_messages(value):
        if not user32.PostMessageW(hwnd, msg, wparam, lparam):
            return False
        if msg == WM_KEYUP:
            time.sleep(pause)
    return True


# ---- 크롬 편집기 접근성(MSAA, oleacc) — 표준 라이브러리 ctypes 로 COM 호출 ----
OBJID_CLIENT, CHILDID_SELF, SELFLAG_TAKEFOCUS = -4, 0, 0x1
ROLE_DOCUMENT, ROLE_TEXT = 15, 41
VT_I4, VT_DISPATCH = 3, 9
EDITOR_DOC = "about:blank"   # 쿨메신저 편집기(coolmsgrichtext.html) 안 iframe 문서 = 본문 자리

if IS_WINDOWS:
    class GUID(ctypes.Structure):
        _fields_ = [("d1", ctypes.c_uint32), ("d2", ctypes.c_uint16), ("d3", ctypes.c_uint16),
                    ("d4", ctypes.c_ubyte * 8)]

    class _VARIANT_U(ctypes.Union):
        _fields_ = [("ll", ctypes.c_longlong), ("p", ctypes.c_void_p), ("l", ctypes.c_long),
                    ("pad", ctypes.c_void_p * 2)]

    class VARIANT(ctypes.Structure):
        _fields_ = [("vt", ctypes.c_ushort), ("r1", ctypes.c_ushort), ("r2", ctypes.c_ushort),
                    ("r3", ctypes.c_ushort), ("u", _VARIANT_U)]

    IID_IAccessible = GUID(0x618736E0, 0x3C3D, 0x11CF, (ctypes.c_ubyte * 8)(0x81, 0x0C, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71))
    _HR = ctypes.c_long


def _com(ptr, index, *argtypes):
    """COM 객체 ptr 의 index 번째 메서드 (vtable). 돌려준 함수는 HRESULT 를 돌려줌."""
    vtbl = ctypes.cast(ptr, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
    fn = ctypes.WINFUNCTYPE(_HR, ctypes.c_void_p, *argtypes)(vtbl[index])
    return lambda *a: fn(ptr, *a)


def _release(ptr):
    if ptr:
        vtbl = ctypes.cast(ptr, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
        ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vtbl[2])(ptr)


def _self():
    v = VARIANT()
    v.vt, v.u.l = VT_I4, CHILDID_SELF
    return v


class _Acc:
    """IAccessible 하나 (with 로 쓰면 끝에 놓아 줌). 메서드 번호: IDispatch 7개 뒤 get_accChildCount 8 …"""

    def __init__(self, ptr):
        self.ptr = ptr

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        _release(self.ptr)
        self.ptr = None

    def child_count(self):
        n = ctypes.c_long()
        _com(self.ptr, 8, ctypes.POINTER(ctypes.c_long))(ctypes.byref(n))
        return n.value

    def _bstr(self, index):
        b = ctypes.c_void_p()
        if _com(self.ptr, index, VARIANT, ctypes.POINTER(ctypes.c_void_p))(_self(), ctypes.byref(b)) != 0 or not b.value:
            return ""
        try:
            return ctypes.wstring_at(b.value)
        finally:
            ctypes.windll.oleaut32.SysFreeString(ctypes.c_void_p(b.value))

    def name(self):
        return self._bstr(10)

    def value(self):
        return self._bstr(11)

    def role(self):
        v = VARIANT()
        if _com(self.ptr, 13, VARIANT, ctypes.POINTER(VARIANT))(_self(), ctypes.byref(v)) != 0:
            return 0
        role = v.u.l if v.vt == VT_I4 else 0
        ctypes.windll.oleaut32.VariantClear(ctypes.byref(v))
        return role

    def take_focus(self):
        return self.take_focus_hr() == 0

    def take_focus_hr(self):
        return _com(self.ptr, 21, ctypes.c_long, VARIANT)(SELFLAG_TAKEFOCUS, _self())

    def children(self):
        """자식 객체들 [_Acc] (글자 조각처럼 객체가 아닌 자식은 뺌). 부르는 쪽이 close."""
        n = self.child_count()
        if n <= 0:
            return []
        arr = (VARIANT * n)()
        got = ctypes.c_long()
        if ctypes.windll.oleacc.AccessibleChildren(ctypes.c_void_p(self.ptr), 0, n, arr, ctypes.byref(got)) < 0:
            return []
        out = []
        for v in arr[:got.value]:
            if v.vt == VT_DISPATCH and v.u.p:
                acc = ctypes.c_void_p()
                if _com(v.u.p, 0, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))(
                        ctypes.byref(IID_IAccessible), ctypes.byref(acc)) == 0 and acc.value:
                    out.append(_Acc(acc.value))
            ctypes.windll.oleaut32.VariantClear(ctypes.byref(v))
        return out


def _acc_window(hwnd):
    p = ctypes.c_void_p()
    hr = ctypes.windll.oleacc.AccessibleObjectFromWindow(wintypes.HWND(hwnd), wintypes.DWORD(OBJID_CLIENT & 0xFFFFFFFF),
                                                         ctypes.byref(IID_IAccessible), ctypes.byref(p))
    return _Acc(p.value) if hr == 0 and p.value else None


def _find_editor(acc, depth=0):
    """편집기 본문 문서(about:blank) 를 찾아 돌려줌 (나머지는 놓아 줌)."""
    if depth > 4:
        return None
    for c in acc.children():
        if c.role() == ROLE_DOCUMENT and c.value() == EDITOR_DOC:
            return c
        found = _find_editor(c, depth + 1)
        c.close()
        if found:
            return found
    return None


def _texts(acc, out, depth=0):
    if depth > 12:
        return
    for c in acc.children():
        with c:
            if c.role() == ROLE_TEXT:
                out.append(c.name())
            else:
                _texts(c, out, depth + 1)


class _ComThread:
    """이 일꾼 스레드에서 COM 을 잠깐 켬 (이미 켜져 있으면 그대로)."""

    def __enter__(self):
        hr = ctypes.windll.ole32.CoInitializeEx(None, 0x2)   # COINIT_APARTMENTTHREADED
        self.mine = hr in (0, 1)
        return self

    def __exit__(self, *exc):
        if self.mine:
            ctypes.windll.ole32.CoUninitialize()


WEB_ERROR = ""   # 마지막 web_focus 가 안 된 까닭 (점검 도구가 적음, 글자 없음)


def _with_editor(hwnd, work, wait, again=None):
    """크롬 편집기 창(hwnd)의 본문 문서로 work(문서) 를 함. 접근성 정보는 처음 부르면 조금 뒤에 생겨서 wait 초까지 다시 봄.
    again(결과) 가 참이면 그 결과도 '아직 안 됨'으로 보고 다시 해 봄 (0.6.115: 커서 넣기가 처음엔 거절될 때)."""
    global WEB_ERROR
    need_windows()
    end = time.monotonic() + wait
    with _ComThread():
        while True:
            root = _acc_window(hwnd)
            got = None
            if root:
                with root:
                    doc = _find_editor(root)
                if doc:
                    with doc:
                        got = work(doc)
                    if again is None or not again(got):
                        return got
                else:
                    WEB_ERROR = "본문 문서를 찾지 못함"
            else:
                WEB_ERROR = "본문 칸 접근성 정보 없음"
            if time.monotonic() >= end:
                return got if again is not None else None
            time.sleep(0.5)


def web_focus(hwnd, wait=20.0):
    """크롬 편집기 본문 안에 입력 자리(커서)를 넣음 — 화면 맨 앞 창은 그대로. 됐으면 True.
    쿨메신저를 켠 뒤 처음 부를 때는 크롬이 접근성 정보를 만드느라 몇 초(학교 PC 6초 넘게) 걸리고, 그 뒤로는 바로 됨.
    0.6.115: 커서 넣기를 거절하면(HRESULT ≠ 0) 기다리는 동안 다시 해 보고, 끝내 안 되면 까닭을 WEB_ERROR 에 남김."""
    global WEB_ERROR
    WEB_ERROR = ""

    def refused(hr):
        global WEB_ERROR
        if hr is not None and hr != 0:
            WEB_ERROR = f"커서 넣기 거절 hr=0x{hr & 0xFFFFFFFF:08x}"
            return True
        return False
    return _with_editor(hwnd, lambda doc: doc.take_focus_hr(), wait, again=refused) == 0


def web_text(hwnd, wait=3.0):
    """크롬 편집기 본문의 글 (줄 사이는 이어 붙임). 못 읽으면 None."""
    def read(doc):
        parts = []
        _texts(doc, parts)
        return "".join(parts)
    return _with_editor(hwnd, read, wait)
