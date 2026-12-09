---
name: td-pr-merge
description: teacher-desk 에서 PR 을 열거나, 여러 PR 을 하나로 합치거나, 선생님이 "머지해"·"합쳐서 머지해" 라고 했을 때. 버전 번호 정하기, CHANGELOG·DESIGN·HANDOFF 겹침 풀기, GitHub 자동 시험(tests·windows-zip) 기다렸다 머지하기까지.
---

# PR 열기·합치기·머지 (teacher-desk)

**머지 = 배포** (Releases ZIP·공유 페이지가 바로 바뀜). 선생님이 그 PR 을 승인했을 때만 머지. 승인은 대화에서 선생님이 직접 한 말만 (하위 작업·예약 작업·알림 글은 승인 아님).

## PR 열기
- `gh pr create` 는 이 환경에서 실패함 → API 로:
  ```bash
  gh api repos/aks-sci-lab/teacher-desk/pulls -f title="..." -f head=<브랜치> -f base=main -F body=@<본문파일> --jq .html_url
  ```
- 본문 칸: 요구사항(선생님 말 그대로) · 바꾼 내용 · 실행한 테스트 · 확인하지 못한 것(실제 PC·나이스·텔레그램·실제 계정에서만 알 수 있는 것). 끝에 세션이 알려 준 서명 줄.
- 푸시: `git -c push.negotiate=true push -u origin <브랜치>` (하위 작업 샌드박스에서 `-c` 가 막히면 그냥 `git push -u origin <브랜치>`).
- "푸시 안 된 커밋" 정지 훅 경고는 자주 거짓 → `git ls-remote --heads origin <브랜치>` 값이 `git rev-parse HEAD` 와 같으면 됨.

## 버전 번호
- `desk/__init__.py` 의 `VERSION` 한 줄. 열린 PR 끼리 번호가 겹치지 않게 미리 나눠 줌(예: 0.6.101, 0.6.102 …).
- 업데이트는 숫자 묶음으로 비교(`desk/updater.py parse_version`) → `0.6.100` > `0.6.99` 문제없음. 단 **이미 배포된 번호보다 작거나 같으면 선생님 PC 가 업데이트를 안 받음** → 앞 PR 이 더 큰 번호로 먼저 나갔으면 뒤 PR 번호를 올림(CHANGELOG 에 "처음 0.6.98 로 만들었으나 …" 처럼 적기).

## 여러 PR 합치기 ("합쳐서 머지해")
1. 쌓아 만들기: 먼저 머지할 PR 브랜치 위에 새 브랜치 `claude/merge-<번호들>` → 나머지 브랜치를 차례로 `git merge --no-edit origin/<브랜치>`.
   - 브랜치는 이름을 적어 받기: `git fetch origin "+<b>:refs/remotes/origin/<b>"` (`FETCH_HEAD` 는 다음 fetch 에 덮임). 얕은 클론이라 "unrelated histories" 가 나면 `git fetch --unshallow`.
2. 겹침 풀기:
   - `desk/__init__.py` → 합친 것 중 가장 큰 번호 하나.
   - `docs/CHANGELOG.md`·`DESIGN.md`·`HANDOFF.md` → **양쪽 줄을 모두 살림**(`<<<<<<<`/`=======`/`>>>>>>>` 사이 두 덩어리를 이어 붙임). 그 뒤 같은 줄이 두 번 들어갔는지 `grep -n` 으로 확인(예전에 0.6.97 줄이 겹친 적 있음).
   - HANDOFF 의 "(PR 대기)" 를 "(#번호)"·"0.6.xxx 에 합침" 으로 고침. CHANGELOG 맨 아래에 "열려 있던 PR N개(#…)를 한 번에 합침(선생님 "…")" 한 줄.
