"""짧은 쿨메신저 쪽지는 AI 요약을 만들지도 보여 주지도 않음 (선생님 2026-12-23 "내용이 적으면 요약을 안해도 되").

쪽지 목록·창, 브리핑, 텔레그램이 모두 이 기준 하나를 씀. 일정 후보(날짜)는 수집할 때 규칙으로 따로 뽑고(extract),
할 일은 브리핑 요약(ai.weekly_summary)이 뽑으므로 여기서 요약을 건너뛰어도 그대로.
"""

import re

from . import extract

LIMIT = 100   # '(보낸 사람: …)'·첨부 줄을 뺀 글이 이 글자 수 이하면 짧은 쪽지 (원문이 요약과 비슷한 길이)
P_FILES_LINE = re.compile(r"\(첨부 파일:[^\n]*\)?")


def is_short(source, body, file_path=None):
    """짧은 쿨메신저 쪽지인지. 받은 파일 폴더에서 읽은 첨부 파일(쪽지 기록 .udb#번호가 아님)은 쪽지가 아님."""
    if source != "cool" or (file_path and ".udb#" not in file_path.lower()):
        return False
    text = extract.P_MEMO_WHO_LINE.sub("", (body or "").rstrip())
    return len(P_FILES_LINE.sub("", text).strip()) <= LIMIT
