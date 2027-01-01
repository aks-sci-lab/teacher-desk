"""차시 수업 카드 글(desk/lessoncard.py) 시험. 학생 정보 없음."""
import unittest

from desk import lessonboard, lessonevals, lessons
from tests.test_classroom_api import ApiBase
from tests.test_lessons import fake_timetable


class LessonCard(ApiBase):
    def setUp(self):
        super().setUp()
        self.db = self.env.db
        lessons.ensure_schema(self.db)
        self.cid = lessons.add_course(self.db, "물리학", ["2-1"])
        self.a, self.b = lessons.add_steps(self.db, self.cid, [("", "가"), ("", "나")])

    def step(self, sid):
        c = next(c for c in self.req("GET", "/api/lessons")[1]["courses"] if c["id"] == self.cid)
        return next(s for s in c["steps"] if s["id"] == sid)

    def put(self, sid, **body):
        return self.req("PUT", f"/api/lessons/steps/{sid}/card", body)

    def test_save_one_box_at_a_time(self):
        self.assertEqual(self.put(self.a, goal=" 발전 방식을 비교한다. ")[0], 200)
        self.put(self.a, flow="도입 5분\n전개 35분")
        s = self.step(self.a)
        self.assertEqual((s["goal"], s["flow"]), ("발전 방식을 비교한다.", "도입 5분\n전개 35분"))
        self.assertEqual((self.step(self.b)["goal"], self.step(self.b)["flow"]), ("", ""))
        self.assertEqual(lessonevals.context(self.db, self.a)["goal"], "발전 방식을 비교한다.")
        self.put(self.a, goal="", flow="")
        self.assertEqual(self.db.one("SELECT COUNT(*) n FROM lesson_cards")["n"], 0)

    def test_bad_input(self):
        self.assertEqual(self.put(self.a, goal=3)[0], 400)
        self.assertEqual(self.put(9999, goal="가")[0], 400)

    def test_delete_and_restore_keeps_card(self):
        self.put(self.a, goal="목표", flow="흐름")
        saved = self.req("DELETE", f"/api/lessons/steps/{self.a}")[1]["saved"]
        self.assertEqual(self.db.one("SELECT COUNT(*) n FROM lesson_cards")["n"], 0)
        sid = self.req("POST", "/api/lessons/steps/restore", {"saved": saved})[1]["id"]
        self.assertEqual((self.step(sid)["goal"], self.step(sid)["flow"]), ("목표", "흐름"))

    def test_board_does_not_get_card(self):
        self.put(self.a, goal="비밀목표")
        self.assertNotIn("비밀목표", str(lessonboard.snapshot(self.db)))

    def test_board_mark_log_tells_late(self):
        """칠판 체크를 반영한 줄: 2분 안이면 그대로, 늦었으면 '(늦게)' (앱 점검 selfreport.py 가 읽음)."""
        import time
        from unittest import mock
        cloud = mock.Mock()
        cloud._name = str
        for ago, tail in ((5_000, ""), (600_000, " (늦게)")):
            cloud.list.return_value = [{"id": "a", "c": 1, "k": "2-1", "s": 1, "m": "upto", "at": int(time.time() * 1000) - ago}]
            with mock.patch.object(lessonboard, "key", return_value="k"), mock.patch.object(lessonboard, "apply_mark"):
                self.assertEqual(lessonboard.pull(self.db, cloud), 1)
            self.assertEqual(self.db.one("SELECT message FROM logs ORDER BY id DESC LIMIT 1")["message"], f"전자칠판 진도 체크 1개 반영{tail}")

    def test_week_slots_for_card(self):
        self.assertEqual(self.req("GET", "/api/lessons")[1]["week"], [])
        fake_timetable(self.db)
        week = self.req("GET", "/api/lessons")[1]["week"]
        self.assertIn((0, 1, "통합과학", "2-1"), [(w["d"], w["p"], w["subj"], w["cls"]) for w in week])
        self.assertTrue(all(w["end"] and w["off"] in (True, False) for w in week))   # 끝난 교시·쉬는 날을 건너뛰는 데 씀 (12-28)


if __name__ == "__main__":
    unittest.main()
