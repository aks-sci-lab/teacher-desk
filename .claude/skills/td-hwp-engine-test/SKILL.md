---
name: td-hwp-engine-test
description: teacher-desk 의 한글 편집기(web/js/hwp/core.js, web/js/views/hwpedit.js — 그림 이동·크기·표 칸·쪽 넘기기·커서)를 고치거나 "그림이 안 움직여", "다른 쪽으로" 같은 문제를 볼 때. rhwp 엔진을 node 로 불러 가짜 문서로 위치를 재고 시험하는 법.
---

# 한글 편집기 엔진(rhwp)으로 재고 시험하기

먼저 `.agents/rules/hwp-editor.md` 를 읽음(엔진·WASM 규칙). 학교 양식 대신 **가짜 hwp·hwpx** 만.

## 엔진 준비
- 엔진 시험은 `RHWP_DIR` 이 있을 때만 돎. 이 세션에서는 `/tmp/rp/package`(`@rhwp/core` 0.9.1: rhwp.js, rhwp_bg.wasm).
- 없으면: `mkdir -p /tmp/rp && cd /tmp/rp && npm pack @rhwp/core@0.9.1 && tar xzf rhwp-core-0.9.1.tgz` (→ `/tmp/rp/package`). 버전은 `web/vendor/rhwp` 와 맞춤.
- 시험: `RHWP_DIR=/tmp/rp/package node --test tests/*.test.cjs tests/*.test.mjs` (엔진 시험 예: `tests/hwpedit-core.test.mjs`, `tests/hwp_caret.test.mjs`).

## 재는 법 (가설을 숫자로 확인)
- node 실험 파일은 scratchpad 에. 가짜 문서를 만들어(여러 쪽 문단, 표 있는 쪽) `PIC.insert`/`insertAt` → `PIC.move`/`moveToPage` → `PIC.listOnPage(doc, page)` 로 실제 자리(x, y, w, h)를 읽어 놓은 자리와 비교(±1px).
- 저장 뒤 다시 열기(hwpx·hwp 내보내기 → 다시 읽기)와 스냅숏 되돌리기까지 확인.
- 글 흐름이 바뀌는지: 그 줄 글 조각의 x 범위가 갈라지는지·아래 글이 밀리는지.

## 알게 된 엔진 성질 (2026-12-03)
- 붙여 넣은 그림은 `treatAsChar: true`(글자처럼). 글자처럼 그림은 `relocateFloatingPicture` 로 못 옮김 → 먼저 떠 있는 그림으로.
- 표 칸 그림: 가로 `Column`(칸)·세로 `Para` 기준, `restrictInPage: true` → 칸 밖으로 못 나감. 칸 밖·다른 칸은 `relocateFloatingPicture` 로 옮겨 붙임.
- 본문 떠 있는 그림의 용지(Paper) 기준 위치는 **붙어 있는 문단이 있는 쪽** 기준 → 다른 쪽으로 보내려면 그 쪽에서 시작하는 문단에 다시 붙여야 함. 앞쪽 글이 줄면 문단이 앞 쪽으로 끌려 올라갈 수 있으니 옮긴 뒤 다시 재서 확인.
- 글자 배치: `Square`(어울림)는 그 줄 글을 가르고, `TopAndBottom`(자리 차지)은 아래 글을 통째로 밈 → 끌어 놓기는 `InFrontOfText`(글 앞으로) + `restrictInPage: false`, `allowOverlap: true`. 원래 `BehindText` 는 그대로.
- 좌표: `getPageControlLayout` 의 x, y 는 쪽 기준 px, 화면 배율(`this.scale`)로 나눠 쓰면 100%·70% 모두 오차 0.

## 화면 확인
Playwright(Chromium 깔려 있음, `require('playwright')`)로 가짜 문서를 연 앱(따로 포트·scratchpad 설정)에서 마우스로 끌고 결과 자리·알림·Ctrl+Z 를 확인. 사람이 볼 사진은 deviceScaleFactor 2.
