"""AI 채팅창 '업무 폴더 참고'에서 파일 고르기 (0.6.176, 선생님 2026-12-07 업무 비서 기능 개선 요청).

- 학년도: 질문에 '작년'·'2025학년도'·'지난 자료도' 같은 말이 없으면 **올해 학년도 자료만**.
  파일의 학년도는 본문 학년도('2026학년도 …') > 본문 발행일('2026. 3. 2.') > 'NNNN학년도' 폴더 > 고친 날 순으로 정함.
- 학생 개인 자료(자기 평가서·상담·성적·명렬 등 이름·학번이 많은 파일)는 질문에 '학생·상담·학번…'이 없으면 뺌.
- 시수표·시간표·업무분장처럼 표로 된 명단은 줄을 고르지 않고 **표 전체**를 보내고, 과목·교사 낱말이 든 줄을 먼저 뽑아 줌.
  명단·담당 질문인데 올해 표가 없으면 '어떤 파일이 모자란지' 알려 줌.
- 파일마다 학년도(무엇으로 정했는지)·고른 까닭·일치한 부분을 화면에 보여 줌.
- 지금 화면·바로 앞 답에 있던 파일 목록을 같이 보내 '이 목록 기준이 뭐야?' 에 답할 수 있게.
- 답 끝 '참고:' 에 적은 파일만 화면에 추천(쓰지 않았으면 목록을 보이지 않음).
파일을 새로 열지 않고 색인(folder_files)에 읽어 둔 글만 씀. 학생 이름은 sidechat.ask 가 프롬프트 전체를 가림.
"""

import re
from collections import Counter
from itertools import zip_longest
from pathlib import Path

from . import ai, fileorg, folderdoc

HAKNYEON = re.compile(r"(20\d\d)\s*학년도")
BARE_YEAR = re.compile(r"(?<![\d.\-/])(20\d\d)(?!\s*[.\-/]\s*\d)(?!\s*년\s*\d)(?!\d)")
DATE = re.compile(r"(20\d\d)\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})")
HEAD_CHARS = 4000          # 학년도·개인 자료를 볼 때 읽는 본문 앞부분
TITLE_CHARS = 300          # 이 안에 '○○학년도' 가 있으면 제목으로 보고 그 해
SEARCH_POOL = 80           # 학년도·개인 자료를 거르기 전 후보 수
LISTED_MAX = 40            # 화면·앞 답 파일 목록 최대 개수
# 0.6.182 '오래된 문서' 기준 (업무 비서·추천·AI 요약이 참고 안 함). F1(12-08): 기준은 fileorg 한 곳
OLD_AFTER = fileorg.OLD_AFTER
OLD_DIR = fileorg.OLD_DIR
MIN_SCORE = 0.5            # 남은 파일 중 맨 위 점수의 절반은 넘어야 (sidechat.FOLDER_MIN 과 같음)
TABLE_NAME = re.compile(r"시수|시간표|담당\s*(교과|과목|교사|표)|교과\s*담당|업무\s*분장|교원\s*배정|교사\s*명단|교직원\s*명단|배정표")
PEOPLE_ASK = re.compile(r"명단|누구|누가|교사|선생님|담당|몇\s*명|시수|시간표")
PERSONAL_NAME = re.compile(r"자기\s*평가|상담|생활\s*기록|학생부|세특|세부\s*능력|행동\s*특성|성적|명렬|학생\s*명부|개인\s*정보|"
                           r"가정\s*환경|건강\s*(조사|기록)|학생\s*(정보|카드|명단)|출결")
