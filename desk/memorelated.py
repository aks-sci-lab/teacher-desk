"""쪽지 창 '🔗 관련 자료' (선생님 2026-12-07 "관련 문서나 파일이 나오게 하고 창 크기도 더 키울 수 있게").

받은 쪽지의 제목·본문 낱말(예: '2027 편제표', '행성우주과학')로 업무 폴더 색인에서 관련 파일을 2~3개 고름.
- 업무 비서 검색(foldersearch)·올릴 파일 추천(uploadsuggest)과 같은 기준: 올해 학년도 먼저, 학생 개인 자료 제외,
  2년 넘은 '오래된 문서' 제외.
- 선생님 원칙 "파일은 필요하면 추천, 필요 없으면 추천하지 않음": 파일 **이름**에 쪽지의 뚜렷한 낱말이 들어 있고
  다른 곳(폴더·요약·본문)에서도 한 번 더 맞아야 고름. 맞는 파일이 없으면 빈 목록 → 화면은 줄을 보이지 않음.
- 이 쪽지의 첨부(이미 쪽지 창에 보임)는 뺌. 파일을 새로 열지 않고 색인(folder_files)에 읽어 둔 글만, AI 안 씀.
"""

import re
from pathlib import Path

from . import folderdoc, foldersearch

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
SENDER_LINE = re.compile(r"\n*\((?:보낸|받는) 사람:[^\n]*\)\s*$")
FILES_LINE = re.compile(r"\n*\(첨부 파일:[^\n]*\)[ \t]*")
YEAR = re.compile(r"(?<!\d)(20\d\d)(?!\d)")


def _clean(text):
    return FILES_LINE.sub("", SENDER_LINE.sub("", text or ""))


def memo_terms(title, body, skip=()):
    """쪽지 → (뚜렷한 낱말[], 제목 낱말 set, 쪽지에 적힌 해[]). 흔한 말·보낸 사람 이름·숫자만인 말은 뺌."""
    skip_n = {folderdoc.norm(s) for s in skip if s}
    out, title_n = [], set()
    for src, is_title in ((title, True), (_clean(body), False)):
        for t in folderdoc.query_terms(src):
            n = folderdoc.norm(t)
            if len(n) < 2 or n.isdigit() or t in GENERIC or n in GENERIC or n in skip_n:
                continue
            if re.fullmatch(r"\d+(학년도|학년|학기|반|월|일|시|분|명|개|쪽)", n):
                continue
            if is_title:
                title_n.add(n)
            if n not in out:
                out.append(n)
    years = sorted({int(y) for y in YEAR.findall(f"{title} {_clean(body)}") if 2000 <= int(y) <= 2100})
    return out[:MAX_TERMS], title_n, years


def related(db, folder, title, body, attach_names=(), sender="", this_year=None, limit=LIMIT):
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
        found = folderdoc.search(db, " ".join(terms), limit=POOL, skip_old=True, this_year=this_year)
    except Exception:   # 색인이 아직 없거나 읽다 실패해도 쪽지 창은 그대로
        return empty
    if not found:
        return empty
    skip_names = {folderdoc.norm(Path(n).stem) for n in attach_names if n}
    rows = foldersearch._rows(db, [f["path"] for f in found])
    picked = []
    for f in found:
        p = f["path"]
        r = rows.get(p)
        if not r or r["error"]:
            continue
        path = Path(p)
        if path.name.startswith("~$") or folderdoc.norm(path.stem) in skip_names:
            continue
        year, _how = foldersearch.file_year(p, r["mtime"], r["body"], r["summary"])
        if foldersearch.is_old(p, year, this_year):
            continue
        if foldersearch.is_personal(p, r["body"]):   # 학생 개인 자료(자기 평가서·상담·성적·명렬 …)는 쪽지 옆에 안 띄움
            continue
        stem = folderdoc.norm(path.stem)
        parent = folderdoc.norm(str(path.parent))
        summ = folderdoc.norm(r["summary"])
        head = folderdoc.norm(r["body"])
        in_name = [t for t in terms if t in stem]
        if not in_name:
            continue   # 이름에 쪽지 낱말이 없으면 '관련 자료'로 띄우지 않음 (본문에 우연히 겹친 파일은 빼기)
        else_hits = [t for t in terms if t not in in_name and (t in parent or t in summ or t in head)]
        strong = any(t in title_n for t in in_name) or any(len(t) >= 3 for t in in_name)
        if not (len(in_name) >= 2 or (strong and else_hits)):
            continue
        year_hit = (years and year in years) or year == this_year or any(str(y) in path.stem for y in years)
        score = 3 * len(in_name) + min(3, len(else_hits)) + (2 if year_hit else 0) + f["score"]
        why = ["이름에 " + "·".join(f"'{t}'" for t in in_name[:2])]
        if else_hits:
            why.append("내용에 " + "·".join(f"'{t}'" for t in else_hits[:2]))
        if year == this_year:
            why.append("올해 자료")
        elif year:
            why.append(f"{year}학년도")
        d = str(path.parent).replace("\\", "/")
        picked.append(({"path": p, "name": path.name, "dir": "" if d == "." else d, "ext": path.suffix.lower(),
                        "year": year, "why": " · ".join(why)}, (score, r["mtime"] or 0)))
    picked.sort(key=lambda x: x[1], reverse=True)
    return {"files": [x[0] for x in picked[:limit]]}
