"""세특 '더한 자료'(자기 평가서 웹앱·표 파일)의 글이 정말 그 번호 학생 것인지 이름으로 맞춰 보기 (2026-12-25).

학생이 학번을 잘못 쓰면 반·번호만으로는 다른 학생 근거로 들어감 → 이름이 다르면 저절로 넣지 않고 '이름이 다른 글'로 보여 줌.
- 견줄 이름(refs): 이 PC 전체 명렬(evalroster) → 채점 앱 답안지 → 데스크 자기 평가서 차례로 먼저 있는 것.
- 견줄 이름이 없으면: 더한 자료들 안에서 그 번호 이름이 하나뿐이면 그대로, 둘 이상이면 모두 멈춤.
- 이름을 안 적은 글은 견줄 수 없어 전처럼 번호로 넣음.
- 선생님이 정한 것은 opts['who'] {글 표: '반|번호'} 로 남아, 다시 불러와도 이어짐(글 표 = 자료|반|번호|이름).
"""

import re

from . import evalroster

PARTS_MAX = 40


def name_key(name):
    """견줄 이름: 띄어쓰기·번호·기호를 뺀 글자만."""
    return re.sub(r"[^가-힣a-z]", "", str(name or "").lower())


def refs(db, config, sources, year=None):
    """(반, 번호) → 이름. year = 세특을 쓰는 학년도(그 학년도 명렬만). 명렬이 먼저, 없으면 채점 앱·데스크 자기 평가서의 이름."""
    out = {(f"{r['g']}-{r['ban']}", int(r["no"])): r["name"] for r in evalroster.desk_rows(db, config or {}, year) if r["no"]}
    for s in sources:
        if "cands" in s:
            continue
        for k, v in s["students"].items():
            if name_key(v.get("name")) and "(" not in v["name"]:   # '10303 (이름이 명렬과 달라요)' 같은 표시는 이름이 아님
                out.setdefault(k, v["name"])
    return out


def _add(students, k, name, lines, by=None):
    o = students.setdefault(k, {"name": "", "lines": []})
    o["name"] = o["name"] or name
    o["lines"] = o["lines"] + [x for x in lines if x not in o["lines"]]
    if by:
        o.setdefault("put", []).append(by)


def settle(sources, ref, who):
    """더한 자료의 cands {(반, 번호): [{name, lines}]} 를 students(근거로 씀)와 held(이름이 달라 멈춤)로 나눔."""
    seen = {}
    for s in sources:
        for k, rows in (s.get("cands") or {}).items():
            seen.setdefault(k, set()).update(name_key(r["name"]) for r in rows if name_key(r["name"]))
    home = {}
    for k, n in ref.items():
        home.setdefault(name_key(n), []).append(k)
    for s in sources:
        if "cands" not in s:
            continue
        s["held"] = []
        for k, rows in s["cands"].items():
            want = name_key(ref.get(k))
            for r in rows:
                nk = name_key(r["name"])
                hid = f"{s['key']}|{k[0]}|{k[1]}|{nk}"
                item = {"id": hid, "src": s["key"], "title": s["title"], "name": r["name"], "cls": k[0], "no": k[1]}
                to = _target(who.get(hid))
                if to:
                    _add(s["students"], to, ref.get(to, ""), r["lines"], item)
                elif not nk or nk == want or (not want and len(seen[k]) == 1):
                    _add(s["students"], k, r["name"], r["lines"])
                else:
                    same = [x for x in home.get(nk, []) if x != k and x[0].split("-")[0] == k[0].split("-")[0]]
                    s["held"].append({**item, "lines": r["lines"][:PARTS_MAX],
                                      "to": {"cls": same[0][0], "no": same[0][1]} if len(same) == 1 else None})


def _target(v):
    m = re.fullmatch(r"(.{1,40})\|(\d{1,4})", str(v or ""))
    return (m.group(1), int(m.group(2))) if m else None


def merge_opts(old, patch):
    """선생님이 정한 것 더하기({글 표: '반|번호'}), 빈 값이면 되돌림(다시 묻기)."""
    out = dict(old)
    for k, v in patch.items():
        k = str(k)[:200]
        out.pop(k, None)
        if _target(v):
            out[k] = str(v)
    return dict(list(out.items())[-500:])
