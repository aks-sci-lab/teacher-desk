"""에이전트: 여러 일을 한 번에 맡으면 스스로 자료를 찾아 읽고 할 일 카드 여러 장을 만듦 (에이전트 AG2·AG3, 2026-12-26, 개발 중 기능).

- 서버의 에이전트는 **읽기만** 함. 넣기·쓰기 칸 채우기는 화면 카드(web/js/aidock-agent.js)에서 선생님이 고른 것만.
- 켜는 조건은 ready() 한 곳: 개발자 모드 + 켜기 칸(agent_use) + AI 쓰기 켬 + 바깥 AI(CLI·API). 이 PC 의 LM Studio 면 안 함.
- 채팅 글을 넘겨받는 기준은 wants(): 시키는 말이 둘 이상일 때만. 하나면 지금처럼 규칙(desk/chatact.py)이 카드로.
- AI 는 ai.ask 한 곳으로만(이름 가림·되돌림도 거기서). 남이 쓴 글은 모두 desk/agentguard.py 로 감쌈.
- 멈춤(AG3): 찾아보기 4번·AI 5번·3분 가운데 먼저 닿는 것, [그만], 같은 것을 두 번 찾을 때. 찾기만 하다 끝나지 않게 마지막 한 번은 카드로 답하게 함.
- 바뀌지 않는 규칙은 앞(system), 그날 자료는 뒤(캐시가 맞도록). 이 파일은 API 파일을 불러오지 않음(자물쇠는 desk/api/agent.py).
"""

import json
import queue
import threading
import time
from datetime import date, timedelta

from . import agent_cards, agent_tools, agent_wants, agentguard, ai, applog, callname, chatmem, db_agent, holidays

LOOKS = 4                # 스스로 찾아보는 횟수. 학교 PC 기록: AI 한 번 평균 4.8초·최대 21.3초
CALLS = 5                # AI 에게 묻는 횟수
SECONDS = 180            # 모두 더해 3분
MIN_LEFT = 10            # 이보다 적게 남았으면 더 묻지 않음
MAX_TOKENS = 3000
DAYS = "월화수목금토일"

# ---------------------------------------------------------------- 넘겨받는 기준
def wants(config, text):
    """시키는 말이 둘 이상이라 에이전트가 맡을 글인가 (낱말 규칙은 desk/agent_wants.py)."""
    return not ready(config) and agent_wants.many(text)


def ready(config):
    """맡을 수 있으면 '', 아니면 까닭."""
    get = (config or {}).get
    if not get("dev_mode"):
        return "개발 중 기능이라 개발자 모드에서만 쓸 수 있어요."
    if not get("agent_use"):
        return "'여러 일 한 번에 맡기기'가 꺼져 있어요. ⚙ 설정 → 업데이트의 '개발 중 기능'에서 켜 주세요."
    if not get("ai_enabled"):
        return ai.OFF_MSG
    if ai.work_provider(config) == "local":
        return "이 PC 안의 AI 로는 여러 일을 한 번에 맡길 수 없어요. ⚙ 설정 → 쓰는 AI 에서 다른 AI 를 골라 주세요."
    return ""


# ---------------------------------------------------------------- AI 에게 주는 글
SYSTEM = f"""너는 한국 고등학교 담임 교사의 업무 비서다. 선생님이 한 번에 시킨 여러 일을 하나씩 나누어 '할 일 카드'로 만든다.
너는 카드를 제안만 하고, 넣기·보내기는 선생님이 화면에서 직접 고른다.

[지킬 것]
- {agentguard.RULE}
- 선생님이 시킨 일만 카드로 만든다. 자료에 있어도 시키지 않은 일은 만들지 않는다. 카드는 모두 {agent_cards.MAX_CARDS}장까지.
- 날짜는 2026-12-31, 시각은 24시간 15:00 모양. '내일'·'다음 주 수요일'은 [날짜표]에서 그 줄('이번 주'·'다음 주' …)의 요일을 찾아 적는다(한 주는 월요일부터 일요일까지). 모르는 날짜·이름은 지어내지 말고 비운다.
- 카드를 만드는 데 모르는 것이 있으면 [찾아보기]로 먼저 찾는다. 이미 받은 자료로 알 수 있으면 찾지 않는다. 한 번에 하나씩, 모두 {LOOKS}번까지.
- [학생3]·[이름1] 같은 자리표는 그대로 옮겨 적는다.
- 결석계·조퇴증·외출증을 써 달라는 말은 할 일이 아니라 그 카드로 만든다. 누구인지 모르겠으면 학생 칸에 선생님이 부른 말을 그대로 적는다.

[카드]
{agent_cards.GUIDE}

[찾아보기] (읽기만 된다)
{agent_tools.guide()}

[답 모양] 설명이나 ``` 없이 JSON 하나만. 찾아볼 것이 있으면:
{{"도구": "inbox_find", "칸": {{"찾을말": "특강"}}}}
다 알았으면:
{{"말": "선생님께 드릴 한두 문장(무엇을 준비했는지, 빠진 것이 있으면 그것도)", "카드": [{{"종류": "일정", "날짜": "2026-12-31", "시각": "15:00", "내용": "학년 협의회"}}, {{"종류": "마감", "날짜": "2026-12-30", "내용": "연수 신청서 제출"}}]}}
카드로 만들 일이 없으면 "카드" 를 빈 목록으로 두고 "말" 에 답한다."""
LAST = "\n\n[마지막] 이제 더 찾지 말고, 지금 아는 것만으로 \"말\" 과 \"카드\" 를 답해 줘. 찾지 못한 것은 \"말\" 에 적어 줘."
AGAIN = "\n\n[다시] 방금 답은 정한 모양이 아니었다. 앞뒤 설명 없이 위 [답 모양] 의 JSON 하나만 다시 답해 줘."


