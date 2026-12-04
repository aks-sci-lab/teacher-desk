---
name: td-coolmsg-analyze
description: 쿨메신저(젠투) 새 버전이 나왔거나, 선생님이 쿨메신저 설치 폴더를 구글 드라이브에 올려 "구조 분석", "버전 바뀜", "쪽지 보내기가 멈춤(창 모양이 다름)" 이라고 할 때. 설치 폴더를 읽기만 해서 창 번호를 뽑고 desk/coolprofile.py 의 KNOWN 과 비교해 새 버전 항목·시험 파일을 만드는 순서. 쿨메신저 중계기(docs/COOLMSG-RELAY.md) 작업 전에도. 쿨메신저의 어떤 기능·자료를 업무 데스크에 쓸 수 있는지 찾을 때(쪽지 파일 표 지도·기능 판정)도.
---

# 쿨메신저 설치 폴더 분석 → 버전 프로필 추가

> 학교 PC 에서 "쿨메신저 검증·중계 확인"(받는사람 직접 입력·보내기 키·관리함 등)을 하라는 말이면 이 스킬이 아니라 `td-coolmsg-verify` → `docs/COOLMSG-VERIFY-PLAN.md`.

**먼저 읽을 것**: `docs/COOLMSG-ANALYSIS-5.75.80.2.md` (5.75.80.2 분석 보고서: 폴더 구조·창 번호 지도·네이티브/크롬·위험·끄는 방법). 이 스킬은 그 분석을 **다음 버전에 되풀이**하는 법.
기능·자료 지도는 `docs/COOLMSG-FEATURES.md` (쪽지 파일 표·열, 기능별 ①데스크가 대신/②읽기만/③쿨메신저에 남김, 하면 안 되는 것).
코드: `desk/coolprofile.py`(버전 → 번호 표 `KNOWN`, `check()`), `desk/coolwin.py`(누르기 전 점검, 0.6.115 에 `coolsend.py` 에서 나눔 — 채우기 `coolcompose.py`·첨부 받기 `coolfetch.py`, 점검 도구 `tools/cool_probe.py` = `cool_diag.py 메신저`), `tools/cool_diag.py 창`(학교 PC 창 모양), 시험 `tests/test_coolprofile.py` + `tests/fixtures/cool_ui_<버전>.json`.

## 꼭 지킬 것
- 쿨메신저 설치 폴더·`.udb`·레지스트리에 **쓰기 금지**, 쿨메신저 안에 그룹 만들기 금지. 분석은 읽기만.
- 드라이브 폴더에 쪽지 파일(`.udb`)·사용자 폴더(`Memo`·`Cef` 등)가 있으면 기본은 **열지도 내려받지도 않음**. 선생님이 분석을 맡긴 경우에도 `cool_schema.py` 로 **구조·줄 수·깃발 값 개수·날짜 범위만** 보고, 이름·제목·본문·전화·파일 이름·부서 이름은 출력·저장·보고하지 않음(동료·학생 개인정보). 열 뜻은 값이 아니라 열 이름·종류·실행 파일 SQL 로 짐작.
- 저장소에 넣지 않음: 쿨메신저 exe·dll·그림, `UpdateList.ini` 원문, 뽑은 리소스·긴 문자열. 넣는 것은 **번호·창 종류·보임·크기·우리 말 요약**뿐.
- 드라이브 검색 결과의 소유자 이메일·선생님 실제 경로는 어디에도 쓰지 않음.

## 순서
1. **파일 받기 (드라이브 연결)**
   - `search_files` 에 `parentId = '<폴더 id>'` (한 번에 몇 개씩만 나오므로 `title contains 'CoolMessenger'` 처럼 좁혀서).
   - `download_file_content` 로 `CoolMessenger.exe`·`UpdateList.ini`·`CoolMessenger.exe.manifest`·`As8Init*.xml` 만 → 스크래치의 빈 폴더(`$S/bin`)에 저장(받은 base64 를 파일로 풀기). libcef 등 큰 파일은 크기만 보면 됨.
   - 작업 폴더 격리 검사 때문에 heredoc·`cd 스크래치` 가 막히면: 스크립트는 Write 로 만들고 절대 경로로 실행.
2. **도구 준비 (스크래치만)**: `python3 -m venv $S/venv && $S/venv/bin/pip install pefile capstone`. 받은 파일은 남의 것이므로 `python -I` 로, 파일이 든 폴더 밖에서 실행.
3. **뽑기** (이 폴더의 `cool_pe.py`):
   ```bash
   P=$S/venv/bin/python; T=.claude/skills/td-coolmsg-analyze/cool_pe.py
   $P -I $T ver $S/bin/CoolMessenger.exe                       # 파일 버전
   $P -I $T dialogs $S/bin/CoolMessenger.exe $S/out/dump.json   # 대화상자·문자열 (스크래치에만)
   $P -I $T compare $S/out/dump.json .                          # 최신 KNOWN 과 비교 → OK/다름
   $P -I $T tips $S/bin/CoolMessenger.exe $S/out/dump.json      # 툴팁 함수 후보 찾기
   $P -I $T tips $S/bin/CoolMessenger.exe $S/out/dump.json 0x444190   # 단추 번호 ↔ 툴팁 (주소는 버전마다 다름)
   ```
   - `UpdateList.ini` 는 CP949. 맨 위 `[버전]` 구역의 변경 안내를 읽고 **창·첨부·받은 파일·폴더 위치** 관련 줄을 보고서 (g) 표 모양으로 우리 말 요약.
