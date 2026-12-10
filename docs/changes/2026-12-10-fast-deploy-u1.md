## CHANGELOG
- 빠른 배포 U1 시험 나눠 동시에 돌리기(선생님 "빌드 기다리는게 너무 비효율적이야", "빌드 시간 빠르게 한거 아니었어?"): 리눅스 시험 세 갈래·윈도우 확인·윈도우 전체 시험 다섯 갈래(main 만)를 한꺼번에 돌려 PR 약 5분, 머지 → Releases 약 10분(예전 40~50분). 나누기 도구 `tools/test_shard.py`(빼지 않고 나누기만, 시간 표 `tests/timings.json`·`tests/timings-windows.json`), 윈도우 짧은 묶음 `tests/windows_smoke.txt`, desk 모듈 모두 불러오기 시험 — Claude Code
