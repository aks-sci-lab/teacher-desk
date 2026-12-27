"""텔레그램 봇: 텔레그램에서 쿨메신저 쪽지·답장·첨부 보내기 (창 조작, 잠금 중 대기).

Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수
from .alert import RED, QUIET   # 알리기 한 곳 (텔레그램 개편 T1)


class CoolMixin:
    @staticmethod
    def cool_words(text):
        """'쪽지 이름 내용'·'답장 3 내용' 모양이면 맞은 결과, 아니면 None. 받는 사람 자리가 이름이 아닌 말이면 None."""
        m = P_COOL_REPLY.match(text)
        if m:
            return m
        m = P_COOL_MEMO.match(text)
        if m and not text.startswith("/") and P_NOT_NAME.fullmatch(m.group(1)):
            return None   # '쪽지 보내는 방법 알려줘' 는 쪽지가 아님
        return m

    def begin_cool(self, cid, m):
        if m.re is P_COOL_REPLY:
            return self.begin_cool_reply(cid, int(m.group(1) or m.group(2)), m.group(3))
        return self.begin_cool_memo(cid, m.group(1), m.group(2))

    def offer_cool_or_ai(self, cid, text):
        """쪽지처럼 시작하지만 내용이 묻는 말이면 먼저 물음. 고르기 전에는 쿨메신저 창을 건드리지 않음."""
        request_id = secrets.token_hex(6)
        self.choice_requests[request_id] = {"chat_id": cid, "text": text}
        while len(self.choice_requests) > 10:
            del self.choice_requests[next(iter(self.choice_requests))]
        options = [[("📨 쪽지로 준비", "cool")], [("🤖 이 내용으로 AI 검색", "ai"), ("🔍 AI 없이 자료 검색", "search")]]
        buttons = [[{"text": label, "callback_data": f"choice:{request_id}:{action}"}
                    for label, action in row] for row in options]
        message = ("쿨메신저 쪽지로 보낼 글인가요, 아니면 질문인가요?\n"
                   "[쪽지로 준비]를 누르면 받는 사람·내용을 보여 드리고, 실제로 보내는 것은 그다음 [보내기]를 눌러야 합니다.")
        self.send(message, cid, buttons)
        return message

    # ---- 쿨메신저 쪽지 보내기 (0.6.5) ----
    def begin_cool_memo(self, cid, name, body, title=None, reply_to=None):
        """받는 사람을 조직도에서 찾아 확인 글 + [보내기] 단추. 보내기는 단추를 누른 뒤에만."""
        if not self.config["telegram_cool_send"]:
            return self.reply(cid, "쿨메신저 보내기가 꺼져 있습니다. 업무 데스크 ⚙ 설정 → 텔레그램에서 켤 수 있습니다.")
        body = (body or "").strip()
        if len(body) > coolsend.BODY_LIMIT:
            return self.reply(cid, f"내용이 너무 깁니다 ({coolsend.BODY_LIMIT:,}자까지).")
        try:
            people = coolsend.find_people(name, ui=self.cool_ui)
        except coolsend.SendError as e:
            return self.reply(cid, f"⚠ {e}")
        except Exception as e:   # 창 읽기 실패는 이름 없이 종류만
            applog.exception("telegram", "쿨메신저 조직도 읽기 실패", e)
            self.db.log(f"쿨메신저 조직도 읽기 실패: {type(e).__name__}", "warn")
            return self.reply(cid, "⚠ 쿨메신저 조직도를 읽지 못했습니다. 쿨메신저가 켜져 있는지 확인해 주세요.")
        shown = self.mask(coolsend.clean_name(name) or name)
        if not people:
            return self.reply(cid, f"쿨메신저 조직도에서 '{shown}' 을(를) 찾지 못했습니다. 조직도에 보이는 이름 그대로 보내 주세요.")
        if title is None:
            title = cut(body.splitlines()[0], 40)
        self.dialog = {"id": secrets.token_hex(6), "kind": "cool", "people": people, "title": title, "body": body,
                       "reply_to": reply_to, "expires": time.monotonic() + DIALOG_TTL}
        text, buttons = self.cool_view(self.dialog)
        self.send(text, cid, buttons)
        return text

    def begin_cool_reply(self, cid, n, body):
        item_id = self.ref_item(n)
        if not item_id:
            return self.reply(cid, f"{n}번 자료가 없습니다. 브리핑이나 검색을 먼저 보내세요.")
        return self.begin_cool_reply_item(cid, item_id, body, label=f"{n}번")

    def cool_reply_target(self, item_id, label=None):
        """답장할 쪽지와 보낸 사람 → (자료, 보낸 사람, None) 또는 (None, None, 안내 글). label 은 '3번' 처럼 (단추면 없음)."""
        it = self.db.one("SELECT id, source, title, body FROM items WHERE id = ?", (item_id,))
        if not it:
            return None, None, (f"{label} 자료가 없습니다. 브리핑이나 검색을 먼저 보내세요." if label else
                                "없는 자료입니다 (지워졌을 수 있음).")
        if it["source"] != "cool":
            return None, None, f"{label or '이 자료'}은 쿨메신저로 받은 쪽지가 아니라 답장할 수 없습니다."
        sender = self.memo_text(it["body"])[1]   # '민서현(민서현)' → '민서현'
        if not sender:
            return None, None, f"{label + ' ' if label else '이 '}쪽지의 보낸 사람을 알 수 없습니다. '쪽지 이름 내용' 으로 보내 주세요."
        return it, sender, None

    def begin_cool_reply_item(self, cid, item_id, body, label=None):
        it, sender, error = self.cool_reply_target(item_id, label)
        if error:
            return self.reply(cid, error)
        return self.begin_cool_memo(cid, sender, body, title=coolsend.reply_title(it["title"]), reply_to=item_id)

    def cool_reply_buttons(self, it):
        """쿨메신저 쪽지 원문·요약 글 아래의 [↩ 답장] 단추 (0.6.9, 쪽지 보내기를 켠 경우만, 보낸 사람을 아는 쪽지만)."""
        if not (self.config["telegram_cool_send"] and it["source"] == "cool" and P_COOL_SENDER.search(it["body"] or "")):
            return None
        return [[{"text": "↩ 답장 보내기", "callback_data": f"rp:{it['id']}"}]]

    def ask_cool_reply(self, cid, item_id):
        """[답장] 단추: 받는 사람·제목을 보여 주고 답장 내용을 받음. 내용을 받으면 '답장 n 내용' 과 같은 확인([보내기]) 단계로."""
        if not self.config["telegram_cool_send"]:
            return self.reply(cid, "쿨메신저 보내기가 꺼져 있습니다. 업무 데스크 ⚙ 설정 → 텔레그램에서 켤 수 있습니다.")
        it, sender, error = self.cool_reply_target(item_id)
        if error:
            return self.reply(cid, error)
        self.dialog = {"id": secrets.token_hex(6), "kind": "coolreply", "step": "body", "item_id": item_id,
                       "expires": time.monotonic() + DIALOG_TTL}
        who = self.mask(coolsend.clean_name(sender) or sender)
        text = (f"↩ {who} 님께 보낼 답장 내용을 보내세요.\n제목: {self.mask(coolsend.reply_title(it['title']))}\n"
                "보낸 글은 바로 나가지 않고, 받는 사람·내용을 한 번 더 보여 드린 뒤 [보내기]를 눌러야 나갑니다.\n"
                "10분 안에 입력하세요. 그만하려면 '취소'.")
        self.send(text, cid, keyboard=True)
        return text

    def begin_cool_attach(self, cid, item_id, pdf=False):
        """쿨메신저 쪽지의 첨부를 이 PC 의 쿨메신저가 받게 하고(메시지관리함 → 모든파일 저장) 받은 파일을 보냄.
        선생님이 '첨부 n'·'파일 n' 으로 달라고 할 때만 (원본 파일은 달라고 할 때만, 0.6.5).
        pdf: [📄 첨부 PDF] 단추·'PDF n' — 받은 hwp·hwpx·xlsx 는 이 PC 의 한글·엑셀로 PDF 로 바꿔 보냄 (0.6.17)."""
        if not self.config["telegram_cool_send"]:
            return self.reply(cid, "쿨메신저 창 조작이 꺼져 있습니다. 업무 데스크 ⚙ 설정 → 텔레그램에서 켤 수 있습니다.")
        it = self.db.one("SELECT id, source, title, body, received_at FROM items WHERE id = ?", (item_id,))
        if not it or it["source"] != "cool":
            return self.reply(cid, "쿨메신저로 받은 쪽지만 첨부를 받을 수 있습니다.")
        # 쿨메신저 창을 띄우기 전에 (12-28 점검 TG6). 파일 이름 줄이 없는 옛 쪽지는 글에 '첨부·붙임' 이 있으면 찾아봄
        if not coolmsg.files_in_text(it["body"]) and not re.search(r"첨부|붙임", it["title"] + (it["body"] or "")):
            return self.reply(cid, "이 쪽지에는 첨부 파일이 없습니다.")
        m = P_COOL_SENDER.search(it["body"] or "")
        note = ""
        if item_id not in self.cool_read_warned:   # 쪽지마다 한 번만 (0.6.109 선생님 "쿨메신저 직접 봐야 읽음")
            self.cool_read_warned.add(item_id)
            note = "\nℹ " + COOL_READ_NOTE
        self.reply(cid, "⏳ 쿨메신저에서 첨부 파일을 받는 중" + (" (받은 뒤 PDF 로 바꿉니다)" if pdf else "")
                   + "… (PC 의 쿨메신저 창이 잠깐 앞으로 나옵니다)" + note)
        args = (cid, it, m.group(1) if m else "", pdf)
        if self.sync:
            return self._cool_attach(*args)
        self.background(self._cool_attach, args, "telegram-coolattach", action="upload_document")
        return "받는 중"

    def _cool_attach(self, cid, it, sender, pdf=False):
        renamed = {}
        try:
            files = coolsend.fetch_attachments(it["title"], it["received_at"], sender, ui=self.cool_attach_ui,
                                               log=self.db.log, names=coolmsg.files_in_text(it["body"]),
                                               renamed=renamed)
        except coolsend.SendError as e:
            return self.reply(cid, f"⚠ 첨부를 받지 못했습니다: {e}")
        except Exception as e:
            applog.exception("telegram", "쿨메신저 첨부 받기", e)
            self.db.log(f"쿨메신저 첨부 받기 오류: {type(e).__name__}", "warn")
            return self.reply(cid, "⚠ 첨부를 받는 중 오류가 나서 멈췄습니다. PC 의 쿨메신저 창을 확인해 주세요.")
        files, where = self.sort_attachments(files, it)
        sent, big, notes = [], [], []
        for p in files:
            try:
                if p.stat().st_size > FILE_LIMIT:
                    big.append(p.name)
                    continue
                if pdf and p.suffix.lower() in preview.EXTENSIONS:
                    try:
                        self.send_file(cid, Path(p.name).stem + ".pdf", self.to_pdf(p), caption=it["title"][:200])
                        sent.append(p.name)
                        continue
                    except preview.PreviewError as e:   # 바꾸지 못하면 원본이라도
                        notes.append(f"{p.suffix.lower()} 파일은 PDF 로 바꾸지 못해 원본으로 보냈습니다 ({e})")
                self.send_file(cid, p.name, p.read_bytes(), caption=it["title"][:200])
                sent.append(p.name)
            except OSError:
                big.append(p.name)
        text = f"📎 첨부 {len(sent)}개를 보냈습니다." + (f" {len(big)}개는 너무 크거나 읽지 못해 PC 의 쿨메신저 저장 폴더에만 있습니다." if big else "")
        if renamed:   # 저장 폴더에 같은 이름이 있어 새 파일에 오늘 날짜를 붙임 (선생님 요청 2026-11-23)
            text += "\n💾 PC 에 같은 이름의 파일이 있어 새로 받은 파일은 다른 이름으로 저장했습니다: " + ", ".join(
                f"{a.name} → {b.name}" for a, b in renamed.items())
        if notes:
            text += "\n" + "\n".join(dict.fromkeys(notes))
        return self.reply(cid, text + where)

    def sort_attachments(self, files, it):
        """0.6.36 받은 첨부를 업무 폴더/학년도/분류 로 옮기고 (새 경로들, '📁 저장 위치' 글)."""
        if not self.attach_filer or not files:
            return files, ""
        try:
            item = self.db.one("SELECT id, title, ai_summary FROM items WHERE id = ?", (it["id"],))
            recs = self.attach_filer.file(files, item)
        except Exception as e:   # 분류가 안 돼도 받은 파일은 그대로 보냄
            self.note_error(e, "첨부 분류")
            return files, ""
        if not recs:
            return files, ""
        moved = {Path(r["src"]): Path(r["path"]) for r in recs}
        lines = [f"  {self.mask(r['where'])}" + (f" ({r['how']})" if r["how"] in ("AI", "비슷한 파일", "새 폴더", "받은 파일") else "")
                 + (f" (정리 기다림 → {self.mask(r['wait_for'])})" if r.get("wait_for") else "") for r in recs]
        text = "\n📁 업무 폴더에 분류해 두었습니다:\n" + "\n".join(lines)
        waiting = sum(1 for r in recs if r.get("wait_for"))
        if waiting:   # F1: AI 가 고른 자리는 선생님이 승인해야 옮김 (정할 것 ④)
            text += f"\n🕒 정리 기다리는 파일 {waiting}개 — 비슷한 파일·AI 로만 고른 자리와 아직 없는 폴더(새로 만들지 물어봄)는 앱 📂 업무 폴더 창 [🧹 정리] 에서 [옮기기]를 눌러야 옮깁니다."
        return [moved.get(Path(p), p) for p in files], text

    def cool_view(self, dialog):
        people = dialog["people"]
        body = dialog["body"]
        preview = body if len(body) <= COOL_PREVIEW else body[:COOL_PREVIEW] + f"… (모두 {len(body):,}자)"
        who = self.mask(people[0]["name"])
        lines = ["📨 쿨메신저 " + ("답장" if dialog.get("reply_to") else "새 쪽지") + " — 보내기 전에 확인하세요",
                 f"받는 사람: {who}" + (f" ({self.mask(people[0]['dept'])})" if len(people) == 1 else ""),
                 f"제목: {self.mask(dialog['title']) or '(없음)'}", "", self.mask(preview), ""]
        if len(people) > 1:
            lines.append(f"조직도에 '{who}' 이(가) {len(people)}명 있습니다. 부서를 골라 누르면 바로 보냅니다.")
            buttons = [[{"text": f"📨 {self.mask(p['dept'])}"[:60], "callback_data": f"cs:{dialog['id']}:{i}"}]
                       for i, p in enumerate(people[:8])]
        else:
            lines.append("[보내기]를 누르면 이 PC 의 쿨메신저 창이 잠깐 앞으로 나오며 보냅니다. 열려 있던 쪽지 창은 닫습니다.")
            buttons = [[{"text": "📨 보내기", "callback_data": f"cs:{dialog['id']}:0"}]]
        if self.cool_locked():
            lines.append("🔒 지금 PC 화면이 잠겨 있습니다. 누르면 잠긴 채로 보내 보고, 안 되면 대기했다가 잠금이 풀리면 보냅니다.")
        buttons.append([{"text": "✖ 취소", "callback_data": f"cs:{dialog['id']}:x"}])
        return "\n".join(lines), buttons

    def cool_button(self, cid, dialog_id, action, message_id):
        dialog = self.dialog
        if not dialog or dialog.get("kind") != "cool" or dialog["id"] != dialog_id:
            return self.show(cid, message_id, "이미 처리했거나 오래된 쪽지입니다. 다시 보내 주세요.", [])
        self.dialog = None   # 두 번 눌러 두 번 보내지 않음
        if action == "x":
            return self.show(cid, message_id, "쪽지 보내기를 취소했습니다. 보낸 것은 없습니다.", [])
        if time.monotonic() > dialog["expires"]:
            return self.show(cid, message_id, "확인 시간이 10분을 넘었습니다. 다시 보내 주세요.", [])
        if action == "r" and dialog.get("restart"):   # 0.6.125 [🔄 쿨메신저 다시 켜고 보내기]
            person = dialog["people"][0]
            self.show(cid, message_id, "⏳ PC 의 쿨메신저를 접근성 옵션으로 다시 켜는 중… (1~2분, 다 켜지면 이 쪽지를 보냅니다)", [])
            if self.sync:
                return self._cool_restart_send(cid, person, dialog)
            self.background(self._cool_restart_send, (cid, person, dialog), "telegram-coolrestart")
            return "다시 켜는 중"
        if not action.isdigit() or int(action) >= len(dialog["people"]):
            return self.show(cid, message_id, "알 수 없는 선택입니다. 다시 보내 주세요.", [])
        person = dialog["people"][int(action)]
        self.show(cid, message_id, f"⏳ {self.mask(person['name'])}({self.mask(person['dept'])}) 에게 보내는 중…", [])
        if self.sync:
            return self._cool_send(cid, person, dialog)
        self.background(self._cool_send, (cid, person, dialog), "telegram-coolsend")
        return "보내는 중"

    def _cool_send(self, cid, person, dialog, retried=False):
        try:
            text = coolsend.send(person, dialog["title"], dialog["body"], ui=self.cool_ui, log=self.db.log)
        except coolsend.Locked:   # 아무것도 누르지 않았음 → 잠금이 풀리면 보냄 (0.6.28)
            return self.queue_cool(cid, person, dialog)
        except coolsend.Away:     # 창을 앞으로 못 올림(아무것도 누르지 않음) → 1분마다 다시
            return self.queue_cool(cid, person, dialog, away=True)
        except coolsend.A11yOff as e:   # 0.6.125 쿨메신저가 접근성 옵션 없이 켜짐 (보낸 것 없음)
            if not retried:   # 0.6.173 선생님 "단추를 누르지 않아도 되게": 묻지 않고 옵션을 붙여 다시 켠 뒤 이어서 보냄
                self.reply(cid, "🔄 PC 의 쿨메신저를 접근성 옵션으로 다시 켜는 중입니다(1~2분). 켜지면 이어서 보냅니다.")
                return self._cool_restart_send(cid, person, dialog)
            text = f"⚠ 쿨메신저를 다시 켰지만 아직 본문에 글을 넣지 못했습니다. 보낸 것은 없습니다. ({type(e).__name__})"
        except coolsend.SendError as e:
            text = f"⚠ 보내지 못했습니다: {e}"
            if e.left_open:
                text += "\n(쓰던 쪽지 창은 PC 에 열어 두었습니다. 보내지는 않았습니다.)"
        except Exception as e:
            applog.exception("telegram", "쿨메신저 쪽지 보내기", e)
            self.db.log(f"쿨메신저 쪽지 보내기 오류: {type(e).__name__}", "warn")
            text = "⚠ 보내는 중 오류가 나서 멈췄습니다. PC 의 쿨메신저 창을 확인해 주세요."
        self.reply(cid, text)
        return text

    # ---- 쿨메신저가 접근성 옵션 없이 켜졌을 때: 다시 켜고 보내기 (0.6.125, 0.6.173 부터 묻지 않고 바로) ----
    def _cool_restart_send(self, cid, person, dialog):
        try:
            ok, message = (self.cool_restart or coolpower.restart_with_a11y)()
        except Exception as e:
            applog.exception("telegram", "쿨메신저 다시 켜기", e)
            ok, message = False, f"쿨메신저를 다시 켜는 중 오류가 나서 멈췄습니다 ({type(e).__name__}). PC 의 쿨메신저를 확인해 주세요."
        self.db.log(f"쿨메신저 다시 켜기(접근성 옵션, 텔레그램): {message}", "info" if ok else "warn")
        if not ok:
            text = f"⚠ {message}\n쪽지는 보내지 않았습니다."
            self.reply(cid, text)
            return text
        self.reply(cid, f"{message} 이어서 쪽지를 보냅니다…")
        return self._cool_send(cid, person, dialog, retried=True)

    # ---- 화면 잠금 중 쪽지: 보낼 대기 (0.6.28, 선생님 결정 2026-11-27) ----
    def cool_locked(self):
        try:
            return bool((self.cool_ui or coolsend.WinUI()).is_locked())
        except Exception:
            return False

    def queue_cool(self, cid, person, dialog, away=False):
        """잠금 때문에 시작하지 못한 쪽지를 대기로. 잠금이 풀리고 선생님 손이 잠깐 쉬면 보냄, 오늘이 지나면 버림."""
        today = date.today().isoformat()
        with self.cool_queue_lock:
            if len([q for q in self.cool_queue if q["day"] == today]) >= COOL_QUEUE_LIMIT:
                text = (f"⚠ PC 화면이 잠겨 있고 보낼 대기 쪽지가 이미 {COOL_QUEUE_LIMIT}통이라 더 받지 않았습니다. "
                        "잠금이 풀린 뒤 다시 보내 주세요.")
                self.reply(cid, text)
                return text
            q = {"id": secrets.token_hex(6), "cid": cid, "person": person, "title": dialog["title"],
                 "body": dialog["body"], "day": today, "at": datetime.now().strftime("%H:%M"), "sending": False,
                 "tries": 1 if away else 0, "retry_at": time.monotonic() + (COOL_AWAY_RETRY if away else 0)}
            self.cool_queue.append(q)
            n = len(self.cool_queue)
        self.cool_keep()   # 앱이 다시 켜져도 사라지지 않게 (coolkeep.py)
        self.db.log("쿨메신저 쪽지를 보낼 대기로 두었습니다 (" + ("창을 앞으로 못 올림" if away else "PC 화면 잠금") + ")")
        if away:
            text = ("🕒 PC 의 쿨메신저 창을 앞으로 가져오지 못해(모니터가 꺼졌거나 다른 창이 막는 중일 수 있음) 아직 보내지 않고 "
                    f"대기해 두었습니다.\n1분마다 다시 해 보고({COOL_AWAY_TRIES}번까지) 보내면 알려 드립니다.")
        else:
            text = ("🔒 PC 화면이 잠겨 있어 쪽지 본문을 넣지 못했습니다. 보내지 않고 대기해 두었습니다.\n"
                    "PC 의 잠금이 풀리면(잠금을 풀고 잠깐 마우스·키보드를 쉬면) 자동으로 보내고 알려 드립니다.")
        text += " 오늘 안에 보내지 못하면 버립니다." + (f"\n(보낼 대기 {n}통)" if n > 1 else "")
        self.send(text, cid, [[{"text": "✖ 대기 취소", "callback_data": f"cq:{q['id']}"}]])
        self.start_cool_queue()
        return text

    def cancel_cool_queue(self, cid, qid, message_id):
        with self.cool_queue_lock:
            q = next((q for q in self.cool_queue if q["id"] == qid), None)
            if q and not q["sending"]:
                self.cool_queue.remove(q)
        self.cool_keep()
        if not q:
            return self.show(cid, message_id, "이미 보냈거나 버린 대기 쪽지입니다.", [])
        if q["sending"]:
            return self.show(cid, message_id, "지금 보내는 중이라 취소하지 못했습니다. 잠시 뒤 결과를 알려 드립니다.", [])
        return self.show(cid, message_id, "대기해 둔 쪽지를 취소했습니다. 보낸 것은 없습니다.", [])

    def start_cool_queue(self):
        if self.sync:   # 시험은 flush_cool_queue 를 직접 부름
            return
        with self.cool_queue_lock:
            if self.cool_queue_thread and self.cool_queue_thread.is_alive():
                return
            self.cool_queue_thread = threading.Thread(target=self._cool_queue_loop, name="telegram-coolqueue", daemon=True)
            self.cool_queue_thread.start()

    def _cool_queue_loop(self):
        while not self.stop_event.wait(COOL_QUEUE_EVERY):
            try:
                self.flush_cool_queue()
            except Exception as e:
                applog.exception("telegram", "대기 쪽지 보내기", e)
            with self.cool_queue_lock:   # 대기가 비었으면 끝 (더하는 쪽과 같은 잠금 안에서 보고 끝내야 빠뜨리지 않음)
                if not self.cool_queue:
                    self.cool_queue_thread = None
                    return

    def flush_cool_queue(self):
        try:
            return self._flush_cool_queue()
        finally:
            self.cool_keep()

    def _flush_cool_queue(self):
        """보낼 수 있으면(잠금 풀림·선생님 손이 쉼) 대기 쪽지 한 통을 보냄. 오늘이 지난 대기는 버리고 알림. 남은 통수."""
        today = date.today().isoformat()
        with self.cool_queue_lock:
            old = [q for q in self.cool_queue if q["day"] != today and not q["sending"]]
            for q in old:
                self.cool_queue.remove(q)
        for q in old:
            self.alert(RED, "대기 쪽지 버림", f"🗑 {q['at']} 에 대기해 둔 쪽지({self.mask(q['person']['name'])} 님께)는 그날 안에 "
                       "PC 잠금이 풀리지 않아 보내지 않고 버렸습니다. 필요하면 다시 보내 주세요.", chat_id=q["cid"])
        if not self.cool_queue:
            return 0
        try:
            ui = self.cool_ui or coolsend.WinUI()
            ready = not ui.is_locked() and ui.ready()   # 0.6.134: 잠금이 풀릴 때까지 (잠긴 채로는 시작하지 않음)
        except Exception:
            ready = False
        if not ready:
            return len(self.cool_queue)
        with self.cool_queue_lock:
            now = time.monotonic()
            q = next((q for q in self.cool_queue if not q["sending"] and q.get("retry_at", 0) <= now), None)
            if not q:
                return len(self.cool_queue)
            q["sending"] = True
        self.cool_keep()   # 보내는 중에 꺼진 것을 알 수 있게
        who = self.mask(q["person"]["name"])
        try:
            coolsend.send(q["person"], q["title"], q["body"], ui=self.cool_ui, log=self.db.log)
            text = f"✅ {q['at']} 에 대기해 둔 쪽지를 {who} 님께 보냈습니다 (PC 잠금이 풀려서)."
        except (coolsend.Locked, coolsend.Busy):   # 그 사이 다시 잠겼거나 첨부 받는 중: 다음에 다시
            with self.cool_queue_lock:
                q["sending"] = False
            return len(self.cool_queue)
        except coolsend.Away as e:   # 또 창을 못 올림: 1분 뒤 다시, 정한 횟수를 넘으면 그만
            q["tries"] = q.get("tries", 0) + 1
            if q["tries"] < COOL_AWAY_TRIES:
                with self.cool_queue_lock:
                    q["sending"], q["retry_at"] = False, time.monotonic() + COOL_AWAY_RETRY
                return len(self.cool_queue)
            text = (f"⚠ {q['at']} 에 대기해 둔 쪽지({who} 님께)를 {q['tries']}번 해 봐도 보내지 못해 그만두었습니다: {e}\n"
                    "PC 앞에서 쿨메신저 창이 보이는지 확인한 뒤 다시 보내 주세요.")
        except coolsend.A11yOff:   # 0.6.125 대기 쪽지도 다시 켜고 보냄 (0.6.173 묻지 않음)
            with self.cool_queue_lock:
                if q in self.cool_queue:
                    self.cool_queue.remove(q)
                left = len(self.cool_queue)
            self._cool_restart_send(q["cid"], q["person"], q)   # 0.6.173 묻지 않고 다시 켜고 보냄
            return left
        except coolsend.SendError as e:
            text = f"⚠ {q['at']} 에 대기해 둔 쪽지({who} 님께)를 보내지 못했습니다: {e}"
            if e.left_open:
                text += "\n(쓰던 쪽지 창은 PC 에 열어 두었습니다. 보내지는 않았습니다.)"
        except Exception as e:
            applog.exception("telegram", "대기 쪽지 보내기", e)
            self.db.log(f"대기 쪽지 보내기 오류: {type(e).__name__}", "warn")
            text = f"⚠ {q['at']} 에 대기해 둔 쪽지를 보내는 중 오류가 나서 멈췄습니다. PC 의 쿨메신저 창을 확인해 주세요."
        with self.cool_queue_lock:
            if q in self.cool_queue:
                self.cool_queue.remove(q)
            left = len(self.cool_queue)
        # 맡긴 일이 됐으면 소리 없이, 안 됐으면 🔴 (텔레그램 개편 T1)
        self.alert(QUIET if text.startswith("✅") else RED, "대기 쪽지 결과", text, chat_id=q["cid"])
        return left
