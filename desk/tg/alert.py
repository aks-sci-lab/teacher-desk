"""텔레그램 알림 틀 (텔레그램 개편 T1, 12-09 선생님이 고른 대로): 보내기·알리기 한 곳과 소리 규칙.

텔레그램은 '선생님이 자리에 없을 때 보는 창'이라, 알림마다 얼마나 급한지(단계)와 선생님이 지금 어디 있는지(때)를 보고
소리를 낼지 정함. 원칙: 급한 것은 늦어도 한 번은 반드시 울림.

- 단계: 🔴 바로(RED: 답장할 쪽지·'긴급' 쪽지·오늘 마감) / ⚪ 조용히(QUIET: 안내 쪽지·내가 시킨 일의 결과)
  / 📦 모아서(BUNDLE: 새 공문 목록·새 버전 — 모아 보내기는 T3a 에서, 그 전에는 소리 없이 바로).
- 때: 학교 안 가는 때(21시~7시·주말·공휴일·방학) → 소리 없음 / 수업 중(오늘 내 수업과 교시 시각) → 소리 없이 보내고
  수업이 끝나는 시각에 안 본 🔴 쪽지가 있으면 한 줄만 소리 / 자리에 있음(PC 를 5분 안에 만졌고 잠기지 않음) → 소리 없이 보내고
  10분 뒤에도 PC 에서 안 열었고 자리를 떴으면 '아직 안 보셨어요' 한 줄만 소리 / 자리에 없음 → 🔴 만 소리.
- 시간표·교시 시각이 없거나 그날이 시험·행사 날이면 수업 중으로 보지 않음(놓치지 않는 쪽).
- '예전처럼 받기'(meta telegram_alert_legacy): 첫 1~2주 안전장치. 켜면 모두 예전처럼 소리 나게, 다시 알림 없음.
  텔레그램에 '예전처럼 받기' / '새 방식으로 받기' 를 보내 켜고 끔.
- 사용 기록(applog, 건수만)에 단계·때·소리를 남겨 '하루 소리 4통 이하'를 잼. 쪽지 내용·이름은 남기지 않음.
- 다른 PR(모아 보내기·쪽지 카드)은 이 alert() 만 부름.
"""

import re

from .common import *  # noqa: F401,F403
from .. import replyneed, winui

RED, QUIET, BUNDLE = "red", "quiet", "bundle"
LEVEL_NAMES = {RED: "바로", QUIET: "조용히", BUNDLE: "모아서"}
DESK_IDLE = 300          # PC 를 이 초 안에 만졌으면 자리에 있음
NUDGE_AFTER = 600        # 자리에 있을 때 보낸 🔴 를 이 초 뒤에 다시 살핌
NIGHT_FROM, DAY_FROM = 21, 7   # 21시~7시는 학교 안 가는 때
ALERT_EVERY = 30         # '아직 안 보셨어요' 를 살피는 간격 (초)
NUDGE_KEEP = 30          # 다시 알림 기다리는 쪽지 수 한도
SLEPT = "😴"             # 꺼져 있던 동안 받은 명령에 다는 반응 (텔레그램이 허락한 이모지만 됨: ⏸ 은 안 됨)
# 낱말 규칙: 데스크 '답장 필요' 규칙(replyneed)에 더해 급한 말. '긴급하지 않음' 은 뺌
P_URGENT = re.compile(r"긴급(?!\s*하지\s*않|\s*하진\s*않|\s*아님)|즉시|급히|급합니다|시급|"
                      r"오늘\s*(?:오전|오후)?\s*\d{1,2}\s*시[^\n]{0,8}?까지|오늘\s*(?:중|안)으로|오늘까지|"
                      r"오늘\s*(?:오전|오후)?\s*\d{1,2}\s*(?:시|:\s*\d{2})[^\n.?!]{0,40}?(?:와\s*주|오세요|오십시오|오시기|모여\s*주|모이|참석\s*(?:해|바랍|부탁))")
P_AI_URGENT = re.compile(r"긴급\s*여부\s*[:：]\s*\**\s*긴급(?!\s*하지\s*않)")
P_MODE = re.compile(r"^(?:알림\s*)?(예전처럼|새\s*방식으로)\s*받기$")


