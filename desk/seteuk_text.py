"""세특 글 다듬기 (2026-12-28 진짜 AI 시험): 보낼 글의 이름 가리기, AI 답 읽기, 세특에 남으면 안 되는 말 빼기.
desk/seteuk.py 가 씀. 채점 앱의 평가별 세특(web/exam/js/15-coach-report.js SR.mask·SR.tidy)도 같은 규칙 — 고치면 같이.
말투(TONE)와 줄이기 부탁(shrink)은 여기 한 곳: 채점 앱은 examgate 가 넣어 주는 글을 그대로 쓰고, AI 채팅은 chat_tone 으로 붙임."""

import json
import re

TEXT_MAX = 3000
_GIVEN_TAIL = r"(?=(?:이|이가|이는|이와|이랑|이의|이를|이도|가|는|와|랑|의|를|도|아|야|에게|한테)?(?![가-힣]))"   # 토씨는 남김
ME, OTHER, ANY = "(이 학생)", "(다른 학생)", "(학생)"
_CODE = r"[\[(]\d{1,2}[가-힣ⅠⅡ]{1,8}\d{0,2}-?\d{2}-\d{2}[\])]"   # 성취기준 번호 [12물리01-04]·[10통과1-01-01]
_CODE_OUT = re.compile(r"(?:성취기준\s*)?" + _CODE + r"(?:에 따라|에 따른|에 맞추어|에 맞게|[과와] 관련하여|[을를] 바탕으로|의)?\s*")
_LESS = r"(?:부족함|부족합니다|충분하지 (?:않음|못함|않습니다)|충분치 않음|충분하지는 않음|없음|없습니다|없어요|적음|제한적임|제한됨)"
_THIN = re.compile(   # '평가할 근거는 충분하지 않음'·'기술하기 어려움' — 자료가 적다는 말이지 학생 이야기가 아님
    r"(?:(?:평가|판단|기술|서술|작성|기재)하기(?:에|에는|는|가)?\s?(?:매우 |다소 )?(?:어려움|어렵습니다|곤란함|불가함|불가능함|" + _LESS + ")"
    r"|(?:평가|판단|기술|서술|작성|기재)할 (?:만한 )?(?:수 없음|수 없습니다|(?:[가-힣]+ )?(?:근거|자료|내용|활동|기록|정보)\S* (?:[가-힣]+ )?" + _LESS + ")"
    r"|(?:^|\s)(?:근거|근거 자료|제출한 자료|제출된 자료|관찰 기록|활동 기록|평가 자료)[가는은이도] (?:거의 |매우 |다소 |아직 |많이 )?" + _LESS + ")$")


