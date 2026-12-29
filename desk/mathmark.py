"""AI 글 속 수식 (2026-12-29, 선생님 "Ai도 수식 쓸수있게"). 화면 쪽 짝은 web/js/hwp/mathtext.js.

AI 에게는 가장 잘 쓰는 LaTeX($…$)로 쓰게 하고, 한글 수식으로 바꾸는 일은 문서를 여는 화면이 한다(엔진이 크기를 재야 함).
여기서는 ① 쓰는 법을 알려 주고(RULE) ② 새 문서 파일에 ⟪LaTeX⟫ 표시로 남기고(mark — 표 줄이 | 에서 안 갈라지게)
③ JSON 답에서 \\frac 의 \\f, \\nu 의 \\n 이 줄바꿈 같은 제어 글자로 읽히지 않게 고친다(fix_json·newlines).
"""

import re

RULE = ("수식은 LaTeX 로 쓰고 앞뒤에 $ 를 붙인다(예: $v=\\sqrt{\\frac{2E}{m}}$). 문서에서 한글 수식으로 바뀐다. "
        "분수·근호·첨자·그리스 문자·벡터가 든 식에만 쓰고, 보통 숫자·날짜·단위만 있는 값은 그냥 글로 쓴다. "
        "$ 안에 한글은 \\text{ } 로만 넣고, 여러 줄 풀이는 $\\begin{aligned} … \\end{aligned}$ 하나로 쓴다.")
RULE_JSON = RULE + " JSON 글 안이므로 \\ 는 \\\\ 로 쓴다(\\\\frac)."
KEEP = "'⟦…⟧' 는 문서에 이미 있는 수식이다. 고치지 않는 수식은 ⟦ ⟧ 까지 글자 그대로 옮겨 쓰고, 고치는 수식만 $LaTeX$ 로 새로 쓴다. "

_SPAN = re.compile(r"\$\$([^$]{1,3000}?)\$\$|\\\[([\s\S]{1,3000}?)\\\]|\\\(([\s\S]{1,1000}?)\\\)|(?<![\\$])\$(?![\s$])([^$\n]{1,1000}?)(?<![\s\\])\$(?![\d$])")
_TEXT = re.compile(r"\\(?:text|mathrm|textrm|operatorname|mbox)\s*\{[^{}]*\}")
_N = r"n(?!(?:eq|e|u|abla|ot|otin|i|earrow|warrow|mid|onumber)(?![a-z]))"   # 줄바꿈 \n (\ne·\nu·\nabla 가 아님)
_BREAK = re.compile(r"\\" + _N)
_ODD = re.compile(r"(?<!\\)(?:\\\\)*\\(?!" + _N + r")(?![\\\"/])")


def _looks(t):
    return bool((re.search(r"[\\^_=<>+*/]", t) or len(t) <= 12) and re.search(r"[A-Za-z\\\d]", t) and not re.search(r"[가-힣]", _TEXT.sub("", t)))


def mark(text):
    """글 속 $…$ → ⟪…⟫. '$5' 같은 값은 그대로."""
    def one(m):
        t = re.sub(r"\s+", " ", next(g for g in m.groups() if g is not None)).strip()
        if not t or (m.group(4) is not None and not _looks(t)):
            return m.group(0)
        return "⟪" + t.replace("\\|", "\\Vert ").replace("|", "\\vert ") + "⟫"
    return _SPAN.sub(one, text or "")


def strip(text):
    """파일 이름·제목에 쓸 글: 표시와 LaTeX 기호를 뺌."""
    return re.sub(r"⟪([^⟫]*)⟫", lambda m: re.sub(r"[\\{}$]", "", m.group(1)), mark(text))


def fix_json(raw):
    """JSON 답의 $…$ 안에서 \\ 를 하나만 쓴 식(\\frac)을 두 개로. 제대로 쓴 답은 그대로."""
    def one(m):
        t = m.group(0)
        if not _ODD.search(t):
            return t
        return re.sub(r"\\" + _N + r"|\\\"|\\", lambda b: b.group(0) if len(b.group(0)) > 1 else "\\\\", t)
    return re.sub(r"\$\$?(?:[^$\"\\]|\\[\s\S]){1,3000}?\$\$?", one, raw)


def newlines(text):
    """AI 가 글자로 적은 '\\n' → 줄바꿈 (\\nu·\\neq 는 그대로)."""
    return _BREAK.sub("\n", text)
