# 선생님께 여쭐 것 (앱에서 답 받기)

업무 데스크 **개발자 모드**(설정 '지금 버전' 7번)의 아래 상태 줄 '확인해 주실 것 N' → 팝업에서 선생님이 답합니다(2026-12-09, 선생님 "나한테 응답이 필요한건 앱에다가 표시하고 응답도 자동으로 수집해"). 동작 `desk/asks.py`·`web/js/asks.js`, 설계 이유 `DESIGN.md` '확인해 주실 것'.

## 물음 넣기 (개발하는 AI)

- **학교 PC 확인**: 지금처럼 `docs/PC-CHECKS.md` 에 적으면 저절로 뜹니다(제목 `##`·`###` 아래 `- ` 또는 `1. ` 로 시작하는 줄 하나 = 항목 하나, 앞 `(묶음 대기)` 는 꼬리표, `**굵게**` 또는 첫 `:` 앞이 제목, 제목 뒤 ① 앞 '어디서 — 무슨 기능' 한 줄은 카드 제목 아래에 보임 — 줄 모양은 PC-CHECKS 맨 위). '지금 꼭 볼 것' 칸 항목이 '먼저 볼 것' 에 나옵니다.
- **여러 안 중 고르기**: 이 파일 맨 아래 '지금 여쭐 것' 칸에 아래 모양으로 더합니다. 이름은 영어 소문자·숫자·`-`, 선택지는 2개 이상, 권하는 안에 `(권함)`.

      ## eval-scoring-link: 채점을 그 평가와 바로 이을까요?
      평가 홈에서 ⑤ 채점으로 갈 때 그 평가의 답안이 바로 열리게 할지 정해 주세요.
      - 바로 잇기 (권함)
      - 지금처럼 고르기

- 물음은 앱 업데이트와 함께 내려갑니다(머지·배포 뒤 앱을 켜면 보임). 글을 바꾸면 그 물음은 다시 '답 안 한 것' 이 됩니다. 확인 항목은 '안 됨' 답을 받은 뒤 그 줄 글을 고치면 '고쳤어요 · 다시 봐 주세요' 로 다시 뜹니다.
- 학생 이름·쪽지 내용 같은 개인 자료는 물음에 쓰지 않습니다(가짜 이름 김가온·이하늘).

## 답 읽기 (개발하는 AI)

답은 학교 PC 앱 폴더 안 한 파일에만 있습니다(밖으로 보내지 않음):
`C:\Users\user\Desktop\TeacherDesk 베타테스트\teacher-desk\data\asks-answers.json`

- Claude 프로젝트 스레드: 선생님이 허락한 폴더 `C:\Users\user\Desktop\TeacherDesk 베타테스트` 를 폴더 읽기로 엽니다(`list_devices` → 그 경로의 `teacher-desk\data\asks-answers.json` 읽기). 쓰지는 않습니다(실제 앱 `data/` 는 읽기만).
- 학교 PC 명령 한 줄(Remote Control·PowerShell): `Get-Content -Encoding UTF8 "$env:USERPROFILE\Desktop\TeacherDesk 베타테스트\teacher-desk\data\asks-answers.json"`
- 모양: `{"answers": {"c-xxxxxxxx": {"kind": "check", "section", "title", "status": "ok|fail", "memo", "at", "app_version"}, "d-이름": {"kind": "decide", "question", "choice": 1부터, "choice_text", "memo", "at"}}}`.
- 읽은 뒤: '됨' 은 `PC-CHECKS.md` 에서 그 줄을 지우고(일부만 됐으면 메모대로 줄을 줄임), '안 됨' 은 메모로 고친 다음 줄 글을 고칩니다. 결정은 이 파일에서 그 물음을 지우고 `DESIGN.md`·메모리에 결정을 적습니다. 답 파일은 고치지 않습니다(앞 답이 남아 있어도 목록에 없는 항목은 화면에 안 보임).

## 지금 여쭐 것