PERSONAL_ASK = re.compile(r"학생|자기\s*평가|상담|학번|성적|세특|생활\s*기록|학생부|명렬|개인\s*자료|출결")
# '상담'이 들었어도 학생 정보가 아닌 문서: 학교 전체 계획·안내만 (12-24 3차 점검 B2). 결과 보고·기록·명단은 학생 이야기가 있을 수 있어 아님 (4차 점검 1)
COUNSEL_PLAN = re.compile(r"상담.*(계획|안내)")
COUNSEL_RECORD = re.compile(r"결과|보고|요약|정리|후기|기록|일지|명단|명부|대장|카드|신청|대상|내용|학생별|개인|사례|반별|현황|\d\s*번")
COUNSEL_FIELD = re.compile(r"상담\s*(학생|내용|기록)\s*[:：|\t\n]|학생\s*(성명|이름|명)|성\s*명|학번")   # 한 학생의 상담을 적은 글
ONE_STUDENT = re.compile(r"([가-힣]{2,4})\s?(?:학생|군|양|어머니|아버지|어머님|아버님)(?![가-힣]{2})")
HIDDEN_STUDENT = re.compile(r"[○◯〇●*]{1,3}\s?(?:학생|군|양)(?![가-힣]{2})")   # '김○○ 학생'
STORY = re.compile(r"호소|힘들|갈등|다툼|따돌림|교우|우울|불안|자해|자살|가정\s*(?:형편|불화|폭력)|이혼|친구\s*(?:문제|관계)|진로\s*고민|성적\s*고민|상담(?:함|했|하였|받)")
ALL_YEARS = re.compile(r"모든\s*(해|학년도)|전체\s*학년도|지난\s*(해|학년도)\s*(자료|것)?도|예전\s*(자료|것)|작년\s*(자료|것)?도|"
                       r"(해|학년도|연도)\s*(상관|관계)\s*없이")
COMPARE = re.compile(r"비교|대비|견주|달라졌|달라진|다른\s*점|차이|늘었|줄었|보다\s*(?:얼마|많|적|늘|줄)")
STUDENT_ID = re.compile(r"(?<!\d)[1-3]\d{4}(?!\d)")   # 학번 10101 ~ 31035 모양
SUBJECTS = {
    "과학": ("과학", "물리", "화학", "생명", "생물", "지구과학", "통합과학", "과학탐구"),
    "수학": ("수학", "미적분", "확률", "기하"),
    "국어": ("국어", "문학", "화법", "작문", "독서", "언어와"),
    "영어": ("영어",),
    "사회": ("사회", "역사", "한국사", "지리", "윤리", "정치", "경제", "통합사회"),
    "체육": ("체육", "스포츠"),
    "음악": ("음악",), "미술": ("미술",), "정보": ("정보",), "기술가정": ("기술", "가정"),
    "제2외국어": ("일본어", "중국어", "독일어", "프랑스어", "스페인어"),
}
PICK_STOP = {"교사", "명단", "선생님", "담당", "시수", "시간표", "전체", "알려", "과목", "교과", "목록", "누구", "올해", "정리"}
NAME_STOP = {"담임", "부장", "교사", "기간제", "시간강사", "강사", "합계", "소계", "과목", "담당", "교과", "비고", "학년",
             "교무", "연구", "학생", "시수", "주당", "학기", "선택", "공통", "일반", "진로", "교감", "교장", "행정", "부담임"}


# ---------------- 학년도 ----------------
def named_years(question, this_year):
    """질문에 나온 학년도 모두 ('작년이랑 올해 비교' → [2026, 2025], 새것부터). '작년 대비' 처럼 견주는 말이면 올해도."""
    q = question or ""
    years = {int(m.group(1)) for m in HAKNYEON.finditer(q)}
    years |= {int(m.group(1)) for m in BARE_YEAR.finditer(q) if abs(int(m.group(1)) - this_year) <= 5}
    if "재작년" in q:
        years.add(this_year - 2)
    if re.search(r"(?<!재)작년|지난해", q):
        years.add(this_year - 1)
    if "내년" in q or re.search(r"다음\s*학년도", q):
        years.add(this_year + 1)
    if re.search(r"올해|금년|이번\s*(?:학년도|해)", q) or (len(years) == 1 and COMPARE.search(q)):
        years.add(this_year)
    return sorted(years, reverse=True)


