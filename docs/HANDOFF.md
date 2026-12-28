# 인수인계 — 줄기별 지금 상태

규칙은 `AGENTS.md`, 학교 PC 확인은 `docs/PC-CHECKS.md`, 선생님께 여쭐 것은 `docs/ASKS.md`, 열린 PR 은 GitHub 라벨.

**읽는 법**: 내 일의 줄기 칸만. **고치는 법**: 그 칸의 '지금'·'다음'·'주의' 세 줄을 바꿔 쓴다(더하지 않음). 끝난 일은 지운다(기록은 `docs/CHANGELOG.md`). PR 상태는 라벨로. 새 줄기는 '나중 과제' 위에.

## 받은 자료(쪽지·공문) 한 바퀴
- 지금: [✓ 끝냄] 하나·되돌리기 30일·숫자 하나. 공문도 옆에 떠 있는 창(`web/js/views/itemwin.js`), 두 창의 단추 줄은 `itemacts.js`. 쪽지 창 [메시지|자료] 탭·원문처럼(표·굵게·링크)·날짜 → 일정·관련 자료, 쪽지로 문서 만들기 → 만든 문서에서 쪽지로 돌아가기·답장에 붙이기(D-a). 날짜는 어디서나 같은 창(`web/js/eventpop.js`), 고른 날짜만 달력에(`events.picked`).
- 다음: 설정의 텔레그램 칸(텔레그램 개편 T7 과 함께).
- 주의: 창·단추 규칙은 `docs/UI-RULES.md` '업무 흐름 규칙'.

## 디자인
- 지금: **12-28 부터 안티그래비티가 맡음.** P5 시간표·달력·주간 계획 큰 팝업 B안 다듬기(`web/css/schedule.css` 분리, `.seg`·선 아이콘·노트북 7교시/6주 맞춤) PR 올림.
- 다음: `docs/DESIGN-HANDOFF.md` 2장 2번 선 아이콘 남은 곳(메신저·쪽지·수신함) · 3번 옛 값 줄이기(`messenger.css`·`files.css`·`frame.css`·`hwpstart.css`).
- 주의: 피할 파일·선생님 취향·규칙은 `docs/DESIGN-HANDOFF.md`, 화면 규칙 `docs/UI-RULES.md`.
## 수업·진도
- 지금: 왼쪽 메뉴 [수업] = 진도표 화면(`web/js/views/lessons.js`, 옛 길은 모두 `openLessons`, 평가계획서의 평가 줄 `desk/lessonevals.py`, 학기 지도 띠 `lessonmap.js`, 수업 카드 `lesson-card.js`), 브리핑 '오늘 수업' 교시 카드, 텔레그램 '3반 진도'(R4), 전자칠판 짧은 주소·폰 QR·번호(R3, `pass/board/`).
- 다음: **차시 슬라이드**(개발자 모드, `web/js/slides/`·`desk/slidestore.py`): 보기·발표·교실용 파일, 교과서 PDF 에서 쪽 고르기(`desk/bookread.py`, 사본은 `data/books/` 에만), AI 원고(`desk/slidedraft.py`), 교과서 밖 추천(`desk/slidebeyond.py`, Claude API 연결만), 교과서 그림 잘라 넣기(`crop.js`), 화면에서 고치기(`edit.js`·`desk/slideedit.py`), 평가·성취기준 잇기(`desk/slideplan.py`), 의견 달아 고치기·내용 점검(`notes.js`·`desk/slidenotes.py`·`slidecheck.py`)까지 됨 → 교실 PC·전자칠판에서 파일 열기, Claude API 로 원고 쓰기·추천 찾기(관문 1, 추천은 다시 채점 전까지 개발자 모드만) → 실제 수업에 한 차시 써 보기(관문 2). R2 드라이브 고르기 열쇠 넣음(개발자 모드) → 학교 PC 확인 뒤 숨김 풀기. [수업] 카드에서 활동지 만들기(12-09 계획 L4).

## 파일 정리
- 지금: 정리 한 곳('🧹 정리 N' 팝업), 파일 줄 한 부품(`web/js/filerow.js`), 끌어 놓아 옮기기(`web/js/tidydrag.js`), 윈도우 탐색기용 '_최근 정리된 파일' 바로 가기(`desk/recentlinks.py`, 학교 PC 확인 전).
- 다음: F-c 정하는 법 하나. F6 실제 폴더 맞추기는 선생님 승인 뒤에만.
- 주의: 자동 정리는 있는 폴더로만, 새 폴더는 '새 폴더 만들까요?' 칩으로만(선생님 12-09).

## 평가
- 지금: 평가 홈·과목별 학기 계획서, 채점 앱 `web/exam`, 자기 평가서·독립 웹앱 `pass/self/`, 과목 세특 `desk/seteuk.py`, 명렬은 학년도별 `desk/rosteryears.py`.
- 다음: 태블릿 답 → 채점 넘기기 단추는 개발자 모드로 만듦(`evalwb-take.js`), 태블릿 확인(G2) 뒤 보통 화면 → M3b·M5·M6. 전사: 🎯 시험 창으로 잰 뒤 방식 정함.
- 주의: `pass/`·Firebase 규칙이 바뀌면 따로 머지 + 선생님 규칙 다시 게시, 평가가 열린 시간엔 머지 안 함. 스킬 `td-exam-app`.

