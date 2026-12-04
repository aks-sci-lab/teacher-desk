"""쿨메신저로 쪽지 보내기 — 쿨메신저 창을 대신 조작 (0.6.5, 선생님 요청 2026-11-17).

쿨메신저에는 다른 프로그램이 쪽지를 보내게 하는 공개 기능이 없고, 서버와는 쿨메신저만 쓰는 암호화 방식으로
주고받습니다(설치 폴더 점검 결과). 그래서 이 PC 에 켜진 쿨메신저 창을 사람 대신 누릅니다:

1. 메인 창 조직도(SysTreeView32 3013)에서 받는 사람을 찾아 두 번 클릭 신호 → 새 쪽지 창(보내기 단추 3249)
2. 받는 사람 칩이 정확히 그 사람 1명인지 확인
3. 제목 칸(Edit 4362)에 글 넣기, 본문(크롬 방식 편집기)은 접근성 기능으로 커서를 넣고 글자 신호로 넣은 뒤 다시 읽어 확인
4. 받는 사람을 한 번 더 확인하고 [보내기] 눌림 신호 → 창이 닫히면 보낸 것

0.6.110: 창을 앞으로 가져오지 않음 (선생님 요청 2026-12-04, 학교 PC 실측 2026-12-01). 진짜 마우스·키보드·클립보드 대신
쿨메신저 창에 신호만 보냄(winui '창을 앞으로 가져오지 않고 조작') → 선생님이 다른 창에서 타자를 쳐도 겹치지 않고,
화면이 잠겨 있어도 보냄. 새 쪽지 창·메시지관리함은 화면에 잠깐 뜨지만 입력을 가져가지 않음.

지키는 것:
- 선생님이 텔레그램에서 받는 사람·제목·내용을 보고 [보내기]를 누른 것만 보냄 (이 모듈은 확인 단추를 부르지 않음)
- 클릭 신호를 보내기 전에 그 자리가 정말 그 사람·그 줄인지 확인. 어긋나면 멈춤
- 먼저 열려 있던 쪽지 창은 [닫기]로 닫고 시작 (선생님 결정, 그 창의 글은 보내지 않고 버려짐)
- 중간에 멈추면 이번에 쓰던 쪽지 창은 열어 둠(보내지 않음) — 선생님이 PC 에서 마저 보내거나 닫음
- (0.6.28~0.6.109) 화면이 잠겨 있으면 Locked 로 대기했음. 0.6.110 부터 실제 창 조작은 잠금과 관계없어 Locked 를 내지 않음
  (Locked·Away 와 텔레그램 대기 줄은 남겨 둠, 시험용 가짜 창과 예전 대기분 처리용)
- 한 번에 한 통만 (다른 보내기가 진행 중이면 기다리지 않고 거절)
- 기록(db.log)에는 받는 사람 이름·내용을 남기지 않음
- 0.6.106 업데이트 대응: 단추 번호는 버전별 표(coolprofile.py)에서 가져오고, 누르기 전에 메인 창·쓰기 창·메시지관리함이
  표와 같은 모양(번호·창 종류)인지 확인. 다르면 아무것도 누르지 않거나(쓰기 창이면 열어 둔 채) 멈춤.
  처음 보는 쿨메신저 버전이면 첫 보내기는 [보내기] 직전에 멈추고 선생님이 눈으로 확인 (NeedsConfirm)
"""

import os
import re
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

from . import coolmsg, coolprofile, winui

EXE = coolprofile.EXE
# 젠투 5.75.80.2 번호 (학교 PC 확인). 실제로 누를 때는 WinUI.ids (버전별 표 coolprofile.KNOWN) 를 씀 — 0.6.106
_BASE = coolprofile.KNOWN[coolprofile.BASELINE]["ids"]
ID_TREE, ID_SEARCH = _BASE["tree"], _BASE["search"]                           # 메인 창: 조직도 3013, 검색칸 1708
ID_SEND, ID_CLOSE, ID_TITLE = _BASE["send"], _BASE["close"], _BASE["title"]   # 쓰기 창: 보내기 3249, 닫기 1440, 제목 4362
ID_CHIP_DELETE = _BASE["chip_delete"]      # 받는 사람 칩마다 붙은 지우기 단추 8010
ID_TO_SELF = _BASE["to_self"]              # [나에게 보내기] 1661 (나에게는 예약전송으로만 보내짐)
CONFIRM_OK = 5025                          # '이 창을 닫으시겠습니까?' 확인 창의 [확인] (학교 PC 2026-12-01)
ID_MANAGER_OPEN = _BASE["manager_open"]    # 메인 창: 메시지관리함 열기 3016
ID_LIST, ID_INBOX, ID_SAVE_ALL = _BASE["list"], _BASE["inbox"], _BASE["save_all"]   # 관리함: 목록 3195, 받은메시지 4337, 모든파일 저장 3320
DOWNLOAD_KEY = r"Software\Jiransoft\CoolMsg50\Option\GetFile"   # DownPath: 쿨메신저가 받은 파일을 두는 폴더
SAVE_WAIT, SETTLE = 60.0, 2.0
LIST_WAIT = 6.0
ATTACH_LIMIT = 10
BODY_CLASS = coolprofile.KNOWN[coolprofile.BASELINE]["body_class"]
OPEN_WAIT, CLOSE_WAIT, BODY_WAIT = 6.0, 10.0, 4.0
TITLE_LIMIT, BODY_LIMIT = 100, 4000
REPLY_PREFIX = "RE: "
# 조직도 글 → 이름: 학교 PC 는 '(홍길동)8661(교무기획2)'·'(홍길동)' 모양 (앞 괄호 안이 이름), '홍길동 1234' 모양도 받음
P_LABEL_NAME = re.compile(r"^\(?\s*([가-힣A-Za-z]+(?:\s[A-Za-z]+)*)")

