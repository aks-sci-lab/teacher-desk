"""쿨메신저 자동 켜기·끄기 (0.6.108): 윈도우 쪽은 가짜(FakePower)로 바꿔 시각·하루 한 번·미루기·안전만 시험.
실제 쿨메신저가 닫기 신호로 깨끗이 끝나는지는 학교 PC 에서만 알 수 있음."""

import json
import tempfile
import threading
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

from desk import coolpower, coolsend
from desk.config import DEFAULTS, Config

EXE = r"C:\Program Files (x86)\CoolMessenger Gentoo\CoolMessenger.exe"
WED = datetime(2026, 12, 2)   # 수요일
SAT = datetime(2026, 12, 5)   # 토요일


def at(day, hhmm):
    h, m = map(int, hhmm.split(":"))
    return day.replace(hour=h, minute=m)


class FakePower:
    def __init__(self, running=False, exe=EXE, compose=False, close_problem=None, exits=True):
        self.on = running
        self.exe = exe
        self.compose = compose
        self.close_problem = close_problem
        self.exits = exits
        self.calls = []

    def running(self):
        return [self.exe or EXE] if self.on else []

    def registry_texts(self):
        return [f'"{self.exe}" /auto'] if self.exe else []

    def is_file(self, path):
        return bool(self.exe) and path == self.exe

    def launch(self, exe, *args):
        self.calls.append(("launch", exe, *args))
        self.on = True

    def compose_open(self):
        return self.compose

    def close(self):
        self.calls.append("close")
        if self.close_problem:
            return self.close_problem
        if self.exits:
            self.on = False
        return None


class CoolPowerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)   # 맨 먼저 등록 → 맨 나중에 실행 (DB 를 닫은 뒤 지움, 윈도우는 열린 파일을 못 지움)
        self.dir = Path(self.tmp.name)
        self.config = Config(self.dir / "config.json")
        self.config.update({"cool_power": True})
        self.notes, self.logs = [], []
        patches = [mock.patch.object(coolpower.time, "sleep", lambda s: None),
                   mock.patch.object(coolpower, "CLOSE_WAIT", 0.05), mock.patch.object(coolpower, "LAUNCH_WAIT", 0.05)]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def power(self, ui, busy=None):
        return coolpower.CoolPower(self.config, ui=ui, busy=busy,
                                   notify=self.notes.append, log=lambda m, level="info": self.logs.append((level, m)))

    def state(self):
        return json.loads((self.config.data_dir / coolpower.STATE_FILE).read_text(encoding="utf-8"))

    # ---- 설정 ----
    def test_defaults_and_time_check(self):
        self.assertFalse(DEFAULTS["cool_power"])   # 프로그램을 끄는 기능이라 새로 설치하면 끔
        self.assertEqual((DEFAULTS["cool_power_on"], DEFAULTS["cool_power_off"], DEFAULTS["cool_power_skip_off_days"]),
                         ("07:30", "20:00", True))
        self.config.update({"cool_power_on": "7:05"})
        self.assertEqual(self.config["cool_power_on"], "07:05")
        for bad in ("", "25:00", "07:30, 08:00", 730):
            with self.assertRaises(ValueError):
                self.config.update({"cool_power_off": bad})

    def test_plan(self):
        cfg = {"cool_power": True, "cool_power_on": "07:30", "cool_power_off": "20:00", "cool_power_skip_off_days": True}
        plan = coolpower.plan
        self.assertIsNone(plan(at(WED, "07:29"), cfg, {}))
        self.assertEqual(plan(at(WED, "07:30"), cfg, {}), "start")
        self.assertEqual(plan(at(WED, "19:59"), cfg, {}), "start")      # 늦게 켠 업무 데스크도 끄는 시각 전이면 켬
        self.assertIsNone(plan(at(WED, "12:00"), cfg, {"start": "2026-12-02"}))
        self.assertEqual(plan(at(WED, "20:00"), cfg, {"start": "2026-12-02"}), "stop")
        self.assertEqual(plan(at(WED, "20:29"), cfg, {}), "stop")
        self.assertIsNone(plan(at(WED, "20:30"), cfg, {}))              # 30분이 지나면 끄지 않음
        self.assertIsNone(plan(at(WED, "23:00"), cfg, {}))
        self.assertIsNone(plan(at(WED, "20:05"), cfg, {"stop": "2026-12-02"}))
        self.assertIsNone(plan(at(SAT, "07:30"), cfg, {}, "주말"))       # 학교 쉬는 날
        self.assertIsNone(plan(at(WED, "20:00"), cfg, {}, "겨울방학"))
        self.assertEqual(plan(at(SAT, "07:30"), dict(cfg, cool_power_skip_off_days=False), {}, "주말"), "start")
        self.assertEqual(plan(at(WED, "07:30"), cfg, {"force_day": "2026-12-02"}, "겨울방학"), "start")   # 오늘만
        self.assertIsNone(plan(at(WED, "07:30"), cfg, {"force_day": "2026-12-01"}, "겨울방학"))
        self.assertIsNone(plan(at(WED, "07:30"), dict(cfg, cool_power=False), {}))
        self.assertIsNone(plan(at(WED, "12:00"), dict(cfg, cool_power_on="21:00"), {}))   # 켜는 시각이 더 늦음
        self.assertIsNone(plan(at(WED, "20:15"), cfg, {"enabled_since": "2026-12-02 20:10"}))
        self.assertEqual(plan(at(WED, "20:15"), cfg, {"enabled_since": "2026-12-01 09:00"}), "stop")

    # ---- 학교 쉬는 날 ----
    def school_db(self, *events):
        from desk.db import DB
        db = DB(self.dir / "desk.db")
        self.addCleanup(db.close)
        for day, end, text in events:
            db.conn.execute("INSERT INTO events(date, end_date, kind, category, text) VALUES(?, ?, 'event', '학사', ?)",
                            (day, end, text))
        db.conn.commit()
        return db

    def test_school_off_days(self):
        off = coolpower.school_off
        self.assertEqual(off(None, SAT.date()), "주말")                 # 학사일정이 없으면 주말만
        self.assertIsNone(off(None, WED.date()))
        db = self.school_db(("2026-12-24", "2027-02-28", "겨울방학"), ("2026-12-02", None, "재량휴업일"),
                            ("2026-12-03", None, "3학년 현장체험학습"), ("2026-12-04", None, "체육대회"),
                            ("2026-12-23", None, "방학식"), ("2026-12-22", None, "기말고사"))
        self.assertIn("방학", off(db, datetime(2027, 1, 6).date()))
        self.assertIn("휴업", off(db, WED.date()))
        self.assertIsNone(off(db, datetime(2026, 12, 3).date()))      # 한 학년만 쉬는 행사 → 학교는 엶
        self.assertIsNone(off(db, datetime(2026, 12, 4).date()))      # 'maybe' 행사 → 여는 날 (안전한 쪽)
        self.assertIsNone(off(db, datetime(2026, 12, 23).date()))     # 방학식은 학교 가는 날
        self.assertIsNone(off(db, datetime(2026, 12, 22).date()))
        self.assertEqual(off(db, SAT.date()), "주말")

    def test_off_day_skipped_and_today_override(self):
        db = self.school_db(("2026-12-02", None, "재량휴업일"))
        ui = FakePower()
        p = coolpower.CoolPower(self.config, ui=ui, notify=self.notes.append, day_off=lambda d: coolpower.school_off(db, d))
        self.assertIsNone(p.tick(at(WED, "07:30")))
        self.assertEqual(ui.calls, [])
        self.assertEqual(coolpower.status(self.config, ui=ui, db=db, today=WED.date())["today_off"], "재량휴업일")
        with mock.patch.object(coolpower, "datetime", mock.Mock(wraps=datetime, now=lambda: WED)):
            p.force_today()
        self.assertTrue(coolpower.status(self.config, ui=ui, db=db, today=WED.date())["today_forced"])
        self.assertEqual(p.tick(at(WED, "07:31")), "쿨메신저를 켰습니다.")
        self.config.update({"cool_power_skip_off_days": False})   # 스위치를 끄면 쉬는 날에도
        ui2 = FakePower()
        p2 = coolpower.CoolPower(self.config, state_path=self.dir / "d.json", ui=ui2, day_off=lambda d: "재량휴업일")
        self.assertEqual(p2.tick(at(WED, "07:30")), "쿨메신저를 켰습니다.")

    def test_day_off_error_falls_back_to_weekends(self):
        def broken(day):
            raise RuntimeError("db")
        ui = FakePower()
        p = coolpower.CoolPower(self.config, ui=ui, day_off=broken)
        self.assertEqual(p.tick(at(WED, "07:30")), "쿨메신저를 켰습니다.")
        self.assertIsNone(coolpower.CoolPower(self.config, state_path=self.dir / "e.json", ui=FakePower(),
                                              day_off=broken).tick(at(SAT, "07:30")))

    # ---- 켜기 ----
    def test_start_once_per_day_and_after_restart(self):
        ui = FakePower()
        p = self.power(ui)
        self.assertEqual(p.tick(at(WED, "07:30")), "쿨메신저를 켰습니다.")
        self.assertEqual(ui.calls, [("launch", EXE, "--force-renderer-accessibility")])   # 0.6.125 접근성 옵션 붙여 켬
        ui.on = False                                  # 선생님이 직접 끔 → 그날은 다시 켜지 않음
        self.assertIsNone(p.tick(at(WED, "09:00")))
        self.assertIsNone(self.power(ui).tick(at(WED, "10:00")))   # 업무 데스크를 다시 켜도 두 번 하지 않음
        self.assertEqual(ui.calls, [("launch", EXE, *coolpower.LAUNCH_SWITCHES)])
        self.assertEqual(self.state()["exe"], EXE)
        self.assertEqual(self.power(ui).tick(at(WED.replace(day=3), "07:31")), "쿨메신저를 켰습니다.")   # 다음 날

    def test_start_when_desk_starts_late_or_already_running(self):
        ui = FakePower()
        self.assertIsNone(self.power(ui).tick(at(WED, "21:00")))   # 끄는 시각 뒤에 켠 업무 데스크는 켜지 않음
        self.assertEqual(self.power(ui).tick(at(WED.replace(day=3), "09:00")), "쿨메신저를 켰습니다.")
        ui2 = FakePower(running=True)
        self.tmp2 = self.dir / "b.json"
        p = coolpower.CoolPower(self.config, state_path=self.tmp2, ui=ui2, notify=self.notes.append)
        self.assertIn("이미 켜져", p.tick(at(WED, "07:30")))
        self.assertEqual(ui2.calls, [])

    def test_start_not_found_tells_once(self):
        ui = FakePower(exe=None)
        with mock.patch.dict(coolpower.os.environ, {"ProgramFiles(x86)": str(self.dir), "ProgramFiles": str(self.dir)}):
            msg = self.power(ui).tick(at(WED, "07:30"))
            self.assertIn("찾지 못해", msg)
            self.assertIsNone(self.power(ui).tick(at(WED, "07:31")))
        self.assertEqual(len(self.notes), 1)
        self.assertEqual(ui.calls, [])

    def test_start_launch_not_confirmed(self):
        ui = FakePower()
        ui.launch = lambda exe, *a: None                  # 켰지만 프로세스가 보이지 않음
        self.assertIn("확인하지 못했습니다", self.power(ui).tick(at(WED, "07:30")))
        self.assertEqual(len(self.notes), 1)

    # ---- 끄기 ----
    def test_stop_once_and_restart_cases(self):
        ui = FakePower(running=True)
        self.assertIn("껐습니다", self.power(ui).tick(at(WED, "20:00")))
        self.assertEqual(ui.calls, ["close"])
        ui.on = True                                   # 선생님이 다시 켬 → 그날은 다시 끄지 않음
        self.assertIsNone(self.power(ui).tick(at(WED, "20:10")))
        self.assertEqual(ui.calls, ["close"])
        self.assertEqual(self.notes, [])

    def test_stop_after_desk_restart_inside_and_outside_grace(self):
        self.power(FakePower()).tick(at(WED, "09:00"))   # 설정을 켠 때를 기억
        ui = FakePower(running=True)
        self.assertIn("껐습니다", self.power(ui).tick(at(WED, "20:20")))   # 20:00 에 꺼져 있던 업무 데스크를 20:20 에 켬
        ui = FakePower(running=True)
        self.assertIsNone(self.power(ui).tick(at(WED.replace(day=3), "23:00")))   # 밤에 켠 쿨메신저는 그대로
        self.assertEqual(ui.calls, [])

    def test_not_closed_right_after_enabling_late(self):
        self.config.update({"cool_power": False})
        ui = FakePower(running=True)
        p = self.power(ui)
        p.tick(at(WED, "19:00"))
        self.config.update({"cool_power": True})
        self.assertIsNone(p.tick(at(WED, "20:10")))   # 20:10 에 설정을 켬 → 오늘은 끄지 않음
        self.assertEqual(ui.calls, [])
        p.tick(at(WED.replace(day=3), "07:30"))
        self.assertIn("껐습니다", p.tick(at(WED.replace(day=3), "20:00")))   # 다음 날부터

    def test_already_off(self):
        ui = FakePower()
        self.assertIn("이미 꺼져", self.power(ui).tick(at(WED, "20:00")))
        self.assertEqual(ui.calls, [])

    def test_postpone_compose_then_close(self):
        ui = FakePower(running=True, compose=True)
        p = self.power(ui)
        self.assertIn("미룸: 쪽지 쓰기 창", p.tick(at(WED, "20:00")))
        self.assertIsNone(p.tick(at(WED, "20:01")))    # 3분 안에는 다시 보지 않음
        self.assertEqual(ui.calls, [])
        ui.compose = False
        p.next_try = 0
        self.assertIn("껐습니다", p.tick(at(WED, "20:03")))
        self.assertEqual(ui.calls, ["close"])
        self.assertEqual(sum("미룹니다" in m for _, m in self.logs), 1)

    def test_postpone_until_grace_ends_then_tell(self):
        ui = FakePower(running=True, compose=True)
        p = self.power(ui)
        p.tick(at(WED, "20:00"))
        p.next_try = 0
        msg = p.tick(at(WED, "20:28"))
        self.assertIn("오늘은 끄지 않았습니다", msg)
        self.assertEqual(ui.calls, [])
        self.assertEqual(len(self.notes), 1)
        self.assertNotIn("CoolMessenger.exe", self.notes[0])
        p.next_try = 0
        self.assertIsNone(p.tick(at(WED, "20:29")))

    def test_postpone_while_desk_uses_coolmessenger(self):
        ui = FakePower(running=True)
        p = self.power(ui)
        self.assertTrue(coolsend._lock.acquire(blocking=False))
        try:
            self.assertIn("미룸: 업무 데스크가 쿨메신저로", p.tick(at(WED, "20:00")))
        finally:
            coolsend._lock.release()
        p.next_try = 0
        p2 = self.power(ui, busy=lambda: "텔레그램에서 보낼 대기 중인 쪽지가 있음")
        self.assertIn("미룸: 텔레그램", p2.tick(at(WED, "20:05")))
        self.assertEqual(ui.calls, [])
        self.assertFalse(coolsend._lock.locked())

    def test_close_problem_or_no_exit_is_not_forced(self):
        ui = FakePower(running=True, close_problem="쿨메신저 메인 창을 찾지 못함 (로그인 전일 수 있음)")
        self.assertIn("켜 둔 채로", self.power(ui).tick(at(WED, "20:00")))
        ui2 = FakePower(running=True, exits=False)
        p = coolpower.CoolPower(self.config, state_path=self.dir / "c.json", ui=ui2, notify=self.notes.append)
        self.assertIn("강제로 끄지 않음", p.tick(at(WED, "20:00")))
        self.assertEqual(ui2.calls, ["close"])          # 한 번만 알리고, 더 세게 하지 않음
        self.assertTrue(ui2.on)
        self.assertEqual(len(self.notes), 2)
        self.assertIsNone(p.tick(at(WED, "20:05")))

    def test_try_now_does_not_count_as_today(self):
        ui = FakePower(running=True)
        p = self.power(ui)
        self.assertIn("(시험) 쿨메신저를 껐습니다", p.run_now("stop"))
        ui.on, ui.compose = True, True
        self.assertIn("(시험) 지금은 끄지 않았습니다: 쪽지 쓰기 창", p.run_now("stop"))
        self.assertEqual(p.next_try, 0)
        self.assertIn("(시험) 쿨메신저를 켰습니다", self.power(FakePower()).run_now("start"))
        state = self.state()
        self.assertNotIn("start", state)
        self.assertNotIn("stop", state)
        self.assertEqual(self.notes, [])               # 화면에서 누른 시험은 텔레그램으로 알리지 않음
        ui.compose = False
        self.assertIn("껐습니다", self.power(ui).tick(at(WED, "20:00")))   # 정한 시각에는 그대로

    def test_api(self):
        from types import SimpleNamespace
        from desk import server
        app = SimpleNamespace(config=self.config, bot=None, db=None)
        r = server.route(app, "GET", "/api/cool/power", {}, {})
        self.assertIn("last", r)
        with self.assertRaises(server.ApiError):
            server.route(app, "POST", "/api/cool/power/test", {}, {"action": "kill"})
        app.db = self.school_db()
        r = server.route(app, "POST", "/api/cool/power/today", {}, {"on": True})
        self.assertTrue(r["today_forced"])
        self.assertFalse(server.route(app, "POST", "/api/cool/power/today", {}, {"on": False})["today_forced"])
        with self.assertRaises(server.ApiError):
            server.route(app, "POST", "/api/cool/power/today", {}, {"on": "yes"})

    # ---- 실행 파일 찾기 ----
    def test_find_exe_text(self):
        self.assertEqual(coolpower.exe_from_text(f'"{EXE}" /tray'), EXE)
        self.assertEqual(coolpower.exe_from_text(r'"C:\Apps\Cool\uninst.exe",0'), r"C:\Apps\Cool\CoolMessenger.exe")
        self.assertEqual(coolpower.exe_from_text("C:\\Apps\\Cool\\"), r"C:\Apps\Cool\CoolMessenger.exe")
        self.assertIsNone(coolpower.exe_from_text(""))
        paths = coolpower.candidates(None, [f'"{EXE}"'], {"ProgramFiles(x86)": "X"})
        self.assertEqual(paths[0], EXE)
        self.assertIn(r"X\CoolMessenger Gentoo\CoolMessenger.exe", paths)
        self.assertEqual(coolpower.pick_exe(["a.exe", EXE], lambda p: True), EXE)   # 이름이 다른 파일은 고르지 않음
        self.assertIsNone(coolpower.pick_exe([EXE], lambda p: False))

    def test_exit_command_only_for_checked_version(self):
        self.assertEqual(coolpower.exit_command("5.75.80.2"), 32810)   # 트레이 [종료]
        for v in ("5.75.80.3", "5.80.0.0", "", None):
            self.assertIsNone(coolpower.exit_command(v))                # 모르는 버전은 WM_CLOSE

    def test_queue_busy(self):
        bot = type("B", (), {})()
        bot.cool_queue_lock = threading.Lock()
        bot.cool_queue = [{"day": "2026-12-01"}]
        self.assertIsNone(coolpower.queue_busy(bot, WED.date()))
        bot.cool_queue.append({"day": "2026-12-02"})
        self.assertIn("대기", coolpower.queue_busy(bot, WED.date()))

    def test_status(self):
        ui = FakePower(running=True)
        self.power(ui).tick(at(WED, "07:30"))
        s = coolpower.status(self.config, ui=ui)
        self.assertEqual(s["exe"], EXE)
        self.assertIn("켜져 있어", s["last"])
        self.config.update({"cool_power_on": "21:00"})
        self.assertIn("늦거나", coolpower.status(self.config, ui=ui)["warning"])

    def test_safety_rules_in_source(self):
        """강제로 끝내지 않고, 레지스트리·쿨메신저 폴더에 쓰지 않음."""
        src = (Path(coolpower.__file__)).read_text(encoding="utf-8")
        code = "\n".join(line.split("#")[0] for line in src.splitlines() if not line.strip().startswith(("#", '"', "-")))
        for bad in ("taskkill", "TerminateProcess", ".kill(", ".terminate(", "SetValue", "CreateKey", "DeleteKey",
                    "runas", "shell=True"):
            self.assertNotIn(bad, code, bad)
        self.assertRegex(src, r"KEY_READ")


