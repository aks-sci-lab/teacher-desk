"""일반 질문용 AI 선택. 업무자료를 찾아 붙이지 않으며 외부 전송은 매번 확인합니다."""

import hashlib
import http.client
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from . import ai, aicache, aicont, aihealth, applog, cliai, docmeta, privacy, websearch
from .seteuk_text import chat_tone

PROVIDERS = {"local": "로컬", "browser": "브라우저 내장", "openai": "OpenAI",
             "anthropic": "Claude", "gemini": "Gemini", "compat": "OpenAI 호환",
             "claude_cli": "Claude Code CLI", "gemini_cli": "Gemini CLI", "codex_cli": "Codex CLI",
             "agy_cli": "Antigravity CLI"}
EXTERNAL = {"openai", "anthropic", "gemini", "compat"}   # API 키로 부르는 외부 AI (compat = OpenAI 호환 주소, 0.6.50)
CLI = set(cliai.TOOLS)                         # 0.6.24 이 PC 에 설치·로그인한 명령줄 AI (이것도 외부로 나감)


def label(provider):
    """'OpenAI API' / 'Claude Code CLI' 처럼 화면·텔레그램에 쓸 이름."""
    name = PROVIDERS.get(provider, provider)
    return name + " API" if provider in EXTERNAL else name
SYSTEM = "일반 지식 질문에 답하는 도우미입니다. 자료에 없는 학교 내부 사정은 추측하지 마세요. 한국어로 답하세요."
MAX_QUESTION = 4000
MAX_RESPONSE = 1024 * 1024
MAX_STREAM = 8 * 1024 * 1024   # 나눠 받을 때는 조각마다 겉말이 붙어 더 큼


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ai.AIError("외부 AI가 다른 주소로 이동을 요청했습니다. API 키 보호를 위해 중단했습니다.")


def validate_question(question):
    if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
        raise ai.AIError(f"일반 질문은 1~{MAX_QUESTION}자로 입력하세요.")
    return question.strip()


def check_public(db, config, question):
    """명단의 이름·연락처·자료 복사를 막는 보조 검사. 모든 개인정보를 판별하지는 못합니다."""
    names = {s["name"] for s in db.students()}
    names.add(config["teacher_name"])
    if any(n and len(n) >= 2 and n in question for n in names):
        raise ai.AIError("명단에 있는 이름은 외부 AI로 보낼 수 없습니다. 개인정보를 빼거나 로컬 AI를 사용하세요.")
    if re.search(r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b|(?<!\d)0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}(?!\d)"
                 r"|(?<!\d)\d{6}[- ]?[1-4]\d{6}(?!\d)", question):
        raise ai.AIError("연락처·개인식별번호로 보이는 내용이 있습니다. 외부 AI로 보내지 않습니다.")
    if db.one("SELECT id FROM items WHERE source IN ('cool', 'edufine') AND "
              "((length(title) >= 8 AND instr(?, title) > 0) OR "
              "(length(?) >= 12 AND instr(body, ?) > 0)) LIMIT 1", (question, question, question)):
        raise ai.AIError("수신한 쪽지·공문과 겹치는 내용입니다. 업무자료는 로컬 AI로 질문하세요.")


GENERAL_TIMEOUT = 300     # 외부 API 일반 질문: 한도를 올려 90초로는 모자랄 수 있음 (2026-12-28)
LOCAL_TIMEOUT = 300       # 이 PC 의 LM Studio 일반 질문 (0.6.7 전에는 90초라 Gemma 4 가 끊겼음)


def _request(url, headers, payload, timeout=90, limit=MAX_RESPONSE):
    """payload 가 None 이면 GET (모델 목록 읽기), 아니면 POST."""
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", **headers},
                                 method="GET" if payload is None else "POST")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    host = urllib.parse.urlsplit(url).hostname or ""
    with applog.timed("ai", f"외부 AI {'목록' if payload is None else '질문'}", host=host):   # 0.6.15 주소의 호스트·시간만
        return _send(opener, req, timeout, stream=bool(payload and payload.get("stream")), limit=limit)


# ---------------- 긴 답 나눠 받기 (차시 원고) ----------------
# Claude 는 긴 답을 한꺼번에 기다리면 연결이 끊길 수 있어 나눠 받기(스트리밍)를 권함. 받은 조각을 이어 한꺼번에 받은 것과 같은 모양으로 돌려줌.
STREAM_FROM = 16000        # 이보다 긴 답을 부탁할 때만
_STREAM_STATUS = {"overloaded_error": 529, "rate_limit_error": 429, "authentication_error": 401, "billing_error": 402,
                  "permission_error": 403, "not_found_error": 404, "request_too_large": 413, "invalid_request_error": 400}