## 교육과정
- 지금: 원본이 `web/curriculum`, 자료 원본은 PC(C2-5), 수강신청 Firebase. 학급 편성 계산·올해 파일·변경 이력·협의록·폐강·과목별 인원 표·파일 추천까지(파일 자리는 스킬 `td-curriculum`·`docs/DESIGN.md`).
- 다음: G2 학급 편성 팝업 `homeroom-view.js`(개발자 모드) 학교 PC 확인 → 쓰는 화면으로. G4 보고서. 성적·분리 묶음은 `store.homeroom` 에만(이름 없음).
- 주의: 학교 PC 에서 '규칙 다시 게시' 경고가 없는지 확인 남음. Supabase 프로젝트 멈춤·curriculum-planner 보관은 선생님 승인 뒤. 스킬 `td-curriculum`.

## 웹 게시
- 지금: 화면은 `ssaem-easy.web.app/v/<판>/`(main 머지 때 `web.yml` 자동 배포), 기록은 127.0.0.1 도우미.
- 다음: 학교 PC 실측(`docs/PC-CHECKS.md` '지금 꼭 볼 것').
- 주의: 주소는 `desk/webhost.py` `SITE` 한 곳. 스킬 `td-web-hosting`.

## 텔레그램
- 지금: 알림 틀 T1(`tg/alert.py`, 급한 것만 소리), 모아 보내기 T3a(`digest.py`), 아래 단추 6개 T5(`hubs.py`, '/' 8개), '3반 진도'.
- 다음: 실측 1주 → T2 → T3b → T6 → T7, T4 따로. 새 알림은 `send` 말고 `alert`.

## 나이스·에듀파인
- 지금: 확장 `neis-work-auto/`(개인근무상황·편제, 세특 넣기 첫 단계, 실제 화면 구조 기록 → 학교 PC `data/structures/`, 읽기만), 모의 나이스 `web/neis-mock/`, [에듀파인] 메뉴(EF0·EF1, `desk/edufine.py`)·품의에 담기·품의 넣기 카드(시험 중).
- 다음: 나이스 결시자 확인·점수 파일(N2·N3·D1~D4). 에듀파인 .xls 바로 올리기 확인 → E3-2 → EF3a 기안 → EF2 엑셀 → EF5 → EF3b → EF4.
- 주의: 실제 나이스 쓰기는 학교 PC 확인 전 한 명만·점수 올리기 끔(`verified.js`). 단추는 허용 목록만, 기안기는 건드리지 않음.

## 쿨메신저
- 지금: 메신저에서 쓰기·답장·첨부를 바로 보냄. 쿨메신저 창은 화면 밖, 닫기 직전 쓰던 창 뒤(`desk/coolspot.py`).
- 다음: 학교 PC 기록 — 번쩍임 '창 자리', 조직도 멈춤 [까닭](`desk/cooltree.py`).
- 주의: 시험 쪽지는 선생님 본인에게만. 새 버전이면 스킬 `td-coolmsg-analyze`.

## 문서·편집기·AI 채팅
- 지금: 한글 편집기(rhwp)·댓글로 고치기, 문서 만들기 첫 단계(`web/js/docmake.js`, 양식 '바꿀 곳', 채팅 부탁은 창에), 엑셀 편집기, AI 채팅(🧠 기억·참고 파일 `refpick.js`·끊긴 답 이어 받기 `aicont.py`), 에이전트 AG1~3(`agent.py`, 1주 써 보기).
- 다음: 댓글에 참고 파일·엑셀에도 댓글. 12-24 점검 고침 재점검 → '문서 만들기 창'. 편집기 K5(선생님 말씀 뒤). G1·메모·한컴 붙이기는 학교 PC.

## 공유 준비·배포
- 지금: 내 자료 화면·날마다 자동 백업, 이름·학번 가림, 새 설치 기본값, 업데이트 서명 켜짐.
- 다음: 설정 도우미 질문 3개 이하.
- 주의: 공유본은 다른 선생님 자료가 이쪽(Firebase·GitHub·이 PC)에 남지 않게.

## 빠른 배포(빌드 기다림 줄이기)
- 지금: 판을 올린 머지만 배포(U0), 시험을 나눠 동시에(U1, PR 약 5분·main → Releases 약 10분), 문서 모양 검사는 PR 에서만 막음(배포와 따로).
- 다음: 서명 열쇠를 Environment `release` 로(선생님이 새 열쇠·비밀값 넣은 뒤) → U3b 안 켜지면 이전 판 → U2a·U2b 화면 빠른 길 → U3a.
- 주의: 판 안 올린 머지에서 `release` 가 '내보내지 않음' 은 정상. 자세한 것은 `docs/DESIGN.md` '빠른 배포', 스킬 `td-pr-merge`.

## 일하는 틀(지침·시험·머지)
- 지금: 늘 필요한 규칙만 `AGENTS.md`, 한 기능 규칙은 스킬, 시험이 막는 것은 시험에만. 9KB(이 파일 7KB)부터 노란 알림.
- 다음: 남은 뼈대 줄기는 다른 칸 몫 — S3 은 A 줄기 A4, S4(겹침 층·창 부품·desk.css 나누기)는 디자인 줄기, S6 은 디자인·T, S7 은 따로.
- 주의: 머지는 머지 전용 스레드만(스킬 `td-bundle-merge`).

## 나중 과제
바뀐 파일만 받기, 쪽지 [회수], 스마트폰식 사용성 묶음 2·3.
