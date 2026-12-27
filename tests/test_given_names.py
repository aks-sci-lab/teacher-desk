"""성 없이 쓴 학생 이름('민준 결석')을 가리고 그 파일 체크를 끄는 기준 (desk/privacynames.py find_given, 0.6.333 진짜 AI 시험, 가짜 이름만).

놓치면 이름이 AI 로 나가고, 넘치면 멀쩡한 업무 파일이 모두 꺼지므로 양쪽을 함께 지킴."""
import unittest

from desk import privacynames, studentdoc
from desk.privacy import Masker

NAMES = ("김민준", "이하늘", "박노을", "정한별", "최마루", "김가온", "박지원", "이수정", "오바다", "김지우", "한보람", "김가을", "박기준", "윤서연")
GIVEN = {privacynames._given(n) for n in NAMES}


class GivenNames(unittest.TestCase):
    PERSON = (
        '민준(1번) 상담함',
        '민준 결석',
        '민준 어머니 통화함',
        '노을이 어머니와 통화함',
        '한별 학생 병원 다녀옴',
        '가온(1번) 상담함',
        '하늘 결석',
        '가온, 하늘 조퇴',
        '하늘, 노을 조퇴',
        '바다 12/3 병결',
        '마루랑 가온이 지각',
        '3번 하늘',
        '3반 노을 지각',
        '결석: 하늘',
        '지원 어머니 전화',
        '노을어머니 상담',
        '민준상담기록',
        '서연: 발표',
        '민준 발표 잘함',
        '지우 조퇴',
        '하늘은 어제 결석',
        '지원이는 체육부',
        '가온/바다/민준',
        '보람 보건실',
        '명단\\n민준\\n서연',
    )
    UNSURE = (
        '지원 학생',
        '지원(3번) 상담',
        '수정 결석',
        '가을 조퇴',
    )
    PLAIN = (
        '하늘이 맑으면 야외 활동',
        '가온고등학교 안내',
        '가온 선생님께 전달',
        '지원 신청 안내',
        '기준 1. 평가',
        '평가 기준은 그대로',
        '바다 사진전, 노을 사진전',
        '수정 후 제출',
        '가을 소풍 일정',
        '하늘색 종이',
        '마루 바닥 공사',
        '교육 지원 확대',
        '파일 이름 수정 및 삭제',
        '보람 있는 하루',
        '노을 지는 바다',
        '지우는 방법',
        '지우개',
        '기준, 지원, 수정',
        '한별 동아리실에서 모입니다',
        '다가온 행사',
        '3번 문항 수정',
        '바다와 하늘',
        '가온 중학교',
    )

    def test_person_is_hidden(self):
        for text in self.PERSON:
            out = Masker([], privacynames.Known(frozenset(NAMES), frozenset())).rules(text)
            self.assertFalse([g for g in GIVEN if g in out], f"{text} → {out}")
            self.assertTrue(studentdoc.mentions_student("메모.hwpx", text, NAMES)[1], text)

    def test_word_like_name_only_unticks(self):
        """'지원 학생'은 이름인지 낱말인지 몰라 가리지 않지만, 파일 체크는 끄고 까닭(이름)을 보여 줌."""
        for text in self.UNSURE:
            self.assertEqual(Masker([], privacynames.Known(frozenset(NAMES), frozenset())).rules(text), text)
            name, sure = studentdoc.mentions_student("메모.hwpx", text, NAMES)
            self.assertFalse(sure, text)
            self.assertIn(name, text)

    def test_plain_words_stay(self):
        for text in self.PLAIN:
            self.assertEqual(Masker([], privacynames.Known(frozenset(NAMES), frozenset())).rules(text), text)
            self.assertIsNone(studentdoc.mentions_student("업무.hwpx", text, NAMES), text)

    def test_two_letter_name(self):
        self.assertEqual(studentdoc.mentions_student("메모.hwpx", "이슬 결석", ("이슬",)), ("이슬", True))
        self.assertIsNone(studentdoc.mentions_student("메모.hwpx", "이슬 맺힌 아침", ("이슬",)))


if __name__ == "__main__":
    unittest.main()
