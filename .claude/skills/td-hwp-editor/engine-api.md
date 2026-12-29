# rhwp 엔진 함수와 성질 (`@rhwp/core` 0.9.1 에서 잼, 2026-12-14 부터 0.9.2 를 씀)

전체 목록·인자 이름은 엔진 패키지의 `rhwp.d.ts` (저장소에는 없음. `npm pack` 으로 받은 폴더에 있음, testing.md). 아래는 편집기가 실제로 쓰는 것과 2026-12-03 에 node 로 다시 재 본 성질.

## 돌려주는 값
- 대부분 **JSON 문자열**을 돌려줌 → `JSON.parse`. 실패는 두 가지 모양:
  1. `{"ok":false,"error":"…"}` 를 돌려줌 → `core.js` `check()`, `caret.js` `ok()` 가 오류로 바꿈.
  2. **예외를 던짐** (예: `"렌더링 오류: 글자처럼 취급하는 그림은 옮겨 붙일 수 없습니다"`, `"렌더링 오류: 문단 22 범위 초과"`). → 바깥 `change()` 가 스냅숏으로 되돌림. 여러 번 시도하는 코드는 `try` 로 감싸고 스냅숏으로 되돌림(`toBodyOnPage` 참고).
- 숫자 돌려주는 것: `pageCount()`, `getParagraphCount(sec)`, `getParagraphLength(sec, para)`, `getCellParagraphCountByPath`, `getCellParagraphLengthByPath`, `saveSnapshot()`(번호, 0 부터).
- `exportHwp()`·`exportHwpx()` 는 `Uint8Array`.

## 단위
| 무엇 | 단위 | 바꾸기 |
|---|---|---|
| 화면 좌표(레이아웃·SVG·hitTest·커서) | 쪽 px (96dpi, 배율 100%) | A4 쪽 = `getPageInfo` 의 `width 793.7`, `height 1122.5` |
| 그림 크기·자리(`width`·`height`·`horzOffset`·`vertOffset`), 표 칸 너비(`resizeTableCells` 의 `widthDelta`) | HWPUNIT (1인치 = 7200) | `PX_TO_HWPUNIT = 75` (1px = 75), `HU_PER_CM = 2835` (1cm) |
| 문단 여백·들여쓰기 **넣을 때** (`applyParaFormat` 의 `marginLeft`·`indent`·`marginRight`) | 1pt = 200 (`PARA_UNIT_PER_PT`) | `rulerProps`·`indentProps` |
| 문단 여백 **읽을 때** (`getParaPropertiesAt`) | px | `pxToPt(px) = px*0.75` |
| 글자 크기 (`getCharPropertiesAt` 의 `fontSize`) | 1/100 pt | 화면 px = `fontSize/100 * 96/72` (`composeStyleCss`) |
| 글자 위치 (`off`, `charOffset`) | 글자(UTF-16 아님, 유니코드 글자) 수 — 그림 같은 조종 글자는 안 셈 | — |

`insertPicture` 의 `natural_width_px` 를 `width/75` 와 다르게 주면 엔진이 그림을 '잘라 낸 것'(crop)으로 적음 → `PIC.insert` 는 `nw = round(width/75)` 로 맞춰 줌 (0.6.91).

## 위치 표현
- 본문 자리: `(sec, para, off)`.
- 표 칸 자리: 표가 든 본문 문단 `parentPara`(= 커서의 `cell.pp`) + **칸 경로** `path = [{controlIndex, cellIndex, cellParaIndex}, …]` (표 속 표면 여러 단계). `…ByPath` 함수에는 `JSON.stringify(path)` 를 넘김. 칸의 n 번째 문단은 마지막 단계의 `cellParaIndex` 만 바꿈(`cellParaPath(s, i)`).
- 칸 안 글상자는 `cellIndex` 가 65534 이상으로 옴 (0.6.62) → 고칠 칸·커서에서 뺌.
- `hitTest(page, x, y)` 결과: 본문 `{sectionIndex, paragraphIndex, charOffset, cursorRect}`, 칸 `{…, parentParaIndex, controlIndex, cellIndex, cellParaIndex, cellPath}` → `caret.js` `fromHit` 이 커서 자리로.
- `getCursorRect(sec, para, off)` / `getCursorRectByPath(sec, pp, pathJson, off)` → `{pageIndex, x, y, height}`.
- `getPageOfPosition(sec, para)` → `{ok, page}` = 그 문단이 **시작하는** 쪽. `getPositionOfPage(page)` → `{ok, sec, para, charOffset}` = 그 쪽 첫 자리.

