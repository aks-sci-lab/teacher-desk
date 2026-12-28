"""AI 채팅창에서 앱 기능 실행하기 (0.6.38, 선생님 2026-12-01 "부족한 거 같아서 구현 가능한 범위 안에서 확장해").

- 채팅창에 쓴 말이 '해 줘' 모양의 일 시키기면 AI 없이 규칙으로 알아듣고(assist·extract 의 날짜·시각 규칙),
  무엇을 할지 미리 채운 카드(plan)를 돌려줌. 화면은 카드의 칸을 고칠 수 있게 보여 주고,
  선생님이 [등록]·[보내기]·[저장] 을 눌러야 실제로 함 (이 파일은 알아듣기만, 실행은 원래 화면과 같은 API).
- 되돌리기 어려운 일(쿨메신저 쪽지, 파일 옮기기, 출결 저장)은 늘 미리보기 + 단추. 조퇴·외출증은 학부모 확인이
  필요해 원래 발급 양식을 채워서 엶.
- 묻는 말('일정 어떻게 넣어?', '쪽지 왔어?')은 일 시키기로 보지 않고 지금처럼 AI 답으로.
"""

import re
from datetime import date, datetime, timedelta

from . import absence, assist, callname, coolto, eventsay, extract, holidays, passtext, saytone, todowhen
from .bell import DEFAULT_PERIODS
from .config import folder_on, folder_off_text, tidy_on

# 끝이 '해 줘·넣어 줘·보내 줘' 처럼 시키는 말 (묻는 말은 빼기)
P_DO = re.compile(r"(?:넣어|추가해|추가|등록해|등록|잡아|적어|기록해|저장해|만들어|써|작성해|작성|보내|전해|전달해|발급해|끊어|"
                  r"정리해|정리|열어|띄워|보여|가|켜)\s*(?:줘|주세요|줄래|줄래요|주라|줘요|봐|라|요)?\s*[.!~]*\s*$")
P_ASK = re.compile(r"[?？]|어떻게|방법|왜|뭐야|뭐지|있어\s*$|있나|있니|할까|될까|되나|돼\s*$|되는지|하는지|해야\s*(?:해|돼|하나)")
P_TAIL = re.compile(r"\s*(?:좀\s*)?(?:을|를|로|으로|에|에다|에다가)?\s*(?:"
                    r"(?:넣어|추가해|등록해|잡아|적어|기록해|저장해|만들어|써|작성해|보내|전해|전달해|발급해|끊어|정리해|열어|띄워|보여|켜)"
                    r"\s*(?:줘|주세요|줄래|줄래요|주라|줘요|봐|라|요)?|(?:추가|등록|작성)(?:\s*(?:해\s*)?(?:줘|주세요))?)\s*[.!~]*\s*$")

P_EVENT = re.compile(r"일정|달력|캘린더|마감|스케줄")
P_EVENT_WORDS = re.compile(r"(?:달력|캘린더|일정표|스케줄)\s*(?:에|에다|에다가)?|(?:일정|마감)\s*(?:으로|로|을|를|에)?(?=\s|$)")
P_TODO = re.compile(r"할\s*일|투두|todo", re.I)
P_TODO_WORDS = re.compile(r"(?:할\s*일|투두|todo)\s*(?:목록|칸)?\s*(?:에|에다|에다가|로|으로|을|를)?", re.I)
# '박노을 부장님께 내일 연수 참석한다고 전해 줘': '쪽지' 라는 말이 없어도 (12-28 점검 A5). 부르는 말이 있어야 — 학생·학부모께 전할 말은 쪽지가 아님
P_TELL = re.compile(r"[가-힣]{2,4}\s*(?:선생님|선생|쌤|샘|부장님|부장|교감님|교감|교장님|교장)\s*(?:에게|께|한테)(?![가-힣]).*(?:전해|전달해)\s*(?:줘|주세요|줄래|줘요)?\s*[.!~]*\s*$", re.S)
P_COOL = re.compile(r"쪽지|메시지|메세지|쿨메신저|답장")
P_COOL_TO = re.compile(r"([가-힣]{2,5}?)\s*(?:선생님|선생|쌤|샘|부장님|부장|교감\s*선생님|교감님|교감|교장\s*선생님|교장님|교장|님)?\s*"
                       r"(?:에게|께|한테|앞으로)(?![가-힣])")
