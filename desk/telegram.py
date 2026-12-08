"""텔레그램 봇: 수집 알림 보내기 + 폰에서 보낸 명령 처리.

- 학교 PC 를 밖에 공개하지 않도록, 이 프로그램이 텔레그램에 '새 명령 있나?' 하고 묻는 방식(롱 폴링)입니다.
- 화면에 표시된 연결 코드를 보낸 텔레그램 계정 하나만 명령할 수 있습니다.
- 조퇴·외출 사유는 텔레그램으로 보내지 않습니다. 증 발급은 번호로.
- 학생 이름은 선생님 본인 채팅이라 그대로 씁니다 (0.5.93 선생님 결정). 설정 '텔레그램에서 학생 이름 가리기' 를 켜면 '김○○' 처럼 가림.
  기록(db.log)·오류 문구의 이름은 설정과 관계없이 늘 가림.
- 브리핑·검색은 제목과 요약까지, 원문·파일은 단추나 '원문 n'·'파일 n' 으로 달라고 할 때만 (사용자 결정 2026-10-28).
"""

import json
from .tg.common import *  # noqa: F401,F403  (예전처럼 desk.telegram.HELP 등으로도 씀)
from .tg.menu import MenuMixin
from .tg.dialog import DialogMixin
from .tg.timetable import TimetableMixin
from .tg.docs import DocsMixin
from .tg.cool import CoolMixin
from .tg.notify import NotifyMixin
from .tg.remind import RemindMixin


def retry_after_seconds(err, default=15, low=1, high=120):
    """429 응답 본문 {"parameters": {"retry_after": 초}} 에서 기다릴 시간. 못 읽으면 기본값, 1~120초로 맞춤."""
    try:
        sec = json.loads(err.read().decode("utf-8", "replace"))["parameters"]["retry_after"]
        sec = int(sec)
    except Exception:
        sec = default
    return max(low, min(high, sec))


