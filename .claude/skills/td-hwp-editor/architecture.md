# 한글 편집기 구조 (0.6.104 기준)

## 파일과 하는 일
| 파일 | 하는 일 | DOM 쓰나 |
|---|---|---|
| `web/vendor/rhwp/rhwp.js` | rhwp 글루 코드(`@rhwp/core` 0.9.2 — E1 2026-12-14 에 올림, npm 패키지의 `rhwp.js` 와 같은 파일). `HwpDocument` 클래스 | 아니요 |
| `web/js/hwp/core.js` | 엔진 불러오기(`loadRhwp`, WASM 지문 확인), 칸 묶기(`pageSlots`·`readSlot`·`writeSlot`), 글자/문단 모양(`applyChar`·`applyPara`·`charProps`·`paraProps`·`rulerProps`·`indentProps`), 표(`TABLE`), 그림(`PIC`), SVG id 앞붙이(`scopeSvgIds`), 단위(`PX_TO_HWPUNIT`·`HU_PER_CM`·`PARA_UNIT_PER_PT`) | 아니요 (`loadRhwp` 의 canvas 만) |
| `web/js/hwp/caret.js` | 커서 자리 `{sec, para, off, cell}` 계산·글 넣기·Enter·Backspace·Delete·방향키·Home/End (`hit`·`insert`·`split`·`backspace`·`del`·`moveH`·`moveV`·`lineEdge`·`rect`), 한글 조합 미리 보기 모양(`composeStyleCss`·`sampleNearestSvgStyle`) | 마지막 두 함수만 |
| `web/js/hwp/selection.js` | 드래그 선택 범위(`anchor`+`caret`): 같은 본문 구역 또는 같은 표 칸 안만(`sameContainer`), 선택 사각형·글 읽기·지우기·글자 모양·낱말/문단/전체 | 아니요 |
| `web/js/hwp/tablecheck.js` | E1: 줄·칸 넣기·지우기 뒤 **파일에 적힌** 칸 너비(`getCellProperties` width)를 줄마다 더해 틀어지면 오류(`keepShape`·`fileEven`). `rowcol.js`(줄·칸 넣기·지우기·표 나누기/붙이기, K4a)가 씀 | 아니요 |
| `web/js/hwp/exportcheck.js` | E1: `exportChecked(doc, ext)` — 0.9.2 `exportHwp(x)WithReport` 로 저장하고 손실 보고(`loss`)를 같이, 옛 엔진이면 그냥 저장. `lossText`(알림 글)·`lossFields`(서버에 개수·종류 이름만) | 아니요 |
| `web/js/hwp/checkdoc.js` | E1: '한컴 확인용 파일' 가짜 문서 만들기(`buildCheckDoc`) — 앱이 쓰는 길(TABLE·RC·PIC)로 | 아니요 |
| `web/js/hwp/tableprops.js`·`web/js/views/hwptable.js` | K4b(12-21): 표/셀 속성 읽기·쓰기(`read`·`write` — 바꾼 선·값만, 칸 변이 바깥 선인지 안쪽 선인지 `edgeOf`), 블록 계산(`calcPlan`·`blockCalc` — 맨 아래 빈 줄·맨 오른쪽 빈 칸에 계산식), 다시 계산(`recalc`·`recalcAt`, `hwpedit.js caretEdit`·`hwpblock.js act` 가 부름). 창은 `hwptable.js open(ed, 'border'|'table')`·`calc(ed, kind)` | 창만 |
| `web/js/views/hwpbar.js`·`hwpkeys.js`·`hwpdlg.js` | K0(12-14)에 `hwpedit.js` 에서 꺼냄: 왼쪽 막대(`buildBar`, 막대 자리), 단축키(`editorKey(ed, e)`, `KEYS`), 글자·문단·그림·표·줄칸 작은 창(`DL.*`) | 예 |
| `web/js/edkit/bar.js` | D2(12-14) 한글·엑셀 막대 틀 하나: `barBtn`(kind big·sm·named·q·mini), `group`(이름 줄 `.head`, 표 칸 안 `.ctx`), `fileHead`(« 접기), `quickBox`, `keysList`, `setFold`·`barFolded`(두 편집기 같은 기억), `panel`(» 펴기), 막대 자리 `barPlace`·`placeLine`·`setPlace`(12-21 엑셀도, 열린 탭 모두). 엑셀 바깥 칸도 `.hwp-wrap.xlsx-wrap` 이라 칸 나눔 CSS(editor.css·hwpstart.css)를 같이 씀 — 엑셀만 따로 칸 규칙을 만들지 말 것. 새 단추는 묶음마다 '작은 단추 한 줄 + 창 단추 하나', 처음 보는 기능은 `named` | 예 |
| `web/js/icons.js`·`web/js/ctxmenu.js`·`web/css/editor.css` | D1(12-14): 막대 그림은 앱 아이콘 한 벌(24칸, 값이 `<` 면 SVG 조각 — `picOf`), 오른쪽 클릭은 앱 공통 `showMenu`(`keys`·`on`·`need`·`fn`), 편집기 CSS 는 editor.css(desk.css 바로 다음) — 엑셀 편집기도 같이 씀 | 예 |
| `web/js/hwp/hanops.js` | K1: 한컴 단축키 계산 — 자간·장평·줄 간격 한 칸(범위 자르기), 첨자, 문단 간격 pt↔엔진 값, `COLOR_KEYS`(Ctrl+M 다음 글쇠), 화면 줄(`lineRange`)·낱말(`wordRange`) 범위, 빈 문단 지우기(`dropEmptyPara`). 단축키 목록·두 글쇠(Ctrl+N,·Ctrl+M,)·F3 블록·한글 조합 중 글쇠 다시 처리(`replayKey`)는 `hwpkeys.js` | 아니요 |
| `web/js/views/hwpcheck.js` | E1: 개발 중 기능 '🔎 한컴 확인용 파일' 창([만들기]·[한컴에서 열기]·[앱에서 열기]) | 예 |
| `web/js/hwp/session.js` | 열어 둔 문서 탭 기억(`localStorage` `desk.hwp.session.v1`, 최대 15개, 0.6.77) | 아니요 |
| `web/js/hwp/shrink.js` | '그림 줄여서 저장': hwpx(zip) 안 `BinData/*.jpg|png` 중 긴 변 1600px 넘는 것만 줄임, zip 직접 읽고 씀 (0.6.60) | canvas |
| `web/js/views/hwpedit.js` | 화면 전부: `class Editor`(탭 하나 = 편집기 하나), 도구 막대·단축키·쪽 그리기·칸 자리·커서·IME·드래그·그림 끌기·저장·판 기록·AI 채팅창 잇기 | 예 |
| `desk/api/hwpedit.py` | 서버는 파일만 주고받음: `GET /api/hwpedit/file`(업무 폴더·만든 문서), `GET /api/hwpedit/forms`, `GET /api/hwpedit/blank`, `POST /api/hwpedit/form-dir`, `POST /api/hwpedit/open-output`(E1: 만든 문서 한글 파일을 한컴으로·탐색기에서), `POST /api/hwpedit/save`, `GET /api/hwpedit/versions`·`/version` | — |
| `desk/docwrite.py` | `hwpx_bytes(text, title=)` — 빈 문서·시험용 가짜 문서 만들기 | — |

