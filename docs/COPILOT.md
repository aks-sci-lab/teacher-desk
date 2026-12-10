# Copilot 과 함께 일하기

선생님이 GitHub Copilot 에게 일을 맡길 때 보는 안내입니다. Copilot 이 지킬 규칙은 `.github/copilot-instructions.md` 와 `AGENTS.md` 에 있고, Copilot 이 알아서 읽습니다.

## 일 맡기는 법

1. GitHub 저장소 → **Issues** → **New issue** 에서 할 일을 한국어로 적습니다.
   - 무엇이 불편한지, 어떻게 되면 좋겠는지 (화면 캡처가 있으면 같이)
   - 어디서 생기는지 (예: "수신함에서 쿨메신저 쪽지를 열 때")
2. 오른쪽 **Assignees** 에서 **Copilot** 을 고릅니다. 몇 분~수십 분 뒤 Copilot 이 PR(바꾼 내용 묶음)을 엽니다.
3. PR 의 **Files changed** 와 설명의 '확인하지 못한 것'을 봅니다. 고칠 점은 PR 댓글에 `@copilot 이 부분은 ○○로 바꿔 줘` 처럼 적으면 Copilot 이 다시 고칩니다.
4. 마음에 들면 PR 번호를 Claude 에게 알려 주세요. **머지 = 바로 배포**라서 Claude 의 머지 전용 스레드가 다른 PR 과 묶어 버전을 정하고 머지합니다.

이슈 하나에는 **일 하나만** 적습니다. 여러 가지를 한꺼번에 맡기면 PR 이 커지고 다른 작업과 부딪힙니다.

## Copilot 과 Claude 나누기

| Copilot 에게 맡기기 좋은 일 | Claude(이 프로젝트 스레드)에 맡기는 일 |
|---|---|
| 범위가 뚜렷하고 작은 고침 (문구, 단추 하나, 작은 버그) | 여러 기능에 걸친 설계, 새 큰 기능 |
| 시험 더하기, 오래된 문서 정리 | 학교 PC·쿨메신저·텔레그램 실측이 필요한 일 |
| 큰 파일 나누기처럼 동작은 그대로인 정리 | 개인정보·외부 AI 범위가 바뀌는 일 |
| 정해진 디자인 기준을 남은 화면에 맞추기 | 선생님과 시안을 보며 고르는 일 |

두 쪽이 **같은 파일을 동시에** 고치면 부딪힙니다. 한쪽 PR 이 머지된 뒤 다른 쪽을 맡기세요.

## 맡길 만한 일 목록 (2026-12-09, 0.6.226 기준)

이슈 제목과 본문으로 그대로 옮겨 쓸 수 있게 적었습니다. 같은 파일을 고치는 열린 PR 이 있으면 그 PR 이 머지된 뒤에 맡기세요.

1. **600줄 넘는 파이썬 파일 나누기 (한 PR 에 한 파일)**
   `desk/server.py`(1170줄, HTTP 처리는 뼈대 S2b 에서 `desk/webguard.py` 로 옮김), `desk/folderdoc.py`(1190줄), `desk/ai.py`(1087줄), `desk/filetags.py`, `desk/api/files.py`, `desk/formfill.py`, `desk/collect.py`, `desk/fileorg.py`, `desk/winui.py`, `desk/classroom.py`, `desk/tg/menu.py`, `desk/telegram.py`, `desk/gcal.py`. 동작·API 주소·설정 이름은 그대로, 옮기기만. 예전 이름으로 불러도 되게 남기기(`docs/DESIGN.md` '큰 파일 나누기' 항목 방식). 나눈 뒤 `tests/test_size_guard.py` 의 그 파일 천장을 지우거나 낮추기.
2. **600줄 넘는 화면 파일 나누기**
   `web/js/views/hwpedit.js`(2350줄), `settings.js`(1049줄), `web/js/hwp/core.js`, `classroom.js`, `messenger.js`. 화면 모양은 그대로.
3. **`web/css/desk.css`(2588줄) 정리**
   다른 CSS 파일로 덮어써서 안 쓰게 된 규칙 찾아 지우기. 기준 화면(15.6인치 125%·150%, 24인치 FHD·QHD) 캡처를 전후로 붙이기.
4. **시험 없는 모듈에 시험 더하기**
   `tests/` 에 `test_<이름>.py` 가 없는 `desk/*.py` 를 찾아, 가짜 자료로 핵심 함수 시험 더하기. 진짜 외부 서버 접속 금지.

## 첫 실행 준비

`.github/workflows/copilot-setup-steps.yml` 이 Copilot 의 작업 컴퓨터에 Python 3.12·Node 22·선택 패키지를 미리 깔아 둡니다. 시험이 바로 돌게 하기 위한 것이며 앱 배포와는 관계없습니다.
