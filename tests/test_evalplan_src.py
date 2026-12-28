"""평가계획서에 작년 계획서·학교 양식 넣기 (desk/evalplan_src.py, 선생님 2026-12-08)."""
import base64
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import evalplan, evalplan_src
from desk.evalplan_src import SrcError
from tests import test_server

SAME_LINE = """2026학년도 1학기 통합과학1 평가계획
평가 종류 반영 비율
지필평가 1차 중간고사 30% 4월 4주
지필평가 2차 기말고사 30% 7월 1주
수행평가 탐구 보고서 20% 5월
수행평가 실험 발표 20% 6월
합계 100%
(세부) 탐구 보고서 20% 5월
"""
# 한글 표에서 칸이 한 줄에 하나씩 세로로 나오는 모양
COLUMNS = "구분\n지필평가\n수행평가\n합계\n중간고사\n기말고사\n탐구 보고서\n실험 수행\n100%\n30%\n30%\n25%\n15%\n"


# 가로로 놓인 표(영역 이름 줄 → 내용 줄 → 비율 줄 → 시기 줄)
WIDE = [["구분", "지필평가 1차", "지필평가 2차", "수행평가 A", "수행평가 B"], ["영역", "중간고사", "기말고사", "탐구 보고서", "실험 발표"],
        ["반영 비율", "30%", "30%", "20%", "20%"], ["시기", "4월", "7월", "5월", "6월"]]
# 세로로 놓인 표(한 행 = 한 영역)
TALL = [["평가 영역", "내용", "비율", "시기"], ["지필평가 1차", "중간고사", "30%", "4월 4주"], ["지필평가 2차", "기말고사", "30%", "7월"],
        ["수행평가", "탐구 보고서", "25%", "5월"], ["수행평가", "실험 발표", "15%", "6월"], ["합계", "", "100%", ""]]


