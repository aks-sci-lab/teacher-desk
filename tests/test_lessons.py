"""수업 진도표 (R1, desk/lessons.py·desk/api/lessons.py) 시험. 학생 정보 없음, 가짜 시간표."""
import unittest

from desk import lessonpaste, lessons
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env


def fake_timetable(db):
    n = iter(range(100))
    lesson = lambda cls, subj, locked=False: {"id": f"L{next(n)}", "cls": cls, "subj": subj, "locked": locked}
    tt = {"days": ["월", "화", "수", "목", "금"], "slots": [],
          "teachers": [
              {"id": 0, "name": "정한결", "dept": "과학", "lessons": {
                  "0-1": lesson("2-1", "통합과학"), "0-2": lesson("2-3", "통합과학"), "1-1": lesson("203", "통합과학"),
                  "1-3": lesson("2-2", "과학탐구실험"), "2-5": lesson("2-1", "창체", True)}},
              {"id": 1, "name": "남", "dept": "", "lessons": {"0-1": lesson("1-1", "국어")}}]}
    db.set_meta("timetable", tt)
    db.set_meta("timetable_me", 0)


class LessonsCore(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        lessons.ensure_schema(self.db)

    def tearDown(self):
        self.env.close()

    def test_class_key(self):
        self.assertEqual(lessons.class_key("2학년 3반"), "2-3")
        self.assertEqual(lessons.class_key("203"), "2-3")
        self.assertEqual(lessons.class_key(" 물리 A "), "물리A")

    def test_parse_lines(self):
        rows = lessonpaste.parse_lines("Ⅰ. 물질의 규칙성\n1차시 우주 초기 원소\n2. 별의 진화\n\n# 2단원\n- 지구 시스템\n대단원\t1\t판 구조론")
        self.assertEqual(rows, [("Ⅰ. 물질의 규칙성", "우주 초기 원소"), ("Ⅰ. 물질의 규칙성", "별의 진화"),
                                ("2단원", "지구 시스템"), ("대단원", "판 구조론")])

    def test_sync_from_timetable_and_hidden(self):
        fake_timetable(self.db)
        cs = lessons.all_courses(self.db)
        self.assertEqual([(c["subj"], c["classes"]) for c in cs],
                         [("과학탐구실험", ["2-2"]), ("통합과학", ["2-1", "2-3"])])   # 잠긴 창체는 빠짐
        sci = next(c for c in cs if c["subj"] == "통합과학")
        lessons.update_course(self.db, sci["id"], classes=["2-1"])      # 2-3 을 뺌 → 다시 저절로 안 들어옴
        lessons.delete_course(self.db, cs[0]["id"])                     # 과목을 지움 → 다시 안 생김
        cs = lessons.all_courses(self.db)
        self.assertEqual([(c["subj"], c["classes"]) for c in cs], [("통합과학", ["2-1"])])

    def test_removed_class_keeps_marks(self):
        """반을 빼도 진도 체크는 안 지움: 안 보이다가 반을 다시 적으면 돌아옴 (12-24 점검)."""
        cid = lessons.add_course(self.db, "물리학", ["2-1", "2-3"])
        a, b = lessons.add_steps(self.db, cid, [("", "힘"), ("", "운동")])
        lessons.mark(self.db, cid, "2-3", b, day="2026-12-01")
        r = lessons.update_course(self.db, cid, classes=["2-1"])
        self.assertEqual(r, {"gone": {"2-3": 2}, "back": {}})
        c = lessons.course(self.db, cid)
        self.assertEqual((c["classes"], list(c["done"])), (["2-1"], ["2-1"]))      # 뺀 반은 화면·전자칠판에 안 나감
        saved = lessons.delete_step(self.db, b)                                     # 빼 둔 동안 차시를 지웠다 되돌려도 남음
        b, _ = lessons.restore_step(self.db, saved)
        r = lessons.update_course(self.db, cid, classes=["2-1", "2학년 3반"])
        self.assertEqual(r, {"gone": {}, "back": {"2-3": 2}})
        self.assertEqual(lessons.course(self.db, cid)["done"]["2-3"], {a: "2026-12-01", b: "2026-12-01"})
        self.assertEqual(lessons.update_course(self.db, cid, title="물리"), {"gone": {}, "back": {}})

    def test_paste_skips_table_head(self):
        rows = lessonpaste.parse_lines("단원\t차시\t수업 내용\nⅠ. 물질\t1\t원소의 생성\n\t2\t주기율표")
        self.assertEqual(rows, [("Ⅰ. 물질", "원소의 생성"), ("Ⅰ. 물질", "주기율표")])

    def test_paste_cells_with_line_breaks(self):
        # 엑셀에서 줄을 바꾼 칸은 따옴표로 감싸여 옴 → 한 차시로 (12-23 눌러 보기)
        rows = lessonpaste.parse_lines('Ⅰ. 물질\t1\t"원소의 생성\n(우주 초기)"\n\t2\t"""별""의 진화"\n\t3\t주기율표')
        self.assertEqual(rows, [("Ⅰ. 물질", "원소의 생성 (우주 초기)"), ("Ⅰ. 물질", '"별"의 진화'), ("Ⅰ. 물질", "주기율표")])

    def test_class_without_progress_has_no_skipped(self):
        cid = lessons.add_course(self.db, "통합과학", ["2-1", "2-3"])
        ids = lessons.add_steps(self.db, cid, [("1", "가"), ("1", "나"), ("2", "다")])
        lessons.mark(self.db, cid, "2-1", ids[0], day="2026-12-08")
        c = lessons.course(self.db, cid)
        self.assertEqual([c["skipped"].get(k, []) for k in ("2-1", "2-3")], [[], []])   # 아직 안 한 반은 '건너뜀'이 아님

    def test_progress_upto_and_undo(self):
        cid = lessons.add_course(self.db, "통합과학", ["2-1", "2-3"])
        ids = lessons.add_steps(self.db, cid, [("1", "가"), ("1", "나"), ("2", "다"), ("2", "라")])
        before = lessons.mark(self.db, cid, "2-1", ids[2], day="2026-12-08")
        self.assertEqual(before, {})
        c = lessons.course(self.db, cid)
        self.assertEqual(set(c["done"]["2-1"]), set(ids[:3]))
        self.assertEqual(c["next"], {"2-1": ids[3], "2-3": ids[0]})
        lessons.mark(self.db, cid, "2-1", ids[2])                       # 마지막 ✓ 다시 누름 → 한 칸 되돌림
        self.assertEqual(set(lessons.course(self.db, cid)["done"]["2-1"]), set(ids[:2]))
        lessons.mark(self.db, cid, "2-1", ids[3], mode="toggle")       # 건너뛰고 4차시만
        c = lessons.course(self.db, cid)
        self.assertEqual(c["next"]["2-1"], ids[2])                      # 12-10 정할 것 라: 안 한 차시 가운데 가장 앞이 다음
        self.assertEqual(c["skipped"]["2-1"], [ids[2]])
        lessons.set_done(self.db, cid, "2-1", before)                   # 되돌리기
        self.assertEqual(lessons.course(self.db, cid)["done"]["2-1"], {})
        with self.assertRaises(lessons.LessonError):
            lessons.mark(self.db, cid, "3-1", ids[0])

    def test_done_keeps_later_checks_and_never_unchecks(self):
        """'했어요' 단추: 뒤 차시 ✓ 를 지우지 않고, 이미 ✓ 면 풀지 않음 (12-24)."""
        cid = lessons.add_course(self.db, "통합과학", ["2-1"])
        ids = lessons.add_steps(self.db, cid, [("1", "가"), ("1", "나"), ("2", "다"), ("2", "라")])
        lessons.set_done(self.db, cid, "2-1", {ids[0]: "2026-12-01", ids[3]: "2026-12-04"})
        for _ in range(2):
            lessons.mark(self.db, cid, "2-1", ids[1], "done", day="2026-12-08")
            self.assertEqual(lessons.course(self.db, cid)["done"]["2-1"],
                             {ids[0]: "2026-12-01", ids[1]: "2026-12-08", ids[3]: "2026-12-04"})

    def test_steps_move_delete_restore(self):
        cid = lessons.add_course(self.db, "물리", ["2-1"])
        a, b, c = lessons.add_steps(self.db, cid, [("", "가"), ("", "나"), ("", "다")])
        lessons.move_step(self.db, c, a)
        self.assertEqual([s["title"] for s in lessons.course(self.db, cid)["steps"]], ["다", "가", "나"])
        lessons.add_link(self.db, a, "https://docs.google.com/presentation/d/abc/edit")
        lessons.mark(self.db, cid, "2-1", a, day="2026-12-01")
        saved = lessons.delete_step(self.db, a)
        self.assertEqual([s["title"] for s in lessons.course(self.db, cid)["steps"]], ["다", "나"])
        lessons.restore_step(self.db, saved)
        st = lessons.course(self.db, cid)["steps"]
        self.assertEqual([s["title"] for s in st], ["다", "가", "나"])
        self.assertEqual(st[1]["links"][0]["kind"], "slide")
        self.assertEqual(st[1]["links"][0]["title"], "구글 슬라이드")
        self.assertIn(st[1]["id"], lessons.course(self.db, cid)["done"]["2-1"])

    def test_rename_unit_together(self):
        """단원 첫 줄의 이름을 고치면 이어진 차시까지, [되돌리기]는 그 차시들만 (12-28 점검 37)."""
        units = lambda: [r["unit"] for r in self.db.query("SELECT unit FROM lesson_steps WHERE course_id = ? ORDER BY ord", (cid,))]   # noqa: E731
        cid = lessons.add_course(self.db, "가짜과목", ["1-1"])
        ids = lessons.add_steps(self.db, cid, [("힘", "가"), ("힘", "나"), ("열", "다"), ("힘", "라")])
        self.assertEqual(lessons.rename_unit(self.db, ids[0], " 힘과 운동 "), ids[:2])
        self.assertEqual(units(), ["힘과 운동", "힘과 운동", "열", "힘"])
        self.assertEqual(lessons.rename_unit(self.db, ids[0], "힘", [ids[0], ids[1], 9999]), ids[:2])
        self.assertEqual(units(), ["힘", "힘", "열", "힘"])

    def test_restore_keeps_folder_file(self):
        # 12-23 고침: 지웠다 되돌리면 업무 폴더 파일이 말없이 사라지던 것
        cid = lessons.add_course(self.db, "물리", [])
        (a,) = lessons.add_steps(self.db, cid, [("", "가")])
        lessons.add_file(self.db, a, "수업/물리/1차시.hwp")
        lessons.add_link(self.db, a, "https://youtu.be/xyz")
        saved = lessons.delete_step(self.db, a)
        sid, lost = lessons.restore_step(self.db, saved)
        links = lessons.course(self.db, cid)["steps"][0]["links"]
        self.assertEqual(([l["kind"] for l in links], [l["url"] for l in links][0], lost), (["file", "video"], "수업/물리/1차시.hwp", 0))
        saved = lessons.delete_step(self.db, sid)
        saved["links"].append({"kind": "file", "url": "../밖.hwp", "title": ""})   # 되살릴 수 없는 것은 세어 알려 줌
        self.assertEqual(lessons.restore_step(self.db, saved)[1], 1)

    def test_parse_lines_date_time_page_heads(self):
        # 12-23 검토: '교과서 쪽'·'날짜, 시간' 머리줄과 날짜 칸이 차시·단원으로 읽히던 것
        rows = lessonpaste.parse_lines("단원\t교과서 쪽\t차시 내용\n1. 물질\t12~15\t원자 모형\n"
                                   "날짜\t시간\t단원\t내용\n3/4\t2교시\t1. 물질\t분자\n3월 5일(수)\t9:00\t2. 힘\t뉴턴\n"
                                   "2026-03-06\tp.20\t2. 힘\t가속도")
        self.assertEqual(rows, [("1. 물질", "원자 모형"), ("1. 물질", "분자"), ("2. 힘", "뉴턴"), ("2. 힘", "가속도")])

    def test_paste_plan_tables(self):
        # 12-25 점검 36: '1주'·'3월'·기간·성취기준 번호 칸이 단원·차시가 되고 진짜 내용은 버려지던 것
        want = [("I. 힘과 운동", "등가속도 운동"), ("I. 힘과 운동", "뉴턴 법칙"), ("II. 전기", "전하")]
        for text in (
            "주\t단원\t학습 내용\n1주\tI. 힘과 운동\t등가속도 운동\n2주\t\t뉴턴 법칙\n3주\tII. 전기\t전하",
            "1주\t3.2~3.6\tI. 힘과 운동\t등가속도 운동\n2주\t3.9~3.13\t\t뉴턴 법칙\n3주\t3.16~3.20\tII. 전기\t전하",
            "월\t주\t기간\t대단원\t중단원\t성취기준\t학습 내용\t시수(누계)\t평가 방법\n"
            "3월\t1\t3/2(월)~3/6(금)\tI. 힘과 운동\t운동\t[12물리01-01]\t등가속도 운동\t4\t지필\n"
            "\t2\t3/9(월)~3/13(금)\t\t\t[12물리01-02], [12물리01-03]\t뉴턴 법칙\t8\t\n4월\t3\t\tII. 전기\t\t\t전하\t10\t\n합계\t\t\t\t\t\t\t10\t",
            "2026학년도 진도 계획\t\t\t\n주차\t단원\t\t수업 내용 및 활동\n\t대단원\t소단원\t\n"
            "1주차\tI. 힘과 운동\t운동\t등가속도 운동\n2주차\t\t힘\t뉴턴 법칙\n3주차\tII. 전기\t\t전하",
            "3월 1주\tI. 힘과 운동\t등가속도 운동\n3월 2주\tI. 힘과 운동\t뉴턴 법칙\n4월 1~2주\tII. 전기\t전하",
        ):
            self.assertEqual(lessonpaste.parse_lines(text), want, text)
        # 모르는 머리가 섞여도 머리줄은 차시가 아니고, 단원만 적힌 줄도 말없이 버리지 않음
        self.assertEqual(lessonpaste.parse_lines("주차\t학습 내용\t특이사항\t교과 역량\n1주차\t속도\t없음\t탐구"), [("", "속도")])
        self.assertEqual(lessonpaste.parse_lines("단원\t내용\n힘\t속도\n전기\t\n파동\t소리"), [("힘", "속도"), ("전기", ""), ("파동", "소리")])

    def test_paste_subject_and_phrase_heads(self):
        # 12-28 안티그래비티 점검 3: '과목'·'문구' 를 머리 글로 몰라 첫 줄이 차시로 들어감
        r = lessonpaste.read("과목\t교과 내용\t문구(예시)\n통합과학2(4)\t재난안전\t지진 대처 요령\n통합과학2(4)\t생활안전\t기호식품의 특성")
        self.assertEqual((r["rows"], [c["name"] for c in r["cols"]]), ([("", "재난안전"), ("", "생활안전")], ["과목", "교과 내용", "문구(예시)"]))

    def test_paste_columns_picked_by_teacher(self):
        text = "힘\t속도\t실험\n전기\t전하\t토론"
        r = lessonpaste.read(text)
        self.assertEqual((r["unit"], r["body"], [c["i"] for c in r["cols"]]), (0, 1, [0, 1, 2]))
        self.assertEqual(lessonpaste.parse_lines(text, {"unit": 1, "body": 2}), [("속도", "실험"), ("전하", "토론")])
        self.assertEqual(lessonpaste.parse_lines(text, {"unit": None, "body": 1}), [("", "속도"), ("", "전하")])
        self.assertEqual(lessonpaste.parse_lines(text, {"unit": 0, "body": 9}), r["rows"])        # 없는 칸이면 짐작한 대로
        self.assertEqual(lessonpaste.read("속도\n가속도")["cols"], [])

    def test_paste_table_split_into_lines(self):
        # 12-30: 칸마다 줄이 나뉘어 온 계획표에서 '12.31'·'목'·'09:00-12:30'·'1~4(4H)' 까지 차시가 되던 것
        days = [("12.31\n목", "Ⅱ. 역학\n속도 소개\n힘을 이용해 문제를 해결"), ("1.4\n월", "Ⅲ. 열\n분자 운동"), ("1.5\n화", "수행평가"), ("1.6\n수", "Ⅳ. 파동\n간섭,\n회절")]
        text = "\n".join(f"{d}\n09:00-12:30\n1~4(4H)\n{b}" for d, b in days)
        want = [("Ⅱ. 역학", "속도 소개 / 힘을 이용해 문제를 해결"), ("Ⅲ. 열", "분자 운동"), ("수행평가", ""), ("Ⅳ. 파동", "간섭, 회절")]
        head = "2026학년도 진도 계획\n날짜\n요일\n수업시간\n차시\n단원\n학습내용\n"
        self.assertEqual(lessonpaste.parse_lines(text), want)
        self.assertEqual(lessonpaste.parse_lines(head + text), want)
        bare = lambda t: t.replace("Ⅱ. ", "").replace("Ⅲ. ", "").replace("Ⅳ. ", "")      # 단원에 번호가 없는 표
        self.assertEqual(lessonpaste.parse_lines(head + bare(text)), [(bare(u), b) for u, b in want])
        # 시각·요일 칸이 합쳐져 첫 줄에만 있어도 날짜마다 한 수업
        self.assertEqual(lessonpaste.parse_lines("3.2\n월\n1교시\n속도\n3.3\n1교시\n가속도\n3.4\n1교시\n힘"), [("", "속도"), ("", "가속도"), ("", "힘")])
        # 단원이 맨 앞 칸이면 묶지 않고 날짜·요일 줄만 뺌
        self.assertEqual(lessonpaste.parse_lines("Ⅰ. 역학\n3.2\n월\n속도\n3.4\n수\n힘\nⅡ. 전기\n3.9\n월\n전하"),
                         [("Ⅰ. 역학", "속도"), ("Ⅰ. 역학", "힘"), ("Ⅱ. 전기", "전하")])

    def test_paste_plain_lines_stay(self):
        # 손으로 쓴 여러 줄 글은 예전 그대로: 한 줄에 차시 하나
        for text, want in (("금\n은\n구리\n수은", ["금", "은", "구리", "수은"]),
                           ("1차시 속도\n2차시 가속도\n힘과 운동\n평가\n활동", ["속도", "가속도", "힘과 운동", "평가", "활동"]),
                           ("3월 2일\n속도\n가속도\n3월 9일\n힘", ["3월 2일", "속도", "가속도", "3월 9일", "힘"])):
            self.assertEqual(lessonpaste.parse_lines(text), [("", w) for w in want])

    def test_paste_table_without_head_skips_time_and_hours(self):
        text = "12.31\t목\t09:00-12:30\t1~4(4H)\tⅡ. 역학\t속도 소개\n1.4\t월\t09:00-12:30\t5~8(4H)\tⅢ. 열\t분자 운동\n1.5\t화\t09:00-12:30\t9~12(4H)\t수행평가\t"
        self.assertEqual(lessonpaste.parse_lines(text), [("Ⅱ. 역학", "속도 소개"), ("Ⅲ. 열", "분자 운동"), ("수행평가", "")])

    def test_unpaste_keeps_other_steps_and_eval_spots(self):
        cid = lessons.add_course(self.db, "물리", ["2-1"])
        a = lessons.add_steps(self.db, cid, [("", "가"), ("", "나")])
        b = lessons.add_steps(self.db, cid, [("1주", "다"), ("2주", "라")])
        other = lessons.add_steps(self.db, lessons.add_course(self.db, "화학", []), [("", "마")])
        self.assertEqual(lessons.delete_steps(self.db, cid, b + other + [999]), 2)
        self.assertEqual([s["id"] for s in lessons.course(self.db, cid)["steps"]], a)

    def test_links_only_http(self):
        cid = lessons.add_course(self.db, "물리", [])
        (sid,) = lessons.add_steps(self.db, cid, [("", "가")])
        for bad in ("javascript:alert(1)", "file:///C:/a.hwp", "ftp://x", ""):
            with self.assertRaises(lessons.LessonError):
                lessons.add_link(self.db, sid, bad)
        lessons.add_link(self.db, sid, "https://youtu.be/xyz")
        with self.assertRaises(lessons.LessonError):
            lessons.add_link(self.db, sid, "https://youtu.be/xyz")

    def test_no_student_columns(self):
        """R3 에서 이 표 그대로 클라우드에 올리므로 학생 정보 칸이 없어야 함."""
        cols = set()
        for t in ("lesson_courses", "lesson_steps", "lesson_links", "lesson_done"):
            cols |= {r["name"] for r in self.db.query(f"PRAGMA table_info({t})")}
        self.assertFalse(cols & {"name", "number", "student", "students", "student_id"})


class LessonsApi(ApiBase):
    def test_need_tells_what_to_do_first(self):
        # [수업] 화면이 비었을 때 할 일: 시간표 파일 → 내 이름 → (없음)
        need = lambda: self.req("GET", "/api/lessons")[1]["need"]
        self.assertEqual(need(), "file")
        fake_timetable(self.env.db)
        self.env.db.set_meta("timetable_me", None)
        self.assertEqual(need(), "me")
        self.env.db.set_meta("timetable_me", 0)
        self.assertEqual(need(), "")

    def test_paste_preview_and_undo(self):
        cid = self.req("POST", "/api/lessons/courses", {"subj": "물리", "classes": ["2-1"]})[1]["id"]
        text = "주\t단원\t내용\n1주\t힘\t속도\n2주\t\t가속도"
        s, r = self.req("POST", "/api/lessons/paste", {"text": text})
        self.assertEqual((s, r["rows"], r["unit"], r["body"]), (200, [{"unit": "힘", "title": "속도"}, {"unit": "힘", "title": "가속도"}], 1, 2))
        self.assertEqual(self.req("GET", "/api/lessons")[1]["courses"][0]["steps"], [])          # 보기만 하고 넣지 않음
        ids = self.req("POST", f"/api/lessons/courses/{cid}/steps", {"text": text, "cols": {"unit": None, "body": 1}})[1]["ids"]
        self.assertEqual(self.req("GET", "/api/lessons")[1]["courses"][0]["steps"][0]["title"], "힘")
        self.assertEqual(self.req("POST", f"/api/lessons/courses/{cid}/unpaste", {"ids": ids})[1], {"removed": len(ids)})
        self.assertEqual(self.req("GET", "/api/lessons")[1]["courses"][0]["steps"], [])
        self.assertEqual(self.req("POST", f"/api/lessons/courses/{cid}/unpaste", {"ids": "x"})[0], 400)
        self.assertEqual(self.req("POST", "/api/lessons/paste", {"text": 3})[0], 400)

    def test_flow(self):
        fake_timetable(self.env.db)
        s, r = self.req("GET", "/api/lessons")
        self.assertEqual(s, 200)
        sci = next(c for c in r["courses"] if c["subj"] == "통합과학")
        s, r = self.req("POST", f"/api/lessons/courses/{sci['id']}/steps", {"text": "# 1단원\n원소\n별"})
        self.assertEqual(s, 200)
        a, b = r["ids"]
        s, r = self.req("POST", f"/api/lessons/steps/{a}/links", {"url": "https://drive.google.com/file/d/1/view"})
        self.assertEqual(s, 200)
        s, r = self.req("POST", f"/api/lessons/steps/{a}/links", {"url": "javascript:1"})
        self.assertEqual(s, 400)
        s, r = self.req("POST", "/api/lessons/mark", {"course": sci["id"], "cls": "2-3", "step": a})
        self.assertEqual((s, r["before"]), (200, {}))
        s, r = self.req("GET", "/api/lessons/slots")
        self.assertEqual(r["slots"]["통합과학|2-3"]["no"], 2)
        self.assertEqual(r["slots"]["통합과학|2-1"]["no"], 1)
        s, r = self.req("POST", "/api/lessons/undo", {"course": sci["id"], "cls": "2-3", "done": {}})
        self.assertEqual(s, 200)
        s, r = self.req("DELETE", f"/api/lessons/steps/{b}")
        s, r = self.req("POST", "/api/lessons/steps/restore", {"saved": r["saved"]})
        self.assertEqual(s, 200)
        s, r = self.req("POST", "/api/lessons/courses", {"subj": "통합과학", "classes": []})
        self.assertEqual(s, 400)



class LessonTelegram(unittest.TestCase):
    """R4 텔레그램 '3반 진도': 반별 다음 차시·자료 이름만(주소·학생 정보 없음)."""

    def setUp(self):
        from desk.telegram import Bot
        from tests.fake_telegram import FakeTelegram
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        from tests.test_telegram_more import CHAT
        self.env.db.set_meta("telegram_chat_id", CHAT)
        fake_timetable(self.env.db)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def test_intent(self):
        from desk import assist
        yes = {"진도": "", "/progress": "", "/progress 2-3": "2-3", "2-3 진도": "2-3", "3반 진도": "3",
               "3반 진도 어디까지 나갔어?": "3", "2학년 3반 진도표": "2-3", "수업 진도 알려줘": ""}
        for text, cls in yes.items():
            self.assertEqual(assist.timetable_intent(text), ("progress", {"cls": cls}), text)
        for text in ("진도 계획 짜 줘", "진도표 만들어 줘", "2-3 시간표"):
            self.assertNotEqual((assist.timetable_intent(text) or ("",))[0], "progress", text)

    def test_reply(self):
        from desk.tg.common import BOT_MENU, HELP, SUBMENUS
        from tests.test_telegram_more import msg
        db = self.env.db
        sci = next(c for c in lessons.all_courses(db) if c["subj"] == "통합과학")
        a, b = lessons.add_steps(db, sci["id"], [("1", "원소"), ("1", "별")])
        lessons.add_link(db, b, "https://docs.google.com/presentation/d/secret123/edit", "별 슬라이드")
        lessons.mark(db, sci["id"], "2-3", a)
        out = self.bot.handle_update(msg("3반 진도"))
        self.assertIn("2-3", out)
        self.assertIn("다음 2차시 별", out)
        self.assertIn("별 슬라이드", out)
        self.assertNotIn("secret123", out)                       # 자료 주소는 안 보냄
        self.assertNotIn("2-1", out)
        self.assertIn("2-1", self.bot.handle_update(msg("진도")))
        self.assertIn("진도표가 없습니다", self.bot.handle_update(msg("9-9 진도")))
        self.assertIn("progress", [c["command"] for c in BOT_MENU])
        self.assertIn("progress", [x for _, rows in SUBMENUS.values() for row in rows for _, x in row])
        self.assertIn("3반 진도", HELP)

class LessonBoard(unittest.TestCase):
    """R3 전자칠판: 비밀 링크 문서에 진도표(학생 정보 없음)를 올리고, 칠판 체크를 읽어 반영·지움."""

    def setUp(self):
        from desk import evalcloud as ec
        from tests.fake_firebase import FakeFirebase
        self.env = Env()
        self.fake = FakeFirebase()
        self.env.config.values.update(self.fake.config_values())
        self.env.config.values["pass_page_url"] = "https://example.test/teacher-desk/"
        self.ec = ec.EvalCloud(self.env.db, self.env.config)
        self.ec.sign_in("t@school.kr", "pw-123456", create=True)
        fake_timetable(self.env.db)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def _check_marks_are_states(self, lb, cid, ids):
        """칠판 체크는 뒤집기가 아니라 정한 상태: 두 기기에서 같이 ✓ 해도 안 풀리고, 앞 줄을 눌러도 뒤가 안 지워짐 (12-24)."""
        from desk.evalcloud import enc
        db, key, (a, b, c) = self.env.db, lb.key(self.env.db), ids

        def board(*marks):
            for n, (s, m) in enumerate(marks):
                self.fake.docs[f"boards/{key}/marks/z{n}"] = {"c": enc(cid), "k": enc("2-1"), "s": enc(s), "m": enc(m), "at": enc(n + 1)}
            lb.sync(db, self.ec)
            return lessons.course(db, cid)["done"]["2-1"]
        lessons.mark(db, cid, "2-1", b, "done", day="2026-12-01")               # PC 에서 먼저 ✓
        want = {a: "2026-12-01", b: "2026-12-01"}
        self.assertEqual(board((b, "upto")), want)
        self.assertEqual(set(board((c, "toggle"))), {a, b, c})
        self.assertEqual(set(board((a, "upto"), (a, "upto"))), {a, b, c})
        self.assertEqual(set(board((-b, "toggle"), (-c, "toggle"), (-c, "toggle"))), {a})
        self.assertEqual(board((b, "toggle")), want)                            # 되돌리면 원래 날짜로

    def test_start_sync_stop(self):
        import json as _j
        from desk import lessonboard as lb
        from desk.evalcloud import enc
        db = self.env.db
        sci = next(c for c in lessons.all_courses(db) if c["subj"] == "통합과학")
        a, b, c = lessons.add_steps(db, sci["id"], [("1", "원소"), ("1", "별"), ("2", "지구")])
        lessons.add_link(db, a, "https://docs.google.com/presentation/d/x/edit", "슬라이드")
        lb.start(db, self.ec)
        key = lb.key(db)
        self.assertEqual(len(key), 24)
        self.assertIn(f"/board/#p=td-eval-test&k=KEY&b={key}", lb.url(db, self.env.config))
        doc = self.ec.get(f"boards/{key}")
        snap = _j.loads(doc["snap"])
        self.assertEqual({s["cls"] for s in snap["slots"]}, {"2-1", "2-2", "2-3"})          # 잠긴 창체는 빠짐
        self.assertNotRegex(doc["snap"], "name|number|student")                              # 학생 정보 칸 없음
        self.assertFalse(lb.push(db, self.ec))                                               # 안 바뀌면 안 올림
        # 칠판이 남긴 체크 두 개(하나는 없는 차시)
        for mid, s in (("m1", b), ("m2", 99999)):
            self.fake.docs[f"boards/{key}/marks/{mid}"] = {"c": enc(sci["id"]), "k": enc("2-3"), "s": enc(s), "m": enc("upto"), "at": enc(1)}
        r = lb.sync(db, self.ec)
        self.assertEqual((r["pulled"], r["pushed"]), (1, True))
        self.assertEqual(set(lessons.course(db, sci["id"])["done"]["2-3"]), {a, b})
        self.assertEqual(self.ec.list(f"boards/{key}/marks"), [])
        self._check_marks_are_states(lb, sci["id"], (a, b, c))
        lb.start(db, self.ec)                                                                # 새 링크 → 옛 문서 지움
        self.assertIsNone(self.ec.get(f"boards/{key}"))
        new = lb.key(db)
        lb.stop(db, self.ec)
        self.assertIsNone(self.ec.get(f"boards/{new}"))
        self.assertIsNone(lb.url(db, self.env.config))

    def test_pair_code(self):
        """칠판엔 카메라가 없으니 짧은 주소 + 6자리 번호(10분)로 연결: 번호 문서엔 칠판 열쇠만, 다시 만들면 옛 번호 지움."""
        from desk import lessonboard as lb
        db = self.env.db
        with self.assertRaises(lb.BoardError):
            lb.pair(db, self.ec)                                   # 링크 먼저
        lb.start(db, self.ec)
        p = lb.pair(db, self.ec, now=1000)
        self.assertRegex(p["code"], r"^\d{6}$")
        self.assertEqual(p["left"], 600)
        doc = self.ec.get(f"pairs/{p['code']}")
        self.assertEqual(set(doc) - {"id", "_updated"}, {"b", "exp"})
        self.assertEqual(doc["b"], lb.key(db))
        self.assertIsNone(lb.pair_info(db, now=1601))              # 10분 지남
        q = lb.pair(db, self.ec)
        if q["code"] != p["code"]:
            self.assertIsNone(self.ec.get(f"pairs/{p['code']}"))
        self.assertTrue(lb.short_url().endswith(".web.app/b"))
        lb.stop(db, self.ec)
        self.assertIsNone(self.ec.get(f"pairs/{q['code']}"))
        self.assertIsNone(lb.pair_info(db))

    def test_phone_scan(self):
        """칠판 QR 을 휴대폰으로 찍기(12-15): 연결된 선생님 텔레그램에서 온 /start bd<16글자> 만 칠판 열쇠를 2분 둠."""
        from desk import lessonboard as lb
        from desk.telegram import Bot
        from tests.fake_telegram import FakeTelegram
        from tests.test_telegram_more import CHAT, msg
        db = self.env.db
        tg = FakeTelegram()
        self.addCleanup(tg.close)
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=tg.base)
        bot = Bot(db, self.env.config, self.env.collector)
        bot.sync = True
        code = "Ab3dEf6hIj9kLm2N"
        self.assertIsNone(bot.handle_update(msg(f"/start bd{code}")))               # 텔레그램 연결 전: 답 없음
        db.set_meta("telegram_chat_id", CHAT)
        out = bot.handle_update(msg(f"/start bd{code}"))
        self.assertIn("열 수 없어요", out)                                           # 데스크가 칠판 기능을 안 줌
        bot.lessonboard, bot.evalcloud = lb.BoardSync(db, self.ec), self.ec
        bot.remember_bot_name()                                                       # 봇 이름 기억 + 칠판용으로 올림
        self.assertEqual(self.ec.get("boardinfo/tg")["bot"], "td_test_bot")
        self.assertIsNone(bot.handle_update(msg(f"/start bd{code}", chat=CHAT + 1)))  # 다른 사람: 답 없음
        self.assertIsNone(self.ec.get(f"pairs/{code}"))
        self.assertIn("열지 못했어요", bot.handle_update(msg("/start bdshort")))
        self.assertIn("✅", bot.handle_update(msg(f"/start bd{code}")))              # 링크가 없으면 새로 만들고 엶
        doc = self.ec.get(f"pairs/{code}")
        self.assertEqual(doc["b"], lb.key(db))
        self.assertEqual(set(doc) - {"id", "_updated"}, {"b", "exp"})
        db.set_meta(lb.META_SCAN, {"code": code, "exp": 1})                         # 2분 지남 → 맞추기 때 지움
        lb.sync(db, self.ec)
        self.assertIsNone(self.ec.get(f"pairs/{code}"))
        db.set_meta("telegram_chat_id", None)                                         # 텔레그램 연결 끊음 → 봇 이름 지움
        self.assertTrue(lb.publish_bot(db, self.ec))
        self.assertIsNone(self.ec.get("boardinfo/tg"))
        self.assertFalse(lb.publish_bot(db, self.ec))

    def test_needs_cloud(self):
        from desk import lessonboard as lb
        self.ec.sign_out()
        with self.assertRaises(lb.BoardError):
            lb.start(self.env.db, self.ec)


