"""0.6.35 AI 파일 정리(정한 폴더 안에서만·학년도·안전장치)·금요일 미리보기·색인 분류·서식 추천·공문 보고서 초안 시험."""

import os
import time
import unittest
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

from desk import ai, fileorg, folderdoc
from desk.extract import analyze
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

FAKE = [{"number": 1, "name": "가짜하나"}]
OLD = time.mktime((2025, 10, 15, 12, 0, 0, 0, 0, -1))      # 2025학년도
WINTER = time.mktime((2026, 2, 10, 12, 0, 0, 0, 0, -1))    # 2월 = 2025학년도
FOLDERS = "과학과·협의회: 협의회, 회의록\n행사·체험학습: 체험학습, 축제\n평가: 수행, 채점"


def touch(p, ts, data=b"x"):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    os.utime(p, (ts, ts))


class FakeAI:
    """'번호: 폴더이름' 으로 답하는 가짜 AI. 받은 글을 남겨 둠."""

    def __init__(self, answers):
        self.answers, self.prompts = answers, []

    def __call__(self, prompt, system, max_tokens):
        self.prompts.append(prompt)
        lines = []
        for line in prompt.split("[파일]", 1)[1].splitlines():
            if ". " in line and line.split(".", 1)[0].strip().isdigit():
                n, rest = line.split(". ", 1)
                name = rest.split(" | ")[0]
                lines.append(f"{n}: {next((v for k, v in self.answers.items() if k in name), '모름')}")
        return "\n".join(lines)


class AiPlanTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.env.db.replace_students(FAKE)
        self.root = Path(self.env.tmp.name) / "업무"
        touch(self.root / "2학기 협의회 회의록.hwp", OLD)                 # 낱말로 (AI 없이)
        touch(self.root / "가짜하나 상담 메모.hwp", OLD)                   # AI → 지어낸 이름 → 그대로
        touch(self.root / "11월 행사 계획.hwpx", WINTER)                  # AI → 행사·체험학습
        touch(self.root / "알 수 없는 파일.pdf", OLD)                      # AI → 모름 → 그대로
        touch(self.root / "이번 주 작업 중.hwp", time.time() - 86400)      # 최근 7일 → 그대로
        touch(self.root / "평가" / "채점 기준.hwp", OLD)                   # 이미 분류 폴더 안 (하위 폴더 포함일 때)
        self.env.config.values["folderdoc_folder"] = str(self.root)
        self.ai = FakeAI({"행사 계획": "행사·체험학습", "상담 메모": "학생 상담", "알 수 없는": "모름"})

    def tearDown(self):
        self.env.close()

    def plan(self, **kw):
        opts = {"folders": FOLDERS, "ask": self.ai, "names": ["가짜하나"], **kw}
        return fileorg.make_plan(self.root, "ai", recursive=True, ai_opts=opts)

    def test_only_listed_folders_by_school_year(self):
        plan = self.plan()
        dst = {m["src"]: m["dst"] for m in plan["moves"]}
        self.assertEqual(dst, {"2학기 협의회 회의록.hwp": "2025학년도/과학과·협의회/2학기 협의회 회의록.hwp",
                               "11월 행사 계획.hwpx": "2025학년도/행사·체험학습/11월 행사 계획.hwpx"})
        self.assertEqual(plan["recent"], 1)
        self.assertEqual(plan["unsure"], 2)              # 지어낸 이름·모름은 옮기지 않음
        self.assertEqual(plan["ai_calls"], 1)            # 낱말에 맞은 파일은 AI 에 묻지 않음
        self.assertNotIn("협의회 회의록", self.ai.prompts[0])
        self.assertNotIn("가짜하나", self.ai.prompts[0])  # 학생 이름은 가려서 보냄
        self.assertTrue((self.root / "11월 행사 계획.hwpx").exists())   # 미리보기는 옮기지 않음
        text = fileorg.summary_text(plan)
        self.assertIn("자신 없어 그대로 둔 파일 2개", text)
        no_year = self.plan(by_year=False)
        self.assertIn("행사·체험학습/11월 행사 계획.hwpx", [m["dst"] for m in no_year["moves"]])

    def test_sync_in_progress_and_limits(self):
        touch(self.root / "방금 받은.hwp", time.time())
        with self.assertRaises(fileorg.OrgError):        # 방금 바뀐 파일 = 동기화 중으로 보고 미룸
            self.plan()
        (self.root / "방금 받은.hwp").unlink()
        for i in range(fileorg.AI_MAX_MOVES + 5):
            touch(self.root / f"협의회 {i}.hwp", OLD)
        plan = self.plan()
        self.assertEqual(len(plan["moves"]), fileorg.AI_MAX_MOVES)
        self.assertTrue(plan["limit"])
        with self.assertRaises(fileorg.OrgError):
            fileorg.make_plan(self.root, "ai", ai_opts={"folders": ""})

    def test_parse_answer_and_batches(self):
        got = fileorg.parse_answer("1: 과학과 · 협의회\n2. 「평가」\n3: 새폴더\n- 4) 모름", ["과학과·협의회", "평가"])
        self.assertEqual(got, {1: "과학과·협의회", 2: "평가"})
        cands = [{"i": i, "name": f"파일{i}.hwp", "hint": ""} for i in range(fileorg.AI_BATCH * 25)]
        calls = []
        _, n = fileorg.classify_with_ai(cands, [("평가", ["수행"])], lambda p, s, t: calls.append(p) or "")
        self.assertEqual(n, fileorg.AI_MAX_CALLS)        # AI 는 최대 20번
        # 앞쪽이 모두 '모름'이어도 뒤쪽 파일까지 묻고, 충분히 나뉘면 그만 물음
        cands = [{"i": i, "name": f"파일{i}.hwp", "hint": ""} for i in range(fileorg.AI_BATCH * 3)]
        last = lambda p, s, t: "50: 평가" if "파일149" in p else ""
        got, n = fileorg.classify_with_ai(cands, [("평가", ["수행"])], last, enough=1)
        self.assertEqual((got, n), ({149: "평가"}, 3))

    def test_hints_from_index_without_opening_files(self):
        folderdoc.ensure_schema(self.env.db)
        self.env.db.execute("INSERT INTO folder_files(path, folder, summary) VALUES(?,?,?)",
                            ("알 수 없는 파일.pdf", str(self.root),
                             "한 줄 요약: 가을 축제 안내\n업무 이름: 학교 축제 운영\n날짜·기한: 없음"))
        org = fileorg.Organizer(self.env.db, self.env.config, Path(self.env.tmp.name) / "fo")
        hints = org.hints(self.root)
        self.assertEqual(hints["알 수 없는 파일.pdf"], "학교 축제 운영 / 가을 축제 안내")
        self.env.config.values["folderdoc_folder"] = str(Path(self.env.tmp.name) / "다른 폴더")
        self.assertEqual(org.hints(self.root), {})       # 다른 폴더의 예전 색인 요약은 쓰지 않음
        self.env.config.values["folderdoc_folder"] = str(self.root)
        plan = self.plan(hints=hints)                    # 요약 속 '축제' 낱말로 AI 없이
        self.assertIn("2025학년도/행사·체험학습/알 수 없는 파일.pdf", [m["dst"] for m in plan["moves"]])


class OrganizerAiTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.root = Path(self.env.tmp.name) / "업무"
        touch(self.root / "11월 행사 계획.hwpx", OLD)
        touch(self.root / "협의회 회의록.hwp", OLD)
        self.env.config.values["folderdoc_folder"] = str(self.root)
        self.env.config.values["ai_enabled"] = True
        self.ai = FakeAI({"행사": "행사·체험학습"})
        self.log_dir = Path(self.env.tmp.name) / "fo"
        self.org = self.make()
        self.org.set_ai_settings(FOLDERS, True)

    def make(self):
        return fileorg.Organizer(self.env.db, self.env.config, self.log_dir, ask_factory=lambda: self.ai)

    def tearDown(self):
        self.env.close()

    def wait(self, org):
        for _ in range(200):
            if not org.ai_status()["running"]:
                return
            time.sleep(0.02)
        self.fail("AI 미리보기가 끝나지 않음")

    def test_background_preview_survives_restart_then_apply_and_undo(self):
        done = []
        self.org.start_ai_preview(on_done=lambda plan, err: done.append((plan, err)), auto=True)
        self.wait(self.org)
        plan, err = done[0]
        self.assertIsNone(err)
        self.assertEqual(len(plan["moves"]), 2)
        self.assertEqual(plan["ttl"], fileorg.WEEKLY_PLAN_TTL)
        again = self.make()                               # 앱을 다시 켜도 금요일 미리보기의 [옮기기]가 됨
        r = again.apply(plan["id"])
        self.assertEqual(r["moved"], 2)
        self.assertTrue((self.root / "2025학년도" / "행사·체험학습" / "11월 행사 계획.hwpx").exists())
        with self.assertRaises(fileorg.OrgError):
            again.apply(plan["id"])
        self.assertEqual(again.undo()["restored"], 2)
        self.assertTrue((self.root / "11월 행사 계획.hwpx").exists())
        self.assertFalse((self.root / "2025학년도").exists())

    def test_settings_and_errors(self):
        self.assertEqual(self.org.ai_settings()["folders"], FOLDERS)
        with self.assertRaises(fileorg.OrgError):
            self.org.set_ai_settings("이름만 있는 줄")
        with self.assertRaises(fileorg.OrgError):
            self.org.set_ai_settings("나쁜/이름: 낱말")
        with self.assertRaises(fileorg.OrgError):
            self.org.preview("ai")                        # AI 분류는 뒤에서만


class FakeBot:
    token, chat_id = "t", 1

    def __init__(self):
        self.sent = []

    def send(self, text, chat_id=None, buttons=None, keyboard=False):
        self.sent.append(text)


class WeeklyTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.root = Path(self.env.tmp.name) / "업무"
        touch(self.root / "협의회 회의록.hwp", OLD)
        self.env.config.values.update({"folderdoc_folder": str(self.root), "ai_enabled": True, "fileorg_weekly": True, "tidy_use": True})
        self.org = fileorg.Organizer(self.env.db, self.env.config, Path(self.env.tmp.name) / "fo",
                                     ask_factory=lambda: FakeAI({}))
        self.org.set_ai_settings(FOLDERS)
        self.bot = FakeBot()
        self.weekly = fileorg.WeeklyTidy(self.env.db, self.env.config, self.org, self.bot)

    def tearDown(self):
        self.env.close()

    def test_friday_after_school_once(self):
        fri = datetime(2026, 12, 4, 17, 0)
        self.assertIsNone(self.weekly.tick(datetime(2026, 12, 3, 17, 0)))   # 목요일
        self.assertIsNone(self.weekly.tick(datetime(2026, 12, 4, 14, 0)))   # 금요일 수업 시간
        self.bot.token = ""                                                  # 텔레그램 연결 전: 그 금요일에 연결하면 그때
        self.assertIsNone(self.weekly.tick(fri))
        self.assertTrue(self.weekly.due(fri))
        self.bot.token = "t"
        # F3(정할 것 ③): AI 분류 미리보기 대신 '정리 기다리는 파일 N개' 알림 (desk/tidywait.py, 시험은 tests/test_tidy_f3.py)
        self.assertEqual(self.weekly.tick(fri), "none")                      # 예전부터 있던 파일은 세지 않아 안 보냄
        self.assertEqual(self.bot.sent, [])
        self.assertTrue((self.root / "협의회 회의록.hwp").exists())         # 옮기지 않음
        self.assertIsNone(self.weekly.tick(datetime(2026, 12, 4, 18, 0)))   # 한 주에 한 번
        self.env.config.values["fileorg_weekly"] = False
        self.assertIsNone(self.weekly.tick(datetime(2026, 12, 11, 17, 0)))  # 끄면 안 함


class IndexCategoryTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        folderdoc.ensure_schema(self.env.db)
        rows = [("2025학년도/과학과·협의회/2학기 협의회 회의록.hwp", "협의회 회의록 수행평가 기준", OLD),
                ("2026학년도/과학과·협의회/1학기 협의회 회의록.docx", "협의회 회의록 실험", time.time()),
                ("행사·체험학습/체험학습 계획.hwp", "체험학습 협의 일정", OLD),
                ("급식 안내.txt", "급식", OLD)]
        for path, text, mtime in rows:
            self.env.db.execute("INSERT INTO folder_files(path, folder, text, mtime) VALUES(?,?,?,?)", (path, "x", text, mtime))

    def tearDown(self):
        self.env.close()

    def test_category_year_and_form_suggest(self):
        r = folderdoc.search(self.env.db, "2학기 과학과 협의회 회의록", detail=True)
        self.assertEqual(r["category"], "과학과·협의회")
        top = r["files"][0]
        self.assertEqual((top["category"], top["year"]), ("과학과·협의회", 2025))
        self.assertEqual(r["form_suggest"]["path"], "2025학년도/과학과·협의회/2학기 협의회 회의록.hwp")
        self.assertTrue(r["form_suggest"]["past"])
        self.assertIsInstance(folderdoc.search(self.env.db, "협의회"), list)     # 예전처럼 목록만도
        self.assertEqual(folderdoc.category_of("2026학년도/평가/a.hwp"), "평가")
        self.assertEqual(folderdoc.year_of("a.hwp", WINTER), 2025)

    def test_folder_summary_format_and_resummarize(self):
        self.assertIn("업무 이름", ai.FOLDER_INSTRUCTION)
        new = "한 줄 요약: 회의록\n업무 이름: 교과협의회\n날짜·기한: 없음\n제출처: 교무부"
        self.assertTrue(ai.is_folder_format(new))
        self.assertEqual(ai.folder_field(new, "업무 이름"), "교과협의회")
        self.assertEqual(ai.folder_field(new, "날짜·기한"), "")
        self.assertFalse(ai.is_folder_format("한 줄 요약: 회의록\n- 해야 할 일: 없음"))
        folder = Path(self.env.tmp.name) / "w"
        touch(folder / "a.txt", OLD, "가을 협의회 회의록입니다".encode())
        calls = []
        summarize = lambda rel, text: calls.append(rel) or new
        folderdoc.index_folder(self.env.db, folder, summarize)
        self.env.db.execute("UPDATE folder_files SET summary = '한 줄 요약: 예전 모양' WHERE path = 'a.txt'")
        st = folderdoc.index_folder(self.env.db, folder, summarize)
        self.assertEqual((st["old_left"], len(calls)), (1, 1))      # 누르지 않으면 다시 요약하지 않음
        st = folderdoc.index_folder(self.env.db, folder, summarize, resummarize=True)
        self.assertEqual((st["resummarized"], len(calls)), (1, 2))
        self.assertIn("업무 이름", self.env.db.one("SELECT summary FROM folder_files WHERE path = 'a.txt'")["summary"])


