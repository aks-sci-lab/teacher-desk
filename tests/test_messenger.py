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
        self.checks = []
        test = self

        class Check:   # 가짜 보낸 쪽지 맞춰 보기 (진짜는 쿨메신저 .udb 를 읽음)
            def before(self):
                return self

            def after(self, names, files, body):
                test.checks.append({"names": names, "files": files, "body": body})
                return {"state": "ok", "text": "확인"}
        messenger.SENT_CHECK = Check

    def tearDown(self):
        messenger.UI_FACTORY = None
        messenger.SENT_CHECK = None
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
        r = messenger.messenger_send(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}], "in_cool": True})
        self.assertIn("[보내기]", r["text"])
        self.assertEqual(self.ui.sent, [])
        self.assertEqual(len(self.ui.open), 1)
        self.assertIn(("open", 12), self.ui.calls)
        # 동명이인은 부서로 구분, 주소록에 없는 사람은 거절
        messenger.messenger_send(self.app, {}, {"people": [{"label": "(김가온)5555", "dept": "행정실"}], "in_cool": True})
        self.assertIn(("open", 13), self.ui.calls)
        with self.assertRaises(ApiError):
            messenger.messenger_send(self.app, {}, {"people": [{"label": "(없음)1", "dept": "과학과"}], "in_cool": True})
        with self.assertRaises(ApiError):
            messenger.messenger_send(self.app, {}, {"people": [], "in_cool": True})

    def test_attach_work_file_copies_into_outbox(self):
        """0.6.136 문서 창 아이콘·파일을 메신저에 끌어 놓기: 색인된 업무 폴더 파일을 보낼 파일 꾸러미에 복사해 번호를 줌.
        그 번호로 바로 보내짐. 업무 폴더 밖·없는 파일·폴더는 거절."""
        import tempfile
        from pathlib import Path
        from desk import folderdoc
        messenger.messenger_people_refresh(self.app, {}, {})
        folderdoc.ensure_schema(self.env.db)
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "평가").mkdir()
            (Path(d) / "평가/계획.hwp").write_bytes(b"plan")
            self.env.db.execute("INSERT INTO folder_files(path, folder) VALUES(?, ?)", ("평가/계획.hwp", folderdoc.index_key(d)))
            self.app.config.update({"folderdoc_folder": d})
            r = messenger.messenger_attach_work(self.app, {}, {"path": "평가/계획.hwp"})
            self.assertEqual((r["name"], r["size"], r["path"]), ("계획.hwp", 4, "평가/계획.hwp"))
            self.assertEqual((messenger._outbox(self.app) / r["id"]).read_bytes(), b"plan")
            self.assertEqual(messenger._upload_paths(self.app, [r["id"]]), [messenger._outbox(self.app) / r["id"]])
            sent = messenger.messenger_send(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}],
                                                           "body": "자료 보냅니다", "files": [r["id"]]})
            self.assertIn("보냈", sent["text"])
            self.assertEqual(self.checks[-1]["files"], ["계획.hwp"])
            for bad in ("../밖.txt", "평가/없는파일.hwp", "평가", "", None):
                with self.assertRaises(ApiError):
                    messenger.messenger_attach_work(self.app, {}, {"path": bad})

    def test_attach_work_file_freshly_saved(self):
        """0.6.136 한글 편집기로 업무 폴더에 방금 저장해 아직 색인 전인 파일도 붙임. 업무 폴더 밖은 계속 거절."""
        import tempfile
        from pathlib import Path
        from desk import folderdoc
        folderdoc.ensure_schema(self.env.db)
        with tempfile.TemporaryDirectory() as root:
            work = Path(root) / "업무"
            (work / "평가").mkdir(parents=True)
            (work / "평가/계획_고침.hwpx").write_bytes(b"x")
            (Path(root) / "밖.txt").write_bytes(b"x")
            self.app.config.update({"folderdoc_folder": str(work)})
            r = messenger.messenger_attach_work(self.app, {}, {"path": "평가/계획_고침.hwpx"})
            self.assertTrue((messenger._outbox(self.app) / r["id"]).is_file())
            for bad in ("../밖.txt", "평가/../../밖.txt", str(Path(root) / "밖.txt"), "평가"):
                with self.assertRaises(ApiError):
                    messenger.messenger_attach_work(self.app, {}, {"path": bad})

    def test_attach_made_document(self):
        """D-a(12-09 흐름 검토 '만든 문서를 쪽지에 못 붙임'): 문서 작성 '만든 문서'(업무 폴더 밖 data/documents)도
        이름(output)으로 붙여 보냄. 폴더를 벗어나는 이름·없는 이름·다른 종류는 거절."""
        from pathlib import Path
        messenger.messenger_people_refresh(self.app, {}, {})
        out = Path(self.app.config.data_dir) / "documents"
        out.mkdir(parents=True, exist_ok=True)
        (out / "회신 보고서.hwpx").write_bytes(b"made")
        (out / "메모.txt").write_bytes(b"x")
        r = messenger.messenger_attach_work(self.app, {}, {"output": "회신 보고서.hwpx"})
        self.assertEqual((r["name"], r["size"], r["output"]), ("회신 보고서.hwpx", 4, "회신 보고서.hwpx"))
        self.assertNotIn("path", r)
        self.assertEqual((messenger._outbox(self.app) / r["id"]).read_bytes(), b"made")
        sent = messenger.messenger_send(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}],
                                                       "body": "보고서 보냅니다", "files": [r["id"]]})
        self.assertIn("보냈", sent["text"])
        self.assertEqual(self.checks[-1]["files"], ["회신 보고서.hwpx"])
        for bad in ("../회신 보고서.hwpx", "없는 문서.hwpx", "메모.txt", ".숨김.hwpx"):
            with self.assertRaises(ApiError):
                messenger.messenger_attach_work(self.app, {}, {"output": bad})

    def test_compose_error_says_window_left_open(self):
        messenger.messenger_people_refresh(self.app, {}, {})
        self.ui.fail.add("title")
        with self.assertRaises(ApiError) as e:
            messenger.messenger_send(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}],
                                                    "title": "회의", "in_cool": True})
        self.assertIn("열어 두었습니다", str(e.exception))

    def test_compose_body_accessibility_off(self):
        """0.6.125 본문을 넣으려다 쿨메신저 접근성이 꺼져 있으면 → 0.6.173 묻지 않고 옵션으로 다시 켠 뒤 한 번 더.
        다시 켜지 못하면 423 (까닭과 함께, 보낸 것 없음)."""
        from desk import coolwin
        messenger.messenger_people_refresh(self.app, {}, {})
        tries = []
        real = self.ui.paste_body

        def no_body_once(compose, body):
            tries.append(1)
            if len(tries) == 1:
                raise coolwin.A11yOff(coolwin.A11Y_TEXT, left_open=True)
            return real(compose, body)
        self.ui.paste_body = no_body_once
        restarts = []
        old = messenger.RESTART
        messenger.RESTART = lambda: restarts.append(1) or (True, "다시 켰습니다.")
        try:
            r = messenger.messenger_send(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}],
                                                        "body": "내용", "in_cool": True})
            self.assertIn("채워 두었습니다", r["text"])
            self.assertEqual((len(tries), restarts), (2, [1]))

            def no_body(compose, body):
                raise coolwin.A11yOff(coolwin.A11Y_TEXT, left_open=True)
            self.ui.paste_body = no_body
            self.ui.open = []
            messenger.RESTART = lambda: (False, "쓰기 창이 열려 있어 다시 켜지 않았습니다.")
            with self.assertRaises(ApiError) as e:
                messenger.messenger_send(self.app, {}, {"people": [{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}],
                                                        "body": "내용", "in_cool": True})
            self.assertEqual(e.exception.status, 423)
            self.assertIn("쓰기 창이 열려", e.exception.message)
            self.assertEqual(self.ui.open, [])   # 본문이 빈 이 앱의 창은 닫아 둠
        finally:
            messenger.RESTART = old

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

    def test_save_attach_moves_received_or_fetches(self):
        """0.6.145 쪽지 첨부를 끌어 업무 폴더의 폴더에 놓기: 받아 둔 첨부는 그 폴더로 옮기고(기록·색인 경로 따라감),
        아직이면 쿨메신저가 받게 한 뒤(가짜 받기) 그 폴더로. 같은 이름이면 '(2)'. 바깥 폴더·다른 쪽지 첨부는 거절."""
        import tempfile
        from pathlib import Path
        from desk import attachfile
        from desk.collect import add_text_item
        moved = []
        self.app.fileorg = SimpleNamespace(_moved=lambda root, pairs: moved.extend(pairs))
        with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as down:
            root = Path(d)
            (root / "받은 파일").mkdir()
            (root / "2026학년도/평가").mkdir(parents=True)
            (root / "받은 파일/안내.hwp").write_bytes(b"hwp")
            (root / "2026학년도/평가/사진.jpg").write_bytes(b"old")
            self.app.config.update({"folderdoc_folder": d})
            it = add_text_item(self.env.db, "cool", "자료 보냅니다\n(첨부 파일: 안내.hwp, 사진.jpg)\n\n(보낸 사람: 김가온)",
                               title="평가 자료", received_at="2026-12-04 11:00:00", file_path="C:\\가짜.udb#9")["id"]
            attachfile.ensure_schema(self.env.db)
            self.env.db.execute("INSERT INTO attach_files(item_id, name, path, category, how, at) VALUES(?, ?, ?, ?, ?, ?)",
                                (it, "안내.hwp", str(root / "받은 파일/안내.hwp"), "", "받은 파일", "2026-12-04 11:01"))
            save = lambda **b: messenger.messenger_save_attach(self.app, {}, {"item_id": it, **b})
            # 1) 받아 둔 첨부 → 고른 폴더로 옮김
            r = save(name="안내.hwp", dir="2026학년도/평가")
            self.assertEqual((r["path"], r["fetched"]), ("2026학년도/평가/안내.hwp", False))
            self.assertEqual((root / "2026학년도/평가/안내.hwp").read_bytes(), b"hwp")
            self.assertFalse((root / "받은 파일/안내.hwp").exists())
            self.assertEqual(moved, [("받은 파일/안내.hwp", "2026학년도/평가/안내.hwp")])
            self.assertEqual([x["path"] for x in attachfile.for_item(self.env.db, it)], [str(root / "2026학년도/평가/안내.hwp")])
            self.assertTrue(save(name="안내.hwp", dir="2026학년도/평가")["same"])   # 이미 그 폴더
            # 2) 아직 받지 않은 첨부: 이 PC 가 윈도우가 아니면 거절, 가짜 받기를 끼우면 받아서 그 폴더로 (같은 이름은 '(2)')
            if messenger.os.name != "nt":   # 윈도우에서는 진짜 쿨메신저를 부르게 되므로 이 확인만 건너뜀
                with self.assertRaises(ApiError):
                    save(name="사진.jpg", dir="2026학년도/평가")
            calls = []

            def fake_fetch(title, received_at, sender, log=None, names=()):
                calls.append((title, sender, list(names)))
                (Path(down) / "사진.jpg").write_bytes(b"new")
                return [str(Path(down) / "사진.jpg")]
            messenger.FETCH = fake_fetch
            try:
                r = save(name="사진.jpg", dir="2026학년도/평가")
            finally:
                messenger.FETCH = None
            self.assertEqual(calls, [("평가 자료", "김가온", ["안내.hwp", "사진.jpg"])])
            self.assertEqual((r["path"], r["fetched"]), ("2026학년도/평가/사진 (2).jpg", True))
            self.assertEqual((root / "2026학년도/평가/사진 (2).jpg").read_bytes(), b"new")
            self.assertEqual((root / "2026학년도/평가/사진.jpg").read_bytes(), b"old")   # 덮어쓰지 않음
            self.assertFalse((Path(down) / "사진.jpg").exists())
            rec = [x for x in attachfile.for_item(self.env.db, it) if x["name"] == "사진 (2).jpg"]
            self.assertEqual((len(rec), rec[0]["how"]), (1, "직접"))
            # 3) 거절: 업무 폴더 밖·없는 폴더·이 쪽지 첨부가 아닌 이름·보낸 쪽지
            for bad in ({"name": "안내.hwp", "dir": "../밖"}, {"name": "안내.hwp", "dir": "없는 폴더"}, {"name": "다른.hwp", "dir": ""}):
                with self.assertRaises(ApiError):
                    save(**bad)
            sent = add_text_item(self.env.db, "cool_sent", "보냄\n(첨부 파일: 안내.hwp)", title="보냄", file_path="C:\\가짜.udb#sent:1")["id"]
            with self.assertRaises(ApiError):
                messenger.messenger_save_attach(self.app, {}, {"item_id": sent, "name": "안내.hwp", "dir": ""})

    def test_open_attach_puts_file_in_work_folder_and_index(self):
        """0.6.146 받은 쪽지 첨부 [열기] (선생님 "메신저에서 첨부파일 열면 팝업으로 첨부파일이 열리고 첨부한 상태로 답장"):
        업무 폴더에 받아 둔 첨부는 그 자리 그대로 색인에 넣어 바로 열리게, 아직이면 쿨메신저가 받게 한 뒤(가짜 받기) 자동 분류
        자리로(분류기가 없으면 '학년도/받은 파일'), 앱 안에서 못 보는 종류는 원래 프로그램으로. 다른 쪽지 첨부·보낸 쪽지는 거절."""
        import tempfile
        import time
        from pathlib import Path
        from desk import attachfile, fileorg, filetags, folderdoc
        from desk.collect import add_text_item
        with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as down:
            root = Path(d)
            (root / "받은 파일").mkdir()
            (root / "받은 파일/회의 안내.txt").write_text("12월 협의회 안내", encoding="utf-8")
            self.app.config.update({"folderdoc_folder": d})
            it = add_text_item(self.env.db, "cool", "자료 보냅니다\n(첨부 파일: 회의 안내.txt, 계획.hwp, 사진.jpg)\n\n(보낸 사람: 김가온)",
                               title="평가 자료", received_at="2026-12-04 11:00:00", file_path="C:\\가짜.udb#9")["id"]
            attachfile.ensure_schema(self.env.db)
            self.env.db.execute("INSERT INTO attach_files(item_id, name, path, category, how, at) VALUES(?, ?, ?, ?, ?, ?)",
                                (it, "회의 안내.txt", str(root / "받은 파일/회의 안내.txt"), "", "받은 파일", "2026-12-04 11:01"))
            open_ = lambda **b: messenger.messenger_open_attach(self.app, {}, {"item_id": it, **b})
            # 1) 업무 폴더에 받아 둔 첨부: 옮기지 않고 색인에 넣음 (전에는 색인 전이라 [열기]가 막혔음)
            folderdoc.ensure_schema(self.env.db)
            with self.assertRaises(filetags.TagError):
                filetags.file_path(self.env.db, d, "받은 파일/회의 안내.txt")
            r = open_(name="회의 안내.txt")
            self.assertEqual((r["path"], r["fetched"], r["viewable"], r["ext"]), ("받은 파일/회의 안내.txt", False, True, ".txt"))
            self.assertEqual(filetags.file_path(self.env.db, d, r["path"]), (root / "받은 파일/회의 안내.txt").resolve())
            row = self.env.db.one("SELECT text, error FROM folder_files WHERE path = ?", (r["path"],))
            self.assertEqual((row["text"].strip(), row["error"]), ("12월 협의회 안내", None))
            self.assertTrue(open_(name="회의 안내.txt")["viewable"])   # 두 번째도 그대로
            # 2) 아직 받지 않은 첨부: 쿨메신저가 받게 한 뒤 자동 분류기가 정한 자리로 (분류기 기록이 새 기록)
            calls = []

            def fake_fetch(title, received_at, sender, log=None, names=()):
                calls.append((title, sender))
                f = Path(down) / ("계획.hwp" if not calls[1:] else "사진.jpg")
                f.write_bytes(b"new")
                return [str(f)]

            def fake_file(files, item, on=None):
                self.assertTrue(on)   # 자동 분류가 꺼져 있어도 선생님이 연 첨부는 옮김
                dst = root / "2026학년도/평가" / Path(files[0]).name
                dst.parent.mkdir(parents=True, exist_ok=True)
                Path(files[0]).replace(dst)
                self.env.db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?, ?, ?, ?, ?, ?, ?)",
                                    (item["id"], dst.name, str(files[0]), str(dst), "평가", "낱말", "2026-12-04 11:02"))
                return [{"path": str(dst), "how": "낱말"}]
            self.app.attach_filer = SimpleNamespace(file=fake_file)
            messenger.FETCH = fake_fetch
            try:
                r = open_(name="계획.hwp")
                self.assertEqual((r["path"], r["fetched"], r["viewable"]), ("2026학년도/평가/계획.hwp", True, True))
                self.assertEqual(calls, [("평가 자료", "김가온")])
                self.assertTrue(self.env.db.one("SELECT 1 FROM folder_files WHERE path = ?", (r["path"],)))   # 읽지 못한 hwp 도 색인 줄은 남김
                self.assertEqual(open_(name="계획.hwp")["fetched"], False)   # 이제 받아 둔 첨부
                # 3) 분류기가 없으면 '학년도/받은 파일' 로, 앱 안에서 못 보는 그림은 원래 프로그램으로 (가짜)
                del self.app.attach_filer
                opened = []
                messenger.OPEN_ORIGINAL = opened.append
                r = open_(name="사진.jpg", original=True)
            finally:
                messenger.FETCH = None
                messenger.OPEN_ORIGINAL = None
            year = fileorg.school_year(time.time())
            self.assertEqual((r["path"], r["viewable"], r["opened"]), (f"{year}학년도/받은 파일/사진.jpg", False, True))
            self.assertEqual(opened, [str(root / r["path"])])
            rec = [x for x in attachfile.for_item(self.env.db, it) if x["name"] == "사진.jpg"]
            self.assertEqual((len(rec), rec[0]["how"]), (1, "받은 파일"))
            self.assertFalse((Path(down) / "사진.jpg").exists())
            # 4) 거절: 이 쪽지 첨부가 아닌 이름·보낸 쪽지·업무 폴더를 안 정함
            with self.assertRaises(ApiError):
                open_(name="다른.hwp")
            sent = add_text_item(self.env.db, "cool_sent", "보냄\n(첨부 파일: 안내.hwp)", title="보냄", file_path="C:\\가짜.udb#sent:1")["id"]
            with self.assertRaises(ApiError):
                messenger.messenger_open_attach(self.app, {}, {"item_id": sent, "name": "안내.hwp"})
            self.app.config.update({"folderdoc_folder": ""})
            with self.assertRaises(ApiError):
                open_(name="회의 안내.txt")

    def reply_item(self, sender="이하늘", source="cool", title="협의회 안내 자료입니다"):
        from desk.collect import add_text_item
        self.n = getattr(self, "n", 0) + 1   # 같은 글은 한 번만 들어가므로 쪽지마다 번호
        tail = f"\n\n(보낸 사람: {sender})" if sender else ""
        return add_text_item(self.env.db, source, f"협의회 자료 보내 드립니다 ({self.n})" + tail, title=title,
                             received_at="2026-11-17 13:45:00", file_path=f"C:\\가짜.udb#{self.n}")["id"]

    def send(self, **body):
        return messenger.messenger_send(self.app, {}, body)

    def test_reply_sends_through_cool_reply_window(self):
        """0.6.134 선생님 결정 '모두 바로 보내기': 메신저에서 쓴 답장 → 메시지관리함에서 그 쪽지를 골라 [회신] 창에
        'RE: 제목'·내용을 넣고 [보내기]까지. 보낸 뒤 보낸 쪽지 기록 맞춰 보기 결과를 돌려줌."""
        messenger.messenger_people_refresh(self.app, {}, {})
        r = self.send(reply_to=self.reply_item(), body="확인했습니다")
        self.assertTrue(r["sent"])
        self.assertIn(("reply", 1), self.ui.calls)
        self.assertEqual(self.ui.sent[-1]["title"], "RE: 협의회 안내 자료입니다")
        self.assertEqual(self.ui.sent[-1]["body"], "확인했습니다")
        self.assertEqual(self.ui.mgrs, [])   # 이 앱이 연 메시지관리함은 닫음
        self.assertEqual(r["check"]["state"], "ok")
        self.assertEqual(self.checks[-1]["names"], ["이하늘"])

    def test_sent_reply_with_file_shows_right_away(self):
        """2026-12-29 선생님 "첨부파일 추가해서 답장 보낸게 메신져에 표시 안되": 보낸 답장이 실시간 감시를 기다리지 않고
        바로 그분과의 대화에 첨부 이름과 함께 있고, 뒤이은 수집이 같은 쪽지를 두 번 담지 않음."""
        import sqlite3
        from pathlib import Path
        from desk.collect import Collector
        from tests.test_cool_sent import add, school_udb
        path = Path(self.env.tmp.name) / "가짜.udb"
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        school_udb(path, recv=[("<p>명단 파일 보내 주세요</p>", "명단 요청", "이하늘(이하늘)", now)])
        self.app.config.update({"coolmessenger_path": str(path), "edufine_folder": "", "coolmessenger_folder": ""})
        self.app.collector = Collector(self.env.db, self.app.config)
        self.app.collector.run("watch")
        item = self.env.db.one("SELECT id FROM items WHERE source = 'cool'")["id"]
        messenger.messenger_people_refresh(self.app, {}, {})
        up = messenger.messenger_upload(self.app, {}, {"name": "명단(최종).xlsx", messenger.RAW_KEY: b"x"})

        class Check:   # 쿨메신저가 보낸 쪽지 기록에 한 줄 적은 것처럼
            def before(self):
                return self

            def after(self, names, files, body):
                conn = sqlite3.connect(path)
                add(conn, sent=[(f"<p>{body}</p>", "RE: 명단 요청", "이하늘(이하늘)", now, files[0])])
                conn.close()
                return {"state": "ok", "text": "확인"}
        messenger.SENT_CHECK = Check
        self.assertTrue(self.send(reply_to=item, body="명단 보냅니다", files=[up["id"]])["sent"])
        from desk import memothread
        talk = lambda: memothread.thread(self.env.db, self.env.db.one("SELECT * FROM items WHERE id = ?", (item,)))["messages"]
        self.assertEqual([(m["mine"], m["text"], m["attach_names"]) for m in talk()],
                         [(False, "명단 파일 보내 주세요", []), (True, "명단 보냅니다", ["명단(최종).xlsx"])])
        self.app.collector.run("watch")
        self.assertEqual(len(talk()), 2)

    def test_save_sent_never_breaks_sending(self):
        """쪽지 파일을 못 찾거나 수집이 도는 중이면 조용히 실시간 수집에 맡김."""
        from desk import replyneed
        from desk.collect import Collector
        self.assertFalse(replyneed.save_sent(self.app))   # 수집기 없음
        self.app.collector = Collector(self.env.db, self.app.config)
        self.app.config.update({"coolmessenger_path": "/없는/가짜.udb"})
        self.assertFalse(replyneed.save_sent(self.app))
        with self.app.collector.lock:
            self.assertFalse(replyneed.save_sent(self.app, wait=0.01))
        self.assertFalse(self.app.collector.lock.locked())

    def test_reply_with_more_people_and_file(self):
        """답장에 사람을 더하고(원래 보낸 분이 조직도에 여럿이어도) 올린 파일을 붙여 바로 보냄."""
        messenger.messenger_people_refresh(self.app, {}, {})
        up = messenger.messenger_upload(self.app, {}, {"name": "회의록.hwp", messenger.RAW_KEY: b"hwp"})
        self.ui.list = [["(김가온)", "모둠 자료", "2026/11/17 13:45:10 (화)", ""]]
        r = self.send(reply_to=self.reply_item(sender="김가온", title="모둠 자료"), body="자료 같이 봐 주세요",
                      people=[{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}], files=[up["id"]])
        self.assertTrue(r["sent"])
        self.assertEqual(self.ui.sent[-1]["body"], "자료 같이 봐 주세요")
        self.assertIn(("add", "(이하늘)2345(2-3, 담임)"), self.ui.calls)
        self.assertEqual(self.checks[-1]["names"], ["김가온", "이하늘"])
        self.assertEqual(self.checks[-1]["files"], ["회의록.hwp"])
        self.assertFalse((messenger._outbox(self.app) / up["id"]).exists())   # 보낸 파일 꾸러미는 지움

    def test_new_memo_to_many_sends_directly(self):
        messenger.messenger_people_refresh(self.app, {}, {})
        r = self.send(people=[{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}, {"label": "(김가온)5555", "dept": "행정실"}],
                      title="회의", body="내일 회의 있습니다")
        self.assertTrue(r["sent"])
        self.assertEqual(len(self.ui.sent), 1)
        self.assertEqual(self.checks[-1]["names"], ["이하늘", "김가온"])
        with self.assertRaises(ApiError):   # 내용 없이 바로 보내기는 안 됨
            self.send(people=[{"label": "(이하늘)2345(2-3, 담임)", "dept": "2학년"}], body=" ")
        with self.assertRaises(ApiError):   # 받는 사람 없음
            self.send(body="내용")

    def test_in_cool_leaves_window_for_teacher(self):
        """선생님 "테스트 해보고 안되면" 되돌릴 길: in_cool 이면 채우기만 하고 [보내기]는 쿨메신저 창에서."""
        messenger.messenger_people_refresh(self.app, {}, {})
        r = self.send(reply_to=self.reply_item(), body="확인했습니다", in_cool=True)
        self.assertFalse(r["sent"])
        self.assertIn("[보내기]", r["text"])
        self.assertEqual(self.ui.sent, [])
        self.assertEqual(self.checks, [])

    def test_reply_falls_back_only_for_one_known_sender(self):
        messenger.messenger_people_refresh(self.app, {}, {})
        self.ui.fail.add("reply")
        r = self.send(reply_to=self.reply_item(), body="네")
        self.assertIn(("open", 12), self.ui.calls)   # 이하늘(한 명) → 새 쪽지로
        self.assertTrue(r["notes"])
        with self.assertRaises(ApiError):   # 김가온은 주소록에 두 명 → 엉뚱한 분께 가지 않게 멈춤
            self.send(reply_to=self.reply_item(sender="김가온"), body="네")
        self.assertNotIn(("open", 11), self.ui.calls)
        self.assertNotIn(("open", 13), self.ui.calls)

    def test_reply_not_found_offers_new_memo(self):
        """0.6.166 학교 PC: 관리함에서 원래 쪽지를 못 찾아 [회신]이 안 열리고 같은 이름이 둘 → 409 + 받는 분 후보.
        화면이 한 분을 골라 같은 내용·첨부로 새 쪽지(reply_to 없이, 제목 'RE: …')를 보냄."""
        messenger.messenger_people_refresh(self.app, {}, {})
        up = messenger.messenger_upload(self.app, {}, {"name": "안내.pdf", messenger.RAW_KEY: b"pdf"})
        self.ui.list = [["(박민수)", "다른 쪽지", "2026/11/17 09:00:00 (화)", ""]]   # 관리함 목록에 그 쪽지가 없음
        with self.assertRaises(ApiError) as e:
            self.send(reply_to=self.reply_item(sender="김가온", title="모둠 자료"), body="테스트", files=[up["id"]])
        self.assertEqual(e.exception.status, 409)
        self.assertIn("새 쪽지", e.exception.message)
        self.assertEqual([p["dept"] for p in e.exception.extra["new_memo"]], ["과학과", "행정실"])
        self.assertEqual(self.ui.sent, [])
        pick = e.exception.extra["new_memo"][1]
        r = self.send(people=[{"label": pick["label"], "dept": pick["dept"]}], title="RE: 모둠 자료", body="테스트",
                      files=[up["id"]])   # 실패한 동안 올린 파일은 그대로 남아 있음
        self.assertTrue(r["sent"])
        self.assertIn(("open", 13), self.ui.calls)
        self.assertEqual(self.ui.sent[-1]["title"], "RE: 모둠 자료")
        self.assertEqual(self.checks[-1]["files"], ["안내.pdf"])

    def test_reply_same_person_in_two_depts_falls_back(self):
        """조직도 글(이름·내선 번호)이 똑같으면 한 분이 여러 부서에 있는 것 → [회신]이 안 열려도 첫 부서로 새 쪽지 (0.6.166)."""
        messenger.save_people(self.env.db, [("(김가온)1234", "과학과"), ("(김가온)1234", "교육과정부")])
        self.ui.tree = [(11, "(김가온)1234", "과학과"), (14, "(김가온)1234", "교육과정부")]
        self.ui.fail.add("reply")
        r = self.send(reply_to=self.reply_item(sender="김가온"), body="네")
        self.assertTrue(r["sent"])
        self.assertIn(("open", 11), self.ui.calls)
        self.assertTrue(r["notes"])

    def test_reply_needs_received_memo_with_sender(self):
        for item, status in ((self.reply_item(sender=""), 400), (self.reply_item(source="cool_sent"), 400)):
            with self.assertRaises(ApiError) as e:
                self.send(reply_to=item, body="네")
            self.assertEqual(e.exception.status, status)
        with self.assertRaises(ApiError) as e:
            self.send(reply_to=99999, body="네")
        self.assertEqual(e.exception.status, 404)
        self.assertEqual(self.ui.calls, [])

    def test_upload_keeps_files_inside_outbox(self):
        up = messenger.messenger_upload(self.app, {}, {"name": "../../가정 통신문?.hwp", messenger.RAW_KEY: b"x"})
        self.assertNotIn("..", up["id"].split("/", 1)[0])
        self.assertTrue((messenger._outbox(self.app) / up["id"]).is_file())
        for bad in (["../config.json"], ["abcdefabcdef/../../config.json"], [r"C:\\Windows\\a.txt"], ["0" * 12 + "/없음.hwp"]):
            with self.assertRaises(ApiError):
                messenger._upload_paths(self.app, bad)
        with self.assertRaises(ApiError):
            messenger.messenger_upload(self.app, {}, {"name": "쪽지.udb", messenger.RAW_KEY: b"x"})

    def test_double_click_shows_memo_in_cool(self):
        """0.6.134 결정 ① 두 번 = 쿨메신저 창: 메시지관리함에서 그 쪽지를 골라 앞으로 (보내기와 같은 자물쇠)."""
        from desk import coolsend
        r = messenger.messenger_show(self.app, {}, {"item_id": self.reply_item()})
        self.assertIn("메시지관리함", r["text"])
        self.assertEqual(self.ui.sent, [])
        self.assertTrue(coolsend._lock.acquire(blocking=False))
        try:
            with self.assertRaises(ApiError) as e:
                messenger.messenger_show(self.app, {}, {"item_id": self.reply_item()})
            self.assertEqual(e.exception.status, 409)
        finally:
            coolsend._lock.release()
        with self.assertRaises(ApiError):   # 관리함에 없는 쪽지
            messenger.messenger_show(self.app, {}, {"item_id": self.reply_item(sender="김가온", title="다른 쪽지 아님")})

    def test_item_says_memo_and_attachment_names(self):
        """0.6.134: 쿨메신저 쪽지면 memo=True(화면이 자세히 페이지 대신 메신저로), 첨부는 이름 그대로."""
        from desk import server
        from desk.collect import add_text_item
        app = SimpleNamespace(db=self.env.db, config=self.env.config, item_ai=None)
        memo = add_text_item(self.env.db, "cool", "자료 보냅니다\n\n(첨부 파일: 안내문.hwp, 명단.xlsx)\n\n(보낸 사람: 이하늘)",
                             title="자료", file_path=r"C:\가짜.udb#5")["id"]
        form = add_text_item(self.env.db, "cool", "[서식 1] 가짜 양식", title="양식", file_path=r"C:\받은 파일\양식.hwp")["id"]
        it = server.get_item(app, {}, {}, str(memo))
        self.assertTrue(it["memo"])
        self.assertEqual(it["attach_names"], ["안내문.hwp", "명단.xlsx"])
        self.assertFalse(server.get_item(app, {}, {}, str(form))["memo"])

    def test_memo_list_has_only_memos(self):
        """0.6.134 선생님 "메시지가 아닌게 메시지로 나와있어": 쿨메신저 받은 파일 폴더에서 읽은 첨부 파일(source cool,
        file_path 가 진짜 파일)은 메신저 쪽지 목록(memo=1)에서 빼고, '받은 일' 목록에는 그대로."""
        from desk import server
        from desk.collect import add_text_item
        udb = r"C:\Users\t\AppData\Local\CoolMessenger\Memo\가짜.udb"
        memo = add_text_item(self.env.db, "cool", "협의회 자료 보내 드립니다\n\n(보낸 사람: 이하늘)", title="협의회 자료",
                             file_path=f"{udb}#7")["id"]
        sent = add_text_item(self.env.db, "cool_sent", "확인했습니다\n\n(받는 사람: 김가온)", title="확인",
                             file_path=f"{udb}#sent:3")["id"]
        form = add_text_item(self.env.db, "cool", "[서식 1]\n가산점 신청서\n소 속\n(기관명)", title="가산점 신청서",
                             file_path=r"C:\쿨메신저 받은 파일\서식1#가산점.hwp")["id"]
        ids = lambda q: [r["id"] for r in server.list_items(self.app, q, {})]
        self.assertEqual(ids({"source": "cool", "memo": "1"}), [memo])
        self.assertEqual(ids({"source": "cool_sent", "memo": "1"}), [sent])
        self.assertEqual(set(ids({"source": "cool"})), {memo, form})   # 받은 일(수신함)에는 그대로

    def test_view_registered_in_menu(self):
        from pathlib import Path
        root = Path(__file__).resolve().parent.parent / "web"
        main = (root / "js" / "main.js").read_text(encoding="utf-8")
        # 12-11 켤 때 화면 나눠 받기: 메뉴 자리표는 lazyviews.js, messenger.js 는 💬 칸을 처음 열 때 받음
        self.assertIn("from './lazyviews.js'", main)
        self.assertNotIn("import './views/messenger.js';", main)
        lazy = (root / "js" / "lazyviews.js").read_text(encoding="utf-8")
        self.assertIn("registerView({ id: 'messenger'", lazy)
        self.assertIn("import('./views/messenger.js')", lazy)
        self.assertIn("'today', 'messenger', 'calendar'", main)
        self.assertIn('href="css/messenger.css"', (root / "index.html").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
