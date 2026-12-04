"""💬 메신저 1단계 API (0.6.115): 주소록 읽어 두기·쿨메신저 쓰기 창 열기. 쿨메신저 창은 가짜(FakeComposeUI).
실제 조직도 읽기·쓰기 창 열기는 학교 PC 에서만 (0.6.5·0.6.110 에 확인한 동작을 그대로 씀)."""

import unittest
from datetime import datetime, timedelta
from types import SimpleNamespace

from desk.api import messenger
from desk.server import ApiError
from tests.test_collect import Env
from tests.test_coolcompose import FakeComposeUI


class MessengerApiTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.app = SimpleNamespace(db=self.env.db, config=self.env.config)
        self.ui = FakeComposeUI()
        messenger.UI_FACTORY = lambda: self.ui

    def tearDown(self):
        messenger.UI_FACTORY = None
        self.env.close()

    def test_refresh_saves_people_with_ext_and_note(self):
        r = messenger.messenger_people(self.app, {}, {})
        self.assertEqual(r["people"], [])
        self.assertTrue(r["stale"])
        r = messenger.messenger_people_refresh(self.app, {}, {})
        self.assertEqual([p["name"] for p in r["people"]], ["김가온", "이하늘", "김가온"])
        hanul = r["people"][1]
        self.assertEqual((hanul["dept"], hanul["ext"], hanul["note"]), ("2학년", "2345", "2-3, 담임"))
        self.assertFalse(r["stale"])
        self.assertEqual(self.ui.sent, [])
        self.assertFalse(any("김가온" in row["message"] for row in self.env.db.query("SELECT message FROM logs")))

    def test_stale_after_a_day(self):
        messenger.save_people(self.env.db, [("(김가온)1", "과학과")])
        self.assertFalse(messenger._stale(self.env.db))
        self.env.db.set_meta("cool_people_at", (datetime.now() - timedelta(hours=30)).strftime("%Y-%m-%d %H:%M"))
        self.assertTrue(messenger._stale(self.env.db))

    def test_compose_opens_window_without_sending(self):
        messenger.messenger_people_refresh(self.app, {}, {})
        r = messenger.messenger_compose(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}]})
        self.assertIn("[보내기]", r["text"])
        self.assertEqual(self.ui.sent, [])
        self.assertEqual(len(self.ui.open), 1)
        self.assertIn(("open", 12), self.ui.calls)
        # 동명이인은 부서로 구분, 주소록에 없는 사람은 거절
        messenger.messenger_compose(self.app, {}, {"people": [{"label": "(김가온)5555", "dept": "행정실"}]})
        self.assertIn(("open", 13), self.ui.calls)
        with self.assertRaises(ApiError):
            messenger.messenger_compose(self.app, {}, {"people": [{"label": "(없음)1", "dept": "과학과"}]})
        with self.assertRaises(ApiError):
            messenger.messenger_compose(self.app, {}, {"people": []})

    def test_compose_attaches_work_folder_files(self):
        """0.6.131 파일 탐색기 [✉ 쪽지에 첨부]: 색인된 업무 폴더 파일만 실제 경로로 붙임, 다른 경로는 거절."""
        import tempfile
        from pathlib import Path
        from desk import folderdoc
        messenger.messenger_people_refresh(self.app, {}, {})
        folderdoc.ensure_schema(self.env.db)
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "평가").mkdir()
            for name in ("평가/계획.hwp", "평가/결과.xlsx"):
                (Path(d) / name).write_bytes(b"x")
                self.env.db.execute("INSERT INTO folder_files(path, folder) VALUES(?, ?)", (name, folderdoc.index_key(d)))
            self.app.config.update({"folderdoc_folder": d})
            who = [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}]
            messenger.messenger_compose(self.app, {}, {"people": who, "files": ["평가/계획.hwp", "평가/결과.xlsx"]})
            self.assertEqual(self.ui.calls.count("attach"), 2)
            self.assertEqual(self.ui.sent, [])
            for bad in (["../밖.txt"], ["평가/없는파일.hwp"], "평가/계획.hwp", ["평가/계획.hwp"] * 21):
                with self.assertRaises(ApiError):
                    messenger.messenger_compose(self.app, {}, {"people": who, "files": bad})

    def test_compose_attaches_freshly_saved_file(self):
        """0.6.131 문서 창: 한글 편집기로 업무 폴더에 방금 저장해 아직 색인 전인 파일도 붙임. 업무 폴더 밖은 계속 거절."""
        import tempfile
        from pathlib import Path
        from desk import folderdoc
        messenger.messenger_people_refresh(self.app, {}, {})
        folderdoc.ensure_schema(self.env.db)
        with tempfile.TemporaryDirectory() as root:
            work = Path(root) / "업무"
            (work / "평가").mkdir(parents=True)
            (work / "평가/계획_고침.hwpx").write_bytes(b"x")
            (Path(root) / "밖.txt").write_bytes(b"x")
            self.app.config.update({"folderdoc_folder": str(work)})
            who = [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}]
            messenger.messenger_compose(self.app, {}, {"people": who, "files": ["평가/계획_고침.hwpx"]})
            self.assertEqual(self.ui.calls.count("attach"), 1)
            for bad in (["../밖.txt"], ["평가/../../밖.txt"], [str(Path(root) / "밖.txt")], ["평가"]):
                with self.assertRaises(ApiError):
                    messenger.messenger_compose(self.app, {}, {"people": who, "files": bad})

    def test_compose_error_says_window_left_open(self):
        messenger.messenger_people_refresh(self.app, {}, {})
        self.ui.fail.add("title")
        with self.assertRaises(ApiError) as e:
            messenger.messenger_compose(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}],
                                                       "title": "회의"})
        self.assertIn("열어 두었습니다", str(e.exception))

    def test_compose_body_accessibility_off(self):
        """0.6.125: 본문을 넣으려다 쿨메신저 접근성이 꺼져 있으면 423 (화면이 [🔄 쿨메신저 다시 켜기]를 보여 줌)."""
        from desk import coolwin
        messenger.messenger_people_refresh(self.app, {}, {})

        def no_body(compose, body):
            raise coolwin.A11yOff(coolwin.A11Y_TEXT, left_open=True)
        self.ui.paste_body = no_body
        with self.assertRaises(ApiError) as e:
            messenger.messenger_compose(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}],
                                                       "body": "내용"})
        self.assertEqual(e.exception.status, 423)
        self.assertEqual(self.ui.open, [])   # 본문이 빈 이 앱의 창은 닫아 둠

    def test_restart_route(self):
        calls = []
        messenger.RESTART = lambda: calls.append(1) or (True, "🔄 다시 켰습니다.")
        try:
            self.assertEqual(messenger.cool_restart(self.app, {}, {}), {"text": "🔄 다시 켰습니다."})
            messenger.RESTART = lambda: (False, "쪽지 쓰기 창이 열려 있어 다시 켜지 않았습니다.")
            with self.assertRaises(ApiError) as e:
                messenger.cool_restart(self.app, {}, {})
            self.assertEqual(e.exception.status, 409)
        finally:
            messenger.RESTART = None
        self.assertEqual(calls, [1])
        logs = [row["message"] for row in self.env.db.query("SELECT message FROM logs")]
        self.assertTrue(any("다시 켜기" in m for m in logs))

    def test_view_registered_in_menu(self):
        from pathlib import Path
        root = Path(__file__).resolve().parent.parent / "web"
        main = (root / "js" / "main.js").read_text(encoding="utf-8")
        self.assertIn("import './views/messenger.js';", main)
        self.assertIn("'today', 'messenger', 'inbox'", main)
        self.assertIn('href="/css/messenger.css"', (root / "index.html").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