class LessonFiles(unittest.TestCase):
    """R5 차시에 업무 폴더 파일 붙이기: 파일은 그대로, 자리(상대 경로)만. 칠판에는 이름만."""

    def setUp(self):
        self.env = Env()
        fake_timetable(self.env.db)

    def tearDown(self):
        self.env.close()

    def test_add_file_and_board_shows_name_only(self):
        from desk import lessonboard
        db = self.env.db
        sci = next(c for c in lessons.all_courses(db) if c["subj"] == "통합과학")
        (a,) = lessons.add_steps(db, sci["id"], [("1", "원소")])
        lid = lessons.add_file(db, a, "수업\\통합과학\\1차시 원소.hwp")
        link = lessons.course(db, sci["id"])["steps"][0]["links"][0]
        self.assertEqual((link["kind"], link["url"], link["title"]), ("file", "수업/통합과학/1차시 원소.hwp", "1차시 원소.hwp"))
        for bad in ("C:/Users/x.hwp", "/etc/passwd", "수업/../../x.hwp", ""):
            with self.assertRaises(lessons.LessonError, msg=bad):
                lessons.add_file(db, a, bad)
        with self.assertRaises(lessons.LessonError):
            lessons.add_file(db, a, "수업/통합과학/1차시 원소.hwp")            # 같은 파일 두 번
        snap = lessonboard.snapshot(db)
        board_link = snap["courses"][0]["steps"][0]["links"][0] if snap["courses"][0]["steps"] else \
            next(c for c in snap["courses"] if c["steps"])["steps"][0]["links"][0]
        self.assertEqual(board_link["url"], "")                                  # 칠판엔 자리(경로) 안 올림
        r = lessons.delete_link(db, lid)
        self.assertEqual(r["kind"], "file")



