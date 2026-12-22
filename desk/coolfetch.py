"""쿨메신저 쪽지 첨부 받기 — 메시지관리함에서 그 쪽지를 골라 [모든파일 저장] (0.6.17, 0.6.115 에 coolsend.py 에서 나눔).

지키는 것은 coolwin.py 와 같음: 누르기 전에 창 모양 점검, 이 앱이 연 메시지관리함만 닫음, 한 번에 한 가지(_lock).
"""

import contextlib
import os
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

from . import coolmsg, winui
from .coolwin import (EXE, OPEN_WAIT, Active, Busy, SendError, WinUI,
                      _lock, _squash, clean_name)

DOWNLOAD_KEY = r"Software\Jiransoft\CoolMsg50\Option\GetFile"   # DownPath: 쿨메신저가 받은 파일을 두는 폴더
SAVE_WAIT, SETTLE = 60.0, 2.0
SAVE_POLL = 0.5   # 저장된 파일을 다시 보는 간격(초) — 시험은 짧게 바꿔 씀
QUIET_POLL, QUIET_TAIL = 0.03, 1.5   # 12-21 받는 동안 새로 뜨는 창을 찾는 간격, 받은 뒤에도 더 지켜보는 초(폴더 창이 늦게 뜸)
LIST_WAIT = 6.0
SELECT_TRIES, SELECT_WAIT = 3, 1.2   # 관리함 줄 고르기: 눌러 보는 횟수, 한 번에 기다리는 초 (2026-12-08)
ATTACH_LIMIT = 10
MANAGER_POLL = 0.02   # 12-16 이 앱이 연 메시지관리함을 찾는 간격(초) — 0.3 이면 그동안 창이 화면에 보였음
ROW_LIMIT = 5000   # 관리함 목록에서 읽는 줄 수 (0.6.166: 1000 → 5000, 학교 PC 목록이 1000줄을 넘으면 뒤쪽 쪽지를 못 찾음)