# 12-10 점검 부장 고-8·바: '교육연구부 선생님들께' 가 받는 사람 '선생님들' 이 됐음 → 부서 전체(나 빼고) 한 통
P_COOL_GROUP = re.compile(r"([가-힣]{1,10}(?:부|학년|과|실))\s*(?:선생님들|선생님\s*(?:전체|모두)|전체|모두|분들)\s*(?:에게|께|한테)(?![가-힣])")
P_QUOTE = re.compile(r"[\"“”'‘’「『](.+?)[\"“”'‘’」』]", re.S)
# 2026-12-09 진짜 PC 점검: '나에게 "…" 쪽지 보내 줘' 가 받는 사람을 못 알아들었음 → 설정의 내 이름(teacher_name)
P_COOL_ME = re.compile(r"(?:^|\s)(?:나|저|내|제)\s*(?:에게|한테|께)(?![가-힣])|(?:^|\s)(?:내게|나한테)(?![가-힣])")
P_COOL_WORDS = re.compile(r"(?:쿨\s*메신저|쿨메)\s*(?:로|으로)?|(?:쪽지|메시지|메세지|답장)\s*(?:로|으로|를|을)?(?=\s|$)")
P_ABSENCE = re.compile(r"결석계|결석\s*처리|결석\s*신고")
# 12-11 선생님 '20번 병결 결석계': 끝말(써 줘) 없는 짧은 지시도 결석계 카드로 — 번호·이름이 있고 묻는 말이 아닐 때만
P_ABS_SHORT = re.compile(r"결석계|결석\s*신고|병결|인정결|공결|기타결|미인정결|무단\s*결석")
P_ABS_TYPE = [("출석인정", re.compile(r"인정결|출석\s*인정|공결")), ("미인정", re.compile(r"미인정|무단")),
              ("질병", re.compile(r"병결|질병|아파|아픔|병원|감기|독감|장염|코로나")), ("기타", re.compile(r"기타결|기타"))]
P_FILEORG = re.compile(r"(?:파일|폴더)(?:(?!쪽지|일정|할\s*일).){0,20}정리")
# 0.6.93 정리 규칙 키우기: '정리 규칙 …' · '분류 규칙 …' 에 마음에 듦·안 듦·바꿔 달라는 말 (일 시키기 끝말이 없어도 알아들음)
P_TIDYRULE = re.compile(r"(?:정리|분류)\s*(?:규칙|기준)")
P_DOC = re.compile(r"보고서|회의록|계획서|계획안|계획(?:을|를)?\s*(?:(?:좀|하나|한\s*장|한\s*부|간단히|짧게|새로)\s*)*(?=(?:써|작성|만들어))|안내문|가정\s*통신문|통신문|기안문?|결과\s*보고|협조\s*요청|공문\s*(?:초안|작성)|문서|초안|서식|양식에\s*맞춰")
DOC_FILES, DOC_POOL = 5, 40   # 문서 카드에 보일 참고 파일 수, 학생 자료를 빼기 전 후보 수
P_DOC_DO = re.compile(r"(?:써|작성해|작성|만들어|초안\s*(?:써|잡아|만들어))\s*(?:줘|주세요|줄래|봐)?\s*[.!~]*\s*$")
# 2026-12-09 진짜 PC 점검: '회의록 초안 써 줘. 안건은 …' 처럼 시키는 말 뒤에 설명을 붙이면 문서 카드가 안 떴음 → 설명을 앞으로
P_DOC_LEAD = re.compile(r"^\s*(?P<cmd>[^.!?\n]*?(?:써|작성해|만들어)\s*(?:줘|주세요))\s*[.!]\s+(?P<rest>[^\n]+?)[.!]?\s*$")
P_TG_COOL = re.compile(r"^\s*(?:쿨\s*메신저\s*)?쪽지\s+(?![가-힣]*(?:해서|하고|보고|읽고|찾아서|읽어서)\s)([가-힣]{2,5})\s+(\S.*)$", re.S)   # '쪽지 정리해서 …' 는 이름이 아님
P_TG_PASS = re.compile(r"^\s*(?:\d{1,2}\s*번?\s*(?:학생)?\s*)?(?:조퇴|외출)\s*증?\s*(?:\d|$)")
P_NUMBER = re.compile(r"(?<!\d)(\d{1,2})\s*번(?!\s*째)")

# 화면 이름 → 화면 id (shell.registerView 의 id)
VIEWS = [
    ("today", "브리핑", r"브리핑|오늘\s*화면|첫\s*화면|받은\s*자료|받은\s*공문"),
    ("week", "주간 계획", r"주간\s*계획|주간"),
    ("messenger", "메신저", r"(?:쿨\s*)?메신저|수신함|받은\s*쪽지|쪽지함"),   # 옛 수신함 화면은 뺐음 (12-28 점검 A8·A19)
    ("edufine", "에듀파인", r"에듀파인"),
    ("curriculum", "교육과정", r"교육과정|편제표"),
    ("exam", "평가", r"평가"),
    ("calendar", "달력", r"달력|캘린더"),
    ("timetable", "시간표", r"시간표"),
    ("attendance", "출결", r"출결|출석부|결석계\s*목록|월별\s*통계|조퇴\s*목록"),
    ("classroom", "학급", r"학급|좌석|자리\s*배치|모둠|상담\s*기록"),
    ("lessons", "수업", r"수업(?:\s*(?:진도표|자료))?|진도표"),
    ("search", "검색", r"검색"),
    ("documents", "문서 작성", r"문서\s*작성"),
    ("tidy", "🧹 정리", r"파일\s*정리(?:\s*도우미)?|정리\s*도우미|정리\s*기다리는\s*파일|정리\s*(?:팝업|창)"),   # F1·F3: 업무 폴더 창 옆 '🧹 정리' 팝업
    ("files", "업무 폴더", r"업무\s*폴더|파일\s*탐색기|태그"),   # 업무 폴더 창 메뉴 화면 대신 떠 있는 폴더 창
    ("neis-fill", "나이스 입력", r"나이스\s*입력|나이스"),
    ("settings", "설정", r"설정|환경\s*설정"),
]
P_OPEN = re.compile(r"(?:화면|창|메뉴|탭)?\s*(?:을|를|로|으로)?\s*(?:좀\s*)?(?:열어|띄워|보여|가|켜|이동해|이동)\s*(?:줘|주세요|줄래|봐|라)?\s*[.!~]*\s*$")


