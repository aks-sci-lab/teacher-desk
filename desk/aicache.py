"""외부 AI API 프롬프트 캐시 진단 (선생님 2026-12-08 "캐시 진단기능이 있는거 같은데 반영해봐").

- Claude: 요청에 `diagnostics: {previous_message_id}` 를 붙이면 앞 요청과 견줘 캐시가 어긋난 까닭
  (model_changed·system_changed·messages_changed 등)을 답의 `diagnostics.cache_miss_reason` 으로 알려 줌.
  2026-09-23 정식 기능, 베타 머리글 필요 없음 (platform.claude.com/docs/en/build-with-claude/cache-diagnostics).
  이 객체를 붙여야 Claude 콘솔의 '캐시 진단' 칸에도 자료가 쌓임.
- OpenAI: `prompt_cache_options.comparison_response_id` → 답의 `prompt_cache_diagnostics` (GPT-5.6 이상, 나머지는 unavailable).
- Gemini·OpenAI 호환: 진단 기능이 없어 쓴 캐시 토큰 수만 읽음.
- 모든 서비스 공통으로, 고정 앞부분을 칸('[지금 화면…]' 같은 머리말)마다 해시로 견줘 처음 바뀐 칸 이름을 기록.

기록(data/logs/desk.log)과 설정 → AI 의 한 줄에는 토큰 수·까닭·칸 이름만 남기고 질문·답 글은 남기지 않음.
"""

import hashlib
import re
import threading
import time
from datetime import datetime, timedelta

from . import applog

STATS_META = "ai_cache_stats"
KEEP = 80                # 설정에 보일 '최근' 요청 수
CHAIN_TTL = 15 * 60      # 앞 요청 id 를 이만큼만 기억 (진단 지문·캐시 모두 잠깐만 남음)
STATS_DAYS = 7

REASONS = {   # 서비스가 준 까닭 → 쉬운 말 (없는 것은 영어 그대로)
    "model_changed": "모델이 바뀜",
    "system_changed": "기본 안내문이 바뀜",
    "tools_changed": "도구 목록이 바뀜",
    "messages_changed": "앞부분 자료가 바뀜",
    "input_changed": "앞부분 자료가 바뀜",
    "prompt_cache_key_changed": "캐시 묶음이 바뀜",
    "service_tier_changed": "서비스 등급이 바뀜",
    "text_format_changed": "답 형식이 바뀜",
    "reasoning_effort_changed": "생각 수준이 바뀜",
    "verbosity_changed": "답 길이 설정이 바뀜",
    "context_compacted": "대화가 줄여짐",
    "too_short": "앞부분이 짧아 캐시 대상 아님",
}
NO_COMPARISON = {"previous_message_not_found", "comparison_response_not_found", "unavailable", "cache_hit"}

# OpenAI 는 GPT-5.6 부터 '글 전체가 같을 때만' 저절로 캐시되고 새로 쓰는 값이 1.25배 (developers.openai.com/api/docs/guides/prompt-caching)
# → 학생마다 뒤가 다른 글은 늘 어긋나고 값만 더 듦. 같은 앞부분 끝에 표시를 두고(explicit) 표시한 데까지만 캐시함.
_OPENAI_MARKS = re.compile(r"gpt-(?:5\.(?:[6-9]|\d\d)|[6-9]|\d\d)(?![\d])")

_lock = threading.Lock()
_chains = {}      # 묶음 키 → {"id", "at", "secs"}
_off = set()      # 진단 칸을 거부한 서비스 (이번 실행 동안 안 보냄)
_memory = []      # db 가 없을 때의 최근 기록


def chain_key(provider, model, system):
    """같은 서비스·모델·기본 안내문 = 같은 기능의 잇단 요청 (채팅·요약 묶음 등)."""
    return hashlib.sha256(f"{provider}\x00{model}\x00{system or ''}".encode("utf-8")).hexdigest()[:16]


