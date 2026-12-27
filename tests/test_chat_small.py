"""AI 채팅 작은 고장 (12-28 받은 자료·메신저 점검 A2·A5·A6·A8·A13·A19·A25)."""
import unittest
from datetime import date

from desk import chatact, chatmem
from tests.test_collect import Env

TODAY = date(2026, 12, 10)


class PlanTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)

    def plan(self, text, item=None):
        return chatact.plan(self.env.db, {}, text, TODAY, item) or {}

    def test_event_without_the_word(self):
        p = self.plan("내일 오후 3시 학부모 상담 잡아 줘")
        self.assertEqual((p["kind"], p["date"], p["time"], p["text"]), ("event", "2026-12-11", "15:00", "학부모 상담"))
        self.assertEqual(self.plan("내일 회의록 초안 잡아 줘")["kind"], "doc")
        self.assertEqual(self.plan("자리 좀 잡아 줘"), {})

    def test_tell_without_the_word(self):
        p = self.plan("박노을 부장님께 내일 연수 참석한다고 전해 줘")
        self.assertEqual((p["kind"], p["to"]), ("cool", "박노을"))
        self.assertEqual(self.plan("학생들에게 내일 준비물 전해 줘"), {})

    def test_reply_colon(self):
        item = {"id": 1, "source": "cool", "title": "협의회", "body": "안내\n\n(보낸 사람: 이하늘)"}
        p = self.plan("이 쪽지에 답장: 확인했습니다", item)
        self.assertEqual((p["to"], p["body"], p["reply_to"]), ("이하늘", "확인했습니다", 1))

    def test_dates_and_period(self):
        self.assertEqual(self.plan("25일에 교과 협의회 일정 넣어 줘")["date"], "2026-12-25")
        self.assertEqual(self.plan("다음 달 3일 졸업식 일정 넣어 줘")["date"], "2027-01-03")
        self.assertEqual(self.plan("3일 연수 일정 넣어 줘")["date"], "")   # 사흘 동안일 수도 있어 여쭘
        p = self.plan("내일 3교시 공개수업 일정 넣어 줘")
        self.assertEqual((p["time"], p["text"]), ("10:50", "3교시 공개수업"))
        for said in ("3~4교시", "3, 4교시", "3·4교시", "3교시부터 4교시", "3교시와 4교시"):   # 여러 교시는 첫 교시 시작
            self.assertEqual(self.plan(f"내일 {said} 공개수업 일정 넣어 줘")["time"], "10:50", said)
        self.assertEqual(self.plan("12/3, 4교시 공개수업 일정 넣어 줘")["time"], "11:50")
        self.assertEqual(self.plan("내일 2교시 끝나고 회의 일정 넣어 줘")["time"], "10:40")
        self.assertEqual(self.plan("내일 3~4교시 후 회의 일정 넣어 줘")["time"], "12:40")

    def test_open(self):
        for text, view in (("수신함 열어 줘", "messenger"), ("메신저 열어 줘", "messenger"), ("에듀파인 열어 줘", "edufine"), ("받은 자료 보여 줘", "today")):
            self.assertEqual(self.plan(text).get("view"), view, text)


class RememberTests(unittest.TestCase):
    def test_words(self):
        self.assertEqual(chatmem.intent("회의실은 3층이라고 기억해"), ("remember", "회의실은 3층"))
        self.assertEqual(chatmem.intent("학생들에게는 존댓말로 써 달라고 기억해 줘")[1], "학생들에게는 존댓말로 써 달라")
        self.assertEqual(chatmem.intent("교무회의는 월요일 외워 둬"), ("remember", "교무회의는 월요일"))
        for text in ("그거 기억해?", "나 그 일 기억해", "학부모 상담 기억해"):
            self.assertIsNone(chatmem.intent(text), text)


if __name__ == "__main__":
    unittest.main()
