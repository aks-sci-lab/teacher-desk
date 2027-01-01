"""수행평가 채점 앱(EvalAI) 의 AI 요청을 데스크 설정의 AI 로 보내기 (0.6.121 다음 단계, 부록 H EX3).

채점 앱은 원래 'CLI 중계'(EvalAI.exe 의 OpenAI 모양 주소)로 AI 에 묻습니다. 데스크 안에서는 두 번째 문(examgate)이
같은 모양의 주소를 열고, 여기서 데스크 ⚙ 설정 → AI 에 등록한 연결(CLI·API 키)로 보냅니다.
- API 키는 데스크 config.json 한 곳에만. 채점 앱(브라우저)에는 키가 없습니다.
- 학생 이름·답안 그림은 가리지 않고 보냅니다(선생님 결정 2026-12-04: 팀 플랜·유료 API 만 쓰므로 채점은 그대로 보내도 됨).
  다른 선생님 PC(새 설치)는 처음 한 번 동의해야 보냄(exam_ai_ok, 공유 준비 ③ 2026-12-07).
  채점 앱 자체의 가림 칸(답안지 이름·학번 칸 흰색)은 그대로 적용됩니다.
- Claude Code 는 도구 없이(--tools ""), 기록을 남기지 않고(--no-session-persistence), 빈 임시 폴더에서 실행합니다.
- 사용 기록에는 연결·모델·글자 수·그림 수·걸린 시간만 남깁니다(내용은 남기지 않음).
"""

import base64
import json
import re
import tempfile
import threading
from pathlib import Path

from . import ai, aicache, aihealth, applog, cliai, providers

PREFIX = "desk-cli/"   # 채점 앱은 '-cli/' 가 든 모델을 데스크톱 연결로 알아보고 저절로 고름
TIMEOUT = 600          # 채점 앱은 한 요청을 10분까지 기다림
MAX_IMAGES = 40
MAX_IMAGE_BYTES = 20 * 1024 * 1024
OUT_TOKENS = 16000
_SLOTS = threading.BoundedSemaphore(2)   # 채점 앱은 동시에 2개까지 보냄 (데스크 다른 AI 와는 따로)
DATA_URL = re.compile(r"^data:(image/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$")
SYS = "학교 평가 도우미 앱의 AI입니다. 요청한 형식의 답만 출력하세요."
CONSENT_MSG = ("평가 AI 를 쓰려면 먼저 동의가 필요합니다. 업무 데스크 [평가] 화면을 다시 열어 '학생 답안을 외부 AI 로 보내기'에 "
               "동의하거나 ⚙ 설정 → 밖으로 보내는 자료에서 켜세요.")


class ExamAIError(ai.AIError):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def _configured(config):
    """(provider, 모델 목록) — 데스크 설정에 등록된 연결만. 업무자료 AI 로 고른 것이 맨 앞."""
    out = []
    for p in cliai.TOOLS:
        if cliai.find(p):
            chosen = config[f"ai_{p}_model"]
            names = ([chosen] if chosen else []) + [m for m in cliai.PRESETS[p] if m != chosen]
            out.append((p, names))
    for p in ("anthropic", "openai", "gemini", "compat"):
        if config[f"ai_{p}_key"] and config[f"ai_{p}_model"]:
            out.append((p, [config[f"ai_{p}_model"]]))
    work = ai.work_provider(config)
    out.sort(key=lambda x: x[0] != work)
    return out


def models(config):
    work = ai.work_provider(config)   # 데스크가 고른 AI 의 키·모델이 비었으면 말없이 다른 AI 로 채점하지 않음(점검 115)
    if work in ai.WORK_API and not (config[f"ai_{work}_key"] and config[f"ai_{work}_model"]):
        raise ExamAIError("업무 데스크에서 고른 AI 의 키나 모델이 비어 있어요. ⚙ 설정 → AI 에서 모델을 골라 주세요.", 400)
    return [f"{PREFIX}{p}.{m}" for p, names in _configured(config) for m in names]


def parse_model(config, model_id):
    model_id = str(model_id or "")
    if not model_id.startswith(PREFIX) or "." not in model_id:
        raise ExamAIError("모델 이름이 맞지 않습니다. 채점 앱 ⚙ 설정 → AI 연결에서 모델을 다시 고르세요.", 400)
    provider, name = model_id[len(PREFIX):].split(".", 1)
    allowed = dict(_configured(config))
    if provider not in allowed:
        raise ExamAIError("이 연결은 업무 데스크 ⚙ 설정 → AI 에 등록되어 있지 않습니다.", 400)
    pattern = providers.COMPAT_MODEL if provider == "compat" else cliai.MODEL_NAME
    if not pattern.fullmatch(name):
        raise ExamAIError("모델 이름 형식이 잘못되었습니다.", 400)
    return provider, name


