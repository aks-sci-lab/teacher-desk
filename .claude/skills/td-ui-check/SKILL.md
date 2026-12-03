---
name: td-ui-check
description: teacher-desk 화면(설정 칸·새 단추 등)을 리눅스 클라우드 세션에서 실제로 띄워 스크린샷·자바스크립트 오류·저장 동작을 확인할 때. 설정 화면에 칸을 더했거나 web/js/views/*.js 를 고친 뒤 "화면 확인" 이 필요할 때.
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
   - 설정 묶음 열기: `await p.evaluate(async () => (await import('/js/views/settings.js')).openSettings('collect'))` (묶음 id 는 settings.js 의 `id:`).
   - 칸 저장 확인: `fill()` 뒤 `dispatchEvent('change')` → `config.json` 에 값이 들어갔는지 grep.
3. 스크린샷은 Read 로 본다. 끝나면 `pkill -f "$SP/ui/config.json"`.

## 함정
- 윈도우 전용 기능(쿨메신저 창·프로세스)은 리눅스에서 "윈도우 PC 에서만" 문구만 나온다. 그 부분은 가짜(Fake…)로 단위 시험하고, PR '확인하지 못한 것'에 적는다.
- `tests/test_settings_setup.py` 는 EDITABLE_KEYS 의 모든 키가 설정 화면 js 에 있는지 본다 — 새 설정 키는 화면에도 꼭 넣는다.
