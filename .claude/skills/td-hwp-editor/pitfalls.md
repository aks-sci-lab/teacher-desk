# 지난 버그와 교훈 (한 줄씩, 고친 버전)

출처: `docs/CHANGELOG.md`, `docs/DESIGN.md` '한글 편집기', `docs/HANDOFF.md`, git 커밋 기록, 하위 작업 보고(0.6.101·0.6.104). 새로 배우면 맨 아래 묶음에 더함.

## 그리기·열기
- **쪽 SVG id 겹침**: rhwp `renderPageSvg` 가 자르기 틀 id(`body-clip-N`·`cell-clip-N`)를 쪽마다 같은 번호로 씀 → 여러 쪽을 한 화면에 붙이면 `url(#id)` 가 첫 쪽 것을 가리켜 다른 쪽 표 칸 글이 안 보이거나 엉뚱한 칸에 보임("줄 밀림"). 문서·저장 파일은 멀쩡, 화면만 문제 → `scopeSvgIds(svg, '<uid>p<쪽>-')`, 탭마다 `uid` 도 다름. 바뀐 쪽 비교는 바꾸기 전 SVG 로. (0.6.58)
- **칸 안 글상자 때문에 문서가 안 열림**("렌더링 오류: 문단 22 범위 초과"): 글상자 글이 `cellIndex 65534` 경로 + 칸 문단 번호가 든 `parentParaIdx` 로 옴 → `pageSlots` 에서 건너뛰고, 못 읽는 칸은 `s.bad` 로 그 칸만 뺌, `fromHit` 은 null(커서 안 둠). (0.6.62, 처음 0.6.61)
- **엔진 기본 빈 문서**(`createEmpty`)는 글꼴·구역 정의가 없어 쓰지 않음 → 서버 `GET /api/hwpedit/blank`(`docwrite.hwpx_bytes('', title='새 문서')`). (0.6.54)
- **'양식' 폴더가 비면 [양식에서 시작]이 막힘** → 비면 바로 빈 문서, 양식 폴더는 색인 없이 디스크에서 읽음. (0.6.54)
- **큰 파일**: 저장을 base64 JSON 으로 보내 15MB 에서 막힘 → 파일 그대로(`api.postBytes`, octet-stream, 200MB). 그림을 줄여 열면 저장 때 그림이 망가지므로 열 때는 원본 그대로. (0.6.60/0.6.64)
- **파이썬 3.12** 에서 mmap 을 `zipfile` 에 넘기면 `seekable` 이 없어 실패 → 고침(색인 쪽, 커밋 3085087). (0.6.64)
- 암호·배포용 문서는 `new HwpDocument` 에서 실패 → "암호가 걸렸거나 배포용 문서일 수 있어요" 로 안내.

