"""쿨메신저 쓰기 창 채우기 — 쪽지 보내는 길을 하나로 (0.6.115, 메신저 개편 0단계, 선생님 결정 2026-12-04).

텔레그램 쪽지·답장, AI 채팅창 쪽지 카드, (다음 단계) 메신저 화면이 모두 fill() 하나를 지납니다.

fill(draft, send=...):
1. 붙일 파일 기본 점검(check_attachment) — 창을 건드리기 전에
2. 받는 사람(1명 이상)을 조직도에서 다시 찾음 — 글·부서가 똑같은 항목이 꼭 하나여야 함
3. 열려 있던 쪽지 창은 [닫기]로 닫음 (선생님: 쿨메신저 쪽지 창을 동시에 쓰는 일 없음, 2026-12-04)
4. 쓰기 창 열기: 답장(reply_to)이면 메시지관리함에서 그 쪽지를 골라 [회신], 아니면 첫 사람을 조직도에서 두 번 클릭
5. 둘째 사람부터 받는 사람 칸에 이름 + Enter → 칩 수·이름 확인
6. 제목·내용 → 첨부([파일첨부] → 윈도우 '열기' 창에 경로 → [열기]) 하나씩, 넣을 때마다 첨부 목록 확인
7. send=True (텔레그램·AI 창에서 선생님이 확인 단추를 누른 것): [보내기]까지. 한 명·첨부 없음만 (예전과 같음)
   send=True, full=True (💬 메신저 화면의 [보내기], 0.6.134 선생님 결정 '모두 바로 보내기'): 여러 명·첨부·답장도 [보내기]까지
   send=False: 채운 창을 열어 두고 [보내기]는 선생님이 쿨메신저 창에서 직접

학교 PC 확인 전(2026-12-04): 4의 [회신]·5의 이름 넣기·6의 첨부는 설치 폴더 분석 번호(coolprofile 'extra')로 만든 것.
`py -X utf8 tools\\cool_diag.py 메신저` 점검(보내지 않음, tools/cool_probe.py)이 이 코드를 그대로 불러 되는지 봅니다.
기록에는 받는 사람 이름·제목·내용·파일 이름을 남기지 않습니다 (몇 번째 사람·파일로만).
"""

import re
import shutil
import time
from dataclasses import dataclass, field
from pathlib import Path

from . import coolprofile, winui
from .coolfetch import WinAttachUI, _close_opened, _rows, dated_name, find_memo
from . import coolwin
from .coolwin import (BODY_LIMIT, EXE, LOCKED_TEXT, OPEN_WAIT, TITLE_LIMIT, A11yOff, BodyEmpty, Busy, Locked, Mismatch,
                      NeedsConfirm, SendError, _lock, clean_name, mismatch_text, reply_title)

ID_FILE_BOX, ID_FILE_BOX_OLD, IDOK, IDCANCEL = 1148, 1152, 1, 2   # 윈도우 '열기' 창: 파일 이름 칸(새·옛 모양), [열기]·[취소]
DIALOG_CLASS = "#32770"
ADD_POPUP_WAIT, ADD_WAIT, ATTACH_WAIT = 1.0, 4.0, 6.0
ATTACH_SEEN_WAIT = 3.0   # 파일을 넣은 뒤 첨부 줄이 보일 때까지 기다리는 시간(초)
ATTACH_SEEN_MORE = 2.0   # 셋째 파일부터 더 기다리는 시간(초) — 칸이 늘어 줄을 다시 그림 (12-14)
NOTICE_WAIT = 1.0   # 파일을 넣은 뒤 쿨메신저 안내 창이 뜨는지 보는 시간(초) — 뒤에 파일이 더 있으면 다 기다리지 않음 (12-22)
NOTICE_TEXT = "쿨메신저가 안내 창을 띄워 첨부를 멈췄습니다 (파일 크기 제한일 수 있음). PC 의 쪽지 창을 확인해 주세요."
SEND_WAIT_PER_FILE, SEND_WAIT_MAX = 8.0, 60.0   # 첨부 하나마다 [보내기] 뒤 창이 닫히길 더 기다리는 시간·최대(초)
CHIP_WAIT = 1.0   # 받는 사람 칩이 다 그려질 때까지 기다리는 시간(초) — 시험은 짧게 바꿔 씀
NAME_LIMIT = 120
BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}


@dataclass
class Draft:
    """쿨메신저 쪽지 한 통. people: [{'label','dept','name'}] (조직도 글·부서·이름, 여러 명이면 한 통에).
    reply_to: {'title','received_at','sender'} 받은 쪽지 → 관리함에서 골라 [회신]. 이때 people 은 [원래 보낸 분] 또는 [].
    more: 답장에 더 넣을 사람 (0.6.134, 원래 보낸 분이 조직도에 여럿이라 people 이 비어도 더할 수 있게).
    files: 붙일 파일 경로 (보낼 이름은 prepare_file 로 미리 맞춤)."""
    people: list = field(default_factory=list)
    title: str = ""
    body: str = ""
    files: list = field(default_factory=list)
    reply_to: dict = None
    more: list = field(default_factory=list)


