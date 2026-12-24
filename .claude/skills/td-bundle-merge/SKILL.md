---
name: td-bundle-merge
description: teacher-desk 저장소에서 '묶음 대기' PR 을 모아 한 버전으로 머지하거나 '따로 머지' PR 을 하나씩 머지하고 배포(Releases)까지 확인할 때 쓴다. 머지 전용 스레드만 쓴다.
---

# 묶음 머지 (teacher-desk 머지 전용 스레드)

개발 스레드는 `VERSION`·CHANGELOG·WHATSNEW 를 고치지 않고 바뀐 점 조각(`docs/changes/<날짜>-<주제>.md`)을 더한 뒤 PR 에 라벨(`묶음 대기`·`따로 머지`·`선생님 판단`)을 붙여 둔다. 머지는 이 스레드만 한다.

- 묶음: `묶음 대기` 가 3개 이상 모였거나 하루 작업을 마칠 때. 버전 한 번·빌드 한 번.
- 따로: `따로 머지`(급한 고침, 평가·웹 게시·배포·서명·자료 옮김 같은 크거나 위험한 변경). CI 통과 뒤 하나씩.
- `선생님 판단` 은 선생님 답이 PR 에 적힐 때까지 머지하지 않는다.

## 순서

1. **대기 PR 찾기**: `gh api -X GET repos/aks-sci-lab/teacher-desk/issues -f labels='묶음 대기' -f state=open -f per_page=100 --jq '.[]|select(.pull_request)|.number'`. 각 PR 에 `gh api repos/aks-sci-lab/teacher-desk/pulls/N --jq '[.state,.head.ref,.head.sha,.mergeable_state]|@tsv'`. main 의 VERSION 도 확인(`git show origin/main:desk/__init__.py`).
2. **묶음 브랜치**: `git checkout -B <브랜치> origin/main`, 각 PR 브랜치를 `git fetch origin "+<b>:refs/remotes/origin/<b>"` 로 받아 `git merge --no-edit`. 받기 직전에 head sha 를 다시 읽는다(옛 head 를 합친 일이 세 번 있었음).
3. **충돌 풀기**: 거의 DESIGN·HANDOFF·PC-CHECKS(조각 전 방식으로 연 PR 이면 CHANGELOG·WHATSNEW 도).
   - CHANGELOG·WHATSNEW·DESIGN: 겹침 표시 줄만 지워 양쪽 줄을 다 살린다.
   - HANDOFF: 양쪽 줄을 쌓지 말고 그 줄기 칸을 하나로 합쳐 3줄 안으로 다시 쓴다. PC-CHECKS: 같은 기능 줄은 하나로.
   - `desk/__init__.py`: VERSION 줄은 하나만, `python -c "import desk;print(desk.VERSION)"` 로 확인.
   - 겹침 표시가 남으면 `tests/test_conflict_markers.py` 가 빨간불을 낸다.
4. **판 올리기**(판을 내보낼 때만 — 아침·점심 판, 급한 고침. 새벽 머지는 판 없이): 묶음 브랜치에서 `python tools/bump.py` 로 미리 보고 `python tools/bump.py --write --note "#A·#B 를 한 번에 합침"` → `git add -A desk/__init__.py docs` 커밋 하나. 도구가 판 +1(main 판 기준, 더 큰 번호는 `--version`), `docs/changes/` 조각을 CHANGELOG·WHATSNEW(`- 판: …` 한 줄, 시험이 찾음)·PC-CHECKS 칸으로 모으고 조각을 지우며, 지난 판 이후의 옛 '(다음 판)'·'(묶음 대기)' 자리표도 그 판으로 바꾸고, DESIGN 맨 위 항목 차례도 다시 만든다. '못 바꾼 자리표' 주의가 뜨면 그 줄만 손으로. 조각 모양이 틀리면 멈추니 그 조각을 고친다(`--check`).
5. **시험·PR**: `python3 -m unittest discover -s tests -t .`(약 6분)·`node --test tests/*.test.cjs tests/*.test.mjs`. 푸시 뒤 묶음 PR 을 연다(`.github/pull_request_template.md` 칸대로, 쉬운 한국어).
6. **CI 기다리기**: PR 은 `tests (1/3)`~`(3/3)`·`node`·`eval-rules`·`windows-zip`·`docs` 모두 success(`docs` 는 배포 관문에 없어 여기서만 걸림. 모두 동시에, 약 5분 — 빠른 배포 U1). 윈도우 전체 시험(`windows-full` 다섯 갈래)은 main 머지 뒤에 돌고, 다 통과해야 `release` 가 판을 내보냄. 윈도우에 민감한 PR(배치 파일·업데이트·백그라운드)이 들어 있으면 묶음 PR 에 라벨 `full-windows` 를 붙이고 푸시해 미리 돌릴 수 있음(약 10분 더). 기다림은 포그라운드 반복. `mergeable_state` 가 dirty 면 main 을 합쳐 다시 푸시.
7. **머지**: `gh api -X PUT repos/aks-sci-lab/teacher-desk/pulls/N/merge -f merge_method=merge`. 머지 뒤 각 PR head 가 main 에 들어갔는지 `git merge-base --is-ancestor <sha> origin/main` 로 확인. 원래 PR 에 "묶음 PR #N(0.6.x)에 들어가 머지됐어요" 댓글을 달고 닫는다(이미 머지됨이면 그대로).
8. **배포 확인**(머지부터 약 10분: 윈도우 전체 갈래 ~9분 + release 1분): main 실행의 `windows-full` 다섯 갈래와 `release` 가 success 인지 본 뒤, `https://github.com/aks-sci-lab/teacher-desk/releases/download/desk-latest/latest.json` 의 version 이 새 번호가 될 때까지 기다린다. 그 전에는 배포가 끝났다고 말하지 않는다.
9. **알림**: 묶음에 든 PR 과 버전을 한 줄씩, Releases 확인 사실, 그리고 `docs/PC-CHECKS.md` 의 밀린 학교 PC 확인 수(10개를 넘으면 선생님께 먼저 알림, 지침 규칙 3).

## 함정·요령

- 이미 배포된 번호 이하이면 선생님 PC 가 업데이트를 받지 않는다. 늘 main·열린 PR 보다 큰 번호.
- PR 설명 맨 위에 '머지 뒤 선생님이 규칙 다시 게시'가 있으면(Firebase 규칙) 머지 알림에 그 할 일을 꼭 넣는다.
- `pass/` 를 바꾸는 PR 은 평가(학생 페이지)가 열린 시간엔 머지하지 않는다.
- Pages(`pages.yml`) 배포가 실패하면 실패한 실행을 다시 돌리지 말고 `workflow_dispatch` 로 새로 돌린다.
- 새 서명 열쇠는 만들지 않는다. 서명이 실패하면 선생님께 묻는다.
- 그사이 다른 머지가 있었을 수 있다. 합치기 전에 늘 상태를 다시 확인하고, 이미 머지된 PR 은 빼고 main 을 합친다.
- 시험이 깨지면 원인 PR 만 빼고 나머지를 머지한 뒤, 뺀 PR 과 이유를 알린다. 실패한 시험만 다시 돌린다.
- 겹친 빌드는 취소하지 말고 기다린다. 긴 기다림 중에도 진행 상태를 보이게 한다.
