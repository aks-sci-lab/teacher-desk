"""쪽지 창 '🔗 관련 자료' (선생님 2026-12-07 "관련 문서나 파일이 나오게 하고 창 크기도 더 키울 수 있게").

받은 쪽지의 제목·본문 낱말(예: '2027 편제표', '행성우주과학')로 업무 폴더 색인에서 관련 파일을 2~3개 고름.
- 업무 비서 검색(foldersearch)과 같은 거르기(선생님 12-08 "쪽지에서도 필터링 기능 켜기"): **올해 학년도 파일만**
  (쪽지에 '2025학년도'·'작년'·내년 해가 적혀 있으면 그 해도, '모든 해'면 거르지 않음), 학생 개인 자료 제외, 2년 넘은 '오래된 문서' 제외.
- 선생님 원칙 "파일은 필요하면 추천, 필요 없으면 추천하지 않음": 파일 **이름**에 쪽지의 뚜렷한 낱말이 들어 있고
  다른 곳(폴더·요약·본문)에서도 한 번 더 맞아야 고름. 맞는 파일이 없으면 빈 목록 → 화면은 줄을 보이지 않음.
- 이 쪽지의 첨부(이미 쪽지 창에 보임)는 뺌. 파일을 새로 열지 않고 색인(folder_files)에 읽어 둔 글만, AI 안 씀.
- 12-08 배우기(desk/filefeedback.py): 비슷한 쪽지에서 열어 보거나 붙인 파일은 앞으로(이름이 안 맞아도 넣음),
  ✕(관련 없음) 한 파일은 그 쪽지에선 바로 빠지고 비슷한 쪽지에선 내려감(여러 번 쌓이면 빠짐).
- 12-08 "답장 관련 파일 보내는게 많이 미흡": 쪽지에 적힌 해가 맞아야 해 점수(올해라는 까닭만으론 안 줌), 같은 파일·여러 판은
  하나로(desk/filegroup.py). 쪽지가 적은 해 파일이 없으면 한 해 차이 파일이 위로(안내 문구 없음, 선생님 "멘트도 필요 없어").
  답장 파일 고르기 창 맨 위에도 같은 목록.
"""

import re
from pathlib import Path

from . import filefeedback, filegroup, folderdoc, foldersearch, newest

LIMIT = 3
POOL = 40                 # BM25 로 먼저 고를 후보 수
MAX_TERMS = 24
# 쪽지에 흔해서 이것만으로는 '관련'이라 할 수 없는 말 (다른 낱말과 같이 맞아야 함)
GENERIC = {
    "선생님", "안녕하세요", "안녕하십니까", "부탁", "부탁드립니다", "감사", "감사합니다", "드립니다", "바랍니다", "주시기",
    "확인", "제출", "회신", "요청", "협조", "안내", "알림", "공지", "참고", "첨부", "파일", "자료", "관련", "내용", "문서",
    "오늘", "내일", "이번", "다음", "까지", "주세요", "해주세요", "해", "주", "말씀", "수고", "고생", "학교", "학생", "교사",
    "선생", "부장", "담임", "계획", "운영", "결과", "보고", "신청", "일정", "회의", "수업", "학년", "학기", "학년도",
    "올해", "작년", "내년", "관하여", "대하여", "위한", "있습니다", "없습니다", "합니다", "입니다", "해당", "작성",
    "메신저", "쪽지", "보낸", "받는", "사람", "전달", "공유", "검토", "수정", "반영", "의견",
}
QUALIFIERS = {"최종", "최종본", "수정", "수정본", "초안", "확정", "배부"}
SENDER_LINE = re.compile(r"\n*\((?:보낸|받는) 사람:[^\n]*\)\s*$")
FILES_LINE = re.compile(r"\n*\(첨부 파일:[^\n]*\)[ \t]*")
YEAR = re.compile(r"(?<!\d)(20\d\d)(?!\d)")
# 말끝·이음말(해요·있어야·하고 …)은 낱말이 아님 (배우기 기록에도 안 남김)
VERBISH = re.compile(r"(요|니다|하고|해서|하면|어야|아야|이고|이며|는데|지만|도록|려고|겠|었|았|했|았기|었기|했기|여부|그리고|그래서|그런데|때문)$")


def _clean(text):
    return FILES_LINE.sub("", SENDER_LINE.sub("", text or ""))


def memo_terms(title, body, skip=()):
    """쪽지 → (뚜렷한 낱말[], 제목 낱말 set, 쪽지에 적힌 해[]). 흔한 말·보낸 사람 이름·숫자만인 말은 뺌."""
    skip_n = {folderdoc.norm(s) for s in skip if s}
    out, title_n = [], set()
    for src, is_title in ((title, True), (_clean(body), False)):
        for t in folderdoc.query_terms(src):
            n = folderdoc.norm(t)
            if len(n) > 3 and n.endswith(("이랑", "랑", "이나", "께서")):   # 조사 하나 더 떼기 (행성우주과학이랑 → 행성우주과학)
                n = n[:-2] if n.endswith(("이랑", "이나", "께서")) else n[:-1]
            if len(n) < 2 or n.isdigit() or t in GENERIC or n in GENERIC or n in skip_n or VERBISH.search(n):
                continue
            if re.fullmatch(r"\d+(학년도|학년|학기|반|월|일|시|분|명|개|쪽)", n):
                continue
            if is_title:
                title_n.add(n)
            if n not in out:
                out.append(n)
    years = sorted({int(y) for y in YEAR.findall(f"{title} {_clean(body)}") if 2000 <= int(y) <= 2100})
    return out[:MAX_TERMS], title_n, years


