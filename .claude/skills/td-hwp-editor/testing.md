# 한글 편집기 시험·재기

## 1. 엔진 받기 (28MB, 저장소에 없음)
```bash
mkdir -p /tmp/rp && cd /tmp/rp && npm pack @rhwp/core@0.9.2 && tar xzf rhwp-core-0.9.2.tgz   # → /tmp/rp/package
sha256sum /tmp/rp/package/rhwp_bg.wasm   # a26dc0eace2b4b4a59844eb334c9efacb31e4be4483e20c73aa0360c7db7ecb5 이어야 함 (0.9.1 은 e2e56dfd…abc1)
cmp /tmp/rp/package/rhwp.js web/vendor/rhwp/rhwp.js && echo 글루 같음
```
- 버전은 `web/js/hwp/core.js` 의 `RHWP_VERSION` 과 맞춤. 지문은 `RHWP_WASM_SHA256` 과 같아야 함 (2026-12-14 E1 에 0.9.2 로 올림: 같음). 엔진 시험은 옛 판(0.9.1)으로도 한 번 돌려 두 판 다 통과하는지 보면 좋음(`RHWP_DIR` 만 바꿈).
- 엔진 함수 설명은 `/tmp/rp/package/rhwp.d.ts` (`grep -n "relocateFloatingPicture" -B10 /tmp/rp/package/rhwp.d.ts`).
- 버전을 올릴 때: 새 패키지의 `rhwp.js` 를 `web/vendor/rhwp/` 에 복사, `RHWP_VERSION`·`RHWP_WASM_SHA256` 고침, 엔진 시험 전부 + 화면 확인. 함수 이름·돌려주는 JSON 이 바뀌었는지 d.ts 비교.

## 2. 시험 돌리기
```bash
RHWP_DIR=/tmp/rp/package node --test tests/*.test.cjs tests/*.test.mjs   # 엔진 시험 포함
node --test tests/*.test.cjs tests/*.test.mjs                            # CI 와 같음 (엔진 시험은 건너뜀)
python -m unittest discover -s tests -t .                                 # 서버 (tests/test_hwpedit_api.py 등)
RHWP_DIR=/tmp/rp/package node --test --test-name-pattern="다른 쪽" tests/hwpedit-core.test.mjs   # 하나만
```
| 시험 파일 | 무엇 |
|---|---|
| `tests/hwpedit-core.test.mjs` | `diff`, 칸 고치기·표·저장 뒤 다시 열기, `PIC` 넣기·옮기기·다른 쪽, `composeStyleCss` |
| `tests/hwp_caret.test.mjs` | 커서 쓰기·Enter·지우기·방향키, 선택 범위 |
| `tests/hwp_slots.test.mjs` | 칸 안 글상자(65534)·못 읽는 칸이 있어도 열림 (엔진 없이) |
| `tests/hwp_shrink.test.mjs` | '그림 줄여서 저장' zip |
| `tests/hwpedit-session.test.mjs` | 탭 기억 |
| `tests/test_hwpedit_api.py`, `tests/hwp_fixture.py` | 서버 저장·판 기록, 가짜 hwp 5.x(복합 문서) 만들기 |

CI(`.github/workflows/desk-portable.yml`)는 `hwpedit-core.test.mjs` 만 돌리고 엔진이 없음 → 엔진 시험은 꼭 로컬에서.

## 3. 시험 쓰는 틀
**엔진 있는 시험** (기존 시험 그대로 따라 씀):
```js
const dir = process.env.RHWP_DIR;
test('0.6.xxx 무엇을 확인', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = `import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes(${JSON.stringify('회의록\n본문')}, title='회의록'))`;
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    // … pageSlots / PIC / TABLE 로 고치고 재기
    const re = new HwpDocument(doc.exportHwpx());   // 저장 뒤 다시 열기도 늘 확인 (hwp 면 exportHwp)
});
```
- 여러 쪽 문서: `'회의록\n' + 60줄`이면 4쪽 (`tests/hwpedit-core.test.mjs` 의 `fakeLines(60)`). 표는 `TABLE.newTable(doc, 본문칸, 2, 2)`.
- 작은 PNG: 시험 안의 `PNG10()` (10×10 base64).
- 되돌리기 확인: `const snap = doc.saveSnapshot()` → 고치기 → `doc.restoreSnapshot(snap)` → 처음 값과 같은지. 편집기 Ctrl+Z 와 같은 길.

**엔진 없는 가짜 doc 시험** (CI 에서도 돎, 엔진이 만들기 어려운 경우용):
- 필요한 함수만 가진 객체를 만들어 JSON 문자열을 돌려줌. 부른 것은 `calls` 에 쌓아 순서·인자를 확인.
- 예: `getPageControlLayout`·`getPictureProperties`·`setPictureProperties`·`relocateFloatingPicture`·`saveSnapshot/restoreSnapshot/discardSnapshot` 를 흉내 내 "쪽 전체가 앞에서 이어진 표인 쪽" 을 만듦 (`0.6.104 그 쪽에서 시작하는 본문 문단이 없으면…` 시험).
- 글상자처럼 엔진이 던지는 오류는 `() => { throw new Error('렌더링 오류: 문단 22 범위 초과'); }` (`hwp_slots.test.mjs`).

