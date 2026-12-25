---
name: td-ui-check
description: teacher-desk 화면(web/)을 고친 뒤 가짜 자료로 앱을 리눅스 클라우드 세션에서 실제로 켜고 Playwright(Chromium)로 눌러 보며 스크린샷·자바스크립트 오류·저장 동작을 확인할 때. 설정 칸·새 단추, 정리 도우미·파일 탐색기 같은 메뉴 안 칸, "화면 확인"·"스크린샷"·"UI 눌러 보기". (예전 이름 td-ui-playwright-check 를 합침)
---

# 화면을 띄워 눈으로 확인하기 (리눅스 세션)

단위 시험(`node --test`)은 화면 모듈을 불러오지 못한다(`document` 없음). 새 칸·단추는 앱을 띄워 Playwright 로 본다.

## 순서
1. 가짜 설정으로 앱 켜기 (실제 앱과 다른 포트, 텔레그램 토큰 없음, 자료는 스크래치 폴더):
   ```bash
   SP=<스크래치 폴더>; mkdir -p $SP/ui
   echo '{"port": 8833, "data_dir": "'$SP'/ui/data", "auto_update": false, "setup_wizard": "done"}' > $SP/ui/config.json
   python desk.py --no-browser --no-update-check --config $SP/ui/config.json > $SP/ui/server.log 2>&1 &
   ```
   (`setup_wizard: done` 이 없으면 첫 실행 도우미가 화면을 가림. 시험할 설정 값도 이 json 에 넣어 둠)
   가짜 학사일정이 필요하면 앱을 켠 뒤 `data/desk.db` 에 `INSERT INTO events(date, end_date, kind, category, text) VALUES('YYYY-MM-DD', NULL, 'event', '학사', '재량휴업일')` (category '학사' 면 `queries.school_day_events` 가 학사일정으로 봄).
2. Playwright 스크립트(.cjs)를 스크래치 폴더에 쓰고 전역 설치본으로 실행:
   ```bash
   cd /opt/node-tools && NODE_PATH=/opt/node-tools/node_modules PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node $SP/ui/pw.cjs $SP/ui
   ```
   스크립트 요점:
   - `p.on('pageerror', …)`·`p.on('console', …)` 로 오류를 찍는다.
   - `p.route('**/*', r => r.request().url().startsWith('http://127.0.0.1') ? r.continue() : r.abort())` — 밖으로 나가는 요청(CDN 등)은 막음.
   - 설정 작은 창 열기: `await p.evaluate(async () => (await import('/js/views/settings.js')).openSettings('cool'))` (줄 이름은 `web/js/setrows.js` 의 `ROWS`, 비우면 첫 화면). 새 설정은 `setrows.js` 줄·찾는 말과 `settings-*.js` 창에 같이 넣음(`tests/setrows.test.mjs` 가 봄).
   - 칸 저장 확인: `fill()` 뒤 `dispatchEvent('change')` → `config.json` 에 값이 들어갔는지 grep.
3. 스크린샷은 Read 로 본다. 끝나면 `pkill -f "$SP/ui/config.json"`.

## 디자인 규칙 점검 (B1, 0.6.162)
- 화면을 고치면 `docs/UI-RULES.md` 를 따른다: 글자·색·모서리·간격은 `web/css/tokens.css` 이름만(`--t-sm`~`--t-2xl`, `--accent` 등, `--r-sm`·`--r-lg`·`--r-pill`, `--sp-1`~`6`). `tests/test_ui_rules.py` 가 13px 아래 글자·새 색 값·숫자 모서리를 잡는다(남은 옛 값은 RATCHET 숫자, 줄면 낮춰 둠).
- 전후 비교는 프로젝트 파일 `design-plan-2026-12-06/시험도구/`(seed.py·cap.cjs·cap2.cjs, 금요일 가짜 날짜)로 같은 장면을 노트북150·24FHD 로 찍고, `report.json` 의 `smallCount`(13px 아래 글자 수)·글자 종류 수를 비교한다. 바꾸기 전 판은 `git worktree add /tmp/td-main origin/main` 에 run.py 경로만 바꿔 켠다.
- PR 설명에 UI-RULES 의 10가지 점검 점수를 적는다.

