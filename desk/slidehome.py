"""차시 원고의 어느 장이 어느 교과서 쪽으로 쓴 것인지 (12-28 점검 46·50, desk/slidedraft.py 에서 나눔).

- AI 가 쓴 장 번호는 'p30-s01' 처럼 그 묶음의 첫 쪽(PDF)으로 시작한다. 그것만 보면 첫 쪽을 빼거나 교과서를 바꾼 뒤 남의 장을 제 것으로 알거나 못 찾는다.
  그래서 묶음마다 {book, pages} 를 원고의 source.units 에 함께 적는다. 적힌 것이 없는 예전 원고는 번호로 어림한다.
- 다른 교과서로 같은 쪽 번호를 쓰면 번호 앞에 책 표시를 붙인다('b1a2fp30').
"""

import re

MAX_UNIT = 5                    # 한 번에 묻는 쪽 수. 넘으면 나눔 (4~5쪽에 2~3분, 관문 0)
KEY = re.compile(r"((?:b[0-9a-f]{4})?p(\d+))-")
OPENING = ("cover", "ask", "goal")


def units_of(doc):
    """{번호 앞글: {book, pages}}: 이 원고에 남아 있는 장들의 묶음."""
    source = doc.get("source") or {}
    noted, book = source.get("units") or {}, source.get("book")
    keys = {m[1]: int(m[2]) for s in doc["slides"] if (m := KEY.match(s["id"]))}
    firsts, out = sorted(set(keys.values())), {}
    for key, first in keys.items():
        after = next((p for p in firsts if p > first), first + MAX_UNIT)
        out[key] = noted.get(key) or {"book": book, "pages": list(range(first, min(after, first + MAX_UNIT)))}
    return out


def homes(doc, book=None, picked=()):
    """{장 번호: 쪽}: 이 교과서로 쓴 장이 지금 고른 쪽(picked) 가운데 어디 것인지. 쓴 쪽을 모두 뺐으면 그때의 첫 쪽."""
    units, out = units_of(doc), {}
    for s in doc["slides"]:
        m = KEY.match(s["id"])
        u = units[m[1]] if m else None
        if u and (not book or not u["book"] or u["book"] == book):
            out[s["id"]] = next((p for p in u["pages"] if p in picked), int(m[2]))
    return out


def key_for(doc, book, key):
    """새로 쓸 장의 번호 앞글. 다른 교과서로 쓴 같은 쪽 번호의 장이 있으면 책 표시를 붙임."""
    u = units_of(doc).get(key)
    return f"b{str(book)[:4]}{key}" if u and u["book"] and u["book"] != book else key


def one_opening(kept, new, at):
    """표지·생각 열기·학습 목표는 한 벌만: 새로 쓴 것에 표지가 있는데 남는 장에도 있으면, 앞쪽 것을 남김.
    kept: 남는 장, new: 새 장, at: 새 장이 들어갈 자리. → (뺄 장 번호들, 새 장)"""
    drop = set()
    if not any(s.get("kind") == "cover" for s in new):
        return drop, new
    for i, s in enumerate(kept):
        m = KEY.match(s["id"])
        if s.get("kind") != "cover" or not m:
            continue
        if i < at:
            n = next((k for k, x in enumerate(new) if x.get("kind") not in OPENING), len(new))
            return set(), new[n:] or new
        for x in kept[i:]:
            if x.get("kind") not in OPENING or not x["id"].startswith(m[0]):
                break
            drop.add(x["id"])
    return drop, new