@contextlib.contextmanager
def _no_cover():
    yield None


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
        # 12-16 선생님 "메신저의 메세지를 클릭할 때마다 쿨메신저 쪽지창이 잠깐 앞으로 나와": 0.3초마다 찾아서 그동안 창이
        # 화면에 보였음 → 쓰기 창처럼 0.02초마다 찾아 곧바로 화면 밖으로, 뜨는 동안은 쓰던 창을 잠깐 맨 위로(cover) 올려 가림.
        with getattr(self, "cover", _no_cover)():
            if not winui.post_button(main, winui.item(main, self.ids["manager_open"])):   # 메인 창이 트레이에 숨어 있어도 됨
                raise SendError("쿨메신저 메시지관리함을 열지 못했습니다.")
            end = time.monotonic() + OPEN_WAIT
            while time.monotonic() < end:
                time.sleep(MANAGER_POLL)
                found = self.managers()
                if found:
                    self.hide_manager(found[0])   # 0.6.166 선생님 "백그라운드가 아니라 실제로 창을 또 호출" → 바로 화면 밖으로
                    self.opened_manager = found[0]
                    break
        if self.opened_manager:
            time.sleep(0.4)   # 0.6.179 0.8 → 0.4 (목록은 show_inbox 가 다 찰 때까지 따로 기다림)
            return self.opened_manager
        raise SendError("쿨메신저 메시지관리함이 열리지 않았습니다.")

    # 0.6.166: 이 앱이 연 메시지관리함은 화면 밖으로 옮겨 두고(목록 읽기·고르기는 창 신호라 그대로 됨), 닫거나 선생님께
    # 보여 줄 때 제자리로 (쿨메신저가 닫힐 때 창 자리를 기억하므로 화면 밖 자리로 닫지 않음). 선생님이 열어 둔 창은 그대로.
    _home = None

    def hide_manager(self, manager):
        try:
            left, top, _, _ = winui.rect(manager)
            if winui.move_to(manager, *winui.off_screen_spot(manager)):
                self._home = (manager, left, top)
        except Exception:   # 옮기지 못해도 하던 일은 그대로 (창이 보일 뿐)
            pass

    def restore_manager(self, manager, behind=False):
        """화면 밖으로 옮겨 둔 관리함을 제자리로. 옮긴 적 없으면 아무것도 안 함.
        behind: 닫기 직전처럼 선생님이 볼 일이 없으면 다른 창들 뒤로 (0.6.179 선생님 "쿨메신저 창도 앞으로 표시되고") —
        12-22 모니터 두 대: 제자리가 쓰던 창에 안 가려지면 쓰던 창 뒤 자리로 (coolspot.Spots.leave_spot)."""
        home, self._home = self._home, None
        if home and home[0] == manager:
            try:
                if behind:
                    winui.move_behind(manager, *self.leave_spot(manager, home[1:], "관리함"))
                else:
                    winui.move_to(manager, home[1], home[2])
            except Exception:
                pass

    def close_manager(self, manager):
        """빈 목록으로 열린 메시지관리함을 닫음 (쓰는 글이 없는 창이라 닫아도 잃는 것 없음). 닫혔으면 True."""
        home = self._home
        self.restore_manager(manager, behind=True)
        winui.close_window(manager)
        if self._wait_gone(manager, 3):
            return True
        if home and home[0] == manager:   # 12-22 안 닫힌 창은 쓰던 창 뒤에 숨겨 두지 않고 예전처럼 제자리(다른 창들 뒤)에
            try:
                winui.move_behind(manager, home[1], home[2])
            except Exception:
                pass
        return False

    def show_inbox(self, manager):
        if not winui.post_button(manager, winui.item(manager, self.ids["inbox"])):
            raise SendError("메시지관리함의 [받은메시지]를 누르지 못했습니다.")
        lv = winui.item(manager, self.ids["list"])
        end = time.monotonic() + LIST_WAIT   # 목록이 다 채워질 때까지: 줄 수가 0.5초 동안 그대로면 (0.6.110, 학교 PC 1000줄)
        time.sleep(0.5)   # 0.6.179 1.0 → 0.5 (그 뒤 줄 수가 0.5초 그대로인지 보므로 덜 기다려도 됨)
        last = -1
        while time.monotonic() < end:
            n = winui.list_count(lv)
            if n and n == last:
                break
            last = n
            time.sleep(0.5)

    def refresh_inbox(self, manager):
        """[보낸메시지] → [받은메시지] 를 눌러 받은 목록을 새로 채움 (0.6.166, 보기 단추만). 눌렀으면 True."""
        cid = self.profile().extra.get("sent_box")
        h = winui.item(manager, cid) if cid else None
        if not h or winui.class_name(h) != "Button" or not winui.post_button(manager, h):
            return False
        time.sleep(1.0)
        self.show_inbox(manager)
        return True

    def state(self):
        """멈췄을 때 기록에 남길 창 모습 (내용 없이 개수만)."""
        try:
            shown, every = self.managers(), self.managers(visible_only=False)
            rows = len(self.rows(shown[0])) if shown else 0
            note = f", {self.select_note}" if self.select_note else ""
            return (f"관리함 보임 {len(shown)}·숨음 {len(every) - len(shown)}, 목록 {rows}줄, "
                    f"화면 잠김 {'예' if self.is_locked() else '아니오'}{note}")
        except Exception:
            return ""

    def rows(self, manager, stop=None, limit=ROW_LIMIT):
        return winui.list_rows(winui.item(manager, self.ids["list"]), columns=4, limit=limit, stop=stop)

    select_note = ""   # 마지막으로 못 고른 때의 모습 (기록용, 줄 번호만)

    def select_row(self, manager, i, tries=SELECT_TRIES):
        """그 줄 자리에 클릭 신호 → 골라졌는지 확인. 2026-12-08 학교 PC: 방금 온(안 읽은) 쪽지의 첨부 받기가 세 번 모두
        '고르지 못했습니다'(목록 1004줄, 한 번 눌러 3초 기다림) → 안 읽은 쪽지는 누르면 '읽음'으로 바뀌며 목록을 다시 그려
        고른 것이 풀리는 것으로 봄. 한 번 누르고 1.2초 안에 안 골라지면 다시 보이게 해 또 누름(모두 tries 번)."""
        lv = winui.item(manager, self.ids["list"])
        if not lv:
            return False
        sel = -1
        for _ in range(tries):
            pt = winui.list_item_point(lv, i)
            if not pt:
                return False
            winui.post_click(lv, *pt)
            end = time.monotonic() + SELECT_WAIT
            while time.monotonic() < end:
                time.sleep(0.2)
                sel = winui.list_selected(lv)
                if sel == i:
                    self.select_note = ""
                    time.sleep(0.5)   # 오른쪽 내용·단추가 바뀔 때까지
                    return True
        self.select_note = f"찾은 줄 {i}, 골라진 줄 {sel}, 누른 횟수 {tries}"
        return False

    def save_all(self, manager):
        return self._press(manager, self.ids["save_all"])

    @contextlib.contextmanager
    def quiet(self, manager, folder):
        """12-21 선생님 "첨부를 받을 때 쿨메신저 창과 탐색기 창이 앞으로 나옴": [모든파일 저장] 동안 새로 뜨는 쿨메신저 창
        (받기 진행 창 등)은 곧바로 화면 밖으로 옮겼다가 끝나면 다른 창들 뒤로 되돌리고, 쿨메신저가 연 받은 파일 폴더 탐색기 창
        (제목이 그 폴더 이름인 새 창)은 닫음. 쓰던 창은 잠깐 맨 위(cover)로 올려 가리고, 입력 자리를 뺏기면 돌려줌.
        선생님이 먼저 열어 둔 창은 건드리지 않음. 못 하면 예전처럼 창이 보일 뿐 받기는 그대로."""
        if not winui.IS_WINDOWS:
            yield
            return
        before = self.foreground()
        try:
            known = set(winui.top_windows(EXE, visible_only=False)) | set(winui.top_windows("explorer.exe", visible_only=False))
        except Exception:
            known = None
        moved, closed, done = {}, set(), threading.Event()
        name = Path(folder).name if folder else ""

        def look():
            for h in winui.top_windows(EXE):
                if h not in known and h != manager and h not in moved:
                    left, top, _, _ = winui.rect(h)
                    if winui.move_to(h, *winui.off_screen_spot(h)):
                        moved[h] = (left, top)
            for h in winui.top_windows("explorer.exe"):
                if h not in known and h not in closed and winui.class_name(h) == "CabinetWClass" \
                        and name and winui.text(h).strip() == name:
                    closed.add(h)
                    winui.close_window(h)
            fg = winui.foreground()
            if before and fg and fg != before and fg not in known:
                winui.give_focus_back(before, fg)

        def watch():
            while not done.wait(QUIET_POLL):
                try:
                    look()
                except Exception:   # 창이 그 사이 닫혔거나 못 읽음: 다음에 다시
                    pass

        if known is None:
            yield
            return
        thread, ok = threading.Thread(target=watch, name="cool-attach-quiet", daemon=True), False
        try:
            with self.cover(before):
                thread.start()
                try:
                    yield
                    ok = True
                    end = time.monotonic() + QUIET_TAIL
                    while time.monotonic() < end:
                        time.sleep(QUIET_POLL)
                finally:
                    done.set()
                    thread.join(1.0)
        finally:
            # 아직 있는 창은 제자리로 (쿨메신저가 창 자리를 기억함). 잘 받았으면 다른 창들 뒤에, 멈췄으면(질문 창 등) 보이게
            for h, (left, top) in moved.items():
                try:
                    if winui.is_window(h):
                        (winui.move_behind if ok else winui.move_to)(h, left, top)
                except Exception:
                    pass

    def download_dir(self):
        path = winui.registry_value(DOWNLOAD_KEY, "DownPath")
        return Path(os.path.expandvars(path)) if path else None



