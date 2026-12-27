"""학생 정보가 든 파일 알아보기 — AI 로 쓰는 문서에 학생 이름·상담 글이 모르는 사이 섞이지 않게 (2026-12-24 학교 PC 점검).

foldersearch.is_personal 은 파일 이름('상담'·'성적'·'명렬' …)과 다섯 자리 학번만 봐서, 번호가 '1'·'1.0' 인 명단
(수행평가·이동수업·반편성)과 이름이 평범한 상담 기록을 놓쳤음. 여기서 더 보는 것:
① 파일·폴더 이름의 '명단'·'반편성 결과'·'결시자' … (교사·위원·물품 명단은 아님)
② 글 모양: 번호·학번·'3반' 옆에 이름이 줄줄이 나오는 명단, '○○○ 학생' 이 여럿인 글, 상담 기록 칸 이름
③ 이 PC 가 아는 학생 이름이 셋 넘게 나옴
색인에 읽어 둔 글만 봄. 저절로 고를 때만 빼고, 선생님이 직접 고른 파일은 씀. 헷갈리면 빼는 쪽(화면에서 다시 고를 수 있음).
④ 한 학생이 채워 넣은 조사지('학번 10315 … 이름 김가온') ⑤ 괄호 안 '3-6 김가온' 이 여럿(청소 구역)
못 잡는 것: 이름이 한두 번만 나오는 평범한 글, 그림으로만 된 문서. 완벽하지 않으므로 화면이 읽을 파일을 늘 보여 줌.
"""

import re
from pathlib import PurePosixPath

from . import foldersearch, privacynames

TEXT_MAX = 60_000         # 한 파일에서 보는 글자 수
ROWS = 5                  # 명단으로 볼 '번호 + 이름' 줄 수
ROWS_NAMED = 3            # 파일 이름도 명단 같으면 이만큼만
NAMELY = 0.4              # 가릴 명단으로 볼 '이름다운 이름' 비율(진짜 명단은 거의 1, 교과 낱말 목록은 0~0.2)
GRID = 15                 # 번호 없이 이름만 늘어놓은 표
NAME_STRONG = re.compile(
    r"명단|명부|출석부|좌석표|자리\s*배치|자기\s*소개서|(?:반|학급)\s*편성\s*(?:결과|자료|안|표|명)|분반\s*(?:결과|자료|표|명)|"
    r"결시|미응시|응시자|징계|학생\s*선도|특수\s*교육\s*대상|위기\s*학생|상벌점|채점\s*(?:결과|표)|개인별|점수\s*(?:표|일람)")
NAME_WEAK = re.compile(r"편성|분반|이동\s*수업|수행\s*평가|수강|신청|학생|동아리|장학|방과\s*후|기초\s*학력|봉사|참가|대상자")
NOT_STUDENT = re.compile(r"교사|교원|교직원|선생님|위원|강사|보직|부장|물품|비품|교구|도서|업체|학교\s*명단|업무\s*분장")
TEACHER_HEAD = re.compile(r"직위|직급|시수|교원|교직원|강사|위원|발령|담당\s*(?:업무|과목|교과)|업무\s*분장")
STUDENT_HEAD = re.compile(r"학번|학생\s*(?:성명|이름|명)|학적")
PERSON_HEAD = re.compile(r"성\s*명|이\s*름|학번|학생")
THING_HEAD = re.compile(r"품\s*명|수량|규격|단가|물품|비품|교구")
COUNSEL = re.compile(r"상담\s*(일시|일자|날짜|내용|기록|학생|대상|결과|교사)")
NUM = re.compile(r"\d{1,2}(?:\.0)?[.)번]?")
ID = re.compile(r"[1-3]\d{4}(?:\.0)?|[1-3]-\d{1,2}-\d{1,2}|20[12]\d{7}(?:\.0)?")   # 끝은 나이스 열 자리 번호(수행평가 일람표)
CLASS = re.compile(r"\d{1,2}반|[1-3]-\d{1,2}")
JOINED = re.compile(r"(\d{1,2}(?:\.0)?[.)번]?|[1-3]\d{4}|\d{1,2}반)([가-힣]{2,4})")   # '10315김가온'
DUTY = re.compile(r"\(\s*[1-3]-\d{1,2}[\s,:]*([가-힣]{2,4})(?![가-힣])")   # 청소 구역 '(3-6 김가온, 이하늘)'
DUTY_MIN = 5
FILLED = re.compile(r"학번[\s|:]*[1-3](?:0[1-9]|1\d)(?:[0-3]\d)(?:\.0)?(?!\d)(?:[^가-힣]|(?!이\s*름|성\s*명)[가-힣]){0,40}(?:이\s*름|성\s*명)[\s|:]*([가-힣]{2,4})(?![가-힣])")
SKIP = {"남", "여", "남자", "여자", "남학생", "여학생"}
TITLED = re.compile(r"(?<![가-힣])([가-힣]{3})[ \t]?(?:학생|군)(?=[은는이가을를의도와과에,.·)\s]|$)")
SPACED = re.compile(r"(?<![가-힣])([가-힣])[ \t]([가-힣])[ \t]([가-힣])(?![가-힣]|[ \t][가-힣](?![가-힣]))")
VERB_END = "한진인운린난"   # '이수한 학생'·'주어진 학생'


