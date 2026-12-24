"""남이 만든 웹 쪽을 안전하게 열기 (PR 2c, 교과서 밖 추천의 출처 확인). 이 PC·학교 안 장비를 가리키는 주소는 열지 않음.

- https·믿을 곳(webcheck.trust)만. 다른 주소로 넘기면 그 주소도 다시 검사하고, 이어진 뒤에도 상대가 인터넷 주소인지 한 번 더 봄.
- 한 곳 8초(처음부터 끝까지)·3MB(압축을 푼 뒤), 한 번에 네 곳(같은 사이트는 하나씩), 모두 40초. robots.txt 가 막는 곳은 열지 않고, 거절하면 다시 조르지 않음.
- 쿠키·로그인·어디서 왔는지(Referer)를 보내지 않고 학교·앱 이름도 알리지 않음. 받은 글은 돌려주기만 하고 저장·기록하지 않음.
"""

import http.client
import ipaddress
import socket
import threading
import time
import urllib.error
import urllib.request
import urllib.robotparser
import zlib
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

from . import webcheck

ONE, ALL, WORKERS = 8, 40, 4          # 한 곳·모두 기다릴 초, 한 번에 여는 수
MAX_PAGE, MAX_ROBOTS = 3 * 1024 * 1024, 200 * 1024
AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
HTML = ("text/html", "application/xhtml+xml")


class WebError(Exception):
    """열지 못함. why: 세어 볼 때 쓰는 짧은 까닭(blocked·robots·refused·slow·big·pdf·other)."""

    def __init__(self, why):
        super().__init__(why)
        self.why = why


def _public(ip):
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return ip.is_global and not ip.is_multicast   # 사설·링크로컬·예약·이 PC 자신이 아닌 진짜 인터넷 주소


def is_loopback(host):
    """인터넷이 아닌 곳을 가리키는 주소인지: 이 PC 자신(127.0.0.1 등, 업무 데스크·LM Studio)과
    0.6.29 부터 학교 안 네트워크(192.168.·10.·172.16~31. 공유기·프린터 같은 장비)·특수 주소도.
    쪽지를 보낸 사람이 그림 주소로 학교 안 장비를 대신 읽게 만들지 못하게."""
    host = (host or "").strip("[]").lower()
    if not host or host == "localhost" or host.endswith(".localhost"):
        return True
    try:
        infos = socket.getaddrinfo(host, None)
    except (OSError, UnicodeError):
        return False   # 이름을 못 찾으면 어차피 내려받기가 실패함
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0].split("%", 1)[0])
        except ValueError:
            continue
        if not _public(ip):
            return True
    return False


class _Https(http.client.HTTPSConnection):
    opened = None   # 이 부름에서 이은 연결들(시간이 다 되면 _open 이 끊음)

    def connect(self):
        super().connect()
        if self.opened is not None:
            self.opened.append(self.sock)
        # 검사할 때와 이을 때 주소가 바뀌었을 수 있음. 학교 프록시를 거치면 상대가 프록시라 보지 않음
        if not self._tunnel_host and not _public(ipaddress.ip_address(self.sock.getpeername()[0].split("%", 1)[0])):
            self.close()
            raise WebError("blocked")


class _Handler(urllib.request.HTTPSHandler):
    def __init__(self, opened):
        super().__init__()
        self.opened = opened

    def https_open(self, req):
        return self.do_open(type("_One", (_Https,), {"opened": self.opened}), req)


def allowed(url):
    return bool(webcheck.trust(url)) and not is_loopback(urlsplit(url).hostname)


class _Redirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 5

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed(newurl):
            raise WebError("blocked")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _cut(opened):
    for sock in opened:
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