def target_year(question, this_year):
    """질문 → 찾을 학년도 (None 이면 모든 해)."""
    q = question or ""
    m = HAKNYEON.search(q)
    if m:
        return int(m.group(1))
    if ALL_YEARS.search(q):
        return None
    if "내년" in q or re.search(r"다음\s*학년도", q):
        return this_year + 1
    if "재작년" in q:
        return this_year - 2
    if "작년" in q or "지난해" in q:
        return this_year - 1
    # 2026-12-09 점검: '2027 편성안'·'내년 계획' 처럼 학년도 말 없이 해만 말해도 그 해, 단 '작년'·'내년' 같은 말이 있으면 그 말이 먼저 (날짜 '2026-11-17'·'2026. 3.'·'2026년 3월' 은 아님)
    m = BARE_YEAR.search(q)
    if m and abs(int(m.group(1)) - this_year) <= 5:
        return int(m.group(1))
    return this_year


def text_year(text, summary=""):
    """본문 학년도·발행일 → (학년도, '본문 학년도'|'발행일') 또는 (None, '')."""
    head = ((summary or "") + "\n" + (text or "")[:HEAD_CHARS]).strip()
    if not head:
        return None, ""
    title = (summary or "")[:TITLE_CHARS] + "\n" + (text or "")[:TITLE_CHARS]
    m = HAKNYEON.search(title)
    if m:
        return int(m.group(1)), "본문 학년도"
    years = Counter(int(y) for y in HAKNYEON.findall(head))
    if years:
        return max(years.items(), key=lambda kv: (kv[1], kv[0]))[0], "본문 학년도"
    dates = Counter()
    for y, mo, _d in DATE.findall(head):
        y, mo = int(y), int(mo)
        if 1 <= mo <= 12:
            dates[y if mo >= 3 else y - 1] += 1
    if dates:
        return max(dates.items(), key=lambda kv: (kv[1], kv[0]))[0], "발행일"
    return None, ""


def file_year(path, mtime, text="", summary=""):
    """(학년도, 무엇으로 정했는지). 본문 학년도 > 발행일 > 'NNNN학년도' 폴더 > 고친 날."""
    y, how = text_year(text, summary)
    if y:
        return y, how
    for x in Path(path).parts[:-1]:
        y = fileorg.folder_year(x)   # F1: '2026학년도' 뿐 아니라 '2026 수행평가' 도 (폴더 나무와 같은 읽기)
        if y:
            return y, "폴더"
    if mtime:
        return folderdoc.school_year(mtime), "고친 날"
    return None, ""


# ---------------- 오래된 문서 (0.6.182, 선생님 2026-12-07 "2년 이상 된 문서는 오래된 문서로 분류하고 따로 참고 안하도록") ----------------
def is_old(path, year, this_year=None):
    """학년도가 올해보다 OLD_AFTER 이상 앞이거나 '오래된 문서' 폴더 안이면 오래된 문서."""
    if any(OLD_DIR.match(x) for x in Path(path).parts[:-1]):
        return True
    this_year = this_year or folderdoc.school_year()
    return bool(year) and year <= this_year - OLD_AFTER


def is_old_file(path, mtime, text="", summary="", this_year=None):
    y, _ = file_year(path, mtime, text, summary)
    return is_old(path, y, this_year)


def years_of(db, paths):
    """색인에 읽어 둔 글로 {경로: (학년도, 무엇으로 정했는지)} (파일을 새로 열지 않음)."""
    rows = _rows(db, list(dict.fromkeys(paths)))
    return {p: file_year(p, r["mtime"], r["body"], r["summary"]) for p, r in rows.items()}


def old_set(db, paths, this_year=None, years=None):
    """오래된 문서 경로만 골라 냄."""
    this_year = this_year or folderdoc.school_year()
    years = years if years is not None else years_of(db, paths)
    return {p for p, (y, _) in years.items() if is_old(p, y, this_year)}