TITLE_DAY_MIN = 6   # 3단계(시각이 다름) 맞추기에 쓰는 제목의 최소 글자 수 (빈칸 빼고)


def match_rows(rows, title, received_at, sender=""):
    """메시지관리함 목록 [[보낸사람, 제목(30자에서 잘림), '2026/11/17 13:45:00 (화)', 첨부]] 에서 그 쪽지 줄 번호들.
    0.6.166 (학교 PC 2026-12-07 '메시지관리함에서 그 쪽지를 찾지 못했습니다'): 세 단계로 넓혀 가며, 한 단계에서 찾으면 멈춤.
    1) 받은 시각 1분 안 + 제목 앞 20자 + 보낸 사람 (예전 그대로)
    2) 받은 시각 1분 안 + 보낸 사람 — 업무 데스크가 제목을 본문 첫 줄로 바꿔 둔 쪽지(제목 없이 온 쪽지)
    3) 같은 날 안팎(24시간 안) + 제목이 통째로 같음 + 보낸 사람 — 예약전송처럼 목록 시각과 받은 시각이 다른 쪽지
    여럿이 걸리면 그대로 여럿을 돌려줌 (부르는 쪽이 '하나로 고르지 못함'으로 멈춤)."""
    try:
        when = datetime.strptime((received_at or "")[:19], "%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError):
        return []
    want = _squash(title)
    who = clean_name(sender) if sender else ""
    cand = []   # (줄 번호, 시각 차이, 제목 줄)
    for i, row in enumerate(rows):
        if len(row) < 4:
            continue
        if who and who not in (row[0] or ""):
            continue
        at = coolmsg.parse_when(row[2])
        if not at:
            continue
        cand.append((i, abs(at - when), _squash(row[1])))
    near = [(i, got) for i, gap, got in cand if gap <= timedelta(minutes=1)]
    first = [i for i, got in near if not got or want.startswith(got[:20]) or got.startswith(want[:20])]
    if first:
        return first
    if near and who:   # 2) 보낸 사람이 맞아야만 (보낸 사람을 모르면 시각만으로 고르지 않음)
        return [i for i, _ in near]
    if who and len(want) >= TITLE_DAY_MIN:   # 3) 이것도 보낸 사람이 맞아야만
        return [i for i, gap, got in cand if gap <= timedelta(days=1) and _same_title(got, want)]
    return []


def _same_title(got, want):
    """목록 제목(30자에서 잘리고 끝에 '...' 가 붙을 수 있음)과 쪽지 제목이 같은지 (빈칸 뺀 글)."""
    if not got:
        return False
    cut = got.rstrip(".…")
    return got == want or (cut != got and len(cut) >= TITLE_DAY_MIN and want.startswith(cut)) or \
        (len(got) >= 28 and want.startswith(got))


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


def rescue(folder):
    """지난번에 원래 이름으로 되돌리지 못해 임시 이름(~$desk-keep-…)으로 남은 예전 파일을 다시 보이게 함 → 살린 개수.
    임시 이름은 수집·목록·검색에서 모두 빠져, 그대로 두면 선생님 눈에는 파일이 사라진 것으로 보임.
    원래 이름이 비었으면 그 이름으로, 그 사이 다른 파일이 들어왔으면 예전 파일에 그 파일 날짜를 붙임 (덮어쓰지 않음)."""
    n = 0
    try:
        left = [f for f in Path(folder).iterdir() if f.name.startswith(KEEP_PREFIX) and f.is_file()]
    except OSError:
        return 0
    for tmp in left:
        name = tmp.name[len(KEEP_PREFIX):]
        try:
            old = tmp.with_name(name)
            if not name or name.startswith(("~$", ".")):
                continue
            tmp.rename(dated_name(folder, name, datetime.fromtimestamp(tmp.stat().st_mtime)) if old.exists() else old)
            n += 1
        except (OSError, SendError):
            pass
    return n


def rescue_idle(folder):
    """받는 중이 아닐 때만 rescue (받는 동안 비켜 둔 파일을 도로 갖다 놓으면 쿨메신저가 덮어쓸 수 있음)."""
    if not _lock.acquire(blocking=False):
        return 0
    try:
        return rescue(folder)
    finally:
        _lock.release()


OLDER_THAN = timedelta(days=1, minutes=5)   # 찾는 쪽지보다 이만큼 오래된 줄이 나오면 그만 읽음 (match_rows 3단계가 24시간)


def older_stop(received_at):
    """관리함은 최근 쪽지가 맨 위 → 받은 시각보다 하루 넘게 오래된 줄에서 읽기를 멈추는 판정 (0.6.173 보내기 빠르게).
    시각을 모르면 None (끝까지 읽음)."""
    try:
        when = datetime.strptime((received_at or "")[:19], "%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError):
        return None

    last, prev = [None, True], [None]   # 앞 줄 시각, 지금까지 최근 것부터 내려오는지 (선생님이 다른 칸으로 정렬해 두었으면 끝까지 읽음)

    def stop(row):
        at = coolmsg.parse_when(row[2]) if len(row) > 2 else None
        if not at:
            return False
        first, last[0] = last[0] is None, at
        if not first and at > prev[0]:
            last[1] = False
        prev[0] = at
        return not first and last[1] and at < when - OLDER_THAN   # 첫 줄에서는 멈추지 않음 (위아래 순서를 아직 모름)
    return stop


def _rows(ui, manager, **kw):
    try:
        return ui.rows(manager, **kw)
    except TypeError:   # 시험용 가짜 등 옛 모양
        return ui.rows(manager)


def inbox_rows(ui, main, make_stop=None):
    """메시지관리함 받은메시지 (관리함, 줄들). 목록이 비어 있으면(예전에 억지로 띄운 빈 창이 남아 있을 때 등) 닫고
    쿨메신저가 새로 열게 한 번 더 (0.6.40). 0.6.115: [회신]·쪽지 띄우기도 같은 길 (8차 점검에서 미리 열려 있던 관리함이 빈 목록)."""
    manager = ui.manager_window(main)
    ui.check_manager(manager)
    ui.show_inbox(manager)
    rows = _rows(ui, manager, stop=make_stop and make_stop())
    if not rows:
        if not ui.close_manager(manager):
            raise SendError("메시지관리함 목록이 비어 있습니다. PC 의 메시지관리함 창을 닫은 뒤 다시 해 주세요.")
        manager = ui.manager_window(main)
        ui.show_inbox(manager)
        rows = _rows(ui, manager, stop=make_stop and make_stop())
    if not rows:
        raise SendError("메시지관리함 받은메시지 목록이 비어 있습니다. PC 의 메시지관리함 창을 닫은 뒤 다시 해 주세요.")
    return manager, rows


REOPEN_PAUSE = 2.0   # 다시 열기 전 쉬는 시간(초) — 닫고 1초 만에 다시 열면 목록이 1줄만 남은 일이 있었음 (학교 PC 2026-12-07)


def find_memo(ui, main, title, received_at, sender=""):
    """관리함 받은메시지에서 그 쪽지 → (관리함, 줄들, 찾은 줄 번호들). 0.6.166 (학교 PC 2026-12-07 진단): 쿨메신저가 관리함을
    목록 일부(1줄 = 가장 최근 쪽지)만 채운 채 여는 때가 있어 [받은메시지]를 눌러도 그대로였음. 못 찾으면
    ① [보낸메시지] → [받은메시지] 로 목록을 새로 채워 다시 찾고 ② 그래도 없고 이 앱이 연 창이면 닫았다가 잠깐 쉬고 다시 열어 찾음."""
    def stop():   # 읽을 때마다 새로 (판정이 앞 줄 시각을 기억함)
        return older_stop(received_at)
    manager, rows = inbox_rows(ui, main, stop)
    found = match_rows(rows, title, received_at, sender)
    if found:
        return manager, rows, found
    refresh = getattr(ui, "refresh_inbox", None)
    if refresh and refresh(manager):
        rows = _rows(ui, manager, stop=stop()) or rows
        found = match_rows(rows, title, received_at, sender)
        if found:
            return manager, rows, found
    if getattr(ui, "opened_manager", None) == manager and ui.close_manager(manager):
        time.sleep(REOPEN_PAUSE)
        manager, rows = inbox_rows(ui, main, stop)
        found = match_rows(rows, title, received_at, sender)
    return manager, rows, found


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
        manager, rows, found = find_memo(ui, main, title, received_at, sender)
        if not found:
            raise SendError("메시지관리함 받은메시지에서 그 쪽지를 찾지 못했습니다 (오래되어 목록에 없거나 지워졌을 수 있음).")
        if len(found) > 1:
            raise SendError("메시지관리함에서 같은 쪽지로 보이는 것이 여럿이라 멈췄습니다. PC 에서 직접 받아 주세요.")
        if not (rows[found[0]][3] or "").strip():
            raise SendError("그 쪽지에는 첨부 파일이 없습니다.")
        # 저장 폴더에 같은 이름이 있으면 예전 파일을 잠깐 비켜 두고 받은 뒤, 새 파일에 오늘 날짜를 붙임 (선생님 요청 2026-11-23)
        back = rescue(folder)   # 지난번에 못 되돌려 숨은 예전 파일부터 다시 보이게
        if back and log:
            log(f"쿨메신저 받은 파일 폴더에 임시 이름으로 숨어 있던 예전 파일 {back}개를 다시 보이게 했습니다")
        moved = _step_aside(folder, list(names) + [rows[found[0]][3].strip()])
        picked = True   # 여기부터 그 쪽지를 누름 (멈추면 창을 열어 두어 선생님이 PC 에서 확인)
        try:
            new = _save_and_wait(ui, manager, folder, rows, found[0])
        finally:
            renamed = {} if renamed is None else renamed
            _put_back(moved, renamed, today)
            left = sum(1 for tmp in moved.values() if tmp.exists())
            if left and log:   # 예전에는 조용히 삼킴 — 임시 이름이라 어디서도 안 보여 사라진 것처럼 됨
                log(f"쿨메신저 받은 파일 폴더의 예전 파일 {left}개를 원래 이름으로 되돌리지 못했습니다 "
                    "(다음에 받을 때·앱을 켤 때 다시 되돌림)", "warn")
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
        elif manager is not None and hasattr(ui, "restore_manager"):   # 누른 뒤 멈춤: 선생님이 PC 에서 보도록 제자리로
            ui.restore_manager(manager)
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
    again = _rows(ui, manager, limit=i + 1)
    if i >= len(again) or again[i] != rows[i]:
        raise SendError("그 사이 목록이 바뀌어 멈췄습니다. 다시 보내 주세요.")
    with getattr(ui, "quiet", _no_quiet)(manager, folder):   # 12-21 받는 동안 쿨메신저·탐색기 창이 앞으로 안 나오게
        return _press_and_wait(ui, manager, folder, before)


@contextlib.contextmanager
def _no_quiet(manager, folder):
    yield


def _press_and_wait(ui, manager, folder, before):
    if not ui.save_all(manager):
        raise SendError("[모든파일 저장]을 누르지 못했습니다.")
    new, end, last, stable = [], time.monotonic() + SAVE_WAIT, None, 0.0
    while time.monotonic() < end:   # 새 파일이 생기고 크기가 SETTLE 초 동안 그대로면 끝
        time.sleep(SAVE_POLL)
        now = _files(folder)
        new = sorted(p for p, v in now.items() if before.get(p) != v)
        if new and now == last:
            stable += SAVE_POLL
            if stable >= SETTLE:
                break
        else:
            stable = 0.0
        last = now
    if not new:
        raise SendError("파일이 저장되지 않았습니다. 쿨메신저가 '같은 이름의 파일' 질문 창을 띄웠거나, 서버 보관 기간이 "
                        "지났거나, 보낸 사람 PC 가 꺼져 있을 수 있습니다. PC 의 쿨메신저를 확인해 주세요.")
    return new