class ReplyNotOpened(SendError):
    """답장에서 [회신] 창을 못 열었고(관리함에서 원래 쪽지를 못 찾음 등) 새 쪽지로 보낼 분도 한 분으로 정하지 못함 (0.6.166).
    아무 창도 열지 않은 채 멈춘 것 → 화면이 '새 쪽지로 보내기' 받는 분 고르기를 띄움."""


# ---- 보낼 파일 ----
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


def clean_file_name(name):
    """선생님이 입력한 보낼 파일 이름에서 윈도우가 못 쓰는 글자를 뺌 ('' 이면 쓸 이름 없음)."""
    name = BAD_NAME.sub("", " ".join((name or "").split())).strip(" .")
    if not name:
        return ""
    if name.split(".")[0].upper() in RESERVED:
        name = "_" + name
    p = Path(name)
    stem = p.stem[:NAME_LIMIT - len(p.suffix)] if len(name) > NAME_LIMIT else p.stem
    return stem + p.suffix


def prepare_file(src, send_name, folder, today=None):
    """보낼 파일을 선생님이 입력한 이름으로 folder('보낸 파일')에 복사해 그 경로를 돌려줌 (선생님 결정 2026-12-04:
    보낼 때 파일 이름은 직접 입력, 원본과 _고침 판은 그대로). 확장자를 빼거나 다르게 쓰면 원래 확장자를 붙임.
    같은 이름이 이미 있으면 덮어쓰지 않고 '이름_날짜' 로."""
    src = Path(src)
    reason = check_attachment(src)
    if reason:
        raise SendError(reason)
    name = clean_file_name(send_name) or src.name
    if Path(name).suffix.lower() != src.suffix.lower():
        name += src.suffix
    folder = Path(folder)
    if coolprofile._is_cool_path(folder):   # 쿨메신저 폴더에는 쓰지 않음 (읽기만)
        raise SendError("쿨메신저 폴더에는 보낼 파일을 만들지 않습니다.")
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / name
    if dest.exists():
        dest = dated_name(folder, name, today)
    shutil.copy2(src, dest)
    return dest