def _today(today):
    return today or date.today()


P_DO_MID = re.compile(r"(?:넣어|추가해|등록해|잡아|적어|기록해|저장해|만들어|써|작성해|보내|전해|전달해|발급해|끊어|정리해)\s*(?:줘|주세요|줄래)")


P_SPLIT = re.compile(r"(?<!\d)[:：]|[:：](?!\d)")
# 2026-12-09 진짜 PC 점검: '이번 주 마감 … 정리해 줘'·'일정 보여 줘' 가 [달력에 일정 넣기] 카드로 잘못 뜸 →
# 일정·할 일 카드는 '넣어·추가·등록·잡아·적어·기록·저장·만들어·써' 처럼 더하는 말일 때만 (정리해·보여는 AI 가 답함)
P_ADD = re.compile(r"(?:넣어|추가해|추가|등록해|등록|잡아|적어|기록해|저장해|만들어|써)\s*(?:줘|주세요|줄래|줄래요|주라|줘요|봐|라|요|둬|놔)?")   # 내용 구분 ':' (리뷰 반영: '15:00' 같은 시각의 ':' 는 빼고)


def is_command(text):
    """시키는 말인가 (묻는 말·설명 요청은 아님). 따옴표 안·':' 뒤의 내용은 보지 않음."""
    t = (text or "").strip()
    if not t or len(t) > 2000:
        return False
    head = P_SPLIT.split(P_QUOTE.sub(" ", t), maxsplit=1)[0].strip().splitlines()[0] if t else ""
    if P_ASK.search(head):
        return False
    if P_SPLIT.search(t) and re.search(r"답장\s*$", head):   # '이 쪽지에 답장: 확인했습니다' (12-28 점검 A6)
        return True
    return bool(P_DO.search(head) or P_DO_MID.search(head))


P_PERIOD = re.compile(r"(?<![\d/.])([1-9](?:\s*(?:교시)?\s*(?:[~∼～\-–,·、/]|와|과|및|부터)\s*[1-9])*)\s*교시"
                      r"(\s*(?:수업\s*)?(?:이|을|가)?\s*(?:끝|마치|마친|이후|(?:직후|후|뒤|다음)(?=[\s에,.]|$)))?")
P_DAY_ONLY = re.compile(r"(?<![\d가-힣./])(\d{1,2})\s*일(?=\s*(?:에(?!\s*한)|까지|부터|날|오전|오후|아침|저녁|\d{1,2}\s*(?:시(?!간)|교시|:)))")


def _squash(text):
    return re.sub(r"\s+", " ", text or "").strip(" ,.·:;-~")


def _day_only(text, today):
    """'25일에 협의회' 의 날만 적은 말을 가장 가까운 앞날의 'M월 D일' 로 (12-28 점검 A2). 다른 날짜가 있거나 '3일 연수' 처럼 기간일 수 있으면 그대로."""
    m = None if extract.find_dates(text, today) else P_DAY_ONLY.search(text)
    d = todowhen.next_day(int(m[1]), today) if m else None
    return f"{text[:m.start()]}{d.month}월 {d.day}일{text[m.end():]}" if d else text


def _cut_dates_times(text, today):
    """글 속 날짜·시각 → (첫 날짜, 끝 날짜, 시각, 날짜·시각을 뺀 글)."""
    text = _day_only(text, today)
    found = extract.find_dates(text, today)
    start = found[0][2] if found else None
    end = found[0][3] if found else None
    time = extract.find_time(text)
    rest = text
    for s, e, *_ in sorted(found, reverse=True):
        rest = rest[:s] + " " + rest[e:]
    rest = extract.P_TIME_COLON.sub(" ", rest)
    rest = extract.P_TIME_KO.sub(" ", rest)
    rest = re.sub(r"(?:^|\s)(?:에|부터|까지|에서)(?=\s|$)", " ", rest)
    return start, end, time, rest


def _strip_tail(text):
    return _squash(P_TAIL.sub("", text))


def _josa_end(text):
    """끝에 남은 조사 하나 떼기 ('협의회를' → '협의회')."""
    return _squash(re.sub(r"(?<=[가-힣])(?:을|를|은|는|이|가|로|으로|에|에다|에다가)$", "", _squash(text)))


def _student(db, text):
    """글 속 'N번' 또는 명단의 이름 → 학생 한 명 {'number','name'} 또는 None."""
    students = db.students()
    m = P_NUMBER.search(text)
    if m:
        hit = [s for s in students if s["number"] == int(m.group(1))]
        if len(hit) == 1:
            return {"number": hit[0]["number"], "name": hit[0]["name"]}
        return {"number": int(m.group(1)), "name": ""}
    hit = [s for s in students if s["name"] and len(s["name"]) >= 2 and s["name"] in text]
    if len(hit) == 1:
        return {"number": hit[0]["number"], "name": hit[0]["name"]}
    return None


