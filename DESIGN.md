---
version: alpha
name: 업무 데스크 B안 (갤럭시 One UI 다듬기)
description: 선생님이 2026-12-17 고른 B안의 모양 기준. 아주 둥근 흰 칸을 여백으로 나누고, 고른 것은 옅은 파랑 알약으로 보인다. 아래 값이 web/css/tokens.css 에 들어갈 목표값이다.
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
    token: --t-2xl
    fontFamily: Pretendard
    fontSize: 28px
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
  float: 0 18px 50px rgba(20, 20, 40, .16)
  focus-ring: 0 0 0 3px rgba(52, 103, 210, .35)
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
  menu-item:
    textColor: "{colors.bar-ink}"
    rounded: "{rounded.pill}"
    fontWeight: 600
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
  status-bar:
    backgroundColor: "{colors.status}"
    textColor: "{colors.status-ink}"
    height: 26px
---

# 업무 데스크 모양 설명서 — B안 (갤럭시 One UI 다듬기)

선생님이 2026-12-17 두 번째 시안에서 **B안**을 고르셨습니다("B안"). 이 파일은 그 모양을 다른 AI·사람이 똑같이 그릴 수 있게 적은 **모양 기준 한 장**입니다.
양식은 구글 Stitch 의 `DESIGN.md`(awesome-design-md 모음과 같은 꼴)를 따랐습니다. 맨 위 머리말은 기계가 읽는 값, 아래는 왜 그렇게 하는지입니다.

- **값의 원본은 여전히 `web/css/tokens.css`** 입니다. 위 값은 *목표값*이고, P4 에서 `tokens.css` 를 이 값으로 바꿉니다. `tests/test_design_md.py` 가 두 곳이 어긋나지 않게 지킵니다(아직 안 옮긴 값은 그 시험의 `PENDING` 목록에 있고, 옮기면 목록에서 뺍니다).
- 규칙(글자 5단계·13px 아래 없음·공통 부품·움직임)은 `docs/UI-RULES.md`, 정해진 것·거절된 시안은 `docs/DESIGN-HANDOFF.md`, 기능별 설계 이유는 `docs/DESIGN.md` 입니다. 이 파일은 **겉모양만** 다룹니다. 새 기능 설계 결정은 여기가 아니라 `docs/DESIGN.md` 맨 아래에 적습니다.
- 시안 그림·덧씌우기 도구: `docs/mockups/design-b/`. 시안 페이지: 1차 https://claude.ai/artifact/TvtNUJMixPJ7UahcgW6hYr · 2차(A·B) https://claude.ai/artifact/7cJwfU2fgk9NHMJJkdrgpK · 개편 계획 https://claude.ai/artifact/Hqg9uajTPH7YGM8ygdgWgx

## 개요

갤럭시 One UI 7 의 설정·연락처 앱 느낌을 업무 데스크에 맞게 다듬은 모양입니다.

- **바탕은 옅은 회색, 칸은 아주 둥근 흰 판(26px).** 칸과 칸은 선이나 그림자가 아니라 **여백(16px)** 으로 나눕니다.
- **고른 것은 옅은 파랑 알약 + 파란 굵은 글자** 한 가지로 보입니다(왼쪽 메뉴·설정 목록).
- **화면 맨 위에는 큰 제목**(One UI 의 큰 머리). 브리핑은 그 자리에 **오늘 띠**(날짜·지금 수업·오늘 꼭)가 들어갑니다.
- 단추는 회색 알약, 주 단추만 파란 알약. 숫자 배지는 옅은 파랑, 마감(D-day)은 옅은 빨강.
- 다크 모드 없음, 강조색은 파랑 하나.

선생님 말씀: "전체 레이아웃은 그대로 두는거야? 그리고 시각적인 요소도 조금 더 고급스럽게 하고싶어"(12-17) → 배치는 '브리핑 + 제목 줄', 기준 앱은 Apple·갤럭시, 색은 "기준 앱 색을 따라" → 두 안 가운데 **B안**.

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

글꼴은 Pretendard. **글자 5단계(`--t-sm`~`--t-2xl`)와 13px 아래 없음은 그대로** 지킵니다(`docs/UI-RULES.md`).

