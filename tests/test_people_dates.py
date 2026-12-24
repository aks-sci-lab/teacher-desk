"""사람·날짜를 잘못 알아듣던 것 (12-24 점검 A1·A3·M7·TG7·TG8). 이름은 모두 가짜."""
import unittest
from datetime import date

from desk import chatact, coolsend, coolto, extract, memothread, passtext
from desk.collect import add_text_item
from tests.test_collect import Env

TODAY = date(2026, 12, 9)
STUDENTS = [{"number": 1, "name": "김가온"}, {"number": 3, "name": "정다온"}, {"number": 12, "name": "이하늘"}]


class RangeTests(unittest.TestCase):
    def test_end_of_period(self):
        for text, start, end in (
                ("12월 15일부터 17일까지 기말고사", "2026-12-15", "2026-12-17"),
                ("12/14~12/16", "2026-12-14", "2026-12-16"),
                ("12/15(화)부터 12/17(목)까지", "2026-12-15", "2026-12-17"),
                ("12월 28일부터 1월 3일까지", "2026-12-28", "2027-01-03"),
                ("내일부터 금요일까지", "2026-12-10", "2026-12-11"),
                ("12월 15일 9시부터 17일 12시까지", "2026-12-15", "2026-12-17"),
                ("12월 14일~16일", "2026-12-14", "2026-12-16")):
            got = extract.find_dates(text, TODAY)
            self.assertEqual([(str(a[2]), str(a[3])) for a in got], [(start, end)], text)

    def test_not_a_period(self):
        for text in ("12월 15일 9시부터 12시까지", "12/14, 12/16 두 번", "12/14 회의 자료를 12/16까지", "12월 15일부터 3일간 점검, 접수는 교무실까지"):
            self.assertTrue(all(a[3] is None for a in extract.find_dates(text, TODAY)), text)

    def test_period_event_card_is_not_deadline(self):
        p = chatact.plan_event("12월 15일부터 17일까지 기말고사 일정 등록해 줘", TODAY)
        self.assertEqual((p["date"], p["end_date"], p["event_kind"], p["text"]), ("2026-12-15", "2026-12-17", "event", "기말고사"))
        p = chatact.plan_event("12월 15일까지 협의록 일정 등록해 줘", TODAY)
        self.assertEqual((p["date"], p["event_kind"]), ("2026-12-15", "deadline"))


class PassTests(unittest.TestCase):
    def read(self, text):
        r = passtext.read(text, STUDENTS, TODAY)
        return r and (r["kind"], r["number"], r["times"], r["day"] and r["day"].isoformat(), bool(r["problem"]))

    def test_name_time_and_day(self):
        for text, want in (
                ("이하늘 조퇴 1시", ("early", 12, ["13:00"], None, False)),
                ("2학년 3반 이하늘 조퇴 14:00", ("early", 12, ["14:00"], None, False)),
                ("이하늘 외출 2시~3시", ("out", 12, ["14:00", "15:00"], None, False)),
                ("내일 3번 조퇴 1시", ("early", 3, ["13:00"], "2026-12-10", False)),
                ("3번 내일 조퇴 13:30", ("early", 3, ["13:30"], "2026-12-10", False)),
                ("3번 1시 조퇴", ("early", 3, ["13:00"], None, False)),
                ("7번 조퇴 1시 반", ("early", 7, ["13:30"], None, False)),
                ("외출 12번 10시", ("out", 12, ["10:00"], None, False)),
                ("조퇴 7 13:30", ("early", 7, ["13:30"], None, False)),
                ("3번 조퇴 1330", ("early", 3, ["13:30"], None, False))):
            self.assertEqual(self.read(text), want, text)

    def test_unclear_is_said(self):
        for text in ("3번 이하늘 조퇴 1시", "어제 3번 조퇴 1시", "12/7 3번 조퇴 1시", "내일부터 금요일까지 3번 조퇴"):
            self.assertTrue(self.read(text)[4], text)
        two = STUDENTS + [{"number": 20, "name": "이하늘"}]
        self.assertIn("2명", passtext.read("이하늘 조퇴 1시", two, TODAY)["problem"])

    def test_not_a_request(self):
        for text in ("조퇴증 양식이 바뀌었나요", "이하늘 조퇴 기록", "박모름 조퇴 1시", "2시에 조퇴한 학생 3명", "이하늘 결석"):
            self.assertIsNone(self.read(text), text)


class ReceiverTests(unittest.TestCase):
    def to(self, text):
        return chatact.plan_cool(text + ' "내일 회의" 쪽지 보내 줘')["to"]

    def test_everyone_is_found(self):
        self.assertEqual(self.to("서마루, 박노을 선생님께"), "서마루, 박노을")
        self.assertEqual(self.to("서마루 선생님과 박노을 선생님께"), "서마루, 박노을")
        self.assertEqual(self.to("서마루와 김가온, 박노을에게"), "서마루, 김가온, 박노을")
        self.assertEqual(self.to("서마루 선생님께, 박노을 선생님께"), "서마루, 박노을")
        for one in ("행정과 박노을 선생님께", "영어과 박노을 선생님께", "박노을 선생님께"):
            self.assertEqual(self.to(one), "박노을", one)
        p = chatact.plan_cool("서마루 선생님께 내일 교장선생님께 보고한다고 쪽지 보내 줘")
        self.assertEqual(p["to"], "서마루")                          # 내용 속 '께' 는 받는 사람이 아님

    def test_find_each(self):
        book = {"서마루": ["국어과"], "박노을": ["과학과", "행정실"]}
        finder = lambda n: [{"label": f"{n} 1", "dept": d, "name": n} for d in book.get(n, [])]   # noqa: E731
        got = coolto.find("서마루, 박노을", finder)
        self.assertEqual([[p["dept"] for p in g] for g in got], [["국어과", "과학과"], ["국어과", "행정실"]])
        self.assertEqual(coolto.show(got[0]), {"name": "2명 한 통", "dept": "서마루(국어과), 박노을(과학과)"})
        self.assertEqual(len(coolto.find("박노을", finder)), 2)
        with self.assertRaises(coolsend.SendError) as e:              # 한 분이라도 못 찾으면 빼지 않고 알림
            coolto.find("서마루, 최없음", finder)
        self.assertIn("최없음", str(e.exception))


class ThreadTests(unittest.TestCase):
    def test_same_name_threads_do_not_mix(self):
        env = Env()
        try:
            add = lambda who, n: add_text_item(env.db, "cool", f"안내 {n} 드립니다 확인해 주세요\n\n(보낸 사람: {who})", title=f"안내{n}",   # noqa: E731
                                               received_at=f"2026-12-0{n} 10:00:00")["id"]
            a, b, c = add("박노을(행정실)", 1), add("박노을(박노을)", 2), add("박노을(행정실)", 3)
            got = lambda i: [m["id"] for m in memothread.thread(env.db, env.db.one("SELECT * FROM items WHERE id = ?", (i,)))["messages"]]   # noqa: E731
            self.assertEqual(got(a), [a, b, c])                       # 이름이 같은 분이 없으면 예전 그대로
            for pos, dept in enumerate(("과학과", "행정실")):
                env.db.execute("INSERT INTO cool_people(pos, label, dept, name) VALUES(?, '박노을 1', ?, '박노을')", (pos, dept))
            self.assertEqual((got(a), got(b)), ([a, c], [b]))
        finally:
            env.close()


if __name__ == "__main__":
    unittest.main()
