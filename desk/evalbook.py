"""한 평가(설문·수행평가)의 모든 반 답을 엑셀 하나로 (선생님 2026-12-16 "반별 내보내기 말고 전체 내보내기도 가능해?").

'전체' 시트 = 맨 앞 열 '반' + 모든 반 학생 줄, 그 뒤 반마다 시트 하나. 칸 내용은 반별 [📊 엑셀로 받기]와 같은 표
(desk/evalseats.py answers_table). 내보내기 전에 열렸거나 닫힌 반은 클라우드에서 답을 한 번 받아 옴(실패해도 이 PC 에 있는 답으로 만듦).
학생 이름은 이 PC 에서 만든 파일에만 들어가고 밖으로 보내지 않음.
"""

from . import evalcloud, selfeval, xlsxedit

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_WIDE = 40   # 글 칸 너비(엑셀 글자 수)


def _cell(v):
    """학생 글이 '=' 로 시작해도 수식으로 읽히지 않게 앞에 빈칸 하나."""
    s = "" if v is None else str(v)
    return " " + s if s.startswith("=") else s


def _sheet(name, heads, rows):
    widths = {str(i): (6 if h in ("반", "일련번호") else 10 if h in ("학생", "인증코드", "상태", "AI 질문 수") else 18 if h in ("제출 시각", "확인할 것") else _WIDE)
              for i, h in enumerate(heads)}
    return {"name": name, "rows": [list(heads)] + rows, "cols": widths,
            "styles": {f"0,{c}": {"b": True} for c in range(len(heads))}}


def build(db, cloud, seats, draft_id, cur_eval_id):
    """→ (xlsx 바이트, {"classes": 반 수, "students": 줄 수, "pull_failed": [반 이름]}). 반이 없으면 ValueError."""
    classes = selfeval.classes(db, draft_id, cur_eval_id)
    if not classes:
        raise ValueError("올린 반이 없어요.")
    failed = []
    names, used = [], {"전체"}
    for i, c in enumerate(classes):
        n = (c["name"] or "").strip() or f"반 {i + 1}"
        base, k = n, 2
        while n[:31] in used:   # 시트 이름은 31자까지·겹치면 안 됨
            n = f"{base[:27]} ({k})"
            k += 1
        used.add(n[:31])
        names.append(n)
        if c["status"] in ("open", "closed"):
            try:
                cloud.pull(c["eval_id"])
            except evalcloud.EvalCloudError:   # 인터넷이 끊겨도 받아 둔 답으로는 만듦
                failed.append(n)
    tables = [seats.answers_table(c["eval_id"]) for c in classes]
    heads = max((t["heads"] for t in tables), key=len)
    per, everyone = [], []
    for n, t in zip(names, tables):
        rows = [[_cell(x) for x in r] for r in t["rows"]]
        per.append(_sheet(n, t["heads"], rows))
        everyone += [[n] + r for r in rows]
    data = xlsxedit.write_blank([_sheet("전체", ["반"] + heads, everyone)] + per)
    return data, {"classes": len(classes), "students": len(everyone), "pull_failed": failed}
