"""오른쪽 AI 채팅창 (0.6.33): 화면 글은 업무자료 AI 로만, 학생 이름은 보내기 전·답 모두 가림."""
import unittest
from datetime import date
from unittest.mock import patch

from desk import ai, sidechat
from tests import test_server as _ts


class FakeDB:
    def students(self):
        return [{"name": "김민준"}, {"name": "이서연"}]


class SideChatTests(unittest.TestCase):
    config = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
              "ai_work_provider": "local"}

    def test_prompt_has_screen_history_and_masks(self):
        with patch("desk.ai.ask", return_value="김민준 학생 상담 12/3(목)") as m:
            text, model, _ = sidechat.ask(FakeDB(), self.config, "할 일은?", screen="김민준 보호자 상담 요청", view="수신함",
                                       history=[{"q": "앞 질문", "a": "이서연 답"}], today=date(2026, 11, 30))
        prompt = m.call_args[0][2]
        self.assertIn("[지금 화면: 수신함]", prompt)
        self.assertIn("앞 질문", prompt)
        self.assertNotIn("김민준", prompt)
        self.assertNotIn("이서연", prompt)
        self.assertIn("2026-11-30(월)", prompt)
        self.assertEqual(text, "김민준 학생 상담 12/3(목)")   # 0.6.50 답은 이 PC 안에서 이름 그대로
        self.assertEqual(model, "gemma")

    def test_limits(self):
        prompt = sidechat.build_prompt("질문", screen="가" * 10000, history=[{"q": str(i), "a": ""} for i in range(9)])
        self.assertLess(len(prompt), sidechat.MAX_SCREEN + 1000)
        self.assertNotIn("교사: 2", prompt)   # LM Studio 는 최근 6번만 (0.6.38 3 → 6)
        self.assertIn("교사: 3", prompt)

    def test_off_and_remote_blocked(self):
        with self.assertRaises(ai.AIError):
            sidechat.ask(FakeDB(), {**self.config, "ai_enabled": False}, "질문")
        with self.assertRaises(ai.AIError):
            sidechat.ask(FakeDB(), {**self.config, "ai_base": "http://10.0.0.5:1234/v1"}, "질문")
        with self.assertRaises(ai.AIError):
            sidechat.ask(FakeDB(), self.config, "  ")

    def test_cli_work_provider(self):
        cfg = {**self.config, "ai_work_provider": "claude_cli", "ai_claude_cli_model": "sonnet"}
        with patch("desk.ai.ask", return_value="답") as m:
            _, model, _ = sidechat.ask(FakeDB(), cfg, "질문", screen="화면")
        self.assertEqual(m.call_args[0][1], "cli:claude_cli:sonnet")
        self.assertEqual(model, "Claude Code CLI · sonnet")


class SideChatApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)
    req = _ts.ServerTests.req

    def test_api(self):
        self.assertEqual(self.req("POST", "/api/ai/chat", {"question": ""})[0], 400)
        self.env.config.values["ai_enabled"] = False
        status, r = self.req("POST", "/api/ai/chat", {"question": "요약", "screen": "화면"})
        self.assertEqual(status, 400)
        self.assertIn("꺼져", r["error"])
        with patch("desk.sidechat.ask", return_value=("요약 답", "gemma", [])) as m:
            status, r = self.req("POST", "/api/ai/chat", {"question": "요약", "screen": "화면 글", "view": "브리핑",
                                                         "history": [{"q": "a", "a": "b"}]})
        self.assertEqual(status, 200)
        self.assertEqual(r, {"text": "요약 답", "model": "gemma", "sources": []})
        self.assertEqual(m.call_args[0][3:], ("화면 글", "브리핑", [{"q": "a", "a": "b"}]))
        self.assertEqual(self.req("POST", "/api/ai/chat", {"question": "x", "screen": "가" * 60000})[0], 400)

    def test_cut_answer_goes_on_and_stop(self):
        """12-28 끊긴 답: 안내 글 대신 cut 표시, more 는 앞 답부터 이어 쓰기, run 번호로 [그만], fix 는 저장한 답 바꾸기."""
        from desk import ai, docmeta
        self.env.config.values.update(ai_enabled=True, ai_chat_save=True)
        seen = {}

        def fake(base, model, prompt, **k):
            seen.update(k)
            return f"{k['more']}뒤\n\n{docmeta.CUT_NOTE}"
        with patch("desk.ai.ask", side_effect=fake), patch("desk.ai.pick_model", return_value="m"):
            st, r = self.req("POST", "/api/ai/chat", {"question": "요약", "screen": "화면", "more": "앞", "run": "run-1234"})
        self.assertEqual((st, r["text"], r["cut"]), (200, "앞뒤", True))
        self.assertFalse(seen["halt"].is_set())
        self.assertEqual(self.req("POST", "/api/ai/chat/stop", {"run": "run-1234"}), (200, {"ok": False}))   # 이미 끝난 질문

        def stopped(*a, **k):
            self.assertEqual(self.req("POST", "/api/ai/chat/stop", {"run": "run-5678"}), (200, {"ok": True}))
            self.assertTrue(k["halt"].is_set())
            raise ai.AIError("그만하라고 하셔서 멈췄어요.", kind="halted")
        with patch("desk.ai.ask", side_effect=stopped), patch("desk.ai.pick_model", return_value="m"):
            st, r = self.req("POST", "/api/ai/chat", {"question": "요약", "screen": "화면", "run": "run-5678"})
        self.assertEqual((st, r["kind"]), (400, "halted"))
        turn = {"conv": "conv-cut", "q": "질문", "screen": True}
        long = "가" * 15000
        for extra in ({"a": "앞"}, {"a": long, "fix": True}):
            self.assertEqual(self.req("POST", "/api/ai/chat/log", {**turn, **extra})[0], 200)
        rows = self.req("GET", "/api/ai/chat/log?conv=conv-cut")[1]["turns"]
        self.assertEqual([t["a"] for t in rows], [long])   # 긴 답도 뒤가 말없이 잘리지 않음

    def test_doc_scoped_log_and_tag_share_api(self):
        import tempfile
        from pathlib import Path
        from urllib.parse import quote
        from desk import filetags, folderdoc

        root = Path(self.env.tmp.name) / "업무_채팅"
        p1 = root / "2026학년도/과학과/현장체험학습_계획서.txt"
        p2 = root / "2026학년도/과학과/현장체험학습_안내문.txt"
        p1.parent.mkdir(parents=True, exist_ok=True)
        p1.write_text("과학과 현장체험학습 안전교육 계획", encoding="utf-8")
        p2.write_text("과학과 현장체험학습 가정통신문 안전교육", encoding="utf-8")
        self.env.config.values["folderdoc_folder"] = str(root)
        self.env.config.values["ai_chat_save"] = True
        folderdoc.index_folder(self.env.db, root)
        filetags.retag(self.env.db)

        k1 = "2026학년도/과학과/현장체험학습_계획서.txt"
        k2 = "2026학년도/과학과/현장체험학습_안내문.txt"

        # 각 문서에 대화를 따로 저장
        st, _ = self.req("POST", "/api/ai/chat/log", {
            "conv": "conv_doc1", "q": "계획서 일정 정리해 줘", "a": "10월 15일 과학관 방문",
            "screen": True, "doc_key": k1, "doc_title": "현장체험학습_계획서.txt",
        })
        self.assertEqual(st, 200)
        st, _ = self.req("POST", "/api/ai/chat/log", {
            "conv": "conv_doc2", "q": "안내문 준비물 뭐야?", "a": "도시락과 필기도구",
            "screen": True, "doc_key": k2, "doc_title": "현장체험학습_안내문.txt",
        })
        self.assertEqual(st, 200)
        st, _ = self.req("POST", "/api/ai/chat/log", {
            "conv": "conv_gen1", "q": "일반 질문", "a": "일반 답", "screen": False,
        })
        self.assertEqual(st, 200)

        # 문서1 기준으로 조회하면 문서1 대화만 + 태그가 겹치는 문서2 대화가 related 로 나옴
        st, r1 = self.req("GET", f"/api/ai/chat/log?doc_key={quote(k1)}")
        self.assertEqual(st, 200)
        self.assertEqual([c["conv"] for c in r1["convs"]], ["conv_doc1"])
        self.assertEqual([x["conv"] for x in r1["related"]], ["conv_doc2"])
        self.assertTrue(len(r1["related"][0]["shared_tags"]) >= 1)
        self.assertEqual(r1["shared"], [])

        # 필요한 경우 [함께 참고] 켜기
        st, sh = self.req("POST", "/api/ai/chat/share", {
            "doc_key": k1, "shared_conv": "conv_doc2", "on": True,
        })
        self.assertEqual(st, 200)
        self.assertEqual([x["conv"] for x in sh["shared"]], ["conv_doc2"])
        self.assertTrue(sh["related"][0]["shared"])

        # AI 질문 시 shared_convs 를 보내면 sidechat.ask 로 전달되고, 실제 프롬프트에서 학생 이름이 가려짐
        with patch("desk.sidechat.ask", return_value=("답변", "gemma", [])) as m:
            st, _ = self.req("POST", "/api/ai/chat", {
                "question": "준비물 맞춰서 써 줘", "screen": "본문", "view": "계획서",
                "history": [], "shared_convs": ["conv_doc2"],
            })
        self.assertEqual(st, 200)
        self.assertEqual(m.call_args[1].get("shared_convs"), ["conv_doc2"])

        # [함께 참고] 끄기 + 문서1 대화만 지우기
        st, sh2 = self.req("POST", "/api/ai/chat/share", {
            "doc_key": k1, "shared_conv": "conv_doc2", "on": False,
        })
        self.assertEqual(st, 200)
        self.assertEqual(sh2["shared"], [])
        st, _ = self.req("DELETE", f"/api/ai/chat/log?doc_key={quote(k1)}")
        self.assertEqual(st, 200)
        st, r1_after = self.req("GET", f"/api/ai/chat/log?doc_key={quote(k1)}")
        self.assertEqual(r1_after["convs"], [])
        st, r2_after = self.req("GET", f"/api/ai/chat/log?doc_key={quote(k2)}")
        self.assertEqual([c["conv"] for c in r2_after["convs"]], ["conv_doc2"])


