"""서버 API 를 기능별로 나눈 부분 (0.6.41). 각 파일의 @api 가 길 목록(ROUTES, desk/webguard.py — server.py 가 다시 내보냄)에 등록됩니다.

새 API 파일을 만들면 아래 MODULES 에 **한 줄**만 더합니다(abc 차례). desk/server.py 는 고치지 않습니다(뼈대 줄기 S2a, 2026-12-10).
- 파일 맨 위는 `from ..server import *` (도우미 need·check_date·api·capture_api 등).
- 파일을 그대로 받는 길은 `@api(..., raw=True)`, 사용 기록에 안 남길 길은 `quiet=True`,
  다른 PC 가 드라이브를 쓰는 중(읽기 전용)에도 열어 둘 길은 `cloud_open=True`.
- 브라우저 확장이 부르는 길(/capture…)은 `@capture_api` (capture.py).

폴더를 훑어 저절로 불러오지 않는 까닭: 학교 PC 업데이트(robocopy /E)는 지운 파일을 남겨 두어,
지운 API 파일이 다시 불려 살아날 수 있음. 목록에 빠진 파일은 시험(tests/test_api_registry.py)이 잡음.
"""

import importlib

MODULES = (
    "agent",
    "ai",
    "aichat",
    "aiprivacy",
    "asks",
    "attendance",
    "capture",
    "cooltest",
    "coursecloud",
    "curriculum",
    "decks",
    "docsource",
    "edufine",
    "evalaihelp",
    "evalcloud",
    "evaldash",
    "evalmissing",
    "evalrun",
    "evalseats",
    "evalseteuk",
    "evaltake",
    "evalterm",
    "evalwb",
    "examlock",
    "files",
    "hwpedit",
    "itemraw",
    "lessonbeyond",
    "lessonbook",
    "lessons",
    "lessonslides",
    "messenger",
    "msgdates",
    "msgdrafts",
    "msgrelated",
    "mydata",
    "pumui",
    "roster",
    "rosteryear",
    "saveas",
    "school",
    "selfeval",
    "slidedraft",
    "slidedress",
    "slidenotes",
    "slidetalk",
    "startnote",
    "tidyhist",
    "tidywait",
    "timetable",
    "today",
    "uploadpick",
    "whatsnew",
    "xlsxedit",
)


def load_all():
    """desk/server.py 맨 아래에서 한 번 부름(위의 도우미를 다 만든 뒤라야 서로 불러 쓸 수 있음)."""
    for name in MODULES:
        importlib.import_module(f"{__name__}.{name}")
