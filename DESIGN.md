---
version: alpha
name: 업무 데스크 B안 (갤럭시 One UI 다듬기 + One UI 움직임·깊이)
description: 선생님이 2026-12-17 고른 B안과 12-18 고른 One UI 개편(움직임 One UI·큰 제목 36px)의 모양 기준. 아주 둥근 흰 칸을 여백으로 나누고, 고른 것은 옅은 파랑 알약으로 보이며, 새 일은 뒤 화면을 흐리게 가린다. 아래 값이 web/css/tokens.css 에 들어갈 목표값이다.
colors:
  bg: "#f2f3f6"
  surface: "#ffffff"
  surface-2: "#f4f5f8"
  surface-head: "#ffffff"
  fill: "#e9eaee"
  ink: "#141414"
  muted: "#696969"
  line: "#ebebee"
  line-strong: "#dcdce1"
  accent: "#3467d2"
  accent-soft: "#e8efff"
  accent-ink: "#ffffff"
  ok: "#1a7d4f"
  ok-soft: "#e3f5ec"
  warn: "#ad5800"
  warn-soft: "#fff1df"
  danger: "#cc3235"
  danger-soft: "#ffecec"
  bar: "#f2f3f6"
  bar-ink: "#141414"
  bar-line: "#e3e4e8"
  status: "#ffffff"
  status-ink: "#696969"
  status-ok: "#1a7d4f"
  avatar: "#dfe8ff"
  avatar-ink: "#2f5fd0"
  avatar-warm: "#ffe9d2"
  avatar-warm-ink: "#ae5009"
  avatar-read: "#eceef2"
  avatar-read-ink: "#686c74"
typography:
  title-page:
    token: --t-3xl
    fontFamily: Pretendard
    fontSize: 36px
    fontWeight: 800
    lineHeight: 1.3
    letterSpacing: -0.02em
  title-pane:
    token: --t-xl
    fontFamily: Pretendard
    fontSize: 21px
    fontWeight: 800
    lineHeight: 1.3
  title-card:
    token: --t-lg
    fontFamily: Pretendard
    fontSize: 17px
    fontWeight: 800
    lineHeight: 1.3
  body:
    token: --t-md
    fontFamily: Pretendard
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.5
  label:
    token: --t-md
    fontFamily: Pretendard
    fontSize: 15px
    fontWeight: 700
    lineHeight: 1.3
  meta:
    token: --t-sm
    fontFamily: Pretendard
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.4
rounded:
  sm: 14px
  md: 20px
  lg: 26px
  pill: 999px
spacing:
  sp-1: 4px
  sp-2: 8px
  sp-3: 12px
  sp-4: 16px
  sp-5: 20px
  sp-6: 24px
shadow:
  card: none
  float: 0 10px 36px rgba(20, 20, 40, .12)
  focus-ring: 0 0 0 3px rgba(52, 103, 210, .35)
depth:
  scrim: "rgba(242, 243, 246, .55)"
  scrim-blur: 14px
motion:
  ease-base: "cubic-bezier(.22, .25, 0, 1)"
  ease-exit: "cubic-bezier(.4, 0, 1, 1)"
  dur-press: 120ms
  dur-pop: 200ms
  dur-modal: 300ms
  dur-exit: 250ms
  dur-fold: 300ms
  dur-drawer: 400ms
  dur-nav: 400ms
  dur-rise: 450ms
  rise-step: 50ms
