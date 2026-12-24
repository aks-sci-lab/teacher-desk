"""이름 가림이 교과 낱말·계산할 숫자를 학생 이름·학번으로 잘못 보던 고장 (2026-12-24, desk/privacynames.py·studentdoc.py).

두 쪽을 함께 지킴: ① 교과 글은 AI 가 그대로 읽음 ② 명단·이름·학번은 예전처럼 가려짐. 이름은 모두 지어낸 것."""

import unittest

from desk import privacy, privacynames, studentdoc

PHYSICS = "전류 전압 전하 저항 전기장 자기장 전위 유도 축전기 전동기 부도체 도체 전자 원자 주기 진폭 파장 장력 중력".split()
KOREAN = "주인공 서술자 배경 갈등 주제 문체 시점 심상 운율 반어 역설 비유 상징 어조 화자".split()
SOCIAL = "민주주의 시장경제 기본권 국회 정당 선거 인권 지방자치 수요 공급 기회비용 우상향 조세 금리 환율 고령화".split()
SCIENCE = "염색체 유전자 단백질 원핵 세포막 지질 효소 연골 공유결합 이온 주기율 전자쌍 원소 성운 지진파 현무암".split()
NAMES = """김가온 이하늘 박서준 최유나 정도윤 강지우 조민서 윤채원 장시우 임하은 한지호 오서연 서준호 신예린 권도현 황보람 안소율
송은우 류다인 전하준 홍이안 고은별 문태윤 양지안 손예나 배현우 백승민 허윤슬 남기훈 심재이 노아린 하도겸 곽민재 성시연 차은성 주하람
우정민 구본혁 민서하 진소이 지유찬 엄태준 채수빈 원지혜 천예준 방민아 공유진 현승우 함초롬 변가을 여름빛 추연서 도경수 석지훈 선우진
전지우 전유정 전기현 정대현 이제훈 김조은 박여진 이문경 최고은 정중현 김효주 유주원 서다솜 김단비 이루다 박바다 이하영 표민규 명세빈""".split()


def masked(text, names=(), ids=(), students=()):
    m = privacy.Masker(students, privacynames.Known(names, ids))
    out = m.rules(text)
    assert m.restore(out) == text
    return out


class SubjectWordsStay(unittest.TestCase):
    def same(self, text):
        self.assertEqual(masked(text), text)

    def test_figure_numbers_are_not_classes(self):
        for label in ("그림", "표", "식", "단원", "예제", "문제", "[그림", "(표", "<그림"):
            self.same(f"{label} 1-3 전기장의 모양")
        self.same("그림 1-3 주기율표, 표 2-1 이차원 충돌, 12쪽 1-2 유전자 구조, 그림1-3 전동기")
        self.same("1-3 전기장\n1-4 전위와 전압\n2-1 전자기 유도")   # 단원 차례

    def test_five_digit_quantities_are_not_student_ids(self):
        self.same("1년은 31536 s 이고 질량 10325 kg, 힘은 12024 N의 크기, 압력 10132 Pa, 10325kg의 물체, 20415 m/s, 31210 J이다")
        self.same("전기량 q = 10325 C, I = 12015 A, 전압 11025 V, 주파수 20120 Hz, 온도 11015 K, 30112 개, 12015 회")

    def test_numbered_word_lists_are_not_rosters(self):
        for words in (PHYSICS, KOREAN, SOCIAL, SCIENCE):
            for fmt in ("{}. {}", "{} {}", "{}.0\t{}", "{}번 {}", "1-2-{} {}"):
                self.same("\n".join(fmt.format(i, w) for i, w in enumerate(words, 1)))
            self.same(" ".join(f"{i}. {w}" for i, w in enumerate(words, 1)))
        self.same("학번: 이름:\n" + "\n".join(f"{i}. {w}" for i, w in enumerate(PHYSICS, 1)))   # 학습지 머리


class NamesStillHidden(unittest.TestCase):
    def hidden(self, text, names):
        out = masked(text)
        self.assertEqual([n for n in names if n in out], [])

    def test_rosters(self):
        for i in range(0, len(NAMES) - 5, 5):
            part = NAMES[i:i + 6]
            for fmt in ("{}.0\t{}\t8.0", "{}. {}", "{}번 {}", "{}\n남\n{}", "10{:03} {}", "{}반 {}"):
                self.hidden("번호\t이름\n" + "\n".join(fmt.format(k, n) for k, n in enumerate(part, 1)), part)
        self.hidden("\n".join("\t".join(NAMES[i:i + 4]) for i in range(0, 20, 4)), NAMES[:20])   # 번호 없는 표

    def test_two_letter_and_unusual_names_in_a_roster(self):
        part = ["김가온", "이하늘", "박서준", "이별", "최솔", "정뮤즈", "남궁솔"]
        self.hidden("번호\t이름\n" + "\n".join(f"{i}.0\t{n}" for i, n in enumerate(part, 1)), part)

    def test_roster_mixed_with_subject_words(self):
        """교과 낱말이 더 많은 덩어리 안의 이름도 가려지고, 낱말은 남음."""
        lines = [f"{i}. {w}" for i, w in enumerate(PHYSICS, 1)] + [f"{i}. {n}" for i, n in enumerate(NAMES[:5], 1)]
        out = masked("\n".join(lines))
        self.assertEqual([n for n in NAMES[:5] if n in out], [])
        self.assertIn("전류", out)

    def test_class_marks(self):
        for n in NAMES:
            self.hidden(f"1-3 {n} 조퇴", [n])
            self.hidden(f"3반 {n} 지각", [n])
            self.hidden(f"좌석표 1-3 {n}", [n])
            self.hidden(f"표 1-3 {n}, 그림 2-1 {n}의 작품", [n])   # 그림·표 번호 뒤라도 이름 모양이면 가림

    def test_class_marks_with_unusual_names(self):
        """드문 글자의 이름도 '1-3'·'3반' 뒤에서 예전처럼 가림(단원 번호로만 쓰인 글일 때만 이름다운 글자를 따짐)."""
        self.hidden("1-3 정뮤즈 조퇴, 1-4 김가온 지각, 2-1 이하늘 결석", ["정뮤즈", "김가온", "이하늘"])
        self.hidden("3반 정뮤즈\n1-1 힘\n1-2 운동\n1-3 가속도 운동", ["정뮤즈"])
        self.hidden("1-1 주제\n1-2 배경\n1-3 갈등\n1-4 문체\n1-5 박서준 발표", ["박서준"])

    def test_ids_next_to_grades_names_and_known_ids(self):
        for text in ("10315 A", "20415 C 등급", "10315\tN", "10315 장 서윤", "10315 명 하늘", "학번=10315 A", "10315 Kim"):
            self.assertIn("[학번1]", masked(text), text)
        self.assertEqual(masked("10315 kg", ids={"10315"}), "[학번1] kg")   # 명단에 있는 학번은 단위가 붙어도 가림

    def test_file_filter_is_unchanged(self):
        """문서 재료에서 학생 파일을 빼는 판단(has_students)은 그대로 넓게 봄."""
        self.assertTrue(studentdoc.roster("\n".join(f"{i}. {n}" for i, n in enumerate(NAMES[:5], 1))))


if __name__ == "__main__":
    unittest.main()
