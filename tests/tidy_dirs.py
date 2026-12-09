"""시험용: 선생님 업무 폴더에 분류 폴더(올해 학년도 › 평가·공문·안내 …)가 이미 있는 모습.

F-c (선생님 2026-12-09 '아니요, 있는 폴더로만'): 자동 정리·첨부 분류는 없는 폴더를 만들지 않으므로,
'낱말로 바로 옮김' 을 시험하는 곳은 이 폴더들을 먼저 만들어 둠. 없는 폴더의 묻기는 tests/test_tidy_newdir.py.
"""

import time

from desk import fileorg


def make_category_dirs(work, ts=None, rules=fileorg.EXAMPLE_AI_FOLDERS):
    year = fileorg.school_year(ts or time.time())
    for line in rules.splitlines():
        name = line.split(":", 1)[0].strip()
        if name:
            (work / f"{year}학년도" / name).mkdir(parents=True, exist_ok=True)
