"""텔레그램 봇: 텔레그램 서버와 주고받기 (연결 다시 쓰기·빠른 보내기·입력 중 표시).

학교 PC 사용 기록(12-07)을 재 보니 텔레그램 서버까지 한 번 다녀오는 데 약 0.45초, 새 HTTPS 연결을 열면 약 1초.
- 연결 묶음(2026-12-08): 예전(0.5.87)에는 스레드마다 연결을 따로 둬서, 쪽지 요약·첨부 받기·AI 답처럼 새로 만든 스레드는
  매번 새 연결(약 1초)을 열었음. 이제 모든 스레드가 쉬고 있는 연결 묶음에서 하나를 빌려 쓰고 돌려줌 (약 0.45초).
  너무 오래 쉰 연결(IDLE_MAX 초)은 학교 공유기가 말없이 끊었을 수 있어 버리고 새로 엶 (끊긴 연결에 보내면 15초 멈춤).
- 빠른 보내기: 단추를 누르면 '기다리는 중' 표시를 끄는 answerCallbackQuery 를 따로 도는 스레드가 보내고,
  폴링 스레드는 기다리지 않고 바로 화면(달력·메뉴)을 고침. 예전에는 둘을 차례로 보내 약 0.9초 → 이제 약 0.45초.
- 입력 중 표시: AI 답·쿨메신저 조작·PDF 바꾸기처럼 오래 걸리는 동안 텔레그램 위쪽에 '입력 중…' 을 계속 보여 줌.
"""

import contextlib
import queue

from .common import *  # noqa: F401,F403

IDLE_MAX = 50          # 이보다 오래 쉰 연결은 다시 쓰지 않음 (초)
POOL_KEEP = 4          # 주소마다 남겨 두는 쉬는 연결 수
TYPING_EVERY = 4.5     # 텔레그램의 '입력 중' 표시는 5초 뒤 꺼져서 그 전에 다시 보냄


class NetMixin:
    def net_setup(self):
        self.pool = {}                    # 주소 → [(연결, 마지막으로 쓴 때)] 쉬고 있는 연결 (모든 스레드가 같이 씀)
        self.pool_lock = threading.Lock()
        self.direct_cache = {}
        self.quick_queue = queue.Queue()  # 기다리지 않고 보낼 것 (단추 답 등)
        self.quick_thread = None

    # ---- 텔레그램 API ----
    @property
    def token(self):
        return self.config["telegram_token"]

    def api(self, method, params=None, timeout=35):
        if method == "getUpdates":   # 25초마다 묻는 것은 기록하지 않음 (오류는 note_error 가 바뀔 때만 남김)
            return self._api(method, params, timeout)
        start, params = time.monotonic(), self.covered(params or {})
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

    def covered(self, params):
        """보내기 직전 한 곳: 설정 '학생 이름 가리기'를 켰으면 글·단추의 이름을 가림 (12-28 점검 TG12: 글마다 따로 가려
        검색·요약·브리핑이 빠져 있었음). AS_IS 가 든 글은 원문이라 표시만 떼고 그대로."""
        text = params.get("text")
        if isinstance(text, str) and AS_IS in text:
            return {**params, "text": text.replace(AS_IS, "")}
        if not self.config["telegram_mask_names"]:
            return params
        out = dict(params)
        if isinstance(text, str):
            out["text"] = self.mask(text)
        rows = (params.get("reply_markup") or {}).get("inline_keyboard")
        if rows:
            out["reply_markup"] = {"inline_keyboard": [[{**b, "text": self.mask(b.get("text"))} for b in row] for row in rows]}
        return out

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

    # ---- 빠른 보내기 (2026-12-08): 답을 기다릴 필요 없는 것은 따로 도는 스레드가 보냄 ----
    def quick(self, method, params, timeout=10):
        """기다리지 않고 보냄. 시험(sync)은 그 자리에서 보냄. 실패해도 조용히 (단추 표시 끄기·입력 중 표시뿐)."""
        if self.sync:
            return self._quick_send(method, params, timeout)
        self.quick_queue.put((method, params, timeout))
        if not (self.quick_thread and self.quick_thread.is_alive()):
            self.quick_thread = threading.Thread(target=self._quick_loop, name="telegram-quick", daemon=True)
            self.quick_thread.start()
        return None

    def _quick_loop(self):
        while True:
            try:
                job = self.quick_queue.get(timeout=60)
            except queue.Empty:
                return   # 1분 동안 보낼 것이 없으면 끝냄 (다음에 quick 이 다시 켬)
            self._quick_send(*job)

    def _quick_send(self, method, params, timeout):
        try:
            self.api(method, params, timeout=timeout)
        except (urllib.error.URLError, OSError, RuntimeError, ValueError):
            pass

    @contextlib.contextmanager
    def typing(self, cid, action="typing"):
        """오래 걸리는 일을 하는 동안 텔레그램에 '입력 중…'(또는 '파일 보내는 중…') 표시를 계속 보여 줌."""
        done = threading.Event()

        def keep():
            while True:
                self._quick_send("sendChatAction", {"chat_id": cid, "action": action}, 10)
                if done.wait(TYPING_EVERY):
                    return
        if cid and self.token and not self.sync:
            threading.Thread(target=keep, name="telegram-typing", daemon=True).start()
        try:
            yield
        finally:
            done.set()

    def background(self, target, args, name, action="typing"):
        """오래 걸리는 일을 따로 도는 스레드로. 그동안 텔레그램에 '입력 중…' 표시 (args 첫째가 채팅 번호)."""
        def run():
            with self.typing(args[0], action):
                target(*args)
        threading.Thread(target=run, name=name, daemon=True).start()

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

    def borrow(self, base):
        """쉬고 있는 연결 중 가장 최근에 쓴 것을 빌림. 너무 오래 쉰 것은 닫고 버림. 없으면 None."""
        now = time.monotonic()
        with self.pool_lock:
            idle = self.pool.get(base) or []
            while idle:
                conn, used = idle.pop()
                if now - used <= IDLE_MAX:
                    return conn
                conn.close()
        return None

    def give_back(self, base, conn):
        with self.pool_lock:
            idle = self.pool.setdefault(base, [])
            idle.append((conn, time.monotonic()))
            while len(idle) > POOL_KEEP:
                idle.pop(0)[0].close()

    def keepalive_post(self, base, url, data, timeout):
        """쉬고 있는 연결을 빌려 씀(스레드가 달라도). 서버가 닫은 연결이면 새로 열어 한 번만 다시 보냄."""
        parts = urllib.parse.urlsplit(url)
        path = parts.path + (f"?{parts.query}" if parts.query else "")
        for attempt in (0, 1):
            conn = self.borrow(base) if attempt == 0 else None
            reused = conn is not None
            if conn is None:
                cls = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
                conn = cls(parts.hostname, parts.port, timeout=timeout)
            try:
                conn.timeout = timeout
                if conn.sock:
                    conn.sock.settimeout(timeout)
                conn.request("POST", path, body=data, headers={"Content-Type": "application/json", "Connection": "keep-alive"})
                r = conn.getresponse()
                raw = r.read()
            except BaseException as e:
                conn.close()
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
            else:
                self.give_back(base, conn)
            if r.status >= 400:   # 예전과 같게 HTTPError (409 Conflict 처리·오류 문구가 그대로 동작)
                raise urllib.error.HTTPError(url, r.status, r.reason, r.headers, io.BytesIO(raw))
            return raw
        raise urllib.error.URLError("연결 실패")
