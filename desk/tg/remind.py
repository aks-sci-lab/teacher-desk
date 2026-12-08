"""텔레그램 봇: 다가오는 일정·해야 할 일 알림 (선생님 2026-12-08 "긴급: 다가오는 해야 할 일은 텔레그램으로 알리기").

- 시각이 정해진 일(일정·마감·내 할 일): 시작 REMIND_BEFORE 분 전에 한 번.
- 날짜만 있는 일(마감·일정·내 할 일·브리핑 AI '꼭 할 일'): 그날 아침 MORNING_AT 에 한 통으로 묶어 한 번.
  PC 가 늦게 켜져도 MORNING_UNTIL 전이면 켜진 뒤 한 번 보냄.
- 같은 일을 두 번 알리지 않음: 보낸 것은 meta 'telegram_reminded' 에 {열쇠: 날짜} 로 적고 7일 지나면 지움.
  시각을 바꾸면 열쇠가 달라져 새 시각에 맞춰 다시 알림.
- 설정은 '텔레그램 → 다가오는 일 알림' 하나(telegram_remind, 기본 켬). 텔레그램 '알림' 으로 켜고 끄기.
- 끝냄(체크)·보관한 일은 알리지 않음. 수신함에서 등록한 자료의 일정만(달력·브리핑과 같은 규칙, queries.events_between).
"""

import re
from datetime import date, datetime, timedelta

from .common import *  # noqa: F401,F403

REMIND_BEFORE = 30        # 시각이 있는 일: 몇 분 전에 알림
MORNING_AT = "07:30"      # 날짜만 있는 일: 아침 묶음 알림 시각
MORNING_UNTIL = "17:00"   # PC 가 늦게 켜져도 이 시각 전이면 아침 알림을 보냄
REMIND_EVERY = 30         # 알릴 것을 살피는 간격 (초)
REMIND_KEEP_DAYS = 7      # 보낸 기록을 남겨 두는 날 수
P_HHMM = re.compile(r"^\s*(\d{1,2}):(\d{2})")


def hhmm(value):
    """'14:00'·'9:30~10:20' → (14, 0). 시각이 아니면 None."""
    m = P_HHMM.match(value or "")
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        return None
    return int(m.group(1)), int(m.group(2))


class RemindMixin:
    # ---- 무엇을 알릴지 ----
    def remind_items(self, day):
        """그날의 알림 거리: [{key, when(시각 또는 None), mark, text}]. 끝낸 일은 뺌."""
        iso = day.isoformat()
        out = []
        for e in queries.events_between(self.db, day, day, include_done=False):
            if e["kind"] == "deadline":
                if (e["end_date"] or e["date"]) != iso:   # 기간 마감은 끝나는 날에
                    continue
                mark = "⏰ 마감"
            else:
                if e["date"] != iso:                      # 기간 일정은 시작하는 날에
                    continue
                mark = "📅 일정"
            t = hhmm(e["time"])
            out.append({"key": f"ev:{e['id']}", "when": t, "mark": mark,
                        "text": (e.get("item_title") if e["kind"] == "deadline" and e.get("item_title") else None) or e["text"] or ""})
        for t in self.db.query("SELECT id, text, date, time FROM todos WHERE done = 0 AND date = ?", (iso,)):
            out.append({"key": f"td:{t['id']}", "when": hhmm(t["time"]), "mark": "☑ 할 일", "text": t["text"] or ""})
        out += self.remind_ai_todos(day)
        return out

    def remind_ai_todos(self, day):
        """브리핑 AI 요약의 '꼭 할 일' 중 그날 날짜인 줄 (지운 줄·내 할 일로 옮긴 줄은 뺌)."""
        res = self.db.get_meta("ai_weekly") or {}
        hidden = set(self.db.get_meta("ai_hidden", []))
        texts = [u.get("text", "") for u in (res.get("updates") or [])] + [res.get("text") or ""]
        out, seen = [], set()
        for text in texts:
            for kind, when, what, _ in ai.parse_summary(text):
                key = re.sub(r"\s+", "", f"{kind}|{when}|{what}")
                if kind != "todo" or key in hidden or key in seen or ai.row_date(when, day) != day:
                    continue
                seen.add(key)
                out.append({"key": "ai:" + hashlib.sha1(key.encode()).hexdigest()[:10], "when": None,
                            "mark": "☑ 할 일", "text": what})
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
        texts = []
        morning_key = f"am:{day.isoformat()}"
        if MORNING_AT <= cur < MORNING_UNTIL and morning_key not in sent:
            plain = [it for it in items if it["when"] is None and f"d:{it['key']}:{day}" not in sent]
            timed = [it for it in items if it["when"] is not None]
            keys = [morning_key] + [f"d:{it['key']}:{day}" for it in plain]
            if plain:
                lines = [f"🔔 오늘({fmt_day(day.isoformat(), day)}) 해야 할 일 {len(plain)}건"]
                lines += [f"{it['mark']} · {cut(self.mask(it['text']), 60)}" for it in plain[:15]]
                if len(plain) > 15:
                    lines.append(f"그 외 {len(plain) - 15}건은 업무 데스크 브리핑에서 보세요.")
                if timed:
                    lines.append(f"\n시각이 정해진 일 {len(timed)}건은 {REMIND_BEFORE}분 전에 따로 알려 드립니다.")
                texts.append("\n".join(lines))
            self.mark_reminded(keys, day)   # 보낼 것이 없어도 오늘 아침 알림은 끝난 것으로
            sent = self.reminded()
        for it in items:
            if it["when"] is None:
                continue
            start = datetime.combine(day, datetime.min.time()).replace(hour=it["when"][0], minute=it["when"][1])
            key = f"t:{it['key']}:{day}:{start:%H%M}"
            if key in sent or not (start - timedelta(minutes=REMIND_BEFORE) <= now <= start):
                continue
            left = int((start - now).total_seconds() // 60)
            texts.append(f"🔔 {'곧' if left < 1 else f'{left}분 뒤'} ({start:%H:%M}) {it['mark']}\n{cut(self.mask(it['text']), 120)}")
            self.mark_reminded([key], day)
        for text in texts:
            self.send(text)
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
