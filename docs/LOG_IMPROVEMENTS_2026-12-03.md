# 교사 업무 데스크 — 사용 로그 기반 개선 작업 지시서 (Claude Code용)

> **보관: 옛 계획입니다.** 0.6.91 때 사용 기록으로 만든 지시서. 머지 규칙은 지금과 다름. 지금 규칙은 `AGENTS.md`, 지금 상태는 `docs/HANDOFF.md` 를 보세요(다른 문서가 이 이름을 가리켜서 자리는 그대로 둠).

> **기준 자료**: 최근 3일 사용 로그(`0.6.31 → 0.6.91`, 6,101줄) 분석 결과  
> **규칙**: `AGENTS.md` 및 `docs/HANDOFF.md`를 먼저 읽고 따를 것. 브랜치에서 작업 후 PR로 올리며, **승인 전 머지 금지**. 개인정보(학생 이름·실제 경로·공문 내용)는 코드·로그·시험·PR 설명에 넣지 말 것.

---

## 작업 우선순위 요약

| 순위 | 작업 | 기대 효과 | 관련 파일 |
|---|---|---|---|
| **1 (필수)** | 설정 화면 LM Studio 자동 조회 제거 | 설정 열 때마다 2.1초 멈춤 & 400 오류 46회 제거 | `web/js/views/setfields.js`, `web/js/views/settings.js` |
| **2 (필수)** | 대량 AI 색인 안전장치 + 외부 AI 400 오류 원인 표시 | 유료 API 크레딧 폭주 방지 + 오류 원인 즉시 파악 | `desk/folderdoc.py`, `desk/api/folderdoc.py`, `desk/providers.py` |
| **3 (권장)** | 수집 반복 경고 억제 & 껍데기 파일 재시도 스킵 | 실시간 수집 경고 도배(98회) 제거 | `desk/collect.py`, `web/js/views/settings.js` |
| **4 (권장)** | 파일 탐색기·문서 검색 속도 개선 & 폴더 열기 피드백 | 가장 자주 쓰는 화면(최대 8.8초/6.1초 지연) 체감 속도 향상 | `desk/api/filetags.py`, `desk/api/folderdoc.py`, `web/js/views/files.js`, `web/js/views/search.js` |
| **5 (권장)** | 파일 정리 미리보기/적용 중 단추 잠금 + 진행 표시 | 중복 클릭 400 오류 및 답답함 해소 | `web/js/views/documents.js` (또는 파일 정리 UI 모듈) |
| **6 (정리)** | `/capture/fill` 정상 끊김 로그 등급 조정 & 텔레그램 429 백오프 | 불필요한 ERROR 로그 제거 및 폴링 안정화 | `desk/server.py`, `desk/telegram.py` |

*(한 번에 묶어서 1~2개 PR로 나눠 올려도 좋고, 1·3·5·6 묶음 PR + 2·4 묶음 PR처럼 논리적으로 나눠도 됩니다.)*

---

## 상세 작업 내용

### 1. 설정 화면 열 때마다 안 쓰는 LM Studio 때문에 2.1초 지연·400 오류 제거
- **문제 (로그 근거)**:
  - `POST /api/ai/models` 46회 실패(`status=400`, 매번 약 `2,100ms`), `GET /api/ai/guard` 32회 지연(매번 약 `2,100ms`).
  - Claude CLI / API를 쓰고 LM Studio는 켜지 않은 상태인데, 설정 화면을 열 때마다 접혀 있는 `고급 — 로컬 AI` 안의 위젯들이 자동으로 LM Studio(`127.0.0.1:1234`)에 접속을 시도해 매번 2초 타임아웃 발생.
- **수정 방향**:
  - `web/js/views/setfields.js`의 `localModelField()`: `auto` 조건을 `!!store.settings.ai_enabled` 대신 **현재 로컬 AI를 실제로 사용 중일 때(`ai_work_provider === 'local' || ai_provider === 'local' || ai_local_guard`)**만 자동 조회하도록 변경.
  - `web/js/views/settings.js`의 `aiGuardState()` / `aiLocalAdvanced()`: `details.set-adv.ai-local`가 **접혀 있을 때는 `/api/ai/guard`를 자동 호출하지 않고**, 사용자가 `<details>`를 처음 펼칠 때(`toggle` 이벤트) 또는 `[다시 확인]` 단추를 누를 때만 호출하도록 변경.
