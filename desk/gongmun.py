"""공문서 규칙 검사기 R0 (에듀파인 기안문·품의 개요 초안을 다듬을 때, 계획 2026-12-09 'G 줄 R0').

AI 를 쓰지 않는 규칙 검사. 글을 받아 '고칠 곳 목록 + 고친 글'을 돌려준다. 화면은 다음 PR(E2·G1)에서 붙인다.
근거: 행정업무의 운영 및 혁신에 관한 규정 시행규칙 제2조(항목 기호)·제4조('끝' 표시), 2020 행정업무운영 편람.

- 항목 기호 8단계: 1. → 가. → 1) → 가) → (1) → (가) → ① → ㉮. 단계 건너뜀·순서·기호 뒤 한 칸·들여쓰기(아래 단계마다 2타).
  보고서형(□ ○ - ·)은 기호 뒤 한 칸만 본다. '1.5배'·'3.14' 같은 숫자는 항목 기호로 보지 않는다.
- 날짜 '2026. 12. 9.', 시간 '14:00'(오전·오후 없는 12시 이하 'N시'는 고치지 않고 알리기만), 금액 '금10,000원(금일만원)'.
- 마지막 글자 뒤 2타 띄우고 '끝.', 표로 끝나면 다음 줄에 한 칸 띄우고 '끝.'.
- 붙임: '붙임' 뒤 2타, 하나면 번호 없이, 줄마다 'N부.'(없으면 알리기만).
- 표 줄('|' 로 시작하거나 탭이 든 줄)·인용 줄('>' 로 시작)·따옴표 안 글은 건드리지 않는다.

issues 의 after 가 None 이면 알리기만 하고 fixed 에는 손대지 않은 것.
"""

import re

HANGUL_ORD = "가나다라마바사아자차카타파하"
CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
CIRCLED_H = "".join(chr(c) for c in range(0x326E, 0x327C))  # ㉮ ~ ㉻
_H = f"[{HANGUL_ORD}]"

# (단계, 정규식) — 줄 맨 앞(들여쓰기 뒤)에서 찾는다. 뒤 글자가 숫자면(1.5배) 기호가 아님.
LEVELS = [
    (1, re.compile(r"(\d{1,2})\.(?![\d.])")),
    (2, re.compile(rf"({_H})\.(?!\d)")),
    (3, re.compile(r"(\d{1,2})\)")),
    (4, re.compile(rf"({_H})\)")),
    (5, re.compile(r"\((\d{1,2})\)")),
    (6, re.compile(rf"\(({_H})\)")),
    (7, re.compile(f"([{CIRCLED}])")),
    (8, re.compile(f"([{CIRCLED_H}])")),
]
REPORT = re.compile(r"([□■○●◦\-·])")
QUOTE = re.compile(r"“[^”]*”|\"[^\"]*\"|‘[^’]*’|「[^」]*」|『[^』]*』")

DATE_NUM = re.compile(r"(?<![\d.])(20\d{2})\s*([.\-/])\s*(\d{1,2})\s*\2\s*(\d{1,2})(?:\s*\.)?(?![\d])")
DATE_KO = re.compile(r"(?<!\d)(20\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일")
TIME_AMPM = re.compile(r"(오전|오후)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*반)?")
TIME_HM = re.compile(r"(?<![\d.:])(\d{1,2})\s*시\s*(\d{1,2})\s*분")
TIME_H = re.compile(r"(?<![\d.:])(\d{1,2})\s*시(?=$|[\s,.)~\-]|부터|까지|에|에서|로|정각)")
TIME_SHORT = re.compile(r"(?<![\d.:])(\d):(\d{2})(?![\d:])")
MONEY = re.compile(r"금\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원(?!\s*\(\s*금)")
ATTACH = re.compile(r"^(\s*)붙\s*임(\s*)(.*)$")
AMBIG = "시간은 24시각제 '14:00'처럼 — 오전·오후를 알 수 없어 그대로 둠"
END_RE = re.compile(r"\s*끝\s*\.?\s*$")


