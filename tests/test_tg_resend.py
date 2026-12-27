"""못 보낸 새 쪽지 알림 다시 보내기(TG17)·한 통에 공문 제목(TG21) — 12-28 점검. 가짜 텔레그램만, 이름은 지어낸 것."""
import unittest
import urllib.error
from datetime import timedelta
from unittest.mock import patch

from desk.tg import alert as A
from tests.test_tg_alert import WED, AlertTestBase



class ResendTests(AlertTestBase):
    def lost(self, error=None):
        """텔레그램에 닿지 않는 동안."""
        def fail(*a, **k):
            raise error or urllib.error.URLError("끊김")
        return patch.object(self.bot, "api", side_effect=fail)

    def box(self):
        return self.db.get_meta("telegram_resend") or []

    def test_lost_memo_goes_later_once(self):
        iid = self.memo("내일 회의 참석 여부 회신 부탁드립니다.")
        with self.lost():
            self.assertFalse(self.bot.alert(A.RED, "쪽지 요약", "🤖 회의", item_id=iid, now=WED, again=True))
            self.assertEqual(self.bot.resend_tick(WED), 0)       # 아직 끊김
        self.assertEqual(len(self.box()), 1)
        self.assertEqual(self.bot.resend_tick(WED + timedelta(minutes=10)), 1)
        self.assertIn("10:00에 온 것", self.last()["text"])
        self.assertTrue(self.last()["text"].endswith("🤖 회의"))
        self.assertFalse(self.last().get("disable_notification"))   # 자리에 없으면 소리 나게
        self.assertEqual(self.bot.resend_tick(WED + timedelta(minutes=11)), 0)
        self.assertEqual(len(self.fake.sent), 1)

    def test_seen_old_and_refused_are_dropped(self):
        seen = self.memo("자료 보냅니다")
        with self.lost():
            self.bot.alert(A.QUIET, "짧은 쪽지", "자료", item_id=seen, now=WED, again=True)
            self.bot.alert(A.BUNDLE, "새 자료 목록", "📥 새 자료 1건", now=WED - timedelta(hours=13), again=True)
        self.db.execute("UPDATE items SET status = 'read' WHERE id = ?", (seen,))
        self.assertEqual(self.bot.resend_tick(WED + timedelta(minutes=1)), 0)
        self.assertEqual((self.box(), self.fake.sent), ([], []))
        with self.lost(RuntimeError("거절")), self.assertRaises(RuntimeError):
            self.bot.alert(A.QUIET, "짧은 쪽지", "자료", now=WED, again=True)
        with self.lost(), self.assertRaises(urllib.error.URLError):   # 다른 알림은 예전처럼 저마다 다시 보냄
            self.bot.alert(A.QUIET, "사진 안내", "자료", now=WED)

    def test_collect_notice_is_kept(self):
        iid = self.memo("협의회 자료입니다", source="edufine")
        with self.lost():
            self.bot.notify_collect({"items": 1, "new_ids": [iid], "deadlines": 0}, "watch")
        self.assertEqual([b["kind"] for b in self.box()], ["새 자료 목록"])

    def test_list_line_has_titles(self):
        """모아 둔 한 통에 '새 자료 2건' 만 보이고 무엇인지 없던 것. '개수만' 설정이면 제목 없음."""
        ids = [self.memo(t, source="edufine") for t in ("체험학습 안내", "평가 계획 제출")]
        label = lambda: self.bot.digest_label(None, self.bot.collect_message({"items": 2, "new_ids": ids, "deadlines": 0}))
        self.assertRegex(label(), r"^📥 새 자료 2건: (체험학습 안내|평가 계획 제출) 외 1$")
        self.env.config.values["telegram_detail"] = "counts"
        self.assertEqual(label(), "📥 새 자료 2건")


if __name__ == "__main__":
    unittest.main()
