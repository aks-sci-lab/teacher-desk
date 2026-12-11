"""판 올리기 도구 — 머지 전용 스레드만 부른다 (뼈대 줄기 S0, 2026-12-10).

개발 PR 은 CHANGELOG·WHATSNEW 맨 아래 줄을 고치지 않고 `docs/changes/<날짜>-<주제>.md` 조각 하나를 더한다.
여러 PR 이 같은 맨 아래 줄을 고쳐 main 을 합칠 때마다 겹치던 일(12-09 하루 CHANGELOG 83번·WHATSNEW 65번)을 없애려는 것.
판을 올릴 때(아침·점심 판, 급한 고침) 머지 스레드가 이 도구를 한 번 부르면 한 커밋 거리로:

  1. `desk/__init__.py` 의 VERSION 을 +1 (또는 --version 으로 더 큰 번호)
  2. 조각의 CHANGELOG 줄 → `docs/CHANGELOG.md` 맨 아래 `- 날짜: 판 …`
     WHATSNEW 줄 → `docs/WHATSNEW.md` 맨 아래 `- 판: …` 한 줄(앱 '새로 바뀐 것' 팝업, desk/whatsnew.py 가 읽음)
     PC-CHECKS 줄 → `docs/PC-CHECKS.md` 그 칸 끝에 더함(같은 줄이 이미 있으면 건너뜀)
  3. 조각 전 방식의 '(다음 판)'·'(묶음 대기)'·'(따로 머지…)' 자리표도 같은 판 번호로 바꿈(옛 방식으로 연 PR 그대로 받기)
  4. 조각 파일을 지움
  5. `docs/DESIGN.md` 맨 위 항목 차례를 다시 만듦(tools/filemap.py, PR 이 차례를 고치지 않게)

판을 CI 로봇이 아니라 사람(머지 스레드)이 부르는 까닭: 빠른 배포 U0 부터 판을 올린 머지만 배포되므로,
판을 올리는 때가 곧 배포하는 때(하루 두 번, 선생님 12-09 결정)이기 때문.

쓰는 법(저장소 맨 위에서):
  python tools/bump.py                 # 미리 보기만(아무것도 안 바꿈)
  python tools/bump.py --write         # 바꾸기. 그다음 git add -A desk/__init__.py docs 로 커밋 하나
  python tools/bump.py --write --note "#461·#463 을 한 번에 합침"   # CHANGELOG 에 묶음 한 줄 더
  python tools/bump.py --check         # 조각 모양만 검사(지킴이 시험 tests/test_docs_guard.py 와 같음)
조각 쓰는 법: docs/changes/README.md
"""
import argparse
import importlib.util
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAME = re.compile(r"^(\d{4}-\d{2}-\d{2})-[a-z0-9][a-z0-9-]*\.md$")
VERSION_LINE = re.compile(r'^VERSION = "(\d+(?:\.\d+)*)"\s*$', re.M)
PLACEHOLDER = r"\((?:[^()]*?(?:다음 판|묶음 대기|따로 머지)[^()]*?)\)"
OLD_CHANGELOG = re.compile(r"^(- \d{4}-\d{2}-\d{2}\s*[:：]\s*)" + PLACEHOLDER + r"\s*")
OLD_WHATSNEW = re.compile(r"^-\s*" + PLACEHOLDER + r"\s*[:：]?\s*(.+?)\s*$")
LEADING_STAMP = re.compile(r"^(\d{4}-\d{2}-\d{2}|\d+\.\d+\.\d+)\b")
URGENT = "지금 꼭 볼 것"
PC_LINE = re.compile(r"^\*\*[^*]+\*\*[:：]\s*[^①\s][^①]{1,119}①")
# 12-11 선생님 "쉽게 할 수 있도록 전체 내용을 시퀀스로" — 앱 카드가 단계로 나눠 보여 줌. ① 앞에는 '어디서(화면·창) — 무슨 기능' 한 줄이 꼭 있음
# (선생님이 '관리함 안 남기'·'첨부 이름 칩'을 보고 "이건 뭐야" — 카드 제목 아래에 보임)
URGENT_MAX = 10
DEFAULT_WHATSNEW = "보이는 화면은 그대로이고, 안쪽을 다듬었어요."
KST = timezone(timedelta(hours=9))


class BumpError(Exception):
    pass