# ---------------------------------------------------------------- 알아듣기
def _adds(text):
    """시키는 말이 '더하기' 인가 (':' 앞 첫 줄 기준, 따옴표 안은 보지 않음)."""
    head = P_SPLIT.split(P_QUOTE.sub(" ", text or ""), maxsplit=1)[0].strip().splitlines()
    return bool(head and P_ADD.search(head[0]))


_CLOCK = r"(?:오전|오후|아침|저녁)?\s*\d{1,2}\s*(?:시(?!간)|:\d\d)"
_DAY = r"(?:\d{1,2}\s*월\s*\d|\d{1,2}\s*/\s*\d|\d{1,2}\s*일|오늘|내일|모레|[월화수목금토일]요일|(?:이번|다음|다다음)\s*주)"
P_NEXT_EVENT = re.compile(rf"(?:(?:이랑|랑|하고|과|와|및|그리고)\s+|[,·/+&]\s*)(?=(?P<clock>{_CLOCK})|{_DAY})|\s+(?=(?P<clock2>{_CLOCK}))")
P_NOT_EVENT = re.compile(rf"(?:{_CLOCK}|{_DAY})[^,]{{0,6}}?(?:까지|부터|~|-|종료|끝|마침|마감까지)")


def split_events(text, today=None):
    """'9시 교무회의랑 3시 협의회 일정 넣어 줘' → ['9시 교무회의', '3시 협의회 일정 넣어 줘']. 일정이 하나면 [text].
    양쪽 모두 내용이 있고 시각이 둘(또는 날짜가 둘)일 때만. '내일 학부모랑 3시 상담'·'월요일 회의, 3시 시청각실' 은 하나."""
    today = _today(today)
    if not P_EVENT.search(text) or P_TODO.search(text) or not _adds(text) or P_SPLIT.search(text) or P_QUOTE.search(text):
        return [text]
    parts, at = [], 0
    for m in P_NEXT_EVENT.finditer(text):
        left, right = text[at:m.start()], text[m.end():]
        if not re.search(_CLOCK if m["clock"] or m["clock2"] else _DAY, left):
            continue
        if P_NOT_EVENT.match(right) or re.search(r"부터\s*$|~\s*$", left):
            continue
        sides = [_cut_dates_times(x, today) for x in (left, right)]
        if all((d or t) and _josa_end(P_EVENT_WORDS.sub(" ", _strip_tail(rest))) for d, _, t, rest in sides):
            parts.append(left)
            at = m.end()
    return [*parts, text[at:]]


def _books(text, today):
    """'일정' 이라는 말이 없어도 날짜나 시각이 있고 '잡아 줘' 로 끝나면 일정 (12-28 점검 A5). '초안 잡아 줘' 는 문서."""
    if P_DOC.search(text) or not re.search(r"잡아\s*(?:줘|주세요|줄래|줘요|둬)?\s*[.!~]*\s*$", text):
        return False
    start, _, time, _ = _cut_dates_times(text, today)
    return bool(start or time)


def plan_event(text, today, db=None):
    if not (P_EVENT.search(text) or _books(text, today)) or P_TODO.search(text) or not _adds(text):
        return None
    more = split_events(text, today)[1:]
    if more:   # 카드는 한 장이라 첫 일정만 넣고 나머지는 알려 줌(여러 장은 에이전트가 만듦)
        text = f"{text[:text.index(more[0])]} 일정"
        text = re.sub(r"(?:이랑|랑|하고|과|와|및|그리고|넣고|[,·/+&])\s*일정$", " 일정", text)
    text, until = eventsay.clock_range(text)   # '2시부터 4시까지' 는 마감이 아니라 일정
    text, rep, unsure = eventsay.repeat(text, today)
    start, end, time, rest = _cut_dates_times(text, today)
    period = None if time or not db else P_PERIOD.search(rest)   # rest: 날짜를 뺀 글이라 '12/3, 4교시' 의 3 을 교시로 안 봄
    if period:   # '3교시'·'3~4교시' → 첫 교시 시작, '2교시 끝나고' → 마지막 교시가 끝나는 시각 (내용에는 교시를 남김)
        n, at = (re.findall(r"\d", period[1])[-1], "end") if period[2] else (period[1][0], "start")
        time = ((db.get_meta("timetable_periods") or DEFAULT_PERIODS).get(n) or {}).get(at)
    if rep and rep["days"] == 1 and not start:   # '매일 8시 …' 는 오늘부터
        start = today
    rest = _strip_tail(P_EVENT_WORDS.sub(" ", _strip_tail(rest)))
    deadline = bool(re.search(r"마감|제출|기한|회신" if end else r"마감|제출|까지|기한|회신", text))   # '15일부터 17일까지 기말고사' 는 기간 일정
    rest = _josa_end(re.sub(r"(?:^|\s)(?:마감|까지)(?=\s|$)", " ", rest))
    warn = []
    if not start:
        warn.append("날짜를 알아듣지 못했습니다. 날짜 칸을 채워 주세요.")
    elif start < today:
        warn.append("지난 날짜입니다.")
    if start and holidays.day_off(start):
        warn.append(f"{holidays.day_off(start)}입니다.")
    if rep and not end:
        warn.append(f"{rep['name']} 되풀이로 들었습니다. 언제까지 할지 골라 주세요(비우면 첫날 하루만 넣습니다).")
    elif unsure or rep:
        warn.append(f"'{unsure or rep['name']}' 되풀이는 알아서 넣지 못해 첫 일정만 담았습니다.")
    if until and rest:
        rest = f"{rest[:290]} (~{until})"
    if more:
        warn.append("일정이 둘 이상이라 첫 일정만 담았습니다. 따로 넣어 주세요: " + " / ".join(_josa_end(re.sub(r"\s*일정(?:으로|에|을)?$", "", _strip_tail(m))) for m in more))
    days = sorted({d[2] for d in extract.find_dates(text, today)})
    if not more and not end and len(days) > 1:   # '월요일, 수요일 3시 회의'
        warn.append(f"날짜가 {len(days)}개 보여 {start.month}/{start.day} 하나만 담았습니다. 나머지 날은 따로 넣어 주세요.")
    if not start and re.search(r"언제|며칠|몇\s*시", rest):   # '언제인지 찾아서 …' 를 제목으로 단 빈 카드 대신 AI 가 답하게
        return None
    return {"kind": "event", "date": start.isoformat() if start else "", "end_date": end.isoformat() if end else "",
            "time": time or "", "event_kind": "deadline" if deadline else "event",
            "category": extract.classify_line(rest, deadline) or "참고", "text": rest[:300], "warn": warn,
            **({"repeat": rep} if rep and not end else {})}


