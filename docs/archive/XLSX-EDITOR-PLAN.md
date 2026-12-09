# 엑셀(.xlsx) 편집기 다시 만들기: PR #286 검토와 작업 지시

> **보관: 옛 계획입니다.** 엑셀 편집기는 0.6.172·0.6.177 에서 만들어짐. 지금 규칙은 `AGENTS.md`, 지금 상태는 `docs/HANDOFF.md` 를 보세요(다른 문서가 이 이름을 가리켜서 자리는 그대로 둠).

선생님 요청(2026-12-07): "엑셀 편집기 기능 검토해서 다른 pr로 만들어" · "새로운 pr은 안티그래비티와 공유해서 안티그래비티 시킬게"
→ 이 문서는 **안티그래비티가 새 PR 을 만들 때 읽는 지시서**입니다. 옛 PR #286(`antigravity/excel-editor`)은 닫았고, 쓸 만한 코드는 그 브랜치에서 가져다 씁니다(`git fetch origin pull/286/head:pr286`).

시작 전에 `AGENTS.md` → `docs/HANDOFF.md` → `docs/UI-RULES.md` → 이 문서 순서로 읽으세요.

## 1. PR #286 검토 결과

### 좋은 점 (그대로 가져다 쓰기)
- 표준 라이브러리만으로 .xlsx 쓰기(`desk/xlsx.py` 의 `write`)·수식(`<f>`) 읽기(`read_editable`). 외부 라이브러리 없음 → 처음 열 때 받을 큰 파일도 없음.
- 원본을 덮어쓰지 않는 저장 규칙(업무 폴더 파일은 같은 폴더 `이름_고침.xlsx`, 새 문서·내 PC 파일은 '만든 문서'). 한글 편집기와 같음.
- 화면 쪽: 칸 누르기·두 번 누르기·바로 입력, 방향키·Enter·Tab, 수식 줄(fx), 엑셀·구글 시트 붙여넣기(Ctrl+V), 되돌리기, Ctrl+S, 칸 하나만 다시 그리는 빠른 갱신, CSP 안전 수식 계산기(`eval` 없이 SUM·AVERAGE·COUNT·MIN·MAX·ROUND·IF·사칙연산).
- CSS 가 `tokens.css` 기준값만 씀(색·모서리·간격·글자).
- 오른쪽 '새로 시작' 칸에 [📊 새 엑셀] 타일(2×2), 만든 문서 목록에서 .xlsx 열기.
- 시험(`tests/test_xlsxedit.py`): 한글·특수문자·앞자리 0·병합 왕복, 원본 덮어쓰기 방지.