## 읽기·그리기
- `renderPageSvg(page)` — 쪽 SVG. **자르기 틀 id(`body-clip-3`, `cell-clip-71` …)를 쪽마다 같은 번호로 다시 씀** → `scopeSvgIds` 필수.
- `getPageTextLayout(page).runs[]` — 글 조각: `text,x,y,w,h, fontFamily,fontSize,bold,italic,…, secIdx,paraIdx,charStart, parentParaIdx,controlIdx,cellIdx,cellParaIdx,cellPath`. `charStart == null` 은 글머리표·번호 같은 표시용 글자.
- `getPageControlLayout(page).controls[]` — 그림·표 등. 그림은 `{type:'image', x,y,w,h, secIdx, paraIdx, parentParaIdx?, controlIdx, cellPath?, wrap, plane, zOrder}`. 칸 그림이면 `cellPath` 가 있음. → `PIC.listOnPage`.
- `getPageInfo(page)` — `width,height`, 여백, `columns:[{x,width}]`(쪽 단, 눈금줄·글 폭).
- `getTableCellBboxes(sec, para, ctrl, pageHint)` / `getTableCellBboxesAtPage(sec, para, ctrl, page)` — `[{cellIdx,row,col,rowSpan,colSpan,pageIndex,x,y,w,h}]`.
- `getTextRange`, `getTextInCellByPath`, `getCharPropertiesAt`, `getCellCharPropertiesAtByPath`, `getParaPropertiesAt`, `getCellParaPropertiesAtByPath`, `getLineInfo`, `getLineInfoInCell`, `moveVertical(… 칸이 아니면 0xFFFFFFFF …)`, `getSelectionRects`, `getSelectionRectsInCellByPath`.
- 글자 모양 속성 이름은 **`fontFamily`** (`fontName` 아님 — 0.6.84 버그).

## 고치기
- 글: `insertText`, `deleteText`, `splitParagraph`(→ `paraIdx`), `mergeParagraph`, `deleteRange`; 칸: `insertTextInCellByPath`, `deleteTextInCellByPath`, `splitParagraphInCellByPath`(→ `cellParaIndex`), `mergeParagraphInCellByPath`, `deleteRangeInCellByPath`.
- 지연 쪽 나누기: `insertTextInCellDeferredPagination`·`deleteTextInCellDeferredPagination`(겉 표 칸만, `cellFlowChanged` 를 돌려줌) + `flushDeferredPagination()`. 0.6.70 부터 화면은 **안 씀**(첫 글자 서식이 0.2초 늦게 보였음). `caret.js` 의 `opt.deferred` 는 남아 있음.
- 모양: `applyCharFormat(sec, para, start, end, json)`, `applyCharFormatInCellByPath`, `applyParaFormat`, `applyParaFormatInCellByPath`.
- 표: `createTable(sec, para, off, rows, cols)`, `insertTableRow(…, row, below)`, `insertTableColumn(…, col, right)`, `deleteTableRow`, `deleteTableColumn`, `mergeTableCells(sec, para, ctrl, r1, c1, r2, c2)`, `resizeTableCells(sec, para, ctrl, '[{cellIdx, widthDelta(HWPUNIT)}]')`.
- 되돌리기: `saveSnapshot()` → 번호, `restoreSnapshot(n)`, `discardSnapshot(n)`(안 쓰는 스냅숏은 꼭 버림).
- 저장: `exportHwp()`, `exportHwpx()`.

## 그림
- 넣기: `insertPicture(sec, para, off, '', bytes, wHU, hHU, naturalWpx, naturalHpx, ext, desc)` → `{ok, paraIdx, controlIdx, logicalOffset}`; `insertPictureInCell(sec, para, off, cellPathJson, …)`.
- `logicalOffset` 은 **그림을 센** 글자 번호(2번째 자리에 넣으면 3). 커서 `off` 로 쓰면 한 글자 건너뜀.
- 속성: `getPictureProperties(sec, para, ctrl)` / `getCellPicturePropertiesByPath(sec, pp, cellPathJson, ctrl)`, 바꾸기 `setPictureProperties` / `setCellPicturePropertiesByPath`. 주요 키: `width,height, treatAsChar, horzRelTo, vertRelTo, horzAlign, vertAlign, horzOffset, vertOffset, textWrap, restrictInPage, allowOverlap, originalWidth, crop*`.
- 지우기: `deletePictureControl`, `deleteCellPictureControlByPath`.
- 옮겨 붙이기: `relocateFloatingPicture(srcSec, srcPara, srcCellPathJson, srcCtrl, dstSec, dstPara, dstOff, dstCellPathJson, horzOffsetHU, vertOffsetHU)` → `{ok, sec?, paraIdx, controlIdx, cellPath?}`. 본문이면 경로 자리에 `'[]'`. 같은 그림을 옮기는 것(바이트·크기·속성 그대로, 복사 아님).

