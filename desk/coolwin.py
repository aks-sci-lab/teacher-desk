"""쿨메신저 창 조작의 바탕 — 메인 창·조직도·쪽지 쓰기 창 (0.6.5, 선생님 요청 2026-11-17).

0.6.115 에 coolsend.py 를 나눔: 여기(창 찾기·누르기), coolfetch.py(첨부 받기), coolcompose.py(쓰기 창 채우기 하나로),
coolsend.py(예전 이름 그대로 부르는 입구). 텔레그램·AI 채팅창·메신저 화면이 모두 coolcompose.fill 을 지남.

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
- (0.6.28~0.6.109) 화면이 잠겨 있으면 Locked 로 대기했음. 0.6.110 부터 실제 창 조작은 잠금과 관계없어 Locked 를 내지 않았으나,
  0.6.134 학교 PC 시험에서 모니터가 꺼진 동안 본문이 안 들어감(까닭은 아직 모름, 크롬 '가려진 창' 계산은 쿨메신저가 이미 끔).
  0.6.135: 잠겨 있어도 해 봄. 본문이 하나도 안 들어가면 글이 없는 이 앱의 창은 닫고 Locked → 텔레그램은 잠금이 풀리면 보내는 대기
- 한 번에 한 통만 (다른 보내기가 진행 중이면 기다리지 않고 거절)
- 기록(db.log)에는 받는 사람 이름·내용을 남기지 않음
- 0.6.106 업데이트 대응: 단추 번호는 버전별 표(coolprofile.py)에서 가져오고, 누르기 전에 메인 창·쓰기 창·메시지관리함이
  표와 같은 모양(번호·창 종류)인지 확인. 다르면 아무것도 누르지 않거나(쓰기 창이면 열어 둔 채) 멈춤.
  처음 보는 쿨메신저 버전이면 첫 보내기는 [보내기] 직전에 멈추고 선생님이 눈으로 확인 (NeedsConfirm)
"""

import contextlib
import re
import threading
import time

from . import coolprofile, coolspot, cooltree, winui, winweb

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
BODY_CLASS = coolprofile.KNOWN[coolprofile.BASELINE]["body_class"]
OPEN_WAIT, CLOSE_WAIT, BODY_WAIT = 6.0, 10.0, 4.0
HIDE_COMPOSE = coolspot.HIDE_COMPOSE   # 0.6.179 쓰기 창을 화면 밖에서 채우기 (화면 밖에서 본문이 안 들어가면 앱을 다시 켤 때까지 끔)
FOCUS_GUARD_POLL = 0.03   # 12-10 쪽지 채우는 동안 쿨메신저 창이 입력 자리를 가져갔는지 보는 간격(초)
NEW_WINDOW_POLL = 0.02  # 새로 뜬 쿨메신저 창을 이 간격(초)으로 찾아 곧바로 화면 밖으로 (0.1 → 0.02, 선생님 12-09 "계속 앞으로 나와")
BODY_FIND_WAIT = 4.0     # 쓰기 창 본문 칸이 그려질 때까지 기다리는 시간(초) — 학교 PC 12-09: 한 번만 찾다가 "본문 칸을 찾지 못해" 멈춤
QUIET_IDLE, QUIET_WAIT = 1.5, 8.0   # 다시 해 보기 전: 마우스·키보드가 이만큼(초) 조용해질 때까지, 길어도 이만큼만 기다림
WAKE_IDLE, WAKE_SETTLE = 30.0, 2.0   # 본문 넣기 전: PC 를 이만큼(초) 안 만졌으면 모니터를 깨우고 이만큼 기다림 (0.6.134)
TITLE_LIMIT, BODY_LIMIT = 100, 4000
REPLY_PREFIX = "RE: "
P_FILE_CHIP = re.compile(r"\s*\(\s*[\d.,]+\s*[KMGT]?B\s*\)\s*$", re.I)   # 첨부 줄 끝의 파일 크기 '(1 KB)'
# 조직도 글 → 이름: 학교 PC 는 '(홍길동)8661(교무기획2)'·'(홍길동)' 모양 (앞 괄호 안이 이름), '홍길동 1234' 모양도 받음
P_LABEL_NAME = re.compile(r"^\(?\s*([가-힣A-Za-z]+(?:\s[A-Za-z]+)*)")

_lock = threading.Lock()


