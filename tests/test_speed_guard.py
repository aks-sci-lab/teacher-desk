"""시험 속도 지킴이: 시험용 가짜 서버는 빨리 꺼지게 띄운다 (선생님 2026-12-11 '시험 기다림 줄이기').

파이썬 서버(serve_forever)는 기본으로 0.5초마다 한 번씩만 '끄라는 말'을 확인해서, 시험마다 서버를 끌 때
0.5초씩 그냥 기다렸습니다(시험 500개쯤 × 0.5초 = 4분). 시험에서 띄우는 서버는
`serve_forever` 에 `kwargs={"poll_interval": 0.05}` 를 붙여 0.05초 안에 꺼지게 합니다.
앱 자체의 서버(desk/)는 바꾸지 않습니다 — 시험 파일(tests/)만 봅니다.
"""
import re
import unittest
from pathlib import Path

TESTS = Path(__file__).resolve().parent
SERVE = re.compile(r"serve_forever\b")


class FastStopGuard(unittest.TestCase):
    def test_test_servers_stop_quickly(self):
        slow = []
        for path in sorted(TESTS.rglob("*.py")):
            if path.name == Path(__file__).name:
                continue
            for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                if SERVE.search(line) and "poll_interval" not in line:
                    slow.append(f"{path.relative_to(TESTS)}:{n}")
        self.assertEqual(slow, [], "시험용 서버는 serve_forever 에 kwargs={\"poll_interval\": 0.05} 를 붙여 주세요: "
                         + ", ".join(slow))


if __name__ == "__main__":
    unittest.main()
