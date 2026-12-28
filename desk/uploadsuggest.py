"""파일 올리는 곳에 업무 폴더 파일 추천 (선생님 2026-12-07 "교육과정 관리, 평가 업무에서 업로드할 파일이 있으면
자동으로 파일 추천 되서 그중에 선택할 수 있거나 탐색기로 바로 검색 가능하게", "필요하다고 판단되는 메뉴에서").

- 어디서 올리는지(kind)마다 찾을 낱말이 있음: 시간표 → '시간표', 교사 시수표 → '시수'(작년 것) …
- 점수: 파일 이름에 낱말 60, 폴더 이름에 30, 한 줄 요약에 10 / 올해 학년도 20, 작년 5 / 최근 60일 안에 연 파일 15.
- 받는 확장자(accept)만, 2년 넘은 '오래된 문서'(foldersearch.is_old)는 빼고(찾을 말을 직접 넣으면 모든 해).
- 문서 작성은 이미 [📂 양식에서]·양식 칸이 업무 폴더에서 고르게 되어 있어 붙이지 않음('💻 내 PC' 단추는 그대로).
- 학급 기록(나이스 .xml·.csv)은 업무 폴더 색인이 그 파일을 읽지 않아 뺌.
- 12-08 배우기(desk/filefeedback.py): 이 올리는 곳에서 전에 고른 파일·비슷한 쪽지에서 맞았던 파일은 앞으로, '관련 없음'이 쌓인 파일은 뒤로.
- 12-08 "답장 관련 파일 보내는게 많이 미흡": 답장 칸(kind msg)은 그 쪽지의 관련 자료를 맨 위 칸(memo)으로,
  같은 파일·같은 문서의 여러 판은 한 줄로(desk/filegroup.py).
- 12-22 "비슷한 파일중 가장 최신을 우선 추천": 같은 문서의 다른 해·학기는 최신이 먼저, 이름만 남은 빈 파일은 맨 뒤(desk/newest.py).
- 12-22 "편제표에서 파일 선택할 때도 추천 파일 뜨도록", "교육과정 전체에서 마찬가지": 교육과정 자리(cur-*)는 그 자리에 맞는 파일이
  없으면 엉뚱한 최근 파일을 보여 주지 않음. 편제표 자리는 입학생 학년도(year)가 맞는 파일을 앞으로, 이름에 적힌 종류를 label 로.
- 빈 파일인지 의심될 때 말고는 파일을 새로 열지 않고 색인(folder_files)에 있는 이름·폴더·요약·고친 날만 씀. AI 안 씀.
"""

import re
import time
from pathlib import Path

from . import filefeedback, filegroup, fileopened, folderdoc, foldersearch, newest

# kind → (찾을 낱말, 학년도 차이: -1 이면 작년 자료를 먼저)
KINDS = {
    "timetable": (("시간표",), 0),
    "schoolcal": (("학사일정", "학사 일정", "학사력", "연간 일정", "연간일정"), 0),
    "msg": ((), 0),
    "ai": ((), 0),
    "eval-plan": (("평가 계획", "평가계획", "수행평가", "평가 기준", "평가기준"), 0),
    "eval-doc": (("수행평가", "활동지", "학습지", "평가지", "채점 기준", "채점기준", "탐구"), 0),   # 수행평가로 쓸 문서(12-28)
    "cur-plan": (("편제표", "편제", "편성표", "교육과정"), 0),
    "cur-minutes": (("협의록", "협의회", "회의록"), 0),
    "cur-hours": (("시수",), -1),
    "cur-sections": (("반 배정", "반배정", "반 편성", "반편성", "배정표"), 0),
    "cur-assign": (("배정 결과", "배정결과", "분반 배정", "분반배정", "분반 편성", "분반편성"), 0),
    "cur-yearfile": (("블록 배정", "블록배정", "반 편성", "반편성", "블록 시간표", "블록시간표", "블록"), 0),
    "cur-result": (("수강신청 결과", "수강 신청", "수강신청", "신청 결과", "과목 선택", "선택 과목", "선택과목"), 0),
    "cur-teachers": (("교사 명단", "교사명단", "교원 명단", "교직원", "업무 분장", "업무분장"), 0),
    "cur-roster": (("명렬", "학생 명단", "학생명단", "명부"), 0),
    "cur-prior": (("수강 신청", "수강신청", "선택 과목", "선택과목", "과목 선택", "수강학생", "이수 결과"), -1),
}
NAME_ONLY = {"교육과정"}   # 흔한 폴더 이름이라 파일 이름에 있을 때만 맞는 것으로 봄 (폴더의 다른 엑셀이 올라오지 않게)
ENTRY = re.compile(r"(20\d\d)\s*(?:학년도)?\s*(?:입학생|신입생|입학)")
ANNUAL = re.compile(r"전\s*학년|학년별|편제표\s*통합")
YEAR = re.compile(r"(20\d\d)")
LIMIT = 6
SEARCH_LIMIT = 20
RECENT_DAYS = 60