## 커서·입력·속도
- **글자마다 모든 쪽을 다시 그리면 느림**(11쪽 문서 한 글자 1.3초, Backspace 4.3초) → 바뀐 쪽부터 다시 그려 전과 같으면 멈춤, 화면 밖 뒤쪽은 손 멈춘 뒤, 칸 표시는 한 번에 훑기 → 약 0.12초. (0.6.56)
- **타이핑 중 칸 자리·도구 막대·색인·AI 창 갱신이 느림** → SVG·칸·선택 세 층으로 나누고 치는 중엔 SVG·커서만, 260ms 멈추면 `flushTyping`. 저장·되돌리기·도구·클릭 직전엔 동기 flush. (0.6.67)
- **문서를 여러 개 열수록 입력이 느려짐**: 엔진은 오래 써도 그대로였고, CSS `body:has(#app … #dock)` 이 DOM 이 바뀔 때마다 화면 전체(숨은 탭 포함)를 훑은 것 → `body:has(> …)` 만(시험 `test_ui_rules`). 조합 글자는 `C.replaceRange`(beginBatch~endBatch, 쪽 나누기 한 번·엔진 기록 비움). 재기: 문서 5개, CDP `Performance.getMetrics` 의 RecalcStyle·Task 를 글자 수로 나눔. (2026-12-22)
- **지연 쪽 나누기**(`…DeferredPagination`)를 쓰면 첫 글자 서식이 0.2초 늦게 보임 → 0.6.70 에서 끔(빠르게 하려면 다른 길로). (0.6.70)
- **글자마다 쪽 SVG 를 `innerHTML` 로 통째로 갈면 느림**(다시 읽기·쪽 전체 배치·그림 다시 풀기, 4배 느린 CPU 237ms) → `svgpatch.js` 로 바뀐 줄만. 줄 자리(y)가 같으면 다음 쪽은 멈춘 뒤, 조합 미리 보기 글자 모양은 커서 줄 근처만 재기 → 138ms. 쪽 SVG 를 다른 곳에서 고치면 `wrap._svgHtml` 과 어긋나니 고치지 말 것. (2026-12-08)
- **영어처럼 조합 없는 글자를 `input` 마다 바로 넣고 그리면** 빨리 칠 때 브라우저가 글쇠만 처리하고 그리기를 미뤄 여러 단어가 한꺼번에 나타남 → `queueText` 로 모아 rAF 에 한 번, 커서·문서를 바꾸기 전엔 `flushText`. Playwright `keyboard.type` 은 글쇠마다 기다려 재현 안 됨 → CDP `Input.dispatchKeyEvent` 를 기다리지 않고 60ms 간격으로 보내 잼. (2026-12-08)
- **확대·축소 때 WASM 다시 그리기**가 느림 → CSS `scale` 만. (0.6.67)
- **한글 조합 미리 보기 서식이 따로 놂**: 엔진 속성 이름을 `fontName` 으로 잘못 읽어 늘 얇은 바탕체 → `fontFamily` + 커서 옆 SVG `<text>` 의 실제 글꼴·굵기·크기·색을 읽음(`sampleNearestSvgStyle`). (0.6.84)
- **조합 중에 뒤쪽 타이머(`flushTyping`·`laterPages`)가 끼어들어 자음이 떨어짐** → `this.composing` 이면 미룸, `compositionstart` 에 타이머 끔. (0.6.84)
- IME: 글자는 `compositionend` 의 `e.data` 만 넣음, `textarea.value` 를 읽지 않음, 조합 중 `keydown`(keyCode 229) 은 입력기에 맡김. (0.6.56)
- 단축키는 `e.code` 로 봄(한글 입력 상태에서도 Ctrl+S 등이 되게). (0.6.46)
- Backspace/Delete 로 **표가 든 문단과 합치면 표가 망가질 수 있음** → `holdsTable` 이면 안 합침, ←→ 는 표 문단을 건너뜀. (0.6.56)
- **안쪽 표가 든 칸을 통째로 쓰면 안쪽 표가 지워짐** → 글 문단 하나씩(`cellpara`). (0.6.46)
- 글 바꾸기는 같은 앞뒤를 두고 가운데만(`diff`, 유니코드 글자 단위) — 손대지 않은 글자의 굵게·색이 남음. (0.6.46)
- 선택 범위는 같은 본문 구역 또는 같은 표 칸 안만(`sameContainer`). 다른 칸끼리 묶지 않음. (0.6.67)
- 리뷰 반영(0.6.44~46): 다시 그리면 열린 고치기 상자 글이 버려짐 → 저장·내보내기 전 `pendingApply` 먼저, 저장 안 한 탭 닫기 전에 물음, 동시 저장 잠금(서버 `_SAVE_LOCK`·화면 `saving`/`saveAgain`), 탭 id 에 파일 이름 안 넣음, 저장 상태는 문서 번호(`rev`)로 비교(저장 중 고친 것은 '저장 전'), 위 막대에서 Ctrl+F 는 브라우저 찾기.

