"""웹 게시 1단계(H1): PC 도우미가 '공식 웹 주소'에서 연 화면의 요청을 받는 규칙 한 곳.

선생님 결정(2026-12-07): 화면만 웹, 기록은 PC. 화면 파일은 웹 주소에서 받고,
학생 기록·파일·쿨메신저·AI 는 지금처럼 이 PC 의 도우미(desk/server.py)가 맡습니다.

- 받는 웹 주소는 OFFICIAL_ORIGIN **하나만**입니다. 코드에 박아 두고 화면·설정에서는 바꿀 수 없습니다.
  (GitHub Pages 처럼 다른 페이지와 같이 쓰는 주소는 안 됨 — 그중 하나라도 뚫리면 도우미에 말을 걸 수 있으므로)
- Host 검사(127.0.0.1:포트)와 토큰 검사는 그대로입니다. 웹 화면도 토큰이 있어야 자료를 받습니다.
- 토큰은 /open 이 공식 주소로만 넘겨 줍니다. 주소의 '#' 뒤에 실어서 웹 서버로는 가지 않고,
  화면이 받자마자 주소창에서 지웁니다(H2). 다른 사이트가 /open 을 불러도 토큰은 공식 주소로만 갑니다.
- /api/hello 는 토큰 없이 '도우미가 켜져 있는지·판 번호'만 알려 줍니다(학생 정보 없음).
- 웹에는 판(버전)마다 화면을 /v/<판>/ 에 따로 둡니다(H3, tools/build_web.py). /open 은 늘 **이 도우미와 같은 판**
  화면으로 보내므로, 웹 화면이 먼저 새 판이 되어도 아직 업데이트 안 한 PC 와 짝이 어긋나지 않습니다.
- 아직(H1~H3) 화면은 지금처럼 PC(127.0.0.1)에서 열립니다. 웹 주소로 여는 것은 H4 에서 바꿉니다.
"""

import re
from urllib.parse import urlencode

from . import VERSION

# Firebase Hosting 전용 사이트 이름(평가 클라우드 td-eval-90696 프로젝트에 사이트만 더함, 선생님이 고른 이름 '쌤이지').
# 웹 주소를 바꾸려면 **이 줄 하나만** 고침 — 배포 설정(tools/build_web.py 가 만드는 firebase.json)·배포 확인·시험이 모두 여기서 읽음.
SITE = "ssaem-easy"
OFFICIAL_ORIGIN = f"https://{SITE}.web.app"

# 화면과 도우미 사이의 약속 판. 짝은 판 번호(VERSION)로 정확히 맞추므로 지금은 알림용(versions.json 에도 적음).
API_LEVEL = 1

# 웹에 올린 판별 화면 자리: https://…/v/0.6.190/  (tools/build_web.py 가 이 모양으로 만듦)
HOSTED_PREFIX = "/v/"
_HOSTED_RE = re.compile(r"^/v/[0-9][0-9A-Za-z.-]{0,30}(?=/|$)")

HELLO_PATH = "/api/hello"
OPEN_PATH = "/open"

# 웹 화면이 보내는 요청 모양 (사전 확인 답에 그대로 씀)
CORS_METHODS = "GET, POST, PUT, PATCH, DELETE"
CORS_HEADERS = "content-type, x-desk-token, x-desk-client, x-desk-active, x-desk-meta"

# /open?next=… 로 돌아갈 화면 안 경로 (예: /v/0.6.190/). 공식 주소 안의 경로만, 이상한 글자는 맨 앞(/)으로.
NEXT_RE = re.compile(r"^/[A-Za-z0-9._~/-]{0,200}$")


def is_web_origin(origin):
    """공식 웹 주소에서 연 화면의 요청인지."""
    return origin == OFFICIAL_ORIGIN


def hello(port):
    """토큰 없이 주는 인사: 도우미가 켜져 있는지, 어떤 판인지만."""
    return {"app": "teacher-desk", "version": VERSION, "api": API_LEVEL, "port": int(port),
            "web": OFFICIAL_ORIGIN, "path": hosted_path()}


def safe_next(path):
    if not path or not NEXT_RE.match(path) or "//" in path or ".." in path:
        return "/"
    return path


def hosted_path(inner="/"):
    """이 도우미와 같은 판 화면의 웹 경로. 화면이 보낸 경로에 다른 판(/v/…)이 붙어 있으면 떼고 이 판으로."""
    inner = _HOSTED_RE.sub("", safe_next(inner), count=1) or "/"
    return f"{HOSTED_PREFIX}{VERSION}{inner}"


def open_location(token, port, next_path=None, home=False):
    """도우미의 /open 이 되돌려 보낼 주소: 공식 웹 주소의 같은 판 화면 + '#' 뒤에 토큰·포트.
    home: 업무 데스크가 스스로 연 창(/open?home=1)이라는 표시 — 화면이 이 브라우저에 기억해 두고, 표시가 없는
    다른 브라우저에서는 교육과정·채점 창(자료가 업무 데스크 창 브라우저에 있음)을 열기 전에 막음 (H4)."""
    params = {"desk-token": token, "desk-port": int(port)}
    if home:
        params["desk-home"] = 1
    return OFFICIAL_ORIGIN + hosted_path(next_path) + "#" + urlencode(params)
