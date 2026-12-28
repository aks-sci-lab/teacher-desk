"""미제출 명단 가운데 '자기 평가서 웹페이지'(pass/self, 평가용 Firebase 의 selfs) — desk/evalmissing.py 와 같은 모양으로 돌려줌 (2026-12-28).

이 답은 데스크 평가 표에 들어오지 않으므로 볼 때마다 클라우드에서 읽어 명렬과 맞춤(읽기만, 이 PC 에 따로 저장하지 않음).
- 'sent' 끝까지 저장해 다 냄(fin) · 'unsent' 저장한 글이 있지만 끝까지 안 감 · 'blank' 저장한 글이 없음.
  학생이 쓰던 칸은 [저장하고 다음]을 눌러야 올라오므로, 누르지 않은 글은 여기서 알 수 없음.
- 이름 없는 문서(개인 QR 자리)는 반·번호로, 이름이 있는 문서(공통 QR)는 이름까지 같아야 그 학생 것.
- 명렬과 안 맞는 답은 odd 로 따로. 같은 이름 학생이 안 냈으면 그 학생 비고에 '학번 10203에 같은 이름으로 쓴 답이 있어요' — 저절로 낸 것으로 바꾸지 않음.
"""

import re
from datetime import datetime

from . import evalmissing, evalrun, evalroster, schoolyear, seteuk_src
from .seteuk_who import name_key

ITEMS = [f"a{i}{k}" for i in (1, 2) for k, _ in seteuk_src.SELF_ITEMS] + [seteuk_src.SELF_FEEL[0]]


def _key(name):
    return name_key(name) or re.sub(r"\s", "", str(name or ""))


def _sid(cls, no):
    g, ban = cls.split("-")
    return f"{g}{int(ban):02d}{no:02d}"


def _doc(s):
    """학생 문서 → {cls, no, name, state, why}."""
    a = s.get("a") if isinstance(s.get("a"), dict) else {}
    wrote = any(str(a.get(k) or "").strip() for k in ITEMS)
    name = str(s.get("name") or "").strip()[:30]
    if s.get("fin"):
        state, why = ("sent", "") if wrote else ("blank", "빈 채로 제출함")
    elif wrote:
        state, why = "unsent", ""
    else:   # 개인 QR 은 선생님이 자리를 미리 만들어 두므로, 이름도 단계도 없으면 안 들어온 것
        state, why = "blank", "들어왔지만 저장한 글 없음" if name or s.get("ar1") or s.get("st") else ""
    try:
        no = int(s.get("no") or 0)
    except (TypeError, ValueError):
        no = 0
    return {"cls": evalrun.norm_class(s.get("cls")) or str(s.get("cls") or "").strip()[:20], "no": no, "name": name, "state": state, "why": why}


def forms(cloud):
    """서식 목록 [{id, title, day, status}] (새것 먼저). 연결하지 않았으면 []."""
    if not cloud.connected():
        return []
    return [{"id": f["id"], "title": f["title"], "status": f["status"],
             "day": datetime.fromtimestamp(int(f["at"]) / 1000).strftime("%Y-%m-%d") if f["at"].isdigit() else ""} for f in seteuk_src.self_forms(cloud)]


def _year(form):
    """서식을 만든 날의 학년도(그 학년도 명렬로 견줌)."""
    at = str(form.get("createdAt") or "")
    try:
        return schoolyear.of(int(at) / 1000 if at.isdigit() else at or None)
    except ValueError:
        return schoolyear.of()


def report(db, config, cloud, fid):
    if not re.fullmatch(r"[A-Za-z0-9]{8,40}", str(fid or "")):
        raise seteuk_src.SrcError("자기 평가서 번호가 맞지 않아요.")
    if not cloud.connected():
        raise seteuk_src.SrcError("평가 클라우드에 아직 연결하지 않았어요. ⚙ 설정 → 학생 태블릿 평가에서 연결해 주세요.")
    form = cloud.get(f"selfs/{fid}")
    if not form:
        raise seteuk_src.SrcError("그 자기 평가서를 클라우드에서 찾지 못했어요.")
    docs = [_doc(s) for s in cloud.list(f"selfs/{fid}/subs")]
    names = list(dict.fromkeys(evalroster.norm(c) for c in form.get("classes") or []))
    roster = {}
    for r in evalroster.desk_rows(db, config, _year(form)):
        roster.setdefault(f"{r['g']}-{r['ban']}", []).append(r)
    whole = {(c, r["no"]): r["name"] for c, rows in roster.items() for r in rows}

    def fits(d):
        return not d["name"] or _key(d["name"]) == _key(whole[(d["cls"], d["no"])])
    lost = [d for d in docs if d["state"] != "blank" and (d["cls"] not in names or d["cls"] in roster and not ((d["cls"], d["no"]) in whole and fits(d)))]
    out = []
    for c in names:
        rows, mine = roster.get(c, []), [d for d in docs if d["cls"] == c]
        students, sent = [], 0
        if not rows:   # 명렬이 없는 반: 들어온 학생만 앎
            best = {}
            for d in mine:
                k = (d["no"], _key(d["name"]))
                best[k] = evalmissing.best([best[k], d]) if k in best else d
            pairs = [(d["no"] or None, d["name"] or "(이름 모름)", d) for d in best.values()]
        else:
            pairs = [(r["no"], r["name"], evalmissing.best([d for d in mine if d["no"] == r["no"] and fits(d)] or [{"state": "blank", "why": ""}])) for r in rows]
        for no, name, d in pairs:
            if d["state"] == "sent":
                sent += 1
                continue
            why = [d["why"]]
            if rows:
                why += [f"학번 {_where(x)}에 같은 이름으로 쓴 답이 있어요" for x in lost if x["name"] and _key(x["name"]) == _key(name)][:1]
                if any(x["cls"] == c and x["no"] == no for x in lost):
                    why.append("같은 학번에 이름이 다른 답이 있어요")
            students.append({"no": no, "name": name, "state": d["state"], "note": " · ".join(w for w in why if w)})
        students.sort(key=lambda s: (s["no"] is None, s["no"] or 0))
        out.append({"cls": c, "state": "open" if form.get("status") == "open" else "closed", "total": len(pairs), "sent": sent, "students": students,
                    "odd": [_odd(d, whole) for d in lost if d["cls"] == c], "roster": bool(rows), "failed": False})
    if all(re.fullmatch(r"[1-3]-\d{1,2}", c["cls"]) for c in out):
        out.sort(key=lambda c: [int(x) for x in c["cls"].split("-")])
    return {"title": str(form.get("title") or "자기 평가서"), "kind": "web", "classes": out, "odd": [_odd(d, whole) for d in lost if d["cls"] not in names]}


def _where(d):
    return _sid(d["cls"], d["no"]) if re.fullmatch(r"[1-3]-\d{1,2}", d["cls"]) else f"{d['cls']} {d['no']}번"


def _odd(d, whole):
    """'10104 최다솔(다 냄, 명렬에는 최다솜)' """
    real = whole.get((d["cls"], d["no"]))
    return f"{_where(d)} {d['name'] or '이름 없음'}({'다 냄' if d['state'] == 'sent' else '쓰는 중'}, {f'명렬에는 {real}' if real else '명렬에 없는 학번'})"
