"""짧은 쿨메신저 쪽지는 AI 요약을 만들지도 보여 주지도 않음 (선생님 2026-12-23)."""
import unittest
from datetime import date
from types import SimpleNamespace

from desk import ai, extract, shortmemo
from desk.api.today import get_today
from desk.collect import add_text_item
from desk.server import get_item, list_items
from tests.test_ai_register import FakeLMStudio
from tests.test_collect import Env

SHORT = "내일 3시까지 협의록을 제출해 주시기 바랍니다. 교무실 책상에 두시면 됩니다. 감사합니다.\n\n(보낸 사람: 홍길동)"
LONG = "협의록 제출 안내입니다." + " 자세한 내용은 붙임을 참고해 주시기 바랍니다." * 5


class ShortMemoRuleTests(unittest.TestCase):
    def test_counts_only_the_written_text(self):
        tail = "\n\n(첨부 파일: " + "아주 긴 파일 이름.hwp, " * 10 + "끝.hwp)\n\n(보낸 사람: 홍길동)"
        self.assertTrue(shortmemo.is_short("cool", "확인해 주세요." + tail))
        self.assertTrue(shortmemo.is_short("cool", "가" * shortmemo.LIMIT))
        self.assertFalse(shortmemo.is_short("cool", "가" * (shortmemo.LIMIT + 1)))
        self.assertTrue(shortmemo.is_short("cool", "짧음", "C:/Memo/me.udb#3"))
        self.assertFalse(shortmemo.is_short("cool", "짧음", "C:/받은 파일/안내.hwp"))   # 첨부 파일은 쪽지가 아님
        self.assertFalse(shortmemo.is_short("edufine", "짧음"))

    def test_date_is_still_found_in_a_short_memo(self):
        self.assertTrue(shortmemo.is_short("cool", SHORT))
        self.assertTrue(extract.extract_events(SHORT, date(2026, 12, 23)))


class ShortMemoScreenTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.lm = FakeLMStudio()
        self.env.config.values.update(ai_enabled=True, ai_base=self.lm.base)
        self.job = ai.ItemJob(self.env.db, self.env.config)
        self.app = SimpleNamespace(db=self.env.db, config=self.env.config, item_ai=self.job)
        self.short = add_text_item(self.env.db, "cool", SHORT, title="협의록")["id"]
        self.long = add_text_item(self.env.db, "cool", LONG, title="안내")["id"]
        for iid in (self.short, self.long):   # 예전에 만들어 둔 요약
            self.env.db.execute("UPDATE items SET ai_summary = '업무 내용: 예전 요약' WHERE id = ?", (iid,))

    def tearDown(self):
        self.job.stop()
        self.lm.close()
        self.env.close()

    def test_no_ai_call_even_when_asked(self):
        self.env.db.execute("UPDATE items SET ai_summary = NULL")
        self.assertFalse(self.job.start(self.short, force=True))
        self.assertEqual(self.job.pending(), 1)   # 긴 쪽지만
        self.job.gate = lambda: False
        self.assertEqual(self.lm.requests, [])

    def test_old_summary_is_hidden_everywhere(self):
        lines = {r["id"]: r["ai_line"] for r in list_items(self.app, {}, {})}
        self.assertEqual((lines[self.short], lines[self.long]), ("", "예전 요약"))
        today = get_today(self.app, {}, {})
        for rows in (today["since_visit"]["items"], today["new_items"]):
            got = {r["id"]: r["ai_line"] for r in rows}
            self.assertEqual((got[self.short], got[self.long]), ("", "예전 요약"))
        shown = get_item(self.app, {}, {}, str(self.short))["ai"]
        self.assertEqual((shown["short"], shown["text"], shown["error"], shown["running"]), (True, "", None, False))


if __name__ == "__main__":
    unittest.main()
