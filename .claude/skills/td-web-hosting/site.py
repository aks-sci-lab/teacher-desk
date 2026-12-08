# 공식 웹 주소 흉내: tools/build_web.py 로 만든 폴더를 Firebase 처럼 https 로 줌 (머리글·404·폴더 / 끝 맞춤 그대로)
#   python3 site.py <만든 폴더(dist/web)> <cert.pem> <key.pem>     # 127.0.0.1:443 (root 필요)
import http.server, json, os, ssl, sys

ROOT, CERT, KEY = sys.argv[1], sys.argv[2], sys.argv[3]
CONF = json.load(open(os.path.join(os.path.dirname(os.path.abspath(ROOT)), "firebase.json")))["hosting"]
HEADERS = [(h["key"], h["value"]) for h in CONF["headers"][0]["headers"]]


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *a):
        pass

    def end_headers(self):
        for k, v in HEADERS:
            self.send_header(k, v)
        super().end_headers()

    def send_error(self, code, message=None, explain=None):
        if code == 404:
            body = open(os.path.join(ROOT, "404.html"), "rb").read()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().send_error(code, message, explain)

    def list_directory(self, path):
        self.send_error(404)


H.extensions_map[".js"] = H.extensions_map[".mjs"] = "text/javascript"
s = http.server.ThreadingHTTPServer(("127.0.0.1", 443), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(CERT, KEY)
s.socket = ctx.wrap_socket(s.socket, server_side=True)
s.serve_forever()
