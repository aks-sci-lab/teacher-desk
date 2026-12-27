"""평가용 Firebase 규칙은 desk/evalcloud.rules 하나(선생님 12-09 "파이어베이스 규칙 하나로 통일").

- 모든 [규칙 복사](데스크 ⚙ 설정·자기 평가서 선생님 페이지)가 이 파일을 그대로 복사하는지
- 모든 화면이 '규칙 판' 하나(_rules/<판>)로 게시된 규칙이 최신인지 보는지
- 규칙을 고치고 판을 안 올리면 여기서 걸림(지문). 규칙을 고쳤다면: 판을 하나 올리고(v1 → v2),
  _rules 목록에 새 판을 더하고, 아래 FINGERPRINTS 에 '새 판: 새 지문'을 적는다(시험 실패 글에 새 지문이 나옴).
"""
import hashlib
import re
import unittest
from pathlib import Path
from unittest import mock

from desk import evalcloud

ROOT = Path(__file__).resolve().parents[1]
RULES = ROOT / "desk" / "evalcloud.rules"
# 윈도우 ZIP 안에서는 pass/ 가 teacher-desk 옆(TeacherDesk/pass)에 있음
PASS = next((d for d in (ROOT / "pass", ROOT.parent / "pass") if (d / "self").is_dir()), ROOT / "pass")

# 판 → 규칙 본문 지문(주석·빈칸·선생님 자리표를 뺀 글의 sha256 앞 16자)
FINGERPRINTS = {
    "v1": "a1e411458c31d14a",
    "v2": "47dee183bde23b00",
    "v3": "1df2dfbad6dd5f5e",
    "v4": "f426d153d9532fd3",   # 2026-12-16 공통 QR 설문(학생 기기가 자리를 스스로 만듦)
}


def fingerprint(text):
    body = []
    for line in text.splitlines():
        line = line.split("//", 1)[0].strip()
        if line:
            body.append(re.sub(r"\s+", " ", line))
    return hashlib.sha256("\n".join(body).encode("utf-8")).hexdigest()[:16]


class RulesOneTest(unittest.TestCase):
    def setUp(self):
        self.text = RULES.read_text(encoding="utf-8")
        self.mark = evalcloud.rules_mark()

    def test_only_one_rules_file(self):
        found = [p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*.rules")
                 if ".git" not in p.parts and "node_modules" not in p.parts]
        self.assertEqual(found, ["desk/evalcloud.rules"])

    def test_mark_is_allowed_with_old_names(self):
        self.assertRegex(self.mark, r"^v\d+$")
        allowed = re.search(r"match /_rules/\{v\} \{\s*allow get: if isTeacher\(\) && v in \[([^\]]*)\];", self.text)
        self.assertIsNotNone(allowed, "_rules 자리 모양이 바뀌었어요")
        names = re.findall(r"'([a-z0-9]+)'", allowed.group(1))
        for v in ("c2", "s1", "r3", self.mark):    # 옛 이름은 업데이트 전 데스크·페이지를 위해 남김
            self.assertIn(v, names)
        n = int(self.mark[1:])
        for i in range(1, n + 1):                   # 옛 판 이름도 모두 남김(새 규칙이 옛 화면을 막지 않게)
            self.assertIn(f"v{i}", names)

    def test_fingerprint_bumped_with_rules(self):
        fp = fingerprint(self.text)
        self.assertEqual(FINGERPRINTS.get(self.mark), fp,
                         f"규칙 본문이 바뀌었어요. 판을 올리고 FINGERPRINTS 에 '{self.mark if self.mark not in FINGERPRINTS else '새 판'}': '{fp}' 를 적으세요")

    def test_copy_only_in_desk_settings(self):
        # [규칙 복사]는 데스크 ⚙ 설정 → 학생 태블릿 평가 한 곳(선생님 12-09 "설정에꺼 함께 쓰면"). 다른 화면은 안내만
        self.assertEqual(evalcloud.RULES_FILE.resolve(), RULES.resolve())
        has_copy = sorted(p.relative_to(base).as_posix() for base in (PASS, ROOT / "web" / "js", ROOT / "web" / "curriculum")
                          for p in base.rglob("*.js")
                          if re.search(r"['\"]📋 규칙 복사['\"]\)", p.read_text(encoding="utf-8", errors="ignore")))
        self.assertEqual(has_copy, ["views/evalcloud.js"])
        teacher = (PASS / "self" / "js" / "teacher.js").read_text(encoding="utf-8")
        self.assertNotIn("__TEACHER_UID__", teacher)   # 규칙에 계정 번호를 넣어 복사하는 길이 없어야 함
        self.assertIn("⚙ 설정 → 📝 평가 클라우드", teacher)
        pages = ROOT / ".github" / "workflows" / "pages.yml"     # 윈도우 ZIP 에는 없음
        if pages.is_file():
            self.assertIn("cp desk/evalcloud.rules pass/self/rules.txt", pages.read_text(encoding="utf-8"))   # 페이지는 판만 읽음

    def test_every_check_uses_the_one_mark(self):
        # 기능별 이름(_rules/c2 처럼 글자로 박은 것)으로 따로 보는 곳이 없어야 함
        for base in (ROOT / "desk", PASS, ROOT / "web" / "js", ROOT / "web" / "curriculum"):
            for p in base.rglob("*"):
                if p.suffix in (".py", ".js", ".mjs") and p.is_file():
                    src = p.read_text(encoding="utf-8", errors="ignore")
                    self.assertNotRegex(src, r"_rules/(c2|s1|r3)\b", p.name)
        cloud = (PASS / "self" / "js" / "cloud.js").read_text(encoding="utf-8")
        self.assertIn("규칙 판: ([a-z0-9]+)", cloud)        # 페이지도 같은 줄에서 판을 읽음

    def test_rules_ok_reads_the_mark(self):
        ec = evalcloud.EvalCloud.__new__(evalcloud.EvalCloud)
        with mock.patch.object(evalcloud.EvalCloud, "connected", return_value=True), \
                mock.patch.object(evalcloud.EvalCloud, "get", return_value=None) as get:
            self.assertTrue(ec.rules_ok())
            get.assert_called_once_with(f"_rules/{self.mark}")
        with mock.patch.object(evalcloud.EvalCloud, "connected", return_value=True), \
                mock.patch.object(evalcloud.EvalCloud, "get", side_effect=evalcloud.EvalCloudError("막힘", "denied")):
            self.assertFalse(ec.rules_ok())
        with mock.patch.object(evalcloud.EvalCloud, "connected", return_value=True), \
                mock.patch.object(evalcloud.EvalCloud, "get", side_effect=evalcloud.EvalCloudError("끊김", "offline")):
            self.assertIsNone(ec.rules_ok())
        with mock.patch.object(evalcloud.EvalCloud, "connected", return_value=False):
            self.assertIsNone(ec.rules_ok())


if __name__ == "__main__":
    unittest.main()