`core.js`·`caret.js`·`selection.js` 는 DOM 없이 rhwp `doc` 만 다루므로 node 로 시험함. 새 엔진 일은 여기에 넣음.

## 흐름: 열기 → 그리기 → 누르기 → 고치기 → 되돌리기 → 저장
1. **열기** `openHwpEditor(src)` → `new Editor(pane, tab, src)` → `load()`
   - `src` 종류: `{path}` 업무 폴더(색인된 파일), `{path, copy:true}` 양식 복사본, `{output}` 만든 문서, `{bytes, name}` 내 PC 파일·끌어 놓기, `{blank:true}` 빈 문서(`GET /api/hwpedit/blank` = `docwrite.hwpx_bytes('', title='새 문서')`).
   - `loadRhwp()` 가 글루를 import 하고 28MB WASM 을 `fetch(…, {cache:'force-cache'})` → SHA-256 비교 → `mod.default({ module_or_path: bytes })`. 한 번만(`loading` 기억, 실패하면 비움).
   - `new mod.HwpDocument(bytes)` 가 실패하면 "암호가 걸렸거나 배포용 문서일 수 있어요".
   - 편집기가 전에 만든 파일이면 `GET /api/hwpedit/versions` 로 `docId` 를 받아 그 판 기록에 이어 저장.
   - 좁은 화면이면 첫 배율을 쪽 너비에 맞춰 줄임(최소 0.6).