def _read_stream(response, timeout):
    """Claude 스트리밍 답(SSE) → 메시지 하나. timeout: 처음부터 끝까지 기다릴 초."""
    until, size, msg, blocks = time.monotonic() + timeout, 0, {}, {}
    try:
        for line in response:
            size += len(line)
            if size > MAX_STREAM:
                raise ai.AIError("외부 AI의 응답이 너무 큽니다.")
            if time.monotonic() > until:
                raise TimeoutError
            if not line.startswith(b"data:"):
                continue
            ev = json.loads(line[5:])
            kind = ev.get("type")
            if kind == "message_start":
                msg = ev["message"]
            elif kind == "content_block_start":
                blocks[ev["index"]] = dict(ev["content_block"])
            elif kind == "content_block_delta" and ev["delta"].get("type") == "text_delta":
                blocks[ev["index"]]["text"] += ev["delta"]["text"]
            elif kind == "message_delta":
                msg.update(ev["delta"])
                msg["usage"] = {**(msg.get("usage") or {}), **(ev.get("usage") or {})}
            elif kind == "error":
                raise http_error(_STREAM_STATUS.get((ev.get("error") or {}).get("type"), 500), line[5:])
            elif kind == "message_stop":
                return {**msg, "content": [blocks[i] for i in sorted(blocks)]}
    except (KeyError, TypeError, AttributeError):
        raise ValueError from None   # 모르는 모양
    except http.client.HTTPException:
        pass
    raise ai.AIError("외부 AI 의 답이 오다가 끊겼습니다. 인터넷 연결을 확인하고 다시 해 주세요.", kind="net")


def _send(opener, req, timeout, stream=False, limit=MAX_RESPONSE):
    try:
        with opener.open(req, timeout=timeout) as response:
            if stream:
                return _read_stream(response, timeout)
            data = response.read(limit + 1)
        if len(data) > limit:
            raise ai.AIError("외부 AI의 응답이 너무 큽니다.")
        return json.loads(data)
    except urllib.error.HTTPError as e:
        try:
            body = e.read(ERROR_BODY_MAX) if e.code in EXPLAIN_CODES else b""
        except Exception:  # noqa: BLE001 — 본문을 못 읽어도 상태 번호로 안내
            body = b""
        finally:
            e.close()
        raise http_error(e.code, body) from None
    except (urllib.error.URLError, OSError) as e:
        if isinstance(e, TimeoutError) or isinstance(getattr(e, "reason", None), TimeoutError):
            raise ai.AIError("외부 AI 의 답이 너무 오래 걸려 기다리기를 멈췄습니다. 잠시 뒤 다시 하거나, 글을 나눠 부탁하세요.", kind="net") from None
        raise ai.AIError("외부 AI에 연결하지 못했습니다. 인터넷 연결과 서비스 상태를 확인하세요.", kind="net") from None
    except (ValueError, UnicodeError):
        raise ai.AIError("외부 AI의 응답을 읽을 수 없습니다.") from None


# ---------------- 0.6.99 외부 AI 오류 까닭을 쉬운 말로 ----------------
# 예전에는 400 이면 늘 "서비스 상태와 모델 설정을 확인하세요" 라서, 크레딧(잔액)이 바닥나도 알 수 없었음 (로그 2026-12-03).
# 오류 본문의 종류·코드·짧은 영문 설명(서비스가 만든 글)만 읽어 한국어로 바꿈. 보낸 질문·API 키는 화면·기록에 남기지 않음.
EXPLAIN_CODES = {400, 401, 402, 403, 404, 413, 429, 529}
ERROR_BODY_MAX = 16 * 1024
REASON_MAX = 120
FATAL_KINDS = {"limit", "credit", "auth", "permission", "model"}   # 다시 보내도 똑같이 실패 → 일괄 작업은 바로 멈춤
KIND_MESSAGES = {
    "credit": "API 크레딧(잔액)이 부족합니다. 그 AI 사이트에서 결제·충전을 확인하세요.",
    "limit": "API 사용 한도를 다 썼습니다. 그 AI 사이트에서 한도를 올리거나, 한도가 풀리는 날까지 설정 → AI 에서 다른 AI 를 고르세요.",
    "busy": "AI 서비스가 지금 붐벼 답하지 못했습니다. 잠시(1~2분) 뒤 다시 시도하세요.",
    "auth": "API 키가 맞지 않거나 만료되었습니다. 설정 → AI 에서 API 키를 다시 넣으세요.",
    "permission": "이 API 키로는 이 모델·기능을 쓸 권한이 없습니다. 그 AI 사이트의 키 권한·요금제를 확인하세요.",
    "model": "설정한 모델 이름을 찾을 수 없습니다. 설정 → AI 에서 모델을 다시 고르세요 (OpenAI 호환이면 주소도 확인).",
    "too_long": "보낸 글이 너무 길어 처리하지 못했습니다.",
    "rate": "짧은 시간에 너무 많이 보냈습니다. 잠시(1~2분) 기다렸다가 다시 시도하세요.",
}
GENERIC_MESSAGE = "서비스 상태와 모델 설정을 확인하세요."


