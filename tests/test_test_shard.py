"""빠른 배포 U1: 시험 나누기 도구(tools/test_shard.py)와 나눠 돌리는 워크플로.

나누기 도구는 시험을 빼지 않고 나누기만 해야 합니다: 모든 갈래와 문서 시험 목록(docs_only.txt, 모든 PR 에서 docs.yml 이 돌림)을
합치면 unittest 가 찾는 전체와 정확히 같고,
같은 파일이 두 갈래에 들어가지 않습니다. 워크플로는 리눅스·윈도우 갈래를 모두 이 도구로 돌리고,
배포(release)는 모든 시험 갈래가 통과해야만 합니다.
"""

import json
import re
import tempfile
import unittest
from pathlib import Path

from tools import test_shard

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github" / "workflows" / "desk-portable.yml"


class SplitTests(unittest.TestCase):
    def test_every_file_lands_in_exactly_one_shard(self):
        weights = {f"tests.test_{i:03d}": (i * 7919) % 97 + 0.5 for i in range(200)}
        for count in range(1, 7):
            shards = test_shard.split(weights, count)
            self.assertEqual(len(shards), count)
            flat = [n for s in shards for n in s]
            self.assertEqual(sorted(flat), sorted(weights), f"{count} 갈래: 빠지거나 겹침")
            self.assertEqual(len(flat), len(set(flat)))
            self.assertEqual(shards, test_shard.split(dict(reversed(list(weights.items()))), count),
                             "같은 표면 늘 같은 나눔(갈래마다 따로 계산하므로)")

    def test_split_is_balanced(self):
        weights = {f"m{i}": float(i % 13 + 1) for i in range(120)}
        loads = [sum(weights[n] for n in s) for s in test_shard.split(weights, 4)]
        self.assertLessEqual(max(loads) - min(loads), max(weights.values()))

    def test_more_shards_than_files_is_fine(self):
        self.assertEqual(test_shard.split({"a": 1.0}, 3), [["a"], [], []])
        with self.assertRaises(ValueError):
            test_shard.split({"a": 1.0}, 0)

    def test_parse_shard(self):
        self.assertEqual(test_shard.parse_shard("2/3"), (2, 3))
        for bad in ("0/3", "4/3", "x", "1-3"):
            with self.assertRaises(SystemExit):
                test_shard.parse_shard(bad)

    def test_unknown_file_weight_is_guessed_from_test_count(self):
        suite = unittest.TestSuite([SplitTests("test_parse_shard"), SplitTests("test_split_is_balanced")])
        w = test_shard.weigh([("tests.new", suite), ("tests.old", suite)], {"tests.old": 9.0})
        self.assertEqual(w["tests.old"], 9.0)
        self.assertAlmostEqual(w["tests.new"], 2 * test_shard.GUESS_PER_TEST)


