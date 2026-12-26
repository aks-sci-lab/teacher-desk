"""채팅 글이 '여러 일을 한 번에 시킨 말'인지 (에이전트에게 넘길지, AI 없이 규칙으로).

넘기는 때: 카드가 되는 일(넣기·보내기·쓰기 …)이 하나 이상 있고, 아래를 더해 둘 이상일 때.
- 카드가 되는 일: '넣고'·'등록해 줘'·'끊어주고'·'적어 둬'·'할 일 추가, 쪽지 전송' — 말끝이 달라도 같은 낱말표(_ACT·_HADA)로 봄
- 먼저 읽는 일: '쪽지 찾아서'·'공문 확인하고'·'이 쪽지 보고'
- 한 낱말로 두 곳에: '일정이랑 할 일에 넣어 줘'
묻는 말('어떻게 넣어?')은 아니지만 '넣어 줄 수 있어?' 는 시키는 말. 따옴표 안과 ':' 뒤 내용은 세지 않음.
한 가지만 시킨 말은 넘기지 않음 — 지금처럼 desk/chatact.py 가 카드 한 장으로(tests/test_agent_wants.py 가 양쪽을 지킴).
2026-12-27 진짜 AI 시험: 예전 규칙은 '…고'와 '… 줘' 몇 가지만 봐서 자연스러운 말 18개 중 7개만 넘어갔음.
"""

import re

from . import chatact

# (고 앞 모양, 어/아 모양, 은/ㄴ 모양) — '넣고'·'넣어 줘'·'넣은 뒤'
_ACT = (("넣", "넣어", "넣은"), ("잡", "잡아", "잡은"), ("적", "적어", "적은"), ("만들", "만들어", "만든"), ("쓰", "써", "쓴"), ("보내", "보내", "보낸"),
        ("전하", "전해", "전한"), ("끊", "끊어", "끊은"), ("올리", "올려", "올린"), ("남기", "남겨", "남긴"), ("돌리", "돌려", "돌린"), ("걸", "걸어", "건"))
_HADA = "추가|등록|기록|저장|작성|전달|발급|답장|표시|예약|체크|입력|메모|전송|발송|공지|처리"
_BARE = "추가|등록|발급|전송|발송|표시"          # '일정 등록, 할 일 추가' 처럼 '하다' 없이도 시키는 말
_READ = (("찾", "찾아", "찾은"), ("읽", "읽어", "읽은"), ("뽑", "뽑아", "뽑은"), ("고르", "골라", "고른"), ("살펴보", "살펴봐", "살펴본"), ("골라내", "골라내", "골라낸"))
_READ_HADA = "요약|정리|확인|검토|분석|참고"
_PLEASE = r"(?:줘|주세요|주십시오|주시고|주실래요?|주시겠어요?|주시면|주면|줄래요?|주라|줘요|줘라|다오|놔|놓아|둬|두세요|놓으세요|놔라|라|요|야\s*(?:돼|해))"
_THEN = r"(?:주고|두고|놓고|준\s*(?:다음|뒤|후)|둔\s*(?:다음|뒤|후)|주면서|보고|본\s*(?:다음|뒤|후)|서)"
_AFTER = r"\s*(?:다음|뒤|후)(?![가-힣]*\s*주)(?:에|엔)?"
_STOP = r"(?=\s*(?:[.!,~\n]|$))"


def _forms(verbs, hada):
    """이어 주는 말 → 정규식 글 ('넣고'·'넣어서'·'넣어 주고'·'넣은 뒤')."""
    go = "|".join(v[0] for v in verbs)
    eo = "|".join(v[1] for v in verbs)
    eun = "|".join(v[2] for v in verbs)
    return (rf"(?<![가-힣])(?:(?:{go})(?:고|으면서|면서)(?![가-힣])|(?:{eo})\s*{_THEN}(?![가-힣])|(?:{eun}){_AFTER})"
            rf"|(?:{hada})\s*(?:(?:하|을\s*하)(?:고|면서|며)(?![가-힣])|해\s*{_THEN}(?![가-힣])|한{_AFTER})")


_EO = "|".join(v[1] for v in _ACT)
P_ACT = re.compile(
    rf"(?P<then>{_forms(_ACT, _HADA)})"
    rf"|(?<![가-힣])(?:{_EO})\s*(?:{_PLEASE}|{_STOP})|(?:{_HADA})\s*(?:해\s*(?:{_PLEASE}|{_STOP})|(?:좀\s*)?부탁)"
    rf"|(?:{_BARE})(?=\s*(?:[,.·+&/\n]|및|$))")