# ---- 쓰기 창 조작 더하기 (학교 PC 확인 전) ----
class ComposeUI(WinAttachUI):
    """쓰기 창 채우기에 더 쓰는 조작: 받는 사람 더하기, 파일 첨부, 관리함 [회신]·쪽지 띄우기.
    번호는 coolprofile 'extra' (설치 폴더 분석, 2026-12-04 학교 PC 확인 전) → 점검 도구 cool_probe.py 로 확인."""

    attach_method = ""   # 첨부 '열기' 창을 닫은 방법 (점검 도구 기록용)

    def extra_button(self, window, name, left_open=False):
        """extra 번호의 단추 (없거나 단추가 아니면 Mismatch)."""
        cid = self.profile().extra.get(name)
        h = winui.item(window, cid) if cid else None
        if not h or winui.class_name(h) != "Button":
            raise Mismatch(mismatch_text([f"{name}({cid}) 단추가 없거나 종류가 다름"]), left_open=left_open)
        return h

    def _press_extra(self, window, name, left_open=False):
        self.extra_button(window, name, left_open)
        return self._press(window, self.profile().extra[name])

    def _new_window(self, before, want, seconds, poll=0.15, until=None):
        """before 에 없던 쿨메신저 최상위 창 중 want(h) 가 참인 것을 seconds 동안 기다림.
        until() 이 참이 되면(더 기다릴 까닭이 없어짐) 한 번만 더 보고 그만 기다림."""
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            time.sleep(poll)   # 0.3 → 0.15 (새 창을 더 빨리 알아챔), 곧바로 숨길 창은 더 촘촘히
            for h in winui.top_windows(EXE):
                if h not in before and want(h):
                    return h
            if until and until():
                until, end = None, min(end, time.monotonic() + poll)
        return None

    # 받는 사람 더하기
    def recipient_box(self, compose):
        """받는 사람 입력 칸 (번호 없는 RICHEDIT20W, 맨 위 줄). 이름을 치면 '사람 찾기' 목록이 뜨는 것으로 보임."""
        boxes = [h for h in winui.children(compose)
                 if winui.class_name(h).upper() == "RICHEDIT20W" and winui.is_visible(h)]
        return min(boxes, key=lambda h: winui.rect(h)[1]) if boxes else None

    def add_recipient(self, compose, person):
        """둘째 사람부터: 받는 사람 칸에 이름 → 잠깐 뒤 Enter(첫 후보). 칩이 하나 늘면 True (동명이인은 fill 이 칩 글로 확인)."""
        box = self.recipient_box(compose)
        if not box:
            return False
        before = len(self.recipients(compose))
        if not winui.post_text(box, person["name"]):
            return False
        time.sleep(ADD_POPUP_WAIT)
        winui.post_text(box, "\n")
        end = time.monotonic() + ADD_WAIT
        while time.monotonic() < end:
            time.sleep(0.3)
            if len(self.recipients(compose)) > before:
                return True
        winui.set_text(box, "")   # 넣다 만 이름은 지움
        return False

    # 파일 첨부 (파일 고르는 창을 화면 밖에 두었다 되돌리는 _tuck·_untuck 은 coolspot.Spots)
    attach_more = False   # 뒤에 넣을 파일이 더 있는지 (_attach_all 이 알려 줌) — 있으면 안내 창을 끝까지 기다리지 않음
    _attach_known = None   # {쓰기 창: 첨부를 넣기 전부터 있던 쿨메신저 창들 + 이 앱이 연 파일 고르는 창} — 그 밖의 새 대화상자는 안내 창

    def late_notice(self, compose, tops):
        """이 쪽지에 첨부를 넣기 시작한 뒤 새로 뜬 쿨메신저 대화상자(안내 창)가 tops 에 있는지 — 다음 파일을 넣기 전에 봄."""
        known = (self._attach_known or {}).get(compose)
        return known is not None and any(h not in known and winui.class_name(h) == DIALOG_CLASS for h in tops)

    def _file_counts(self, compose):
        """첨부 칸 수 (보이는 것, 숨은 것까지) — 넣기 전보다 늘었는지만 봄. 못 읽으면 (0, 0)."""
        try:
            return len(self.attached_names(compose) or []), len(self.attached_names_all(compose) or [])
        except Exception:
            return 0, 0

    def _file_box(self, dlg):
        for cid in (ID_FILE_BOX, ID_FILE_BOX_OLD):
            h = winui.item(dlg, cid)
            if not h:
                continue
            if winui.class_name(h) == "Edit":
                return h
            edit = next((c for c in winui.children(h) if winui.class_name(c) == "Edit"), None)
            if edit:
                return edit
        return None

    def attach_file(self, compose, path):
        """[파일첨부] → '열기' 창 파일 이름 칸에 전체 경로 → [열기]. '열기' 창이 닫히면 True.
        닫히지 않으면 [취소]로 닫고 SendError (쓰기 창은 열어 둠). 쿨메신저 안내 창(크기 제한 등)이 뜨면 그대로 두고 멈춤."""
        before = set(winui.top_windows(EXE))
        if self.late_notice(compose, before):   # 앞 파일을 넣은 뒤 늦게 뜬 안내 창 → 더 넣지 않음
            raise SendError(NOTICE_TEXT, left_open=True)
        known = (self._attach_known or {}).get(compose) or set(before)
        self._attach_known, had = {compose: known}, self._file_counts(compose) if self.attach_more else None
        focus = self.foreground()
        if not focus or focus == compose:
            focus = self.focus_before
        with self.cover(focus):   # 쓰던 창이 잠깐 맨 위 → 파일 고르는 창은 그 아래에 깔려 뜸
            if not self._press_extra(compose, "attach", left_open=True):
                raise SendError("쪽지 창의 [파일첨부]를 누르지 못했습니다.", left_open=True)
            dlg = self._new_window(before, lambda h: winui.class_name(h) == DIALOG_CLASS and self._file_box(h), OPEN_WAIT,
                                   poll=coolwin.NEW_WINDOW_POLL)
            if not dlg:
                raise SendError("파일 고르는 창이 열리지 않았습니다.", left_open=True)
            known.add(dlg)
            home = self._tuck(dlg, focus)   # 뜨자마자 화면 밖으로 (경로 넣기·[열기]는 창 신호라 자리와 상관없음)
        box = self._file_box(dlg)
        if not winui.set_text(box, str(Path(path))):
            self._untuck(dlg, home)
            winui.post_button(dlg, winui.item(dlg, IDCANCEL))
            raise SendError("파일 고르는 창에 경로를 넣지 못했습니다.", left_open=True)
        self._untuck(dlg, home)
        self.attach_method = "열기 단추"
        winui.post_button(dlg, winui.item(dlg, IDOK))
        if not self._wait_gone(dlg, ATTACH_WAIT / 2):
            self.attach_method = "Enter"
            winui.post_text(box, "\n")
            if not self._wait_gone(dlg, ATTACH_WAIT / 2):
                self.attach_method = ""
                winui.post_button(dlg, winui.item(dlg, IDCANCEL))
                raise SendError("파일 고르는 창이 닫히지 않아 [취소]로 닫았습니다.", left_open=True)
        # 12-22 선생님 "첨부파일을 보낼때는 보내는 시간이 좀 지연": 파일마다 꼬박 1초씩 안내 창을 기다렸음 → 뒤에 파일이 더 있으면
        # 첨부 줄이 는 것(잘 들어감)을 보고 바로 다음 파일로 (늦게 뜬 안내 창은 다음 파일 앞에서 late_notice 가 봄). 마지막 파일 뒤는
        # 예전처럼 다 기다림 — [보내기]를 누르기까지의 시간은 그대로 (더 줄여도 되는지는 학교 PC 에서 재 본 뒤).
        more = (lambda: any(a > b for a, b in zip(self._file_counts(compose), had))) if had is not None else None
        notice = self._new_window(before | {dlg}, lambda h: winui.class_name(h) == DIALOG_CLASS, NOTICE_WAIT, 0.1, more)
        if notice:   # 크기 제한 등 쿨메신저 안내 창 (글은 기록하지 않음, 창은 선생님이 봄)
            raise SendError(NOTICE_TEXT, left_open=True)
        return True

    def attached_names(self, compose):
        """쓰기 창 첨부 목록의 파일 이름들. 0.6.134 학교 PC(2026-12-04): 목록 칸이 아니라 본문 칸 아래 칩('이름 (1 KB)' + ×)
        이라 그 글을 읽음. 둘 다 못 읽으면 None."""
        lists = [h for h in winui.children(compose) if winui.class_name(h) == "SysListView32" and winui.is_visible(h)]
        if lists:
            return [r[0] for lv in lists for r in winui.list_rows(lv, columns=1, limit=100) if r and r[0]]
        return self.file_chips(compose)

    def attached_names_all(self, compose):
        """attached_names 와 같되 숨은 첨부 칸까지 (보이는 칸으로 확인이 안 될 때만 씀, 12-14 '3개부터 안 됨')."""
        lists = [h for h in winui.children(compose) if winui.class_name(h) == "SysListView32"]
        rows = [r[0] for lv in lists for r in winui.list_rows(lv, columns=1, limit=100) if r and r[0]]
        return rows or self.file_chips(compose, hidden=True)

    # 관리함 [회신]·쪽지 띄우기
    def find_row(self, main, title, received_at, sender):
        """메시지관리함 받은메시지에서 그 쪽지를 골라 (manager, 줄 번호). 고른 뒤 줄이 그대로인지 확인."""
        manager, rows, found = find_memo(self, main, title, received_at, sender)
        if len(found) != 1:
            raise SendError("메시지관리함에서 그 쪽지를 " + ("찾지 못했습니다." if not found else "하나로 고르지 못했습니다."))
        i = found[0]
        if not self.select_row(manager, i):
            raise SendError("메시지관리함에서 그 쪽지를 고르지 못했습니다.")
        again = _rows(self, manager, limit=i + 1)
        if i >= len(again) or again[i] != rows[i]:
            raise SendError("그 사이 메시지관리함 목록이 바뀌어 멈췄습니다. 다시 해 주세요.")
        return manager, i

    def open_reply(self, main, reply_to):
        """관리함에서 그 쪽지를 골라 [회신] → 새 쓰기 창. (쓰기 창, 관리함)."""
        manager, _ = self.find_row(main, reply_to.get("title", ""), reply_to.get("received_at", ""),
                                   reply_to.get("sender", ""))
        before = set(self.compose_windows())
        with self.cover():   # 쓰던 창이 잠깐 맨 위 → [회신] 창은 그 아래에 깔려 뜸
            if not self._press_extra(manager, "reply"):
                raise SendError("메시지관리함의 [회신]을 누르지 못했습니다.")
            compose = self._new_window(before, lambda h: bool(winui.item(h, self.ids["send"])), OPEN_WAIT,
                                       poll=coolwin.NEW_WINDOW_POLL)
            if not compose:
                raise SendError("[회신] 쪽지 창이 열리지 않았습니다.")
            self.hide_new(compose)   # 그리기를 기다리기 전에 먼저 화면 밖으로
        time.sleep(0.3)   # 칩·편집기가 다 그려질 때까지 (0.5 → 0.3)
        return compose, manager

    def show_memo(self, main, title, received_at, sender):
        """받은 쪽지를 메시지관리함에서 골라 앞으로 띄움 (선생님이 두 번 누른 때만, 메신저 2단계). 앞으로 왔으면 True."""
        manager, _ = self.find_row(main, title, received_at, sender)
        getattr(self, "restore_manager", lambda m: None)(manager)   # 0.6.166 화면 밖으로 옮겨 연 창이면 제자리로 (선생님이 보려고 두 번 누름)
        return winui.bring_front(manager)


