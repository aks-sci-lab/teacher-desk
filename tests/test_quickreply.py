"""↩ 쪽지 빠른 답 칩 (12-08 갤럭시·아이폰식 사용성 점검 ④, 선생님 '묶음 1 작게 바로').

마감 날짜가 있으면 '네, 12/11(금)까지 하겠습니다.' 를 맨 앞에, 선생님이 자주 보낸 짧은 답(두 번 넘게)을 그다음,
모자라면 기본 답으로 채우고 넷까지인지. 번호·전화가 든 답·여러 줄 답·긴 답은 빼는지. 이름은 가짜(김가온·이하늘).
"""

import unittest

from desk import quickreply
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

BODY = "2학기 성적 확인서를 12월 11일(금)까지 제출해 주세요.\n(보낸 사람: 김가온)"


def sent(body, to="이하늘"):
    return f"{body}\n\n(받는 사람: {to})"


class RuleTests(unittest.TestCase):
    def test_deadline(self):
        self.assertEqual(quickreply.deadline_reply(BODY, "2026-12-08 09:00"), "네, 12/11(금)까지 하겠습니다.")
        # 받은 날보다 지난 마감, 마감 없는 글은 없음
        self.assertIsNone(quickreply.deadline_reply(BODY, "2026-12-14 09:00"))
        self.assertIsNone(quickreply.deadline_reply("내일 회의 자료 보내 드립니다.\n(보낸 사람: 김가온)", "2026-12-08"))

    def test_frequent(self):
        bodies = [sent("확인했습니다"), sent("확인했습니다."), sent("넵 감사합니다~"), sent("넵 감사합니다"),
                  sent("넵 감사합니다!"), sent("한 번만 쓴 답"),
                  sent("전화 010-1234-5678"), sent("전화 010-1234-5678"),          # 번호 든 답은 그때만
                  sent("첫 줄\n둘째 줄"), sent("첫 줄\n둘째 줄"),                     # 여러 줄
                  sent("아주 긴 답장 " * 6), sent("아주 긴 답장 " * 6)]                 # 30자 넘음
        self.assertEqual(quickreply.frequent_replies(bodies), ["넵 감사합니다~", "확인했습니다"])

    def test_suggest_order_dedupe_cap(self):
        env = Env()
        try:
            db = env.db
            for b in ["확인했습니다", "확인했습니다", "네 확인했어요", "네 확인했어요", "고맙습니다", "고맙습니다"]:
                db.execute("INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool_sent', 't', ?, 'x', 'x')", (sent(b),))
            r = quickreply.suggest(db, {"body": BODY, "received_at": "2026-12-08 09:00"})
            self.assertEqual(r[0], "네, 12/11(금)까지 하겠습니다.")
            self.assertEqual(len(r), quickreply.MAX)
            self.assertEqual(r.count("확인했습니다"), 1)          # 기본 '확인했습니다.' 와 겹치면 한 번만
            self.assertNotIn("확인했습니다.", r)
            # 보낸 쪽지가 없으면 기본 답
            env2 = Env()
            try:
                self.assertEqual(quickreply.suggest(env2.db, {"body": "회의 안내", "received_at": "2026-12-08"}), quickreply.DEFAULTS)
            finally:
                env2.close()
        finally:
            env.close()


class QuickApiTests(ApiBase):
    def test_api(self):
        iid = self.env.db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool', '성적 확인서', ?, '2026-12-08 09:00', 'x')", (BODY,))
        st, r = self.req("POST", "/api/messenger/quick", {"item_id": iid})
        self.assertEqual(st, 200, r)
        self.assertEqual(r["replies"][0], "네, 12/11(금)까지 하겠습니다.")
        self.assertLessEqual(len(r["replies"]), 4)

    def test_only_cool(self):
        iid = self.env.db.execute(
            "INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool_sent', 't', 'b', 'x', 'x')")
        self.assertEqual(self.req("POST", "/api/messenger/quick", {"item_id": iid})[0], 400)
        self.assertEqual(self.req("POST", "/api/messenger/quick", {"item_id": 99999})[0], 404)
        self.assertEqual(self.req("POST", "/api/messenger/quick", {"item_id": "1"})[0], 400)


if __name__ == "__main__":
    unittest.main()
