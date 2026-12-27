"""앞 낱말의 받침을 보고 조사 고르기: josa('할 일', '이/가') → '할 일이' (12-28 점검 B13: 안내 글에 '이(가)' 가 그대로 나왔음)."""


def josa(word, pair):
    """pair 는 '받침 있을 때/없을 때' ('을/를'·'이/가'·'은/는'). 한글로 끝나지 않으면 '을(를)' 처럼 둘 다."""
    with_end, without = pair.split("/")
    last = word.strip()[-1:]
    if not "가" <= last <= "힣":
        return f"{word}{with_end}({without})"
    return word + (with_end if (ord(last) - ord("가")) % 28 else without)