### 그림 기본값 (0.9.1 에서 잼)
| 넣은 곳 | treatAsChar | horzRelTo / vertRelTo | textWrap | restrictInPage | 결과 |
|---|---|---|---|---|---|
| `insertPicture`(본문) | false | Paper / Paper, offset 0 | Square | false | **쪽 맨 위 왼쪽**에 떠 있음 → 편집기는 바로 `treatAsChar: true` 로 줄에 붙임 |
| `insertPictureInCell` | false | **Column / Para** | Square | **true** | 칸 안으로 제한, 칸 밖으로 못 나감 |

### 그림 자리 규칙 (잰 것)
- 떠 있는 그림의 **용지(Paper) 기준 자리는 '그림이 붙은 문단이 있는 쪽' 기준**. offset 만 바꾸면 늘 원래 쪽에 나옴 → 다른 쪽은 그 쪽에서 **시작하는** 문단으로 `relocateFloatingPicture` (0.6.104).
- `treatAsChar: true` 그림은 `relocateFloatingPicture` 가 예외 → 먼저 `floatProps` 로 띄움.
- 글자 배치: `Square`(어울림) = 그 줄 글이 그림 양옆으로 갈라짐(잰 것: x 113~300 과 451~680), `TopAndBottom`(자리 차지) = 아래 글이 통째로 밀림(y 378→531), `InFrontOfText`(글 앞으로) = 글이 안 움직임. 편집기는 옮긴 그림을 `InFrontOfText` + `restrictInPage:false` + `allowOverlap:true` (`PIC.floatProps`). 원래 `BehindText` 인 배경 그림만 그대로.
- 칸 그림의 `Column/Para` 기준 offset 은 px 로 바로 못 셈 → 한 번 놓고 실제 자리(`listOnPage`)와의 차이만큼 다시 고침, 최대 4번 (`placeInCell`).
- 글자처럼 그림이나 칸 그림을 빼면 글이 당겨져 문단의 쪽이 바뀔 수 있음 → 옮긴 뒤 다시 재서 그 쪽 그 자리(±1.5px)인지 확인, 아니면 다음 문단, 다 안 되면 스냅숏으로 되돌림.

## 0.9.2 에서 바뀐 것 (E1, 2026-12-14 잼)
- 함수 약 50개 더함(`…ByPath` 표 일, 책갈피, `getTablePropertiesByPath` 등). 앱이 부르는 함수는 다 그대로 있음.
- `exportHwpWithReport()`·`exportHwpxWithReport()` → `DocumentExport { takeBytes(), contentLoss() (JSON), hasBytes(), free() }`. 손실 JSON: `{schemaVersion:1, outputFormat, count, losses:[{code: binaryContentEmptied|controlOmitted|metadataReduced, subject: binaryData|control|fieldParameters, path, reason, resourceId?}]}` → `hwp/exportcheck.js`.
- `getValidationWarnings()` 는 가짜 hwpx 에도 `LinesegArrayEmpty` 61개 → 안 씀.
- 칸 경계가 줄마다 다른 표(합친 칸 없음)를 합친 칸으로 봄(한컴처럼 칸 주소를 나눔). 0.9.1 은 이런 표에 줄을 넣으면 파일에만 새 줄이 +1,500 HWPUNIT 넓었음(화면은 같음) — 0.9.2 는 맞음, K4a 에서 넣기를 풂.