class DocScopedChatUnitTests(unittest.TestCase):
    def test_legacy_migration_shared_masking_and_rename(self):
        import tempfile
        from pathlib import Path
        from desk import filetags, folderdoc
        from desk.db import DB

        with tempfile.TemporaryDirectory() as td:
            db = DB(Path(td) / "desk.db")
            # 예전 판 chat_log (doc_key·doc_title 없음) 에서 안전하게 옮겨지는지
            db.execute("CREATE TABLE chat_log (id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, "
                       "at TEXT NOT NULL, q TEXT NOT NULL DEFAULT '', a TEXT NOT NULL DEFAULT '', "
                       "screen INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'ai')")
            db.execute("INSERT INTO chat_log(conv, at, q, a) VALUES('old1', '2026-12-01 09:00:00', '예전 질문', '예전 답')")
            sidechat.ensure_log(db)
            convs = sidechat.conversations(db, doc_key="")
            self.assertEqual([c["conv"] for c in convs], ["old1"])

            # 학생 명단 이름이 공유 대화에도 들어 있을 때 전송 전 가려지는지
            db.execute("INSERT INTO students(number, name) VALUES(1, '김가온')")
            sidechat.save_turn(db, "c_shared", "김가온 학생 체험학습 일정", "김가온 조 편성 완료",
                               screen=True, doc_key="2026학년도/과학과/문서B.txt", doc_title="문서B.txt")
            cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
                   "ai_work_provider": "local", "folderdoc_folder": ""}
            with patch("desk.ai.check_local"), patch("desk.ai.ask", return_value="정리 완료") as m:
                sidechat.ask(db, cfg, "참고해서 써 줘", screen="문서A 본문", shared_convs=["c_shared"])
            prompt = m.call_args[0][2]
            self.assertIn("태그가 겹치는 다른 문서에서 공유한 대화", prompt)
            self.assertNotIn("김가온", prompt)

            # 파일 경로가 바뀌면 대화·공유도 새 경로로 따라감
            sidechat.set_share(db, "2026학년도/과학과/문서A.txt", "c_shared", on=True)
            sidechat.rename_doc(db, "2026학년도/과학과/문서A.txt", "2026학년도/행사/문서A.txt")
            self.assertEqual([x["conv"] for x in sidechat.shared_list(db, "2026학년도/행사/문서A.txt")], ["c_shared"])
            db.close()

    def test_extract_xlsx_pdf_docx_and_mask_names(self):
        import io
        import zipfile
        from desk import docs, docwrite

        # 1) 실제 최소 .xlsx (시트 1개: 예산안)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("xl/workbook.xml",
                       '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                       'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                       '<sheets><sheet name="예산안" sheetId="1" r:id="rId1"/></sheets></workbook>')
            z.writestr("xl/_rels/workbook.xml.rels",
                       '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                       '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
            z.writestr("xl/worksheets/sheet1.xml",
                       '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
                       '<row r="1"><c r="A1" t="inlineStr"><is><t>항목</t></is></c><c r="B1" t="inlineStr"><is><t>금액</t></is></c></row>'
                       '<row r="2"><c r="A2" t="inlineStr"><is><t>김민준 체험학습비</t></is></c><c r="B2"><v>50000</v></c></row>'
                       '</sheetData></worksheet>')
        xlsx_data = buf.getvalue()
        got = sidechat.extract_attachment("2026_예산안.xlsx", xlsx_data)
        self.assertEqual(got["kind"], "엑셀")
        self.assertIn("[시트: 예산안]", got["text"])
        self.assertIn("50000", got["text"])

        # 2) .docx 및 .csv 읽기
        docx_data = docwrite.docx_bytes("과학과 협의회\n안전교육 실시")
        got_docx = sidechat.extract_attachment("협의회.docx", docx_data)
        self.assertEqual(got_docx["kind"], "워드")
        self.assertIn("안전교육", got_docx["text"])

        got_csv = sidechat.extract_attachment("명단.csv", "번호,항목\n1,과학실\n".encode("utf-8"))
        self.assertEqual(got_csv["kind"], "CSV")
        self.assertIn("과학실", got_csv["text"])

        # 3) PDF 읽기 (pypdf 모킹으로 환경과 무관하게 검증)
        with patch("desk.scanread.pages_text", return_value=(["현장체험학습 안내\n출발 09:00"], 1)):
            got_pdf = sidechat.extract_attachment("안내문.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n")
        self.assertEqual(got_pdf["kind"], "PDF")
        self.assertIn("출발 09:00", got_pdf["text"])

        # 4) 옛 .xls 및 사진 파일 거절
        with self.assertRaises(docs.DocError) as cm1:
            sidechat.extract_attachment("옛파일.xls", b"dummy")
        self.assertIn(".xlsx", str(cm1.exception))
        with self.assertRaises(docs.DocError) as cm2:
            sidechat.extract_attachment("사진.png", b"\x89PNG\r\n\x1a\n")
        self.assertIn("사진", str(cm2.exception))

        # 5) 첨부 엑셀 안에 학생 이름이 있어도 AI 전송 전 가려짐
        cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
               "ai_work_provider": "local", "folderdoc_folder": ""}
        with patch("desk.ai.check_local"), patch("desk.ai.ask", return_value="총 50,000원") as m:
            sidechat.ask(FakeDB(), cfg, "금액 알려줘", attachments=[got])
        prompt = m.call_args[0][2]
        self.assertIn("선생님이 채팅창에 첨부한 파일", prompt)
        self.assertIn("50000", prompt)
        self.assertNotIn("김민준", prompt)


class ChatAttachApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)
    req = _ts.ServerTests.req

    def test_extract_raw_upload_and_chat_with_attachment(self):
        import http.client
        import json
        from urllib.parse import quote

        # /api/ai/chat/extract 에 application/octet-stream 으로 CSV 원본 바이트 전송
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        c.request("POST", "/api/ai/chat/extract", body="항목,금액\n실험재료,32000\n".encode("utf-8"), headers={
            "Host": f"127.0.0.1:{self.port}",
            "X-Desk-Token": self.app.token,
            "Content-Type": "application/octet-stream",
            "X-Desk-Meta": quote(json.dumps({"name": "예산표.csv"}, ensure_ascii=False)),
        })
        res = c.getresponse()
        extracted = json.loads(res.read().decode("utf-8"))
        c.close()
        self.assertEqual(res.status, 200)
        self.assertEqual(extracted["kind"], "CSV")
        self.assertIn("32000", extracted["text"])

        # 뽑은 첨부 파일을 /api/ai/chat 에 실어 보내면 sidechat.ask 로 전달됨
        with patch("desk.sidechat.ask", return_value=("32,000원입니다.", "gemma", [])) as m:
            st, r = self.req("POST", "/api/ai/chat", {
                "question": "실험재료 얼마야?", "screen": "", "view": "",
                "history": [], "attachments": [{"name": extracted["name"], "kind": extracted["kind"], "text": extracted["text"]}],
            })
        self.assertEqual(st, 200)
        self.assertEqual(r["text"], "32,000원입니다.")
        self.assertEqual(len(m.call_args[1]["attachments"]), 1)
        self.assertEqual(m.call_args[1]["attachments"][0]["name"], "예산표.csv")

    def test_extract_path_for_indexed_work_folder_file(self):
        import tempfile
        from pathlib import Path
        from desk import docwrite, folderdoc

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            sub = root / "2026학년도"
            sub.mkdir()
            (sub / "예산.txt").write_text("과학실험 예산 45000원\n", encoding="utf-8")
            (sub / "협의회.docx").write_bytes(docwrite.docx_bytes("과학과 협의회\n실험재료 78000원"))
            (root.parent / "outside.txt").write_text("바깥 파일", encoding="utf-8")

            prev_folder = self.app.config["folderdoc_folder"]
            self.app.config.update({"folderdoc_folder": str(root)})
            try:
                folderdoc.index_folder(self.app.db, str(root))
                # 색인된 업무 폴더 파일(.txt·.docx)은 바로 글자 추출 성공
                st, r = self.req("POST", "/api/ai/chat/extract-path", {"path": "2026학년도/예산.txt"})
                self.assertEqual(st, 200)
                self.assertEqual(r["kind"], "텍스트")
                self.assertIn("45000", r["text"])

                st2, r2 = self.req("POST", "/api/ai/chat/extract-path", {"path": "2026학년도/협의회.docx"})
                self.assertEqual(st2, 200)
                self.assertEqual(r2["kind"], "워드")
                self.assertIn("78000", r2["text"])

                # 경로 이탈·없는 파일은 400 거절
                st_out, _ = self.req("POST", "/api/ai/chat/extract-path", {"path": "../outside.txt"})
                self.assertEqual(st_out, 400)
                st_miss, _ = self.req("POST", "/api/ai/chat/extract-path", {"path": "2026학년도/없는파일.txt"})
                self.assertEqual(st_miss, 400)
            finally:
                self.app.config.update({"folderdoc_folder": prev_folder})

    def test_conversational_form_fill_through_chat_and_api(self):
        import base64
        from desk import docwrite

        # 1) {{일시}}·{{장소}}·{{안건}} 자리가 있는 .docx 양식 올리기
        docx_bytes = docwrite.docx_bytes("과학과 협의회 회의록\n일시: {{일시}}\n장소: {{장소}}\n안건: {{안건}}")
        st, meta = self.req("POST", "/api/folderdoc/form", {
            "name": "협의회_양식.docx",
            "data": base64.b64encode(docx_bytes).decode(),
        })
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(meta["fields"]), 3)
        fids = [f["id"] for f in meta["fields"]]

        # GET /api/folderdoc/form 로 현재 양식 조회
        st_get, got = self.req("GET", "/api/folderdoc/form")
        self.assertEqual(st_get, 200)
        self.assertEqual(got["form"]["name"], "협의회_양식.docx")

        # 2) form_mode=True 로 채팅하면 AI 답의 [채울 내용] 이 form_fill 로 구조화됨
        ai_reply = (
            "일시와 장소를 반영했습니다. 안건도 알려 주실까요?\n\n"
            f"[채울 내용]\n{fids[0]}: 2026년 10월 15일 15:00\n{fids[1]}: 과학실 2\n[/채울 내용]"
        )
        with patch("desk.sidechat.ask", return_value=(ai_reply, "gemma", [])) as m:
            st_c, r_c = self.req("POST", "/api/ai/chat", {
                "question": "10월 15일 3시 과학실2로 채워 줘",
                "screen": "", "view": "", "history": [], "form_mode": True,
            })
        self.assertEqual(st_c, 200)
        self.assertIn("form_meta", m.call_args[1])
        self.assertNotIn("[채울 내용]", r_c["text"])
        self.assertIn("일시와 장소를 반영했습니다", r_c["text"])
        self.assertEqual(len(r_c["form_fill"]["items"]), 2)
        self.assertEqual(r_c["form_fill"]["values"][fids[1]], "과학실 2")

        # 3) /api/folderdoc/form/fill 로 원본 서식 파일 생성 (학생 이름은 한글 양식과 같게 그대로, 점검 45)
        self.app.db.replace_students([{"number": 1, "name": "김가온"}])
        st_f, r_f = self.req("POST", "/api/folderdoc/form/fill", {
            "values": {fids[0]: "2026년 10월 15일 15:00", fids[1]: "과학실 2 (담당 김가온)"},
        })
        self.assertEqual(st_f, 200)
        self.assertTrue(r_f["file"].endswith(".docx"))
        self.assertTrue(any("김가온" in x["text"] and "○○○" not in x["text"] for x in r_f["filled"]))
        # 정리
        self.req("DELETE", "/api/folderdoc/form")


if __name__ == "__main__":
    unittest.main()
