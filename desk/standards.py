"""성취기준 번호와 문장을 글에서 글자 그대로 찾기 (2026-12-24, 차시 원고에 평가 잇기). 지어내거나 고치지 않음 — 못 찾으면 빈 값.

[12고물01-03]·[12물리학Ⅰ01-03]·[10통과1-01-03]·[9과 01-02] 처럼 번호 모양이 과목마다 조금씩 다르고, 표에서는 문장이 여러 줄로 갈라지기도 함.
"""
import re

CODE = re.compile(r"\[\s*(\d{1,2}\s?[가-힣A-Za-zⅠ-Ⅻ]{1,10}\s?\d{0,2}(?:\s?[-–]\s?\d{1,2}){1,2})\s*\]")
MAX_TEXT = 300


def flat(s):
    return re.sub(r"\s+", "", str(s or ""))


def codes(text):
    """글에 나온 번호들(빈칸은 뺌) 나온 차례대로."""
    return list(dict.fromkeys(flat(m[1]).replace("–", "-") for m in CODE.finditer(text or "")))


def read(text):
    """[{code, text}] 나온 차례대로. 문장은 번호 바로 뒤에서 '…다.' 까지. 번호만 있으면 text 는 ''. 여러 번 나오면 문장이 있는 첫 것."""
    out, hits = {}, list(CODE.finditer(text or ""))
    for i, m in enumerate(hits):
        code = flat(m[1]).replace("–", "-")
        rest = text[m.end():hits[i + 1].start() if i + 1 < len(hits) else len(text)][:MAX_TEXT]
        got = re.match(r"\s*[:|]?\s*([^\[\]|]*?다\.)", rest, re.S)
        said = re.sub(r"\s+", " ", got[1]).strip() if got else ""
        if not out.get(code):
            out[code] = said
    return [{"code": c, "text": t} for c, t in out.items()]


def near(rows, words):
    """이 차시 낱말(소단원 이름)과 많이 겹치는 성취기준부터."""
    keys = {w[:2] for t in words for w in re.findall(r"[가-힣]{2,}", t or "")}
    return sorted(rows, key=lambda r: -len(keys & {w[:2] for w in re.findall(r"[가-힣]{2,}", r["text"])}))
