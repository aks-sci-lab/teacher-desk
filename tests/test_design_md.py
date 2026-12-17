"""모양 설명서 지킴이: 저장소 맨 위 DESIGN.md(B안 모양 기준)와 web/css/tokens.css 가 어긋나지 않게 한다.

- DESIGN.md 머리말(--- 사이)의 색·모서리·간격·그림자·깊이·움직임은 tokens.css 의 `--이름` 과 같은 값이어야 한다.
  아직 tokens.css 로 옮기지 않은 목표값은 PENDING 에 있다. 옮기면(디자인 개편 P4) PENDING 에서 뺀다 — 줄이기만.
- 부품(components)이 가리키는 `{colors.x}` 같은 이름은 머리말 안에 있어야 한다.
- 글자는 13px 아래 없음, 글자 단계는 다섯 단계 + 큰 제목 `--t-3xl`(12-18 선생님 "36px", P4 에서 tokens.css 에).
- 움직임은 0.1~0.5초, 튀는 곡선 없음(12-18 선생님 "One UI").
- 누르는 부품은 상태 모양(-hover·-on 등)을 함께 적는다.
- 글자 대비 4.5:1(docs/UI-RULES.md): 부품의 글자색·바탕색 쌍, 글·흐린 글과 바탕들.
(2026-12-17 선생님 "B안", 12-18 One UI 개편 고름, 디자인 개편 P0. 머리말은 구글 Stitch DESIGN.md 꼴.)
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT / "DESIGN.md"
TOKENS = ROOT / "web" / "css" / "tokens.css"

# 아직 tokens.css 에 옮기지 않은 B안 목표값(이름은 tokens.css 의 --이름). P4 에서 옮기면 여기서 뺀다.
PENDING = {
    "--bg", "--surface-2", "--surface-head", "--fill", "--ink", "--muted", "--line", "--line-strong",
    "--accent", "--accent-soft", "--ok", "--ok-soft", "--warn", "--warn-soft", "--danger", "--danger-soft",
    "--bar", "--bar-ink", "--bar-line", "--status", "--status-ink", "--status-ok",
    "--avatar", "--avatar-ink", "--avatar-warm", "--avatar-warm-ink", "--avatar-read", "--avatar-read-ink",
    "--r-sm", "--r-md", "--r-lg", "--shadow-card", "--shadow-float", "--focus-ring",
    "--scrim", "--scrim-blur",
    "--ease-base", "--ease-exit", "--dur-pop", "--dur-modal", "--dur-exit", "--dur-fold", "--dur-drawer",
    "--dur-nav", "--dur-rise", "--rise-step",
    "--t-3xl",
}
TYPE_STEPS = {"--t-sm", "--t-md", "--t-lg", "--t-xl", "--t-2xl", "--t-3xl"}
STATEFUL = ("button", "button-primary", "seg-item", "chip", "menu-item", "input")
SECTIONS = ("## 개요", "## 색", "## 글자", "## 배치", "## 높낮이", "## 움직임", "## 모양", "## 부품", "## 해도 되는 것·하지 말 것", "## 화면 크기", "## 고쳐 나가는 법")


def front_matter(text):
    """맨 위 --- 사이를 두 칸 들여쓰기 사전으로 읽음(표준 라이브러리만, 이 파일에 쓰는 꼴만)."""
    m = re.match(r"---\n(.*?)\n---\n", text.replace("\r\n", "\n"), re.S)
    assert m, "DESIGN.md 맨 위에 --- 머리말이 없음"
    root = {}
    stack = [(-1, root)]
    for ln in m.group(1).split("\n"):
        if not ln.strip() or ln.lstrip().startswith("#"):
            continue
        ind = len(ln) - len(ln.lstrip(" "))
        key, _, val = ln.strip().partition(":")
        while stack[-1][0] >= ind:
            stack.pop()
        parent = stack[-1][1]
        val = val.strip()
        if val:
            parent[key] = val[1:-1] if val[:1] == val[-1:] == '"' else val
        else:
            parent[key] = {}
            stack.append((ind, parent[key]))
    return root


def css_vars():
    text = re.sub(r"/\*.*?\*/", "", TOKENS.read_text(encoding="utf-8"), flags=re.S)
    block = re.search(r":root\s*\{(.*?)\n\}", text, re.S).group(1)
    raw = dict(re.findall(r"(--[\w-]+)\s*:\s*([^;]+);", block))
    def resolve(v, depth=0):
        m = re.fullmatch(r"var\((--[\w-]+)\)", v.strip())
        return resolve(raw[m.group(1)], depth + 1) if m and depth < 5 and m.group(1) in raw else v
    return {k: resolve(v) for k, v in raw.items()}


def norm(v):
    return re.sub(r"\s+", "", str(v)).lower()


def token_names(fm):
    """머리말 이름 → tokens.css --이름"""
    out = {}
    for k, v in fm.get("colors", {}).items():
        out[f"--{k}"] = v
    for k, v in fm.get("rounded", {}).items():
        out[f"--r-{k}"] = v
    for k, v in fm.get("spacing", {}).items():
        out[f"--{k}"] = v
    for k, v in fm.get("shadow", {}).items():
        out[k if k.startswith("focus") else f"--shadow-{k}"] = v
    for grp in ("depth", "motion"):
        for k, v in fm.get(grp, {}).items():
            out[f"--{k}"] = v
    return {("--" + k.lstrip("-")): v for k, v in out.items()}


# 부품에 적히지 않았지만 화면에서 늘 만나는 글자·바탕 쌍
TEXT_PAIRS = [(fg, bg) for fg in ("ink", "muted") for bg in ("bg", "surface", "surface-2", "fill")] + [
    ("accent", "bg"), ("accent", "surface"), ("accent", "accent-soft"), ("accent-ink", "accent"),
    ("ok", "surface"), ("ok", "ok-soft"), ("warn", "surface"), ("warn", "warn-soft"),
    ("danger", "surface"), ("danger", "danger-soft"), ("status-ink", "status"), ("bar-ink", "bar"),
]


def contrast(a, b):
    def lum(h):
        c = [int(h.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)

class DesignMdTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = DESIGN.read_text(encoding="utf-8")
        cls.fm = front_matter(cls.text)
        cls.css = css_vars()

    def test_groups_and_sections(self):
        for g in ("name", "colors", "typography", "rounded", "spacing", "shadow", "depth", "motion", "components"):
            self.assertIn(g, self.fm, f"DESIGN.md 머리말에 '{g}' 가 없음")
        for s in SECTIONS:
            self.assertIn("\n" + s + "\n", self.text, f"DESIGN.md 에 '{s}' 칸이 없음")

    def test_values_match_tokens_css(self):
        bad = []
        for name, want in token_names(self.fm).items():
            have = self.css.get(name)
            if name in PENDING:
                if have is not None and norm(have) == norm(want):
                    bad.append(f"{name}: tokens.css 에 이미 들어감 → 시험의 PENDING 에서 빼기")
            elif have is None:
                bad.append(f"{name}: tokens.css 에 없음 (아직이면 PENDING 에)")
            elif norm(have) != norm(want):
                bad.append(f"{name}: DESIGN.md {want} ≠ tokens.css {have}")
        self.assertEqual(bad, [], "DESIGN.md 머리말과 tokens.css 가 어긋남\n" + "\n".join(bad))

    def test_pending_only_shrinks(self):
        names = set(token_names(self.fm)) | {t.get("token") for t in self.fm["typography"].values()}
        self.assertEqual(sorted(PENDING - names), [], "PENDING 에 DESIGN.md 에 없는 이름이 있음")

    def test_typography(self):
        for key, t in self.fm["typography"].items():
            self.assertIn(t.get("token"), TYPE_STEPS, f"글자 '{key}': 단계 이름(--t-sm~--t-3xl)만")
            if t["token"] in PENDING:
                self.assertNotIn(t["token"], self.css, f"글자 '{key}': {t['token']} 가 tokens.css 에 들어감 → PENDING 에서 빼기")
            else:
                self.assertIn(t["token"], self.css, f"글자 '{key}': tokens.css 에 {t['token']} 없음")
            px = float(re.match(r"([\d.]+)px", t["fontSize"]).group(1))
            self.assertGreaterEqual(px, 13, f"글자 '{key}' {px}px — 13px 아래 금지")

    def test_motion_targets(self):
        motion = self.fm["motion"]
        for k, v in motion.items():
            if k.startswith("dur-"):
                ms = int(re.fullmatch(r"(\d+)ms", v).group(1))
                self.assertTrue(100 <= ms <= 500, f"움직임 '{k}' {v} — 0.1~0.5초 안")
            elif k.startswith("ease-"):
                nums = [float(x) for x in re.fullmatch(r"cubic-bezier\(([^)]*)\)", v).group(1).split(",")]
                self.assertTrue(all(0 <= y <= 1 for y in nums[1::2]), f"움직임 '{k}' 튀는 곡선 {v}")
        self.assertLessEqual(int(motion["dur-exit"][:-2]), int(motion["dur-modal"][:-2]), "사라지기는 나타나기보다 짧게")

    def test_component_refs_resolve(self):
        bad = []
        for comp, props in self.fm["components"].items():
            for prop, val in props.items():
                for grp, key in re.findall(r"\{(\w+)\.([\w-]+)\}", str(val)):
                    if key not in self.fm.get(grp, {}):
                        bad.append(f"{comp}.{prop}: {{{grp}.{key}}}")
        self.assertEqual(bad, [], "부품이 가리키는 이름이 머리말에 없음\n" + "\n".join(bad))

    def test_text_contrast(self):
        colors = self.fm["colors"]
        ref = lambda v: re.fullmatch(r"\{colors\.([\w-]+)\}", str(v or ""))
        pairs = set(TEXT_PAIRS)
        comps = self.fm["components"]
        for name, props in comps.items():
            base = comps.get(name.rsplit("-", 1)[0], {}) if name not in STATEFUL else {}
            fg, bg = ref(props.get("textColor") or base.get("textColor")), ref(props.get("backgroundColor") or base.get("backgroundColor"))
            if fg and bg:
                pairs.add((fg.group(1), bg.group(1)))
        bad = [f"{fg} 위 {bg}: {contrast(colors[fg], colors[bg]):.2f}" for fg, bg in sorted(pairs)
               if contrast(colors[fg], colors[bg]) < 4.5]
        self.assertEqual(bad, [], "글자 대비 4.5:1 아래 (같은 빛깔의 진한 값으로)\n" + "\n".join(bad))

    def test_stateful_components_have_states(self):
        comps = self.fm["components"]
        for base in STATEFUL:
            self.assertIn(base, comps, f"부품 '{base}' 가 없음")
            states = [k for k in comps if k.startswith(base + "-") and k[len(base) + 1:] in ("hover", "on", "pressed", "disabled", "focus")]
            self.assertTrue(states, f"부품 '{base}': 상태 모양(-hover·-on·-disabled 등)을 함께 적기")


if __name__ == "__main__":
    unittest.main()
