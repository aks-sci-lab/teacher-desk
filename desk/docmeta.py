"""문서 본문에 남은 AI 말 빼기 (2026-12-24 학교 PC 점검 6번: "제공된 참고 자료에는 … 없어" 같은 줄이 문서에 그대로 남음).

글을 AI 에게 시킬 때도 쓰지 말라고 하지만 지키지 않을 때가 있어, 여기서 한 번 더 거름. 뺀 말은 버리지 않고 화면 알림으로 돌려줌
(무엇이 모자란지 선생님이 아셔야 하므로). 학교 문서에도 나올 수 있는 말이라 '자료'와 '없다'가 한 문장에 같이 있을 때만 봄.
"""

import re

CHECK = "(확인 필요)"
HIDDEN = "[이름1]·[학생2]·[학번1]·[전화1]·[이메일1] 처럼 대괄호로 적힌 것은 가려 둔 진짜 값이다. 그대로 옮겨 쓰고, 바꾸라거나 확인하라는 말은 하지 않는다."   # 가림 표시(privacy.py)를 AI 가 모르고 "실제 값으로 바꾸세요" 라고 적었음 (12-24 C4)
CUT_NOTE = "(※ 답변이 길어 출력 한도에서 멈췄습니다. 여기까지만 쓴 답입니다.)"   # 스스로 이어 받고도(aicont.py) 못 마친 답 끝에 붙임. 화면은 bodyput.js·aidock-more.js 가 앞부분 글자로 알아봄
REFUSE = re.compile(r"\s*(?:정말\s*)?죄송|[^\n]{0,80}(?:도와|작성해|써|만들어|제공해)\s*드릴\s*수\s*(?:가\s*)?없")   # 답의 첫 줄에서만 봄
# 문서 앞뒤의 AI 말. '문의 사항은 … 말씀해 주세요' 처럼 가정통신문에도 나오는 말은 넣지 않음
HELLO = re.compile(r"\s*(?:\*\*)?결론(?:\*\*)?\s*[:：]|\s*(?:네|알겠습니다)[,.!]|.{0,40}(?:요청|말씀|부탁)하신\s.{0,40}(?:입니다|이에요|예요)[.!]?\s*$"
                   r"|.{0,60}(?:초안|문서|글)을\s*(?:새로\s*)?(?:썼|써\s*봤|만들었|작성했|정리했).{0,6}[.!]?\s*$")
BYE = re.compile(r"도움이\s*되(?:셨|었|시|길)|(?:고칠|고치실|수정할|수정이|바꿀|다듬을|보완할)\s*(?:곳|부분|내용|필요)?.{0,20}(?:말씀|알려)\s*(?:해\s*)?주|다른\s*요청"
                 r"|※.{0,120}(?:넣지|적지|쓰지|지어내지)\s*않았|이어서\s*(?:쓸까요|작성할까요|써\s*드릴)")
META = re.compile(
    r"(?:제공(?:된|해\s*주신)|주어진|첨부(?:된|해\s*주신)|보내\s*주신|전달받은|참고)\s*(?:업무\s*|참고\s*|관련\s*)*(?:자료|파일|문서)(?:들)?(?:에는?|에서는?|만으로는?|\s*상에?는?)[^.\n|]{0,60}?"
    r"(?:없(?:어|음|습니다|다|으므로|는|기)|않(?:아|음|았|습니다|는)|못(?:함|했|해)|부족|확인되지|찾을\s*수)"
    r"|(?:저는|제가)\s*(?:AI|인공지능)|요청하신\s*(?:문서|내용|대로)[^.\n|]{0,40}(?:작성|정리)(?:했|하였|해)|더\s*필요하(?:시면|신)|도와\s*드리"
    r"|자료에\s*(?:없는|나오지\s*않은|명시되지\s*않은)[^.\n|]{0,30}(?:지어내|표시(?:했|하였)|비워|남겨)")