def memo_level(db, item_id, ai_text=None, today=None):
    """쪽지 하나의 단계와 까닭 (RED, '답장'·'긴급'·'오늘 마감') 또는 (QUIET, None).
    AI 요약을 기다리지 않고 낱말 규칙으로 먼저 정함. AI 요약이 이미 있으면 '답장 필요'·'긴급'으로 올리기만 함.
    ai_text: 쓸 AI 요약 (None 이면 저장된 것, '' 이면 쓰지 않음)."""
    it = db.one("SELECT source, body, ai_summary FROM items WHERE id = ?", (item_id,))
    if not it or it["source"] != "cool":
        return BUNDLE, None
    body = it["body"] or ""
    if replyneed.rule_says(body):
        return RED, "답장"
    if P_URGENT.search(replyneed.own_text(body)):
        return RED, "긴급"
    today = today or date.today()
    if db.one("SELECT 1 FROM events WHERE item_id = ? AND kind = 'deadline' AND done = 0 "
              "AND COALESCE(end_date, date) = ?", (item_id, today.isoformat())):
        return RED, "오늘 마감"
    ai_text = (it["ai_summary"] or "") if ai_text is None else ai_text
    if replyneed.ai_says(ai_text):
        return RED, "답장"
    if P_AI_URGENT.search(ai_text):
        return RED, "긴급"
    return QUIET, None


def school_off(db, day):
    """학교 안 가는 날: 주말·공휴일, 또는 학사일정에 학년 없이 적힌 휴업·방학."""
    if day.weekday() >= 5 or holidays.holiday_name(day):
        return True
    for text in queries.school_day_events(db, day, day).get(day.isoformat(), []):
        if holidays.P_CLOSED.search(text) and not timetable.P_GRADES.search(text):   # 시간표·출석부와 같은 '쉬는 날' 낱말
            return True
    return False


def lesson_now(db, now):
    """지금 내 수업 중이면 ('class', 끝나는 시각). 시험·행사 날(학사일정 확인 필요)이면 ('exam', None), 아니면 (None, None).
    교체를 반영한 오늘 내 수업과 교시 시각(queries.my_lessons) — 수업 알림과 같은 자료. 시간표·교시 시각이 없으면 (None, None)."""
    lessons = queries.day_lessons(db, None, now.date())
    if not lessons:
        return None, None
    if any((l.get("note") or {}).get("level") == "maybe" for l in lessons):
        return "exam", None   # 일부 교시가 바뀔 수 있는 날: 모아 두지 않고 단계대로 바로 (놓치지 않는 쪽)
    for l in lessons:
        if (l.get("note") or {}).get("level") == "off" or not (l.get("start") and l.get("end")):
            continue
        start = datetime.combine(now.date(), datetime.strptime(l["start"], "%H:%M").time())
        end = datetime.combine(now.date(), datetime.strptime(l["end"], "%H:%M").time())
        if start <= now < end:
            return "class", end
    return None, None