## 4. 재는 법 (원인 찾기)
1. scratchpad 에 실험 파일 `exp1.mjs` 를 만들고 `RHWP_DIR=/tmp/rp/package node exp1.mjs` (저장소 맨 위 폴더에서 `core.js` 를 import).
2. 무엇을 찍나:
   - 그림 자리: `PIC.listOnPage(doc, page)` 의 `x, y, w, h` 를 놓으려던 자리와 비교 (±1px). 다른 쪽이면 모든 쪽을 훑기: `Array.from({length: doc.pageCount()}, (_, p) => PIC.listOnPage(doc, p)).flat()`.
   - 그림 속성: `PIC.props(doc, pic)` 의 `treatAsChar, horzRelTo, vertRelTo, textWrap, restrictInPage, horzOffset, vertOffset`.
   - 글 흐름: `JSON.parse(doc.getPageTextLayout(page)).runs` 에서 그 줄 글 조각의 x 범위가 갈라지는지(어울림), 아래 줄 y 가 밀리는지(자리 차지).
   - 문단 쪽: `doc.getPageOfPosition(sec, para)` (그 문단이 시작하는 쪽), `doc.getPositionOfPage(page)`.
   - 칸: `pageSlots(doc, page).filter(s => s.kind === 'cell')` 의 `cellBox`.
   - 속도: `performance.now()` 로 `renderPageSvg`·`pageSlots` 한 번 시간. 화면 쪽은 브라우저에서 글자 하나 칠 때 시간(0.6.56 기준 약 0.12초).
3. 가설마다 숫자 한 줄 → 고치기 전 코드로 새 시험이 **실패**하고 고친 코드로 **통과**하는지 둘 다 봄.
4. 가짜 4쪽 문서 파일이 필요하면: `RHWP_DIR=/tmp/rp/package node .claude/skills/td-hwp-editor/fake-doc.mjs <scratchpad>/fake.hwpx` (1쪽 표 칸 그림·본문 떠 있는 그림, 2쪽 표).

## 5. 화면 확인 (Playwright)
`require('playwright')` 와 Chromium 이 이 환경에 있음 (2026-12-03 확인).
1. scratchpad 에 설정 파일 (가짜 값만, 텔레그램 토큰 빈칸, 실제 앱과 다른 포트):
   ```json
   { "port": 8793, "data_dir": "<scratchpad>/data", "school_name": "가짜고등학교", "teacher_name": "가짜교사",
     "telegram_token": "", "auto_update": false, "collect_times": [] }
   ```
2. 앱 켜기 (뒤에서): `python desk.py --config <scratchpad>/config.json --no-browser --no-update-check`
3. 스크립트 요점 (`<scratchpad>/pw.cjs`):
   ```js
   const { chromium } = require('playwright');
   const browser = await chromium.launch();
   const page = await browser.newPage({ viewport: { width: 1300, height: 1000 }, deviceScaleFactor: 2 });   // 사람이 볼 사진은 2배
   page.on('pageerror', e => console.log('pageerror', e.message));
   // jsdelivr 가 막혀도 되게 엔진을 로컬 파일로
   await page.route('https://cdn.jsdelivr.net/npm/@rhwp/core@*/rhwp_bg.wasm',   // 판이 바뀌어도 되게 *
       r => r.fulfill({ body: fs.readFileSync('/tmp/rp/package/rhwp_bg.wasm'), contentType: 'application/wasm' }));
   await page.goto('http://127.0.0.1:8793/');
   await page.evaluate(async b64 => {   // 가짜 문서를 바로 편집기로
       const m = await import('/js/views/hwpedit.js');
       m.openHwpEditor({ name: '가짜회의록.hwpx', bytes: Uint8Array.from(atob(b64), c => c.charCodeAt(0)) });
   }, fs.readFileSync('<scratchpad>/fake.hwpx').toString('base64'));
   await page.waitForSelector('.hwp-pic-hit', { timeout: 60000 });
   ```
4. 끌기: `mouse.move(시작)` → `mouse.down()` → 조금(5px) 움직여 끌기 시작 → `mouse.move(목표, { steps: 20 })` → `mouse.up()`. 목표 화면 좌표 = `.hwp-inner` 의 `getBoundingClientRect()` + 쪽 좌표 × 배율(`.hwp-inner` 의 `transform: scale(…)`).
5. 결과 읽기: `.hwp-pic-hit` 의 `style.left/top`(쪽 px), `dataset.pic`, 어느 `.hwp-page` 안인지. 알림 글은 `.toast`. Ctrl+Z(`Control+z`)·Ctrl+Shift+Z·Esc·PageDown 도 눌러 봄. 배율 100% 와 70%(또는 50%) 둘 다.
6. 끝나면 앱 끄고 사진은 scratchpad 에만.

## 6. 늘 확인할 것 (체크리스트)
- 놓은 자리와 결과 차이 0~1px (배율 100%·70%).
- 저장(hwpx·hwp 둘 다) 뒤 다시 열어도 같은 쪽·같은 자리·같은 글.
- Ctrl+Z 한 번에 처음으로, Ctrl+Shift+Z 로 다시.
- 그림·칸 수가 그대로(복사가 아니라 옮김).
- 표 칸 안 경우 (학교 서식은 거의 표).
- 콘솔 `pageerror` 없음.
- 확인 못 한 것은 PR·HANDOFF 에: 실제 한글 프로그램에서 열기, 선생님 PC 실제 양식, 쪽마다 이어지는 큰 표.