def won_korean(n):
    """113560 → '일십일만삼천오백육십' (편람 예: 금113,560원(금일십일만삼천오백육십원))."""
    n = int(n)
    if n == 0:
        return "영"
    digits = "영일이삼사오육칠팔구"
    small = ["", "십", "백", "천"]
    big = ["", "만", "억", "조", "경"]
    out, gi = [], 0
    while n > 0:
        g, n = n % 10000, n // 10000
        if g:
            part, pos = "", 0
            while g > 0:
                d, g = g % 10, g // 10
                if d:
                    part = digits[d] + small[pos] + part
                pos += 1
            out.insert(0, part + big[gi])
        gi += 1
    return "".join(out)


def _ordinal(level, sym):
    if level in (1, 3, 5):
        return int(sym)
    if level in (2, 4, 6):
        return HANGUL_ORD.index(sym) + 1
    if level == 7:
        return CIRCLED.index(sym) + 1
    return CIRCLED_H.index(sym) + 1


def _skip_line(line):
    s = line.lstrip()
    return s.startswith("|") or s.startswith(">") or "\t" in line


def _protect(line):
    saved = []

    def keep(m):
        saved.append(m.group(0))
        return f"\x00{len(saved) - 1}\x00"
    return QUOTE.sub(keep, line), saved


def _restore(line, saved):
    return re.sub(r"\x00(\d+)\x00", lambda m: saved[int(m.group(1))], line)


def _item(line):
    """줄 맨 앞 항목 기호 → (단계, 기호 글, 들여쓰기, 기호 뒤 글) 또는 None."""
    body = line.lstrip(" 　")
    indent = len(line) - len(body)
    for level, rx in LEVELS:
        m = rx.match(body)
        if m:
            return level, m.group(0), m.group(1), indent, body[m.end():]
    m = REPORT.match(body)
    if m and len(body) > 1 and not body[1].isdigit():
        return 0, m.group(0), m.group(1), indent, body[m.end():]
    return None


class _Ctx:
    def __init__(self):
        self.issues = []

    def add(self, line_no, kind, msg, before, after):
        self.issues.append({"line": line_no + 1, "kind": kind, "msg": msg, "before": before, "after": after})


def _fix_inline(ctx, i, line):
    text, saved = _protect(line)

    def sub(rx, kind, msg, make, warn=None):
        nonlocal text

        def rep(m):
            new = make(m)
            if new is None:
                ctx.add(i, kind, warn or msg, m.group(0), None)
                return m.group(0)
            if new != m.group(0):
                ctx.add(i, kind, msg, m.group(0), new)
            return new
        text = rx.sub(rep, text)

    def ymd(y, mo, d, raw):
        mo, d = int(mo), int(d)
        if not (1 <= mo <= 12 and 1 <= d <= 31):
            return raw
        return f"{int(y)}. {mo}. {d}."

    sub(DATE_KO, "date", "날짜는 '2026. 12. 9.'처럼 숫자와 온점으로", lambda m: ymd(m[1], m[2], m[3], m[0]))
    sub(DATE_NUM, "date", "날짜는 '2026. 12. 9.'처럼 숫자와 온점으로", lambda m: ymd(m[1], m[3], m[4], m[0]))

    def ampm(m):
        h = int(m[2])
        mi = 30 if m[0].endswith("반") else int(m[3] or 0)
        if h > 12 or mi > 59:
            return m[0]
        h = (0 if h == 12 else h) if m[1] == "오전" else (12 if h == 12 else h + 12)
        return f"{h:02d}:{mi:02d}"
    sub(TIME_AMPM, "time", "시간은 24시각제 '14:00'처럼", ampm)

    def hm(m):
        h, mi = int(m[1]), int(m[2])
        if h > 24 or mi > 59:
            return m[0]
        if h <= 12 and h != 0:
            return None
        return f"{h:02d}:{mi:02d}"
    sub(TIME_HM, "time", "시간은 24시각제 '14:00'처럼", hm, AMBIG)

    def h_only(m):
        h = int(m[1])
        if h > 24:
            return m[0]
        if h <= 12:
            return None
        return f"{h:02d}:00"
    sub(TIME_H, "time", "시간은 24시각제 '14:00'처럼", h_only, AMBIG)
    sub(TIME_SHORT, "time", "시간은 '09:00'처럼 두 자리로", lambda m: f"0{m[1]}:{m[2]}")

    def money(m):
        n = int(m[1].replace(",", ""))
        return f"금{n:,}원(금{won_korean(n)}원)"
    sub(MONEY, "money", "금액은 '금10,000원(금일만원)'처럼 한글을 괄호에", money)
    return _restore(text, saved)