- **완료 기준**:
  - 외부 AI(Claude/Gemini/OpenAI 등) 설정 상태에서 `설정` 화면을 열었을 때 `/api/ai/models`, `/api/ai/guard` 요청이 0건이어야 함.
  - `고급 — 로컬 AI`를 펼치거나 `[다시 확인]`을 누르면 정상 조회됨.

---

### 2. 대량 AI 색인 안전장치 + 외부 AI 400 오류 원인 쉬운 안내
- **문제 (로그 근거)**:
  - 3일간 AI 호출 1,820회(누적 대기 약 2시간 55분). 특히 `POST /api/folderdoc/index` 직후 약 44분 동안 `api.anthropic.com`으로 388회 연속 호출이 돌다가 400 오류 3건(`외부 AI 요청 실패 (400). 서비스 상태와 모델 설정을 확인하세요.`) 발생.
  - 외부 API가 반환한 실제 오류 사유(잔액 부족, 모델명 불일치, 입력 길이 초과 등)가 가려져 사용자가 원인을 알 수 없음.
- **수정 방향**:
  1. **외부 AI 오류 원인 구체화 (`desk/providers.py`)**:
     - HTTP 400/401/402/403/429 응답 본문의 `error.type` / `error.message`(짧은 영문/코드, 개인정보 없음)를 파싱해 쉬운 한국어 안내로 변환.
     - 예: 크레딧/잔액 부족(`credit balance` / `insufficient_quota`) → `"API 크레딧(잔액)이 부족합니다. 해당 AI 사이트 결제/충전을 확인하세요."`, 모델 오류(`model`) → `"설정한 모델 이름을 찾을 수 없습니다. 설정 → AI에서 모델을 다시 고르세요."`, 길이 초과(`context_length` / `too long`) → `"보낸 문서가 너무 길어 처리하지 못했습니다."`
  2. **대량 AI 색인/요약 안전장치 (`desk/folderdoc.py`, `desk/api/folderdoc.py`, 관련 화면)**:
     - 유료 API 키(`openai`, `anthropic`, `gemini`, `compat`)를 쓰는 상태에서 색인/일괄 AI 요약 대상이 많을 때(예: 30건 초과), 백그라운드에서 무제한 연속 호출하지 않도록 **1회 처리 상한** 또는 **시작 전 확인/중지(취소) 단추** 제공.
     - 연속으로 같은 치명적 오류(400 잔액 부족, 401 인증 오류 등)가 2~3회 발생하면 즉시 남은 배치를 중단하고 사용자에게 한 번만 알림(무한 재시도·오류 폭주 방지).
- **완료 기준**:
  - 가짜 HTTP 응답(400 크레딧 부족, 400 모델 오류, 401 키 오류 등)에 대한 단위 테스트 추가 및 통과.
  - 배치 작업 중 치명적 오류 발생 시 즉시 중단되는 단위 테스트 추가.

---

### 3. 실시간 수집 반복 경고 억제 & 클라우드 껍데기 파일 재시도 스킵
- **문제 (로그 근거)**:
  - 실시간 수집(`collect`)이 돌 때마다 같은 경고가 총 98회 반복 기록됨:
    - `에듀파인 폴더를 찾을 수 없습니다` (16회)
    - `쿨메신저 파일 N개를 읽지 못했습니다 — Synology Drive·OneDrive 껍데기 파일` (46회)
- **수정 방향**:
  - `desk/collect.py`:
    - 클라우드 자리 표시자(껍데기) 파일이나 읽기 실패 파일은 `(경로, mtime, size)`를 메모리에 기억해 두고, 파일이 실제로 바뀌기 전에는 매 수집 주기마다 다시 열거나 같은 경고를 반복 기록하지 않음.
    - 없는 폴더 경고(`에듀파인 폴더를 찾을 수 없습니다` 등)도 같은 경로에 대해 앱 실행 중 최초 1회(또는 하루 1회)만 로그에 남기고, 설정 화면의 수집 항목에 작은 안내 배너(`폴더를 찾을 수 없어요 → 다시 고르기`)로 표시.
- **완료 기준**:
  - 같은 누락 폴더·껍데기 파일로 수집을 3회 연속 실행해도 경고 로그가 1회만 남는지 단위 테스트로 확인.

---

