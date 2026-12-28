"""SVG 선(path 의 d) → 곧은 선과 굽은 선(3차)만으로. 파워포인트 도형이 아는 것이 이 둘이라 Q·T·S·A 도 모두 바꿈."""
import math
import re

TOKEN = re.compile(r"\s*,?\s*(?:([A-Za-z])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?))")
NEED = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "T": 2, "A": 7, "Z": 0}


def _arc(x1, y1, rx, ry, turn, large, sweep, x2, y2):
    """타원 호 → 굽은 선 몇 개 (SVG 규격 부록의 식)."""
    rx, ry = abs(rx), abs(ry)
    if not rx or not ry or (x1, y1) == (x2, y2):
        return [("L", x2, y2)]
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    dx, dy = (x1 - x2) / 2, (y1 - y2) / 2
    a, b = c * dx + s * dy, -s * dx + c * dy
    k = (a / rx) ** 2 + (b / ry) ** 2
    if k > 1:
        rx, ry = rx * math.sqrt(k), ry * math.sqrt(k)
    down = (rx * b) ** 2 + (ry * a) ** 2
    q = math.sqrt(max(0, (rx * ry) ** 2 - down) / down) * (-1 if large == sweep else 1)
    u, v = q * rx * b / ry, -q * ry * a / rx
    cx, cy = c * u - s * v + (x1 + x2) / 2, s * u + c * v + (y1 + y2) / 2
    t1 = math.atan2((b - v) / ry, (a - u) / rx)
    dt = math.atan2((-b - v) / ry, (-a - u) / rx) - t1
    dt += 2 * math.pi if sweep and dt < 0 else -2 * math.pi if not sweep and dt > 0 else 0
    n = max(1, math.ceil(abs(dt) / (math.pi / 2) - 1e-9))
    h = dt / n
    m = 4 / 3 * math.tan(h / 4)
    at = lambda t, ex, ey: (cx + rx * c * ex - ry * s * ey, cy + rx * s * ex + ry * c * ey)
    out = []
    for i in range(n):
        p, r = t1 + i * h, t1 + (i + 1) * h
        out.append(("C", *at(p, math.cos(p) - m * math.sin(p), math.sin(p) + m * math.cos(p)),
                    *at(r, math.cos(r) + m * math.sin(r), math.sin(r) - m * math.cos(r)), *at(r, math.cos(r), math.sin(r))))
    return out


def segments(d):
    """→ [("M", x, y) | ("L", x, y) | ("C", x1, y1, x2, y2, x, y) | ("Z",)] . 읽지 못하면 ValueError."""
    i, cmd, out = 0, "", []
    x = y = sx = sy = 0.0
    bend = None   # 앞 굽은 선의 (종류, 조절점)
    d = d.strip()

    def number(flag=False):
        nonlocal i
        if flag:   # 호의 두 표시(0·1)는 띄어쓰기 없이 붙어 오기도 함
            m = re.compile(r"\s*,?\s*([01])").match(d, i)
            if not m:
                raise ValueError("호의 표시")
            i = m.end()
            return int(m[1])
        m = TOKEN.match(d, i)
        if not m or m[2] is None:
            raise ValueError("숫자가 모자람")
        i = m.end()
        return float(m[2])

    while i < len(d):
        m = TOKEN.match(d, i)
        if not m:
            raise ValueError("모르는 글자")
        if m[1]:
            cmd, i = m[1], m.end()
        elif cmd in "Zz":
            raise ValueError("명령이 없음")
        c = cmd.upper()
        if c not in NEED or (not out and c != "M"):
            raise ValueError("모르는 명령")
        ox, oy = (x, y) if cmd.islower() else (0, 0)
        if c == "Z":
            out.append(("Z",))
            x, y, bend = sx, sy, None
            continue
        v = [number(c == "A" and j in (3, 4)) for j in range(NEED[c])]
        px, py = x, y
        if c in "MLT":
            x, y = v[0] + ox, v[1] + oy
        elif c == "H":
            x = v[0] + ox
        elif c == "V":
            y = v[0] + oy
        elif c == "A":
            x, y = v[5] + ox, v[6] + oy
        else:
            v = [n + (oy if j % 2 else ox) for j, n in enumerate(v)]
            x, y = v[-2:]
        if c == "M":
            out.append(("M", x, y))
            sx, sy, cmd = x, y, "l" if cmd == "m" else "L"
        elif c in "LHV":
            out.append(("L", x, y))
        elif c == "A":
            out += _arc(px, py, *v[:5], x, y)
        else:
            mirror = lambda kind: (2 * px - bend[1], 2 * py - bend[2]) if bend and bend[0] == kind else (px, py)
            if c in "CS":
                a = tuple(v[:2]) if c == "C" else mirror("C")
                b = tuple(v[-4:-2])
                bend = ("C", *b)
            else:
                q = tuple(v[:2]) if c == "Q" else mirror("Q")
                a, b = [(o + 2 / 3 * (q[0] - o), w + 2 / 3 * (q[1] - w)) for o, w in ((px, py), (x, y))]
                bend = ("Q", *q)
            out.append(("C", *a, *b, x, y))
            continue
        bend = None
    if not out:
        raise ValueError("빈 선")
    return out
