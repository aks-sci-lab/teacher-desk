"""쿨메신저 메신저 기능 점검 (0.6.115, 메신저 개편 0단계) — 쪽지를 보내지 않습니다.

학교 PC 에서:  py -X utf8 tools\\cool_diag.py 메신저     (또는 py -X utf8 tools\\cool_probe.py)
묻지 않고:     py -X utf8 tools\\cool_diag.py 메신저 --auto   (선생님이 맡긴 원격 점검용. 받는 사람은 조직도 첫 두 사람,
               '보이나요?' 대신 앱이 다시 읽어 확인. 이때도 [보내기]는 누르지 않음)

앱이 쓸 코드(desk/coolcompose.py)를 그대로 불러 하나씩 해 보고, 된 것·안 된 것만 data\\cool_messenger_probe.json 에 적습니다.
- [보내기]는 절대 누르지 않습니다. 연 쪽지 창은 선생님이 눈으로 본 뒤 Enter 를 치면 [닫기]로 닫습니다.
- 파일에는 이름·제목·쪽지 내용·조직도 글자·파일 이름이 없습니다 (개수·창 종류·번호·예/아니오만).
- (2026-12-04 첫 원격 점검에서 쿨메신저가 꺼진 뒤) 열려 있던 쓰기 창을 못 닫으면 더 누르지 않고 남은 단계를 건너뜀.
  단계마다 쿨메신저가 아직 켜져 있는지 보고, 꺼졌으면 거기서 멈춤. 시작할 때 쿨메신저 창 모양(번호·종류만)을 적어 둠.
  묻지 않는 점검(--auto)은 쪽지 창이 하나라도 열려 있으면 시작하지 않음(선생님이 쓰던 글일 수 있음).
  단, 지난 점검이 남긴 창(제목이 '[점검] 보내지 않는 쪽지')은 먼저 [닫기]로 닫음. 점검이 연 창을 못 닫으면 거기서 멈춤.

해 보는 것
1. 조직도 읽기: 사람 수·단계 수 (접힌 부서 안 사람까지 읽히는지는 선생님이 수를 보고 답함)
2. 나에게 쓰기 창 열기 + 제목·내용 넣기 + 점검용 글 파일 첨부([파일첨부] → 윈도우 '열기' 창)
3. 둘째 받는 사람 넣기: 받는 사람 칸에 이름 + Enter, 그리고 조직도 두 번 클릭이 새 창을 여는지
4. 가장 최근 받은 쪽지에 [회신] 창 열기 (그 쪽지는 쿨메신저에서 '읽음'이 됨)
5. 그 쪽지를 메시지관리함에서 골라 앞으로 띄우기, 줄을 두 번 눌러 쪽지 창이 따로 열리는지
"""

import json
import os
import sys
import time
from collections import Counter
from datetime import datetime
from pathlib import Path

ROOT = Path(os.environ.get("DESK_ROOT") or Path(__file__).resolve().parent.parent)
if not (ROOT / "desk").is_dir() and (ROOT / "teacher-desk" / "desk").is_dir():
    ROOT = ROOT / "teacher-desk"   # 'TeacherDesk 베타테스트' 처럼 윗폴더를 넣은 경우
sys.path.insert(0, str(ROOT))

from desk import VERSION, coolcompose, coolfetch, coolmsg, coolsend, winui, winweb  # noqa: E402
from desk.coolwin import EXE, SendError  # noqa: E402

OUT_NAME = "cool_messenger_probe.json"
OPEN_NAME = "cool_probe_open.json"   # 점검이 열었는데 못 닫은 창 번호 (다음 점검이 먼저 닫음)
CANCEL_ID = 5026                     # 쿨메신저 확인 창의 [취소] (학교 PC 2026-12-04)
TEST_NAME = "업무데스크_첨부점검.txt"
TITLE = "[점검] 보내지 않는 쪽지"
BODY = "업무 데스크 점검용 쪽지입니다. 보내지 않고 닫습니다."


