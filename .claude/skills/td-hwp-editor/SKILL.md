---
name: td-hwp-editor
description: teacher-desk 의 내장 한글 편집기(hwp·hwpx, rhwp 엔진 — web/js/hwp/*.js, web/js/views/hwpedit.js, desk/api/hwpedit.py)를 새로 만들거나 고칠 때. 커서·한글 입력·드래그 선택·표 칸·글자/문단 모양·그림 넣기/옮기기/다른 쪽으로·저장·판 기록·속도 문제, "그림이 안 움직여", "표 칸 글이 안 보여", "안 열려", "서식이 따로 놀아" 같은 말을 들었을 때. 구조·엔진 함수와 함정·지난 버그·가짜 문서로 재고 시험하는 법이 들어 있음.
---

# 한글 편집기 만들기·고치기 (rhwp 엔진)

기준: 0.6.104 (`claude/hwp-pic-cross-page`, PR #226) 코드와 2026-12-03 까지의 기록. main 이 아직 그 전이면 `PIC.moveToPage` 처럼 없는 함수가 있음.

## 먼저 읽을 것 (순서대로)
1. `.agents/rules/hwp-editor.md` — 편집기 규칙 요약 (짧음).
2. 이 폴더의 참고 파일 — 필요한 것만:
   - [architecture.md](architecture.md) — 어디에 무엇이 있나, 열기→그리기→커서→고치기→되돌리기→저장 흐름, 쪽 나눠 그리기, 배율.
   - [engine-api.md](engine-api.md) — 쓰는 rhwp 함수, 단위(px·HWPUNIT·1/100pt), 좌표, 표 칸 경로, 그림 속성, 엔진 한계(0.9.1·0.9.2, E1 에 0.9.2 로 올림).
   - [pitfalls.md](pitfalls.md) — 지난 버그·교훈 한 줄씩 (버전 붙음). **고치기 전에 꼭 훑기.**
   - [testing.md](testing.md) — 엔진 받기, 가짜 문서, 엔진 없는 가짜 doc 시험, Playwright 로 화면 확인, 무엇을 잴지.
   - [fake-doc.mjs](fake-doc.mjs) — 가짜 4쪽 문서(표·그림 든 hwpx) 만드는 도움 스크립트.
3. `docs/DESIGN.md` 의 '한글 편집기' 항목 중 고칠 기능 것만 (0.6.46~0.6.104).

## 일하는 순서
1. 선생님 말을 기능으로 바꿈 → DESIGN 에 같은 결정·함정이 있는지 찾기 (`grep -n "한글 편집기\|PIC\.\|rhwp" docs/DESIGN.md`).
2. **추측하지 말고 엔진으로 잼.** 가짜 문서를 node 로 열어 가설마다 숫자를 찍음 (testing.md '재는 법'). 원인을 숫자로 말할 수 있을 때 고침.
   - 예: "그림이 칸에 갇힘" → `PIC.props` 로 `horzRelTo/vertRelTo/restrictInPage` 를 찍어 보니 `Column/Para/true` 였음 (0.6.101).
3. 엔진 일은 `web/js/hwp/core.js`·`caret.js`·`selection.js`(DOM 없음, node 로 시험)에, 화면 일은 `web/js/views/hwpedit.js` 에. 엔진 함수를 화면 파일에서 바로 부르는 코드를 늘리지 않음.
4. 고치기 한 번 = `Editor.change(fn)` 한 번 = 스냅숏 하나 = Ctrl+Z 한 번. 그림은 `picEdit(fn)` 이 `change` 를 감쌈. 여러 단계(띄우기→옮겨 붙이기→자리 맞추기)도 한 `change` 안에서.
5. 시험 추가: 엔진 있으면 `{ skip: !dir && 'RHWP_DIR 없음' }` 시험, 엔진 없이도 도는 가짜 doc 시험 하나 (CI 는 엔진이 없음).
6. 확인: `RHWP_DIR=/tmp/rp/package node --test tests/*.test.cjs tests/*.test.mjs` + `python -m unittest discover -s tests -t .` + 큰 화면 변경이면 Playwright (testing.md).
7. 문서: 바뀐 점 조각 `docs/changes/` 하나, DESIGN 한 항목(잰 원인·숫자 포함), HANDOFF '지금 상태', 학교 PC 에서 볼 것은 `docs/PC-CHECKS.md`(실제 한글 프로그램에서 열기 등). 판(`desk/__init__.py`)은 머지 스레드가 올림.
8. 새 함정을 배웠으면 `pitfalls.md` 에 한 줄 더함 (`td-skill-upkeep`).

## 꼭 지킬 것 (짧게)
- 화면에 여러 쪽 SVG 를 붙일 때 늘 `scopeSvgIds(svg, '<편집기 uid>p<쪽>-')` (id 겹침 → 다른 쪽 표 칸 글이 잘림, 0.6.58).
- 표 칸 안 글상자(`cellIndex >= 65534`)는 고칠 칸·커서에서 뺌. 한 칸이 못 읽혀도 문서 전체는 열려야 함 (0.6.62).
- 커서의 글자 자리(`off`)는 그림을 세지 않음. 엔진이 돌려주는 `logicalOffset` 을 커서에 쓰지 말 것 (0.6.91).
- 글자처럼(`treatAsChar: true`) 그림은 `relocateFloatingPicture` 가 거절 → 먼저 띄움 (0.6.104).
- 저장은 연 형식 그대로(`.hwp`→`exportHwp`, `.hwpx`→`exportHwpx`), 업무 폴더 원본은 절대 덮어쓰지 않음(`_고침`). 앱이 만든 문서만 그 파일에 이어 저장(`desk/hwpown.py`).
- 엔진 WASM 은 jsdelivr 에서 받아 SHA-256 확인 뒤에만 씀. 버전 올리면 `RHWP_VERSION`·`RHWP_WASM_SHA256`·`web/vendor/rhwp/rhwp.js` 를 같이 바꿈.
- 한글 조합 중(`this.composing`)에는 뒤쪽 타이머가 끼어들지 않게 (0.6.84).

## 선생님 쪽 규칙
- 시험·화면 확인은 **가짜 hwp·hwpx 만** (가짜 학교·가짜 교사 이름). 학교 양식·학생 자료를 저장소·로그·사진에 넣지 않음.
- 학교 서식은 **거의 표**다. 붙여 넣은 사진·고칠 글이 대부분 표 칸 안이라는 것을 기본으로 생각하고 시험함.
- 나이스(NEIS) 칸 채우기는 **저장·제출 단추를 절대 자동으로 누르지 않음** (AGENTS.md). 편집기에서 나이스로 보내는 기능을 만들 때도 같음.
- AI 제안은 AI 채팅창의 [칸에 넣기]·[넣기] 를 눌러야만 문서에 들어감. 고친 곳은 문서 위 색으로만 표시.
- 화면 문구·알림은 쉬운 한국어 ("2쪽으로 옮겼어요. Ctrl+Z 로 되돌릴 수 있어요."). 단축키는 한글 프로그램과 같게 (Ctrl+M 표, Alt+L 글자 모양, Alt+T 문단 모양, 다시 실행은 Ctrl+Shift+Z — Ctrl+Y 는 한글에서 '줄 지우기').
- 머지는 선생님 승인 뒤 (`td-pr-merge`).
- 여러 칸을 한꺼번에 바꿀 때는 `doc.beginBatch()`~`endBatch()` 로 묶는다(칸마다 쪽을 다시 짜서 450곳 22초 → 0.1초, `tableplan.js` runPlan). 묶은 것과 안 묶은 것의 `renderPageSvg` 가 같은지로 확인.

## 아직 안 되는 것 (2026-12-03)
글상자 안 글 고치기, 칸이 합쳐진 표에 줄·칸 더하기/지우기(막아 둠), 저장본을 실제 한글 프로그램에서 열어 본 확인, AI 로 만드는 문서(docx·서식 채우기)에 사진 넣기, 쪽마다 이어지는 큰 표가 든 실제 서식에서 그림 옮기기(node 엔진으로는 그런 표를 못 만듦).
