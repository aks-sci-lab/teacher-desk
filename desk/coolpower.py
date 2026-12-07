"""쿨메신저 자동 켜기·끄기 (0.6.108, 선생님 요청 2026-12-03).

"07:30 에 시작(꺼진 경우), 20:00 에 꺼짐(켜진 경우)" — 설정 '쿨메신저 자동 켜기·끄기'(cool_power, 기본 끔).

켜기 (cool_power_on, 기본 07:30)
- 켜는 시각부터 끄는 시각 전까지, 쿨메신저가 꺼져 있으면 하루에 한 번 켭니다.
  업무 데스크를 09:00 에 켰어도 그 사이면 켭니다. 켠 뒤 선생님이 직접 끄면 그날은 다시 켜지 않습니다.
- 관리자 권한 없이, 선생님이 두 번 누른 것과 같게 실행 파일을 엽니다. 0.6.125 부터 크롬 접근성 옵션(A11Y_SWITCH) 하나를 붙임
  (이 옵션 없이 켜진 쿨메신저는 업무 데스크가 쪽지 본문에 글을 넣지 못함 — 학교 PC 점검 2026-12-04, 쿨메신저 파일·설정은 그대로).
- 화면이 잠겨 있어도 켭니다 (켜기는 창을 누르지 않음). 로그인 창이 뜨면 로그인은 쿨메신저 설정대로.

끄기 (cool_power_off, 기본 20:00)
- 끄는 시각부터 30분 안(STOP_GRACE)에만, 켜져 있으면 하루에 한 번 끕니다.
  그래서 밤 23:00 에 업무 데스크를 다시 켜도, 선생님이 일부러 켠 쿨메신저를 끄지 않습니다.
  설정을 켠 때가 이미 끄는 시각 뒤면 그날은 끄지 않습니다 (켜자마자 꺼지지 않게).
- 강제로 끝내지 않습니다 (taskkill /F·TerminateProcess 를 쓰지 않음 — 쪽지 파일 .udb 가 망가질 수 있음).
  쿨메신저 설치 파일을 읽어 본 결과(5.75.80.2), 쿨메신저의 숨은 맨 위 창(메인 창의 주인 창)에 트레이 메뉴 [종료]
  명령(0x802A)이나 '닫기'(WM_CLOSE)를 보내면 윈도우 끄기 때와 같은 쿨메신저 자신의 끝내기 순서를 탑니다.
  확인한 버전이면 [종료] 명령을, 모르는 버전이면 닫기를 보내고(번호가 바뀌어도 안전), 60초 안에 프로세스가
  정말 끝났는지 확인합니다. 안 끝나면(확인 창이 떴을 수 있음 — 누르지 않음) 그대로 두고 알립니다.
- 미루는 경우 (3분마다 다시, 30분이 지나면 그만두고 알림):
  쪽지 쓰기 창이 열려 있음(쓰던 글을 잃지 않게) · 업무 데스크가 쿨메신저로 쪽지를 보내거나 첨부를 받는 중 ·
  잠금 때문에 보낼 대기 중인 쪽지가 있음.
- 화면이 잠겨 있어도 끕니다 (창을 누르지 않고 닫기 신호만 보냄).

하지 않는 것: 쿨메신저 설치 폴더·쪽지 파일(.udb)·레지스트리에 쓰기, 쿨메신저 설정 바꾸기 (모두 읽기만).
기억은 data/cool-power.json (이 PC 에만, 드라이브 동기화 안 함): 오늘 켰는지·껐는지, 찾은 실행 파일 위치.
학교 쉬는 날에는 안 함(cool_power_skip_off_days, 기본 켬, 선생님 2026-12-03 "학사일정상 주말엔 끄고 필요하면 켤 수 있게"):
- 주말, 그리고 학사일정에 전교가 쉬는 날(휴업일·공휴일·방학 등 — 주간 계획·수업 알림과 같은 낱말 판정
  `timetable.day_note`)에는 켜지도 끄지도 않습니다. 학사일정을 안 가져왔으면 주말만 쉽니다.
- 한 학년만 쉬는 행사(현장체험학습 등)·확인이 필요한 날('maybe': 체육대회·고사 등)은 학교가 여는 날로 봅니다
  (건너뛰면 학교 가는 날 쿨메신저가 꺼져 있게 되므로 안전한 쪽).
- [오늘만 켜기·끄기] 를 누르면 쉬는 날이어도 오늘 하루는 정한 시각대로 합니다 (방학 중 출근 등).
"""