def _check_items(ctx, i, line, stack):
    it = _item(line)
    if not it:
        return line
    level, mark, sym, indent, rest = it
    new_rest = " " + rest.lstrip(" ") if rest.strip() else rest
    if rest and not rest.startswith(" "):
        ctx.add(i, "item_space", "항목 기호 뒤는 한 칸 띄움", mark + rest[:6], mark + new_rest[:7])
    elif rest.startswith("  "):
        ctx.add(i, "item_space", "항목 기호 뒤는 한 칸만", mark + rest[:6], mark + new_rest[:7])
    if level == 0:
        return " " * indent + mark + new_rest
    want_indent = indent
    cur = stack[-1][0] if stack else 0
    if level > cur + 1:
        ctx.add(i, "item_skip", f"항목 단계를 건너뜀: {cur or '처음'}단계 다음은 {cur + 1}단계 기호", mark, None)
    else:
        while stack and stack[-1][0] > level:
            stack.pop()
        prev = stack[-1][1] if stack and stack[-1][0] == level else 0
        n = _ordinal(level, sym)
        if n != prev + 1:
            ctx.add(i, "item_order", f"항목 순서가 맞지 않음(앞 항목 다음은 {prev + 1}번째)", mark, None)
        if stack and stack[-1][0] == level:
            stack[-1] = (level, n)
        else:
            stack.append((level, n))
        want_indent = 2 * (level - 1)
        if indent != want_indent:
            ctx.add(i, "item_indent", f"{level}단계 항목은 {want_indent}타 들여씀", f"{indent}타", f"{want_indent}타")
    return " " * want_indent + mark + new_rest


def _check_attach(ctx, lines, start):
    """붙임 줄들(start 부터 끝까지)을 고침. 끝난 줄 번호 목록을 돌려줌."""
    m = ATTACH.match(lines[start])
    rest = m.group(3)
    entries = [start]
    for j in range(start + 1, len(lines)):
        if re.match(r"^\s+\d{1,2}\.\s", lines[j]) or re.match(r"^\s+\S", lines[j]) and "부" in lines[j]:
            entries.append(j)
        elif lines[j].strip():
            break
    if m.group(2) != "  ":
        ctx.add(start, "attach_space", "'붙임' 뒤는 2타 띄움", "붙임" + m.group(2), "붙임  ")
    num = re.match(r"(\d{1,2})\.\s*", rest)
    if len(entries) == 1 and num:
        ctx.add(start, "attach_number", "붙임이 하나면 번호를 붙이지 않음", num.group(0), "")
        rest = rest[num.end():]
    lines[start] = m.group(1) + "붙임  " + rest
    for j in entries:
        raw = lines[j].rstrip()
        tail = END_RE.search(raw)
        body, end = (raw[:tail.start()], raw[tail.start():]) if tail else (raw, "")
        if not re.search(r"\d+\s*(부|매|권|개|종|건|식)\.?$", body):
            ctx.add(j, "attach_count", "붙임 끝에 '1부.'처럼 수량을 적음", body.strip()[-12:], None)
        elif not body.endswith("."):
            ctx.add(j, "attach_count", "수량 뒤에 온점", body.strip()[-6:], body.strip()[-6:] + ".")
            body += "."
        lines[j] = body + end
    return entries


def _check_end(ctx, lines, last):
    line = lines[last]
    if END_RE.fullmatch(line) and last > 0 and lines[last - 1].lstrip().startswith("|"):
        if line != " 끝.":
            ctx.add(last, "end", "표 아래는 한 칸 띄우고 '끝.'", line, " 끝.")
            lines[last] = " 끝."
        return
    if _skip_line(line) and line.lstrip().startswith("|"):
        if not (last + 1 < len(lines) and lines[last + 1].strip().startswith("끝")):
            ctx.add(last, "end", "표로 끝나면 표 아래 한 칸 띄우고 '끝.'", "", " 끝.")
            lines.insert(last + 1, " 끝.")
        return
    stripped = line.rstrip()
    if stripped.endswith("이하 빈칸"):
        return
    m = re.search(r"\s*끝\s*\.?$", stripped)
    body = stripped[:m.start()] if m else stripped
    want = body + "  끝."
    if stripped != want:
        ctx.add(last, "end", "마지막 글자 뒤 2타 띄우고 '끝.'", stripped[-8:], want[-10:])
        lines[last] = want


