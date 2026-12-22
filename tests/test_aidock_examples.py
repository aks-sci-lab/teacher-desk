"""AI 채팅창 예시 문장(web/js/aidock-examples.js)을 서버가 적어 둔 대로 알아듣는지 (2026-12-22).

화면 쪽(보내면 답·카드가 나오는지)은 tests/aidock-examples.test.mjs 가 봄.
"""
import re
import tempfile
import unittest
from datetime import date
from pathlib import Path

from desk import chatact, chatmem, filetags
from desk.config import DEFAULTS
from desk.db import DB

ROOT = Path(__file__).resolve().parent.parent
EXAMPLES = re.findall(r"\{ text: '([^']+)', to: '(\w+)' \}",
                      (ROOT / "web" / "js" / "aidock-examples.js").read_text(encoding="utf-8"))
TODAY = date(2026, 12, 22)


class ExamplesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = DB(Path(tmp.name) / "desk.db")
        self.addCleanup(self.db.close)

    def test_examples_read(self):
        text = (ROOT / "web" / "js" / "aidock-examples.js").read_text(encoding="utf-8")
        self.assertEqual(len(EXAMPLES), len(re.findall(r"\btext: ", text)))
        self.assertGreaterEqual(len(EXAMPLES), 5)

    def test_server_understands_examples(self):
        for text, to in EXAMPLES:
            with self.subTest(text=text):
                self.assertIsNone(chatmem.intent(text))
                plan = chatact.plan(self.db, dict(DEFAULTS), text, today=TODAY)
                got = plan["kind"] if plan else "find" if filetags.is_find(text) else "ai"
                self.assertEqual(got, to)

    def test_find_phrases(self):
        """'찾아줘' 갈래: 파일을 찾는 말은 업무 폴더 찾기로, 카드가 먼저 가로채지 않음."""
        for text in ("회의록 양식 찾아줘", "양식 찾아줘", "작년 평가계획서 어디 있어?", "회의록 양식 좀 줘", "없는낱말 파일 찾아줘"):
            with self.subTest(text=text):
                self.assertIsNone(chatact.plan(self.db, dict(DEFAULTS), text, today=TODAY))
                self.assertTrue(filetags.is_find(text))
                self.assertEqual(filetags.find(self.db, text)["files"], [])   # 빈 색인이어도 오류 없이


if __name__ == "__main__":
    unittest.main()
