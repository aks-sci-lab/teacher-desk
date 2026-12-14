"""외부 AI 로 가는 길 지킴이 (AGENTS '넘지 않는 선' 2번, 코드 분석 리포트 2026-12-14).

AI 회사 주소를 부르는 코드는 정해진 파일에만 있어야 한다. 다른 파일이 AI 회사를 바로 부르면
개인정보 가리기(`desk/privacy.py`)를 거치지 않고 글이 밖으로 나간다.
`urllib` 을 쓰는 파일 전체(텔레그램·업데이트·구글 등 15개쯤)가 아니라 AI 회사 주소만 본다.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AI_HOSTS = ("api.anthropic.com", "api.openai.com", "generativelanguage.googleapis.com", "openrouter.ai")
# AI 회사 주소를 적어도 되는 파일: 업무자료·일반 질문(providers — 보내기 전 privacy.protect), 평가 화면 AI(examai — 가리지 않기로 한 예외, 선생님 2026-12-04)
MAY_CALL = {"desk/providers.py", "desk/examai.py"}
# '/chat/completions' 길을 적어도 되는 파일: 위 둘 + 로컬 LM Studio(ai), 채점 문이 받는 길(examgate)
MAY_CHAT = MAY_CALL | {"desk/ai.py", "desk/examgate.py"}


def code_lines(path):
    """주석 줄과 문서 글(세 따옴표 안)을 뺀 코드 줄."""
    out, in_doc = [], False
    for line in path.read_text(encoding="utf-8").splitlines():
        marks = line.count('"""')
        if in_doc:
            in_doc = marks % 2 == 0
            continue
        if marks % 2 == 1:
            in_doc = True
            continue
        if marks or line.lstrip().startswith("#"):
            continue
        out.append(re.sub(r"\s#.*$", "", line))
    return out


class AiPathGuardTests(unittest.TestCase):
    def files(self):
        return sorted(p for p in (ROOT / "desk").rglob("*.py"))

    def test_ai_company_addresses_only_in_allowed_files(self):
        found = {}
        for p in self.files():
            rel = p.relative_to(ROOT).as_posix()
            hits = [h for h in AI_HOSTS if any(h in line for line in code_lines(p))]
            if hits and rel not in MAY_CALL:
                found[rel] = hits
        self.assertEqual(found, {}, "AI 회사 주소는 desk/providers.py(가린 뒤 보냄)·desk/examai.py 에서만 부릅니다. "
                                    "다른 파일은 ai.ask / providers.ask 를 거치세요")

    def test_chat_path_only_in_allowed_files(self):
        found = [p.relative_to(ROOT).as_posix() for p in self.files()
                 if p.relative_to(ROOT).as_posix() not in MAY_CHAT and any("/chat/completions" in line for line in code_lines(p))]
        self.assertEqual(found, [], "AI 에 글을 보내는 길(/chat/completions)은 정해진 파일에서만 부릅니다")


if __name__ == "__main__":
    unittest.main()