## 표
- rhwp 0.9.1 은 **칸이 합쳐진 표**에 줄·칸을 더하거나 지우면 열 너비가 틀어짐(학교 교과협의록 서식) → `hasMerged` 면 막고 "한글에서 고쳐 주세요". 칸 합치기·경계 끌기(`resizeTableCells`)는 됨. (0.6.46)
  - 2026-12-11 줄·칸 **지우기**는 합친 칸 표도 풂(`web/js/hwp/rowcol.js`): 가짜 표(세로·가로 합친 칸)에선 너비가 맞았음. 지운 뒤 `sane()`(줄마다 너비 합 같음)·줄/칸 수를 재서 틀어지면 오류 → `change` 가 되돌림. 표 통째 지우기 `deleteTableControl(sec, pp, ctrl)`.
  - K4a(12-21) **더하기**도 풂(`rowcol.js insert`, 엔진 0.9.2): 합친 칸 안에 넣으면 그 칸이 늘고 끝 아래면 그대로, 가로로 합친 줄 아래에 넣으면 새 줄도 같은 모양으로 합쳐짐. `hasMerged`·`plainTable`·`TABLE.rowBelow/colRight/deleteRow/deleteCol` 은 없앰 → 줄·칸 일은 모두 `rowcol.js`(블록 `{table,r1,c1,r2,c2}`). 표 나누기 `splitTable(sec,pp,ctrl,줄)` 은 0줄·끝 줄·합친 칸이 걸친 줄에서 **Error 가 아닌 값**을 던짐(message 없음) → 미리 막고 감쌈. 뒤 표는 `backParaIdx` 문단의 컨트롤 0, 두 표 사이 빈 문단 하나. `mergeTableWithNext` 는 사이에 글이 있으면 던지고, 칸 수가 달라도 붙지만 너비가 다르면 줄마다 틀어짐. 둘 다 경로판 없음.
- 칸을 더해도 표 너비 그대로: 모든 칸 **파일 너비**를 같은 비율로 줄임(`rowcol.js keepWidth`, 합친 칸 표도 줄마다 반올림 차이뿐). (0.6.46 → K4a)
- K4b 블록 계산은 한컴처럼 **결과 칸(맨 아래 빈 줄·맨 오른쪽 빈 칸)까지 블록에 넣어야** 함, 없으면 막음. 칸 블록 Ctrl+Shift+S 는 저장(Ctrl+S)보다 먼저 봄(`hwpkeys.js`). 크롬 보통 탭이 Ctrl+Shift+A 를 가져가는지는 학교 PC 확인.
- 새 표 줄 높이가 빠듯함 — 아직 남은 일. (HANDOFF)
- 문단 여백: 엔진이 읽을 땐 px, 넣을 땐 1pt=200 (`pxToPt`·`PARA_UNIT_PER_PT`). 읽은 값을 그대로 넣으면 틀어짐. (0.6.46)