class AlertMixin:
    # ---- 보내기 (모든 텔레그램 글·파일이 여기로) ----
    def send(self, text, chat_id=None, buttons=None, keyboard=False, silent=False, reply_to=None):
        """글 보내기. 보낸 메시지 번호(못 알면 True)를 돌려줌, 연결 전이면 False.
        silent: 소리 없이(disable_notification). reply_to: 그 메시지에 답장 모양으로 (지워졌으면 그냥 보냄)."""
        chat_id = chat_id or self.chat_id
        if not (self.token and chat_id):
            return False
        # 메뉴가 바뀐 버전으로 처음 켜졌으면 새 아래 단추 판을 단추 없는 다음 메시지에 한 번 실음 (텔레그램 개편 T5, 따로 알림 없이)
        board = not buttons and chat_id == self.chat_id and self.db.get_meta("telegram_menu_pending")
        keyboard = keyboard or bool(board)
        quiet = {"disable_notification": True} if silent else {}
        parts = chunks(text) if len(text) > TEXT_LIMIT else [text]
        if AS_IS in text:   # 원문: 나눈 조각마다 표시
            parts = [AS_IS + p for p in parts]
        for part in parts[:-1]:   # 긴 글은 줄 단위로 나눠 보내고, 단추는 마지막 조각에만
            self.api("sendMessage", {"chat_id": chat_id, "text": part[:4000], **quiet}, timeout=15)
        params = {"chat_id": chat_id, "text": parts[-1][:4000], **quiet}
        if reply_to:
            params["reply_parameters"] = {"message_id": reply_to, "allow_sending_without_reply": True}
        if buttons:
            params["reply_markup"] = {"inline_keyboard": buttons}
        elif keyboard:
            params["reply_markup"] = {"keyboard": KEYBOARD, "resize_keyboard": True,
                                      "is_persistent": True, "input_field_placeholder": "메뉴를 고르거나 명령을 입력하세요"}
        result = self.api("sendMessage", params, timeout=15)
        mid = (result.get("message_id") if isinstance(result, dict) else None) or True
        if board:
            self.db.set_meta("telegram_menu_pending", None)
        tl = self.__dict__.get("_send_tls")   # 아래 단추를 누른 그 스레드가 보낸 화면 번호 (hubs.py key_press)
        if tl is not None and getattr(tl, "on", False):
            tl.mid = mid
        return mid

    def send_file(self, chat_id, name, data, caption="", photo=False, silent=False):
        """파일 하나 보내기 (sendDocument, photo=True 면 sendPhoto, multipart). 표준 라이브러리만. 보낸 메시지 번호(못 알면 True)."""
        boundary = uuid.uuid4().hex
        parts = []
        fields_ = [("chat_id", str(chat_id)), ("caption", self.mask(caption)[:1000])]
        if silent:
            fields_.append(("disable_notification", "true"))
        for k, v in fields_:
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8"))
        quoted = urllib.parse.quote(name)
        field, method = ("photo", "sendPhoto") if photo else ("document", "sendDocument")
        parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{quoted}"; '
                      f"filename*=UTF-8''{quoted}\r\nContent-Type: application/octet-stream\r\n\r\n").encode("utf-8")
                     + data + b"\r\n")
        parts.append(f"--{boundary}--\r\n".encode())
        url = f"{self.config['telegram_api_base'].rstrip('/')}/bot{self.token}/{method}"
        req = urllib.request.Request(url, data=b"".join(parts),
                                     headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
        fields = {"ext": Path(name).suffix.lower()[:8], "kb": len(data) / 1024, "h": applog.fingerprint(data),
                  "from": applog.caller(SEND_WRAPPERS), "silent": silent or None}   # 파일 이름은 남기지 않음 (학생 이름이 들어갈 수 있음)
        with applog.timed("tg.out", method, **fields):
            with urllib.request.urlopen(req, timeout=120) as r:
                body = json.loads(r.read().decode("utf-8"))
            if not body.get("ok"):
                raise RuntimeError(body.get("description", "텔레그램 오류"))
        result = body.get("result")
        return (result.get("message_id") if isinstance(result, dict) else None) or True

    # ---- 알리기 한 곳 ----
    def presence(self):
        """(PC 를 마지막으로 만진 뒤 지난 초, 화면 잠김) — 시험에서는 바꿔 끼움.
        마지막 입력이 이 앱이 넣은 것(텔레그램으로 맡긴 쪽지를 보내며 화면 깨우기 등)이면 선생님 손이 아니므로 자리 없음으로."""
        idle, own = winui.idle_seconds(), winui.own_input_age()
        if own is not None and own <= idle + 2:
            idle = 1e9
        return idle, winui.screen_locked()

    def alert_legacy(self):
        return bool(self.db.get_meta("telegram_alert_legacy"))

    def alert_place(self, now):
        """지금 선생님이 어디 있나: ('off'|'class'|'desk'|'away', 수업이 끝나는 시각 또는 None)."""
        if now.hour >= NIGHT_FROM or now.hour < DAY_FROM or school_off(self.db, now.date()):
            return "off", None
        try:
            where, end = lesson_now(self.db, now)
        except Exception:   # 시간표가 이상해도 알림은 감
            where, end = None, None
        if where == "class":
            return "class", end
        idle, locked = self.presence()
        return ("desk" if idle < DESK_IDLE and not locked else "away"), None

    def alert(self, level, kind, text, buttons=None, item_id=None, chat_id=None, keyboard=False, why=None, now=None,
              hold=True, again=False):
        """알리기 한 곳: 단계(RED·QUIET·BUNDLE)와 지금 때를 보고 소리를 정해 보냄. 보낸 메시지 번호를 돌려줌.
        kind: 사용 기록에 남길 종류 낱말 (내용은 남기지 않음). item_id: 🔴 쪽지면 '아직 안 보셨어요' 다시 알림에 씀.
        수업 중·밤·주말이면 모아 두었다가 한 통으로 (digest.py, 모았으면 True). hold=False 는 그 자체가 한 통인 것(수업 알림 등).
        again: 연결이 끊겨 못 보냈으면 오류 대신 False, 뒤에서 다시 보냄 (resend.py)."""
        now = now or datetime.now()
        if self.alert_legacy():
            where, end, sound = "예전처럼", None, True
        else:
            where, end = self.alert_place(now)
            sound = level == RED and where == "away"
            wait = self.digest_wait(level, where, now) if hold and not keyboard and chat_id in (None, self.chat_id) else None
            if wait:
                return self.digest_add(level, kind, text, buttons, item_id, why, wait, now)
        try:
            mid = self.send(text, chat_id, buttons, keyboard=keyboard, silent=not sound)
        except (urllib.error.URLError, OSError, RuntimeError) as e:
            if again and self.resend_add(e, level, kind, text, buttons, item_id, why, now):
                return False
            raise
        applog.event("tg.alert", kind, step=LEVEL_NAMES.get(level, level), where=where, sound="소리" if sound else "조용히",
                     why=why)
        if item_id and self.digest_on:
            self.digest_forget(item_id)   # 앞서 아침 한 통에 적어 둔 같은 쪽지: 지금 간 글이 새것
            if mid and level == RED and where == "off":   # 밤·쉬는 날엔 소리 없이 갔으니 아침 한 통에서 한 번 울림
                self.digest_add(level, kind, text, buttons, item_id, why, "morning", now)
        if mid and level == RED and item_id and where in ("desk", "class"):
            due = end if where == "class" else now + timedelta(seconds=NUDGE_AFTER)
            self.nudge_add(item_id, mid if isinstance(mid, int) and mid is not True else None, due, where, now)
        return mid

    def notify_counts(self, stats, reason):
        msg = self.collect_message(stats) if reason != "telegram" else None
        if msg and self.chat_id:
            level, red_id, why = self.list_level(list(stats.get("new_ids") or []))
            self.alert(level, "새 자료 목록", msg, item_id=red_id, why=why, again=True)

    def list_level(self, ids):
        """새 자료 목록 알림의 (단계, 🔴 쪽지 id, 까닭): 목록에만 나오는(따로 원문 글이 가지 않는) 쪽지 중 급한 것이 있으면 🔴.
        없으면 📦 (모아 보내기 전까지는 소리 없이 바로)."""
        if not self.config["telegram_cool_text"] or self.config["telegram_detail"] == "counts":
            for i in ids:
                level, why = memo_level(self.db, i)
                if level == RED:
                    return RED, i, why
        return BUNDLE, None, None

    def alert_file(self, kind, name, data, caption="", photo=False):
        """쪽지 사진·그림 같은 파일 알림: 소리는 그 쪽지 글(카드)이 내므로 늘 소리 없이."""
        sound = self.alert_legacy()
        mid = self.send_file(self.chat_id, name, data, caption=caption, photo=photo, silent=not sound)
        applog.event("tg.alert", kind, step=LEVEL_NAMES[QUIET], sound="소리" if sound else "조용히")
        return mid

    # ---- '아직 안 보셨어요' (🔴 쪽지를 자리에 있을 때·수업 중에 소리 없이 보낸 뒤 한 번) ----
    def nudge_add(self, item_id, mid, due, where, now):
        with self.nudge_lock():
            waits = [n for n in self.db.get_meta("telegram_nudges") or [] if n.get("item") != item_id]
            waits.append({"item": item_id, "mid": mid, "due": due.timestamp(), "wait": where, "day": now.date().isoformat()})
            self.db.set_meta("telegram_nudges", waits[-NUDGE_KEEP:])

    def nudge_lock(self):
        lock = getattr(self, "_nudge_lock", None)
        if lock is None:
            lock = self._nudge_lock = threading.Lock()
        return lock

    def nudge_drop(self, item_id):
        """텔레그램에서 그 쪽지의 단추를 눌렀으면 본 것: 다시 알리지 않음 (아침 한 통에서도 뺌)."""
        self.digest_forget(item_id)
        with self.nudge_lock():
            waits = self.db.get_meta("telegram_nudges") or []
            left = [n for n in waits if n.get("item") != item_id]
            if len(left) != len(waits):
                self.db.set_meta("telegram_nudges", left)

    def memo_seen(self, item_id):
        """PC 에서 열었거나(읽음·끝냄·보관) 그분께 답장을 보냈으면 본 것."""
        it = self.db.one("SELECT status, body, received_at FROM items WHERE id = ?", (item_id,))
        if not it or it["status"] != "new":
            return True
        sender = self.memo_text(it["body"])[1]
        if not sender:
            return False
        sent = replyneed.last_sent_to(self.db, it["received_at"])
        name = replyneed.clean_name(sender)
        return bool(name and sent.get(name, "") >= it["received_at"])

    def nudge_tick(self, now=None):
        """기다리는 다시 알림 중 때가 된 것을 살핌. 보낸 쪽지 id 목록을 돌려줌."""
        now = now or datetime.now()
        with self.nudge_lock():
            waits = self.db.get_meta("telegram_nudges") or []
        if not waits:
            return []
        if self.alert_legacy() or not self.chat_id:
            self.db.set_meta("telegram_nudges", [])
            return []
        ts, today = now.timestamp(), now.date().isoformat()
        where, end = self.alert_place(now)
        keep, fire = [], []
        for n in waits:
            if n.get("day") != today or where == "off" or self.memo_seen(n["item"]):
                continue   # 지난날·학교 안 가는 때·이미 본 쪽지는 다시 알리지 않음
            if n["due"] > ts:
                keep.append(n)
            elif where == "desk":   # 자리에 있음: PC 에서 볼 수 있으니 10분 더 기다림
                keep.append({**n, "due": ts + NUDGE_AFTER, "wait": "desk"})
            elif where == "class":   # 이어지는 수업: 그 수업이 끝날 때
                keep.append({**n, "due": end.timestamp(), "wait": "class"})
            else:
                fire.append(n)
        if fire:
            from_class = any(n["wait"] == "class" for n in fire)
            if from_class:
                text = f"🔔 수업 중에 온 답장할 쪽지 {len(fire)}통이 있습니다." if len(fire) > 1 else "🔔 수업 중에 답장할 쪽지가 왔습니다."
            else:
                text = f"🔴 아직 안 보신 답장할 쪽지 {len(fire)}통이 있습니다." if len(fire) > 1 else "🔴 아직 안 보셨어요. 답장이 필요한 쪽지입니다."
            try:
                self.send(text, reply_to=fire[0].get("mid"))   # 소리 나게 한 번 (그 쪽지 카드에 답장 모양)
                applog.event("tg.alert", "다시 알림", step=LEVEL_NAMES[RED], where=where, sound="소리", count=len(fire))
            except (urllib.error.URLError, OSError, RuntimeError) as e:
                self.note_error(e, "다시 알림")
                keep.extend(fire)   # 인터넷이 끊겼으면 다음에 다시 (오늘 안에만)
        with self.nudge_lock():
            now_waits = self.db.get_meta("telegram_nudges") or []
            fresh = [n for n in now_waits if n not in waits]   # 살피는 동안 새로 들어온 것은 살림
            self.db.set_meta("telegram_nudges", (keep + fresh)[-NUDGE_KEEP:])
        return [n["item"] for n in fire]

    def alert_loop(self):
        """'아직 안 보셨어요'·모아 둔 한 통을 30초마다 살피고, 하루 한 번 낱말 규칙이 잘못 울린 비율을 사용 기록에 남김."""
        from ..cloudsync import paused
        checked = None
        while not self.stop_event.wait(ALERT_EVERY):
            try:
                if paused() or not self.token:
                    continue   # 다른 PC 가 쓰는 중이면 그 PC 가 알림
                self.resend_tick()   # 연결이 끊겨 못 보낸 새 쪽지·새 자료 알림
                self.nudge_tick()
                self.digest_tick()   # 수업 끝·아침·퇴근 한 통 (텔레그램 개편 T3a)
                if checked != date.today():
                    checked = date.today()
                    applog.event("tg.alert", "낱말 규칙 재기", **rule_check(self.db))
            except Exception as e:   # 알림 살피기가 죽지 않게
                self.note_error(e, "다시 알림 살피기")

    # ---- '예전처럼 받기' 스위치·꺼져 있던 동안 온 명령 ----
    def alert_mode_command(self, cid, text):
        """'예전처럼 받기'·'새 방식으로 받기' 면 바꾸고 답한 글, 아니면 None."""
        m = P_MODE.match(text)
        if not m:
            return None
        legacy = m.group(1) == "예전처럼"
        self.db.set_meta("telegram_alert_legacy", legacy)
        if legacy:
            self.db.set_meta("telegram_nudges", [])
        self.db.log(f"텔레그램 알림: {'예전처럼 모두 소리' if legacy else '새 방식(급한 것만 소리)'}")
        return self.reply(cid, "🔔 알림을 예전처럼 받습니다: 모든 알림이 소리 나게 바로 옵니다.\n돌아가려면 '새 방식으로 받기'."
                          if legacy else
                          "🔕 새 방식으로 받습니다: 답장할 쪽지·긴급·오늘 마감만 소리 나고, 나머지는 소리 없이 옵니다. "
                          "수업 중·PC 앞에 있을 때는 소리 없이 보내고, 안 보셨으면 수업이 끝날 때·10분 뒤에 한 번만 울립니다.\n"
                          "놓친 쪽지가 있으면 '예전처럼 받기'.")

    def tell_skipped(self, stale):
        """PC 가 꺼져 있던 동안 받은 명령에는 글 대신 😴 반응만. 반응을 달 수 없는 것(단추)만 글로 알림."""
        left = 0
        for u in stale:
            msg = u.get("message") or {}
            if not msg.get("message_id"):
                left += 1
                continue
            try:
                self.api("setMessageReaction", {"chat_id": self.chat_id, "message_id": msg["message_id"],
                                                "reaction": [{"type": "emoji", "emoji": SLEPT}]}, timeout=10)
            except (urllib.error.URLError, OSError, RuntimeError):
                left += 1
        applog.event("tg.in", "꺼져 있던 동안 쌓인 명령 건너뜀", "warn", count=len(stale), reacted=len(stale) - left)
        if left:
            self.alert(QUIET, "건너뜀", f"PC 가 꺼져(또는 인터넷이 끊겨) 있던 동안 받은 명령·단추 {left}개는 실행하지 않았습니다. "
                                      "필요하면 다시 보내 주세요.")
        return left


def rule_check(db, days=30, limit=500):
    """낱말 규칙이 '답장 필요'로 본 쪽지와 AI 요약의 판단을 견줘 건수만 (잘못 울린 비율 재기, 내용·이름 없음)."""
    since = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d")
    rows = db.query("SELECT body, ai_summary FROM items WHERE source = 'cool' AND received_at >= ? "
                    "ORDER BY received_at DESC LIMIT ?", (since, limit))
    out = {"memos": len(rows), "rule": 0, "ai_yes": 0, "ai_no": 0, "rule_only": 0, "ai_only": 0}
    for r in rows:
        rule = replyneed.rule_says(r["body"]) or bool(P_URGENT.search(replyneed.own_text(r["body"])))
        said = replyneed.ai_says(r["ai_summary"] or "")
        out["rule"] += rule
        if said is None:
            continue
        out["ai_yes" if said else "ai_no"] += 1
        out["rule_only"] += rule and not said    # 낱말 규칙만 울림 (잘못 울림 추정)
        out["ai_only"] += said and not rule      # AI 만 답장 필요 (낱말 규칙이 놓침)
    return out
