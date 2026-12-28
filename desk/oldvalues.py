"""양식에 채울 글에 작년 자료에만 있는 숫자·이름이 들어갔는지 (2026-12-28 문서 만들기에서 양식과 참고 자료 나누기).

작년에 낸 보고서는 짜임을 본뜨려고 같이 주는데, AI 가 그 숫자·이름을 올해 것처럼 옮길 수 있음.
시키는 말로도 막지만(docmaterials._head) 말만 믿지 않고 여기서 다시 맞춰 봄 → 화면이 그 칸을 꺼 두고 까닭을 보여 줌.
"""

import re

from . import foldersearch, newest, privacynames

VALUE = re.compile(r"(?<![\d.,])(?:\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\.\s*\d{1,2}\.(?!\d)"
                   r"|\d[\d,]*(?:\.\d+)?\s*(?:천\s*원|만\s*원|원|명|개|회|건|부|팀|학급|과목|강좌|교과|시간|차시|학점|단위|%|점)|\d[\d,]{2,}(?:\.\d+)?)")
WORD = re.compile(r"(?<![가-힣])[가-힣]{3}(?=\s|$|[,·()/]|선생|교사|부장|교감|교장|위원|외)")
YEAR = re.compile(r"20\d\d")
SHOW = 4


def year_of(row):
    body = (row["text"] or "")[:foldersearch.HEAD_CHARS]
    return newest.name_year(row["path"], foldersearch.file_year(row["path"], row["mtime"], body, row["summary"])[0])


def values(text):
    t = text or ""
    out = {re.sub(r"\s", "", m.group(0)): m.group(0).strip() for m in VALUE.finditer(t) if not YEAR.fullmatch(m.group(0).strip())}
    out.update({m.group(0): m.group(0) for m in WORD.finditer(t) if privacynames._looks_name(m.group(0), False) and privacynames.looks_given(m.group(0))})
    return out


def mark(db, items, paths, want, known):
    """items 에 old: {year, values} 를 붙임. want: 이 문서의 학년도, known: 올해 것으로 볼 글들(부탁·양식·붙인 파일·내 정보)."""
    rows = [r for r in (db.one("SELECT path, text, mtime, summary FROM folder_files WHERE path = ?", (p,)) for p in paths) if r] if want else []
    past = [(year_of(r), r) for r in rows]
    past = [(y, r) for y, r in past if y and y < want]
    if not past:
        return items
    old = set().union(*(values(r["text"]) for _, r in past))
    gone = {r["path"] for _, r in past}
    now = set().union(*(values(t) for t in (*known, *(r["text"] for r in rows if r["path"] not in gone))))
    for it in items:
        hit = [v for k, v in values(it["text"]).items() if k in old and k not in now]
        if hit:
            it["old"] = {"year": max(y for y, _ in past), "values": hit[:SHOW]}
    return items