### 꼭 고칠 점
1. **학교 엑셀 서식이 다 사라짐 (가장 큼).** 저장할 때 원본을 버리고 값만으로 새 파일을 만듦(`xlsx.write`). 글꼴·테두리·열 너비·줄 높이·숫자/날짜 모양·배경색·인쇄 설정·조건부 서식·데이터 유효성·그림·차트가 모두 없어짐. 날짜 칸은 숫자(46000 같은 것)로 바뀜.
2. **내 PC 파일 열기가 안 됨.** 화면은 `api.postBytes('/api/xlsxedit/parse')` 로 보내는데 그 주소가 `desk/server.py` 의 `RAW_PATHS` 에 없어 서버가 415 로 거절함. PR 의 시험은 '새 엑셀' 만 눌러 봄.
3. **떠 있는 문서 창과 따로 놂.** `openTab` 에 `float`·`floatable`·`file`·`doc`·`unsaved`·`beforeClose`·`save` 를 주지 않아, 파일 화면에서 띄우기·저장 안 한 채 닫기 확인·쪽지에 붙이기 전 저장·AI 채팅창이 지금 문서 알기가 안 됨. 한글 편집기 `openHwpEditor`(`web/js/views/hwpedit.js` 189줄 부근)와 같은 모양으로.
4. **파일 화면에서 .xlsx [열기] 가 편집기로 안 감.** `web/js/views/fileview.js` 의 `openDocument` 는 한글만 편집기로 보냄.
5. **`web/js/views/xlsxedit.js` 791줄** → 600줄 규칙 넘음. 수식 계산기는 `web/js/views/xlsxcalc.js` 로 나누기.
6. **처음 화면부터 엑셀 코드를 받음.** `hwpstart.js` 가 `xlsxedit.js` 를 맨 위에서 import. 누를 때 `await import('./xlsxedit.js')` 로.
7. **관련 없는 변경:** 교육과정 iframe 의 `HTMLAnchorElement.prototype.click` 를 바꿔치기(`web/curriculum/desk-bridge.js`)·`curriculum.js` 의 [📊 엑셀 편집기] 단추. 모든 내려받기 동작을 건드리므로 이번 PR 에서 뺌(나중에 따로 물어보고).
8. **`_고침` 으로 끝나는 아무 파일이나 덮어씀.** 저장 이름이 `_고침` 이면 그 파일에 이어 씀 → 선생님이 손으로 만든 `_고침` 파일도 덮어쓸 수 있음. 편집기가 만든 파일만 덮어쓰기(한글 편집기처럼 기록해 두기).
9. **버전 0.6.167 이 이미 main(#284)에 있음.** 머지 직전 main 과 열린 PR 의 VERSION 중 가장 큰 수 +1.
10. 수식 칸이 계산기가 모르는 함수(VLOOKUP·SUMIF·& 등)면 `=VLOOKUP(...)` 글자 그대로 보임 → 파일에 저장된 값(`<v>`)을 보여 주기.

## 2. 새 PR 이 할 일 (작업 지시)

### 설계 핵심: 원본 파일을 고쳐 쓰기 (서식 보존)
- 이미 있는 파일(업무 폴더·만든 문서·내 PC)은 **원본 zip 을 그대로 두고, 바뀐 칸의 XML 만 바꿔서** 저장. 다른 zip 항목(styles.xml·그림·차트·인쇄 설정)은 바이트 그대로 복사.
- 시트 XML 은 `ElementTree` 로 다시 쓰지 말 것: 쓰지 않는 namespace 선언이 빠져 `mc:Ignorable="x14ac"` 가 깨지고 엑셀이 '복구' 창을 띄움. **문자열(정규식)로 `<c r="B2" …>` 칸만 바꿔 끼우기.** `<x:c>` 처럼 앞에 이름이 붙은 파일도 있음(sheetData 태그의 접두어를 읽어 씀).
- 칸을 바꿀 때 `s`(서식 번호) 속성은 남기고 값만 바꿈. 숫자 → `<v>`, `=` 로 시작 → `<f>`(캐시 값 없음), 그 밖 글자 → `t="inlineStr"`, 지움 → `<c r s/>`. 날짜 서식 칸에 `2026-12-07` 을 넣으면 엑셀 날짜 일련번호로.
- 없는 줄·칸은 번호 순서에 맞춰 끼워 넣기. 고친 줄의 `spans` 속성은 지움.
- 수식 다시 계산: `xl/calcChain.xml` 을 빼고(`[Content_Types].xml`·`xl/_rels/workbook.xml.rels` 의 그 줄도), `workbook.xml` 의 `<calcPr>` 에 `fullCalcOnLoad="1"`. `calcPr` 가 없으면 스키마 순서(definedNames 뒤, oleSize·customWorkbookViews·pivotCaches·extLst 앞)에 넣기.
- 공유 수식의 첫 칸(`<f t="shared" ref=…>`)·배열 수식 칸은 고치면 아래 칸들이 깨짐 → 읽을 때 '잠금 칸'으로 알려 주고 화면에서 "이 칸은 엑셀에서 고쳐 주세요" 알림.
- 기존 파일에서는 **줄·열 넣기/지우기, 시트 더하기/이름 바꾸기/지우기 단추를 숨김**(수식·병합·조건부 서식 주소가 어긋남). 칸 내용 고치기와 아래·오른쪽으로 새 칸 쓰기만. 막대에 작은 글 "원본 서식 그대로 · 칸 내용만 고쳐요". 새 엑셀(빈 문서)은 #286 처럼 다 됨(`write` 사용).
- 저장 때 화면은 **처음 연 내용과 지금 내용의 차이(바뀐 칸 목록)** 만 보냄: `[{part: 'xl/worksheets/sheet1.xml', r, c, v}]`. 서버는 늘 '처음 원본 + 차이 전체'로 다시 만듦 → 여러 번 저장해도 꼬이지 않음.
- 내 PC 파일: 열 때 서버가 원본을 `data/xlsxedit_tmp/<무작위 id>.xlsx` 에 두고 id 를 돌려줌(하루 지난 것 지우기). 이 주소(`/api/xlsxedit/open`)는 파일 그대로 받으므로 `RAW_PATHS` 에 추가.
- 첫 저장 뒤에는 같은 새 파일에 이어 씀. 편집기가 만든 파일 목록을 `data/` 에 적어 두고 그것만 덮어쓰기.

### 화면에 보일 서식(읽기)
- 병합 칸, 배경색(이미 있음), **열 너비(`<cols>`), 굵게, 가운데·오른쪽 맞춤**, 날짜 칸은 `2026-12-07` 로, 수식 칸은 계산기가 다 계산하면 그 값·못 하면 파일에 저장된 값.
- 큰 파일: 그리는 줄은 2000줄·열 60개까지, 넘으면 "앞 2000줄만 보여요" 알림(파일은 그대로 보존).

### 연결할 곳
- `web/js/views/xlsxedit.js`: `openXlsxEditor(src)` 를 한글 편집기와 같은 `openTab` 모양(`view:'documents'`, `float`, `floatable`, `file`, `doc`, `unsaved`, `beforeClose`, `save`)으로. 같은 파일은 열린 탭을 다시 씀.
- `web/js/views/fileview.js` `openDocument`: `.xlsx` → `openXlsxEditor({ path, name, float: true })`. `web/js/views/files.js` 의 `isEditable` 에 xlsx, 단추 글은 '편집기 창'.
- `web/js/views/hwpstart.js`: [📊 새 엑셀] 타일, [💻 내 PC 파일] 은 확장자 보고 한글/엑셀로, 만든 문서 목록의 .xlsx 는 엑셀 편집기로. 모두 `await import()`.
- `desk/folderdoc.py` `list_outputs`·`output_path` 에 `.xlsx`.
- AI: 새 AI 설정·키 칸 만들지 않음(데스크 AI 설정 하나). 오른쪽 AI 채팅창 [넣기] 카드(PR #287)는 #287 머지 뒤 따로 PR 로: 선택한 칸부터 AI 가 만든 표를 붙여 넣기.

### 같은 파일 순서(프로젝트 규칙 4)
- 지금 열린 PR 이 고치는 파일은 **그 PR 이 머지된 뒤**에 고치기: `web/js/views/hwpedit.js`(#287), `desk/server.py`(#288). 그 전이라면 새 API 파일은 `desk/api/hwpedit.py` 맨 아래에서 `from . import xlsxedit` 로 불러오고 `RAW_PATHS.add("/api/xlsxedit/open")` 를 새 파일 안에서 해도 됨(주석으로 이유 적기). 머지된 뒤면 `server.py` 불러오기 줄·`RAW_PATHS` 에 정식으로.
- 한글 편집기 화면 위에 .xlsx 끌어 놓기(`hwpedit.js`)는 #287 머지 뒤.

### 파일 나누기(600줄 규칙)
- 서버: `desk/xlsxedit.py`(편집용 읽기·새 파일 쓰기), `desk/xlsxpatch.py`(원본 고쳐 쓰기), `desk/api/xlsxedit.py`. `desk/xlsx.py`(시간표 읽기)는 건드리지 않거나 도우미만 가져다 씀.
- 화면: `web/js/views/xlsxedit.js`, `web/js/views/xlsxcalc.js`, `web/css/xlsxedit.css`(`index.html` 에 한 줄).

## 3. 시험

- 파이썬(`tests/test_xlsxedit.py`, 표준 라이브러리만, 가짜 이름 김가온·이하늘):
  - 서식 든 xlsx 를 시험 안에서 XML 로 직접 만들기(styles·cols·merge·mc:Ignorable·x14ac 접두어·calcChain·공유 수식·날짜 서식·`<x:c>` 접두어 파일 하나).
  - 칸 하나 고친 뒤: 바뀐 시트·workbook·Content_Types·rels 말고 **다른 zip 항목은 바이트가 같음**, 그 칸의 `s` 속성 유지, 줄·칸 순서 맞음, calcChain 빠짐, `fullCalcOnLoad="1"`, 날짜 → 일련번호, 공유 수식 첫 칸 고치기는 거절.
  - API: 업무 폴더 밖 경로 거절, `_고침` 이름 겹침, 편집기가 만든 파일만 덮어쓰기, 내 PC 파일 열기(바이트 그대로) → 저장.
- node: `tests/xlsxcalc.test.mjs` 로 계산기(SUM·AVERAGE·IF·ROUND·시트 참조·모르는 함수는 계산 안 함).
- `tests/test_ui_rules.py` 통과(새 CSS 에 `#색값`·13px 아래 글자·5px 넘는 모서리 숫자 금지).
- 직접 확인: 이 PC 의 LibreOffice(`soffice --headless --convert-to pdf`)로 저장한 파일이 열리는지, 할 수 있으면 엑셀에서 '복구' 창이 안 뜨는지. 화면은 가짜 자료로 24인치 FHD·노트북 150% 캡처.
- 전체 시험: `python -m unittest discover -s tests -t .` · `node --test tests/*.test.cjs tests/*.test.mjs`.

## 4. 마칠 때

- `desk/__init__.py` VERSION: 머지 직전 main·열린 PR 중 가장 큰 수 +1.
- `CHANGELOG.md` 맨 아래 한 줄, `DESIGN.md` 에 '엑셀 편집기: 원본 고쳐 쓰기' 한 항목, `HANDOFF.md` 지금 상태, `PC-CHECKS.md` 에 "학교 엑셀 파일(병합·테두리·날짜) 열어 고치고 저장 → 엑셀에서 복구 창 없이 열리는지".
- PR 설명 네 칸(요구사항 / 바꾼 내용 / 실행한 시험 / 확인하지 못한 것), 이 문서 링크.
- 머지는 선생님이 승인한 뒤.
