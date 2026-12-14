"""2026-12-14 외부 AI 로 보내기 전 학번·명단 밖 학생 이름 가리기(desk/privacynames.py). 가짜 학생(김가온·이하늘 등)만.

선생님 "학생 정보는 이름과 학번만 가려서 보내" — 담임 명단이 비어 있어도(담임을 맡지 않은 해) 가려지는지,
학번이 아닌 숫자·사람 이름이 아닌 낱말은 그대로 두는지, 답에서 원래 글자로 돌아오는지를 봄.
"""

import gzip
import json
import unittest
from unittest.mock import patch

from desk import ai, curbackup, privacy, privacynames
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env


def masked(text, students=(), names=(), ids=()):
    m = privacy.Masker(students, privacynames.Known(names, ids))
    return m.rules(text), m


class RuleTests(unittest.TestCase):
    def test_student_id_and_name_next_to_it_are_masked_and_restored(self):
        text = "10315 김가온 조퇴, 20415 이하늘(결석). 학번 30112"
        out, m = masked(text)
        for private in ("10315", "20415", "30112", "김가온", "이하늘"):
            self.assertNotIn(private, out)
        self.assertIn("[학번1] [이름", out)
        self.assertEqual(m.restore(out), text)

    def test_numbers_that_are_not_student_ids_stay(self):
        text = "예산 30112원, 학생 수 10315명, 공문 제2026-10315호, 2026-12-14 14:30, 3반 2번 문항은 어렵다, 15번째 줄, 12,345개"
        self.assertEqual(masked(text)[0], text)

    def test_class_and_number_hides_the_number_and_the_name(self):
        out, m = masked("2학년 3반 15번 박서연은 조퇴")
        self.assertEqual(out, "2학년 3반 [학번1] [이름1]은 조퇴")
        self.assertEqual(m.restore("[학번1] [이름1] 확인"), "15번 박서연 확인")

    def test_roster_ids_of_other_lengths_are_masked(self):
        out, _ = masked("3115 발표, 2026 년 계획, 4자리 9999", ids={"3115"})
        self.assertEqual(out, "[학번1] 발표, 2026 년 계획, 4자리 9999")

    def test_known_names_are_masked_without_any_hint(self):
        out, m = masked("발표 순서: 이하늘, 김가온. 김 가온·김 가 온도 같은 학생", names={"김가온", "이하늘"})
        self.assertNotIn("이하늘", out)
        self.assertNotIn("가온", out)
        self.assertEqual(len(m.pairs), 2)          # 띄어 쓴 이름도 같은 자리표

    def test_given_name_only_forms(self):
        out, _ = masked("가온이가 아파서 조퇴. 가온아 힘내. 가온 학생은 내일 옴. 하늘이는 결석, 하늘아 안녕", names={"김가온", "이하늘"})
        self.assertNotIn("가온", out)
        self.assertNotIn("하늘", out)
        # 이름이면서 흔한 낱말은 사람에게 쓰는 모양일 때만 가림
        plain = "하늘이 맑다. 평가 기준은 그대로. 지원 학생 모집"
        self.assertEqual(masked(plain, names={"이하늘", "김기준", "박지원"})[0], plain)

    def test_names_found_by_shape_when_no_roster_knows_them(self):
        text = ("쪽지: 1-3 최민서 조퇴합니다. 3반 박서연 지각. 3반 이하늘은 결석. 성명: 홍길동, 학생명: 이별. "
                "정상훈 학생과 백지영학생은 상담. 다음 주에 박서연 다시 옴")
        out, m = masked(text)
        for name in ("최민서", "박서연", "이하늘", "홍길동", "이별", "정상훈", "백지영"):
            self.assertNotIn(name, out, name)
        self.assertEqual(m.restore(out), text)

    def test_ordinary_words_are_not_taken_for_names(self):
        text = ("3반 도서관 이용, 3반 정보 수업, 3반 한국사 시간, 3반 전체 학생, 3반 지각 3명, 3반 이상은 불가. "
                "모르는 학생, 조용한 학생, 방과후 학생, 고등학생, 지각생. 10316 지각은 3회, 10317 조퇴함, 10318 정상 출석. "
                "파일 이름: 기안문 초안, 업무 이름: 교과협의회, 주어진 양, 한국군 지원군")
        out, m = masked(text)
        self.assertEqual({k: v for k, v in m.pairs.items() if not k.startswith("[학번")}, {})
        self.assertEqual(m.restore(out), text)

    def test_homeroom_names_keep_the_student_token(self):
        out, m = masked("강 하늘 학생 조퇴, 강하늘 결석, 이하늘 지각", students=["강하늘"], names={"이하늘"})
        self.assertEqual(out, "[학생1] 학생 조퇴, [학생1] 결석, [이름1] 지각")
        self.assertEqual(m.restore("[학생1]·[이름1]"), "강하늘·이하늘")


