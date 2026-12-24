"""명렬을 (다시) 넣을 때 인증코드 자리와 학생 짝 맞추기 (2026-12-24, desk/evalseats.py set_roster 가 씀).

학생이 이미 들어온 자리(쓰는 중·제출)는 답이 붙어 있으므로 절대 다른 이름으로 넘기지 않는다.
- 이름으로 먼저 맞춤(번호만 바뀐 학생은 자기 답 그대로). 같은 이름이 둘 이상이고 번호가 달라졌으면 누구 답인지 알 수 없어 물음.
- 들어온 자리의 이름이 새 명렬에 없는데 짝 없는 새 이름이 남아 있으면(이름을 고쳐 쓴 것일 수도) 물음.
- 새 명렬에 없는 학생의 자리는 '이름 (명렬에 없음)' 으로 남김 — 답은 지우지 않고, 번호를 떼어 새 학생 번호와 겹치지 않게.
"""

import re

GONE = " (명렬에 없음)"


def split_label(label):
    """'3 김가온' → (3, '김가온'), '김가온 (명렬에 없음)' → (None, '김가온')."""
    text = (label or "").strip().removesuffix(GONE.strip()).strip()
    m = re.match(r"^(\d{1,5})\s+(.+)$", text)
    return (int(m.group(1)), m.group(2)) if m else (None, text)


def gone_label(label):
    return split_label(label)[1] + GONE


def match(seats, rows, picks=None):
    """seats = [{code, label, used}] (만든 차례), rows = [(번호|None, 이름)] (명렬 차례).
    picks = {code: 명렬 줄 번째 | None(명렬에 없는 학생)} — 선생님이 고른 것.
    → {"pair": {줄 번째: code}, "gone": [code(답이 있어 남길 자리)], "new": [자리가 아직 없는 줄 번째], "free": [빈 자리 code],
       "ask": [{code, same(같은 이름이 여럿이라 물음)}], "open": [고를 수 있는 줄 번째]}. ask 가 있으면 아무것도 바꾸지 말고 물어야 함."""
    picks = picks or {}
    pair, asks = {}, []
    left = {s["code"]: (s, *split_label(s["label"])) for s in seats}
    todo = dict(enumerate(rows))

    def put(i, code):
        pair[i] = code
        del todo[i], left[code]

    gone = [c for c, i in picks.items() if i is None and c in left]
    for code, i in picks.items():
        if i is not None and code in left and i in todo:
            put(i, code)
    for code in gone:
        del left[code]

    for name in dict.fromkeys(n for _, n in rows):
        r = [i for i, (_, n) in todo.items() if n == name]
        s = [c for c, (_, _, n) in left.items() if n == name]
        if not r or not s:
            continue
        nos = sorted((rows[i][0] or 0) for i in r) == sorted((left[c][1] or 0) for c in s)
        if len(r) == len(s) == 1 or nos:   # 하나뿐이거나, 같은 이름끼리 번호가 그대로
            key = lambda no: no or 0   # noqa: E731
            for i, c in zip(sorted(r, key=lambda i: key(rows[i][0])), sorted(s, key=lambda c: key(left[c][1])), strict=True):
                put(i, c)
        elif any(left[c][0]["used"] for c in s):
            asks += [{"code": c, "same": True} for c in s if left[c][0]["used"]]
        else:                              # 아직 아무도 안 들어왔으면 차례대로
            for i, c in zip(r, s):         # noqa: B905  남는 줄·자리는 아래에서
                put(i, c)

    asked = {a["code"] for a in asks}
    gone += [c for c, (s, _, _) in left.items() if s["used"] and c not in asked and s["label"].endswith(GONE)]   # 이미 빠진 학생은 다시 묻지 않음
    lost = [c for c, (s, _, _) in left.items() if s["used"] and c not in asked and c not in gone]
    if todo and lost:
        asks += [{"code": c, "same": False} for c in lost]
    else:
        gone += lost
    # 새 학생에게 줄 빈 자리: 이름 없던 것 먼저, 그다음 명렬에서 빠진(들어온 적 없는) 학생 자리
    free = sorted((c for c, (s, _, _) in left.items() if not s["used"]), key=lambda c: bool(left[c][0]["label"]))
    return {"pair": pair, "gone": gone, "new": list(todo), "free": free, "ask": asks, "open": list(todo) if asks else []}
