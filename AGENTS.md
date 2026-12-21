# 작업 안내 (Claude Code·안티그래비티·Copilot 공통 규칙은 이 파일 한 곳)

**교사 업무 데스크**: 담임 교사가 학교 PC 에 켜 두고 브라우저로 쓰는 업무 앱(증·결석계, 쿨메신저·공문, 학사, 문서, 평가, 텔레그램 등).
선생님(사용자)은 코딩 초보. **답·화면 문구·주석·커밋·PR 은 쉬운 한국어**, 용어는 풀어 쓴다.

## 시작할 때

1. `git fetch origin main`·`git status`. 모르는 미커밋 변경은 지우지 말고 출처 확인.
2. `docs/HANDOFF.md` 에서 **내 일의 줄기 칸만** 읽는다. 열린 PR 은 GitHub 라벨(`묶음 대기`·`따로 머지`·`선생님 판단`)로 본다.
3. 화면이면 `docs/UI-RULES.md`·`DESIGN.md`(모양), 설계 이유는 `docs/DESIGN.md` 의 그 항목만(차례에서 `grep`), 파일 지도는 `python tools/filemap.py`, 요령은 스킬 `.claude/skills/td-*`.

## 고칠 곳

| 하려는 일 | 고칠 곳 |
|---|---|
| 서버 API | `desk/api/*.py` 에 `@api` (새 파일은 `from ..server import *`, `desk/api/__init__.py` 목록에 한 줄 — `server.py` 는 안 고침). 설정 `config.py`(+`config.example.json`), DB `db.py`·`db_<주제>.py`(새 표는 여기서만, 표 바꾸면 옛 DB 옮기기 코드도), 수집 `collect.py`, AI `ai.py`, 출결 통계 `register.py` |
| 텔레그램 | 기능 `desk/tg/*.py`, 메뉴·낱말 `desk/tg/common.py`(`BOT_MENU`·`SUBMENUS`·`HELP` 도 같이), 연결 `desk/telegram.py` |
| 화면 | `web/js/views/<화면>.js`, 공통 `web/js/ui.js`·`api.js`·`shell.js`, 기준값 `web/css/tokens.css`. 한글 편집기 `web/js/hwp/`(스킬 `td-hwp-editor`) |
| 평가 채점 앱 | `web/exam/`(`js/01~16` 은 모듈 아님 — 차례 지킴), 문 `desk/examgate.py`, AI `desk/examai.py`, 시험 `tests/test_exam*.py`, 스킬 `td-exam-app`. exam_manage 는 보관용 |
| 교육과정 | `web/curriculum/`(저장 이름·주소 바꾸지 않기, 지킴이 `tests/test_curriculum_names.py`), 시험 `tests/curriculum/`, 스킬 `td-curriculum` |
| 나이스·에듀파인 | 확장 `neis-work-auto/`(단추 막기 시험 `tests/neis-work-auto.test.cjs`)·`browser-extension/`. 실험은 모의 나이스 `web/neis-mock/`, 실제 화면 구조는 학교 PC `data/structures/`(읽기만) |
| 웹·학생 페이지 | 웹 화면 `desk/webhost.py`(주소 `SITE` 한 줄)·`tools/build_web.py`(스킬 `td-web-hosting`), 학생 페이지 `pass/`(공개, 머지하면 바로 바뀜) |
| 윈도우 ZIP·배치 | `tools/build_portable.py`, `.bat` 은 `tools/make_bats.py` 로만(CP949·CRLF, `if ( … )` 안 echo 괄호 금지). ZIP 안 `TeacherDesk/teacher-desk` + `TeacherDesk/pass` |
| 문서 | `docs/HANDOFF.md` 지금 상태, `PC-CHECKS.md` 학교 PC 에서 볼 것, `ASKS.md` 선생님께 여쭐 것(앱에서 답, 답 읽는 법), `DESIGN.md` 설계 이유, 바뀐 점 조각 `docs/changes/`(판 올릴 때 `CHANGELOG.md`·`WHATSNEW.md` 로 모임), `COPILOT.md`·`ANTIGRAVITY.md` 선생님용 안내. 옛 계획·기록은 `docs/archive/`(읽지 않음) |

## 넘지 않는 선