class APIError(ai.AIError):
    """외부 AI API 오류. kind: credit·auth·permission·model·too_long·rate·other, fatal: 다시 해도 안 되는 오류."""

    def __init__(self, message, *, status=None, kind="other", until=None):
        super().__init__(message, kind=kind, fatal=kind in FATAL_KINDS)
        self.status, self.until = status, until   # until: 사용 한도가 풀리는 때 (서비스가 알려 주면)


def _error_fields(body):
    """오류 본문(JSON)에서 (종류·코드 글, 설명 글). OpenAI·OpenAI 호환·Claude·Gemini 모양을 모두 봄."""
    try:
        data = json.loads(body.decode("utf-8", "replace")) if body else None
    except ValueError:
        return "", ""
    err = data.get("error") if isinstance(data, dict) else None
    if isinstance(err, str):
        return "", err
    if not isinstance(err, dict):
        return "", ""
    codes = [str(err.get(k)) for k in ("type", "code", "status") if isinstance(err.get(k), (str, int))]
    for d in err.get("details") or []:   # Gemini: details[].reason (API_KEY_INVALID 등)
        if isinstance(d, dict) and isinstance(d.get("reason"), str):
            codes.append(d["reason"])
    msg = err.get("message") if isinstance(err.get("message"), str) else ""
    return " ".join(codes), msg


