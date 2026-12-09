# 작업 안내 (Claude Code·안티그래비티·Copilot 공통 규칙은 이 파일 한 곳)

**시작하면 `docs/HANDOFF.md`(지금 상태)부터 읽는다.** 도구별 덧붙임은 짧게만: 안티그래비티 `.agents/rules/`, Copilot `.github/copilot-instructions.md`.

## 프로젝트

**교사 업무 데스크**: 담임 교사가 학교 PC 에서 켜 두고 브라우저로 쓰는 업무 앱(조퇴·외출증, 결석계, 쿨메신저·에듀파인 수신함, 학사일정·시간표, 브리핑, 문서·한글 편집기, 텔레그램).
사용자(교사)는 코딩 초보. **답·화면 문구·주석·커밋·PR 은 쉬운 한국어**, 용어는 풀어 쓴다.

| 하려는 일 | 고칠 곳 |
|---|---|
| 서버 API | `desk/api/*.py` 에 `@api` (새 파일은 `from ..server import *`, `desk/server.py` 맨 아래 불러오기 줄에 추가). 공통·수신함 `server.py`, 설정 `config.py`(+`config.example.json`), DB `db.py`(표 바꾸면 옛 DB 옮기기 코드도), 수집 `collect.py`, AI `ai.py`, 출결 통계 `register.py` |
| 텔레그램 | 기능 `desk/tg/*.py`, 메뉴·낱말 `desk/tg/common.py`, 연결 `desk/telegram.py` |
| 화면 | `web/js/views/<화면>.js`, 공통 `web/js/ui.js`·`api.js`·`shell.js`, 기준값(글자·색·모서리) `web/css/tokens.css`·규칙 `docs/UI-RULES.md`. 한글 편집기 `web/js/hwp/`(+스킬 `td-hwp-editor`) |
| 기타 | 웹 화면 게시 `desk/webhost.py`(주소 `SITE` 한 줄)·`tools/build_web.py`(+스킬 `td-web-hosting`), 학생 폰 증 `pass/`(공개, 내용은 주소 `#` 뒤에만), 확장 `browser-extension/`·나이스 자동입력 확장 `neis-work-auto/`(따로 설치, 저장·승인·마감 막기 시험 `tests/neis-work-auto.test.cjs`), 윈도우 ZIP `tools/build_portable.py`, `.bat` 은 `tools/make_bats.py` 로만 |
| 교육과정 | `web/curriculum/` 를 데스크에서 직접 고침(저장 이름·주소 바꾸지 않기, 지킴이 `tests/test_curriculum_names.py`), 시험 `tests/curriculum/`, 스킬 `td-curriculum` |
| 평가 채점 앱 | `web/exam/`(틀 `index.html`·`css/`·`js/01~16`, 모듈 아님 — 차례 지킴)를 데스크에서 직접 고침(exam_manage 는 보관용), 열리는 문 `desk/examgate.py`, AI `desk/examai.py`, 시험 `tests/test_exam*.py`, 스킬 `td-exam-app` |
| 문서 | `docs/HANDOFF.md` 지금 상태, `PC-CHECKS.md` 학교 PC 에서 볼 것, `ASKS.md` 선생님께 여쭐 것(앱에서 답, 답 읽는 법), `DESIGN.md` 설계 이유(**고치는 기능 항목만** 읽기), `CHANGELOG.md` 기록(맨 아래만), `REVAMP.md` 개편 목록, `COPILOT.md`·`ANTIGRAVITY.md` 선생님용 안내, `DESIGN-HANDOFF.md` 디자인 개편 이어받기 |

## 지킬 것

- **개인정보는 이 PC 의 `data/` 안(`desk.db`·채점 답안 그림 `exam-img/`)에만.** 학생 이름·조퇴 사유·공문·쪽지를 클라우드·로그·시험 자료·PR 에 넣지 않는다(시험은 가짜 이름 김가온·이하늘). `config.json`·`data/` 커밋 금지. 예외는 선생님 본인 계정만:
  - 텔레그램: 연결된 선생님 채팅 하나로만. **조퇴·외출 사유는 안 보냄.** 학생 이름은 안 가림(`telegram_mask_names` 켜면 가림), 기록·오류 문구의 이름은 늘 가림. 원문·원본 파일은 달라고 할 때만. 보내도 되는 것: 학부모 연락처(확인 알림), 학생용 웹 링크(사유 제외), 쿨메신저 사진(기본 켬)·쪽지 원문(`telegram_cool_text`, 기본 끔), 통화·문자 기록 파일 받기(기본 끔), 문서 작성 결과(달라고 할 때만, 학생 이름 남으면 안 보냄, `telegram_docwrite`). 세부는 `DESIGN.md` '텔레그램 학생 이름'.
  - 구글 캘린더(`gcal.py`)·드라이브 암호화 동기화(`cloudsync.py`, `drive.appdata` 만, 복구 키는 config.json 에만): 둘 다 기본 끔.