def check(text):
    """공문서 규칙 검사 → {"issues": [...], "fixed": 고친 글}."""
    ctx = _Ctx()
    lines = (text or "").replace("\r\n", "\n").split("\n")
    stack, attach_at = [], None
    for i, line in enumerate(lines):
        if ATTACH.match(line):
            attach_at = i
            break
        if not line.strip() or _skip_line(line):
            continue
        line = _check_items(ctx, i, line, stack)
        lines[i] = _fix_inline(ctx, i, line)
    last = None
    if attach_at is not None:
        lines[attach_at] = _fix_inline(ctx, attach_at, lines[attach_at])
        entries = _check_attach(ctx, lines, attach_at)
        last = entries[-1]
    else:
        for j in range(len(lines) - 1, -1, -1):
            if lines[j].strip():
                last = j
                break
    if last is not None:
        _check_end(ctx, lines, last)
    ctx.issues.sort(key=lambda x: x["line"])
    return {"issues": ctx.issues, "fixed": "\n".join(lines)}


def fix(text):
    return check(text)["fixed"]


# ---------------- 기안문 초안 (12-10 점검 부장 어-1·정할 것 다) ----------------
# '기안문'·'품의'라고 시켜도 보고서 모양(# 제목·## 소제목·- 항목)이 나왔음 → 기안문 모양으로 시키고 위 규칙으로 다듬음.
GIAN_TASK = re.compile(r"기안|품의|내부\s*결재|공문\s*(?:초안|작성)")
GIAN_INSTRUCTION = """[기안문 작성] 오늘은 {today}이다. 교사가 할 작업: "{task}"
아래 참고 자료만 바탕으로 학교 기안문(에듀파인 본문) 초안을 이 모양으로만 써 줘 (앞뒤 인사말·설명 없이):
# 기안 제목 (한 줄)
수신  내부결재   (다른 기관에 보내면 그 기관 이름)
1. 관련: 근거가 되는 공문 이름·번호 (자료에 있을 때만, 없으면 이 줄 없이)
2. 무엇을 하려는지 한두 문장.
  가. 항목: 내용 (아래 단계는 두 칸씩 들여 써서 1. → 가. → 1) → 가))
  나. 항목: 내용
붙임  1. 붙일 파일 이름 1부.
      2. 붙일 파일 이름 1부.  끝.
날짜는 '2026. 12. 10.', 시간은 '14:00', 금액은 '금10,000원(금일만원)'. 붙임이 없으면 마지막 줄 끝에 두 칸 띄우고 '끝.'.
올해 계획서·서식이 자료에 있으면 그 순서와 항목 이름을 따른다. 자료에 없는 내용은 '(확인 필요)'.

참고 자료:
{materials}
"""


def is_gian(task):
    return bool(GIAN_TASK.search(task or ""))


def gian_draft(answer):
    """AI 가 쓴 기안문 → (제목, 문서 글). 맨 위 '# 제목' 줄은 '제목  …' 줄로 바꾸고 본문은 공문서 규칙대로 고침."""
    lines = (answer or "").strip().replace("\r\n", "\n").split("\n")
    title = None
    if lines and lines[0].lstrip().startswith("#"):
        title = lines.pop(0).lstrip("# ").strip() or None
    body = "\n".join(lines).strip("\n")
    if title and not re.search(r"^\s*제\s*목\s", body, re.M):   # '수신' 줄 바로 뒤에 '제목' 줄
        rows = body.split("\n")
        at = 1 if rows and re.match(r"\s*수\s*신", rows[0]) else 0
        rows.insert(at, f"제목  {title}")
        body = "\n".join(rows)
    return title, fix(body)