class LessonDrive(ApiBase):
    """R2 드라이브 고르기: 작은 창만 구글 스크립트 허용, 고른 파일은 고른 자료 칸 → 차시."""

    def test_pick_place_drop(self):
        from desk import lessondrive
        db = self.env.db
        cid = lessons.add_course(db, "물리", ["2-1"])
        a, b = lessons.add_steps(db, cid, [("", "가"), ("", "나")])
        files = [{"title": "1차시 슬라이드", "url": "https://docs.google.com/presentation/d/x/edit"},
                 {"title": "나쁨", "url": "javascript:1"}, {"title": "활동지", "url": "https://docs.google.com/document/d/y/edit"}]
        s, r = self.req("POST", f"/api/lessons/courses/{cid}/picked", {"files": files})
        self.assertEqual((s, r["added"]), (200, 2))
        s, r = self.req("POST", f"/api/lessons/courses/{cid}/picked", {"files": files[:1]})   # 같은 주소는 한 번만
        self.assertEqual(r["added"], 0)
        s, r = self.req("GET", "/api/lessons")
        c = next(x for x in r["courses"] if x["id"] == cid)
        self.assertEqual([f["kind"] for f in c["inbox"]], ["slide", "doc"])
        self.assertTrue(r["drive"])                        # 선생님 구글 열쇠가 기본값
        s, _ = self.req("POST", f"/api/lessons/inbox/{c['inbox'][0]['id']}/place", {"step": b})
        self.assertEqual(s, 200)
        self.assertEqual(lessons.course(db, cid)["steps"][1]["links"][0]["title"], "1차시 슬라이드")
        s, r = self.req("DELETE", f"/api/lessons/inbox/{c['inbox'][1]['id']}")
        self.assertEqual(lessondrive.inbox(db, cid), [])
        s, r = self.req("POST", f"/api/lessons/courses/{cid}/picked", {"files": files[2:], "step": a})   # 차시에서 열면 바로
        self.assertEqual(lessons.course(db, cid)["steps"][0]["links"][0]["kind"], "doc")

    def test_pick_window_csp(self):
        import http.client
        self.env.config.values["lesson_drive_client_id"] = "1-abc.apps.googleusercontent.com"
        self.env.config.values["lesson_drive_api_key"] = "AIzaFAKE"
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", "/drivepick/?course=1", headers={"Host": f"127.0.0.1:{self.port}"})
        r = c.getresponse()
        html = r.read().decode("utf-8")
        csp = r.getheader("Content-Security-Policy")
        self.assertEqual(r.status, 200)
        self.assertIn("https://apis.google.com", csp)
        self.assertIn("frame-ancestors 'none'", csp)
        self.assertNotIn("unsafe-inline' https://apis", csp)
        self.assertIn(self.app.token, html)
        self.assertIn("1-abc.apps.googleusercontent.com", html)
        self.assertNotIn("<script>", html)                  # 인라인 스크립트 없음
        c.request("GET", "/", headers={"Host": f"127.0.0.1:{self.port}"})
        r = c.getresponse()
        r.read()
        self.assertNotIn("apis.google.com", r.getheader("Content-Security-Policy"))   # 데스크 화면은 그대로
        c.close()

    def test_default_keys(self):
        """선생님 구글 프로젝트 열쇠가 기본값으로 들어 있음(공개 값) — 클라이언트 번호 앞자리 = 프로젝트 번호."""
        from desk import lessondrive
        self.assertTrue(lessondrive.ready({}))
        i = lessondrive.ids({})
        self.assertTrue(i["client_id"].startswith(lessondrive.APP_ID + "-"))
        self.assertTrue(i["client_id"].endswith(".apps.googleusercontent.com"))
        self.assertRegex(i["api_key"], r"^AIza[0-9A-Za-z_-]{35}$")


if __name__ == "__main__":
    unittest.main()
