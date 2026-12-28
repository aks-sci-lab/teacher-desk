"""AI 답이 길이 한도에 걸려 끊기면 앱이 스스로 이어 받아 한 답으로 붙이기 (2026-12-28 선생님 화면: 목록 중간에서 답이 끊김).

Claude·OpenAI·Gemini 모두 '속으로 생각한 글'도 답 길이 한도에 들어가서, 보이는 글이 짧아도 한도에 걸릴 수 있음.
- 묻는 법은 부르는 쪽(providers.api_chat·ai._ask_lm)이 once(지금까지 쓴 글, 남은 초) → (새 글, 끊겼는지) 로 넘겨줌.
- 새 글은 앞 글의 끝과 겹치는 만큼 빼고 줄바꿈을 보태지 않고 붙임(목록·표·JSON 이 안 깨지게).
- 횟수(ROUNDS)와 처음 정한 시간을 넘기지 않음. 이어 받다가 오류가 나거나 [그만]을 누르면 거기까지 쓴 글을 '끊김'으로 돌려줌.
"""

import queue
import re
import threading
import time

ROUNDS = 3          # 이어 받는 횟수 상한 (외부 API)
ROUNDS_LOCAL = 2    # 이 PC 의 LM Studio 는 느려 적게
MIN_LEFT = 15       # 이보다 적게 남으면 이어 받지 않음(초)
SOFAR = "\n\n[지금까지 쓴 답]\n"
MORE = ("답이 길이 한도에 걸려 중간에 끊겼다. 끊긴 바로 그 글자 다음부터 이어서 끝까지 써라. "
        "이미 쓴 글을 되풀이하거나 처음부터 다시 쓰지 말고, 인사·설명·따옴표·코드 울타리를 새로 붙이지 마라. "
        "낱말·목록·표·JSON 중간에서 끊겼으면 그 중간부터 그대로 잇는다.")
_CHAT = re.compile(r"\s*(?:네[,.]?\s*)?(?:끊긴|이어서|이어|계속)[^\n]{0,30}(?:습니다|게요|할게요|드릴게요)[.:!]?[ \t]*\n+")
_FENCE = re.compile(r"\s*```\w*[ \t]*\n")
_ROW = re.compile(r"\s*\|")


def _same(piece):
    """우연히 같은 짧은 글(표의 빈칸·숫자 등)이 아니라 정말 되풀이한 글로 볼 만한지."""
    return len(piece) >= 12 and len(set(re.findall(r"[가-힣A-Za-z0-9]", piece))) >= 6


def join(sofar, new):
    """이어 받은 글을 앞 글 끝에 붙임."""
    if not sofar:
        return new
    new = _CHAT.sub("", new, count=1) if _CHAT.match(new) else new
    if sofar.count("```") % 2 or sofar.lstrip()[:1] in ("{", "["):   # 코드·JSON 안에서 끊겼는데 울타리를 새로 엶
        new = _FENCE.sub("", new, count=1) if _FENCE.match(new) else new
    body = new.lstrip()
    line = sofar.rsplit("\n", 1)[-1].strip()
    if len(line) >= 5 and body.startswith(line) and not sofar.endswith("\n"):   # 끊긴 줄을 처음부터 다시 씀
        return sofar + body[len(line):]
    for n in range(min(len(sofar), len(body), 2000), 11, -1):
        if sofar.endswith(body[:n]) and _same(body[:n]):
            return sofar + body[n:]
    if sofar.endswith("\n") and _ROW.match(sofar.rstrip("\n").rsplit("\n", 1)[-1]) and _ROW.match(body):
        new = new.lstrip("\n")   # 표 줄 사이에 빈 줄이 끼지 않게
    return sofar + new


def waited(fn, halt=None):
    """fn() 을 부르되 halt([그만])가 켜지면 답을 기다리지 않고 바로 멈춤."""
    if halt is None:
        return fn()
    from .ai import AIError
    box = queue.Queue()

    def run():
        try:
            box.put((fn(), None))
        except BaseException as e:   # 기다리는 쪽에서 그대로 다시 냄
            box.put((None, e))
    threading.Thread(target=run, name="ai-wait", daemon=True).start()
    while True:
        if halt.is_set():
            raise AIError("그만하라고 하셔서 멈췄어요.", kind="halted")
        try:
            out, error = box.get(timeout=0.2)
        except queue.Empty:
            continue
        if error:
            raise error
        return out


def run(once, timeout, rounds=ROUNDS, sofar="", halt=None):
    """→ (글 전체, 끝내 끊겼는지). sofar: [이어서 쓰기]로 이어 갈 글(있으면 처음부터 이어 받기)."""
    from .ai import AIError
    until, text = time.monotonic() + timeout, sofar
    for turn in range(rounds + 1):
        left = until - time.monotonic()
        if turn and left < MIN_LEFT:
            return text, True
        try:
            new, cut = waited(lambda: once(text, left if turn else timeout), halt)
        except AIError:
            if text == sofar:   # 새로 받은 것이 없음
                raise
            return text, True
        text = join(text, new)
        if not cut:
            return text, False
    return text, True
