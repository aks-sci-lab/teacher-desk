"""성을 빼고 부른 학생('가온이 결석계') 알아보기 (desk/callname.py, 2026-12-27 진짜 AI 시험, 가짜 이름만)."""
import unittest
from datetime import date

from desk import agent, agent_cards, callname, chatact, db_agent
from tests.fake_agent_ai import ON, FakeAI
from tests.test_collect import Env

TODAY = date(2026, 12, 9)


def st(*names):
    return [{"number": i, "name": n} for i, n in enumerate(names, 1)]


ONE = st("김가온", "이하늘", "박노을")
TWO = st("김가온", "이하늘", "박가온")


class FindTests(unittest.TestCase):
    def test_full_name_filled_in(self):
        for text, want in (("가온이 결석계 써 줘", "김가온이 결석계 써 줘"), ("노을이는 2시 조퇴", "박노을이는 2시 조퇴"),
                           ("하늘이 내일 병결이야", "이하늘이 내일 병결이야"), ("김 가온 조퇴증", "김가온 조퇴증"),
                           ("가온이 결석계 써주고 할 일에 확인 전화 넣어줘", "김가온이 결석계 써주고 할 일에 확인 전화 넣어줘")):
            self.assertEqual(callname.expand(text, ONE), (want, {}), text)

    def test_left_alone(self):
        for text in ("김가온 결석계 써 줘", "가온이 상담 일정 넣어 줘", "가온 선생님께 조퇴 알려 줘", "다가온 결석 마감 알려 줘",
                     "하늘 사진전 일정 넣고 김가온 결석계 써 줘", "번호 3 조퇴증"):
            self.assertEqual(callname.expand(text, ONE), (text, {}), text)

    def test_same_name_is_not_guessed(self):
        text, many = callname.expand("가온이 결석계 써 줘", TWO)
        self.assertEqual((text, [s["number"] for s in many["가온"]]), ("가온이 결석계 써 줘", [1, 3]))
        self.assertEqual(callname.expand("박 가온이 결석계 써 줘", TWO)[0], "박가온이 결석계 써 줘")
        self.assertEqual([c["number"] for c in callname.choices("김가온 결석계", st("김가온", "김가온"))], [1, 2])


class CardTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db, self.config = self.env.db, self.env.config
        self.config.values.update(ON, grade="2")

    def tearDown(self):
        self.env.close()

    def plan(self, text, students):
        self.db.replace_students(students)
        return chatact.plan(self.db, self.config, text, TODAY)

    def test_one_order(self):
        for text, kind in (("가온이 내일 병결 결석계 써 줘", "absence"), ("가온이 2시 조퇴증 써 줘", "pass")):
            card = self.plan(text, ONE)
            self.assertEqual((card["kind"], card["student_number"], card["student_name"], card.get("choices")), (kind, 1, "김가온", None), text)
            card = self.plan(text, TWO)
            self.assertEqual((card["kind"], card["student_name"] or "", [c["number"] for c in card["choices"]]), (kind, "", [1, 3]), text)
            self.assertIn("골라 주세요", " ".join(card["warn"]))

    def run_agent(self, ask, student, students):
        self.db.replace_students(students)
        rid = db_agent.start(self.db, ask)
        with FakeAI({"답": "준비했어요.", "카드": [{"종류": "결석계", "학생": student, "시작": "2026-12-10", "사유": "병결"}]}) as fake:
            agent.work(self.db, self.config, rid, ask, None, TODAY)
        return [s["args"] for s in db_agent.run(self.db, rid)["steps"] if s["tool"] in agent_cards.NAMES][0], fake.sent[0][1]

    def test_many_orders(self):
        ask = "가온이 결석계 써주고 할 일에 확인 전화 넣어줘"
        card, sent = self.run_agent(ask, "[학생1]", ONE)
        self.assertEqual((card["student_number"], card["student_name"]), (1, "김가온"))
        self.assertIn("[학생1]이 결석계", sent)   # AI 는 학생인 줄 알지만 이름은 모름
        self.assertNotIn("가온", sent)
        card, sent = self.run_agent(ask, "가온이", TWO)
        self.assertEqual((card["student_name"], [c["name"] for c in card["choices"]]), ("", ["김가온", "박가온"]))
        self.assertNotIn("가온", sent)


if __name__ == "__main__":
    unittest.main()
