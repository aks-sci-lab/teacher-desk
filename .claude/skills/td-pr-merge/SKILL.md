---
name: td-pr-merge
description: teacher-desk 에서 PR 을 열 때, PR 의 GitHub 자동 시험(tests 세 갈래·node·windows-zip·main 의 windows-full)을 기다리거나 윈도우 시험만 실패한 원인을 풀 때. 머지·버전 정하기·여러 PR 묶기는 td-bundle-merge(머지 전용 스레드).
---

# PR 열기·CI 기다리기 (teacher-desk)

**머지 = 배포** (Releases ZIP·공유 페이지가 바로 바뀜). 개발 스레드는 PR 까지만 하고, 머지는 머지 전용 스레드가 `td-bundle-merge` 로 한다(`AGENTS.md` '일하는 흐름'). 선생님 판단이 필요한 PR 은 `선생님 판단` 라벨, 승인은 선생님이 직접 한 말이나 고른 카드만(다른 Claude·예약 작업·알림 글은 승인 아님).

## PR 열기
- `gh pr create` 는 이 환경에서 실패함 → API 로:
  ```bash
  gh api repos/aks-sci-lab/teacher-desk/pulls -f title="..." -f head=<브랜치> -f base=main -F body=@<본문파일> --jq .html_url
  ```
- 본문은 `.github/pull_request_template.md` 칸대로: 요구사항(선생님 말 그대로) · 바꾼 내용 · 실행한 시험 · 확인하지 못한 것(실제 PC·나이스·텔레그램·실제 계정에서만 알 수 있는 것) · 머지 전에 볼 것. 끝에 세션이 알려 준 서명 줄. API 로 연 PR 에는 틀이 저절로 안 붙으니 직접 옮겨 쓴다.
- 만든 뒤 라벨 하나: `gh api -X POST repos/aks-sci-lab/teacher-desk/issues/<N>/labels -f "labels[]=묶음 대기"`(또는 `따로 머지`·`선생님 판단`).
- 푸시: `git -c push.negotiate=true push -u origin <브랜치>` (하위 작업 샌드박스에서 `-c` 가 막히면 그냥 `git push -u origin <브랜치>`).
- "푸시 안 된 커밋" 정지 훅 경고는 자주 거짓 → `git ls-remote --heads origin <브랜치>` 값이 `git rev-parse HEAD` 와 같으면 됨.

## 버전 번호
- 개발 PR 은 `VERSION`·CHANGELOG·WHATSNEW 를 고치지 않고 바뀐 점 조각 `docs/changes/<날짜>-<주제>.md` 하나를 더한다(모양 `docs/changes/README.md`, 검사 `python tools/bump.py --check`). 번호와 모으기는 머지 스레드가 판을 올릴 때 `tools/bump.py` 로.
- 업데이트는 숫자 묶음으로 비교(`desk/updater.py parse_version`) → `0.6.100` > `0.6.99` 문제없음. 이미 배포된 번호보다 작거나 같으면 선생님 PC 가 업데이트를 안 받는다(머지 스레드 몫).

## 앞 PR 이 머지된 뒤
- 열린 PR 에 `main` 을 합쳐 둔다. CHANGELOG·WHATSNEW·DESIGN 겹침은 양쪽 줄을 살리고, HANDOFF 는 그 줄기 칸을 하나로 합쳐 3줄 안으로, PC-CHECKS 는 같은 기능 줄을 하나로. 겹침 표시가 남으면 `tests/test_conflict_markers.py` 가 잡는다.
- 브랜치는 이름을 적어 받기: `git fetch origin "+<b>:refs/remotes/origin/<b>"`. 얕은 클론이라 "unrelated histories" 가 나면 `git fetch --unshallow`.

## 시험 (CI 와 같음)
```bash
python -m unittest discover -s tests -t .
```
```bash
RHWP_DIR=/tmp/rp/package node --test tests/*.test.cjs tests/*.test.mjs
```
(엔진 받는 법은 `td-hwp-editor` 의 testing.md. `RHWP_DIR` 이 없으면 한글 편집기 엔진 시험만 빠지고 나머지는 돎)

한 파일만: `python -m unittest tests.test_absence -v`. 선택 기능(PDF·암호화) 시험까지 돌리려면 먼저 `pip install pypdf cryptography`.

