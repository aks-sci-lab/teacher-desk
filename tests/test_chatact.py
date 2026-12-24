"""AI 채팅창 확장 (0.6.38): 일 시키기 알아듣기(규칙)·쿨메신저 확인 뒤 보내기·대화 저장·업무자료 AI 에 맞춘 참고량."""
import unittest
from datetime import date, datetime
from unittest.mock import patch

from desk import chatact, coolsend, sidechat
from tests import test_server as _ts

T = date(2026, 12, 1)   # 화요일


class FakeDB:
    def students(self):
        return [{"number": 7, "name": "김가온"}, {"number": 3, "name": "이서연"}]

    def query(self, *a):
        return []

    def one(self, *a):
        return None

    def get_meta(self, *a, **k):
        return None


def plan(text, item=None):
    return chatact.plan(FakeDB(), {"grade": "2"}, text, T, item=item)


class PlanTests(unittest.TestCase):
    def test_questions_go_to_ai(self):
        for text in ("일정 어떻게 넣어?", "이 화면 세 줄로 요약해 줘", "이번 주 마감 일정만 뽑아 줘", "이 공문에서 내가 할 일은?",
                     "협의회 회의록 양식 찾아줘", "쪽지 왔어?", "결석계 쓰는 방법 알려줘"):
            self.assertIsNone(plan(text), text)

    def test_event(self):
        p = plan("내일 3시 교과협의회 달력에 추가해 줘")
        self.assertEqual((p["kind"], p["date"], p["time"], p["text"], p["event_kind"], p["category"]),
                         ("event", "2026-12-02", "15:00", "교과협의회", "event", "회의"))
        p = plan("다음 주 금요일까지 수행평가 성적 제출 마감 등록")
        self.assertEqual((p["date"], p["event_kind"], p["text"]), ("2026-12-11", "deadline", "수행평가 성적 제출"))
        p = plan("12/5 학년 협의회 일정 넣어줘")
        self.assertIn("토요일입니다.", p["warn"])
        self.assertIn("날짜", plan("학년 협의회 일정 넣어줘")["warn"][0])

    def test_time_colon_and_missing_date(self):
        """리뷰 반영: '15:00' 의 ':' 를 내용 구분으로 자르지 않음, 날짜 없는 결석계도 카드로."""
        p = plan("내일 15:00 협의회 일정 넣어 줘")
        self.assertEqual((p["kind"], p["date"], p["time"]), ("event", "2026-12-02", "15:00"))
        self.assertEqual(plan("내일 할 일 추가: 15:30 상담")["text"], "15:30 상담")
        p = plan("7번 병결 결석계 써줘")
        self.assertEqual((p["kind"], p["start_date"], p["end_date"]), ("absence", "2026-12-01", "2026-12-01"))
        self.assertIn("날짜를 말하지 않아 오늘로 넣었습니다. 다른 날이면 시작·끝 칸에서 고쳐 주세요.", p["warn"])

    def test_todo(self):
        self.assertEqual(plan("할 일에 생기부 점검 추가해줘")["text"], "생기부 점검")
        p = plan("내일 할 일 추가: 상담 일지 정리")
        self.assertEqual((p["kind"], p["text"], p["date"]), ("todo", "상담 일지 정리", "2026-12-02"))

    def test_cool_memo_and_reply(self):
        p = plan('김철수 선생님께 "내일 회의 3시로 바뀌었습니다" 쪽지 보내줘')
        self.assertEqual((p["kind"], p["to"], p["body"], p["reply_to"]), ("cool", "김철수", "내일 회의 3시로 바뀌었습니다", None))
        self.assertEqual(plan("박영희에게 내일 회의 3시로 바뀌었다고 쪽지 보내 줘")["body"], "내일 회의 3시로 바뀌었다.")
        self.assertEqual(plan("쪽지 김철수 내일 회의 몇 시예요")["to"], "김철수")   # 텔레그램 모양
        g = plan('교육연구부 선생님들께 "협의회는 3시입니다" 쪽지 보내 줘')   # 12-10 점검 부장 고-8
        self.assertEqual(g["to"], "교육연구부")
        self.assertTrue(g["group"])
        self.assertFalse(plan('김철수 선생님께 "안녕" 쪽지 보내 줘').get("group"))
        item = {"id": 5, "source": "cool", "title": "회의 안내", "body": "내용\n(보낸 사람: 민서현(민서현))"}
        p = plan("답장 보내줘: 확인했습니다", item)
        self.assertEqual((p["to"], p["title"], p["body"], p["reply_to"]), ("민서현", "RE: 회의 안내", "확인했습니다", 5))
        self.assertTrue(plan("답장 보내줘: 확인했습니다")["warn"])   # 연 쪽지가 없으면 받는 사람을 채우라고

    def test_absence(self):
        p = plan("7번 병결 결석계 써줘 11/30~12/1")
        self.assertEqual((p["kind"], p["student_number"], p["student_name"], p["absence_type"], p["start_date"], p["end_date"]),
                         ("absence", 7, "김가온", "질병", "2026-11-30", "2026-12-01"))
        self.assertEqual(p["warn"], ["출석부에는 11/30 7번 결석 표시가 없습니다. 그대로 쓰면 저장할 때 출석부에도 결석으로 적힙니다."])
        p = plan("이서연 어제 결석계 작성해 줘")
        self.assertEqual((p["student_number"], p["start_date"]), (3, "2026-11-30"))
        self.assertIn("결석 종류를 골라 주세요.", p["warn"])

    def test_absence_short_order(self):
        """12-11 선생님 '20번 병결 결석계': 끝말 없는 짧은 지시도 카드로, 날짜는 오늘, 출석부와 달라도 막지 않고 한 줄 알림."""
        for text in ("7번 병결 결석계", "7번 병결", "김가온 질병 결석계", "7번 결석계"):
            p = plan(text)
            self.assertEqual((p["kind"], p["student_number"], p["student_name"], p["start_date"]),
                             ("absence", 7, "김가온", "2026-12-01"), text)
            self.assertTrue(any("출석부에는 12/1 7번 결석 표시가 없습니다" in w for w in p["warn"]), text)
        self.assertEqual(plan("7번 병결 결석계")["absence_type"], "질병")
        self.assertEqual(plan("3번 인정결 12/2")["absence_type"], "출석인정")
        # 묻는 말·목록·번호 없는 말은 지금처럼 AI 로
        for text in ("7번 결석계 썼어?", "병결 결석계 양식 어디 있어", "결석계 목록", "7번 결석 며칠이야", "병결 결석계"):
            self.assertIsNone(plan(text), text)

    def test_absence_matches_register_no_note(self):
        class Absent(FakeDB):
            def query(self, sql, *a):
                if "FROM absences" in sql:
                    return [{"id": 1, "student_number": 7, "student_name": "김가온",
                             "start_date": "2026-12-01", "end_date": "2026-12-01"}]
                return []
        p = chatact.plan(Absent(), {"grade": "2"}, "7번 병결 결석계", T)
        self.assertEqual(p["kind"], "absence")
        self.assertFalse(any("출석부" in w for w in p["warn"]))

    def test_pass_opens_form_with_values(self):
        p = plan("7번 조퇴 1시 30분")
        self.assertEqual((p["kind"], p["pass_kind"], p["student_name"], p["time_out"]), ("pass", "early", "김가온", "13:30"))
        p = plan("3번 외출증 끊어줘 2시 3시")
        self.assertEqual((p["pass_kind"], p["time_out"], p["time_return"]), ("out", "14:00", "15:00"))
        self.assertEqual(plan("조퇴 7 13:30")["student_name"], "김가온")

    def test_tidyrules_plan(self):
        p = plan("정리 규칙: 평가 폴더에 상담 파일이 섞여서 마음에 안 들어")
        self.assertEqual(p["kind"], "tidyrules")
        self.assertIn("상담 파일", p["text"])
        self.assertIsNone(plan("정리 규칙이 뭐야?"))        # 묻는 말은 AI 답으로

    def test_fileorg_doc_open(self):
        tidy = {"kind": "open", "view": "tidy", "label": "🧹 정리"}   # F-c: 정하는 법 하나 — 정리 기다리는 파일 팝업
        self.assertEqual(plan("파일 정리해줘"), tidy)
        self.assertEqual(plan("업무 폴더 월별로 정리해 줘"), tidy)   # F2 ②: 종류·연월·주제 나누기는 숨김
        self.assertEqual(plan("협의회 회의록 써줘")["task"], "협의회 회의록")
        self.assertEqual(plan("출석부 열어줘"), {"kind": "open", "view": "attendance", "label": "출결"})
        for text in ("진도표 열어 줘", "수업 화면 열어 줘", "수업 메뉴로 가 줘"):   # 12-24 왼쪽 메뉴 [수업]
            self.assertEqual(plan(text), {"kind": "open", "view": "lessons", "label": "수업"}, text)
        self.assertIsNone(plan("3반 진도 보여 줘"))   # 진도를 묻는 말은 지금처럼 바로 답
        self.assertIsNone(plan("출석부 열어서 7번 학생 결석 며칠인지 세어 줘"))   # 긴 말은 화면 열기가 아님


