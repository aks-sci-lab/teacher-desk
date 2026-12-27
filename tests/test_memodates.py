"""📅 쪽지 글 속 날짜 → 일정 (선생님 2026-12-08 "쪽지에서 날짜를 추출하고 일정에 바로 넣을 수 있게").

규칙으로 날짜·시각·마감을 찾고 제목을 다듬는지, 이미 넣은 일정은 added 로 알려 두 번 안 들어가게 하는지, 날짜 없는 쪽지는 빈 목록인지.
이름은 가짜(김가온).
"""

import unittest

from desk import memodates
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

BODY = ("선생님, 12/15(화) 15:30 과학과 협의회 있습니다.\n2학기 성적 입력은 12월 18일까지 마감입니다.\n"
        "다음 주 수요일 오후 3시에 교과 협의 한 번 더 해요.\n일시: 2026. 12. 22.(화) 14:00~16:00\n(보낸 사람: 김가온)")


def item(i=1, title="과학과 협의회·성적 마감 안내", body=BODY):
    return {"id": i, "title": title, "body": body, "received_at": "2026-12-08 08:00"}


class DatesTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db

    def tearDown(self):
        self.env.close()

    def test_finds_dates_times_and_titles(self):
        got = {d["match"]: d for d in memodates.memo_dates(self.db, item())}
        self.assertEqual(set(got), {"12/15(화)", "12월 18일", "다음 주 수요일", "2026. 12. 22.(화)"})
        a = got["12/15(화)"]
        self.assertEqual((a["date"], a["time"], a["kind"], a["text"]), ("2026-12-15", "15:30", "event", "과학과 협의회"))
        b = got["12월 18일"]
        self.assertEqual((b["date"], b["kind"]), ("2026-12-18", "deadline"))
        self.assertNotIn("까지", b["text"])
        self.assertEqual((got["다음 주 수요일"]["date"], got["다음 주 수요일"]["time"]), ("2026-12-16", "15:00"))
        self.assertEqual(got["2026. 12. 22.(화)"]["text"], "과학과 협의회·성적 마감 안내")   # 이름표만 남으면 쪽지 제목
        self.assertFalse(any(d["added"] for d in got.values()))

    def test_no_dates(self):
        self.assertEqual(memodates.memo_dates(self.db, item(body="선생님 자료 보내 드립니다.\n(보낸 사람: 김가온)")), [])

    def test_already_added(self):
        self.db.execute("INSERT INTO items(id, source, title, body, received_at, created_at, registered) VALUES(1, 'cool', 't', 'b', 'x', 'x', 1)")
        self.db.execute("INSERT INTO events(date, kind, category, text, item_id) VALUES('2026-12-15', 'event', '회의', '아무 이름', 1)")
        self.db.execute("INSERT INTO events(date, kind, category, text) VALUES('2026-12-18', 'deadline', '제출·마감', '2학기 성적 입력 마감')")
        got = {d["match"]: d for d in memodates.memo_dates(self.db, item())}
        self.assertTrue(got["12/15(화)"]["added"])                # 같은 쪽지에서 그 날짜로 넣음
        self.assertTrue(got["12월 18일"]["added"])                # 같은 날 같은 내용
        self.assertFalse(got["다음 주 수요일"]["added"])

    def test_candidate_is_not_added(self):
        # 12-09 업무 지도: 받을 때 찾아 둔 일정 후보(자료 미등록)는 달력에 안 보이므로 ✓ '이미 넣은 일정'이 아님
        self.db.execute("INSERT INTO items(id, source, title, body, received_at, created_at) VALUES(1, 'cool', 't', 'b', 'x', 'x')")
        self.db.execute("INSERT INTO events(date, kind, category, text, item_id) VALUES('2026-12-15', 'event', '회의', '과학과 협의회', 1)")
        got = {d["match"]: d for d in memodates.memo_dates(self.db, item())}
        self.assertFalse(got["12/15(화)"]["added"])
        self.assertIsNone(got["12/15(화)"]["event_id"])
        # 보관한 쪽지의 일정도 달력에 안 보이므로 넣은 것으로 치지 않음
        self.db.execute("UPDATE items SET registered = 1, status = 'archived' WHERE id = 1")
        got = {d["match"]: d for d in memodates.memo_dates(self.db, item())}
        self.assertFalse(got["12/15(화)"]["added"])

    def test_clean_title(self):
        from datetime import date
        ref = date(2026, 12, 8)
        self.assertEqual(memodates.clean_title("쌤, 내일 오후 2시 학년 회의 예정입니다.", ref), "학년 회의")
        self.assertEqual(memodates.clean_title("일시: 12월 3일", ref), "")
        self.assertEqual(memodates.clean_title("1월 11일(월) 15:30 교과협의회를 합니다.", ref), "교과협의회")   # 남은 '를' 떼기
        self.assertEqual(memodates.clean_title("12/15(화) 시간표 변경 협의회 있습니다.", ref), "시간표 변경 협의회")
        # 옮긴 안내는 날짜를 빼면 이름이 안 되므로 쪽지 제목으로
        self.assertEqual(memodates.clean_title("오늘(12/10) 예정이던 교과협의회를 12월 11일(금) 16:30 과학실로 옮깁니다", ref), "")

    def test_gives_candidate_to_pick(self):
        # 날짜 창은 새 일정을 만들지 않고 찾아 둔 후보를 '넣음'으로 바꿈 → 되돌리면 다시 후보
        self.db.execute("INSERT INTO items(id, source, title, body, received_at, created_at) VALUES(1, 'cool', 't', 'b', 'x', 'x')")
        eid = self.db.execute("INSERT INTO events(date, kind, category, text, item_id) VALUES('2026-12-15', 'event', '회의', '과학과 협의회', 1)")
        got = {d["match"]: d for d in memodates.memo_dates(self.db, item())}
        self.assertEqual(got["12/15(화)"]["candidate"]["id"], eid)
        self.assertIsNone(got["12월 18일"]["candidate"])
        self.db.execute("UPDATE events SET picked = 1 WHERE id = ?", (eid,))
        got = {d["match"]: d for d in memodates.memo_dates(self.db, item())}
        self.assertTrue(got["12/15(화)"]["added"])
        self.assertIsNone(got["12/15(화)"]["candidate"])

    TWO = "12월 28일(월) 10:00 학년 협의회\n12/28 16:00까지 계획서 제출\n학년 협의회는 12월 28일입니다."

    def two(self, body=TWO):
        return memodates.memo_dates(self.db, item(body=body))

    def test_two_jobs_on_one_day(self):
        """같은 날 일이 둘이면 날짜마다 그 줄의 일, 넣은 것만 ✓. 같은 일을 다시 적은 날짜는 함께 ✓ (12-28)."""
        a, b, again = self.two()
        self.assertEqual((a["time"], a["kind"], a["text"]), ("10:00", "event", "학년 협의회"))
        self.assertEqual((b["time"], b["kind"], b["text"]), ("16:00", "deadline", "계획서 제출"))
        self.assertEqual((again["text"], again["same"]), ("학년 협의회", a["same"]))
        self.assertNotEqual(a["same"], b["same"])
        self.db.execute("INSERT INTO items(id, source, title, body, received_at, created_at) VALUES(1, 'cool', 't', 'b', 'x', 'x')")
        for time, kind, text in (("10:00", "event", "12월 28일(월) 10:00 학년 협의회"), ("16:00", "deadline", "12/28 16:00까지 계획서 제출")):
            self.db.execute("INSERT INTO events(date, time, kind, category, text, item_id) VALUES('2026-12-28', ?, ?, '참고', ?, 1)", (time, kind, text))
        a, b, _ = self.two()
        self.assertEqual((a["candidate"]["time"], b["candidate"]["time"]), ("10:00", "16:00"))     # 후보도 제 것끼리
        self.db.execute("UPDATE events SET picked = 1 WHERE time = '10:00'")
        self.assertEqual([d["added"] for d in self.two()], [True, False, True])
        self.db.execute("UPDATE events SET text = '제목을 고쳐 넣음' WHERE time = '10:00'")           # 시각·종류로 알아봄
        self.assertEqual([d["added"] for d in self.two()], [True, False, True])

    def test_two_jobs_without_times(self):
        """시각도 종류도 같아 받을 때는 하나만 후보로 남는 둘, 날짜 글자가 똑같은 둘도 따로."""
        a, b = self.two("12/28까지 계획서 제출\n12/28까지 명단 제출")
        self.assertEqual([(d["kind"], d["text"]) for d in (a, b)], [("deadline", "계획서 제출"), ("deadline", "명단 제출")])
        self.db.execute("INSERT INTO events(date, kind, category, text) VALUES('2026-12-28', 'deadline', '제출·마감', '명단 제출')")
        self.assertEqual([d["added"] for d in self.two("12/28까지 계획서 제출\n12/28까지 명단 제출")], [False, True])

    def test_two_jobs_added_with_edited_title(self):
        """제목을 고쳐 넣은 일정은 낱말이 가장 많이 겹치는 일의 것. 누구 것인지 모르면 표시하지 않음."""
        body = "12/28까지 봉사활동 계획서 제출\n12/28까지 동아리 명단 제출"
        self.db.execute("INSERT INTO items(id, source, title, body, received_at, created_at) VALUES(1, 'cool', 't', 'b', 'x', 'x')")
        eid = self.db.execute("INSERT INTO events(date, kind, category, text, item_id, picked) VALUES('2026-12-28', 'deadline', '제출·마감', '동아리 명단 내기(학년부)', 1, 1)")
        self.assertEqual([d["event_id"] for d in self.two(body)], [None, eid])
        self.db.execute("UPDATE events SET text = '제출할 것' WHERE id = ?", (eid,))
        self.assertEqual([d["added"] for d in self.two(body)], [False, False])