## 그림
- **본문에 넣은 그림이 쪽 맨 위 왼쪽에 뜸**: `insertPicture` 기본이 용지 기준 (0,0) 떠 있는 그림 → 바로 `treatAsChar: true`. (0.6.91)
- **원래 크기보다 크게 넣으면 엔진이 잘라 낸 그림으로 적음** → `naturalW/H` 를 넣는 크기(`width/75`)와 같게. (0.6.91)
- **커서가 한 글자 건너뜀**: `insertPicture` 가 주는 `logicalOffset` 은 그림을 센 번호 → 커서 `off` 는 그대로 둠. (0.6.91)
- 붙여넣기: 클립보드에 글과 그림이 같이 있으면 글이 먼저. 그림만 있을 때 `PIC.insertAt` 으로 커서 자리에, 가로 8cm 안(칸이면 칸 너비 92% 안). (0.6.91)
- 사진 읽기·줄이기는 브라우저 canvas 로만(이 PC 밖으로 안 나감). webp 등은 png 로, jpg 로 바꿀 땐 투명한 곳을 흰색으로. (0.6.91)
- **표 칸 그림이 칸에 갇힘**: 엔진 기본이 `Column/Para` + `restrictInPage:true`(오른쪽 200px 끌면 160px 만 가고 칸 끝에서 멈춤) + 우리 코드의 `Math.max(0, …)` 가 위·왼쪽도 막음 → 같은 칸이면 칸 안, 다른 칸이면 `relocateFloatingPicture`, 표 밖이면 본문으로 꺼냄. 학교 서식은 거의 표라 대부분 이 경우. (0.6.101)
- **본문 그림을 옮기면 커서가 있던 줄 글이 갈라짐**: `textWrap: Square` 가 남아 있었음(자리 계산은 오차 0) → `InFrontOfText` + `restrictInPage:false` + `allowOverlap:true`. `TopAndBottom` 은 아래 글을 통째로 밀어 안 씀. (0.6.101)
- '글자처럼'으로 되돌릴 땐 `textWrap: 'Square'` 도 같이(글 앞으로 상태가 남지 않게). (0.6.101)
- 칸 그림 자리는 px 로 바로 못 맞춤 → 놓고 재고 차이만큼 다시, 최대 4번(`placeInCell`). (0.6.101)
- 꺼낸 그림이 붙인 줄 때문에 다른 쪽에 나오면 되돌리고 다음 줄, 없으면 칸 안에 둠. (0.6.101)
- **다른 쪽에 놓아도 원래 쪽에 나옴**: 용지 기준 자리는 붙은 문단의 쪽 기준 → 그 쪽에서 시작하는 문단에 다시 붙임(`PIC.moveToPage`). (0.6.104)
- **글자처럼 그림은 옮겨 붙이기 거절**("글자처럼 취급하는 그림은 옮겨 붙일 수 없습니다", 예외로 던짐) → 먼저 띄움. (0.6.104)
- **옮긴 그림이 앞 쪽으로 끌려감**: 1쪽 표 칸 사진을 빼서 칸이 줄자 2쪽 첫 문단이 1쪽으로 넘어가며 거기 붙은 그림도 따라감 → 그 쪽의 맨 첫·끝 문단은 뒤로 미룸, 옮긴 뒤 다시 재서 확인. 앞 쪽 글이 몇 줄 넘게 바뀌면 여전히 따라갈 수 있음(한글도 같음). (0.6.104)
- 쪽이 통째로 앞에서 이어진 표라 시작하는 문단이 없으면 놓은 곳의 표 칸 안으로(알림), 칸도 없으면 "표로 꽉 차 있어" 알림·그대로. (0.6.104)
- 끄는 그림자를 쪽 안(`translate`)에 두면 쪽 경계에서 잘림 → `document.body` 에 `position: fixed`. 놓을 쪽은 그림자 가운데로, 자리는 왼쪽 위로. (0.6.104)
- 화면 밖 쪽은 아직 안 그려져 있음(`unrendered`) → 그 쪽으로 옮긴 뒤 바로 그려야 그림을 계속 고를 수 있음. (0.6.104)
- 본문 그림을 표 위에 놓아도 칸에 넣지 않음(칸 높이가 바뀌어 표가 밀리므로). (0.6.101)

## 저장·판·탭
- 원본은 덮어쓰지 않음: 처음 저장만 새 파일, 그 뒤는 그 파일에 이어 저장(_고침2·_고침3 이 쌓이지 않게). 덮어쓰는 것은 판 기록(meta.json)이 가리키는, 편집기가 만든 파일뿐. (0.6.57)
- 같은 내용이면 새 판을 안 만듦. 되돌리기 = 지금 내용을 먼저 판으로 남기고 그 판 바이트로 새로 엶(Ctrl+Z 기록은 비움). (0.6.57)
- '그림 줄여서 저장'은 hwpx 만, 긴 변 1600px 넘는 jpg·png 만, 작아질 때만 바꿈 → 여러 번 저장해도 더 나빠지지 않음. (0.6.60/0.6.64)
- 다시 열면 열어 둔 탭 복원(`localStorage`), 비활성 탭은 누를 때 불러옴, 저장된 `_고침` 파일은 원본 대신 그 파일로. (0.6.77)
- 문서 탭은 '문서 작성' 메뉴 안에서만 보임. (0.6.71)