import json
import ntpath   # 윈도우 경로 다루기 (시험하는 리눅스에서도 같게)
import os
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

from . import coolsend

EXE = coolsend.EXE
STATE_FILE = "cool-power.json"
STOP_GRACE = timedelta(minutes=30)   # 끄는 시각부터 이만큼 안에서만 끔
RETRY = 3 * 60                       # 미뤘을 때 다시 해 보는 간격 (초)
CLOSE_WAIT = 60.0                    # 닫기를 보낸 뒤 끝나기를 기다리는 시간 (초)
LAUNCH_WAIT = 20.0                   # 켠 뒤 프로세스가 보이기를 기다리는 시간 (초)
TICK = 30                            # 몇 초마다 살펴볼지
A11Y_SWITCH = "--force-renderer-accessibility"   # 0.6.125 쿨메신저 안 크롬(CEF 91) 접근성 켜기 (본문 넣기에 필요)
# 켤 때 붙이는 옵션. 0.6.135 조사: 크롬의 '잠금·모니터 꺼짐 때 가려진 창으로 보기'(CalculateNativeWinOcclusion)는 쿨메신저(CEF)가
# 이미 끄고 켬(학교 PC 2026-12-04 프로세스 명령줄 읽기: 하위 프로세스 모두 --disable-features=CalculateNativeWinOcclusion) → 더 붙이지 않음
LAUNCH_SWITCHES = (A11Y_SWITCH,)
RESTART_OFF_WAIT = 40.0              # [쿨메신저 다시 켜기]: 꺼지기를 기다리는 시간 (초)
RESTART_ON_WAIT = 120.0              # 다시 켠 뒤 로그인·메인 창을 기다리는 시간 (초)
A11Y_CHECK = 5 * 60                  # 0.6.168 옵션 없이 켜진 쿨메신저를 살펴보는 간격 (초)
A11Y_IDLE = 3 * 60                   # 선생님이 이만큼(초) 마우스·키보드를 안 쓰거나 화면이 잠겼을 때만 다시 켬
A11Y_DAY_LIMIT = 3                   # 하루에 저절로 다시 켜는 최대 횟수 (로그인 창에서 멈추는 PC 등에서 되풀이하지 않게)

# 트레이 메뉴 [종료] 명령 번호 — 설치 파일을 읽어 확인한 버전에서만 씀 (다른 버전은 WM_CLOSE: 같은 끝내기 순서, 번호와 무관)
EXIT_COMMAND = {"5.75.80.2": 0x802A}

# 흔한 설치 위치 (레지스트리에서 못 찾을 때만, 읽기만)
COMMON_DIRS = ("CoolMessenger Gentoo", "CoolMessenger", r"Jiransoft\CoolMessenger", r"Jiransoft\CoolMessenger Gentoo")


class Postpone(Exception):
    """지금은 끄지 않음 (잠시 뒤 다시)."""


def _hm(text):
    h, m = str(text).split(":")
    return int(h), int(m)


def _at(day, hhmm):
    h, m = _hm(hhmm)
    return datetime(day.year, day.month, day.day, h, m)


def school_off(db, day):
    """학교 쉬는 날이면 까닭(글), 여는 날이면 None. 주말 + 학사일정의 전교 쉬는 날 (학사일정이 없으면 주말만).
    낱말 판정은 주간 계획·수업 알림과 같은 `timetable.day_note` 를 씀 — 학년 0(어느 학년도 아님)으로 물어
    '3학년 현장체험학습' 처럼 학년이 적힌 행사는 빼고 전교 행사만 봄. 'maybe'(행사·고사 등)는 여는 날."""
    if day.weekday() >= 5:
        return "주말"
    if db is None:
        return None
    from . import queries, timetable
    evs = queries.school_day_events(db, day, day)
    # '방학식'은 학교 가는 날 (day_note 의 '방학' 낱말에 걸리지 않게 이 판정에서만 뺌)
    evs = {k: [t.replace("방학식", "식") for t in v] for k, v in evs.items()}
    note = timetable.day_note(evs, day, 0)
    if note and note["level"] == "off":
        return note["text"].strip()[:40] or "학사일정 쉬는 날"
    return None


