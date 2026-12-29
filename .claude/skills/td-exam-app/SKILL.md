---
name: td-exam-app
description: teacher-desk 의 평가 채점 앱(web/exam — 예전 EvalAI, 2026-12-08 부터 데스크에서 직접 고침)을 고칠 때. 채점·전사(글자 읽기)·묶음 채점·활동지 양식·가림·출제(정기고사 hwpx)·원안 검토·문제 코치·자기 보고서·AI 채팅, desk/examgate.py·desk/examai.py, "채점 화면", "평가 앱", "EvalAI" 같은 말을 들었을 때. 파일 지도·전역 이름·함정·시험 방법.
---

# 평가 채점 앱(web/exam) 고치기

계획: 평가 앱 옮기기 M0~M6 (Claude Doc https://claude.ai/artifact/WGDbEQPGWgji4Y1xDcF9qV). M0 들여오기(#335), M1 나누기(이 스킬), M2 AI 를 데스크 설정 하나로(아래 '4. AI 연결').

## 1. 구조
- `web/exam/index.html` 틀(머리·마크업·dialog 37개) + `css/app-1.css`·`app-2.css` + `js/00-pcstore.js` ~ `25-make-items.js`.
- **모듈이 아님.** 평범한 `<script src>` 19개(00~18)를 body 끝(원래 인라인 스크립트 자리)에 번호 차례로. `defer`·`async`·`type=module` 금지(실행 차례가 바뀜). 모든 함수·`const`·`let` 은 파일 사이에서 함께 쓰는 전역(onclick 585곳이 이름으로 부름).
- 열리는 곳: 두 번째 문 `desk/examgate.py`(데스크 포트+1, `/exam/` 정적 파일만, CSP 는 html 에만, 종류는 `TYPES` 로 직접). 데스크 문은 `/exam/` 을 안 줌. AI 는 같은 문의 `/v1/chat/completions` → `desk/examai.py`(가림 없음 — 선생님 결정, 동의 `exam_ai_ok`, 캐시 지점 `_split_grading`).

| 파일 | 담은 것(대표 전역) |
|---|---|
| 01-core | `$`·`esc`·`S`(지금 평가)·IndexedDB `tx`·한 창 잠금 `ONE`·전체 백업·AI 역할 설정 |
| 02-ai | AI 연결·`llm`/`llm0`·`SEM`(동시 수)·API 로그·⏳ 실행 중 창 `RUN` |
| 03-pages | 답안지 올리기·빈 쪽·쪽 묶음·끌어 놓기 |
| 04-grade | 프롬프트 주입 막기 `INJ`·한 명/묶음 채점(`gradeBatch`)·요소별 `EW` |
| 05-flow | 10단계 흐름·자동 진행·확인 대기함 `INB`·근거표·감점자 확인집 |
| 06-list / 07-review | 왼쪽 목록·판정 패턴 검토 / 모호 판정·태그·검토 화면 |
| 08-perf | 한글 문서 글자 읽기·수행평가 빠른 흐름·**활동지 양식 `PF`(가림·도장·가린 모습 확인)** |
| 09-home | 명렬 `NM`·중복·크게 보기 `ZE`·확인 창 `CK`·첫 화면(평가 목록) |
| 10-items / 11-hwpx | 성취기준·서술형 출제·수식 / hwpx 부품·화학식·수식·양식 분석 `XB` |
| 12·13-exam-editor | 정기고사 출제 화면 `XM`(한 객체를 두 파일로: 13 은 `Object.assign(XM,{…})`)·rhwp 미리보기 `RH`·`HPV` |
| 14-exam-check / 15-coach-report | 원안 검토 `XR` / 문제 코치 `QC`·자기 보고서 `SR` |
| 16-cli-chat | 업무 데스크 AI `CX`(`CX.desk()`)·`deskAiOpen`·문항 AI 채팅 `XA` |
| 17-desk-open | 데스크가 주소 끝으로 보내는 신호 받기(`deskOpenWs`, 첫 `homeOpen` 뒤·hashchange): `#ws=번호` 그 평가 열기, `#take=작업대&n=수` 태블릿 답 받기 |
| 19-tablet | 태블릿 답 받기 `TK`(M4-2): `/tablet/pack` → `TK.merge`(순수, 시험 `tests/exam-tablet.test.cjs`)·답 카드 그림·요약, 평가 목록 항목에 `draft`·`area`·`src:'tablet'`, 태블릿 평가면 `llm` 을 감싸 채점 글 머리 '손글씨 전사본'→'태블릿에 직접 쓴 글'(04-grade 는 글자 수 한도) |
| 17-desk-open | 데스크 [평가] 한눈에 보기 칸 → 주소 끝 `#ws=번호` 로 그 평가 바로 열기(`deskOpenWs`, 첫 `homeOpen` 뒤·hashchange) |
| 20-owner | 기록의 주인 `RK`: 세특·메모·보고서 열쇠 = 답안지의 안 바뀌는 번호 `p.pid`(저장할 때 `RK.touch`). **학생마다 붙는 새 기록은 `stuNo`(차례)로 묶지 말고 `pid` 로**, 파이썬은 `evalexport.page_key`. 옛 차례 기록은 `S.srold` 에서 물어봄. 시험 `tests/exam-owner.test.cjs` |
| 21-elemsum | 요소 점수의 합 `ES`: AI 가 적은 총점을 안 믿고 앱이 더함(`gSet`→`ES.fix`), 요소가 빠지거나 배점과 안 맞으면 모호(`r.ambSum`), 저장된 점수가 합과 다르면 보기 'sum' 으로 보이기만(`r.sumOk` = 선생님이 맞다고 함). 시험 `tests/exam-grade.test.cjs` |
| 22-keep-graded | 읽은 답 지키기 `KG`: 가림·채점할 쪽만 달라지면 이미 자른 답안은 다시 안 자름(`crop`→`KG.hold`), 고치면 물음(`KG.ask` → 열쇠 앞 `=` 그림만 다시, `~` 지우고 다시), 다시 읽기 전 점수·글은 `S.redoBak`. 시험 `tests/exam-keep-graded.test.cjs` |
| 23-mask-pages | 이름 가림을 쪽마다 `g.mk={p,m,s}`(`PF` 에 더함): 확인 창 `PF.askMasks`, 밀린 만큼 옮겨 제안 `PF.plan`→`PF.propose`(가로줄 `shift` 로 밀린 정도, 칸 모양 `look` 으로 어느 쪽·거꾸로인지 — 가로줄만 보면 다른 쪽도 0.8 까지 닮아 보임, 까닭은 `PF.WHY`), 옛 자료 `PF.adopt`. `mk` 없는 쪽은 `crop` 이 안 자름 → **쪽 그림을 AI 로 보내는 새 길을 만들면 자른 그림(`r.crop`)만 쓰거나 `PF.askMasks` 를 먼저**. 시험 `tests/exam-mask-pages.test.cjs`·`tests/exam-mask-propose.test.cjs`, 스캔 쪽을 양식 자리에 맞추기 `PF.align` 은 `tests/exam-page-align.test.cjs`(손글씨가 가득하면 빈 활동지와 닮은 정도가 0 에 가까움 → `PF.nameTab` 이 이름 칸 줄 `lineMask().sure` 로 앞쪽을 정함) |
| 24-page-order | 반 전체가 뒤쪽부터 스캔된 묶음: `PF.align` 끝에서 `PF.orderAsk` 가 되풀이되는 차례를 찾아, 1쪽부터가 아니면 두 묶음을 그림으로 보이고 선생님이 고름(`PF.orderDlg`). 스캔만으로 양식을 만들 때 어느 쪽이 앞쪽인지는 `PF.frontPg`(다시 묶을 때는 지금 1쪽 그대로, 고른 평가는 `S.sheet.fr`). 그림을 보고 고르는 창은 `PF.askPic` 하나로. 시험 `tests/exam-page-align.test.cjs` |
| 25-make-items | 데스크 [평가]의 [문항 출제] 팝업 `MQ`(`#mk=<계획서 줄>`): 시험·성취기준은 `/desk/exams`(`desk/evalmake.py`)에서 채우고, 시험지(`XM`)를 찾거나 준비해 `XA.send()` 로 넘김. 출제 기능 자체는 12·13·16 에서 고침. 시험 `tests/exam-make.test.cjs` |
| 18-ocr-test | 🎯 전사 정확도 시험 `OT`: 문맥 있음/없음·되풀이·심은 오답(과잉 교정)·묶음 비교(본 전사+대조 → 놓침·볼 낱말). 셈 시험 `tests/exam-ocrtest.test.cjs` |

## 2. 함정
- 한 파일 안에서는 뒤에 있는 함수를 먼저 부를 수 있었지만 **파일을 넘으면 안 됨**: 불러오는 동안 곧바로 도는 줄(맨 위 `ONE.claim()`·`dbOpen`·`render()` 등)이 뒤 파일의 이름을 부르면 `ReferenceError`. 새 코드는 쓰이는 파일보다 앞 번호 파일에 두거나 함수 안에서만 부른다.
- 파일을 새로 만들면 index.html 의 `<script>` 줄과 번호를 함께. `tests/test_exam.py` 가 js 폴더와 script 줄이 같은지·600줄 넘는지 본다.
- 켤 때 14 의 시작 묶음이 15·16 보다 먼저 돈다 → 01~14 의 함수가 켤 때 부르는 길에서 16 의 `CX` 같은 이름을 쓰면 `typeof` 로 지킴(12-11 `mShort` 가 `CX is not defined` 로 목록을 비웠음).
- 긴 한 줄 코드가 많다 → `grep -n` 대신 `python3 -I` 로 앞뒤 200자씩.
- 채점 글 문구(`학생 답안 전사:`·`학생 답안 N건:`)를 바꾸면 `examai._GRADE_MARKS` 도(시험이 알림).
- 브라우저 기본 창(alert·confirm·prompt) 금지(`tests/test_native_dialog_guard.py`) → `js/00-dialog.js` 의 `await appConfirm(글)`(true/false)·`await appPrompt(글, 처음 값)`(취소 null)·`appAlert(글)`. 부르는 함수를 `async` 로 바꾸면 그 함수의 돌려받는 값·오류를 쓰는 곳도 `await`(예: `XR.match`·`SR.okAI`·`PF.askPps`), 값을 바로 써야 하는 함수는 `.then` 으로(예: `GA.apply`). 창은 한 번에 하나씩 차례로 뜸.
- 직접 넣은 점수는 `handLock`(03)·`HS`(04)가 지킴: 목록은 `needGrade`·`isGraded` 로 고르고, AI 점수는 `gSet`·`copyRes` 로만 넣고, 한 답안만 다시 채점하는 단추는 `HS.ask` 를 먼저.
- 점수를 다시 매기는 길을 새로 만들면 손으로 고친 답안(`r.tEdit`, 모은 판정은 `PJ.byHand`)을 빼고 몇 명인지 알린다. 루브릭 문항에는 '절반'이라고 시키지 않는다(수준 점수가 정해짐, `partTxt`).
- 표·내보내기의 합계는 `total` 이 아니라 `totCell`(결시·점수 없음을 0 으로 안 보임), CSV 칸은 `csvQ`.
- 실제 학생 이름 금지 — 가짜 김가온·이하늘.

## 3. 시험
- `python -m unittest tests.test_exam tests.test_exam_ai -v`
- 화면: 이 PC 에서 `desk.examgate.make_handler(포트)` 로 띄우고 Playwright 로 `/exam/` 열기. 활동지 양식은 `PF.ED={…};PF.edOpen(true)` 로 가짜 그림을 넣어 바로 열 수 있다. 나누기·옮기기 같은 큰 변경은 고치기 전 판과 **전역 이름 `typeof` 목록·첫 화면 DOM·localStorage·IndexedDB 이름·콘솔 오류**를 견준다(M1 에서 765개 이름 같음).

## 4. AI 연결 (M2, 2026-12-09)
- AI 는 업무 데스크 ⚙ 설정 → AI 하나. 채점 앱은 `CX.desk()` 가 `window.EVALAI_DESKTOP` 주소·암호로 `/v1/models` 를 읽어 `#model`(읽기)·`#modelX`(대조)·`#model2`(채점, 비우면 읽기와 같음)를 채우고 `prov=cx` 로 고정. 앞 모델 = 데스크가 고른 업무 AI.
- 예전 연결 칸(`#prov`·`#url`·`#key`·`#model`…)은 코드가 `.value` 로 읽어서 `#deskKeep hidden` 안에 남겨 둠 — 지우지 말 것. `llm0` 의 lm·ol·gm·cl 갈래도 아직 남아 있음(나중 정리).
- 뺀 것: 업데이트 `UPU`, CLI 설치·로그인, AI 빠른 고르기, 클로바 OCR(`#cvd`), `evalai-ver`, 8787 주소, 두 번째 문의 `/cli/*`·`/setcli`·`/update/check`.
- [⚙ 업무 데스크 AI 설정 열기] = iframe 이면 `postMessage({type:'td-exam-open-ai-settings'})` → `web/js/views/exam.js` 가 `examOrigin()` 에서 온 것만 받아 설정 → AI 를 엶. ↗ 새 창이면 안내 글만.
- 가짜 AI 로 화면 시험: `examai.providers._request` 를 바꿔 끼우고 `fake_config(ai_openai_key=…)` 로 두 번째 문을 띄운 뒤 `CX.desk()`·`aiTest()` 를 부르면 실제 왕복을 본다.

## 5. PC 쪽 저장 (M3-1, 2026-12-09)
- 서버: `desk/examstore.py`(apply 한 거래·get·get_all·keys·sweep), 표 `exam_kv`, 그림 data/exam-img(.trash 7일). 두 번째 문 `/store/tx` `{db, store, ops:[{op:put,key,value}|{op:put,key,blob:base64,type}|{op:delete,key}|{op:clear}]}`, `/store/read` `{db, store, op:get|all|keys, key}`(그림이면 `{blob:true}` → `/store/blob?db&store&key`).
- 앱 쪽(M3-2): `js/00-pcstore.js` 의 `PCS` — 데스크 안(`EVALAI_DESKTOP.store`)이면 `dbOpen` 이 `{pcName}` 을 돌려주고 `tx` 가 `PCS.tx` 로. 주소는 상대 경로(`/store/*`, 화면이 localhost 로 열려도 같은 주소). 401 → `/exam/index.html` 다시 받아 암호 읽기. 처음 한 번 옮기기 표시 `localStorage['desk.exam.pcMoved']`. 설정은 키 `CFG3`(API 키 뺌).
- 시험: `tests/exam-pcstore.test.cjs`(가짜 문). 진짜 브라우저로는 examgate 를 임시 desk.db 로 띄우고 Playwright 로 열어 `tx(...)`·`PCS.ready` 를 `page.evaluate` 로 부름(옮기기 시험은 첫 열기 때 주입 줄을 route 로 지워 IndexedDB 에 먼저 넣기).
- 보내도 되는 점수 가리기 `desk/evalready.py`(기준 지문 `rv`·`ES.off`·`KG.part`·`needCheck` 를 파이썬으로 옮긴 것) — 채점 앱에서 이 셈을 바꾸면 같이 고치고 `tests/exam_rv_cases.json` 에 줄을 더함(두 쪽 시험이 함께 봄).
- 꺼내기 `desk/evalexport.py`(나이스·세특용), 반별 시행 날짜 `desk/evalrun.py`. 시험 `tests/test_examstore.py`.