def _filemap():
    """같은 tools 폴더의 filemap.py(DESIGN 차례). sys.path 를 건드리지 않고 파일로 불러옴."""
    spec = importlib.util.spec_from_file_location("td_filemap", Path(__file__).resolve().parent / "filemap.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _vkey(v):
    return tuple(int(x) for x in v.split("."))


def pc_headings(pc_text):
    """PC-CHECKS 의 칸 제목들: [(줄 번호, '## ' 또는 '### ', 제목)]"""
    out = []
    for i, ln in enumerate(pc_text.splitlines()):
        m = re.match(r"^(###? )(.+?)\s*$", ln)
        if m:
            out.append((i, m.group(1), m.group(2)))
    return out


def find_section(headings, name):
    """조각의 'PC-CHECKS <칸>' → PC-CHECKS 제목. '## ' 칸을 먼저, 없으면 '### ' 소제목. 제목 앞부분이 같으면 맞음."""
    for level in ("## ", "### "):
        for i, lv, title in headings:
            if lv == level and title.startswith(name):
                return i, title
    return None


def parse_fragment(path, headings):
    """조각 하나 → ({'date', 'changelog': [..], 'whatsnew': [..], 'pc': [(칸, 줄)]}, [오류])"""
    errs = []
    rel = f"docs/changes/{path.name}"
    m = NAME.match(path.name)
    if not m:
        return None, [f"{rel}: 이름은 '날짜-주제.md'(예: 2026-12-10-pumui-e3-0.md, 주제는 영어 소문자·숫자·-)"]
    frag = {"name": path.name, "date": m.group(1), "changelog": [], "whatsnew": [], "pc": []}
    section = None
    for n, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        ln = raw.rstrip()
        if not ln.strip() or ln.startswith("<!--"):
            continue
        if ln.startswith("## "):
            head = ln[3:].strip()
            if head in ("CHANGELOG", "WHATSNEW"):
                section = head
            elif head.startswith("PC-CHECKS "):
                name = head[len("PC-CHECKS "):].strip()
                if not find_section(headings, name):
                    errs.append(f"{rel}:{n}: PC-CHECKS 에 '{name}' 로 시작하는 칸이 없음 — 있는 칸 이름을 쓰거나, 새 칸은 PR 에서 PC-CHECKS 를 바로 고치기")
                section = ("PC", name)
            else:
                errs.append(f"{rel}:{n}: 칸은 '## CHANGELOG'·'## WHATSNEW'·'## PC-CHECKS <칸 이름>' 셋뿐")
                section = None
            continue
        if not ln.startswith("- "):
            errs.append(f"{rel}:{n}: 한 줄에 하나, '- ' 로 시작(이어지는 줄 없이)")
            continue
        text = ln[2:].strip()
        if section is None:
            errs.append(f"{rel}:{n}: 줄이 칸('## …') 밖에 있음")
        elif re.match(PLACEHOLDER, text) or LEADING_STAMP.match(text):
            errs.append(f"{rel}:{n}: 날짜·판 번호·'(다음 판)' 은 쓰지 않음(도구가 붙임)")
        elif section == "CHANGELOG":
            frag["changelog"].append(text)
        elif section == "WHATSNEW":
            frag["whatsnew"].append(text)
        elif not PC_LINE.match(text):
            errs.append(f"{rel}:{n}: PC-CHECKS 줄은 '**짧은 제목**: 어디서 — 무슨 기능. ① 누를 것 → 이렇게 보이면 됨 ② …' 모양(쉬운 말, PR·판 번호 없이 — PC-CHECKS 맨 위)")
        else:
            frag["pc"].append((section[1], text))
    if not frag["changelog"]:
        errs.append(f"{rel}: '## CHANGELOG' 아래 '- ' 줄이 하나는 있어야 함")
    return frag, errs


def fragment_files(root):
    folder = root / "docs" / "changes"
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.glob("*.md") if p.name.lower() != "readme.md")


def check(root=ROOT):
    """조각 모양 검사 → 오류 줄 목록(비면 통과). 지킴이 시험이 부름."""
    pc_path = root / "docs" / "PC-CHECKS.md"
    headings = pc_headings(pc_path.read_text(encoding="utf-8")) if pc_path.is_file() else []
    errs = []
    for p in fragment_files(root):
        errs += parse_fragment(p, headings)[1]
    return errs


def _since_last(lines, old):
    """지난 판(old) 줄이 처음 나오는 곳부터가 '지난 판 이후'. 없으면 판 번호가 붙은 마지막 줄 다음부터."""
    stamped = re.compile(r"^- \d{4}-\d{2}-\d{2}\s*[:：]\s*(\d+(?:\.\d+)+)\b")
    last = 0
    for i, ln in enumerate(lines):
        m = stamped.match(ln)
        if m and m.group(1) == old:
            return i
        if m:
            last = i + 1
    return last