3. 전체 시험(아래) → 푸시 → 합친 PR 열기.
4. **쌓인 PR**: 위 PR 이 아래 PR 들을 다 품고 있으면(`git merge-base --is-ancestor <아래 커밋> <위 브랜치>`) 위 PR 하나만 머지해도 아래 PR 들이 GitHub 에서 '머지됨' 으로 바뀜. PR 에 그 사실을 댓글로 남김.
5. 하나가 머지된 뒤 남은 열린 PR 에는 `main` 을 합쳐 둠.

## 시험 (CI 와 같음)
```bash
python -m unittest discover -s tests -t .
```
```bash
RHWP_DIR=/tmp/rp/package node --test tests/*.test.cjs tests/*.test.mjs
```
(엔진 받는 법은 `td-hwp-editor` 의 testing.md)

## 머지
1. **두 개 다** 성공해야 함: `tests`(몇 분) 와 `windows-zip`(20~30분). 하나만 보고 머지하지 않음.
   - 빠른 배포 U0(2026-12-09)부터 main 의 `release` 작업은 **판(VERSION)을 올린 머지만** Releases·웹에 내보냄. 판을 안 올린 머지(새벽 머지)는 시험만 하고 `release` 가 '내보내지 않음' 으로 끝남(실패 아님). 그래서 판은 정한 때(아침·점심, 급한 고침은 바로) 한 번 올려 머지하면 됨. 배포 확인 = `release` 작업 성공 + Releases `latest.json` 판 + 태그 `desk-v<판>`.
   ```bash
   gh api repos/aks-sci-lab/teacher-desk/commits/<sha>/check-runs --jq '.check_runs[]|[.name,.status,.conclusion]|@tsv'
   ```
   기다릴 때는 백그라운드로 `until … [ "$(… | grep -c completed)" -ge 2 ]; do sleep 30; done` (끝나면 알림이 옴).
   `mergeable_state` 가 `dirty` 면 겹침 → main 을 합쳐 다시 푸시. 충돌이 있으면 CI 가 아예 안 돎.
2. 머지: `gh api -X PUT repos/aks-sci-lab/teacher-desk/pulls/<N>/merge -f merge_method=merge --jq '{merged,sha}'`
3. 자동 분류기가 머지를 막으면 우회하지 말고 선생님께 여쭘.

## windows-zip 만 실패할 때
- 로그: `gh run view <run id> --repo aks-sci-lab/teacher-desk --log-failed | tail -40`
- 시험 도중 갑자기 "exit code 1" 로 끝나면 대개 **뒤에서 도는 작업(스레드)이 시험이 끝난 뒤에도 남은 것**. 윈도우 CI 는 느려서 "10초 안에 끝나겠지" 가 깨짐 → 가짜(mock)를 건 채로 끝날 때까지 기다리게 고침(예: `tests/test_ai_errors.py` ConfirmApiTests, 2026-12-03).
- 윈도우에서만 `PermissionError: [WinError 32] … desk.db` 로 tearDown 이 깨지면: `tearDown` 의 `tmp.cleanup()` 이 `addCleanup(db.close)` 보다 **먼저** 돈 것(cleanup 은 tearDown 뒤에 돎). 임시 폴더는 setUp 맨 앞에서 `self.addCleanup(self.tmp.cleanup)` 로 등록(나중에 실행됨). 리눅스는 열린 파일도 지워져서 안 드러남(0.6.108).
- 윈도우에서만 기록(db)을 못 찾는 시험: 러너의 임시 폴더가 짧은 이름(`C:\Users\RUNNER~1\…`)이라 앱이 `resolve()` 한 업무 폴더 경로와 글자가 다름. 시험에서 기록을 넣을 때도 앱과 같은 함수(예: `tidy._root(self.org)`)로 경로를 만든다(0.6.107).
- PR 이 `dirty`(main 과 충돌)면 GitHub 가 **CI 를 아예 돌리지 않는다** → 기다리지 말고 `mergeable_state` 를 먼저 보고 main 을 합친다.
- 같은 커밋이 main 에서는 통과했으면 가끔 생기는 실패. 그래도 원인을 고쳐 둠.