P_READ = re.compile(_forms(_READ, _READ_HADA)
                    + r"|(?:쪽지|공문|메시지|메일|자료|파일|첨부|글|내용|거|것|이거|안내문|통신문)(?:를|을)?\s*(?:보고(?![가-힣])|봐서|보면서|본\s*(?:다음|뒤|후))")
# '알려 줘'는 받는 사람이 있을 때만 시키는 일('김○○ 선생님께도 알려 줘'), 아니면 묻는 말('일정 알려 줘')
P_TELL = re.compile(rf"(?<![가-힣])(?:알려|말해|말씀드려|안내해|공유해|부탁해|물어봐)\s*(?:{_PLEASE}|{_THEN}|{_STOP})|(?<![가-힣])(?:알리|안내하|공유하|부탁하)고(?![가-힣])")
P_WHO = re.compile(r"(?:께|에게|한테)(?:도|는|만)?(?![가-힣])|(?:쪽지|메시지|메신저)로")
# 읽고 나서 '할 일 뽑아 줘'·'일정 정리해 줘' — 받은 자료에서 할 일·일정을 만들어 달라는 말
P_PULL = re.compile(rf"(?<![가-힣])(?:뽑아|골라|추려|정리해)\s*{_PLEASE}")
P_SOURCE = re.compile(r"쪽지|공문|메시지|메일|자료|파일|첨부|안내문")
P_OUT = re.compile(r"할\s*일|투두|일정|마감")
# 두 곳에 한 번에: '일정이랑 (이번 주) 할 일에', '조퇴증하고 결석계'
_JOIN = r"(?:표|칸|목록)?(?:에|으로|로)?\s*(?:이랑|랑|하고|과|와|도|및|,|·|/|\+)\s*"
_KIND = (r"일정|달력|캘린더|스케줄", r"할\s*일|투두", r"조퇴증|외출증", r"결석계", r"회의록|가정\s*통신문|안내문|보고서|계획서")
P_BOTH = re.compile("|".join(rf"(?:{a}){_JOIN}(?:[가-힣0-9]+\s+){{0,2}}(?:{b})" for a in _KIND for b in _KIND if a != b))
# 카드로 만들 것이 하나도 없으면('이 표를 정리해서 다시 써 줘') AI 대화로
P_TARGET = re.compile(rf"{'|'.join(_KIND)}|마감|쪽지|메시지|메신저|답장|결석|조퇴|외출|{chatact.P_DOC.pattern}")
# 남에게 부탁할 내용은 시킨 일이 아님: '자료 정리해서 보내 달라고 쪽지 보내 줘'
P_ASKED = re.compile(r"(?:[가-힣]*(?:해서|하고|아서|어서)\s+)?[가-힣]*[해써내려어아]\s*달라고")
# '넣어 줄 수 있어?' 는 묻는 말이 아니라 부탁
P_CAN = re.compile(r"줄\s*수\s*(?:있어요?|있나요?|있을까요?|있니|있겠어요?|있으세요|있으실까요?)|줄\s*래요?|주실\s*수\s*있(?:어요?|나요?|을까요?|으세요|으실까요?)|"
                   r"주실\s*래요?|주시겠어요?|주겠어요?|주겠니|줄까요?(?=\s*\?)")


def head_of(text):
    """따옴표 안·':' 뒤를 뺀 시키는 말. '…해 줄 수 있어?' 는 '…해 줘' 로."""
    head = chatact.P_SPLIT.split(chatact.P_QUOTE.sub(" ", text or ""), maxsplit=1)[0]
    return re.sub(r"줘\s*[?？]", "줘. ", P_CAN.sub("줘", P_ASKED.sub(" ", head)))


def many(text):
    """시키는 일이 둘 이상인가."""
    head = head_of(text)
    if chatact.P_ASK.search(head) or not P_TARGET.search(head):
        return False
    acts, both, at = 0, 0, 0
    marks = sorted([(m.start(), m.end(), "act") for m in P_ACT.finditer(head)] + [(m.start(), m.end(), "tell") for m in P_TELL.finditer(head)])
    for start, end, kind in marks:
        part, at = head[at:start], max(at, end)   # 앞 일이 끝난 데부터 이 일까지
        if kind == "tell" and not P_WHO.search(part):
            continue
        acts += 1
        both += bool(P_BOTH.search(part))
    reads = len(P_READ.findall(head))
    if not acts and reads and P_SOURCE.search(head):
        pull = P_PULL.search(head)
        acts = int(bool(pull and P_OUT.search(head[:pull.start()])))
    return acts >= 1 and acts + both + reads >= 2
