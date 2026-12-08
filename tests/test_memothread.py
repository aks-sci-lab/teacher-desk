"""💬 쪽지 대화 보기 (선생님 2026-12-08 "쪽지를 클릭하면 그 교사와의 대화가 채팅처럼",
"1대1 대화로만 … 여러명에게 보낸 메세지에서 답장이 오면 그 사람과의 대화에 단체 메세지를 끼워 넣고").

그 선생님과 주고받은 쪽지만 시간 순으로, 답장 속 겹겹 인용은 빼고, 단체 쪽지는 답장이 왔을 때만, 오래된 것은 더 불러오기.
이름은 가짜(김가온·이하늘).
"""

import unittest

from desk import memothread
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env


def add(db, source, title, body, when):
    return db.execute("INSERT INTO items(source, title, body, received_at, created_at, status) VALUES(?, ?, ?, ?, 'x', 'read')",
                      (source, title, body, when))


def seed(db):
    ids = {}
    ids["first"] = add(db, "cool", "편제표 의견", "행성우주과학 학기 의견 주세요.\n(보낸 사람: 김가온(김가온))", "2026-12-07 09:00")
    ids["mine"] = add(db, "cool_sent", "RE: 편제표 의견", "2학년 2학기가 좋겠어요.\n\n김가온님이 보낸글 >> 2026-12-07 오전 9:00\n행성우주과학 학기 의견 주세요.\n"
                      "(첨부 파일: 시수표.hwp)\n(받는 사람: 김가온(김가온))", "2026-12-07 10:40")
    ids["reply"] = add(db, "cool", "RE: RE: 편제표 의견", "확정할게요.\n\n가짜님이 보낸글 >> 2026-12-07 오전 10:40\n2학년 2학기가 좋겠어요.\n"
                       "(보낸 사람: 김가온(김가온))", "2026-12-07 15:00")
    ids["other"] = add(db, "cool", "회의", "내일 회의요.\n(보낸 사람: 이하늘(이하늘))", "2026-12-07 08:00")
    ids["group"] = add(db, "cool_sent", "설명회 안내", "설명회는 12월 10일입니다.\n(받는 사람: 김가온(김가온), 이하늘(이하늘) 외 12명)", "2026-12-06 14:00")
    ids["group2"] = add(db, "cool_sent", "연수 안내", "연수는 금요일입니다.\n(받는 사람: 김가온(김가온), 이하늘(이하늘))", "2026-12-06 13:00")
    ids["answer"] = add(db, "cool", "RE: 설명회 안내", "참석할게요.\n(보낸 사람: 이하늘(이하늘))", "2026-12-06 15:00")
    return ids


class ThreadTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.ids = seed(self.db)

    def tearDown(self):
        self.env.close()

    def thread(self, key, **kw):
        it = self.db.one("SELECT * FROM items WHERE id = ?", (self.ids[key],))
        return memothread.thread(self.db, it, **kw)

    def test_one_to_one_in_order_without_quotes(self):
        r = self.thread("reply")
        self.assertEqual(r["name"], "김가온")
        self.assertEqual([m["id"] for m in r["messages"]], [self.ids["first"], self.ids["mine"], self.ids["reply"]])
        mine = r["messages"][1]
        self.assertTrue(mine["mine"])
        self.assertEqual(mine["text"], "2학년 2학기가 좋겠어요.")   # 인용·받는 사람·첨부 줄 빠짐
        self.assertTrue(mine["quoted"])
        self.assertEqual(mine["attach_names"], ["시수표.hwp"])
        self.assertFalse(r["messages"][0]["quoted"])

    def test_group_memo_only_when_answered(self):
        kim = [m["id"] for m in self.thread("first")["messages"]]
        self.assertNotIn(self.ids["group"], kim)    # 김가온은 답장 안 함
        self.assertNotIn(self.ids["group2"], kim)
        lee = self.thread("answer")["messages"]
        got = {m["id"]: m for m in lee}
        self.assertIn(self.ids["group"], got)       # 이하늘이 'RE: 설명회 안내' 로 답장 → 끼워 넣음
        self.assertEqual(got[self.ids["group"]]["group"], 14)
        self.assertNotIn(self.ids["group2"], got)   # 답장 없는 단체 쪽지는 빠짐

    def test_group_memo_opened_alone(self):
        r = self.thread("group")
        self.assertEqual(r["name"], "")
        self.assertEqual([m["id"] for m in r["messages"]], [self.ids["group"]])

    def test_limit_and_more(self):
        r = self.thread("reply", limit=2)
        self.assertTrue(r["more"])
        self.assertEqual([m["id"] for m in r["messages"]], [self.ids["mine"], self.ids["reply"]])
        r2 = self.thread("reply", limit=2, before=self.ids["mine"])
        self.assertFalse(r2["more"])
        self.assertEqual([m["id"] for m in r2["messages"]], [self.ids["first"]])


class ViewChoiceTests(unittest.TestCase):
    """선생님 12-08 "쪽지로 보이게 또는 채팅으로 보이게 선택 가능하도록": 기본 채팅, 고른 것은 기억, 설정 칸 없이 탭 줄 단추."""
    def test_toggle_in_tab_bar_default_chat(self):
        from pathlib import Path
        js = Path("web/js/views/msgchat.js").read_text(encoding="utf-8")
        self.assertIn("=== 'memo' ? 'memo' : 'chat'", js)
        self.assertIn("localStorage.setItem(VIEW_KEY", js)
        msg = Path("web/js/views/messenger.js").read_text(encoding="utf-8")
        self.assertIn("extra: viewToggle(redrawDetail)", msg)


class ThreadApiTests(ApiBase):
    def test_api(self):
        ids = seed(self.env.db)
        st, r = self.req("POST", "/api/messenger/thread", {"item_id": ids["reply"]})
        self.assertEqual(st, 200)
        self.assertEqual(len(r["messages"]), 3)
        st, r = self.req("POST", "/api/messenger/thread", {"item_id": ids["reply"], "before": ids["mine"]})
        self.assertEqual([m["id"] for m in r["messages"]], [ids["first"]])
        self.assertEqual(self.req("POST", "/api/messenger/thread", {"item_id": "x"})[0], 400)
        self.assertEqual(self.req("POST", "/api/messenger/thread", {"item_id": 99999})[0], 404)
        iid = self.env.db.execute("INSERT INTO items(source, title, body, received_at, created_at) VALUES('manual', 't', 'b', 'x', 'x')")
        self.assertEqual(self.req("POST", "/api/messenger/thread", {"item_id": iid})[0], 400)


if __name__ == "__main__":
    unittest.main()