def sections(prefix):
    """고정 앞부분을 '\\n\\n[' 머리말마다 나눠 (칸 이름, 해시) 목록. 칸 이름은 머리말의 앞 낱말만."""
    out = []
    for i, part in enumerate((prefix or "").split("\n\n[")):
        if i == 0:
            label = "규칙"
        else:
            head = part.split("\n", 1)[0].split("]", 1)[0]
            label = head.split(":", 1)[0].split(" — ", 1)[0].strip()[:24] or "칸"
        out.append((label, hashlib.sha256(part.encode("utf-8")).hexdigest()[:12]))
    return out


def first_change(old, new):
    """앞 요청과 견줘 처음 달라진 칸 이름 (같으면 '')."""
    if not old:
        return ""
    for i, sec in enumerate(new):
        if i >= len(old) or old[i] != sec:
            return sec[0]
    return "" if len(old) == len(new) else "칸 수"


def _prev(key):
    with _lock:
        c = _chains.get(key)
    if c and time.monotonic() - c["at"] < CHAIN_TTL:
        return c
    return None


def openai_marks(model):
    """캐시 자리를 직접 표시할 수 있는(그리고 표시해야 하는) OpenAI 모델인지."""
    return "openai_marks" not in _off and bool(_OPENAI_MARKS.match(model or ""))


def openai_marked(system, prefix, content, more=()):
    """GPT-5.6 이상: 안내문과 고정 앞부분 끝에 캐시 자리를 표시한 요청 칸. content 는 뒤에 올 내용 칸 목록.
    instructions 칸에는 표시를 둘 수 없어 안내문을 developer 글로 보냄. 표시가 하나도 없으면 캐시에 쓰지 않아 값이 더 들지 않음."""
    mark = lambda t: {"type": "input_text", "text": t, "prompt_cache_breakpoint": {"mode": "explicit"}}
    head = [{"role": "developer", "content": [mark(system)]}] if system else []
    user = ([mark(prefix)] if prefix else []) + list(content)
    return {"input": head + [{"role": "user", "content": user}] + list(more), "prompt_cache_options": {"mode": "explicit"}}


def request_fields(provider, key):
    """요청 본문에 더할 진단 칸. 거부된 적 있으면 빈 dict."""
    if provider in _off:
        return {}
    prev = _prev(key)
    prev_id = prev["id"] if prev else None
    if provider == "anthropic":
        return {"diagnostics": {"previous_message_id": prev_id}}   # 첫 요청도 null 로 붙여야 다음과 견줄 지문이 남음
    if provider == "openai" and prev_id:
        return {"prompt_cache_options": {"comparison_response_id": prev_id}}
    return {}


def refuse(provider):
    """서비스가 진단 칸(openai_marks 는 캐시 자리 표시)을 받지 않으면(400) 이번 실행 동안 빼고 보냄."""
    _off.add(provider)
    applog.event("ai", "캐시 진단 끔", "warn", to=provider)


def _int(v):
    try:
        return max(0, int(v or 0))
    except (TypeError, ValueError):
        return 0


def usage(provider, data):
    """(보낸 입력 토큰 전체, 캐시에서 읽은 것, 캐시에 새로 쓴 것)."""
    if not isinstance(data, dict):
        return 0, 0, 0
    if provider in ("anthropic", "claude_cli"):
        u = data.get("usage") or {}
        read, write = _int(u.get("cache_read_input_tokens")), _int(u.get("cache_creation_input_tokens"))
        return _int(u.get("input_tokens")) + read + write, read, write
    if provider == "openai":
        u = data.get("usage") or {}
        d = u.get("input_tokens_details") or {}
        return _int(u.get("input_tokens")), _int(d.get("cached_tokens")), _int(d.get("cache_write_tokens"))
    if provider == "gemini":
        u = data.get("usageMetadata") or {}
        return _int(u.get("promptTokenCount")), _int(u.get("cachedContentTokenCount")), 0
    u = data.get("usage") or {}   # OpenAI 호환 (chat/completions)
    return _int(u.get("prompt_tokens")), _int((u.get("prompt_tokens_details") or {}).get("cached_tokens")), 0