def plan_todo(text, today):
    if not P_TODO.search(text) or not _adds(text):
        return None
    head, colon, after = re.split(f"({P_SPLIT.pattern})", text, maxsplit=1) if P_SPLIT.search(text) else (text, "", "")
    start, _, time, rest = _cut_dates_times(head, today)
    rest = after if colon and after.strip() else rest
    rest = _josa_end(_strip_tail(P_TODO_WORDS.sub(" ", _strip_tail(rest))))
    return {"kind": "todo", "text": rest[:300], "date": start.isoformat() if start else "", "time": time or "",
            "warn": [] if rest else ["할 일 내용을 적어 주세요."]}


def reply_sender(item):
    """받은 쪽지 → (답장 받을 분, 'RE: 제목')."""
    from .telegram import P_COOL_SENDER, Bot
    from . import coolsend
    body = item.get("body") or ""
    sender = Bot.memo_text(body)[1] if P_COOL_SENDER.search(body) else ""
    return coolsend.clean_name(sender) or sender, coolsend.reply_title(item.get("title") or "")


def plan_cool(text, item=None, me=""):
    """'김철수 선생님께 "내일 회의 3시" 쪽지 보내 줘' / '이 쪽지에 답장: 확인했습니다'."""
    tg = P_TG_COOL.match(text)
    if not tg and (not (P_COOL.search(text) or P_TELL.search(text)) or not re.search(r"보내|전해|전달|답장", text)):
        return None
    reply = bool(re.search(r"답장", text))
    body = ""
    q = P_QUOTE.search(text)
    if q:
        body = q.group(1).strip()
        rest = text[:q.start()] + " " + text[q.end():]
    elif ":" in text or "：" in text:
        head, body = re.split(r"[:：]", text, maxsplit=1)
        rest, body = head, _strip_tail(body)
    else:
        rest = text
    to = ""
    group = P_COOL_GROUP.search(rest)
    m = None if group else P_COOL_TO.search(rest)
    mine = None if m or group or reply else P_COOL_ME.search(rest)
    if group:
        to = group.group(1)
        rest = rest[:group.start()] + " " + rest[group.end():]
    elif mine:
        to = (me or "").strip()
        rest = rest[:mine.start()] + " " + rest[mine.end():]
    elif m:
        names, start, end = coolto.expand(rest, m)   # '서마루, 박노을 선생님께' 는 두 분 모두
        to = ", ".join(names)
        rest = rest[:start] + " " + rest[end:]
    elif not reply:
        if tg and not q:   # 텔레그램 모양 '쪽지 이름 내용'
            to, rest = tg.group(1), tg.group(2)
    if not body:
        body = _strip_tail(P_COOL_WORDS.sub(" ", _strip_tail(rest)))
        body = re.sub(r"(?:^|\s)(?:이|그|이번|방금)\s*(?:쪽지|메시지|메세지)?\s*(?:에|에다|에다가)?(?=\s|$)", " ", body) if reply else body
        body = saytone.polite(_squash(body)) or _squash(body)
    plan = {"kind": "cool", "to": to, "title": "", "body": body[:4000], "reply_to": None, "warn": []}
    if reply and item and item.get("source") == "cool":
        sender, title = reply_sender(item)
        plan.update(reply_to=item["id"], title=title)
        if sender and not to:
            plan["to"] = sender
        elif to and to != sender:   # '이 쪽지 내용으로 ○○ 선생님께 답장' 처럼 다른 분이면 원래 보낸 분이 아니라 그분께 새 쪽지로
            plan["reply_to"] = None
    elif reply and not to:
        plan["warn"].append("답장할 쪽지를 열어 둔 채로 말하거나, 받는 사람 이름을 적어 주세요.")
    if not plan["title"] and plan["body"]:
        plan["title"] = plan["body"].splitlines()[0][:40]
    if group:   # 선생님 12-10 '한번에 보내게': 부서 전체(나 빼고) 한 통 — 화면 쓰기 칸에 부서 사람이 모두 들어감 (msgwho.js)
        plan["group"] = True
    if not plan["to"] and mine:
        plan["warn"].append("'나에게' 는 설정의 내 이름으로 보냅니다. ⚙ 설정에서 내 이름을 넣거나 이름 칸을 채워 주세요.")
    elif not plan["to"]:
        plan["warn"].append("받는 사람을 알아듣지 못했습니다. 받는 사람 칸을 채워 주세요.")
    if not plan["body"]:
        plan["warn"].append("보낼 내용을 적어 주세요.")
    return plan