class Bot(MenuMixin, DialogMixin, TimetableMixin, DocsMixin, CoolMixin, NotifyMixin, RemindMixin):
    def __init__(self, db, config, collector=None):
        self.db, self.config, self.collector = db, config, collector
        self.stop_event = threading.Event()
        self.thread = None
        self.status = "꺼짐"
        self.conflicts = 0      # 같은 봇을 다른 곳에서도 쓰는 중이라 받은 409 횟수
        self.last_poll = None   # 마지막으로 텔레그램에서 새 글을 확인한 시각
        self.last_error = None  # 마지막 오류 한 줄 (시각 포함) — 상태 화면·'상태' 명령에서 보임
        self.last_handled = None   # 마지막으로 명령·단추를 처리한 시각
        self.polled_at = None      # 직전에 텔레그램에서 새 글을 받아 온 때 (epoch 초) — 오래 끊겼다 돌아왔는지 알아봄
        self.monitor = None
        self.reminder = None    # 다가오는 일 알림 스레드 (desk/tg/remind.py)
        self.asking = None      # 지금 답을 만드는 질문 (한 번에 하나)
        self.read_image = None  # desk.py 가 연결: 쿨메신저 사진 주소 → (바이트, 종류) 또는 None
        self.fileorg = None     # desk.py 가 연결: 화면과 같은 fileorg.Organizer (0.6.32 파일 정리)
        self.folderdoc = None   # desk.py 가 연결: 화면 '문서 작성'과 같은 folderdoc.Job (한 번에 하나)
        self.updates = None     # desk.py 가 연결: state()·check()·apply(force) — 텔레그램에서 업데이트
        self.sync = False       # 시험: 질문의 답을 기다렸다가 돌려줌
        self.choice_requests = {}
        self.dialog = None
        self.local = threading.local()   # 스레드마다 다시 쓰는 텔레그램 연결 (0.5.87)
        self.direct_cache = {}
        self.cool_ui = None     # 시험: 쿨메신저 창 조작을 가짜로 (None 이면 실제 윈도우)
        self.cool_attach_ui = None
        self.cool_restart = None   # 시험: [🔄 쿨메신저 다시 켜고 보내기]를 가짜로 (None 이면 coolpower.restart_with_a11y)
        self.cool_read_warned = set()   # 0.6.109 '읽음으로 바뀜' 안내를 이미 한 쪽지 (쪽지마다 한 번, 메모리에만)
        self.attach_filer = None   # 0.6.36 받은 첨부를 업무 폴더로 분류 (desk.py 가 연결)
        self.cool_queue = []    # 화면 잠금 중 [보내기]를 누른 쪽지 (이 PC 메모리에만, 오늘 안에 보내거나 버림, 0.6.28)
        self.cool_queue_lock = threading.Lock()
        self.cool_queue_thread = None
        self.to_pdf = preview.pdf_bytes   # 시험: PDF 바꾸기를 가짜로 (실제는 이 PC 의 한글·엑셀)
        self.item_ai = None     # desk.py 가 연결: 화면과 같은 항목별 AI 요약 대기열 (ai.ItemJob, 0.6.8 쪽지 요약)
        self.cool_summary_wait = COOL_SUMMARY_WAIT

    # ---- 텔레그램 API ----
    @property
    def token(self):
        return self.config["telegram_token"]

    def api(self, method, params=None, timeout=35):
        if method == "getUpdates":   # 25초마다 묻는 것은 기록하지 않음 (오류는 note_error 가 바뀔 때만 남김)
            return self._api(method, params, timeout)
        start, params = time.monotonic(), params or {}
        text = params.get("text") or ""
        fields = {"chars": len(text) or None, "h": applog.fingerprint(text) if text else None,
                  "buttons": bool(params.get("reply_markup")) or None, "from": applog.caller(SEND_WRAPPERS)}
        try:
            result = self._api(method, params, timeout)
        except Exception as e:
            applog.event("tg.out", method, "warn", ms=(time.monotonic() - start) * 1000, error=self.describe_error(e), **fields)
            raise
        applog.event("tg.out", method, ms=(time.monotonic() - start) * 1000, **fields)
        return result

    def _api(self, method, params=None, timeout=35):
        base = self.config['telegram_api_base'].rstrip('/')
        url = f"{base}/bot{self.token}/{method}"
        data = json.dumps(params or {}).encode("utf-8")
        if self.direct(base):
            raw = self.keepalive_post(base, url, data, timeout)
        else:   # 프록시를 쓰는 PC: 예전 방식 (urllib 가 프록시 설정을 따름)
            req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
        body = json.loads(raw.decode("utf-8"))
        if not body.get("ok"):
            raise RuntimeError(body.get("description", "텔레그램 오류"))
        return body["result"]

    # ---- 연결 다시 쓰기 (0.5.87): 부를 때마다 새 HTTPS 연결(TCP+TLS)을 열면 단추 한 번에 왕복이 여러 번 늘어 느림 ----
    def direct(self, base):
        """프록시 없이 바로 연결하는 주소인지 (5분마다 다시 확인). 프록시가 있으면 예전 urllib 방식."""
        now = time.monotonic()
        hit = self.direct_cache.get(base)
        if hit and now - hit[1] < 300:
            return hit[0]
        parts = urllib.parse.urlsplit(base)
        try:
            proxied = bool(urllib.request.getproxies().get(parts.scheme)) and not urllib.request.proxy_bypass(parts.hostname or "")
        except Exception:
            proxied = True   # 확인하지 못하면 안전하게 예전 방식
        self.direct_cache[base] = (not proxied and parts.scheme in ("http", "https"), now)
        return self.direct_cache[base][0]

    def keepalive_post(self, base, url, data, timeout):
        """같은 스레드에서는 한 연결을 계속 씀. 오래 쉬어 서버가 닫은 연결이면 새로 열어 한 번만 다시 보냄."""
        parts = urllib.parse.urlsplit(url)
        path = parts.path + (f"?{parts.query}" if parts.query else "")
        conns = self.local.__dict__.setdefault("conns", {})
        for attempt in (0, 1):
            conn = conns.get(base)
            reused = conn is not None
            if conn is None:
                cls = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
                conn = conns[base] = cls(parts.hostname, parts.port, timeout=timeout)
            try:
                conn.timeout = timeout
                if conn.sock:
                    conn.sock.settimeout(timeout)
                conn.request("POST", path, body=data, headers={"Content-Type": "application/json", "Connection": "keep-alive"})
                r = conn.getresponse()
                raw = r.read()
            except BaseException as e:
                conn.close()
                conns.pop(base, None)
                # 쉬는 동안 서버가 닫은 연결 (0.5.88: 윈도우는 ConnectionAbortedError·WinError 10053 으로 옴 → ConnectionError 전체).
                # TLS 가 끊겨 SSL 오류로 오는 것은 다시 쓴 연결일 때만 (새 연결의 SSL 오류는 인증서 문제일 수 있어 그대로)
                stale = isinstance(e, STALE_ERRORS) or (reused and isinstance(e, ssl.SSLError))
                if not stale:
                    raise
                if reused and attempt == 0:
                    continue   # 새 연결로 한 번만
                raise urllib.error.URLError(e) from e
            if r.getheader("Connection", "").lower() == "close":
                conn.close()
                conns.pop(base, None)
            if r.status >= 400:   # 예전과 같게 HTTPError (409 Conflict 처리·오류 문구가 그대로 동작)
                raise urllib.error.HTTPError(url, r.status, r.reason, r.headers, io.BytesIO(raw))
            return raw
        raise urllib.error.URLError("연결 실패")

    def send(self, text, chat_id=None, buttons=None, keyboard=False):
        chat_id = chat_id or self.chat_id
        if not (self.token and chat_id):
            return False
        parts = chunks(text) if len(text) > TEXT_LIMIT else [text]
        for part in parts[:-1]:   # 긴 글은 줄 단위로 나눠 보내고, 단추는 마지막 조각에만
            self.api("sendMessage", {"chat_id": chat_id, "text": part[:4000]}, timeout=15)
        params = {"chat_id": chat_id, "text": parts[-1][:4000]}
        if buttons:
            params["reply_markup"] = {"inline_keyboard": buttons}
        elif keyboard:
            params["reply_markup"] = {"keyboard": KEYBOARD, "resize_keyboard": True,
                                      "is_persistent": True, "input_field_placeholder": "메뉴를 고르거나 명령을 입력하세요"}
        self.api("sendMessage", params, timeout=15)
        return True

    def send_file(self, chat_id, name, data, caption="", photo=False):
        """파일 하나 보내기 (sendDocument, photo=True 면 sendPhoto, multipart). 표준 라이브러리만."""
        boundary = uuid.uuid4().hex
        parts = []
        for k, v in (("chat_id", str(chat_id)), ("caption", caption[:1000])):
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
                  "from": applog.caller(SEND_WRAPPERS)}   # 파일 이름은 남기지 않음 (학생 이름이 들어갈 수 있음)
        with applog.timed("tg.out", method, **fields):
            with urllib.request.urlopen(req, timeout=120) as r:
                body = json.loads(r.read().decode("utf-8"))
            if not body.get("ok"):
                raise RuntimeError(body.get("description", "텔레그램 오류"))
        return True

    # ---- 연결 (내 계정만) ----
    @property
    def chat_id(self):
        return self.db.get_meta("telegram_chat_id")

    def pair_code(self, renew=False):
        code = self.db.get_meta("telegram_pair_code")
        if renew or not code:
            code = f"{secrets.randbelow(10**6):06d}"
            self.db.set_meta("telegram_pair_code", code)
        return code

    def unpair(self):
        self.db.set_meta("telegram_chat_id", None)
        self.db.set_meta("telegram_pending", {})
        self.choice_requests.clear()
        self.dialog = None
        self.db.set_meta("telegram_pair_fails", 0)
        self.db.set_meta("telegram_pair_lock_until", 0)
        self.pair_code(renew=True)

    # ---- 명령 처리 ----
    def handle_update(self, update):
        if update.get("callback_query"):
            return self.handle_button(update["callback_query"])
        msg = update.get("message") or {}
        if msg.get("document") or msg.get("photo"):
            if self.doc_open():   # 문서 작성 중: 서식 또는 참고자료 (0.6.11)
                return self.handle_form_file(msg)
            if not msg.get("document"):
                return None       # 문서 작성 중이 아닌 사진은 예전처럼 받지 않음
            name = (msg["document"].get("file_name") or "").lower()
            if name.endswith(formfill.SUPPORTED):   # 문서 작성 서식 (0.6.3)
                return self.handle_form_file(msg)
            return self.handle_calllog_file(msg)   # 통화·문자 기록 파일 (0.5.84)
        chat = msg.get("chat") or {}
        text = (msg.get("text") or "").strip()
        text = KEY_TEXT.get(text, text)   # 아래 단추 판의 '📋 브리핑' 같은 단추 글 → 명령 글
        if not text or chat.get("type") != "private":
            return None
        cid = chat.get("id")
        words = text.split()
        if words[0] in ("/start", "연결") and len(words) > 1:
            # 0.6.29 보안: 이미 연결되어 있으면 코드를 받지 않음 (다른 사람이 코드를 맞혀 연결을 빼앗지 못하게).
            # 휴대폰을 바꿨으면 업무 데스크 ⚙ 설정에서 [연결 끊기]를 누른 뒤 새 코드로 연결.
            if self.chat_id is not None:
                if cid == self.chat_id:
                    return self.reply(cid, "이미 업무 데스크와 연결되어 있습니다. '도움말' 을 보내면 쓸 수 있는 명령이 나옵니다.")
                return None   # 연결되지 않은 사람에게는 답하지 않음
            locked = self.db.get_meta("telegram_pair_lock_until") or 0
            if time.time() < locked:   # 여러 번 틀린 뒤 잠시 쉼 (코드를 마구 넣어 보는 것을 막음)
                return self.reply(cid, f"연결 코드를 여러 번 틀려 {PAIR_LOCK_MIN}분 동안 연결을 받지 않습니다. 잠시 뒤 다시 보내세요.")
            if secrets.compare_digest(words[1], self.pair_code()):
                self.db.set_meta("telegram_chat_id", cid)
                self.pair_code(renew=True)  # 한 번 쓴 코드는 버림
                self.db.log("텔레그램 연결됨")
                self.dialog = None
                self.choice_requests.clear()
                self.db.set_meta("telegram_pending", {})
                text = "✅ 업무 데스크와 연결되었습니다.\n\n" + HELP
                self.send(text, cid, keyboard=True)
                self.db.set_meta("telegram_menu_sig", MENU_SIG)   # 방금 새 단추 판을 보냄
                return text
            # 코드를 마구 넣어 보는 것을 막으려고 5번 틀리면 코드를 바꿈
            fails = (self.db.get_meta("telegram_pair_fails") or 0) + 1
            if fails >= 5:
                self.pair_code(renew=True)
                self.db.set_meta("telegram_pair_lock_until", time.time() + PAIR_LOCK_MIN * 60)
                self.db.log(f"텔레그램 연결 코드가 5번 틀려 새 코드로 바꾸고 {PAIR_LOCK_MIN}분 동안 연결을 받지 않습니다", "warn")
                fails = 0
            self.db.set_meta("telegram_pair_fails", fails)
            return self.reply(cid, "연결 코드가 맞지 않습니다. 업무 데스크 ⚙ 설정의 코드를 확인하세요.")
        if cid != self.chat_id:
            return None  # 연결되지 않은 사람에게는 답하지 않음
        head = words[0].split("@")[0].lower()
        if self.dialog and self.dialog.get("kind") == "cool":
            self.dialog = None   # 다른 말을 보내면 보내지 않은 쪽지 확인은 버림 ([보내기]는 '오래된 쪽지'로 안내)
        event_dialog = self.dialog and self.dialog.get("kind") == "event"
        if event_dialog and COMMANDS.get(text) != "cancel" and head != "/cancel":
            # 일정 추가 대화 중에는 '취소' 말고는 모두 대화로: 명령 낱말·'/…'·'일정 추가' 도 일정 내용으로 쓸 수 없다고 안내하고 다시 받음
            return self.dialog_input(cid, text)
        if self.doc_open() and not text.startswith("/") and text not in COMMANDS:
            # 문서 작성 중: '참고 내용', 다른 대화에서 전달한 글, 300자 넘는 글은 참고자료로 (0.6.11)
            m = P_DOC_REF.match(text)
            forwarded = any(k in msg for k in ("forward_origin", "forward_from", "forward_from_chat", "forward_date"))
            if m or forwarded or len(text) > 300:
                return self.doc_ref_text(cid, m.group(1).strip() if m else text)
        asking_dialog = self.dialog and self.dialog.get("kind") in ("general", "search", "aisearch", "coolreply",
                                                                    "coolmemo", "replynum", "freenames")
        if asking_dialog and not text.startswith("/") and text not in COMMANDS:
            # 0.6.6: AI 질문·자료 검색 글을 받는 중에는 명령 낱말('쪽지'·'조퇴'…)이 들어 있어도 질문으로.
            # 명령은 '/…'·'취소' 나 아래 단추 판의 단추처럼 그 낱말만 보낼 때만. [답장] 단추 뒤의 답장 내용도 같음 (0.6.9)
            return self.dialog_input(cid, text)
        m = P_LOG.match(text)
        if m:
            self.dialog = None
            return self.send_log(cid, m.group(1) or "")
        m = P_AI_SEARCH.match(text)
        if m:
            self.dialog = None
            if not m.group(1):
                return self.begin_dialog(cid, "aisearch")
            return self.ask(cid, m.group(1).strip())
        m = P_TIDY.match(text)
        if m and not (m.group(1) and P_EVENT_QUESTION.search(m.group(1))):
            self.dialog = None
            return self.tidy_command(cid, (m.group(1) or "").strip())
        m = P_DOC.match(text) or P_INDEX.match(text)
        if m and not (m.group(1) and P_EVENT_QUESTION.search(m.group(1))):   # '문서 작성 어떻게 해?' 는 질문으로
            self.dialog = None
            if m.re is P_INDEX:
                return self.start_index(cid, m.group(1) or "")
            return self.begin_doc(cid, (m.group(1) or "").strip())
        m = self.cool_words(text)
        if m:
            self.dialog = None
            if not text.startswith("/") and P_ASKING.search(m.group(m.lastindex)):
                return self.offer_cool_or_ai(cid, text)   # 쪽지인지 질문인지 애매하면 고르게 (창을 건드리기 전에)
            return self.begin_cool(cid, m)
        if head in ("답장", "/reply", "/답장") and len(words) == 2 and words[1].rstrip("번").isdigit():
            return self.begin_dialog(cid, "replynum", n=int(words[1].rstrip("번")))   # '답장 3' 만: 내용을 물음 (0.6.10)
        added = self.add_event_words(text)
        if added is not None:   # '일정 추가'·'일정 등록'·'새 일정' 같은 명령 모양 또는 메뉴 단추로만 시작
            return self.begin_event(cid, added)
        cmd = COMMANDS.get(text) or COMMANDS.get(head)
        if cmd and not self.plain_command(text, head, words, cmd):
            cmd = None   # '오늘 식단표' 는 오늘 브리핑이 아니라 자료 검색으로
        if cmd in ("help", "menu"):
            self.dialog = None
            return self.send_menu(cid, full=cmd == "help")
        if cmd == "cancel":
            self.dialog = None
            self.choice_requests.clear()
            self.db.set_meta("telegram_pending", {})
            text = "진행 중인 입력·발급 선택을 취소했습니다. 이미 저장한 기록이나 실행한 인쇄는 취소하지 않습니다."
            if self.asking:
                text += "\n이미 시작한 AI 답변은 계속 만들어집니다."
            self.send(text, cid, keyboard=True)
            return text
        if cmd == "guided-search":
            return self.begin_dialog(cid, "search")
        if cmd == "update":
            self.dialog = None
            return self.send_update_offer(cid)
        if cmd == "remind":
            self.dialog = None
            return self.send_remind(cid)
        if cmd == "lessons":
            self.dialog = None
            return self.reply(cid, self.lessons_text(""))
        if cmd in MENU_COMMANDS:
            self.dialog = None
            return self.menu_command(cid, cmd)
        if cmd and len(words) == 1:
            self.dialog = None
            if cmd == "brief":
                return self.send_brief(cid)
            return self.send_answer(cid, cmd)
        arg_cmd = ARG_COMMANDS.get(head)
        if arg_cmd and self.arg_command_fits(arg_cmd, head, words[1:]):
            self.dialog = None
            return self.run_arg(cid, arg_cmd, words[1:])
        if cmd:
            self.dialog = None
            if cmd == "brief":
                return self.send_brief(cid)
            return self.send_answer(cid, cmd)
        found_tt = assist.timetable_intent(text)   # '2-3 시간표'·'빈 시간 …' 처럼 뚜렷한 모양일 때만
        if found_tt:
            self.dialog = None
            return self.timetable_command(cid, *found_tt)
        if self.dialog and not text.startswith("/"):
            return self.dialog_input(cid, text)
        if text.startswith("/"):
            self.dialog = None
            return self.offer_choices(cid, text)
        # 자연스러운 말: '7번 조퇴 1시 반'·'브리핑 보여줘'·'3번 원문' 은 명령으로
        found = assist.intent(text)
        if found and found[0] in ("early", "out") and P_ASKING.search(text):
            found = None   # '7번 조퇴 관련 공문 있어?' 는 조퇴증이 아니라 검색·질문으로 (0.6.6)
        if found:
            cmd, args = found
            return self.send_brief(cid) if cmd == "brief" else self.run_arg(cid, cmd, args)
        return self.offer_choices(cid, text)

    def show(self, cid, message_id, text, buttons):
        """단추 메시지는 새로 보내지 않고 같은 메시지를 고쳐 보여 줌 (고치지 못하면 새로 보냄)."""
        if message_id is not None:
            try:
                self.api("editMessageText", {"chat_id": cid, "message_id": message_id, "text": text[:4000],
                                             "reply_markup": {"inline_keyboard": buttons}}, timeout=15)
                return text
            except (urllib.error.URLError, OSError, RuntimeError):
                pass
        self.send(text, cid, buttons)
        return text

    # ---- 단추 ----
    def handle_button(self, cq):
        msg = cq.get("message") or {}
        cid = (msg.get("chat") or {}).get("id")
        if cid is None or cid != self.chat_id or (cq.get("from") or {}).get("id", cid) != cid:
            return None
        try:
            self.api("answerCallbackQuery", {"callback_query_id": cq.get("id")}, timeout=10)
        except (urllib.error.URLError, OSError, RuntimeError):
            pass
        data = cq.get("data") or ""
        kind, _, rest = data.partition(":")
        if kind == "general":
            request_id, _, action = rest.partition(":")
            request = self.choice_requests.get(request_id)
            if not request or request["chat_id"] != cid or "provider" not in request:
                return self.reply(cid, "이미 처리했거나 오래된 질문입니다. /ask 질문을 다시 보내세요.")
            if action not in ("send", "cancel"):
                return self.reply(cid, "알 수 없는 선택입니다.")
            if action == "send" and self.asking:
                return self.reply(cid, "앞 질문에 답하는 중입니다. 끝나면 다시 눌러 주세요.")
            del self.choice_requests[request_id]
            if action == "cancel":
                return self.reply(cid, "외부 전송을 취소했습니다.")
            if time.monotonic() > request["expires"]:
                return self.reply(cid, "확인 시간이 10분을 넘었습니다. 질문을 다시 보내세요.")
            if self.config["ai_provider"] != request["provider"]:
                return self.reply(cid, "AI 사용 방식이 바뀌었습니다. 새 설정을 확인하고 질문을 다시 보내세요.")
            return self.general_ask(cid, request["text"], request["provider"])
        if kind == "cs":
            dialog_id, _, action = rest.partition(":")
            return self.cool_button(cid, dialog_id, action, msg.get("message_id"))
        if kind == "cq":
            return self.cancel_cool_queue(cid, rest, msg.get("message_id"))
        if kind == "dlg":
            dialog_id, _, action = rest.partition(":")
            dialog = self.dialog
            if not dialog or dialog["id"] != dialog_id:
                return self.reply(cid, "이미 처리했거나 오래된 입력 단추입니다. 메뉴에서 다시 시작하세요.")
            if time.monotonic() > dialog["expires"]:
                self.dialog = None
                return self.reply(cid, "입력 시간이 10분을 넘었습니다. 메뉴에서 다시 시작하세요.")
            if action == "cancel":
                self.dialog = None
                return self.reply(cid, "입력을 취소했습니다. 저장하지 않았습니다.")
            if dialog["kind"] == "doc":
                return self.doc_action(cid, dialog, action, msg.get("message_id"))
            if action.startswith("fp:") and dialog["kind"] == "free" and dialog["step"] == "pick":
                return self.free_pick(cid, dialog, action[3:], msg.get("message_id"))
            if action.startswith("type:") and dialog["kind"] == "absence" and dialog["step"] == "type":
                n = action[5:]
                if n not in ("0", "1", "2", "3"):
                    return self.reply(cid, "결석 종류 단추를 다시 골라 주세요.")
                dialog.update(step="date", type=list(absence.TYPE_WORDS)[int(n)])
                today = date.today()
                return self.show_calendar(cid, dialog, msg.get("message_id"), today.year, today.month)
            if dialog["kind"] == "event":
                event_result = self.event_action(cid, dialog, action, msg.get("message_id"))
                if event_result is not None:
                    return event_result
            calendar_result = self.calendar_action(cid, dialog, action, msg.get("message_id"))
            if calendar_result is not None:
                return calendar_result
            if action == "now" and dialog["kind"] in KIND and dialog["step"] == "time":
                return self.start_pass(cid, dialog["kind"], [str(dialog["number"])], day=dialog.get("pass_day"))
            if action == "save" and dialog["kind"] == "absence" and dialog["step"] == "confirm":
                self.dialog = None  # 중복 클릭으로 두 번 저장하지 않음
                try:
                    fields = self.dialog_absence_fields(dialog, dialog["period"])
                    dates = self.validate_absence(fields)
                except absence.AbsenceError as e:
                    return self.reply(cid, str(e))
                return self.save_absence(cid, fields, dates)
            return self.reply(cid, "현재 단계의 단추를 사용해 주세요. 그만하려면 '취소'.")
        if kind == "choice":
            request_id, _, action = rest.partition(":")
            request = self.choice_requests.get(request_id)
            if not request or request["chat_id"] != cid:
                return self.reply(cid, "이미 처리했거나 오래된 선택입니다. 내용을 다시 보내 주세요.")
            if action not in ("ai", "search", "brief", "today", "deadlines", "early", "out", "absence", "cool"):
                return self.reply(cid, "알 수 없는 선택입니다. 내용을 다시 보내 주세요.")
            if action == "ai" and self.asking:
                return self.reply(cid, "앞 질문에 답하는 중입니다. 끝나면 AI 검색 단추를 다시 눌러 주세요.")
            del self.choice_requests[request_id]
            if action == "ai":
                return self.ask(cid, request["text"])
            if action == "cool":
                m = self.cool_words(request["text"])
                return self.begin_cool(cid, m) if m else self.reply(cid, "쪽지 모양이 아닙니다. '쪽지 이름 내용' 으로 보내 주세요.")
            if action == "search":
                return self.send_search(cid, request["text"][:100])
            if action == "brief":
                return self.send_brief(cid)
            if action in ("today", "deadlines"):
                return self.reply(cid, self.answer(action))
            if action == "absence":
                return self.begin_dialog(cid, "absence")
            return self.run_arg(cid, action, [])
        if kind == "mn":   # 메뉴 단추: 정해 둔 이름만 (같은 뜻의 글을 보낸 것처럼 처리)
            return self.menu_button(cid, rest, msg.get("message_id"))
        if kind == "rg" and rest.isdigit():
            return self.register_item(cid, int(rest))
        if kind == "o" and rest.isdigit():
            return self.send_original(cid, int(rest))
        if kind == "rp" and rest.isdigit():
            return self.ask_cool_reply(cid, int(rest))
        if kind == "f" and rest.isdigit():
            return self.send_item_file(cid, int(rest))
        if kind == "pdf" and rest.isdigit():
            return self.send_item_pdf(cid, int(rest))
        if kind == "ca" and rest.isdigit():
            return self.begin_cool_attach(cid, int(rest))
        if kind == "dk":
            pid, _, _ = rest.partition(":")
            pending = self.db.get_meta("telegram_pending") or {}
            p = pending.get(pid)
            students = [s for s in self.db.students() if p and s["number"] == p["number"]]
            if not p or p.get("stage") != "dup" or len(students) != 1:
                return self.reply(cid, "이미 처리했거나 오래된 요청입니다.")
            p.pop("stage")
            self.db.set_meta("telegram_pending", pending)
            buttons = [[{"text": r, "callback_data": f"pr:{pid}:{i}"}] for i, r in enumerate(REASONS[p["kind"]])]
            buttons.append([{"text": "사유 없이 발급", "callback_data": f"pr:{pid}:-"},
                            {"text": "취소", "callback_data": f"px:{pid}"}])
            return self.show(cid, msg.get("message_id"),
                             f"🎫 {p['number']}번 {self.student_name(students[0]['name'])} {KIND[p['kind']]}증 {self.pass_when(p)}\n"
                             "사유를 고르면 발급합니다.", buttons)
        if kind == "rm":
            return self.remind_button(cid, rest, msg.get("message_id"))
        if kind == "fo":
            return self.tidy_button(cid, rest, msg.get("message_id"))
        if kind == "evu":
            eid, _, token = rest.partition(":")
            if eid.isdigit():
                return self.undo_event(cid, int(eid), msg.get("message_id"), token)
        if kind in ("up", "ua", "uf", "uc"):
            return self.update_button(cid, kind, rest, msg.get("message_id"))
        if kind == "pp":
            pid, _, choice = rest.partition(":")
            p = self.db.one("SELECT * FROM passes WHERE id = ?", (pid,))
            if not p or choice not in ("0", "1", "2", "3"):
                return self.reply(cid, "이미 처리했거나 없는 발급 기록입니다.")
            who = f"{p['student_number']}번 {KIND[p['kind']]}증"
            lines, link = [], None
            if choice in ("1", "3"):
                lines.append(self.queue_print(p, who))
            if choice in ("2", "3"):
                link = passlink.share_url(self.config["pass_page_url"], p, self.config.values)
                lines.append(f"🔗 {who} 학생용 링크를 아래에 보냈습니다." if link else
                             f"⚠️ {who} 링크를 만들지 못했습니다. 업무 데스크 설정의 공유 페이지 주소를 확인하세요.")
            if choice == "0":
                lines.append(f"✅ {who} 발급 완료 · 인쇄·링크 보내기 없음")
            text = "\n".join(lines)
            try:
                self.api("editMessageText", {"chat_id": cid, "message_id": msg.get("message_id"), "text": text}, timeout=15)
            except (urllib.error.URLError, OSError, RuntimeError):
                self.send(text, cid)
            if link:   # 이름이 들어 있는 링크 (사용자 결정 2026-10-30: 사유는 뺌) — 학생에게만 전달
                self.send(f"🔗 {who} 학생용 링크 (이름 포함, 사유 없음)\n{link}\n학생에게만 전달하세요.", cid)
            return text
        if kind in ("pr", "px", "pc"):
            pid, _, choice = rest.partition(":")
            self.last_issued_pass_id = self.last_confirm_pid = None
            if kind == "pc" and choice not in ("0", "1"):
                return self.reply(cid, "알 수 없는 선택입니다.")
            text = self.finish_pass(pid, None if kind == "px" else choice, "confirm" if kind == "pc" else "reason")
            markup = None
            if self.last_confirm_pid:
                markup = {"inline_keyboard": [[
                    {"text": "✅ 학부모 확인함", "callback_data": f"pc:{pid}:1"},
                    {"text": "🚫 거절", "callback_data": f"pc:{pid}:0"}]]}
            elif self.last_issued_pass_id:
                pid = self.last_issued_pass_id
                markup = {"inline_keyboard": [
                    [{"text": "🖨 기본 프린터로 인쇄", "callback_data": f"pp:{pid}:1"},
                     {"text": "🔗 웹 링크 받기", "callback_data": f"pp:{pid}:2"}],
                    [{"text": "인쇄 + 웹 링크", "callback_data": f"pp:{pid}:3"},
                     {"text": "아무것도 안 함", "callback_data": f"pp:{pid}:0"}],
                ]}
            try:
                params = {"chat_id": cid, "message_id": msg.get("message_id"), "text": text}
                if markup:
                    params["reply_markup"] = markup
                self.api("editMessageText", params, timeout=15)
            except (urllib.error.URLError, OSError, RuntimeError):
                self.send(text, cid, markup["inline_keyboard"] if markup else None)
            return text
        return None

    def reply(self, cid, text):
        self.send(text, cid)
        return text

    # ---- 폴링 ----
    def alive(self):
        return bool(self.thread and self.thread.is_alive())

    def describe_error(self, e):
        """오류를 화면·텔레그램·기록에 내보내도 되는 한 줄로. 연결 계열(메시지가 안전한 것)만 메시지를 싣고, 나머지는 예외 이름만
        (사용자가 보낸 글·학생 이름·토큰이 든 URL 이 메시지에 섞일 수 있어서). 싣는 메시지도 봇 토큰 모양과 학생 이름은 지움."""
        name = type(e).__name__
        if not isinstance(e, SAFE_ERRORS):
            return name
        text = str(getattr(e, "reason", None) or e)
        for secret in (self.token, ):
            if secret:
                text = text.replace(secret, "***")
        text = P_BOT_TOKEN.sub("/bot***", text)
        text = P_TOKEN_LIKE.sub("***", text)
        try:
            text = self.mask_always(text)   # 기록·상태에도 남으므로 설정과 관계없이 가림
        except Exception:
            return name
        text = " ".join(text.split())[:80]
        return f"{name}: {text}" if text else name

    def note_error(self, e, where="폴링"):
        """마지막 오류를 한 줄로 남기고 같은 오류가 이어져도 기록은 처음 한 번만."""
        line = f"{where}: {self.describe_error(e)}"
        if line != (self.last_error or "")[9:]:
            try:
                self.db.log(f"텔레그램 {line}", "warn")
            except Exception:
                pass   # 기록하지 못해도(DB 잠김 등) 폴링이 멈추지 않게
        self.last_error = f"{datetime.now():%H:%M:%S} {line}"

    @staticmethod
    def update_chat(u):
        msg = u.get("message") or (u.get("callback_query") or {}).get("message") or {}
        return (msg.get("chat") or {}).get("id")

    @staticmethod
    def is_stale(u, backlog, now):
        """PC 가 꺼져·끊겨 있던 동안 쌓인 명령인가. 글은 보낸 시각(date)이 10분 넘게 지났으면, 단추는 보낸 시각을 알 수 없어
        오래 끊겼다 돌아온 첫 묶음 안의 것이면 실행하지 않음 (조퇴·결석계 발급·업데이트가 나중에 뜻하지 않게 실행되지 않게)."""
        if u.get("callback_query"):
            return backlog
        date_ = (u.get("message") or {}).get("date")
        return bool(date_) and now - date_ > STALE_AFTER

    def saved_offset(self, token):
        """다시 켠 뒤에도 이미 처리한 명령·단추를 또 처리하지 않도록 저장해 둔 다음 번호 (같은 봇 토큰일 때만)."""
        saved = self.db.get_meta("telegram_offset") or {}
        return saved.get("offset") if saved.get("key") == hashlib.sha256(token.encode()).hexdigest()[:12] else None

    def save_offset(self, token, offset):
        self.db.set_meta("telegram_offset", {"key": hashlib.sha256(token.encode()).hexdigest()[:12], "offset": offset})

    def loop(self):
        """폴링 루프. 어떤 오류가 나도 스레드가 죽지 않게 한 번 더 감쌈 (예전에는 예상 못 한 오류 하나로 조용히 영영 멈춤)."""
        while not self.stop_event.is_set():
            try:
                self._loop()
                return
            except Exception as e:   # _loop 안에서 못 잡은 오류: 기록하고 잠시 뒤 처음부터
                self.status = f"오류: {type(e).__name__} (다시 시도 중)"   # 이름만 (메시지는 최근 오류에서 정제해 보임)
                self.note_error(e, "폴링 중단")
                self.stop_event.wait(10)

    def _loop(self):
        offset, backoff, menu_set, last_token = None, POLL_BACKOFF, False, None
        while not self.stop_event.is_set():
            if not self.token:
                self.status = "토큰 없음"
                self.stop_event.wait(10)
                continue
            from .cloudsync import paused
            if paused():   # 다른 PC 가 쓰는 중(드라이브 읽기 전용, 0.5.96): 그 PC 의 봇이 답함 (같은 봇 둘이면 Conflict)
                self.status = "다른 PC 에서 사용 중 (이 PC 는 쉼)"
                self.stop_event.wait(10)
                continue
            if self.token != last_token:  # 설정에서 토큰을 바꾼 경우
                offset, menu_set, last_token = self.saved_offset(self.token), False, self.token
            try:
                if not menu_set:
                    self.api("setMyCommands", {"commands": BOT_MENU}, timeout=15)
                    menu_set = True
                    self.announce_menu()
                updates = self.api("getUpdates", {"timeout": 25, "offset": offset,
                                                  "allowed_updates": ["message", "callback_query"]}, timeout=35)
                self.status = "연결됨" if self.chat_id else "연결 대기 (코드를 보내세요)"
                backoff, self.conflicts = POLL_BACKOFF, 0
                self.last_poll = datetime.now().strftime("%H:%M:%S")
                now = time.time()
                backlog = self.polled_at is None or now - self.polled_at > STALE_AFTER   # 켠 뒤 첫 묶음이거나 오래 끊겼다 돌아옴
                self.polled_at = now
                skipped = 0
                for u in updates:
                    offset = u["update_id"] + 1
                    self.save_offset(self.token, offset)   # 처리하기 전에 저장: 업데이트로 앱이 꺼져도 같은 단추가 다시 오지 않음
                    if self.is_stale(u, backlog, now):
                        skipped += self.update_chat(u) == self.chat_id
                        continue
                    what, fields = self.describe_update(u)
                    start = time.monotonic()
                    try:
                        self.handle_update(u)
                        self.last_handled = datetime.now().strftime("%H:%M:%S")
                        applog.event("tg.in", what, ms=(time.monotonic() - start) * 1000, **fields)
                    except Exception as e:
                        applog.exception("tg.in", what, e, ms=(time.monotonic() - start) * 1000, **fields)
                        self.db.log(f"텔레그램 명령 처리 오류: {self.describe_error(e)}", "error")
                        self.note_error(e, "명령 처리")
                        self.tell_error(u)
                if skipped:
                    applog.event("tg.in", "꺼져 있던 동안 쌓인 명령 건너뜀", "warn", count=skipped)
                    self.send(f"PC 가 꺼져(또는 인터넷이 끊겨) 있던 동안 받은 명령·단추 {skipped}개는 실행하지 않았습니다. "
                              "필요하면 다시 보내 주세요.")
            except urllib.error.HTTPError as e:
                if e.code == 409:   # 같은 봇을 다른 곳(다른 폴더·PC)에서도 켜 둠: 오래 쉬면 명령에 답이 없으므로 짧게만
                    self.conflicts += 1
                    self.status = "오류: 같은 봇을 다른 곳에서도 쓰는 중 (409 Conflict)"
                    self.last_error = f"{datetime.now():%H:%M:%S} 같은 봇 토큰을 다른 곳에서도 쓰는 중 (409 Conflict)"
                    if self.conflicts in (1, 30):
                        self.db.log("텔레그램 409 Conflict: 같은 봇 토큰을 쓰는 업무 데스크가 다른 곳에서도 켜져 있습니다. "
                                    "한 곳만 남기세요 (개발 폴더에는 토큰을 넣지 않습니다)", "warn")
                    self.stop_event.wait(8)
                    continue
                if e.code == 429:   # 너무 자주 물음: 텔레그램이 알려 준 시간(retry_after)만큼 쉬었다가 다시 (없으면 15초, 1~120초)
                    wait = retry_after_seconds(e)
                    self.status = f"오류: 요청이 너무 많아 {wait}초 쉼 (429)"
                    self.note_error(e)
                    self.stop_event.wait(wait)
                    continue
                self.status = f"오류: HTTP {e.code} {str(e.reason)[:40]}"   # 텔레그램의 상태 문구(Bad Request 등)
                self.note_error(e)
                self.stop_event.wait(backoff)
                backoff = min(backoff * 2, 300)
            except Exception as e:   # 연결 오류뿐 아니라 응답이 중간에 끊김(IncompleteRead)·DB 오류 등 모두: 스레드가 죽지 않게
                self.status = f"오류: {self.describe_error(e)}"
                self.note_error(e)
                self.stop_event.wait(backoff)
                backoff = min(backoff * 2, 300)

    def describe_update(self, u):
        """사용 기록에 남길 '무엇을 받았나' (0.6.15): 명령 낱말·단추 이름·파일 종류만, 보낸 글의 내용은 글자 수만."""
        fields = {"dialog": (self.dialog or {}).get("kind")}
        cq = u.get("callback_query")
        if cq:
            data = re.sub(r"[0-9a-f]{8,}", "#", cq.get("data") or "")
            return "단추 " + re.sub(r"\d+", "#", data)[:40], fields
        msg = u.get("message") or {}
        if msg.get("document"):
            doc = msg["document"]
            return f"파일 {Path(doc.get('file_name') or '').suffix.lower()[:8] or '(이름 없음)'}", {
                **fields, "kb": (doc.get("file_size") or 0) / 1024, "caption": bool(msg.get("caption"))}
        if msg.get("photo"):
            return "사진", {**fields, "caption": bool(msg.get("caption"))}
        text = (msg.get("text") or "").strip()
        text = KEY_TEXT.get(text, text)
        words = text.split()
        if not words:
            return "빈 글", fields
        head = words[0].split("@")[0].lower()
        fields["chars"] = len(text)
        if text in COMMANDS:
            return f"명령 {text}", fields
        if head in ("/start", "연결"):
            return "명령 연결", fields
        for rx, label in ((P_AI_SEARCH, "AI 검색"), (P_DOC, "문서"), (P_INDEX, "색인"), (P_TIDY, "정리"), (P_COOL_REPLY, "답장"), (P_COOL_MEMO, "쪽지"),
                          (P_ADD_EVENT, "일정 추가"), (P_LOG, "로그")):
            if rx.match(text):
                return f"명령 {label} (+낱말)", fields
        if head in COMMANDS or head in ARG_COMMANDS:
            return f"명령 {head} (+{len(words) - 1}낱말)", fields
        return f"글 ({len(words)}낱말)", fields

    def tell_error(self, update):
        """명령을 처리하다 오류가 나면 조용히 넘기지 않고 알림 (원인은 업무 데스크의 '기록')."""
        msg = update.get("message") or (update.get("callback_query") or {}).get("message") or {}
        cid = (msg.get("chat") or {}).get("id")
        if cid is None or cid != self.chat_id:
            return
        try:
            self.send("⚠️ 처리 중 오류가 났습니다. 잠시 뒤 다시 시도하세요. 계속되면 업무 데스크 아래의 '기록'에서 원인을 볼 수 있습니다.", cid)
        except Exception:
            pass

    def start(self):
        if self.thread and self.thread.is_alive():
            return
        try:
            self.announce_update_result()
        except Exception:
            pass   # 알림 실패가 켜는 것을 막지 않음
        self.thread = threading.Thread(target=self.loop, name="telegram", daemon=True)
        self.thread.start()
        if not (self.monitor and self.monitor.is_alive()):
            self.monitor = threading.Thread(target=self.watch, name="telegram-watch", daemon=True)
            self.monitor.start()
        if not (self.reminder and self.reminder.is_alive()):   # 다가오는 일 알림 (2026-12-08)
            self.reminder = threading.Thread(target=self.remind_loop, name="telegram-remind", daemon=True)
            self.reminder.start()

    def watch(self):
        """폴링 스레드가 (어떤 이유로든) 끝났으면 다시 켬. loop 가 오류를 다 잡으므로 안전망."""
        while not self.stop_event.wait(WATCH_EVERY):
            if self.token and not self.alive():
                self.db.log("텔레그램 수신이 멈춰 있어 다시 시작합니다", "warn")
                self.thread = threading.Thread(target=self.loop, name="telegram", daemon=True)
                self.thread.start()

    def stop(self):
        self.stop_event.set()