### 4. 파일 탐색기(`GET /api/filetags`) · 문서 검색(`GET /api/folderdoc/search`) 속도 개선 & 폴더 열기 피드백
- **문제 (로그 근거)**:
  - 사용 빈도 1~2위 화면이 `문서 작성`(74회)과 `파일 탐색기`(66회)인데, `GET /api/filetags`가 최대 8.8초(5회 3초 초과), `GET /api/folderdoc/search`가 최대 6.1초(5회 3초 초과) 지연됨.
  - `📁 폴더 열기`(`POST /api/filetags/open-folder`)가 2초 안에 4회 연타된 기록이 있어, 눌렸는지 피드백이 부족해 보임.
- **수정 방향**:
  - 서버: `GET /api/filetags`·`GET /api/folderdoc/search`의 병목(매 요청마다 전체 디스크 스캔 또는 느린 SQL/JOIN)을 점검하고, 변경 버전(색인/태그 갱신 시 무효화) 기반의 짧은 메모리 캐시 및 필요한 SQLite 인덱스 추가.
  - 화면(`web/js/views/files.js`, `web/js/views/search.js`):
    - 검색어 입력 시 이전 진행 중인 검색 요청을 `AbortController`로 취소해 느린 이전 응답이 늦게 덮어쓰지 않도록 처리.
    - `📁 폴더 열기` 클릭 시 짧은 토스트(`탐색기에서 열었어요`) 표시 + 500ms 중복 클릭 방지.
- **완료 기준**:
  - 캐시 무효화(파일 추가/이동/태그 변경 후 최신 목록 반영) 단위 테스트 통과.
  - 기존 `tests/test_filetags.py` 등 관련 테스트 전부 통과.

---

### 5. 파일 정리 미리보기·적용 진행 중 단추 잠금 및 진행 상태 표시
- **문제 (로그 근거)**:
  - 파일 정리 미리보기가 도는 중 사용자가 `[미리보기]`를 다시 눌러 `"파일 정리가 진행 중입니다. 끝난 뒤 다시 하세요"`(400) 토스트가 반복 발생.
- **수정 방향**:
  - 파일 정리 미리보기/적용 요청 중에는 관련 단추(`[미리보기]`, `[옮기기]`)를 `disabled` 처리하고 진행 상태 문구(예: `분류 중… (완료될 때까지 잠시만 기다려 주세요)`)를 표시.
  - 완료/오류 시 `finally`에서 확실히 단추 잠금 해제.
- **완료 기준**:
  - 진행 중 중복 요청이 발생하지 않음.

---

### 6. 사소한 네트워크 오류 로그 정리
- **문제 (로그 근거)**:
  - `POST /capture/fill`에서 브라우저 확장 프로그램 탭이 응답 전에 닫힐 때 나는 `ConnectionAbortedError` (`WinError 10053`)가 `ERROR`로 3회 기록됨.
  - 텔레그램 폴링 일시 오류(`Bad Gateway` 3회, `TimeoutError` 3회, `Too Many Requests` 2회).
- **수정 방향**:
  - `desk/server.py`: `send_json` 등 응답 쓰기 단계의 `ConnectionAbortedError` / `BrokenPipeError` / `ConnectionResetError`는 클라이언트 연결 종료로 간주해 `ERROR` 스택트레이스 대신 조용히 무시(또는 `INFO` 한 줄).
  - `desk/telegram.py`: HTTP `429 Too Many Requests` 수신 시 응답의 `retry_after`(없으면 기본 10~30초)만큼 대기 후 폴링 재개.
- **완료 기준**:
  - 클라이언트 소켓 끊김 시 서버 오류가 남지 않는 단위 테스트, 텔레그램 429 백오프 단위 테스트 통과.

---

## 공통 마무리 체크리스트
- [ ] `python -m unittest discover -s tests -t .` 전체 통과
- [ ] `node --test tests/*.test.cjs tests/*.test.mjs` 전체 통과
- [ ] `desk/__init__.py` 버전 +1 (`main` 및 열린 PR과 겹치지 않게 확인)
- [ ] `docs/CHANGELOG.md` 맨 아래에 한 줄 추가 (`— Claude Code`)
- [ ] PR 설명을 쉬운 한국어 4칸(요구사항 / 바꾼 내용 / 실행한 시험 / 확인하지 못한 것)으로 작성
