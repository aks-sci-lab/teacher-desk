# 가짜 자료(tests/test_collect.Env)로 PC 도우미를 127.0.0.1:8770 에 켬 (텔레그램 토큰 없음)
#   python3 helper.py <저장소 폴더>
import sys
from http.server import ThreadingHTTPServer

sys.path.insert(0, sys.argv[1])
from desk.server import App, make_handler  # noqa: E402
from desk.telegram import Bot  # noqa: E402
from tests.test_collect import Env  # noqa: E402

env = Env()
app = App(env.db, env.config, env.collector, Bot(env.db, env.config, env.collector))
env.config.values["port"] = 8770
httpd = ThreadingHTTPServer(("127.0.0.1", 8770), make_handler(app))
httpd.serve_forever()