4. **비교 결과에 따라**
   - 모두 OK: `desk/coolprofile.py` `KNOWN` 에 새 버전을 최신 항목 복사로 추가, `verified: False`, `date` 는 UpdateList 날짜.
   - 다름: 바뀐 번호를 툴팁·대화상자 위치로 다시 찾아 새 `ids`·`signature` 로 추가(`verified: False`). 대화상자 번호(206·595·215)가 바뀌었으면 실행 코드의 로그 글(`CMsgDlg::OnInitDialog` 등)과 생성자 `push <번호>` 로 다시 짝짓기.
   - `fixture` 명령 출력으로 `tests/fixtures/cool_ui_<버전>.json` 을 만들고 `tests/test_coolprofile.py` 에 그 파일이 `check()` 통과하는 시험 추가.
5. **보고서**: 바뀐 점이 크면 `docs/COOLMSG-ANALYSIS-<버전>.md` 를 새로(같은 a~i 절), 작으면 기존 보고서에 '버전 차이' 절. `COOLMSG-RELAY.md` 머리말 링크 고치기.
6. **학교 PC 확인 → verified True**: 선생님이 `py -X utf8 tools\cool_diag.py 창` → '통과' 결과(`data\cool_ui_diag.json`, 이름 없음)를 주면 비교. 본인 **예약전송** 1통 성공 뒤(동료 시험 없음, 2026-12-03) `verified: True` PR. 그 전엔 처음 보내기가 [보내기] 직전에 멈춤(`NeedsConfirm`) — 정상.

## 함정 (5.75.80.2 때 배운 것)
- 단추는 그림 단추(owner-draw)라 리소스에 글자가 없음 → 뜻은 **툴팁 연결 함수**(0x444190: 단추 번호·문자열 번호 / 0x4442d0: 단추 번호·CString)와 트레이·단축키 메뉴 도우미로 찾음. 문자열 주소는 rva 라 코드의 VA 와 비교할 땐 ImageBase(0x400000)를 더함.
- 8010(칩 지우기)은 리소스에 없고 실행 중에 만듦 → `compare` 의 '없음'이 정상.
- 같은 번호가 여러 창에 있음(4362 는 쓰기 창·관리함 둘 다) → 창 구분은 3249(쓰기)·3195(관리함)·3013(메인)으로.
- 본문은 크롬 창(`Chrome_RenderWidgetHostHWND`), 나모 편집기를 고른 PC 는 `Internet Explorer_Server` → 지금 코드는 멈춤.
- `UpdateList.ini` 에 클라우드판(2.x) 안내도 섞여 있음 → 버전 줄기 구분.
- 깔끔하게 끄기: 트레이 '종료' WM_COMMAND 32810(0x802A)·프레임 WM_CLOSE 가 같은 정리 과정, 명령줄 끄기 스위치 없음(보고서 9장).
- 탐색기 확장 `*ShellExt_64.dll` 은 '오른쪽 메뉴'가 아니라 **복사 감시(ICopyHook)** — 첨부 보내기 길 아님(2026-12-04 고침).
- **읽음 표시**(선생님 2026-12-03 "쿨메신저 직접 봐야 읽음"): 메시지관리함에서 쪽지 줄을 누르면(`select_row`) 그 쪽지가 '읽음'이 됨. 선생님이 시키지 않은 자동 동작은 줄을 누르지 말 것(그림 자동 받기 `telegram_cool_photo_fetch` 기본 끔). 선생님이 시킨 받기는 쪽지마다 한 번 '읽음으로 바뀝니다' 안내(`COOL_READ_NOTE`). '안읽음 표시' 메뉴는 확인 안 됨 → 되돌리기 만들지 말 것. 쪽지 모으기는 `.udb` 복사본 읽기라 괜찮음.
- 자동(선생님이 안 시킨) 창 조작은 `ui.ready()`(잠금 아님 + 8초 손 안 씀)를 **깨우기(`wake`) 전에** 볼 것 — 깨우기가 마우스를 0칸 움직여 '손 안 쓴 시간'을 0으로 만듦. 예: `fetch_attachments(auto=True)` → `Active`.
- 이 앱이 연 창만 닫기: `WinAttachUI.opened_manager` 처럼 '찾은 창'과 '연 창'을 따로 기억. 선생님이 열어 둔 창은 그대로.
- 설정 기본값을 바꿀 때: `config.json` 은 저장할 때 기본값까지 다 적으므로 '직접 켠 것'을 가릴 수 없음 → `config.MIGRATIONS` 에 표시 키를 두고 한 번만 바꿈(새 설치는 DEFAULTS 에 표시 키 True).
- **창을 앞으로 가져오지 않고 조작**(0.6.110, 학교 PC 실측): 단추는 부모 창에 `WM_COMMAND`(BN_CLICKED, lParam=단추 핸들) — 진짜 클릭·`bring_front` 쓰지 말 것. 목록·조직도는 `LVM_SETITEMSTATE` 로 고르면 쿨메신저가 반응 안 함 → 그 줄 자리에 `WM_LBUTTONDOWN/UP` 신호(조직도는 DBLCLK 까지, 트레이에 숨은 메인 창이어도 됨). 화면 잠금 중에도 다 됨.
- 본문(크롬 편집기)은 `WM_CHAR` 만 보내면 무시됨 → MSAA 로 `about:blank` 문서에 `accSelect(TAKEFOCUS)` 먼저(`winui.web_focus`). 쿨메신저를 켠 뒤 첫 호출은 접근성 정보가 생기기까지 6초 넘게 걸림. 글자 키를 `WM_KEYDOWN` 으로 보내면 쿨메신저의 TranslateMessage 때문에 두 번 들어감(Enter 만 KEYDOWN). `put_accValue` 는 성공을 돌려줘도 안 바뀜. 원격 디버깅 포트 없음.
- 시험할 때: [보내기](3249)는 누르지 말 것 — 자동 승인에서 막히고 실제로 나감. 쓰기 창 열기는 본인(조직도 '안광수')·[전달](3261, 받는 사람 없음)으로, [닫기] 뒤 '이 창을 닫으시겠습니까?' 창은 [확인] 5025. 보낸메시지(4338)에서 줄을 고르면 '읽음' 걱정 없음.