| 쓰임 | 단계 | 노트북 기준 | 굵기 | 줄 간격 |
|---|---|---|---|---|
| 화면 큰 제목·오늘 날짜 | ⑤ `--t-2xl` | 28px | 800 | 1.3 (글자 사이 -0.02em) |
| 메신저 칸 머리·창 큰 제목 | ④ `--t-xl` | 21px | 800 | 1.3 |
| 칸 제목·창 머리 | ③ `--t-lg` | 17px | 800 | 1.3 |
| 본문 | ② `--t-md` | 15px | 400 | 1.5 |
| 단추·이름 | ② `--t-md` | 15px | 700 | 1.3 |
| 날짜·출처·상태 | ① `--t-sm` | 13px | 600 | 1.4 |

- 시안 그림은 화면 큰 제목 36px·칸 제목 19px 로 그렸습니다. 5단계 안에서 가장 가까운 단계(28px·17px, 굵기 800)로 맞췄습니다. 더 크게 원하시면 6단계째(`--t-3xl` 36px)를 더해야 하므로 선생님께 따로 여쭙니다.
- **한글 줄바꿈**: 앱 전체 `word-break: keep-all` + `overflow-wrap: break-word`(낱말 중간에서 끊지 않음, 긴 파일 이름만 끊김).
- **숫자**: 시각·날짜·개수·D-day·교시는 `font-variant-numeric: tabular-nums`(자릿수가 흔들리지 않게).
- 제목 1.3 · 본문 1.5 두 가지 줄 간격(출석부 표처럼 빽빽한 표는 1.3 아래로 내리지 않음).

## 배치

- **틀은 그대로**: 왼쪽 메뉴 · 가운데 화면 · 왼쪽 메신저 칸 · 오른쪽 AI 칸 · 아래 상태 줄. 하위 화면 대신 팝업·옆 칸(선생님 원칙).
- **브리핑 = 오늘 띠 + 칸 판**
  - 오늘 띠(맨 위, 판 없이 바탕 위에): 왼쪽에 큰 날짜(요일은 흐리게)와 요약 한 줄, 오른쪽 끝에 브리핑 단추들. 아랫줄에 오늘 수업 카드(지금 수업은 파랗게 채움)와 '오늘 꼭' 카드.
  - 칸 판: 칸 사이 16px, **화면 높이를 꽉 채움**(줄 높이를 화면에 맞춰 나눔, 빈 바닥 없음).
- **다른 화면 = 큰 제목 줄**: 화면 맨 위에 큰 제목 + 흐린 설명 한 줄, 그 아래 내용. 설정 왼쪽 목록은 흰 판(26px) 안 알약 목록.
- 기준 화면 두 개: **24인치 FHD 1920×1080**, **노트북 150% 1280×640**. 가로 굴림막대 없이.

## 높낮이

- **칸에는 그림자도 테두리도 없음**(`shadow.card: none`). 흰 판과 회색 바탕의 차이 + 여백만으로 나눕니다.
- 떠 있는 것(팝업·쪽지 창·업무 폴더 창·작은 메뉴)만 그림자 하나 `shadow.float`.
- 층은 두 겹까지(P2 에서 정리): 화면 위 창 하나, 그 위 확인 창 하나. 세 겹째가 필요하면 창 안 옆 칸으로.
- 키보드 초점은 `shadow.focus-ring`(파란 3px 테두리) 하나.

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
- **왼쪽 메뉴**(`menu-item`): 바탕과 같은 색, 줄 없음. 고른 메뉴만 옅은 파랑 알약 + 파란 굵은 글자·아이콘.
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
- 칸에 그림자와 테두리를 같이(둘 다 없음이 B안).
- 13px 아래 글자, 5단계 밖 글자 크기.
- 아래에서 올라오는 시트(12-16 "아래에서 위로 올라오는 팝업 모두 제거").
- **A안(Apple)** 방향: 흰 바탕 + 가는 줄로 칸 나누기, 회색 사각 칸 바꾸기, 왼쪽 파란 점 — 12-17 고르지 않음(`docs/DESIGN-HANDOFF.md` 1-3).
- 시안 덧씌우기 파일(`docs/mockups/design-b/시안도구/`)을 그대로 앱에 붙이기 — 값만 가져와 화면별 css 로 다시 씁니다.

