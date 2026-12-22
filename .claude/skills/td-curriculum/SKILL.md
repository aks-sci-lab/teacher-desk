---
name: td-curriculum
description: teacher-desk 안 교육과정 앱(web/curriculum — 편제표·수강신청·확인서·집계·시수 통계·분반 편성·시간표, 예전 curriculum-planner)을 고치거나 시험할 때. "교육과정", "편제표", "수강신청", "시수표", "분반", "web/curriculum" 같은 말을 들었을 때.
---

# 교육과정 앱 고치기 (web/curriculum)

2026-12-08(C0)부터 교육과정 앱은 **업무 데스크 저장소의 `web/curriculum/` 가 원본**이다.
예전 저장소 `aks-sci-lab/curriculum-planner` 는 공개 사이트(학생 수강신청 링크)용으로만 남아 있고, 거기서 가져오는 도구(`tools/sync_curriculum.py`)는 없앴다. 그 저장소에는 쓰지 않는다.

## 가장 먼저: 선생님 자료를 지킨다
- 편성 자료는 PC 가 아니라 **브라우저 저장소**에 있다(localStorage `course-certificate-studio-v1` 등, IndexedDB `curriculum-workspace-db`·`curriculum-original-workbooks`·`curriculum-workspace-file`).
- 브라우저 자료는 **열린 주소(127.0.0.1:포트) + 저장 이름**에 묶인다. 주소·경로(`/curriculum/`)·저장 이름·IndexedDB 판 번호·표 이름을 바꾸면 선생님께 '빈 교육과정'이 보인다.
- 지킴이 시험 `tests/test_curriculum_names.py` 가 이름 목록을 고정해 둔다. 깨졌다면 이름을 되돌린다. 정말 바꿔야 하면 '옛 자료 읽기 → 새 자리에 쓰기 → 같은지 확인 → 옛 자료 30일 그대로' 순서 코드와 선생님 백업 확인을 먼저 갖추고, 선생님께 묻는다.
- 자료를 지우거나 옮기는 코드는 계획(교육과정 C0~C3, https://claude.ai/artifact/WGDbEQPGWgji4Y1xDcF9qV)에 있는 것만.
- 웹 화면(ssaem-easy)에는 교육과정을 올리지 않는다(`tools/build_web.py` `SKIP_WEB`). 웹 화면에서는 127.0.0.1 따로 창으로 연다.

## 파일 자리
| 무엇 | 어디 |
|---|---|
| 앱(화면·코드, 전역 스크립트·모듈 없음) | `web/curriculum/*.js`, `index.html` |
| 화면 모양 | `styles.css` 는 예전 tailwind 로 줄여 만든 파일 — **다시 만들지 않고 손대지 않는다.** 새 모양은 `curriculum-compact.css`(데스크가 더한 읽기 쉬운 파일)에 |
| 데스크에 붙이는 칸 | `web/js/views/curriculum.js`(iframe·올릴 파일 추천), 웹 수강신청 `web/curriculum/desk-course.js`(데스크 안에서만, 패널 id `supabaseTeacherPanel` 은 옛 이름 그대로) |
| 서버 쪽(헤더·CSP) | `desk/webguard.py` `CURRICULUM_CSP`, `/curriculum/` 서빙(`serve_static`) |
| 시험(npm 없음, CI) | `tests/curriculum/*.test.cjs` + `tests/test_curriculum_names.py` |
| 옛 수강신청 서버 규칙(Supabase SQL, 기록용) | `docs/curriculum/supabase/` — 데스크는 C2-4(2026-12-09)부터 안 씀. 지금 규칙은 `desk/evalcloud.rules` 의 courses |
| 원래 설계 문서 | `docs/curriculum/`(data-flow·분반·시간표 설계), 원래 작업 요령 전체 `docs/curriculum/작업요령-원본.md` |
| 사용 설명서 | `web/curriculum/README.md`(앱 안 링크가 가리킴) |

## 명령
```bash
node --test tests/curriculum/*.test.cjs            # 약 70초, 668개
python -m unittest tests.test_curriculum_names -v   # 자료 이름 지킴이
```
- 화면을 바꾸면 `td-ui-check` 로 데스크를 띄워 [교육과정] 화면을 눌러 본다. 가짜 학생(김가온·이하늘, '학생n')만.
- `index.html`·`test-bot.html` 의 `?v=` 캐시 문자열은 모두 한 값(`tests/curriculum/project-integrity.test.cjs`). 스크립트를 고치면 이 값을 같이 바꿔 브라우저가 새 파일을 받게 한다.
- `app-version.js` `APP_VERSION` 은 2026.11.34 에서 멈춤(화면·백업 기록용 글자일 뿐, 되살리기는 `backupVersion` 숫자만 봄). 교육과정은 이제 데스크 판(`desk/__init__.py` VERSION)으로 함께 나간다.

## 원래 요령 중 꼭 알 것 (자세한 건 `docs/curriculum/작업요령-원본.md`)
- **현 N학년 학생은 N+1학년 과목을 신청.** 단계 표시 번호와 내부 번호가 다르다: 1~4 같음, 7 = 5단계 시수 통계, 8 = 6단계 분반 편성, 6 = 7단계 시간표.
- 시험은 `app.js` 등에서 **함수 이름 표시로 코드를 잘라** `vm` 에 올린다(`functionSource(src, "function a(", "function b(")`). 함수 이름·순서를 바꾸거나 새 도우미를 그 구간 밖에 두면 깨진다 → 새 도우미는 쓰는 함수 바로 옆에.
- `app.js` 는 대부분 모듈보다 먼저 읽힌다. 다른 파일 함수는 `typeof x === "function"` 으로 확인하고 부른다.
- 백업 JSON(`type: "curriculum-workspace-backup"`, `backupVersion`) 모양을 바꾸면 예전 백업도 읽히게.
- 화면 조작 처리기에서는 `persistState()` 대신 `persistStateSoon()`, 표를 다시 그리면 `preserveViewDuring(...)`.
- 데스크에서 고친 곳(0.6.103): 1단계 입학생 편제표 카드 → 작은 칩(`cc-chip`), 업로드 옆 '더보기' 메뉴(`#curriculumMoreMenu`). 원래 저장소 판으로 되돌리지 않는다.

## PC 자동 백업 (C1, 2026-12-08)
- 창 쪽 `web/curriculum/desk-backup.js`(127.0.0.1 + 서버가 심은 `<meta name="desk-token">` 일 때만), 서버 `desk/api/curriculum.py`·`desk/curbackup.py`, 폴더 `data/curriculum-backups/`(하루 한 개·7일, `originals/` 원본 엑셀).
- 앱 전역 함수(`buildWorkspaceBackup`·`workspaceBackupGzip`·`restoreWorkspaceBackup(file, afterWrite, {confirmed})`·`workspaceHasWork`·`workspaceStartupReady`)를 그대로 부름 → **이 이름을 바꾸면 백업이 조용히 멈춤**. 고치면 아래 Playwright 확인을 다시.
- 확인 요령: 가짜 설정으로 앱을 켜고(td-ui-check) 창 A 에서 `state.students.push({id,name:'김가온',grade:'1',selections:[]}); persistState(); await deskCurriculumBackup.sendBackup({force:true})` → 새 브라우저 창 B 에서 열면 '되살릴까요?' → [되살리기] 뒤 `state.students.length`·원본 보관소 열쇠 확인.

## 편제표 변경 이력 (2026-12-22)
- `plan-history.js`(저절로 남기기·팝업) + `curriculum-versions.js`(이름 붙인 버전·비교 계산). 둘 다 `state.curriculumVersions[입학년도]` 한 목록. `draft` 버전은 `snapshot` 이 없고 `packed` 만 → 편제표가 필요하면 `planHistorySnapshot(version)`(비동기).
- 편제표에 새 칸을 더하면 `PLAN_HISTORY_LAYOUT_KEYS` 에 넣어야 그 칸만 고친 것도 버전으로 남는다. 화면용 칸은 `PLAN_HISTORY_SKIP`.
- 시험 `tests/curriculum/plan-history.test.cjs`. 눌러 볼 때 `await planHistoryCheck()` 를 부르면 몇 초 안 기다려도 된다.

## 교과 협의록 반영 (2026-12-22)
- AI 읽기 `desk/curminutes.py`(동작 이름 `ACTIONS`) ↔ 맞춰 보기 `minutes-plan.js`(`MINUTES_KINDS`) 는 이름이 같아야 한다. 동작을 더하면 둘 다 + 지시문 `RULES`.
- `MinutesAsk` = 선생님이 정하면 되는 것. `need` 가 `year`·`group` 이면 그 줄에 고르기 칸이 생긴다.
- 시험용 가짜 편제표는 `tests/curriculum/helpers/plan-context.cjs`. 눌러 볼 때는 `ai.ask` 를 바꿔치기한 뒤 `desk.py` 를 `runpy` 로 켜면 진짜 AI 없이 된다. Playwright `setInputFiles` 는 한글 파일 이름 길이면 조용히 안 될 수 있으니 `{name, mimeType, buffer}` 로 넣는다.

## 폐강 과목 빼기 (2026-12-22)
- `closed-courses.js`: `annualClosedCohorts` 가 `buildAnnualPlan`(app.js) 안에 낀다. 전학년 표를 만드는 새 길을 더하면 여기도 거쳐야 폐강 과목이 되살아나지 않는다.
- `buildAnnualCurriculumDataLayout` 은 같은 과목의 둘째 행을 `과목@2` 로 구분한다.

## 과목별 인원 표·파일 추천 (2026-12-22)
- 결과가 있는지는 `state.students.length` 로 보지 말고 `roundHasResults(data)`. 과목별 인원 표(`result-summary.js`)로 올린 학년은 학생이 0명이고 과목에 `tally` 가 있다. app.js 일부만 올리는 시험은 `helpers/round-helpers.cjs` 를 같이 올린다.
- 새 파일 칸(`<input type=file>`)을 만들면 `web/js/views/curriculum.js` 의 `CUR_UPLOADS` 표와 `desk/uploadsuggest.py` 의 종류에 한 줄씩. 웹 화면(주소가 다른 창)까지 확인할 것.
- 눌러 보기 전에 앞 실행의 자료가 PC 자동 백업으로 되살아날 수 있다 → 차수·확정·전학년 표를 먼저 비운다.

## 웹 수강신청 Firebase (C2, 2026-12-08~)
- 교사 쪽 일은 데스크 서버 `desk/coursecloud.py`(평가 클라우드 `EvalCloud` 연결·REST 도우미를 빌려 씀), 길 `/api/coursecloud`(action: create·open·close·pull·results·codes·release·reissue·select·next_round·usage·delete). 교육과정 창은 데스크 API 만 부름 — 브라우저에 클라우드 열쇠 없음.
- 클라우드 자리에는 학년·반·번호·과목만. **이름·학번 칸이 오면 거절**(시험 `tests/test_coursecloud.py`). 이름은 창이 명렬로 붙임.
- 규칙은 `desk/evalcloud.rules` 의 `courses` 부분. 고치면 `npx --yes firebase-tools@13.35.1 emulators:exec --config tests/firebase.json --project demo-td-eval --only firestore,auth "node --test --test-concurrency=1 tests/eval-rules.test.mjs tests/course-rules.test.mjs"`(java 필요, 이 클라우드 세션에 있음). **두 파일을 동시에 돌리면 규칙을 서로 덮어 실패**하므로 `--test-concurrency=1`. 규칙을 바꾸면 선생님이 [규칙 복사]로 다시 게시해야 함 → `_rules/c2` 판 이름도 올릴 것.
- 학생 페이지 `pass/course/`(계산 `js/pick.js` — node 시험 `tests/course-student.test.mjs`, 클라우드 `js/course.js` — 에뮬레이터 시험). 화면 확인은 에뮬레이터 안에서 Playwright `page.route(/googleapis\.com/)` 로 에뮬레이터에 넘기면 CSP 를 안 건드리고 진짜 흐름 그대로 볼 수 있음.
- 교육과정 창 쪽은 `web/curriculum/desk-course.js`(127.0.0.1+데스크 토큰일 때만, 앱 전역 함수 재사용·`window.deskCourseCloud`). Playwright 로 볼 때는 `switchWorkflowStep(2)` 뒤 `#applicationOnlineTab` 을 눌러야 칸이 보임. 새 저장 이름을 만들면 `tests/test_curriculum_names.py` 목록에 더할 것.
- 가짜 Firebase(`tests/fake_firebase.py`)는 규칙을 흉내 내지 않음. runQuery 는 조건 없음·EQUAL·시각 GREATER_THAN_OR_EQUAL 만.

## 아직 남은 계획 (C2~C3)
- C2 끝(0.6.214 + C2-4): Supabase 코드·구글 로그인·테스트봇·옛 학생 입구(#student)는 없음. 데스크 밖(file://)에서 열면 웹 수강신청 칸은 '업무 데스크 안에서만' 안내. 진짜 Firebase 예행연습 요령: 교사 쪽은 선생님 gcloud 로그인(관리자 권한)으로 `CourseCloud` 를 부르고, 학생 쪽은 node 로 `pass/course/js/course.js` 를 진짜 프로젝트에(익명). 관리자 서명 토큰으로 교사 흉내는 막힘 — 교사 규칙은 에뮬레이터 시험으로.
- C2-5: 자료 원본은 PC(`web/curriculum/desk-backup.js` + `desk/curbackup.py` current.json 판 번호). 앱 저장 코드는 그대로 두고 저장 시각(`workspaceBrowserSavedAt`)을 보고 3초 안에 PC 로, 열 때는 `restoreWorkspaceBackup(…, {confirmed:true})` 로 맞춤(창이 다시 열림 → sessionStorage `desk-curriculum-pc-restoring` 로 판 기록). 두 브라우저 맞추기 시험: Playwright `browser.newContext()` 두 개(저장소가 따로)로 A 저장 → B 열기 → B 고침 → A `deskCurriculumBackup.syncWithPc()`. 웹 화면 흉내: `tools/build_web.py --out /tmp/webdist --keep 1` 뒤 `context.route(/ssaem-easy\.web\.app/)` 로 dist 파일을 주고, `/open` 의 Location 으로 바로 `goto`(리다이렉트는 route 안 걸림), 크롬 실행 인자 `--disable-features=LocalNetworkAccessChecks`.
- C3: 화면 기준값 맞추기, 600줄 넘는 파일 나누기(app.js 9,500줄 — 함수 이름 표시 시험과 같이 옮길 것).

## 학급 편성·압핀·시간표 시뮬레이션 (G0~G4, 2026-12-09~)
- 계획 https://claude.ai/artifact/KH55psnXiEQ729REkU2Gr7 (rev 4 가 검토 반영), 검토 https://claude.ai/artifact/SaUgcQMzSkEFgv6SbhCCGE.
- G1 계산 = `web/curriculum/homeroom-assign.js`(순수 계산, 담금질, `index.html` 에 아직 안 넣음), 시험 `tests/curriculum/homeroom-assign.test.cjs`(가짜 307명·11반). 꼭 지킬 것(분리·합반·고정·학급 단위 과목·반 인원)은 결과에서 다시 셈(`metrics.*Violations`).
- 결과는 새 저장 자리가 아니라 6단계 내년 반 배정표 `state.classSections.classMaps[현학년]`(`homeroomNumbering` 이 `{classroom, number}` 모양을 만듦)과 `entry.classUnit.assign`(`result.unitAssign`)에 쓴다(G2). 명렬은 `state.applicationRosters`.
- 성적은 이 PC 안에서만, 원본 성적 엑셀은 원본 보관소에 넣지 않음. 선생님이 올린 실제 엑셀(실명)은 저장소·시험에 넣지 않는다.
- 데스크 CSP 가 `blob:` Worker 를 막음(G0 에서 `worker-src 'self' blob:`). 일꾼이 없으면 `homeroomAssignStart(...).step(n)` 으로 조금씩.
- 올해 파일: 읽기 `yearfile-import.js`(순수, 시험 `yearfile-import.test.cjs`) + 팝업 `yearfile-view.js`(6단계 [올해 파일 올리기]). 반 편성 결과의 성별·성적·분리/합반은 `state.classSections.homeroom[현학년]`(이름 없음, `classSectionsRestore` 가 이 열쇠를 살림). 블록 배정 → `yearfilePins` 가 과목별로 파일 분반(블록·순번)과 앱 분반(ord)을 짝지어 `pins.sections`·`pins.students`. Playwright `setInputFiles` 는 한글 파일 이름이면 change 가 안 올 수 있음 → 시험 파일은 영어 이름.
- G2 화면 `homeroom-view.js`: 6단계 [학급 편성](개발자 모드만 — 데스크 `/api/state` 의 `settings.dev_mode`, 시험은 주소 `?dev=1`). 편성안은 `homeroom[현학년].plan`(assign·rooms·maxSize·priority·numbering), 이름은 저장 안 하고 창 메모리(차수 명렬·올린 파일)에서만. 끌기는 pointer 이벤트 + `homeroomMoveTargets`. Playwright 확인은 가짜 300명 엑셀을 [올해 파일 올리기]로 넣은 뒤.
