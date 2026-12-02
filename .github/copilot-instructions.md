# GitHub Copilot 작업 안내 (교사 업무 데스크)

이 저장소의 **기본 규칙은 `AGENTS.md`** 에 있습니다. 먼저 그 파일을 끝까지 읽고 따르세요.
이 파일은 Copilot(코딩 에이전트·채팅·코드 리뷰)이 같은 규칙으로 일하도록 덧붙인 안내입니다. 둘이 다르면 `AGENTS.md` 가 맞습니다.
안티그래비티도 `.agents/rules/` 를 거쳐 이 파일을 함께 읽습니다. 그때 'Copilot' 은 '안티그래비티'로 읽으세요.

## 누구를 위한 앱인가

- 사용자는 담임 교사 한 분(코딩 초보)입니다. 학교 PC 에서 켜 두고 브라우저로 씁니다.
- **답·PR 제목·PR 설명·커밋 메시지·화면 문구·주석은 쉬운 한국어**로 씁니다. 영어 용어는 풀어 씁니다(예: "커밋" 대신 "저장 기록", 꼭 필요하면 괄호로 원래 말).
- 화면과 기능은 **가장 직관적으로 보이고 쓸 수 있는 쪽**을 고릅니다. 단추 이름은 하는 일을 그대로(예: [옮기기], [되돌리기]).

## 절대 지킬 것 (어기면 PR 을 닫습니다)

1. **개인정보는 이 PC 의 `data/desk.db` 에만.** 학생 이름·조퇴 사유·공문·쪽지를 로그·오류 문구·시험 자료·PR 설명에 넣지 않습니다. 시험에는 가짜 이름(예: 김가온, 이하늘)만 씁니다. `config.json`·`data/` 는 커밋하지 않습니다.
2. **외부 AI 로 보내는 글은 `desk/ai.py` 의 `ai.ask` 한 곳으로만** 보냅니다. 거기서 `desk/privacy.py` 가 학생 이름을 `[학생N]` 으로, 전화·주민번호·이메일을 가립니다. 새 기능이 AI 를 부를 때 `urllib` 로 직접 보내지 마세요.
3. **텔레그램은 연결된 선생님 채팅 하나로만.** 조퇴·외출 **사유는 보내지 않습니다.** 텔레그램 기능을 더하거나 바꾸면 `desk/tg/common.py` 의 `BOT_MENU`·`SUBMENUS`·`HELP` 를 같이 고칩니다(`MENU_SIG` 가 바뀌어 폰의 단추 판이 저절로 새로 갑니다).
4. **나이스 칸 채우기(`browser-extension/`)는 저장·제출 단추를 절대 누르지 않습니다.**
5. 서버는 `127.0.0.1` 전용이고 토큰·Host·Origin 을 검사합니다. 이 검사를 약하게 하지 마세요.
6. **머지는 선생님이 승인한 PR 만.** 머지하면 바로 배포됩니다(Releases 의 윈도우 ZIP·학생 공유 페이지).

## 기술 제약

- Python 은 **표준 라이브러리만** (선택: `pypdf`, `cryptography` — 없으면 그 기능만 꺼짐). `pip` 패키지를 새로 넣지 않습니다.
- 화면은 **순수 HTML/CSS/JS (ES 모듈)**. 빌드 도구·npm 패키지·프레임워크(React 등) 없음. 외부 라이브러리는 jsdelivr CDN 만.
- 윈도우에서 돕니다. 경로는 `pathlib`, 파일은 `encoding="utf-8"` 을 늘 적습니다.
- `.bat` 파일은 직접 고치지 말고 `tools/make_bats.py` 를 고칩니다(CP949·CRLF, `if ( … )` 안 echo 에 괄호 금지).
- ZIP 안 폴더 배치 `TeacherDesk/teacher-desk` + `TeacherDesk/pass` 는 바꾸지 않습니다.

## 어디에 무엇이 있나

