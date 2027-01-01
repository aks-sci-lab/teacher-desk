"""앱 점검(desk/selfreport.py): 기록만 보고 됨·안 됨·모름을 결과로 판정하는지. 가짜 기록만."""
import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

from desk import applog, asks, selfreport as sr


def L(at, cat, what, kv="", level="INFO"):
    return f"2026-12-{at}.000 {level:5} {cat:8} {what}" + (f" | {kv}" if kv else "")


START = L("27 08:00:00", "시작", "업무 데스크 0.6.350")


def run(*lines, upd=(), replies=None):
    return {i["key"]: i for i in sr.judge(sr.events([START, *lines], upd), replies)}


class JudgeTest(unittest.TestCase):
    def test_good_needs_two_days(self):
        ok = "메신저에서 보낸 쪽지 맞춰 보기: ok"
        self.assertEqual(run(L("28 09:00:00", "기록", ok))["cool-send"]["state"], "some")
        got = run(L("28 09:00:00", "기록", ok), L("29 09:00:00", "기록", ok + " (첨부 4개)"))
        self.assertEqual((got["cool-send"]["state"], got["cool-send"]["ok"]), ("good", 2))
        self.assertEqual((got["cool-files"]["state"], got["cool-files"]["ok"]), ("some", 4))

    def test_sent_but_not_checked_is_unsure(self):
        self.assertEqual(run(L("28 09:00:00", "기록", "메신저에서 보낸 쪽지 맞춰 보기: unknown", level="WARN"))["cool-send"]["state"], "unsure")
        self.assertEqual(run(L("28 09:00:00", "server", "POST /api/messenger/send", "status=200 ms=1"))["cool-send"]["state"], "none")

    def test_differ_and_stop_are_bad(self):
        got = run(L("28 09:00:00", "기록", "메신저에서 보낸 쪽지 맞춰 보기: differ (첨부 3개)", level="WARN"))
        self.assertEqual((got["cool-send"]["state"], got["cool-files"]["state"]), ("bad", "bad"))
        self.assertEqual(run(L("28 09:00:00", "기록", "쿨메신저 쪽지 보내기 멈춤: 김가온 선생님", level="WARN"))["cool-send"]["state"], "bad")

    def test_read_mark_failures(self):
        bad = [L(f"28 09:0{i}:00", "기록", "쿨메신저 읽음 표시 못 함: 까닭", level="WARN") for i in range(4)]
        ok = L("28 10:00:00", "기록", "쿨메신저 읽음 표시 2통")
        self.assertEqual(run(*bad)["cool-read"]["bad"], 4)
        self.assertEqual(run(*bad, ok)["cool-read"]["state"], "bad")        # 자주 안 되면 한 번 됐다고 내려가지 않음
        self.assertEqual(run(bad[0], ok)["cool-read"]["state"], "again")

    def test_update(self):
        bad = "2026-12-28 11:09:02 업데이트 실패: 업무 데스크가 꺼지지 않아"
        ok = "2026-12-29 00:24:36 업데이트를 마쳤습니다."
        self.assertEqual(run(upd=[bad])["update"]["state"], "bad")
        self.assertEqual(run(upd=["\ufeff" + bad, ok])["update"]["state"], "again")

    def test_app_slept_after_update(self):
        go = L("28 11:08:00", "기록", "화면에서 업데이트 시작: 0.6.356 → 0.6.357")
        self.assertEqual(run(go, L("28 11:09:30", "시작", "업무 데스크 0.6.357"))["start"]["bad"], 0)
        self.assertEqual(run(go, L("29 00:23:59", "시작", "업무 데스크 0.6.356"))["start"]["state"], "bad")

    def test_paste_undone_and_fixed(self):
        paste = L("28 14:31:12", "server", "POST /api/lessons/paste", "status=200 ms=1")
        undo = L("28 14:31:30", "server", "POST /api/lessons/courses/3/unpaste", "status=200 ms=1")
        self.assertEqual(run(paste)["lesson-paste"]["state"], "unsure")     # 200 만으로는 됨이 아님
        self.assertEqual(run(paste, undo)["lesson-paste"]["state"], "watch")   # 고친 판(0.6.357) 앞에서 난 일
        self.assertEqual(run(L("28 08:00:00", "시작", "업무 데스크 0.6.358"), paste, undo)["lesson-paste"]["state"], "bad")

    def test_requests(self):
        def many(n, st, path="GET /api/evalplan/plan", gap=1):
            return [L(f"28 09:{i * gap:02d}:00", "server", path, f"status={st} ms=1") for i in range(n)]
        self.assertNotIn("area-evalwb", run(*many(4, 400)))
        self.assertEqual(run(*many(6, 400))["area-evalwb"]["bad"], 6)
        self.assertNotIn("area-evalwb", run(*many(6, 400, gap=9)))          # 띄엄띄엄 난 거절은 이상이 아님
        self.assertNotIn("area-evalwb", run(*many(9, 401)))                 # 앱을 다시 켠 뒤 새로 고침
        self.assertEqual(run(*many(1, 500, "GET /api/uploadpick/file"))["area-files"]["state"], "bad")
        self.assertEqual(run(*many(6, 400, "GET /api/evalwb/5/seatmap"))["eval-seats"]["state"], "watch")

    def test_collect_ai_telegram(self):
        got = run(L("28 09:00:00", "collect", "수집(실시간)", "ms=5 items=2 events=0 sources=cool"),
                  L("29 09:00:00", "collect", "수집(실시간)", "ms=5 items=1 errors=1 sources=cool", "WARN"),
                  L("28 09:00:00", "ai", "외부 AI 질문", "host=x error=TimeoutError", "ERROR"),
                  L("28 09:00:00", "tg.out", "sendMessage", "ms=3", "WARN"))
        self.assertEqual((got["collect"]["state"], got["ai"]["state"], got["telegram"]["state"]), ("bad", "bad", "some"))

    def test_replies(self):
        bad = L("28 09:00:00", "기록", "쿨메신저 첨부 받기 멈춤: 까닭", level="WARN")
        rep = {"cool-attach": {"status": "fix", "at": "2026-12-28T10:00:00"}}
        self.assertEqual(run(bad, replies=rep)["cool-attach"]["state"], "asked")
        rep["cool-attach"]["status"] = "fine"
        self.assertEqual(run(bad, replies=rep)["cool-attach"]["state"], "unsure")
        later = L("28 11:00:00", "기록", "쿨메신저 첨부 받기 멈춤: 까닭", level="WARN")
        self.assertEqual(run(bad, later, replies=rep)["cool-attach"]["state"], "bad")   # 그 뒤 또 안 되면 다시 보임

    def test_no_log_text_leaks(self):
        got = run(L("28 09:00:00", "기록", "쿨메신저 쪽지 보내기 멈춤: 김가온 비밀 제목", level="WARN"),
                  L("28 09:00:00", "server", "GET /api/items/이하늘", "status=500"))
        self.assertNotRegex(json.dumps(got, ensure_ascii=False), "김가온|비밀|이하늘")


