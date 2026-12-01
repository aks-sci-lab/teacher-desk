"""수신함 보낸 사람 표시 (0.6.50): 목록 맨 위 줄·열어 본 화면 머리에 보낸 사람(보낸 쪽지는 받는 사람)을 크게.
이름·내용은 모두 가짜."""
import unittest
from types import SimpleNamespace

from desk import extract, server
from desk.collect import add_text_item, cool_text
from tests.test_collect import Env
from tests.test_item_view import DOC, STEM


class SenderInfoTests(unittest.TestCase):
    def test_cool_name_twice_once(self):
        # 학교 쿨메신저는 보낸 사람이 '이름(이름)' 모양 (#134) → 이름 한 번만
        body = cool_text({"body": "회의 안내", "sender": "김교사(김교사)", "files": []})
        self.assertEqual(extract.sender_info("cool", body), {"role": "from", "name": "김교사", "detail": ""})

    def test_cool_dept_in_brackets(self):
        self.assertEqual(extract.person_parts("최과학(과학부장)"), ("최과학", "과학부장"))
        self.assertEqual(extract.person_parts("이창헌(교무부 이창헌)"), ("이창헌", "교무부"))
        self.assertEqual(extract.person_parts("교무부 김선생"), ("교무부 김선생", ""))

    def test_sent_memo_receivers(self):
        who = extract.sender_info("cool_sent", "공람 처리 했습니다~\n\n(받는 사람: 김교사(김교사), 나교사(나교사) 외 3명)")
        self.assertEqual(who, {"role": "to", "name": "김교사, 나교사 외 3명", "detail": ""})
        self.assertEqual(extract.sender_info("cool_sent", "받는 사람 줄 없음"), None)

    def test_edufine_from_file_name(self):
        who = extract.sender_info("edufine", "본문", f"C:\\공문\\{STEM}.hwp")
        self.assertEqual(who, {"role": "from", "name": "울산광역시교육청", "detail": "중등교육과"})

    def test_edufine_from_body(self):
        # 파일 이름에 기관이 없으면 첫 줄 기관 이름 + '시행 부서-번호' 의 부서
        self.assertEqual(extract.sender_info("edufine", DOC), {"role": "from", "name": "울산광역시교육청", "detail": "중등교육과"})
        self.assertEqual(extract.sender_info("edufine", "제목 연수 안내\n본문\n시행 교무기획부-123 (2026. 11. 1.)"),
                         {"role": "from", "name": "교무기획부", "detail": ""})
        self.assertIsNone(extract.sender_info("edufine", "제목 연수 안내\n본문만 있음"))

    def test_paste_without_sender(self):
        self.assertIsNone(extract.sender_info("paste", "도서관 이용 안내\n이번 주는 휴관합니다."))

    def test_strip_who_line(self):
        self.assertEqual(extract.strip_who_line("회의 안내\n\n(보낸 사람: 김교사(김교사))\n"), "회의 안내")
        self.assertEqual(extract.strip_who_line("공람\n\n(받는 사람: 김교사)"), "공람")
        self.assertEqual(extract.strip_who_line("(보낸 사람: 가운데 줄)\n본문"), "(보낸 사람: 가운데 줄)\n본문")


class InboxListSenderTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.app = SimpleNamespace(db=self.env.db, config={"ai_enabled": False})

    def tearDown(self):
        self.env.close()

    def test_list_has_who_and_clean_preview(self):
        db = self.env.db
        # 끝의 보낸 사람 줄이 앞 300자 밖에 있어도 찾음 (목록은 끝 400자를 따로 읽음)
        long_body = "연말정산 서류 제출 안내\n" + "서류를 행정실로 내 주세요. " * 30
        add_text_item(db, "cool", cool_text({"body": long_body, "sender": "이행정(이행정)", "files": []}))
        add_text_item(db, "cool", cool_text({"body": "짧은 쪽지\n내일 봬요", "sender": "박교감(박교감)", "files": []}))
        add_text_item(db, "edufine", DOC)
        rows = {r["title"]: r for r in server.list_items(self.app, {}, None)}
        self.assertEqual(rows["연말정산 서류 제출 안내"]["who"]["name"], "이행정")
        short = rows["짧은 쪽지"]
        self.assertEqual(short["who"]["name"], "박교감")
        self.assertNotIn("보낸 사람", short["preview"])   # 미리보기에 보낸 사람 줄이 다시 나오지 않음
        doc = next(r for r in rows.values() if r["source"] == "edufine")
        self.assertEqual(doc["who"]["name"], "울산광역시교육청")
        self.assertTrue(doc["preview"].startswith("1. 관련"), doc["preview"])   # 기관·수신·경유·제목 줄은 건너뜀

    def test_body_preview_skips_doc_head(self):
        who = {"role": "from", "name": "울산광역시교육청"}
        self.assertEqual(server.body_preview("울산광역시교육청\n수신 수신자 참조\n(경유)\n제목 연수\n1. 기간", "연수", who=who), "1. 기간")
        self.assertEqual(server.body_preview("수신했습니다 감사합니다", "x"), "수신했습니다 감사합니다")


if __name__ == "__main__":
    unittest.main()
