"""파일 지도·DESIGN 차례 뽑기 (뼈대 줄기 S1a, 2026-12-10).

손으로 쓰는 파일 지도는 새 파일 PR 마다 고쳐야 해서 또 하나의 겹치는 파일이 되거나 곧 낡는다.
그래서 지도는 저장해 두지 않고, 파일마다 맨 위에 쓴 설명(파이썬 docstring·JS 첫 주석)에서 그때그때 뽑는다.
DESIGN 차례도 PR 이 고치지 않는다 — 머지 스레드가 판을 올릴 때 tools/bump.py 가 이 파일의 design_toc() 로 다시 만든다.

쓰는 법(저장소 맨 위에서):
  python tools/filemap.py                  # desk·web/js·tools 전체 지도
  python tools/filemap.py desk/api tg      # 경로에 그 글자가 든 파일만
  python tools/filemap.py --design         # DESIGN 항목 차례(영역별)만 보기
  python tools/filemap.py --missing        # 맨 위 설명이 없는 파일(지킴이 tests/test_filemap.py 와 같음)
"""
import argparse
import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GROUPS = [("desk", "**/*.py"), ("tools", "*.py"), ("web/js", "**/*.js")]

TOC_BEGIN = "<!-- 차례 시작: tools/bump.py 가 판을 올릴 때 다시 만듦(손으로 고치지 않음) -->"
TOC_END = "<!-- 차례 끝 -->"
# 제목에 든 낱말로 영역을 고름. 위에서부터 처음 맞는 영역 하나(텔레그램 평가 알림 → 텔레그램).
AREAS = [
    ("텔레그램", ("텔레그램",)),
    ("평가·채점", ("평가", "채점", "EvalAI", "자기 평가서", "exam")),
    ("교육과정·수업·일정", ("교육과정", "수강", "수업", "진도", "시간표", "학사", "달력", "일정", "전자칠판")),
    ("나이스·에듀파인", ("나이스", "에듀파인", "품의", "자동입력")),
    ("쿨메신저·쪽지·공문", ("쿨메신저", "쪽지", "메신저", "공문", "수신함", "받은 자료")),
    ("출결·증", ("조퇴", "외출", "결석", "출석", "출결", "증 ")),
    ("문서·한글·엑셀", ("한글", "문서", "엑셀", "hwp", "HWP")),
    ("파일·폴더", ("파일", "폴더", "정리", "탐색기", "드라이브", "색인")),
    ("AI", ("AI", "채팅", "모델", "LM Studio", "캐시", "Gemini", "Claude", "Codex")),
    ("배포·웹·일하는 틀", ("배포", "업데이트", "서명", "웹", "지침", "판 ", "ZIP", "빌드", "Firebase", "바뀐 점")),
    ("화면·디자인·설정", ("디자인", "화면", "메뉴", "브리핑", "팝업", "설정", "창", "단추", "알림", "지킴이", "사용성")),
]
OTHER = "그 밖"


def describe(path):
    """파일 맨 위 설명 한 줄(없으면 '')."""
    text = path.read_text(encoding="utf-8", errors="replace")
    if path.suffix == ".py":
        try:
            doc = ast.get_docstring(ast.parse(text)) or ""
        except SyntaxError:
            return ""
        return doc.strip().split("\n", 1)[0].strip()
    head = text.lstrip()
    m = re.match(r"//\s*(.*)", head) or re.match(r"/\*+\s*\**\s*(.*?)(?:\*/|$)", head, re.M)
    return m.group(1).strip() if m else ""


def files(root=ROOT):
    for base, pattern in GROUPS:
        for p in sorted((root / base).glob(pattern)):
            if "__pycache__" in p.parts or "vendor" in p.parts:
                continue
            yield p


def missing(root=ROOT):
    return [p.relative_to(root).as_posix() for p in files(root) if not describe(p)]


def file_map(root=ROOT, filters=()):
    out = []
    for p in files(root):
        rel = p.relative_to(root).as_posix()
        if filters and not any(f in rel for f in filters):
            continue
        out.append(f"{rel} — {describe(p) or '(설명 없음)'}")
    return out


def _short(title):
    """'제목 (0.6.1, 선생님 …)' → '제목'"""
    return re.split(r"\s+\(", title, maxsplit=1)[0].strip()


def area_of(title):
    for name, words in AREAS:
        if any(w in title for w in words):
            return name
    return OTHER


def design_items(text):
    body = _strip_toc(text)
    return [ln[3:].strip() for ln in body.splitlines() if ln.startswith("## ")]


def _strip_toc(text):
    if TOC_BEGIN in text and TOC_END in text:
        a = text.index(TOC_BEGIN)
        b = text.index(TOC_END) + len(TOC_END)
        return text[:a].rstrip("\n") + "\n\n" + text[b:].lstrip("\n")
    return text


def toc_block(text):
    items = design_items(text)
    by_area = {}
    for t in items:
        by_area.setdefault(area_of(t), []).append(_short(t))
    order = [n for n, _ in AREAS] + [OTHER]
    lines = [TOC_BEGIN, f"**항목 차례**(영역별, {len(items)}개 — 제목으로 `grep` 해서 그 항목만 읽기)", ""]
    for name in order:
        if by_area.get(name):
            lines.append(f"- **{name}**: " + " · ".join(by_area[name]))
    lines.append(TOC_END)
    return "\n".join(lines)


def design_toc(text):
    """DESIGN 글 → 맨 위 소개 문단 바로 뒤에 차례를 (다시) 넣은 글. 차례가 있으면 그 자리를 바꿈."""
    block = toc_block(text)
    if TOC_BEGIN in text and TOC_END in text:
        a = text.index(TOC_BEGIN)
        b = text.index(TOC_END) + len(TOC_END)
        return text[:a] + block + text[b:]
    lines = text.split("\n")
    # 제목(# …) 다음 첫 문단이 끝나는 빈 줄 뒤에 넣음
    i = 1
    while i < len(lines) and not lines[i].strip():
        i += 1
    while i < len(lines) and lines[i].strip():
        i += 1
    return "\n".join(lines[:i] + ["", block] + lines[i:])


def main(argv=None):
    ap = argparse.ArgumentParser(description="파일 지도·DESIGN 차례 뽑기")
    ap.add_argument("filters", nargs="*", help="경로에 이 글자가 든 파일만")
    ap.add_argument("--design", action="store_true", help="DESIGN 항목 차례만")
    ap.add_argument("--missing", action="store_true", help="맨 위 설명이 없는 파일")
    args = ap.parse_args(argv)
    if args.design:
        print(toc_block((ROOT / "docs" / "DESIGN.md").read_text(encoding="utf-8")))
        return 0
    if args.missing:
        miss = missing(ROOT)
        print("\n".join(miss) if miss else "모든 파일에 맨 위 설명이 있어요")
        return 1 if miss else 0
    print("\n".join(file_map(ROOT, args.filters)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
