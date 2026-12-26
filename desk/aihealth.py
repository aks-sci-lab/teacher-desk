"""AI 가 계속 실패하는지 지켜보기 (2026-12-24).

12-23 에 API 키가 거절돼 쪽지 요약이 몇 시간 안 됐는데 화면으로는 알 수 없었고, 새 키를 넣은 뒤에도
'사용 한도를 다 씀' 때문에 거절된 것을 알 수 없었습니다. 그래서 AI 를 부르는 곳(API·CLI·채점 앱)이 결과를 여기에 알리고,
화면은 /api/state 의 ai_alert 로 아래 상태 줄에 한 줄 + [AI 설정 열기] 를 보여 줍니다(web/js/aialert.js).

- 다시 해도 안 되는 것(키·로그인·잔액·한도·권한·모델 이름·설치)은 한 번에, 그 밖(연결 끊김·붐빔 등)은 이어서 3번 실패했을 때.
- 한 번이라도 답이 오거나, AI 설정을 바꾸거나, 한도가 풀릴 때가 되면 저절로 사라짐.
- 까닭의 종류·때만 기억(이 실행 동안만). 보낸 글·답·키는 다루지 않음. 이 PC 의 LM Studio 는 꺼 두는 일이 흔해 보지 않음.
"""

import functools
import re
import threading
from datetime import datetime, timedelta, timezone

SURE = {"auth", "login", "credit", "limit", "permission", "model", "missing", "old"}
MANY = 3
_LOCK = threading.Lock()
_BAD = {}    # 연결 → {kind, until, at, n}

WHY = {
    "auth": "API 키가 맞지 않아요",
    "login": "로그인이 풀렸어요",
    "credit": "잔액이 부족해요",
    "limit": "사용 한도를 다 썼어요",
    "permission": "이 키로는 쓸 수 없는 모델이에요",
    "model": "모델 이름이 맞지 않아요",
    "missing": "이 PC 에 설치되어 있지 않아요",
    "old": "오래된 판이라 업데이트해야 해요",
}

# ---------------- 언제 풀리는지 ----------------
_MONTHS = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
_ISO = re.compile(r"\b(20\d\d)-(\d\d)-(\d\d)(?:[T ]+|\s+at\s+)(\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?")
_EPOCH = re.compile(r"limit reached\s*\|\s*(\d{10})\b", re.I)
_CLOCK = re.compile(r"(?:resets?|try again)\s*(?:at|on)?\s*(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?,?\s*(?:at\s+)?)?"
                    r"(\d{1,2})(?::(\d\d))?\s*([ap])m\b", re.I)
_SPAN = re.compile(r"(?:after|in)\s+((?:\d+(?:\.\d+)?\s*(?:days?|hours?|minutes?|seconds?|hrs?|mins?|secs?|[dhms])[\s,]*)+)", re.I)
_SPAN_PART = re.compile(r"(\d+(?:\.\d+)?)\s*([dhms])", re.I)


def reset_at(text, now=None):
    """오류 글(영어)에서 한도가 풀리는 때(이 PC 시각). 안 적혀 있거나 못 읽으면 None."""
    now, text = now or datetime.now(), text or ""
    try:
        if m := _ISO.search(text):   # Claude API: You will regain access on 2027-01-01 at 00:00 UTC.
            return datetime(*map(int, m.groups()), tzinfo=timezone.utc).astimezone().replace(tzinfo=None)
        if m := _EPOCH.search(text):
            return datetime.fromtimestamp(int(m[1]))
        if m := _CLOCK.search(text):   # CLI: resets 3pm · resets Dec 28 at 9:30am · try again at 5:32 PM
            hour = int(m[4]) % 12 + (12 if m[6].lower() == "p" else 0)
            if m[1]:
                month = _MONTHS[m[1].lower()]
                at = datetime(int(m[3] or now.year), month, int(m[2]), hour, int(m[5] or 0))
                return at if m[3] or at > now - timedelta(days=1) else at.replace(year=now.year + 1)
            at = now.replace(hour=hour, minute=int(m[5] or 0), second=0, microsecond=0)
            return at if at > now else at + timedelta(days=1)
        if m := _SPAN.search(text):   # reset after 12h3m20s · try again in 3 days 4 hours
            unit = {"d": 86400, "h": 3600, "m": 60, "s": 1}
            return now + timedelta(seconds=sum(float(n) * unit[u.lower()] for n, u in _SPAN_PART.findall(m[1])))
    except (KeyError, ValueError, OverflowError, OSError):
        pass
    return None


