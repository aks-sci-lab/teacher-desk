"""새로 받은 파일이 [다시 읽기] 없이 추천·찾기에 나오는지 (desk/folderfresh.py, 선생님 2026-12-28 "최신 파일 검색이 이렇게 되")."""
import os
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import folderauto, folderdoc, folderfresh, newest, refpick, uploadsuggest
from desk.api.aichat import ai_refs
from tests.test_collect import Env
from tests.test_reply_pick import DAY, NOW

ASK = "교사 자기실적 평가서 작성해줘"
F25 = "2025학년도/평가/2025학년도 교사 자기실적 평가서 양식.txt"
F26 = "2026학년도/공문·안내/[첨부1] 2026학년도 교사 자기실적평가서(배부용).txt"   # 붙여 쓴 이름, 앞뒤 괄호
PLAN = "쿨메신저 받은파일/학년말 업무추진 일정(2026).txt"


class FreshTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        self.db, self.work = self.env.db, Path(self.env.tmp.name) / "업무"
        self.env.config.values.update(folderdoc_folder=str(self.work), folder_use=True)
        folderfresh._seen.clear()
        self.addCleanup(folderfresh._seen.clear)
        p = patch("desk.folderdoc.school_year", lambda ts=None, _f=folderdoc.school_year: _f(ts or NOW))
        p.start()
        self.addCleanup(p.stop)
        # 작년 양식은 본문에 낱말이 많아 글만 보면 더 닮음
        self.put(F25, "교사 자기실적 평가서 양식\n" + "자기실적 평가서 교사 " * 20, NOW - 368 * DAY)
        self.put(PLAN, "학년말 업무 추진 일정\n교사 자기실적 평가서 제출", NOW - 3 * DAY)
        folderdoc.index_folder(self.db, self.work)

    def put(self, rel, text, mtime):
        p = self.work / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
        os.utime(p, (mtime, mtime))
        return p

    def paths(self):
        return {r["path"] for r in self.db.query("SELECT path FROM folder_files")}

    def test_new_file_is_first_in_chat_refs(self):
        self.put(F26, "2026학년도 자기실적평가서\n성명\n담당 업무", NOW)
        app = type("App", (), {"db": self.db, "config": self.env.config})()
        r = ai_refs(app, {}, {"question": ASK})
        self.assertEqual([f["path"] for f in r["files"][:2]], [F26, F25])
        self.assertEqual([f["path"] for f in r["files"] if f["preset"]], [F26])     # 올해 것만 미리 체크
        self.assertEqual(max(r["files"], key=lambda f: f["mtime"])["path"], F26)    # [최신 순] 맨 위

    def test_find_box_either_spacing(self):
        self.put(F26, "성명", NOW)
        folderfresh.before_search(self.db, self.env.config, "자기실적")
        for q in ("자기실적 평가서", "자기실적평가서"):
            r = uploadsuggest.suggest(self.db, str(self.work), kind="ai", q=q, now=NOW, this_year=2026)
            self.assertEqual([f["path"] for f in r["files"][:2]], [F26, F25], q)

    def test_asked_word_first_when_time_is_short(self):
        self.put("2026학년도/급식 안내.txt", "급식", NOW + DAY)   # 이름에 찾는 말이 없으면 뒤에서 읽을 몫
        self.put("2026학년도/자기실적 예전.txt", "예전", NOW - DAY)
        self.put(F26, "성명", NOW)
        clock = iter([0, 0, 0, 9])
        with patch("desk.folderfresh.time.monotonic", lambda: next(clock)):
            r = folderfresh.catch_up(self.db, self.work, ["자기실적"], seconds=2)
        self.assertEqual(r, {"added": 1, "left": 1})
        self.assertEqual(self.paths(), {F25, PLAN, F26})

    def test_search_does_not_wait_for_background_read(self):
        self.put(F26, "성명", NOW)
        with patch("desk.folderfresh.SEARCH_SECONDS", 0.05), folderfresh._step:   # 뒤에서 큰 파일을 읽는 중
            folderfresh.before_search(self.db, self.env.config, "자기실적")
        self.assertNotIn(F26, self.paths())
        folderfresh.before_search(self.db, self.env.config, "자기실적")            # 남겼으면 바로 다시 살펴봄
        self.assertIn(F26, self.paths())

    def test_slow_walk_gives_up_and_leaves_it_to_background(self):
        self.put(F26, "성명", NOW)
        walks = []
        real = folderfresh._walk
        with patch("desk.folderfresh.SEARCH_SECONDS", -1), \
                patch("desk.folderfresh._walk", lambda *a: walks.append(1) or real(*a)):
            folderfresh.before_search(self.db, self.env.config, "자기실적")
            folderfresh.before_search(self.db, self.env.config, "평가서")
        self.assertEqual(len(walks), 1)
        self.assertNotIn(F26, self.paths())

    def test_no_ai_and_only_changed_files_opened(self):
        self.put(F26, "성명", NOW)
        opened = []
        real = folderdoc.read_text
        with patch("desk.ai.ask", side_effect=AssertionError("AI 를 부르면 안 됨")), \
                patch("desk.folderdoc.read_text", lambda p: opened.append(Path(p).name) or real(p)):
            folderfresh.catch_up(self.db, self.work)
            folderfresh.catch_up(self.db, self.work)
        self.assertEqual(opened, [Path(F26).name])

    def test_changed_and_touched(self):
        self.db.execute("UPDATE folder_files SET summary = '요약'")
        self.put(PLAN, "바뀐 일정", NOW)
        os.utime(self.work / F25, (NOW - DAY, NOW - DAY))   # 내용은 그대로
        folderfresh.catch_up(self.db, self.work)
        rows = {r["path"]: r for r in self.db.query("SELECT path, text, summary, mtime FROM folder_files")}
        self.assertEqual((rows[PLAN]["text"], rows[PLAN]["summary"]), ("바뀐 일정", None))
        self.assertEqual((rows[F25]["summary"], rows[F25]["mtime"]), ("요약", NOW - DAY))
        self.assertEqual(folderfresh.catch_up(self.db, self.work), {"added": 0, "left": 0})

    def test_moved_file_keeps_summary(self):
        self.db.execute("UPDATE folder_files SET summary = '요약' WHERE path = ?", (PLAN,))
        to = "2026학년도/공문·안내/학년말 업무추진 일정(2026).txt"
        (self.work / to).parent.mkdir(parents=True)
        (self.work / PLAN).rename(self.work / to)
        folderfresh.catch_up(self.db, self.work)
        self.assertEqual(self.paths(), {F25, to})
        self.assertEqual(self.db.one("SELECT summary FROM folder_files WHERE path = ?", (to,))["summary"], "요약")

    def test_left_alone(self):
        self.put("시험 잠금/기말 문제.txt", "문제", NOW)
        self.put("2023학년도/옛 문서.txt", "옛", NOW - 1000 * DAY)
        self.put("_중복격리/사본.txt", "사본", NOW)
        cloud = self.put("2026학년도/이름만.txt", "x", NOW)
        size = cloud.stat().st_size
        with patch("desk.folderfresh.needs_download", lambda st, stream: st.st_size == size), \
                patch("desk.examlock.lock_dir", lambda db: "시험 잠금"):
            folderfresh.catch_up(self.db, self.work)
        self.assertEqual(self.paths(), {F25, PLAN})

    def test_locked_file_is_read_next_time(self):
        self.put(F26, "성명", NOW)
        with patch("desk.folderfresh._readable", lambda p: False):
            folderfresh.catch_up(self.db, self.work)
        self.assertNotIn(F26, self.paths())
        folderfresh.catch_up(self.db, self.work)
        self.assertIn(F26, self.paths())

    def test_unread_or_off_folder_untouched(self):
        self.put(F26, "성명", NOW)
        self.env.config.values.update(folder_use=False)
        folderfresh.before_search(self.db, self.env.config, "자기실적")
        self.assertNotIn(F26, self.paths())
        self.db.execute("DELETE FROM folder_files")   # 처음 읽기는 folderauto 몫
        folderfresh.catch_up(self.db, self.work)
        self.assertEqual(self.paths(), set())

    def test_background_loop_reads_new_files(self):
        job = folderdoc.Job(self.db, self.env.config, Path(self.env.tmp.name) / "documents")
        auto = folderauto.AutoIndex(self.db, self.env.config, job)
        self.put(F26, "성명", NOW)
        auto.hold = lambda: True
        self.assertIsNone(auto.fresh())            # 파일 옮기는 중이면 기다림
        auto.hold = lambda: False
        self.assertEqual(auto.fresh()["added"], 1)
        self.assertIsNone(auto.fresh())            # 금방 다시 훑지 않음


class FormNameTests(unittest.TestCase):
    def order(self, paths, **kw):
        return newest.order(paths, lambda p: p, lambda p: None, lambda p: 0, **kw)

    def test_form_word_joins_only_other_years(self):
        a25, a26 = "2025학년도 자기실적 평가서 양식.hwp", "[첨부1] 2026학년도 자기실적평가서(배부용).hwp"
        self.assertEqual(self.order([a25, a26]), [a26, a25])
        self.assertEqual(self.order([a25, a26], keep_year=True), [a25, a26])
        form, done = "2026학년도 출장 보고서 양식.hwp", "2026학년도 출장 보고서.hwp"   # 같은 해 빈 양식과 채운 문서
        self.assertEqual(self.order([done, form]), [done, form])
        self.assertEqual(self.order([form, done]), [form, done])

    def test_words(self):
        self.assertEqual(refpick.words_of(ASK), ["교사", "자기실적", "평가서"])


if __name__ == "__main__":
    unittest.main()