## 화면 크기

- **노트북 150%(1280×640)**: 오늘 띠를 얇게 — 날짜는 `--t-xl`, 요약은 `--t-sm`, 수업 카드는 한 줄(교시·과목 나란히), 수집 상태 칩은 숨김(아래 상태 줄에 같은 내용). 칸 판은 남은 높이를 채움.
- **24인치 FHD(1920×1080)**: 칸 판 3줄이 화면을 채움. QHD 에서도 깨지지 않게(글자는 화면 폭에 따라 15→16→18px 로 커짐).
- 높이 760px 아래면 노트북 모양으로 봅니다(`@media (max-height: 760px)`).

## 고쳐 나가는 법

개편 차례(한 번에 PR 하나, P0 말고는 노트북150·24FHD 전후 캡처를 가짜 자료로 붙임):

| 단계 | 하는 일 | 예전 디자인 일(`docs/DESIGN-HANDOFF.md` 2장) | 겹치는 다른 줄기 — 먼저 끝낼 것·손대지 않을 곳 |
|---|---|---|---|
| P0 | 이 설명서 + 지킴이 시험(`tests/test_design_md.py`) — 화면 변화 없음 | — | 없음(문서만) |
| P1 | 한글 글자: 줄바꿈·줄 간격·숫자 고정폭·누름/못 씀 모양 기준 | D4 S1 13px | 평가 화면 글자(12.6px)는 평가 줄기 파일이라 그 줄기에 맡김. 문서 작성 'HWPX' 글자는 편집기 줄기 PR 과 같은 파일이면 그 뒤 |
| P2 | 겹침 층: 팝업 세 겹 → 두 겹, 업무 폴더 창이 다시 켜도 남아 가리는 것 | 뼈대 S4(겹침 층·창 부품) | 시간표 → 진도표 팝업은 수업·진도 줄기와 같은 파일 — 그 줄기 열린 PR 이 없을 때 |
| P3 | 선 아이콘: 단추·메뉴 이모지 바꾸기 | D5 L1 | 쪽지 창은 받은 자료 줄기 A2(행동 줄)·A4(공문 창) 뒤. 행동 줄 차례·내용 표시 이모지는 그대로. AI 채팅창 안쪽은 빼기 |
| P4 | B안 기준값을 `tokens.css` 에 + 오늘 띠·큰 제목 줄 + 남은 화면 맞추기(문서 작성·교육과정 머리·수신함·출석부·평가·메신저) | D3 머리 줄·D6 | **B5 오늘 남은 것을 먼저**(같은 브리핑 자리, 텔레그램 T3b 가 B5 를 기다림). 색이 앱 전체에서 바뀌므로 열린 화면 PR 이 적을 때 따로 머지. 평가·교육과정 안쪽은 머리 줄만 |
| P5 | 시간표·일정 화면 | D2 | 받은 자료 줄기 A3 일정 창 머지 뒤 |
| P6 | 두 기준 화면·키보드 점검 | D4 S1·S2 | — |

- 이 표에 없는 디자인 일(D5 L2~L4, D7 스마트폰식 묶음 2·3)은 `docs/DESIGN-HANDOFF.md` 2장 그대로입니다.
- 단계마다 시작 전에 열린 PR 과 그 PR 이 바꾸는 파일을 보고, **같은 파일을 고치는 PR 이 있으면 그 PR 이 머지된 뒤** 올립니다(`AGENTS.md`).

- 값을 바꾸는 PR 은 `tokens.css` 와 이 파일 머리말을 **같은 PR** 에서 고치고, 시험의 `PENDING` 에서 그 이름을 뺍니다.
- 모양을 새로 정하면(선생님이 고르신 것) 이 파일 본문과 `docs/DESIGN-HANDOFF.md` 1-1 을 고칩니다. 거절된 시안은 1-3 에 한 줄.
- 화면 확인은 가짜 자료(김가온·이하늘)로: `docs/mockups/design-0.6.207/시험도구/`(앱 켜기) + `docs/mockups/design-b/시안도구/cap_b.cjs`(B안 덧씌워 찍기).
