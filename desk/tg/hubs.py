"""텔레그램 봇: 아래 단추 6개 화면(텔레그램 개편 T5, 선생님 12-09 정할 것 ④ '데스크와 같은 이름 6개').

- 아래 단추 판: 📋 브리핑 · 💬 메신저 · 🗓 시간표·일정 · 👥 학급 · 🔍 찾기 · ☰ 더 보기 (데스크 왼쪽 메뉴와 같은 이름).
  옛 단추 9개(📥 수신함·📅 달력·☑ 출결 …)는 휴대폰에 남아 있어도 새 화면으로 이어짐.
- 화면이 쌓이지 않게: 아래 단추를 누르면 새 화면을 맨 아래에 보내고, 바로 앞 화면과 선생님이 누른 단추 글은 지움
  (텔레그램은 48시간 안의 개인 대화 글만 지울 수 있음 — 그보다 오래된 것은 그대로 둠). 알림·브리핑 같은 내용은 지우지 않음.
- 화면 안 단추(내일 수업·진도·이번 달 통계 …)는 그 메시지를 그 자리에서 바꾸고 [← 돌아가기]로 돌아옴.
Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수

SCREEN_KEEP = 47 * 3600   # 이보다 오래된 앞 화면은 지우지 않음 (텔레그램이 48시간 뒤엔 못 지움)
# 화면 안에서 그 자리에 바꿔 보여 주는 단추 → (글을 만드는 방법 이름, 돌아갈 화면)
IN_PLACE = {"lessons": "schedule", "tomorrow": "schedule", "today": "schedule", "deadlines": "schedule", "todos": "schedule",
            "progress": "schedule", "stats": "class", "status": "more"}


class HubMixin:
    # ---- 아래 단추 누르기 ----
    def key_press(self, msg, raw, word):
        """아래 단추 판의 단추 글: 그 화면을 보내고, 앞 화면·누른 단추 글을 지움. 옛 판이면 새 판을 한 번 실어 보냄."""
        cid = msg["chat"]["id"]
        if raw in OLD_KEYS and self.db.get_meta("telegram_menu_pending"):
            self.send("🆕 아래 단추를 업무 데스크 메뉴와 같은 6개로 바꿨습니다. 예전 단추도 그대로 됩니다.", cid, keyboard=True, silent=True)
        tl = self.capture_start()
        try:
            out = self.handle_update({"message": dict(msg, text=word)})
        finally:
            mid = getattr(tl, "mid", None)
            tl.on = False
        self.screen_swap(cid, msg.get("message_id"), mid if word in SCREEN_WORDS else None)
        return out

    def capture_start(self):
        """이 스레드에서 보낸 마지막 메시지 번호를 잡아 둠 (다른 스레드의 알림은 섞이지 않게)."""
        tl = self.__dict__.get("_send_tls")
        if tl is None:
            tl = self._send_tls = threading.local()
        tl.on, tl.mid = True, None
        return tl

    def screen_swap(self, cid, key_mid, new_mid):
        """선생님이 누른 단추 글과 바로 앞 화면을 지우고, 새 화면 번호를 적어 둠. 지우지 못해도 그대로 둠."""
        old = self.db.get_meta("telegram_screen") or {}
        gone = [key_mid] if key_mid else []
        if old.get("mid") and old.get("mid") != new_mid and time.time() - (old.get("at") or 0) < SCREEN_KEEP:
            gone.append(old["mid"])   # 앞 화면(메뉴)은 하나만 남게
        left = 0
        for m in gone:
            try:
                self.api("deleteMessage", {"chat_id": cid, "message_id": m}, timeout=10)
            except (urllib.error.URLError, OSError, RuntimeError):
                left += 1   # 이미 지웠거나 48시간이 지남
        if gone and isinstance(new_mid, int) and new_mid is not True:
            self.db.log("텔레그램 아래 단추: 새 화면 하나만 남김" if not left else "텔레그램 아래 단추: 앞 화면을 못 지움")
        keep = new_mid if isinstance(new_mid, int) and new_mid is not True else None
        self.db.set_meta("telegram_screen", {"mid": keep, "at": time.time()} if keep else None)

    # ---- 화면 ----
    def hub(self, name):
        """묶음 화면의 (글, 단추). 시간표·일정·학급은 오늘 것을 먼저 보여 줌."""
        name = OLD_GROUPS.get(name, name)
        title, rows = SUBMENUS[name]
        head = [title]
        if name == "schedule":
            head.append(self.lessons_text(""))
            groups = self.free_groups()
            if groups:
                head.append(f"👥 저장한 모임 {len(groups)}개: 빈 시간 단추에서 바로 고름")
        elif name == "class":
            head.append(self.class_today_line())
        hint = GROUP_HINT.get(name)
        if hint:
            head.append(hint)
        buttons = self.menu_rows(rows) + [[{"text": "← 메뉴", "callback_data": "mn:home"}]]
        return "\n".join(head), buttons

    def class_today_line(self):
        """학급 화면 첫 줄: 오늘 조퇴·외출 인원과 학부모 확인 대기 (이름·사유 없이 건수만)."""
        s = queries.today_summary(self.db, date.today())
        early = sum(1 for p in s["passes"] if p["kind"] == "early")
        out = sum(1 for p in s["passes"] if p["kind"] == "out")
        waiting = sum(1 for p in (self.db.get_meta("telegram_pending") or {}).values() if p.get("stage") == "confirm")
        return f"🎫 오늘 조퇴 {early}명 · 외출 {out}명" + (f" · 학부모 확인 대기 {waiting}건" if waiting else "")

    def send_hub(self, cid, name):
        if OLD_GROUPS.get(name, name) == "find":
            return self.send_find(cid)
        text, buttons = self.hub(name)
        self.send(text, cid, buttons)
        return text

    def send_find(self, cid):
        """🔍 찾기: 바로 찾을 말을 받음. 문장으로 물으려면 [AI 로 답 찾기]."""
        self.dialog = {"id": secrets.token_hex(6), "kind": "search", "step": "query", "expires": time.monotonic() + DIALOG_TTL}
        text = ("🔍 찾을 말을 보내 주세요. 예: 연수 신청\n받은 쪽지·공문" + (" · 업무 폴더 파일" if folder_on(self.config) else "")
                + " 에서 AI 없이 찾습니다. 10분 안에, 그만하려면 '취소'.")
        self.send(text, cid, [[{"text": "🧠 AI 로 답 찾기 (이 PC 자료로)", "callback_data": "mn:aisearch"}]])
        return text

    def show_in_place(self, cid, action, message_id):
        """화면 안 단추: 그 메시지를 결과로 바꾸고 [← 돌아가기]. 결과가 길면 새 메시지로 (자르지 않음)."""
        text = {"lessons": lambda: self.lessons_text(""), "tomorrow": lambda: self.lessons_text("내일"),
                "progress": lambda: self.progress_text(""), "stats": self.month_stats_text,
                "today": lambda: self.answer("today"), "deadlines": lambda: self.answer("deadlines"),
                "todos": lambda: self.answer("todos"), "status": lambda: self.answer("status")}[action]()
        back = IN_PLACE[action]
        buttons = [[{"text": f"← {SUBMENUS[back][0]}", "callback_data": f"mn:g:{back}"}]]
        if len(text) > TEXT_LIMIT or message_id is None:
            for part in chunks(text):
                self.send(part, cid)
            return text
        return self.show(cid, message_id, text, buttons)

    # ---- 빈 시간: 저장한 모임을 단추로 ----
    def free_groups(self):
        from .. import ttgroups
        try:
            return ttgroups.load(self.db)[:8]
        except Exception:
            return []

    def free_menu(self, cid, message_id):
        """[👥 빈 시간]: 저장한 모임이 있으면 단추로 고르고, 이름을 보내도 됨 (모임이 없으면 예전처럼 이름을 물음)."""
        groups = self.free_groups()
        if not groups:
            return self.begin_dialog(cid, "freenames")
        self.dialog = {"id": secrets.token_hex(6), "kind": "freenames", "step": "question", "expires": time.monotonic() + DIALOG_TTL}
        rows = [[{"text": f"👥 {cut(g['name'], 20)}", "callback_data": f"mn:fg:{i}"}] for i, g in enumerate(groups)]
        rows.append([{"text": "← 시간표·일정", "callback_data": "mn:g:schedule"}])
        return self.show(cid, message_id, "👥 같이 비는 시간 — 모임을 누르거나 선생님 이름을 보내세요.\n예: 김철수 이영희 (다음 주는 끝에 '다음주')", rows)

    def free_group_pick(self, cid, idx):
        groups = self.free_groups()
        if not (idx.isdigit() and int(idx) < len(groups)):
            return self.reply(cid, "모임 목록이 바뀌었습니다. 시간표·일정에서 다시 눌러 주세요.")
        self.dialog = None
        return self.handle_update({"message": {"chat": {"id": cid, "type": "private"}, "text": "빈 시간 " + groups[int(idx)]["name"]}})

    # ---- 도움말 ----
    def send_help(self, cid, message_id=None):
        """도움말은 한 화면(이렇게 말해 보세요 8줄) + [📖 자세히] 를 누르면 전체."""
        more = [[{"text": "📖 자세히 (전체 명령)", "callback_data": "mn:helpall"}]]
        if message_id is not None:
            return self.show(cid, message_id, HELP_SHORT, more)
        self.send(HELP_SHORT, cid, more)
        return HELP_SHORT

    def help_all(self, cid, message_id):
        return self.show(cid, message_id, HELP, [[{"text": "← 짧게 보기", "callback_data": "mn:helpshort"}]])
