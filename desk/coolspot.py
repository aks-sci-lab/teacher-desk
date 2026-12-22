"""쿨메신저 창을 숨겼다 되돌릴 자리 — 닫기 직전에는 선생님이 쓰던 창 뒤로 (2026-12-22, 모니터 두 대).

이 앱이 연 쿨메신저 창(쪽지 쓰기 창·파일 고르는 창·메시지관리함)은 화면 밖에서 다루고, 닫히기 직전에 '제자리'로 되돌립니다.
쿨메신저·윈도우가 창이 닫힌 자리를 기억해서, 화면 밖에서 닫으면 선생님이 직접 열 때도 안 보이는 곳에 뜰 수 있기 때문입니다.
그런데 모니터가 둘이면 그 제자리가 선생님이 쓰는 창이 없는 모니터일 수 있고, 그러면 되돌린 창이 닫힐 때까지 그대로 보입니다
(선생님 2026-12-22 "화면을 다른곳으로 보내도 다른 모니터에 출력되", "2번 모니터에서 잠깐 번쩍여").

leave_spot 이 닫기 직전 자리를 '선생님이 쓰던 창에 다 가려지는 곳'으로 고릅니다:
1. 제자리가 이미 쓰던 창 안이면 그대로 (모니터 하나에서 큰 창을 쓰는 보통 때 — 예전과 똑같음)
2. 아니면 쓰던 창 안에서 제자리와 가장 가까운 자리 (다른 창들 맨 뒤에 놓으므로 그 창에 가려 안 보임)
3. 쓰던 창을 모르거나 그 안에 다 들어가지 않으면 예전처럼 제자리 (보일 수 있음)

닫힌 자리를 기억하는 창은 다음에 그 자리(쓰던 창 뒤)에서 열리므로, 뜨는 순간도 cover(쓰던 창을 잠깐 맨 위로)에 가려집니다.
대신 선생님이 쿨메신저에서 그 창을 직접 열면 다른 모니터가 아니라 그 자리에 뜰 수 있습니다.
옮기기만 합니다(크기·내용은 그대로). 못 고르면 늘 제자리라서, 틀려도 예전과 같은 모습일 뿐입니다.
"""

from . import coolprofile, winui

EXE = coolprofile.EXE
HIDE_COMPOSE = {"on": True}   # 0.6.179 쓰기 창을 화면 밖에서 채우기 (화면 밖에서 본문이 안 들어가면 앱을 다시 켤 때까지 끔)
MARGIN = 24   # 쓰던 창 가장자리에서 이만큼(px) 안쪽에만 둠 — 최대화한 창은 화면 밖으로 8px 쯤 나가 있고 모서리가 둥긂
WS_EX_LAYERED, WS_EX_TRANSPARENT = 0x00080000, 0x00000020
SM_CMONITORS = 80


def inside(rect, size, home, margin=MARGIN):
    """rect(왼·위·오른·아래) 창 안쪽에 size(너비, 높이) 창이 다 들어가는 자리 가운데 home(x, y) 과 가장 가까운 (x, y).
    다 들어가지 않으면 None, home 이 이미 안쪽이면 home 그대로."""
    left, top, right, bottom = rect
    x0, y0, x1, y1 = left + margin, top + margin, right - margin - size[0], bottom - margin - size[1]
    if x1 < x0 or y1 < y0:
        return None
    return min(max(int(home[0]), x0), x1), min(max(int(home[1]), y0), y1)


def can_cover(hwnd):
    """그 창이 뒤에 놓인 창을 가려 줄 수 있는지: 보이고, 작게 접히지 않았고, 바탕 화면·작업 표시줄이 아니고,
    비쳐 보일 수 있는 창(겹쳐 그리는 창·눌러도 통과하는 창 — 화면에 그리는 도구 등)이 아님."""
    if not hwnd or not winui.is_window(hwnd) or not winui.is_visible(hwnd):
        return False
    if winui.class_name(hwnd) in winui.NO_PIN_CLASSES or winui.user32.IsIconic(hwnd):
        return False
    return not winui.user32.GetWindowLongW(hwnd, winui.GWL_EXSTYLE) & (WS_EX_LAYERED | WS_EX_TRANSPARENT)