_lock = threading.Lock()


class SendError(Exception):
    """보내지 못함. left_open 이면 쓰던 쪽지 창이 PC 에 열려 있음."""

    def __init__(self, message, left_open=False):
        super().__init__(message)
        self.left_open = left_open


class Locked(SendError):
    """PC 화면이 잠겨 있어 시작하지 않음 (아무것도 누르지 않음). 잠금이 풀리면 다시 하면 됨."""


class Away(SendError):
    """쿨메신저 창을 맨 앞으로 올리지 못해 시작하지 않음 (아무것도 누르지 않음). 모니터 꺼짐·화면 보호기·다른 창 때문일 수 있어
    텔레그램이 대기해 두었다가 1분마다 다시 해 봄 (0.6.28)."""


class Busy(SendError):
    """다른 쪽지 보내기·첨부 받기가 쿨메신저 창을 쓰는 중 (아무것도 누르지 않음)."""


class Active(SendError):
    """선생님이 PC 를 쓰는 중(잠깐 사이 마우스·키보드를 씀)이라 저절로 하는 창 조작을 하지 않음 (아무것도 누르지 않음).
    0.6.109: 선생님이 시키지 않은 일(그림 첨부 자동 받기)이 타자 치는 중에 쿨메신저 창을 앞으로 띄우지 않게."""


class Mismatch(SendError):
    """쿨메신저 창 모양(단추 번호·종류)이 버전별 표와 달라 멈춤 — 업데이트로 바뀌었을 수 있음 (0.6.106)."""


class NeedsConfirm(SendError):
    """처음 보는 쿨메신저 버전이라 [보내기]를 누르기 직전에 멈춤. 쓰던 쪽지 창은 열어 둠 (0.6.106, 중계기화 6장 5번)."""


def mismatch_text(problems):
    return ("쿨메신저 창 모양이 예상과 달라(쿨메신저가 업데이트되었을 수 있음) 누르지 않고 멈췄습니다: "
            + "; ".join(problems[:3])
            + ". PC 에서 'py tools\\cool_diag.py 창' 으로 구조 점검 파일(이름·내용 없음)을 만들어 개발 쪽에 보내 주세요.")


IDLE_BEFORE_SEND = 8.0   # 대기 쪽지: 잠금을 푼 뒤 마우스·키보드를 이만큼(초) 안 쓸 때 보냄 (쓰는 중에 창을 뺏지 않게)


def label_name(label):
    """조직도 항목 글에서 이름만 ('홍길동 1234/과학' → '홍길동')."""
    m = P_LABEL_NAME.match((label or "").strip())
    return m.group(1) if m else ""


def clean_name(name):
    """'홍길동(과학과)'·'홍길동 선생님' → '홍길동' (보낸 사람 칸·텔레그램에 쓴 이름)."""
    name = (name or "").strip()
    if name.startswith("("):   # '(홍길동)8661' 모양은 괄호 안이 이름
        name = name[1:]
    name = re.split(r"[()\[/<]", name, maxsplit=1)[0].strip()
    name = re.sub(r"\s*(선생님|샘|쌤|님|교사|부장|교감|교장)$", "", name)
    return label_name(name)


def reply_title(title):
    title = " ".join((title or "").split())
    if title.upper().startswith(("RE:", "RE :")):
        return title[:TITLE_LIMIT]
    return (REPLY_PREFIX + title)[:TITLE_LIMIT] if title else REPLY_PREFIX.strip()