def is_absence_short(db, text):
    """'20번 병결 결석계'·'김가온 병결' 처럼 끝말 없이 번호(이름)+결석 낱말만 쓴 짧은 지시인가."""
    first = (text or "").strip().splitlines()[0] if (text or "").strip() else ""
    if not first or len(first) > 40 or P_ASK.search(first) or not P_ABS_SHORT.search(first):
        return False
    if re.search(r"목록|통계|며칠|몇\s*(?:명|번|일)|누구|알려|보여|방법|양식\s*(?:찾|어디)", first):
        return False
    return bool(P_NUMBER.search(first) or _student(db, first))


def _register_note(db, who, start, grade):
    """출석부(결석계 표)에 그 날 그 학생 결석이 없으면 한 줄 알림 (막지 않음)."""
    if not who.get("number") and not who.get("name"):
        return None
    try:
        from . import register
        if register.absence_on(db, who.get("number"), who.get("name") or "", start, grade):
            return None
    except Exception:   # 출석부를 못 읽어도 카드는 띄움
        return None
    label = f"{who['number']}번" if who.get("number") is not None else who.get("name")
    return (f"출석부에는 {start.month}/{start.day} {label} 결석 표시가 없습니다. "
            "그대로 쓰면 저장할 때 출석부에도 결석으로 적힙니다.")


def plan_absence(db, text, today, config, short=False):
    if not P_ABSENCE.search(text) and not (short and P_ABS_SHORT.search(text)):
        return None
    who = _student(db, text) or {"number": None, "name": ""}
    found = extract.find_dates(text, today)
    if re.search(r"어제", text) and not found:
        found = [(0, 0, today - timedelta(days=1), None)]
    start = found[0][2] if found else today
    end = (found[0][3] if found else None) or (found[1][2] if len(found) > 1 else None) or start
    kind = next((k for k, rx in P_ABS_TYPE if rx.search(text)), "")
    warn, same = [], [] if who["name"] else callname.choices(text, db.students())
    if same:
        warn.append(callname.ask_which(same))
    elif not who["name"]:
        warn.append("학생을 알아듣지 못했습니다. 번호 칸을 확인해 주세요." if not who["number"]
                    else f"학생 명단에 {who['number']}번이 없습니다.")
    if not kind:
        warn.append("결석 종류를 골라 주세요.")
    if not found:
        warn.append("날짜를 말하지 않아 오늘로 넣었습니다. 다른 날이면 시작·끝 칸에서 고쳐 주세요.")
    note = _register_note(db, who, start, (config or {}).get("grade", ""))
    if note:
        warn.append(note)
    days = None
    if end >= start:
        try:
            days = len(absence.school_dates(db, start, end, config["grade"]))
        except absence.AbsenceError:
            days = None
    return {"kind": "absence", "student_number": who["number"], "student_name": who["name"],
            "absence_type": kind or "질병", "reason": {"질병": "질병(병결)", "출석인정": "출석인정", "미인정": "미인정",
                                                     "기타": "기타"}.get(kind, ""),
            "start_date": start.isoformat(), "end_date": max(start, end).isoformat(), "days": days, "warn": warn, **({"choices": same} if same else {})}


def plan_pass(db, text, today):
    if not re.search(r"조퇴|외출", text) or P_ABSENCE.search(text):
        return None
    req = passtext.read(text, db.students(), today)
    got = (req["kind"], [str(req["number"]), *req["times"]]) if req else None
    if not got:
        if not re.search(r"(?:조퇴|외출)\s*증?\s*(?:을|를)?\s*(?:써|끊어|발급|만들어)", text):
            return None
        got = ("early" if "조퇴" in text else "out", [])
    kind, args = got
    who = _student(db, text)
    if not who or not who["name"]:
        n = int(args[0]) if args and str(args[0]).isdigit() else (who or {}).get("number")
        hit = [s for s in db.students() if n is not None and s["number"] == n]
        who = {"number": n, "name": hit[0]["name"] if len(hit) == 1 else ""}
    times = [t for t in args[1:3]]
    same = [] if who["name"] else callname.choices(text, db.students())
    warn = [] if who["name"] else [callname.ask_which(same) if same else "학생을 알아듣지 못했습니다. 양식에서 골라 주세요."]
    if req and req["problem"]:
        warn.append(req["problem"])
    return {"kind": "pass", "pass_kind": kind, "student_number": who["number"], "student_name": who["name"],
            "date": ((req and req["day"]) or today).isoformat(), "time_out": times[0] if times else "",
            "time_return": times[1] if len(times) > 1 else "", "warn": warn, **({"choices": same} if same else {})}


