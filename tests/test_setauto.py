"""저절로 정하는 설정 칸 (2026-12-25): 쓰던 값은 그대로 두고, 비어 있거나 새로 설치한 PC 만 저절로. 가짜 폴더·가짜 LM Studio."""
import json
import re
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from desk import ai, aiclass, edufolder, localai
from desk.config import DEFAULTS, Config
from tests import test_server
from tests.test_aiclass import with_timetable
from tests.test_collect import Env

WEB = Path(__file__).resolve().parent.parent / "web" / "js"
ICAL = "https://calendar.google.com/calendar/ical/me%40gmail.com/private-abc123/basic.ics"
PUSH = "https://script.google.com/macros/s/AKfycbx" + "a" * 40 + "/exec"
# 저절로 값과 모두 다르게 쓰던 선생님의 config.json (가짜)
MINE = {"watch_enabled": False, "collect_times": ["08:30", "13:00"], "cool_power_skip_off_days": False, "coolmessenger_folder": "D:\\받은파일",
        "coolmessenger_name": "김가온", "tidy_recent_links": False, "fileorg_weekly": False, "ai_auto_class_only": True,
        "ai_base": "http://127.0.0.1:5000/v1", "gcal_push_types": ["manual"], "gdrive_pc_name": "교무실 PC",
        "pass_page_url": "https://example.org/pass/", "app_window": False, "ui_web": False, "usage_log": False,
        "telegram_mask_names": True, "gcal_mask": False, "gcal_import": False, "gcal_ical_url": ICAL, "gcal_push": False,
        "gcal_push_url": PUSH, "edufine_folder": "", "exam_ai_ok_done": True, "tidy_use_done": True, "cool_photo_fetch_off_done": True}


def js_auto():
    """web/js/setauto.js 의 AUTO 표를 파이썬 값으로."""
    body = re.search(r"export const AUTO = (\{.*?\n\});", (WEB / "setauto.js").read_text(encoding="utf-8"), re.S).group(1)
    body = re.sub(r"^\s+(\w+): ", r'"\1": ', body, flags=re.M).replace("'", '"')
    return json.loads(re.sub(r",\s*\}$", "}", body))


class KeptValueTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "config.json"

    def tearDown(self):
        self.tmp.cleanup()

    def test_screen_and_server_agree_on_the_automatic_value(self):
        auto = js_auto()
        self.assertGreater(len(auto), 12)
        for key, value in auto.items():
            self.assertEqual(value, DEFAULTS[key], key)

    def test_nothing_a_teacher_already_set_changes(self):
        self.path.write_text(json.dumps(MINE, ensure_ascii=False), encoding="utf-8")
        c = Config(self.path)
        self.assertEqual(c.notes, [])
        c.update({"school_name": "한결고"})          # 다른 칸을 고쳐 저장하고 다시 켜도
        again = Config(self.path)
        for key, value in MINE.items():
            self.assertEqual((c.values[key], again.values[key]), (value, value), key)

    def test_summary_time_accepts_auto_and_old_values(self):
        c = Config(self.path)
        self.assertEqual(c["ai_auto_class_only"], "auto")
        for v in (True, False, "auto"):
            c.update({"ai_auto_class_only": v})
            self.assertEqual(Config(self.path)["ai_auto_class_only"], v)
        for bad in ("always", 1, None):
            with self.assertRaises(ValueError):
                c.update({"ai_auto_class_only": bad})
        with self.assertRaises(ValueError):
            c.update({"watch_enabled": "auto"})     # 다른 켬/끔 칸은 그대로 엄격하게

    def test_calendar_turns_on_only_when_the_address_is_new(self):
        c = Config(self.path)
        c.update({"gcal_ical_url": ICAL})
        self.assertEqual((c["gcal_import"], c["gcal_push"]), (True, False))
        c.update({"gcal_push_url": PUSH})
        self.assertTrue(c["gcal_push"])
        c.update({"gcal_import": False, "gcal_push": False})   # 주소는 두고 꺼 두면
        c.update({"gcal_ical_url": ICAL.replace("abc123", "def456"), "gcal_push_url": PUSH.replace("aaa", "bbb", 1)})
        self.assertEqual((c["gcal_import"], c["gcal_push"]), (False, False))   # 주소를 바꿔도 꺼진 채
        c.update({"gcal_ical_url": ""})
        c.update({"gcal_ical_url": ICAL, "gcal_import": False})   # 끄겠다고 같이 보내면 그 말대로
        self.assertFalse(c["gcal_import"])


class SummaryWindowTests(unittest.TestCase):
    """밖의 AI 는 받는 대로, 이 PC 의 AI 는 수업 시간에만. 예전에 저장된 켬·끔은 그대로."""
    def setUp(self):
        self.env = Env()
        with_timetable(self.env.db)
        self.free = datetime(2026, 11, 2, 9, 45)   # 월요일 1·2교시 사이

    def tearDown(self):
        self.env.close()

    def mode(self, **values):
        self.env.config.values.update({"ai_local_guard": False, **values})
        w = aiclass.window(self.env.db, self.env.config, self.free)
        return w["mode"], w["allowed"]

    def test_auto_follows_which_ai_works(self):
        self.assertEqual(self.mode(ai_auto_class_only="auto", ai_work_provider="claude_cli"), ("always", True))
        self.assertEqual(self.mode(ai_auto_class_only="auto", ai_work_provider="local"), ("class", False))
        self.assertEqual(self.mode(ai_auto_class_only="auto", ai_work_provider="claude_cli", ai_local_guard=True), ("class", False))

    def test_saved_choice_wins(self):
        self.assertEqual(self.mode(ai_auto_class_only=True, ai_work_provider="claude_cli"), ("class", False))
        self.assertEqual(self.mode(ai_auto_class_only=False, ai_work_provider="local"), ("always", True))


class EduFolderPickTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.work = Path(self.tmp.name) / "가짜고 업무"
        self.work.mkdir()
        self.config = Config(Path(self.tmp.name) / "config.json")
        self.config.values.update(folderdoc_folder=str(self.work), edufine_folder="")
        self.new = self.work / "에듀파인 받은 공문"

    def tearDown(self):
        self.tmp.cleanup()

    def test_empty_stays_empty_unless_tidy_already_reads_it(self):
        self.assertIsNone(edufolder.heal(self.config))          # 자료 정리를 안 쓰면 말없이 읽기 시작하지 않음
        self.assertEqual((self.config["edufine_folder"], self.new.exists()), ("", False))
        self.config.values["tidy_use"] = True
        self.assertEqual(edufolder.heal(self.config), ("", str(self.new)))
        self.assertEqual(self.config["edufine_folder"], str(self.new))

    def test_first_pick_keeps_a_chosen_folder(self):
        self.config.values["edufine_folder"] = "D:\\공문"
        self.assertIsNone(edufolder.first_pick(self.config))
        self.assertEqual(self.config["edufine_folder"], "D:\\공문")
        self.config.values.update(edufine_folder="", folder_use=False)
        self.assertIsNone(edufolder.first_pick(self.config))    # 업무 폴더를 안 쓰면 만들지 않음


class LocalFindTests(unittest.TestCase):
    """LM Studio 주소 찾기: 살아 있는 지금 주소 → 1234 → lms 가 알려 주는 포트."""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.config = Config(Path(self.tmp.name) / "config.json")

    def tearDown(self):
        self.tmp.cleanup()

    def find(self, alive, lms=None):
        def models(base):
            if base not in alive:
                raise ai.AIError("LM Studio 에 연결할 수 없습니다.")
            return ["gemma"]
        with patch.object(ai, "models", models), patch.object(ai, "ttl_unsupported", lambda *a: False), \
                patch.object(localai, "_lms_port", lambda: lms):
            return localai.find(self.config)

    def test_default_address_moves_to_the_port_lms_reports(self):
        r = self.find({"http://127.0.0.1:4321/v1"}, lms=4321)
        self.assertEqual((r["base"], r["saved"], self.config["ai_base"]), ("http://127.0.0.1:4321/v1", True, "http://127.0.0.1:4321/v1"))

    def test_own_address_is_only_suggested(self):
        self.config.values["ai_base"] = "http://127.0.0.1:5000/v1"
        self.assertTrue(self.find({"http://127.0.0.1:5000/v1", DEFAULTS["ai_base"]})["saved"])   # 살아 있으면 다른 곳을 안 봄
        r = self.find({DEFAULTS["ai_base"]})
        self.assertEqual((r["base"], r["saved"], self.config["ai_base"]), (DEFAULTS["ai_base"], False, "http://127.0.0.1:5000/v1"))

    def test_nowhere_keeps_the_address_and_says_why(self):
        with self.assertRaises(ai.AIError):
            self.find(set(), lms=self.config["port"])   # 업무 데스크 자기 포트는 LM Studio 가 아님
        self.assertEqual(self.config["ai_base"], DEFAULTS["ai_base"])

    def test_lms_answer_is_read_carefully(self):
        def run(out):
            with patch.object(localai.subprocess, "run", lambda *a, **k: type("R", (), {"stdout": out})()):
                return localai._lms_port()
        self.assertEqual(run(b'{"running": true, "port": 4321}'), 4321)
        for bad in (b'{"running": false, "port": 4321}', b"", b"[1]", b'{"running": true, "port": "x"}'):
            self.assertIsNone(run(bad))
        with patch.object(localai.subprocess, "run", side_effect=FileNotFoundError):
            self.assertIsNone(localai._lms_port())


class AutoServerTests(test_server.ServerTests):
    def test_first_work_folder_sets_the_gongmun_folder_once(self):
        with tempfile.TemporaryDirectory() as t:
            a, b = Path(t) / "업무", Path(t) / "업무2"
            a.mkdir()
            b.mkdir()
            s = self.req("PUT", "/api/settings", {"folderdoc_folder": "", "edufine_folder": ""})[1]["settings"]
            self.assertEqual(self.req("POST", "/api/edufine/folder", {})[0], 400)   # 업무 폴더부터
            s = self.req("PUT", "/api/settings", {"folderdoc_folder": str(a)})[1]["settings"]
            self.assertEqual(s["edufine_folder"], str(a / "에듀파인 받은 공문"))
            self.req("PUT", "/api/settings", {"edufine_folder": ""})
            s = self.req("PUT", "/api/settings", {"folderdoc_folder": str(b)})[1]["settings"]
            self.assertEqual(s["edufine_folder"], "")                              # 바꿀 때는 비워 둔 것을 그대로
            st, r = self.req("POST", "/api/edufine/folder", {})
            self.assertEqual((st, r["settings"]["edufine_folder"]), (200, str(b / "에듀파인 받은 공문")))
            self.req("PUT", "/api/settings", {"folderdoc_folder": "", "edufine_folder": ""})

    def test_clearing_the_calendar_address_turns_it_off(self):
        self.req("PUT", "/api/settings", {"gcal_push_url": PUSH})
        r = self.req("POST", "/api/gcal", {"action": "clear_push"})[1]
        self.assertEqual((r["push_on"], r["push_set"]), (False, False))


for name in [n for n in dir(test_server.ServerTests) if n.startswith("test_")]:   # 부모의 시험이 여기서 다시 돌지 않게
    if getattr(AutoServerTests, name) is getattr(test_server.ServerTests, name):
        setattr(AutoServerTests, name, None)


if __name__ == "__main__":
    unittest.main()
