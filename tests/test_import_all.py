"""desk 의 모든 모듈을 불러올 수 있는지 (빠른 배포 U1).

윈도우에서는 PR 마다 전체 시험 대신 짧은 묶음(tests/windows_smoke.txt)만 도므로, 묶음에 없는 모듈도
윈도우에서 불러오다 깨지지 않는지(윈도우 전용 부품·경로) 여기서 한 번에 봅니다.
"""

import importlib
import pkgutil
import unittest

import desk


class ImportAllTests(unittest.TestCase):
    def test_every_desk_module_imports(self):
        names = [m.name for m in pkgutil.walk_packages(desk.__path__, "desk.")]
        self.assertGreater(len(names), 100, "desk 모듈 목록을 못 찾음")
        bad = []
        for name in names:
            try:
                importlib.import_module(name)
            except Exception as e:                      # 하나가 깨져도 나머지를 다 보고 한꺼번에 알림
                bad.append(f"{name}: {type(e).__name__}: {e}")
        self.assertEqual(bad, [], "불러오지 못한 모듈:\n" + "\n".join(bad))


if __name__ == "__main__":
    unittest.main()
