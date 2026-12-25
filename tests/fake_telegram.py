"""시험용 가짜 텔레그램 서버 (진짜 텔레그램에 연결하지 않고 봇을 시험)."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class FakeTelegram:
    def __init__(self, port=0):
        self.updates, self.sent, self.calls, self.docs, self.edited = [], [], [], [], []
        self.files, self.deleted, self.fail_delete = {}, [], False   # 받은 파일 시험 (0.5.84)
        self.fail_photo = False   # 사진을 거절하는 텔레그램 (0.6.2)
        self.reactions = []       # 메시지에 단 반응 (텔레그램 개편 T1: 꺼져 있던 동안 온 명령에 😴)
        self.next_id = 1
        self.connections = 0       # 새로 연 연결 수 (연결 다시 쓰기 시험)
        self.connect_delay = 0.0   # 새 연결마다 기다리는 초 (실제 TLS 연결 비용 흉내)
        self.reply_delay = {}      # 방법 이름 → 답하기 전 기다리는 초 (느린 텔레그램 흉내)
        self.drop_next = False     # 다음 답을 보낸 뒤 말없이 연결을 닫음 (오래 쉬어 서버가 닫은 연결 흉내)
        self.poll_wait = 0.05      # getUpdates 가 새 소식을 기다리는 최대 초 (진짜는 25초 — 짧게 해야 시험 끝에 봇이 빨리 멈춤)
        self.cond = threading.Condition()
        fake = self

        class H(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"   # 진짜 텔레그램처럼 연결을 계속 열어 둠 (Connection: close 면 닫음)
            disable_nagle_algorithm = True   # 머리·본문을 따로 쓸 때 생기는 40ms 지연 없이

            def log_message(self, *a):
                pass

            def setup(self):
                fake.connections += 1
                if fake.connect_delay:
                    import time
                    time.sleep(fake.connect_delay)
                super().setup()

            def do_POST(self):
                raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                method = self.path.rsplit("/", 1)[-1]
                if (self.headers.get("Content-Type") or "").startswith("multipart/form-data"):
                    fake.calls.append(method)
                    fake.docs.append(raw)   # 보낸 파일 (sendDocument)
                    if method == "sendPhoto" and fake.fail_photo:   # 텔레그램이 사진으로 못 받는 그림
                        return self.reply_error("Bad Request: PHOTO_INVALID_DIMENSIONS")
                    return self.reply({"message_id": 0})
                body = json.loads(raw or b"{}")
                if self.path == "/_push":
                    fake.push(body["text"], body.get("chat_id", 111))
                    return self.reply(True)
                fake.calls.append(method)
                if fake.reply_delay.get(method):
                    import time
                    time.sleep(fake.reply_delay[method])
                if method == "getUpdates":
                    offset = body.get("offset") or 0
                    with fake.cond:
                        fake.cond.wait_for(lambda: any(u["update_id"] >= offset for u in fake.updates),
                                           timeout=min(body.get("timeout", 0), fake.poll_wait))
                        res = [u for u in fake.updates if u["update_id"] >= offset]
                    return self.reply(res)
                if method == "sendMessage":
                    fake.sent.append(body)
                    return self.reply({"message_id": len(fake.sent)})
                if method == "editMessageText":
                    fake.edited.append(body)
                if method == "getMe":
                    return self.reply({"id": 1, "is_bot": True, "username": "td_test_bot"})
                if method == "setMessageReaction":
                    fake.reactions.append(body)
                if method == "getFile":
                    return self.reply({"file_id": body["file_id"], "file_path": f"documents/{body['file_id']}"})
                if method == "deleteMessage":
                    if fake.fail_delete:
                        return self.reply_error("message can't be deleted")
                    fake.deleted.append(body)
                return self.reply(True)

            def do_GET(self):
                if self.path == "/_sent":
                    return self.reply(fake.sent)
                if "/file/bot" in self.path:   # 파일 내려받기
                    data = fake.files.get(self.path.rsplit("/", 1)[-1])
                    if data is None:
                        return self.send_error(404)
                    self.send_response(200)
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    return self.wfile.write(data)
                self.send_error(404)

            def reply_error(self, description):
                data = json.dumps({"ok": False, "description": description}).encode()
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def reply(self, result):
                data = json.dumps({"ok": True, "result": result}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                if fake.drop_next:
                    fake.drop_next = False
                    self.close_connection = True
                self.wfile.write(data)

        self.httpd = ThreadingHTTPServer(("127.0.0.1", port), H)
        self.port = self.httpd.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()

    def push(self, text, chat_id=111, chat_type="private", date=None):
        with self.cond:
            msg = {"message_id": self.next_id, "text": text, "chat": {"id": chat_id, "type": chat_type}}
            if date is not None:
                msg["date"] = date   # 보낸 시각 (epoch 초)
            self.updates.append({"update_id": self.next_id, "message": msg})
            self.next_id += 1
            self.cond.notify_all()

    def push_button(self, data, chat_id=111, message_id=1):
        with self.cond:
            self.updates.append({"update_id": self.next_id, "callback_query": {
                "id": f"q{self.next_id}", "data": data, "from": {"id": chat_id},
                "message": {"message_id": message_id, "chat": {"id": chat_id, "type": "private"}}}})
            self.next_id += 1
            self.cond.notify_all()

    def close(self):
        self.httpd.shutdown()


if __name__ == "__main__":
    import sys
    import time
    f = FakeTelegram(int(sys.argv[1]) if len(sys.argv) > 1 else 8799)
    print("fake telegram on", f.base, flush=True)
    while True:
        time.sleep(3600)