# ---- 채우기 ----
def _names_ok(chips, names):
    """칩 수가 맞고, 글이 읽히는 칩은 모두 고른 사람 중 하나, 칩 글이 다 읽히면 고른 사람이 모두 있음."""
    if len(chips) != len(names):
        return False
    want = [n for n in names if n]
    texts = [c for c in chips if c]
    if want and any(not any(n in c for n in want) for c in texts):
        return False
    if len(texts) == len(chips) and len(want) == len(names):
        return all(any(n in c for c in texts) for n in want)
    return True


def _resolve(ui, main, people):
    """조직도에서 사람마다 (핸들, 글) — 글·부서가 똑같은 것이 꼭 하나."""
    tree = ui.people(main)
    out = []
    for k, p in enumerate(people, 1):
        hits = [(h, label) for h, label, dept in tree if label == p["label"] and dept == p["dept"]]
        if len(hits) != 1:
            who = "받는 사람" if len(people) == 1 else f"{k}번째 받는 사람"
            raise SendError(f"조직도에서 {who}을 다시 찾지 못했습니다 (조직도가 바뀌었을 수 있음). 다시 보내 주세요.")
        out.append(hits[0])
    return out


def _check_input(draft, send, full=False):
    title = " ".join((draft.title or "").split())[:TITLE_LIMIT]
    body = (draft.body or "").strip()
    if send and not body:
        raise SendError("보낼 내용이 없습니다.")
    if len(body) > BODY_LIMIT:
        raise SendError(f"내용이 너무 깁니다 ({BODY_LIMIT:,}자까지).")
    if send and not full and (len(draft.people) != 1 or draft.files or draft.reply_to or draft.more):
        raise SendError("자동으로 보내기는 한 명·첨부 없는 쪽지만 합니다. 여러 명·첨부는 쿨메신저 창에서 직접 [보내기]를 눌러 주세요.")
    if not draft.people and not draft.reply_to:
        raise SendError("받는 사람이 없습니다.")
    for k, f in enumerate(draft.files, 1):
        reason = check_attachment(f)
        if reason:
            raise SendError(f"{k}번째 첨부 파일: {reason}")
    return title, body


