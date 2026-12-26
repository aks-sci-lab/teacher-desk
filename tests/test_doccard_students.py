"""채팅창 '문서 만들기' 카드의 참고 파일에 학생 정보가 든 파일이 끼지 않는지 (2026-12-27 진짜 AI 시험, 가짜 자료만).

카드는 앞 세 파일을 미리 체크해 두므로, 상담 기록이 목록에 들면 [새 문서로 만들기] 한 번에 AI 로 나감."""
import unittest
from datetime import date

from desk import agent_cards, chatact, folderdoc
from tests.test_collect import Env

COUNSEL = "1학년 3반 학생 상담 기록. 상담 일시: 11월. 상담 내용: 물리 탐구반 신청을 두고 교우 관계와 가정 사정을 이야기함."
ROSTER = "물리 탐구반 신청\n번호 성명\n" + "\n".join(f"{i} {n}" for i, n in enumerate(("김가온", "이하늘", "박노을", "서마루", "정나래", "민서현"), 1))
STUDENT = {"학급/1학년 3반 학생 상담 기록.hwpx": COUNSEL, "동아리/물리 탐구반 가정통신문 자료.xlsx": ROSTER}
PLAIN = {f"동아리/물리 탐구반 가정통신문 {n}.hwpx": f"물리 탐구반 가정통신문. 탐구 활동 {n} 안내입니다." for n in ("1차", "2차", "3차")}


class DocCardStudents(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db, self.config = self.env.db, self.env.config
        self.config.values.update(folder_use=True, folderdoc_folder="f")
        folderdoc.ensure_schema(self.db)

    def tearDown(self):
        self.env.close()

    def fill(self, files):
        for path, text in files.items():
            self.db.execute("INSERT INTO folder_files(path, folder, size, mtime, text) VALUES(?, 'f', 1, 1790000000, ?)", (path, text))

    def cards(self):
        """한 가지만 시킨 문서 카드와 여러 일을 맡긴 문서 카드 — 같은 거르기."""
        one = chatact.plan(self.db, self.config, "물리 탐구반 가정통신문 만들어 줘", date(2026, 12, 9))
        many = agent_cards.Maker(self.db, self.config, "").add_all([{"종류": "문서", "내용": "물리 탐구반 학생 상담 가정통신문"}])[0]
        return one, many

    def test_student_files_left_out(self):
        self.fill({**STUDENT, **PLAIN})
        for card in self.cards():
            self.assertEqual({f["path"] for f in card["files"]}, set(PLAIN))
            self.assertEqual(card["left"], 2)   # 몇 개를 뺐는지는 화면이 알려 줌

    def test_only_student_files(self):
        self.fill(STUDENT)
        for card in self.cards():
            self.assertEqual((card["kind"], card["files"], card["left"]), ("doc", [], 2))

    def test_plain_files_behind_many_student_files_still_found(self):
        self.fill({f"학급/물리 탐구반 가정통신문 상담 기록 {i}번.hwpx": COUNSEL for i in range(8)} | PLAIN)
        for card in self.cards():
            self.assertEqual({f["path"] for f in card["files"]}, set(PLAIN))


if __name__ == "__main__":
    unittest.main()