## 엔진 받기·시험
- 28MB WASM 은 저장소에 넣지 않음 → jsdelivr + SHA-256 `e2e56dfd…abc1`(`RHWP_WASM_SHA256`). CSP 에 `'wasm-unsafe-eval'`·connect-src jsdelivr 가 있어야 함(`desk/server.py`). (0.6.46)
- 작업 PC 에 엔진이 없으면 `npm pack @rhwp/core@<core.js 의 RHWP_VERSION>` 로 같은 버전을 받아 지문이 같은지 확인하고 시험. (0.6.91, 12-14 부터 0.9.2)
- 표 모양 검사는 화면 상자(`getTableCellBboxes` w)만 보면 안 됨: 0.9.1 은 화면은 고른데 파일만 틀어진 적 있음 → `tablecheck.js` 로 파일 값도. (E1 12-14)
- Playwright 에서 jsdelivr 가 막혀 있으면 `page.route` 로 WASM 을 로컬 파일로 돌려줌. (0.6.104)
- CI node 시험 목록(`.github/workflows/desk-portable.yml`)에 `hwp_caret`·`hwp_slots`·`hwp_shrink`·`hwpedit-session` 이 빠져 있음(REVAMP F18, 대기). 그 파일들은 로컬에서 꼭 돌림.
- node 엔진은 큰 표를 쪽마다 나누지 않음(HANDOFF) → 쪽 전체가 표인 경우는 가짜 doc 객체로. 실제 한글 프로그램에서 저장본 열기는 아직 아무도 확인 못 함.

## 0.6.116
- **다음 쪽으로 이어진 칸에서 커서가 칸 한가운데**: 칸 세로 정렬 '가운데'(기본 1)면 엔진이 이어진 부분을 그 쪽 칸 가운데에 그림 → [세로 위](`TABLE.setVAlign`). 엔진이 만든 표는 `pageBreak="NONE"` 이라 node 로는 안 나뉨 → hwpx 글에서 `CELL` 로 바꿔 다시 열면 나뉨(시험 `splitRows`).
- **표 칸 그림이 글 줄 위로 못 감**: 엔진 기본 Square+restrictInPage+allowOverlap false. 칸 안 Square/TopAndBottom 은 글을 비켜 그리지 못하고 그림만 칸 위로 튐 → 칸 안은 InFrontOfText/BehindText 만.
- 사용자가 "표를 누르니 묶여서 골라져" 하면 먼저 그게 **사진**(캡처)인지 확인 — [삭제] 막대는 그림에만 있음.

## 0.6.117 칸 블록
- `splitTableCellsInRange`·`equalizeTableCellSizes` 는 격자를 다시 나눠 블록 밖 칸이 합친 칸이 됨(3×3 가운데 1×2 나누기 → 9칸이 10칸). 시험 기대값을 칸 수로 쓸 때 주의.
- 블록 겹그림(`.hwp-cblock`)은 `.hwp-inner` 에 직접 붙임 — `selWrap` 은 `drawSelection`, `hitWrap` 은 `fillHits` 가 비움. `render()` 끝에서 `BL.draw`.
- 12-23: 블록은 쪽마다 겹 하나(`.hwp-cblock`, 투명도 .16 은 겹에) 안에 칸 조각 `<i>`(진한 색, 0.5px 씩 겹침) — 칸마다 투명 상자를 따로 그리면 이음매·겹친 곳이 진해짐. 블록 동안 `.hwp-wrap.cblocking` 이 글 칸 표시(`.hwp-hit` 올림·`.on`)를 숨김. 블록 자리 재는 곳은 `.hwp-cblock i`. Shift+방향키는 움직이는 끝 칸 `er·ec` 에서 이어 감(합친 칸 안에 머물면 한 칸 더).
- Playwright 가짜 문서 1쪽 첫 칸에는 사진이 있어 누르면 사진이 골라짐 → 칸 시험은 빈 칸(세 번째)으로.