def plan(now, cfg, state, off_reason=None):
    """지금 할 일: 'start'·'stop'·None (순수 함수 — 시험하기 쉽게). cfg 는 설정 값 dict.
    off_reason: 오늘이 학교 쉬는 날이면 그 까닭 (school_off). state['force_day'] 가 오늘이면 쉬는 날이어도 함."""
    if not cfg.get("cool_power"):
        return None
    day = now.date()
    today = day.isoformat()
    if cfg.get("cool_power_skip_off_days", True) and off_reason and state.get("force_day") != today:
        return None
    try:
        on, off = _at(day, cfg.get("cool_power_on") or "07:30"), _at(day, cfg.get("cool_power_off") or "20:00")
    except (TypeError, ValueError):
        return None
    if on >= off:   # 켜는 시각이 끄는 시각보다 늦으면 아무것도 하지 않음 (설정 화면에 알림)
        return None
    if on <= now < off and state.get("start") != today:
        return "start"
    if off <= now < off + STOP_GRACE and state.get("stop") != today:
        since = state.get("enabled_since")
        if since and since > off.strftime("%Y-%m-%d %H:%M"):
            return None   # 끄는 시각이 지난 뒤에 설정을 켰음 → 오늘은 끄지 않음
        return "stop"
    return None


def exe_from_text(text):
    """레지스트리 값(명령 줄·아이콘 경로·설치 폴더)에서 CoolMessenger.exe 경로를 뽑음 (없으면 None)."""
    if not text:
        return None
    s = str(text).strip()
    low = s.lower()
    i = low.find(EXE.lower())
    if i >= 0:
        return s[:i + len(EXE)].lstrip('"').strip()
    s = s.split(",")[0].strip().strip('"')   # 'C:\...\uninst.exe,0' 같은 아이콘 값
    if s.lower().endswith(".exe"):
        s = ntpath.dirname(s)
    return ntpath.join(s, EXE) if s else None


def candidates(remembered, registry_texts, env):
    """찾아볼 실행 파일 경로들 (앞쪽이 먼저): 기억한 곳 → 레지스트리 → 흔한 설치 위치."""
    out = []
    for c in [remembered] + [exe_from_text(t) for t in registry_texts]:
        if c and c not in out:
            out.append(c)
    for root in ("ProgramFiles(x86)", "ProgramFiles"):
        base = env.get(root) or env.get(root.upper())
        for d in COMMON_DIRS if base else ():
            p = ntpath.join(base, d, EXE)
            if p not in out:
                out.append(p)
    return out


def exit_command(version):
    """그 버전에서 확인한 [종료] 명령 번호 (모르는 버전이면 None → WM_CLOSE)."""
    return EXIT_COMMAND.get(str(version or "").strip())


def pick_exe(paths, is_file):
    for p in paths:
        if p and ntpath.basename(p).lower() == EXE.lower() and is_file(p):
            return p
    return None