class SourceTests(unittest.TestCase):
    """이 PC 가 아는 명단: 수행평가 자리표·채점 자료·교육과정 명렬."""

    def setUp(self):
        self.env = Env()
        db = self.env.db
        db.conn.execute("INSERT INTO eval_seat (eval_id, code, label) VALUES ('e1', 'c1', '10315 김가온'), ('e1', 'c2', '이하늘')")
        sheet = {"pages": [{"stu": {"id": "20415", "name": "박서연"}}, {"stu": {"id": "", "name": ""}}, {"n": 3}]}
        raw = json.dumps(sheet, ensure_ascii=False)
        db.conn.execute("INSERT INTO exam_kv (dbn, store, key, kind, value, size, updated_at) VALUES "
                        "('essay-grader-ws', 'k', 'S:ws1', 'json', ?, ?, '2026-12-14 09:00')", (raw, len(raw)))
        db.conn.commit()
        ws = {"students": [{"id": "1-3-7-최민서", "grade": "1", "classroom": "3", "number": "7", "name": "최민서"}],
              "subjects": [{"id": "s1", "name": "한국사"}],
              "applicationRosters": {"2027": {"2": {"students": [{"classroom": "1", "number": "2", "name": "정상훈"}]}}}}
        data = {"type": "curriculum-workspace-backup", "backupVersion": 2, "createdAt": "2026-12-08T09:00:00Z", "workspace": ws}
        curbackup.save(self.env.config.data_dir, gzip.compress(json.dumps(data, ensure_ascii=False).encode("utf-8")))

    def tearDown(self):
        self.env.close()

    def test_known_collects_names_ids_and_counts(self):
        k = privacynames.known(self.env.db, self.env.config)
        self.assertEqual(k.names, {"김가온", "이하늘", "박서연", "최민서", "정상훈"})   # 과목 이름(한국사)은 학생이 아님
        self.assertEqual(k.ids, {"10315", "20415"})
        self.assertEqual(k.counts, {"seat": 2, "exam": 1, "cur": 2})
        self.env.db.replace_students([{"number": 1, "name": "강하늘"}, {"number": 2, "name": "김가온"}])
        self.assertEqual(privacynames.counts(self.env.db, self.env.config),
                         {"home": 2, "seat": 2, "exam": 1, "cur": 2, "total": 6})

    def test_new_grading_sheet_is_seen_and_a_broken_source_is_skipped(self):
        db = self.env.db
        self.assertNotIn("오은별", privacynames.known(db, self.env.config).names)
        raw = json.dumps({"pages": [{"stu": {"id": "30112", "name": "오은별"}}]}, ensure_ascii=False)
        db.conn.execute("INSERT INTO exam_kv (dbn, store, key, kind, value, size, updated_at) VALUES "
                        "('essay-grader', 'k', 'S', 'json', ?, ?, '2026-12-14 10:00')", (raw, len(raw)))
        db.conn.commit()
        folder = curbackup.folder(self.env.config.data_dir)
        (folder / curbackup.current(self.env.config.data_dir)["name"]).write_bytes(b"not gzip")   # 깨진 백업 파일
        k = privacynames.known(db, self.env.config)
        self.assertIn("오은별", k.names)
        self.assertIn("김가온", k.names)
        self.assertEqual(k.counts["cur"], 0)

    def test_grade_roster_uploaded_to_the_grading_app_is_known(self):
        """채점 앱에 올린 학년 명렬(학번·이름)과 평가 안 옛 명렬도 가릴 이름·학번으로 씀."""
        db = self.env.db
        roster = [{"id": "20101", "g": 2, "ban": 1, "no": 1, "name": "한지우"}, {"id": "", "g": 2, "ban": 1, "no": 2, "name": "윤 서 준"},
                  "깨진 줄", {"id": 20103, "name": ""}]
        old = {"roster": [{"id": "30207", "name": "임도윤"}], "pages": "깨짐"}
        for key, value in (("ROSTER", roster), ("S", old)):
            raw = json.dumps(value, ensure_ascii=False)
            db.conn.execute("INSERT INTO exam_kv (dbn, store, key, kind, value, size, updated_at) VALUES "
                            "('essay-grader', 'k', ?, 'json', ?, ?, '2026-12-14 11:00')", (key, raw, len(raw)))
        db.conn.commit()
        k = privacynames.known(db, self.env.config)
        self.assertLessEqual({"한지우", "윤서준", "임도윤", "박서연"}, k.names)
        self.assertLessEqual({"20101", "20103", "30207"}, k.ids)
        sent, masker = privacy.protect("한지우(20101)와 윤서준이 3교시에 조퇴", self.env.config, db)
        self.assertNotIn("한지우", sent)
        self.assertNotIn("윤서준", sent)
        self.assertNotIn("20101", sent)
        self.assertEqual(masker.restore(sent), "한지우(20101)와 윤서준이 3교시에 조퇴")

    def test_external_ai_never_sees_names_or_ids_from_any_roster(self):
        """담임 명단이 비어 있어도(담임을 맡지 않은 해) 수업 반 학생 이름·학번이 외부로 안 나감."""
        self.env.config.update({"ai_enabled": True, "ai_work_provider": "compat", "ai_compat_base": "https://openrouter.ai/api/v1",
                                "ai_compat_model": "openai/gpt-5-mini", "ai_compat_key": "k-123", "ai_local_guard": False})
        text = "김가온(10315)과 박서연, 최민서가 조퇴. 서연이는 병원, 20415 확인. 2반 오은별 학생은 결석"
        reply = {"choices": [{"message": {"content": "[이름1]([학번1]) 조퇴 확인"}}]}
        with patch("desk.providers._request", return_value=reply) as request:
            answer = ai.ask("", ai.pick_model(self.env.config), text, db=self.env.db, system="이름: 김가온 학생 글을 요약")
        sent = json.dumps(request.call_args.args[2], ensure_ascii=False)
        for private in ("김가온", "박서연", "최민서", "오은별", "서연", "10315", "20415"):
            self.assertNotIn(private, sent, private)
        self.assertEqual(answer, "김가온(10315) 조퇴 확인")


class ApiTests(ApiBase):
    def test_settings_gets_counts_only(self):
        """설정 → AI ②: 이름을 가릴 수 있는 학생 수만(이름·학번은 화면으로도 안 보냄)."""
        self.env.db.conn.execute("INSERT INTO eval_seat (eval_id, code, label) VALUES ('e1', 'c1', '10315 오은별')")
        self.env.db.conn.commit()
        status, data = self.req("GET", "/api/ai/privacy")
        self.assertEqual(status, 200)
        home = len(self.env.db.students())
        self.assertEqual(data, {"known": {"home": home, "seat": 1, "exam": 0, "cur": 0, "total": home + 1}})


if __name__ == "__main__":
    unittest.main()