def short_reason(msg):
    """서비스가 준 설명을 짧고 안전하게: 한글(보낸 글이 되돌아온 것일 수 있음)·따옴표 안 긴 값·키처럼 보이는 글은 지움."""
    t = re.sub(r"\s+", " ", msg or "").strip()
    t = re.sub(r"[^\x20-\x7e]+(?: +[^\x20-\x7e]+)*", "…", t)           # 한글 등: 질문 글이 섞여 돌아온 것일 수 있음
    t = re.sub(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", "…", t)                  # 이메일 주소
    t = re.sub(r"([\"'`])(?:[^\"'`]{25,}|[^\"'`]*\s[^\"'`]*)\1", "…", t)   # 따옴표 안 긴 값·띄어쓴 값 (보낸 글 조각·영문 이름)
    t = re.sub(r"\b(sk|key|AIza)[-_A-Za-z0-9*]{6,}|[A-Za-z0-9_\-*]{24,}", "…", t)   # API 키처럼 보이는 글
    return t[:REASON_MAX].rstrip() + ("…" if len(t) > REASON_MAX else "")


def classify_error(status, codes, msg):
    """오류 종류: credit(잔액)·auth(키)·too_long(길이)·model(모델 이름)·permission(권한)·rate(너무 잦음)·other."""
    low = f"{codes} {msg}".lower()
    if "usage limit" in low:   # Claude 400: You have reached your specified API usage limits
        return "limit"
    if status == 529 or "overloaded" in low:
        return "busy"
    if "resource_exhausted" in low and not any(w in low for w in ("prepay", "depleted", "credit balance")):
        return "rate"   # Gemini 429: 분당 한도도 'quota·billing' 이라고 적어 와서 잔액 부족과 헷갈림
    if ("rate_limit" in low or "rate limit" in low or status == 429) and not any(w in low for w in (
            "insufficient_quota", "insufficient quota", "credit balance", "depleted", "prepay",
            "insufficient credit", "insufficient_credit", "insufficient balance", "insufficient_balance")):
        return "rate"   # OpenAI 무료 등급 분당 한도 429 도 끝에 '.../account/billing' 주소를 적어 와서 잔액 부족으로 잘못 봄
    if status == 402 or ("credit" in low and ("depleted" in low or "prepay" in low)) or any(
            w in low for w in ("credit balance", "insufficient_quota", "insufficient quota", "billing",
                               "insufficient credit", "insufficient_credit", "payment required",
                               "insufficient balance", "insufficient_balance")):
        return "credit"
    if status == 401 or any(w in low for w in ("authentication_error", "invalid_api_key", "invalid api key",
                                               "incorrect api key", "api_key_invalid", "api key not valid",
                                               "invalid x-api-key", "unauthenticated")):
        return "auth"
    if status == 413 or any(w in low for w in ("context_length", "context length", "too long", "too large",
                                               "request_too_large", "maximum context", "exceeds the maximum",
                                               "too many tokens")):
        return "too_long"
    if status == 404 or "model_not_found" in low or "not_found_error" in low or \
            ("model" in low and any(w in low for w in ("not found", "does not exist", "unknown model", "invalid model"))):
        return "model"
    if status == 403 or "permission_error" in low or "permission_denied" in low:
        return "permission"
    if status == 429 or any(w in low for w in ("rate_limit", "rate limit", "resource_exhausted")):
        return "rate"
    return "other"


def http_error(status, body=b""):
    """HTTP 오류 번호와 본문 → 쉬운 한국어 APIError (본문은 서비스가 만든 짧은 설명만 씀)."""
    codes, msg = _error_fields(body)
    kind = classify_error(status, codes, msg)
    until = aihealth.reset_at(msg) if kind == "limit" else None
    if kind == "other":
        reason = short_reason(msg) or short_reason(codes)
        text = f"외부 AI 요청 실패 ({status}). {GENERIC_MESSAGE}" + (f" (서비스 안내: {reason})" if reason else "")
    else:
        text = f"외부 AI 요청 실패 ({status}). {KIND_MESSAGES[kind]}" + (f" ({aihealth.when(until)} 에 풀림)" if until else "")
    return APIError(text, status=status, kind=kind, until=until)


MODEL_NAME = re.compile(r"[A-Za-z0-9._:-]{1,120}")
COMPAT_MODEL = re.compile(r"[A-Za-z0-9._:/@-]{1,120}")   # OpenRouter 'openai/gpt-5-mini' 처럼 / 가 들어감 (주소에는 안 넣음)
# OpenAI 목록에는 그림·음성·검색 전용 모델도 섞여 있어 글 대화용만 남김
OPENAI_CHAT = re.compile(r"^(gpt-|o\d|chatgpt-)")
OPENAI_SKIP = ("audio", "realtime", "tts", "transcribe", "image", "search", "embedding", "moderation", "instruct", "codex")


def _key_ok(key):
    return isinstance(key, str) and 0 < len(key) <= 512 and all(33 <= ord(c) <= 126 for c in key)


def list_models(config, provider, key=None):
    """외부 API 에서 쓸 수 있는 모델 이름 목록. 질문·학교 자료는 보내지 않고 API 키로 목록만 읽음.
    CLI 는 설치돼 있는지만 보고 자주 쓰는 모델 이름을 돌려줌 (CLI 에는 목록 명령이 없음)."""
    if provider in CLI:
        return cliai.models(provider)
    if provider not in EXTERNAL:
        raise ai.AIError("모델 목록은 외부 API(OpenAI·Claude·Gemini·OpenAI 호환)와 CLI 만 불러올 수 있습니다.")
    key = (key or "").strip() or config[f"ai_{provider}_key"]
    if not key:
        raise ai.AIError("API 키를 먼저 입력하거나 저장하세요.")
    if not _key_ok(key):
        raise ai.AIError("API 키 형식이 잘못되었습니다.")
    try:
        if provider == "compat":
            data = _request(compat_base(config) + "/models", {"Authorization": f"Bearer {key}"}, None, timeout=20)
            names = [m["id"] for m in data["data"]]
        elif provider == "openai":
            data = _request("https://api.openai.com/v1/models", {"Authorization": f"Bearer {key}"}, None, timeout=20)
            names = [m["id"] for m in data["data"] if OPENAI_CHAT.match(m["id"])
                     and not any(word in m["id"] for word in OPENAI_SKIP)]
        elif provider == "anthropic":
            data = _request("https://api.anthropic.com/v1/models?limit=100",
                            {"x-api-key": key, "anthropic-version": "2023-06-01"}, None, timeout=20)
            names = [m["id"] for m in data["data"]]
        else:
            data = _request("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
                            {"x-goog-api-key": key}, None, timeout=20)
            names = [m["name"].removeprefix("models/") for m in data["models"]
                     if "generateContent" in (m.get("supportedGenerationMethods") or [])
                     and not any(word in m["name"] for word in ("embedding", "image", "tts", "aqa"))]
    except (KeyError, TypeError, AttributeError):
        raise ai.AIError("외부 AI의 모델 목록을 읽을 수 없습니다. 모델 이름을 직접 입력하세요.") from None
    pattern = COMPAT_MODEL if provider == "compat" else MODEL_NAME
    names = sorted({n for n in names if isinstance(n, str) and pattern.fullmatch(n)},
                   reverse=provider != "gemini")
    if not names:
        raise ai.AIError("쓸 수 있는 모델을 찾지 못했습니다. 모델 이름을 직접 입력하세요.")
    return names


def ask(db, config, question, *, provider=None, confirmed=False, memory="", more="", halt=None):
    """memory: 🧠 기억 글(0.6.161). 공개 자료 검사는 질문에만 하고, 검사가 끝난 뒤 질문 앞에 붙임.
    외부로 갈 때는 기억 글과 질문을 업무자료와 같은 규칙으로 가리고(privacy.protect) 답에서 되돌림 — 기억에는
    선생님이 직접 남긴 학생 이름·연락처가 있을 수 있는데 검사를 거치지 않기 때문(2026-12-14).
    more: 이어서 쓸 앞 답([이어서 쓰기]), halt: [그만] — ai.ask 와 같음."""
    question = validate_question(question)
    system = SYSTEM + chat_tone(question)   # 세특 부탁이면 관찰 말투도 (앞 대화는 question 에 붙어 옴)
    note = ("[기억 — 선생님이 전에 정하거나 알려 준 것. 질문과 관계있을 때만 쓰고, 서로 다르면 나중에 적은 것이 맞음]\n" + memory + "\n\n") if memory else ""
    provider = provider or config["ai_provider"]
    if provider not in PROVIDERS:
        raise ai.AIError("AI 사용 방식이 잘못되었습니다.")
    if provider == "browser":
        raise ai.AIError("브라우저 내장 AI는 앱의 'AI 질문' 화면에서만 사용할 수 있습니다. 텔레그램에서는 로컬 또는 외부 API를 선택하세요.")
    if provider == "local":
        # '로컬' 은 업무자료 AI 를 CLI 로 골랐어도 이 PC 의 LM Studio (예전엔 CLI 로 새어 나감, 0.6.44)
        # 이 PC 의 LM Studio 는 느릴 수 있어(모델 바꿔 끼우기·내장 그래픽) 자료 검색(assist)과 같이 5분까지 기다림
        return ai.ask(config["ai_base"], ai.local_model(config), note + question, timeout=LOCAL_TIMEOUT,
                      system=system, max_tokens=1200, db=db, more=more, halt=halt)
    if confirmed is not True and not config["ai_external_ok"]:
        raise ai.AIError("공개 자료·일반 질문이며 외부 전송과 비용 발생에 동의하는지 먼저 확인하세요. (처음 한 번만 동의하면 됩니다)")
    check_public(db, config, question)
    head = "질문:\n" if provider in CLI else ""
    safe, sofar, masker = privacy.protect_pair(note + head + question, more, config, db)
    applog.event("ai", "외부로 보냄", to=provider, hidden=masker.total() or None, guard=masker.guard, kind="일반 질문")
    if provider in CLI:
        text = cliai.ask(provider, config[f"ai_{provider}_model"], ai.with_more(safe, sofar), system, **({"halt": halt} if halt else {}))
        text = aicont.join(sofar, text)
    else:
        text = api_chat(config, provider, config[f"ai_{provider}_model"], system, safe, 1600, GENERAL_TIMEOUT, db=db, sofar=sofar, halt=halt)
    return masker.restore(text)


def compat_base(config):
    """0.6.50 OpenAI 호환 주소 (OpenRouter 등). https 만, 끝의 / 는 뺌."""
    base = (config["ai_compat_base"] or "").strip().rstrip("/")
    check_compat_base(base)
    return base


def check_compat_base(base):
    parts = urllib.parse.urlsplit(base)
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password or parts.query or parts.fragment:
        raise ai.AIError("OpenAI 호환 주소는 https:// 로 시작하는 주소만 됩니다 (예: https://openrouter.ai/api/v1).")


# 0.6.76 프롬프트 캐싱: 채팅의 고정 문맥(규칙·지금 화면·첨부 파일·공유 대화)과 매 턴 바뀌는 앞 대화·질문을 나눔
_DYNAMIC_MARKS = (   # 2026-12-08 질문마다 바뀌는 칸(기억·다른 메뉴 대화·파일 목록)도 뒤쪽으로 (sidechat.build_prompt 순서)
    "\n\n[기억 — ",
    "\n\n[다른 메뉴에서 나눈 대화 중",
    "\n\n[지금 화면·바로 앞 답에 있던 파일 목록",
    "\n\n[업무 폴더에서 찾은 관련 파일",
    "\n\n[받은 쪽지·공문에서 찾은 것",
    "\n\n[앱이 모은 마감·할 일",
    "\n\n[앞 대화 요약",
    "\n\n[앞 대화]\n",
    "\n\n질문: ",
    "\n[앞 대화]\n학생: ",   # 학생 AI(studentai.build_prompt): 평가·문제·해설까지가 앞부분, 학생이 쓴 글은 늘 뒤
    "\n[학생 질문]\n",
)
_CACHE_PREFIX_MIN = 400


def _split_cache_prefix(text):
    """고정 앞부분(400자 이상)과 바뀌는 뒷부분으로 나눔. 나눌 자리가 없으면 ('', text)."""
    cut = None
    for mark in _DYNAMIC_MARKS:
        idx = text.find(mark)
        if idx >= _CACHE_PREFIX_MIN and (cut is None or idx < cut):
            cut = idx
    if cut is None:
        return "", text
    return text[:cut], text[cut:].lstrip("\n")


def _cache_key(sys_text, prefix):
    """OpenAI prompt_cache_key: 원문 없이 해시 앞 16자만 (같은 작업·같은 문서끼리 같은 캐시로)."""
    h = hashlib.sha256((sys_text + "\x00" + prefix[:400]).encode("utf-8")).hexdigest()[:16]
    return f"td-{h}"


def _with_images(provider, text_parts, images):
    """0.6.120 스캔 PDF 쪽 그림을 함께 보낼 때 회사마다 다른 모양의 내용 칸."""
    import base64
    pics = [(ai.image_type(b), base64.b64encode(b).decode()) for b in images]
    if provider == "openai":
        return ([{"type": "input_text", "text": t} for t in text_parts]
                + [{"type": "input_image", "image_url": f"data:{m};base64,{d}"} for m, d in pics])
    if provider == "anthropic":
        return ([{"type": "image", "source": {"type": "base64", "media_type": m, "data": d}} for m, d in pics]
                + [{"type": "text", "text": t} for t in text_parts])
    if provider == "gemini":
        return [{"inline_data": {"mime_type": m, "data": d}} for m, d in pics] + [{"text": t} for t in text_parts]
    return ([{"type": "text", "text": t} for t in text_parts]
            + [{"type": "image_url", "image_url": {"url": f"data:{m};base64,{d}"}} for m, d in pics])


def _post_diag(provider, url, headers, payload, chain, timeout, plain=None):
    """캐시 진단 칸을 붙여 보냄. 서비스가 그 칸을 몰라 400 을 주면 한 번만 빼고 다시 보내고, 이번 실행 동안 끔.
    plain: 캐시 자리 표시(aicache.openai_marked)도 거절하면 대신 보낼 예전 모양."""
    extra = aicache.request_fields(provider, chain)
    options = "prompt_cache_options"
    if options in payload and options in extra:
        extra = {**extra, options: {**payload[options], **extra[options]}}
    tries = [({**payload, **extra}, "")] + ([(payload, provider)] if extra else []) + ([(plain, "openai_marks")] if plain else [])
    for i, (body, drop) in enumerate(tries):
        try:
            got = _request(url, headers, body, timeout=timeout)
        except APIError as e:
            if i + 1 == len(tries) or e.status != 400 or e.fatal:
                raise
            continue
        if drop:
            aicache.refuse(drop)
        return got


# 생각하는 정도(output_config.effort)를 아는 Claude 모델. 모르는 모델(Haiku 4.5·Sonnet 4.5 등)에 보내면 400.
# 생각도 답 길이 한도(max_tokens)에 들어가고 기본값이 모델마다 달라(높음·보통), 긴 답을 부탁할 때는 정해 보냄 (2026-12-24).
_EFFORT = re.compile(r"claude-(fable-|mythos-|(opus-(4-[5-9]|[5-9])|sonnet-(4-6|[5-9])|haiku-(5-[5-9]|[6-9]))(?!\d))")


def _effort(model, effort):
    return {"output_config": {"effort": effort}} if effort and _EFFORT.match(model) else {}


# 답 길이 한도. 생각한 글도 한도에 들어가(세 회사 문서 모두) 4,096 으로는 짧은 답도 끊겼음 (2026-12-28 학교 PC, claude-sonnet-5-5).
# 쓴 만큼만 돈이 드니 넉넉히 두되, 스트리밍을 켜는 기준(STREAM_FROM)은 넘지 않음. 옛 모델이 거절(400)하면 예전 값으로 한 번 더.
OUT_MIN = {"anthropic": 16000, "openai": 16000, "gemini": 16000, "compat": 8192}
OUT_OLD = {"anthropic": 4096, "openai": 4096, "gemini": 4096, "compat": 2048}
_SMALL = set()   # 큰 한도를 거절한 (연결, 모델) — 이번 실행 동안 기억


@aihealth.watched(1)
def api_chat(config, provider, model, system, prompt, max_tokens=1600, timeout=90, images=(), db=None, effort=None, sofar="", halt=None):
    """API 키로 외부 AI 에 묻고 글만 돌려줌. 일반 질문과 업무자료 AI(0.6.50, 가린 뒤)가 같이 씀.
    images: 0.6.120 함께 보낼 그림(JPEG·PNG 바이트) — 스캔 PDF 쪽 읽기.
    db: 캐시 적중 통계를 남길 곳 (설정 → AI 한 줄, aicache).
    effort: ai.ask 와 같음.
    답이 한도에서 끊기면 스스로 이어 받고(aicont.run), 그래도 못 마치면 끝에 docmeta.CUT_NOTE 를 붙임.
    sofar: 이어 갈 앞 답(있으면 앞 답까지 합쳐 돌려줌), halt: [그만]."""
    if provider not in EXTERNAL:
        raise ai.AIError("AI 사용 방식이 잘못되었습니다.")
    key = config[f"ai_{provider}_key"]
    if not key or not model:
        raise ai.AIError("설정 → AI 에서 해당 서비스의 API 키와 모델 이름을 저장하세요.")
    if not (COMPAT_MODEL if provider == "compat" else MODEL_NAME).fullmatch(model) or any(not 33 <= ord(c) <= 126 for c in key):
        raise ai.AIError("API 키 또는 모델 이름 형식이 잘못되었습니다. 설정 → AI 에서 다시 저장하세요.")
    asked = int(max_tokens or 0)

    def once(written, left):
        small = max(asked, OUT_OLD[provider])
        out = small if (provider, model) in _SMALL else max(asked, OUT_MIN[provider])
        send = lambda n: _chat_once(config, provider, key, model, system or "", prompt, n, left, images, db, effort, written)
        try:
            return send(out)
        except APIError as e:
            if out == small or e.status not in (400, 402, 422) or e.kind == "limit" or (e.fatal and provider != "compat"):
                raise
            got = send(small)
            _SMALL.add((provider, model))
            return got
    # 아주 긴 답을 부탁한 곳(수업 슬라이드)은 끊긴 것을 스스로 다루고 한 번이 몇 분이라 이어 받지 않음
    text, cut = aicont.run(once, timeout, 0 if asked > STREAM_FROM else aicont.ROUNDS, sofar, halt)
    return f"{text.strip()}\n\n{docmeta.CUT_NOTE}" if cut else text.strip()


def _chat_once(config, provider, key, model, sys_text, question, out_tokens, timeout, images, db, effort, sofar):
    """한 번 묻기 → (글, 한도에서 끊겼는지). sofar: 지금까지 쓴 답(있으면 그 뒤를 이어 쓰게 함).
    답 앞부분을 미리 채워 잇는 방법(prefill)은 요즘 Claude 가 받지 않아, 쓴 답 뒤에 '이어서 써라'를 한 번 더 말함."""
    prefix, tail = _split_cache_prefix(question)
    if images:
        prefix, tail = "", question   # 그림 질문은 짧아 캐시 나누기를 하지 않음
    chain = aicache.chain_key(provider, model, sys_text)
    messages = [{"role": "user", "content": _with_images(provider, [question], images) if images else question}]
    more = [{"role": "assistant", "content": sofar.rstrip()}, {"role": "user", "content": aicont.MORE}] if sofar.strip() else []
    if provider == "compat":
        data = _request(compat_base(config) + "/chat/completions", {"Authorization": f"Bearer {key}"},
                        {"model": model, "max_tokens": out_tokens, "stream": False,
                         "messages": ([{"role": "system", "content": sys_text}] if sys_text else []) + messages + more}, timeout=timeout)
    elif provider == "openai":
        payload = {"model": model, "instructions": sys_text, "input": messages + more if images or more else question,
                   "max_output_tokens": out_tokens, "store": False}
        if sys_text or prefix:
            payload["prompt_cache_key"] = _cache_key(sys_text, prefix)
        plain = None
        if aicache.openai_marks(model):
            plain = payload
            payload = {**{k: v for k, v in payload.items() if k not in ("instructions", "input", "prompt_cache_key")},
                       **aicache.openai_marked(sys_text, prefix, _with_images(provider, [tail], images), more)}
        data = _post_diag(provider, "https://api.openai.com/v1/responses", {"Authorization": f"Bearer {key}"},
                          payload, chain, timeout, plain)
    elif provider == "anthropic":
        # 0.6.76 Claude 프롬프트 캐싱: system 과 고정 문맥 블록에 ephemeral 캐시 지점 표시 (5분 자동 연장, 읽기 90% 할인)
        anth_messages = ([{"role": "user", "content": [
            {"type": "text", "text": prefix, "cache_control": {"type": "ephemeral"}},
            {"type": "text", "text": tail},
        ]}] if prefix else messages)
        payload = {"model": model, "messages": anth_messages + more, "max_tokens": out_tokens, **_effort(model, effort)}
        if out_tokens > STREAM_FROM:
            payload["stream"] = True
        if sys_text:
            payload["system"] = [{"type": "text", "text": sys_text, "cache_control": {"type": "ephemeral"}}]
        # 2026-12-08 캐시 진단: diagnostics.previous_message_id 로 앞 요청과 견줌 (콘솔 '캐시 진단' 칸에도 쌓임)
        data = _post_diag(provider, "https://api.anthropic.com/v1/messages",
                          {"x-api-key": key, "anthropic-version": "2023-06-01"}, payload, chain, timeout)
    else:
        user_parts = ([{"text": prefix}, {"text": tail}] if prefix else
                      _with_images(provider, [question], images) if images else [{"text": question}])
        data = _request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                        {"x-goog-api-key": key},
                        {"systemInstruction": {"parts": [{"text": sys_text}]},
                         "contents": [{"role": "user", "parts": user_parts}]
                         + [{"role": "user" if m["role"] == "user" else "model", "parts": [{"text": m["content"]}]} for m in more],
                         "generationConfig": {"maxOutputTokens": out_tokens}}, timeout=timeout)
    aicache.record(provider, model, chain, sys_text, prefix, data, db, **({} if provider == "compat" else {"cached": bool(sys_text or prefix)}))
    reason, truncated = "", False
    try:
        if provider == "compat":
            choice = data["choices"][0]
            truncated = choice.get("finish_reason") == "length"
            reason = "length" if truncated else ""
            text = choice["message"]["content"]
            parts = [re.sub(r"(?is)<think>.*?(</think>|$)", "", text)] if isinstance(text, str) else []
        elif provider == "openai":
            if data.get("status") != "completed":
                inc = data.get("incomplete_details")
                reason = (inc.get("reason") if isinstance(inc, dict) else "") or str(data.get("status") or "")
                truncated = reason == "max_output_tokens"
                if not truncated:
                    raise ValueError
            parts = [part["text"] for output in data["output"] if output.get("type") == "message"
                     for part in output["content"] if part.get("type") == "output_text"]
        elif provider == "anthropic":
            sr = str(data.get("stop_reason") or "")
            if sr not in ("end_turn", "stop_sequence"):
                reason, truncated = sr, sr == "max_tokens"
                if not truncated:
                    raise ValueError
            parts = [part["text"] for part in data["content"] if part.get("type") == "text"]
        else:
            cand = data["candidates"][0]
            fr = str(cand.get("finishReason") or "")
            if fr != "STOP":
                reason, truncated = fr, fr == "MAX_TOKENS"
                if not truncated:
                    raise ValueError
            parts = [part["text"] for part in (cand.get("content") or {}).get("parts") or []
                     if "text" in part and not part.get("thought")]
        if not all(isinstance(part, str) for part in parts):
            raise ValueError
        text = "\n".join(parts)
        if truncated and not text.strip():
            raise ai.AIError(f"AI 가 생각하는 데 답 길이를 다 써서 글을 쓰지 못했습니다 (사유: {reason}). 나눠서 부탁하거나 설정 → AI 에서 다른 모델을 골라 주세요.", kind="cut")
        if not text.strip():
            if more:   # 끊긴 줄 알았는데 다 쓴 답이었음
                return "", False
            raise ValueError
    except (KeyError, IndexError, TypeError, AttributeError, ValueError):
        tail_msg = f" (사유: {reason})" if reason else ""
        raise ai.AIError(f"외부 AI가 완성된 글 답변을 반환하지 않았습니다{tail_msg}. 안전 차단·출력 한도·모델 설정을 확인하세요.") from None
    if truncated:   # 다음에 까닭을 바로 알 수 있게 토큰 수만 남김 (글은 안 남김)
        applog.event("ai", "답 끊김", to=provider, model=model, limit=out_tokens, chars=len(text), more=bool(more) or None)
    return text, truncated