class WinPower:
    """실제 윈도우 쪽 (얇게). 시험에서는 같은 메서드를 가진 가짜로 바꿔 끼움."""

    def running(self):
        """켜져 있는 쿨메신저 실행 파일 경로들 (없으면 [])."""
        from . import winui
        if not winui.IS_WINDOWS:
            return []
        return [path for _, path in winui.processes(EXE)]

    def registry_texts(self):
        """쿨메신저 위치가 적혀 있을 만한 레지스트리 값들 — 읽기만 (프로그램 추가/제거 목록, 시작 프로그램 목록)."""
        if os.name != "nt":
            return []
        import winreg
        out = []
        views = (winreg.KEY_WOW64_32KEY, winreg.KEY_WOW64_64KEY)
        uninstall = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"
        run = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            for view in views:
                try:
                    with winreg.OpenKey(hive, uninstall, 0, winreg.KEY_READ | view) as k:
                        for i in range(winreg.QueryInfoKey(k)[0]):
                            try:
                                with winreg.OpenKey(k, winreg.EnumKey(k, i)) as sub:
                                    vals = {}
                                    for name in ("DisplayName", "InstallLocation", "DisplayIcon", "UninstallString"):
                                        try:
                                            vals[name] = str(winreg.QueryValueEx(sub, name)[0])
                                        except OSError:
                                            pass
                            except OSError:
                                continue
                            title = vals.get("DisplayName", "").replace(" ", "").lower()
                            if "coolmessenger" in title or "쿨메신저" in title:
                                out += [vals.get(n) for n in ("InstallLocation", "DisplayIcon", "UninstallString") if vals.get(n)]
                except OSError:
                    pass
                try:
                    with winreg.OpenKey(hive, run, 0, winreg.KEY_READ | view) as k:
                        for i in range(winreg.QueryInfoKey(k)[1]):
                            try:
                                _, value, _ = winreg.EnumValue(k, i)
                            except OSError:
                                continue
                            if EXE.lower() in str(value).lower():
                                out.append(str(value))
                except OSError:
                    pass
        return out

    def is_file(self, path):
        return os.path.isfile(path)

    def launch(self, exe, *args):
        """선생님이 두 번 누른 것과 같게 켬 (관리자 권한 없이). args: 붙일 옵션 (0.6.122 접근성 시험만, 보통은 없음).
        못 열면 OSError."""
        import subprocess
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        subprocess.Popen([exe, *args], cwd=os.path.dirname(exe) or None, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, creationflags=flags)

    def command_lines(self):
        """켜져 있는 쿨메신저 프로세스들의 명령줄 (읽기만, 0.6.168). 못 읽으면 None."""
        import subprocess
        if os.name != "nt":
            return None
        script = (f"Get-CimInstance Win32_Process -Filter \"Name='{EXE}'\" | "
                  "ForEach-Object { $_.CommandLine }")
        try:
            out = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
                                 capture_output=True, timeout=30, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.SubprocessError):
            return None
        if out.returncode != 0:
            return None
        text = out.stdout.decode("utf-8", "replace") if b"\x00" not in out.stdout else out.stdout.decode("utf-16-le", "replace")
        return [line.strip() for line in text.splitlines() if line.strip()]

    def idle_ok(self):
        """선생님이 PC 를 안 쓰는 때 (화면 잠김 또는 A11Y_IDLE 초 넘게 손 안 씀)."""
        from . import winui
        return winui.screen_locked() or winui.idle_seconds() >= A11Y_IDLE

    def compose_open(self):
        """쪽지 쓰기 창이 열려 있으면 True (쓰던 글이 있을 수 있음)."""
        return bool(coolsend.WinUI().compose_windows())

    def frame(self):
        """닫기를 보낼 쿨메신저 맨 위 창 (메인 창의 주인 창) → (창, None) 또는 (None, 까닭). 읽기만."""
        from . import winui
        try:
            main = coolsend.WinUI().main_window()
        except coolsend.SendError:
            return None, "쿨메신저 메인 창을 찾지 못함 (로그인 전일 수 있음)"
        frame = winui.owner(main)
        if not frame or not winui.is_window(frame) or winui.pid_of(frame) != winui.pid_of(main):
            return None, "쿨메신저 맨 위 창을 찾지 못함"
        if winui.item(frame, coolsend.ID_SEND) or winui.item(frame, coolsend.ID_LIST):
            return None, "쿨메신저 맨 위 창이 예상과 달라 멈춤"   # 쪽지 쓰기 창·메시지관리함이면 보내지 않음
        return frame, None

    def close(self):
        """쿨메신저 맨 위 창에 [종료] 명령(확인한 버전) 또는 닫기(WM_CLOSE)만 보냄 — 쿨메신저가 스스로 끝냄.
        보냈으면 None, 못 했으면 까닭. 확인 창이 떠도 누르지 않음 (부르는 쪽이 끝났는지만 봄)."""
        from . import winui
        frame, problem = self.frame()
        if problem:
            return problem
        command = exit_command(self.version())
        sent = winui.post_command(frame, command) if command else winui.post_close(frame)
        return None if sent else "끄라는 신호를 보내지 못함"

    def version(self):
        from . import coolprofile   # 파일 버전 읽기는 coolprofile 하나로 (0.6.106 쿨메신저 분석과 같은 방법, 읽기만)
        try:
            paths = self.running()
            return coolprofile.pe_version(paths[0]) if paths else ""
        except Exception:
            return ""


