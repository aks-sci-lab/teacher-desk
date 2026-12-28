"""평가계획서의 '세부 반영 비율' 줄 읽기 (evalplan_src.rule_rows 가 맨 먼저 부름).

학교 양식(울산 고등학교 공통)은 한글 표를 글로 풀면 칸이 한 줄에 하나씩 이렇게 나온다:
  평가 영역명 → 1차 정기시험·2차 정기시험 → 유형들(프로젝트·서술논술 평가) → 영역 이름들 → 만 점 → … →
  세부반영비율 → 30%·30%·20%·20% → 평가 시기/횟수 → 10월·12월·10월/1회 → … → 4. 과정중심평가 → 가. 영역 이름 …
비율 칸 수와 이름 수가 꼭 맞을 때만 짝짓고, 어긋나면 빈 목록(→ [AI 로 읽기]). 유형 이름을 영역 이름으로 넣지 않는다.
"""

import re

RATIO_HEAD = re.compile(r"세부반영비율(?:\(%\))?")
AREA_HEAD = re.compile(r"(?:평가)?영역명?")
FULL_HEAD = re.compile(r"만점")
WHEN_HEAD = re.compile(r"평가시기.*")
PCT = re.compile(r"(\d{1,3}(?:\.\d)?)%")
WRITTEN = re.compile(r"(?:제?\d(?:차|회))?(?:정기시험|정기고사|지필평가|지필고사|중간고사|기말고사)(?:\(.*\))?")
# 이 낱말로만 된 칸은 영역 이름이 아니라 평가 유형 ('서술·논술 평가'·'포트폴리오 및 발표'·'실험 실습')
TYPE = re.compile(r"(?:선택|서답|단답|서술|서(?=[·‧․∙・･]논술)|서논술|논술|구술|발표|토의|토론|프로젝트|실험|실습|실기|포트폴리오|관찰|면접|보고서|기타|평가|형|및|[·‧․∙・･,/()])+")
SUB_HEAD = re.compile(r"([가-하])\.\s*(.+)")
MONTHS = re.compile(r"\d{1,2}월?(?:[~∼～-]\d{1,2})?월(?:\d주)?")


def _flat(s):
    return re.sub(r"\s+", "", s)


def _sub_titles(lines):
    """'4. 과정중심평가 …' 다음의 '가. …'·'나. …' 제목 (다음 장의 '가.' 가 다시 나오면 멈춤)."""
    at = next((i for i, ln in enumerate(lines) if "과정중심평가" in _flat(ln)), None)
    out = []
    for ln in lines[at + 1:] if at is not None else []:
        m = SUB_HEAD.match(ln)
        if m and m.group(1) == "가나다라마바사아자차카타파하"[len(out)]:
            out.append(re.sub(r"\s*\([^()]*(?:성취수준|예시)[^()]*\)$", "", m.group(2)).strip())
            if len(out) == 14:
                break
        elif re.match(r"5\s*\.\s*\D", ln) or m and m.group(1) == "가" and out:
            break
    return out


def read(lines):
    """줄들 → None(이 양식이 아님) 또는 [{kind, title, ratio, when_text, method}] (못 맞추면 [])."""
    flat = [_flat(ln) for ln in lines]
    at = next((i for i, f in enumerate(flat) if RATIO_HEAD.fullmatch(f)), None)
    if at is None:
        return None
    ratios = []
    for f in flat[at + 1:]:
        m = PCT.fullmatch(f)
        if not m:
            break
        ratios.append(float(m.group(1)))
    end = next((i for i in range(at) if FULL_HEAD.fullmatch(flat[i])), at)
    start = max((i for i in range(end) if AREA_HEAD.fullmatch(flat[i])), default=None)
    if not ratios or start is None:
        return []
    names = lines[start + 1:end]
    exams = [n for n in names if WRITTEN.fullmatch(_flat(n))]
    rest = [n for n in names if n not in exams]
    types = [n for n in rest if TYPE.fullmatch(_flat(n))]
    titles = [n for n in rest if n not in types]
    want = len(ratios) - len(exams)
    if want < 0:
        return []
    if len(titles) != want:      # 긴 이름이 두 줄로 나뉘었거나, 이름이 '실험 보고서' 처럼 유형 낱말뿐일 때
        titles = _sub_titles(lines[at:])
    if len(titles) != want:
        return []
    rows = [{"kind": "written", "title": t, "when_text": "", "method": ""} for t in exams]
    rows += [{"kind": "perf", "title": t[:80], "when_text": "", "method": ""} for t in titles]
    for r, ratio in zip(rows, ratios):
        r["ratio"] = ratio
    after = at + 1 + len(ratios)
    if after < len(flat) and WHEN_HEAD.fullmatch(flat[after]):
        cells = flat[after + 1:after + 1 + len(rows)]
        months = [MONTHS.match(c) for c in cells]
        if len(cells) == len(rows) and all(m or re.fullmatch(r"/?\d*회?", c) for m, c in zip(months, cells)):
            for r, m in zip(rows, months):
                r["when_text"] = m.group(0) if m else ""
    return rows
