---
name: td-web-hosting
description: teacher-desk 웹 화면(공식 웹 주소 ssaem-easy.web.app, Firebase Hosting)과 PC 도우미 연결을 고치거나 확인할 때. desk/webhost.py·web/js/desk-link.js·boot.js·tools/build_web.py·.github/workflows/web.yml, "웹 화면이 안 열려", "연결 허락", "판이 달라", "웹 주소 바꾸기", "배포 계정" 같은 말을 들었을 때.
---

# 웹 화면 + PC 도우미 (웹 게시 H1~H5)

설계 이유는 `docs/DESIGN.md` '웹 화면 + PC 도우미'. 여기는 **고치고 확인하는 요령**만.

## 한눈에
- 화면 파일만 웹(`https://<SITE>.web.app/v/<판>/`), 학생 자료는 127.0.0.1 도우미. 웹 주소는 `desk/webhost.py` 의 `SITE` **한 줄**.
- 도우미 `/open` → 303 → 공식 주소 + `/v/<도우미 판>/` + `#desk-token=…&desk-port=…`. 화면이 받자마자 주소창에서 지움.
- 화면 시작 문 `web/js/boot.js`: 허락 상태(prompt/denied) 안내 → hello → 판이 다르면 맞는 판으로 → 토큰 없으면 `/open` → `main.js`.
- 웹 배포: `python3 tools/build_web.py` → `dist/web`(지난 40판을 git 기록에서) + `dist/firebase.json`(사이트·CSP). main 머지 때 `.github/workflows/web.yml` 이 열쇠 없이(Workload Identity) 올림.
- 빠른 배포 U0(2026-12-09): Actions 는 `--released <Releases 의 latest.json>` 로 돌림 → **Releases 에 나간 판까지만**, 판마다 배포한 커밋(태그 `desk-v<판>`, 없으면 latest.json 의 commit)으로 만듦. 판을 올리고 머지한 새 판은 `desk-portable.yml` 의 `release` 작업이 ZIP 을 올리고 태그를 남긴 뒤 `web.yml` 을 불러(`expect=<판>`) 그때 올라감. 손으로 `--released` 없이 돌리면 예전처럼 작업 폴더가 지금 판(미리 보기용). 시험: `tests/test_build_web.py`·`tests/test_release_gate.py`.
- 처음 웹으로 열 때 `/?to-web=1` → PC 화면 저장값을 `/api/ui/handoff` 로 넘겨줌(H4, `desk/window.py start_url`). **넘기는 건 데스크 화면 값만**: `desk.` 로 시작(`desk.link.*` 빼고) + 옛 이름 목록 `HANDOFF_OLD_KEYS`(화면 `desk-link.js`·도우미 `window.py` 두 곳, 시험이 같은지 확인). 새 저장값 이름은 `desk.` 로 시작하게 — 아니면 `tests/test_window.py` 가 실패함(같은 주소의 교육과정 앱 값이 섞이지 않게).
- 업무 데스크가 여는 길만 `/open?home=1`(`window.HOME_OPEN`) → `#desk-home=1` → 화면이 그 브라우저에 `desk.link.home` 을 기억(`IS_HOME`). 교육과정·채점 따로 창은 `web/js/datawin.js openDataWindow` 로만 열기: 표시 없는 브라우저(평소 크롬)면 '업무 데스크 창에서 열어 주세요'로 막음(자료가 그 브라우저엔 없어 비어 보이고 두 곳으로 갈림).

## 리눅스 세션에서 진짜 브라우저로 확인 (진짜 웹 주소에 안 올리고)
1. 자체 서명 인증서: `openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 2 -subj /CN=ssaem-easy.web.app -addext subjectAltName=DNS:ssaem-easy.web.app`
2. `python3 tools/build_web.py --out /tmp/w/web` (dist/firebase.json 은 `/tmp/w/firebase.json` 에 생김)
3. `python3 .claude/skills/td-web-hosting/site.py /tmp/w/web cert.pem key.pem &` (443), `python3 .claude/skills/td-web-hosting/helper.py $PWD &` (8770)
4. Playwright: `chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP ssaem-easy.web.app 127.0.0.1', '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets'] })`, `newContext({ ignoreHTTPSErrors: true })`, node 는 `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy` 로 실행.
5. 허락 상태 흉내: `addInitScript` 로 `navigator.permissions.query({name:'loopback-network'})` 를 'granted'/'prompt'/'denied' 로 바꿔 각 안내를 봄(LNA 검사를 끄면 진짜 상태는 늘 prompt).
6. 판이 다른 경우: `/tmp/w/web/v/<판>` 을 복사·이동하고 `versions.json`·`go.js` 의 latest 를 바꿔 '올리는 중'·'새 판으로' 안내를 봄.

## 함정
- Playwright `route` 는 303 리다이렉트 목적지를 못 가로챔 → 위처럼 443 서버 + host-resolver.
- 이 작업 환경 프록시는 `*.web.app` 접속을 막음. 진짜 사이트 확인은 Firebase Hosting API(releases) 또는 GitHub Actions(web.yml 마지막 단계)로.
- 웹 화면 안 iframe 의 127.0.0.1 앱은 저장소가 나뉨 → 평가 채점·교육과정은 웹 화면에서 따로 창(`helperPage()`/`examOrigin()` + `openDataWindow`). 따로 창(맨 위 창)은 저장소가 안 나뉘지만 **브라우저(설정 폴더)가 다르면** 자료가 없음 — 전용 창은 `data/app-window-chrome`.
- 학교 PC 미리 보기를 평소 크롬 탭(127.0.0.1:포트/open)으로 안내할 때는 교육과정·채점을 열지 말라고 같이 적기.
- 화면 파일 주소는 상대 주소만(`css/…`, `../fonts/…`) — `/v/<판>/` 아래에서도 되게. `tests/test_build_web.py` 가 검사.
- Origin 예외는 공식 주소 하나뿐(AGENTS.md). PR 미리 보기 채널·다른 주소를 더하지 않는다.

## Firebase 쪽 (프로젝트 td-eval-90696, 번호 943354135130)
- 사이트 `ssaem-easy`, 서비스 계정 `desk-web-deploy`(roles/firebasehosting.admin 만), WIF 풀 `github`/공급자 `teacher-desk`(조건: 이 저장소 + refs/heads/main).
- 바꿀 일이 있으면 선생님 구글 로그인 코드가 필요: `CLOUDSDK_CONFIG=/tmp/gc/config gcloud auth login --no-launch-browser` 를 FIFO 표준 입력으로 띄우고 링크를 드린 뒤 코드를 받으면 바로 넣기(오래 두면 끊김). `CLOUDSDK_AUTH_ACCESS_TOKEN` 은 unset, 토큰은 출력하지 않기, 끝나면 `gcloud auth revoke --all`.
- 사이트 만들기: `POST https://firebasehosting.googleapis.com/v1beta1/projects/td-eval-90696/sites?siteId=<이름>` (이미 쓰인 이름이면 실패 → 다음 후보). 사이트 이름은 영문 소문자·숫자·`-`, 30자 이하, 전 세계에서 하나, 지운 이름은 다시 못 씀.
- 웹 주소를 바꾸면: `SITE` 한 줄 + 새 사이트 만들기. 선생님 PC 에서는 크롬 허락을 새 주소에 다시 한 번, 웹 화면 저장값은 처음 한 번 넘겨주기(`web-moved` 표시 파일을 지우면 다시 넘겨줌).