NO_RETRY = (Busy, Locked, A11yOff, NeedsConfirm, Mismatch, ReplyNotOpened)   # 다시 해도 같은 결과이거나 선생님이 봐야 하는 멈춤


def fill(draft, ui=None, send=False, log=None, via="메신저", full=False):
    """쿨메신저 쓰기 창 하나를 채움. send 면 [보내기]까지(full 이면 여러 명·첨부·답장도). 못 하면 SendError
    (left_open 이면 쓰던 창이 PC 에 열려 있음). 돌려줌: {'window', 'sent', 'attached', 'people', 'notes', 'message'}.
    선생님 12-09 "그때 움직이면 전송 실패해": 채우다가([보내기]를 누르기 전에) 멈추면 그 창을 닫고, 마우스·키보드가 잠깐
    조용해진 뒤 한 번만 처음부터 다시 함. [보내기]를 누른 뒤에는 다시 하지 않음 (두 번 보내지 않게)."""
    ui = ui or ComposeUI()
    try:
        return _fill_once(draft, ui, send, log, via, full, again=True)
    except SendError as e:
        if not getattr(e, "try_again", False):
            raise
    getattr(ui, "wait_quiet", lambda: None)()
    return _fill_once(draft, ui, send, log, via, full, again=False)


def _fill_once(draft, ui, send, log, via, full, again):
    """fill 한 번. again 이면 채우다 멈췄을 때 창을 닫고 SendError 에 try_again 표시를 남김 (fill 이 한 번 더 부름)."""
    title, body = _check_input(draft, send, full)
    pressed = False   # [보내기]를 눌렀는지 — 누른 뒤에는 다시 하지 않음
    if not _lock.acquire(blocking=False):
        raise Busy("다른 쪽지를 보내는 중입니다. 끝나면 다시 보내 주세요.")
    manager, notes, compose = None, [], None
    stop_guard = lambda: None   # 12-10 쿨메신저 창이 입력 자리를 가져가면 돌려주는 지킴이 (coolwin.guard_focus)
    started, marks = time.monotonic(), []   # 0.6.179 어디서 오래 걸리는지 기록 (내용 없이 초만)

    def mark(step):
        marks.append(f"{step} {time.monotonic() - started:.1f}")

    try:
        ui.require()
        ui.wake()
        ui.require()
        locked = ui.is_locked()   # 0.6.135: 잠겨 있어도 해 봄 (창 신호는 잠금과 상관없음, 본문이 들어가는지는 학교 PC 시험, 잠금은 풀지 않음)
        main = ui.main_window()
        prof = ui.preflight(main)   # 0.6.106 메인 창 모양 점검 (아무것도 누르지 않음)
        targets = _resolve(ui, main, draft.people)
        for old in ui.compose_windows():   # 열려 있던 쪽지 창은 닫고 시작 (선생님: 동시에 쓰는 일 없음)
            if ui.compose_busy(old):       # 그 창에서 파일을 고르는 중 등 → 손대지 않음 (2026-12-04 학교 PC)
                raise SendError("쿨메신저 쪽지 창에서 파일 고르기 같은 창이 열려 있어 손대지 않고 멈췄습니다. "
                                "그 일을 마치거나 창을 닫은 뒤 다시 해 주세요.")
            if not ui.close_compose(old):
                raise SendError("쿨메신저에 열려 있던 쪽지 창을 닫지 못했습니다. 그 창을 닫은 뒤 다시 보내 주세요.")
        if ui.compose_windows():
            raise SendError("쿨메신저에 열려 있던 쪽지 창을 닫지 못했습니다. 그 창을 닫은 뒤 다시 보내 주세요.")
        mark("준비")
        focus = getattr(ui, "foreground", lambda: None)()   # 쓰기 창이 입력 자리를 가져가면 돌려줄 창
        try:
            ui.focus_before, ui.spot_notes = focus, []   # 창이 열리자마자 숨길 때 씀 · 닫기 직전 창을 둔 자리 기록(coolspot)
        except Exception:
            pass
        stop_guard = getattr(ui, "guard_focus", lambda f: (lambda: None))(focus)
        names, rest = [], []
        if draft.reply_to:   # people 이 있으면 첫 사람 = 원래 보낸 분 (회신이 안 열리면 그 사람에게 새 쪽지)
            try:
                compose, manager = ui.open_reply(main, draft.reply_to)
            except (SendError, winui.Unsupported) as e:
                _close_opened(ui, getattr(ui, "opened_manager", None))   # 쪽지를 고르다 멈춰도 이 앱이 연 관리함은 닫음
                if getattr(e, "left_open", False):
                    raise
                if not draft.people:   # 0.6.166: 원래 보낸 분을 한 분으로 못 정함 → 화면이 새 쪽지로 보낼 분을 묻게
                    raise ReplyNotOpened(str(e)) from e
                notes.append("쿨메신저 [회신] 창을 열지 못해 새 쪽지 창으로 열었습니다 (원래 글 인용 없음).")
            _close_opened(ui, manager)   # 이 앱이 연 메시지관리함만 닫음
            manager = None
            if compose is not None:
                names = [draft.people[0]["name"] if draft.people else clean_name(draft.reply_to.get("sender", ""))]
                rest = draft.people[1:] + list(draft.more)
            if not title:   # 쿨메신저 [회신] 창은 제목이 빈 칸 (학교 PC 2026-12-04) → 'RE: 원래 제목'을 넣어 줌
                title = reply_title(draft.reply_to.get("title", ""))
        if compose is None:
            compose = ui.open_compose(main, targets[0][0], targets[0][1])
            names, rest = [draft.people[0]["name"]], draft.people[1:] + list(draft.more)
        ui.check_compose(compose)
        getattr(ui, "hide_compose", lambda c, f=None: False)(compose, focus)   # 0.6.179 화면 밖에서 채움
        mark("창 열기")
        if title and not ui.set_title(compose, title):   # 제목 먼저 (도중에 멈춰도 어떤 쪽지 창인지 보이게)
            raise SendError("제목을 넣지 못해 보내지 않았습니다. PC 의 쪽지 창을 확인해 주세요.", left_open=True)
        for person in rest:   # 둘째 사람부터 (학교 PC 확인 전)
            if not ui.add_recipient(compose, person) or not _names_ok(ui.recipients(compose), names + [person["name"]]):
                raise SendError(f"{len(names) + 1}번째 받는 사람을 쪽지 창에 넣지 못했습니다. PC 의 쪽지 창에서 직접 더해 주세요.",
                                left_open=True)
            names.append(person["name"])

        def check_recipients(wait=0.0):
            end = time.monotonic() + wait
            while not _names_ok(ui.recipients(compose), names) and time.monotonic() < end:   # 칩이 아직 그려지는 중
                time.sleep(0.15)
            if not _names_ok(ui.recipients(compose), names):
                raise SendError("쪽지 창의 받는 사람이 예상과 달라 보내지 않았습니다. PC 의 쪽지 창을 확인해 주세요.",
                                left_open=True)

        check_recipients(wait=CHIP_WAIT)
        mark("받는 사람")
        try:
            if body and not ui.paste_body(compose, body):
                raise SendError("내용을 넣지 못해 보내지 않았습니다. PC 의 쪽지 창을 확인해 주세요.", left_open=True)
        except BodyEmpty:
            if not (locked or ui.is_locked()):
                raise
            # 잠긴 화면에서 본문이 안 들어감 → 글이 없는 이 앱의 창은 닫고 잠금이 풀린 뒤 다시
            closed = ui.close_compose(compose)
            raise Locked(LOCKED_TEXT if closed else LOCKED_TEXT + " (열었던 쪽지 창은 PC 에 남아 있습니다.)",
                         left_open=not closed)
        mark("본문")
        inner = getattr(ui, "body_steps", None)
        if body and isinstance(inner, list) and inner:   # 0.6.185 본문 안 단계 (자리 잡기·신호·확인)
            marks[-1] += f" ({'·'.join(inner)})"
        attached = _attach_all(ui, compose, draft.files, notes)
        check_recipients()
        mark("첨부")
        stop_guard()   # 여기부터는 창을 보여 주거나 [보내기]만 (입력 자리를 가져가지 않음)
        if not send:
            getattr(ui, "restore_compose", lambda c: False)(compose)   # 선생님이 보고 [보내기]를 누를 창 → 제자리에 보이게
            if log:
                log(f"쿨메신저 쪽지 창을 채웠습니다 ({via}, 받는 사람 {len(names)}명·첨부 {attached}개, [보내기]는 선생님이)")
            return {"window": compose, "sent": False, "attached": attached, "people": len(names), "notes": notes,
                    "steps": list(marks), "message": "📝 쿨메신저 쪽지 창을 채워 두었습니다. 확인하고 [보내기]를 눌러 주세요."}
        if prof.needs_confirm:   # 처음 보는 버전: [보내기] 직전에 멈추고 선생님이 눈으로 확인 (중계기화 6장 5번)
            raise NeedsConfirm(f"{prof.describe()}. 새 버전에서는 처음 한 번 직접 확인이 필요해 [보내기] 직전에 멈췄습니다. "
                               "PC 의 쪽지 창에서 받는 사람·제목·내용이 맞으면 [보내기]를 직접 눌러 주세요. "
                               "잘 보내졌다면 PC 에서 'py tools\\cool_diag.py 확인' 을 한 번 실행하면 다음부터 자동으로 보냅니다.",
                               left_open=True)
        pressed = True
        if attached:   # 12-14 첨부가 많으면 [보내기] 뒤 파일을 올리는 동안 창이 남아 있음 → 더 기다림
            try:
                ui.send_wait = min(SEND_WAIT_MAX, coolwin.CLOSE_WAIT + SEND_WAIT_PER_FILE * attached)
            except Exception:
                pass
        if not ui.press_send(compose):
            raise SendError("[보내기]를 누르지 못했거나 창이 닫히지 않았습니다. PC 의 쪽지 창을 확인해 주세요.",
                            left_open=True)
        mark("보내기")
        back = getattr(ui, "focus_returns", 0)
        if isinstance(back, int) and back:
            marks.append(f"입력 자리 되찾음 {back}번")
        spots = getattr(ui, "spot_summary", lambda: "")()   # 12-22 닫기 직전 창을 어디 두었는지 (모니터 두 대 번쩍임 확인용)
        marks += [spots] if spots and isinstance(spots, str) else []
        if log:
            log(f"쿨메신저 쪽지를 보냈습니다 ({via}에서 확인함, 받는 사람 {len(names)}명·첨부 {attached}개, "
                f"걸린 초: {', '.join(marks)})")
        return {"window": None, "sent": True, "attached": attached, "people": len(names), "notes": notes,
                "steps": list(marks), "message": "✅ 쿨메신저로 보냈습니다."}
    except SendError as e:
        stop_guard()   # 멈춘 창을 선생님께 보여 줄 수 있으니 먼저 끔
        if manager is not None:
            _close_opened(ui, manager)
        if isinstance(e, A11yOff) and compose is not None:   # 본문이 빈 이 앱의 창 → 닫아 두어야 쿨메신저를 다시 켤 수 있음
            try:
                e.left_open = not ui.close_compose(compose)
            except Exception:
                pass
        if (again and compose is not None and not pressed and not isinstance(e, NO_RETRY)
                and not (locked or ui.is_locked())):
            try:   # 채우다 멈춤 → 앞으로 띄우지 않고 닫은 뒤 다시 (닫히지 않으면 예전처럼 선생님께 보여 줌)
                closed = not getattr(e, "left_open", False) or ui.close_compose(compose)
            except Exception:
                closed = False
            if closed:
                e.left_open, e.try_again = False, True
                if log:
                    log(f"쿨메신저 쪽지 {'보내기' if send else '창 채우기'}가 멈춰 창을 닫고 한 번 더 해 봅니다: {e} "
                        f"(걸린 초: {', '.join(marks) or '0'})", "warn")
                raise
        if compose is not None and getattr(e, "left_open", False):   # 선생님이 확인할 창 → 화면 밖이면 제자리에 보이게
            try:
                getattr(ui, "restore_compose", lambda c: False)(compose)
            except Exception:
                pass
        if log:
            log(f"쿨메신저 쪽지 {'보내기' if send else '창 채우기'} 멈춤: {e}{getattr(e, 'detail', '')} (걸린 초: {', '.join(marks) or '0'})", "warn")
        raise
    except winui.Unsupported as e:
        raise SendError(str(e))
    finally:
        stop_guard()
        _lock.release()