class DatesApiTests(ApiBase):
    def test_dates_api_and_add(self):
        iid = self.env.db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool', '협의회', ?, '2026-12-08 08:00', 'x')", (BODY,))
        st, r = self.req("POST", "/api/messenger/dates", {"item_id": iid})
        self.assertEqual(st, 200)
        first = r["dates"][0]
        st, ev = self.req("POST", "/api/events", {"item_id": iid, "date": first["date"], "time": first["time"],
                                                  "kind": first["kind"], "category": "회의", "text": first["text"]})
        self.assertEqual(st, 200)
        st, r = self.req("POST", "/api/messenger/dates", {"item_id": iid})
        self.assertTrue(r["dates"][0]["added"])
        self.assertEqual(r["dates"][0]["event_id"], ev["id"])

    def test_add_over_candidate(self):
        # 후보만 있던 날짜를 [일정에 넣기] → 달력에 한 번만 보이고, 그 뒤엔 ✓
        db = self.env.db
        iid = db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool', '협의회', ?, '2026-12-08 08:00', 'x')", (BODY,))
        db.execute("INSERT INTO events(date, kind, category, text, item_id) VALUES('2026-12-15', 'event', '회의', '12/15(화) 15:30 과학과 협의회 있습니다.', ?)", (iid,))
        db.execute("INSERT INTO events(date, kind, category, text, item_id) VALUES('2026-12-18', 'deadline', '제출·마감', '성적 입력 마감', ?)", (iid,))
        st, r = self.req("POST", "/api/messenger/dates", {"item_id": iid})
        d = next(x for x in r["dates"] if x["date"] == "2026-12-15")
        self.assertFalse(d["added"])
        st, ev = self.req("POST", "/api/events", {"item_id": iid, "date": d["date"], "time": d["time"],
                                                  "kind": d["kind"], "category": "회의", "text": d["text"]})
        self.assertEqual(st, 200)
        st, shown = self.req("GET", "/api/events?from=2026-12-15&to=2026-12-15")
        self.assertEqual([e["id"] for e in shown if e["item_id"] == iid], [ev["id"]])   # 후보와 두 번 보이지 않음
        self.assertEqual(len(db.query("SELECT id FROM events WHERE item_id = ? AND date = '2026-12-18'", (iid,))), 1)   # 다른 날 후보는 그대로
        st, r = self.req("POST", "/api/messenger/dates", {"item_id": iid})
        d = next(x for x in r["dates"] if x["date"] == "2026-12-15")
        self.assertTrue(d["added"])
        self.assertEqual(d["event_id"], ev["id"])

    def test_missing_item(self):
        self.assertEqual(self.req("POST", "/api/messenger/dates", {"item_id": 99999})[0], 404)

    def test_official_doc(self):
        # 공문 창도 글 속 날짜를 누름: AI 요약에 다른 모양으로 적힌 같은 날짜도, 일정 내용·후보는 원문 것
        db = self.env.db
        iid = db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at, ai_summary, summary) "
            "VALUES('edufine', '연수 신청 안내', '1. 신청 기한: 2026. 12. 18.(금)까지 신청서 제출', '2026-12-08 08:00', 'x', "
            "'마감: 12월 18일(금)까지 제출', '[]')")
        cid = db.execute("INSERT INTO events(date, kind, category, text, item_id) "
                         "VALUES('2026-12-18', 'deadline', '제출·마감', '신청서 제출', ?)", (iid,))
        st, r = self.req("POST", "/api/messenger/dates", {"item_id": iid})
        self.assertEqual(st, 200)
        self.assertEqual({d["date"] for d in r["dates"]}, {"2026-12-18"})
        self.assertEqual(len(r["dates"]), 2)
        self.assertTrue(any(d["match"].startswith("12월 18일") for d in r["dates"]))
        self.assertEqual({d["candidate"]["id"] for d in r["dates"]}, {cid})
        self.assertEqual(len({d["text"] for d in r["dates"]}), 1)


if __name__ == "__main__":
    unittest.main()
