"""태블릿 '그리기' 칸의 획 → 그림(SVG). 학생 페이지(pass/eval/js/drawing.js paintStrokes)와 같은 모양으로 그린다 (2026-12-25).

왜: 그림 파일(PNG)은 학생이 [제출]을 눌러야 만들어지지만 획은 쓰는 동안 늘 저장된다 → 획으로 그리면
제출을 안 누른 학생의 그림도 보이고, 학생 페이지를 고치지 않아도 된다.
획은 학생이 보낸 믿지 않는 값이라 숫자와 '#' 색만 골라 쓴다(글·주소가 그림에 섞이지 않게).
"""

import json
import re

UNIT = 1000          # drawing.js UNIT: 너비를 1000 으로 본 좌표
MAX_STROKES = 3000   # 학생 페이지 sheet.js 와 같은 한도
_COLOR = re.compile(r"#[0-9a-fA-F]{3,8}")


def _num(v, top):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and -top <= v <= top   # NaN·무한대도 걸러짐


def strokes(raw):
    """저장된 답(JSON 글) → 쓸 수 있는 획 [(색, 굵기, [x, y, x, y …])]."""
    try:
        v = json.loads(raw or "null")
    except (TypeError, ValueError):
        return []
    rows = v.get("strokes") if isinstance(v, dict) else None
    out = []
    for s in (rows if isinstance(rows, list) else [])[:MAX_STROKES]:
        p = s.get("p") if isinstance(s, dict) else None
        if not isinstance(p, list) or len(p) < 2 or not all(_num(x, 10 * UNIT) for x in p):
            continue
        c = s.get("c")
        w = s.get("w")
        out.append((c if isinstance(c, str) and _COLOR.fullmatch(c) else "#111827", w if _num(w, UNIT) and w > 0 else 3, p[:len(p) // 2 * 2]))
    return out


def svg(raw, ratio=None):
    """→ SVG 글, 그린 것이 없으면 ''."""
    rows = strokes(raw)
    if not rows:
        return ""
    h = round(UNIT * (ratio if _num(ratio, 5) and ratio > 0 else 0.6))
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{UNIT}" height="{h}" viewBox="0 0 {UNIT} {h}">'
           f'<rect width="{UNIT}" height="{h}" fill="#fff"/><g fill="none" stroke-linecap="round" stroke-linejoin="round">']
    for c, w, p in rows:
        pts = [f"{p[i]} {p[i + 1]}" for i in range(0, len(p), 2)]
        d = "M" + "L".join(pts if len(pts) > 1 else pts * 2)   # 점 하나는 같은 자리로 이은 선 = 둥근 점
        out.append(f'<path d="{d}" stroke="{c}" stroke-width="{max(1, w)}"/>')
    return "".join(out) + "</g></svg>"