def _has_file(shown, name):
    """첨부 목록에 그 파일이 보이는지. 칩에서 긴 이름은 '…'로 줄어 보일 수 있음: 끝을 줄였으면 앞부분(8자 이상),
    가운데를 줄였으면(첨부가 많아 칩이 좁아짐, 12-14) 앞·뒤가 같으면(합쳐 6자 이상) 같은 것으로 봄. 대소문자·앞뒤 빈칸은 무시."""
    want = (name or "").strip().casefold()
    for s in shown:
        s = (s or "").strip().casefold()
        if s == want:
            return True
        parts = re.split(r"\.\.\.|…", s)
        if len(parts) == 2:
            head, tail = parts
            if not tail and len(head) >= 8 and want.startswith(head):
                return True
            if tail and len(head) + len(tail) >= 6 and len(want) >= len(head) + len(tail) \
                    and want.startswith(head) and want.endswith(tail):
                return True
    return False


def _shown(ui, compose, name=None, need=0):
    """첨부 목록 이름들. 보이는 칸으로 name 이 확인 안 되거나 need 개보다 적으면 숨은 칸까지 본 것과 견줘 더 많은 쪽
    (12-14 선생님 "파일 3개부터 전송 안 됨": 첨부가 많으면 줄이 접히거나 칩 글이 줄어 보일 수 있음). 못 읽으면 None."""
    got = ui.attached_names(compose)
    if got is None:
        return None
    if (name is None or _has_file(got, name)) and len(got) >= need:
        return got
    more = getattr(ui, "attached_names_all", None)
    alls = more(compose) if callable(more) else None
    if alls and (len(alls) > len(got) or (name is not None and _has_file(alls, name) and not _has_file(got, name))):
        return alls
    return got