def _cut(text):
    """문장 단위로 AI 말만 뺌 → (남은 글, 뺀 문장들)."""
    parts = re.split(r"(?<=[다요음함됨임])\.\s+|(?<=\.)\s+(?=[가-힣A-Z(])", text)
    gone = [p for p in parts if META.search(p)]
    if not gone:
        return text, []
    left = ". ".join(p.rstrip(". ") for p in parts if not META.search(p)).strip(" ,-·※•○◦")
    return left, [re.sub(r"^[\s\-*•○◦※#]+", "", p).strip() for p in gone]


def strip_note(text):
    """→ (끊김 안내를 뺀 글, 안내가 있었는지). 글 모양으로 짐작하지 않음."""
    body = (text or "").rstrip()
    return (body[:-len(CUT_NOTE)].rstrip(), True) if body.endswith(CUT_NOTE) else (text, False)


def split_cut(text):
    """AI 답 → (안내 문장을 뺀 글, 중간에 끊겼는지). CLI 는 끊겼다는 표시가 없어 글 모양(안 닫힌 표 줄·괄호, 쉼표로 끝남)으로 봄."""
    body, cut = strip_note((text or "").rstrip())
    lines = body.split("\n")
    last = lines[-1].strip()
    if last.startswith("|") and not last.endswith("|"):
        cut = True
        lines.pop()   # 반만 온 표 줄은 날글자로 남으므로 뺌
    elif last.count("(") > last.count(")") or re.search(r"[,，·(]$", last):
        cut = True
    return "\n".join(lines).rstrip(), cut


def refusal(text):
    """문서 대신 '도와드릴 수 없습니다' 같은 짧은 말만 왔으면 그 말, 아니면 None. 제목·표가 있으면 문서로 봄."""
    t = (text or "").strip()
    return t if t and len(t) < 300 and not re.search(r"^\s*[#|]", t, re.M) and REFUSE.match(t) else None


def strip_ends(text):
    """맨 앞 '요청하신 …입니다'·'결론: …' 과 맨 끝 '더 고칠 곳이 있으면 말씀해 주세요' 줄을 뺌."""
    lines = (text or "").split("\n")
    for _ in range(4):
        i = next((i for i, x in enumerate(lines) if x.strip()), None)
        if i is None or not HELLO.match(lines[i]) or not any(x.strip() for x in lines[i + 1:]):
            break
        lines = lines[i + 1:]
    while len(lines) > 1 and (not lines[-1].strip() or (not lines[-1].lstrip().startswith("|") and BYE.search(lines[-1]))):
        lines.pop()
    return "\n".join(lines).strip("\n")


def strip_doc(text):
    """마크다운 문서 글 → (AI 말 뺀 글, 뺀 말들). 표 칸은 '(확인 필요)' 로, 그 바람에 빈 큰 제목 아래에도 한 줄."""
    out, gone = [], []
    for line in (text or "").split("\n"):
        if not META.search(line):
            out.append(line)
            continue
        if line.lstrip().startswith("|"):
            cells = line.split("|")
            for i, c in enumerate(cells):
                left, g = _cut(c)
                if g:
                    cells[i] = f" {left or CHECK} "
                    gone += g
            out.append("|".join(cells))
            continue
        m = re.match(r"\s*(?:[-*•○◦]|※|#{1,3})?\s*", line)
        left, g = _cut(line[m.end():])
        gone += g
        if left:
            out.append(m.group(0) + left)
        elif any(x.lstrip().startswith("#") for x in out[-1:]):
            out.append(f"- {CHECK}")   # 제목만 남지 않게
    return "\n".join(out), list(dict.fromkeys(x for x in gone if x))


def strip_cell(text):
    """양식 칸 글 → (글, 뺀 말들). 다 빠지면 '(확인 필요)'."""
    out, gone = [], []
    for line in (text or "").split("\n"):
        left, g = _cut(line)
        gone += g
        if left or not g:
            out.append(left)
    return ("\n".join(out).strip("\n") or (CHECK if gone else text)), gone