# 말투 (선생님 2026-12-29 "학생을 관찰하는 시점으로 … ~함. 보다는 ~하는 모습을 보임 같은 표현이 더 좋아",
# "돋보이는 모습은 교사가 따로 긍정적인 코멘트를 입력 했을 때 … 나머지는 중립적으로", 진짜 AI 글을 보시고 학생 말을 옮긴 듯한 표현도 "고치도록해")
TONE = """- 말투: 교사가 수업에서 학생을 지켜보고 적은 시점으로 쓰세요. '실험을 설계함.', '결과를 설명함.'처럼 한 일만 딱 끊지 말고 '변인을 스스로 정해 실험을 설계하는 모습을 보임.'처럼 쓰세요. 자료나 전에 쓴 초안이 '~함.'으로 적혀 있어도 그 말투를 따라 하지 마세요.
- 문장 끝은 '~하는 모습을 보임.', '~하는 모습이 관찰됨.', '~하는 모습이 나타남.', '~하는 과정을 보여 줌.' 같은 중립적인 명사형 표현을 섞고, 같은 끝맺음을 잇달아 쓰지 마세요. 자잘한 활동은 '~하고 ~하여'로 이어 한 문장에 담으세요.
- '돋보임', '뛰어남', '우수함', '탁월함', '훌륭함', '인상적임' 같은 칭찬 표현은 선생님이 그 학생을 두고 직접 적은 메모에 칭찬하는 말이 있을 때만, 그 메모가 가리키는 내용에만 쓰세요. 점수·수준이 높거나 채점 의견·전에 쓴 초안·학생이 스스로 쓴 글에 칭찬하는 말이 있어도 그것은 선생님 메모가 아니니 중립적으로 쓰세요.
- 관찰한 시점으로 쓰더라도 자료에 있는 일만 쓰세요. 자료에 없는 장면·표정·태도나 '적극적으로', '꾸준히', '흥미를 갖고' 같은 말을 지어 붙이지 마세요.
- 학생의 말이나 자료 출처를 옮겨 적는 표현은 쓰지 마세요: '자기 평가서에 밝힘', '보고서에 적음', '~라고 성찰함', '~라고 느꼈다고 함', '~을 깨달았다고 말함'. 끝만 관찰한 말투로 바꾼 '~하려고 노력했다고 성찰하는 모습이 나타남', '~을 알게 되었다고 돌아보는 모습이 관찰됨'도 학생 말을 옮긴 것이니 쓰지 마세요. '~했다고', '~되었다고', '~라고'로 학생 말을 받지 말고 무엇을 하거나 알아 가는지를 바로 쓰세요(예: '~하려고 노력하는 모습을 보임.', '~을 알아 가는 모습이 관찰됨.'). 학생이 스스로 쓴 배움·느낌도 '물 절약의 필요성을 인식하는 모습을 보임.', '자신의 풀이 습관을 돌아보는 모습이 나타남.'처럼 교사가 본 모습으로 쓰세요. 다만 적힌 만큼만 쓰고, '완전히 이해함', '크게 성장함'처럼 정도를 키우거나 결과를 덧붙이지 마세요.
- 학생 이름·학번·'(학생)'·'이 학생'으로 시작하지 말고 주어 없이 쓰세요. 선생님이 다른 말투를 부탁했으면 그 말투로 쓰세요."""
NO_MEMO = "- 이 학생은 선생님이 적은 메모가 없습니다. 칭찬 표현 없이 모두 중립적으로 쓰세요."   # 선생님 2026-12-29 "나머지는 중립적으로 표현"
_ABOUT = re.compile(r"세특|세부\s*능력|특기\s*사항|생기부|생활\s*기록부")


def chat_tone(*texts):
    """AI 채팅·텔레그램 질문(과 앞 질문)이 세특 이야기면 시스템 글 뒤에 붙일 말투, 아니면 ''."""
    if not any(_ABOUT.search(str(t or "")) for t in texts):
        return ""
    return "\n\n학교생활기록부 세특(세부능력 및 특기사항) 글을 쓰거나 고쳐 달라는 부탁이면 그 글은 아래 말투로 쓴다. 다른 질문이면 평소처럼 답한다.\n" + TONE


def shrink(text, limit):
    """한도를 넘은 세특을 줄여 달라는 글. 말투를 '~함.'으로 되돌려 줄이지 않게."""
    return (f"아래 학교생활기록부 세특 글을 사실과 뜻은 그대로 두고 공백 포함 {limit}자 안으로 줄여 주세요. "
            "교사가 관찰한 말투('~하는 모습을 보임.', '~하는 모습이 관찰됨.' 같은 끝맺음)는 그대로 지키고 '~함.'으로 바꿔 줄이지 마세요. "
            "대신 덜 중요한 활동과 꾸미는 말을 빼고, 없던 내용이나 칭찬은 더하지 마세요. "
            f"줄인 글만 답하세요(설명·따옴표 없이).\n\n{text}")


def _given(n):
    return n[1:] if len(n) == 3 else ""


def mask(text, names, me=""):
    """근거 글에서 이 과목 학생 이름(3글자 이름은 '가온이가' 같은 이름만도)·학번·'3반 15번'을 가림.
    me(이 세특의 학생)를 주면 그 학생은 '(이 학생)', 나머지는 '(다른 학생)' — 모두 '(학생)'이면 AI 가 남이 한 일을 이 학생 일로 씀."""
    s = str(text or "")
    me = str(me or "").replace(" ", "")
    if not re.fullmatch(r"[가-힣]{2,5}", me):
        me = ""
    if me and me not in names:
        names = sorted([*names, me], key=len, reverse=True)
    for n in names:
        s = s.replace(n, ANY if not me else ME if n == me else OTHER)
    for n in names:
        g = _given(n)
        if g:
            same = {x == me for x in names if _given(x) == g}   # 이름만으로는 누구인지 모르면 '(학생)'
            s = re.sub(re.escape(g) + _GIVEN_TAIL, ANY if not me or len(same) > 1 else ME if n == me else OTHER, s)
    s = re.sub(r"(?<!\d)[1-3]\d{4}(?!\d)", "(학번)", s)
    return re.sub(r"\d{1,2}\s*반\s*\d{1,2}\s*번", "(반번호)", s)


