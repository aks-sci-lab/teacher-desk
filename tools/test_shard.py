"""빠른 배포 U1: 파이썬 시험을 여러 갈래로 나눠 동시에 돌리기.

GitHub 자동 시험이 시험 1,900여 개를 한 줄로 도는 대신, 같은 목록을 N 갈래로 나눠 여러 컴퓨터가
동시에 돌립니다(.github/workflows/desk-portable.yml). 시험을 빼지 않고 나누기만 합니다.

- 기준 목록은 `python -m unittest discover -s tests -t .` 가 찾는 것과 같습니다(파일 이름을 따로 찾지 않음).
- 시험 파일 하나는 통째로 한 갈래에만 들어갑니다. 갈래마다 같은 목록·같은 규칙으로 나누므로
  모든 갈래를 합치면 전체와 정확히 같습니다(시험 tests/test_test_shard.py 가 확인).
- 문서 모양만 보는 시험(tests/docs_only.txt)은 갈래에 넣지 않습니다: 모든 PR 에서 문서 지킴이(docs.yml)가 `--only` 로
  돌리고, 앱 배포는 막지 않습니다. 갈래와 이 목록을 합치면 전체입니다.
- 고르게 나누려고 시험 파일마다 걸린 시간 표를 씁니다: 리눅스 tests/timings.json, 윈도우 tests/timings-windows.json
  (윈도우는 파일마다 느려지는 정도가 달라 따로 잼 — 파일 이름·경로를 많이 다루는 시험이 특히 느림).
  표에 없는 새 파일은 시험 개수 × 평균 시간으로 어림합니다. 표는 `--timings-out` 으로 다시 만들 수 있고,
  돌릴 때마다 로그 맨 끝에 'TIMINGS {…}' 한 줄로 파일마다 걸린 시간을 찍으므로, 윈도우 표는
  GitHub 의 windows-full 다섯 갈래 로그를 받아 `--collect-log` 로 모읍니다.

  gh api repos/aks-sci-lab/teacher-desk/actions/jobs/<갈래 작업 번호>/logs > w1.log   # 다섯 갈래 모두
  python tools/test_shard.py --collect-log w1.log w2.log w3.log w4.log w5.log --timings-out tests/timings-windows.json

  python tools/test_shard.py --shard 2/3                 # 셋으로 나눈 것 중 둘째 갈래만 돌림
  python tools/test_shard.py --shard 1/1 --timings-out tests/timings.json   # 전체를 돌리며 시간 표 새로 쓰기
  python tools/test_shard.py --only tests/windows_smoke.txt                 # 목록 파일에 적힌 시험 파일만
  python tools/test_shard.py --list 4                    # 넷으로 나누면 어떻게 되는지 보기만
"""

import argparse
import json
import os
import sys
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TIMINGS = ROOT / "tests" / "timings.json"
TIMINGS_WINDOWS = ROOT / "tests" / "timings-windows.json"
DOCS_ONLY = ROOT / "tests" / "docs_only.txt"
GUESS_PER_TEST = 0.25          # 시간 표에 없는 새 시험 파일: 시험 하나에 0.25초로 어림
FAILED_PREFIX = "unittest.loader._FailedTest."
LOG_MARK = "TIMINGS "            # 로그에 찍는 시간 표 한 줄의 머리


def discover(root=ROOT):
    """unittest 가 찾는 그대로 [(시험 파일 이름, 그 파일의 시험 묶음)]."""
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    top = unittest.defaultTestLoader.discover(str(root / "tests"), top_level_dir=str(root))
    found = {}
    for suite in top:                                   # discover 는 시험 파일마다 묶음 하나
        name = module_of(suite)
        if name is None:
            continue                                    # 시험이 하나도 없는 파일
        if name in found:
            found[name].addTest(suite)
        else:
            found[name] = unittest.TestSuite([suite])
    return sorted(found.items())


