"""깨진 HTML 도 앞에서 뒤로 한 번만 읽기 (2026-12-24). 웹 쪽(desk/webcheck.py)과 쪽지 원문(desk/memohtml.py)이 함께 씀.

파이썬의 HTMLParser 는 깨진 글에서 같은 자리를 거듭 훑고(판마다 다름), 한 번 부른 안에서 멈추면 밖에서 끊을 수도 없음:
윈도우 ZIP 의 3.12 에서 '<a <a <a …' 하나에 30분 넘게 걸림. 여기서는 못 찾은 끝을 다시 찾지 않음. 바깥에서 온 HTML 에 HTMLParser 를 쓰지 않기.
"""
import html
import re
import time

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
P_TAG = re.compile(r"[a-zA-Z][^\s/>]*")
P_GAP, P_NAME, P_IS, P_BARE = re.compile(r"[\s/]*"), re.compile(r"[^\s/>][^\s/>=]*"), re.compile(r"\s*=\s*"), re.compile(r"[^\s>]*")
RAW = {t: re.compile(rf"</{t}(?=[\s/>])", re.I) for t in ("script", "style", "title", "textarea")}   # 닫을 때까지 태그로 읽지 않는 것


def _plain(s):
    try:
        return html.unescape(s) if "&" in s else s
    except ValueError:   # &# 뒤에 숫자가 수천 자리
        return s


class TooMuch(Exception):
    """정한 시간이나 깊이를 넘음."""


class Scanner:
    """handle_starttag(tag, [(이름, 값)])·handle_endtag(tag)·handle_data(글) 을 채워 씀. 태그와 속성 이름은 소문자로 옴."""

    def feed(self, text, until=None):
        at, n, size, never = 0, 0, len(text), set()
        while at < size:
            n += 1
            if until and not n % 256 and time.monotonic() > until:
                raise TooMuch
            lt = text.find("<", at)
            if lt != at:   # 다음 태그 앞까지 글
                self.handle_data(_plain(text[at:lt if lt > 0 else size]))
                if lt < 0:
                    return
            if text.startswith("<!--", lt):
                end = text.find("-->", lt + 4)
                at = end + 3 if end >= 0 else size
            elif text.startswith(("<!", "<?", "</"), lt):
                end = text.find(">", lt + 2)
                if end < 0:
                    return
                if m := text[lt + 1] == "/" and P_TAG.match(text, lt + 2, end):
                    self.handle_endtag(m[0].lower())
                at = end + 1
            elif m := P_TAG.match(text, lt + 1):
                tag = m[0].lower()
                attrs, at = self._attrs(text, m.end())
                if at < 0:   # 태그가 끝나지 않고 쪽이 끝남
                    return
                self.handle_starttag(tag, attrs)
                if text[at - 2] == "/" and tag not in VOID:
                    self.handle_endtag(tag)
                elif tag in RAW and tag not in never:
                    if m := RAW[tag].search(text, at):
                        body = text[at:m.start()]
                        self.handle_data(body if tag in ("script", "style") else _plain(body))
                        at = m.start()
                    elif tag in ("script", "style"):
                        return
                    else:
                        never.add(tag)
            else:
                self.handle_data("<")
                at = lt + 1

    @staticmethod
    def _attrs(text, at):
        """태그 이름 뒤부터 → ([(이름, 값)], '>' 다음 자리). 끝이 없으면 자리가 -1."""
        out = []
        while True:
            at = P_GAP.match(text, at).end()
            if at >= len(text):
                return out, -1
            if text[at] == ">":
                return out, at + 1
            m = P_NAME.match(text, at)
            name, value, at = m[0].lower(), "", m.end()
            if m := P_IS.match(text, at):
                at = m.end()
                if text[at:at + 1] in ('"', "'"):
                    end = text.find(text[at], at + 1)
                    if end < 0:
                        return out, -1
                    value, at = text[at + 1:end], end + 1
                else:
                    m = P_BARE.match(text, at)
                    value, at = m[0], m.end()
            if len(out) < 100:
                out.append((name, _plain(value)))
