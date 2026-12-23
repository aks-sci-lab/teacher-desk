"""끊긴 답·거절하는 말·앞뒤 인사가 문서가 되지 않게 (2026-12-24 2차 점검 B5). 가짜 답만."""

from desk import docdraft, docmeta
from tests.test_docdraft import Base, date

DOC = "# 과학실 운영 계획\n## 일정\n| 날짜 | 할 일 |\n|---|---|\n| 12. 28.(월) | 폐시약 |"


class EndsTests(Base):
    def write(self, answer):
        return self.run_ai(answer, lambda: docdraft.write(self.db, self.env.config, self.out, "과학실 운영 계획서", files=[], today=date(2026, 12, 24)))[0]

    def test_cut_answer_is_told_and_half_row_removed(self):
        r = self.write(DOC + "\n| 12. 29.(화) | 시약장")
        self.assertTrue(r["cut"])
        self.assertTrue(r["text"].endswith("| 폐시약 |"))
        r = self.write(f"{DOC}\n\n{docmeta.CUT_NOTE}")
        self.assertTrue(r["cut"])
        self.assertNotIn("출력 한도", r["text"])
        self.assertFalse(self.write(DOC)["cut"])

    def test_refusal_makes_no_file(self):
        with self.assertRaisesRegex(docdraft.DraftError, "문서를 쓰지 않고"):
            self.write("죄송하지만 이 요청은 도와드릴 수 없습니다. 다른 요청이 있으시면 말씀해 주세요.")
        self.assertEqual(list(self.out.glob("*")) if self.out.exists() else [], [])
        self.assertIsNone(docmeta.refusal("신청 기간이 지나면 신청할 수 없습니다."))
        self.assertIsNone(docmeta.refusal("# 사과문\n불편을 드려 죄송합니다."))

    def test_greetings_at_both_ends(self):
        r = self.write("요청하신 계획서입니다.\n결론: 자료대로 썼습니다.\n" + DOC + "\n\n도움이 되셨길 바랍니다. 더 고칠 곳이 있으면 말씀해 주세요 😊")
        self.assertEqual(r["text"], DOC)
        letter = "겨울방학 안내\n학부모님께 드립니다.\n궁금한 점은 담임교사에게 말씀해 주세요."
        self.assertEqual(docmeta.strip_ends(letter), letter)

    def test_split_cut_shapes(self):
        for text, cut in (("가. 일정(12월", True), ("준비물: 장갑,", True), ("장소: 과학실(3층)", False), ("| 가 | 나 |", False), ("", False)):
            self.assertEqual(docmeta.split_cut(text)[1], cut, text)