def module_of(test):
    """시험(또는 묶음)이 들어 있는 시험 파일 이름(tests.test_x). 불러오기에 실패한 파일도 그 이름으로."""
    for case in iter_cases(test):
        tid = case.id()
        if tid.startswith(FAILED_PREFIX):              # 불러오기 실패도 빼지 않고 그 파일 갈래에서 실패하게
            return tid[len(FAILED_PREFIX):]
        return type(case).__module__
    return None


def iter_cases(test):
    if isinstance(test, unittest.TestSuite):
        for t in test:
            yield from iter_cases(t)
    else:
        yield test


def default_timings(is_windows=None):
    """이 컴퓨터에 맞는 시간 표 (윈도우 표가 없으면 리눅스 표)."""
    if is_windows is None:
        is_windows = os.name == "nt"
    return TIMINGS_WINDOWS if is_windows and TIMINGS_WINDOWS.exists() else TIMINGS


def load_timings(path=None):
    path = default_timings() if path is None else path
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {k: float(v) for k, v in data.items() if isinstance(v, (int, float))}


def weigh(modules, timings):
    """시험 파일마다 걸릴 시간 어림 {이름: 초}."""
    return {name: timings.get(name, suite.countTestCases() * GUESS_PER_TEST) for name, suite in modules}


def split(weights, count):
    """무거운 파일부터 가장 가벼운 갈래에 넣기(늘 같은 결과). → [[파일 이름…] × count]"""
    if count < 1:
        raise ValueError("갈래 수는 1 이상")
    shards = [[] for _ in range(count)]
    loads = [0.0] * count
    for name in sorted(weights, key=lambda n: (-weights[n], n)):
        i = min(range(count), key=lambda k: (loads[k], k))
        shards[i].append(name)
        loads[i] += weights[name]
    return [sorted(s) for s in shards]


def without_docs(modules, path=DOCS_ONLY):
    """배포 관문 갈래로 나눌 것: 전체에서 문서 모양 시험(docs_only.txt)을 뺀 것."""
    docs = set(read_list(path, dict(modules)))
    return [(name, suite) for name, suite in modules if name not in docs]


def parse_shard(text):
    try:
        index, count = (int(x) for x in text.split("/"))
    except ValueError:
        raise SystemExit(f"--shard 는 '갈래/갈래 수' 꼴이어야 합니다(예: 2/3): {text}")
    if not 1 <= index <= count:
        raise SystemExit(f"--shard {text}: 갈래 번호가 1~{count} 밖입니다")
    return index, count


def read_list(path, known):
    """목록 파일(한 줄에 시험 파일 하나, # 은 설명) → 이름 목록. 없는 이름이 있으면 멈춤(오타로 빠지지 않게)."""
    names = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if line:
            names.append(line if line.startswith("tests.") else f"tests.{line}")
    missing = [n for n in names if n not in known]
    if missing:
        raise SystemExit(f"{path}: 없는 시험 파일 {', '.join(missing)}")
    return names


