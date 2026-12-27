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

    def marks(self, files):
        """파일마다 학생이 나온다고 표시됐는지 (표시되면 화면이 체크를 꺼 둠)."""
        self.db.execute("DELETE FROM folder_files")
        self.db.replace_students([{"number": i, "name": n} for i, n in enumerate(("김가온", "이하늘", "박기쁨", "정한결", "한별"), 1)])
        self.fill({f"동아리/물리 탐구반 가정통신문 {n}.hwpx": f"물리 탐구반 가정통신문 안내입니다. {t}" for n, t in files.items()})
        one, many = ({f["path"].rsplit(" ", 1)[1][:-5]: bool(f["student"]) for f in c["files"]} for c in self.cards())
        self.assertEqual(one, many)
        self.assertEqual(set(one), set(files))   # 목록에는 그대로 있음
        return one

    def test_one_student_unticks_but_stays_listed(self):
        self.assertEqual(self.marks({"가": "김가온이 부모님 이혼으로 힘들어함.", "나": "대표: 이하늘, 부대표 미정", "다": "11월 7일 과학관 견학."}),
                         {"가": True, "나": True, "다": False})
        self.assertEqual(self.marks({"가": "모르는 이름 서마루 학생이 발표함.", "나": "작성 예시: 홍길동 학생은 이렇게 적음."}), {"가": True, "나": False})

    def test_given_name_only(self):
        """성 없이 '가온이는'만 적힌 파일도 체크를 끔. 흔한 낱말이기도 한 이름은 사람을 부르는 모양일 때만."""
        self.assertEqual(self.marks({"가": "가온이는 요즘 힘들어함.", "나": "발표는 하늘이가 맡음", "다": "하늘이 맑으면 야외 활동, 기쁨을 나눔, 다가온 행사"}),
                         {"가": True, "나": True, "다": False})

    def test_teacher_or_word_is_not_a_student(self):
        """학생과 이름이 같은 선생님, 낱말이기도 한 두 글자 이름은 옆에 번호·'학생'이 있을 때만."""
        self.config.values["teacher_name"] = "정한결"
        self.assertEqual(self.marks({"가": "담당: 정한결. 문의: 김가온 선생님", "나": "한별 동아리실에서 모입니다."}), {"가": False, "나": False})
        self.assertEqual(self.marks({"가": "4번 정한결 신청함", "나": "한별 학생이 신청함"}), {"가": True, "나": True})


if __name__ == "__main__":
    unittest.main()