# ---------------- 학생 개인 자료 ----------------
def counsel_plan(path, text, names):
    """'학부모 상담 주간 운영 계획' 처럼 이름의 '상담'만 걸리고 글에 학생이 없는 문서인지. 헷갈리면(못 읽은 글·학생으로 보이는 이름이나 학번이 하나라도) 아님."""
    p, text = Path(path), text or ""
    return bool(COUNSEL_PLAN.search(p.stem) and not COUNSEL_RECORD.search(str(p)) and not PERSONAL_NAME.search(str(p).replace("상담", ""))
                and text.strip() and names and not any(n and len(n) >= 2 and n in text for n in names)
                and not STUDENT_ID.search(text) and not COUNSEL_FIELD.search(text)
                and not _one_student(text))


def _one_student(text):
    """이 PC 가 모르는 학생이라도 '○○○ 학생'이 한 번이라도 있거나, 이름 같은 말과 상담 이야기가 한 줄에 있는지."""
    from . import privacynames
    if HIDDEN_STUDENT.search(text) or any(privacynames._looks_name(m.group(1), True) for m in ONE_STUDENT.finditer(text)):
        return True
    return any(STORY.search(line) and any(privacynames._split(w, False) for w in re.findall(r"[가-힣]{3,}", line)) for line in text.split("\n"))


def is_personal(path, text, names=()):
    """학생 자기 평가서·상담·성적처럼 학생 개인 자료인지 (이름·학번이 많거나 파일 이름이 그런 것)."""
    head = (text or "")[:HEAD_CHARS]
    if not counsel_plan(path, text, names) and (PERSONAL_NAME.search(Path(path).stem) or PERSONAL_NAME.search(str(Path(path).parent))):
        return True
    if names and sum(1 for n in names if n and len(n) >= 2 and n in head) >= 3:
        return True
    return len(STUDENT_ID.findall(head)) >= 8 and bool(re.search(r"학번|번호|성명|이름", head))


# ---------------- 표 (시수표·시간표) ----------------
def is_table_file(path):
    return bool(TABLE_NAME.search(Path(path).stem))


def subject_words(question):
    q = question or ""
    out = []
    for key, fam in SUBJECTS.items():
        if key in q or any(w in q for w in fam):
            out += [key, *fam]
    return list(dict.fromkeys(out))


def pick_words(question):
    """표에서 줄을 뽑을 낱말: 과목 낱말 + 질문의 다른 낱말(교사 이름 등), 너무 흔한 말은 뺌."""
    words = subject_words(question)
    for t in folderdoc.query_terms(question):
        t = re.sub(r"(과|부)$", "", t) if t.endswith(("과", "부")) and len(t) >= 3 else t
        if len(t) >= 2 and t not in PICK_STOP and not any(t in s for s in PICK_STOP):
            words.append(t)
    return list(dict.fromkeys(words))