def _calendar(today):
    """오늘과 네 주. 주마다 한 줄 — '다음 주 수요일'이 desk/extract.py 규칙(월요일부터 한 주)과 같게 (일요일에 한 주 늦게 잡던 것)."""
    monday = today - timedelta(days=today.weekday())

    def day(d):
        off = holidays.holiday_name(d)
        return f"{d.isoformat()}({DAYS[d.weekday()]}{', ' + off if off else ''})"
    weeks = (f"{name}: " + " ".join(day(monday + timedelta(days=7 * w + i)) for i in range(7)) for w, name in enumerate(("이번 주", "다음 주", "다다음 주", "그다음 주")))
    return f"오늘은 {day(today)}\n" + "\n".join(weeks)


def build_prompt(db, config, ask, today, opened=None):
    """그날 자료(모두 감쌈) + 맨 끝에 선생님 부탁."""
    token = agentguard.new_token()
    parts = [f"[날짜표]\n{_calendar(today)}"]
    memory, _ = chatmem.pick(db, ask, "", 800)
    if memory:
        parts.append(agentguard.wrap("선생님이 기억해 두라고 한 것", memory, token))
    parts.append(agentguard.wrap("오늘 할 것", agent_tools.to_text(agent_tools.run(db, config, "today", {}, today)), token))
    if opened:
        parts.append(agentguard.wrap(f"선생님이 지금 열어 둔 자료 {opened['id']}번",
                                     agent_tools.to_text(agent_tools.run(db, config, "inbox_read", {"자료번호": opened["id"], "찾을말": ask}, today)), token))
    parts.append(f"[선생님 부탁]\n{agentguard.clean(ask, token)}")
    return "\n\n".join(parts)


def read_reply(text):
    """AI 답 → {'말', '카드'} 나 {'도구', '칸'}, 못 읽으면 None. 첫 '{' 부터 JSON 한 덩어리만 읽고 앞뒤 말·``` 는 넘김."""
    text, dec = text or "", json.JSONDecoder()
    at = text.find("{")
    while at >= 0:
        try:
            data, _ = dec.raw_decode(text, at)
        except ValueError:
            data = None
        if isinstance(data, dict) and ("카드" in data or "말" in data or isinstance(data.get("도구"), str)):
            return data
        at = text.find("{", at + 1)
    return None


# ---------------------------------------------------------------- 일하기
def open_item(db, item_id):
    """채팅할 때 열어 둔 받은 자료 (채팅 참고 대상인 것만)."""
    from . import chatinbox
    it = db.one("SELECT id, source, title, body, received_at FROM items WHERE id = ? AND status != 'archived'", (item_id,)) if item_id else None
    return dict(it) if it and it["source"] in chatinbox.SOURCES else None


_STOP = {}         # 하는 중인 실행 번호 → [그만]을 알리는 신호


class Stopped(Exception):
    """끝까지 못 하고 멈춤(까닭)."""


def stop(run_id):
    """[그만]: 묻던 것을 기다리지 않고 바로 멈춤 (CLI 는 끄고, API 는 답을 버림)."""
    _STOP.setdefault(run_id, threading.Event()).set()


def work(db, config, run_id, ask, item_id=None, today=None):
    """부탁 하나를 끝까지 (뒤에서 돎). 오류도 여기서 '한 일'에 적고 밖으로 내지 않음."""
    job = Job(db, config, run_id, ask, item_id, today or date.today())
    try:
        job.go()
    except Stopped as e:
        db_agent.finish(db, run_id, "stopped", note=str(e), calls=job.calls)
    except ai.AIError as e:
        db_agent.finish(db, run_id, "error", note=str(e), calls=job.calls)
    except Exception as e:
        applog.exception("server", "에이전트", e)
        db_agent.finish(db, run_id, "error", note="하다가 오류가 나서 멈췄어요. 다시 부탁해 주세요.", calls=job.calls)
    finally:
        _STOP.pop(run_id, None)