components:
  button:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: 0 16px
    height: 36px
  button-hover:
    backgroundColor: "{colors.line-strong}"
  button-pressed:
    transform: scale(.97)
  button-disabled:
    opacity: .45
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
  button-primary-hover:
    opacity: .9
  button-primary-disabled:
    opacity: .45
  seg:
    backgroundColor: "{colors.fill}"
    rounded: "{rounded.pill}"
    padding: 3px
  seg-item:
    textColor: "{colors.muted}"
    rounded: "{rounded.pill}"
    padding: 6px 16px
  seg-item-hover:
    textColor: "{colors.ink}"
  seg-item-on:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    fontWeight: 700
  chip:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: 4px 12px
  chip-hover:
    backgroundColor: "{colors.line-strong}"
  chip-on:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
  count:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent}"
    rounded: "{rounded.pill}"
    fontWeight: 800
  dday:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    rounded: "{rounded.pill}"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    shadow: "{shadow.card}"
  card-head:
    typography: "{typography.title-card}"
    padding: 16px 20px 8px
  avatar:
    backgroundColor: "{colors.avatar}"
    textColor: "{colors.avatar-ink}"
    rounded: "{rounded.pill}"
  avatar-warm:
    backgroundColor: "{colors.avatar-warm}"
    textColor: "{colors.avatar-warm-ink}"
  avatar-read:
    backgroundColor: "{colors.avatar-read}"
    textColor: "{colors.avatar-read-ink}"
  unread-dot:
    backgroundColor: "{colors.accent}"
    size: 8px
  nav-rail:
    backgroundColor: "{colors.bar}"
    width: 88px
  menu-item:
    textColor: "{colors.bar-ink}"
    typography: "{typography.meta}"
    rounded: "{rounded.pill}"
    height: 64px
    indicator: 56px x 32px
  menu-item-hover:
    backgroundColor: "{colors.fill}"
  menu-item-on:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent}"
    fontWeight: 800
  input:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
  input-focus:
    shadow: "{shadow.focus-ring}"
  input-disabled:
    opacity: .45
  window:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    shadow: "{shadow.float}"
  dialog:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    shadow: none
    backdrop: "{depth.scrim}"
    backdropBlur: "{depth.scrim-blur}"
  side-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    shadow: "{shadow.float}"
    width: 400px
  window-head:
    backgroundColor: "{colors.surface}"
    typography: "{typography.title-card}"
    height: 52px
  bubble:
    backgroundColor: "{colors.surface-2}"
    rounded: "{rounded.md}"
  today-lesson:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
  today-lesson-on:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
  today-must:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
  page-head:
    typography: "{typography.title-page}"
    height: 112px
  page-head-collapsed:
    typography: "{typography.title-card}"
    height: 60px
  status-bar:
    backgroundColor: "{colors.status}"
    textColor: "{colors.status-ink}"
    height: 26px
---

# 업무 데스크 모양 설명서 — B안 (갤럭시 One UI 다듬기) + One UI 개편

선생님이 2026-12-17 두 번째 시안에서 **B안**을 고르셨고("B안"), 이어서 One UI 처럼 화면을 다시 짠 눌러 보는 시안을 보시고 "전체적인 레이아웃은 마음에 들어" → 12-18 **이대로 계속·움직임 One UI·큰 제목 36px·색 조금 진하게**를 고르셨습니다. 이 파일은 그 모양을 다른 AI·사람이 똑같이 그릴 수 있게 적은 **모양 기준 한 장**입니다.
양식은 구글 Stitch 의 `DESIGN.md`(awesome-design-md 모음과 같은 꼴)를 따랐습니다. 맨 위 머리말은 기계가 읽는 값, 아래는 왜 그렇게 하는지입니다.

- **값의 원본은 여전히 `web/css/tokens.css`** 입니다. 위 값은 *목표값*이고, P4 에서 `tokens.css` 를 이 값으로 바꿉니다. `tests/test_design_md.py` 가 두 곳이 어긋나지 않게 지킵니다(아직 안 옮긴 값은 그 시험의 `PENDING` 목록에 있고, 옮기면 목록에서 뺍니다).
- 규칙(글자 5단계·13px 아래 없음·공통 부품·움직임)은 `docs/UI-RULES.md`, 정해진 것·거절된 시안은 `docs/DESIGN-HANDOFF.md`, 기능별 설계 이유는 `docs/DESIGN.md` 입니다. 이 파일은 **겉모양만** 다룹니다. 새 기능 설계 결정은 여기가 아니라 `docs/DESIGN.md` 맨 아래에 적습니다.
- 시안 그림·덧씌우기 도구: `docs/mockups/design-b/`. 시안 페이지: 1차 https://claude.ai/artifact/TvtNUJMixPJ7UahcgW6hYr · 2차(A·B) https://claude.ai/artifact/7cJwfU2fgk9NHMJJkdrgpK · 개편 계획 https://claude.ai/artifact/Hqg9uajTPH7YGM8ygdgWgx
- **3차 눌러 보는 시안(One UI 개편, 기준)**: https://claude.ai/artifact/GsaBbqwRjGzAKRewccQe9G — 업무 데스크(브리핑·학사·메신저)·전자칠판 QR 열기·학생 휴대폰 설문·학생 태블릿 수행평가. 배치·움직임·깊이는 이 시안이 기준이고, 아래 값은 이 시안과 같습니다.

## 개요

갤럭시 One UI 7 의 설정·연락처 앱 느낌을 업무 데스크에 맞게 다듬은 모양입니다.