class CoolPower:
    def __init__(self, config, state_path=None, ui=None, busy=None, notify=None, log=None, interval=TICK, day_off=None):
        self.config = config
        self.day_off = day_off or (lambda day: school_off(None, day))   # 학교 쉬는 날 까닭 (desk.py 가 학사일정을 넘김)
        self.state_path = Path(state_path) if state_path else Path(config.data_dir) / STATE_FILE
        self.ui = ui or WinPower()
        self.busy = busy or (lambda: None)       # 미룰 까닭(글) 또는 None — 업무 데스크 쪽 일 (보낼 대기 등)
        self.notify = notify or (lambda text: None)
        self.log = log or (lambda msg, level="info": None)
        self.interval = interval
        self.next_try = 0.0
        self.postponed = ""                       # 마지막으로 미룬 까닭
        self.stop_event = threading.Event()
        self.thread = None
        self.lock = threading.Lock()

    # ---- 기억 (data/cool-power.json) ----
    def load(self):
        try:
            return json.loads(self.state_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def save(self, state):
        try:
            self.state_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.state_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
            tmp.replace(self.state_path)
        except OSError:
            pass

    def settings(self):
        return {k: self.config[k] for k in ("cool_power", "cool_power_on", "cool_power_off", "cool_power_skip_off_days")}

    def find_exe(self, state):
        try:
            paths = self.ui.running()
        except Exception:
            paths = []
        if paths:
            return paths[0]
        try:
            texts = self.ui.registry_texts()
        except Exception:
            texts = []
        return pick_exe(candidates(state.get("exe"), texts, os.environ), self.ui.is_file)

    def _done(self, state, key, now, message, level="info", tell=False, mark=True):
        if not mark:   # [지금 시험해 보기]: 오늘 한 것으로 치지 않음 (정한 시각에는 그대로 동작)
            message = "(시험) " + message
        else:
            state[key] = now.date().isoformat()
        state["last"] = f"{now.strftime('%m-%d %H:%M')} {message}"
        self.save(state)
        self.log(f"쿨메신저 자동 {'켜기' if key == 'start' else '끄기'}: {message}", level)
        if tell:
            try:
                self.notify(f"⚠ 쿨메신저 자동 {'켜기' if key == 'start' else '끄기'}: {message}")
            except Exception:
                pass
        return message

    # ---- 한 번 살펴보기 ----
    def tick(self, now=None):
        """한 일을 글로 (아무것도 안 했으면 None)."""
        now = now or datetime.now()
        with self.lock:
            state = self.load()
            cfg = self.settings()
            # 설정을 켠 때를 기억 (끄는 시각이 지난 뒤에 켰으면 그날은 끄지 않게)
            if cfg["cool_power"] and not state.get("enabled_since"):
                state["enabled_since"] = now.strftime("%Y-%m-%d %H:%M")
                self.save(state)
            elif not cfg["cool_power"] and state.get("enabled_since"):
                state.pop("enabled_since")
                self.save(state)
            off = None
            if cfg["cool_power"] and cfg["cool_power_skip_off_days"]:
                try:
                    off = self.day_off(now.date())
                except Exception:   # 학사일정을 못 읽으면 주말만 (학교 가는 날 꺼져 있지 않게)
                    off = school_off(None, now.date())
            what = plan(now, cfg, state, off)
            if what is None:
                return self.a11y_check(state, now)
            if what == "start":
                return self.start(state, now)
            if what == "stop":
                if time.time() < self.next_try:
                    return None
                return self.stop(state, now, cfg)
            return None

    def a11y_check(self, state, now):
        """0.6.168 (선생님 2026-12-07 "단추를 누르지 않아도 되게"): 쿨메신저가 접근성 옵션 없이 켜져 있으면(윈도우 시작 때
        저절로 켜짐·선생님이 직접 켬 등) 선생님이 PC 를 안 쓰는 때 옵션을 붙여 다시 켬. 쓰기 창이 열려 있거나 쪽지를 보내는 중이면
        안 함, 하루 A11Y_DAY_LIMIT 번까지. 한 일을 글로 (안 했으면 None)."""
        if time.monotonic() < getattr(self, "next_a11y", 0.0):
            return None
        self.next_a11y = time.monotonic() + A11Y_CHECK
        try:
            if not self.ui.running():
                return None
            lines = self.ui.command_lines()
            if lines is None or not lines or any(A11Y_SWITCH in line for line in lines):
                return None   # 못 읽었거나 이미 옵션이 있음
            today = now.date().isoformat()
            count = state.get("a11y_restart", {}).get(today, 0)
            if count >= A11Y_DAY_LIMIT or not self.ui.idle_ok() or self.busy():
                return None
        except Exception:
            return None
        ok, message = self.restart()
        state["a11y_restart"] = {today: count + 1}
        self.save(state)
        self.log(f"쿨메신저가 접근성 옵션 없이 켜져 있어 저절로 다시 켬: {message}", "info" if ok else "warn")
        return message

    def restart(self):
        return restart_with_a11y(power=self.ui)

    def start(self, state, now, mark=True):
        try:
            running = self.ui.running()
        except Exception as e:
            return self._done(state, "start", now, f"쿨메신저가 켜져 있는지 확인하지 못해 켜지 않았습니다 ({type(e).__name__}).",
                              "warn", tell=mark, mark=mark)
        if running:
            state["exe"] = running[0]
            return self._done(state, "start", now, "이미 켜져 있어 그대로 두었습니다.", mark=mark)
        exe = self.find_exe(state)
        if not exe:
            return self._done(state, "start", now, "쿨메신저 실행 파일을 이 PC 에서 찾지 못해 켜지 않았습니다. "
                              "쿨메신저를 한 번 직접 켜 두면 다음부터 그 위치를 기억합니다.", "warn", tell=mark, mark=mark)
        try:
            self.ui.launch(exe, *LAUNCH_SWITCHES)
        except OSError as e:
            return self._done(state, "start", now, f"쿨메신저를 켜지 못했습니다 ({type(e).__name__}).", "warn", tell=mark, mark=mark)
        end = time.monotonic() + LAUNCH_WAIT
        while True:
            try:
                if self.ui.running():
                    break
            except Exception:
                pass
            if time.monotonic() >= end:
                return self._done(state, "start", now, "쿨메신저를 켰지만 켜진 것을 확인하지 못했습니다.", "warn", tell=mark, mark=mark)
            time.sleep(1.0)
        state["exe"] = exe
        return self._done(state, "start", now, "쿨메신저를 켰습니다.", mark=mark)

    def stop(self, state, now, cfg, mark=True):
        try:
            running = self.ui.running()
        except Exception as e:
            return self._done(state, "stop", now, f"쿨메신저가 켜져 있는지 확인하지 못해 끄지 않았습니다 ({type(e).__name__}).",
                              "warn", tell=mark, mark=mark)
        if not running:
            return self._done(state, "stop", now, "이미 꺼져 있었습니다.", mark=mark)
        state["exe"] = running[0]
        off = _at(now.date(), cfg["cool_power_off"] or "20:00")
        last_chance = now + timedelta(seconds=RETRY) >= off + STOP_GRACE
        if not coolsend._lock.acquire(blocking=False):   # 쪽지 보내기·첨부 받기가 쿨메신저 창을 쓰는 중
            return self.postpone(state, now, "업무 데스크가 쿨메신저로 쪽지를 보내거나 첨부를 받는 중", last_chance, mark)
        try:
            why = self.busy()
            if not why:
                try:
                    why = "쪽지 쓰기 창이 열려 있음" if self.ui.compose_open() else None
                except Exception as e:
                    why = f"쪽지 쓰기 창을 확인하지 못함 ({type(e).__name__})"
            if why:
                return self.postpone(state, now, why, last_chance, mark)
            problem = self.ui.close()
            if problem:
                return self._done(state, "stop", now, f"끄지 못해 켜 둔 채로 두었습니다: {problem}.", "warn", tell=mark, mark=mark)
            end = time.monotonic() + CLOSE_WAIT
            while time.monotonic() < end:
                time.sleep(1.0)
                try:
                    if not self.ui.running():
                        return self._done(state, "stop", now, "쿨메신저를 껐습니다 (쿨메신저 [종료]와 같은 방법).", mark=mark)
                except Exception:
                    pass
            return self._done(state, "stop", now, f"끄라고 알렸지만 {int(CLOSE_WAIT)}초가 지나도 꺼지지 않아 그대로 두었습니다 "
                              "(강제로 끄지 않음). 쿨메신저에 확인 창이 떠 있는지 봐 주세요.", "warn", tell=mark, mark=mark)
        finally:
            coolsend._lock.release()

    def postpone(self, state, now, why, last_chance, mark=True):
        if not mark:
            return self._done(state, "stop", now, f"지금은 끄지 않았습니다: {why}.", mark=False)
        if last_chance:
            self.postponed = ""
            return self._done(state, "stop", now, f"{why} — 끄는 시간이 지나 오늘은 끄지 않았습니다.", "warn", tell=True)
        self.next_try = time.time() + RETRY
        if why != self.postponed:   # 같은 까닭은 기록에 한 번만
            self.log(f"쿨메신저 자동 끄기를 미룹니다: {why} (3분 뒤 다시)")
        self.postponed = why
        state["last"] = f"{now.strftime('%m-%d %H:%M')} 미룸: {why}"
        self.save(state)
        return f"미룸: {why}"

    def force_today(self, on=True):
        """[오늘만 켜기·끄기]: 학교 쉬는 날이어도 오늘 하루는 정한 시각대로 (on=False 면 되돌림)."""
        with self.lock:
            state = self.load()
            today = datetime.now().date().isoformat()
            if on:
                state["force_day"] = today
            elif state.get("force_day") == today:
                state.pop("force_day")
            self.save(state)
        self.log("쿨메신저 자동 켜기·끄기: 오늘은 쉬는 날이어도 " + ("합니다" if on else "하지 않습니다"))
        return bool(on)

    def run_now(self, action):
        """설정 화면의 [지금 시험해 보기]: 시각·하루 한 번과 관계없이 한 번 켜거나 끔 (오늘 한 것으로 치지 않음)."""
        with self.lock:
            state = self.load()
            now = datetime.now()
            if action == "start":
                return self.start(state, now, mark=False)
            return self.stop(state, now, self.settings(), mark=False)

    # ---- 뒤에서 돌기 ----
    def loop(self):
        while not self.stop_event.is_set():
            try:
                self.tick()
            except Exception as e:   # 멈추지 않게 기록만
                self.log(f"쿨메신저 자동 켜기·끄기 오류: {type(e).__name__}", "warn")
            self.stop_event.wait(self.interval)

    def start_loop(self):
        if os.name != "nt":
            return
        self.thread = threading.Thread(target=self.loop, name="cool-power", daemon=True)
        self.thread.start()

    def stop_loop(self):
        self.stop_event.set()


def queue_busy(bot, today=None):
    """텔레그램에서 [보내기]를 눌렀지만 잠금 때문에 보낼 대기 중인 오늘 쪽지가 있으면 그 까닭 (끄면 못 보내므로 미룸)."""
    today = (today or datetime.now().date()).isoformat()
    lock = getattr(bot, "cool_queue_lock", None)
    if lock is None:
        return None
    with lock:
        if any(q.get("day") == today for q in getattr(bot, "cool_queue", [])):
            return "텔레그램에서 보낼 대기 중인 쪽지가 있음"
    return None


def status(config, ui=None, db=None, today=None):
    """설정 화면에 보일 상태: 실행 파일 위치(찾았는지)·마지막으로 한 일·시각 설정이 맞는지·오늘이 쉬는 날인지."""
    p = CoolPower(config, ui=ui)
    state = p.load()
    today = today or datetime.now().date()
    out = {"windows": os.name == "nt", "last": state.get("last", ""), "exe": "", "warning": "",
           "today_off": "", "today_forced": state.get("force_day") == today.isoformat()}
    try:
        out["today_off"] = school_off(db, today) or ""
    except Exception:
        out["today_off"] = school_off(None, today) or ""
    try:
        on, off = _hm(config["cool_power_on"]), _hm(config["cool_power_off"])
        if on >= off:
            out["warning"] = "켜는 시각이 끄는 시각보다 늦거나 같아 아무것도 하지 않습니다."
    except (TypeError, ValueError):
        out["warning"] = "시각 형식이 잘못되었습니다."
    if out["windows"] or ui:
        try:
            running = p.ui.running()
            out["exe"] = running[0] if running else (p.find_exe(state) or "")
            out["running"] = bool(running)
            if running and state.get("exe") != running[0]:   # 켜져 있는 쿨메신저의 위치를 기억 (다음에 켤 때)
                with p.lock:
                    fresh = p.load()
                    fresh["exe"] = running[0]
                    p.save(fresh)
            if out["running"] and hasattr(p.ui, "frame"):   # 끌 때 쓸 창을 찾을 수 있는지 (읽기만)
                out["close_ready"] = p.ui.frame()[1] or "찾음"
        except Exception:
            pass
    return out


def restart_with_a11y(*args, **kw):
    """[🔄 쿨메신저 다시 켜기] — 본체는 coolrestart.py (0.6.168 이 파일이 600줄을 넘어 나눔)."""
    from .coolrestart import restart_with_a11y as run
    return run(*args, **kw)
