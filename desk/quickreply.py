"""쪽지 빠른 답 칩 고르기 (12-08 갤럭시·아이폰식 사용성 점검 ④, 선생님 '묶음 1 작게 바로').

폰 문자 앱의 '추천 답장'처럼 답장 칸 위에 짧은 답 몇 개를 보여 줌(web/js/views/msgquick.js). 규칙만, AI·밖으로 보내기 없음:
1. 그 쪽지 글에 마감 날짜('12월 11일(금)까지 제출')가 있으면 맨 앞에 '네, 12/11(금)까지 하겠습니다.'
2. 선생님이 쿨메신저로 자주 보낸 짧은 답(보낸 쪽지에서 새로 쓴 첫 글이 한 줄·30자 이하, 두 번 넘게 쓴 것)
3. 모자라면 기본 '확인했습니다.'·'네, 알겠습니다.'·'감사합니다.'
같은 말(띄어쓰기·마침표만 다른 것)은 한 번만, 넷까지. 칩을 누르면 칸에 채우기만 하고 보내기는 선생님이 함.
"""

import re
from collections import Counter
from datetime import date

from . import extract

DEFAULTS = ["확인했습니다.", "네, 알겠습니다.", "감사합니다."]
MAX = 4
SHORT = 30            # 이보다 긴 글은 빠른 답으로 쓰지 않음
SENT_SCAN = 300       # 보낸 쪽지는 최근 것만 봄
WEEK = "월화수목금토일"
P_FILES = re.compile(r"\(첨부 파일:[^)]*\)?")
P_HAS_DIGIT_NAME = re.compile(r"\d{2,}")   # 번호·전화·날짜가 든 글은 그때만 쓴 답이라 빼고


def _key(s):
    return re.sub(r"[\s.,!~^]+", "", s or "")


def own_text(body):
    """쪽지 글에서 새로 쓴 부분만 (받는/보낸 사람 줄·첨부 줄·답장 아래 붙은 예전 글 뺌)."""
    text = extract.split_reply(extract.strip_who_line(body or ""))[0]
    return P_FILES.sub("", text).strip()


def deadline_reply(body, received_at=None):
    """쪽지 글의 가장 이른 마감 날짜(받은 날 이후) → '네, 12/11(금)까지 하겠습니다.' (없으면 None)."""
    try:
        ref = date.fromisoformat((received_at or "")[:10])
    except ValueError:
        ref = date.today()
    found = [e for e in extract.extract_events(own_text(body), ref) if e["kind"] == "deadline" and e["date"] >= ref.isoformat()]
    if not found:
        return None
    d = date.fromisoformat(min(e["date"] for e in found))
    return f"네, {d.month}/{d.day}({WEEK[d.weekday()]})까지 하겠습니다."


def frequent_replies(sent_bodies):
    """보낸 쪽지 글 목록 → 두 번 넘게 쓴 한 줄짜리 짧은 답 (많이 쓴 것부터)."""
    count, first = Counter(), {}
    for body in sent_bodies:
        t = " ".join(own_text(body).split())
        if not t or "\n" in own_text(body).strip() or len(t) > SHORT or P_HAS_DIGIT_NAME.search(t):
            continue
        k = _key(t)
        if not k:
            continue
        count[k] += 1
        first.setdefault(k, t)
    return [first[k] for k, n in count.most_common() if n >= 2]


def suggest(db, item):
    """item(id, body, received_at) → 빠른 답 글 목록 (넷까지)."""
    sent = [r["body"] for r in db.query(
        "SELECT body FROM items WHERE source = 'cool_sent' ORDER BY id DESC LIMIT ?", (SENT_SCAN,))]
    out, seen = [], set()
    for t in [deadline_reply(item["body"], item["received_at"]), *frequent_replies(sent), *DEFAULTS]:
        k = _key(t)
        if t and k and k not in seen:
            seen.add(k)
            out.append(t)
        if len(out) >= MAX:
            break
    return out
