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