1. **개인정보는 이 PC 의 `data/`(채점 답안 그림 `exam-img/` 포함)에만.** 학생 이름·성적·조퇴 사유·공문·쪽지를 저장소·로그·시험·PR·검토 스레드에 넣지 않는다(실명 명렬·성적 엑셀은 학교 PC 에서만). 시험·캡처는 가짜 자료(김가온·이하늘). `config.json`·`data/` 커밋 금지.
2. **밖으로 보내기**: 텔레그램은 연결된 선생님 채팅 하나로만, **조퇴·외출 사유는 안 보냄**, 학생 이름은 안 가림(`telegram_mask_names` 켜면 가림), 기록·오류 문구의 이름은 늘 가림, 원문·원본 파일은 달라고 할 때만(보내도 되는 것은 `DESIGN.md` '텔레그램 학생 이름'). 외부 AI 로 가는 글은 **`ai.ask` 한 곳**에서 `desk/privacy.py` 가 가림(이름 → `[학생N]`·`[이름N]`, 학번 → `[학번N]`, 직접 `urllib` 금지). 보내도 되는 곳·일반 질문 동의·LM Studio 는 `DESIGN.md` '외부 AI 로 보내기 전 개인정보 가리기'. 예외: 평가 화면 AI `desk/examai.py` 는 가리지 않음(선생님 2026-12-04). 구글 캘린더·드라이브 동기화는 기본 끔.
3. **나이스·에듀파인·쿨메신저**: 저장·제출·결재·승인요청·마감·삭제 단추를 자동으로 누르지 않는다. 자동으로 눌러도 되는 것은 선생님이 정한 허용 목록뿐(나이스 수행평가 [일괄업로드], 에듀파인 품의 [예산선택] 창 열기 — 둘 다 학교 PC 확인 뒤 켬). 공문은 선생님 대신 열지 않는다(열면 열람 기록이 남음). 로그인 자동화·보안 프로그램 우회, 쿨메신저 분해·주입 금지.
4. **서버**: `127.0.0.1` 전용, 토큰·Host·Origin 검사(`desk/webguard.py`)를 약하게 하지 않는다. Origin 예외는 공식 웹 주소 하나(`desk/webhost.py`)뿐, 그것도 `/api/`·토큰 필요.
5. **열쇠·클라우드**: 서명 열쇠·비밀값을 새로 만들거나 바꾸지 않는다(선생님 몫). Firebase 규칙(`desk/evalcloud.rules` 등)이 바뀌면 PR 설명 맨 위에 '머지 뒤 선생님이 규칙 다시 게시'를 적는다.
6. **선생님 PC**: 실제 앱 `C:\Users\user\Desktop\TeacherDesk 베타테스트`(그 안 `data/`), 쿨메신저 `C:\Program Files (x86)\CoolMessenger Gentoo`, 업무 폴더 `C:\Users\user\Desktop\<학교 이름> 업무`(설정 `folderdoc_folder`) 는 **읽기만**. 개발은 따로 받은 폴더에서, 포트는 실제 앱과 다르게, 텔레그램 토큰은 넣지 않는다(같은 봇 두 곳이면 Conflict). 실제 앱은 Releases 에서 스스로 업데이트하므로 덮어쓰지 않는다.

## 코드

- Python 표준 라이브러리만(선택 `pypdf`·`cryptography`, 없으면 그 기능만 꺼짐). 화면은 순수 HTML/CSS/JS ES 모듈, 빌드 도구·npm·프레임워크 없음. 외부는 jsdelivr CDN 만(예외 rhwp WASM·평가 화면 SheetJS `cdn.sheetjs.com`, 지문 확인, 진도표 `/drivepick/` 창의 구글 Picker). 경로 `pathlib`, 파일 `encoding="utf-8"`.
- 600줄·4만 자 넘는 파일은 새로 만들지 않고, 이미 넘은 파일은 더 늘리지 않는다(지킴이 `tests/test_size_guard.py`).

## 화면

- 스마트폰처럼 직관적으로(끌어 놓기·팝업), 화면이 조각나지 않게, 하위 메뉴 대신 팝업, 단추 이름은 하는 일 그대로.
- 브라우저 기본 창(`confirm`·`alert`·`prompt`) 대신 앱 팝업. 둥근 카드 한쪽 굵은 색 띠·과한 강조·큰 빈칸 금지. 다크 모드 없음. 기준 화면(15.6인치·24인치)과 세부는 `docs/UI-RULES.md`.
- **개발 중 기능은 개발자 모드에서만**(`registerView({ dev: true })`, 설정 '지금 버전' 7번 → '개발 중 기능'). 학교 PC 확인을 통과한 뒤 쓰는 화면에 단추로 내보낸다.