- **AI**: 업무자료를 외부 CLI(Claude Code·Gemini·Codex, 본인 로그인, 새 설치 기본)·API 키(OpenAI·Claude·Gemini·OpenAI 호환 https)로 보내도 된다(선생님 허용 2026-11-27·12-01). 이 PC LM Studio 는 고급 선택(`ai_local_guard` 켜면 가림을 한 번 더). 외부로 가는 글은 **`ai.ask` 한 곳**에서 `desk/privacy.py` 가 가림(이름 → `[학생N]`, 전화·주민번호·이메일). `urllib` 로 직접 보내지 않는다. 답의 자리표는 이 PC 안에서만 되돌리고 만든 문서 파일은 ○○○ 그대로. 사진·스캔 읽기도 같은 업무자료 AI 설정을 따름(`ai.vision_model`, LM Studio 는 '이 PC 만' 일 때만). 세부는 `DESIGN.md` '외부 AI 로 보내기 전 개인정보 가리기'. 일반 질문(`ai_provider`, 공개 자료만)은 외부면 매번 동의. 명령 알아듣기·날짜 계산은 규칙 기반(`assist.py`). 예외: 평가 화면 AI(`desk/examai.py`)는 가리지 않고 답안 그림까지 그대로 보냄(선생님 2026-12-04).
- **텔레그램 기능을 더하거나 바꾸면 `desk/tg/common.py` 의 `BOT_MENU`·`SUBMENUS`·`HELP` 도 같이.**
- **나이스 칸 채우기는 저장·제출 단추를 절대 누르지 않는다.** 쿨메신저 분해·주입, 나이스·에듀파인 자동 제출·로그인 우회 금지.
- 서버는 `127.0.0.1` 전용, 토큰·Host·Origin 검사를 약하게 하지 않는다. Origin 예외는 공식 웹 주소 하나(`desk/webhost.py`, 선생님 승인 2026-12-07 웹 게시)뿐, 그것도 `/api/`·토큰 필요.
- Python 은 표준 라이브러리만(선택 `pypdf`·`cryptography`, 없으면 그 기능만 꺼짐). 화면은 순수 HTML/CSS/JS ES 모듈, 빌드 도구·npm·프레임워크 없음, 외부는 jsdelivr CDN 만(예외 rhwp WASM·평가 화면 SheetJS `cdn.sheetjs.com`, 지문 확인). 경로 `pathlib`, 파일 `encoding="utf-8"`. 600줄 넘는 파일은 나눈다.
- `.bat` 은 CP949·CRLF, `if ( … )` 안 echo 에 괄호 금지(`tests/test_bats.py`). ZIP 안 배치 `TeacherDesk/teacher-desk` + `TeacherDesk/pass` 유지.
- 보류(선생님이 다시 말하기 전엔 시작 안 함): 구글 로그인 간소화, 학생용 챗봇.

## 화면

- **개발 중 기능은 개발자 모드에서만**(`registerView({ dev: true })`, 설정 '개발 중 기능' 목록): 학교 PC 확인을 통과한 뒤에야 쓰는 화면에 단추로 내보낸다(선생님 2026-12-09, 첫 대상 나이스 입력).
- **가장 직관적으로**: 스마트폰처럼(끌어 놓기·팝업), 화면이 조각나지 않게, 단추 이름은 하는 일 그대로.
- 화면을 고치면 `docs/UI-RULES.md` 의 'AI 티 나는 화면 잡기'(Impeccable)·'움직임과 손맛'(에밀 코왈스키)도 따른다.
- 밝은 카드형·왼쪽 세로 메뉴(24인치 펼침·노트북 아이콘만), **다크 모드 없음**. 기준 **15.6인치 노트북(FHD 125~150%)·24인치(FHD·QHD)**, 가로 스크롤 없이. 여백 촘촘, 강조색 `#1767db`, 글꼴 Pretendard. 개발자용은 `.dev-only`(설정 '지금 버전' 7번).