class SourceTest(unittest.TestCase):
    """판정이 기대는 기록 글이 코드에 그대로 있는지 — 글을 바꾸면 점검이 조용히 '안 쓰심'이 되지 않게."""

    def test_lines_still_written(self):
        root = Path(sr.__file__).parent
        for name, parts in {
            "api/messenger.py": ["메신저에서 보낸 쪽지 맞춰 보기: {result['state']}", "(첨부 {len(files)}개)"],
            "coolread.py": ["쿨메신저 읽음 표시 {done}통", "쿨메신저 읽음 표시 못 함", "쿨메신저 읽음 표시 멈춤"],
            "coolfetch.py": ["쿨메신저 첨부 {len(new)}개를 받았습니다", "개를 원래 이름으로 되돌리지 못했습니다"],
            "attachfile.py": ["개를 업무 폴더로 분류함", "를 업무 폴더로 옮기지 못함"],
            "fileorg.py": ["개 옮김, 건너뜀", "파일 정리 되돌리기: "],
            "scheduler.py": ["내 자료: 오늘 자동 백업을 남김", '"자동 백업"', '"예약 수집"', "{what} 오류: "],
            "updater.py": ["업데이트를 마쳤습니다.", "업데이트 실패: "], "applog.py": ['event("시작", f"업무 데스크 {version}"'],
            "api/evalseats.py": ["평가 자리표: 답 받아 옴"], "api/hwpedit.py": ["저장한 글에 깨진 문단"],
            "tg/digest.py": ['"한 통"', '"모아 보내기"'], "providers.py": ["외부 AI {"], "cliai.py": ['"CLI AI 질문"'], "ai.py": ['"LM Studio 요청"'],
            "collect.py": ["수집({label})", 'items=stats["items"]', 'errors=len(stats["errors"])'],
        }.items():
            text = (root / name).read_text(encoding="utf-8")
            for p in parts:
                self.assertIn(p, text, name)