## 함정
- 윈도우 전용 기능(쿨메신저 창·프로세스)은 리눅스에서 "윈도우 PC 에서만" 문구만 나온다. 그 부분은 가짜(Fake…)로 단위 시험하고, PR '확인하지 못한 것'에 적는다.
- `tests/test_settings_setup.py` 는 EDITABLE_KEYS 의 모든 키가 설정 화면 js 에 있는지 본다 — 새 설정 키는 화면에도 꼭 넣는다.

# 덧붙임: 메뉴 안 칸 눌러 보기·API 바로 부르기 (0.6.107 정리 도우미 시험에서)

## 1. 가짜 설정·자료 (스크래치 폴더에만, 저장소·실제 PC 경로 금지)
```bash
S=<스크래치 폴더>; mkdir -p $S/ui/work/평가 $S/ui/data
printf a > "$S/ui/work/평가/수행평가 계획.hwp"          # 가짜 파일만
cat > $S/ui/config.json <<J
{"port": 8791, "data_dir": "$S/ui/data", "folderdoc_folder": "$S/ui/work",
 "school_name": "가짜고", "teacher_name": "가짜", "fileorg_auto": false, "ai_enabled": false}
J
(timeout 600 python desk.py --config $S/ui/config.json --no-browser --no-update-check > $S/ui/server.log 2>&1 &)
```
- 포트는 실제 앱(8765)·다른 세션과 겹치지 않게. 텔레그램 토큰은 넣지 않는다.
- 끝나면 `pkill -f "desk.py --config $S/ui/config.json"`.

## 2. API 를 curl 로 바로 부를 때
토큰은 첫 화면 `<meta name="desk-token">` 에 있다.
```bash
T=$(curl -s http://127.0.0.1:8791/ | grep -o 'desk-token" content="[^"]*' | cut -d'"' -f3)
curl -s -X POST -H "X-Desk-Token: $T" -H "Content-Type: application/json" -H "Origin: http://127.0.0.1:8791" \
  http://127.0.0.1:8791/api/tidy/trash/find -d '{"query":"회의록"}'
```

## 3. Playwright (전역 설치: `NODE_PATH=$(npm root -g) node shot.cjs`)
```js
const { chromium } = require('playwright');
const p = await (await chromium.launch()).newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
p.on('pageerror', e => console.log('ERR', e)); p.on('console', m => m.type() === 'error' && console.log(m.text()));
await p.goto('http://127.0.0.1:8791/');
await p.evaluate(async () => (await import('/js/shell.js')).showView('files'));   // 메뉴 이동 (같은 모듈이라 바로 됨)
await p.getByRole('tab', { name: '🧹 정리 도우미' }).click();
```
- 메뉴 id 는 `web/js/main.js` 의 `orderViews([...])` (today, inbox, calendar, files, settings …).
- 그림은 `deviceScaleFactor: 1` 로 찍고 Read 로 본다 (확인용, 커밋하지 않음).

## 함정
- `getByRole('button', { name: '찾기' })` 는 **글자 일부만 맞아도** 고른다 → '중복 파일 찾기' 와 섞임. `exact: true` 를 쓰거나 `locator('button', { hasText: /정규식$/ })`.
- 정리 도우미 칸(`button.td-stat`)은 작은 설명 글까지 글자로 친다. '격리 폴더' 처럼 다른 칸 설명에도 있는 말로 찾지 말고 그 칸에만 있는 말로.
- 기다리기만 하고 멈추면(기본 30초) `p.setDefaultTimeout(8000)` 으로 줄이고, 그 직전에 `screenshot` 을 넣어 무엇이 떠 있는지 본다.
- 팝업(`modal()`)의 `.modal-body` 는 안쪽 여백이 0 이다. 글만 넣는 확인 창은 body 에 `style: 'padding: 6px 22px 20px'` 를 준다.
- 스크래치 `work/` 에 예전 세션의 가짜 파일이 남아 있을 수 있다. 결과를 셀 때는 `find work | sort` 로 먼저 본다.

# 덧붙임: [평가] 작업대·평가 클라우드 화면 (0.6.144 D3에서)
- **AI 답은 Playwright 로 가짜**: `p.route('**/api/evalwb/ai', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ reply, model, sheet }) }))`. 계획서 끌어 놓기는 `p.waitForEvent('filechooser')` 뒤 `.wb-dropzone` 누르고 가짜 `.txt` 를 `setFiles`(글 뽑기 `/api/ai/chat/extract` 는 진짜로 돎). 설정 json 에 `"ai_enabled": true`.
- **평가 클라우드는 가짜 Firebase 를 따로 켬**: `tests/fake_firebase.py` 의 `FakeFirebase()` 를 스크래치 파이썬으로 띄워 `config_values()` 를 출력 → 앱 config.json 에 합치고(+ `pass_page_url` 가짜 주소) 앱을 켠 뒤 curl 로 `/api/evalcloud {"action":"create",…}`. 그러면 ③ 열기의 올리기·열기·인증코드가 실제로 돎.
- 끌어서 순서 바꾸기는 `p.mouse.down()` → 몇 단계 `move` → `up()` (8px 넘게 움직여야 끌기).