def plan_fileorg(text):
    if not P_FILEORG.search(text):
        return None
    # F-c (12-09 업무 흐름 검토 '라' = 예, 정하는 법 하나): '파일 정리해 줘' 는 업무 폴더 전체를 AI 로 다시 나누는 카드 대신
    # 새 파일 자동 정리와 같은 '🧹 정리' 팝업(정리 기다리는 파일)을 엶. 자료 정리를 끈 PC 는 화면이 ⚙ 설정을 엶.
    # (예전 AI 분류 카드 fileorgCard·/api/fileorg 는 코드만 남김 — 선생님 12-08 '나누기는 숨김')
    return {"kind": "open", "view": "tidy", "label": "🧹 정리"}


def plan_doc(db, text, config=None):
    from . import docask
    if not P_DOC.search(text) or not P_DOC_DO.search(text) or docask.is_small(text):
        return None
    task = re.sub(r"(계획)(?:을|를)?(?:\s*(?:좀|하나|한\s*장|한\s*부|간단히|짧게|새로))*$", r"\1", _squash(P_DOC_DO.sub("", text)))
    return doc_card(db, _squash(re.sub(r"^(?:업무\s*폴더\s*(?:보고|참고해서|참고해)\s*)", "", task)), config)


def doc_card(db, task, config=None):
    """쓸 글 → 문서 만들기 카드(참고할 업무 폴더 파일을 골라 둠).
    form: 채워서 낼 양식으로 보이는 차례(1 = 양식 자리에 먼저), old: 작년 것이면 그 학년도(짜임만 본뜸).
    화면이 앞 세 개를 미리 체크하므로 학생 정보가 든 파일은 목록에 넣지 않고(left: 그래서 뺀 수, 문서 만들기와 같은 studentdoc 거르기),
    학생이 한 명이라도 나오면 목록에는 두되 student 로 표시해 화면이 체크를 꺼 둠(이름은 가려도 그 학생 이야기는 AI 로 나가므로)."""
    files, left = [], 0
    if config is not None and not folder_on(config):   # F4 업무 폴더 쓰기 끔: 색인에서 찾지 않음
        return {"kind": "doc", "task": task[:300], "files": [], "left": 0, "warn": [folder_off_text(config) + "."]}
    try:
        from . import folderdoc, foldersearch, formguess, oldvalues, studentdoc
        folderdoc.ensure_schema(db)
        names, staff = studentdoc.known_names(db, config), studentdoc.staff_names(db, config)
        want = foldersearch.target_year(task, folderdoc.school_year())
        for i, f in enumerate(folderdoc.search(db, task, limit=DOC_POOL, one_copy=True)):
            row = db.one("SELECT path, text, mtime, summary FROM folder_files WHERE path = ?", (f["path"],))
            if not row:
                continue
            text, year = row["text"] or "", oldvalues.year_of(row)
            if studentdoc.has_students(f["path"], text, names):
                left += i < DOC_FILES   # 뒤쪽에 스친 것까지 세면 늘 알림이 뜸
                continue
            folder, _, name = f["path"].replace("\\", "/").rpartition("/")
            files.append({"path": f["path"], "name": name, "dir": folder, "mtime": row["mtime"], "score": f.get("score", 0), "text": text,
                          **({"old": year} if want and year and year < want else {}),
                          "student": studentdoc.mentions_student(f["path"], text, names, staff)})   # [이름, 확실한지]
            if len(files) >= DOC_FILES:
                break
        forms = formguess.best(files, task, str((config or {}).get("school_name") or ""))   # 맨 앞 하나를 양식 자리에 먼저 놓음
        for x in files:
            del x["text"]
            if x["path"] in forms:
                x["form"] = 1 + forms.index(x["path"])
    except Exception:   # 색인이 없어도 카드는 보여 줌
        files = []
    return {"kind": "doc", "task": task[:300], "files": files, "left": left,
            "warn": [] if files else ["업무 폴더 색인에서 참고할 파일을 찾지 못했습니다. 파일 탐색기에서 업무 폴더를 읽거나 파일을 고르세요."]}


def plan_open(text):
    t = _squash(text)
    if len(t) > 24 or not P_OPEN.search(t):
        return None
    name = _squash(P_OPEN.sub("", t))
    for vid, label, rx in VIEWS:
        if re.fullmatch(rf"(?:{rx})(?:\s*(?:화면|창|메뉴|탭))?", name, re.I):
            return {"kind": "open", "view": vid, "label": label}
    return None