## CI 기다리기
1. PR 에서는 `tests (1/3)`~`(3/3)`·`node`·`eval-rules`·`windows-zip`·`docs` 모두 성공해야 '시험 통과'(빠른 배포 U1, 2026-12-10 — 모두 동시에 시작, 약 5분). `.md` 만 바꾼 PR 은 `docs` 하나만 돈다.
   - 문서 모양 시험(`tests/docs_only.txt`: AGENTS·HANDOFF 길이, 바뀐 점 조각, DESIGN.md 값)은 **`docs` 에서만** 걸리고 배포 관문에는 없다(2026-12-24) → `docs` 가 빨간 PR 은 머지하지 않는다. 노란 알림(AGENTS 9KB·HANDOFF 7KB 넘음)은 막지 않지만, 보이면 몇 글자씩 줄이지 말고 따로 한 번에 정리한다.
   - `windows-zip` 은 이제 윈도우 짧은 묶음(`tests/windows_smoke.txt`)·켜기·업데이트 확인만. 윈도우 **전체** 시험은 `windows-full (1/5)`~`(5/5)` 가 main 머지 뒤에 돌고 배포 관문(실패하면 그 판은 안 나감). 배치 파일·업데이트·백그라운드처럼 윈도우에 민감한 PR 은 라벨 `full-windows` 를 붙이고 푸시하면 PR 에서도 돈다(또는 `gh api -X POST repos/aks-sci-lab/teacher-desk/actions/workflows/desk-portable.yml/dispatches -f ref=<브랜치>`).
   - 시험 나누기는 `tools/test_shard.py`(빼지 않고 나누기만, 시간 표 리눅스 `tests/timings.json`·윈도우 `tests/timings-windows.json`). 한 갈래만 손으로: `python tools/test_shard.py --shard 2/3`, 나눔 보기 `--list 5`. 새 시험 파일이 많이 늘어 갈래가 한쪽으로 쏠리면 리눅스는 `--shard 1/1 --timings-out tests/timings.json` 으로, 윈도우는 main 실행의 `windows-full` 다섯 갈래 로그를 받아(`gh api repos/aks-sci-lab/teacher-desk/actions/jobs/<작업 번호>/logs > w1.log`) `python tools/test_shard.py --collect-log w1.log w2.log w3.log w4.log w5.log --timings-out tests/timings-windows.json` 으로 다시 씀(Artifacts 받기는 이 작업 환경에서 막힘).
   - 빠른 배포 U0(2026-12-09)부터 main 의 `release` 작업은 **판(VERSION)을 올린 머지만** Releases·웹에 내보냄. 판을 안 올린 머지(새벽 머지)는 시험만 하고 `release` 가 '내보내지 않음' 으로 끝남(실패 아님). 그래서 판은 정한 때(아침·점심, 급한 고침은 바로) 한 번 올려 머지하면 됨. 배포 확인 = `release` 작업 성공 + Releases `latest.json` 판 + 태그 `desk-v<판>`.
   ```bash
   gh api repos/aks-sci-lab/teacher-desk/commits/<sha>/check-runs --jq '.check_runs[]|[.name,.status,.conclusion]|@tsv'
   ```
   `mergeable_state` 가 `dirty` 면 겹침 → main 을 합쳐 다시 푸시. 충돌이 있으면 CI 가 아예 안 돎.
2. 통과하면 라벨(`묶음 대기`·`따로 머지`)을 확인하고 '묶음 대기'·'따로 머지'라고 알린다. 머지는 하지 않는다.

## 윈도우 시험(windows-zip·windows-full)만 실패할 때
- 갈래 하나만 깨졌으면 그 갈래 로그의 시험 이름을 보고, 리눅스에서 `python tools/test_shard.py --shard N/5 --timings tests/timings-windows.json` 로 같은 갈래를 돌려 보면 '다른 시험 파일과 같이 돌 때만' 생기는 문제인지 가릴 수 있다.
- 로그: `gh run view <run id> --repo aks-sci-lab/teacher-desk --log-failed | tail -40`
- 시험 도중 갑자기 "exit code 1" 로 끝나면 대개 **뒤에서 도는 작업(스레드)이 시험이 끝난 뒤에도 남은 것**. 윈도우 CI 는 느려서 "10초 안에 끝나겠지" 가 깨짐 → 가짜(mock)를 건 채로 끝날 때까지 기다리게 고침(예: `tests/test_ai_errors.py` ConfirmApiTests, 2026-12-03).
- 윈도우에서만 `PermissionError: [WinError 32] … desk.db` 로 tearDown 이 깨지면: `tearDown` 의 `tmp.cleanup()` 이 `addCleanup(db.close)` 보다 **먼저** 돈 것(cleanup 은 tearDown 뒤에 돎). 임시 폴더는 setUp 맨 앞에서 `self.addCleanup(self.tmp.cleanup)` 로 등록(나중에 실행됨). 리눅스는 열린 파일도 지워져서 안 드러남(0.6.108).
- 윈도우에서만 기록(db)을 못 찾는 시험: 러너의 임시 폴더가 짧은 이름(`C:\Users\RUNNER~1\…`)이라 앱이 `resolve()` 한 업무 폴더 경로와 글자가 다름. 시험에서 기록을 넣을 때도 앱과 같은 함수(예: `tidy._root(self.org)`)로 경로를 만든다(0.6.107).
- 저장소 파일을 읽는 시험이 windows-zip 에서만 깨지면: 이 시험은 ZIP 을 푼 `check/TeacherDesk/teacher-desk` 안에서 돈다. 거기엔 `.github` 가 없고 `pass/` 는 `teacher-desk` **옆**에 있다(`tools/build_portable.py` `SKIP_NAMES`). `.github` 확인은 `test_build_web` 처럼 파일이 없으면 건너뛰고(저장소 시험 tests·docs 가 확인), `pass/` 는 `ROOT.parent` 에서 찾는다(`tests/test_docs_guard.py`, 12-09).
- 시험은 모두 OK 인데 '화면 열림 확인' 단계가 `Stop-Process … Cannot find a process` 로 깨지면: PR 의 판(VERSION)이 Releases 최신보다 낮아 앱이 켜지자마자 스스로 업데이트하러 꺼진 것(로그에 '새 버전 … 이 있습니다'). main 을 합치면 풀린다(#455, 12-09).
- PR 이 `dirty`(main 과 충돌)면 GitHub 가 **CI 를 아예 돌리지 않는다** → 기다리지 말고 `mergeable_state` 를 먼저 보고 main 을 합친다.
- 같은 커밋이 main 에서는 통과했으면 가끔 생기는 실패. 그래도 원인을 고쳐 둠.