def _open(url, limit, timeout=ONE):
    """→ (바이트, 종류, 글자 모양, 마지막 주소). 시험은 이 함수를 바꿔 끼움.
    urllib 의 timeout 은 한 번 읽을 때마다의 한도라, 조금씩 천천히 보내며 붙잡는 곳은 타이머가 연결을 끊음."""
    until, opened = time.monotonic() + timeout, []
    opener = urllib.request.build_opener(_Handler(opened), _Redirect())
    req = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "text/html", "Accept-Language": "ko,en;q=0.8"})
    timer = threading.Timer(timeout, _cut, (opened,))
    timer.daemon = True
    timer.start()
    try:
        with opener.open(req, timeout=timeout) as r:
            data = b""
            while part := r.read1(65536):
                data += part
                if len(data) > limit:
                    raise WebError("big")
                if time.monotonic() > until:
                    raise WebError("slow")
            if time.monotonic() > until:   # 끊겨서 끝난 것은 온전한 쪽이 아님
                raise WebError("slow")
            return _unzip(data, r.headers.get("Content-Encoding", ""), limit), r.headers.get_content_type(), r.headers.get_content_charset() or "", r.geturl()
    except (OSError, http.client.HTTPException):
        if time.monotonic() > until:
            raise WebError("slow") from None
        raise
    finally:
        timer.cancel()
        for sock in opened:
            sock.close()


def _unzip(data, how, limit):
    """달라고 하지 않아도 압축해 보내는 곳이 있음. 작은 파일이 크게 풀리는 것도 limit 에서 멈춤."""
    if how.strip().lower() in ("", "identity"):
        return data
    if how.strip().lower() not in ("gzip", "x-gzip"):
        raise WebError("other")
    try:
        out = zlib.decompressobj(31).decompress(data, limit + 1)
    except zlib.error:
        raise WebError("other") from None
    if len(out) > limit:
        raise WebError("big")
    return out


def _robots(url):
    """그 사이트의 robots.txt → 이 주소를 열어도 되는지 답하는 것. 못 읽으면(404 말고) 열지 않음."""
    u = urlsplit(url)
    rules = urllib.robotparser.RobotFileParser()
    try:
        data, kind, _, _ = _open(f"https://{u.netloc}/robots.txt", MAX_ROBOTS)
        rules.parse(data.decode("utf-8", "replace").lstrip("\ufeff").splitlines() if kind not in HTML else [])
    except urllib.error.HTTPError as e:
        e.close()
        if e.code not in (404, 410):
            raise WebError("robots") from None
        rules.parse([])
    return rules


def page(url, robots=None):
    """웹 쪽 하나 → webcheck.read 결과 + url. 못 열면 WebError."""
    if not allowed(url):
        raise WebError("blocked")
    robots = {} if robots is None else robots
    host = urlsplit(url).netloc
    try:
        if host not in robots:
            robots[host] = _robots(url)
        if not robots[host].can_fetch("*", url):
            raise WebError("robots")
        data, kind, charset, last = _open(url, MAX_PAGE)
    except urllib.error.HTTPError as e:
        e.close()
        raise WebError("refused") from None
    except WebError:
        raise
    except (OSError, http.client.HTTPException, ValueError) as e:   # URLError·시간 넘음·인증서 오류
        raise WebError("slow" if "timed out" in str(e) else "other") from None
    if kind not in HTML:
        raise WebError("pdf" if kind == "application/pdf" else "other")
    if not allowed(last):
        raise WebError("blocked")
    return {**webcheck.read(data, charset), "url": last}


def pages(urls, stop=lambda: False):
    """여러 쪽 → ([열린 쪽], {못 연 까닭: 수}). 차례는 urls 그대로."""
    until, locks, robots = time.monotonic() + ALL, {}, {}
    guard = threading.Lock()

    def one(url):
        with guard:
            lock = locks.setdefault(urlsplit(url).netloc, threading.Lock())
        with lock:
            if stop() or time.monotonic() > until:
                raise WebError("slow")
            return page(url, robots)

    pool = ThreadPoolExecutor(WORKERS, thread_name_prefix="webget")
    jobs = [pool.submit(one, u) for u in urls]
    got, why = [], {}
    for j in jobs:
        try:
            got.append(j.result(timeout=max(0.1, until - time.monotonic())))
        except WebError as e:
            why[e.why] = why.get(e.why, 0) + 1
        except TimeoutError:
            why["slow"] = why.get("slow", 0) + 1
    pool.shutdown(wait=False, cancel_futures=True)
    return got, why