def table_pick(text, words, limit=1500):
    """표 글에서 낱말이 든 줄(칸으로 나뉜 표면 그 줄, 한 칸씩 줄인 한글 표면 앞뒤 두 칸까지) → (뽑은 글, 이름처럼 보이는 칸)."""
    if not text or not words:
        return "", []
    lines = [ln.strip() for ln in text.splitlines()]
    lines = [ln for ln in lines if ln]
    tabbed = sum("\t" in ln for ln in lines) >= max(2, len(lines) // 3)
    out, seen, used = [], set(), 0
    for i, ln in enumerate(lines):
        if not any(w in ln for w in words):
            continue
        row = re.sub(r"\t+", " | ", ln) if tabbed else " | ".join(lines[max(0, i - 2):i + 3])
        if row in seen:
            continue
        if used + len(row) > limit:
            break
        seen.add(row)
        out.append(row)
        used += len(row) + 1
    names = []
    for row in out:
        for tok in re.findall(r"(?<![가-힣])([가-힣]{3})(?:\s*(?:교사|선생님|T))?(?![가-힣])", row):
            if tok in NAME_STOP or tok.endswith(("과", "부", "실", "반", "표", "실험")) or any(tok in fam for fam in SUBJECTS.values()):
                continue
            if any(tok.startswith(w) or w.startswith(tok) for w in words):
                continue
            names.append(tok)
    return "\n".join(out), list(dict.fromkeys(names))


# ---------------- 고른 까닭·일치 부분 ----------------
def why_of(path, head, summary, terms, table=False, extra=False):
    stem = folderdoc.norm(Path(path).stem)
    body = folderdoc.norm(head)
    sm = folderdoc.norm(summary)
    in_name = [t for t in terms if folderdoc.norm(t) and folderdoc.norm(t) in stem]
    in_body = [t for t in terms if t not in in_name and folderdoc.norm(t) and folderdoc.norm(t) in body]
    in_sum = [t for t in terms if t not in in_name and t not in in_body and folderdoc.norm(t) and folderdoc.norm(t) in sm]
    out = []
    if in_name:
        out.append("이름에 " + "·".join(f"'{t}'" for t in in_name[:3]))
    if in_body:
        out.append("본문에 " + "·".join(f"'{t}'" for t in in_body[:3]))
    if in_sum:
        out.append("요약에 " + "·".join(f"'{t}'" for t in in_sum[:3]))
    if extra:
        out.append("명단·담당 질문이라 시수표·시간표를 함께")
    if table:
        out.append("표 전체를 보냄")
    return " · ".join(out) or "낱말 조각이 비슷함"


def match_of(text, words, size=90):
    flat = re.sub(r"\s+", " ", text or "")
    for w in words:
        i = flat.find(w)
        if i >= 0:
            a = max(0, i - 25)
            return ("…" if a else "") + flat[a:a + size] + ("…" if a + size < len(flat) else "")
    return ""


# ---------------- 고르기 ----------------
def _rows(db, paths, full=False):
    if not paths:
        return {}
    body = "text" if full else f"substr(text, 1, {HEAD_CHARS})"
    out = {}
    for i in range(0, len(paths), 200):
        part = paths[i:i + 200]
        for r in db.query(f"SELECT path, mtime, summary, error, {body} AS body FROM folder_files WHERE path IN ({','.join('?' * len(part))})",
                          part):
            out[r["path"]] = r
    return out


WRITE_ASK = re.compile(r"참고|본떠|바탕|써\s*줘|만들어|작성|초안|기안|계획서|계획안")


def also_year(question, year, this_year):
    """찾는 학년도와 같이 볼 올해 (12-10 점검 부장 어-2·정할 것 나, 담임 어-26):
    내년 문서는 늘 올해 것을 고쳐 쓰므로 올해도, '작년 것 참고해서 써 줘' 는 올해 양식·자료도. 그냥 묻는 '2025학년도 명단' 은 그 해만."""
    named = named_years(question, this_year)
    if year and len(named) > 1:   # 12-28 '작년이랑 올해 예산 비교': 말한 두 해를 모두
        return next((y for y in named if y != year), None)
    if not year or year == this_year:
        return None
    if year == this_year + 1 or (year < this_year and WRITE_ASK.search(question or "")):
        return this_year
    return None


def gather(db, question, folder, files=5, budget=2400, table_budget=4000, this_year=None, all_years=False,
           personal=False, names=()):
    """질문 → {'text', 'paths', 'files': [화면용], 'year', 'excluded': {'old','personal'}, 'notes': [...], 'missing'}.
    색인이 없거나 폴더가 다르면 빈 결과."""
    empty = {"text": "", "paths": [], "files": [], "year": None, "excluded": {"old": 0, "personal": 0}, "notes": [], "missing": ""}
    if not folder:
        return empty
    folderdoc.ensure_schema(db)
    if db.one("SELECT 1 FROM folder_files WHERE folder != ? LIMIT 1", (folderdoc.index_key(folder),)):
        return empty
    this_year = this_year or folderdoc.school_year()
    year = None if all_years else target_year(question, this_year)
    also = also_year(question, year, this_year)
    skip_old = not (year and year <= this_year - OLD_AFTER)   # 질문에 그 학년도를 꼭 집어 말했을 때만 오래된 문서도
    personal = personal or bool(PERSONAL_ASK.search(question or ""))
    terms = folderdoc.query_terms(question)
    try:
        stats = {}
        found = folderdoc.search(db, question, limit=SEARCH_POOL, skip_old=skip_old, this_year=this_year, stats=stats, one_copy=True)
    except Exception:   # 색인이 아직 없어도 채팅은 그대로
        found, stats = [], {}
    score = {f["path"]: f["score"] for f in found}
    subj = subject_words(question)
    people = bool(PEOPLE_ASK.search(question or ""))
    extra = set()
    if people:   # 명단·담당 질문: 이름이 시수표·시간표인 파일도 후보로 (낱말이 안 겹쳐도)
        for r in db.query("SELECT path FROM folder_files WHERE error IS NULL"):
            if is_table_file(r["path"]) and r["path"] not in score:
                score[r["path"]] = 0.0
                extra.add(r["path"])
    rows = _rows(db, list(score))
    kept, excluded = [], {"old": 0, "personal": 0, "old_names": [], "ancient": stats.get("old", 0)}
    for p, s in score.items():
        r = rows.get(p)
        if not r:
            continue
        y, how = file_year(p, r["mtime"], r["body"], r["summary"])
        if skip_old and is_old(p, y, this_year):
            if p in extra:
                excluded["ancient"] += 1
            continue
        if year and y != year and not (also and y == also):
            if s >= 0.3 or (people and is_table_file(p)):
                excluded["old"] += 1
                excluded["old_names"].append(f"{Path(p).name}({y}학년도)" if y else Path(p).name)
            continue
        if not personal and is_personal(p, r["body"], names):
            if s >= 0.3:
                excluded["personal"] += 1
            continue
        table = is_table_file(p)
        raw = s
        if p in extra:
            if subj and not any(w in (r["body"] or "") for w in subj):
                continue   # 그 과목이 없는 표
            s = 0.6
        elif table and people:
            s = max(s, 0.6)
        kept.append({"path": p, "score": s, "raw": raw, "year": y, "how": how, "table": table, "extra": p in extra, "row": r})
    pinned = lambda k: k["table"] and people   # noqa: E731  명단 질문의 시수표·시간표는 점수와 상관없이
    top = max((k["raw"] for k in kept if not pinned(k)), default=0)
    kept = [k for k in kept if pinned(k) or (top and k["raw"] >= MIN_SCORE * top)]
    kept.sort(key=lambda k: (-pinned(k), -k["score"], -(k["row"]["mtime"] or 0)))
    if also and len(named_years(question, this_year)) > 1:   # 견주는 두 해가 고르게 들게 번갈아
        first, rest = [k for k in kept if k["year"] == year], [k for k in kept if k["year"] != year]
        kept = [k for pair in zip_longest(first, rest) for k in pair if k]
    kept = kept[:files]
    out = dict(empty, year=year, also=also, both=bool(also and len(named_years(question, this_year)) > 1), excluded={"old": excluded["old"], "personal": excluded["personal"], "ancient": excluded["ancient"]})
    missing = ""
    if people and subj and not any(k["table"] for k in kept):
        missing = f"{year or this_year}학년도 시수표·시간표(교과 담당표)"
    if not kept:
        out["missing"] = missing
        out["notes"] = _notes(year, excluded, missing, 0, also)
        return out
    words = pick_words(question)
    full = _rows(db, [k["path"] for k in kept if k["table"]], full=True)
    tables = [k for k in kept if k["table"]]
    others = [k for k in kept if not k["table"]]
    t_each = table_budget // len(tables) if tables else 0
    o_each = budget // len(others) if others else 0
    blocks, view = [], []
    for i, k in enumerate(tables + others, 1):
        p, r = k["path"], k["row"]
        label = f"[자료 {i}] {Path(p).stem[:40]} ({k['year']}학년도, {k['how']}로 판단)" if k["year"] else f"[자료 {i}] {Path(p).stem[:40]}"
        if k["table"]:
            body = (full.get(p) or r)["body"] or ""
            picked, nm = table_pick(body, words, limit=max(600, t_each // 3))
            whole = body if len(body) <= t_each else body[:t_each] + f"\n…(표가 길어 {len(body):,}자 중 앞 {t_each:,}자만)"
            parts = [label + " — 표 전체"]
            if picked:
                parts.append(f"(질문 낱말 {', '.join(words[:6])} 이 든 줄을 먼저 뽑음)\n{picked}")
                if nm:
                    parts.append("이름처럼 보이는 칸(확인해서 쓸 것): " + ", ".join(nm[:40]))
            parts.append("[표 전체]\n" + whole)
            blocks.append("\n".join(parts))
            match = (picked.splitlines()[0][:120] if picked else match_of(body, words or terms))
        else:
            lines = folderdoc.compact_materials(db, [p], question, budget=o_each, cap=o_each, cells=True)
            lines = lines.split("\n", 1)[1] if "\n" in lines else ""
            blocks.append(label + "\n" + lines)
            match = match_of(r["body"], words or terms) or match_of(r["summary"], words or terms)
        view.append({"path": p, "year": k["year"], "year_from": k["how"], "table": k["table"],
                     "why": why_of(p, r["body"], r["summary"], terms, k["table"], k["extra"]), "match": match})
    out.update(text="\n\n".join(blocks), paths=[v["path"] for v in view], files=view, missing=missing,
               notes=_notes(year, excluded, missing, len(view), also))
    return out


def _years(year, also):
    return f"{year}·{also}학년도" if also else f"{year}학년도"


def _notes(year, excluded, missing, n, also=None):
    notes = []
    if year and excluded["old"]:
        notes.append(f"{_years(year, also)} 자료만 찾았어요 · 다른 학년도 {excluded['old']}개는 뺐어요")
    if excluded.get("ancient"):
        notes.append(f"2년 넘은 오래된 문서 {excluded['ancient']}개는 참고하지 않았어요")
    if excluded["personal"]:
        notes.append(f"학생 개인 자료 {excluded['personal']}개는 뺐어요")
    if year and not n:
        notes.insert(0, f"{_years(year, also)} 업무 폴더 자료에서 맞는 파일을 찾지 못했어요")
    if missing:
        notes.append(f"모자란 파일: {missing} — 업무 폴더에 넣고 색인하면 전체 명단을 뽑을 수 있어요")
    return notes


def prompt_block(found):
    """AI 에게 줄 '찾기 결과' 머리 (학년도·뺀 것·모자란 파일)."""
    lines = []
    if found.get("both"):
        lines.append(f"- {found['year']}학년도와 {found['also']}학년도 자료를 함께 골랐다. 두 해를 견줘 답하고, 한쪽 해의 자료가 없으면 어느 해가 없는지 말할 것.")
    elif found.get("year") and found.get("also"):
        lines.append(f"- {found['year']}학년도 문서를 쓰려고 {found['also']}학년도(올해) 자료도 같이 골랐다. 올해 양식·내용을 바탕으로 "
                     f"{found['year']}학년도에 맞게 쓰고, 날짜·학년도 숫자는 그대로 옮기지 말 것.")
    elif found.get("year"):
        lines.append(f"- {found['year']}학년도 자료만 골랐다. 다른 학년도 자료는 쓰지 말 것.")
    ex = found.get("excluded") or {}
    if ex.get("old"):
        lines.append(f"- 다른 학년도 파일 {ex['old']}개는 뺐다.")
    if ex.get("ancient"):
        lines.append(f"- 2년 넘은 오래된 문서 {ex['ancient']}개는 참고하지 않았다(선생님 결정).")
    if ex.get("personal"):
        lines.append(f"- 학생 개인 자료 {ex['personal']}개는 뺐다(선생님이 요청할 때만 찾음).")
    if found.get("missing"):
        lines.append(f"- 모자란 자료: {found['missing']}. 자료로 다 답할 수 없으면 지어내지 말고 이 파일이 더 필요하다고 말할 것.")
    if any(f.get("table") for f in found.get("files") or []):
        lines.append("- 표 전체를 준 자료는 줄을 빠짐없이 훑어 교사·과목별로 모두 뽑을 것(일부만 쓰지 말 것).")
    return "\n".join(lines)


# ---------------- 화면·앞 답의 파일 목록 ----------------
def listed_context(db, listed, names=(), this_year=None, limit=LISTED_MAX):
    """[{'path','why'?} 또는 경로] → AI 에게 줄 목록 글 (학년도·무엇으로 정했는지·개인 자료 여부·고른 까닭)."""
    items = []
    for x in listed or []:
        if isinstance(x, str):
            items.append({"path": x, "why": ""})
        elif isinstance(x, dict) and isinstance(x.get("path"), str):
            items.append({"path": x["path"], "why": x.get("why") if isinstance(x.get("why"), str) else ""})
    seen, uniq = set(), []
    for it in items:
        p = it["path"].strip()[:400]
        if p and p not in seen:
            seen.add(p)
            uniq.append(dict(it, path=p))
    uniq = uniq[:limit]
    if not uniq:
        return ""
    rows = _rows(db, [u["path"] for u in uniq]) if _has_index(db) else {}
    lines = []
    for i, u in enumerate(uniq, 1):
        r = rows.get(u["path"])
        bits = []
        if r:
            y, how = file_year(u["path"], r["mtime"], r["body"], r["summary"])
            if y:
                bits.append(f"{y}학년도({how})")
            if is_personal(u["path"], r["body"], names):
                bits.append("학생 개인 자료")
            sm = ai.summary_line(r["summary"]) if r["summary"] else ""
            if sm:
                bits.append(f"요약: {sm[:80]}")
        if u["why"]:
            bits.append(f"고른 까닭: {u['why'][:120]}")
        lines.append(f"{i}. {Path(u['path']).name}" + (f" — {' · '.join(bits)}" if bits else ""))
    return "\n".join(lines)


def _has_index(db):
    try:
        folderdoc.ensure_schema(db)
        return True
    except Exception:
        return False


# ---------------- 답에 쓴 파일만 ----------------
def cited(answer, paths):
    """답 끝 '참고:' 줄(없으면 답 전체)에 이름이 나온 파일만 (순서 유지)."""
    if not answer or not paths:
        return []
    m = list(re.finditer(r"참고\s*[:：]", answer))
    # 12-10 점검 부장 고-11: 끝에 '참고:' 줄이 둘(파일·받은 자료)이면 마지막 줄만 봐서 파일 칸이 안 나왔음 → 끝에 붙은 참고 줄 모두
    k = len(m) - 1
    while k > 0 and m[k].start() - m[k - 1].start() < 400:
        k -= 1
    tail = folderdoc.norm(answer[m[k].start():] if m else answer)
    out = []
    for p in paths:
        stem = folderdoc.norm(Path(p).stem)
        if len(stem) >= 2 and stem in tail:
            out.append(p)
        elif m and len(stem) >= 6 and stem[:6] in tail:   # AI 가 이름 뒤를 줄여 적은 경우
            out.append(p)
    return out