def anthropic_search(config, model, words, news=False):
    """웹 검색 도구만 켠 Claude API 한 번(desk/websearch.py). 받은 답을 통째로 돌려줌: 부르는 쪽이 결과 칸의 주소만 꺼냄."""
    key = config["ai_anthropic_key"]
    if not key or not MODEL_NAME.fullmatch(model or "") or not _key_ok(key):
        raise ai.AIError("설정 → AI 에서 Claude 의 API 키와 모델 이름을 저장하세요.")
    for narrow in (False, True):
        try:
            data = _request("https://api.anthropic.com/v1/messages", {"x-api-key": key, "anthropic-version": "2023-06-01"},
                            {"model": model, "max_tokens": 8000, **_effort(model, "low"), "messages": [{"role": "user", "content": websearch.lines(words)}],
                             "tools": [websearch.tool(news, narrow)]}, timeout=120, limit=MAX_STREAM)   # 결과마다 암호문이 딸려 와 큼
        except APIError as e:
            if e.status != 400 or e.kind != "other" or news or narrow:   # 사용 한도도 400 으로 옴
                raise
            continue   # 좁힌 곳 가운데 받아 주지 않는 곳이 생김 → 가장 확실한 곳만으로 한 번 더
        if not websearch.from_api(data) and (code := websearch.error_code(data)):
            raise ai.AIError(f"Claude 가 웹을 찾지 못했습니다 (사유: {code[:40]}). 잠시 뒤 다시 해 주세요.")
        return data
