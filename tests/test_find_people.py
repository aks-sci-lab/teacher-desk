"""찾기에 선생님 이름을 치면 '○○○ 선생님께 쪽지' 줄에 쓸 주소록 이름 (12-28 업무 잇기 가6)."""
import unittest

from desk import queries
from tests.test_server import Env


class FindPeopleTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        for pos, (name, dept) in enumerate([("박노을", "교무부"), ("박노을", "연구부"), ("김바다", "행정실"), ("김바다솔", "교무부")]):
            self.env.db.execute("INSERT INTO cool_people(pos, label, dept, name) VALUES(?, ?, ?, ?)", (pos, f"({name}){pos}", dept, name))

    def names(self, q):
        return [p["name"] for p in queries.search(self.env.db, q)["people"]]

    def test_name_with_or_without_memo_words(self):
        for q in ("박노을", "노을", "박노을 쪽지", "박노을 선생님", "박노을쌤 쪽지", "박노을선생님께"):
            self.assertEqual(self.names(q), ["박노을"], q)
        self.assertEqual(queries.find_people(self.env.db, "박노을"), [{"name": "박노을", "depts": ["교무부", "연구부"]}])   # 부서가 둘이면 쓰는 칸이 물음
        self.assertEqual(self.names("김바다"), ["김바다", "김바다솔"])   # 꼭 맞는 이름 먼저

    def test_other_searches_have_no_people(self):
        for q in ("", "박", "쪽지", "선생님", "박노을 회의록", "없는이름"):
            self.assertEqual(self.names(q), [], q)


if __name__ == "__main__":
    unittest.main()