class MoreRulesTest(unittest.TestCase):
    """2027-01-02 둘째 묶음: 프로그램이 실제로 남기는 글 그대로 넣어 판정."""
    CASES = [   # (열쇠, 종류, 된 줄, 안 된 줄, 모르는 줄)
        ("repeat", "기록", "되풀이 공지를 새 쪽지로 받음", None, None),
        ("gongmun", "기록", "에듀파인 공문 파일 3개를 업무 폴더로 분류함", "에듀파인 공문 파일를 업무 폴더로 옮기지 못함", None),
        ("tidy-open", "기록", "열려 있던 새 파일 1개를 닫으신 뒤 옮김", None, None),
        ("recent-links", "기록", "최근 정리된 파일 바로 가기 2개 만듦", "최근 정리된 파일 바로 가기 1개 못 만듦", None),
        ("open-other", "기록", "폴더 창에서 앱이 안 읽는 파일을 원래 프로그램으로 엶", None, None),
        ("save-pc", "web", "done PC 에 사본 저장", "fail PC 에 사본 저장", None),
        ("tg-progress", "기록", "텔레그램으로 반별 진도를 답함", None, None),
        ("tg-keys", "기록", "텔레그램 아래 단추: 새 화면 하나만 남김", None, "텔레그램 아래 단추: 앞 화면을 못 지움"),
        ("doc-open", "web", "done 한글 문서 열림", "fail 한글 문서 열림", None),
        ("doc-math", "web", "done AI 문서 수식 바꿈", "fail AI 문서 수식 바꿈", None),
        ("typing", "web", "done 한글 글자 입력", "fail 한글 글자 입력", None),
        ("board-mark", "기록", "전자칠판 진도 체크 2개 반영", None, "전자칠판 진도 체크 2개 반영 (늦게)"),
        ("pumui-paste", "기록", "품의 칸에 붙여 넣은 물건 4개 담음", None, None),
        ("shop", "기록", "쇼핑몰에서 물건 1개 담음", "쇼핑몰에서 담은 물건에 단가가 없음", None),
        ("cur-pick", "web", "done 교육과정 파일을 추천에서 고름", None, "done 교육과정 파일을 직접 찾음"),
    ]

    def test_states(self):
        for key, cat, ok, bad, unsure in self.CASES:
            with self.subTest(key):
                two = [L("28 09:00:00", cat, ok), L("29 09:00:00", cat, ok)]
                self.assertEqual(run(*two)[key]["state"], "good")
                if bad:
                    self.assertEqual(run(*two, L("30 09:00:00", cat, bad, level="WARN"))[key]["state"], "bad")
                if unsure:
                    self.assertEqual(run(L("28 09:00:00", cat, unsure))[key]["state"], "unsure")

    def test_edufine_and_cool_apart(self):
        got = run(L("28 09:00:00", "기록", "에듀파인 공문 파일를 업무 폴더로 옮기지 못함", level="WARN"))
        self.assertEqual((got["gongmun"]["state"], got["attach-file"]["state"]), ("bad", "none"))

    def test_screen_words_are_really_sent(self):
        """화면이 보내는 말과 여기 규칙이 같은지(한쪽만 고치면 조용히 '안 쓰심'이 됨)."""
        web = Path(sr.__file__).parents[1] / "web" / "js"
        for name, parts in {"views/hwpedit.js": ["'한글 문서 열림'", "'AI 문서 수식 바꿈'"], "views/saveas.js": ["'PC 에 사본 저장'"],
                            "hwp/typespeed.js": ["'한글 글자 입력'"], "uploadpick.js": ["'교육과정 파일을 추천에서 고름'", "'교육과정 파일을 직접 찾음'"]}.items():
            text = (web / name).read_text(encoding="utf-8")
            for p in parts:
                self.assertIn(p, text, name)


class ReportTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data = Path(tmp.name)
        applog.setup(self.data / "logs")
        self.addCleanup(applog.shutdown)
        sr._cache["key"] = None

    def test_report_and_answer(self):
        now = datetime.now()
        (self.data / "update.log").write_text(f"{now:%Y-%m-%d} 00:00:01 업데이트 실패: 까닭\n2020-01-01 00:00:00 업데이트 실패: 옛것\n", encoding="utf-8")
        applog.event("시작", "업무 데스크 0.6.358")
        rep = asks.listing(self.data)["report"]
        self.assertEqual((rep["todo"], rep["off"], rep["empty"]), (1, False, False))
        self.assertEqual(next(i for i in rep["items"] if i["key"] == "update")["bad"], 1)
        asks.answer(self.data, "r-update", "fix")
        rec = asks.load(self.data)["answers"]["r-update"]
        self.assertEqual((rec["kind"], rec["status_text"], rec["count"]), ("report", "고쳐 주세요", 1))
        self.assertEqual(asks.listing(self.data)["report"]["todo"], 0)
        asks.answer(self.data, "r-update", "clear")
        self.assertEqual(asks.listing(self.data)["report"]["todo"], 1)
        for bad in (("r-nope", "fix"), ("r-update", "ok")):
            with self.assertRaises(asks.AsksError):
                asks.answer(self.data, *bad)

    def test_off(self):
        with mock.patch.object(applog, "_enabled_fn", lambda: False):
            self.assertTrue(sr.report(self.data)["off"])


if __name__ == "__main__":
    unittest.main()