class WinUI:
    """실제 윈도우 조작. 시험에서는 같은 메서드를 가진 가짜로 바꿔 끼움.
    profile: coolprofile.Profile (안 주면 처음 쓸 때 켜진 쿨메신저의 버전을 읽어 정함, 읽기만)."""

    def __init__(self, profile=None, local_path=None):
        self._profile = profile
        self._local_path = local_path

    def profile(self):
        if self._profile is None:
            running = []
            if winui.IS_WINDOWS:   # 켜진 쿨메신저의 실행 파일 경로 (설치 폴더 찾기, 읽기만)
                try:
                    running = [winui.exe_path(winui.pid_of(h)) for h in winui.top_windows(EXE, visible_only=False)[:3]]
                except (winui.Unsupported, OSError):
                    pass
            found = coolprofile.detect(coolprofile.install_dirs(running))
            self._profile = coolprofile.profile_for(found["version"], coolprofile.load_local(self._local_path))
        return self._profile

    @property
    def ids(self):
        return self.profile().ids

    def _lookup(self, window):
        def lookup(cid):
            h = winui.item(window, cid) if cid else None
            return winui.class_name(h) if h else None
        return lookup

    def _check(self, part, window, left_open=False):
        problems = coolprofile.check(self.profile(), part, self._lookup(window))
        if problems:
            raise Mismatch(mismatch_text(problems), left_open=left_open)

    def preflight(self, main):
        """누르기 전 점검: 메인 창이 표와 같은 모양인지 (아무것도 누르지 않음). 프로필을 돌려줌."""
        self._check("main", main)
        return self.profile()

    def check_compose(self, compose):
        """새로 연 쪽지 쓰기 창의 보내기·닫기·제목 칸 점검 (어긋나면 창을 열어 둔 채 멈춤)."""
        self._check("compose", compose, left_open=True)

    def check_manager(self, manager):
        self._check("manager", manager)

    def require(self, allow_locked=False):
        """윈도우인지 확인. 0.6.110: 창에 신호만 보내므로 화면이 잠겨 있어도 됨 (Locked 를 내지 않음)."""
        winui.need_windows()

    def is_locked(self):
        return winui.IS_WINDOWS and winui.screen_locked()

    def wake(self):
        """0.6.110: 화면을 깨우지 않음 (진짜 마우스를 쓰지 않으므로 필요 없음)."""

    def ready(self):
        """저절로 하는 일(대기 쪽지·그림 첨부 자동 받기)을 해도 될 때: 화면이 잠겨 있거나(창이 떠도 아무도 안 봄)
        선생님이 잠깐(IDLE_BEFORE_SEND) 마우스·키보드를 쓰지 않음. 입력을 뺏지는 않지만 쿨메신저 창이 잠깐 떠서
        타자 치는 중에는 피함."""
        return self.is_locked() or winui.idle_seconds() >= IDLE_BEFORE_SEND

    def main_window(self):
        """쿨메신저 메인 창 (조직도 SysTreeView32 3013 이 있는 창). 트레이로 숨긴 메인 창도 찾음.
        0.6.40: 미리 숨겨 만들어 둔 메시지관리함에도 같은 번호의 조직도가 들어 있는 것으로 보여, 예전에는 그 숨은 관리함을
        메인 창으로 알고 앞으로 띄웠음 → 답장 보낼 때도 빈 메시지관리함만 뜨고 "앞으로 가져오지 못했습니다"로 멈춤 (학교 PC).
        메시지관리함(쪽지 목록 3195 가 있는 창)은 빼고, 보이는 창을 먼저 고름."""
        found, ids = [], self.ids
        tops = winui.top_windows(EXE, visible_only=False)
        for h in tops:
            tree = winui.item(h, ids["tree"])
            if not tree or winui.class_name(tree) != "SysTreeView32":
                continue
            lv = winui.item(h, ids["list"])
            if lv and winui.class_name(lv) == "SysListView32":
                continue
            found.append(h)
        found.sort(key=lambda h: not winui.is_visible(h))
        if found:
            return found[0]
        if tops and self.profile().needs_confirm:   # 켜져 있는데 조직도를 못 찾음 + 확인 전 버전 (0.6.106)
            raise Mismatch(mismatch_text([f"{self.profile().describe()}: 메인 창에서 조직도({ids['tree']})를 찾지 못함"]))
        raise SendError("쿨메신저가 켜져 있지 않거나 로그인 전입니다. 쿨메신저를 켜고 로그인해 주세요.")

    def compose_windows(self):
        return [h for h in winui.top_windows(EXE) if winui.item(h, self.ids["send"])]

    def people(self, main):
        """조직도의 사람 [(핸들, 글, 부서 글)] — 아래 항목이 없는 것을 사람으로 봄."""
        tree = winui.item(main, self.ids["tree"])
        items = winui.tree_items(tree)
        out, path = [], []
        for i, (h, label, depth) in enumerate(items):
            path[depth:] = [label]
            leaf = i + 1 >= len(items) or items[i + 1][2] <= depth
            if leaf and depth > 0 and label_name(label):
                out.append((h, label, path[depth - 1]))
        return out

    def open_compose(self, main, handle, label):
        """조직도 항목 자리에 두 번 클릭 신호를 보내 새 쪽지 창을 엶 (메인 창이 트레이에 숨어 있어도 됨).
        그 자리가 그 사람인지 확인하고 보냄."""
        tree = winui.item(main, self.ids["tree"])
        before = set(self.compose_windows())
        pt = winui.tree_item_point(tree, handle)
        if not pt or not winui.tree_hit_point(tree, pt, handle):
            raise SendError("조직도에서 받는 사람 자리를 확인하지 못해 멈췄습니다.")
        winui.post_click(tree, *pt, double=True)
        end = time.monotonic() + OPEN_WAIT
        while time.monotonic() < end:
            new = [h for h in self.compose_windows() if h not in before]
            if new:
                time.sleep(0.5)   # 칩·편집기가 다 그려질 때까지
                return new[0]
            time.sleep(0.2)
        raise SendError("쪽지 쓰기 창이 열리지 않았습니다.")

    def recipients(self, compose):
        """보이는 받는 사람·참조 칩의 글 (칩마다 지우기 단추 8010 이 붙어 있음)."""
        out = []
        for h in winui.children(compose):
            if winui.is_visible(h) and winui.item_direct(h, self.ids["chip_delete"]):
                out.append(winui.text(h))
        return out

    def set_title(self, compose, title):
        edit = winui.item(compose, self.ids["title"])
        return bool(edit) and winui.set_text(edit, title)

    def paste_body(self, compose, body):
        """본문 넣기 (0.6.110: 클립보드·진짜 키보드 대신). 크롬 편집기 안에 접근성 기능으로 커서를 넣고 글자 신호를 보낸 뒤
        본문을 다시 읽어 그 글이 다 들어갔는지 확인. 못 하면 까닭을 담은 SendError (쪽지 창은 열어 둠)."""
        target = next((h for h in winui.children(compose)
                       if winui.class_name(h) == self.profile().body_class and winui.is_visible(h)), None)
        if not target:
            raise SendError("쪽지 창의 본문 칸을 찾지 못해 보내지 않았습니다.", left_open=True)
        if not winui.web_focus(target):
            raise SendError("쪽지 창의 본문 칸에 글 넣을 자리를 잡지 못해 보내지 않았습니다.", left_open=True)
        if not winui.post_text(target, body):
            raise SendError("본문 글을 넣지 못해 보내지 않았습니다.", left_open=True)
        want = _squash(body)
        end = time.monotonic() + BODY_WAIT + len(body) / 400
        while time.monotonic() < end:   # 신호는 차례로 처리되므로 다 들어갈 때까지 기다림
            time.sleep(0.4)
            if want in _squash(winui.web_text(target) or ""):
                return True
        raise SendError("본문에 넣은 글이 다 들어가지 않아 보내지 않았습니다. PC 의 쪽지 창을 확인해 주세요.", left_open=True)

    def _wait_gone(self, window, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if not winui.is_window(window) or not winui.is_visible(window):
                return True
            time.sleep(0.2)
        return False

    def _press(self, window, cid):
        """window 의 cid 단추에 눌림 신호 (단추가 없거나 꺼져 있으면 False)."""
        button = winui.item(window, cid)
        if not button or not winui.is_visible(button) or not winui.user32.IsWindowEnabled(button):
            return False
        return winui.post_button(window, button)

    def close_compose(self, compose):
        """열려 있던 쪽지 창을 [닫기](1440)로 닫음 (선생님 결정 2026-11-17: 열려 있으면 닫고 보냄). 닫혔으면 True."""
        before = set(winui.top_windows(EXE))
        if not self._press(compose, self.ids["close"]):
            return False
        end = time.monotonic() + 3
        while time.monotonic() < end:
            if not winui.is_window(compose) or not winui.is_visible(compose):
                return True
            for h in winui.top_windows(EXE):   # '이 창을 닫으시겠습니까?' → [확인]
                if h not in before and "닫으시겠" in winui.text(h) and winui.item(h, CONFIRM_OK):
                    winui.post_button(h, winui.item(h, CONFIRM_OK))
                    before.add(h)
            time.sleep(0.2)
        return False

    def press_send(self, compose):
        """[보내기] 눌림 신호 → 창이 닫히면 보낸 것."""
        return self._press(compose, self.ids["send"]) and self._wait_gone(compose, CLOSE_WAIT)


class WinAttachUI(WinUI):
    """첨부 받기: 메시지관리함에서 그 쪽지를 골라 [모든파일 저장]."""

    def managers(self, visible_only=True):
        """메시지관리함 창들 (쪽지 목록 SysListView32 3195 가 있는 쿨메신저 최상위 창)."""
        out = []
        for h in winui.top_windows(EXE, visible_only=visible_only):
            lv = winui.item(h, self.ids["list"])
            if lv and winui.class_name(lv) == "SysListView32":
                out.append(h)
        return out

    opened_manager = None   # 이 앱이 [메시지관리함] 단추로 연 창 (끝나면 닫음, 0.6.109)

    def manager_window(self, main):
        """보이는 메시지관리함을 쓰고, 없으면 메인 창의 [메시지관리함] 단추로 엶.
        0.6.40: 쿨메신저는 메시지관리함 창을 미리 숨겨 만들어 두는데, 예전에는 그 숨은 창을 찾아 억지로 보이게(ShowWindow) 해서
        목록·내용이 빈 메시지관리함만 뜨고 멈췄음 (학교 PC 2026-12-01). 숨은 창은 건드리지 않고 쿨메신저가 직접 열게 함.
        0.6.109: 이 앱이 연 창이면 opened_manager 에 적어 둠 → 받은 뒤 그 창만 닫음 (선생님이 열어 둔 창은 그대로)."""
        self.opened_manager = None
        found = self.managers()
        if found:
            return found[0]
        if not winui.post_button(main, winui.item(main, self.ids["manager_open"])):   # 메인 창이 트레이에 숨어 있어도 됨
            raise SendError("쿨메신저 메시지관리함을 열지 못했습니다.")
        end = time.monotonic() + OPEN_WAIT
        while time.monotonic() < end:
            time.sleep(0.3)
            found = self.managers()
            if found:
                time.sleep(0.8)
                self.opened_manager = found[0]
                return found[0]
        raise SendError("쿨메신저 메시지관리함이 열리지 않았습니다.")

    def close_manager(self, manager):
        """빈 목록으로 열린 메시지관리함을 닫음 (쓰는 글이 없는 창이라 닫아도 잃는 것 없음). 닫혔으면 True."""
        winui.close_window(manager)
        return self._wait_gone(manager, 3)

    def show_inbox(self, manager):
        if not winui.post_button(manager, winui.item(manager, self.ids["inbox"])):
            raise SendError("메시지관리함의 [받은메시지]를 누르지 못했습니다.")
        lv = winui.item(manager, self.ids["list"])
        end = time.monotonic() + LIST_WAIT   # 목록이 다 채워질 때까지: 줄 수가 0.5초 동안 그대로면 (0.6.110, 학교 PC 1000줄)
        time.sleep(1.0)
        last = -1
        while time.monotonic() < end:
            n = winui.list_count(lv)
            if n and n == last:
                break
            last = n
            time.sleep(0.5)

    def state(self):
        """멈췄을 때 기록에 남길 창 모습 (내용 없이 개수만)."""
        try:
            shown, every = self.managers(), self.managers(visible_only=False)
            rows = len(self.rows(shown[0])) if shown else 0
            return f"관리함 보임 {len(shown)}·숨음 {len(every) - len(shown)}, 목록 {rows}줄, 화면 잠김 {'예' if self.is_locked() else '아니오'}"
        except Exception:
            return ""

    def rows(self, manager):
        return winui.list_rows(winui.item(manager, self.ids["list"]), columns=4, limit=1000)

    def select_row(self, manager, i):
        """그 줄 자리에 클릭 신호 → 골라졌는지 확인."""
        lv = winui.item(manager, self.ids["list"])
        pt = winui.list_item_point(lv, i) if lv else None
        if not pt:
            return False
        winui.post_click(lv, *pt)
        end = time.monotonic() + 3
        while time.monotonic() < end:
            time.sleep(0.3)
            if winui.list_selected(lv) == i:
                time.sleep(0.7)   # 오른쪽 내용·단추가 바뀔 때까지
                return True
        return False

    def save_all(self, manager):
        return self._press(manager, self.ids["save_all"])

    def download_dir(self):
        path = winui.registry_value(DOWNLOAD_KEY, "DownPath")
        return Path(os.path.expandvars(path)) if path else None


def _squash(s):
    return re.sub(r"\s+", "", s or "")


def match_rows(rows, title, received_at, sender=""):
    """메시지관리함 목록 [[보낸사람, 제목(30자에서 잘림), '2026/11/17 13:45:00 (화)', 첨부]] 에서 그 쪽지 줄 번호들."""
    try:
        when = datetime.strptime(received_at[:19], "%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError):
        return []
    want = _squash(title)
    out = []
    for i, row in enumerate(rows):
        if len(row) < 4:
            continue
        at = coolmsg.parse_when(row[2])
        if not at or abs(at - when) > timedelta(minutes=1):
            continue
        got = _squash(row[1])
        if got and not (want.startswith(got[:20]) or got.startswith(want[:20])):
            continue
        if sender and clean_name(sender) and clean_name(sender) not in row[0]:
            continue
        out.append(i)
    return out


def _files(folder):
    out = {}
    try:
        for p in Path(folder).iterdir():
            if p.is_file() and not p.name.startswith(("~$", ".")):
                st = p.stat()
                out[p] = (st.st_mtime_ns, st.st_size)
    except OSError:
        pass
    return out


KEEP_PREFIX = "~$desk-keep-"   # 받는 동안 잠깐 비켜 둔 예전 파일 이름 앞 (~$ 라 받은 파일 수집·목록에서 빠짐)


def dated_name(folder, name, today=None):
    """folder 에 없는 새 이름: '이름_2026-11-23.hwp', 그것도 있으면 '이름_2026-11-23_2.hwp' …"""
    p = Path(name)
    day = (today or datetime.now()).strftime("%Y-%m-%d")
    for n in range(1, 1000):
        cand = Path(folder) / f"{p.stem}_{day}{'' if n == 1 else f'_{n}'}{p.suffix}"
        if not cand.exists():
            return cand
    raise SendError("같은 이름의 파일이 너무 많아 새 이름을 정하지 못했습니다.")


def _step_aside(folder, names):
    """받을 파일과 같은 이름의 예전 파일을 잠깐 다른 이름으로 비켜 둠 (쿨메신저가 덮어쓰거나 질문 창을 띄우지 않게).
    {원래 경로: 비켜 둔 경로}."""
    moved = {}
    for name in dict.fromkeys(n for n in names if n):
        name = Path(name).name
        old = Path(folder) / name
        if not name or name.startswith(("~$", ".")) or not old.is_file():
            continue
        tmp = Path(folder) / (KEEP_PREFIX + name)
        try:
            if tmp.exists():   # 지난번에 되돌리지 못한 것이 남아 있으면 그 이름은 건드리지 않음
                continue
            old.rename(tmp)
            moved[old] = tmp
        except OSError:
            pass   # 열려 있어 못 옮기면 예전처럼 쿨메신저에 맡김
    return moved


def _put_back(moved, renamed, today=None):
    """새로 받은 파일은 날짜 붙은 이름으로 바꾸고, 비켜 둔 예전 파일은 원래 이름으로 되돌림. 바뀐 이름 {원래: 새}."""
    for old, tmp in moved.items():
        try:
            if old.exists():   # 새로 받은 파일이 그 이름에 있음 → 날짜 붙인 이름으로
                new = dated_name(old.parent, old.name, today)
                try:
                    old.rename(new)
                except OSError:   # 새 파일이 열려 있어(받은 뒤 바로 열기) 못 바꾸면 예전 파일 쪽에 날짜를 붙여 둘 다 지킴
                    tmp.rename(new)
                    continue
                renamed[old] = new
            tmp.rename(old)
        except (OSError, SendError):
            pass


def _close_opened(ui, manager):
    """이 앱이 연 메시지관리함만 닫음 (선생님이 먼저 열어 둔 창은 그대로, 0.6.109)."""
    if manager is None or getattr(ui, "opened_manager", None) != manager:
        return False
    try:
        return bool(ui.close_manager(manager))
    except Exception:   # 닫지 못해도 받은 파일은 그대로
        return False


def fetch_attachments(title, received_at, sender="", ui=None, log=None, names=(), today=None, renamed=None, auto=False):
    """받은 쿨메신저 쪽지의 첨부를 쿨메신저가 받게 하고(모든파일 저장) 새로 생긴 파일 [Path] 를 돌려줌.
    names: 그 쪽지에 붙은 파일 이름들(수신함 글의 '(첨부 파일: …)'). 저장 폴더에 같은 이름이 이미 있으면 예전 파일은 그대로 두고
    새로 받은 파일을 '이름_오늘날짜.확장자'(그것도 있으면 _2, _3 …)로 저장 (선생님 요청 2026-11-23).
    renamed: dict 를 주면 그렇게 이름을 바꾼 것을 {원래 경로: 새 경로} 로 채워 줌.
    auto: 선생님이 시키지 않은 자동 받기(그림 첨부). 잠깐(IDLE_BEFORE_SEND) 마우스·키보드를 안 쓸 때만 시작, 아니면 Active
    (대기 쪽지 보내기와 같은 ready() 검사, 0.6.109). 선생님이 텔레그램으로 달라고 한 것은 바로 함.
    주의: 메시지관리함에서 그 쪽지를 눌러 고르므로 쿨메신저에서 그 쪽지가 '읽음'으로 바뀜.
    이 앱이 연 메시지관리함은 받은 뒤(또는 쪽지를 누르기 전에 멈추면) 닫고, 선생님이 열어 둔 창은 그대로 둠 (0.6.109)."""
    ui = ui or WinAttachUI()
    if not _lock.acquire(blocking=False):
        raise Busy("쿨메신저 창을 다른 일로 쓰는 중입니다. 끝나면 다시 보내 주세요.")
    manager, picked = None, False
    try:
        if auto and not ui.ready():   # 깨우기(마우스 0칸)보다 먼저 봐야 '손 안 쓴 시간'이 그대로
            raise Active("선생님이 PC 를 쓰는 중이라 쿨메신저 창을 띄우지 않았습니다.")
        ui.require()
        ui.wake()
        ui.require()   # 암호 건 화면 보호기였으면 깨운 뒤 잠금 화면
        folder = ui.download_dir()
        if not folder or not Path(folder).is_dir():
            raise SendError("쿨메신저의 받은 파일 저장 폴더를 찾지 못했습니다 (쿨메신저 설정 → 파일 받기).")
        main = ui.main_window()
        ui.preflight(main)   # 0.6.106 메인 창 모양 점검 (아무것도 누르지 않음)
        manager = ui.manager_window(main)
        ui.check_manager(manager)
        ui.show_inbox(manager)
        rows = ui.rows(manager)
        if not rows:   # 목록이 비어 있으면 (예전에 억지로 띄운 빈 창이 남아 있을 때 등) 닫고 쿨메신저가 새로 열게 한 번 더
            if not ui.close_manager(manager):
                raise SendError("메시지관리함 목록이 비어 있습니다. PC 의 메시지관리함 창을 닫은 뒤 다시 해 주세요.")
            manager = ui.manager_window(main)
            ui.show_inbox(manager)
            rows = ui.rows(manager)
        if not rows:
            raise SendError("메시지관리함 받은메시지 목록이 비어 있습니다. PC 의 메시지관리함 창을 닫은 뒤 다시 해 주세요.")
        found = match_rows(rows, title, received_at, sender)
        if not found:
            raise SendError("메시지관리함 받은메시지에서 그 쪽지를 찾지 못했습니다 (오래되어 목록에 없거나 지워졌을 수 있음).")
        if len(found) > 1:
            raise SendError("메시지관리함에서 같은 쪽지로 보이는 것이 여럿이라 멈췄습니다. PC 에서 직접 받아 주세요.")
        if not (rows[found[0]][3] or "").strip():
            raise SendError("그 쪽지에는 첨부 파일이 없습니다.")
        # 저장 폴더에 같은 이름이 있으면 예전 파일을 잠깐 비켜 두고 받은 뒤, 새 파일에 오늘 날짜를 붙임 (선생님 요청 2026-11-23)
        moved = _step_aside(folder, list(names) + [rows[found[0]][3].strip()])
        picked = True   # 여기부터 그 쪽지를 누름 (멈추면 창을 열어 두어 선생님이 PC 에서 확인)
        try:
            new = _save_and_wait(ui, manager, folder, rows, found[0])
        finally:
            renamed = {} if renamed is None else renamed
            _put_back(moved, renamed, today)
        new = sorted(dict.fromkeys(renamed.get(p, p) for p in new))
        closed = _close_opened(ui, manager)
        if log:
            log(f"쿨메신저 첨부 {len(new)}개를 받았습니다 ({'그림 자동 받기' if auto else '텔레그램 요청'})"
                + (f", 같은 이름이 있어 {len(renamed)}개는 날짜를 붙여 저장" if renamed else "")
                + (", 연 메시지관리함은 닫음" if closed else ""))
        return new[:ATTACH_LIMIT]
    except (SendError, winui.Unsupported) as e:   # 0.6.40 어디서 멈췄는지 기록에 (예전에는 텔레그램 답에만 있어 사용 기록으로 알 수 없었음)
        if log and not isinstance(e, (Busy, Active)):
            info = getattr(ui, "state", lambda: "")()
            log(f"쿨메신저 첨부 받기 멈춤: {e}" + (f" ({info})" if info else ""), "warn")
        if not picked:   # 쪽지를 누르기 전에 멈춤: 이 앱이 연 메시지관리함만 닫음 (남길 것이 없음, 기록 뒤에)
            _close_opened(ui, manager)
        if isinstance(e, winui.Unsupported):
            raise SendError(str(e))
        raise
    finally:
        _lock.release()


def _save_and_wait(ui, manager, folder, rows, i):
    """그 줄을 골라 [모든파일 저장]을 누르고 새로 생긴(바뀐) 파일들을 기다림."""
    before = _files(folder)
    if not ui.select_row(manager, i):
        raise SendError("메시지관리함에서 그 쪽지를 고르지 못했습니다.")
    # 고른 뒤 다시 읽어 같은 쪽지인지 확인 (그 사이 새 쪽지가 와서 줄이 밀렸을 수 있음)
    again = ui.rows(manager)
    if i >= len(again) or again[i] != rows[i]:
        raise SendError("그 사이 목록이 바뀌어 멈췄습니다. 다시 보내 주세요.")
    if not ui.save_all(manager):
        raise SendError("[모든파일 저장]을 누르지 못했습니다.")
    new, end, last, stable = [], time.monotonic() + SAVE_WAIT, None, 0.0
    while time.monotonic() < end:   # 새 파일이 생기고 크기가 SETTLE 초 동안 그대로면 끝
        time.sleep(0.5)
        now = _files(folder)
        new = sorted(p for p, v in now.items() if before.get(p) != v)
        if new and now == last:
            stable += 0.5
            if stable >= SETTLE:
                break
        else:
            stable = 0.0
        last = now
    if not new:
        raise SendError("파일이 저장되지 않았습니다. 쿨메신저가 '같은 이름의 파일' 질문 창을 띄웠거나, 서버 보관 기간이 "
                        "지났거나, 보낸 사람 PC 가 꺼져 있을 수 있습니다. PC 의 쿨메신저를 확인해 주세요.")
    return new


def check_attachment(path, install_dirs=None):
    """첨부로 보낼 파일의 기본 안전 점검 (중계기화 4-4). 문제가 있으면 쉬운 말 까닭, 괜찮으면 ''.
    선생님 결정 2026-12-03: 파일 개수·폴더 제한 없음 — 선생님이 고른 파일이면 어디 있든 보냄.
    남긴 점검: 있는 파일인지, 보통 파일인지(폴더·바로 가기 아님), 쿨메신저 설치 폴더 파일·쪽지 파일(.udb)이 아닌지."""
    try:
        p = Path(path)
        if not p.exists():
            return "파일이 없습니다."
        if p.is_symlink() or not p.is_file():
            return "보통 파일이 아닙니다 (폴더·바로 가기는 첨부하지 않음)."
        if p.suffix.lower() == ".udb":
            return "쿨메신저 쪽지 파일(.udb)은 첨부하지 않습니다."
        real = p.resolve()
        dirs = coolprofile.install_dirs() if install_dirs is None else install_dirs
        for d in dirs:
            try:
                real.relative_to(Path(d).resolve())
                return "쿨메신저 설치 폴더의 파일은 첨부하지 않습니다."
            except ValueError:
                pass
    except OSError as e:
        return f"파일을 확인하지 못했습니다 ({type(e).__name__})."
    return ""


def find_people(name, ui=None):
    """조직도에서 이름이 같은 사람들 [{'label', 'dept', 'name'}] (부서로 구분)."""
    ui = ui or WinUI()
    ui.require(allow_locked=True)   # 잠금 중에도 받는 사람은 찾아 둠 (보내기는 잠금이 풀린 뒤, 0.6.28)
    want = clean_name(name)
    if not want:
        return []
    main = ui.main_window()
    return [{"label": label, "dept": dept, "name": want}
            for _, label, dept in ui.people(main) if label_name(label) == want]


def send(person, title, body, ui=None, log=None, via="텔레그램"):
    """person({'label','dept','name'})에게 쪽지 한 통. 보냈으면 안내 글, 못 보냈으면 SendError.
    via: 기록에 남길 확인한 곳 (텔레그램 / AI 채팅창, 0.6.38)."""
    ui = ui or WinUI()
    title = " ".join((title or "").split())[:TITLE_LIMIT]
    body = (body or "").strip()
    if not body:
        raise SendError("보낼 내용이 없습니다.")
    if len(body) > BODY_LIMIT:
        raise SendError(f"내용이 너무 깁니다 ({BODY_LIMIT:,}자까지).")
    if not _lock.acquire(blocking=False):
        raise Busy("다른 쪽지를 보내는 중입니다. 끝나면 다시 보내 주세요.")
    try:
        ui.require()
        ui.wake()
        ui.require()   # 암호 건 화면 보호기였으면 깨운 뒤 잠금 화면
        main = ui.main_window()
        prof = ui.preflight(main)   # 0.6.106 메인 창 모양 점검 (아무것도 누르지 않음)
        matches = [(h, label, dept) for h, label, dept in ui.people(main)
                   if label == person["label"] and dept == person["dept"]]
        if len(matches) != 1:
            raise SendError("조직도에서 받는 사람을 다시 찾지 못했습니다 (조직도가 바뀌었을 수 있음). 다시 보내 주세요.")
        for old in ui.compose_windows():   # 열려 있던 쪽지 창은 닫고 시작 (쓰던 글은 보내지 않고 버림)
            if not ui.close_compose(old):
                raise SendError("쿨메신저에 열려 있던 쪽지 창을 닫지 못했습니다. 그 창을 닫은 뒤 다시 보내 주세요.")
        if ui.compose_windows():
            raise SendError("쿨메신저에 열려 있던 쪽지 창을 닫지 못했습니다. 그 창을 닫은 뒤 다시 보내 주세요.")
        compose = ui.open_compose(main, matches[0][0], person["label"])
        ui.check_compose(compose)

        def check_recipient():
            chips = ui.recipients(compose)
            if len(chips) != 1 or (chips[0] and person["name"] not in chips[0]):
                raise SendError("쪽지 창의 받는 사람이 예상과 달라 보내지 않았습니다. PC 의 쪽지 창을 확인해 주세요.",
                                left_open=True)

        check_recipient()
        if title and not ui.set_title(compose, title):
            raise SendError("제목을 넣지 못해 보내지 않았습니다. PC 의 쪽지 창을 확인해 주세요.", left_open=True)
        if not ui.paste_body(compose, body):
            raise SendError("내용을 넣지 못해 보내지 않았습니다. PC 의 쪽지 창을 확인해 주세요.", left_open=True)
        check_recipient()
        if prof.needs_confirm:   # 처음 보는 버전: [보내기] 직전에 멈추고 선생님이 눈으로 확인 (중계기화 6장 5번)
            raise NeedsConfirm(f"{prof.describe()}. 새 버전에서는 처음 한 번 직접 확인이 필요해 [보내기] 직전에 멈췄습니다. "
                               "PC 의 쪽지 창에서 받는 사람·제목·내용이 맞으면 [보내기]를 직접 눌러 주세요. "
                               "잘 보내졌다면 PC 에서 'py tools\\cool_diag.py 확인' 을 한 번 실행하면 다음부터 자동으로 보냅니다.",
                               left_open=True)
        if not ui.press_send(compose):
            raise SendError("[보내기]를 누르지 못했거나 창이 닫히지 않았습니다. PC 의 쪽지 창을 확인해 주세요.",
                            left_open=True)
        if log:
            log(f"쿨메신저 쪽지를 보냈습니다 ({via}에서 확인함)")
        return "✅ 쿨메신저로 보냈습니다."
    except SendError as e:
        if log:
            log(f"쿨메신저 쪽지 보내기 멈춤: {e}", "warn")
        raise
    except winui.Unsupported as e:
        raise SendError(str(e))
    finally:
        _lock.release()