def split_messages(messages):
    """OpenAI 모양 messages → (system 글, user 글, [(mime, bytes)])."""
    if not isinstance(messages, list) or not messages:
        raise ExamAIError("messages 가 비었습니다.", 400)
    system, texts, images = [], [], []
    for m in messages:
        if not isinstance(m, dict):
            continue
        content = m.get("content")
        parts = content if isinstance(content, list) else [{"type": "text", "text": content}]
        for part in parts:
            if not isinstance(part, dict):
                continue
            if part.get("type") == "text" and isinstance(part.get("text"), str):
                (system if m.get("role") == "system" else texts).append(part["text"])
            elif part.get("type") == "image_url":
                url = (part.get("image_url") or {}).get("url") if isinstance(part.get("image_url"), dict) else None
                hit = DATA_URL.match(url or "")
                if not hit:
                    raise ExamAIError("그림은 data: 주소(png·jpeg·webp)만 받습니다.", 400)
                raw = base64.b64decode(re.sub(r"\s", "", hit.group(2)))
                if len(raw) > MAX_IMAGE_BYTES:
                    raise ExamAIError("그림 한 장이 너무 큽니다(20MB 넘음).", 413)
                images.append((hit.group(1).replace("jpg", "jpeg"), raw))
    if len(images) > MAX_IMAGES:
        raise ExamAIError(f"한 번에 그림을 {MAX_IMAGES}장까지 보낼 수 있습니다.", 413)
    text = "\n\n".join(t for t in texts if t)
    if not text.strip() and not images:
        raise ExamAIError("보낼 글이 없습니다.", 400)
    return "\n\n".join(system) or SYS, text, images


def chat(config, body, info=None):
    """채점 앱의 /v1/chat/completions 요청 하나 → 답 글. info(dict)를 주면 AI 가 알려 준 멈춘 까닭(finish)과
    쓴 토큰(usage)을 채워 줌 — 문(examgate)이 채점 앱에 그대로 전함 (CLI 는 알려 주지 않아 비어 있음)."""
    info = {} if info is None else info
    if not config["ai_enabled"]:
        raise ExamAIError(ai.OFF_MSG, 403)
    if not config["exam_ai_ok"]:   # 공유 준비 ③: 학생 답안이 외부로 가므로 처음 한 번 동의(업무 데스크 [평가]를 열면 묻는 창)
        raise ExamAIError(CONSENT_MSG, 403)
    provider, name = parse_model(config, body.get("model"))
    system, text, images = split_messages(body.get("messages"))
    if not _SLOTS.acquire(timeout=TIMEOUT):
        raise ExamAIError("앞 채점 요청이 오래 걸려 이 요청은 멈췄습니다. 잠시 뒤 다시 해 보세요.", 503)
    try:
        with applog.timed("ai", "채점 앱 → 외부로 보냄", to=provider, model=name, chars_in=len(text),
                          images=len(images) or None) as extra:
            out = _send(provider, config, name, system, text, images, info)
            extra["chars_out"] = len(out)
            if info.get("finish", "stop") != "stop":
                extra["finish"] = info["finish"]
            return out
    except ai.AIError as e:
        if isinstance(e, ExamAIError):
            raise
        raise ExamAIError(str(e), 400 if getattr(e, "fatal", False) else 502) from None
    finally:
        _SLOTS.release()


@aihealth.watched(0)
def _send(provider, config, name, system, text, images, info):
    if provider in cliai.TOOLS:
        return _cli(provider, name, system, text, images)
    return _api(config, provider, name, system, text, images, info)