### 표 속성·계산식 (K4b 2026-12-21 잼, 0.9.2)
- `getCellProperties` 테두리 `{type, width, color}`: type 0 없음·1 실선·2 점선·3 파선·4 일점쇄선·5 이점쇄선·6 긴 파선·7 원형 점선·8 이중·9 가는+굵은·10 굵은+가는·11 삼중·12~16 물결·3D(hwpx 이름 NONE·SOLID·DOT·DASH… 그대로), width 는 0~15 번호(0.1·0.12·0.15·0.2·0.25·0.3·0.4·0.5·0.6·0.7·1·1.5·2·3·4·5mm). 칸 한쪽을 바꾸면 **이웃 칸 맞은쪽도 같이** 바뀌고 hwp·hwpx 저장 뒤 남음.
- `setTableProperties` 의 테두리 값(borderLeft 등)은 칸과 같은 테두리 모양 번호를 같이 써서 칸 선까지 바뀜 → 테두리는 칸에만 씀. 칸 안 여백은 칸에 `applyInnerMargin:true` + padding*(HWPUNIT, 1mm≈283).
- `pageBreak` 0 나누지 않음·1 셀 단위로 나눔(줄 사이에서만 쪽을 넘김, hwpx TABLE)·2 나눔(칸 글도 쪽을 넘김, hwpx CELL) — 쪽에 걸친 표로 잼. 새 표는 0. 제목 줄 반복은 `repeatHeader:true` + 그 줄 칸 `isHeader:true`(node 에서도 다음 쪽에 다시 나옴).
- 계산식: `setTableCellFormula(sec, pp, ctrl, cellIdx, '=SUM(A1:C1)', '%g')` → hwpx `fieldBegin type="FORMULA"` 저장 뒤 남음. 형식 `%g`(6자리, 2.333333)·`%.2f`·끝에 `,` 면 세 자리 쉼표. `1,000` 은 1000 으로, 글은 0 으로 셈(문단 여럿인 칸은 첫 문단만). AVG·AVERAGE·PRODUCT 됨, 빈 칸만이면 SUM 0·PRODUCT 1. **값을 고쳐도 저절로 다시 안 함** → `recalculateTableFormulas(sec, pp, ctrl, 고친 칸, true)`(계산식 없는 표 0.004ms). 경로판(표 속 표) 없음.

