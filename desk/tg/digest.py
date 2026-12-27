"""텔레그램 모아 보내기 (텔레그램 개편 T3a, 선생님 12-09 정할 것 ①②③⑥ 권하는 대로): 수업 중·밤·주말에 온 알림을 '한 통'으로.

- 언제 모으나 (alert 가 digest_wait 로 물음. '예전처럼 받기'를 켰거나 desk.py 가 켜지 않았으면 안 모음):
  · 수업 중: 모든 알림 → 수업이 끝나면(쉬는 시간) 한 통. 그 안에 🔴 가 있으면 그 한 통만 소리.
  · 학교 안 가는 때(21~7시·주말·공휴일·방학): ⚪·📦 → 다음 학교 날 아침 한 통. 🔴 는 소리 없이 바로(T1) 보내고,
    아직 안 봤으면 그 아침 한 통에 한 번 더 넣어 소리 냄(12-28 점검 TG19: 급한 것은 늦어도 한 번은 울림).
  · 학교 시간에 수업 밖: 📦(새 자료 목록·새 버전) → 다음 한 통(수업이 끝날 때·퇴근 16:40), 퇴근 뒤면 아침. ⚪·🔴 는 바로(T1).
  · 시간표·교시 시각이 없거나 시험·행사 날(학사일정 '확인 필요'): 수업 중도 📦 모으기도 없음 → 단계대로 바로(놓치지 않는 쪽).
- 한 통: 줄마다 번호 단추 [1] [2] …, 누르면 그 메시지가 그 알림(쪽지 카드 등)으로 바뀌고 [← 목록]으로 돌아옴.
  새 버전은 줄과 함께 [⬆ 지금 업데이트] 단추를 그대로 붙임. 수업 알림을 켰으면 쉬는 시간 한 통에 '다음 수업' 줄(따로 안 감).
- 아침 한 통(학교 날 7:30, 늦게 켜져도 17시 전): 그날 날짜만 있는 일(다가오는 일 알림의 아침 묶음) + 오늘 수업 + 밤사이 모인 것.
  학교 안 가는 날은 보내지 않고 다음 학교 날 아침에 모아서(정할 것 ⑥).
- 모은 것은 meta telegram_digest(다시 켜져도 남음), 보낸 한 통은 meta telegram_digest_sent 에 최근 DIGEST_KEEP 통(단추 누를 때 씀).
  PC 에서 이미 연 쪽지·답장한 쪽지는 보내기 전에 뺌.
"""

from .common import *  # noqa: F401,F403
from .alert import RED, QUIET, BUNDLE, LEVEL_NAMES, school_off

MORNING_AT, MORNING_UNTIL = "07:30", "17:00"   # 아침 한 통 (늦게 켜져도 이 시각 전이면)
LEAVE_AT = "16:40"                             # 퇴근 한 통 (선생님 12-09 정할 것 ③)
DIGEST_MAX = 30          # 한 통에 담는 줄 수 한도 (넘으면 '그 밖 n건')
DIGEST_KEEP = 20         # 단추를 누를 수 있게 남겨 두는 한 통 수
NEXT_WITHIN = 20         # 수업이 끝난 뒤 이 분 안에 다음 수업이 시작하면 쉬는 시간 한 통에 '다음 수업' 줄
P_LISTED = re.compile(r"^\d+\. \[[^\]]+\] (.+?)(?: · [^·\n]+)?$", re.M)   # 새 자료 목록(collect_message)의 '1. [출처] 제목 · 보낸 사람'
MARK = {RED: "🔴", QUIET: "📨", BUNDLE: "📦"}


