"""학년도 계산 한 곳 (2026-12-28 업무 잇기 나7-①). 학년도는 3월 1일에 바뀜: 2027년 2월은 2026학년도.

전에는 같은 식이 파일마다 있어(10곳) 한 곳만 고치면 어긋날 수 있었다. 새 코드는 여기 of 만 쓴다(tests/test_schoolyear.py 가 막음).
"""

from datetime import date, datetime


def of(d=None):
    """날짜(date·datetime·'2027-02-28'·'2027-02-28T09:00:00'·파일 시각 숫자, 없으면 오늘) → 학년도."""
    if d is None:
        d = date.today()
    elif isinstance(d, str):
        d = date.fromisoformat(d[:10])
    elif isinstance(d, (int, float)):
        d = datetime.fromtimestamp(d)
    return d.year if d.month >= 3 else d.year - 1
