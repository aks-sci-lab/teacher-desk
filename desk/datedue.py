"""한 줄에 날짜가 여럿일 때 어느 것이 마감인지 (12-28 점검 M21: '오늘 회의에서 말씀드린 자료를 12/18(금)까지' 가 오늘 마감으로 들어감).

- '까지' 가 붙은 날짜가 있으면 그 날짜(와 '1학년 12/29, 2학년 12/30까지' 처럼 나란히 적은 앞 날짜)만 마감.
- 없으면 예전처럼 줄에 '마감·기한·회신' 이 있을 때 모두 마감. '회신 주신 선생님들 고맙습니다' 처럼 끝난 말은 뺌.
- '12/7(월)에 안내한 …', '오늘 회의에서 말씀드린 …' 은 지난 일을 가리키는 날짜라 일정이 아님.
"""

import re

NEAR = 20
P_DONE = re.compile(r"(?:회신|답장|답변|제출|신청|등록|보고)\s*(?:을|를)?\s*(?:해\s*)?(?:주신|주셔서|주셨|하신|감사(?!하겠|드리겠)|고맙(?!겠)|고마)")
P_HOURS = re.compile(r"(?:부터|[~∼～\-–])\s*(?:오전|오후)?\s*\d{1,2}\s*(?:시|:\s*\d{2})[^가-힣]{0,6}(?:반|\d{1,2}\s*분)?\s*까지")
P_COUNT = re.compile(r"\d\s*(?:명|개|팀|건|부|권|쪽|장|교시)\s*까지")
P_LIST = re.compile(r"\s*(?:\([^)]*\))?\s*(?:\d{1,2}:\d{2}|\d{1,2}시)?\s*[,·/]\s*(?:[가-힣\d]{1,8}\s*[:：]?\s*)?$")
P_SAID = re.compile(r"\s*(?:\([^)]*\))?\s*(?:에|의|자|날)?\s*(?:[가-힣]+\s+){0,3}?(?:말씀\s*(?:드린|드렸던|하신)|(?:안내|공지|전달|요청|논의|협의|배부|발송)\s*(?:드린|드렸던|한|했던|된|하신)"
                    r"|(?:보내|알려|나눠|나누어)\s*(?:드린|드렸던|주신)|보낸|나눈)(?![가-힣])")


def split(line, dates, ref):
    """dates(extract.find_dates 결과) → ({마감인 번호}, {일정이 아닌 번호})."""
    due, said = set(), set()
    asks = any(w in line for w in ("제출", "신청", "접수", "등록", "회신", "마감"))
    for i, (_start, end, d, end_d) in enumerate(dates):
        stop = dates[i + 1][0] if i + 1 < len(dates) else len(line)
        near = line[end:min(stop, end + NEAR)]
        if "까지" in near and not P_COUNT.search(near) and (asks or not P_HOURS.search(near)):
            due.add(i)
        elif d <= ref and not end_d and P_SAID.match(line[:stop], end):
            said.add(i)
    if due:
        for i in range(len(dates) - 2, -1, -1):
            if i + 1 in due and P_LIST.fullmatch(line[dates[i][1]:dates[i + 1][0]]):
                due.add(i)
        return due, said
    bare = P_DONE.sub(" ", line)
    if any(w in bare for w in ("마감", "기한", "회신")) or ("까지" in bare and any(w in bare for w in ("제출", "신청", "등록", "보고"))):
        due = {i for i in range(len(dates)) if i not in said}
    return due, said