- **바탕은 옅은 회색, 칸은 아주 둥근 흰 판(26px).** 칸과 칸은 선이나 그림자가 아니라 **여백(16px)** 으로 나눕니다.
- **고른 것은 옅은 파랑 알약 + 파란 굵은 글자** 한 가지로 보입니다(왼쪽 메뉴·설정 목록).
- **화면 맨 위에는 큰 제목 36px**(One UI 의 큰 머리, 보는 자리). 아래로 굴리면 작아집니다. 그 아래가 누르는 자리.
- **왼쪽 메뉴는 아이콘 세로 막대(88px)**, 고른 메뉴는 아이콘 뒤 옅은 파랑 알약이 미끄러져 옮겨 갑니다.
- **움직임과 깊이는 One UI 처럼**: 부드럽게 미끄러지고 떠오르며(0.1~0.5초), 같은 일은 그림자만, 새 일은 뒤 화면을 흐리고 밝게 가립니다(아래 '높낮이'·'움직임').
- 단추는 회색 알약, 주 단추만 파란 알약. 숫자 배지는 옅은 파랑, 마감(D-day)은 옅은 빨강.
- 다크 모드 없음, 강조색은 파랑 하나.

선생님 말씀: "전체 레이아웃은 그대로 두는거야? 그리고 시각적인 요소도 조금 더 고급스럽게 하고싶어"(12-17) → 배치는 '브리핑 + 제목 줄', 기준 앱은 Apple·갤럭시, 색은 "기준 앱 색을 따라" → 두 안 가운데 **B안**. 이어서 "모션 애니메이션도 넣고 싶어", "화면을 전면 개편해도 되 / 원ui가 추구하는 방향과 비슷하게 만들어봐", 삼성 One UI '깊이' 안내를 열어 적용 → "전체적인 레이아웃은 마음에 들어" → 12-18 고름: 이대로 계속 · 움직임 One UI · 큰 제목 36px · 색 조금 진하게.

## 색

| 역할 | 이름 | 값 | 쓰는 곳 |
|---|---|---|---|
| 바탕 | `bg` | #f2f3f6 | 앱 바탕·왼쪽 메뉴 막대·메신저 칸 바탕 |
| 판 | `surface` | #ffffff | 칸·창·오늘 띠 카드·아래 상태 줄 |
| 옅은 칸 | `surface-2` | #f4f5f8 | 입력 칸·말풍선 |
| 채운 회색 | `fill` | #e9eaee | 보통 단추·칩·칸 바꾸기 홈 (새 이름) |
| 글 / 흐린 글 | `ink` / `muted` | #141414 / #696969 | |
| 줄 / 진한 줄 | `line` / `line-strong` | #ebebee / #dcdce1 | 줄은 꼭 필요할 때만(목록 줄 사이) |
| 강조 | `accent` · `accent-soft` · `accent-ink` | #3467d2 · #e8efff · #fff | 고른 것·주 단추·지금 수업·안 읽음 점 |
| 잘됨 · 주의 · 위험 | `ok` · `warn` · `danger` (+ `-soft`) | #1a7d4f · #ad5800 · #cc3235 | 상태 글자·배지 |
| 얼굴 | `avatar*` | 파랑 #dfe8ff/#2f5fd0 · 에듀파인 #ffe9d2/#ae5009 · 읽음 #eceef2/#686c74 | 받은 자료·메신저 줄 앞 동그라미 |

