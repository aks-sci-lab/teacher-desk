"""차시 슬라이드 원고를 규칙으로 살피기 (PR 5, 2026-12-24): AI 없이 원고만 보고 찾는 것. 넘침·겹침은 화면이 그려서 잼(measure.js).

적은 계산식과 답의 숫자, 답이 먼저 새는 곳, 만드는 사람의 말, 같은 글자의 다른 모양, 긴 말풍선, 예제의 쪽수.
고치지 않고 알리기만 함. 뜻이 맞는지는 desk/slidecheck.py 가 AI 에게 물음.
"""
import ast
import math
import operator
import re

OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.Pow: operator.pow}
FUNCS = {"sqrt": math.sqrt, **{k: (lambda f: lambda d: f(math.radians(d)))(getattr(math, k)) for k in ("sin", "cos", "tan")}}   # 각은 도(부탁 글의 약속)
P_NUM = re.compile(r"(?P<sign>[-−]?)\s*(?P<n>\d+(?:\.\d+)?)(?:\s*\\times\s*10\s*\^\s*(?:\{\s*(?P<e>[-−+]?\s*\d+)\s*\}|(?P<e1>\d)))?")
P_MADE = re.compile(r"블록\s*\d|슬라이드|(?:앞|뒤|이전|다음)\s*장(?:에서|의|을|은|과|처럼)|(?:다음|지난)\s*시간|(?:다음|지난)\s*차시")
SHAPES = (("\\phi", "\\varphi"), ("\\epsilon", "\\varepsilon"), ("\\theta", "\\vartheta"))
BUBBLE = 26   # 약속은 15자 안팎. 조금 넘는 것은 알리지 않음


def value(calc):
    """'0.5*200*0.1^2' → 1.0. 숫자·+-*/^·괄호·sqrt·sin·cos·tan(도) 밖의 것이 있으면 None."""
    def go(n):
        if isinstance(n, ast.Constant) and type(n.value) in (int, float):
            return float(n.value)
        if isinstance(n, ast.BinOp) and type(n.op) in OPS:
            return OPS[type(n.op)](go(n.left), go(n.right))
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, (ast.USub, ast.UAdd)):
            return -go(n.operand) if isinstance(n.op, ast.USub) else go(n.operand)
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in FUNCS and len(n.args) == 1 and not n.keywords:
            return FUNCS[n.func.id](go(n.args[0]))
        raise ValueError
    if not isinstance(calc, str) or len(calc) > 300:
        return None
    try:
        got = go(ast.parse(calc.replace("^", "**").replace("−", "-").replace("×", "*").strip(), mode="eval").body)
        return got if isinstance(got, float) and math.isfinite(got) else None
    except (ValueError, SyntaxError, ArithmeticError, RecursionError, MemoryError):
        return None


def written(tex):
    """식의 마지막 '=' 뒤에 적힌 수 → (값, 끝자리 하나의 크기). 분수·근호·글자 계수처럼 수 하나가 아니면 None."""
    tail = re.split(r"=|\\approx|\\simeq|≈", tex)[-1]
    tail = re.sub(r"\\(?:text|mathrm|,|;|:|!|quad|left|right)\b|\{,\}|\\[ ,;:!]", lambda m: "" if m[0] == "{,}" else " " if m[0][1:] not in ("text", "mathrm") else m[0], tail).strip()
    m = P_NUM.match(tail)
    if not m or re.search(r"\\(?:d?frac|sqrt|pi|sin|cos|tan)", tail):
        return None
    e = int(re.sub(r"\s", "", (m["e"] or m["e1"] or "0").replace("−", "-")))
    if abs(e) > 200:
        return None
    n = float(m["n"]) * 10.0 ** e
    return (-n if m["sign"] else n), 10.0 ** (e - (len(m["n"].split(".")[1]) if "." in m["n"] else 0))


