"""문서 만들기 2차 점검의 작은 것들 (2026-12-24 C4·C5·D1·D4·D5). 가짜 답만."""

import json
import unittest
from datetime import date
from unittest.mock import patch

from desk import ai, docdraft, docput, providers
from tests.test_docdraft import Base


class PlanTests(unittest.TestCase):
    def plan(self, items=(), ops=()):
        return docput.parse_plan(json.dumps({"items": list(items), "ops": list(ops), "note": ""}), {1, 2}, ("T1",))

    def test_return_sign_becomes_line_break(self):
        items, ops, _ = self.plan([{"id": 1, "text": "가(✔) ⏎ 나( )"}], [{"table": "T1", "op": "write", "row": 1, "col": 1, "text": "첫 줄⏎둘째 줄"}])
        self.assertEqual(items[0]["text"], "가(✔)\n나( )")
        self.assertEqual(ops[0]["text"], "첫 줄\n둘째 줄")

    def test_row_count_is_what_will_happen(self):
        ops = self.plan(ops=[{"table": "T1", "op": "add_rows", "after": 1, "count": n} for n in (0, 3, 500)])[1]
        self.assertEqual([o["count"] for o in ops], [3, docput.MAX_ADD])

    def test_long_text_is_marked(self):
        items = self.plan([{"id": 1, "text": "가" * 4001}, {"id": 2, "text": "나"}])[0]
        self.assertEqual([len(items[0]["text"]), items[0].get("trimmed"), items[1].get("trimmed")], [4000, True, None])


class DraftInfoTests(Base):
    def test_school_name_and_hidden_marks_are_explained(self):
        self.env.config.values.update(school_name="가온고등학교", teacher_name="정나래")
        _, prompt = self.run_ai("# 안내", lambda: docdraft.write(self.db, self.env.config, self.out, "가정통신문", files=[], today=date(2026, 12, 24)))
        self.assertIn("학교: 가온고등학교", prompt)
        self.assertIn("가려 둔 진짜 값", prompt)
        self.assertIn("가려 둔 진짜 값", docput.SYSTEM)


class ErrorTextTests(unittest.TestCase):
    def test_usage_limit_and_busy(self):
        body = json.dumps({"error": {"type": "invalid_request_error", "message": "You have reached your specified API usage limits. You will regain access on 2027-01-01."}}).encode()
        e = providers.http_error(400, body)
        self.assertTrue(e.fatal)   # 같은 요청을 두 번 보내지 않음
        self.assertIn("사용 한도", str(e))
        self.assertIn("붐벼", str(providers.http_error(529, b'{"error":{"type":"overloaded_error","message":"Overloaded"}}')))

    def test_timeout_is_not_called_a_connection_problem(self):
        with patch.object(providers.urllib.request.OpenerDirector, "open", side_effect=TimeoutError("timed out")), self.assertRaisesRegex(ai.AIError, "오래 걸려"):
            providers._request("https://example.invalid/x", {}, {})