def when(at):
    """'1/1(금) 09:00' — 화면 날짜 규칙과 같은 모양."""
    return f"{at.month}/{at.day}({'월화수목금토일'[at.weekday()]}) {at:%H:%M}"


# ---------------- CLI 오류 글의 종류 ----------------
_LIMIT = re.compile(r"usage[\s_-]?limit|hit your (?:\w+[\s-]){0,2}limit|limit reached|limit exceeded|quota", re.I)
_LOGIN = re.compile(r"not logged in|/login\b|codex login|authentication required|not signed in|sign in|set an auth method"
                    r"|invalid (?:x-)?api[\s-]?key|authentication_error|oauth token|\b401\b|unauthorized", re.I)
_CREDIT = re.compile(r"credit balance|insufficient[\s_](?:credit|quota|balance)", re.I)


def cli_kind(text, now=None):
    """(종류, 풀리는 때). 우리가 붙인 한국어 안내가 아니라 CLI 가 낸 영어 글만 보고 정함."""
    text = text or ""
    if _CREDIT.search(text):
        return "credit", None
    if _LIMIT.search(text):
        now = now or datetime.now()
        until = reset_at(text, now)
        return ("limit" if until is None or until > now + timedelta(minutes=5) else "busy"), until   # 몇 초 뒤 풀리는 것은 잠깐 붐빔
    return ("login" if _LOGIN.search(text) else "other"), None


# ---------------- 결과 받기 ----------------
def ok(provider):
    with _LOCK:
        _BAD.pop(provider, None)


def clear():
    """AI 설정을 바꿈: 새 설정으로 다시 해 볼 때까지 알리지 않음."""
    with _LOCK:
        _BAD.clear()


def failed(provider, error, now=None):
    if getattr(error, "kind", "") == "halted":   # 선생님이 [그만]을 누른 것
        return
    now = now or datetime.now()
    kind, until = getattr(error, "kind", "other"), getattr(error, "until", None)
    if provider.endswith("_cli"):
        if getattr(error, "status", None) == 400:   # 채점 앱: 그림을 못 받는 연결 등 요청이 잘못된 것
            return
        if kind == "other":
            kind, until = cli_kind(str(error), now)
    elif kind in ("too_long", "cut") or (kind == "other" and getattr(error, "status", None) is None):
        return   # 답이 잘림·안전 차단·글이 긴 것은 연결 문제가 아님
    with _LOCK:
        old = _BAD.get(provider)
        n = (old["n"] if old else 0) + 1
        if old and old["kind"] in SURE and kind not in SURE:   # 키가 틀린 채 잠깐 연결도 끊긴 것: 까닭은 그대로
            kind, until = old["kind"], old["until"]
        _BAD[provider] = {"kind": kind, "until": until, "n": n, "at": now,
                          "since": old["since"] if old and old["kind"] == kind else now}


def watched(index):
    """AI 를 부르는 함수에 붙임: index 번째 값이 연결 이름. 답이 오면 ok, 오류면 failed 뒤 그대로 올림."""
    def deco(fn):
        @functools.wraps(fn)
        def wrap(*args, **kw):
            from .ai import AIError
            provider = args[index]
            try:
                out = fn(*args, **kw)
            except AIError as e:
                failed(provider, e)
                raise
            ok(provider)
            return out
        return wrap
    return deco


# ---------------- 화면에 알릴 것 ----------------
def alert(config, now=None):
    """/api/state 의 ai_alert: {id, text, until} 또는 None. id 가 같으면 화면이 다시 알리지 않음."""
    from . import providers
    if not config["ai_enabled"]:
        return None
    now = now or datetime.now()
    with _LOCK:
        for p in [p for p, b in _BAD.items() if b["until"] and b["until"] <= now]:
            del _BAD[p]
        rows = [(p, dict(b)) for p, b in _BAD.items() if b["kind"] in SURE or b["n"] >= MANY]
    if not rows:
        return None
    work = config["ai_work_provider"]
    provider, b = max(rows, key=lambda r: (r[0] == work, r[1]["at"]))   # 업무자료 AI 로 고른 것 먼저
    why = WHY.get(b["kind"]) or f"이어서 {b['n']}번 답을 받지 못했어요"
    if b["kind"] == "limit":
        why += f" · {when(b['until'])} 에 풀려요" if b["until"] else " · 언제 풀리는지는 알려 주지 않았어요"
    stamp = f"{b['until']:%m%d%H}" if b["until"] else f"{b['since']:%Y%m%d}"
    return {"id": f"{provider}:{b['kind']}:{stamp}", "text": f"{providers.label(provider)}: {why}",
            "kind": b["kind"], "until": f"{b['until']:%Y-%m-%d %H:%M}" if b["until"] else None}