FEEDBACK_W = 8   # 배우기 점수 1 = 이만큼 (이름 낱말 60 과 견주어 작게)


def feedback_terms(kind):
    """배우기 기록·비교에 쓰는 낱말: 올리는 곳 이름 + 그곳 찾을 낱말."""
    words, _ = KINDS.get(kind, ((), 0))
    return [f"upload{kind}", *words] if kind else []


def plan_label(name):
    """편제표 파일 이름에 적힌 종류 → (입학생 학년도 또는 None, 화면에 보일 말). 적혀 있지 않으면 (None, "")."""
    m = ENTRY.search(name)
    if m:
        return int(m.group(1)), f"{m.group(1)}학년도 입학생"
    if ANNUAL.search(name):
        y = YEAR.search(name)
        return None, f"{y.group(1)}학년도 전학년" if y else "전학년"
    return None, ""


def _exts(accept):
    out = set()
    for a in (accept or "").split(","):
        a = a.strip().lower()
        if a.startswith(".") and len(a) <= 8:
            out.add(a)
    return out


def _norm(s):
    return (s or "").replace(" ", "").lower()


def suggest(db, folder, kind="", accept="", q="", this_year=None, now=None, memo=None, year=None):
    """→ {"indexed": bool, "matched": bool, "words": bool, "files": [{path, name, dir, mtime, year, why[], score, others[]}],
          "memo": {"files": [...]} (memo 를 줬을 때만)}

    year: 편제표를 올릴 입학생 학년도(cur-plan). 이름에 그 입학생이 적힌 파일을 앞으로, 다른 입학생·전학년은 뒤로.
    memo: 답장하는 쪽지의 관련 자료(memorelated.related 결과). 받는 확장자만 남겨 맨 위 칸으로, 아래 목록에서는 뺌."""
    if not folder:
        return {"indexed": False, "files": []}
    now = now or time.time()
    this_year = this_year or folderdoc.school_year(now)
    words, offset = KINDS.get(kind, ((), 0))
    want = this_year + offset
    exts = _exts(accept)
    fileopened.ensure_schema(db)
    rows = db.query(
        "SELECT f.path, f.mtime, f.summary, f.error, o.opened_at FROM folder_files f "
        "LEFT JOIN file_opened o ON o.path = f.path WHERE f.folder = ?", (folderdoc.index_key(folder),))
    if not rows:
        return {"indexed": False, "files": []}
    qn = [_norm(x) for x in (q or "").split() if x.strip()]
    sc = filefeedback.scores(db, feedback_terms(kind)) if kind else None
    out = []
    for r in rows:
        p = Path(r["path"])
        name = p.name
        if name.startswith("~$") or (exts and p.suffix.lower() not in exts):
            continue
        fyear, _how = foldersearch.file_year(r["path"], r["mtime"], "", r["summary"] or "")
        why, score, hit = [], 0.0, False
        entry, label = plan_label(name) if kind == "cur-plan" else (None, "")
        if qn:
            hay = _norm(r["path"]) + " " + _norm(r["summary"])
            if not all(t in hay for t in qn):
                continue
            score += 50 if all(t in _norm(name) for t in qn) else 20
        else:
            if foldersearch.is_old(r["path"], fyear, this_year):   # 2년 넘은 '오래된 문서'는 추천 안 함 (찾기로는 나옴)
                continue
            nn, dn, sn = _norm(name), _norm(str(p.parent)), _norm(r["summary"])
            for w in words:
                wn = _norm(w)
                if wn in nn:
                    score += 60; why.append(f"이름에 '{w}'"); hit = True; break
                if w in NAME_ONLY:
                    continue
                if wn in dn:
                    score += 30; why.append(f"'{w}' 폴더"); hit = True; break
                if wn in sn:
                    score += 10; why.append(f"내용에 '{w}'"); hit = True; break
        if label and year:
            score += 40 if entry == year else -30
            if entry == year:
                why.insert(0, "입학생이 맞음")
        if fyear == want:
            score += 20; why.append("올해 자료" if offset == 0 else f"{want}학년도 자료")
        elif fyear == want - 1:
            score += 5
        fb = filefeedback.boost(sc, r["path"]) if sc else 0.0
        if fb <= filefeedback.BAD_DROP and not qn:
            continue
        if fb >= 1:
            score += FEEDBACK_W * min(fb, 6); why.insert(0, "전에 고른 파일")
        elif fb < 0:
            score += FEEDBACK_W * fb
        opened = r["opened_at"] or 0
        if opened and now - opened < RECENT_DAYS * 86400:
            score += 15; why.append("최근 연 파일")
        out.append({"path": r["path"], "name": name, "dir": str(p.parent).replace("\\", "/") if str(p.parent) != "." else "",
                    "mtime": r["mtime"], "year": fyear, "label": label, "why": why[:2], "score": score, "_hit": hit, "learned": fb >= 1, "_err": r["error"],
                    "_sort": (score, opened, r["mtime"] or 0)})
    out.sort(key=lambda f: f["_sort"], reverse=True)
    top = None
    if memo is not None:
        mf = [f for f in memo.get("files") or [] if not exts or Path(f["path"]).suffix.lower() in exts]
        top = {"files": mf}
        out = filegroup.drop_same(db, out, mf)   # 맨 위와 같은 파일(다른 폴더 사본·다른 판 포함)은 아래에서 뺌
    matched = bool(words) and not qn and any(f["_hit"] for f in out)
    if matched:
        # 낱말이 맞는 파일이 있으면 그것만 (올해 자료라는 까닭만으로 엉뚱한 파일을 올리지 않게)
        out = [f for f in out if f["_hit"]]
    elif kind.startswith("cur-") and not qn:
        out = [f for f in out if f["learned"]]   # 교육과정: 이 자리에 맞는 파일만 (전에 고른 파일은 이름이 달라도 맞는 것)
    # 작년 자료를 찾는 자리(offset)나 찾을 말에 해가 있으면 다른 해끼리는 안 바꿈. 전에 고른 파일은 제자리
    out = newest.order(out, lambda f: f["path"], lambda f: f["year"], lambda f: f["mtime"],
                       keep_year=bool(offset or year) or newest.asks_year(q, this_year), text=q, fixed=lambda f: f["learned"])
    good, gone, checks = [], [], [newest.OPEN_CHECKS]
    for f in out:
        f.pop("_sort"); f.pop("_hit")
        err = f.pop("_err")
        if (err or "").startswith("열지 못함") and newest.no_content(Path(folder) / f["path"], err, checks):
            f["empty"], f["why"] = True, ["내용이 이 PC 에 없음"]
        (gone if f.get("empty") else good).append(f)
    out = good + gone
    # 12-08 같은 파일(지문)은 한 줄, 같은 문서의 여러 판은 최신 하나 + others (desk/filegroup.py)
    out = filegroup.collapse(db, out)
    # matched: 이름·폴더가 맞는 추천인지(아니면 최근·올해 파일을 보여 줌 → 화면 제목이 달라짐)
    res = {"indexed": True, "matched": matched, "words": bool(words), "files": out[:SEARCH_LIMIT if qn else LIMIT]}
    if top is not None:
        res["memo"] = top
    return res
