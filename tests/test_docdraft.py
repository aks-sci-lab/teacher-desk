"""누르면 바로 쓰는 문서(desk/docdraft.py)와 참고 자료 고르기(desk/docmaterials.py) — 2026-12-22 '문서 만들기 창 하나로' 첫 단계.

가짜 이름(김가온·이하늘)·가짜 AI 만 씁니다.
"""

import io
import unittest
import zipfile
from datetime import date
from pathlib import Path
from unittest.mock import patch

from desk import chatmem, docdraft, docmaterials, docput, evalplan, folderdoc
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env
from tests.test_docsource import DAY, NOW, index

FORM = "동아리 운영 계획서\n동아리명 (예시) 과학탐구반\n지도교사 ○○○\n활동 목적과 내용을 적습니다\n예산 내역과 산출 근거"
ANSWER = "초안을 썼어요.\n```\n# 과학실 운영 계획\n## 추진 목적\n- **안전한** 실험 환경\n| 월 | 할 일 |\n|---|---|\n| 3 | 점검 |\n참고한 파일: 점검표.hwpx\n```"


def fake_ai(answer=ANSWER):
    return (patch.object(docdraft.ai, "work_provider", return_value="claude_cli"), patch.object(docdraft.ai, "pick_model", return_value="m"),
            patch.object(docdraft.ai, "model_label", return_value="M"), patch.object(docdraft.ai, "ask", return_value=answer))