class DigestMixin:
    digest_on = False   # desk.py 가 켬 (시험은 모으는 시험만 켬: 실제 날짜·시각에 따라 다른 시험이 흔들리지 않게)

    # ---- 모으기 ----
    def digest_wait(self, level, where, now):
        """이 알림을 모을 곳: 'class'(수업 끝)·'bundle'(다음 한 통)·'morning'(다음 학교 날 아침) 또는 None(바로)."""
        if not self.digest_on or self.alert_legacy():
            return None
        if where == "class":
            return "class"
        if where == "off":
            return None if level == RED else "morning"
        if level == BUNDLE and self.digest_lessons(now):
            return "morning" if now.strftime("%H:%M") >= LEAVE_AT else "bundle"
        return None

    def digest_lessons(self, now):
        """오늘 수업이 있고 시험·행사 날이 아닌가 (모아 두어도 되는 날)."""
        try:
            lessons = queries.day_lessons(self.db, None, now.date())
        except Exception:
            return False
        return bool(lessons) and not any((l.get("note") or {}).get("level") == "maybe" for l in lessons)

    def digest_add(self, level, kind, text, buttons, item_id, why, wait, now):
        with self.digest_lock():
            box = self.db.get_meta("telegram_digest") or []
            box = [b for b in box if not (item_id and b.get("item") == item_id)]   # 같은 쪽지(요약이 늦게 옴)는 새 글로
            box.append({"level": level, "kind": kind, "text": text[:4000], "buttons": buttons, "item": item_id,
                        "why": why, "wait": wait, "at": now.strftime("%Y-%m-%d %H:%M"), "label": self.digest_label(item_id, text)})
            self.db.set_meta("telegram_digest", box[-DIGEST_MAX * 2:])
        applog.event("tg.alert", kind, step=LEVEL_NAMES.get(level, level), where=wait, sound="모음", why=why)
        return True

    def digest_forget(self, item_id):
        """그 쪽지를 아침 한 통에서 뺌 (텔레그램에서 단추를 눌렀거나, 더 새 글이 감). 수업 중에 모은 것은 그대로."""
        with self.digest_lock():
            box = self.db.get_meta("telegram_digest") or []
            left = [b for b in box if not (b.get("item") == item_id and b["wait"] == "morning")]
            if len(left) != len(box):
                self.db.set_meta("telegram_digest", left)

    def digest_label(self, item_id, text):
        """목록 한 줄: 쪽지면 '보낸 사람 · 제목', 아니면 글 첫 줄."""
        it = self.db.one("SELECT title, body FROM items WHERE id = ?", (item_id,)) if item_id else None
        if it and self.config["telegram_detail"] != "counts":
            sender = self.memo_text(it["body"])[1]
            return cut((f"{self.mask(sender)} · " if sender else "") + self.mask(it["title"] or ""), 50)
        text = (text or "").replace(AS_IS, "")
        titles = P_LISTED.findall(text or "")   # 새 자료 목록: '새 자료 1건' 대신 무엇이 왔는지 제목으로 (12-28 점검 TG21)
        if titles:
            first, n = text.splitlines()[0], len(titles)
            return cut(f"{first.split(' (')[0]}: {titles[0]}" + (f" 외 {n - 1}" if n > 1 else ""), 70)
        first = next((ln.strip() for ln in (text or "").splitlines() if ln.strip()), "")
        return cut(first, 50)

    def digest_lock(self):
        lock = getattr(self, "_digest_lock", None)
        if lock is None:
            lock = self._digest_lock = threading.Lock()
        return lock

    # ---- 보내기 ----
    def digest_tick(self, now=None):
        """30초마다: 때가 된 한 통을 보냄. 보낸 한 통의 줄 수 (없으면 0)."""
        if not (self.digest_on and self.chat_id):
            return 0
        now = now or datetime.now()
        box = self.db.get_meta("telegram_digest") or []
        if self.alert_legacy():   # '예전처럼 받기'를 켬: 모은 것을 지금 바로 (소리 나게)
            return self.digest_flush(now, "now", box) if box else 0
        cur, day = now.strftime("%H:%M"), now.date()
        school = not school_off(self.db, day)
        place, _ = self.alert_place(now)
        if place == "class":
            return 0
        if school and MORNING_AT <= cur < MORNING_UNTIL and self.db.get_meta("telegram_digest_morning") != day.isoformat():
            sent = self.digest_morning(now, [b for b in box if b["wait"] == "morning"])   # 수업 중에 온 것은 그 한 통으로 따로
            if sent:
                return sent
            box = self.db.get_meta("telegram_digest") or []
        if not box:
            return 0
        if any(b["wait"] == "class" for b in box):   # 수업이 끝남: 쉬는 시간 한 통 (모아 둔 📦 도 같이)
            return self.digest_flush(now, "class", [b for b in box if b["wait"] != "morning"])
        if school and cur >= LEAVE_AT:   # 퇴근 한 통: 모아 둔 📦 + 아침 한 통을 못 보낸 밤사이 것 (앱이 오후에 켜진 날)
            old = f"{day.isoformat()} {MORNING_AT}"
            due = [b for b in box if b["wait"] == "bundle" or (b["wait"] == "morning" and b["at"] < old)]
            if due:
                return self.digest_flush(now, "leave", due)
        return 0

    def digest_morning(self, now, box):
        """아침 한 통: 그날 날짜만 있는 일 + 오늘 수업 + 밤사이 모인 것. 보낼 것이 없으면 보내지 않음."""
        day = now.date()
        plain, keys = self.remind_morning(day) if self.config["telegram_remind"] else ([], [])
        head = []
        if plain:
            head.append(f"☑ 오늘 해야 할 일 {len(plain)}건")
            head += [f"  {it['mark']} · {cut(self.mask(it['text']), 60)}" for it in plain[:10]]
            if len(plain) > 10:
                head.append(f"  그 외 {len(plain) - 10}건은 업무 데스크 브리핑에서 보세요.")
        sent = self.digest_flush(now, "morning", box, head=head, lessons=bool(plain or box)) if (plain or box) else 0
        if sent or not (plain or box):
            self.db.set_meta("telegram_digest_morning", day.isoformat())
            if keys:
                self.mark_reminded(keys, day)
        return sent

    def digest_flush(self, now, reason, entries, head=(), lessons=False, tail=()):
        """모은 것을 한 통으로 보내고 통에서 뺌. 보낸 줄 수 (실패하면 통에 그대로 두고 0)."""
        taken = list(entries)   # 보내면 통에서 뺄 것 (PC 에서 본 쪽지도 같이 뺌)
        entries = [b for b in entries if not (b.get("item") and self.memo_seen(b["item"]))]
        entries.sort(key=lambda b: b["level"] != RED)   # 🔴 를 맨 위로 (그 안에서는 온 차례)
        reds = [b for b in entries if b["level"] == RED]
        extra, next_key = list(head), None
        if lessons:
            extra.append(self.digest_today_line(now))
        extra += list(tail)
        if reason == "class":
            next_key, line = self.digest_next_lesson(now)
            if line:
                extra.append(line)
        if not entries and (reason != "morning" or not head):   # 모은 것이 모두 PC 에서 본 것: 보내지 않음 (수업 알림은 따로 감)
            self.digest_take(taken, now)
            return 0
        title = {"class": f"🔔 수업 중에 온 것 {len(entries)}", "leave": f"🏁 퇴근 전 한 통 · 모아 둔 것 {len(entries)}",
                 "morning": f"🌅 {fmt_day(now.date().isoformat(), now.date())} 아침 한 통",
                 "now": f"🔔 모아 둔 것 {len(entries)}", "bell": f"🔔 모아 둔 것 {len(entries)}"}[reason]
        lines = [title]
        if reds:
            when = "밤·쉬는 날에 온 " if reason == "morning" else ""
            lines.append(f"🔴 {when}답장할 쪽지·급한 것 {len(reds)}통이 있습니다." if len(reds) > 1 else f"🔴 {when}답장할 쪽지·급한 것이 있습니다.")
        if reason == "morning" and extra:
            lines += extra
            extra = []
        shown = entries[:DIGEST_MAX]
        if shown and reason == "morning":
            lines.append(f"\n밤사이 온 것 {len(entries)}")
        lines += [f"{i}. {MARK.get(b['level'], '•')} {b['label']}" for i, b in enumerate(shown, 1)]
        if len(entries) > len(shown):
            lines.append(f"그 밖 {len(entries) - len(shown)}건은 업무 데스크 받은 자료에서 보세요.")
        lines += extra
        buttons = [[{"text": str(i), "callback_data": f"dg:{{fid}}:{i}"} for i in range(k, min(k + 8, len(shown) + 1))]
                   for k in range(1, len(shown) + 1, 8)]
        for b in shown:   # 새 버전 [⬆ 지금 업데이트] 같은 단추는 목록에도 그대로
            if b["kind"] == "새 버전" and b.get("buttons"):
                buttons += b["buttons"]
        fid = (self.db.get_meta("telegram_digest_seq") or 0) + 1
        buttons = [[dict(x, callback_data=x["callback_data"].replace("{fid}", str(fid))) for x in row] for row in buttons]
        text = "\n".join(lines)
        sound = bool(reds) and (self.alert_legacy() or self.alert_place(now)[0] != "off")
        try:
            mid = self.send(text, None, buttons or None, silent=not (sound or reason == "now"))
        except (urllib.error.URLError, OSError, RuntimeError) as e:
            self.note_error(e, "모아 보내기")
            return 0
        self.db.set_meta("telegram_digest_seq", fid)
        sent = self.db.get_meta("telegram_digest_sent") or {}
        sent[str(fid)] = {"text": text, "buttons": buttons, "entries": shown, "mid": mid if isinstance(mid, int) else None}
        self.db.set_meta("telegram_digest_sent", dict(list(sent.items())[-DIGEST_KEEP:]))
        self.digest_take(taken, now)
        if next_key:
            from .. import bell
            bell.mark_sent(self.db, now.date(), [next_key])   # 다음 수업 알림은 이 한 통에 실었음
        applog.event("tg.alert", "한 통", step=reason, sound="소리" if sound else "조용히", count=len(entries), red=len(reds))
        return len(entries) or 1

    def digest_take(self, taken, now):
        with self.digest_lock():
            box = self.db.get_meta("telegram_digest") or []
            self.db.set_meta("telegram_digest", [b for b in box if b not in taken])

    def digest_today_line(self, now):
        try:
            lessons = queries.day_lessons(self.db, None, now.date()) or []
        except Exception:
            lessons = []
        live = [l for l in lessons if (l.get("note") or {}).get("level") != "off"]
        if not live:
            return "📚 오늘 내 수업 없음"
        return f"📚 오늘 수업 {len(live)}시간: " + " · ".join(f"{l['p']}교시 {l.get('cls') or ''}".strip() for l in live)

    def digest_next_lesson(self, now):
        """쉬는 시간 한 통의 '다음 수업' 줄 (수업 알림을 켰고 곧 시작할 때만): (수업 알림 열쇠, 글) 또는 (None, None)."""
        from .. import bell
        if not (self.db.get_meta("timetable_bell") or {}).get("enabled"):
            return None, None
        try:
            lessons = queries.day_lessons(self.db, None, now.date()) or []
        except Exception:
            return None, None
        periods = self.db.get_meta("timetable_periods") or bell.DEFAULT_PERIODS
        for l in lessons:
            if (l.get("note") or {}).get("level") == "off" or not l.get("start"):
                continue
            start = datetime.combine(now.date(), datetime.strptime(l["start"], "%H:%M").time())
            if now < start <= now + timedelta(minutes=NEXT_WITHIN):
                return str(l["p"]), "▶ 다음 수업: " + bell.lesson_text(l, periods)
        return None, None

    def digest_ride(self, kind, text, reason="bell", now=None):
        """그 자체로 한 통인 알림(수업 알림·금요일 정리): 모아 둔 것이 있으면 같은 한 통 끝에 붙이고, 없으면 소리 없이 따로."""
        now = now or datetime.now()
        if self.digest_on and not self.alert_legacy() and self.alert_place(now)[0] != "class":
            box = [b for b in self.db.get_meta("telegram_digest") or [] if b["wait"] != "morning"]
            if box and self.digest_flush(now, reason, box, tail=["\n" + text]):
                return True
        return self.alert(BUNDLE, kind, text, hold=False, now=now)

    def bell_send(self, text, now=None):
        """수업 알림(desk/bell.py)."""
        return self.digest_ride("수업 알림", text, "bell", now)

    # ---- 단추: 목록 줄 누르기 ----
    def digest_button(self, cid, rest, message_id):
        """dg:<한 통 번호>:<줄 번호> — 그 줄의 알림으로 바꿔 보여 줌, 0 이면 목록으로."""
        fid, _, n = rest.partition(":")
        got = (self.db.get_meta("telegram_digest_sent") or {}).get(fid)
        if not got or not n.isdigit():
            return self.show(cid, message_id, "오래된 목록이라 열 수 없습니다. 업무 데스크 받은 자료에서 보세요.", [])
        n = int(n)
        if n == 0 or n > len(got["entries"]):
            return self.show(cid, message_id, got["text"], got["buttons"])
        b = got["entries"][n - 1]
        if b.get("item"):
            self.nudge_drop(b["item"])
        back = [[{"text": "← 목록", "callback_data": f"dg:{fid}:0"}]]
        return self.show(cid, message_id, b["text"], (b.get("buttons") or []) + back)
