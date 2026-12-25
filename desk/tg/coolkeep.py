"""텔레그램 봇: 화면 잠금 중에 맡긴 쪽지가 앱이 다시 켜져도 사라지지 않게 (2026-12-24 기능 검증 T1).

- 예전: 대기 쪽지(cool_queue)가 메모리에만 있어, 업데이트·재부팅으로 앱이 다시 켜지면 쪽지도 알림도 말없이 없어졌음.
- 지금: 대기가 바뀔 때마다 이 PC 의 DB(meta)에 적어 둠. 다시 켜졌을 때 남아 있는 것은 **저절로 보내지 않음**
  (언제 켜질지 몰라 뒤늦게 가면 곤란함) → '못 보낸 쪽지' 로 알리고 [보내기]·[버리기] 를 누르게 함.
- 보내던 순간에 꺼진 것은 갔을 수도 있어, 보낸 쪽지함부터 보라고 알림.
Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .common import *  # noqa: F401,F403
from .alert import RED   # 알리기 한 곳 (텔레그램 개편 T1)

META = "telegram_cool_waiting"
FIELDS = ("id", "cid", "person", "title", "body", "day", "at", "sending", "told")
LEFT_DAYS = 7   # 알린 뒤 이만큼 지나도록 누르지 않은 것은 다음에 켤 때 지움


class CoolKeepMixin:
    def cool_keep_setup(self):
        """켤 때 한 번: 지난번에 못 보내고 남은 쪽지를 읽어 둠."""
        rows = self.db.get_meta(META) or []
        old = (date.today() - timedelta(days=LEFT_DAYS)).isoformat()
        self.cool_left = [r for r in rows if not (r.get("told") and r["day"] < old)]
        self.cool_kept = None   # 마지막으로 적은 것 (처음엔 모름)

    def cool_keep(self):
        """지금 대기 쪽지와 못 보낸 쪽지를 DB 에 적음 (바뀐 때만)."""
        with self.cool_queue_lock:
            rows = [{k: q[k] for k in FIELDS if k in q} for q in self.cool_left + self.cool_queue]
            if rows != self.cool_kept:
                self.db.set_meta(META, rows)
                self.cool_kept = rows

    def tell_cool_left(self):
        """아직 안 알린 '못 보낸 쪽지' 를 알림 (인터넷이 아직 안 되면 다음에 다시)."""
        for q in list(self.cool_left):
            if q.get("told") or not self.chat_id:
                continue
            if q["cid"] != self.chat_id:   # 그사이 연결한 채팅이 바뀜: 다른 곳으로 보내지 않음
                self._left_drop(q)
                continue
            body = q["body"] if len(q["body"]) <= COOL_PREVIEW else q["body"][:COOL_PREVIEW] + f"… (모두 {len(q['body']):,}자)"
            head = ("쪽지를 보내던 중에 업무 데스크가 꺼졌습니다. 이미 갔을 수도 있으니 쿨메신저 보낸 쪽지함을 먼저 확인하세요."
                    if q.get("sending") else "맡기신 쪽지를 보내기 전에 업무 데스크가 다시 켜져, 아직 보내지 않았습니다.")
            text = (f"📭 못 보낸 쪽지가 있습니다 ({cut(q['day'][5:].replace('-', '/'), 5)} {q['at']})\n{head}\n\n"
                    f"받는 사람: {self.mask(q['person']['name'])} ({self.mask(q['person']['dept'])})\n"
                    f"제목: {self.mask(q['title']) or '(없음)'}\n\n{self.mask(body)}\n\n[보내기]를 누르셔야 보냅니다.")
            try:
                self.alert(RED, "못 보낸 쪽지", text, chat_id=q["cid"],   # 맡긴 일이 안 됨: 급한 것 (텔레그램 개편 T1)
                           buttons=[[{"text": "📨 보내기", "callback_data": f"cq:{q['id']}:s"},
                                     {"text": "🗑 버리기", "callback_data": f"cq:{q['id']}"}]])
            except Exception as e:
                self.note_error(e, "못 보낸 쪽지 알림")
                return
            q["told"] = True
            self.cool_keep()

    def _left_drop(self, q):
        with self.cool_queue_lock:
            if q in self.cool_left:
                self.cool_left.remove(q)
        self.cool_keep()

    def cool_wait_button(self, cid, rest, message_id):
        """대기 쪽지의 [✖ 대기 취소], 못 보낸 쪽지의 [📨 보내기]·[🗑 버리기]."""
        qid, _, action = rest.partition(":")
        with self.cool_queue_lock:
            q = next((x for x in self.cool_left if x["id"] == qid), None)
            busy = bool(q and q.get("going"))
            if q and action == "s":
                q["going"] = True   # 두 번 눌러 두 번 보내지 않음
        if not q:
            return self.cancel_cool_queue(cid, qid, message_id)
        if busy:
            return self.show(cid, message_id, "지금 보내는 중입니다. 잠시 뒤 결과를 알려 드립니다.", [])
        if action != "s":
            self._left_drop(q)
            return self.show(cid, message_id, "못 보낸 쪽지를 버렸습니다. 보낸 것은 없습니다.", [])
        self.show(cid, message_id, f"⏳ {self.mask(q['person']['name'])}({self.mask(q['person']['dept'])}) 에게 보내는 중…", [])
        if self.sync:
            return self._left_send(cid, q)
        self.background(self._left_send, (cid, q), "telegram-coolsend")
        return "보내는 중"

    def _left_send(self, cid, q):
        q["sending"], q["told"] = True, False   # 보내다 또 꺼지면 다음에 켤 때 다시 알림
        self.cool_keep()
        try:
            return self._cool_send(cid, q["person"], q)
        finally:
            self._left_drop(q)
