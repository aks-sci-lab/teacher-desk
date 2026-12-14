"""명령 창 없이 실행하고, 이미 켜진 앱은 중복 실행하지 않습니다."""

import ctypes
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from contextlib import contextmanager
from pathlib import Path

from . import window
from .config import APP_DIR
from .updater import EXIT_UPDATING


class BackgroundError(RuntimeError):
    pass


def is_running(port):
    url = f"http://127.0.0.1:{port}/"
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(url, timeout=1) as response:
            return (response.headers.get("Server", "").startswith("TeacherDesk")
                    and b'desk-token' in response.read(100000))
    except (urllib.error.URLError, OSError):
        return False


@contextmanager
def single_instance(port):
    if os.name != "nt":
        yield True
        return
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
    kernel.CreateMutexW.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.restype = wintypes.BOOL
    handle = kernel.CreateMutexW(None, False, f"Local\\TeacherDesk-{port}")
    if not handle:
        raise BackgroundError("업무 데스크 실행 잠금을 만들지 못했습니다.")
    exists = ctypes.get_last_error() == 183
    try:
        yield not exists
    finally:
        kernel.CloseHandle(handle)


ERROR_FILE = "start-error.txt"   # 창 없이 켜다 멈춘 까닭 (data 폴더, 켤 때마다 새로 씀)
CHILD_ENV = "DESK_BACKGROUND_CHILD"   # 창 없이 켜진 쪽이라는 표시 (다 켜지면 오류 파일을 놓아 줌)
PORT_BUSY = "같은 포트를 쓰는 프로그램이 있는지 확인하세요."
REASONS = (   # 오류 글에 이 낱말이 있으면 → 쉬운 말 (없으면 오류의 마지막 줄을 그대로 보여 줌)
    ("database is locked", "자료 파일(desk.db)을 다른 프로그램이 쓰고 있습니다. 잠시 뒤 다시 켜 보세요."),
    ("unable to open database", "자료 파일(desk.db)을 열 수 없습니다. data 폴더가 그대로 있는지, 읽기 전용이 아닌지 확인하세요."),
    ("readonly database", "자료 파일(desk.db)에 쓸 수 없습니다. data 폴더가 읽기 전용이 아닌지 확인하세요."),
    ("disk is full", "디스크에 빈 곳이 없습니다. 파일을 정리한 뒤 다시 켜 보세요."),
    ("no space left", "디스크에 빈 곳이 없습니다. 파일을 정리한 뒤 다시 켜 보세요."),
    ("disk i/o error", "디스크에서 자료 파일을 읽다 오류가 났습니다. PC 를 다시 켠 뒤에도 같으면 디스크를 점검하세요."),
    ("malformed", "자료 파일(desk.db)의 속이 상했습니다. desk.db 는 지우지 말고 이름만 바꿔 둔 뒤, data\\backups 의 가장 새 백업(auto-날짜.db)을 desk.db 로 복사해 다시 켜 보세요."),
    ("modulenotfounderror", "프로그램 파일이 빠져 있습니다. update-desk.bat 을 실행해 프로그램 파일을 다시 받아 주세요."),
    ("importerror", "프로그램 파일이 서로 맞지 않습니다. update-desk.bat 을 실행해 프로그램 파일을 다시 받아 주세요."),
    ("syntaxerror", "프로그램 파일이 상했습니다. update-desk.bat 을 실행해 프로그램 파일을 다시 받아 주세요."),
)


def failure_message(error_file):
    """창 없이 켠 프로그램이 멈춘 까닭을 한 문단으로. 남긴 오류가 없으면 포트 안내(포트를 못 쓰면 오류 없이 끝남)."""
    try:
        raw = Path(error_file).read_bytes()
    except OSError:
        raw = b""
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        text = raw.decode("cp949", "replace")
    rows = [row.strip() for row in text.splitlines() if row.strip()]
    if not rows:
        return f"업무 데스크를 켜지 못했습니다. {PORT_BUSY}"
    low = text.lower()
    easy = next((say for word, say in REASONS if word in low), "")
    return "\n".join(filter(None, ["업무 데스크를 켜지 못했습니다.", easy, f"오류: {rows[-1][:300]}",
                                    f"자세한 내용: {error_file}"]))


def launch(config, argv, prepare=None):
    """창 없이 켬. prepare: 새로 켜기 바로 전에 한 번 부를 일(깨진 자료 파일 되살리기 — desk.py 가 넘김)."""
    if os.name != "nt":
        raise BackgroundError("창 없는 실행은 Windows에서만 지원합니다.")
    port = config["port"]
    open_browser = "--no-browser" not in argv
    if is_running(port):
        if open_browser:   # 열려 있는 창이 있으면 그 창을 앞으로, 없으면 전용 창을 새로
            window.show_ui(port, config.data_dir, config["app_window"], config.get("ui_web", True))
        return 0
    command = [sys.executable, str(APP_DIR / "desk.py"),
               *(arg for arg in argv if arg != "--background")]
    error_file = Path(config.data_dir) / ERROR_FILE
    try:
        if prepare:
            prepare()
        errors = open(error_file, "wb")   # 켜다 멈추면 까닭이 여기 남음 (전에는 버려서 늘 포트 안내만 나왔음)
    except OSError as e:
        raise BackgroundError(f"설정·자료 파일을 열지 못했습니다: {e}") from e
    try:
        with errors:
            process = subprocess.Popen(
                command, cwd=APP_DIR, stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL, stderr=errors, env={**os.environ, CHILD_ENV: "1"},
                creationflags=subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP,
                close_fds=True)
    except OSError as e:
        raise BackgroundError("백그라운드 실행을 시작하지 못했습니다. Python 설치를 확인하세요.") from e
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if is_running(port):
            return 0
        code = process.poll()
        if code == EXIT_UPDATING:
            return 0
        if code is not None:
            raise BackgroundError(failure_message(error_file))
        time.sleep(0.25)
    process.terminate()
    process.wait(timeout=5)
    raise BackgroundError("업무 데스크 시작 시간이 초과되었습니다. 다시 실행해 주세요.")


def startup_done():
    """창 없이 켜진 프로그램이 다 켜졌을 때 부름: 오류 파일을 놓아 주고, 그 뒤 오류 글은 예전처럼 버림.

    (오류 파일에는 '켜다 멈춘 까닭'만 남기려고 — 켜진 뒤의 글이 쌓이거나 파일을 쥔 채 남지 않게.)
    """
    if not os.environ.get(CHILD_ENV):
        return False
    try:
        if sys.stderr:
            sys.stderr.flush()
        null = os.open(os.devnull, os.O_WRONLY)
        try:
            os.dup2(null, 2)
        finally:
            os.close(null)
        return True
    except (OSError, ValueError):
        return False