class CoolPicksTests(unittest.TestCase):
    def test_take_once_and_give_back(self):
        picks = chatact.CoolPicks()
        token = picks.put([{"label": "(김철수)", "dept": "교무", "name": "김철수"}])
        self.assertEqual(picks.take(token, 1), (None, None))   # 없는 번호 → 꺼내지 않음… 하지만 한 번 꺼낸 셈
        token = picks.put([{"label": "(김철수)", "dept": "교무", "name": "김철수"}])
        person, got = picks.take(token, 0)
        self.assertEqual(person["dept"], "교무")
        self.assertEqual(picks.take(token, 0), (None, None))   # 두 번 보내지 않음
        picks.give_back(token, got)
        self.assertEqual(picks.take(token, 0)[0]["dept"], "교무")


class LimitsTests(unittest.TestCase):
    def test_local_vs_cli(self):
        local = sidechat.limits({"ai_work_provider": "local"})
        cli = sidechat.limits({"ai_work_provider": "claude_cli"})
        self.assertEqual((local["turns"], local["files"]), (6, 5))
        self.assertGreater(cli["folder_chars"], local["folder_chars"])
        self.assertGreater(cli["screen"], local["screen"])
        prompt = sidechat.build_prompt("질문", screen="가" * 20000, history=[{"q": str(i), "a": ""} for i in range(12)], lim=cli)
        self.assertIn("교사: 11", prompt)
        self.assertNotIn("교사: 1\n", prompt)   # CLI 도 최근 10번까지만
        self.assertLess(len(prompt), cli["screen"] + 2000)


class ChatApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)
    req = _ts.ServerTests.req

    def test_plan_api(self):
        status, r = self.req("POST", "/api/ai/chat/plan", {"question": "내일 학년 협의회 일정 넣어 줘"})
        self.assertEqual(status, 200)
        self.assertEqual(r["plan"]["kind"], "event")
        self.assertEqual(self.req("POST", "/api/ai/chat/plan", {"question": "이 화면 요약해 줘"})[1], {"match": False})
        self.assertEqual(self.req("POST", "/api/ai/chat/plan", {"question": "x", "item_id": "1"})[0], 400)
        status, r = self.req("POST", "/api/ai/chat/plan", {"question": "2-3 시간표"})
        self.assertEqual(status, 200)
        self.assertIn("시간표", r["answer"])   # 읽기 명령은 AI 없이 바로 답

    def test_cool_send_needs_pick_and_sends_once(self):
        person = {"label": "(김철수)8661(교무)", "dept": "교무", "name": "김철수"}
        with patch("desk.server.os.name", "nt"), patch("desk.coolsend.find_people", return_value=[person]):
            status, r = self.req("POST", "/api/cool/people", {"name": "김철수"})
        self.assertEqual(status, 200)
        self.assertEqual(r["people"], [{"name": "김철수", "dept": "교무"}])
        token = r["token"]
        with patch("desk.coolsend.send", side_effect=coolsend.Locked("PC 화면이 잠겨 있습니다")):
            status, r = self.req("POST", "/api/cool/send", {"token": token, "person": 0, "title": "t", "body": "내용"})
        self.assertEqual(status, 409)   # 아무것도 누르지 않음 → 다시 누를 수 있음
        restarts = []
        with patch("desk.coolsend.send", side_effect=coolsend.A11yOff(coolsend.A11Y_TEXT)), \
                patch("desk.api.messenger.RESTART", lambda: restarts.append(1) or (False, "쓰기 창이 열려 있음")):
            status, r = self.req("POST", "/api/cool/send", {"token": token, "person": 0, "title": "t", "body": "내용"})
        # 0.6.125 쿨메신저 접근성 꺼짐 → 0.6.173 묻지 않고 다시 켜 봄, 안 되면 423 (화면 [🔄 쿨메신저 다시 켜기], 같은 카드로 다시 보냄)
        self.assertEqual(status, 423)
        self.assertEqual(restarts, [1])
        self.assertIn("다시 켜", r["error"])
        with patch("desk.coolsend.send", return_value="✅ 쿨메신저로 보냈습니다.") as m:
            status, r = self.req("POST", "/api/cool/send", {"token": token, "person": 0, "title": "t", "body": "내용"})
            self.assertEqual(status, 200)
            self.assertEqual(m.call_args[0][:3], (person, "t", "내용"))
            self.assertEqual(m.call_args[1]["via"], "AI 채팅창")
            status, _ = self.req("POST", "/api/cool/send", {"token": token, "person": 0, "title": "t", "body": "내용"})
        self.assertEqual(status, 409)   # 같은 카드로 두 번 보내지 않음
        self.assertEqual(m.call_count, 1)
        self.assertEqual(self.req("POST", "/api/cool/send", {"token": "nope", "person": 0, "body": "x"})[0], 409)

    def test_cool_send_whole_department(self):   # 12-10 선생님 '한번에 보내게'
        group = [{"label": "(김철수)1", "dept": "교육연구부", "name": "김철수"}, {"label": "(이영희)2", "dept": "교육연구부", "name": "이영희"}]
        with patch("desk.server.os.name", "nt"), patch("desk.coolsend.find_dept", return_value=group) as fd:
            status, r = self.req("POST", "/api/cool/people", {"name": "교육연구부", "group": True})
        self.assertEqual(status, 200)
        self.assertEqual(r["people"], [{"name": "교육연구부 전체 2명", "dept": "나 빼고", "names": ["김철수", "이영희"]}])
        self.assertEqual(fd.call_args[0][0], "교육연구부")
        with patch("desk.coolsend.send_many", return_value="✅ 쿨메신저로 보냈습니다.") as m:
            status, _ = self.req("POST", "/api/cool/send", {"token": r["token"], "person": 0, "title": "t", "body": "내용"})
        self.assertEqual(status, 200)
        self.assertEqual(m.call_args[0][0], group)

    def test_chat_log_saved_listed_and_cleared(self):
        self.env.config.values["ai_chat_save"] = True
        self.req("DELETE", "/api/ai/chat/log")
        self.assertEqual(self.req("POST", "/api/ai/chat/log", {"conv": "bad id!", "q": "a", "a": "b"})[0], 400)
        for q in ("첫 질문", "둘째 질문"):
            self.assertEqual(self.req("POST", "/api/ai/chat/log", {"conv": "conv1", "q": q, "a": "답", "screen": True})[1],
                             {"saved": True})
        self.req("POST", "/api/ai/chat/log", {"conv": "conv2", "q": "다른 대화", "a": "답", "kind": "act"})
        status, r = self.req("GET", "/api/ai/chat/log?conv=conv1")
        self.assertEqual(status, 200)
        self.assertEqual([t["q"] for t in r["turns"]], ["첫 질문", "둘째 질문"])
        self.assertTrue(r["turns"][0]["screen"])
        self.assertEqual({c["conv"]: c["title"] for c in r["convs"]}, {"conv1": "첫 질문", "conv2": "다른 대화"})
        self.req("DELETE", "/api/ai/chat/log?conv=conv1")
        self.assertEqual([c["conv"] for c in self.req("GET", "/api/ai/chat/log")[1]["convs"]], ["conv2"])
        self.env.config.values["ai_chat_save"] = False
        self.assertEqual(self.req("POST", "/api/ai/chat/log", {"conv": "conv3", "q": "q", "a": "a"})[1], {"saved": False})
        self.env.config.values["ai_chat_save"] = True
        self.req("DELETE", "/api/ai/chat/log")
        self.assertEqual(self.req("GET", "/api/ai/chat/log")[1]["convs"], [])

    def test_chat_log_delete_one_can_be_undone(self):
        """12-24 기능 검증: 휴지통이 묻지도 되돌리기도 없이 지우던 것."""
        from desk import chatsum
        db = self.env.db
        self.env.config.values["ai_chat_save"] = True
        self.req("DELETE", "/api/ai/chat/log")
        for q in ("첫 질문", "둘째 질문"):
            self.req("POST", "/api/ai/chat/log", {"conv": "undo1", "q": q, "a": "답", "menu": "messenger"})
        self.req("POST", "/api/ai/chat/log", {"conv": "undo2", "q": "남는 대화", "a": "답"})
        chatsum.ensure(db)
        db.execute("INSERT INTO chat_sum(conv, menu, text, updated_at) VALUES('undo1', 'messenger', '- 요약', '2026-12-24 10:00:00')")
        db.execute("INSERT INTO chat_shares(doc_key, shared_conv, created_at) VALUES('a.hwp', 'undo1', '2026-12-24 10:00:00')")
        before = [db.query(f"SELECT * FROM {t}") for t in ("chat_log", "chat_sum", "chat_shares")]
        token = self.req("DELETE", "/api/ai/chat/log?conv=undo1")[1]["undo"]
        self.assertEqual([c["conv"] for c in self.req("GET", "/api/ai/chat/log")[1]["convs"]], ["undo2"])
        self.assertEqual(self.req("POST", "/api/undo", {"undo": token})[0], 200)
        self.assertEqual([db.query(f"SELECT * FROM {t}") for t in ("chat_log", "chat_sum", "chat_shares")], before)
        self.assertIsNone(self.req("DELETE", "/api/ai/chat/log?conv=nothing")[1]["undo"])
        # 모두 지우면 되돌리기에 담겨 있던 대화 글도 남지 않음
        token = self.req("DELETE", "/api/ai/chat/log?conv=undo1")[1]["undo"]
        self.assertIsNone(self.req("DELETE", "/api/ai/chat/log")[1]["undo"])
        self.assertEqual(self.req("POST", "/api/undo", {"undo": token})[0], 404)

    def test_chat_log_by_menu(self):
        """0.6.142 메뉴별 대화: 메뉴마다 따로 목록·지우기, menu '' 는 일반 대화."""
        self.env.config.values["ai_chat_save"] = True
        self.req("DELETE", "/api/ai/chat/log")
        self.req("POST", "/api/ai/chat/log", {"conv": "msg1", "q": "쪽지 요약", "a": "답", "menu": "messenger"})
        self.req("POST", "/api/ai/chat/log", {"conv": "exam1", "q": "채점 기준", "a": "답", "menu": "exam"})
        self.req("POST", "/api/ai/chat/log", {"conv": "gen1", "q": "엑셀 질문", "a": "답", "menu": ""})
        r = self.req("GET", "/api/ai/chat/log?menu=messenger")[1]
        self.assertEqual((r["conv"], [c["conv"] for c in r["convs"]]), ("msg1", ["msg1"]))
        self.assertEqual(self.req("GET", "/api/ai/chat/log?menu=general")[1]["conv"], "gen1")
        self.assertEqual(len(self.req("GET", "/api/ai/chat/log")[1]["convs"]), 3)   # 전체
        self.req("DELETE", "/api/ai/chat/log?menu=exam")
        self.assertEqual({c["menu"] for c in self.req("GET", "/api/ai/chat/log")[1]["convs"]}, {"messenger", ""})
        self.req("DELETE", "/api/ai/chat/log")

    def test_general_question_gets_history(self):
        with patch("desk.providers.ask", return_value="답") as m:
            status, _ = self.req("POST", "/api/ai/question", {"provider": "local", "question": "그럼 내일은?",
                                                              "history": [{"q": "오늘 날씨", "a": "맑음"}]})
        self.assertEqual(status, 200)
        sent = m.call_args[0][2]
        self.assertIn("나: 오늘 날씨", sent)
        self.assertTrue(sent.endswith("그럼 내일은?"))

    def test_external_history_checked_piece_by_piece(self):
        """리뷰 반영: 외부 AI 로 앞 대화를 붙일 때 받은 쪽지를 그대로 붙여 넣으면 막음."""
        from desk.collect import add_text_item
        add_text_item(self.env.db, "cool", "2학년 수행평가 성적은 12월 5일까지 교무실로 제출해 주세요", title="성적 제출 안내")
        with patch("desk.cliai.ask", return_value="답") as m:
            status, body = self.req("POST", "/api/ai/question", {
                "provider": "claude_cli", "question": "그럼 내일은?", "confirmed": True,
                "history": [{"q": "2학년 수행평가 성적은 12월 5일까지 교무실로 제출해 주세요", "a": "네"}]})
        self.assertEqual(status, 400)
        self.assertFalse(m.called)


class PruneTests(unittest.TestCase):
    def test_old_turns_removed(self):
        env = _ts.Env()
        try:
            sidechat.save_turn(env.db, "old", "q", "a", now=datetime(2026, 8, 1))
            sidechat.save_turn(env.db, "new", "q", "a", now=datetime(2026, 12, 1))
            self.assertEqual([c["conv"] for c in sidechat.conversations(env.db)], ["new"])
            sidechat.save_turn(env.db, "stale", "q", "a", now=datetime(2026, 8, 1))   # 리뷰 반영: 읽을 때도 정리
            with patch("desk.sidechat.prune", wraps=sidechat.prune) as pr:
                self.assertEqual([c["conv"] for c in sidechat.conversations(env.db)], ["new"])
                self.assertTrue(pr.called)
        finally:
            env.close()


if __name__ == "__main__":
    unittest.main()