## 엔진 한계·이상한 점 (0.9.1, 0.9.2 도 같음 — 따로 적은 것 빼고)
- (0.9.1 만) **칸이 합쳐진 표**에 줄·칸을 더하면 열 너비가 틀어졌음 → 0.9.2 는 맞아 K4a 에서 풂. 넣고·지운 뒤 파일 너비는 늘 잼(`rowcol.js fileWidths`·`tablecheck.js`).
- 문단 끝 글자 모양을 바꾼 뒤 그 끝에서 `splitParagraph` 하면 새 문단이 그 모양을 이어받음 (한글과 같음).
- `getParagraphLength` 는 그림(글자처럼)을 세지 않음 → 그림이 끝에 붙은 문단을 그 길이에서 나누면 그림이 새 문단으로 딸려 감.
- 칸 안 글상자 글: `getPageTextLayout`·`hitTest` 가 `cellIndex 65534` 경로로 주고 `parentParaIdx` 에 **칸 문단 번호**를 넣음 → 본문 문단으로 읽으면 "문단 N 범위 초과" (0.6.62).
- `HwpDocument.createEmpty()` 는 d.ts 설명대로 '테스트/미리보기용', 구역·단 정의가 없어 한글과 맞지 않음 → 빈 문서는 서버 `docwrite.hwpx_bytes`. (`.agents/rules/hwp-editor.md` 에는 "createEmpty 뒤 exportHwpx 는 오류"라 적혀 있으나 2026-12-03 node 에서 다시 재니 오류는 안 났음 — 브라우저·글꼴 문제였을 수 있음, 확인 필요.)
- node 에서는 큰 표가 쪽마다 나뉘지 않아 '쪽마다 이어진 표' 문서를 만들 수 없음 (HANDOFF 0.6.104, 확인 필요) → 그런 경우는 가짜 doc 객체로 시험.
- 예전 판 rhwp 는 전역 `measureTextWidth(font, text)` 를 찾았음 → `loadRhwp` 가 canvas 로 넣어 줌, 시험은 `(f, t) => 10 * t.length`. 0.9.1 글루(`rhwp.js`)에는 이 이름이 없음(2026-12-03 grep).
- hwpx 저장은 rhwp 가 XML 을 새로 씀(더 많이 바뀜). hwp 저장은 바꾼 문단만 바뀜 + `RhwpLineSegTags` 스트림 하나 더함 (DESIGN, 학교 교과협의록 4칸 고침: 본문 306 기록 중 7개만 바뀜).
- (K1 12-14) 문단 위·아래 간격은 1pt = 200 으로 씀(`applyParaFormat` `spacingBefore`). 읽을 땐 0.9.2 `spacingBeforePx` 가 맞는 px, `spacingBefore` 는 두 배로 나옴, 0.9.1 은 …Px 없음 → `hanops.paraSpacePt`. 자간·장평은 일곱 언어 배열 `spacings`·`ratios` 로만, 범위는 엔진이 안 자름. `superscript`·`subscript`·정렬 `'distribute'` 는 저장 뒤 남음.
- (K1) `deleteParagraph(sec, para)` 는 다음 문단 모양을 지키며 문단 하나를 지움. `deleteRange` 로 **표가 든 문단 끝**에서 다음 문단 끝까지 지우면 표가 통째로 사라지고, 빈 문단을 다음 문단과 합치면 지운 문단 모양이 남음. `getControlTextPositions(sec, para)` 는 글만 있는 문단이면 `[]`(빈 문단 지우기 전 확인).
- (0.9.2, 12-24) **'글자처럼 취급'(treatAsChar) 표와 pageBreak 0 표는 쪽을 못 넘김** — 한 쪽보다 길면 엔진에서도 칸 상자 y 가 종이 밖(한컴에선 잘려 안 보임). `setTablePropertiesByPath` 로 `treatAsChar:false, textWrap:'TopAndBottom', pageBreak:2` 면 나뉘고 hwp·hwpx 저장 뒤에도 남음(`hwp/fitpages.js`).
- (0.9.2, 12-24) `insertText` 는 **바로 앞 글자의 모양**을 따라감. 빨간 낱말을 바꿔도 줄 첫머리면 뒤 글 모양이 됨 → `getCharShapeRuns(InCellByPath)` 로 읽어 두고 `setCharShapeId(InCellByPath)` 로 되돌림(`hwp/writekeep.js`).
- (0.9.2, 12-24) **글 넣는 함수는 제어 글자를 그대로 받아 hwp 저장 때 깨짐**(1~8·11·12·14~23번은 뒤 7글자를 먹고 한컴에서 안 열림, hwpx 는 그 글자만 빠짐) → `loadRhwp` 가 `guardText` 로 감쌈. node 시험에서 엔진을 직접 부르면 안 감싸지니 `guardText(HwpDocument)` 를 먼저. `createTable` 기본은 pageBreak 0(쪽을 못 넘김) → 만든 뒤 `letSplit`.
- (0.9.2, 12-24) 표에 `cellzoneList`(셀 영역)가 있으면 **`getTableCellBboxesByPath` 의 cellIdx 가 1부터** 나옴(`getTableCellBboxes` 는 0부터) → `loadRhwp` 가 `guardBoxes` 로 바로잡음, node 에서 엔진을 직접 부르면 `fixBoxes`(`hwp/cellboxes.js`).
- (0.9.2, 12-28) **표 전체 너비가 0 인 파일**(`<hp:sz width="0">`, 한컴을 화면 없이 돌려 만든 파일)은 표가 자리를 안 차지하는 줄 알고 쪽을 안 넘김(한컴 13쪽이 3쪽) → 열 때 `healWidths`(`hwp/open.js`). `setTableProperties` 의 tableWidth 는 `ok` 만 주고 안 바뀜, `resizeTableCells` 로 칸 너비를 바꾸면 표 너비를 다시 셈.
- (0.9.2, 12-29) **수식**: `insertEquation(sec,para,off,script,size(1/100pt),color)` 는 본문만 됨 → 칸은 `hwp/equation.js` 가 문서 끝 임시 문단에서 만들어 복사·붙임. `get/setEquationProperties(sec,para,ctrl,cell,cellPara)` 는 본문은 컨트롤 번호(cell −1,−1), 칸은 그 문단의 첫 수식만. 색은 BGR. `getPageControlLayout` 의 칸 수식 번호는 모두 0이라 차례로 맞춤. 쪽 SVG 의 수식 글자는 한컴 글꼴 전용 글자(U+E000~) → `hwp/eqfont.js`.
- (12-29) **AI 글을 문서에 넣는 새 길**은 `writeKeep`(writekeep.js)이나 `writeMath`(bodyput.js)로 넣는다 → `$LaTeX$` 가 진짜 수식이 됨(`mathtext.js`, `latex.js`). 서버 지시문에는 `mathmark.RULE`(JSON 답이면 `RULE_JSON`). 엔진이 적는 수식 `baseline` 은 여러 줄·근호에서 틀려(늘 85) 아래가 가림 → 수식은 `insertEq`·`writeEq` 로만.
