"""업무 폴더 파일이 '채워서 낼 양식'으로 보이는지 (선생님 2026-12-28 "무엇을 쓸까요는 … 작성할 파일의 양식을 말하는거야").

문서 만들기 카드(web/js/aidock-doccard.js)가 양식 자리에 먼저 놓을 파일을 짐작함. 이름과 색인에 읽어 둔 글만 보고 AI 는 안 씀.
틀려도 원본은 그대로(복사본에 채움)이고 카드에서 한 번 눌러 바꿀 수 있어, 확실한 것만 놓음.
"""

import re
from pathlib import PurePosixPath

from . import folderdoc, foldersearch, newest

ENOUGH = 3
# 업무포털에서 받은 이름 머리: '(가온고등학교-15488 (첨부) ○○교육청 중등교육과) …' — 우리 학교 이름이 들어 있어도 낸 문서가 아님
HEAD = re.compile(r"^\s*\([^()]*-\s*\d+\s*\((본문|첨부)\)[^()]*\)\s*")
NAME = re.compile(r"서식|양식")
PLACE = re.compile(r"(?:0{2,}|[○◯〇]{2,}|(?<![A-Za-z])[OX]{2,})\s*(?:고|중|초|학교|유치원)")
HINT = re.compile(r"\(\s*(?:작성\s*)?예시\s*\)|\[\s*작성\s*예시\s*\]|작성\s*(?:요령|방법|시\s*유의)")
MADE = re.compile(r"_(?:채움|고침)(?:_|$)|제출본|작성\s*완료|결재")


def score(path, text="", want=None, school=""):
    p = PurePosixPath(str(path).replace("\\", "/"))
    if p.suffix.lower() not in (".hwp", ".hwpx"):
        return 0
    head = HEAD.match(p.stem)
    if head and head.group(1) == "본문":
        return 0
    stem = HEAD.sub("", p.stem)
    text = (text or "")[:20000]
    place = bool(PLACE.search(stem))
    n = 3 * bool(NAME.search(stem)) + 3 * place + bool(head or re.match(r"\s*(?:붙임|별지|첨부)", stem))
    n += bool(PLACE.search(text)) + bool(HINT.search(text))
    short = re.sub(r"(고등|중|초등)?학교$", lambda m: (m.group(1) or "")[:1], school or "")   # 가온고등학교 → 가온고
    if (len(short) >= 3 and short in stem and not place) or MADE.search(stem):
        n -= 3   # 우리 학교가 채워 낸 것
    lead = re.match(r"\s*(20\d\d)(?!\d)", stem)   # '2025 결과 보고서'
    year = newest.name_year(path, int(lead.group(1)) if lead else None)
    if want and year and year < want:
        n -= 3
    return n


def best(files, task, school="", this_year=None):
    """files: [{path, text, student?}] (찾기 차례) → 양식으로 보이는 경로들, 맨 앞이 양식 자리에 놓을 것.
    '설문지 양식 만들어 줘' 처럼 양식을 새로 만드는 일이면 []."""
    if NAME.search(task or ""):
        return []
    want = foldersearch.target_year(task or "", this_year or folderdoc.school_year())
    got = [(score(f["path"], f.get("text"), want, school), f) for f in files]
    got = [(n, f) for n, f in got if n >= ENOUGH]
    got.sort(key=lambda x: (bool(x[1].get("student")), -x[0]))   # 학생 이름이 나오는 것은 뒤로
    return [f["path"] for _, f in got]
