---
name: td-ui-playwright-check
description: teacher-desk 화면(web/)을 고친 뒤 가짜 자료로 앱을 실제로 켜고 Playwright(Chromium)로 눌러 보며 화면 그림을 찍을 때. "화면 확인", "스크린샷", "UI 눌러 보기", 정리 도우미·파일 탐색기 같은 메뉴 안 칸을 시험할 때.
---

# 가짜 자료로 앱 켜고 Playwright 로 화면 눌러 보기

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