def _tokens(text):
    text = SPACED.sub(r"\1\2\3", text[:TEXT_MAX])
    out = []
    for t in re.split(r"[\s|,:·()\[\]]+", text):
        m = JOINED.fullmatch(t)
        out += [m.group(1), m.group(2)] if m else [t] if t else []
    return out


def rows(text):
    """번호·학번·반 표시 바로 뒤의 이름 → {'num': 이름들, 'id': …, 'class': …, 'words': 이름이 아닌 낱말 수, 'grid': 낱말 가운데 이름 비율}."""
    toks = _tokens(text or "")
    got = {"num": set(), "id": set(), "class": set()}
    words = 0
    for i, t in enumerate(toks):
        kind = "id" if ID.fullmatch(t) else "num" if NUM.fullmatch(t) else "class" if CLASS.fullmatch(t) else ""
        if not kind:
            continue
        nxt = next((x for x in toks[i + 1:i + 3] if x not in SKIP), "")
        if not re.match(r"[가-힣]", nxt):
            continue
        if re.fullmatch(r"[가-힣]{2,4}", nxt) and (privacynames._looks_name(nxt, True) or privacynames._rare_name(nxt)):
            got[kind].add(nxt)
        else:
            words += 1
    hangul = [t for t in toks if re.fullmatch(r"[가-힣]{2,}", t)]
    three = {t for t in hangul if len(t) == 3 and (privacynames._looks_name(t, False) or privacynames._rare_name(t))}
    got.update(words=words, names=three, grid=sum(t in three for t in hangul) / len(hangul) if hangul else 0)
    return got


def roster(text, named=False):
    """글 모양이 학생 명단이면 그 이름들, 아니면 빈 집합. named: 파일 이름도 명단 같음(조금만 보여도)."""
    r = rows(text)
    need = ROWS_NAMED if named else ROWS
    if len(r["id"]) >= 3:
        return r["id"] | r["num"] | r["class"]
    head = (text or "")[:TEXT_MAX]
    if (TEACHER_HEAD.search(head) or THING_HEAD.search(head)) and not STUDENT_HEAD.search(head):   # 교사·위원 명단, 물품 목록('안전모'가 이름 모양)
        return set()
    found = r["num"] | r["id"]
    if "담임" not in head:   # '3반 ○○○' 은 담임 표일 수도 있음
        found |= r["class"]
    share = len(found) / (len(found) + r["words"]) if found else 0
    if len(found) >= need and (share >= 0.6 or (share >= 0.3 and (named or PERSON_HEAD.search(head)))):
        return found
    if len(r["names"]) >= GRID and r["grid"] >= 0.5:
        return r["names"]
    return set()


def roster_names(text):
    """AI 로 보내는 글에서 명단 모양인 덩어리(빈 줄로 나뉜)의 이름 — 번호가 '1.0' 인 엑셀 명단도 가리게 (privacynames.mask).
    '1. 전류 2. 전압 …' 같은 교과 낱말 목록도 같은 모양이라, 이름다운 글자로 된 것이 적으면(NAMELY 미만) 그것만 돌려줌."""
    out = set()
    for block in re.split(r"\n\s*\n", text or ""):
        found = roster(block)
        real = {n for n in found if privacynames.looks_given(n)}
        out |= found if len(real) >= NAMELY * len(found) else real - privacynames.SUBJECT
    return out


def known_names(db, config=None):
    """이 PC 가 아는 학생 이름 (우리 반 + 수행평가 자리표·채점·교육과정 명렬)."""
    return {s["name"] for s in db.students()} | set(privacynames.known(db, config).names)