class SendError(Exception):
    """보내지 못함. left_open 이면 쓰던 쪽지 창이 PC 에 열려 있음. detail 은 기록에만 남기는 까닭(이름 없이, 선생님께는 안 보임)."""

    def __init__(self, message, left_open=False, detail=""):
        super().__init__(message)
        self.left_open, self.detail = left_open, detail


LOCKED_TEXT = "PC 화면이 잠겨 있어 쪽지 본문을 넣지 못했습니다. 보낸 것은 없습니다. 잠금을 풀면 다시 보내 주세요."


class BodyEmpty(SendError):
    """본문 칸에 글이 하나도 들어가지 않음 (모니터를 깨워 한 번 더 해 봐도). 쪽지 창은 열려 있음."""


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


class A11yOff(SendError):
    """쿨메신저가 크롬 접근성 옵션(--force-renderer-accessibility) 없이 켜져 있어 쪽지 본문에 글을 넣지 못함 (0.6.125).
    받는 이는 [쿨메신저 다시 켜기](coolpower.restart_with_a11y) 를 보여 주고, 다시 켠 뒤 다시 보내게 함."""


A11Y_TEXT = "쿨메신저가 '접근성 옵션' 없이 켜져 있어 쪽지 본문에 글을 넣지 못했습니다. 보낸 것은 없습니다."
# 0.6.173: 보내는 쪽(메신저·AI 창·텔레그램)이 이 오류를 받으면 묻지 않고 옵션을 붙여 다시 켠 뒤 한 번 더 보냄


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