# 덧붙임: 계획 시안은 실제 앱 위에 덧그리기·AI 채팅창 시험 (0.6.148 기억에서)
- **계획 단계 시안**: 정적 HTML 을 새로 만들지 말고, 가짜 자료로 실제 앱을 켠 뒤 `p.addStyleTag({content})` + `p.evaluate` 로 새 단추·팝업 DOM 만 덧붙여 찍으면 선생님이 지금 화면과 바로 비교함. 브리핑 가짜 자료는 `/api/today`·`/api/ai/weekly` 를 route 로 돌려줌(전에 쓴 `fake.cjs` 모양: today()·weekly()). 저장한 대화는 `GET /api/ai/chat/log?menu=…` 를 route 로.
- **AI 채팅창**: `setLayout({ dockPinned: true })`(`/js/shell.js`)로 붙여 두고 `.dock-input textarea` 에 `fill` → `press('Enter')`. AI 답은 `POST /api/ai/chat` 을 route 로 가짜(`{text, model, sources, memory, remembered}`), "기억해 줘"·일 시키기는 서버 규칙이라 진짜로 돎.
- 말풍선 ⠿ 끌어 놓기는 `locator.dragTo()` 가 HTML5 끌기도 됨(Chromium). 끈 뒤 화면 왼쪽 끝(x≈10)을 누르면 💬 메신저 칸이 열리니 바깥 누르기는 가운데로.
- 스크래치 `data/` 를 지우는 `rm -rf` 는 막힐 수 있음 → 새 폴더(`ui2/`)로 설정 json 을 하나 더 만들어 켬.

# 덧붙임: 한글·엑셀 편집기 회귀 그물 (D1, 2026-12-14)
- 편집기 모양(막대·아이콘·메뉴·editor.css)을 고치면 `editors.cjs` 로 전후 20장면을 찍어 `editors_diff.py` 로 비교한다(같은 폴더).
- main 을 따로 받아(`git worktree add /tmp/x/main origin/main`) 다른 포트·다른 data_dir 설정으로 하나 더 띄우면 '전' 사진을 언제든 다시 찍을 수 있다. 한글 엔진은 CDN 이 막혀 `RHWP_DIR`(npm `@rhwp/core` 를 푼 폴더)로 줌.
  ```bash
  BASE=http://127.0.0.1:<main 포트> OUT=/tmp/x/before RHWP_DIR=<엔진 폴더> node .claude/skills/td-ui-check/editors.cjs
  BASE=http://127.0.0.1:<브랜치 포트> OUT=/tmp/x/after RHWP_DIR=<엔진 폴더> node .claude/skills/td-ui-check/editors.cjs
  python3 .claude/skills/td-ui-check/editors_diff.py /tmp/x/before /tmp/x/after /tmp/x/diff
  ```
- 아래 상태 줄(수집 시각·확인할 것 수)은 두 앱의 자료가 달라 늘 조금 다르게 나온다(0.2~0.3%). 그 밖의 차이만 사진으로 본다.
- 한 포트가 '쓸 수 없습니다' 로 안 켜지면 다른 숫자를 쓴다(이 세션에서 8842 가 막혀 있었음).


# 덧붙임: 화면 모듈을 node 시험에서 실제로 움직이기 (2026-12-22)
- `tests/fake_dom.mjs` 의 `installDom(api)` 로 가짜 화면을 깔고 `await import('../web/js/aidock.js')` 하면 진짜 모듈이 node 에서 돎(예: `tests/aidock-examples.test.mjs`). 문법 시험은 '정의 안 된 이름'을 못 잡으니, 말없이 멈춘 고장은 이 방식으로 시험을 남긴다.
- 정의 안 된 이름을 한꺼번에 찾기: `/opt/node-tools/node_modules/.bin/eslint --no-config-lookup -c <스크래치 설정> web/js` (규칙 `no-undef` 하나, 설정은 스크래치에만).