def plan(db, config, text, today=None, item=None, ctx=None):
    """채팅창 글 → 미리 채운 카드 dict (kind 포함) 또는 None (일 시키기가 아니면 지금처럼 AI 로).
    ctx: 화면이 알려 준 것 {talk, doc, doc_name, attached} — 문서 써 달라는 말에만 씀 (docask.py)."""
    from . import docask
    today = _today(today)
    text = (text or "").strip()
    if not text or len(text) > 2000:
        return None
    doc, core = docask.plan(db, config, text, ctx or {}, item)
    if (ctx or {}).get("attached"):   # 파일을 붙인 말: 문서 써 달라는 것만 여기서, 나머지는 그 파일을 읽고 AI 가 답함
        return doc
    lead = P_DOC_LEAD.match(text)
    if lead and P_DOC.search(lead["cmd"]) and not P_ASK.search(lead["rest"]):
        text = f"{lead['rest']} {lead['cmd'].strip()}"
    first = text.splitlines()[0]
    opened = plan_open(first)
    if opened:
        return opened
    if (config or {}).get("dev_mode"):   # 시키는 말이 둘 이상이면 카드 여러 장으로 (개발 중 기능, 에이전트 AG2)
        from . import agent
        if agent.wants(config, text) and not (doc and core != text and not agent.wants(config, core)):   # '이 쪽지 보고 계획서 써 줘' 는 한 가지 일
            return {"kind": "agent", "ask": text, "item_id": item["id"] if item else None}
    named = callname.expand(text, db.students() if db else [])[0]   # '가온이 결석계' → '김가온이 결석계'
    if is_absence_short(db, named) and not is_command(text):
        p = plan_absence(db, named, today, config, short=True)
        if p:
            return p
    if P_TIDYRULE.search(text) and not P_ASK.search(text):
        return {"kind": "tidyrules", "text": text[:1500], "warn": []}
    if doc:   # '상담 일정 안내문 써 줘' 가 일정 카드로 가지 않게 먼저
        return doc
    if not is_command(text) and not P_TG_COOL.match(text) and not (P_TG_PASS.match(first) and assist.intent(first)):
        return None   # '쪽지 김철수 내용'·'7번 조퇴 1시 30분' 같은 텔레그램 모양은 끝말 없이도
    for fn in (lambda: plan_absence(db, named, today, config), lambda: plan_pass(db, named, today),
               lambda: plan_cool(text, item, (config or {}).get("teacher_name", "")), lambda: plan_fileorg(text), lambda: plan_todo(text, today),
               lambda: plan_event(text, today, db), lambda: plan_doc(db, text, config)):
        p = fn()
        if p:
            return _tidy_gate(p, config)
    return None


TIDY_OFF = "자료 정리가 꺼져 있습니다. ⚙ 설정 → 자료 정리에서 켠 뒤 다시 말해 주세요."


def _tidy_gate(p, config):
    """F4: 자료 정리를 끈 PC 에서는 파일 정리 카드에 알림을 붙임 (화면은 [실행]을 막음)."""
    if p.get("kind") == "fileorg" and config is not None and not tidy_on(config):
        p = {**p, "warn": [*p.get("warn", []), TIDY_OFF if folder_on(config) else folder_off_text(config) + "."], "off": True}
    return p


# ---------------------------------------------------------------- 바로 답하는 읽기 명령 (텔레그램과 같은 글)
def quick_answer(db, config, text, bot, today=None, now=None):
    """시간표('2-3 시간표'·'빈 시간 김철수')·'오늘 할 일'·'내일 수업' 같은 텔레그램 읽기 명령 → 글, 아니면 None."""
    today = _today(today)
    now = now or datetime.now()
    tt_intent = assist.timetable_intent(text)
    if tt_intent:
        kind, args = tt_intent
        if kind == "progress":           # 수업 진도표 R4: '3반 진도'
            return bot.progress_text(args.get("cls", ""))
        tt = db.get_meta("timetable")
        if not tt:
            return "불러온 시간표가 없습니다. 시간표 화면에서 학교 시간표 엑셀을 불러오세요."
        from . import timetable
        if kind == "free":
            if not args["names"]:
                return "같이 비는 시간을 볼 선생님 이름을 함께 적어 주세요. 예: 빈 시간 김철수 이영희 (나는 자동으로 들어갑니다)"
            chosen = []
            for name in args["names"]:
                found = bot.free_candidates(tt, name)
                if not found:
                    return f"시간표에서 '{name}' 선생님을 찾지 못했습니다. 이름을 다시 확인하세요."
                if len(found) > 1:
                    return (f"'{name}' 이(가) 여러 명입니다. 이름을 더 정확히 적어 주세요: "
                            + ", ".join(bot.teacher_label(tt, t) for t in found[:9]))
                chosen.append(found[0])
            return bot.free_text(tt, chosen, args["next"], today)
        cls = timetable.find_class(tt, args["cls"])
        if not cls:
            return f"시간표에 {args['cls']} 학급이 없습니다."
        if kind == "class_now":
            return bot.class_now_text(tt, cls, now)
        days = assist.lesson_days(args["text"], today)[:5] or [today + timedelta(days=7 - today.weekday())]
        return "\n".join(bot.class_day_text(tt, cls, d, today) for d in days)
    got = assist.intent(text)
    if got and got[0] == "brief" and len(text) <= 20:
        return bot.answer("today", today=today)
    if got and got[0] == "lessons" and re.search(r"내\s*수업|수업\s*(?:뭐|몇|알려|보여)|오늘\s*수업|내일\s*수업|[월화수목금]요일\s*수업", text):
        return bot.lessons_text(text, today=today)
    return None