def off(calc, tex):
    """계산식의 값과 적힌 답이 다르면 계산한 값, 같거나 견줄 수 없으면 None."""
    a, b = value(calc), written(tex)
    if a is None or not b or abs(a - b[0]) <= b[1] * 1.01:   # 가운데서 반올림한 만큼(끝자리 하나)은 봐줌
        return None
    return a


def short(v):
    return f"{v:.4g}"


def _shown(x):
    """그 항목에서 학생이 읽는 글들."""
    return [t for t in (x.get("head") if x["t"] == "card" else "", x.get("text"), x.get("tex"), x.get("say"), *(x.get("items") or [])) if t]


def _leaks(s):
    """예제에서 답의 숫자가 답보다 먼저 보이는 항목. 문제에 주어진 수(계산식에 든 수)와 한 자리 수는 빼고."""
    items = [x for c in s["cols"] for x in c]
    out = []
    for a in (x for x in items if x.get("answer") and x["t"] == "eq" and x.get("calc")):
        m = re.search(r"\d+(?:\.\d+)?", re.split(r"=|\\approx|\\simeq", a["tex"])[-1])
        if not m or len(m[0].replace(".", "").strip("0")) < 2 or m[0] in re.findall(r"\d+(?:\.\d+)?", a["calc"]):
            continue
        p = re.compile(rf"(?<![\d.]){re.escape(m[0])}(?![\d]|\.\d)")
        out += ([""] if p.search(s["title"]) else []) + [x["id"] for x in items if x["step"] < a["step"] and x["t"] in ("text", "card", "label", "list", "fig") and any(p.search(t) for t in _shown(x))]
    return list(dict.fromkeys(out))


def look(doc):
    """[{slide, item, text, bad?}] — lessonslides.marks 와 같은 모양."""
    out, shapes = [], {}
    for s in doc["slides"]:
        if s["kind"] == "beyond":
            continue
        items = [x for c in s["cols"] for x in c]

        def add(item, text, **k):
            out.append({"slide": s["id"], "item": item, "text": text, **k})
        for x in items:
            if x.get("calc") and x.get("tex") and (v := off(x["calc"], x["tex"])) is not None:
                add(x["id"], f"적어 둔 계산식으로 셈하면 {short(v)} 인데 답에 적힌 수와 달라요", bad=True)
            if len(re.sub(r"\\[A-Za-z]+|[$\\{}_^\s]", "", (x.get("bubble") or {}).get("text") or "")) > BUBBLE:
                add(x["id"], "말풍선이 길어요. 한 줄(15자 안팎)로 줄여 주세요")
            for t in _shown(x):
                for a, b in SHAPES:
                    for k in (a, b):
                        if re.search(re.escape(k) + r"(?![A-Za-z])", t):
                            shapes.setdefault((a, b), {}).setdefault(k, (s["id"], x["id"]))
        if m := next((m for t in (s["title"], *(t for x in items for t in _shown(x) if x["t"] != "eq")) if (m := P_MADE.search(t))), None) if doc.get("ai") else None:
            add("", f"화면에 만드는 사람의 말이 있어요: '{m[0]}'. 배운 내용으로 바꿔 주세요")
        for i in _leaks(s):
            add(i, "답의 숫자가 답보다 먼저 보여요")
        if doc.get("ai") and s["kind"] == "example" and not re.search(r"\d\s*쪽", s.get("eye") or "") and not any(x.get("page") for x in items):
            add("", "이 예제가 교과서 몇 쪽 것인지 적혀 있지 않아요")
    for (a, b), got in shapes.items():
        if len(got) > 1:   # 나중에 나온 모양에 알림
            order = [s["id"] for s in doc["slides"]]
            sid, item = max(got.values(), key=lambda g: order.index(g[0]))
            out.append({"slide": sid, "item": item, "text": f"같은 글자를 두 모양({a[1:]}, {b[1:]})으로 썼어요. 하나로 맞춰 주세요"})
    return out