class TimingResult(unittest.TextTestResult):
    """시험 파일마다 걸린 시간(준비·정리 포함)을 모음."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.module_seconds = {}
        self._mark = time.perf_counter()

    def _add(self, test):
        now = time.perf_counter()
        name = module_of(test) or type(test).__module__
        self.module_seconds[name] = self.module_seconds.get(name, 0.0) + (now - self._mark)
        self._mark = now

    def stopTest(self, test):
        super().stopTest(test)
        self._add(test)

    def addError(self, test, err):            # setUpClass 실패 같은 묶음 오류도 그 파일 시간에
        super().addError(test, err)
        if not isinstance(test, unittest.TestCase):
            self._add(test)


def run(names, modules, verbosity=2, timings_out=None):
    table = dict(modules)
    suite = unittest.TestSuite([table[n] for n in names])
    runner = unittest.TextTestRunner(verbosity=verbosity, resultclass=TimingResult)
    result = runner.run(suite)
    if timings_out:
        old = load_timings(timings_out)
        old.update({k: round(v, 2) for k, v in result.module_seconds.items()})
        Path(timings_out).write_text(json.dumps(dict(sorted(old.items())), ensure_ascii=False, indent=1) + "\n",
                                     encoding="utf-8")
    return result


def collect_logs(paths, out):
    """CI 로그들의 'TIMINGS {…}' 줄을 모아 시간 표 파일에 합침 → 모은 파일 수."""
    merged = load_timings(out) if Path(out).exists() else {}
    found = 0
    for path in paths:
        for line in Path(path).read_text(encoding="utf-8", errors="replace").splitlines():
            at = line.find(LOG_MARK + "{")
            if at < 0:
                continue
            data = json.loads(line[at + len(LOG_MARK):])
            merged.update({k: round(float(v), 2) for k, v in data.items() if k.startswith("tests.")})
            found += 1
    if not found:
        raise SystemExit("로그에서 'TIMINGS {…}' 줄을 찾지 못했습니다")
    Path(out).write_text(json.dumps(dict(sorted(merged.items())), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return found


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    pick = ap.add_mutually_exclusive_group(required=True)
    pick.add_argument("--shard", help="돌릴 갈래, 예: 2/3")
    pick.add_argument("--only", help="목록 파일에 적힌 시험 파일만 돌림")
    pick.add_argument("--list", type=int, metavar="N", help="N 갈래로 나눈 모습만 보여 줌")
    pick.add_argument("--collect-log", nargs="+", metavar="LOG", help="CI 로그의 TIMINGS 줄을 모아 --timings-out 에 씀")
    ap.add_argument("--timings", help="나눌 때 쓸 시간 표(기본: 리눅스 tests/timings.json, 윈도우 tests/timings-windows.json)")
    ap.add_argument("--timings-out", help="돌린 시험 파일마다 걸린 시간을 이 파일에 씀")
    ap.add_argument("-q", "--quiet", action="store_true", help="시험 이름을 하나하나 찍지 않음")
    args = ap.parse_args(argv)

    if args.collect_log:
        if not args.timings_out:
            raise SystemExit("--collect-log 는 --timings-out 과 같이 써야 합니다")
        print(f"로그 {collect_logs(args.collect_log, args.timings_out)}개의 시간을 {args.timings_out} 에 모았습니다")
        return 0

    modules = discover()
    total = sum(s.countTestCases() for _, s in modules)
    weights = weigh(without_docs(modules), load_timings(args.timings))
    table = dict(modules)

    if args.list:
        for i, names in enumerate(split(weights, args.list), 1):
            n = sum(table[x].countTestCases() for x in names)
            print(f"갈래 {i}/{args.list}: 파일 {len(names)}개, 시험 {n}개, 어림 {sum(weights[x] for x in names):.0f}초")
            for x in names:
                print(f"  {x}")
        return 0

    if args.only:
        names, label = read_list(args.only, table), f"목록 {args.only}"
    else:
        index, count = parse_shard(args.shard)
        names, label = split(weights, count)[index - 1], f"갈래 {index}/{count}"
    picked = sum(table[x].countTestCases() for x in names)
    print(f"{label}: 시험 파일 {len(names)}개, 시험 {picked}개 (전체 {len(modules)}개 파일·{total}개 시험 중)", flush=True)
    result = run(names, modules, verbosity=1 if args.quiet else 2, timings_out=args.timings_out)
    slow = sorted(result.module_seconds.items(), key=lambda kv: -kv[1])[:5]
    print(f"{label} 끝: 시험 {result.testsRun}개 · 오래 걸린 파일 " + ", ".join(f"{k} {v:.0f}초" for k, v in slow))
    print(LOG_MARK + json.dumps({k: round(v, 2) for k, v in sorted(result.module_seconds.items())}, ensure_ascii=False))
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
