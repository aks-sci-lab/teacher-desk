# 작업 안내 (Claude Code·안티그래비티·Copilot 공통 규칙은 이 파일 한 곳)

**교사 업무 데스크**: 담임 교사가 학교 PC 에 켜 두고 브라우저로 쓰는 업무 앱.
선생님(사용자)은 코딩 초보. **답·화면 문구·주석·커밋·PR 은 쉬운 한국어**, 용어는 풀어 쓴다.
시험이 막아 주는 규칙(파일 길이·기본 창 등)은 적지 않았다. 깨지면 시험 안내 글대로 고친다.

## 시작할 때

1. `git fetch origin main`·`git status`. 모르는 미커밋 변경은 지우지 말고 출처 확인.
2. `docs/HANDOFF.md` 에서 **내 일의 줄기 칸만** 읽는다. 열린 PR 은 GitHub 라벨(`묶음 대기`·`따로 머지`·`선생님 판단`)로 본다.
3. **아래 표에 스킬이 적힌 곳을 고치면 그 스킬(`.claude/skills/td-*`)부터 읽는다**(그 기능만의 규칙은 거기에만 있음). 화면이면 `docs/UI-RULES.md`·`DESIGN.md` 도. 설계 이유는 `docs/DESIGN.md` 의 그 항목만(차례에서 `grep`), 파일 지도 `python tools/filemap.py`.

## 고칠 곳

| 하려는 일 | 고칠 곳 |
|---|---|
| 서버 API | `desk/api/*.py` 에 `@api`(새 파일 만드는 법은 `desk/api/__init__.py` 맨 위, `server.py` 는 안 고침). 설정 `config.py`(+`config.example.json`), DB `db.py`·`db_<주제>.py`(표 바꾸면 옛 DB 옮기기 코드도) |
| 텔레그램 | 기능 `desk/tg/*.py`, 메뉴·낱말 `desk/tg/common.py`(기능을 바꾸면 `BOT_MENU`·`SUBMENUS`·`HELP` 도), 연결 `desk/telegram.py` |
| 화면 | `web/js/views/<화면>.js`, 공통 `web/js/ui.js`·`api.js`·`shell.js`. 눌러 보기는 스킬 `td-ui-check` |
| 한글 편집기 | 스킬 `td-hwp-editor`: `web/js/hwp/` |
| 평가 채점 앱 | 스킬 `td-exam-app`: `web/exam/`, `desk/examgate.py`·`desk/examai.py`. exam_manage 저장소는 보관용 |
| 교육과정 | 스킬 `td-curriculum`: `web/curriculum/`(저장 이름·주소를 바꾸면 선생님 자료가 안 보임) |
| 나이스·에듀파인 | 확장 `neis-work-auto/`·`browser-extension/`. 실험은 모의 나이스 `web/neis-mock/` 에서 |
| 웹·학생 페이지 | 스킬 `td-web-hosting`: `desk/webhost.py`·`tools/build_web.py`, 학생 페이지 `pass/`(공개, 머지하면 바로 바뀜) |
| 쿨메신저 | 스킬 `td-coolmsg-*`: `desk/cool*.py` |
| 윈도우 ZIP·배치 | `tools/build_portable.py`, `.bat` 은 `tools/make_bats.py` 로만 |
| 문서 | `docs/HANDOFF.md` 지금 상태, `docs/DESIGN.md` 설계 이유, `docs/changes/` 바뀐 점 조각. `docs/COPILOT.md`·`docs/ANTIGRAVITY.md`(선생님용)·`docs/archive/`(옛 기록)는 읽지 않음 |

## 넘지 않는 선

1. **개인정보는 이 PC 의 `data/`(채점 답안 그림 `exam-img/` 포함)에만.** 학생 이름·성적·조퇴 사유·공문·쪽지를 저장소·로그·시험·PR·검토 스레드에 넣지 않는다(실명 명렬·성적 엑셀은 학교 PC 에서만). 시험·캡처는 가짜 자료(김가온·이하늘). `config.json`·`data/` 커밋 금지.
2. **밖으로 보내기**: 텔레그램은 연결된 선생님 채팅 하나로만, **조퇴·외출 사유는 안 보냄**, 학생 이름은 안 가림(`telegram_mask_names` 켜면 가림), 기록·오류 문구의 이름은 늘 가림, 원문·원본 파일은 달라고 할 때만(보내도 되는 것은 `DESIGN.md` '텔레그램 학생 이름'). 외부 AI 로 가는 글은 **`ai.ask` 한 곳**(웹에서 찾을 말만은 `ai.web_search`)에서 `desk/privacy.py` 가 가림(이름 → `[학생N]`·`[이름N]`, 학번 → `[학번N]`, 직접 `urllib` 금지). 보내도 되는 곳·일반 질문 동의·LM Studio 는 `DESIGN.md` '외부 AI 로 보내기 전 개인정보 가리기'. 예외: 평가 화면 AI `desk/examai.py` 는 가리지 않음(선생님 2026-12-04). 구글 캘린더·드라이브 동기화는 기본 끔.
3. **나이스·에듀파인·쿨메신저**: 저장·제출·결재·승인요청·마감·삭제 단추를 자동으로 누르지 않는다. 자동으로 눌러도 되는 것은 선생님이 정한 허용 목록뿐(나이스 수행평가 [일괄업로드], 에듀파인 품의 [예산선택] 창 열기 — 둘 다 학교 PC 확인 뒤 켬). 공문은 선생님 대신 열지 않는다(열면 열람 기록이 남음). 로그인 자동화·보안 프로그램 우회, 쿨메신저 분해·주입 금지.
4. **서버**: `127.0.0.1` 전용, 토큰·Host·Origin 검사(`desk/webguard.py`)를 약하게 하지 않는다. Origin 예외는 공식 웹 주소 하나(`desk/webhost.py`)뿐, 그것도 `/api/`·토큰 필요.
5. **열쇠·클라우드**: 서명 열쇠·비밀값을 새로 만들거나 바꾸지 않는다(선생님 몫). Firebase 규칙(`desk/evalcloud.rules` 등)이 바뀌면 PR 설명 맨 위에 '머지 뒤 선생님이 규칙 다시 게시'를 적는다.
6. **선생님 PC**: 실제 앱 `C:\Users\user\Desktop\TeacherDesk 베타테스트`(그 안 `data/`), 쿨메신저 `C:\Program Files (x86)\CoolMessenger Gentoo`, 업무 폴더 `C:\Users\user\Desktop\<학교 이름> 업무`(설정 `folderdoc_folder`) 는 **읽기만**. 개발은 따로 받은 폴더에서, 포트는 실제 앱과 다르게, 텔레그램 토큰은 넣지 않는다(같은 봇 두 곳이면 Conflict). 실제 앱은 Releases 에서 스스로 업데이트하므로 덮어쓰지 않는다.