## 0.6.119 찾기·글꼴·쪽 나누기
- `applyCharFormat(..., {fontFamily:'맑은 고딕'})` 은 ok 를 돌려주지만 글꼴이 안 바뀜 → `findOrCreateFontId(이름)` 으로 번호를 받아 `{fontId}`.
- `searchAllText(q, cs, true)` 결과 중 표 칸은 `cellContext {parentPara, ctrlIdx, cellIdx, cellPara}` → 커서 자리 `{para: parentPara, cell: {pp: parentPara, path: [{controlIndex, cellIndex, cellParaIndex}]}}` (`textops.matchRange`).
- `replaceText` 는 본문만. 표 칸은 `S.deleteSelection` + `C.insert`.
- `insertPageBreak` 는 `{paraIdx, charOffset}` = 새 쪽 첫 자리. 쪽 수는 남은 글이 짧으면 그대로일 수 있음(Playwright 에서 쪽 수로 확인하지 말 것).

## 0.6.136 표 칸 그림
- `insertPictureInCell` 은 '어울림'(떠 있는 그림)으로 넣음 → 큰 칸에선 다음 쪽 칸 맨 위로 튐. 넣자마자 `treatAsChar:true`.
- 한컴에서 만든 hwp 서식은 그림을 글자처럼으로 바꿔도 그 문단 줄 높이를 엔진이 다시 안 잼(칸이 안 늘고 그림이 잘림). 가짜 hwpx 로는 재현 안 됨 → 빈칸 넣었다 지우기(`reflowCellPara`). 진짜 서식으로 꼭 확인.
- 글자처럼 그림이 줄 글 뒤에 붙으면 엔진이 다음 줄로 안 넘겨 칸 밖이 잘림 → 큰 그림은 문단을 나눠 제 줄에.
- 크롬 보통 탭은 Ctrl+N·Ctrl+T·Ctrl+Shift+T 를 페이지에 안 줌(전용 창 `--app` 에서만 받음). Playwright 는 브라우저 단축키를 안 거쳐서 시험에선 다 되는 것처럼 보임 → 그 일은 단추·오른쪽 클릭에도 남기고 학교 PC 에서 확인. (K1 12-14)