class Spots:
    """coolwin.WinUI 에 섞어 쓰는 '창 둘 자리' 고르기. foreground()·focus_before 는 WinUI 것을 씀."""

    focus_before = None
    spot_notes = None   # 이번 쪽지에서 닫기 직전 창을 어디에 두었는지 (기록용: 창 종류 + 가려짐·뒤로·그대로, 내용 없음)

    def work_windows(self):
        """선생님이 쓰는 창 후보 (가까운 것부터): 지금 입력 자리를 가진 창, 쪽지를 열기 전에 쓰던 창, 그리고 그 주인 창들
        (작은 대화상자를 쓰는 중이면 그 뒤의 큰 창). 쿨메신저 창과 가려 주지 못하는 창(can_cover)은 뺌."""
        cool = set(winui.top_windows(EXE, visible_only=False))
        out = []
        for h in (self.foreground(), self.focus_before):
            for _ in range(4):
                if not h or h in cool or h in out:
                    break
                if can_cover(h):
                    out.append(h)
                h = winui.owner(h)
        return out

    def leave_spot(self, window, home, what="창"):
        """window(이 앱이 화면 밖에 두었던 쿨메신저 창)를 닫기 직전에 둘 자리 (x, y). home 은 그 창이 처음 뜬 제자리.
        쓰던 창에 다 가려지는 자리를 고르고(위 1~3), 못 고르면 home. 어느 쪽이었는지 spot_notes 에 한 낱말로 남김
        (가려짐 = 제자리가 이미 가려짐, 뒤로 = 쓰던 창 뒤로 옮김, 그대로 = 가려 줄 창이 없어 제자리)."""
        home, spot, why = (int(home[0]), int(home[1])), None, "쓰던 창 모름"
        try:
            left, top, right, bottom = winui.rect(window)
            wins = self.work_windows()
            spots = [s for s in (inside(winui.rect(h), (right - left, bottom - top), home) for h in wins) if s]
            spot = home if home in spots else (spots[0] if spots else None)
            why = "쓰던 창이 작음" if wins else why
        except Exception:   # 못 고르면 예전처럼 제자리
            spot, why = None, "창을 못 읽음"
        if isinstance(self.spot_notes, list):   # 그대로일 때는 까닭도 (학교 PC 기록만 보고 알 수 있게)
            self.spot_notes.append(f"{what} " + ("가려짐" if spot == home else "뒤로" if spot else f"그대로({why})"))
        return spot or home

    def spot_summary(self):
        """기록에 붙일 한 줄 — '창 자리(모니터 2대) 파일 창 뒤로·파일 창 가려짐 ×2·쓰기 창 가려짐'. 되돌린 창이 없으면 ''.
        다음 쪽지에서 '뒤로' 가 '가려짐' 으로 바뀌면 그 창은 닫힌 자리를 기억하는 것 (학교 PC 기록으로 확인)."""
        notes = self.spot_notes if isinstance(self.spot_notes, list) else []
        if not notes:
            return ""
        try:
            count = int(winui.user32.GetSystemMetrics(SM_CMONITORS))
        except Exception:
            count = 0
        words = [f"{n} ×{notes.count(n)}" if notes.count(n) > 1 else n for n in dict.fromkeys(notes)]
        return f"창 자리{f'(모니터 {count}대)' if count else ''} " + "·".join(words)

    def _tuck(self, window, focus):
        """막 뜬 창(파일 고르는 창)을 화면 밖으로 옮기고 입력 자리를 쓰던 창(focus)에 돌려줌. 제자리 (x, y), 안 옮겼으면 None.
        선생님 12-09 "전송할 때 계속 메신저가 앞으로 나와, 그때 움직이면 전송 실패": 쓰기 창은 화면 밖인데 이 창만 앞에 떴음."""
        if not HIDE_COMPOSE["on"]:
            return None
        try:
            left, top, _, _ = winui.rect(window)
            if not winui.move_to(window, *winui.off_screen_spot(window)):
                return None
            if focus:
                winui.give_focus_back(focus, window)
            return left, top
        except Exception:   # 못 옮겨도 하던 일은 그대로 (창이 보일 뿐)
            return None

    def _untuck(self, window, home):
        """화면 밖으로 옮긴 창을 닫기 전에 화면 안(다른 창들 뒤, 쓰던 창에 가려지는 자리)으로 — 윈도우가 화면 밖 자리를
        기억하지 않게."""
        if home:
            try:
                winui.move_behind(window, *self.leave_spot(window, home, "파일 창"))
            except Exception:
                pass
