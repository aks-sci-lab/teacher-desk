"""못 보낸 새 쪽지·새 자료 알림을 다시 보내기 (12-28 점검 TG17: 인터넷이 잠깐 끊긴 사이 온 쪽지는 알림이 영영 안 갔음).

- alert(..., again=True) 가 보내지 못하면 여기 통(meta telegram_resend, 다시 켜져도 남음)에 넣고, 30초마다(alert_loop) 다시 보냄.
- 다시 보낼 때의 소리·모으기는 그때의 때와 자리로 새로 정함(alert). 그사이 PC 에서 본 쪽지는 보내지 않음.
- RESEND_KEEP 시간이 지난 것은 버림. 텔레그램이 글을 거절한 것(400·403 등)은 다시 보내도 같으므로 넣지 않음.
"""

from .common import *  # noqa: F401,F403

RESEND_META = "telegram_resend"
RESEND_KEEP = 12          # 이 시간(시) 동안 다시 보내 봄
RESEND_MAX = 30
SAY_LATE = 300            # 이 초보다 늦게 가면 언제 온 것인지 적음


def worth_again(e):
    """다시 보내면 될 만한 오류인가 (인터넷 끊김·서버 오류·너무 잦음)."""
    if isinstance(e, urllib.error.HTTPError):
        return e.code == 429 or e.code >= 500
    return isinstance(e, OSError)   # URLError·시간 넘김·연결 끊김


class ResendMixin:
    def resend_add(self, e, level, kind, text, buttons, item_id, why, now):
        """보내지 못한 알림을 통에. 다시 보내도 안 될 오류면 False."""
        if not worth_again(e):
            return False
        with self.nudge_lock():
            box = [b for b in self.db.get_meta(RESEND_META) or [] if not (item_id and b.get("item") == item_id and b["kind"] == kind)]
            box.append({"level": level, "kind": kind, "text": text, "buttons": buttons, "item": item_id, "why": why, "at": now.timestamp()})
            self.db.set_meta(RESEND_META, box[-RESEND_MAX:])
        self.note_error(e, f"{kind} 알림 (30초마다 다시 보냅니다)")
        return True

    def resend_tick(self, now=None):
        """통에 있는 것을 온 차례로 다시 보냄. 하나라도 안 되면 다음에. 보낸 수."""
        box = self.db.get_meta(RESEND_META) or []
        if not (box and self.chat_id):
            return 0
        now, sent = now or datetime.now(), 0
        for b in box:
            age = now.timestamp() - b["at"]
            if age < RESEND_KEEP * 3600 and not (b.get("item") and self.memo_seen(b["item"])):
                text = b["text"]
                if age > SAY_LATE:
                    text = f"🕐 {datetime.fromtimestamp(b['at']):%H:%M}에 온 것 (연결이 끊겨 늦게 보냄)\n{text}"
                try:
                    self.alert(b["level"], b["kind"], text, buttons=b["buttons"], item_id=b["item"], why=b["why"], now=now)
                    sent += 1
                except (urllib.error.URLError, OSError, RuntimeError) as e:
                    if worth_again(e):
                        break
                    self.note_error(e, "못 보낸 알림 다시 보내기")
            with self.nudge_lock():
                self.db.set_meta(RESEND_META, [x for x in self.db.get_meta(RESEND_META) or [] if x != b])
        return sent