class ProbeUI(coolcompose.ComposeUI):
    """점검에만 쓰는 조작 (앱은 쓰지 않음). 시험에서는 같은 메서드를 가진 가짜로 바꿔 끼움."""

    def tree_depths(self, main):
        tree = winui.item(main, self.ids["tree"])
        return Counter(d for _, _, d in winui.tree_items(tree))

    def title_text(self, compose):
        return winui.text(winui.item(compose, self.ids["title"]))

    def controls(self, window):
        """[(번호, 종류)] — 글자 없이."""
        return sorted({(winui.ctrl_id(c), winui.class_name(c)) for c in winui.children(window) if winui.is_visible(c)})

    def tops(self):
        return set(winui.top_windows(EXE))

    def kinds(self, handles):
        return sorted(winui.class_name(h) for h in handles)

    def tree_double_click(self, main, handle):
        """쓰기 창이 열린 채 조직도 사람을 두 번 클릭 (받는 사람이 더해지는지, 새 창이 열리는지 보려고)."""
        tree = winui.item(main, self.ids["tree"])
        pt = winui.tree_item_point(tree, handle)
        return bool(pt) and winui.tree_hit_point(tree, pt, handle) and winui.post_click(tree, *pt, double=True)

    def open_row(self, manager, i):
        lv = winui.item(manager, self.ids["list"])
        pt = winui.list_item_point(lv, i) if lv else None
        return bool(pt) and winui.post_click(lv, *pt, double=True)

    def window_shapes(self):
        """보이는 쿨메신저 창마다 어떤 번호가 있는지 (글자 없이). 쓰기 창을 잘못 알아보는지 보려고."""
        ids, out = self.ids, []
        for h in winui.top_windows(EXE):
            def has(cid, only_visible=False):
                c = winui.item(h, cid)
                return bool(c) and (not only_visible or winui.is_visible(c))
            out.append({"class": winui.class_name(h), "compose": self.is_compose(h),
                        "send": has(ids["send"]), "send_visible": has(ids["send"], True),
                        "close_visible": has(ids["close"], True), "title": has(ids["title"]),
                        "tree": has(ids["tree"]), "list": has(ids["list"])})
        return out[:20]

    def body_widgets(self, compose):
        return sum(1 for h in winui.children(compose)
                   if winui.class_name(h) == self.profile().body_class and winui.is_visible(h))

    def web_outline(self, compose):
        body = next((h for h in winui.children(compose)
                     if winui.class_name(h) == self.profile().body_class and winui.is_visible(h)), None)
        if not body:
            return None
        parent = winui.user32.GetParent(body)
        return {"body": winweb.web_outline(body), "parent": winweb.web_outline(parent) if parent else None,
                "foreground": winui.foreground() == compose}

    def close_with_report(self, h):
        """[닫기]를 눌러 보고 그 모습을 적음: 쓰기 창이 켜져 있었는지, 주인으로 둔 창 종류, 새로 뜬 창(확인 창인지)."""
        from desk.coolwin import CONFIRM_OK
        info = {"enabled": bool(winui.user32.IsWindowEnabled(h)), "busy": self.compose_busy(h),
                "owned": sorted(winui.class_name(o) for o in winui.top_windows(EXE) if o != h and winui.owner(o) == h)[:5]}
        before = self.tops()
        info["closed"] = self.close_compose(h)
        info["new"] = [self._dialog_shape(n, h, CONFIRM_OK) for n in list(self.tops() - before)[:5]]
        return info

    def finish_own_window(self, h):
        """점검이 연 쓰기 창 닫기. 그 창 위에 대화상자(닫기 확인·이름 고르기 등)가 걸려 있으면 모양을 적고
        [확인] 5025 가 있으면 그것을, 없으면 [취소](5026·2)를, 그것도 없으면 창 닫기 신호를 보냄.
        점검은 [보내기]를 누르지 않으므로 이 창에 뜬 대화상자에서 [확인]을 눌러도 쪽지가 나가지 않음."""
        from desk.coolwin import CONFIRM_OK
        dialogs = [o for o in winui.top_windows(EXE)
                   if o != h and winui.owner(o) == h and winui.class_name(o) == "#32770"][:3]
        info = {"dialogs": [self._dialog_shape(d, h, CONFIRM_OK) for d in dialogs]}
        for d in dialogs:
            button = next((winui.item(d, cid) for cid in (CONFIRM_OK, CANCEL_ID, 2) if winui.item(d, cid)), None)
            if button:
                winui.post_button(d, button)
            else:
                winui.close_window(d)
        if dialogs and self._wait_gone(h, 3):
            info["closed"] = True
            return info
        if dialogs:
            time.sleep(0.5)
        info.update(self.close_with_report(h))
        return info

    def _dialog_shape(self, n, compose, ok_id):
        """[닫기] 뒤 새로 뜬 창의 모양. 대화상자면 단추·안내 글(쿨메신저 화면 문구, 40자까지)도 적음 — 쪽지 내용은 아님."""
        out = {"class": winui.class_name(n), "ok_button": bool(winui.item(n, ok_id)),
               "asks_close": self._asks_close(n, compose), "owner_is_compose": winui.owner(n) == compose}
        if out["class"] == "#32770":
            out["title"] = winui.text(n)[:40]
            out["controls"] = [[winui.ctrl_id(c), winui.class_name(c), winui.is_visible(c), winui.text(c)[:40]]
                               for c in winui.children(n)[:15]]
        return out

    def close_other(self, h):
        """쪽지 보기 창 등 쓰는 글이 없는 창 닫기 (쓰기 창이면 [닫기])."""
        if winui.item(h, self.ids["send"]):
            return self.close_compose(h)
        winui.close_window(h)
        return self._wait_gone(h, 3)