def diagnosis(provider, data):
    """서비스가 알려 준 캐시 어긋남 까닭 (영어 type/reason, 없으면 '')."""
    if not isinstance(data, dict):
        return ""
    if provider == "anthropic":
        d = data.get("diagnostics")
        r = d.get("cache_miss_reason") if isinstance(d, dict) else None
        return str(r.get("type") or "") if isinstance(r, dict) else ""
    if provider == "openai":
        d = data.get("prompt_cache_diagnostics")
        if isinstance(d, dict):
            return str(d.get("reason") or d.get("type") or "")
    return ""


def record(provider, model, key, system, prefix, data, db=None, cached=True):
    """답을 받은 뒤: 진단·토큰 수를 기록하고 다음 요청이 견줄 id 를 기억. cached: 캐시 지점을 둔 요청인지."""
    total, read, write = usage(provider, data)
    reason = diagnosis(provider, data)
    secs = sections(prefix)
    prev = _prev(key)
    changed = first_change(prev["secs"], secs) if prev else ""
    if (provider == "anthropic" and cached and not read and not write and total
            and (not reason or reason in NO_COMPARISON)):
        reason = reason or "too_short"   # 캐시 지점을 뒀는데 읽기·쓰기 둘 다 0 = 최소 길이(512~4096 토큰) 미만
    rid = data.get("id") if isinstance(data, dict) else None
    with _lock:
        if isinstance(rid, str) and rid:
            _chains[key] = {"id": rid, "at": time.monotonic(), "secs": secs}
        if len(_chains) > 200:
            for k in sorted(_chains, key=lambda k: _chains[k]["at"])[:100]:
                _chains.pop(k, None)
    applog.event("ai", "프롬프트 캐시", to=provider, model=model, input=total or None, cache_read=read or None,
                 cache_write=write or None, miss=None if reason in NO_COMPARISON else reason or None,
                 changed=changed or None)
    entry = [datetime.now().strftime("%Y-%m-%d %H:%M"), provider, total, read, write,
             "" if reason in NO_COMPARISON else reason, changed]
    _save(db, entry)
    return entry


def _save(db, entry):
    try:
        rows = (db.get_meta(STATS_META, []) if db is not None else _memory) or []
        rows = [r for r in rows if isinstance(r, list) and len(r) >= 7][-(KEEP - 1):] + [entry]
        if db is not None:
            db.set_meta(STATS_META, rows)
        else:
            _memory[:] = rows
    except Exception:  # noqa: BLE001 — 통계를 못 적어도 AI 답은 그대로
        pass


def summary(db=None, now=None):
    """설정 → AI 한 줄: 최근 7일·최근 80번 요청의 캐시 적중 비율과 가장 잦은 어긋남 까닭.
    db 없이 적힌 것(채점 앱·Claude Code CLI, 이번 실행 동안만 기억)도 함께 셈."""
    rows = ((db.get_meta(STATS_META, []) if db is not None else []) or []) + _memory
    since = ((now or datetime.now()) - timedelta(days=STATS_DAYS)).strftime("%Y-%m-%d %H:%M")
    rows = [r for r in rows if isinstance(r, list) and len(r) >= 7 and str(r[0]) >= since]
    if not rows:
        return {"calls": 0}
    total = sum(_int(r[2]) for r in rows)
    read = sum(_int(r[3]) for r in rows)
    misses = {}
    for r in rows:
        why = r[5] or ""
        if why:
            label = REASONS.get(why, why) + (f" ({r[6]})" if r[6] and why in ("messages_changed", "input_changed") else "")
            misses[label] = misses.get(label, 0) + 1
    top = max(misses, key=misses.get) if misses else ""
    return {"calls": len(rows), "hit_pct": round(read * 100 / total) if total else 0,
            "input": total, "read": read, "reason": top, "reason_count": misses.get(top, 0)}


def reset():
    """시험용: 기억한 앞 요청·끈 서비스·통계를 비움."""
    with _lock:
        _chains.clear()
    _off.clear()
    _memory.clear()
