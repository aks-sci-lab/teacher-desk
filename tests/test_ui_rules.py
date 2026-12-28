"""규칙 지킴이: 디자인 기준값(B1, 0.6.162)과 docs/UI-RULES.md 의 규칙이 다시 흩어지지 않게 지킨다.

- 기준값(글자·색·모서리·간격·그림자)은 web/css/tokens.css 한 곳에만.
- 화면 글자는 13px 아래로 쓰지 않음(종이 인쇄 pt·아이콘 글자 표시 줄은 예외).
- '줄이기만 하는 목록'(RATCHET): 아직 고치지 못한 옛 값의 수. 새로 늘리면 빨간불, 고쳐서 줄면 숫자를 낮춰 둔다.
  평가 작업대(evalwb.css)·AI 채팅창 안쪽(.dock*)은 그 기능 줄기가 고치는 중이라 이 목록으로만 묶어 둔다.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
CSS_DIR = WEB / "css"
TOKENS = CSS_DIR / "tokens.css"

# 아직 남은 옛 값(줄기만 해야 함). 파일 이름: 개수
RATCHET_HEX = {"brief.css": 5, "desk.css": 46, "docwin.css": 14, "evalwb.css": 30, "files.css": 3,
               "frame.css": 7, "hwpstart.css": 2, "messenger.css": 12}
RATCHET_RADIUS_PX = {"desk.css": 26, "frame.css": 1, "evalwb.css": 22}      # 5px 넘는 모서리를 숫자로 직접 쓴 곳(.dock* 안쪽·평가)
RATCHET_SMALL_FONT = {"desk.css": 2, "evalwb.css": 5}     # 13px 아래 글자(.dock* 안쪽·평가)
RATCHET_T_XS = {"desk.css": 28}                            # 예전 이름 --t-xs (.dock* 안쪽)
RATCHET_BROWSER_CONFIRM = 0                                # 브라우저 기본 확인 상자: 모두 앱 확인 창으로 바뀜(평가 V1 에서 마지막 6곳)
# 브라우저 기본 창(alert·prompt·confirm)은 tests/test_native_dialog_guard.py 가 지킴(web/js·web/exam/js·pass 0, 교육과정은 파일별 남은 수).
# 카드 한쪽에만 굵은 색 띠(3px 넘는 왼쪽·오른쪽 선, 안쪽 그림자 inset Npx 0 0). 회색 인용 줄(var(--line…))은 뺌.
# 선생님 12-09 "초승달 그림자처럼 보임" → 상태는 옅은 바탕·글자색으로.
RATCHET_SIDE_STRIPE = {"desk.css": 3, "editor.css": 1, "evalhome.css": 1}
# 겹침 순서(z-index) 숫자: 데스크 화면(web/css·web/js·web/index.html)이 지금 쓰는 35가지 밖의 새 숫자는 막음(뼈대 S5, 2026-12-10).
# 숫자가 제각각(1~1000000)이라 새 창이 어디에 겹칠지 몰랐음. 디자인 줄기(S4)가 층 몇 단계(기준값)로 줄이면 이 목록도 줄임.
Z_INDEX_KNOWN = {-1, 1, 2, 3, 4, 5, 6, 7, 8, 20, 30, 34, 35, 36, 40, 41, 42, 45, 46, 50, 55, 60, 61, 70, 75, 80, 90,
                 1000, 1001, 3000, 3100, 3200, 9999, 10000, 1000000}

ICON_MARK = "ui-rule: 아이콘 글자"


def css_files():
    return sorted(p for p in CSS_DIR.glob("*.css") if p.name != "tokens.css")


def strip_comments(text):
    return re.sub(r"/\*.*?\*/", "", text, flags=re.S)


def declarations(text):
    """(선택자, 선언 한 줄) 목록. 이름에 print 가 든 인쇄용 규칙은 뺀다."""
    out = []
    for m in re.finditer(r"([^{}]*)\{([^{}]*)\}", strip_comments(text)):
        sel = m.group(1).strip()
        if "print" in sel:
            continue
        for d in m.group(2).split(";"):
            if d.strip():
                out.append((sel, d.strip()))
    return out


def small_font_lines(path):
    """13px 아래 화면 글자: px 값, 0.87em 아래 em, calc(var(--fs) * 0.87 아래)."""
    bad = []
    for ln in path.read_text(encoding="utf-8").split("\n"):
        if ICON_MARK in ln:
            continue
        code = strip_comments(ln)
        for m in re.finditer(r"font-size:\s*([^;}]+)", code):
            v = m.group(1).strip()
            px = re.fullmatch(r"(\d+(?:\.\d+)?)px", v)
            em = re.fullmatch(r"0?\.(\d+)em", v)
            fs = re.fullmatch(r"calc\(var\(--fs\) \* 0\.(\d+)\)", v)
            if (px and float(px.group(1)) < 13) or (em and float("0." + em.group(1)) < 0.87) \
                    or (fs and float("0." + fs.group(1)) < 0.87):
                bad.append(ln.strip()[:120])
        for m in re.finditer(r"font:\s*(?:[a-z]+\s+|\d{3}\s+)*(\d+(?:\.\d+)?)px", code):   # font: 600 11px/1.4 …
            if float(m.group(1)) < 13:
                bad.append(ln.strip()[:120])
    return bad


class TokensFileTests(unittest.TestCase):
    def test_tokens_loaded_first(self):
        html = (WEB / "index.html").read_text(encoding="utf-8")
        links = re.findall(r'<link rel="stylesheet" href="css/([^"]+)"', html)
        self.assertEqual(links[0], "tokens.css", "기준값 파일을 가장 먼저 불러와야 함")
        on_disk = {p.name for p in CSS_DIR.glob("*.css")}
        self.assertEqual(set(links), on_disk, "web/css 의 CSS 파일은 모두 index.html 에서 불러옴")

    def test_only_tokens_defines_root(self):
        for p in css_files():
            self.assertNotRegex(strip_comments(p.read_text(encoding="utf-8")), r":root\b",
                                f"{p.name}: 기준값(:root)은 tokens.css 에만")

    def test_type_scale_five_steps_min_13(self):
        t = TOKENS.read_text(encoding="utf-8")
        self.assertIn("--t-min: 13px;", t)
        for name in ("--t-sm", "--t-md", "--t-lg", "--t-xl", "--t-2xl"):
            self.assertRegex(t, rf"{name}:\s*[^;]+;", name)
        self.assertRegex(t, r"--t-sm:\s*max\(var\(--t-min\)")       # 보조 글자도 13px 아래로 안 내려감
        self.assertIn("--base-fs: 15px;", t)
        self.assertRegex(t, r"@media \(min-width: 1700px\) \{ :root \{ --base-fs: 16px; \} \}")
        self.assertRegex(t, r"@media \(min-width: 2300px\) \{ :root \{ --base-fs: 18px; \} \}")
        self.assertIn("calc(var(--base-fs) * var(--font-scale))", t)   # 사용자 글자 크기 설정이 곱해짐

    def test_role_colors_and_shapes(self):
        t = TOKENS.read_text(encoding="utf-8")
        for name in ("--bg", "--surface", "--ink", "--muted", "--line", "--accent", "--ok", "--warn", "--danger", "--surface-head", "--bar", "--bar-ink", "--bar-line"):   # 12-08 왼쪽 막대·머리 줄 색 포함
            self.assertRegex(t, rf"{name}:\s*#[0-9a-f]{{6}};", name)
        self.assertRegex(t, r"--accent: #3467d2;")                      # 강조 파랑 하나 (B안, 12-17)
        self.assertRegex(t, r"--r-sm: 14px;")                           # B안 모서리 14 / 20 / 26
        self.assertRegex(t, r"--r-md: 20px;")
        self.assertRegex(t, r"--r-lg: 26px;")
        for n in range(1, 7):
            self.assertIn(f"--sp-{n}: {n * 4}px;", t)                    # 간격 4px 단위
        self.assertIn("--shadow-card:", t)
        self.assertIn("--shadow-float:", t)
        self.assertIn("--menu-w:", t)                                   # 다음 PR 왼쪽 세로 메뉴 자리

    def test_no_dark_mode(self):
        for p in [TOKENS, *css_files()]:
            self.assertNotIn("prefers-color-scheme: dark", p.read_text(encoding="utf-8"), p.name)


class RuleKeeperTests(unittest.TestCase):
    def test_no_text_under_13px(self):
        for p in css_files():
            bad = small_font_lines(p)
            self.assertLessEqual(len(bad), RATCHET_SMALL_FONT.get(p.name, 0),
                                 f"{p.name}: 13px 아래 글자는 var(--t-sm) 로\n" + "\n".join(bad))

    def test_no_small_font_in_js_inline_styles(self):
        for p in (WEB / "js").rglob("*.js"):
            for m in re.finditer(r"font-size:\s*(\d+(?:\.\d+)?)px", p.read_text(encoding="utf-8")):
                self.assertGreaterEqual(float(m.group(1)), 13, f"{p.relative_to(WEB)}: {m.group(0)}")

    def test_old_t_xs_not_growing(self):
        for p in css_files():
            n = p.read_text(encoding="utf-8").count("var(--t-xs")
            self.assertLessEqual(n, RATCHET_T_XS.get(p.name, 0), f"{p.name}: --t-xs 대신 --t-sm")

    def test_hex_colors_not_growing(self):
        for p in css_files():
            vals = [d for _, d in declarations(p.read_text(encoding="utf-8"))]
            n = sum(len(re.findall(r"#[0-9a-fA-F]{3,8}\b", d)) for d in vals)
            self.assertLessEqual(n, RATCHET_HEX.get(p.name, 0),
                                 f"{p.name}: 색은 tokens.css 의 역할 색(var(--accent) 등)으로")

    def test_radius_uses_tokens(self):
        for p in css_files():
            n = 0
            for _, d in declarations(p.read_text(encoding="utf-8")):
                m = re.fullmatch(r"border-radius:\s*(\d+)px", d)
                if m and int(m.group(1)) > 5:
                    n += 1
            self.assertLessEqual(n, RATCHET_RADIUS_PX.get(p.name, 0),
                                 f"{p.name}: 모서리는 var(--r-sm)·var(--r-lg)·var(--r-pill)")

    def test_browser_confirm_not_growing(self):
        n = sum(len(re.findall(r"(?<![\w.])confirm\(|window\.confirm\(", p.read_text(encoding="utf-8")))
                for p in (WEB / "js").rglob("*.js"))
        self.assertLessEqual(n, RATCHET_BROWSER_CONFIRM, "브라우저 기본 확인 상자 대신 앱 확인 팝업")

    def test_side_stripes_not_growing(self):
        pat = re.compile(r"border-(?:left|right)(?:-width)?:\s*(\d+)px[^;}]*|box-shadow:[^;}]*?inset\s+(-?\d+)px\s+0\s+0[^;}]*")
        for p in css_files():
            n = 0
            for m in pat.finditer(strip_comments(p.read_text(encoding="utf-8"))):
                width = abs(int(m.group(1) or m.group(2)))
                if width >= 3 and "var(--line" not in m.group(0):
                    n += 1
            self.assertLessEqual(n, RATCHET_SIDE_STRIPE.get(p.name, 0),
                                 f"{p.name}: 카드 한쪽 굵은 색 띠 대신 옅은 바탕(var(--accent-soft) 등)·글자색")

    def test_body_has_only_looks_at_direct_children(self):
        """body:has(안쪽 깊은 곳)은 글자 하나 칠 때마다 화면 전체를 훑음 → 문서를 여러 개 열수록 입력이 느려짐(2026-12-22). 바로 아래(>)만."""
        bad = []
        for p in sorted(CSS_DIR.glob("*.css")):
            for m in re.finditer(r"(?:body|html|:root|#app|#main|#editor)\b[^\s,{]*:has\(\s*([^{]*)", strip_comments(p.read_text(encoding="utf-8"))):
                arg = m.group(1).split("))")[0]
                if not arg.startswith(">") or re.search(r"[\w\])]\s+[#.\w\[]", arg.split(") ")[0]):
                    bad.append(f"{p.name}: {m.group(0).strip()}")
        self.assertEqual(bad, [], "body:has(> 바로 아래) 로 쓰거나, 열고 닫을 때 #app 에 클래스를 붙임")

    def test_z_index_no_new_numbers(self):
        """겹침 순서 숫자는 지금 쓰는 것 중에서 고름(새 숫자가 늘면 창끼리 겹치는 차례가 또 헝클어짐)."""
        pat = re.compile(r"z-index\s*:\s*['\"]?(-?\d+)|zIndex\s*[:=]\s*['\"]?(-?\d+)")
        files = [*sorted(CSS_DIR.glob("*.css")), WEB / "index.html",
                 *sorted(p for p in (WEB / "js").rglob("*") if p.suffix in (".js", ".mjs") and "vendor" not in p.parts)]
        bad = []
        for p in files:
            for m in pat.finditer(strip_comments(p.read_text(encoding="utf-8"))):
                if int(m.group(1) or m.group(2)) not in Z_INDEX_KNOWN:
                    bad.append(f"{p.relative_to(ROOT).as_posix()}: {m.group(0)}")
        self.assertEqual(bad, [], "겹침 순서(z-index)는 Z_INDEX_KNOWN 안의 숫자로(새 층이 꼭 필요하면 디자인 줄기와 맞춤)")

    def test_common_parts(self):
        # B2 공통 부품: 팝업 아래 단추 줄·앱 확인 창·빈 화면/오류/불러오는 중·날짜 이동·되돌리기 알림
        ui = (WEB / "js" / "ui.js").read_text(encoding="utf-8")
        for name in ("askConfirm", "emptyState", "errorState", "loadingState", "stepNav", "closeModals"):
            self.assertRegex(ui, rf"export function {name}\(", name)
        self.assertIn("foot = null", ui)                                 # modal({ foot })
        css = (CSS_DIR / "parts.css").read_text(encoding="utf-8")
        for sel in (".modal-foot", ".modal.small", ".btn.danger-fill", ".empty-state", ".step-nav", ".toast-act"):
            self.assertIn(sel, css)
        shell = (WEB / "js" / "shell.js").read_text(encoding="utf-8")
        self.assertIn("closeModals()", shell)                            # 메뉴를 바꾸면 팝업 닫기
        self.assertIn("setFoot:", shell)                                 # openPopup 양식도 아래 단추 줄

    def test_pass_forms_use_bottom_buttons(self):
        # 노트북 150% 에서 조퇴증·결석계 팝업 단추가 안 보이던 것 → 아래 단추 줄(tab.setFoot)
        for name in ("passes.js", "absence.js"):
            src = (WEB / "js" / "views" / name).read_text(encoding="utf-8")
            self.assertIn("tab.setFoot(", src, name)
            self.assertNotIn("pass-actions", src, name)

    def test_schedule_popups_use_b_parts(self):
        # 디자인 개편 P5: 학사 [시간표]·[달력]·[주간 계획] 큰 팝업은 전용 schedule.css + B안 칸 바꾸기(.seg)·선 아이콘
        css = (CSS_DIR / "schedule.css").read_text(encoding="utf-8")
        for sel in (".modal.sched-modal", ".sched-pane .seg", ".sched-nav", ".tt-wrap", ".cal", ".wk-col"):
            self.assertIn(sel, css, sel)
        for name in ("calendar.js", "week.js"):
            src = (WEB / "js" / "views" / name).read_text(encoding="utf-8")
            self.assertIn("el('div.seg'", src, name)
            self.assertNotIn("wk-toggle", src, name)
            self.assertIn("sched-modal", src, name)
        tt = (WEB / "js" / "views" / "timetable.js").read_text(encoding="utf-8")
        self.assertIn("sched-modal", tt)
        self.assertIn("foot: [", tt)


class MotionRuleTests(unittest.TestCase):
    """움직임과 손맛(2026-12-08, UI-RULES '움직임과 손맛'): 기준값은 tokens.css, 가속·튀는 곡선 없음, 동작 줄이기 지킴."""

    def test_motion_tokens(self):
        t = TOKENS.read_text(encoding="utf-8")
        for name in ("--ease-out", "--ease-in-out", "--ease-drawer", "--dur-press", "--dur-pop", "--dur-modal", "--dur-drawer"):
            self.assertIn(name + ":", t, name)
        for m in re.finditer(r"--dur-[a-z]+:\s*(\d+)ms", t):
            self.assertLessEqual(int(m.group(1)), 500, m.group(0))   # 화면 안 움직임은 0.5초 안 (12-18 선생님 'One UI' 움직임, DESIGN.md '움직임')

    def test_no_ease_in_or_bounce(self):
        for p in css_files():
            code = strip_comments(p.read_text(encoding="utf-8"))
            self.assertNotRegex(code, r"\bease-in\b(?!-)", f"{p.name}: 가속 곡선(ease-in) 대신 var(--ease-out)")
            for m in re.finditer(r"cubic-bezier\(([^)]*)\)", code):
                ys = [float(v) for v in m.group(1).split(",")[1::2]]
                self.assertTrue(all(0 <= y <= 1 for y in ys), f"{p.name}: 튀는 곡선 {m.group(0)}")

    def test_press_and_popup_respect_reduced_motion(self):
        parts = (CSS_DIR / "parts.css").read_text(encoding="utf-8")
        self.assertIn(".btn:active:not(:disabled) { scale: .97; }", parts)
        self.assertIn("motion-pop", parts)
        self.assertNotIn("motion-sheet", parts)   # 12-16 아래서 올라오는 팝업 없앰
        self.assertIn("prefers-reduced-motion: reduce", parts)



class HangulTextTests(unittest.TestCase):
    """한글 글자(디자인 개편 P1, 맨 위 DESIGN.md '글자'): 어절 단위 줄바꿈·숫자 같은 폭·못 씀/누름 모양 하나."""

    def test_body_breaks_between_words_and_fixes_digit_width(self):
        body = re.search(r"\nbody \{(.*?)\n\}", strip_comments((CSS_DIR / "desk.css").read_text(encoding="utf-8")), re.S).group(1)
        for decl in ("word-break: keep-all;", "overflow-wrap: anywhere;", "font-variant-numeric: tabular-nums;"):
            self.assertIn(decl, body)
        self.assertRegex((CSS_DIR / "desk.css").read_text(encoding="utf-8"), r"\np \{ line-height: 1\.5; \}")

    def test_no_syllable_breaking_in_korean_text(self):
        # word-break: break-word·normal 은 몸통의 keep-all 을 풀어 '붙습/니다' 처럼 낱말 중간에서 끊음 → overflow-wrap: anywhere 로.
        # break-all 은 파일 이름·주소·코드처럼 한글 글이 아닌 칸만(아래 목록). 새로 쓰려면 여기에 까닭과 함께 더함.
        allowed_break_all = {".linkbox", ".md-where code", ".wf-line b", ".fx-name-tip-main", ".file-drop-picked",
                             ".center-busy b", ".fx-tile-name", ".ev-bigqr-url", ".ev-slip-url"}
        bad = []
        for p in css_files():
            for sel, decl in declarations(p.read_text(encoding="utf-8")):
                if re.search(r"word-break:\s*(break-word|normal)", decl):
                    bad.append(f"{p.name}: {sel} {{ {decl} }}")
                elif re.search(r"word-break:\s*break-all", decl) and sel not in allowed_break_all:
                    bad.append(f"{p.name}: {sel} {{ {decl} }} (break-all 은 파일 이름·주소만)")
        self.assertEqual(bad, [], "한글 낱말 중간에서 줄이 끊기는 규칙\n" + "\n".join(bad))

    def test_hangul_editor_keeps_measured_digits(self):
        parts = (CSS_DIR / "parts.css").read_text(encoding="utf-8")
        self.assertIn(".hwp-wrap, .hwp-page, .hwp-compose { font-variant-numeric: normal; }", parts)

    def test_one_disabled_and_pressed_look(self):
        desk = (CSS_DIR / "desk.css").read_text(encoding="utf-8")
        self.assertIn(".btn:disabled, .icon-btn:disabled { opacity: .45; cursor: default; }", desk)
        parts = (CSS_DIR / "parts.css").read_text(encoding="utf-8")
        self.assertIn(".icon-btn:active:not(:disabled) { scale: .97; }", parts)


def rules_for(selector):
    """선택자가 정확히 selector 인 규칙(쉼표 묶음 포함)의 선언 목록 — 모든 CSS 파일에서."""
    out = []
    for p in css_files():
        for sel, d in declarations(p.read_text(encoding="utf-8")):
            if selector in [s.strip() for s in sel.split(",")]:
                out.append((p.name, d))
    return out


class DepthLayerTests(unittest.TestCase):
    """깊이와 겹침 층(디자인 개편 P2, 맨 위 DESIGN.md '높낮이'): 다른 일 = 밝은 막 + 흐림(그림자 없음),
    이어지는 것 = 그림자 하나(--shadow-float, 막 없음). 층은 두 겹까지(ui.js restack)."""

    FLOATERS = (".dw", "#mpop.msgr", ".mn-card", ".toast", ".pop-card", ".ctx-menu", ".fx-pop", ".wg-pop",
                ".brief-pop", ".center-busy", ".lm-fly", ".att-menu")

    def test_other_task_dims_with_light_scrim_and_blur(self):
        for sel in (".modal-back", ".update-overlay"):
            decls = [d for _, d in rules_for(sel)]
            self.assertIn("background: var(--scrim)", decls, sel)
            self.assertIn("backdrop-filter: blur(var(--scrim-blur))", decls, sel)
            self.assertFalse([d for d in decls if re.match(r"background:\s*rgba\(\s*(1[0-9]|2[0-9]|0)\s*,", d)],
                             f"{sel}: 어두운 막은 쓰지 않음(밝은 화면)")
        parts = (CSS_DIR / "parts.css").read_text(encoding="utf-8")
        self.assertIn("prefers-reduced-transparency: reduce", parts)   # 투명 효과를 끈 PC: 흐림 없이

    def test_dialog_has_no_shadow(self):
        for sel in (".modal", ".update-box", ".single-box"):
            shadows = [d for _, d in rules_for(sel) if d.startswith("box-shadow")]
            self.assertTrue(shadows and all(d == "box-shadow: none" for d in shadows), f"{sel}: {shadows}")
        for p in css_files():
            for sel, d in declarations(p.read_text(encoding="utf-8")):
                if sel == ".modal-back.ed-peek > .modal" and d == "box-shadow: var(--shadow-float)":
                    continue   # 뒤 문서를 보며 고르는 편집기 창: 막·흐림이 없으니 그림자 하나(이어지는 것)
                if d.startswith("box-shadow") and d != "box-shadow: none" and re.search(r"(^|[\s,])\.modal(\.[a-z-]+)*(:[a-z-]+)?($|[\s,])", sel):
                    self.fail(f"{p.name}: {sel} — 가운데 팝업에 그림자 없음(막 + 흐림과 같이 쓰지 않음)")

    def test_related_floaters_use_one_float_shadow(self):
        for sel in self.FLOATERS:
            shadows = [(f, d) for f, d in rules_for(sel) if d.startswith("box-shadow")]
            self.assertTrue(shadows, f"{sel}: 그림자 규칙을 못 찾음")
            for f, d in shadows:
                self.assertEqual(d, "box-shadow: var(--shadow-float)", f"{f} {sel}: 떠 있는 것은 그림자 하나")

    def test_two_layers_at_most(self):
        ui = (WEB / "js" / "ui.js").read_text(encoding="utf-8")
        self.assertIn("function restack()", ui)
        self.assertIn("button.btn.small.modal-up", ui)
        parts = (CSS_DIR / "parts.css").read_text(encoding="utf-8")
        self.assertIn(".modal-back.under { visibility: hidden; }", parts)
        shell = (WEB / "js" / "shell.js").read_text(encoding="utf-8")
        self.assertIn("open.front();", shell)

    def test_toasts_bottom_centre_not_over_main_button(self):
        decls = [d for _, d in rules_for("#toasts")]
        self.assertIn("translate: -50% 0", decls)
        self.assertFalse([d for d in decls if d.startswith("right:")], "알림은 가운데 아래(오른쪽 끝 주 단추를 덮지 않게)")


# 단추 이모지 → 선 아이콘(디자인 개편 P3, 맨 위 DESIGN.md '해도 되는 것'). 아직 다른 줄기가 고칠 화면은 뒤로 미룸:
# 쪽지 창·메신저(받은 자료 줄기 A2·A4 뒤), AI 채팅창 안쪽, 평가·시험(평가 줄기), 수신함·브리핑(받은 자료·P4),
# 문서 창(A4 공문 창), 한글 편집기 안쪽(이미 선 아이콘 막대). (달력·주간은 P5 에서 선 아이콘으로 바꿔 이 목록에서 뺌)
ICON_LATER = re.compile(r"web/js/(views/(messenger|msg[a-z-]*|evalwb[a-z-]*|evalhome|evaldash|evalplan[a-z-]*|evalseteuk|evalcloud"
                        r"|exam[a-z-]*|inbox|today-[a-z-]+|today)\.js|aidock[a-z-]*\.js|msgdock\.js|msgnotify\.js"
                        r"|sendbar\.js|docwin\.js|hwp/)")
# 그림 문자(이모지). ✓ ✕ 같은 글자 표시는 뺌
PICTO = "[\U0001F000-\U0001FAFF\u2600-\u26FF\u2700-\u2712\u2714\u2716-\u27BF\u2B50\u23F0-\u23FF\u2630\u25A6]"


class LineIconTests(unittest.TestCase):
    """단추·메뉴는 선 아이콘 + 하는 일 이름, 창·작은 창 제목은 글자만(디자인 개편 P3). 내용 표시(파일 종류·폴더 이름 앞 📁·출처 표시)는 남김."""

    def js_files(self):
        for p in sorted((WEB / "js").rglob("*.js")):
            rel = p.relative_to(ROOT).as_posix()
            if not ICON_LATER.search(rel):
                yield rel, p.read_text(encoding="utf-8").split("\n")

    def test_buttons_use_line_icons_not_emoji(self):
        bad = []
        for rel, lines in self.js_files():
            for i, ln in enumerate(lines, 1):
                if ln.strip().startswith("//"):
                    continue
                m = re.search(r"el\(['`]button", ln)
                if not m:
                    continue
                for lit in re.finditer(r"""(['`])%s""" % PICTO, ln[m.start():]):
                    before = ln[m.start():][:lit.start()]
                    if re.search(r"(title|aria-label'?)\s*:\s*$", before):
                        continue   # 말풍선 글은 그대로
                    bad.append(f"{rel}:{i}")
        self.assertEqual(bad, [], "단추 글 앞 이모지 대신 icon('이름') — web/js/icons.js")

    def test_tile_icons_are_line_icons(self):
        # 큰 단추(문서 작성 '새로 시작' 칸 같은)의 그림 칸 `span.ico` 과 xxxTile('그림', ...) 도구도 선 아이콘
        bad = []
        for rel, lines in self.js_files():
            for i, ln in enumerate(lines, 1):
                if not ln.strip().startswith("//") and re.search(r"(el\(['`]span\.ico['`],\s*|Tile\()['`]%s" % PICTO, ln):
                    bad.append(f"{rel}:{i}")
        self.assertEqual(bad, [], "큰 단추 그림 칸도 icon('이름')")

    def test_window_titles_are_text_only(self):
        bad = []
        for rel, lines in self.js_files():
            for i, ln in enumerate(lines, 1):
                if re.search(r"(modal\(\{|openPopover\([^,]+,)\s*\{?\s*title:\s*['`]%s|suggestTitle:\s*['`]%s" % (PICTO, PICTO), ln):
                    bad.append(f"{rel}:{i}")
        self.assertEqual(bad, [], "팝업·작은 창 제목은 글자만")

    def test_new_line_icons(self):
        icons = (WEB / "js" / "icons.js").read_text(encoding="utf-8")
        for name in ("tidy", "list", "grid", "pc", "clip", "link", "paste"):
            self.assertRegex(icons, r"\n    %s: '" % name, name)

# 12-25 규칙 검토: 이름을 하나로 바꾼 옛 낱말 (docs/UI-RULES.md '업무 흐름 규칙' 2). 화면에 보이는 글에 다시 쓰지 않음.
OLD_WORDS = {"수신함": "받은 자료", "달력에 넣기": "넣기", "달력에 등록": "넣기", "쪽지로 문서 만들기": "문서 만들기", "폴더 열기": "폴더에서 보기"}


def code_without_comments(text):
    """JS 에서 글(따옴표·백틱)은 두고 주석만 지움. 줄 수는 그대로."""
    pat = r"""('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|/\*.*?\*/|(?<![:\\/])//[^\n]*"""
    return re.sub(pat, lambda m: m.group(1) or re.sub(r"[^\n]", "", m.group(0)), text, flags=re.S)


class OldWordTests(unittest.TestCase):
    def test_old_words_do_not_come_back(self):
        bad = []
        files = [WEB / "index.html", *sorted(p for p in (WEB / "js").rglob("*.js") if "vendor" not in p.parts)]
        for p in files:
            for i, ln in enumerate(code_without_comments(p.read_text(encoding="utf-8")).splitlines(), 1):
                bad += [f"{p.relative_to(ROOT).as_posix()}:{i} '{old}' → '{new}'" for old, new in OLD_WORDS.items() if old in ln]
        self.assertEqual(bad, [], "옛 낱말 대신 새 이름으로 (UI-RULES '업무 흐름 규칙' 2)")

    def test_comments_are_not_checked(self):
        self.assertEqual(code_without_comments("a('수신함'); // 수신함\n/* 수신함 */b"), "a('수신함'); \nb")


if __name__ == "__main__":
    unittest.main()
