"""평가 클라우드로 보내고 받기 한 곳 (desk/evalcloud.py·coursecloud.py 가 씀, 2026-12-28 나눔).

학교 망 차단·로그인 안내처럼 자료 대신 엉뚱한 것이 '성공(200)'으로 와도 '답 없음'으로 읽지 않는다 —
예전엔 {} 로 바꿔, 못 받은 학생을 '받았음'으로 적고 클라우드의 답을 지울 수 있었음(12-28 점검).
"""

import http.client
import json
import urllib.error
import urllib.parse
import urllib.request

TIMEOUT = 30
STRANGE = "클라우드 대신 엉뚱한 답이 왔어요(학교 인터넷이 막았거나 로그인 안내 화면일 수 있어요). 인터넷을 확인한 뒤 다시 해 보세요."

AUTH_MESSAGES = {
    "EMAIL_NOT_FOUND": "이 이메일로 만든 계정이 없어요.",
    "INVALID_PASSWORD": "이메일이나 비밀번호가 맞지 않아요.",
    "INVALID_LOGIN_CREDENTIALS": "이메일이나 비밀번호가 맞지 않아요.",
    "EMAIL_EXISTS": "이미 있는 이메일이에요. [연결하기]로 들어가 보세요.",
    "WEAK_PASSWORD": "비밀번호는 6자 이상이어야 해요.",
    "INVALID_EMAIL": "이메일 모양이 맞지 않아요.",
    "OPERATION_NOT_ALLOWED": "Firebase 콘솔 → Authentication → 로그인 방법에서 '이메일/비밀번호'를 켜 주세요.",
    "CONFIGURATION_NOT_FOUND": "Firebase 콘솔 → Authentication 에서 [시작하기]를 먼저 눌러 주세요.",
    "TOO_MANY_ATTEMPTS_TRY_LATER": "잠깐 너무 많이 시도했어요. 조금 뒤에 다시 해 보세요.",
}


class EvalCloudError(Exception):
    """kind: offline · auth · denied · notfound · exists · stale · quota · bad · setup"""

    def __init__(self, message, kind="bad"):
        super().__init__(message)
        self.kind = kind


def _json(raw, want=""):
    """받은 글 → 값. JSON 이 아니거나 want 칸이 없으면 오류(클라우드가 보낸 것이 아님)."""
    try:
        d = json.loads(raw.decode("utf-8"))
    except ValueError:
        raise EvalCloudError(STRANGE, "offline") from None
    if want and isinstance(d, list) and d:   # 찾기(runQuery)는 오류도 [{error}] 로 옴
        d = d[0]
    return part(d, want) if want else d


def part(d, *want):
    """d 가 묶음({})이고 want 칸이 다 있으면 그대로, 아니면 오류."""
    if not isinstance(d, dict) or any(k not in d for k in want):
        raise EvalCloudError(STRANGE, "offline")
    return d


def rows(d):
    """찾기(runQuery) 답: 맞는 것이 없어도 [{readTime}] 이 옴 → 문서가 든 줄만."""
    if not isinstance(d, list) or not all(isinstance(r, dict) and "error" not in r for r in d):
        raise EvalCloudError(STRANGE, "offline")
    return [r["document"] for r in d if "document" in r]


def request(method, url, body=None, token=None, form=False):
    """보내고 답(JSON)을 돌려줌. 우리가 부르는 주소는 모두 JSON 으로 답하므로 빈 답·웹 쪽이 오면 '없음'이 아니라 오류."""
    data, headers = None, {}
    if body is not None:
        data = urllib.parse.urlencode(body).encode() if form else json.dumps(body).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded" if form else "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        raise map_error(e.code, _json(e.read(), "error"))
    except (urllib.error.URLError, http.client.HTTPException, OSError):
        raise EvalCloudError("인터넷에 연결되지 않았어요. 연결을 확인한 뒤 다시 해 보세요.", "offline")
    return _json(raw)


def map_error(code, body):
    e = body.get("error") if isinstance(body, dict) else None
    e = e if isinstance(e, dict) else {}
    msg, status = str(e.get("message", "")), e.get("status", "")
    key = msg.split(" ")[0].split(":")[0]
    if key in AUTH_MESSAGES:
        return EvalCloudError(AUTH_MESSAGES[key], "setup" if key in ("OPERATION_NOT_ALLOWED", "CONFIGURATION_NOT_FOUND") else "auth")
    if code == 404 or status == "NOT_FOUND":
        return EvalCloudError("클라우드에 없는 자료예요.", "notfound")
    if status == "FAILED_PRECONDITION":   # 읽은 뒤 누가 먼저 바꿈(updateTime 조건)
        return EvalCloudError("그 사이 자료가 바뀌었어요. 다시 해 보세요.", "stale")
    if code == 409 or status == "ALREADY_EXISTS":
        return EvalCloudError("이미 있어요.", "exists")
    if code == 403 or status == "PERMISSION_DENIED":
        return EvalCloudError("클라우드 규칙이 막았어요. 설정에서 [규칙 복사]로 규칙을 콘솔에 붙여 넣었는지 확인해 주세요.", "denied")
    if code == 429 or status == "RESOURCE_EXHAUSTED":
        return EvalCloudError("클라우드 하루 무료 사용량이 찼어요. 오후 5시쯤 저절로 풀려요(결제하지 않아도 돼요).", "quota")
    if code == 401 or status == "UNAUTHENTICATED":
        return EvalCloudError("로그인이 끝났어요. 설정에서 다시 연결해 주세요.", "auth")
    if code >= 500:
        return EvalCloudError("클라우드가 잠깐 불안해요. 조금 뒤에 다시 해 보세요.", "offline")
    return EvalCloudError(f"클라우드 요청이 맞지 않아요{f' ({msg[:80]})' if msg else ''}.", "bad")
