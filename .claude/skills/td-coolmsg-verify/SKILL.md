---
name: td-coolmsg-verify
description: 선생님이 "쿨메신저 검증", "쿨메신저 중계 확인", "쿨메신저 중계 기능 확인", "중계 기능 검증", "받는사람 직접 입력 확인", "쿨메신저 보내기 시험(Ctrl+Enter)", "쿨메신저 쪽지 파일 구조 확인" 이라고 할 때 — 쿨메신저가 실제로 켜진 학교 PC 에서(다른 Claude 계정이어도) docs/COOLMSG-VERIFY-PLAN.md 를 단계(V0~V9)대로 따라 검증하고 결과 문서를 PR 로 돌려주는 순서. 쓰기 창 받는사람 직접 입력·여러 명 한 통·보내기 키·첨부·관리함·자동 끄기/켜기를 확인. 실제 발송은 선생님 본인에게만.
---

# 쿨메신저 중계 기능 검증 (학교 PC)

**먼저 읽을 것**: `docs/COOLMSG-VERIFY-PLAN.md` — 이 스킬의 본문입니다. 그 문서의 '⛔ 절대 지킬 것'과 2장(준비)을 먼저 끝낸 뒤 4장 단계로.
배경: `docs/COOLMSG-RELAY.md`(중계기 계획·설계 원칙), `docs/COOLMSG-ANALYSIS-5.75.80.2.md`(창 번호), `docs/COOLMSG-FEATURES.md`(쪽지 파일 표 지도, #234).

## 꼭 지킬 것 (요약 — 전체는 계획서)
- **실제 발송은 선생님 본인에게만**, 그때마다 대화에서 선생님 OK(몇 통까지인지도). 보내기는 `cool_verify.py send` 로만(칩 모두 본인·제목 `[시험]`·예약 5분 넘게 뒤). 여러 명 시험은 보내기 직전까지만, 동료 이름은 쳐 보기만.
- 쿨메신저 설치 폴더·`.udb`·레지스트리·설정에 쓰지 않음. 휴지통·삭제 3316·3321~3325·4398, [회수] 2927, [내 상태] 3017 누르지 않음. 강제 종료 없음. 서버 직접 보내기·통신 흉내 금지.
- 결과에 이름·제목·본문·학교·경로·계정 이름 없음 — 번호·창 종류·예/아니오·개수·초·모양만. 동료 업무용 전화번호(`tbl_member.HP`)·성별(입력 안 됨)은 읽지 않음.
- 실제 앱 폴더가 아니라 **개발 폴더**에서, 쿨메신저를 쓰는 **같은 윈도우 사용자·같은 화면**에서.
- 모르면 멈추고 선생님께 쉬운 말로 여쭘. 계획에 없는 방법으로 돌아가지 않음.

## 도구
`CV` = `py -X utf8 .claude/skills/td-coolmsg-verify/cool_verify.py` (개발 폴더 맨 위에서). 이름은 `data/verify/names.txt`(커밋 안 됨, 1번 줄 = 선생님 본인)에서 줄 번호로만 씀.

| 할 일 | 명령 |
|---|---|
| 창 안 칸·기본 단추·입력칸 후보·칩 | `CV tree compose` (`main`·`manager`·`dialog`·`all`) |
| 칩 수·names 줄 맞음 | `CV chips` |
| 선생님이 손으로 할 때 바뀐 창 | `CV watch 20` · 메뉴 번호 `CV menu 30` |
| 받는사람 칸 넣어 보기 (보내지 않음) | `CV type 1 --keys tab --wait 3` · 여러 명 한 번에 `CV type 2,3 --sep semi` |
| 제목·가짜 본문 / 파일 열기 칸 / 예약 시각 | `CV fill` / `CV filebox <파일>` / `CV reserve 6` |
| 창 크기 (잘림 점검) | `CV size` · `CV size small` · `CV size min` · `CV size restore` |
| 보내기 (본인·선생님 OK 뒤) | `CV send --teacher-ok --how key --inject sendinput --focus body --return-focus` · 대비 `--how click` |
| 쪽지 파일 줄 수·마지막 줄 깃발 | `CV udb` · 위치 `CV where` · 잠금 `CV lock 60` |
| 쪽지 파일 구조 (#234) | `py -I -X utf8 .claude/skills/td-coolmsg-analyze/cool_schema.py "$LOCALAPPDATA/CoolMessenger/Memo"` (없으면 계획서 2-3) |
| 창 모양 점검·버전 | `py -X utf8 tools/cool_diag.py ui` · `py -X utf8 tools/cool_diag.py confirm` |

## 순서
V0 → V1 → V9 → V2 → V3 → V5 → V4 → V6 → V7 → V8 (계획서 0장). 결과는 `docs/verify/COOLMSG-VERIFY-RESULT-<날짜>.md` + `tests/fixtures/cool_ui_<버전>_pc-<날짜>.json`, 브랜치 `claude/coolmsg-verify-result-<날짜>`, `gh api …/pulls` 로 PR(계획서 6장), **머지하지 않음**.

## 함정
- `cool_diag.py ui` 는 번호 0 인 칸·같은 (번호, 종류)를 빼서 받는사람 칸·칩 수가 안 보임 → `CV tree`·`CV chips`.
- 쿨메신저는 Esc 로 창이 닫힘. Enter 는 기본 단추([전송]일 수 있음)를 누를 수 있어 V2-3 손 확인 뒤에만 `--enter-ok`. Ctrl+Enter 는 보내기 키.
- 나에게 보내기는 예약전송만(5분 넘게 뒤). `tools/coolsend_selftest.py` 기본 모드는 예약 없이 보내므로 쓰지 않음.
- 메시지관리함에서 안 읽은 줄을 누르면 '읽음'이 됨 → 본인 시험 쪽지만. 보낸메시지 칸의 3314 는 '재전송'.
- 쓰기 창 크기를 바꿨으면 닫거나 보내기 전에 `CV size restore`(쿨메신저가 크기를 기억할 수 있음).
- Claude 셸에서는 `input()` 질문에 답할 수 없음 → 묻는 도구는 선생님이 따로 연 명령 창에서.