class Job:
    def __init__(self, db, config, run_id, ask, item_id, today):
        self.db, self.config, self.run_id, self.today = db, config, run_id, today
        self.ask = callname.expand(ask, db.students())[0]   # '가온이 결석계' → '김가온이 결석계' (그래야 [학생N] 으로 나가 학생인 줄 앎)
        self.opened = open_item(db, item_id)
        self.items = {self.opened["id"]: self.opened} if self.opened else {}   # AI 에게 본문까지 보여 준 자료
        self.halt = _STOP.setdefault(run_id, threading.Event())
        self.calls, self.until = 0, time.monotonic() + SECONDS

    def left(self):
        return self.until - time.monotonic()

    def check_stop(self):
        if self.halt.is_set():
            raise Stopped("그만하라고 하셔서 멈췄어요. 넣은 것은 없어요.")

    def call(self, prompt):
        self.check_stop()
        if self.calls >= CALLS or self.left() < MIN_LEFT:
            raise Stopped("오래 걸려서 멈췄어요. 부탁을 나누어 다시 말해 주세요.")
        self.calls += 1
        left = int(self.left())
        return self.answer(lambda: ai.ask(self.config["ai_base"], self.model, prompt, timeout=left, system=SYSTEM, max_tokens=MAX_TOKENS,
                                          db=self.db, wait=left, halt=self.halt))

    def answer(self, ask):
        """AI 답을 옆에서 기다림 — [그만]을 누르면 답이 오기 전이라도 바로 빠져나옴."""
        box = queue.Queue()

        def run():
            try:
                box.put((ask(), None))
            except BaseException as e:   # 기다리는 쪽에서 그대로 다시 냄
                box.put((None, e))
        threading.Thread(target=run, name="agent-ask", daemon=True).start()
        while True:
            self.check_stop()
            try:
                text, error = box.get(timeout=0.2)
            except queue.Empty:
                continue
            self.check_stop()
            if error:
                raise error
            return text

    def go(self):
        self.model = ai.pick_model(self.config)
        step = db_agent.add_step(self.db, self.run_id, "today", "오늘 할 것 보기")
        prompt = build_prompt(self.db, self.config, self.ask, self.today, self.opened)
        db_agent.set_step(self.db, step, "done")
        if self.opened:
            db_agent.add_step(self.db, self.run_id, "inbox_read", f"열어 둔 자료 읽기: {self.opened['title'] or ''}", state="done")
        looked, last, again = [], False, False
        while True:
            think = db_agent.add_step(self.db, self.run_id, "ai", "카드 만들기" if last else "생각하기")
            text = self.call(prompt + (LAST if last else "") + (AGAIN if again else ""))
            reply = read_reply(text)
            db_agent.set_step(self.db, think, "done")
            if reply is None:
                if again or self.calls >= CALLS:   # 모양이 끝내 틀리면 지금 채팅처럼 글 답으로
                    db_agent.finish(self.db, self.run_id, "done", answer=text, calls=self.calls)
                    return
                again = True
                continue
            again = False
            if reply.get("카드") or not isinstance(reply.get("도구"), str) or (last and "말" in reply):
                return self.finish(reply)
            if last:
                raise Stopped("자료를 찾다가 끝내지 못했어요. 부탁을 나누어 다시 말해 주세요.")
            key = (reply["도구"], json.dumps(reply.get("칸"), ensure_ascii=False, sort_keys=True))
            if key in looked:   # 같은 것을 또 찾으면 맴도는 것
                last = True
                continue
            looked.append(key)
            prompt += "\n\n" + self.look(reply["도구"], reply.get("칸"))
            last = len(looked) >= LOOKS or self.calls >= CALLS - 1

    def look(self, name, args):
        """읽기 도구 하나 → 감싼 결과 글."""
        args = args if isinstance(args, dict) else {}
        tool = agent_tools.TOOLS.get(name)
        said = " ".join(str(v)[:40] for k, v in args.items() if isinstance(v, (str, int)) and k != "자료번호")   # 번호 대신 제목을 보여 줌
        step = db_agent.add_step(self.db, self.run_id, name[:30], f"{tool.label if tool else '모르는 도구'}{': ' + said if said else ''}")
        token = agentguard.new_token()
        try:
            rows = agent_tools.run(self.db, self.config, name, {"찾을말": self.ask, **args} if name == "inbox_read" else args, self.today)
        except agent_tools.ToolError as e:
            db_agent.set_step(self.db, step, "error", str(e))
            return agentguard.wrap("찾아본 것: 안 됨", str(e), token)
        if name == "inbox_read" and rows:
            item = open_item(self.db, rows[0]["자료번호"])
            self.items[item["id"]] = item
            found = item["title"] or ""
        else:
            found = f"{len(rows)}개" if rows else "없음"
        db_agent.set_step(self.db, step, "done", found)
        return agentguard.wrap(f"찾아본 것: {tool.label} {name}", f"찾은 말: {said}\n{agent_tools.to_text(rows)}", token)

    def finish(self, reply):
        maker = agent_cards.Maker(self.db, self.config, self.ask, self.items, self.opened, self.today)
        for card in maker.add_all(reply.get("카드")):
            db_agent.add_step(self.db, self.run_id, card["kind"], agent_cards.label(card), args=card, state="card")
        said = reply.get("말")
        db_agent.finish(self.db, self.run_id, "done", answer=said if isinstance(said, str) else "", note=" · ".join(maker.dropped), calls=self.calls)