- **바뀌는 것**: 바탕이 푸른 회색(#e9eef4) → 중립 회색, 강조가 #1767db → 갤럭시 파랑 쪽 #3467d2, 왼쪽 막대가 회청색 → 바탕과 같은 색(선 없음), **아래 상태 줄이 파란 줄 → 흰 줄 + 흐린 글자**(12-08 D1 결정을 B안이 바꿈), 칸 머리 줄의 옅은 띠(`surface-head`)가 없어짐(흰색).
- **글자 대비 4.5:1**(`docs/UI-RULES.md`): 시안 색 가운데 글자로 쓰는 것은 같은 빛깔에서 가장 가까운 진한 값으로 맞췄습니다 — 강조 #3e7bfa → #3467d2(흰 글자 5.2 · 옅은 파랑 위 4.5), 흐린 글 #737373 → #696969(회색 단추 위 4.6), 위험 #e5383b → #cc3235, 주의 #c06200 → #ad5800, 잘됨 #1e8e5a → #1a7d4f, 얼굴 글자 둘. 시안 그림(`docs/mockups/design-b/`)은 고치기 전 색입니다. `tests/test_design_md.py` 가 부품의 글자·바탕 쌍을 잽니다.
- 분류 색(`--c-*`)·출석부 색(`--reg-*`)은 그대로 둡니다.

## 글자

글꼴은 Pretendard. **13px 아래 없음은 그대로**, 글자 단계는 5단계에 **화면 큰 제목용 6단계째 `--t-3xl`(36px)** 를 더합니다(12-18 선생님 "36px". `tokens.css` 에는 P4 에서 더함).

| 쓰임 | 단계 | 노트북 기준 | 굵기 | 줄 간격 |
|---|---|---|---|---|
| 화면 큰 제목·오늘 날짜 | ⑥ `--t-3xl` | 36px | 800 | 1.3 (글자 사이 -0.02em) |
| 큰 숫자(현황) | ⑤ `--t-2xl` | 28px | 800 | 1.3 |
| 메신저 칸 머리·창 큰 제목 | ④ `--t-xl` | 21px | 800 | 1.3 |
| 칸 제목·창 머리 | ③ `--t-lg` | 17px | 800 | 1.3 |
| 본문 | ② `--t-md` | 15px | 400 | 1.5 |
| 단추·이름 | ② `--t-md` | 15px | 700 | 1.3 |
| 날짜·출처·상태 | ① `--t-sm` | 13px | 600 | 1.4 |

- 화면 큰 제목은 36px(12-18 선생님 고름). 아래로 굴리면 ③ 17px 로 작아지고 설명 줄이 접힙니다(머리 112px → 60px). 칸 제목은 시안의 19px 대신 가장 가까운 ③ 17px(굵기 800).
- **한글 줄바꿈**(P1 에서 넣음): 앱 전체 `word-break: keep-all` + `overflow-wrap: anywhere`(낱말 중간에서 끊지 않음, 칸보다 긴 파일 이름·주소만 끊김. `break-word` 대신 `anywhere` 라 좁은 칸·표가 지금보다 넓어지지 않음). `word-break: break-word`·`normal` 은 쓰지 않고, `break-all` 은 파일 이름·주소·코드 칸만.
- **숫자**(P1): 앱 전체 `font-variant-numeric: tabular-nums`(시각·날짜·개수·D-day·교시 자릿수가 흔들리지 않게). 글자 너비를 직접 재서 그리는 한글 문서 편집기(`.hwp-*`)만 빼기.
- 줄 간격(P1): 제목 1.3 · 글 문단(`p`) 1.5 · 목록·표 줄은 몸통 1.42(선생님 12-01 "여백을 좀 더 줄이면") · 긴 글 읽기(받은 자료 본문·AI 글) 1.6. 출석부 표처럼 빽빽한 표도 1.3 아래로 내리지 않음.

## 배치

- **틀(3차 시안)**: 왼쪽 **아이콘 메뉴 막대 88px**(아이콘 위, 이름 13px 아래 · 브리핑·학사·메신저·문서 작성·업무 폴더·평가·교육과정·설정) · 가운데 화면(큰 제목 머리 + 칸 판) · 필요할 때 오른쪽에서 들어오는 **옆 칸 400px**(지금 수업 자세히·받은 자료 자세히·일정 쓰기, 아래에 [취소]·[저장] 같은 단추 줄). 하위 화면 대신 팝업·옆 칸(선생님 원칙).
- **메신저**는 시안에서 메뉴의 한 화면(왼쪽 쪽지 목록 340px + 고르면 옆에서 들어오는 내용 칸)입니다. 지금 앱의 왼쪽 메신저 칸·오른쪽 AI 칸·위쪽 탭(열린 창 모음)·아래 상태 줄은 **지금 자리 그대로**입니다(12-21 선생님 P4 시안 '가 지금 자리 그대로' 고름 — 오른쪽 옆 칸 하나·아래 작업 줄 안은 고르지 않음). 모양만 B안: 메신저 칸은 바탕색 칸·큰 머리(④), 상태 줄은 흰 줄.
- **브리핑 = 오늘 띠 + 칸 판**
  - 오늘 띠(맨 위, 판 없이 바탕 위에): 왼쪽에 큰 날짜(요일은 흐리게)와 요약 한 줄, 오른쪽 끝에 브리핑 단추들. 아랫줄에 오늘 수업 카드(지금 수업은 파랗게 채움)와 '오늘 꼭' 카드.
  - 칸 판: 칸 사이 16px, **화면 높이를 꽉 채움**(줄 높이를 화면에 맞춰 나눔, 빈 바닥 없음).
- **다른 화면 = 큰 제목 줄**: 화면 맨 위에 큰 제목 + 흐린 설명 한 줄(보는 자리), 오른쪽 끝에 칸 바꾸기·작은 단추, 그 아래 내용(누르는 자리). 설정 왼쪽 목록은 흰 판(26px) 안 알약 목록.
- **학생 화면**(3차 시안): 전자칠판은 멀리서 보므로 글자 21~40px·단추는 오른쪽 세로(서서 손 닿는 쪽), 학생 휴대폰은 위 보는 자리·아래 누르는 자리, 학생 태블릿은 왼쪽 문항 목록을 늘 보이게. 휴대폰 제출 확인을 아래에서 올라오는 창으로 할지(데스크는 12-16 없앰)는 학생 페이지 일을 할 때 여쭙니다.
- 기준 화면 두 개: **24인치 FHD 1920×1080**, **노트북 150% 1280×640**. 가로 굴림막대 없이.

## 높낮이

- **칸에는 그림자도 테두리도 없음**(`shadow.card: none`). 흰 판과 회색 바탕의 차이 + 여백만으로 나눕니다.
- 깊이는 삼성 One UI '깊이' 안내의 원칙을 따르고 값은 우리가 정했습니다. **같은 일이 이어지면 그림자만, 다른 일이면 흐림 + 밝은 막. 둘을 같이 쓰지 않습니다.**
  - **이어지는 것**(지금 하던 일 위에 뜨는 것: 옆 칸·작은 메뉴·쪽지 창·업무 폴더 창·문서 창·알림): 옅은 그림자 하나 `shadow.float`, 뒤 화면은 그대로. 알림(토스트)은 일하는 칸 **가운데 아래** — 오른쪽 끝 주 단추·왼쪽 아래 새 쪽지 카드를 덮지 않게(P2).
  - **다른 일**(새로 받기 진행·확인 창·만들기·고르기 팝업): 뒤 화면을 `depth.scrim`(밝은 회색 55%) + 흐림 `depth.scrim-blur` 14px 로 덮고, 가운데 창(`dialog`)은 **그림자 없음**. 어두운 막은 쓰지 않습니다(밝은 화면).
  - 흐림을 못 쓰거나 윈도우 '투명 효과'를 끈 PC 는 흐림 없이 진한 밝은 막(`parts.css` '깊이'). 학교 PC 속도는 `docs/PC-CHECKS.md` 로 확인.
- 층은 두 겹까지(P2, `ui.js` `restack`): 보이는 것은 창 하나 + 그 위 작은 창(확인 창·짧은 양식). 창 위에서 다른 창을 열면 아래 창은 닫지 않고 숨기고(쓰던 글 그대로), 위 창 머리 왼쪽에 **[‹ 아래 창 이름]** — 누르거나 Esc 로 돌아감. 작은 메뉴(`popover`)는 창 위에 떠도 그림자만.
- 키보드 초점은 `shadow.focus-ring`(파란 3px 테두리) 하나.

## 움직임

12-18 선생님이 **One UI** 를 고르셨습니다(12-08 '자주 보는 것은 움직이지 않는다'를 바꿈). 값은 머리말 `motion`, 3차 시안의 'One UI' 움직임과 같습니다.

- **곡선 하나**: 나타나기·자리 옮기기·옆 칸은 모두 One UI 기본 곡선 `ease-base`(.22, .25, 0, 1). 사라질 때만 가속 `ease-exit` 로 짧게(`dur-exit` 250ms). 투명도는 일정하게(linear). 튀는 곡선 없음.
- **길이 0.1~0.5초**: 누름 120ms · 작은 메뉴 200ms · 가운데 창 300ms(.96 에서 커짐) · 큰 제목 작아짐·줄 접힘 300ms · 옆 칸·메뉴 알약 400ms · 칸 떠오름 450ms(칸마다 50ms 씩 차례로).
- **움직이는 것**: 메뉴를 바꾸면 알약이 미끄러짐 · 화면을 열면 칸이 차례로 떠오름 · 할 일 체크가 그려지고 끝낸 줄이 접힘 · 굴리면 큰 제목이 작아짐 · 옆 칸·쪽지 내용이 옆에서 들어옴 · 새 일 창은 뒤가 흐려지며 가운데서 커짐. 전자칠판 잠금 → 수업 화면은 잠금 화면이 커지며 사라짐.
- **그래도 안 움직이는 것**: 브리핑 1분마다 새로 그리기(떠오름은 화면을 열 때만), 목록 굴리기, 찾기 결과, 글자 입력. 꾸밈용 반짝임·깜빡이는 점·흐르는 글도 없음.
- **일을 막지 않음**: 움직이는 동안에도 바로 누를 수 있고, 다시 누르면 중간에서 방향을 바꿈(`transition`). 글자가 바뀔 때는 옛 글자가 다 사라진 뒤 새 글자.
- **가볍게·동작 줄이기**: `transform`·`opacity` 만 움직이고(큰 제목 작아짐도 `scale`), 윈도우 '애니메이션 효과 끄기'(`prefers-reduced-motion`)면 모두 끔.
- P4 에서 `tokens.css` 의 `--ease-*`·`--dur-*`, `docs/UI-RULES.md` '움직임과 손맛', `tests/test_ui_rules.py` 움직임 시험(300ms → 500ms, 가속은 `--ease-exit` 만)을 같은 PR 에서 바꿉니다. 그 전까지 앱은 지금 규칙.

## 모양

| 이름 | 값 | 쓰는 곳 |
|---|---|---|
| `sm` | 14px | 입력 칸·작은 상자·설정 목록 줄 |
| `md` | 20px | 칸 안의 카드(오늘 수업·오늘 꼭)·말풍선·메신저 목록 판 (새 단계) |
| `lg` | 26px | 칸·창·팝업 |
| `pill` | 999px | 단추·칩·칸 바꾸기·숫자 배지·왼쪽 메뉴 고른 칸·얼굴 |

- 시안의 18px·22px 은 가까운 단계(14·20)로 맞춥니다. 5px 아래 아주 작은 표시만 숫자 그대로(지금 규칙과 같음).

## 부품

맨 위 머리말 `components` 가 값입니다. 상태(`-hover`·`-on`·`-pressed`·`-disabled`·`-focus`)는 이름 뒤에 붙입니다.

- **단추**: 회색 알약(`fill`), 높이 36px(작은 단추 30px), 앞에 선 아이콘 + 하는 일 그대로의 이름. 누르면 `scale(.97)`. 주 단추는 한 화면·한 창에 하나만 파란 알약.
- **칸 바꾸기**(`seg`): 회색 홈 안에 흰 알약 하나. 탭·보기 바꾸기는 모두 이 모양 하나(업무 폴더 첫 화면 [업무 폴더 | 정리] 모양).
- **걸러 보기 칩**(`chip`): 회색 알약 여러 개, 고른 것은 먹색(`ink`) 바탕 흰 글자. 칸 바꾸기와 섞지 않음(바꾸기 = 홈, 걸러 보기 = 칩).
- **숫자 배지**(`count`): 옅은 파랑 바탕 파란 굵은 숫자. **D-day**(`dday`): 옅은 빨강 알약.
- **칸**(`card`): 흰 판 26px, 머리 줄은 띠 없이 굵은 제목만(`card-head`), 오른쪽 끝에 숫자 배지·작은 단추.
- **얼굴**(`avatar`): 출처·보낸 사람 첫 글자 동그라미. 안 읽음은 파랑 얼굴 + 굵은 글 + **오른쪽 파란 점**, 읽음은 회색 얼굴. 에듀파인은 주황 얼굴.
- **왼쪽 메뉴**(`nav-rail`·`menu-item`): 바탕과 같은 색 88px 막대, 줄 없음. 한 칸은 64px(선 아이콘 22px 위, 이름 13px 아래). 고른 메뉴는 아이콘 뒤 옅은 파랑 알약(56×32)이 미끄러져 오고 이름이 굵어짐. 올려 두면 아이콘 뒤가 옅은 회색.
- **큰 제목 머리**(`page-head`): 112px, 큰 제목 36px + 흐린 설명 한 줄. 굴리면 60px·17px 로(`page-head-collapsed`).
- **옆 칸**(`side-panel`): 오른쪽 위·아래 16px 띄운 400px 흰 판 26px, 옅은 그림자. 머리에 제목과 닫기(회색 동그라미), 아래 단추 줄(높이 48px 알약).
- **새 일 창**(`dialog`): 가운데 흰 판 26px, 그림자 없이 뒤를 밝은 막 + 흐림으로 덮음.
- **입력 칸**(`input`): 테두리 없이 옅은 칸(`surface-2`), 모서리 14px, 초점이면 파란 테두리.
- **창**(`window`): 팝업·쪽지 창·업무 폴더 창은 26px 흰 창, 머리는 흰 바탕 52px 에 굵은 제목. 말풍선(`bubble`)은 옅은 칸 20px.
- **오늘 띠**(`today-*`): 수업 카드 흰 판 20px, 지금 수업은 파란 판 흰 글자, '오늘 꼭' 카드는 흰 판에 빨간 이름표.
- **아래 상태 줄**(`status-bar`): 흰 줄 26px, 위에 가는 줄 하나, 흐린 글자. 연결됨 점은 초록(`status-ok`).

## 해도 되는 것·하지 말 것

해도 되는 것
- 칸 사이를 **여백으로** 나누기(줄·그림자 대신).
- 고른 상태는 **옅은 파랑 알약** 하나로(메뉴·설정 목록·칸 바꾸기 안 흰 알약은 예외 없이 같은 규칙).
- 단추·메뉴의 이모지는 `web/js/icons.js` 의 **선 아이콘**으로. 화면 제목·탭 이름은 글자만.
- **내용 표시는 남김**: 파일 종류 아이콘, 출처 얼굴, 쪽지 창 아래 줄 `✉ 새 쪽지`·`📝`·`✓ 끝냄`, 쪽지 창 고정 줄(↩ 📅 📝 ✓). 선생님이 손에 익힌 자리입니다.
- 새 색·모서리·그림자는 `tokens.css` 에만 더하고 이 파일 머리말에도 같이 적기.

하지 말 것
- 다크 모드, 어두운 왼쪽 막대, 보라색(슬랙 티), 칸마다 다른 색, 그라데이션 꾸밈.
- 칸에 그림자와 테두리를 같이(둘 다 없음이 B안). 막(흐림·어둡게)과 그림자를 한 창에 같이.
- 삼성 것을 가져다 쓰기: 삼성 아이콘·글꼴(SamsungOne)·그림·로고, 앱·화면 이름에 'One UI'·'갤럭시'. **원칙(깊이·움직임·큰 화면)만 참고**하고 값·아이콘·그림은 우리가 그립니다.
- 13px 아래 글자, 단계 밖 글자 크기(⑥ 36px 은 화면 큰 제목·오늘 날짜만).
- 아래에서 올라오는 시트(12-16 "아래에서 위로 올라오는 팝업 모두 제거").
- **A안(Apple)** 방향: 흰 바탕 + 가는 줄로 칸 나누기, 회색 사각 칸 바꾸기, 왼쪽 파란 점 — 12-17 고르지 않음(`docs/DESIGN-HANDOFF.md` 1-3).
- 시안 덧씌우기 파일(`docs/mockups/design-b/시안도구/`)을 그대로 앱에 붙이기 — 값만 가져와 화면별 css 로 다시 씁니다.

## 화면 크기

- **노트북 150%(1280×640)**: 다른 화면의 큰 제목은 36px 그대로 두고 굴리면 작아짐. 브리핑 오늘 띠는 얇게 — 날짜는 `--t-xl`, 요약은 `--t-sm`, 수업 카드는 한 줄(교시·과목 나란히), 수집 상태 칩은 숨김(아래 상태 줄에 같은 내용). 칸 판은 남은 높이를 채움.
- **24인치 FHD(1920×1080)**: 칸 판 3줄이 화면을 채움. QHD 에서도 깨지지 않게(글자는 화면 폭에 따라 15→16→18px 로 커짐).
- 높이 760px 아래면 노트북 모양으로 봅니다(`@media (max-height: 760px)`).

## 고쳐 나가는 법

개편 차례(한 번에 PR 하나, P0 말고는 노트북150·24FHD 전후 캡처를 가짜 자료로 붙임):

| 단계 | 하는 일 | 예전 디자인 일(`docs/DESIGN-HANDOFF.md` 2장) | 겹치는 다른 줄기 — 먼저 끝낼 것·손대지 않을 곳 |
|---|---|---|---|
| P0 | 이 설명서 + 지킴이 시험(`tests/test_design_md.py`) — 화면 변화 없음 | — | 없음(문서만) |
| P1 | 한글 글자: 줄바꿈·줄 간격·숫자 고정폭·누름/못 씀 모양 기준 | D4 S1 13px | 평가 화면 글자(12.6px)는 평가 줄기 파일이라 그 줄기에 맡김. 문서 작성 'HWPX' 글자는 편집기 줄기 PR 과 같은 파일이면 그 뒤 |
| P2 | 겹침 층: 팝업 세 겹 → 두 겹, 업무 폴더 창이 다시 켜도 남아 가리는 것, 깊이(이어지는 것 그림자 / 다른 일 흐림+밝은 막) — **12-18 끝남**: 창 위 창은 아래 창 숨김 + [‹ 돌아가기], 알림 가운데 아래. 업무 폴더 창은 다시 켜면 남지 않음(가짜 자료로 확인), 메뉴를 바꿔도 남는 것은 선생님 12-11 결정('저절로 접기 없앰')이라 그대로 | 뼈대 S4(겹침 층·창 부품) | 시간표 → 진도표 팝업은 수업·진도 줄기와 같은 파일 — 그 줄기 열린 PR 이 없을 때 |
| P3 | 선 아이콘: 단추·메뉴 이모지 바꾸기 — **12-18 끝남**: 업무 폴더·정리·문서 작성 '새로 시작'·품의·에듀파인·출석부·시간표 모임·올리기 창 단추는 선 아이콘(새 아이콘 tidy·list·grid·pc·clip·link·paste), 창 제목·소제목·오른쪽 클릭 메뉴는 글자만(시험 `LineIconTests`). 남은 것: 쪽지·메신저 창(A2·A4 뒤), 평가·달력·주간·수신함·오늘·AI 채팅·문서 창(그 줄기 뒤), 위쪽 탭 이름(P4) | D5 L1 | 쪽지 창은 받은 자료 줄기 A2(행동 줄)·A4(공문 창) 뒤. 행동 줄 차례·내용 표시 이모지는 그대로. AI 채팅창 안쪽은 빼기 |
| P4 | B안 기준값·`--t-3xl`·움직임 값을 `tokens.css` 에 + 아이콘 메뉴 막대·큰 제목 머리·오늘 띠 + 남은 화면 맞추기(문서 작성·교육과정 머리·수신함·출석부·평가·메신저). 메신저 칸·AI 칸·위쪽 탭·상태 줄 자리는 시안으로 먼저 여쭘 — **12-21 1차**: 기준값 모두 옮김(`PENDING` 비움)·88px 아이콘 막대 기본·회색 알약 단추·테두리 없는 흰 칸·칸 머리 띠 없앰·숫자 옅은 파랑·메신저 칸·떠 있는 창 머리·브리핑 큰 날짜 머리(오늘 띠 대신 — 위젯 판은 선생님이 옮기고 크기를 바꾸므로 수업·할 일 칸을 띠로 빼지 않음)·지금 수업 카드 파랗게. 자리는 '지금 그대로'(선생님 12-21). **12-21 2차**: 큰 제목 머리 `page-head`(36px, 굴리면 ③ 으로 작아지고 설명 줄 접힘 — 학사·이달 출석부·평가 브리핑·설정)·칸 떠오름(화면을 열 때만, `web/js/pagemotion.js`). **12-21 3차**: 에듀파인도 큰 제목 머리, 교육과정·채점 앱 머리 줄(`cur-bar`)은 줄 없는 바탕색 머리에 제목 ④ 21px(안쪽 앱 자리가 좁아 36px 대신). 문서 작성·업무 폴더는 편집기·창이 머리를 대신해 큰 제목을 두지 않음. P4 끝 | D3 머리 줄·D6 | **B5 오늘 남은 것을 먼저**(같은 브리핑 자리, 텔레그램 T3b 가 B5 를 기다림). 색이 앱 전체에서 바뀌므로 열린 화면 PR 이 적을 때 따로 머지. 평가·교육과정 안쪽은 머리 줄만 |
| P5 | 시간표·일정 화면 | D2 | 받은 자료 줄기 A3 일정 창 머지 뒤 |
| P6 | 두 기준 화면·키보드 점검 — **12-21**: 노트북 150%·24인치·QHD 에서 메뉴 10개와 시간표·달력·조퇴증 창을 재어 봄(잘린 단추·Esc 안 닫힘 없음). 고친 것: 평가 브리핑 머리 13px 아래 글자, 노트북 한 칸 너비 할 일 줄이 한두 글자씩 꺾이던 것(날짜를 밑 줄로), 찾기 칸 초점이 안 보이던 것 | D4 S1·S2 | 남은 것은 학교 PC 실제 화면(글꼴·150% 배율)으로 |

- 이 표에 없는 디자인 일(D5 L2~L4, D7 스마트폰식 묶음 2·3)은 `docs/DESIGN-HANDOFF.md` 2장 그대로입니다.
- 단계마다 시작 전에 열린 PR 과 그 PR 이 바꾸는 파일을 보고, **같은 파일을 고치는 PR 이 있으면 그 PR 이 머지된 뒤** 올립니다(`AGENTS.md`).

- 값을 바꾸는 PR 은 `tokens.css` 와 이 파일 머리말을 **같은 PR** 에서 고치고, 시험의 `PENDING` 에서 그 이름을 뺍니다.
- 모양을 새로 정하면(선생님이 고르신 것) 이 파일 본문과 `docs/DESIGN-HANDOFF.md` 1-1 을 고칩니다. 거절된 시안은 1-3 에 한 줄.
- 화면 확인은 가짜 자료(김가온·이하늘)로: `docs/mockups/design-0.6.207/시험도구/`(앱 켜기) + `docs/mockups/design-b/시안도구/cap_b.cjs`(B안 덧씌워 찍기).
