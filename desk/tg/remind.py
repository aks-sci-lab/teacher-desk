"""텔레그램 봇: 다가오는 일정·해야 할 일 알림 (선생님 2026-12-08 "긴급: 다가오는 해야 할 일은 텔레그램으로 알리기").

- 시각이 정해진 일(일정·마감·내 할 일): 시작 REMIND_BEFORE 분 전에 한 번.
- 날짜만 있는 일(마감·일정·내 할 일·브리핑 AI '꼭 할 일'): 그날 아침 MORNING_AT 에 한 통으로 묶어 한 번.
  PC 가 늦게 켜져도 MORNING_UNTIL 전이면 켜진 뒤 한 번 보냄.
- 같은 일을 두 번 알리지 않음: 보낸 것은 meta 'telegram_reminded' 에 {열쇠: 날짜} 로 적고 7일 지나면 지움.
  시각을 바꾸면 열쇠가 달라져 새 시각에 맞춰 다시 알림.
- 설정은 '텔레그램 → 다가오는 일 알림' 하나(telegram_remind, 기본 켬). 텔레그램 '알림' 으로 켜고 끄기.
- 끝냄(체크)·보관한 일은 알리지 않음. 수신함에서 등록한 자료의 일정만(달력·브리핑과 같은 규칙, queries.events_between).
- 한 가지 일은 한 번만(선생님 12-08 "텔레그램에 중복 정보가 계속 와"): 브리핑과 같은 '한 일은 한 곳에만' 규칙
  (web/js/views/today-merge.js arrange) — 할 일로 옮긴 일정·같은 자료의 할 일이 있는 마감·일정이나 할 일과 겹치는 AI 줄은 빼고,
  여러 출처(쪽지·공문·AI)에서 같은 날·같은 글로 나온 일은 하나만. 시각 알림은 글 열쇠도 적어 출처가 바뀌어도 다시 안 보냄.
"""

import re
from datetime import date, datetime, timedelta

from .common import *  # noqa: F401,F403
from .. import aicarry
from .aitodo import _day as due_day   # 기간은 끝나는 날 (브리핑·텔레그램 '할 일' 과 같은 셈)
from .alert import RED, QUIET, school_off   # 알리기 한 곳 (텔레그램 개편 T1·T3a)

REMIND_BEFORE = 30        # 시각이 있는 일: 몇 분 전에 알림
MORNING_AT = "07:30"      # 날짜만 있는 일: 아침 묶음 알림 시각
MORNING_UNTIL = "17:00"   # PC 가 늦게 켜져도 이 시각 전이면 아침 알림을 보냄
REMIND_EVERY = 30         # 알릴 것을 살피는 간격 (초)
REMIND_KEEP_DAYS = 7      # 보낸 기록을 남겨 두는 날 수
P_HHMM = re.compile(r"^\s*(\d{1,2}):(\d{2})")
P_BRACKET = re.compile(r"\[[^\]]*\]")
P_NORM_DROP = re.compile(r"[\s·.,()~\-]")


def hhmm(value):
    """'14:00'·'9:30~10:20' → (14, 0). 시각이 아니면 None."""
    m = P_HHMM.match(value or "")
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        return None
    return int(m.group(1)), int(m.group(2))


def norm(text):
    """글 비교용 (브리핑 today-merge.js norm 과 같음): 괄호 머리([교무부])·띄어쓰기·문장부호를 빼고 앞 12자."""
    return P_NORM_DROP.sub("", P_BRACKET.sub("", text or ""))[:12]


