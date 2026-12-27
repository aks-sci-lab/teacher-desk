"""12-28 3차 확인에서 남은 작은 고장: 달 없이 적은 날짜, 표로 온 일정, 한 줄에 같은 날 두 일, 만든 문서 찾기, 전할 말의 말씨."""

import tempfile
import unittest
from datetime import date
from pathlib import Path

from desk import extract, folderdoc, memodates, saytone, todowhen
from desk.db import DB
from desk.queries import events_between
from desk.tg.itemsend import ItemSendMixin

REF = date(2026, 12, 15)   # 화요일
TABLE = "12월 행사 안내\n날짜\n시각\n내용\n12/18(금)\n14:00\n교내 과학 발표회\n12/18(금)\n16:00\n동아리 전시 준비\n12/22(화)\n교직원 연수"


def days(text):
    return [(a.isoformat(), b and b.isoformat()) for _s, _e, a, b in extract.find_dates(text, REF)]


class DayOnlyTest(unittest.TestCase):
    def test_todo_box(self):
        for t, rest in (("성적 입력 18일(금)까지", "성적 입력"), ("성적 입력 12/18(금)까지", "성적 입력"), ("18일(금요일) 3시까지 보고", "3시까지 보고")):
            self.assertEqual(todowhen.split_due(t, REF), (rest, "2026-12-18"), t)

    def test_memo(self):
        for t in ("자료를 18일까지 주세요", "18일(금)까지 제출", "18일 17:00까지 회신", "18일(금) 14:00 협의회"):
            self.assertEqual(days(t), [("2026-12-18", None)], t)
        self.assertEqual(days("5일까지 제출"), [("2027-01-05", None)])
        self.assertEqual(days("1월 7일(목), 8일(금) 연수"), [("2027-01-07", None), ("2027-01-08", None)])
        self.assertEqual(days("12월 15일부터 18일까지 신청"), [("2026-12-15", "2026-12-18")])

    def test_not_a_day(self):
        for t in ("연가는 3일까지 가능합니다", "최대 5일까지", "2박 3일까지", "14일까지 내 주신 분들 고맙습니다", "지난달 25일까지 낸 것", "18일간 진행"):
            self.assertEqual(days(t), [], t)

    def test_kind(self):
        self.assertEqual([(e["date"], e["kind"]) for e in extract.extract_events("자료를 18일까지 주세요", REF)], [("2026-12-18", "deadline")])


class TableTest(unittest.TestCase):
    def test_events(self):
        got = [(e["date"][5:], e["time"], e["text"]) for e in extract.extract_events(TABLE, REF)]
        self.assertEqual(got, [("12-18", "14:00", "교내 과학 발표회"), ("12-18", "16:00", "동아리 전시 준비"), ("12-22", None, "교직원 연수")])

    def test_not_a_table(self):
        got = extract.extract_events("행사 안내\n2026. 12. 18.\n한결고등학교장", REF)
        self.assertEqual([e["text"] for e in got], ["2026. 12. 18."])


class Bot(ItemSendMixin):
    def __init__(self, db):
        self.db, self.said = db, []

    def mask(self, t):
        return t

    def reply(self, _cid, text, *_a, **_k):
        self.said.append(text)


class DbTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = DB(Path(self.tmp.name) / "t.db")

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def memo(self, body, title="12월 행사 안내"):
        iid = self.db.execute("INSERT INTO items(source, title, body, received_at, created_at, content_hash, registered) VALUES('cool', ?, ?, '2026-12-15 09:00', '2026-12-15 09:00', ?, 0)",
                              (title, body, body[:40]))
        for e in extract.analyze(body, REF, title)["events"]:
            self.db.execute("INSERT INTO events(item_id, date, end_date, time, kind, category, text) VALUES(?,?,?,?,?,?,?)",
                            (iid, e["date"], e["end_date"], e["time"], e["kind"], e["category"], e["text"]))
        return iid

    def shown(self):
        return [(e["date"][5:], e["time"], e["item_title"] or e["text"]) for e in events_between(self.db, REF, date(2026, 12, 31))]

    def test_telegram_register_uses_names(self):
        iid = self.memo(TABLE)
        self.assertEqual(self.shown(), [])
        Bot(self.db).register_item(1, iid)
        self.assertEqual(self.shown(), [("12-18", "14:00", "교내 과학 발표회"), ("12-18", "16:00", "동아리 전시 준비"), ("12-22", None, "교직원 연수")])

    def test_two_jobs_on_one_line(self):
        iid = self.memo("12/18 14:00 교과 협의회, 12/18 16:00 교직원 연수")
        item = self.db.one("SELECT * FROM items WHERE id = ?", (iid,))
        a, b = memodates.memo_dates(self.db, item)
        self.assertEqual([(a["time"], a["text"]), (b["time"], b["text"])], [("14:00", "교과 협의회"), ("16:00", "교직원 연수")])
        self.db.execute("UPDATE events SET picked = 1, text = ? WHERE id = ?", (a["text"], a["candidate"]["id"]))
        a, b = memodates.memo_dates(self.db, item)
        self.assertEqual((a["added"], b["added"], bool(b["candidate"])), (True, False, True))
        self.assertEqual(self.shown(), [("12-18", "14:00", "교과 협의회")])   # 쪽지 제목이 아니라 고른 이름


class SmallTest(unittest.TestCase):
    def test_find_outputs(self):
        with tempfile.TemporaryDirectory() as d:
            for n in ("가정통신문_20261215_100312.hwpx", "달성률 100% 보고_20261215_090000.hwpx", "과학 행사 보고서_20261214_110000.hwpx"):
                (Path(d) / n).write_bytes(b"x")
            find = lambda q: sorted(o["name"].split("_")[0] for o in folderdoc.find_outputs(d, q))  # noqa: E731
            self.assertEqual(find("100%"), ["달성률 100% 보고"])
            self.assertEqual(find("보고서 과학"), ["과학 행사 보고서"])
            self.assertEqual(len(find("20261215")), 2)
            self.assertEqual(find("%"), [])

    def test_polite(self):
        for a, b in (("참석한다고", "참석합니다."), ("조금 늦는다고", "조금 늦습니다."), ("못 가겠다고", "못 가겠습니다."), ("몸이 아프다고", "몸이 아픕니다."),
                     ("자료 보내 달라고", "자료 보내 주세요."), ("내일까지 제출하라고", "내일까지 제출해 주세요."), ("과학실이라고", "과학실입니다."),
                     ("3시 회의라고", "3시 회의입니다."), ("확인했습니다고", "확인했습니다.")):
            self.assertEqual(saytone.polite(a), b, a)
        self.assertIsNone(saytone.polite("확인했습니다."))


if __name__ == "__main__":
    unittest.main()
