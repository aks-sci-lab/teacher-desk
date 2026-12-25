"""텔레그램 봇: 메뉴(아래 단추 판·☰ 메뉴·'/' 명령)와 명령 나누기·사용 기록 보내기.

읽기 글은 reads.py, AI 질문은 askai.py, 자료 원문·파일은 itemsend.py 에 나눠 두고 MenuMixin 이 함께 물려받음
(600줄을 넘어 나눔, 텔레그램 개편 T5 앞). Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수
from .askai import AskMixin
from .itemsend import ItemSendMixin
from .reads import ReadsMixin


class MenuMixin(ReadsMixin, AskMixin, ItemSendMixin):
    @staticmethod
    def plain_command(text, head, words, cmd):
        """인자 없는 명령은 그 낱말 그대로(또는 공손한 꼬리만)일 때만. '/today' 처럼 슬래시는 항상 명령."""
        if head.startswith("/") or text in COMMANDS:
            return True
        tails = POLITE_TAILS | COMMAND_TAILS.get(cmd, set())
        return all(w.strip("?!.~") in tails for w in words[1:])

    @staticmethod
    def arg_command_fits(arg_cmd, head, args):
        """뒤따르는 말이 그 명령에 맞는 모양일 때만 명령 ('결석 인원 알려줘' 는 검색·질문으로)."""
        if head.startswith("/") or not args:
            return True
        if arg_cmd in ("early", "out"):
            return bool(P_ARG_NUMBER.match(args[0])) and not P_ASKING.search(" ".join(args))
        if arg_cmd == "attach":   # '첨부 파일 어디 있어?' 는 검색·질문으로
            return args[0].rstrip("번").isdigit() and len(args) == 1
        if arg_cmd == "absence":
            joined = " ".join(args)
            return bool(absence.P_DATE.search(joined)) or any(
                re.search(rf"(?<!\S){w}(?!\S)", joined) for w in absence.TYPE_WORDS)
        return True

    def send_menu(self, cid, full=False):
        if full:
            self.send(HELP, cid, keyboard=True)
            return HELP
        # 아래 단추 판을 새것으로 바꾸고(예전 2줄 판이 남아 있을 수 있음), 같은 묶음의 인라인 메뉴를 한 번 더
        self.send("📋 업무 데스크 — 아래 단추를 눌러 고르세요.", cid, keyboard=True)
        text, buttons = self.main_menu()
        self.send(text, cid, buttons)
        return text

    # ---- 메뉴 단추 (0.5.78: 웹 화면 메뉴와 같은 묶음, 하위 메뉴는 같은 메시지를 고쳐 보여 줌) ----
    @staticmethod
    def menu_rows(rows):
        return [[{"text": label, "callback_data": f"mn:{action}"} for label, action in row] for row in rows]

    def main_menu(self):
        return "☰ 메뉴 — 묶음을 누르면 그 안의 단추가 나옵니다.", self.menu_rows(MAIN_MENU)

    def group_menu(self, name):
        title, rows = SUBMENUS[name]
        hint = GROUP_HINT.get(name)
        return title + (f"\n{hint}" if hint else ""), self.menu_rows(rows) + [[{"text": "← 메뉴", "callback_data": "mn:home"}]]

    def menu_button(self, cid, action, message_id):
        """인라인 메뉴 단추. 정해 둔 이름만 받고, 나머지는 무시."""
        if action == "home":
            return self.show(cid, message_id, *self.main_menu())
        if action.startswith("g:") and action[2:] in SUBMENUS:
            return self.show(cid, message_id, *self.group_menu(action[2:]))
        if action.startswith("unread:") and action[7:].isdigit():
            return self.send_unread(cid, int(action[7:]))
        if action in ("week:0", "week:1"):
            return self.send_week(cid, nxt=action == "week:1", message_id=message_id)
        text = MENU_ACTIONS.get(action) or (action if action in MENU_MORE else None)
        if not text:
            return None
        return self.handle_update({"message": {"chat": {"id": cid, "type": "private"}, "text": text}})

    def menu_command(self, cid, cmd):
        if cmd.startswith("g-"):
            text, buttons = self.group_menu(cmd[2:])
            self.send(text, cid, buttons)
            return text
        if cmd == "week":
            return self.send_week(cid)
        if cmd == "unread":
            return self.send_unread(cid, 0)
        if cmd == "tomorrow":
            return self.reply(cid, self.lessons_text("내일"))
        if cmd == "myclass":
            grade, no = str(self.config["grade"] or "").strip(), str(self.config["class_no"] or "").strip()
            if not (grade.isdigit() and no.isdigit()):
                return self.reply(cid, "담임 학급이 설정에 없습니다. 업무 데스크 ⚙ 설정 → 학교와 우리 반에서 학년·반을 넣거나 '2-3 시간표'처럼 보내세요.")
            return self.timetable_command(cid, "class_day", {"cls": f"{grade}-{no}", "text": "오늘"})
        if cmd == "stats":
            return self.reply(cid, self.month_stats_text())
        if cmd == "ai-dialog":
            return self.begin_dialog(cid, "general")
        if cmd == "cool-hub":
            return self.send_cool_list(cid)
        if cmd == "cool-memo":
            return self.begin_dialog(cid, "coolmemo")
        if cmd == "free-dialog":
            return self.begin_dialog(cid, "freenames")
        return None

    def run_arg(self, cid, cmd, args):
        if cmd == "general":
            if not args:
                return self.begin_dialog(cid, "general")
            return self.offer_general(cid, " ".join(args))
        if cmd == "absence":
            if not args:
                return self.begin_dialog(cid, "absence")
            return self.create_absence(cid, " ".join(args))
        if cmd == "search":
            if not args:
                return self.begin_dialog(cid, "search")
            return self.send_search(cid, " ".join(args))
        if cmd == "lessons":
            return self.reply(cid, self.lessons_text(" ".join(args)))
        if cmd == "attach" and not args:
            return self.send_cool_list(cid)   # '첨부' 만: 최근 쪽지 목록에서 번호를 고르게 (0.6.10)
        if cmd in ("text", "file", "attach", "pdf"):
            if not args or not args[0].isdigit():
                word = {"text": "원문", "file": "파일", "attach": "첨부", "pdf": "PDF"}[cmd]
                return self.reply(cid, f"번호를 함께 보내세요. 예) {word} 2")
            item_id = self.ref_item(int(args[0]))
            if not item_id:
                return self.reply(cid, f"{args[0]}번 자료가 없습니다. 브리핑이나 검색을 먼저 보내세요.")
            if cmd == "text":
                return self.send_original(cid, item_id)
            if cmd == "attach":
                return self.begin_cool_attach(cid, item_id)
            if cmd == "pdf":
                return self.send_item_pdf(cid, item_id)
            return self.send_item_file(cid, item_id)
        return self.start_pass(cid, cmd, args)

    def send_log(self, cid, arg=""):
        """사용 기록 파일을 선생님 채팅으로 (0.6.15). 내용·이름 없이 동작만 담긴 글 파일."""
        if not self.config["usage_log"]:
            return self.reply(cid, "사용 기록 남기기가 꺼져 있습니다. 업무 데스크 ⚙ 설정 → 문제 해결 → 더 보기에서 켜면 그때부터 남습니다.")
        days = 0 if arg == "전체" else 1 if arg == "오늘" else int(arg) if arg.isdigit() else LOG_DAYS
        days = min(days, 31)
        data, n = applog.export_text(VERSION, days, limit=FILE_LIMIT)
        if not n:
            return self.reply(cid, "아직 남은 사용 기록이 없습니다. 업무 데스크를 조금 쓴 뒤 다시 보내 주세요.")
        span = "전체" if not days else "오늘(24시간)" if days == 1 else f"최근 {days}일"
        caption = (f"🧾 업무 데스크 사용 기록 · {span} · {n}줄 · {max(1, len(data) // 1024)}KB\n"
                   "학생 이름·전화번호는 가렸고, 쪽지·공문 내용, 조퇴·외출 사유, 보낸 글 내용은 넣지 않았습니다.\n"
                   "다른 기간: '로그 7'(최근 7일) · '로그 전체'")
        self.send_file(cid, f"teacher-desk-log-{datetime.now():%Y%m%d-%H%M}.txt", data, caption)
        self.db.log(f"텔레그램으로 사용 기록 파일 보냄 ({span}, {n}줄)")
        return caption