## 기능 찾기 (쪽지 파일 지도·다른 프로그램과 이어지는 길)
`docs/COOLMSG-FEATURES.md` 를 새 버전에 맞춰 고칠 때. 도구는 이 폴더의 표준 라이브러리 스크립트 둘.
```bash
P=$S/venv/bin/python; D=.claude/skills/td-coolmsg-analyze
$P -I $D/cool_strings.py tables $S/bin/CoolMessenger.exe        # 표 이름 → 쓰는 문장 종류(SELECT/INSERT/UPDATE/DELETE…)
$P -I $D/cool_strings.py sql $S/bin/CoolMessenger.exe > $S/out/sql.tsv   # CREATE TABLE·INDEX 로 열·종류 (스크래치에만)
$P -I $D/cool_strings.py grep 'AnswerBack|ScheduledDate' $S/bin/CoolMessenger.exe   # 열을 쓰는 로그 글로 뜻 짐작
$P -I $D/cool_strings.py hooks $S/bin/*.exe $S/bin/*.dll          # 명령줄 스위치·창 메시지·파이프·주소 형식·레지스트리·로컬 포트
```
- 앞 버전과 표·열이 달라졌으면 FEATURES (b) 표를 고치고 데스크 코드(`desk/coolmsg.py`)가 쓰는 열이 남아 있는지 확인.
- `hooks` 에 새 명령줄 스위치·로컬 포트·`://` 주소가 생겼으면 FEATURES 부록 표에 적되, 로그인·토큰 통로면 '불가'.

학교 PC (선생님이 돌림, 쿨메신저 켜진 채 괜찮음 — 임시 복사본을 읽기 전용으로 엶):
```
py -X utf8 .claude\skills\td-coolmsg-analyze\cool_schema.py "%LOCALAPPDATA%\CoolMessenger\Memo" --json data\cool_schema.json
py -X utf8 .claude\skills\td-coolmsg-analyze\cool_schema.py "%LOCALAPPDATA%\CoolMessenger\Memo" --shape AnswerBack --shape Receiver
```
- 출력: 파일 번호와 꼬리 모양(아이디 숨김)·크기·종류(SQLite/그룹맵/모름), 표마다 열·종류·색인·줄 수·빈칸 아닌 수, 깃발 열(`Is…`·`…Type`·`…Category` 등) 값별 개수, 날짜 열 일 단위 처음·끝. `--shape` 는 고른 열만 가·a·9 모양 상위 5개.
- 이름·본문 열(`…Name`·`…Body`·`…Text`·`Title`·`Sender`·`Receiver`·`HP` 등)은 `--shape` 로 고르지 않으면 개수만. 새 열을 깃발로 넣을 땐 `FLAG_RE`/`NEVER` 를 같이 보고, 사람 번호·전화 같은 값이 나오지 않게.
- 시험: 가짜 `.udb` 를 만들어 돌린 뒤 출력에 넣은 가짜 이름·제목이 **0번** 나오는지 grep.
