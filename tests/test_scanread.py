"""0.6.120 AI 채팅창에서 스캔한 PDF(글자 없는 그림 PDF) 읽기."""

import base64
import importlib.util
import json
import os
import subprocess
import unittest
from unittest.mock import patch

from desk import ai, cliai, docs, providers, safezip, scanread, sidechat
from tests import test_server as _ts
from tests.test_collect import Env

JPEG = b"\xff\xd8\xff\xe0" + b"\0" * 60   # 쪽 그림 자리 (내용은 보지 않음)


# pypdf 는 있으면 쓰는 것(AGENTS '코드'). 없는 PC 에서는 PDF 를 읽어야 하는 시험만 건너뜀 — GitHub 자동 시험에는 늘 깔려 있음
needs_pdf = unittest.skipUnless(importlib.util.find_spec("pypdf"), "pypdf 없음")


def make_pdf(pages):
    """pages: 쪽마다 글(빈 글이면 글자 층이 없는 쪽 = 스캔 쪽). 표준 글꼴 Helvetica 로 아주 작은 PDF."""
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", None, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    kids = []
    for text in pages:
        stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode() if text else b""
        objs.append(f"<< /Length {len(stream)} >>\nstream\n".encode("latin-1") + stream + b"\nendstream")
        content = len(objs)
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {content} 0 R "
                    "/Resources << /Font << /F1 3 0 R >> >> >>")
        kids.append(len(objs))
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>"
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        body = o if isinstance(o, bytes) else o.encode("latin-1")
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def done(out="", code=0, err=""):
    return subprocess.CompletedProcess([], code, out, err)


@needs_pdf
class InspectTests(unittest.TestCase):
    def test_text_pdf_reads_as_before(self):
        got = sidechat.extract_attachment("안내.pdf", make_pdf(["Field trip starts at nine o'clock"]))
        self.assertNotIn("scanned", got)
        self.assertIn("Field trip", got["text"])

    def test_scanned_pdf_reports_pages_to_read(self):
        got = sidechat.extract_attachment("스캔.pdf", make_pdf(["", "", "Cover page with enough words here"]))
        self.assertTrue(got["scanned"])
        self.assertEqual((got["pages"], got["scan_pages"], got["kind"]), (3, [1, 2], "PDF"))
        self.assertIn("Cover page", got["pages_text"][2])

    def test_mostly_text_pdf_with_a_blank_page_is_not_scanned(self):
        got = sidechat.extract_attachment("보고.pdf", make_pdf(["First page has plenty of text", "", "Third page also has text"]))
        self.assertNotIn("scanned", got)

    def test_scan_page_limit(self):
        got = sidechat.extract_attachment("긴스캔.pdf", make_pdf([""] * (scanread.MAX_SCAN_PAGES + 4)))
        self.assertEqual(len(got["scan_pages"]), scanread.MAX_SCAN_PAGES)
        self.assertEqual(got["skipped_pages"], 4)

    def test_long_pdf_says_only_front_pages_were_read(self):
        pages = [f"Page number {n} has enough words" for n in range(1, docs.PDF_PAGES + 6)]
        got = sidechat.extract_attachment("교과서.pdf", make_pdf(pages))
        self.assertEqual(got["partial"], "전체 205쪽 중 앞 200쪽만 읽었어요")
        self.assertTrue(got["truncated"])
        self.assertTrue(got["text"].startswith("(전체 205쪽 중 앞 200쪽만"))
        self.assertNotIn("number 201 ", got["text"])

    def test_character_limit_reports_the_page_it_stopped_at(self):
        note = scanread.partial_note(["a" * 30, "b" * 30, "c" * 30], 3, 50)
        self.assertEqual(note, "전체 3쪽 중 2쪽 중간까지만 읽었어요")
        self.assertEqual(scanread.partial_note(["a" * 30], 1, 50), "")

    def test_page_range(self):
        data = make_pdf([f"Page number {n} has enough words" for n in range(1, 8)])
        texts, total = scanread.pages_text(data, 3, 4)
        self.assertEqual((len(texts), total), (2, 7))
        self.assertIn("number 3 ", texts[0])
        text = docs.pdf_text(safezip.as_file(data), 6, 99)
        self.assertIn("number 7 ", text)
        self.assertNotIn("number 5 ", text)

    def test_pdf_text_keeps_the_body_clean(self):
        data = make_pdf(["word"] * (docs.PDF_PAGES + 1))
        self.assertEqual(docs.read_bytes("긴글.pdf", data).split(), ["word"] * docs.PDF_PAGES)


class ReadPageTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        gap = patch("desk.cliai.GAP_SECONDS", 0)   # 질문 사이 1초 쉼은 시험에서 빼고 (앱 값은 그대로)
        gap.start()
        self.addCleanup(gap.stop)
        self.env.db.replace_students([{"number": 3, "name": "김가온"}])
        self.env.config.values.update(ai_enabled=True)

    def tearDown(self):
        self.env.close()

    def read(self):
        return scanread.read_page(self.env.db, self.env.config, JPEG, page=2)

    def test_rejects_non_image_and_ai_off(self):
        with self.assertRaisesRegex(ai.AIError, "JPEG·PNG"):
            scanread.read_page(self.env.db, self.env.config, b"%PDF-1.4", 1)
        self.env.config.values.update(ai_enabled=False)
        with self.assertRaisesRegex(ai.AIError, "AI 가 꺼져"):
            self.read()

    def test_local_lm_studio_gets_image(self):
        self.env.config.values.update(ai_model="gemma-4")
        with patch("desk.ai.check_local"), patch("desk.ai._ask_lm", return_value="가정통신문\n김가온 학부모님께") as lm:
            text, model = self.read()
        self.assertEqual(model, "gemma-4")
        self.assertIn("김가온", text)
        self.assertEqual(lm.call_args.args[-1], [JPEG])

    def test_api_key_sends_image_part(self):
        self.env.config.values.update(ai_work_provider="anthropic", ai_anthropic_key="sk-test", ai_anthropic_model="claude-x")
        reply = {"stop_reason": "end_turn", "content": [{"type": "text", "text": "1. 체험학습 안내"}]}
        with patch("desk.providers._request", return_value=reply) as req:
            text, model = self.read()
        self.assertEqual(text, "1. 체험학습 안내")
        content = req.call_args.args[2]["messages"][0]["content"]
        self.assertEqual(content[0]["type"], "image")
        self.assertEqual(content[0]["source"]["data"], base64.b64encode(JPEG).decode())
        self.assertEqual(content[1]["type"], "text")

    def test_openai_gemini_compat_shapes(self):
        for prov in ("openai", "gemini", "compat"):
            parts = providers._with_images(prov, ["글"], [JPEG])
            flat = json.dumps(parts, ensure_ascii=False)
            self.assertIn(base64.b64encode(JPEG).decode(), flat)
            self.assertIn("글", flat)

    def test_claude_cli_uses_stream_json(self):
        self.env.config.values.update(ai_work_provider="claude_cli", ai_claude_cli_model="sonnet")
        out = '{"type":"system"}\n{"type":"result","is_error":false,"result":"스캔 글"}\n'
        with patch("desk.cliai.find", return_value="/usr/bin/claude"), patch("desk.cliai._run", return_value=done(out)) as run:
            text, _ = self.read()
        self.assertEqual(text, "스캔 글")
        cmd = run.call_args.args[0]
        self.assertIn("stream-json", cmd)
        self.assertNotIn("text", cmd)
        line = json.loads(run.call_args.kwargs["input"])
        kinds = [c["type"] for c in line["message"]["content"]]
        self.assertEqual(kinds, ["image", "text"])

    def test_codex_and_gemini_cli_get_image_file(self):
        seen = {}

        def fake_run(cmd, *, input, timeout, cwd, env):  # noqa: A002
            seen["files"] = sorted(os.listdir(cwd))
            seen["cmd"], seen["input"] = cmd, input
            return done("옮긴 글")

        for prov in ("codex_cli", "gemini_cli"):
            self.env.config.values.update(ai_work_provider=prov)
            with patch("desk.cliai.find", return_value=prov), patch("desk.cliai._run", side_effect=fake_run):
                text, _ = self.read()
            self.assertEqual(text, "옮긴 글")
            pages = [f for f in seen["files"] if f not in (cliai.GEMINI_POLICY, ".gemini")]   # Gemini 는 도구 막기 규칙·설정 파일도 함께
            self.assertEqual(pages, ["page1.jpg"])
            if prov == "codex_cli":
                self.assertEqual(seen["cmd"][:4], ["codex_cli", "exec", "--image", "page1.jpg"])
                self.assertEqual(seen["cmd"][-1], "-")
            else:
                self.assertTrue(seen["input"].startswith("@page1.jpg\n"))


class ReadPageApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)

    def raw(self, path, data, meta):
        import http.client
        from urllib.parse import quote
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        c.request("POST", path, body=data, headers={
            "Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token,
            "Content-Type": "application/octet-stream",
            "X-Desk-Meta": quote(json.dumps(meta, ensure_ascii=False))})
        res = c.getresponse()
        body = json.loads(res.read().decode("utf-8"))
        c.close()
        return res.status, body

    @needs_pdf
    def test_extract_then_read_page(self):
        st, info = self.raw("/api/ai/chat/extract", make_pdf([""]), {"name": "스캔.pdf"})
        self.assertEqual(st, 200)
        self.assertTrue(info["scanned"])
        with patch("desk.scanread.read_page", return_value=("옮긴 글", "Claude · x")) as m:
            st, r = self.raw("/api/ai/chat/read-page", JPEG, {"page": 1})
        self.assertEqual((st, r["text"]), (200, "옮긴 글"))
        self.assertEqual(m.call_args.args[2:], (JPEG, 1))
        st, r = self.raw("/api/ai/chat/read-page", b"not image", {"page": 1})
        self.assertEqual(st, 400)

    def test_pasted_photo_uses_photo_prompt(self):
        with patch("desk.scanread.read_page", return_value=("사진 글", "Claude · x")) as m:
            st, r = self.raw("/api/ai/chat/read-page", JPEG, {"photo": 1})
        self.assertEqual((st, r["text"]), (200, "사진 글"))
        self.assertTrue(m.call_args.kwargs["photo"])


if __name__ == "__main__":
    unittest.main()
