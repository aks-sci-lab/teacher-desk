"""긴 참고 자료에서 문서에 필요한 곳만 골라 AI 에게 주기 — 자른 것을 숨기지 않게 (2026-12-24 학교 PC 점검 3번).

예전에는 긴 자료를 앞에서부터(폴더는 파일마다 700자) 말없이 잘라, 원본에 있는 결정 사항을 AI 가 "자료에 없다"고 썼음.
- 몫 안에 들면 통째로.
- 길면 가까운 줄끼리 묶은 덩어리마다 점수(시킨 일의 낱말, 날짜·결정·결과 같은 말)를 매겨 높은 것부터 담고 원래 차례로 놓음.
  맨 앞 덩어리는 늘 넣고, 빠진 덩어리의 제목 줄은 남겨 무엇이 빠졌는지 AI 가 알게 함.
- 얼마나 보냈는지(sent/total)를 돌려줘 화면과 AI 에게 알림.
"""

import re

from . import folderdoc

BLOCK = 420               # 덩어리 하나의 글자 수
HEAD = re.compile(r"^\s*(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\s*[.\s]|제?\s*\d{1,2}\s*(?:장|절|호\s*안건|안건)|안건\s*\d|\d{1,2}\s*[.)]\s*\S|[가-하]\s*[.)]\s*\S|[□■◆▣◎]\s*\S|#{1,3}\s)")
RESULT = re.compile(r"결정|의결|결과|확정|원안|가결|합의|결론|마감|제출|기한|담당|예산|합계")
GAP = "…(줄임)…"


def _grams(words):
    out = set()
    for w in words:
        out |= set(folderdoc.bigrams(folderdoc.norm(w)))
    return out


def blocks(text):
    """줄을 BLOCK 글자쯤씩 묶음. 제목 줄이 나오면(덩어리가 어느 정도 찼으면) 거기서 새로 시작."""
    out, cur, size = [], [], 0
    for line in text.splitlines():
        line = re.sub(r"[ \t]+", " ", line).strip()
        if not line:
            continue
        while len(line) > BLOCK * 2:   # 줄바꿈 없이 이어진 글
            cut = line.rfind(" ", BLOCK, BLOCK * 2)
            cut = cut if cut > 0 else BLOCK * 2
            out += [cur] if cur else []
            out.append([line[:cut]])
            cur, size, line = [], 0, line[cut:].strip()
        if cur and (size + len(line) > BLOCK or (HEAD.match(line) and size > BLOCK // 3)):
            out.append(cur)
            cur, size = [], 0
        cur.append(line)
        size += len(line) + 1
    return out + ([cur] if cur else [])


def fit(text, task, room):
    """→ (글, 보낸 글자 수, 모두 글자 수). 글이 room 안이면 그대로."""
    text = (text or "").strip()
    if len(text) <= room:
        return text, len(text), len(text)
    parts = blocks(text)
    total = sum(len(x) + 1 for b in parts for x in b)
    grams = _grams(folderdoc.query_terms(task))
    if total <= room:
        return "\n".join(x for b in parts for x in b), len(text), len(text)

    def score(b):
        s = "\n".join(b)
        hit = len(set(folderdoc.bigrams(folderdoc.norm(s))) & grams) / (len(grams) or 1)
        return hit * 3 + min(3, len(RESULT.findall(s))) * 0.5 + (0.4 if folderdoc.DATEISH.search(s) else 0) + (0.3 if HEAD.match(b[0]) else 0)
    size = [sum(len(x) + 1 for x in b) for b in parts]
    heads = [b[0][:60] if HEAD.match(b[0]) else "" for b in parts]
    # 빠질 덩어리의 제목 줄 자리를 먼저 떼어 둠 (몫의 1/5 까지)
    keep_head, left = set(), room // 5
    for i, h in enumerate(heads):
        if h and left > len(h) + 8:
            keep_head.add(i)
            left -= len(h) + 8
    free = room - (room // 5 - left)
    chosen = set()
    for i in [0] + sorted(range(1, len(parts)), key=lambda i: (-score(parts[i]), i)):
        cost = size[i] + len(GAP) + 1
        if cost <= free:
            chosen.add(i)
            free -= cost
    out, sent = [], 0
    for i, b in enumerate(parts):
        if i in chosen:
            out += b
            sent += size[i]
        elif i in keep_head:
            out.append(f"{heads[i]} {GAP}")
        elif out and not out[-1].endswith(GAP):
            out.append(GAP)
    if not chosen:   # 첫 덩어리도 안 들어갈 만큼 몫이 작음
        return text[:room], room, len(text)
    return "\n".join(out), min(sent, len(text)), len(text)