## 일하는 흐름

- 브랜치 → PR(`main` 직접 push·관련 없는 파일·일괄 포맷 금지). **같은 파일을 고치는 PR 은 앞 PR 이 머지된 뒤**(기록 문서 HANDOFF·PC-CHECKS 는 예외).
- 시험(CI 와 같음): `python -m unittest discover -s tests -t .`(약 3분) · `node --test tests/*.test.cjs tests/*.test.mjs`(한글 편집기 엔진 시험은 `RHWP_DIR` 있을 때만). 한 파일만 `python -m unittest tests.test_absence -v`, 선택 기능 시험은 `pip install pypdf cryptography`. 고친 곳엔 시험을 더하고(가짜 `tests/fake_*.py`), 진짜 외부 서버 접속·skip 으로 초록불 금지. `.md` 만 바꾼 PR 은 문서 시험(`docs`)만 돈다.
- 앞 PR 이 머지되면 열린 PR 에 `main` 을 합친다. DESIGN 겹침은 양쪽 줄 다 살리고, HANDOFF 는 그 줄기 칸을 하나로, PC-CHECKS 는 같은 기능 줄을 하나로.
- **`VERSION`·CHANGELOG·WHATSNEW 는 고치지 않는다.** 대신 바뀐 점 조각 `docs/changes/<날짜>-<주제>.md` 하나(모양 `docs/changes/README.md`): CHANGELOG 줄 `무엇을(선생님 "요청 원문"): 바뀐 점 — 도구 이름`, 앱 동작이 바뀌면 WHATSNEW 쉬운 한 줄, 학교 PC 에서 새로 볼 줄. 판 번호·모으기는 머지 스레드가 `tools/bump.py` 로.
- PR 설명은 `.github/pull_request_template.md` 칸대로. 화면을 바꾸면 가짜 자료 캡처와 UI-RULES 10가지 점수.
- **머지 라벨**: `묶음 대기`(작은 고침·문서) · `따로 머지`(급함, 평가·웹 게시·배포·업데이트·서명·자료 옮김·Firebase 규칙) · `선생님 판단`(여러 안 고르기, 요청에 없던 변경, 실제 파일 옮기기·지우기 → 머지 전에 여쭘).
- **머지는 머지 전용 스레드만**(스킬 `td-bundle-merge`). 다른 스레드·안티그래비티·Copilot 은 PR 까지. `선생님 판단` 이 아닌 PR 은 시험이 통과하면 묻지 않고 머지한다. 판을 올린 머지 = 배포, 끝 = Releases `latest.json` 판이 바뀐 것 확인.
- **선생님께 여쭐 것**은 앱(개발자 모드) '확인해 주실 것' 창으로: 학교 PC 에서 볼 것은 `docs/PC-CHECKS.md`, 고를 것은 `docs/ASKS.md`. 답은 학교 PC `data/asks-answers.json`(읽기만, 읽는 법 `ASKS.md`).
- **실측 우선**: 학교 PC 확인이 밀린 기능 위에 새 기능을 크게 쌓지 않는다. 여러 PR 로 이어지는 큰 계획은 구현 전에 따로 검토받는다.
- **다른 의견 내기**: 지시가 앞선 결정·안전과 어긋나 보이면 짧게 의견을 먼저 말하고, 그 뒤엔 선생님 결정을 따른다.

## 마칠 때

- 바뀐 점 조각(위), 새 설계 결정은 `docs/DESIGN.md` 한 항목.
- `docs/HANDOFF.md` 는 **내 줄기 칸의 줄을 바꿔 쓴다**(더하지 않음, 한 줄기 3줄까지, 끝난 것은 지움).
- 학교 PC 에서만 알 수 있는 것: 새 줄은 조각에, 있는 줄 고치기·지우기·새 칸은 `docs/PC-CHECKS.md` 를 바로.
- 다음에도 쓸 요령이면 `.claude/skills/td-*/` 에.
- 이 파일·HANDOFF 는 짧게(지킴이 `tests/test_docs_guard.py`). 규칙을 다른 파일에 옮겨 적지 않는다.

## 보류

선생님이 다시 말하기 전엔 시작 안 함: 구글 로그인 간소화(예외: 드라이브 수업 자료·전자칠판 `drive.file`), 학생용 챗봇, 파워포인트·구글 슬라이드.
