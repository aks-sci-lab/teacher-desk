"""AI 에게 줄 참고 파일 추천 — 공통 부품 (선생님 2026-12-22 "AI에게 채팅을 하면 참고해야 할 파일이 있는지 선택하게 하고
분석할 수 있도록 … 이건 공통 규칙", "추천 파일은 관련도 순과 최신 순 두가지를 탭으로 전환"). 화면은 web/js/refpick.js.

- 질문마다 묻지 않음: 분석·검토·작성처럼 자료가 필요한 말이고 이름이 맞는 파일이 있을 때만 need=True.
- 앱에서 정한 업무 폴더 색인만 봄(새로 받은 파일은 부르는 쪽이 folderfresh.before_search 로 먼저 색인에 넣음). 2년 넘은 오래된 문서·시험 잠금 폴더·AI 가 못 읽는 종류는 뺌.
- 관련도 순: 질문 낱말이 이름에 많이 든 것 먼저, 같은 문서끼리는 최신 먼저(desk/newest.py). 내용이 이 PC 에 없는 파일은 맨 뒤.
- 최신 순: 관련 있다고 고른 이 목록 안에서만 화면이 고친 날로 줄 세움 → 관계없는 새 파일이 위로 오지 않음.
- preset: 미리 체크해 둘 파일. 학생 개인 자료·다른 학년도 파일은 선생님이 직접 고를 때만.
"""

import re
from pathlib import Path

from . import examlock, folderdoc, foldersearch, newest
from .chatattach import ATTACH_KIND
from .uploadsuggest import KINDS

LIMIT = 10
POOL = 40
PRESET_MAX = 3
CHECK = re.compile(r"분석|검토|비교|점검|대조|진단|문제점|확인해|살펴")
WORK = re.compile(CHECK.pattern + r"|요약|정리|평가해|계산|통계|추려|뽑아|개선|보완|초안|작성|써\s*줘|만들어|참고해|바탕으로|근거")
# 파일 이름을 고르는 데 도움이 안 되는 말 (하는 일·두루 쓰는 말)
VERB = re.compile(r"^(분석|검토|비교|점검|대조|진단|문제점|확인|살펴|요약|정리|평가|계산|추려|뽑아|개선|보완|작성|써|만들어|참고|바탕|근거|찾아|알려|보여|설명|추천|도와|부탁)"
                  r"((해|하|한|좀|부탁|줘|주|봐|본|으로).*)?$")   # '점검표'·'평가계획서' 는 이름 낱말이라 남김
GENERIC = {"쪽지", "공문", "화면", "문서", "파일", "이거", "그거", "이것", "그것", "전체", "모두", "오늘", "내일", "어제", "이번", "다음", "지난",
           "지금", "우리", "학교", "학생", "선생님", "올해", "작년", "내년", "부분", "방법", "어떻게", "무엇", "있는지", "학년", "학기", "학년도",
           "일정", "업무", "질문", "예시", "문장", "그리고", "대해", "대한", "기준", "위해", "좋은", "맞는지", "주세요", "줘"}
# 그 메뉴에서 '분석해 줘' 라고만 해도 자료가 정해져 있는 곳
MENU_WORDS = {"curriculum": KINDS["cur-plan"][0]}


def words_of(question):
    """질문 → 파일 이름과 견줄 낱말."""
    out = []
    for t in folderdoc.query_terms(question):
        t = re.sub(r"[?!.~\"'“”‘’]+", "", t)
        if t.endswith("평") and t + "가" in question:   # '수행평가' 의 '가' 를 조사로 떼어 낸 것
            t += "가"
        if len(t) < 2 or t in GENERIC or VERB.match(t) or re.fullmatch(r"(20\d\d)?(학년도|년도|년)?|\d+(학년|학기|반|월|일)?", t):
            continue
        out.append(t)
    return list(dict.fromkeys(out))