class WinUI(coolspot.Spots):
    """실제 윈도우 조작. 시험에서는 같은 메서드를 가진 가짜로 바꿔 끼움. (닫기 직전 창 둘 자리는 coolspot.Spots)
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

    def is_compose(self, window):
        """진짜 쪽지 쓰기 창인지 (0.6.115 학교 PC 점검에서 쿨메신저가 꺼진 뒤 좁힘).
        예전에는 보내기 번호(3249)가 숨은 칸에라도 있으면 쓰기 창으로 봤음 → 다른 쿨메신저 창에 [닫기] 신호를 보낼 수 있었음.
        이제는 ① 보내기·닫기 단추와 제목 칸이 표의 종류대로 **보이고** ② 조직도(메인 창)·쪽지 목록(관리함)이 없는 창만."""
        ids = self.ids
        for cid, kind in ((ids["send"], "Button"), (ids["close"], "Button"), (ids["title"], "Edit")):
            c = winui.item(window, cid)
            if not c or winui.class_name(c) != kind or not winui.is_visible(c):
                return False
        for cid, kind in ((ids["tree"], "SysTreeView32"), (ids["list"], "SysListView32")):
            c = winui.item(window, cid)
            if c and winui.class_name(c) == kind:
                return False
        return True

    def compose_windows(self):
        return [h for h in winui.top_windows(EXE) if self.is_compose(h)]

    def compose_busy(self, compose):
        """선생님이 그 쪽지 창에서 무엇을 하는 중인지 (2026-12-04 학교 PC: 쓰기 창 위에 파일 고르기 창이 떠 있었음).
        파일 고르기·확인 창 같은 것이 떠 있으면 쓰기 창이 잠기거나(꺼짐) 그 창을 주인으로 둔 대화상자가 보임 → 이때는 손대지 않음."""
        if not winui.user32.IsWindowEnabled(compose):
            return True
        return any(winui.owner(h) == compose and winui.class_name(h) == "#32770"   # 그림자·풍선 도움말 창은 빼고 대화상자만
                   for h in winui.top_windows(EXE) if h != compose)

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
        if not pt or not winui.tree_hit_point(tree, pt, handle):   # 누르지 않고 멈춤 — 까닭은 기록에 (12-23 학교 PC 두 번 멈춤)
            text, detail = cooltree.why_lost(main, tree, handle, pt)
            raise SendError(text, detail=detail)
        with self.cover():   # 쓰던 창이 잠깐 맨 위 → 새 쓰기 창은 그 아래에 깔려 뜸 (번쩍임 없이)
            winui.post_click(tree, *pt, double=True)
            end = time.monotonic() + OPEN_WAIT
            new = []
            while not new and time.monotonic() < end:
                new = [h for h in self.compose_windows() if h not in before]
                if new:
                    self.hide_new(new[0])   # 선생님 "여전히 맨 앞으로 나왔다가 발송" → 그리기를 기다리기 전에 먼저 화면 밖으로
                else:
                    time.sleep(NEW_WINDOW_POLL)   # 열린 창을 빨리 알아채 화면 밖으로
        if not new:
            raise SendError("쪽지 쓰기 창이 열리지 않았습니다.")
        time.sleep(0.3)   # 칩·편집기가 다 그려질 때까지 (0.5 → 0.3, 받는 사람은 fill 이 다시 확인)
        return new[0]

    def _chips(self, compose, hidden=False):
        """지우기 단추(8010)가 붙은 보이는 칸 [(글, 위쪽 y)] — 받는 사람·참조 칩과 첨부한 파일 줄이 같은 모양.
        hidden 이면 숨은 칸도 (첨부가 많아 줄이 접혔을 때 확인용, 12-14)."""
        return [(winui.text(h), winui.rect(h)[1]) for h in winui.children(compose)
                if (hidden or winui.is_visible(h)) and winui.item_direct(h, self.ids["chip_delete"])]

    def _body_top(self, compose):
        body = next((h for h in winui.children(compose)
                     if winui.class_name(h) == self.profile().body_class and winui.is_visible(h)), None)
        return winui.rect(body)[1] if body else None

    def body_box(self, compose, wait=0.0):
        """쓰기 창의 본문 칸(크롬 편집기). 창이 막 열려 아직 안 그려졌으면 wait 초까지 다시 찾음 (없으면 None)."""
        end = time.monotonic() + wait
        while True:
            box = next((h for h in winui.children(compose)
                        if winui.class_name(h) == self.profile().body_class and winui.is_visible(h)), None)
            if box or time.monotonic() >= end:
                return box
            time.sleep(0.1)

    def wait_quiet(self):
        """선생님이 마우스·키보드를 잠깐 멈출 때까지 기다림 (채우다 멈춘 쪽지를 다시 해 보기 전, 길어도 QUIET_WAIT 초)."""
        end = time.monotonic() + QUIET_WAIT
        try:
            while winui.IS_WINDOWS and winui.idle_seconds() < QUIET_IDLE and time.monotonic() < end:
                time.sleep(0.2)
        except Exception:
            pass

    def recipients(self, compose):
        """보이는 받는 사람·참조 칩의 글. 0.6.134 학교 PC(2026-12-04): 첨부한 파일 줄('이름 (1 KB)')도 같은 칩이라
        받는 사람이 2명으로 세어져 멈춤 → 본문 칸보다 위의 칩만 (본문 칸을 못 찾으면 파일 크기 꼴 글을 뺌)."""
        top = self._body_top(compose)
        return [t for t, y in self._chips(compose)
                if (y < top if top is not None else not P_FILE_CHIP.search(t or ""))]

    def file_chips(self, compose, hidden=False):
        """본문 칸 아래 첨부한 파일 줄의 파일 이름들 (크기 '(1 KB)' 는 뺌). 본문 칸을 못 찾으면 None.
        hidden 이면 숨은 칸도 셈 (coolcompose.ComposeUI.attached_names_all)."""
        top = self._body_top(compose)
        if top is None:
            return None
        return [P_FILE_CHIP.sub("", t or "").strip() for t, y in self._chips(compose, hidden) if y > top]

    # 0.6.179 선생님 "여전히 느려 쿨메신저 창도 앞으로 표시되고": 이 앱이 연 쓰기 창도 관리함처럼 화면 밖에서 채움
    # (제목·받는 사람·첨부·[보내기]는 창 신호라 자리와 상관없음). 본문이 화면 밖에서 안 들어가면 제자리로 되돌려 한 번 더 하고,
    # 앱을 다시 켤 때까지는 숨기지 않음(HIDE_COMPOSE). 쿨메신저가 창 자리를 기억할 수 있어 [보내기]·닫기 전엔 화면 안(쓰던 창 뒤)으로.
    _compose_home = None

    def hide_compose(self, compose, before_focus=None):
        """쓰기 창을 화면 밖으로 옮기고, 그 창이 입력 자리를 가져갔으면 쓰던 창(before_focus)으로 돌려줌. 옮겼으면 True."""
        if not HIDE_COMPOSE["on"]:
            return False
        if self.compose_hidden(compose):   # 0.6.19x 열리자마자 이미 옮김 → 제자리 기록을 덮지 않음
            return True
        try:
            left, top, _, _ = winui.rect(compose)
            if not winui.move_to(compose, *winui.off_screen_spot(compose)):
                return False
            self._compose_home = (compose, left, top)
            if before_focus:
                winui.give_focus_back(before_focus, compose)
            return True
        except Exception:   # 옮기지 못해도 하던 일은 그대로 (창이 보일 뿐)
            return False

    def foreground(self):
        """지금 입력 자리를 가진 창 (쓰기 창이 가져가면 돌려줄 곳)."""
        try:
            return winui.foreground() if winui.IS_WINDOWS else None
        except Exception:
            return None

    focus_before = None   # fill 이 쓰기 창을 열기 전 입력 자리를 가진 창 (돌려줄 곳)

    @contextlib.contextmanager
    def cover(self, window=None):
        """이 안에서 쿨메신저 창이 새로 뜨는 동안, 선생님이 쓰던 창을 잠깐 '늘 맨 위'로 올려 새 창을 가림 (12-09 "그 번쩍임도
        싫어"). 새 창을 화면 밖으로 옮긴 뒤(나올 때) 되돌림. 쓰던 창이 쿨메신저 창이거나 못 올리면 아무것도 안 함."""
        pinned = None
        try:
            hwnd = window or self.foreground() or self.focus_before
            if HIDE_COMPOSE["on"] and hwnd and hwnd not in winui.top_windows(EXE, visible_only=False) \
                    and winui.pin_top(hwnd):
                pinned = hwnd
        except Exception:
            pinned = None
        try:
            yield pinned
        finally:
            if pinned:
                try:
                    winui.unpin_top(pinned)
                except Exception:
                    pass

    focus_returns = 0   # guard_focus 가 입력 자리를 되찾아 준 횟수 (기록용)

    def guard_focus(self, before):
        """쪽지를 채우는 동안 쿨메신저 창(쓰기·파일 고르기)이 입력 자리를 가져가면 곧바로 쓰던 창(before)에 돌려줌.
        멈추는 함수를 돌려줌(여러 번 불러도 됨). 12-10 원격 시험(0.6.238): 쓰기 창을 화면 밖으로 옮긴 직후에는 아직
        앞 창이 아니어서 한 번 돌려주기가 헛돌고, 그 뒤 쓰기 창이 약 3초·'열기' 창이 0.6초 앞 창이 됨 → 치던 글이 샐 수 있었음.
        화면 밖에서 본문이 안 들어가 숨기기를 끄면(HIDE_COMPOSE) 더 돌려주지 않음(창을 보이게 두고 넣는 길이라)."""
        self.focus_returns = 0
        if not winui.IS_WINDOWS or not before or not HIDE_COMPOSE["on"]:
            return lambda: None
        try:
            if before in winui.top_windows(EXE, visible_only=False):   # 쓰던 창이 쿨메신저 창이면 지키지 않음
                return lambda: None
        except Exception:
            return lambda: None
        done = threading.Event()

        def watch():
            while not done.wait(FOCUS_GUARD_POLL):
                if not HIDE_COMPOSE["on"]:
                    return
                try:
                    fg = winui.foreground()
                    if fg and fg != before and fg in winui.top_windows(EXE, visible_only=False) \
                            and winui.give_focus_back(before, fg):
                        self.focus_returns += 1
                except Exception:
                    pass
        threading.Thread(target=watch, name="cool-focus-guard", daemon=True).start()
        return done.set

    def hide_new(self, compose):
        """막 열린 쓰기 창을 곧바로 화면 밖으로 (잠깐이라도 앞에 보이지 않게)."""
        return self.hide_compose(compose, self.focus_before)

    def compose_hidden(self, compose):
        return bool(self._compose_home and self._compose_home[0] == compose)

    _left_home = None   # leaving 으로 쓰던 창 뒤에 둔 창의 제자리 — 그러고도 창이 남으면(안 닫힘) 선생님께 제자리에서 보여 줌

    def restore_compose(self, compose, behind=False, leaving=False):
        """화면 밖 쓰기 창을 제자리로. behind 면 다른 창들 뒤로, 아니면 맨 위에 보이게(선생님이 볼 창). 옮긴 적 없으면 아무것도
        안 함. leaving(보내기·닫기 직전, 곧 사라질 창)이면 선생님이 쓰던 창에 가려지는 자리로 (12-22 모니터 두 대, coolspot)."""
        home, self._compose_home = self._compose_home, None
        if not home and (leaving or not behind):   # 이미 쓰던 창 뒤에 둔 창 → 그 제자리를 씀 (닫기를 한 번 더·선생님께 보여 주기)
            home = self._left_home
        self._left_home = home if leaving else None
        if not home or home[0] != compose:
            return False
        try:
            if behind:
                winui.move_behind(compose, *(self.leave_spot(compose, home[1:], "쓰기 창") if leaving else home[1:]))
            else:
                winui.move_to(compose, home[1], home[2])
                winui.show_on_top(compose)
        except Exception:
            pass
        return True

    def set_title(self, compose, title):
        edit = winui.item(compose, self.ids["title"])
        return bool(edit) and winui.set_text(edit, title)

    def wake_display(self):
        """모니터 깨우기 (0.6.134, 학교 PC 2026-12-04: 모니터가 꺼진 동안 본문이 0자 — 쿨메신저 안 크롬이 꺼진 화면의 창을
        '안 보임'으로 보고 글자 신호를 받지 않는 것으로 봄). 화면 켜기 알림 + 마우스 0칸 움직임만 (클릭·잠금 풀기 없음).
        PC 를 쓰는 중으로 보이므로 쿨메신저 자동 '자리 비움'도 풀림."""
        winui.wake_screen()
        time.sleep(WAKE_SETTLE)

    def paste_body(self, compose, body):
        """본문 넣기 (0.6.110: 클립보드·진짜 키보드 대신). 크롬 편집기 안에 접근성 기능으로 커서를 넣고 글자 신호를 보낸 뒤
        본문을 다시 읽어 그 글이 다 들어갔는지 확인. 못 하면 까닭을 담은 SendError (쪽지 창은 열어 둠).
        0.6.134: PC 를 WAKE_IDLE 초 넘게 안 만졌으면 먼저 모니터를 깨움. 글이 하나도 안 들어갔으면 깨우고 한 번만 다시
        (일부만 들어갔으면 글이 겹치지 않게 다시 넣지 않음)."""
        target = self.body_box(compose, BODY_FIND_WAIT)
        if not target:
            raise SendError("쪽지 창의 본문 칸을 찾지 못해 보내지 않았습니다.", left_open=True)
        self.body_steps = []   # 0.6.185 본문 넣기 안에서 어디가 오래 걸리는지 (기록용, 내용 없음)
        if winui.idle_seconds() >= WAKE_IDLE:
            self.wake_display()
            self._step("깨움")
        got = self._type_body(compose, target, body)
        if got == "none" and self.compose_hidden(compose):   # 0.6.179 화면 밖에서는 안 들어감 → 제자리에서 한 번 더, 이번 실행은 숨기지 않음
            HIDE_COMPOSE["on"] = False
            self.restore_compose(compose, behind=True)
            got = self._type_body(compose, target, body)
        if got == "none":
            self.wake_display()
            got = self._type_body(compose, target, body)
        if got == "ok":
            return True
        if got == "none":
            raise BodyEmpty("본문 칸에 글이 들어가지 않아 보내지 않았습니다 (모니터를 깨워 한 번 더 넣어 봤습니다). "
                            "PC 의 쪽지 창을 확인해 주세요.", left_open=True)
        raise SendError("본문에 넣은 글이 다 들어가지 않아 보내지 않았습니다. PC 의 쪽지 창을 확인해 주세요.", left_open=True)

    body_steps = ()

    def _step(self, name):
        """본문 넣기 단계 하나가 끝난 시각을 적음 (paste_body 시작부터 초)."""
        steps = self.body_steps if isinstance(self.body_steps, list) else []
        if not steps:
            self._body_t0 = time.monotonic()
            self.body_steps = steps
        steps.append(f"{name} {time.monotonic() - self._body_t0:.1f}")

    def _type_body(self, compose, target, body):
        """커서 넣기 → 글자 신호 → 다 들어갈 때까지 다시 읽음. 'ok' 다 들어감, 'none' 하나도 안 들어감, 'part' 일부만."""
        hidden = self.compose_hidden(compose)
        if hidden and not winui.web_focus(target, wait=3.0):   # 0.6.179 화면 밖에서 자리를 못 잡음 → 제자리로 (이번 실행은 숨기지 않음)
            HIDE_COMPOSE["on"] = False
            self.restore_compose(compose, behind=True)
            hidden = False
            self._step("화면 밖 자리 못 잡음")
        if not hidden and not winui.web_focus(target, wait=6.0):
            # 다른 창에 다 가려진 쪽지 창은 크롬이 본문 정보를 만들지 않는 것으로 보임(학교 PC 2026-12-04) → 보이게만 올리고 다시
            winui.show_on_top(compose)
            if not winui.web_focus(target, wait=14.0):
                if winweb.WEB_ERROR == winweb.EMPTY_ERROR:   # 0.6.125 학교 PC 점검: 접근성 옵션 없이 켜진 쿨메신저
                    raise A11yOff(A11Y_TEXT, left_open=True)
                raise SendError("쪽지 창의 본문 칸에 글 넣을 자리를 잡지 못해 보내지 않았습니다.", left_open=True)
        self._step("자리")
        before = _squash(winui.web_text(target) or "")
        if not winui.post_text(target, body):
            raise SendError("본문 글을 넣지 못해 보내지 않았습니다.", left_open=True)
        self._step("신호")
        want = _squash(body)
        last = before
        end = time.monotonic() + BODY_WAIT + len(body) / 400
        while time.monotonic() < end:   # 신호는 차례로 처리되므로 다 들어갈 때까지 기다림
            time.sleep(0.2)   # 0.6.185 0.4 → 0.2 (다 들어간 것을 더 빨리 알아챔)
            last = _squash(winui.web_text(target) or "")
            if want in last:
                self._step("확인")
                return "ok"
        self._step("확인 못 함")
        return "none" if last == before else "part"

    def _wait_gone(self, window, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if not winui.is_window(window) or not winui.is_visible(window):
                return True
            time.sleep(0.05)   # 12-22 0.2 → 0.05 (닫힌 것을 더 빨리 알아챔 — 첨부 파일마다·보낼 때마다 기다리는 곳)
        return False

    def _press(self, window, cid):
        """window 의 cid 단추에 눌림 신호 (단추가 없거나 꺼져 있으면 False)."""
        button = winui.item(window, cid)
        if not button or not winui.is_visible(button) or not winui.user32.IsWindowEnabled(button):
            return False
        return winui.post_button(window, button)

    def _asks_close(self, window, compose=None):
        """[닫기] 뒤 뜬 '이 창을 닫으시겠습니까?' 확인 창인지: [확인] 5025 가 있고, 글에 '닫으시겠'이 있거나
        방금 [닫기]를 누른 쓰기 창이 주인인 대화상자 (학교 PC 2026-12-04: 글은 읽히지 않고 주인이 쓰기 창이었음)."""
        if not winui.item(window, CONFIRM_OK):
            return False
        if compose and winui.owner(window) == compose and winui.class_name(window) == "#32770":
            return True
        texts = [winui.text(window)] + [winui.text(c) for c in winui.children(window)[:30]]
        return any("닫으시겠" in t for t in texts)

    def close_compose(self, compose):
        """열려 있던 쪽지 창을 [닫기](1440)로 닫음 (선생님 결정 2026-11-17: 열려 있으면 닫고 보냄). 닫혔으면 True.
        누르기 바로 전에 진짜 쓰기 창인지 다시 봄(아니면 누르지 않음). 확인 창이 떠도 그 글이 '닫으시겠'일 때만 [확인]."""
        if not self.is_compose(compose) or self.compose_busy(compose):
            return False
        self.restore_compose(compose, behind=True, leaving=True)   # 화면 밖 자리를 쿨메신저가 기억하지 않게 화면 안, 쓰던 창 뒤로
        before = set(winui.top_windows(EXE))
        if not self._press(compose, self.ids["close"]):
            return False
        end = time.monotonic() + 3
        while time.monotonic() < end:
            if not winui.is_window(compose) or not winui.is_visible(compose):
                return True
            for h in winui.top_windows(EXE):
                if h not in before and self._asks_close(h, compose):
                    winui.post_button(h, winui.item(h, CONFIRM_OK))
                    before.add(h)
            time.sleep(0.2)
        return False

    send_wait = CLOSE_WAIT   # [보내기] 뒤 창이 닫히길 기다리는 시간 — 첨부가 많으면 fill 이 늘려 줌 (12-14, 파일 올리는 동안 창이 남음)

    def press_send(self, compose):
        """[보내기] 눌림 신호 → 창이 닫히면 보낸 것. 0.6.179 화면 밖에 둔 창은 누르기 전 화면 안(쓰던 창 뒤)으로."""
        self.restore_compose(compose, behind=True, leaving=True)
        return self._press(compose, self.ids["send"]) and self._wait_gone(compose, max(CLOSE_WAIT, self.send_wait))


def _squash(s):
    return re.sub(r"\s+", "", s or "")
