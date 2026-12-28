"""외부 AI 로 보내기 전 개인정보 가리기 · 답에서 되돌리기 (0.6.50, 선생님 2026-12-01).

선생님 결정: "로컬 llm이 개인정보를 판단한 다음 개인정보만 가리고 외부 ai로 보내려는 생각이야.
로컬을 거치냐 거치지 않냐의 옵션과 외부 AI를 cli 방식과 api 방식으로 구현".

순서 (외부 AI = CLI·API 로 갈 때만, ai.ask 한 곳에서):
1. 규칙 가림은 늘: 학생 명단 이름 → [학생N] (ai.mask_names), 전화번호·주민번호·이메일 → [전화1]·[주민번호1]·[이메일1].
   2026-12-14 선생님 "학생 정보는 이름과 학번만 가려서 보내": 학번 → [학번1], 담임 명단 밖의 학생 이름(수행평가 자리표·
   채점 자료·교육과정 명렬, 글 모양으로 찾은 이름) → [이름1] 도 규칙으로 가림 (desk/privacynames.py).
2. '로컬 LLM 거치기'(ai_local_guard)를 켜 두면 이 PC 의 LM Studio 에 "이 글에서 사람 이름·주소 같은 개인정보를 골라 줘"
   를 물어, 찾은 글자를 [이름1]·[개인정보1] 로 더 가림. 규칙이 모르는 학부모 이름·주소 등을 잡기 위함.
   LM Studio 가 없거나 꺼져 있거나 답이 이상하면 1 만 하고 보냄 (상태는 db meta 'privacy_guard' 에 남겨 설정 화면에 보임).
   조각으로 나눠 묻되 경계는 겹쳐 살피고, 한 조각에서 찾은 글자는 글 전체에서 가림. 긴 글은 앞부분만 살피고 상태를 'partial' 로.
3. 외부 AI 의 답에 나온 자리표를 이 PC 안에서 원래 글자로 되돌림. 자리표 짝(원래 글자)은 메모리에만, 외부로 안 나감.
사용 기록에는 가린 개수·걸린 시간만 남김 (가린 글자는 안 남김).
"""

import json
import re
import time
from datetime import datetime

from . import applog, privacynames

P_PHONE = re.compile(r"(?<!\d)(?:\+?82[- ]?|0)1\d[- .]?\d{3,4}[- .]?\d{4}(?!\d)|(?<!\d)0\d{1,2}[- .]\d{3,4}[- .]\d{4}(?!\d)")
P_RRN = re.compile(r"(?<!\d)\d{6}[- ]?[1-4]\d{6}(?!\d)")
P_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}")
P_TOKEN = re.compile(r"\[(이름|개인정보|전화|주민번호|이메일|학번)\s?(\d+)\]")
RULES = (("주민번호", P_RRN), ("전화", P_PHONE), ("이메일", P_EMAIL))

GUARD_CHUNK = 3000        # 작은 노트북 모델이 한 번에 살피는 글자 수
GUARD_MAX = 24000         # 이보다 긴 글은 앞부분만 로컬로 살피고 나머지는 규칙만 (노트북이 오래 바쁘지 않게)
GUARD_OVERLAP = 60        # 조각 경계에 걸친 이름·주소를 놓치지 않게 앞 조각 끝과 겹쳐 살피는 글자 수
GUARD_TIMEOUT = 90
GUARD_SYSTEM = "너는 개인정보를 찾는 검사기다. 글을 고치지 말고, 찾은 것을 JSON 으로만 답한다."
GUARD_PROMPT = """아래 글에서 외부로 보내면 안 되는 개인정보를 찾아 JSON 하나로만 답해.
- people: 사람 이름 (학생·학부모·교사 등, 성과 이름이 함께 있는 것. [학생1] 같은 자리표는 빼기)
- other: 집 주소, 계좌번호, 차량번호, 생년월일 같은 개인 식별 정보
학교 이름·부서 이름·직위(교장, 담임)·과목·행사 이름은 개인정보가 아니다. 없으면 빈 배열.
글에 나온 글자 그대로 옮겨 적고, 설명 없이 이 모양만: {{"people": [], "other": []}}

[글]
{text}"""
MIN_LEN = 2
SKIP_WORDS = {"선생님", "학생", "학부모", "담임", "교장", "교감", "부장", "보호자", "어머니", "아버지"}


class Masker:
    """한 번의 요청(보내는 글 → 받은 답) 동안 자리표 짝을 기억."""

    def __init__(self, students=(), known=None):
        self.students = sorted({n for n in students if isinstance(n, str) and len(n) >= MIN_LEN})
        self.known = known    # privacynames.Known: 담임 명단 밖에서 이 PC 가 아는 학생 이름·학번
        self.pairs = {}       # 자리표 → 원래 글자
        self.found = {}       # 원래 글자 → 자리표
        self.counts = {}
        self.guard = "off"    # off · ok · partial(긴 글의 앞부분만 살핌) · fallback (로컬 LLM 거치기 결과)

    def _token(self, kind, value):
        if value in self.found:
            return self.found[value]
        self.counts[kind] = self.counts.get(kind, 0) + 1
        token = f"[{kind}{self.counts[kind]}]"
        self.pairs[token] = value
        self.found[value] = token
        return token

    def rules(self, text):
        from .ai import mask_names
        text = mask_names(text, self.students)
        for kind, pattern in RULES:
            text = pattern.sub(lambda m, k=kind: self._token(k, m.group(0)), text)
        return privacynames.mask(text, self)   # 학번·명단 밖 이름

    def add_words(self, text, words, kind):
        for w in sorted({w.strip() for w in words if isinstance(w, str)}, key=len, reverse=True):
            if len(w) < MIN_LEN or len(w) > 60 or w in SKIP_WORDS or w.startswith("[") or w not in text:
                continue
            text = text.replace(w, self._token(kind, w))
        return text

    def restore(self, text):
        from .ai import unmask_names
        text = P_TOKEN.sub(lambda m: self.pairs.get(f"[{m.group(1)}{m.group(2)}]", m.group(0)), text or "")
        return unmask_names(text, self.students)

    def total(self):
        return sum(self.counts.values())