# ---------------- CLI (이 PC 에 로그인한 Claude Code·Codex·Gemini CLI) ----------------
def _cli(provider, model, system, text, images):
    path = cliai.need(provider)
    from . import cliconnect
    env = {**cliconnect.env(), "NO_COLOR": "1"}
    label = cliai.TOOLS[provider][1]
    with tempfile.TemporaryDirectory(prefix="desk-exam-") as cwd:
        if provider == "claude_cli":
            # 채점 기준은 학생마다 같으니 안내문 자리로 옮김: Claude Code 가 안내문 끝에 스스로 캐시 지점을 둠 (글의 차례는 그대로)
            prefix, text = _split_grading(text) if not images else ("", text)
            cmd = [path, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
                   "--max-turns", "1", "--setting-sources=", *cliai.claude_quiet(cwd), "--tools", "",
                   "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--system-prompt", system, "--model", model]
            content = [{"type": "text", "text": text + "\n\n(다른 설명 없이 요청한 형식의 답만 출력하세요.)"}]
            content += [{"type": "image", "source": {"type": "base64", "media_type": mime,
                                                      "data": base64.b64encode(raw).decode("ascii")}}
                        for mime, raw in images]
            stdin = json.dumps({"type": "user", "message": {"role": "user", "content": content}}, ensure_ascii=False) + "\n"
            if prefix:
                cmd = cliai.system_file(cmd, cwd, f"{system}\n\n{prefix}")
        elif provider == "codex_cli":
            files = []
            for k, (mime, raw) in enumerate(images):
                f = Path(cwd) / f"img{k + 1}.{mime.split('/')[1]}"
                f.write_bytes(raw)
                files += ["-i", str(f)]
            cmd = cliai.command(provider, path, model, cwd)   # 읽기 전용 + 명령 실행·웹 검색 도구 끔 (2026-12-10)
            cmd = cmd[:2] + files + cmd[2:]
            stdin = f"{system}\n\n{text}\n\n(파일을 읽거나 명령을 실행하지 말고, 요청한 형식의 답만 출력하세요.)\n"
        elif provider == "agy_cli":   # 2026-12-11 Antigravity: 도구 세 겹으로 막고 질문은 stream-json 한 줄
            if images:
                raise ExamAIError("Antigravity CLI 로는 답안 그림을 보낼 수 없습니다. 글자 읽기(📝)는 Claude Code·Codex 나 API 키 연결을 고르세요.", 400)
            cmd = cliai.command(provider, path, model, cwd)
            stdin = cliai.agy_input(f"{system}\n\n{text}\n\n(다른 설명 없이 요청한 형식의 답만 출력하세요.)\n")
        else:
            if images:
                raise ExamAIError("Gemini CLI 로는 답안 그림을 보낼 수 없습니다. 글자 읽기(📝)는 Claude Code·Codex 나 API 키 연결을 고르세요.", 400)
            cmd = cliai.command(provider, path, model, cwd)   # 모든 도구를 막는 규칙 파일과 함께
            stdin = f"{system}\n\n{text}\n"
        try:
            r = cliai._run(cmd, input=stdin, timeout=TIMEOUT, cwd=cwd, env=env)
        except Exception as e:   # noqa: BLE001 — 시간 넘김·실행 실패
            raise ExamAIError(f"{label} 가 답하지 못했습니다({type(e).__name__}). 로그인·설치를 확인하세요.", 502) from None
    if r.returncode != 0 and cliai.old_cli(r.stderr or "", r.stdout or ""):
        raise ExamAIError(f"{label} 가 오래된 판이라 도구를 끄는 옵션을 모릅니다. {cliai.UPDATE_HINT[provider]}", 502)
    out = cliai.ANSI.sub("", (r.stdout or "")[:cliai.MAX_OUTPUT * 50])
    if provider == "claude_cli":
        result = None
        for line in out.splitlines():
            try:
                o = json.loads(line)
            except ValueError:
                continue
            if isinstance(o, dict) and o.get("type") == "result":
                result = o
        if prefix and result is not None:
            aicache.record(provider, model or "기본", aicache.chain_key(provider, model, system), system, prefix, result)
        if result is None or result.get("is_error"):
            why = str((result or {}).get("result") or cliai._error_summary((r.stderr or "") + "\n" + out))[:300]
            raise ExamAIError(f"{label}: {why or '답을 읽지 못했습니다'}", 502)
        return str(result.get("result") or "")
    if provider == "agy_cli":
        answer, why = cliai.agy_result(r.stdout or "")
        if not answer.strip():
            raise ExamAIError(f"{label}: {why or cliai._error_summary(r.stderr or '') or '답을 읽지 못했습니다'}", 502)
        return answer.strip()
    text_out = out.strip()
    if r.returncode != 0 or not text_out:
        err = cliai.ANSI.sub("", (r.stderr or "") + "\n" + out)
        if provider == "gemini_cli" and cliai.gemini_cut(err):
            raise ExamAIError(f"{label}: {cliai.GEMINI_CUT_HINT}", 502)
        raise ExamAIError(f"{label}: {cliai._error_summary(err) or '빈 답'}", 502)
    return text_out


