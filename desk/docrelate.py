"""문서에 쓸 자료가 정말 관계있는지·어느 판이 먼저인지 (2026-12-24 학교 PC 점검 2번).

찾기 점수(folderdoc.search)는 1등에 견준 값이라 관계없는 파일뿐이어도 늘 셋이 뽑혔고, 회의 전 '안'·중복 폴더·다른 해 파일이
확정본보다 앞에 오기도 했음.
- related: 시킨 일의 알맹이 낱말('계획서'·'작성'·'점검' 처럼 두루 쓰는 말은 뺌)이 이름·내용에 실제로 있는지. 아니면 고르지 않음.
- weight: 확정·협의록·결과는 앞으로, '안'·초안과 중복·백업 폴더와 다른 해는 뒤로.
"""

import re
from pathlib import PurePosixPath

from . import folderdoc, foldersearch, refpick

MAIN = 8                  # 시킨 말 앞쪽 낱말 몇 개까지 볼지 (뒤에 붙은 쪽지 글이 기준을 흐리지 않게)
COMMON = re.compile(r"^(?:계획서?|계획안|보고서?|회의록|협의록|안내문?|통신문|가정통신문|기안문?|회신|결과|요약|운영|실시|추진|자료|양식|서식|관련|제출|업무|현황|"
                    r"사항|내용|폴더|만든|한장|한|장|새|교사용|학생용|협조|요청|알림|점검|관리|조사|학교|중학교|고등학교|목록|표)$")
DRAFT = re.compile(r"[(\[]\s*안\s*[)\]]|초안|시안|가안|작성\s*중|(?:편성|개정|운영|계획|심의|협의|규정|조정|변경|수정|배정|추진)안(?![가-힣])|(?:^|[\s_\-])안(?=$|[\s_\-\d(])")
FINAL = re.compile(r"확정|최종|협의록|회의록|의결|결과|결재|제출본|시행")
DUP = re.compile(r"중복|사본|백업|휴지통|격리")


def words(task):
    """시킨 말의 알맹이 낱말. 하나도 안 남으면 두루 쓰는 말이라도."""
    terms = folderdoc.query_terms(re.sub(r"\.(?:hwpx?|docx|xlsx?|pdf)\b", " ", task or "", flags=re.I).replace("_", " ").replace("「", " ").replace("」", " "))[:MAIN]
    clean = [re.sub(r"[^0-9A-Za-z가-힣]", "", t) for t in terms]
    all_ = [t for t in clean if len(t) >= 2 and not re.fullmatch(r"(?:20\d\d)?(?:학년도|년도|년)?|\d+(?:학년|학기|반|월|일|차)?", t)]
    main = [t for t in all_ if not COMMON.match(t) and not refpick.VERB.match(t)]
    return list(dict.fromkeys(main or all_))


def related(path, text, keys):
    """이름(폴더 포함)에 낱말이 있고 모두 합쳐 절반 넘게 맞거나, 내용에 낱말이 고루(6할 넘게, 둘 넘게) 거듭 나오는 파일."""
    if not keys:
        return False
    norms = [folderdoc.norm(k) for k in keys]
    p = PurePosixPath(str(path).replace("\\", "/"))
    stem, folder, body = folderdoc.norm(p.stem), folderdoc.norm(str(p.parent)), folderdoc.norm(text or "")
    name = {k for k in norms if k in stem}
    near = {k for k in norms if k in folder}
    inside = {k for k in norms if body.count(k) >= 2 or (k in body and len(k) >= 4)}
    n = len(norms)
    if name and len(name | near | inside) * 2 >= n:
        return True
    return len(inside | near) >= max(2, -(-n * 6 // 10)) and len(inside) >= 2


def stage(path):
    """'안' · '확정' · '' — 파일 이름만 봄. '회의록(안)' 은 안."""
    stem = PurePosixPath(str(path).replace("\\", "/")).stem
    return "안" if DRAFT.search(stem) else "확정" if FINAL.search(stem) else ""


def weight(path, year, want):
    """찾기 점수에 곱할 값. want: 찾는 학년도(None 이면 모든 해)."""
    p = str(path).replace("\\", "/")
    w = {"안": 0.55, "확정": 1.25}.get(stage(p), 1.0)
    if DUP.search(str(PurePosixPath(p).parent)):
        w *= 0.4
    if want and year and year != want:
        w *= 0.85 if year == want + 1 else 0.6
    return w


def year_and_want(path, row, task):
    this_year = folderdoc.school_year()
    year, _how = foldersearch.file_year(path, row["mtime"], (row["text"] or "")[:foldersearch.HEAD_CHARS], row["summary"])
    return year, foldersearch.target_year(task, this_year)