def parse_found(answer):
    """로컬 LLM 답에서 {"people": [...], "other": [...]} 를 꺼냄. 모양이 틀리면 ValueError.
    답 앞뒤에 말·다른 중괄호가 섞여도 '{' 자리마다 읽어 보아 people·other 가 든 첫 묶음을 씀
    (전에는 첫 '{' 부터 끝 '}' 까지를 한 덩어리로 읽어, 말이 섞이면 찾은 이름까지 버리고 규칙만 썼음)."""
    text, dec, data = answer or "", json.JSONDecoder(), None
    for m in re.finditer(r"\{", text):
        try:
            got = dec.raw_decode(text, m.start())[0]
        except ValueError:
            continue
        if isinstance(got, dict) and (data is None or "people" in got or "other" in got):
            data = got
            if "people" in got or "other" in got:
                break
    if data is None:
        raise ValueError("JSON 없음")
    people = data.get("people") or []
    other = data.get("other") or []
    if not isinstance(people, list) or not isinstance(other, list):
        raise ValueError("모양 다름")
    return [p for p in people if isinstance(p, str)], [o for o in other if isinstance(o, str)]


def local_guard(masker, text, config, db=None, ask=None):
    """로컬 LLM 으로 더 가린 글. 실패하면 받은 글 그대로(규칙만) 돌려주고 masker.guard='fallback'."""
    from . import ai
    ask = ask or ai.ask
    started = time.monotonic()
    reason = ""
    try:
        base = config["ai_base"]
        ai.check_local(base)
        model = ai.local_model(config)
        head, people, other = text[:GUARD_MAX], [], []
        for i in range(0, len(head), GUARD_CHUNK - GUARD_OVERLAP):
            answer = ask(base, model, GUARD_PROMPT.format(text=head[i:i + GUARD_CHUNK]), timeout=GUARD_TIMEOUT,
                         system=GUARD_SYSTEM, max_tokens=600, db=db)
            found = parse_found(answer)
            people += found[0]
            other += found[1]
            if i + GUARD_CHUNK >= len(head):
                break
        long_text = len(text) > GUARD_MAX
        # 어느 조각에서 찾았든 글 전체(앞 조각·살피지 않은 뒷부분)에서 가림
        text = masker.add_words(masker.add_words(text, people, "이름"), other, "개인정보")
        masker.guard = "partial" if long_text else "ok"
        if long_text:
            reason = f"글이 길어 앞 {GUARD_MAX:,}자만 살핌"
    except ai.AIError as e:
        masker.guard, reason = "fallback", str(e)[:120]
    except (ValueError, TypeError):
        masker.guard, reason = "fallback", "로컬 AI 의 답을 읽지 못함"
    note(db, masker.guard, reason, time.monotonic() - started)
    return text


def note(db, state, reason="", seconds=0.0):
    """설정 화면에 보일 마지막 '로컬 거치기' 결과 (내용은 안 남김)."""
    applog.event("ai", "로컬 거치기", state=state, sec=round(seconds, 1), why=reason or None)
    if db is None:
        return
    try:
        db.set_meta("privacy_guard", {"at": datetime.now().strftime("%Y-%m-%d %H:%M"), "state": state, "reason": reason})
    except Exception:   # 상태 기록 실패로 AI 가 멈추지 않게
        pass


def protect(text, config, db=None, students=None, ask=None):
    """외부로 보낼 글 → (가린 글, Masker). Masker.restore(답) 로 되돌림."""
    if students is None:
        students = [s["name"] for s in db.students()] if db is not None else []
    masker = Masker(students, privacynames.known(db, config))
    text = masker.rules(text)
    if config is not None and _get(config, "ai_local_guard", False):
        text = local_guard(masker, text, config, db, ask)
    return text, masker


def protect_pair(text, more, config, db=None):
    """질문과 '이어서 쓸 앞 답'(aicont)을 같은 자리표로 함께 가림 → (가린 질문, 가린 앞 답, Masker)."""
    from .aicont import SOFAR
    if not more:
        safe, masker = protect(text, config, db)
        return safe, "", masker
    safe, masker = protect(text + SOFAR + more, config, db)
    head, mark, rest = safe.rpartition(SOFAR)
    return (head, rest, masker) if mark else (safe, "", masker)


def _get(config, key, default):
    try:
        return config[key]
    except KeyError:
        return default