# ---------------- API 키 (Claude·OpenAI·Gemini·OpenAI 호환) ----------------
# 프롬프트 캐시(선생님 2026-12-08 "api 사용할 때 캐싱 하도록 설정 되어있어?"): 채점 앱은 system 이 짧고
# 채점 기준(문항·기준표·규칙)이 user 글 앞부분에 오며 학생 답안은 맨 뒤에 붙음(web/exam/index.html 의 채점 글).
# 그 경계에서 앞부분을 캐시 지점으로 둠 → 같은 문항을 학생 수만큼 되풀이할 때 기준을 다시 읽는 값이 싸짐.
_GRADE_MARKS = ("\n학생 답안 전사:\n", "\n학생 답안 ", "\n교사 판정(")   # 한 명 채점 · 묶음 채점('학생 답안 8건:') · 그 학생에게만 붙는 교사 판정
_GRADE_PREFIX_MIN = 400


def _split_grading(text):
    """(채점 기준 앞부분, 학생 답안 뒷부분). 경계가 없거나 앞부분이 짧으면 ('', text)."""
    cuts = [i for i in (text.find(m) for m in _GRADE_MARKS) if i >= _GRADE_PREFIX_MIN]
    if not cuts:
        return "", text
    return text[:min(cuts)], text[min(cuts):]


CUT = ("max_tokens", "max_output_tokens", "length", "model_context_window_exceeded")   # 출력 한도에 걸려 답이 잘림
BLOCKED = re.compile(r"refus|filter|safety|block|recitation|prohibited|spii")            # 안전 차단


def why_stopped(provider, data):
    """AI 가 답을 멈춘 까닭을 채점 앱이 아는 낱말로: 'length'(잘림)·'content_filter'(안전 차단)·'stop'(다 씀).
    전에는 문이 늘 'stop' 이라고 전해, 채점 앱이 잘린 답을 다 쓴 답으로 알았음 (코드 분석 리포트 '그다음으로 볼 것')."""
    if provider == "anthropic":
        raw = data.get("stop_reason")
    elif provider == "openai":
        raw = (data.get("incomplete_details") or {}).get("reason") if data.get("status") == "incomplete" else ""
    elif provider == "gemini":
        cand = (data.get("candidates") or [{}])[0]
        raw = (cand.get("finishReason") if isinstance(cand, dict) else "") or (data.get("promptFeedback") or {}).get("blockReason")
    else:
        choice = (data.get("choices") or [{}])[0]
        raw = choice.get("finish_reason") if isinstance(choice, dict) else ""
    raw = str(raw or "").lower()
    return "length" if raw in CUT else "content_filter" if BLOCKED.search(raw) else "stop"


def tokens_used(provider, data):
    """쓴 토큰을 채점 앱이 읽는 모양(OpenAI 식 usage)으로 — 비용 상한이 어림값 대신 실제 값으로 셈. 모르면 None."""
    n = aicache._int
    total, read, _ = aicache.usage(provider, data)
    u = data.get("usageMetadata" if provider == "gemini" else "usage") or {}
    if provider == "gemini":
        think = n(u.get("thoughtsTokenCount"))
        out = n(u.get("candidatesTokenCount")) + think   # 생각 토큰도 출력 요금
    elif provider == "anthropic":
        out, think = n(u.get("output_tokens")), 0
    elif provider == "openai":
        out, think = n(u.get("output_tokens")), n((u.get("output_tokens_details") or {}).get("reasoning_tokens"))
    else:
        out, think = n(u.get("completion_tokens")), n((u.get("completion_tokens_details") or {}).get("reasoning_tokens"))
    if not total:
        return None
    return {"prompt_tokens": total, "completion_tokens": out, "total_tokens": total + out,
            "prompt_tokens_details": {"cached_tokens": read}, "completion_tokens_details": {"reasoning_tokens": think}}