def _attach_all(ui, compose, files, notes):
    """파일을 하나씩 넣고 넣을 때마다 첨부 목록 확인. 목록을 못 읽는 창이면 개수 확인 없이 알림 한 줄.
    확인: 그 파일 이름이 보이거나, 첨부 칸이 넣기 전보다 하나 늘었으면 들어간 것 (12-14 셋째 파일부터 이름이 줄어 보여 멈췄음)."""
    if not files:
        return 0
    unknown = False
    shown = ui.attached_names(compose)
    for k, f in enumerate(files, 1):
        name = Path(f).name
        before = len(shown) if shown is not None else None
        ui.attach_more = k < len(files)   # 12-22 뒤에 파일이 더 있으면 안내 창을 끝까지 기다리지 않음 (ComposeUI.attach_file)
        ui.attach_file(compose, f)
        end = time.monotonic() + ATTACH_SEEN_WAIT + (ATTACH_SEEN_MORE if k >= 3 else 0)
        while True:   # 첨부 줄이 그려질 때까지 잠깐
            got = _shown(ui, compose, name, (before or 0) + 1)
            ok = got is not None and (_has_file(got, name) or (before is not None and len(got) > before))
            if got is None or ok or time.monotonic() >= end:
                break
            time.sleep(0.3)
        if got is None:
            unknown = True
        elif not ok:
            raise SendError(f"{k}번째 첨부 파일이 쪽지 창 첨부 목록에 보이지 않아 멈췄습니다 (보이는 첨부 {len(got)}개). "
                            "PC 의 쪽지 창을 확인해 주세요.", left_open=True)
        shown = got
    if not unknown:
        got = _shown(ui, compose, need=len(files)) or []
        if len(got) != len(files):
            raise SendError(f"첨부 파일 수가 {len(files)}개가 아니라 {len(got)}개로 보여 멈췄습니다. PC 의 쪽지 창을 확인해 주세요.",
                            left_open=True)
    else:
        notes.append("쿨메신저 첨부 목록을 앱이 읽지 못했습니다. 쪽지 창에서 첨부 파일을 눈으로 확인해 주세요.")
    return len(files)