def _append_lines(text, lines):
    body = text.rstrip("\n")
    return body + "\n" + "\n".join(lines) + "\n" if lines else text


def _add_pc_lines(pc_text, adds):
    """adds = [(칸 이름, 줄)] → 그 칸의 마지막 글 줄 뒤에 더함. '지금 꼭 볼 것' 은 번호를 이어 붙임."""
    lines = pc_text.rstrip("\n").split("\n")
    existing = {ln.strip() for ln in lines}
    added, skipped = [], []
    for name, text in adds:
        headings = pc_headings("\n".join(lines))
        start, title = find_section(headings, name)
        nxt = [i for i, _, _ in headings if i > start]
        end = nxt[0] if nxt else len(lines)
        last = end - 1
        while last > start and not lines[last].strip():
            last -= 1
        items = [ln for ln in lines[start + 1:end] if re.match(r"(- |\d+\. )", ln)]
        if title.startswith(URGENT):
            if any(re.sub(r"^\d+\.\s*", "", ln).strip() == text for ln in items):
                skipped.append(text)
                continue
            if len(items) + 1 > URGENT_MAX:
                raise BumpError(f"PC-CHECKS '{URGENT}' 가 {URGENT_MAX}개를 넘음 — 조각의 줄을 다른 칸으로 옮기거나 먼저 끝난 것을 지우기")
            new = f"{len(items) + 1}. {text}"
        else:
            new = f"- {text}"
            if new in existing:
                skipped.append(text)
                continue
        lines.insert(last + 1, new)
        existing.add(new)
        added.append((title, new))
    return "\n".join(lines) + "\n", added, skipped


def plan(root=ROOT, version=None, note=None, today=None):
    """바꿀 내용을 계산만 함 → dict(파일 새 글·요약). 오류는 BumpError."""
    errs = check(root)
    if errs:
        raise BumpError("조각 모양이 틀림:\n" + "\n".join(errs))
    init = root / "desk" / "__init__.py"
    init_text = init.read_text(encoding="utf-8")
    m = VERSION_LINE.search(init_text)
    if not m:
        raise BumpError("desk/__init__.py 에서 VERSION 줄을 못 찾음")
    old = m.group(1)
    if version:
        if not re.fullmatch(r"\d+(?:\.\d+)*", version) or _vkey(version) <= _vkey(old):
            raise BumpError(f"--version {version} 은 지금 판 {old} 보다 커야 함")
        new = version
    else:
        parts = old.split(".")
        parts[-1] = str(int(parts[-1]) + 1)
        new = ".".join(parts)

    docs = root / "docs"
    pc_text = (docs / "PC-CHECKS.md").read_text(encoding="utf-8")
    headings = pc_headings(pc_text)
    frags = [parse_fragment(p, headings)[0] for p in fragment_files(root)]

    # CHANGELOG: 지난 판 이후에 적힌 옛 자리표만 새 판으로(12-08 무렵 안 바뀐 채 남은 옛 줄은 건드리지 않음),
    # 그 뒤 조각 줄, 맨 끝 묶음 한 줄. 줄이 하나도 없으면 판 올린 사실 한 줄(다음 판이 '지난 판 이후'를 찾게).
    cl_lines = (docs / "CHANGELOG.md").read_text(encoding="utf-8").rstrip("\n").split("\n")
    start = _since_last(cl_lines, old)
    converted = 0
    for i in range(start, len(cl_lines)):
        new_ln = OLD_CHANGELOG.sub(lambda mm: f"{mm.group(1)}{new} ", cl_lines[i])
        converted += new_ln != cl_lines[i]
        cl_lines[i] = new_ln
    day = today or datetime.now(KST).date().isoformat()
    cl_add = [f"- {f['date']}: {new} {t}" for f in frags for t in f["changelog"]]
    if note:
        cl_add.append(f"- {day}: {new} {note.strip()}")
    if not cl_add and not converted:
        cl_add.append(f"- {day}: {new} 판 올리기(바뀐 점 조각 없음) — tools/bump.py")
    changelog = _append_lines("\n".join(cl_lines), cl_add)

    # WHATSNEW: 옛 자리표 줄을 걷어 내고, 조각 줄과 합쳐 '- 판: …' 한 줄
    wn_keep, wn_texts = [], []
    for ln in (docs / "WHATSNEW.md").read_text(encoding="utf-8").rstrip("\n").split("\n"):
        mm = OLD_WHATSNEW.match(ln)
        if mm:
            wn_texts.append(mm.group(1))
        else:
            wn_keep.append(ln)
    wn_texts += [t for f in frags for t in f["whatsnew"]]
    same = re.compile(r"^-\s*" + re.escape(new) + r"\s*[:：]\s*(.+?)\s*$")
    hit = next((i for i, ln in enumerate(wn_keep) if same.match(ln)), None)
    if hit is not None:  # 머지 스레드가 미리 적어 둔 그 판 줄이 있으면 그 뒤에 이어 씀
        if wn_texts:
            wn_keep[hit] = f"{wn_keep[hit].rstrip()} {' '.join(wn_texts)}"
        whatsnew = "\n".join(wn_keep) + "\n"
    else:
        whatsnew = _append_lines("\n".join(wn_keep), [f"- {new}: {' '.join(wn_texts) or DEFAULT_WHATSNEW}"])

    pc_new, pc_added, pc_skipped = _add_pc_lines(pc_text, [a for f in frags for a in f["pc"]])

    # 모양이 조금 달라 못 바꾼 자리표(예: 날짜 뒤 쌍점 없음): 줄 앞쪽에 남은 것만 알림(본문 속 설명은 빼고)
    files = {
        "desk/__init__.py": VERSION_LINE.sub(f'VERSION = "{new}"', init_text, count=1),
        "docs/CHANGELOG.md": changelog,
        "docs/WHATSNEW.md": whatsnew,
        "docs/PC-CHECKS.md": pc_new,
    }
    design = docs / "DESIGN.md"
    if design.is_file():
        files["docs/DESIGN.md"] = _filemap().design_toc(design.read_text(encoding="utf-8"))

    leftover = [ln[:60] for ln in cl_lines[start:] if re.search(PLACEHOLDER, ln[:40])]
    return {
        "old": old, "new": new,
        "files": files,
        "fragments": [f["name"] for f in frags],
        "changelog_added": cl_add, "changelog_converted": converted,
        "whatsnew_texts": wn_texts, "pc_added": pc_added, "pc_skipped": pc_skipped,
        "leftover": leftover,
        "design_toc": "docs/DESIGN.md" in files,
    }


