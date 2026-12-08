"""같이 비는 시간 '모임' (12-09 선생님 결정 마: 고른 선생님을 '과학과 협의회' 처럼 저장해 다시 부름).

이 PC 의 desk.db meta 'timetable_groups' 에만: [{"name": "과학과 협의회", "members": [{"id": 3, "name": "정과학"}, …]}].
시간표를 다시 불러오면 번호가 바뀔 수 있어 이름도 함께 적고, 번호의 이름이 다르면 이름으로 다시 찾습니다.
화면 [같이 비는 시간] 과 텔레그램 '빈 시간 과학과 협의회' 가 같은 목록을 씁니다.
"""

import re

META = "timetable_groups"
MAX_GROUPS = 20
MAX_MEMBERS = 30
NAME_MAX = 20


class GroupError(ValueError):
    pass


def _clean_name(name):
    name = re.sub(r"\s+", " ", str(name or "")).strip()
    if not name:
        raise GroupError("모임 이름을 적어 주세요 (예: 과학과 협의회)")
    if len(name) > NAME_MAX:
        raise GroupError(f"모임 이름은 {NAME_MAX}자 안쪽으로 적어 주세요")
    return name


def load(db):
    v = db.get_meta(META) or []
    return [g for g in v if isinstance(g, dict) and isinstance(g.get("name"), str) and isinstance(g.get("members"), list)]


def resolve(tt, group):
    """모임 → (지금 시간표의 선생님 번호들, 찾지 못한 이름들)."""
    teachers = (tt or {}).get("teachers") or []
    tids, missing = [], []
    for m in group["members"]:
        tid, name = m.get("id"), str(m.get("name") or "")
        if isinstance(tid, int) and 0 <= tid < len(teachers) and teachers[tid]["name"] == name:
            tids.append(tid)
            continue
        same = [t["id"] for t in teachers if t["name"] == name]
        if same:
            tids.append(same[0])
        else:
            missing.append(name)
    return list(dict.fromkeys(tids)), missing


def listing(db, tt):
    out = []
    for g in load(db):
        tids, missing = resolve(tt, g)
        out.append({"name": g["name"], "tids": tids, "missing": missing})
    return out


def save(db, tt, name, tids):
    name = _clean_name(name)
    teachers = (tt or {}).get("teachers") or []
    tids = list(dict.fromkeys(int(t) for t in tids))
    if not tids:
        raise GroupError("모임에 넣을 선생님을 먼저 골라 주세요")
    if len(tids) > MAX_MEMBERS:
        raise GroupError(f"모임에는 {MAX_MEMBERS}명까지 넣을 수 있어요")
    if not all(0 <= t < len(teachers) for t in tids):
        raise GroupError("시간표에 없는 선생님입니다")
    groups = [g for g in load(db) if g["name"] != name]   # 같은 이름이면 새로 고른 사람으로 바꿈
    if len(groups) >= MAX_GROUPS:
        raise GroupError(f"모임은 {MAX_GROUPS}개까지 저장할 수 있어요. 안 쓰는 모임을 지운 뒤 저장해 주세요")
    groups.append({"name": name, "members": [{"id": t, "name": teachers[t]["name"]} for t in tids]})
    db.set_meta(META, groups)
    return listing(db, tt)


def delete(db, tt, name):
    groups = load(db)
    left = [g for g in groups if g["name"] != name]
    if len(left) == len(groups):
        raise GroupError("그 모임을 찾지 못했습니다")
    db.set_meta(META, left)
    return listing(db, tt)


def find(db, word):
    """텔레그램 '빈 시간 과학과' → 이름이 같은 모임, 없으면 이름에 그 낱말이 든 모임 하나 (여럿이면 None)."""
    w = re.sub(r"\s+", "", word or "")
    if not w:
        return None
    groups = load(db)
    exact = [g for g in groups if re.sub(r"\s+", "", g["name"]) == w]
    if exact:
        return exact[0]
    part = [g for g in groups if w in re.sub(r"\s+", "", g["name"])]
    return part[0] if len(part) == 1 else None