class RealTreeTests(unittest.TestCase):
    """이 저장소의 진짜 시험 목록으로."""

    @classmethod
    def setUpClass(cls):
        cls.modules = test_shard.discover()
        cls.names = [n for n, _ in cls.modules]

    def test_discover_matches_test_files(self):
        files = sorted("tests." + ".".join(p.relative_to(ROOT / "tests").with_suffix("").parts)
                       for p in (ROOT / "tests").rglob("test*.py") if "__pycache__" not in p.parts)
        self.assertEqual(sorted(self.names), [f for f in files if f in self.names])
        loader = unittest.defaultTestLoader
        missing = [f for f in files if f not in self.names
                   and loader.loadTestsFromName(f).countTestCases() > 0]   # 공용 준비만 있는 파일(시험 0개)은 빠져도 됨
        self.assertEqual(missing, [], "시험이 있는 파일인데 나누기 목록에 없음")
        self.assertIn("tests.test_test_shard", self.names)

    def test_all_shards_together_equal_the_whole(self):
        table = dict(self.modules)
        total = sum(s.countTestCases() for s in table.values())
        docs = test_shard.read_list(test_shard.DOCS_ONLY, table)
        weights = test_shard.weigh(test_shard.without_docs(self.modules), test_shard.load_timings())
        for count in (3, 4):
            shards = test_shard.split(weights, count)
            names = [n for s in shards for n in s] + docs
            self.assertEqual(sorted(names), sorted(self.names))
            self.assertEqual(sum(table[n].countTestCases() for n in names), total)

    def test_docs_list_has_only_document_checks(self):
        # 늘리려면 여기도 고쳐야 함: 앱이 망가질 수 있는 시험이 슬쩍 배포 관문에서 빠지지 않게
        self.assertEqual(test_shard.read_list(test_shard.DOCS_ONLY, dict(self.modules)),
                         ["tests.test_docs_guard", "tests.test_design_md"])

    def test_timings_files_are_valid(self):
        for name in ("timings.json", "timings-windows.json"):
            path = ROOT / "tests" / name
            if name == "timings.json" or path.exists():
                data = json.loads(path.read_text(encoding="utf-8"))
                self.assertTrue(all(isinstance(v, (int, float)) and v >= 0 for v in data.values()), name)
                self.assertTrue(all(k.startswith("tests.") for k in data), name)

    def test_windows_uses_its_own_timings_when_present(self):
        self.assertEqual(test_shard.default_timings(is_windows=False), test_shard.TIMINGS)
        expect = test_shard.TIMINGS_WINDOWS if test_shard.TIMINGS_WINDOWS.exists() else test_shard.TIMINGS
        self.assertEqual(test_shard.default_timings(is_windows=True), expect)

    def test_windows_smoke_list_names_real_files(self):
        names = test_shard.read_list(ROOT / "tests" / "windows_smoke.txt", dict(self.modules))
        self.assertIn("tests.test_import_all", names)
        self.assertNotIn("tests.test_background", names, "windows-zip 의 따로 된 단계가 이미 돌림")

    def test_collect_log_merges_timings_lines(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "w1.log").write_text("2026-12-10T02:30:00Z 갈래 1/4 끝\n2026-12-10T02:30:00Z TIMINGS "
                                      '{"tests.test_a": 12.345, "nope": 1}\n', encoding="utf-8")
            (d / "w2.log").write_text('TIMINGS {"tests.test_b": 3}\n', encoding="utf-8")
            out = d / "t.json"
            out.write_text('{"tests.test_old": 1.0, "tests.test_a": 99}', encoding="utf-8")
            self.assertEqual(test_shard.collect_logs([d / "w1.log", d / "w2.log"], out), 2)
            self.assertEqual(json.loads(out.read_text(encoding="utf-8")),
                             {"tests.test_a": 12.35, "tests.test_b": 3.0, "tests.test_old": 1.0})
            (d / "empty.log").write_text("시험만\n", encoding="utf-8")
            with self.assertRaises(SystemExit):
                test_shard.collect_logs([d / "empty.log"], out)

    def test_unknown_name_in_list_stops(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "list.txt"
            p.write_text("test_bats  # 설명\n\ntest_no_such_file\n", encoding="utf-8")
            with self.assertRaises(SystemExit):
                test_shard.read_list(p, dict(self.modules))

    def test_failed_import_keeps_its_file_name(self):
        holder = unittest.loader._FailedTest("tests.test_broken", ImportError("깨짐"))   # 불러오기 실패한 시험 파일 모양
        self.assertEqual(test_shard.module_of(unittest.TestSuite([holder])), "tests.test_broken")


def job_block(text, name):
    m = re.search(rf"^  {re.escape(name)}:\n(.*?)(?=^  [A-Za-z0-9_-]+:\n|\Z)", text, re.S | re.M)
    return m.group(1) if m else ""


@unittest.skipUnless(WORKFLOW.exists(), "윈도우 ZIP 안에는 .github 가 없음")
class WorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.wf = WORKFLOW.read_text(encoding="utf-8")

    def test_linux_tests_run_in_three_shards(self):
        block = job_block(self.wf, "tests")
        self.assertRegex(block, r"shard: \[1, 2, 3\]")
        self.assertIn("tools/test_shard.py --shard ${{ matrix.shard }}/3", block)
        self.assertIn("fail-fast: false", block)

    def test_windows_zip_no_longer_waits_and_runs_smoke(self):
        block = job_block(self.wf, "windows-zip")
        self.assertNotIn("needs:", block, "윈도우 확인은 리눅스 시험과 동시에")
        self.assertIn(r"tools\test_shard.py --only tests\windows_smoke.txt", block)
        self.assertNotIn("unittest discover", block)

    def test_windows_full_five_shards_on_main(self):
        block = job_block(self.wf, "windows-full")
        self.assertRegex(block, r"shard: \[1, 2, 3, 4, 5\]")
        self.assertIn(r"tools\test_shard.py --shard ${{ matrix.shard }}/5", block)
        self.assertIn("github.event_name != 'pull_request'", block, "main·손으로 돌리기에서는 늘")
        self.assertIn("full-windows", block, "PR 은 라벨이 있을 때만")
        self.assertIn("build_portable.py", block, "들어 있는 Python 으로 시험")
        self.assertIn("--collect-log", block, "윈도우 시간 표를 다시 쓰는 법이 적혀 있어야 함")

    def test_release_waits_for_every_test_job(self):
        block = job_block(self.wf, "release")
        m = re.search(r"needs: \[([^\]]+)\]", block)
        self.assertTrue(m, "release 의 needs 가 목록이어야 함")
        needs = {x.strip() for x in m.group(1).split(",")}
        self.assertEqual(needs, {"tests", "node", "eval-rules", "windows-zip", "windows-full"})

    def test_docs_checks_run_on_every_pr_but_not_in_release_gate(self):
        docs = (WORKFLOW.parent / "docs.yml").read_text(encoding="utf-8")
        self.assertIn("tools/test_shard.py --only tests/docs_only.txt", docs)
        self.assertRegex(docs, r"(?m)^on:\n  pull_request:\n\n", "경로를 가리지 않고 모든 PR 에서")
        self.assertNotIn("docs_only", self.wf)

    def test_node_job_runs_every_node_test(self):
        block = job_block(self.wf, "node")
        self.assertIn("node --test tests/*.test.cjs tests/*.test.mjs", block)
        self.assertIn("tests/curriculum/*.test.cjs", block)


if __name__ == "__main__":
    unittest.main()