def ask(prompt):
    try:
        return input(prompt).strip()
    except EOFError:
        return ""


class Probe:
    def __init__(self, ui=None, root=ROOT, ask=ask, say=print, wait=1.0, auto=False):
        self.ui = ui or ProbeUI()
        self.auto = auto
        self.root, self.ask, self.say, self.wait = Path(root), ask, say, wait
        self.me = self.other = self.memo = None
        self.pre_managers = set()
        self.step_before = set()   # 단계 시작 때 열려 있던 쓰기 창 (정리할 때 이것은 다시 누르지 않음)
        self.leftover = set()      # 점검이 열었는데 닫지 못한 쓰기 창
        self.halt = None           # 남은 단계를 건너뛰는 까닭
        self.result = {"tool": "cool_diag 메신저", "auto": auto, "made": datetime.now().strftime("%Y-%m-%d %H:%M"),
                       "desk_version": VERSION, "steps": {}}

    # ---- 공통 ----
    def step(self, key, title, fn):
        self.say(f"\n[{title}]")
        if self.halt:
            return self._skip(key, self.halt)
        try:
            self.step_before = set(self.ui.compose_windows())
        except Exception:
            self.step_before = set()
        teacher = self.step_before - self.leftover   # 점검이 못 닫은 창(leftover)이 아닌 창 = 선생님이 연 창
        if self.auto and teacher:
            self.halt = "점검 중에 선생님 쪽지 창이 열려 멈춤"
            return self._skip(key, self.halt)
        winweb.WEB_IA2, winweb.WEB_WAKE = "안 함", ""
        try:
            info = fn() or {}
            info.setdefault("ok", True)
        except SendError as e:   # 쉬운 말 까닭 (이름·내용 없음)
            info = {"ok": False, "stop": str(e)[:200]}
        except Exception as e:   # 예상 못 한 오류는 종류만
            info = {"ok": False, "error": type(e).__name__}
        if winweb.WEB_IA2 != "안 함":   # 크롬에 접근성 켜기를 요청했으면 그 결과 (0.6.115 7차 뒤)
            info["web_ia2"] = winweb.WEB_IA2
        if winweb.WEB_WAKE:   # 접근성 묻기 신호를 보낸 창 종류들 (8차 뒤)
            info["web_wake"] = winweb.WEB_WAKE
        if "본문" in (info.get("stop") or ""):
            info["web_error"] = winweb.WEB_ERROR
            info["body_widgets"] = self._body_widgets()
            info["web_outline"] = self._web_outline()
        closing = self.tidy()
        if closing:
            info["closing"] = closing
        try:
            left = set(self.ui.compose_windows()) - teacher
        except Exception:
            left = set()
        if left:   # 점검이 연 창을 닫지 못함 → 더 누르지 않음
            self.leftover |= left
            info["left_open"] = len(left)
            self.halt = "점검이 연 쪽지 창을 닫지 못해 멈춤"
        if "닫지 못했습니다" in (info.get("stop") or ""):
            self.halt = "열려 있던 쪽지 창을 닫지 못해 더 누르지 않고 멈춤"
        try:
            self.ui.main_window()
        except Exception:   # 쿨메신저가 꺼졌거나 로그인 화면 → 더 하지 않음
            info["coolmessenger_gone"] = True
            self.halt = "쿨메신저가 꺼져 멈춤"
        self.result["steps"][key] = info
        self.say("  " + ("✅ 됨" if info["ok"] else "❌ " + (info.get("stop") or info.get("error") or "안 됨"))
                 + (f" — {info['skip']}" if info.get("skip") else ""))
        if info.get("left_open"):
            self.say("  ⚠ 점검이 연 쪽지 창이 PC 에 남아 있습니다. [보내기]를 누르지 말고 [닫기]로 닫아 주세요.")
        return info

    def _skip(self, key, why):
        self.result["steps"][key] = {"ok": False, "skip": why}
        self.say(f"  ⏭ 건너뜀 — {why}")
        return self.result["steps"][key]

    def _web_outline(self):
        """본문 칸을 못 잡았을 때 크롬 접근성 나무 모양 (역할 번호·자식 수·문서 주소만)."""
        try:
            new = [h for h in self.ui.compose_windows() if h not in self.step_before]
            return self.ui.web_outline(new[0]) if new else None
        except Exception as e:
            return type(e).__name__

    def _body_widgets(self):
        """이번 단계에 열린 쓰기 창의 보이는 본문(크롬) 칸 수."""
        try:
            new = [h for h in self.ui.compose_windows() if h not in self.step_before]
            return self.ui.body_widgets(new[0]) if new else None
        except Exception:
            return None

    def yes(self, prompt):
        if self.auto:   # 묻지 않는 점검: 해 보기는 함
            self.say(prompt + " → 자동(예)")
            return True
        return self.ask(prompt + " (y/n): ").lower().startswith("y")

    def seen(self, info, auto_ok):
        """선생님 답이 있으면 그것, 묻지 않는 점검이면 앱이 다시 읽어 본 결과."""
        return info["teacher_saw"] if info.get("teacher_saw") is not None else bool(auto_ok)

    def look(self, what):
        """선생님이 쿨메신저 창을 보고 답함 (묻지 않는 점검이면 None). 창은 보내지 않고 닫음."""
        if self.auto:
            return None
        return self.yes(f"  쿨메신저 쪽지 창에 {what} 보이나요? 확인 뒤 답하면 [보내기] 없이 닫습니다.")

    def tidy(self):
        """이번 단계에서 열린 쓰기 창은 [닫기]로 (보내지 않음), 점검 중에 열린 메시지관리함도 닫음 (먼저 열려 있던 것은 그대로).
        단계 시작 때 이미 있던 창은 fill 이 한 번 닫아 보므로 여기서 또 누르지 않음. 쓰기 창을 닫은 모습을 돌려줌(글자 없음)."""
        report = []
        try:
            for h in self.ui.compose_windows():
                if h not in self.step_before:
                    report.append(self.ui.finish_own_window(h))
            for h in self.ui.managers():
                if h not in self.pre_managers:
                    self.ui.close_manager(h)
        except Exception as e:   # 정리하다 멈춰도 점검 결과는 남김
            report.append({"error": type(e).__name__})
        return report

    def pick(self, prompt, skip=None):
        """이름을 물어 조직도에서 한 사람 (동명이인이면 몇 번째인지 물음). 이름은 파일에 적지 않음.
        묻지 않는 점검이면 조직도에서 skip 이 아닌 첫 사람 (이름은 화면에도 쓰지 않음)."""
        if self.auto:
            for _, label, dept in self.ui.people(self.ui.main_window()):
                if not skip or label != skip["label"] or dept != skip["dept"]:
                    return {"label": label, "dept": dept, "name": coolsend.label_name(label)}
            return None
        name = self.ask(prompt)
        if not name:
            return None
        found = coolsend.find_people(name, self.ui)
        if not found:
            raise SendError("조직도에서 그 이름을 찾지 못했습니다.")
        if len(found) > 1:
            for k, p in enumerate(found, 1):
                self.say(f"  {k}. {p['dept']} {p['label']}")
            k = self.ask("  몇 번인가요? ")
            if not k.isdigit() or not 1 <= int(k) <= len(found):
                raise SendError("번호를 고르지 않아 건너뜁니다.")
            return found[int(k) - 1]
        return found[0]

    def test_file(self):
        folder = self.root / "data" / "cool_probe"
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / TEST_NAME
        path.write_text("업무 데스크 쿨메신저 첨부 점검용 파일입니다. 보내지 않습니다.\n", encoding="utf-8")
        return path

    # ---- 단계 ----
    def s_tree(self):
        main = self.ui.main_window()
        prof = self.ui.preflight(main)
        people = self.ui.people(main)
        depths = self.ui.tree_depths(main)
        self.say(f"  조직도에서 사람 {len(people)}명, 단계 {len(depths)}개를 읽었습니다.")
        return {"version_status": prof.status, "people": len(people), "items": sum(depths.values()),
                "depths": {str(k): v for k, v in sorted(depths.items())},
                "paren_form": sum(1 for _, label, _ in people if label.startswith("(")),
                "teacher_says_count_ok": None if self.auto else self.yes("  이 사람 수가 학교 교직원 수와 비슷한가요?")}

    def s_compose(self):
        self.me = self.pick("  본인 이름을 입력해 주세요 (조직도에서 찾기만, 파일에 적지 않음): ")
        if not self.me:
            return {"ok": False, "skip": "이름을 넣지 않아 건너뜀"}
        path = self.test_file()
        got = coolcompose.fill(coolcompose.Draft(people=[self.me], title=TITLE, body=BODY), ui=self.ui, send=False)
        compose = got["window"]
        info = {"opened": True, "title_ok": self.ui.title_text(compose) == TITLE}
        before = self.ui.controls(compose)
        try:
            self.ui.attach_file(compose, path)
            info["attach_dialog_closed_by"] = self.ui.attach_method
            names = self.ui.attached_names(compose)
            info["attach_list_readable"] = names is not None
            info["attach_name_seen"] = bool(names) and TEST_NAME in names
        except SendError as e:
            info["attach_stop"] = str(e)[:200]
        after = self.ui.controls(compose)
        info["new_controls"] = [list(c) for c in after if c not in before][:20]
        info["teacher_saw"] = self.look("받는 사람(본인)·제목·내용·첨부 파일이")
        info["ok"] = bool(info.get("attach_dialog_closed_by")) and self.seen(
            info, info["title_ok"] and (info.get("attach_name_seen") or info.get("attach_list_readable") is False))
        return info

    def s_second(self):
        if not self.me:
            return {"ok": False, "skip": "2번(본인 찾기)이 안 되어 건너뜀"}
        self.other = self.pick("  같이 넣어 볼 다른 선생님 이름 (보내지 않음, 건너뛰려면 Enter): ", skip=self.me)
        if not self.other:
            return {"ok": False, "skip": "이름을 넣지 않아 건너뜀"}
        info = {}
        draft = coolcompose.Draft(people=[self.me, self.other], title=TITLE)
        try:   # 앱이 쓸 길: 받는 사람 칸에 이름 + Enter
            got = coolcompose.fill(draft, ui=self.ui, send=False)
            info["typed_name"] = True
            info["chips"] = len(self.ui.recipients(got["window"]))
            info["teacher_saw"] = self.look("받는 사람 두 명이")
        except SendError as e:
            info["typed_name"] = False
            info["typed_stop"] = str(e)[:200]
            info["popup_kinds"] = self.ui.kinds(self.ui.tops() - set(self.ui.compose_windows()))[:10]
        info["typed_closing"] = self.tidy()   # 이름 넣기 뒤 뜬 대화상자 모양도 여기 적힘
        # 다른 길: 쓰기 창이 열린 채 조직도 두 번 클릭
        try:
            got = coolcompose.fill(coolcompose.Draft(people=[self.me], title=TITLE), ui=self.ui, send=False)
        except SendError as e:
            info["tree_stop"] = str(e)[:200]
            info["ok"] = bool(info.get("typed_name")) and self.seen(info, info.get("chips") == 2)
            return info
        compose, main = got["window"], self.ui.main_window()
        handle = next(h for h, label, dept in self.ui.people(main)
                      if label == self.other["label"] and dept == self.other["dept"])
        before = set(self.ui.compose_windows())
        info["tree_click_sent"] = bool(self.ui.tree_double_click(main, handle))
        time.sleep(self.wait * 3)
        info["tree_new_windows"] = len(set(self.ui.compose_windows()) - before)
        info["tree_chips_in_first"] = len(self.ui.recipients(compose))
        info["ok"] = (bool(info.get("typed_name")) and self.seen(info, info.get("chips") == 2)) or info["tree_chips_in_first"] == 2
        return info

    def s_reply(self):
        if not self.yes("  가장 최근 받은 쪽지에 [회신] 창을 열어 봅니다 (보내지 않음, 그 쪽지는 쿨메신저에서 '읽음'이 됨). 할까요?"):
            return {"ok": False, "skip": "선생님이 건너뜀"}
        main = self.ui.main_window()
        _, rows = coolfetch.inbox_rows(self.ui, main)   # 비어 있으면 관리함을 닫고 한 번 더 (8차 점검)
        when = coolmsg.parse_when(rows[0][2])
        if not when:
            raise SendError("메시지관리함 날짜 모양을 읽지 못했습니다.")
        self.memo = {"title": rows[0][1], "received_at": when.strftime("%Y-%m-%d %H:%M:%S"), "sender": rows[0][0]}
        got = coolcompose.fill(coolcompose.Draft(reply_to=self.memo), ui=self.ui, send=False)
        compose = got["window"]
        info = {"reply_window": not got["notes"], "title_starts_re": self.ui.title_text(compose).upper().startswith("RE"),
                "chips": len(self.ui.recipients(compose)), "has_attach_button": True}
        try:
            self.ui.extra_button(compose, "attach")
        except SendError:
            info["has_attach_button"] = False
        info["teacher_saw"] = self.look("보낸 분이 받는 사람으로, 제목이 'RE:' 로")
        info["ok"] = info["reply_window"] and self.seen(info, info["chips"] >= 1)   # 제목은 fill 이 'RE: …'로 넣음(기록만)
        return info

    def s_show(self):
        if not self.memo:
            return {"ok": False, "skip": "4번(회신)을 건너뛰어 고를 쪽지가 없음"}
        main = self.ui.main_window()
        info = {"front": bool(self.ui.show_memo(main, self.memo["title"], self.memo["received_at"], self.memo["sender"]))}
        manager, i = self.ui.find_row(main, self.memo["title"], self.memo["received_at"], self.memo["sender"])
        before = self.ui.tops()
        info["row_double_click_sent"] = bool(self.ui.open_row(manager, i))
        time.sleep(self.wait * 2)
        new = self.ui.tops() - before
        info["row_new_windows"] = self.ui.kinds(new)[:5]
        info["teacher_saw"] = None if self.auto else self.yes(
            "  메시지관리함이 앞에 뜨고 그 쪽지가 골라져 있나요(따로 쪽지 창이 떴으면 그것도 y)?")
        for h in new:
            self.ui.close_other(h)
        info["ok"] = self.seen(info, info["front"] or info["row_new_windows"])
        return info

    def _load_open(self):
        try:
            return set(json.loads((self.root / "data" / OPEN_NAME).read_text(encoding="utf-8")))
        except (OSError, ValueError, TypeError):
            return set()

    def _save_open(self):
        path = self.root / "data" / OPEN_NAME
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            still = [h for h in self.ui.compose_windows() if h in self.leftover]
        except Exception:
            still = sorted(self.leftover)
        path.write_text(json.dumps(sorted(int(h) for h in still)), encoding="utf-8")

    def _save(self):
        path = self.root / "data" / OUT_NAME
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.result, ensure_ascii=False, indent=1), encoding="utf-8")
        return path

    def run(self):
        self.say("쿨메신저 메신저 기능 점검 — 쪽지를 보내지 않습니다. 열린 창은 확인 뒤 [닫기]로 닫습니다.")
        if not self.yes("시작하면 지금 열려 있는 쿨메신저 쪽지 쓰기 창은 닫힙니다(쓰던 글은 버려짐). 계속할까요?"):
            self.say("그만두었습니다. 바뀐 것은 없습니다.")
            return 1
        try:   # 지난 점검이 남긴 창(제목이 점검용 그대로)만 먼저 닫음. 선생님 창은 건드리지 않음
            saved = self._load_open()
            old = [h for h in self.ui.compose_windows() if h in saved or self.ui.title_text(h) == TITLE]
            if old:
                self.step_before = set()
                self.result["closed_old_probe_windows"] = [self.ui.finish_own_window(h) for h in old]
        except Exception as e:
            self.result["closed_old_probe_windows"] = type(e).__name__
        if self.auto and self.ui.compose_windows():   # 선생님이 쓰던 쪽지일 수 있음 → 묻지 않는 점검은 시작하지 않음
            self.result["stopped"] = "쿨메신저 쪽지 창이 열려 있어 시작하지 않음"
            self.say("쿨메신저 쪽지 창이 열려 있어 점검을 시작하지 않았습니다(쓰던 글일 수 있음). 쪽지 창을 모두 닫은 뒤 다시 실행해 주세요.")
            self._save()
            return 1
        self.pre_managers = set(self.ui.managers())
        try:
            self.result["windows_at_start"] = self.ui.window_shapes()
        except Exception as e:   # 기록만 못 함
            self.result["windows_at_start"] = type(e).__name__
        self.step("tree", "1/5 조직도 읽기", self.s_tree)
        self.step("compose", "2/5 나에게 쓰기 창 + 제목·내용·첨부", self.s_compose)
        self.step("second", "3/5 둘째 받는 사람 넣기", self.s_second)
        self.step("reply", "4/5 받은 쪽지에 [회신] 창", self.s_reply)
        self.step("show", "5/5 받은 쪽지 골라 띄우기", self.s_show)
        path = self._save()
        self._save_open()
        ok = sum(1 for s in self.result["steps"].values() if s.get("ok"))
        self.say(f"\n{ok}/5 단계가 됐습니다. 저장: {path}")
        self.say("이 파일에는 이름·제목·쪽지 내용이 없습니다. 이 파일을 개발 쪽(텔레그램 또는 채팅)에 보내 주세요.")
        return 0


def main(argv=None):
    winui.need_windows()
    args = sys.argv[1:] if argv is None else argv
    return Probe(auto="--auto" in args).run()


if __name__ == "__main__":
    sys.exit(main())