## 코드

- Python 표준 라이브러리만(선택 `pypdf`·`cryptography`, 없으면 그 기능만 꺼짐). 화면은 순수 HTML/CSS/JS ES 모듈, 빌드 도구·npm·프레임워크 없음. 외부는 jsdelivr CDN 만(예외는 `docs/DESIGN.md` '바깥 주소 예외'의 것뿐). 경로 `pathlib`, 파일 `encoding="utf-8"`.

## 화면

- 스마트폰처럼 직관적으로(끌어 놓기·팝업), 화면이 조각나지 않게. 기준 화면·하지 말 것·세부는 `docs/UI-RULES.md`.
- **개발 중 기능은 개발자 모드에서만**(`registerView({ dev: true })`, 설정 '지금 버전' 7번 → '개발 중 기능'). 학교 PC 확인을 통과한 뒤 쓰는 화면에 단추로 내보낸다.

## 일하는 흐름

- 브랜치 → PR(`main` 직접 push·관련 없는 파일·일괄 포맷 금지). **같은 파일을 고치는 PR 은 앞 PR 이 머지된 뒤**(기록 문서 HANDOFF·PC-CHECKS 는 예외).
- 시험(CI 와 같음): `python -m unittest discover -s tests -t .`(약 3분) · `node --test tests/*.test.cjs tests/*.test.mjs`. PR·CI·겹친 줄 푸는 요령은 스킬 `td-pr-merge`. 고친 곳엔 시험을 더하고(가짜 `tests/fake_*.py`), 진짜 외부 서버 접속·skip 금지.
- 앞 PR 이 머지되면 열린 PR 에 `main` 을 합친다.
- **`VERSION`·CHANGELOG·WHATSNEW 는 고치지 않는다.** 대신 바뀐 점 조각 `docs/changes/<날짜>-<주제>.md` 하나(모양 `docs/changes/README.md`, 검사 `python tools/bump.py --check`). 판은 머지 스레드가 올린다.
- PR 설명은 `.github/pull_request_template.md` 칸대로.
- **머지 라벨**: `묶음 대기`(작은 고침·문서) · `따로 머지`(급함, 평가·웹 게시·배포·업데이트·서명·자료 옮김·Firebase 규칙) · `선생님 판단`(여러 안 고르기, 요청에 없던 변경, 실제 파일 옮기기·지우기 → 머지 전에 여쭘).
- **머지는 머지 전용 스레드만**(스킬 `td-bundle-merge`). 다른 스레드·안티그래비티·Copilot 은 PR 까지. `선생님 판단` 이 아닌 PR 은 시험이 통과하면 묻지 않고 머지한다. 판을 올린 머지 = 배포, 끝 = Releases `latest.json` 판이 바뀐 것 확인.
- **선생님께 여쭐 것**은 앱 '확인해 주실 것' 창으로: 볼 것 `docs/PC-CHECKS.md`, 고를 것 `docs/ASKS.md`(답 읽는 법도).
- **실측 우선**: 학교 PC 확인이 밀린 기능 위에 새 기능을 크게 쌓지 않는다. 여러 PR 로 이어지는 큰 계획은 구현 전에 따로 검토받는다.
- **다른 의견 내기**: 지시가 앞선 결정·안전과 어긋나 보이면 짧게 의견을 먼저 말하고, 그 뒤엔 선생님 결정을 따른다.

## 마칠 때

- 새 설계 결정은 `docs/DESIGN.md` 한 항목.
- `docs/HANDOFF.md` 는 **내 줄기 칸의 줄을 바꿔 쓴다**(더하지 않음, 끝난 것은 지움).
- **학교 PC 확인은 쌓지 않는다**: 화면은 내보내기 전에 가짜 자료로 끝까지 눌러 보고, 진짜 기기·프로그램이 있어야 하는 것만 기능 하나에 한 줄(새 줄은 조각에).
- **새 규칙·요령을 적을 자리**: 시험으로 막을 수 있으면 시험, 한 기능 것이면 그 스킬, 모든 일에 늘 필요한 것만 이 파일. 두 곳에 적지 않는다. 문서 시험이 노란 알림(이 파일 9KB·HANDOFF 7KB)을 띄우면 이 기준으로 한 번에 정리한다.

## 보류

선생님이 다시 말하기 전엔 시작 안 함: 구글 로그인 간소화(예외: 드라이브 수업 자료·전자칠판 `drive.file`), 학생용 챗봇, 파워포인트·구글 슬라이드.
