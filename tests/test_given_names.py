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
    PAPERS = (
        '2026학년도 학생 건강검진 실시 안내. 천식·알레르기 등 특이 사항은 건강조사서에 적어 제출합니다.',
        '현장체험학습 안전 계획. 바다 체험 활동 전 수영 가능 여부와 알레르기를 조사합니다.',
        '학교폭력 예방 교육 계획. 따돌림, 괴롭힘 유형을 알아보고 사랑과 배려를 실천합니다.',
        '교육복지 지원 대상자 선정 기준. 기초생활수급, 한부모 가정을 우선 지원합니다.',
        '위기 학생 상담 지원 체계. 자해, 우울 징후가 보이면 위클래스에 연계합니다.',
        '생명 존중 주간 운영. 자살 예방 캠페인과 하늘 정원 가꾸기를 함께 합니다.',
        '특수교육대상자 통합학급 운영. 지적장애 학생 평가 조정 기준을 안내합니다.',
        '흡연 예방 교육 강사 섭외. 금연 다짐 나눔 활동을 합니다.',
        '급식 알레르기 유발 식품 표시 안내. 우유, 메밀, 땅콩.',
        '장학금 지원 학생 선발. 가정 형편이 어려운 학생을 우선 추천합니다.',
        '교육비 지원 신청 안내. 형편이 어려운 가정은 주민센터에 신청하세요.',
        '의약품 투약 요청서 양식. 보호자가 약 복용 시간을 적습니다.',
        '학부모 상담 주간 운영 계획. 부모님께 신청 방법을 안내합니다.',
        '졸업앨범 촬영 일정. 보라 체육복을 입습니다.',
        '노을 음악회 준비 물품 목록. 의자 40개, 앰프 2대.',
        '마루 보수 공사로 체육관 사용이 제한됩니다. 넘어짐 사고로 골절이 없도록 주의합니다.',
        '학급 규칙. 욕설을 하지 않고 서로 사랑하며 다툼은 대화로 풉니다.',
        '진로 특강 만족도 결과. 보람 있었다는 응답이 많았습니다.',
        '또래 상담자 모집. 친구 갈등을 돕고 싶은 학생은 신청하세요.',
        '기말고사 시행 계획 수정 안내. 입원 학생은 진단서를 제출하면 인정점을 줍니다.',
        '수학여행 숙소 안전 점검. 응급 환자는 가까운 병원으로 이송합니다.',
        '수행평가 기준 안내. 결시 사유가 입원, 장례인 경우 재응시 기회를 줍니다.',
        '미래 교육 연수 신청. 수요일까지 회신 바랍니다.',
        '교직원 건강검진 안내. 위내시경 희망자는 약 복용 여부를 적습니다.',
        '수업 자료: 태양과 지구. 하늘이 파란 까닭을 설명합니다.',
        '문학 수업 활동지. 노을 지는 바다를 보며 울음을 삼키는 화자의 정서를 씁니다.',
        '환경 동아리 해변 청소. 바다 쓰레기 문제를 알아봅니다.',
        '체육대회 계획. 우천 시 연기, 한결 나은 진행을 위해 도우미를 둡니다.',
        '독서 토론 도서. 이혼 가정의 아이가 주인공인 소설입니다.',
        '기술 가정 단원 계획. 다양한 가족: 한부모, 재혼 가족을 이해합니다.',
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

    def test_care_words(self):
        """건강·집안·위기 이야기: 바로 옆이면 가리고, 곁에 있으면 체크만 끄고 까닭('노을 … 우울')을 보여 줌."""
        for text in ("민준네 형편 어려움", "바다가 천식이 있어 뛰면 안 됨", "마루는 부모님이 이혼하심", "지우 자해 흔적 있음", "마루 약 먹음", "바다랑 노을 싸움"):
            out = Masker([], privacynames.Known(frozenset(NAMES), frozenset())).rules(text)
            self.assertFalse([g for g in GIVEN if g in out], f"{text} → {out}")
            self.assertTrue(studentdoc.mentions_student("메모.hwpx", text, NAMES)[1], text)
        for text, why in (("노을이 요즘 말이 없고 우울해 보임", "노을 … 우울"), ("하늘\n알레르기: 땅콩", "하늘 … 알레르기"), ("어제 울음, 노을 달램", "울음 … 노을")):
            self.assertEqual(studentdoc.mentions_student("메모.hwpx", text, NAMES), (why, False), text)

    def test_work_papers_stay_ticked(self):
        """민감한 낱말이 든 보통 업무 글이 얼마나 꺼지는지: 이름이 낱말과 안 겹치는 반은 0, 겹치는 반도 여섯에 하나를 넘지 않게."""
        for limit, names in ((0, ("김민준", "윤서연", "김가온", "박도윤", "최하은", "정예준", "이서윤")),
                             (5, ("이하늘", "박노을", "오바다", "최마루", "한보람", "김사랑", "조보라", "정한결", "서태양")),
                             (5, ("박지원", "이수정", "김미래", "김기준", "최나눔", "오수영"))):
            off = [t[:20] for t in self.PAPERS if studentdoc.mentions_student("업무 안내.hwpx", t, names)]
            self.assertLessEqual(len(off), limit, off)

    def test_two_letter_name(self):
        self.assertEqual(studentdoc.mentions_student("메모.hwpx", "이슬 결석", ("이슬",)), ("이슬", True))
        self.assertIsNone(studentdoc.mentions_student("메모.hwpx", "이슬 맺힌 아침", ("이슬",)))


if __name__ == "__main__":
    unittest.main()