def hwpx_table(table, title="2027학년도 1학기 통합과학1 평가 계획"):
    """가짜 한글(hwpx): 제목 한 줄 + 표 하나."""
    import io
    import zipfile
    hp = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"'
    cell = lambda t: f'<hp:tc><hp:subList><hp:p><hp:run><hp:t>{t}</hp:t></hp:run></hp:p></hp:subList></hp:tc>'   # noqa: E731
    rows = "".join("<hp:tr>" + "".join(cell(t) for t in r) + "</hp:tr>" for r in table)
    sec = (f'<?xml version="1.0" encoding="UTF-8"?><hs:sec xmlns:hs="urn:hs" {hp}><hp:p><hp:run><hp:t>{title}</hp:t></hp:run></hp:p>'
           f'<hp:p><hp:run><hp:tbl>{rows}</hp:tbl></hp:run></hp:p></hs:sec>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("mimetype", "application/hwp+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr("Contents/section0.xml", sec, compress_type=zipfile.ZIP_DEFLATED)
    return buf.getvalue()


# 세로 표 + 방법 칸(앞 행의 '선택형·서술형' 이 다음 행 종류를 흔들면 안 됨)
TALL_METHOD = [["구분", "영역", "반영 비율", "시기", "방법"], ["지필평가 1차", "중간고사", "30%", "4월", "선택형·서술형"],
               ["지필평가 2차", "기말고사", "30%", "7월", "선택형·서술형"], ["수행평가 A", "탐구 보고서", "20%", "5월", "보고서"],
               ["수행평가 B", "실험 발표", "20%", "6월", "발표"]]


class RuleTests(unittest.TestCase):
    def test_full_score_column_keeps_when_and_method(self):
        """점검 33: 비율 다음에 '만점(100점)' 열이 있어도 시기를 읽음."""
        text = "\n".join(c for r in [[*x[:3], "만점" if i == 0 else "100점", x[3]] for i, x in enumerate(TALL)] for c in r if c)
        self.assertEqual([r["when_text"] for r in evalplan_src.rule_rows(text)], ["4월4주", "7월", "5월", "6월"])

    def test_tall_table_with_method_column(self):
        from desk import sidechat
        rows = evalplan_src.rule_rows(sidechat.extract_attachment("작년.hwpx", hwpx_table(TALL_METHOD))["text"])
        self.assertEqual([(r["kind"], r["title"], r["when_text"]) for r in rows], [
            ("written", "중간고사", "4월"), ("written", "기말고사", "7월"), ("perf", "탐구 보고서", "5월"), ("perf", "실험 발표", "6월")])
        self.assertEqual([r.get("method") for r in rows], ["선택형·서술형", "선택형·서술형", "보고서", "발표"])   # 12-10 점검 고-10

    def test_hwpx_tables_both_ways(self):
        from desk import sidechat
        for table, when in ((WIDE, "4월"), (TALL, "4월4주")):
            text = sidechat.extract_attachment("작년.hwpx", hwpx_table(table))["text"]
            rows = evalplan_src.rule_rows(text)
            self.assertEqual([(r["label"], r["title"], r["ratio"]) for r in rows], [
                ("지필 1차", "중간고사", 30), ("지필 2차", "기말고사", 30), ("수행 A", "탐구 보고서", 25 if table is TALL else 20),
                ("수행 B", "실험 발표", 15 if table is TALL else 20)], text)
            self.assertEqual(rows[0]["when_text"], when)

    def test_same_line_table(self):
        rows = evalplan_src.rule_rows(SAME_LINE)
        self.assertEqual([(r["label"], r["title"], r["ratio"], r["when_text"]) for r in rows], [
            ("지필 1차", "중간고사", 30, "4월4주"), ("지필 2차", "기말고사", 30, "7월1주"),
            ("수행 A", "탐구 보고서", 20, "5월"), ("수행 B", "실험 발표", 20, "6월")])   # 세부표에 다시 나온 줄은 안 넣음
        self.assertEqual([r["kind"] for r in rows], ["written", "written", "perf", "perf"])

    def test_column_table(self):
        rows = evalplan_src.rule_rows(COLUMNS)
        self.assertEqual([(r["title"], r["ratio"]) for r in rows], [("중간고사", 30), ("기말고사", 30), ("탐구 보고서", 25), ("실험 수행", 15)])

    def test_unreadable_gives_nothing(self):
        self.assertEqual(evalplan_src.rule_rows("평가 계획\n영역\n비율\n"), [])
        self.assertEqual(evalplan_src.rule_rows(""), [])
        # 칸 수가 안 맞으면 억지로 짝짓지 않음
        self.assertEqual(evalplan_src.rule_rows("중간고사\n기말고사\n보고서\n50%\n50%\n"), [])

    # 학교 공통 양식: 칸이 한 줄에 하나씩. 유형 줄이 이름 줄 앞에, 본문 뒤에 결시자 인정점 60% 가 있음 (12-28 안티그래비티 점검 2)
    ABSENT = ("5. 결시자 처리\n수행평가 평균의 60%를 부여함\n신체장애로 인한 수행평가(실기평가 등) 결시 : 수행평가 평균의 60%를\n")

    def plan(self, names, ratios, when, subs=""):
        kinds = "정기시험\n수행평가\n반영 비율\n60%\n40%" if len(ratios) == 4 else "수행평가\n반영 비율\n100%"
        return (f"3. 평가의 종류 및 반영 비율\n평가 종류\n{kinds}\n평가 유형\n및\n평가 영역명\n{names}\n만 점\n100점\n100점\n세부반영비율\n"
                + "\n".join(ratios) + f"\n평가 시기/횟수\n{when}\n관련 성취 기준\n4. 과정중심평가(수행평가) 세부 내용 및 평가 기준\n{subs}" + self.ABSENT)

    def test_school_form_with_detail_ratio_row(self):
        got = lambda t: [(r["label"], r["title"], r["ratio"], r["when_text"]) for r in evalplan_src.rule_rows(t)]   # noqa: E731
        self.assertEqual(got(self.plan("1차 정기시험\n2차 정기시험\n서술논술 평가\n프로젝트평가\n선택형\n서‧논술형\n독서 일기 쓰기\n별빛 탐구보고서",
                                       ["30%", "30%", "20%", "20%"], "10월\n12월\n10월/1회\n/1회")),
                         [("지필 1차", "1차 정기시험", 30, "10월"), ("지필 2차", "2차 정기시험", 30, "12월"),
                          ("수행 A", "독서 일기 쓰기", 20, "10월"), ("수행 B", "별빛 탐구보고서", 20, "")])
        # 유형이 이름 뒤에 있어도, 유형을 영역으로 넣지 않음
        self.assertEqual(got(self.plan("환경 이슈 해석 활동\n심화 주제 탐구\n서술 ․ 논술형\n서술 ․ 논술형", ["40%", "60%"], "8월~9월/5회\n9월/1회")),
                         [("수행 A", "환경 이슈 해석 활동", 40, "8월~9월"), ("수행 B", "심화 주제 탐구", 60, "9월")])

    def test_school_form_names_from_section_titles(self):
        """긴 이름이 두 줄로 나뉘면 아래 '가. 나.' 제목으로, 그것도 없으면 짐작하지 않고 빈 목록."""
        names, ratios = "포트폴리오 및 발표\n프로젝트 평가\n에너지 효율 개선\n기사 쓰기\n생물 카드 만들기", ["50%", "50%"]
        subs = "가. 에너지 효율 개선을 위한 기사 쓰기(성취수준 5단계인 경우의 예시1)\n평가요소\n나. 생물 카드 만들기\n"
        self.assertEqual([r["title"] for r in evalplan_src.rule_rows(self.plan(names, ratios, "9월\n10월", subs))],
                         ["에너지 효율 개선을 위한 기사 쓰기", "생물 카드 만들기"])
        self.assertEqual(evalplan_src.rule_rows(self.plan(names, ratios, "9월\n10월")), [])

    def test_wrong_total_gives_nothing(self):
        self.assertEqual(evalplan_src.rule_rows("평가 계획\n반영 비율\n100%\n" + self.ABSENT), [])   # 예전엔 60%+60% 두 줄

    def test_parse_ai(self):
        rows = evalplan_src.parse_ai('설명\n{"areas":[{"kind":"written","title":"중간고사","ratio":"35","when":"4월"},'
                                     '{"kind":"x","title":"실험 보고서","ratio":15},{"title":"","ratio":0}]}')
        self.assertEqual([(r["label"], r["kind"], r["ratio"], r["when_text"]) for r in rows],
                         [("지필 1차", "written", 35, "4월"), ("수행 A", "perf", 15, "")])
        with self.assertRaises(SrcError):
            evalplan_src.parse_ai("표가 없어요")


class StoreTests(unittest.TestCase):
    def setUp(self):
        from desk.db import DB
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.db = DB(self.dir / "desk.db")
        s = evalplan.save_subject(self.db, None, {"name": "통합과학1", "classes": "1~4반"})
        self.pid = evalplan.get_plan(self.db, s["id"], 2027, 1)["id"]

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_save_import_and_filled_mark(self):
        plan = evalplan_src.save_src(self.db, self.dir, self.pid, "작년 계획서.txt", SAME_LINE.encode("utf-8"))
        self.assertEqual(plan["src_name"], "작년 계획서.txt")
        self.assertTrue((self.dir / "eval_plan_src" / f"{self.pid}.txt").is_file())
        rows = evalplan_src.rule_rows(evalplan_src.src_text(self.dir, self.pid))
        ids = evalplan_src.import_rows(self.db, self.pid, rows)
        got = evalplan.areas(self.db, self.pid)
        self.assertEqual((len(ids), {a["filled"] for a in got}), (4, {"file"}))
        evalplan.save_area(self.db, ids[0], {"ratio": 25})          # 선생님이 고치면 표시 지움
        self.assertEqual(evalplan.get_area(self.db, ids[0])["filled"], "")
        # 다른 파일로 바꾸면 앞 파일은 없어짐
        evalplan_src.save_src(self.db, self.dir, self.pid, "양식.hwpx", b"PK\x03\x04")
        self.assertFalse((self.dir / "eval_plan_src" / f"{self.pid}.txt").exists())
        evalplan_src.forget_src(self.db, self.dir, self.pid)
        self.assertIsNone(evalplan_src.src_file(self.dir, self.pid))
        self.assertEqual({a["filled"] for a in evalplan.areas(self.db, self.pid)}, {""})

    def test_edit_after_approval_marks_plan_and_row(self):
        """12-10 가상 교사 정-마: 결재 끝 계획서를 고치면 '결재 뒤 고침' + 고친 줄 표시, 다시 결재 끝이면 표시 지움."""
        a = evalplan.add_area(self.db, self.pid, {"kind": "perf", "label": "수행 A", "ratio": 20})
        evalplan.save_plan(self.db, self.pid, {"status": "done"})
        evalplan.save_area(self.db, a["id"], {"ratio": 30})
        self.assertEqual(evalplan.get_area(self.db, a["id"])["filled"], "changed")
        self.assertEqual(evalplan._plan_row(self.db, self.pid)["status"], "changed")
        b = evalplan.add_area(self.db, self.pid, {"kind": "perf", "label": "수행 B", "ratio": 70})
        self.assertEqual(b["filled"], "changed")
        evalplan.save_plan(self.db, self.pid, {"status": "done"})
        self.assertEqual({x["filled"] for x in evalplan.areas(self.db, self.pid)}, {""})
        evalplan.save_plan(self.db, self.pid, {"note": "결시생 인정점"})   # 유의점만 고쳐도
        self.assertEqual(evalplan._plan_row(self.db, self.pid)["status"], "changed")
        evalplan.save_plan(self.db, self.pid, {"status": "draft"})
        evalplan.save_area(self.db, a["id"], {"ratio": 20})              # 작성 중이면 표시 없음
        self.assertEqual((evalplan._plan_row(self.db, self.pid)["status"], evalplan.get_area(self.db, a["id"])["filled"]), ("draft", ""))

    def test_bad_files(self):
        with self.assertRaises(SrcError):
            evalplan_src.save_src(self.db, self.dir, self.pid, "그림.png", b"x")
        with self.assertRaises(SrcError):
            evalplan_src.save_src(self.db, self.dir, self.pid, "빈.hwpx", b"")
        with self.assertRaises(SrcError):
            evalplan_src.src_text(self.dir, self.pid)   # 넣은 파일 없음

    def test_replace_blocked_when_eval_attached(self):
        from desk import evalwb
        a = evalplan.add_area(self.db, self.pid, {"kind": "perf", "label": "수행 A", "ratio": 50})
        rows = [{"kind": "written", "label": "지필 1차", "title": "중간고사", "ratio": 50}]
        evalplan_src.import_rows(self.db, self.pid, rows, replace=True)            # 평가가 없으면 바꿈
        self.assertEqual([x["title"] for x in evalplan.areas(self.db, self.pid)], ["중간고사"])
        a = evalplan.areas(self.db, self.pid)[0]
        evalwb.create_draft(self.db, "중간고사", None, None, "", a["id"], None)
        with self.assertRaises(SrcError):
            evalplan_src.import_rows(self.db, self.pid, rows, replace=True)
        evalplan_src.import_rows(self.db, self.pid, rows, how="ai")                # 아래에 더하기는 됨
        self.assertEqual([x["filled"] for x in evalplan.areas(self.db, self.pid)], ["file", "ai"])
        with self.assertRaises(SrcError):
            evalplan_src.import_rows(self.db, self.pid, [{"kind": "nope"}])
        with self.assertRaises(SrcError):
            evalplan_src.import_rows(self.db, self.pid, [])
        self.assertEqual(len(evalplan.areas(self.db, self.pid)), 2)               # 틀린 줄이 있으면 아무것도 안 넣음

    def test_ai_rows_uses_ai_ask(self):
        cfg = {"ai_enabled": False}
        with self.assertRaises(SrcError):
            evalplan_src.ai_rows(self.db, cfg, "글")
        cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234"}
        with patch("desk.ai.work_provider", return_value="cli"), patch("desk.ai.pick_model", return_value="m"), \
                patch("desk.ai.ask", return_value='{"areas":[{"kind":"perf","title":"발표","ratio":20}]}') as ask:
            rows = evalplan_src.ai_rows(self.db, cfg, "수행평가 발표 20")
        self.assertEqual(rows[0]["title"], "발표")
        self.assertIn("수행평가 발표 20", ask.call_args[0][2])

    def test_find_last_year(self):
        from desk import folderdoc
        self.assertEqual(evalplan_src.find_last_year(self.db, "/work", {"name": "통합과학1"}, 2027), [])   # 색인 없음
        folderdoc.ensure_schema(self.db)
        rows = [
            ("2026학년도/평가/2026 통합과학1 평가계획서.hwpx", 1),      # 작년 · 과목·낱말 맞음 → 첫째
            ("2026학년도/평가/통합과학 수행평가 계획.hwp", 1),         # 과목 뒤 숫자 없이도
            ("2026학년도/평가/2026 물리학 평가계획서.hwpx", 1),        # 다른 과목 → 안 나옴
            ("2026학년도/통합과학1 수업 자료.hwpx", 1),                # 평가계획 낱말 없음 → 안 나옴
            ("2024학년도/평가/2024 통합과학1 평가계획서.hwpx", 1),      # 너무 옛것 → 안 나옴
            ("오래된 문서/통합과학1 평가계획서.hwpx", 1),               # 오래된 문서 폴더 → 안 나옴
            ("2026학년도/평가/~$통합과학1 평가계획서.hwpx", 1),         # 임시 파일
        ]
        for path, _ in rows:
            self.db.execute("INSERT INTO folder_files(path, folder, mtime, summary) VALUES(?,?,?,?)", (path, str(Path("/work")), 1.7e9, ""))
        got = evalplan_src.find_last_year(self.db, "/work", {"name": "통합과학1", "grade": "1학년"}, 2027)
        self.assertEqual([f["name"] for f in got], ["2026 통합과학1 평가계획서.hwpx", "통합과학 수행평가 계획.hwp"])
        self.assertEqual(got[0]["year"], 2026)
        self.assertEqual([f["empty"] for f in got], [False, False])
        # 12-22 이름만 있고 내용이 이 PC 에 없는 파일은 뒤로, 표시
        self.db.execute("UPDATE folder_files SET error = '열지 못함 (Invalid argument)' WHERE path = ?", (rows[0][0],))
        got = evalplan_src.find_last_year(self.db, "/work", {"name": "통합과학1", "grade": "1학년"}, 2027)
        self.assertEqual([(f["name"], f["empty"]) for f in got], [("통합과학 수행평가 계획.hwp", False), ("2026 통합과학1 평가계획서.hwpx", True)])
        self.assertEqual(evalplan_src.find_last_year(self.db, "", {"name": "통합과학1"}, 2027), [])

    def test_find_newest_similar_first(self):
        """12-22 선생님 "비슷한 파일중 가장 최신을 우선 추천" — 진짜 폴더(하위 폴더·색인에 없는 파일 포함)."""
        import os
        root = self.dir / "work"
        def put(rel, mtime):
            p = root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("x", encoding="utf-8")
            os.utime(p, (mtime, mtime))
        put("2025학년도/협의회/2025학년도 1학기 물리학1 평가계획서(최종수정).hwp", 1.744e9)
        put("2025학년도/협의회/2025학년도 1학기 물리학1 평가계획서(수정).hwp", 1.748e9)
        put("2025학년도/평가/2025학년도 2학기 물리학1 평가계획서.hwp", 1.740e9)   # 고친 날은 앞이어도 학기가 뒤
        put("2026학년도/평가/2026학년도 2학기 물리학 실험 평가계획서.hwp", 1.78e9)
        put("2027/2027학년도 고급물리학 평가계획서.hwp", 1.79e9)                # 이름이 겹칠 뿐인 과목은 뒤로
        put("_중복격리/2026학년도 물리학1 평가계획서.hwp", 1.79e9)
        names = lambda: [(f["name"], f["empty"]) for f in evalplan_src.find_last_year(self.db, str(root), {"name": "물리학1"}, 2026)]   # noqa: E731
        self.assertEqual(names(), [("2025학년도 2학기 물리학1 평가계획서.hwp", False), ("2025학년도 1학기 물리학1 평가계획서(수정).hwp", False),
                                   ("2025학년도 1학기 물리학1 평가계획서(최종수정).hwp", False)])
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM folder_files")["n"], 5)   # 새로 찾은 것도 열 수 있게 색인에 (격리 폴더 빼고)
        # 물리학1 이 모두 이름만 있으면 내용 있는 비슷한 과목이 먼저, 이름만 있는 것은 뒤에
        self.db.execute("UPDATE folder_files SET error = '열지 못함 (Invalid argument)' WHERE path LIKE '%물리학1%'")
        self.assertFalse(names()[0][1])   # 지금 열리면 예전 오류 기록은 믿지 않음
        real = Path.open
        def broken(p, *a, **k):
            if "물리학1" in p.name:
                raise OSError(22, "Invalid argument")
            return real(p, *a, **k)
        with patch.object(Path, "open", broken):
            self.assertEqual([n for n, e in names() if not e], ["2026학년도 2학기 물리학 실험 평가계획서.hwp", "2027학년도 고급물리학 평가계획서.hwp"])
            self.assertEqual([e for _, e in names()], [False, False, True, True, True])

    def test_old_db_gets_columns(self):
        import sqlite3
        from desk.db import DB
        path = self.dir / "old.db"
        c = sqlite3.connect(path)
        c.execute("CREATE TABLE eval_plan (id INTEGER PRIMARY KEY, subject_id INTEGER, year INTEGER, term INTEGER, "
                  "status TEXT DEFAULT 'draft', note TEXT DEFAULT '', updated_at TEXT)")
        c.execute("CREATE TABLE eval_area (id INTEGER PRIMARY KEY, plan_id INTEGER, kind TEXT, label TEXT DEFAULT '', title TEXT DEFAULT '', "
                  "ratio REAL DEFAULT 0, when_text TEXT DEFAULT '', method TEXT DEFAULT '', owner TEXT DEFAULT 'me', "
                  "my_classes TEXT DEFAULT '', my_items TEXT DEFAULT '', teacher TEXT DEFAULT '', sort REAL DEFAULT 0)")
        c.commit()
        c.close()
        db = DB(path)
        self.assertIn("src_name", {r[1] for r in db.conn.execute("PRAGMA table_info(eval_plan)")})
        self.assertIn("filled", {r[1] for r in db.conn.execute("PRAGMA table_info(eval_area)")})
        db.close()


class SrcApiTests(test_server.ServerTests):
    def test_source_flow(self):
        s = self.req("POST", "/api/evalplan/subject", {"name": "통합과학1"})[1]
        pid = self.req("GET", f"/api/evalhome?subject={s['id']}&year=2027&term=1")[1]["plan"]["id"]
        b64 = base64.b64encode(SAME_LINE.encode("utf-8")).decode()
        st, r = self.req("POST", f"/api/evalplan/plan/{pid}/source", {"name": "작년.txt", "data": b64})
        self.assertEqual((st, r["plan"]["src_name"], len(r["rows"])), (200, "작년.txt", 4))
        self.assertEqual(self.req("POST", f"/api/evalplan/plan/{pid}/source", {"name": "a.txt", "data": "!!"})[0], 400)
        self.assertEqual(self.req("POST", f"/api/evalplan/plan/{pid}/source", {"name": "a.png", "data": b64})[0], 400)
        self.assertEqual(self.req("GET", f"/api/evalplan/plan/{pid}/lastyear"), (200, {"files": []}))   # 업무 폴더 없음
        st, raw = self.req("GET", f"/api/evalplan/plan/{pid}/source")
        self.assertEqual((st, raw), (200, SAME_LINE.encode("utf-8")))
        self.assertEqual(len(self.req("POST", f"/api/evalplan/plan/{pid}/source/rules")[1]["rows"]), 4)
        st, r2 = self.req("POST", f"/api/evalplan/plan/{pid}/import", {"rows": r["rows"][:2]})
        self.assertEqual((st, r2["added"]), (200, 2))
        h = self.req("GET", f"/api/evalhome?subject={s['id']}&year=2027&term=1")[1]
        self.assertEqual(([a["filled"] for a in h["areas"]], h["plan"]["src_name"]), (["file", "file"], "작년.txt"))
        self.assertEqual(self.req("POST", f"/api/evalplan/plan/{pid}/import", {"rows": r["rows"], "how": "x"})[0], 400)
        self.assertEqual(self.req("POST", f"/api/evalplan/plan/{pid}/source/ai")[0], 400)   # 시험 설정은 AI 꺼짐
        self.assertEqual(self.req("DELETE", f"/api/evalplan/plan/{pid}/source")[0], 200)
        self.assertEqual(self.req("GET", f"/api/evalplan/plan/{pid}/source")[0], 404)
        # 과목을 지우면 넣은 파일도 지움
        self.req("POST", f"/api/evalplan/plan/{pid}/source", {"name": "작년.txt", "data": b64})
        self.assertEqual(self.req("DELETE", f"/api/evalplan/subject/{s['id']}")[0], 200)
        self.assertIsNone(evalplan_src.src_file(self.app.config.data_dir, pid))


if __name__ == "__main__":
    unittest.main()
