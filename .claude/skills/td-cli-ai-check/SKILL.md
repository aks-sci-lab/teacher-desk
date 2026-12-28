---
name: td-cli-ai-check
description: 선생님이 "Gemini CLI 연결 안 됨", "Codex CLI 작동 안 해", "Claude CLI 안 돼" 처럼 CLI AI 문제를 말할 때, 또는 desk/cliai.py·desk/cliconnect.py 를 고칠 때. 이 작업 PC(리눅스)에 진짜 CLI 를 깔아 앱과 같은 방식(빈 임시 폴더·표준 입력·숨은 창)으로 실행해 원인을 찾는 법.
---

# CLI AI(Gemini·Codex·Claude) 실제로 돌려 보기

코드만 읽어서는 모름 — CLI 는 자주 바뀌어 새 버전에서 막히는 일이 많음. **진짜로 깔아서 앱이 부르는 그대로** 돌려 본다.

## 깔기 (작업 PC, scratchpad 안에만)
```bash
S=<세션 scratchpad>; mkdir -p $S/cli && cd $S/cli
npm install --silent --no-audit --no-fund --prefix . @google/gemini-cli @openai/codex
ls node_modules/.bin   # gemini, codex
```
- 가짜 홈 폴더를 따로 써서 실제 로그인 기록과 섞이지 않게: `HOME=$S/clihome`.
- 이 작업 PC 는 외부 AI 서버로 못 나감 → 가짜 키(`GEMINI_API_KEY=fake`)로 **서버에 닿기 직전 단계까지** 가는지 보는 것이 목표("API key not valid" 가 나오면 앞 단계는 통과).

## 앱이 부르는 모양 (desk/cliai.py `command`, `ask`)
- 질문은 **표준 입력**으로, 실행 폴더는 매번 **빈 임시 폴더**(`desk-cli-…`), 환경은 `cliconnect.env()`(PATH 앞에 업무 데스크가 받은 Node·npm, `NO_COLOR=1`).
- Gemini: `gemini [-m 모델]`, Codex: `codex exec --skip-git-repo-check --sandbox read-only --color never [-m 모델] -`, Claude: `claude -p --output-format text …`.
- 그대로 재현:
  ```bash
  W=$(mktemp -d -p $S desk-cli-XXXX); cd $W
  echo "연결 확인" | HOME=$S/clihome GEMINI_API_KEY=fake NO_COLOR=1 timeout 60 $S/cli/node_modules/.bin/gemini >o.txt 2>e.txt; echo rc=$?; tail -n 5 e.txt
  ```
- 파이썬에서 바로: `cliai.find` 를 깐 경로로 바꿔(`unittest.mock.patch`) `cliai.ask(...)` 를 불러 화면에 뜰 오류 문구까지 확인.

## 알려진 함정 (2026-12-03, Gemini CLI 0.72 · Codex CLI 0.173)
- **Gemini 믿는 폴더**: 새 버전은 믿는 폴더가 아니면 화면 없이 부를 때 바로 멈춤(종료 코드 55, "not running in a trusted directory"). 앱은 매번 빈 임시 폴더라 늘 실패했음 → `GEMINI_CLI_TRUST_WORKSPACE=true` 환경 변수(옵션 `--skip-trust` 는 옛 버전에서 '모르는 옵션' 이 되므로 환경 변수로).
- **Gemini 로그인 방식 없음**: "Please set an Auth method in …/.gemini/settings.json" → 로그인이 덜 됨. 학교 구글 계정이면 "GOOGLE_CLOUD_PROJECT" 오류 → API 키나 다른 AI 안내.
- **Gemini 경고 줄**: "Warning: Basic terminal detected", "Warning: 256-color support not detected" 는 오류 요약에서 건너뜀(`cliai._BENIGN_LINE`). 새 경고가 진짜 오류를 가리면 여기에 추가. 윈도우 10·True color 경고까지 두 줄이면 진짜 까닭이 밀려났음(12-28 고침, 이제 'Warning: … detected' 는 모두 건너뜀).
- **구글이 개인 계정을 끊은 오류 다시 내 보기**: 가짜 서버(`loadCodeAssist` 답에 `ineligibleTiers`)를 켜고 `CODE_ASSIST_ENDPOINT=http://127.0.0.1:포트 GOOGLE_GENAI_USE_GCA=true GOOGLE_CLOUD_ACCESS_TOKEN=가짜` 로 부르면 실제 로그인 없이 같은 글이 나옴.
- **Codex 로그인**: `codex login` 은 로그인 주소를 **stderr** 에 찍고 1455 번 자리에서 기다림. 검은 창에서는 브라우저가 안 열리는 PC 가 있고 긴 주소가 줄바꿈돼 복사가 어려움 → 앱이 숨겨 켜고 주소(`https://auth.openai.com/oauth/authorize?…` 모양만)를 화면 단추로 넘김(`cliconnect._codex_login`). 앞 로그인이 살아 있으면 1455 가 잡혀 있으니 끄고 새로.
- **로그인 기록 파일만 보고 판단하면 안 됨**: 파일(`~/.gemini/oauth_creds.json`, `~/.codex/auth.json`, `~/.claude/.credentials.json`)이 있어도 실제로는 덜 됐을 수 있음 → 시험 질문 실패 시 [로그인 다시], 끝났는지는 파일의 바뀐 시각(`login_at`)으로.

## 시험 쓰기
- `tests/test_cliai.py`: `_run` 을 가짜로 바꿔 종료 코드·stderr 문구별 안내를 확인.
- `tests/test_cliconnect.py`: Popen 을 가짜로(줄 목록을 stdout 으로 흘림) 로그인 주소 받기를 확인.
- 실제 로그인·실제 윈도우 창은 여기서 못 봄 → PR 의 "확인하지 못한 것" 에 적음.
