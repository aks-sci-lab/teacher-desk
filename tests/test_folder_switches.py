"""파일 정리 F4: ⚙ 설정 › 📂 업무 폴더의 큰 스위치 둘 (선생님 2026-12-08
"업무 폴더도 사용을 할지 말지 선택하게 하고 자료 정리 기능도 켜고 끌수 있게").

① 업무 폴더 쓰기(folder_use): 끄면 서버는 업무 폴더가 없는 것처럼 — 찾기·추천·관련 자료·자동 정리가 멈추고 경로는 남음.
② 자료 정리(tidy_use): 예전 스위치 셋(첨부·공문 파일·새 파일)을 하나로. 새 설치는 끔, 예전 PC 는 켜 둔 그대로.
가짜 이름(김가온·이하늘)·가짜 폴더만 씁니다.
"""
import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from desk import attachfile, chatact, fileorg, tidy
from desk.config import Config, folder_on, folder_off_text, tidy_on
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env


class ConfigSwitchTests(unittest.TestCase):
    def test_new_install_uses_folder_but_keeps_tidy_off(self):
        with tempfile.TemporaryDirectory() as d:
            c = Config(Path(d) / "config.json")
            self.assertTrue(c["folder_use"])
            self.assertFalse(c["tidy_use"])
            self.assertFalse(folder_on(c))                   # 폴더를 고르기 전에는 아무것도 안 함
            c.update({"folderdoc_folder": str(Path(d) / "업무")})
            self.assertTrue(folder_on(c))                    # 폴더를 고르면 업무 폴더 쓰기는 바로 켜짐
            self.assertFalse(tidy_on(c))                     # 자료 정리는 선생님이 켤 때만
            saved = json.loads((Path(d) / "config.json").read_text(encoding="utf-8"))
            self.assertTrue(saved["tidy_use_done"])          # 다시 켤 때 예전 PC 로 착각해 켜지 않게

    def test_old_pc_keeps_tidy_on(self):
        """선생님 PC: 예전 스위치(첨부·공문·새 파일)가 켜져 있었으면 자료 정리를 켠 채로."""
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "config.json"
            p.write_text(json.dumps({"folderdoc_folder": d, "cool_attach_sort": True, "edufine_sort": True,
                                     "fileorg_auto": True, "cool_photo_fetch_off_done": True}), encoding="utf-8")
            c = Config(p)
            self.assertTrue(c["tidy_use"])
            self.assertTrue(c["folder_use"])
            self.assertTrue(tidy_on(c))
            self.assertEqual(c.notes, [])                    # 하는 일이 같아 기록 글은 없음
            self.assertTrue(json.loads(p.read_text(encoding="utf-8"))["tidy_use_done"])
            c.update({"tidy_use": False})                    # 그 뒤 끄면 끈 채로
            self.assertFalse(Config(p)["tidy_use"])

    def test_old_pc_with_all_three_off_stays_off(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "config.json"
            p.write_text(json.dumps({"cool_attach_sort": False, "edufine_sort": False, "fileorg_auto": False}),
                         encoding="utf-8")
            self.assertFalse(Config(p)["tidy_use"])

    def test_folder_off_hides_path_from_features_but_keeps_it(self):
        with tempfile.TemporaryDirectory() as d:
            c = Config(Path(d) / "config.json")
            c.update({"folderdoc_folder": d, "tidy_use": True, "folder_use": False})
            self.assertEqual(c["folderdoc_folder"], "")
            self.assertEqual(c.get("folderdoc_folder"), "")
            self.assertEqual(c.public()["folderdoc_folder"], d)   # 설정 화면에는 고른 폴더가 그대로 보임
            self.assertFalse(folder_on(c))
            self.assertFalse(tidy_on(c))                     # 업무 폴더를 안 쓰면 자료 정리도 쉼
            self.assertIn("업무 폴더 쓰기가 꺼져", folder_off_text(c))
            c.update({"folder_use": True})
            self.assertEqual(c["folderdoc_folder"], d)
            self.assertTrue(tidy_on(c))

    def test_old_switches_can_no_longer_be_saved(self):
        with tempfile.TemporaryDirectory() as d:
            c = Config(Path(d) / "config.json")
            c.update({"cool_attach_sort": True, "fileorg_auto": True})   # 예전 화면이 보내도 무시
            self.assertFalse(tidy_on(c))
            with self.assertRaises(ValueError):
                c.update({"tidy_use": "on"})


class WorkersFollowSwitchTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        tmp = Path(self.env.tmp.name).resolve()
        self.work, self.down = tmp / "업무", tmp / "받은파일"
        self.work.mkdir()
        self.down.mkdir()
        self.env.config.values.update(folderdoc_folder=str(self.work), tidy_use=True, ai_enabled=True)
        self.org = fileorg.Organizer(self.env.db, self.env.config, tmp / "fo")
        self.filer = attachfile.Filer(self.env.db, self.env.config, self.org, download_dir=lambda: self.down)
        self.auto = tidy.AutoTidy(self.env.db, self.env.config, self.org, download_dir=lambda: self.down)
        self.weekly = fileorg.WeeklyTidy(self.env.db, self.env.config, self.org, bot=None)
        self.friday = datetime(2026, 12, 11, 16, 50)

    def tearDown(self):
        self.env.close()

    def test_tidy_switch_stops_all_auto_sorting(self):
        self.assertTrue(self.filer.enabled() and self.filer.edufine_on() and self.auto.enabled())
        self.assertTrue(self.weekly.due(self.friday))
        self.env.config.values["tidy_use"] = False
        self.assertFalse(self.filer.enabled() or self.filer.edufine_on() or self.auto.enabled())
        self.assertFalse(self.weekly.due(self.friday))
        (self.down / "가정통신문.hwp").write_bytes(b"x")
        self.assertEqual(self.filer.scan(), 0)
        self.assertTrue((self.down / "가정통신문.hwp").exists())

    def test_folder_switch_stops_tidy_too(self):
        self.auto.sync()
        self.assertIsNotNone(self.env.db.get_meta(tidy.AUTO_META_SINCE))
        self.env.config.values["folder_use"] = False
        self.assertFalse(self.filer.enabled() or self.auto.enabled() or self.weekly.due(self.friday))
        self.assertFalse(self.auto.sync())
        self.assertIsNone(self.env.db.get_meta(tidy.AUTO_META_SINCE))   # 다시 켜면 그때 있던 파일부터
        self.assertEqual(self.env.config.values["folderdoc_folder"], str(self.work))

    def test_chat_cards_say_when_off(self):
        self.env.config.values["tidy_use"] = False
        p = chatact.plan(self.env.db, self.env.config, "업무 폴더 파일 정리해 줘")
        # F-c: '파일 정리' 는 정리 기다리는 파일 팝업으로 (자료 정리를 끈 PC 는 화면이 ⚙ 설정을 엶, aidock.js)
        self.assertEqual((p["kind"], p["view"]), ("open", "tidy"))
        self.env.config.values["folder_use"] = False
        p = chatact.plan(self.env.db, self.env.config, "협의회 회의록 문서 만들어 줘")
        self.assertEqual(p["kind"], "doc")
        self.assertEqual(p["files"], [])
        self.assertIn("업무 폴더 쓰기가 꺼져", p["warn"][0])


class SettingsApiTests(ApiBase):
    def test_folder_off_hides_files_from_search(self):
        work = Path(self.env.tmp.name) / "업무"
        work.mkdir()
        self.env.config.values["folderdoc_folder"] = str(work)
        from desk import folderdoc
        folderdoc.ensure_schema(self.env.db)
        self.env.db.execute("INSERT INTO folder_files(path, folder, text, mtime) VALUES(?,?,?,?)",
                            ("2026학년도/평가/김가온 수행평가 안내.hwp", folderdoc.index_key(str(work)),
                             "수행평가 안내 채점 기준", 0))
        code, r = self.req("GET", "/api/folderdoc/search?q=" + "%EC%88%98%ED%96%89%ED%8F%89%EA%B0%80")   # 수행평가
        self.assertEqual(code, 200)
        self.assertEqual(len(r["files"]), 1)
        code, r = self.req("PUT", "/api/settings", {"folder_use": False})
        self.assertEqual(code, 200)
        self.assertFalse(r["settings"]["folder_use"])
        self.assertEqual(r["settings"]["folderdoc_folder"], str(work))   # 화면에는 폴더가 남아 보임
        code, r = self.req("GET", "/api/folderdoc/search?q=" + "%EC%88%98%ED%96%89%ED%8F%89%EA%B0%80")
        self.assertEqual(r["files"], [])
        self.assertEqual(self.env.db.one("SELECT COUNT(*) AS n FROM folder_files")["n"], 1)   # 색인은 지우지 않음

    def test_tidy_switch_from_settings_and_tidy_screen_is_one(self):
        work = Path(self.env.tmp.name) / "업무"
        work.mkdir()
        self.env.config.values["folderdoc_folder"] = str(work)
        code, r = self.req("PUT", "/api/settings", {"tidy_use": True})
        self.assertEqual(code, 200)
        code, r = self.req("GET", "/api/tidy")
        self.assertTrue(r["auto"]["on"])
        code, r = self.req("POST", "/api/tidy/auto", {"on": False})   # 정리 도우미에서 끄면 설정도 꺼짐
        self.assertFalse(r["on"])
        self.assertFalse(self.env.config["tidy_use"])


if __name__ == "__main__":
    unittest.main()