class TelegramAiTests(unittest.TestCase):
    def setUp(self):
        from desk.telegram import Bot
        from tests.fake_telegram import FakeTelegram
        from tests.test_telegram_more import CHAT
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base, ai_enabled=True)
        self.root = Path(self.env.tmp.name) / "업무"
        touch(self.root / "11월 행사 계획.hwpx", OLD)
        self.env.config.values.update(folderdoc_folder=str(self.root), tidy_use=True)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.bot.fileorg = fileorg.Organizer(self.env.db, self.env.config, Path(self.env.tmp.name) / "fo",
                                             ask_factory=lambda: FakeAI({"행사": "행사·체험학습"}))
        self.bot.fileorg.set_ai_settings(FOLDERS)
        self.env.db.set_meta("telegram_chat_id", CHAT)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def test_ai_button_sends_preview_then_move(self):
        from tests.test_telegram_more import msg, press
        self.assertIn("AI 분류", self.bot.handle_update(msg("/정리")))
        self.assertNotIn("정리 기다리는 파일", self.bot.handle_update(msg("/정리")))   # F3: 예전 파일은 세지 않음
        self.env.db.set_meta("fileorg_auto_since", {"root": str(self.root.resolve()), "at": OLD - 10})
        self.assertIn("🧹 정리 기다리는 파일 1개", self.bot.handle_update(msg("/정리")))   # 자료 정리를 켠 뒤 들어온 파일
        self.assertIn("나누는 중", self.bot.handle_update(press("fo:p:ai")))
        for _ in range(200):
            if any("옮길까요" in str(x) for x in self.fake.sent):
                break
            time.sleep(0.02)
        self.assertTrue(any("행사·체험학습/11월 행사 계획.hwpx" in str(x) for x in self.fake.sent))
        plan_id = self.bot.fileorg.plan["id"]
        self.assertIn("1개를 옮겼습니다", self.bot.handle_update(press(f"fo:a:{plan_id}")))
        self.assertTrue((self.root / "2025학년도" / "행사·체험학습" / "11월 행사 계획.hwpx").exists())


class ApiTests(ApiBase):
    def wait(self, url, key):
        for _ in range(200):
            code, st = self.req("GET", url)
            self.assertEqual(code, 200, st)
            if not st[key]["running"]:
                return st
            time.sleep(0.03)
        self.fail("끝나지 않음")

    def test_ai_preview_api_and_report_draft_from_item(self):
        root = Path(self.env.tmp.name) / "업무"
        touch(root / "11월 행사 계획.hwpx", OLD)
        touch(root / "작년 결과 보고서.hwp", OLD, b"not hwp")
        self.env.config.values.update({"folderdoc_folder": str(root), "ai_enabled": True})
        fake = FakeAI({"행사": "행사·체험학습"})
        self.app.folderdoc._ask_factory = lambda: (fake, "", "m")
        code, _ = self.req("POST", "/api/fileorg/preview", {"mode": "ai", "folders": FOLDERS, "by_year": False})
        self.assertEqual(code, 200)
        st = self.wait("/api/fileorg", "ai_job")
        self.assertEqual(st["plan"]["count"], 1)
        self.assertEqual(st["plan"]["moves"][0]["dst"], "행사·체험학습/11월 행사 계획.hwpx")
        self.assertFalse(st["ai"]["by_year"])
        self.assertEqual(self.req("POST", "/api/fileorg/apply", {"id": st["plan"]["id"]})[1]["moved"], 1)
        # 공문 [보고서 초안]: 파일을 고르지 않아도 그 공문을 참고자료로
        iid = self.env.db.add_item("edufine", "현장체험학습 결과 보고", "12월 5일까지 결과 보고서 제출", "2026-11-30 10:00:00",
                                   analyze("12월 5일까지 결과 보고서 제출"))
        fake.prompts.clear()
        draft = lambda p, s, t: "# 결과 보고\n- 12월 5일까지 제출"
        self.app.folderdoc._ask_factory = lambda: (draft, "", "m")
        code, _ = self.req("POST", "/api/folderdoc/draft", {"task": "결과 보고서 작성", "files": [], "item_id": iid})
        self.assertEqual(code, 200)
        st = self.wait("/api/folderdoc", "job")
        self.assertEqual(st["job"]["result"]["extras"], ["공문 현장체험학습 결과 보고"])
        self.assertEqual(self.req("POST", "/api/folderdoc/draft", {"task": "x", "files": [], "item_id": 999})[0], 404)
        # 색인에 없는 파일은 서식으로 못 씀 (경로 벗어나기 막기)
        self.assertEqual(self.req("POST", "/api/folderdoc/form-from-file", {"path": "../desk.db"})[0], 404)


if __name__ == "__main__":
    unittest.main()