## 선생님 PC

학교 PC(늘 켜 둠): 앱 `C:\Users\user\Desktop\TeacherDesk 베타테스트`, 쿨메신저 `C:\Program Files (x86)\CoolMessenger Gentoo`, 업무 폴더 `G:\내 드라이브`. 실제 앱·`data/`·쿨메신저 폴더는 **읽기만**. 개발은 따로 받은 폴더에서, 포트는 실제 앱과 다르게, **텔레그램 토큰은 넣지 않는다**(같은 봇 두 곳이면 Conflict), 가짜 자료로. 실제 앱은 Releases 에서 스스로 업데이트하므로 개발 폴더에서 복사해 덮어쓰지 않는다.

## 작업·배포

- 시작: `git fetch origin main`·`git status`. 모르는 미커밋 변경은 지우지 말고 출처 확인.
- 시험(CI 와 같음): `python -m unittest discover -s tests -t .`(4~5분) · `node --test tests/*.test.cjs tests/*.test.mjs`(한글 편집기 엔진 시험은 `RHWP_DIR` 있을 때만). 한 파일만 `python -m unittest tests.test_absence -v`, 선택 기능 시험은 `pip install pypdf cryptography`. 고친 곳엔 시험을 더하고(가짜 `tests/fake_telegram.py`·`fake_google.py`·`fake_gdrive.py`), 진짜 외부 서버 접속·skip 으로 초록불 금지. `.md` 만 바꾼 PR 은 CI 가 돌지 않는다.
- 브랜치 → PR(`main` 직접 push 금지, 관련 없는 파일·일괄 포맷 정리 금지). PR 설명 네 칸: 요구사항 / 바꾼 내용 / 실행한 시험 / 확인하지 못한 것(학교 PC·나이스·텔레그램). 화면을 바꾸면 가짜 자료 캡처.
- **머지 = 배포**(Releases `desk-latest` ZIP 15~20분, 공유 페이지). **선생님이 승인한 PR 만 머지.** 예외: `.claude/skills/` 만 바꾼 PR 은 CI 통과 뒤 머지. 배포 끝 = Releases `latest.json` 버전이 바뀐 것 확인. 선생님 앱은 켤 때 스스로 업데이트.
- **묶음 머지(2026-12-07)**: 머지는 **머지 전용 스레드**가 한다. 다른 스레드는 PR 만 올리고, 작은 고침·문서 PR 은 `VERSION` 을 올리지 않고 `CHANGELOG`·`WHATSNEW` 한 줄만 적은 뒤 시험이 통과하면 '묶음 대기' 로 알린다. 머지 스레드가 대기 PR 3개 이상이거나 하루 끝에 한 브랜치로 합쳐 버전·빌드를 한 번만 하고 머지, Releases 까지 확인. 급한 고침, 크거나 위험한 변경(평가·웹 게시·배포·서명·자료 옮김)은 묶지 않고 하나씩 머지. 묶음에서 시험이 깨지면 원인 PR 만 빼고 머지.
- 앱 동작이 바뀌면 `desk/__init__.py` 의 `VERSION` +1(열린 PR 과 겹치지 않게, 큰 쪽 +1). 문서만이면 그대로. 앞 PR 이 머지되면 열린 PR 에 `main` 합치기, `CHANGELOG`·`DESIGN`·`HANDOFF` 충돌은 양쪽 줄 다 살림.
- 마칠 때: `CHANGELOG.md` 맨 아래 한 줄 `- YYYY-MM-DD: 0.x.y 무엇을(선생님 "요청 원문"): 바뀐 점 — 도구 이름`, 앱 동작이 바뀌면 `docs/WHATSNEW.md` 맨 아래에 선생님용 쉬운 한 줄(업데이트 뒤 팝업에 뜸), 새 설계 결정은 `DESIGN.md` 한 항목, `HANDOFF.md` '지금 상태'·`PC-CHECKS.md` 고침. 다음에도 쓸 요령이면 `.claude/skills/td-*/` 에 저장(`td-skill-upkeep`).
- 이 파일·HANDOFF 는 짧게. 규칙을 다른 파일에 옮겨 적지 않는다.