class Base(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        self.db = self.env.db
        self.env.config.values.update(ai_enabled=True, folderdoc_folder="/w")
        self.out = Path(self.env.tmp.name) / "documents"

    def run_ai(self, answer, fn):
        ps = fake_ai(answer)
        for p in ps[:3]:
            p.start()
            self.addCleanup(p.stop)
        with ps[3] as ask:
            r = fn()
        return r, ask.call_args.args[2]


class MaterialTests(Base):
    def test_skips_the_form_itself_and_copies(self):
        """고4: 채우려는 양식 자신·사본·이름만 다른 빈 서식은 자료가 아님."""
        index(self.db, [
            ("양식/동아리 운영 계획서.hwpx", NOW - DAY, FORM),
            ("양식/동아리 운영 계획서_채움_20261222-1030.hwpx", NOW, FORM + "\n더한 줄 하나 둘 셋"),
            ("행정/동아리 서식 배부본.hwpx", NOW - 2 * DAY, FORM),
            ("2026학년도/동아리/동아리 운영 결과.hwpx", NOW - 3 * DAY, "동아리 운영 결과\n과학탐구반 활동 12회\n예산 30만 원 집행"),
        ])
        got = docmaterials.pick(self.db, self.env.config, "동아리 운영 계획서", "동아리 운영 계획서.hwpx", FORM)
        self.assertEqual(got, ["2026학년도/동아리/동아리 운영 결과.hwpx"])

    def test_doc_key_keeps_years_apart(self):
        k = docmaterials.doc_key
        self.assertEqual(k("a/회의록_채움_20261222-1030.hwp"), k("회의록.hwpx"))
        self.assertNotEqual(k("2025학년도 운영 계획.hwpx"), k("2026학년도 운영 계획.hwpx"))

    def test_folder_off_or_unknown(self):
        self.env.config.values["folderdoc_folder"] = ""
        self.assertEqual(docmaterials.pick(self.db, self.env.config, "아무 계획"), [])
        self.assertEqual(docmaterials.known(self.db, ["없는/파일.hwpx"]), [])

    def test_attachments_come_first(self):
        index(self.db, [("가/점검표.hwpx", NOW, "실험 기구 점검 결과 비커 20개")])
        t = docmaterials.text(self.db, self.env.config, ["가/점검표.hwpx"], "실험 기구 점검", [{"name": "붙임.txt", "kind": "text", "text": "선생님이 붙인 점검 날짜 12. 24."}])
        self.assertLess(t.index("12. 24."), t.index("비커 20개"))


class DraftTests(Base):
    def test_writes_school_document(self):
        r, prompt = self.run_ai(ANSWER, lambda: docdraft.write(self.db, self.env.config, self.out, "과학실 운영 계획", files=[], today=date(2026, 12, 22)))
        self.assertEqual((r["file"], r["title"], r["refs"]), ("과학실 운영 계획.hwpx", "과학실 운영 계획", []))
        self.assertTrue(r["text"].startswith("# 과학실 운영 계획"))
        for gone in ("**", "```", "초안을 썼어요", "참고한 파일"):
            self.assertNotIn(gone, r["text"])
        self.assertIn("짜임 — 계획서", prompt)
        self.assertIn("2026-12-22", prompt)
        self.assertNotIn("15줄", prompt)
        xml = zipfile.ZipFile(io.BytesIO((self.out / r["file"]).read_bytes())).read("Contents/section0.xml").decode("utf-8")
        self.assertIn("안전한", xml)
        self.assertIn("<hp:tbl", xml)
        r2, _ = self.run_ai(ANSWER, lambda: docdraft.write(self.db, self.env.config, self.out, "과학실 운영 계획", files=[]))
        self.assertEqual(r2["file"], "과학실 운영 계획 (2).hwpx")   # 앞에 만든 문서를 덮지 않음

    def test_kind_from_task_not_from_source_title(self):
        """고2: 쪽지 제목에 '계획'이 있어도 회의록을 쓰라면 회의록 짜임."""
        self.assertIn("짜임 — 회의록", docdraft.shape_for("「운영 계획 제출」 회의록 작성"))
        self.assertIn("이 일에 맞는", docdraft.shape_for("「운영 계획」"))

    def test_source_uses_saved_original(self):
        self.db.execute("INSERT INTO items(source, title, body, received_at, created_at, status) VALUES('cool', '기구 점검', ?, '2026-12-22 09:00', '2026-12-22 09:00', 'new')",
                        ("점검 결과를 " + "가" * 3500 + " 끝줄표시",))
        iid = self.db.one("SELECT max(id) AS i FROM items")["i"]
        t = docdraft.source_block(self.db, {"kind": "쪽지", "title": "기구 점검", "from": "이하늘", "body": "잘린 글", "id": iid}, 8000)
        self.assertIn("끝줄표시", t)
        self.assertNotIn("잘린 글", t)
        self.assertIn("뒤는 줄임", docdraft.source_block(self.db, {"kind": "파일", "title": "a", "body": "나" * 50}, 10))

    def test_names_masked_to_ai_and_back_in_file(self):
        self.db.replace_students([{"number": 1, "name": "김가온"}])
        name = {}

        def reply(*a, **k):
            name["prompt"] = a[2]
            return "# 상담 요약\n- " + docdraft.ai.mask_names("김가온", ["김가온"]) + " 상담"
        ps = fake_ai()
        with ps[0], ps[1], ps[2], patch.object(docdraft.ai, "ask", side_effect=reply):
            r = docdraft.write(self.db, self.env.config, self.out, "김가온 상담 요약", files=[])
        self.assertNotIn("김가온", name["prompt"])
        self.assertIn("김가온", r["text"])

    def test_gian_title_from_body(self):
        """'# 제목' 없이 '제목: …' 줄로 답해도 파일 이름이 그 제목."""
        ps = fake_ai("제목: 과학실 안전 점검 결과 제출\n1. 관련: (확인 필요)\n2. 제출합니다.  끝.")
        with ps[0], ps[1], ps[2], ps[3]:
            r = docdraft.write(self.db, self.env.config, self.out, "과학실 안전 점검 기안문", files=[])
        self.assertEqual(r["title"], "과학실 안전 점검 결과 제출")

    def test_my_subject_dept_and_related_memory(self):
        """업무 잇기 가2: 과목([평가])·부서(조직도)·관계있는 기억이 새 문서와 기안문에 같이 감. 관계없는 기억·학생 이름 든 기억은 안 감."""
        self.env.config.values.update(teacher_name="정나래", school_name="가온고등학교")
        self.db.replace_students([{"number": 1, "name": "김가온"}])
        y, t = evalplan.current_term(date(2026, 12, 22))
        for name, grade, term in (("통합과학2", "1학년", t), ("지난학기과목", "2학년", 3 - t)):
            self.db.execute("INSERT INTO eval_subject(name, grade, created_at) VALUES(?, ?, '2026-12-01')", (name, grade))
            self.db.execute("INSERT INTO eval_term_subject(subject_id, year, term, created_at) VALUES((SELECT max(id) FROM eval_subject), ?, ?, '2026-12-01')", (y, term))
        self.db.execute("INSERT INTO cool_people(pos, label, dept, name) VALUES(0, '정나래', '과학부', '정나래')")
        for m in ("과학실 안전 점검은 매달 첫 주에 함", "과학실 안전 담당 학생은 김가온임", "교무회의는 월요일 8시 30분", "운영 계획서 작성은 금요일까지"):
            chatmem.add(self.db, m)
        write = lambda task: docdraft.write(self.db, self.env.config, self.out, task, files=[], today=date(2026, 12, 22))
        for task in ("과학실 안전 점검 운영 계획서", "과학실 안전 점검 기안문"):
            _, p = self.run_ai(ANSWER, lambda: write(task))   # noqa: B023
            for s in ("[내 정보]", "과목: 통합과학2(1학년)", "부서: 과학부", "내 이름: 정나래", "매달 첫 주에 함"):
                self.assertIn(s, p, task)
            for s in ("지난학기과목", "담당 학생은", "월요일 8시", "금요일까지"):
                self.assertNotIn(s, p, task)
        _, p = self.run_ai(ANSWER, lambda: write("체육대회 계획서"))   # 관계있는 것이 없으면 한 줄도 안 넣음
        self.assertNotIn("전에 선생님이 알려 준 것", p)
        self.db.execute("INSERT INTO cool_people(pos, label, dept, name) VALUES(1, '정나래', '교육과정부', '정나래')")
        self.assertNotIn("부서:", docput.my_info(self.env.config, date(2026, 12, 22), self.db))   # 두 부서에 있으면 비움

    def test_source_tells_official_number_and_day(self):
        """공문으로 기안할 때 '관련:' 줄에 쓸 번호와 받은 날. 번호는 파일 이름에 적힌 것만."""
        def item(path, body):
            self.db.execute("INSERT INTO items(source, title, body, received_at, created_at, status, file_path) VALUES('folder', '안전 점검', ?, '2026-12-21 09:00', '2026-12-21 09:00', 'new', ?)", (body, path))
            return docdraft.source_block(self.db, {"kind": "공문", "title": "안전 점검", "id": self.db.one("SELECT max(id) AS i FROM items")["i"]}, 8000)
        self.assertIn("문서번호: 교육과정과-1234 · 받은 날: 2026-12-21", item("a/(교육과정과-1234 (본문) 가온고) 안전 점검.hwpx", "본문"))
        t = item("a/안전 점검.hwpx", "관련: 다른과-99 (2026. 1. 2.)")
        self.assertIn("받은 날: 2026-12-21", t)
        self.assertNotIn("문서번호", t)

    def test_friendly_errors(self):
        with self.assertRaises(docdraft.DraftError):
            docdraft.write(self.db, self.env.config, self.out, "  ")
        self.env.config.values["ai_enabled"] = False
        with self.assertRaises(docdraft.DraftError):
            docdraft.write(self.db, self.env.config, self.out, "계획")


class DraftApiTests(ApiBase):
    def test_write_api(self):
        made = {"file": "a.hwpx", "title": "a", "text": "# a", "refs": [], "model": "M"}
        with patch("desk.docdraft.write", return_value=made) as w:
            st, r = self.req("POST", "/api/docmake/write", {"task": "회의록", "src": {"kind": "쪽지", "title": "t", "body": "b", "id": 3},
                                                            "files": ["가/나.hwpx"], "attachments": [{"name": "x", "kind": "text", "text": "글"}]})
            self.assertEqual((st, r["file"]), (200, "a.hwpx"))
            self.assertEqual(w.call_args.kwargs["src"]["id"], 3)
            self.assertEqual(w.call_args.kwargs["files"], ["가/나.hwpx"])
            self.assertEqual(self.req("POST", "/api/docmake/write", {"task": ""})[0], 400)
            self.assertEqual(self.req("POST", "/api/docmake/write", {"task": "a", "files": "x"})[0], 400)
        with patch("desk.docdraft.write", side_effect=docdraft.DraftError("AI 가 꺼져 있어요")):
            self.assertEqual(self.req("POST", "/api/docmake/write", {"task": "a"})[0], 400)


if __name__ == "__main__":
    unittest.main()