class A11yWatchTests(unittest.TestCase):
    """0.6.167 선생님 "단추를 누르지 않아도 되게": 옵션 없이 켜진 쿨메신저를 PC 를 안 쓸 때 저절로 다시 켬."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.config = Config(Path(self.tmp.name) / "config.json")
        self.logs = []

    def run_check(self, lines, idle=True, busy=None, compose=False, times=1):
        ui = FakePower(running=True, compose=compose)
        ui.command_lines = lambda: lines
        ui.idle_ok = lambda: idle
        power = coolpower.CoolPower(self.config, ui=ui, busy=busy, log=lambda m, level="info": self.logs.append(m))
        restarts = []
        power.restart = lambda: restarts.append(1) or (True, "다시 켰습니다")
        for _ in range(times):
            power.next_a11y = 0.0
            power.tick(at(WED, "10:00"))
        return restarts

    def test_restarts_only_when_switch_missing_and_idle(self):
        self.assertEqual(self.run_check([f'"{EXE}"']), [1])
        self.assertEqual(self.run_check([f'"{EXE}" {coolpower.A11Y_SWITCH}']), [])   # 이미 옵션 있음
        self.assertEqual(self.run_check(None), [])                                    # 명령줄을 못 읽음
        self.assertEqual(self.run_check([f'"{EXE}"'], idle=False), [])                 # 선생님이 PC 를 쓰는 중
        self.assertEqual(self.run_check([f'"{EXE}"'], busy=lambda: "보내는 중"), [])   # 쪽지를 보내는 중

    def test_day_limit(self):
        self.assertEqual(len(self.run_check([f'"{EXE}"'], times=5)), coolpower.A11Y_DAY_LIMIT)


if __name__ == "__main__":
    unittest.main()