| 하려는 일 | 고칠 곳 |
|---|---|
| 새 서버 API | 가장 가까운 `desk/api/*.py` 에 `@api` 로 등록. 새 파일이면 `from ..server import *` 로 시작하고 `desk/server.py` 맨 아래 불러오기 줄에 이름을 더함 |
| 텔레그램 명령 | `desk/tg/*.py` (기능별 Mixin), 명령 낱말·메뉴는 `desk/tg/common.py`, 연결·폴링은 `desk/telegram.py` |
| 화면 | `web/js/views/<화면>.js`, 공통 `web/js/ui.js`·`api.js`·`shell.js`, 색·틀은 `web/css/frame.css`(위에 덮어씀)·`desk.css` |
| 한글(hwp) 편집기 | `web/js/hwp/core.js`·`caret.js`, 서버 `desk/api/hwpedit.py` |
| 설정 값 | `desk/config.py` (기본값·설명), 예시 `config.example.json` |
| DB | `desk/db.py` (SQLite, 표를 바꾸면 예전 DB 도 열리게 옮기기 코드 함께) |
| 출결 통계 | `desk/register.py` (`month_report` 한 곳에서 셈) |

파일이 600줄을 넘으면 나눕니다. 기능을 고치기 전에 `docs/DESIGN.md` 에서 **그 기능 항목만** 읽으세요(파일 전체는 깁니다).

## 화면 디자인 기준

- 밝은 카드형, 위쪽 메뉴 막대. **다크 모드 없음**(`data-theme` 는 늘 light).
- 기준 화면: **15.6인치 노트북(FHD, 배율 125~150%)** 과 **24인치 모니터(FHD·QHD)**. 두 곳 모두에서 가로 스크롤 없이 보여야 합니다.
- 여백은 촘촘하게. 강조색 `#1767db`. 글꼴 Pretendard(`web/fonts/`, ZIP 에 들어 있음).
- 개발자용 표시는 `.dev-only` 클래스(설정 '지금 버전' 7번 누르면 보임). 선생님용 화면에 개발 도구 같은 칸을 늘리지 않습니다.

## 시험

CI 와 같은 명령입니다. PR 전에 둘 다 통과해야 합니다.

```bash
pip install pypdf==6.17.0 cryptography==50.0.1   # 선택 기능 시험용
python -m unittest discover -s tests -t .         # 약 900개, 4~5분
node --test tests/*.test.cjs tests/*.test.mjs     # 화면 쪽, 몇 초
```

- 한 파일만: `python -m unittest tests.test_absence -v`
- 고친 곳에는 시험을 더합니다. 가짜 텔레그램·구글은 `tests/fake_telegram.py`·`fake_google.py`·`fake_gdrive.py` 를 씁니다. **진짜 외부 서버에 접속하는 시험은 만들지 않습니다.**
- 실패한 시험을 건너뛰기(skip)·지우기로 초록불을 만들지 않습니다.

## PR 만들 때

1. 브랜치에서 고칩니다. `main` 에 바로 올리지 않습니다.
2. 앱 동작이 바뀌면 **버전**을 올립니다: `desk/__init__.py` 의 `VERSION` 한 줄(끝 숫자 +1). 다른 열린 PR 과 겹치면 큰 쪽 +1. 문서만 고치면 올리지 않습니다.
3. `docs/CHANGELOG.md` **맨 아래에 한 줄**: `- YYYY-MM-DD: 0.x.y 무엇을(선생님 "요청 원문"): 바뀐 점 — Copilot`. 새 설계 결정이면 `docs/DESIGN.md` 에 한 항목. 다른 PR 과 겹치면 양쪽 줄을 모두 살립니다.
4. PR 설명은 한국어로 네 칸:
   - **요구사항**: 선생님이 원한 것
   - **바꾼 내용**: 쉬운 말로
   - **실행한 시험**: 명령과 결과
   - **확인하지 못한 것**: 실제 학교 PC·나이스·쿨메신저·텔레그램에서만 알 수 있는 것
5. 화면을 바꿨으면 바뀐 화면 캡처를 PR 에 붙입니다(가짜 자료로).

## 하지 말 것

- 관련 없는 파일 고치기, 큰 이름 바꾸기·포맷 일괄 정리(다른 PR 과 충돌함).
- 쿨메신저 프로그램 분해·주입, 나이스·에듀파인 자동 제출.
- 이미 선생님이 보류한 일 시작: 학생용 챗봇, 구글 로그인 간소화.
- `docs/HANDOFF.md`·`AGENTS.md` 를 길게 늘리기.

함께 일할 거리 목록은 `docs/COPILOT.md` 에 있습니다.