2. **그리기** `render()`
   - 쪽마다 `div.hwp-page > div.hwp-inner(transform: scale) > .hwp-svg | .hwp-hits | .hwp-sels` 세 층 (0.6.67).
   - `pageCache[p] = { inner, pageEl, svgWrap, hitWrap, selWrap, info, slots, pics, svg, unrendered, stale, hitsDirty }`.
   - 처음엔 화면에 보이는 쪽(맨 앞 2쪽은 늘)만 `fillPage(p, doc.renderPageSvg(p))`, 나머지는 `unrendered` → `pumpPages()` 가 35ms 마다 한 쪽씩, 스크롤하면 `ensureVisiblePages()` 가 바로.
   - `fillPage` 는 `scopeSvgIds(svg, \`${this.uid}p${p}-\`)` 로 id 를 바꿔 넣음. 비교용 `c.svg` 는 바꾸기 **전** 원래 SVG.
   - `fillHits(p)`: `pageSlots(doc, p)` → `.hwp-hit` 상자(칸), `PIC.listOnPage(doc, p)` → `.hwp-pic-hit` 상자(그림, 끌기·크기·삭제 막대).
3. **누르기** `clickAt(e, page, inner)` → 쪽 좌표 = `(clientX - rect.left) / this.scale` → `C.hit(doc, page, x, y)`(엔진 `hitTest`) → 커서. 두 번=낱말, 세 번=문단, Shift=범위, 끌기=`startDrag`.
   - 글자는 숨은 `textarea.hwp-ime` 가 받음. `compositionend` 의 글자만 넣고, 조합 중에는 커서 자리에 `.hwp-compose` 미리 보기. `textarea.value` 는 읽지 않음.
4. **고치기** `caretEdit(fn)` / `tool(fn)` / `picEdit(fn)` / `setText(key, text)` → 모두 `change(fn, opt)`.
   - `change`: `doc.saveSnapshot()` → `fn()` (예외면 `restoreSnapshot` 후 다시 던짐, `null` 이면 바뀐 것 없음) → `history.push({snap, rev, caret, typing})`(최대 50) → `redraw(opt)`.
   - 이어 친 글자는 1.5초 안이면 같은 스냅숏(되돌리기 한 번).
   - `redraw`: 타이핑 중(`opt.fast` + `opt.hint`)이면 `renderFrom(hint, true)` — 커서가 있는 쪽부터 SVG 를 다시 만들어 전과 같으면 멈춤, 화면 밖 뒤쪽은 `stale` 로 두고 `laterPages()`. 칸 자리·도구 막대·색인·AI 창은 손을 멈춘 뒤 260ms `flushTyping(true)`. 쪽 수가 바뀌면 `render()` 전부.
