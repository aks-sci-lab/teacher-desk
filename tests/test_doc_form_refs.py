"""문서 만들기: 양식과 참고 자료를 나눔 · 참고할 폴더 지정 (선생님 2026-12-28).

양식 짐작(desk/formguess.py), 작년 값 찾기(desk/oldvalues.py), 카드에 실리는 표시(desk/chatact.py doc_card),
할 일에 맞춰 폴더에서 고르기(desk/docsource.py). 이름은 가짜(김가온·이하늘).
"""
import unittest

from desk import chatact, docask, docmaterials, docsource, formguess, oldvalues, studentdoc
from tests.test_collect import Env
from tests.test_docsource import NOW, index

TASK = "2026학년도 고교학점제 운영 결과 보고서"
DIR = "2026학년도/교육과정/고교학점제/"
FORM = DIR + "2026학년도 고교학점제 운영 결과 보고서(00고).hwp"
LAST = "2025학년도/교육과정/2025학년도 고교학점제 운영 결과 보고서(가온고).hwp"
PLAN = DIR + "2026학년도 고교학점제 운영 계획.hwp"
TALK = "2026학년도/학급/고교학점제 상담 기록.hwp"
YEAR = 365 * 86400


class FormGuessTests(unittest.TestCase):
    def test_score(self):
        for path, form in (("a/결과 보고서(00고).hwp", True), ("a/결과 보고서 서식.hwpx", True), ("a/○○고 운영 계획.hwp", True),
                           ("(가온고등학교-15488 (첨부) 가짜교육청 중등교육과) 결과 보고서(00고).hwp", True),
                           ("(가온고등학교-15488 (본문) 가짜교육청 중등교육과) 결과 보고서 서식 안내.hwp", False),
                           ("a/결과 보고서(가온고).hwp", False), ("a/2025 결과 보고서(00고).hwp", False), ("a/결과 보고서(00고).pdf", False),
                           ("a/2026 운영 계획.hwp", False), ("a/결과 보고서 서식_채움.hwp", False)):
            with self.subTest(path=path):
                self.assertEqual(formguess.score(path, "", 2026, "가온고등학교") >= formguess.ENOUGH, form)

    def test_best_puts_plain_form_first_and_none_when_making_a_form(self):
        files = [{"path": "신청서 양식.hwp", "student": ["김가온", True]}, {"path": "결과 보고서(00고).hwp"}, {"path": "계획.hwp"}]
        self.assertEqual(formguess.best(files, TASK, "", 2026), ["결과 보고서(00고).hwp", "신청서 양식.hwp"])
        self.assertEqual(formguess.best(files, "설문지 양식", "", 2026), [])


class FolderCase(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        index(self.db, [
            (FORM, NOW, "2026학년도 고교학점제 운영 결과 보고서\n학교명: 00고\n담당자:\n상담: 회"),
            (LAST, NOW - YEAR, "2025학년도 고교학점제 운영 결과 보고서\n담당자: 박노을\n상담 212회\n참여 318명\n기간 5. 14."),
            (PLAN, NOW, "2026학년도 고교학점제 운영 계획\n선택 과목 41과목\n참여 318명"),
            (TALK, NOW, "고교학점제 진로 상담 기록\n2학년 3반 5번 김가온 학생: 물리 고민\n2학년 3반 7번 이하늘 학생: 진로 변경"),
        ])

    def tearDown(self):
        self.env.close()


class CardTests(FolderCase):
    def test_card_marks_form_and_last_year(self):
        card = chatact.doc_card(self.db, TASK, {"school_name": "가온고", "folderdoc_folder": "/w"})
        by = {f["path"]: f for f in card["files"]}
        self.assertEqual(by[FORM].get("form"), 1)
        self.assertEqual([p for p, f in by.items() if f.get("old")], [LAST])
        self.assertEqual(by[LAST]["old"], 2025)
        self.assertNotIn(TALK, by)   # 학생 상담 기록은 목록에 없음
        self.assertTrue(all("text" not in f for f in card["files"]))   # 파일 글을 화면으로 보내지 않음

    def test_attached_form_alone_still_gets_references(self):
        cfg = {"school_name": "가온고", "folderdoc_folder": "/w"}
        ask = TASK + " 써 줘"
        with_form = docask.plan(self.db, cfg, ask, {"attached": True, "form": True})[0]
        self.assertIn(PLAN, [f["path"] for f in with_form["files"]])
        self.assertEqual(docask.plan(self.db, cfg, ask, {"attached": True})[0]["files"], [])   # 다른 파일을 붙였으면 그것만


class OldValueTests(FolderCase):
    def test_only_last_year_values_are_marked(self):
        items = [{"id": 1, "text": "담당자: 박노을"}, {"id": 2, "text": "상담: 212회"}, {"id": 3, "text": "참여 318명"},
                 {"id": 4, "text": "41과목"}, {"id": 5, "text": "(확인 필요)"}, {"id": 6, "text": "5. 14."}]
        oldvalues.mark(self.db, items, [LAST, PLAN], 2026, [TASK, "학교: 가온고"])
        self.assertEqual({i["id"]: i["old"]["values"] for i in items if "old" in i}, {1: ["박노을"], 2: ["212회"], 6: ["5. 14."]})   # 318명은 올해 계획에도 있음
        self.assertEqual(items[0]["old"]["year"], 2025)

    def test_nothing_marked_without_last_year_or_year(self):
        for paths, want in (([PLAN], 2026), ([LAST], None)):
            items = [{"id": 1, "text": "상담: 212회"}]
            self.assertNotIn("old", oldvalues.mark(self.db, items, paths, want, [])[0])

    def test_material_head_says_shape_only(self):
        row = self.db.one("SELECT * FROM folder_files WHERE path = ?", (LAST,))
        self.assertIsNotNone(row)
        text = str(docmaterials.text(self.db, {}, [LAST], TASK, want=2026))
        self.assertIn("2025학년도 자료 — 2026학년도 것이 아니다", text)
        self.assertNotIn("것이 아니다", str(docmaterials.text(self.db, {}, [LAST], TASK)))


class FolderPickTests(FolderCase):
    def test_small_folder_all_checked_students_off(self):
        got = docsource.folder_choices(self.db, "/w", "2026학년도", this_year=2026, task=TASK)
        self.assertEqual({f["path"]: f["preset"] for f in got["files"]}, {FORM: True, PLAN: True, TALK: False})
        self.assertEqual(got["student"], 1)

    def test_big_folder_checks_only_related(self):
        index(self.db, [(f"2026학년도/행정/급식 안내 {i}.hwp", NOW + i, "급식 안내") for i in range(30)])
        got = docsource.folder_choices(self.db, "/w", "2026학년도", this_year=2026, task=TASK)
        self.assertEqual({f["path"] for f in got["files"] if f["preset"]}, {FORM, PLAN})
        self.assertLessEqual(len(got["files"]), docsource.PICK_SHOW + got["student"])
        got = docsource.folder_choices(self.db, "/w", "2026학년도/행정", this_year=2026, task=TASK)   # 관련 있는 것이 없으면 최근 셋
        self.assertEqual([f["name"] for f in got["files"] if f["preset"]], [f"급식 안내 {i}.hwp" for i in (29, 28, 27)])


class NameTests(unittest.TestCase):
    def test_reason_word_is_not_a_student(self):
        self.assertIsNone(studentdoc.mentions_student("a.hwp", "개인 사정을 이유로 학생 이동", [], []))
        self.assertEqual(studentdoc.mentions_student("a.hwp", "김가온 학생", [], [])[0], "김가온")
