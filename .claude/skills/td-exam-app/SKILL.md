---
name: td-exam-app
description: teacher-desk 의 평가 채점 앱(web/exam — 예전 EvalAI, 2026-12-08 부터 데스크에서 직접 고침)을 고칠 때. 채점·전사(글자 읽기)·묶음 채점·활동지 양식·가림·출제(정기고사 hwpx)·원안 검토·문제 코치·자기 보고서·AI 채팅, desk/examgate.py·desk/examai.py, "채점 화면", "평가 앱", "EvalAI" 같은 말을 들었을 때. 파일 지도·전역 이름·함정·시험 방법.
---

# 평가 채점 앱(web/exam) 고치기

계획: 평가 앱 옮기기 M0~M6 (Claude Doc https://claude.ai/artifact/WGDbEQPGWgji4Y1xDcF9qV). M0 들여오기(#335), M1 나누기(이 스킬).

## 1. 구조
- `web/exam/index.html` 틀(머리·마크업·dialog 37개) + `css/app-1.css`·`app-2.css` + `js/01-core.js` ~ `16-cli-chat.js`.
- **모듈이 아님.** 평범한 `<script src>` 16개를 body 끝(원래 인라인 스크립트 자리)에 번호 차례로. `defer`·`async`·`type=module` 금지(실행 차례가 바뀜). 모든 함수·`const`·`let` 은 파일 사이에서 함께 쓰는 전역(onclick 585곳이 이름으로 부름).
- 열리는 곳: 두 번째 문 `desk/examgate.py`(데스크 포트+1, `/exam/` 정적 파일만, CSP 는 html 에만, 종류는 `TYPES` 로 직접). 데스크 문은 `/exam/` 을 안 줌. AI 는 같은 문의 `/v1/chat/completions` → `desk/examai.py`(가림 없음 — 선생님 결정, 동의 `exam_ai_ok`, 캐시 지점 `_split_grading`).

| 파일 | 담은 것(대표 전역) |
|---|---|
| 01-core | `$`·`esc`·`S`(지금 평가)·IndexedDB `tx`·한 창 잠금 `ONE`·전체 백업·AI 역할 설정 |
| 02-ai | AI 연결·`llm`/`llm0`·`SEM`(동시 수)·API 로그·⏳ 실행 중 창 `RUN` |
| 03-pages | 답안지 올리기·빈 쪽·쪽 묶음·끌어 놓기 |
| 04-grade | 클로바 OCR·프롬프트 주입 막기 `INJ`·한 명/묶음 채점(`gradeBatch`)·요소별 `EW` |
| 05-flow | 10단계 흐름·자동 진행·확인 대기함 `INB`·근거표·감점자 확인집 |
| 06-list / 07-review | 왼쪽 목록·판정 패턴 검토 / 모호 판정·태그·검토 화면 |
| 08-perf | 한글 문서 글자 읽기·수행평가 빠른 흐름·**활동지 양식 `PF`(가림·도장·가린 모습 확인)** |
| 09-home | 명렬 `NM`·중복·크게 보기 `ZE`·확인 창 `CK`·첫 화면(평가 목록) |
| 10-items / 11-hwpx | 성취기준·서술형 출제·수식 / hwpx 부품·화학식·수식·양식 분석 `XB` |
| 12·13-exam-editor | 정기고사 출제 화면 `XM`(한 객체를 두 파일로: 13 은 `Object.assign(XM,{…})`)·rhwp 미리보기 `RH`·`HPV` |
| 14-exam-check / 15-coach-report | 원안 검토 `XR` / 문제 코치 `QC`·자기 보고서 `SR` |
| 16-cli-chat | CLI 중계 `CX`·업데이트 `UPU`(M2 에서 덜어냄)·문항 AI 채팅 `XA` |

## 2. 함정
- 한 파일 안에서는 뒤에 있는 함수를 먼저 부를 수 있었지만 **파일을 넘으면 안 됨**: 불러오는 동안 곧바로 도는 줄(맨 위 `ONE.claim()`·`dbOpen`·`render()` 등)이 뒤 파일의 이름을 부르면 `ReferenceError`. 새 코드는 쓰이는 파일보다 앞 번호 파일에 두거나 함수 안에서만 부른다.
- 파일을 새로 만들면 index.html 의 `<script>` 줄과 번호를 함께. `tests/test_exam.py` 가 js 폴더와 script 줄이 같은지·600줄 넘는지 본다.
- 긴 한 줄 코드가 많다 → `grep -n` 대신 `python3 -I` 로 앞뒤 200자씩.
- 채점 글 문구(`학생 답안 전사:`·`학생 답안 N건:`)를 바꾸면 `examai._GRADE_MARKS` 도(시험이 알림).
- 실제 학생 이름 금지 — 가짜 김가온·이하늘.

## 3. 시험
- `python -m unittest tests.test_exam tests.test_exam_ai -v`
- 화면: 이 PC 에서 `desk.examgate.make_handler(포트)` 로 띄우고 Playwright 로 `/exam/` 열기. 활동지 양식은 `PF.ED={…};PF.edOpen(true)` 로 가짜 그림을 넣어 바로 열 수 있다. 나누기·옮기기 같은 큰 변경은 고치기 전 판과 **전역 이름 `typeof` 목록·첫 화면 DOM·localStorage·IndexedDB 이름·콘솔 오류**를 견준다(M1 에서 765개 이름 같음).
