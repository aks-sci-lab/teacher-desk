"""학생 정보가 든 파일 알아보기(desk/studentdoc.py)와 '1.0' 번호 명단 가리기 — 2026-12-24 학교 PC 점검. 이름은 모두 지어낸 것."""

import unittest

from desk import privacy, studentdoc

N = "김가온 이하늘 박서준 최유나 정도윤 강지우 조민서 윤채원 장시우 임하은 한지호 오서연 서준호 신예린 권도현".split()


def numbered(fmt, n=len(N)):
    return "\n".join(fmt.format(i=i, n=x) for i, x in enumerate(N[:n], 1))


class HasStudentsTests(unittest.TestCase):
    def yes(self, path, text, names=()):
        self.assertTrue(studentdoc.has_students(path, text, names), path)

    def no(self, path, text, names=()):
        self.assertFalse(studentdoc.has_students(path, text, names), path)

    def test_rosters(self):
        self.yes("평가/수행평가 1차.xlsx", "담당교사 홍길동\n번호\t이름\t점수\n" + numbered("{i}.0\t{n}\t8{i}.0"))
        self.yes("가/자료.hwp", numbered("{i}\n남\n{n}", 7))                       # 한글 표는 칸마다 한 줄
        self.yes("가/이동 A.xlsx", "1반\t2반\t3반\n" + "\n".join("\t".join(N[i:i + 3]) for i in range(0, 15, 3)))
        self.yes("가/명렬 아닌 이름.hwp", numbered("103{i:02}{n}", 4))
        self.yes("2027 반편성/3반.xlsx", numbered("{i}\t{n}", 3))
        self.yes("가/이동수업 명단.pdf", "읽은 글이 거의 없음")

    def test_counsel_and_known(self):
        self.yes("가/5월 정리.hwp", "상담 일시: 2026. 5. 1.\n상담 내용: 친구 문제")
        self.yes("가/표창.hwp", "김가온 학생은 성실하고 이하늘 학생이 도왔으며 박서준 학생도 함께함")
        self.yes("가/결과.hwp", "뒤쪽에만 " + "글 " * 5000 + "김가온, 이하늘, 박서준", N)

    def test_counsel_plan(self):
        """'상담'이 든 학교 계획·안내는 켜 두고, 상담 기록·명단·학생이 나오는 글은 그대로 끔 (12-24 3차 점검 B2)"""
        plan = "2026학년도 학부모 상담 주간 운영 계획\n1. 상담 일시: 12. 14. ~ 12. 18.\n2. 상담 대상: 전체 학부모\n3. 방법: 대면·전화"
        self.no("상담 주간/학부모 상담 주간 운영 계획.hwp", plan, N)
        self.no("가/학부모 상담 주간 안내.hwp", "전체 학생과 학부모께 안내드립니다.\n교우 관계와 진로를 상담합니다.\n상담 희망 학생은 담임 교사에게 알려 주세요.\n담당 교사 정나래", N)
        self.yes("가/학부모 상담 주간 운영 계획.hwp", plan)                    # 아는 이름이 없으면 확인할 수 없어 끔
        self.yes("가/학부모 상담 주간 운영 계획.hwp", "", N)                   # 못 읽은 파일
        self.yes("가/학부모 상담 주간 운영 계획.hwp", plan + "\n예: 김가온", N)
        self.yes("가/상담 결과 보고.hwp", "상담 학생: 남궁솔\n상담 내용: 친구 문제", N)
        self.yes("가/상담 결과 보고.hwp", "성명 남궁솔\n교우 관계로 힘들어함", N)
        self.yes("가/상담 신청 명단 안내.hwp", "학부모 상담", N)
        self.yes("성적 자료/학부모 상담 안내.hwp", "학부모 상담", N)
        self.yes("가/5월 상담 기록.hwp", "친구 문제", N)

    def test_counsel_unknown_student(self):
        """앱이 모르는 학생이라도 한 명만 보이면 끔, 결과 보고는 늘 끔 (4차 점검 1)"""
        base = "2학기 상담 운영\n기간: 12. 14. ~ 12. 18.\n"
        for name in ("2학기 상담 운영 결과 보고", "2학기 상담 운영 결과 보고서", "학부모 상담 주간 보고서", "상담 주간 운영"):
            self.yes(f"가/{name}.hwpx", base + "참여 학부모 120명", N)
        for line in ("남궁솔 학생과 진로를 이야기함", "문지후학생 면담", "김○○ 학생 사례", "○○○ 학생", "문지후 어머니와 통화", "문지후는 친구 문제로 힘들어함", "문지후: 교우 갈등"):
            self.yes("가/2학기 상담 운영 계획.hwpx", base + line, N)

    def test_school_pc_1224(self):
        """실제 업무 폴더에서 켜진 채 나온 모양 셋: 나이스 일람표, 청소 구역, 한 학생이 채운 조사지"""
        self.yes("2026학년도/평가/download-1.xlsx", "수행평가 강의실별 일람표\n교과목 : 과학:생태와 환경 교과담당교사 (홍길동) 인\n반/번호\t성명\t만점\n"
                 + numbered("{i}/4\t2024000{i:03}.0\t{n}\t100.0", 4))
        self.yes("가/청소구역 배치도.hwp", "청소구역 배치도\n" + numbered("{i}층 계단 (3-{i}{n},이하늘)", 6))
        self.yes("가/관심대학(학생작성용).hwp", "지원희망대학 조사\n4학기 내신\n학번\n30727\n평균\n등급\n이름\n김가온\n순")

    def test_blank_forms_and_duty(self):
        self.no("가/관심대학 양식.hwp", "지원희망대학 조사\n학번\n\n이름\n\n순 지원 수준")
        self.no("가/작성 예시.hwp", "학번 10101 이름 홍길동")
        self.no("가/청소구역 계획.hwp", "청소구역\n" + "\n".join(f"{i}층 계단 (3-{i})" for i in range(1, 9)))
        self.no("가/공문 접수.xlsx", "문서번호\t제목\n" + "\n".join(f"202600{i:04}\t공문 제목" for i in range(1, 9)))

    def test_not_students(self):
        self.no("가/반편성 계획.hwp", "2027학년도 반편성 계획\n1. 목적\n2. 방침\n3. 일정\n4. 이수한 학생 배정\n담당 이하늘")
        self.no("가/위원 명단.hwp", "연번 직위 성명\n" + numbered("{i} 교사 {n}"))
        self.no("가/과목별 시수.xlsx", "번호\t성명\t시수\n" + numbered("{i}\t{n}\t16"))
        self.no("가/담임 배정.xlsx", numbered("{i}반\t{n}", 10))
        self.no("가/물품 명단.xlsx", "번호 품명 수량\n1 안전모 3\n2 유리관 7\n3 고무관 3\n4 소화기 2\n5 구급함 2")


class MaskTests(unittest.TestCase):
    def test_float_numbered_roster(self):
        text = "수행평가 1차\n번호\t이름\t점수\n" + numbered("{i}.0\t{n}\t8{i}.0")
        out, masker = privacy.protect(text, None, students=[])
        for n in N:
            self.assertNotIn(n, out)
        self.assertEqual(masker.restore(out), text)

    def test_flattened_line(self):
        out, _ = privacy.protect("## 명단\n번호 이름 " + " ".join(f"{i}.0 {n}" for i, n in enumerate(N, 1)), None, students=[])
        self.assertNotIn("김가온", out)

    def test_plain_plan_untouched(self):
        text = "1. 목적\n2. 방침\n3. 일정\n4. 예산\n5. 기대 효과\n6. 안전모 지급"
        self.assertEqual(privacy.protect(text, None, students=[])[0], text)


if __name__ == "__main__":
    unittest.main()