def plain_labels(text):
    """자료가 바뀌었는지 견줄 때: 이 학생·다른 학생 표시를 옛 '(학생)' 으로(전에 쓴 글이 모두 '자료 바뀜'이 되지 않게)."""
    return str(text or "").replace(ME, ANY).replace(OTHER, ANY)


def no_codes(text):
    """AI 에 보낼 성취기준에서 번호만 뺌(보내면 세특 글에 따라 씀)."""
    return re.sub(_CODE + r"[ \t]*", "", str(text or ""))


def parse_answer(text):
    """AI 답 → (글, [{src(번호), note}]). 글이 ""이면 AI 가 쓸 근거가 없다고 답한 것, None 이면 읽지 못한 답.
    JSON 이 아니면 답 전체를 글로."""
    raw = re.sub(r"^```\w*\n?|```$", "", str(text or "").strip()).strip()
    m = re.search(r"\{.*\}", raw, re.S)
    if m:
        try:
            d = json.loads(m.group(0), strict=False)
        except ValueError:
            d = None
        if isinstance(d, dict) and ("t" in d or "text" in d):
            return str(d.get("t") or d.get("text") or "").strip(), [b for b in d.get("basis") or [] if isinstance(b, dict)]
    if raw.startswith("{"):   # 깨진 JSON: 글 칸만 온전하면 살리고, 아니면 컴퓨터용 글을 세특에 넣지 않음
        m = re.match(r'\{\s*"(?:t|text)"\s*:\s*("(?:[^"\\]|\\.)*")', raw, re.S)
        try:
            return (json.loads(m.group(1), strict=False).strip(), []) if m else (None, [])
        except ValueError:
            return None, []
    return raw.strip('"').strip() or None, []


def tidy(t):
    """한 문단으로: 줄바꿈·겹친 빈칸, 이름 자리표, 성취기준 번호, '근거가 부족함' 같은 문장을 뺌."""
    t = re.sub(r"\s*\n+\s*", " ", str(t or "")).strip()
    t = t.replace(OTHER, "다른 학생")
    t = re.sub(r"\((이 학생|학생|학번|반번호)\)\s*(은|는|이|가)?\s*", "", t)
    t = _CODE_OUT.sub("", t)
    keep = [s for s in re.split(r"(?<=[.!?])\s+", t) if not _THIN.search(s.strip().rstrip(".!? "))]
    return re.sub(r"[ \t]{2,}", " ", " ".join(keep)).strip()[:TEXT_MAX]


_COUNT = {"한": 1, "두": 2, "세": 3, "네": 4, "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9, "열": 10}
_COUNT_RE = re.compile(rf"(?<![가-힣])({'|'.join(_COUNT)})\s?(?:번|개|명|가지|차례|장|권|회|종|배|시간|모둠|단계|달|주)")   # '세 번' = 3회
_NUM = re.compile(r"(?<![A-Za-z\d.])\d+(?:,\d{3})*(?:\.\d+)?")   # H2O 같은 화학식 숫자는 뺌
_MARKS = re.compile(r"^\(\d+\) |[\d.]+/[\d.?]+점|\([\d.]+점\)|(?<=- )\w+번", re.M)   # 자료 차례·점수·문항 번호는 학생이 한 일의 숫자가 아님


def strange_nums(text, evidence):
    """세특 글에 있는데 보낸 자료에는 없는 숫자(글에 적힌 모양 그대로, 차례대로) — 화면이 '확인해 주세요'로 보임. 고치거나 지우지는 않음."""
    src = _MARKS.sub(" ", str(evidence or ""))
    have = {float(n.replace(",", "")) for n in re.findall(r"\d+(?:,\d{3})*(?:\.\d+)?", src)}
    have |= {_COUNT[w] for w in _COUNT_RE.findall(src)}
    out = [n for n in _NUM.findall(str(text or "")) if float(n.replace(",", "")) not in have]
    return list(dict.fromkeys(out))