def _api(config, provider, model, system, text, images, info):
    key = config[f"ai_{provider}_key"]
    b64 = [(mime, base64.b64encode(raw).decode("ascii")) for mime, raw in images]
    prefix, tail = _split_grading(text) if not b64 else ("", text)   # 그림 채점은 그림이 앞이라 나누지 않음
    chain = aicache.chain_key(provider, model, system)
    if provider == "anthropic":
        content = [{"type": "image", "source": {"type": "base64", "media_type": m, "data": d}} for m, d in b64]
        if prefix:
            content += [{"type": "text", "text": prefix, "cache_control": {"type": "ephemeral"}}, {"type": "text", "text": tail}]
        else:
            content.append({"type": "text", "text": text})
        data = providers._post_diag(provider, "https://api.anthropic.com/v1/messages",
                                  {"x-api-key": key, "anthropic-version": "2023-06-01"},
                                  {"model": model, "max_tokens": OUT_TOKENS,
                                   # system 과 채점 기준 앞부분에 캐시 지점(5분, 다시 읽기 90% 할인). providers.ask 와 같은 방식
                                   **({"system": [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}]}
                                      if system else {}),
                                   "messages": [{"role": "user", "content": content}]}, chain, TIMEOUT)
        parts = [p.get("text") for p in data.get("content") or [] if isinstance(p, dict) and p.get("type") == "text"]
    elif provider == "openai":
        content = [{"type": "input_text", "text": text}] + [
            {"type": "input_image", "image_url": f"data:{m};base64,{d}"} for m, d in b64]
        base = {"model": model, "store": False, "max_output_tokens": OUT_TOKENS}
        # 같은 채점 기준끼리 같은 캐시로(원문 없이 해시만). GPT-5.6 부터는 앞부분 끝에 캐시 자리를 직접 표시(aicache)
        plain = {**base, "instructions": system, "input": [{"role": "user", "content": content}],
                 **({"prompt_cache_key": providers._cache_key(system, prefix)} if system or prefix else {})}
        marks = aicache.openai_marks(model)
        data = providers._post_diag(provider, "https://api.openai.com/v1/responses", {"Authorization": f"Bearer {key}"},
                                  {**base, **aicache.openai_marked(system, prefix, [{"type": "input_text", "text": tail}, *content[1:]])}
                                  if marks else plain, chain, TIMEOUT, plain if marks else None)
        parts = [c.get("text") for o in data.get("output") or [] if isinstance(o, dict) and o.get("type") == "message"
                 for c in o.get("content") or [] if isinstance(c, dict) and c.get("type") == "output_text"]
    elif provider == "gemini":
        user = [{"text": text}] + [{"inline_data": {"mime_type": m, "data": d}} for m, d in b64]
        data = providers._request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                                  {"x-goog-api-key": key},
                                  {"systemInstruction": {"parts": [{"text": system}]},
                                   "contents": [{"role": "user", "parts": user}],
                                   "generationConfig": {"maxOutputTokens": OUT_TOKENS}}, timeout=TIMEOUT)
        cand = (data.get("candidates") or [{}])[0]
        parts = [p.get("text") for p in (cand.get("content") or {}).get("parts") or []
                 if isinstance(p, dict) and "text" in p and not p.get("thought")]
    else:   # compat: OpenAI 호환 chat/completions
        content = [{"type": "text", "text": text}] + [
            {"type": "image_url", "image_url": {"url": f"data:{m};base64,{d}"}} for m, d in b64]
        data = providers._request(providers.compat_base(config) + "/chat/completions", {"Authorization": f"Bearer {key}"},
                                  {"model": model, "max_tokens": OUT_TOKENS, "stream": False,
                                   "messages": [{"role": "system", "content": system},
                                                {"role": "user", "content": content}]}, timeout=TIMEOUT)
        try:
            parts = [data["choices"][0]["message"]["content"]]
        except (KeyError, IndexError, TypeError):
            parts = []
    # 캐시 적중·어긋난 까닭을 데스크 AI 와 같은 곳에 (설정 → AI 한 줄·desk.log, 글은 안 남김)
    aicache.record(provider, model, chain, system, prefix, data, cached=bool(system or prefix))
    parts = [p for p in parts if isinstance(p, str)]
    info["finish"], info["usage"] = why_stopped(provider, data), tokens_used(provider, data)
    # 빈 답도 오류(502)로 바꾸지 않고 멈춘 까닭과 함께 그대로 — 채점 앱이 까닭을 보고 한 번만 다시 묻거나 멈춤
    # (전에는 502 라 화면이 '서버 오류'로 알고 같은 요청을 5번 더 보냈음)
    return "\n".join(parts).strip()