def related(db, folder, title, body, attach_names=(), sender="", this_year=None, limit=LIMIT, item_id=None):
    """→ {"files": [{path, name, dir, ext, year, why}]} (없으면 빈 목록)."""
    empty = {"files": []}
    if not folder:
        return empty
    folderdoc.ensure_schema(db)
    key = folderdoc.index_key(folder)
    if not db.one("SELECT 1 FROM folder_files WHERE folder = ? LIMIT 1", (key,)):
        return empty
    terms, title_n, years = memo_terms(title, body, skip=(sender, *re.findall(r"[가-힣]{2,4}", sender or "")))
    if not terms:
        return empty
    this_year = this_year or folderdoc.school_year()
    try:
        found = folderdoc.search(db, " ".join(terms), limit=POOL, skip_old=True, this_year=this_year, one_copy=True)
    except Exception:   # 색인이 아직 없거나 읽다 실패해도 쪽지 창은 그대로
        found = []
    who = re.search(r"[가-힣]{2,4}", sender or "")
    memo = f"{title} {_clean(body)}"
    want = foldersearch.target_year(memo, this_year)   # 질문 학년도와 같은 규칙: 'N학년도'·'작년'·'모든 해'
    allowed = None if foldersearch.ALL_YEARS.search(memo) else {this_year, *(y for y in years if y >= this_year - 1), *([want] if want else [])}
    sc = filefeedback.scores(db, terms, who.group(0) if who else "")
    gone = filefeedback.dismissed(db, item_id)
    seen = {f["path"] for f in found}
    found += [{"path": p, "score": 0.0} for p in filefeedback.learned(sc) if p not in seen]   # 전에 맞았던 파일
    if not found:
        return empty
    skip_names = {folderdoc.norm(Path(n).stem) for n in attach_names if n}
    rows = foldersearch._rows(db, [f["path"] for f in found])
    picked = []
    for f in found:
        p = f["path"]
        if p in gone:
            continue
        r = rows.get(p)
        if not r or r["error"]:
            continue
        path = Path(p)
        if path.name.startswith("~$") or folderdoc.norm(path.stem) in skip_names:
            continue
        year, _how = foldersearch.file_year(p, r["mtime"], r["body"], r["summary"])
        if foldersearch.is_old(p, year, this_year):
            continue
        if allowed and year and year not in allowed:
            continue   # 업무 비서처럼 올해 학년도만 (쪽지에 적힌 해·'작년'이면 그 해도) — 선생님 12-08 "쪽지에서도 필터링 기능 켜기"
        if foldersearch.is_personal(p, r["body"]):   # 학생 개인 자료(자기 평가서·상담·성적·명렬 …)는 쪽지 옆에 안 띄움
            continue
        stem = folderdoc.norm(path.stem)
        parent = folderdoc.norm(str(path.parent))
        summ = folderdoc.norm(r["summary"])
        head = folderdoc.norm(r["body"])
        in_name = [t for t in terms if t in stem]
        weak = [t for t in in_name if t in QUALIFIERS]   # 12-08 '최종'·'수정'은 꾸밈말: 맞으면 조금만 (주제 낱말이 먼저)
        else_hits = [t for t in terms if t not in in_name and (t in parent or t in summ or t in head)]
        strong = any(t in title_n for t in in_name) or any(len(t) >= 3 for t in in_name)
        fb = filefeedback.boost(sc, p)
        if fb <= filefeedback.BAD_DROP:
            continue   # 비슷한 쪽지에서 여러 번 '관련 없음'
        named = bool(in_name) and (len(in_name) >= 2 or (strong and bool(else_hits)))
        if not named and fb < filefeedback.LEARNED_MIN:
            continue   # 이름에 쪽지 낱말이 없으면 띄우지 않음 (본문에 우연히 겹친 파일은 빼기) — 전에 맞았던 파일만 예외
        if years:   # 12-08 쪽지에 해가 적혀 있으면(2027 시수 배정표) 그 해만 '맞음', 한 해 차이는 조금만
            year_hit = year in years or any(str(y) in path.stem for y in years)
            near = bool(year) and not year_hit and min(abs(year - y) for y in years) == 1
        else:
            year_hit, near = year == this_year, False
        score = 3 * (len(in_name) - len(weak)) + len(weak) + min(3, len(else_hits)) + (2 if year_hit else 1 if near else 0) + f["score"] + fb
        why = ["이름에 " + "·".join(f"'{t}'" for t in in_name[:2])] if in_name else []
        if fb >= 1:
            why.insert(0, "전에 비슷한 쪽지에서 씀")
        if else_hits:
            why.append("내용에 " + "·".join(f"'{t}'" for t in else_hits[:2]))
        if year == this_year and (not years or year_hit):
            why.append("올해 자료")
        elif year:
            why.append(f"{year}학년도")
        d = str(path.parent).replace("\\", "/")
        picked.append(({"path": p, "name": path.name, "dir": "" if d == "." else d, "ext": path.suffix.lower(),
                        "year": year, "mtime": r["mtime"], "learned": fb >= 1, "why": " · ".join(why)}, (score, r["mtime"] or 0)))
    picked.sort(key=lambda x: x[1], reverse=True)
    # 12-22 같은 문서면 최신이 먼저 (쪽지가 해를 적었으면 그 해 순서 그대로, desk/newest.py)
    files = newest.order([x[0] for x in picked], lambda f: f["path"], lambda f: f["year"], lambda f: f["mtime"],
                         keep_year=bool(years) or newest.asks_year(memo, this_year), text=memo, fixed=lambda f: f["learned"])
    # 12-08 같은 파일(지문)은 한 줄, 같은 문서의 여러 판은 최신 하나로 (desk/filegroup.py)
    files = filegroup.collapse(db, files)
    return {"files": files[:limit]}