def apply(root, result):
    for rel, text in result["files"].items():
        path = root / rel
        if path.read_text(encoding="utf-8") != text:
            path.write_text(text, encoding="utf-8", newline="\n")
    for name in result["fragments"]:
        (root / "docs" / "changes" / name).unlink()


def report(r, wrote):
    out = [f"판 {r['old']} → {r['new']}" + ("" if wrote else " (미리 보기: --write 로 바꿈)"),
           f"조각 {len(r['fragments'])}개: " + (", ".join(r["fragments"]) or "없음"),
           f"CHANGELOG 더할 줄 {len(r['changelog_added'])}개, 옛 자리표 바꿈 {r['changelog_converted']}개",
           f"WHATSNEW '{r['new']}' 줄: " + (" ".join(r["whatsnew_texts"]) or f"(줄 없음 → '{DEFAULT_WHATSNEW}')"),
           f"PC-CHECKS 더할 줄 {len(r['pc_added'])}개" + (f", 이미 있어 건너뜀 {len(r['pc_skipped'])}개" if r["pc_skipped"] else "")]
    out += [f"  · {title}: {ln[:70]}" for title, ln in r["pc_added"]]
    if r.get("design_toc"):
        out.append("DESIGN 맨 위 항목 차례 다시 만듦(tools/filemap.py)")
    if r["leftover"]:
        out.append("주의: 지난 판 이후 줄에 못 바꾼 자리표가 남음(손으로 판 번호로): " + " / ".join(r["leftover"]))
    if wrote:
        out.append("다음: git add -A desk/__init__.py docs && git commit (판 올리기 커밋 하나)")
    return "\n".join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description="판 올리기: VERSION +1, 바뀐 점 조각 모으기, 조각 지우기")
    ap.add_argument("--write", action="store_true", help="실제로 바꿈(없으면 미리 보기)")
    ap.add_argument("--check", action="store_true", help="조각 모양만 검사")
    ap.add_argument("--version", help="판 번호를 직접(지금보다 커야 함)")
    ap.add_argument("--note", help="CHANGELOG 맨 끝에 묶음 한 줄(예: '#461·#463 을 한 번에 합침')")
    args = ap.parse_args(argv)
    if args.check:
        errs = check(ROOT)
        print("\n".join(errs) if errs else f"조각 {len(fragment_files(ROOT))}개 모양 이상 없음")
        return 1 if errs else 0
    try:
        r = plan(ROOT, version=args.version, note=args.note)
    except BumpError as e:
        print(f"멈춤: {e}", file=sys.stderr)
        return 2
    if args.write:
        apply(ROOT, r)
    print(report(r, args.write))
    return 0


if __name__ == "__main__":
    sys.exit(main())