class RemindMixin:
    # ---- 무엇을 알릴지 ----
    def remind_items(self, day):
        """그날의 알림 거리: [{key, when(시각 또는 None), mark, text}]. 끝낸 일은 뺌.
        한 가지 일은 한 줄만 (브리핑 arrange 와 같은 규칙, 선생님 12-08 중복 알림)."""
        iso = day.isoformat()
        todos = self.db.query("SELECT id, text, date, time, item_id, event_id, hide_key, done FROM todos")
        open_todos = [t for t in todos if not t["done"]]
        todo_ev = {t["event_id"] for t in open_todos if t["event_id"]}
        todo_item = {}                                    # 자료 → 그 할 일의 가장 이른 날 (날짜 없는 할 일은 마감을 가리지 않음, 12-24 검증 B2)
        for t in open_todos:
            if t["item_id"] and t["date"]:
                todo_item[t["item_id"]] = min(t["date"], todo_item.get(t["item_id"], t["date"]))
        in_todo = lambda i, day: i in todo_item and todo_item[i] <= day   # noqa: E731
        todo_text = {f"{t['date'] or ''}|{norm(t['text'])}" for t in open_todos}
        moved_ai = {t["hide_key"] for t in todos if t["hide_key"]}   # AI 줄에서 할 일로 옮긴 것 (끝냈어도 AI 줄로 다시 안 나옴)
        out = []
        for e in queries.events_between(self.db, day, day, include_done=False):
            deadline = e["kind"] == "deadline"
            end = e["end_date"] or e["date"]
            if deadline:
                if end != iso:                            # 기간 마감은 끝나는 날에
                    continue
                mark = "⏰ 마감"
            else:
                if e["date"] != iso:                      # 기간 일정은 시작하는 날에
                    continue
                mark = "📅 일정"
            if e["id"] in todo_ev or (deadline and (
                    in_todo(e["item_id"], end)
                    or f"{end}|{norm(e.get('item_title') or e['text'])}" in todo_text)):
                continue                                  # 할 일로 옮겼거나 같은 자료의 할 일이 있음: 할 일 줄로 한 번만
            out.append({"key": f"ev:{e['id']}", "when": hhmm(e["time"]), "mark": mark, "item_id": e["item_id"],
                        "text": (e.get("item_title") if deadline and e.get("item_title") else None) or e["text"] or ""})
        for t in open_todos:
            if t["date"] == iso:
                out.append({"key": f"td:{t['id']}", "when": hhmm(t["time"]), "mark": "☑ 할 일", "item_id": t["item_id"],
                            "text": t["text"] or ""})
        near = queries.events_between(self.db, day - timedelta(days=14), day + timedelta(days=7), include_done=False)
        ev_items = {e["item_id"] for e in near if e["item_id"]} | {it["item_id"] for it in out if it.get("item_id")}
        taken = {f"{iso}|{norm(it['text'])}" for it in out}
        for it in self.remind_ai_todos(day):
            if it["hide_key"] in moved_ai or ev_items & set(it["item_ids"]) or any(in_todo(i, iso) for i in it["item_ids"]) \
                    or f"{iso}|{norm(it['text'])}" in taken:
                continue                                  # 달력 일정·내 할 일에 이미 있는 AI 줄
            out.append(it)
        uniq, seen = [], set()                            # 쪽지와 공문처럼 여러 출처에서 같은 날·같은 글로 나온 일은 하나만
        for it in out:
            k = (it["when"], norm(it["text"]))
            if k in seen:
                continue
            seen.add(k)
            uniq.append(it)
        return uniq

    def remind_morning(self, day, items=None, sent=None):
        """아침 묶음에 넣을 날짜만 있는 일과, 보낸 뒤 '보냄'으로 적을 열쇠 (아침 한 통 digest.py 도 씀)."""
        items = self.remind_items(day) if items is None else items
        sent = self.reminded() if sent is None else sent
        plain = [it for it in items if it["when"] is None and f"d:{it['key']}:{day}" not in sent]
        return plain, [f"am:{day.isoformat()}"] + [f"d:{it['key']}:{day}" for it in plain]

    def remind_ai_todos(self, day):
        """브리핑 AI 요약의 '꼭 할 일' 중 그날이 마감인 줄 (기간은 끝나는 날, 지운 줄·끝낸 자료의 줄은 뺌). 같은 날·같은 글은 한 줄만 (새 요약이 같은 일을 다시 써도)."""
        res = self.db.get_meta("ai_weekly") or {}
        hidden = aicarry.gone_keys(self.db, day)
        blocks = [(u.get("text", ""), u.get("ids") or []) for u in (res.get("updates") or [])] + [(res.get("text") or "", res.get("ids") or [])]
        out, seen = [], set()
        for text, ids in blocks:
            for kind, when, what, refs in ai.parse_summary(text):
                key = re.sub(r"\s+", "", f"{kind}|{when}|{what}")
                if kind != "todo" or key in hidden or due_day(when, day)[0] != day or norm(what) in seen:
                    continue
                seen.add(norm(what))
                out.append({"key": "ai:" + hashlib.sha1(key.encode()).hexdigest()[:10], "when": None, "mark": "☑ 할 일",
                            "text": what, "hide_key": key,
                            "item_ids": [ids[n - 1] for n in refs if 0 < n <= len(ids)]})
        return out

    # ---- 보낸 기록 ----
    def reminded(self):
        return self.db.get_meta("telegram_reminded") or {}

    def mark_reminded(self, keys, day):
        sent = self.reminded()
        cut_day = (day - timedelta(days=REMIND_KEEP_DAYS)).isoformat()
        sent = {k: v for k, v in sent.items() if v >= cut_day}
        sent.update({k: day.isoformat() for k in keys})
        self.db.set_meta("telegram_reminded", sent)

    # ---- 보내기 ----
    def remind_tick(self, now=None):
        """지금 알릴 것이 있으면 보냄 → 보낸 글 목록. 꺼져 있거나 연결 전이면 []."""
        if not (self.config["telegram_remind"] and self.token and self.chat_id):
            return []
        now = now or datetime.now()
        day = now.date()
        cur = now.strftime("%H:%M")
        items = self.remind_items(day)
        sent = self.reminded()
        out = []   # (보낼 글, 보낸 뒤 '보냄'으로 적을 열쇠) — 보내기에 성공한 것만 적는다
        morning_key = f"am:{day.isoformat()}"
        by_digest = self.digest_on and not school_off(self.db, day)   # 학교 날 아침 묶음은 '아침 한 통'(digest.py)에 (개편 T3a)
        if not by_digest and MORNING_AT <= cur < MORNING_UNTIL and morning_key not in sent:
            plain, keys = self.remind_morning(day, items, sent)
            timed = [it for it in items if it["when"] is not None]
            if plain:
                lines = [f"🔔 오늘({fmt_day(day.isoformat(), day)}) 해야 할 일 {len(plain)}건"]
                lines += [f"{it['mark']} · {cut(self.mask(it['text']), 60)}" for it in plain[:15]]
                if len(plain) > 15:
                    lines.append(f"그 외 {len(plain) - 15}건은 업무 데스크 브리핑에서 보세요.")
                if timed:
                    lines.append(f"\n시각이 정해진 일 {len(timed)}건은 {REMIND_BEFORE}분 전에 따로 알려 드립니다.")
                out.append(("\n".join(lines), keys))
            else:
                self.mark_reminded(keys, day)   # 보낼 것이 없어도 오늘 아침 알림은 끝난 것으로
        queued = set()
        for it in items:
            if it["when"] is None:
                continue
            start = datetime.combine(day, datetime.min.time()).replace(hour=it["when"][0], minute=it["when"][1])
            key = f"t:{it['key']}:{day}:{start:%H%M}"
            same = f"c:{day}:{start:%H%M}:{norm(it['text'])}"   # 일정을 할 일로 옮기는 등 출처가 바뀌어도 같은 일은 다시 안 보냄
            if key in sent or same in sent or same in queued or not (start - timedelta(minutes=REMIND_BEFORE) <= now <= start):
                continue
            left = int((start - now).total_seconds() // 60)
            out.append((f"🔔 {'곧' if left < 1 else f'{left}분 뒤'} ({start:%H:%M}) {it['mark']}\n{cut(self.mask(it['text']), 120)}", [key, same]))
            queued.add(same)
        texts = []
        try:
            for text, keys in out:
                # 실패하면(인터넷 끊김 등) 여기서 멈추고, 못 보낸 것은 적지 않아 다음 차례에 다시 보냄
                # 시각 알림은 🔴(자리에 없으면 소리, 수업 중이면 수업 끝 한 통), 쉬는 날 아침 묶음은 소리 없이 (텔레그램 개편 T3a)
                self.alert(QUIET if keys[0] == morning_key else RED, "다가오는 일", text, hold=keys[0] != morning_key)
                self.mark_reminded(keys, day)   # 전에는 보내기 전에 적어, 실패한 알림이 영영 안 갔음 (코드 분석 리포트 2026-12-14)
                texts.append(text)
        finally:
            if texts:
                applog.event("tg.out", "다가오는 일 알림", count=len(texts))
        return texts

    def remind_loop(self):
        """REMIND_EVERY 초마다 알릴 것을 살핌 (폴링과 따로: 텔레그램 응답이 늦어도 알림은 제때)."""
        while not self.stop_event.wait(REMIND_EVERY):
            try:
                from ..cloudsync import paused
                if not paused():   # 다른 PC 가 쓰는 중이면 그 PC 가 알림
                    self.remind_tick()
            except Exception as e:   # 알림 하나가 실패해도 다음에 다시
                self.note_error(e, "다가오는 일 알림")

    # ---- '알림' 명령: 오늘 남은 알림 보기·켜고 끄기 ----
    def remind_text(self, now=None):
        now = now or datetime.now()
        day = now.date()
        on = self.config["telegram_remind"]
        lines = [f"🔔 다가오는 일 알림: {'켜짐' if on else '꺼짐'}",
                 f"시각이 정해진 일은 {REMIND_BEFORE}분 전에, 날짜만 있는 일은 그날 아침 {MORNING_AT} 에 한 번 알립니다."]
        items = self.remind_items(day)
        timed = sorted((it for it in items if it["when"] and it["when"] >= (now.hour, now.minute)), key=lambda it: it["when"])
        plain = [it for it in items if it["when"] is None]
        if timed:
            lines.append("\n오늘 남은 시각 알림")
            lines += [f"{h:02d}:{m:02d} {it['mark']} · {cut(self.mask(it['text']), 50)}" for it in timed[:10] for h, m in [it["when"]]]
        if plain:
            lines.append(f"\n오늘 날짜만 있는 일 {len(plain)}건")
            lines += [f"{it['mark']} · {cut(self.mask(it['text']), 50)}" for it in plain[:10]]
        if not (timed or plain):
            lines.append("\n오늘 남은 알림이 없습니다.")
        return "\n".join(lines)

    def remind_buttons(self):
        on = self.config["telegram_remind"]
        return [[{"text": "🔕 알림 끄기" if on else "🔔 알림 켜기", "callback_data": "rm:off" if on else "rm:on"}]]

    def send_remind(self, cid, message_id=None):
        text = self.remind_text()
        if message_id:
            return self.show(cid, message_id, text, self.remind_buttons())
        self.send(text, cid, self.remind_buttons())
        return text

    def remind_button(self, cid, action, message_id):
        if action not in ("on", "off"):
            return None
        self.config.update({"telegram_remind": action == "on"})
        self.db.log(f"텔레그램 다가오는 일 알림 {'켬' if action == 'on' else '끔'}")
        return self.send_remind(cid, message_id)