## 12-15 표 칸 화살표
- 표 첫 줄 칸에서 `moveVertical` ↑ 는 표만 든 빈 문단(표 자리)을 줌 → 그 자리에서 한 번 더 옮겨야 표 위 글(`caret.js` `moveV`). `createTable` 은 `{paraIdx, controlIdx}` = 표가 든 문단 → 만든 뒤 커서를 그 첫 칸에 둬야 함(안 두면 커서가 표 자리에 남아 글·화살표가 안 먹음).
- 화살표가 `caretKey` 로 가려면 초점이 글쓰기 칸(`ed.ime`)이어야 함. 작은 창(`ed.dialog`)을 닫으며 `desk` 에 초점을 주면 화살표가 '칸 고르기(nearest)' 길로 빠져 Playwright 에선 되는 것처럼 보임 → 시험에서 `document.activeElement === ed.ime` 도 볼 것.
- 칸 블록 위 작은 막대는 없앰(12-15 "메뉴 파편화") — 표 일 단추는 왼쪽 [표] 묶음·오른쪽 클릭에만 더한다.
- **한컴이 못 여는 hwp**(12-15): 엔진 손실 보고가 0이어도 한컴은 안 열 수 있음. 칸을 칸마다 위아래로 합쳐 생긴 '칸 없는 줄'(TABLE 레코드 rowSizes 에 0)이 원인이었음 → 저장 직전 `dropEmptyRowsAll`. 비슷한 신고가 오면 olefile 로 BodyText 를 풀어(zlib -15) 레코드(태그 10비트·수준 10비트·크기 12비트)를 훑고, 표마다 rowSizes·칸 수·LIST_HEADER 문단 수를 맞춰 볼 것. 의심 고침은 파일 두 벌(하나씩 뺀 것)로 선생님께 한컴에서 열어 봐 달라고 해서 원인을 가름.
- **표 속 표**: 표 일 경로판 중 `resizeTableCellsByPath`·`getCellPropertiesByPath` 는 경로 끝 단계에 `cellIndex` 가 없으면 "JSON 필드 'cellIndex' 없음" — 표 일(합치기·줄 지우기 등)은 끝 단계 칸 번호를 안 보므로 늘 칸 경로(`cellblock.js` `cellPath(r, 0)`)로 부른다. `moveVertical`(평면판)에 표 속 표 칸을 주면 끝 단계만 봐서 바깥 표 칸으로 튐 → `moveVerticalByPath`. 바깥 칸에서 ↓ 하면 엔진은 표만 든 칸 문단(글 0)을 주고, 그 문단에서 다시 ↓ 하면 표를 건너뜀 → 직접 표 속 표 첫 줄로(`intoInner`).
- **메모**: `renderPageSvg` 에 메모가 안 그려짐 → 편집기가 `views/hwpmemo.js` 로 칠하기·말풍선. `getMemoList` 의 `page` 는 1부터(쪽 번호) — 자리는 `getCursorRect` 로 다시 잼. 경로는 `{type:'cell', controlIndex, cellIndex, paraIndex}` → 편집기 경로로 바꿀 것(`hwp/memo.js` `anchorOf`). 엔진이 만든 메모도 DocInfo 에 MEMO_SHAPE 없이 저장되는데 한컴에서 열림(12-15 선생님 확인, 한컴이 만든 메모 문서).
- **댓글로 고치기**(메모와 다름, 파일에 안 남음): 댓글 자리는 칸 열쇠로 기억하므로 문서가 바뀌면 `CMT.sync`(`views/hwpcomment.js`)가 옮김. 안 그린 쪽이 있으면 칸 목록이 비어 자리를 잃으니, 넣기 직전에는 `comment.js` `allSlots` 로 엔진에서 다시 읽음.
- **복사·붙이기**: 엔진 안 클립보드는 문서마다 따로(다른 탭 `pasteInternal` → `clipboard empty`). `exportSelectionHtml` 은 표·빈 문단을 빼먹음 → `hwp/clip.js` 가 문단마다·표는 직접. 본문 `pasteHtml` 의 자리·돌려준 `charOffset` 은 **논리 자리**(`textToLogicalOffset`), 칸판은 글자 자리. 표가 든 HTML 은 첫 문단을 커서 문단에 잇지 않고 새 문단으로 넣음, 표로 끝나면 커서가 표 문단에 옴 → 다음 문단으로. 칸 안에 `<table>` 을 `pasteHtmlInCellByPath` 하면 표가 아니라 글만 들어감. 붙이기 사건 HTML 은 크롬이 `<html><body>` 로 쌈(StartFragment 없음).
- **창·찾기·색(D3)**: 새 설정 창은 `ed.dialog(제목, 몸통, 할 일, { okLabel })`(= `edkit/dialog.js` `editDialog`, 엑셀도 같은 것) — 직접 `div.hwp-dlg` 를 만들지 말 것. 창은 `document.body` 의 `modal` 이라 `ed.wrap` 안을 찾지 말고 `.ed-dlg-box`, 단추는 `.modal-foot` 에 있음. 색 고르기는 `edkit/colors.js` `colorPop`/`swatchRow`(색 비교는 `sameColor`). 찾기 창 손잡이는 `ed.finder`(`ed.findBox` 는 옛 색인 입력 칸이라 같은 이름을 쓰면 F2 가 안 열림 — `hwpkeys` 의 `go()` 는 `guarded` 라 오류가 알림 한 줄로만 남음).
- **쪽 모양(K3, `hwp/pageops.js`)**: `getPageDef` 는 HWPUNIT(1mm = 7200/25.4), 가로 용지도 width<height 그대로 `landscape:true`(화면 `getPageInfo` 만 가로). 쪽 번호 `setPageNumberPosition(sec, 자리 0~10, 모양, 줄표)` — 모양 0 1,2,3 · 1 ① · 2 I · 3 i · 4 A · 5 a · 8 가 · 13 一, 다시 부르면 옛 것을 지우고 넣음(자리 0 = 없음). 시작 번호는 `getSectionDef().pageNum`(0 = 이어서). 머리말 applyTo 0 양 쪽 · 1 짝수 · 2 홀수, 있는데 `createHeaderFooter` 또 부르면 오류 → `getHeaderFooterEditTarget(쪽, isHeader)` 로 그 쪽에 나오는 것을 고름. `replaceRangeInHeaderFooter` 는 '\n' 을 문단으로 나눔. 머리말 안 쪽 번호 같은 개체는 `getHeaderFooter().text` 에 빈칸 하나로 보여 통째로 바꾸면 사라짐 → 바뀐 가운데만(`textDiff`).
- **아래 상태 줄(D4, `views/hwpstatus.js`)**: 확대 상자는 이제 `ed.zoomBar`(상태 줄 오른쪽, `.ed-zoom .pct`) — 옛 `.hwp-zoombar` 없음, `ed.pages` 없음. 문서 글자 수를 `ed.slots` 로 세면 두 쪽에 걸친 문단이 두 번 들어가고(쪽마다 같은 열쇠 칸), 아직 안 그린 쪽(`unrendered`)·칸 자리 미룬 쪽(`hitsDirty`)은 빠짐 → 쪽별 `pageCache[].slots` 를 열쇠로 한 번씩, 다 그린 뒤에. 칸 속에 표가 든 칸은 `cellpara` 로 나옴. 표 칸 글은 슬롯 글이 아니라 엔진에서(`getCellParagraphCountByPath`·`getTextInCellByPath`, 경로 끝 `cellParaIndex` 만 바꿔 가며) — 치는 중에는 슬롯이 늦음.
- 글자 겹침(`hp:compose`, 네모 속 ✔)이 든 문단은 엔진의 두 셈이 다름: 화면·커서(`runs.charStart`·`getCursorRect`·`hitTest`)는 겹침을 1글자로 세고 글(`getText…`·`insertText`·문단 길이)은 안 셈 → 자리의 `off` 는 늘 글 번호. `caret.js` `toView`·`fromView` 가 `getControlCodes(['글자 겹치기'])`(쪽 수와 상관없이 0.05ms) 로 바꿔 줌 — 새로 `hitTest`·커서 좌표·`moveVertical` 을 부르면 꼭 거칠 것. 엔진이 저장한 hwpx 는 열자마자 줄 정보가 없어 ↑↓ 가 줄을 건너뜀(한 번 고치면 됨). (12-22)
- **수식·글자처럼 넣은 그림·각주가 낀 줄(12-24, `hwp/inline.js`)**: 위 겹침과 같은 두 셈. 문단 나누기·쪽 나누기·표 만들기·본문 `pasteHtml`·이름이 `Logical` 인 함수는 화면 번호(`toView`), 글 넣기·지우기·그림/수식/각주 넣기는 글 번호라 개체 앞뒤를 못 가림(→ `atPoint`). 표 칸 `deleteRangeInCellByPath` 는 한 문단 안의 수식·각주를 **말없이 남기고**, 본문은 겹친 개체를 거절함 → `cutBetween`(양 끝에서 문단을 나눠 통째로 지움). 커서 좌표도 각주가 겹친 줄·칸 맨 앞 개체에서 틀려 `fixRect` 가 바로잡음. 고치면 `tests/hwp_inline.test.mjs`(RHWP_DIR)로 모든 자리를 돌려 볼 것.
- **표 줄·칸 수가 바뀌는 엔진 함수를 새로 부르면** 바로 뒤에 `formulas.js` `moved`(나누기는 `cellsSplit`) — 안 부르면 블록 합계가 조용히 틀림. `tableApi` 의 insRow·delRow 등은 이미 부름.
- **고른 글 없이 글자 모양(12-25, `hwp/nextfmt.js`)**: 다음에 치는 글자 몫은 커서 자리 객체(`ed.caret`)로 맞는지 봄 → 커서를 안 옮기는 코드에서 `ed.caret` 을 같은 값의 새 객체로 갈아 끼우면 고른 모양이 사라짐. 글을 넣는 새 길을 만들면 `NF.take`·`NF.paint` 도.