def _files(db, question, words, want, this_year, names, personal_ok):
    named = foldersearch.named_years(question, this_year)
    years = tuple(named) if len(named) > 1 else (want,) if newest.asks_year(question, this_year) else (want, want + 1)   # 해를 말하지 않았으면 미리 만든 내년 것도
    skip_old = want > this_year - foldersearch.OLD_AFTER   # '2024학년도' 처럼 그 해를 꼭 집어 말하면 오래된 문서도
    found = folderdoc.search(db, " ".join(words), limit=POOL, skip_old=skip_old, this_year=this_year, one_copy=True)
    found = [f for f in found if Path(f["path"]).suffix.lower() in ATTACH_KIND and not examlock.is_locked(db, f["path"])]
    rows = foldersearch._rows(db, [f["path"] for f in found])
    keys = [folderdoc.norm(w) for w in words]
    out = []
    for f in found:
        r = rows.get(f["path"])
        if not r:
            continue
        p = Path(f["path"])
        stem, parent = folderdoc.norm(p.stem), folderdoc.norm(str(p.parent))
        hits = [w for w, k in zip(words, keys) if k and k in stem]
        near = [w for w, k in zip(words, keys) if k and k in parent and w not in hits]
        year = newest.name_year(f["path"], foldersearch.file_year(f["path"], r["mtime"], r["body"], r["summary"])[0])
        why = []
        if hits:
            why.append("이름에 " + "·".join(f"'{w}'" for w in hits[:3] if not any(w != x and w in x for x in hits)))
        elif near:
            why.append(f"'{near[0]}' 폴더")
        elif f["score"] >= 0.5:
            why.append("내용이 비슷함")
        else:
            continue   # 낱말 조각만 스친 파일
        if year and year not in years:
            why.append(f"{year}학년도")
        personal = foldersearch.is_personal(f["path"], r["body"], names)
        if personal:
            why.append("학생 자료")
        score = 0.4 * f["score"] + 0.5 * len(hits) / len(words) + 0.1 * bool(near) + (0.15 if year in years else 0)
        out.append({"path": f["path"], "name": p.name, "dir": "" if str(p.parent) == "." else p.parent.as_posix(),
                    "mtime": r["mtime"], "year": year, "why": why, "score": round(score, 3), "hits": len(hits),
                    "personal": personal and not personal_ok, "now": year is None or year in years})
    out.sort(key=lambda x: (-x["score"], -(x["mtime"] or 0)))
    return newest.order(out, lambda x: x["path"], lambda x: x["year"], lambda x: x["mtime"],
                        keep_year=newest.asks_year(question, this_year), text=question)


def suggest(db, folder, question, menu="", this_year=None, names=(), make=False):
    """→ {"need": 물어볼지, "asks": 자료가 필요한 말인지, "files": [{path, name, dir, mtime, year, why[], preset, empty?}]}
    make=True: 문서를 만들 때(텔레그램 /문서). 자료가 늘 필요하고, 할 일에 '상담'이 들었어도 학생 자료는 미리 체크하지 않음."""
    question = question or ""
    asks = make or bool(WORK.search(question))
    none = {"need": False, "asks": asks, "files": []}
    if not folder:
        return none
    folderdoc.ensure_schema(db)
    if db.one("SELECT 1 FROM folder_files WHERE folder != ? LIMIT 1", (folderdoc.index_key(folder),)):
        return none   # 업무 폴더를 바꾼 뒤 아직 다시 읽지 않음
    this_year = this_year or folderdoc.school_year()
    want = foldersearch.target_year(question, this_year) or this_year
    personal_ok = not make and bool(foldersearch.PERSONAL_ASK.search(question))
    words = words_of(question)
    files = _files(db, question, words, want, this_year, names, personal_ok) if words else []
    if not any(f["hits"] for f in files) and menu in MENU_WORDS and CHECK.search(question):
        files = _files(db, question, list(MENU_WORDS[menu]), want, this_year, names, personal_ok)
    named = [f for f in files if f["hits"]]
    need = bool(named) and (asks or any(f["hits"] >= 2 for f in named))
    good, gone, checks = [], [], [newest.OPEN_CHECKS]
    for f in files[:LIMIT]:
        f["preset"] = False
        if newest.no_content(Path(folder) / f["path"], "", checks):
            f["empty"], f["why"] = True, ["내용이 이 PC 에 없음"]
        (gone if f.get("empty") else good).append(f)
    top, seen, n = max((f["score"] for f in good), default=0), set(), 0
    for f in good:
        fam = newest.family(f["path"]) or f["path"]
        f["preset"] = bool(need and n < PRESET_MAX and f["hits"] and not f["personal"] and f["score"] >= 0.85 * top
                           and fam not in seen and f["now"])
        if f["preset"]:
            seen.add(fam)
            n += 1
    if need and not n:   # 올해 것이 없으면 가장 가까운 것 하나
        first = next((f for f in good if f["hits"] and not f["personal"]), None)
        if first:
            first["preset"] = True
    keep = ("path", "name", "dir", "mtime", "year", "why", "preset", "empty")
    return {"need": need and bool(good), "asks": asks, "files": [{k: f[k] for k in keep if k in f} for f in good + gone]}