def staff_names(db, config=None):
    """선생님들 이름(메신저 조직도·시간표·설정) — 학생과 이름이 같을 때 선생님 이야기로 볼 것."""
    names = {str((config or {}).get("teacher_name") or "").strip()}
    try:
        names |= {r["name"] for r in db.query("SELECT DISTINCT name FROM cool_people")}
        names |= {str(t.get("name") or "").strip() for t in (db.get_meta("timetable") or {}).get("teachers") or []}
    except Exception:   # noqa: BLE001  못 읽으면 학생으로 봄(체크만 꺼짐)
        pass
    return names - {""}


_BEFORE = re.compile(r"(?:학번|학생|\d\s*번|\d\s*반|[1-3]-\d{1,2}|[1-3]\d{4})[\s|:·,)]{0,3}$")
_AFTER = r"(?:이|가|은|는|이는|이가|을|를|의|도|와|과|랑|이랑|에게|한테|께|만)?(?![가-힣])"
_PUPIL = re.compile(r"\s?(?:학생|군(?![가-힣]{2})|양(?![가-힣]{2}))")
_TITLE = re.compile(r"\s*(?:\(?\s*)?(?:선생|교사|부장|교감|교장|쌤|샘|담임|강사|위원)")


def mentions_student(path, text, names=(), staff=()):
    """학생이 한 명이라도 나오면 (그 이름, 확실한지), 아니면 None — 뺄 만큼은 아니어도 미리 체크하지는 않을 파일.
    선생님과 이름이 같거나 낱말이기도 한 이름은 바로 옆에 '학생'·번호·반이 있을 때만 학생으로 봄."""
    text = f"{PurePosixPath(str(path).replace(chr(92), '/')).stem}\n{(text or '')[:TEXT_MAX]}"
    here = [n for n in names if n and len(n) >= 2 and n in text]
    if here:
        for m in re.finditer(rf"(?<![가-힣])({'|'.join(sorted(map(re.escape, here), key=len, reverse=True))})(?:{_AFTER}|(?=학생|군|양))", text):
            n = m.group(1)
            if _TITLE.match(text, m.end()):
                continue
            unsure = n in staff or len(n) == 2 or n in privacynames.NOT_NAMES or n in privacynames.SUBJECT or n in privacynames.COMMON
            if not unsure or _PUPIL.match(text, m.end()) or _BEFORE.search(text, max(0, m.start() - 12), m.start()):
                return n, True
    called = privacynames.called_by_given(text, names)   # '가온이는'·'가온 결석'
    if called:
        return called
    short = privacynames.find_given(text, [n for n in here if len(n) == 2 and n not in staff], wordy=True)   # 두 글자 이름: '한별 결석'
    if short:
        return short[0][2], short[0][3] == 2
    care = privacynames.near_care(text, {g for n in names if n not in staff for g in (privacynames._given(n), n if len(n) == 2 else "")})
    if care:   # '바다 … 천식'
        return care, False
    return next(((m.group(1), True) for m in TITLED.finditer(text) if m.group(1) != "홍길동" and m.group(1) not in staff
                 and m.group(1)[-1] not in VERB_END and privacynames._looks_name(m.group(1), False) and privacynames.looks_given(m.group(1))), None)


def has_students(path, text, names=()):
    """학생 정보가 든 파일로 보이는지 (저절로 고를 때 뺄 것)."""
    text = (text or "")[:TEXT_MAX]
    if foldersearch.is_personal(path, text, names):
        return True
    p = PurePosixPath(str(path).replace("\\", "/"))
    if NAME_STRONG.search(p.stem) and not NOT_STUDENT.search(p.stem):
        return True
    if names and sum(1 for n in names if n and len(n) >= 3 and n in text) >= 3:
        return True
    if len({m.group(1) for m in COUNSEL.finditer(text)}) >= 2 and not foldersearch.counsel_plan(path, text, names):
        return True
    if any(m.group(1) != "홍길동" and privacynames._looks_name(m.group(1), True) for m in FILLED.finditer(text)):
        return True
    if len({m.group(1) for m in DUTY.finditer(text) if privacynames._looks_name(m.group(1), True)}) >= DUTY_MIN:
        return True
    titled = {m.group(1) for m in TITLED.finditer(text)}
    if sum(1 for n in titled if n[-1] not in VERB_END and privacynames._looks_name(n, False)) >= 3:
        return True
    return bool(roster(f"{p.stem}\n{text}", named=bool(NAME_WEAK.search(str(p)) or NAME_STRONG.search(str(p)))))