5. **되돌리기** `undo()`/`redo()` → `step()`: 지금 모양을 반대 더미에 스냅숏으로 찍고 `restoreSnapshot(h.snap)`. 커서도 그때 자리로.
6. **저장** `save(auto)` → `bytes()`(`flushTyping` 먼저, E1 부터 `exportChecked(doc, ext)` — 손실 보고는 `this.lastLoss`, 있으면 `warnLoss` 빨간 알림·서버 기록엔 개수만) → '그림 줄여서 저장' 켜졌고 hwpx 면 `shrinkHwpx` → `api.postBytes('/api/hwpedit/save', fields, data)` (파일 그대로 octet-stream, 다른 값은 머리글, 200MB 까지, 0.6.60).
   - 서버: 처음 저장만 새 파일(업무 폴더는 원본 옆 `이름_고침.hwp`, 겹치면 `_고침2`…; 나머지는 `data/documents`), 문서 번호 `doc` 를 주고 그 뒤로는 그 파일에 덮어 씀 + `data/hwpedit_versions/<doc>/vNNNN.*` 판. 판은 자동 최근 30·전체 100·문서당 400MB.
   - 서버는 첫 바이트로 형식 확인(hwp = 복합 문서 `D0 CF 11 E0…`, hwpx = zip `PK\x03\x04`).
   - 자동 저장: 마지막 고침 10초 뒤, 계속 고쳐도 1분마다 (`localStorage` `hwpAutoSave`).

## 배율(scale)
- 엔진 좌표는 늘 **쪽 px(배율 100%)**. 화면은 `.hwp-inner` 에 CSS `transform: scale(this.scale)` 만 걸고 WASM 은 다시 그리지 않음 (`zoomTo`, 0.6.67). 30~300%.
- 마우스 → 쪽 좌표: `(client - innerRect.left) / this.scale`. 끄는 거리도 `/ this.scale`. 이렇게 하면 100%·70% 모두 놓은 자리와 0px 차이(0.6.101 Playwright).
- `pageAtClient(clientX, clientY)`: 쪽 사이 틈·마지막 쪽 아래면 가장 가까운 쪽.

## 그림 끌기 화면 (0.6.104)
- `makePicHit` 의 pointerdown → 3px(×배율) 넘게 움직이면 `picGhost()` 가 `document.body` 에 `position: fixed` 그림자를 붙임(쪽 밖이라 쪽 경계를 넘어도 안 잘림). SVG 의 같은 자리 `<image>` 를 찾아 배경으로.
- 다른 쪽 위면 'N쪽으로' 꼬리표, 화면 위·아래 48px 안이면 자동 굴림, Esc 취소.
- 놓으면 그림자 **가운데**가 있는 쪽, 그림자 **왼쪽 위**를 그 쪽 좌표로 → 같은 쪽 `movePic(dx, dy)` / 다른 쪽 `movePicToPage(page, x, y)`.
- 고른 그림: 방향키 6px(Shift 28px), PageDown/PageUp 다음·앞 쪽 같은 자리, Delete 지우기, Esc 고르기 풀기.
- 옮긴 쪽이 아직 안 그려졌으면 `picEdit` 이 그 쪽을 바로 그려 그림을 계속 고른 채로 둠.

## 칸(slot)
- `pageSlots(doc, page)` 가 `getPageTextLayout(page).runs` 를 묶음: 본문 문단 `kind:'para'`(key `p|sec|para`), 표 칸 `kind:'cell'`(key `c|sec|표문단|path`), 안쪽 표가 든 칸은 글 문단 하나씩 `kind:'cellpara'`(통째로 쓰면 안쪽 표가 지워짐).
- 겉 표 칸만 `getTableCellBboxesAtPage` 로 `cellBox·row·col·colSpan·table('sec|para|ctrl')` 를 앎. 칸 이름(`label`)은 같은 줄 왼쪽 짧은 글 칸 ('협 의 내 용' → '협의내용').
- `writeSlot` 은 `diff(old, new)` 로 같은 앞뒤를 두고 가운데만 바꿔 글자 모양을 지킴.

## AI 채팅창과 잇기
- `editors` Map(탭 id → 편집기) + `syncDock()` 이 오른쪽 AI 채팅창에 '고른 칸'·문서 칸 목록·전체 글(0.6.87 '지금 문서 같이 보내기')을 줌. 답은 [칸에 넣기] 로만, 그것도 `change` 라 되돌리기 됨. 외부 AI 로 갈 때 이름 가림은 서버 `ai.ask` 한 곳.

## 탭
- 문서 탭은 '문서 작성' 메뉴(`view: 'documents'`)에서만 보임(0.6.71). 비활성 탭은 누를 때 `ensureLoaded()`. 저장 안 한 고침이 있으면 창 닫을 때 경고.
