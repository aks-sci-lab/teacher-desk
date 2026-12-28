"""앱 [세특 쓰기]의 글을 나이스 확장에 내주기 (선생님 2026-12-28 "최종 목표는 업무 관리 앱에 있는 내용을 나이스에 연동시키는거야").

확장이 연결 키로 읽기만 함(GET /capture/seteuk, desk/api/capture.py). 나이스에 열린 과목 이름·학년·학년도·학기로 앱 과목을 찾고,
학생마다 '반/번호'·이름·글을 줌. 나이스 줄과 맞추기·덮어쓰기 묻기는 확장(neis-work-auto/seteuk-core.js)이 하고 [저장]은 선생님이 누름.
선생님이 고치거나 불러온 글(done)과 AI 초안(draft)을 갈라 주어, 초안은 선생님이 골라야 들어감.
"""

import re
import unicodedata

from . import evalrun, seteuk

_ROMAN = {"III": "3", "II": "2", "I": "1"}


def subject_key(name):
    """과목 이름 견주기: 띄어쓰기, 나이스가 뒤에 붙이는 '(1)' 같은 학점, 로마 숫자(Ⅰ·I·1)를 맞춤."""
    t = re.sub(r"\s+", "", unicodedata.normalize("NFKC", str(name or "")))
    t = re.sub(r"(\(\d+\))+$", "", t)
    return re.sub(r"(?<=[가-힣])(III|II|I)$", lambda m: _ROMAN[m[1]], t)


def view(db, config, name, grade, year, term, sid=0):
    """→ {subject, rows: [{classNo, name, text, draft}], left: 이름이나 반을 몰라 못 준 학생 수}
    맞는 과목이 하나가 아니면 {subject: None, subjects: [{id, name, grade, count}]} (확장이 고르게 함). 고르면 sid 로 다시."""
    counts = {r["id"]: r["n"] for r in db.query(
        "SELECT subject_id AS id, COUNT(*) AS n FROM eval_seteuk WHERE year = ? AND term = ? AND text != '' GROUP BY subject_id", (year, term))}
    subs = [s for s in db.query("SELECT id, name, grade FROM eval_subject ORDER BY id") if counts.get(s["id"])]
    if sid:
        fit = [s for s in subs if s["id"] == sid]
    else:
        fit = [s for s in subs if subject_key(s["name"]) == subject_key(name) and evalrun.grade_of(s["grade"]) in (None, grade)]
    if len(fit) != 1:
        return {"subject": None, "subjects": [{"id": s["id"], "name": s["name"], "grade": s["grade"], "count": counts[s["id"]]} for s in subs]}
    s, rows, left = fit[0], [], 0
    for x in seteuk.board(db, s["id"], year, term, config)["students"]:
        if not x["text"].strip():
            continue
        m = re.fullmatch(r"([1-3])-(\d{1,2})", x["cls"])
        if not m or int(m[1]) != grade or not x["name"]:
            left += 1
            continue
        rows.append({"classNo": f"{int(m[2])}/{x['no']}", "name": x["name"], "text": x["text"], "draft": not x["edited"]})
    return {"subject": {"id": s["id"], "name": s["name"]}, "rows": rows, "left": left}
