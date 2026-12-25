"""텔레그램 봇: 메뉴·브리핑·검색·수신함 목록·원문 보내기·AI 질문 답.

Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수
from .aitodo import ai_todos


class MenuMixin:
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
                return self.reply(cid, "담임 학급이 설정에 없습니다. 업무 데스크 ⚙ 설정 → 기본 설정에서 학년·반을 넣거나 '2-3 시간표'처럼 보내세요.")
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

    def week_text(self, nxt=False, today=None):
        """주간 계획 (웹 '주간 계획' 과 같은 자료, 읽기만). 오늘·마감·브리핑과 같은 조회 답이라 일정 제목은 가리지 않음 (2026-11-06 결정)."""
        today = today or date.today()
        plan = weekplan.week_plan(self.db, today + timedelta(days=7 if nxt else 0), 7)
        counts = self.config["telegram_detail"] == "counts"
        start, end = date.fromisoformat(plan["start"]), date.fromisoformat(plan["end"])
        lines = [f"🗓 {'다음 주' if nxt else '이번 주'} 계획 {start.month}/{start.day}(월)~{end.month}/{end.day}(일)"]

        def day_lines(col, note):
            d = date.fromisoformat(col["date"])
            out = [f"\n■ {d.month}/{d.day}({WD[d.weekday()]})" + (" · 오늘" if d == today else "") + (f" · {note}" if note else "")]
            out += [f"  🏫 {cut(t, 40)}" for t in col["school"][:3]]
            evs = col["events"]
            if counts:
                if evs or col["todos"]:
                    out.append(f"  일정 {len(evs)}건 · 할 일 {len(col['todos'])}건")
                return out
            out += [f"  {'⏰' if e['kind'] == 'deadline' else '•'}{' ' + e['time'] if e.get('time') else ''} "
                    f"{cut(e.get('item_title') or e['text'], 45)}" for e in evs[:8]]
            if len(evs) > 8:
                out.append(f"  … 그 외 {len(evs) - 8}건")
            out += [f"  ☐ {cut(t['text'], 45)}" for t in col["todos"][:5]]
            return out

        for col in plan["cols"]:
            lines += day_lines(col, f"⚠ {cut(col['check'], 20)}" if col.get("check") else "")
        for col in plan["other"]:
            d = date.fromisoformat(col["date"])
            note = "주말" if d.weekday() >= 5 else ("수업 없음" + (f"({cut(col['reason'], 20)})" if col.get("reason") else ""))
            lines += day_lines(col, note)
        if plan["overdue"] and not counts:
            lines.append(f"\n⚠ 지난 할 일 {len(plan['overdue'])}건")
            lines += [f"  ☐ {cut(t['text'], 45)}" for t in plan["overdue"][:5]]
        if plan["undated"] and not counts:
            lines.append(f"\n꼭 할 일 (날짜 없음) {len(plan['undated'])}건")
            lines += [f"  ☐ {cut(t['text'], 45)}" for t in plan["undated"][:5]]
        if len(lines) == 1:
            lines.append("이 주에는 일정·할 일이 없습니다.")
        return "\n".join(lines)

    def send_week(self, cid, nxt=False, message_id=None):
        text = self.week_text(nxt)
        buttons = [[{"text": "◀ 이번 주" if nxt else "다음 주 ▶", "callback_data": f"mn:week:{0 if nxt else 1}"}],
                   [{"text": "← 메뉴", "callback_data": "mn:home"}]]
        if len(text) <= TEXT_LIMIT:
            return self.show(cid, message_id, text, buttons)
        self.send(text, cid, buttons)
        return text

    def unread_text(self, offset=0):
        """안 읽은 자료 (수신함 '안 읽음'), 제목까지. (글, 단추)"""
        rows = self.db.query("SELECT id, source, received_at, category, title FROM items "
                             "WHERE status = 'new' AND source != 'paste' ORDER BY received_at DESC, id DESC")
        if not rows:
            self.set_refs([])
            return "🆕 안 읽은 자료가 없습니다 👍", None
        detail = self.config["telegram_detail"]
        if detail == "counts":
            self.set_refs([])
            by = {}
            for r in rows:
                name = SOURCE_NAMES.get(r["source"], r["source"])
                by[name] = by.get(name, 0) + 1
            return f"🆕 안 읽은 자료 {len(rows)}건 (" + " · ".join(f"{k} {v}" for k, v in by.items()) + ")", None
        offset = max(0, min(offset, len(rows) - 1))
        page = rows[offset:offset + UNREAD_PAGE]
        ids = [r["id"] for r in rows[:offset + UNREAD_PAGE]][:100]   # '원문 n' 번호가 앞 쪽부터 이어지게
        self.set_refs(ids)
        lines = [f"🆕 안 읽은 자료 {len(rows)}건" + (f" ({offset + 1}~{offset + len(page)})" if len(rows) > UNREAD_PAGE else "")]
        for n, r in enumerate(page, offset + 1):
            lines.append(f"\n{n}. [{SOURCE_NAMES.get(r['source'], r['source'])}] {r['received_at'][5:10].replace('-', '/')} · {r['category']}")
            lines.append(cut(self.mask(r["title"]), 70))
        lines.append("\n읽음 처리는 업무 데스크 수신함에서 합니다. 원문은 단추나 '원문 n'.")
        buttons = self.item_buttons([r["id"] for r in page], ids) or []
        if offset + UNREAD_PAGE < len(rows) and offset + UNREAD_PAGE < 100:
            buttons.append([{"text": f"더보기 ▸ ({len(rows) - offset - UNREAD_PAGE}건 더)",
                             "callback_data": f"mn:unread:{offset + UNREAD_PAGE}"}])
        return "\n".join(lines), buttons

    def cool_list_text(self):
        """최근 쿨메신저 쪽지 (0.6.10 '쪽지'·/cool): 번호를 매겨 '답장 n 내용'·'첨부 n'·'원문 n' 이 바로 되게. (글, 단추)"""
        rows = self.db.query("SELECT id, received_at, title, body FROM items WHERE source = 'cool' "
                             "ORDER BY received_at DESC, id DESC LIMIT ?", (COOL_LIST,))
        ids = [r["id"] for r in rows]
        self.set_refs(ids)
        on = self.config["telegram_cool_send"]
        new = [[{"text": "✉ 새 쪽지 보내기", "callback_data": "mn:memo"}]] if on else []
        if not rows:
            return "💬 받은 쿨메신저 쪽지가 아직 없습니다.", new or None
        lines = [f"💬 최근 쿨메신저 쪽지 {len(rows)}건"]
        for n, r in enumerate(rows, 1):
            who = sender_of(r["body"])
            lines.append(f"\n{n}. {r['received_at'][5:10].replace('-', '/')}" + (f" · {self.mask(who)}" if who else ""))
            lines.append(cut(self.mask(r["title"]), 70))
        lines.append("\n" + ("답장: '답장 2 내용' · 첨부 받기: '첨부 2' · 원문: 단추나 '원문 2'" if on else
                             "원문: 단추나 '원문 2' · 답장·첨부 받기는 업무 데스크 ⚙ 설정 → 텔레그램에서 쿨메신저 보내기를 켜면 됩니다."))
        return "\n".join(lines), (self.item_buttons(ids, ids) or []) + new

    def send_cool_list(self, cid):
        self.dialog = None
        text, buttons = self.cool_list_text()
        self.send(text, cid, buttons)
        return text

    def send_unread(self, cid, offset=0):
        text, buttons = self.unread_text(offset)
        self.send(text, cid, buttons)
        return text

    def month_stats_text(self, today=None):
        """이번 달 출결 통계 — 학급 합계 건수만 (학생 이름·번호·사유는 싣지 않음)."""
        today = today or date.today()
        first = today.replace(day=1)
        last = (first + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        # 웹 '월별 통계'와 같은 셈 (조퇴 = 조퇴증 + 증 없이 출석부에 체크한 조퇴, 0.6.18). 학급 합계만 보냄
        t = register.month_report(self.db, first, last, self.config["grade"])["totals"]
        kinds = " · ".join(f"{k} {v}" for k, v in t["absence_days"].items() if v)
        early = f"🏃 조퇴 {t['early_count']}건" + (f"(증 없이 체크 {t['early_mark']}건 포함)" if t["early_mark"] else "")
        return (f"📊 {today.month}월 출결 (학급 합계, {today.month}/{today.day} 까지 기록)\n"
                f"{early} · 🚶 외출 {t['out_count']}건 · 지각 {t['late_count']}건 · 결과 {t['result_count']}건\n"
                f"📝 결석계 {t['absence_forms']}건 · 결석 {t['total_absence_days']}일" + (f" ({kinds})" if kinds else "")
                + "\n학생별 통계는 업무 데스크 → 출결 → 월별 통계에서 봅니다.")

    def offer_choices(self, cid, text):
        request_id = secrets.token_hex(6)
        self.choice_requests[request_id] = {"chat_id": cid, "text": text}
        while len(self.choice_requests) > 10:
            del self.choice_requests[next(iter(self.choice_requests))]
        options = [
            [("브리핑", "brief"), ("오늘", "today"), ("마감", "deadlines")],
            [("조퇴증 작성", "early"), ("외출증 작성", "out"), ("결석계 작성", "absence")],
            [("이 내용으로 AI 검색", "ai"), ("AI 없이 자료 검색", "search")],
        ]
        if not (str(self.config.get("grade") or "").strip() and str(self.config.get("class_no") or "").strip()):
            del options[1]   # 12-10 점검 부장 정할 것 가: 학년·반이 비면(부장·전담) 조퇴증·외출증·결석계 단추 빼기
        buttons = [[{"text": label, "callback_data": f"choice:{request_id}:{action}"}
                    for label, action in row] for row in options]
        # 12-09 예전엔 40줄 도움말을 통째 붙였음 → 단추와 한 줄 안내만 ('도움말' 로 전체)
        head = f"🔍 '{text.strip()}' — 찾은 자료가 없습니다." if self.wordish(text) else "입력한 내용을 명령어로 알아듣지 못했습니다."
        message = (head + "\n아래 단추를 고르거나, 전체 명령은 '도움말' 을 보내세요."
                   + "\n\nAI 검색은 방금 보낸 내용으로 이 PC의 자료를 찾습니다."
                   + ("" if self.config["ai_enabled"] else "\n현재 AI가 꺼져 있어 검색한 자료만 보여 드립니다."))
        self.send(message, cid, buttons)
        return message

    # ---- 질문에 답하기 (assist) ----
    def ask(self, cid, question):
        if not self.config["ai_enabled"]:
            return self.send_found(cid, question, "(AI 를 켜면 자료를 읽고 답해 드립니다: 업무 데스크 설정 → AI 요약)")
        if self.asking:
            return self.reply(cid, f"앞 질문('{self.asking[:20]}')에 답하는 중입니다. 끝나면 다시 보내 주세요.")
        self.asking = question
        if self.sync:
            return self._ask(cid, question)
        self.send("🤔 자료를 찾아 읽는 중… (잠시 걸립니다)", cid)
        self.background(self._ask, (cid, question), "telegram-ask")
        return None

    def _ask(self, cid, question):
        try:
            text, ids, cited = assist.answer(self.db, self.config, question)
            text = self.mask(text)   # 0.6.50 답의 이름은 되돌려 오므로 텔레그램 '이름 가리기' 설정을 따름
            self.set_refs(ids)
            buttons = self.item_buttons(cited, ids)
            parts = chunks("💬 " + text + ("\n\n[번호] 자료: 아래 단추 또는 '원문 2'·'파일 2'" if ids else ""))
            for i, part in enumerate(parts):
                self.send(part, cid, buttons if i == len(parts) - 1 else None)
            return text
        except ai.AIError as e:
            return self.send_found(cid, question, f"(AI 답을 만들지 못했습니다: {e})")
        except Exception as e:   # 폴링이 멈추지 않게
            applog.exception("telegram", "텔레그램 질문 처리", e)
            self.db.log(f"텔레그램 질문 처리 오류: {type(e).__name__}", "error")
            return self.reply(cid, "답을 만들다가 오류가 났습니다. 잠시 뒤 다시 보내 주세요.")
        finally:
            self.asking = None

    def send_found(self, cid, question, note):
        """AI 없이: 질문에 맞게 찾은 자료·일정을 보여 줌."""
        found = assist.gather(self.db, question)
        ids = [it["id"] for it in found["items"]]
        self.set_refs(ids)
        if not ids and not found["events"]:
            return self.reply(cid, f"'{question[:30]}' 에 맞는 자료를 찾지 못했습니다.\n'도움말' 을 보내면 명령 안내를 볼 수 있습니다.")
        text = self.items_text(found["items"], found["events"], f"🔍 '{question[:30]}'") + "\n\n" + note
        parts = chunks(text)
        buttons = self.item_buttons(ids, ids)
        for i, part in enumerate(parts):
            self.send(part, cid, buttons if i == len(parts) - 1 else None)
        return text

    def item_buttons(self, show_ids, ids):
        """자료마다 [n 원문] [n 파일] 단추 (번호는 ids 안의 순서). 첨부가 있는 쿨메신저 쪽지는 [📎 n 첨부 받기] (0.6.109)."""
        rows = []
        for iid in show_ids[:8]:
            n = ids.index(iid) + 1
            row = [{"text": f"{n} 원문", "callback_data": f"o:{iid}"}]
            fp = self.db.one("SELECT file_path FROM items WHERE id = ?", (iid,))
            if fp and item_file(self.config, fp["file_path"], self.db):
                row.append({"text": f"{n} 원본 파일 받기", "callback_data": f"f:{iid}"})
            if self.pdf_ready(iid):
                row.append({"text": f"📄 {n} PDF", "callback_data": f"pdf:{iid}"})
            elif self.cool_has_files(iid):   # 0.6.109 그림 자동 받기가 기본 꺼짐 → 첨부는 이 단추로 (누르면 쿨메신저에서 읽음)
                row.append({"text": f"📎 {n} 첨부 받기", "callback_data": f"ca:{iid}"})
            if self.has_candidates(iid):
                row.append({"text": f"📅 {n} 일정 등록", "callback_data": f"rg:{iid}"})
            rows.append(row)
        return rows or None

    def has_candidates(self, iid):
        """아직 달력에 안 넣은 일정 후보가 남은 자료인지 (날짜 하나를 골라 넣은 것은 뺌)."""
        st = self.db.one("SELECT registered, (SELECT COUNT(*) FROM events e WHERE e.item_id = items.id AND e.done = 0 AND e.picked = 0) AS n "
                         "FROM items WHERE id = ?", (iid,))
        return bool(st and not st["registered"] and st["n"])

    def register_item(self, cid, item_id):
        """수신함에서 체크하는 것과 같음: 이 자료의 일정을 달력·브리핑에 넣음."""
        it = self.db.one("SELECT id, title, registered FROM items WHERE id = ?", (item_id,))
        if not it:
            return self.reply(cid, "없는 자료입니다.")
        if it["registered"]:
            return self.reply(cid, "이미 달력에 들어 있습니다.")
        self.db.execute("UPDATE items SET registered = 1 WHERE id = ?", (item_id,))
        n = self.db.one("SELECT COUNT(*) AS n FROM events WHERE item_id = ?", (item_id,))["n"]
        return self.reply(cid, f"📅 '{cut(self.mask(it['title']), 30)}' 일정 {n}건을 달력에 넣었습니다. (취소는 업무 데스크 수신함에서 체크를 푸세요)")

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

    def offer_general(self, cid, question):
        try:
            question = providers.validate_question(question)
        except ai.AIError as e:
            return self.reply(cid, str(e))
        provider = self.config["ai_provider"]
        if provider == "browser":
            return self.reply(cid, "브라우저 내장 AI는 앱의 'AI 질문'에서만 실행할 수 있습니다. 텔레그램 일반 질문은 로컬 또는 외부 API를 선택하세요.")
        if provider not in providers.PROVIDERS:
            return self.reply(cid, "앱의 AI 질문 화면에서 사용 방식을 다시 저장하세요.")
        if provider == "local":
            return self.general_ask(cid, question, provider)
        request_id = secrets.token_hex(6)
        self.choice_requests[request_id] = {"chat_id": cid, "text": question, "provider": provider,
                                            "expires": time.monotonic() + DIALOG_TTL}
        while len(self.choice_requests) > 10:
            del self.choice_requests[next(iter(self.choice_requests))]
        cost = ("이 PC 에 로그인한 CLI 의 구독 이용 한도·보관 정책이" if provider in providers.CLI
                else "API 요금·보관 정책이")
        self.send(f"일반 질문을 {providers.label(provider)}로 전송할까요?\n"
                  "수신함 자료는 붙이지 않습니다. 학생 정보·비공개 자료를 입력하지 마세요.\n"
                  f"입력 내용이 외부 회사로 전송되고 {cost} 적용됩니다. 보조 검사는 모든 민감정보를 찾지 못합니다.",
                  cid, [[{"text": "공개 질문 · 전송 동의", "callback_data": f"general:{request_id}:send"},
                         {"text": "취소", "callback_data": f"general:{request_id}:cancel"}]])

    def general_ask(self, cid, question, provider):
        if self.asking:
            return self.reply(cid, "앞 질문에 답하는 중입니다. 끝나면 다시 보내 주세요.")
        self.asking = question
        if self.sync:
            return self._general_ask(cid, question, provider)
        self.send("일반 질문에 답하는 중… 업무자료는 찾아 붙이지 않습니다.", cid)
        self.background(self._general_ask, (cid, question, provider), "telegram-general")

    def _general_ask(self, cid, question, provider):
        try:
            answer = providers.ask(self.db, self.config, question, provider=provider, confirmed=True)
            answer = ai.blank_names(answer, [s["name"] for s in self.db.students()])
            for part in chunks("일반 질문 답변 (업무자료 검색 아님)\n" + answer):
                self.send(part, cid)
            return answer
        except ai.AIError as e:
            return self.reply(cid, str(e))
        except Exception as e:
            applog.exception("telegram", "텔레그램 일반 질문", e)
            self.db.log(f"텔레그램 일반 질문 오류: {type(e).__name__}", "error")
            return self.reply(cid, "일반 질문 처리 중 오류가 났습니다. 다시 시도하기 전에 서비스 이용 내역을 확인하세요.")
        finally:
            self.asking = None

    # ---- 브리핑 ----
    def brief_text(self, today=None):
        """오늘 일정·마감 + 지난 1주일 AI 요약 (지운 줄은 빼고). 자료 번호는 '원문 n' 으로."""
        today = today or date.today()
        lines = [self.answer("today", today).replace("업무", "브리핑", 1)]
        waiting = [p for p in (self.db.get_meta("telegram_pending") or {}).values() if p.get("stage") == "confirm"]
        if waiting:
            lines.append(f"\n■ 학부모 확인 대기 {len(waiting)}건: " + ", ".join(
                f"{p['number']}번 {KIND[p['kind']]} {self.pass_when(p)}" for p in waiting[:10]))
        mine = [t for t in queries.todos(self.db, today) if not t["done"]]
        if mine:
            lines.append(f"\n■ 꼭 할 일 (직접 넣은 것 {len(mine)})")
            lines += [f"- {fmt_day(t['date'], today) + (' ' + t['time'] if t['time'] else '') + ' · ' if t['date'] else ''}{t['text'][:60]}"
                      for t in mine[:15]]
        res = self.db.get_meta("ai_weekly") or {}   # weekly_summary 가 저장한 요약 그대로 ({at, text, ids, updates})
        hidden = set(self.db.get_meta("ai_hidden", []))
        refs = res.get("ids") or []
        # 전체 요약과 그 뒤 '새로 들어온 것' 들을 한 벌로 합침 (같은 줄은 하나만, 새 줄은 '(새)') — 화면과 같음
        blocks = [(u.get("text", ""), u.get("ids") or [], True) for u in (res.get("updates") or [])]
        if res.get("text"):
            blocks.append((res["text"], refs, False))
        merged = {"todo": [], "event": [], "note": []}
        seen = set()
        for text, ids, fresh in blocks:
            for kind, when, what, nums in ai.parse_summary(text):
                key = re.sub(r"\s+", "", f"{kind}|{when}|{what}")
                if key in hidden or key in seen:
                    continue
                seen.add(key)
                merged[kind].append((when, what, [ids[n - 1] for n in nums if 0 < n <= len(ids)], fresh))
        if not any(merged.values()):
            lines.append("\n(AI 요약 없음 — 업무 데스크 브리핑에서 만들어집니다)" if not blocks else "\n(AI 요약은 모두 지웠습니다)")
            self.set_refs(refs)
            return "\n".join(lines)
        for kind in ("todo", "event"):   # 할 일·행사는 날짜 순 (날짜 없는 것은 뒤)
            merged[kind].sort(key=lambda r: ai.row_date(r[0], today) or date.max)
        merged["note"].sort(key=lambda r: not r[3])
        n_upd = len(res.get("updates") or [])
        lines.append(f"\n━━ 지난 1주일 요약 · {res.get('at', '')[5:16]}" + (f" (+새 자료 {n_upd}번)" if n_upd else "") + " ━━")
        heads = {"todo": "■ 꼭 할 일", "event": "■ 행사·회의", "note": "■ 알아 둘 내용"}
        all_refs = []
        for kind, rows in merged.items():
            if not rows:
                continue
            lines.append(heads[kind])
            for when, what, item_ids, fresh in rows:
                marks = []   # 자료 번호는 이 메시지 안에서 하나로 이어지게 다시 매김
                for iid in item_ids:
                    if iid not in all_refs:
                        all_refs.append(iid)
                    marks.append(str(all_refs.index(iid) + 1))
                lines.append(f"- {'(새) ' if fresh else ''}{when + ' · ' if when else ''}{what}{' [' + ','.join(marks) + ']' if marks else ''}")
        self.set_refs(all_refs)
        if all_refs:
            lines.append("\n[번호] 자료의 원문: '원문 2' · 원본 파일: '파일 2'")
        return "\n".join(lines)

    def send_brief(self, cid):
        text = self.brief_text()
        for part in chunks(text):
            self.send(part, cid)
        return text

    # ---- 검색 ----
    def search_text(self, q):
        """제목·요약까지 (학생 명단·조퇴 기록은 텔레그램 검색에서 뺌). (글, 단추)"""
        q = q.strip()
        if not q:
            return "찾을 낱말을 함께 보내세요. 예) 검색 학업성적", None
        r = queries.search(self.db, q, limit=8)
        items = r["items"]
        ids = [it["id"] for it in items]
        self.set_refs(ids)
        if not items and not r["events"]:
            return f"🔍 '{q}' — 찾은 자료가 없습니다.", None
        return self.items_text(items, r["events"], f"🔍 '{q}'"), self.item_buttons(ids, ids)

    def items_text(self, items, events, title):
        """자료 목록 글: 번호 · 출처 · 받은 날 · 분류 · 가까운 마감, 제목, 요약 두 줄 + 일정."""
        today = date.today()
        lines = [f"{title} 자료 {len(items)}건" + (f" · 일정 {len(events)}건" if events else "")]
        for n, it in enumerate(items, 1):
            row = self.db.one("SELECT summary FROM items WHERE id = ?", (it["id"],))
            summary = json.loads(row["summary"] or "[]")
            nxt = self.db.one("SELECT MIN(date) AS d FROM events WHERE item_id = ? AND kind = 'deadline' AND done = 0 AND date >= ?",
                              (it["id"], today.isoformat()))["d"]
            lines.append(f"\n{n}. [{SOURCE_NAMES.get(it['source'], it['source'])}] {it['received_at'][5:10].replace('-', '/')} · {it['category']}"
                         + (f" · ⏰ 마감 {fmt_day(nxt, today)}" if nxt else ""))
            lines.append(it["title"][:80])
            lines += ["  " + s[:90] for s in summary[:2]]
        if events:
            lines.append("\n📅 일정")
            lines += [fmt_event(e, today, "titles") for e in events[:8]]
        return "\n".join(lines)

    @staticmethod
    def wordish(text):
        """명령이 아닌 짧은 낱말(두 낱말·20자 안쪽, 질문 아님) — 도움말대로 바로 검색."""
        t = (text or "").strip()
        return bool(t) and not t.startswith("/") and len(t) <= 20 and len(t.split()) <= 2 and not P_ASKING.search(t)

    def word_search(self, cid, text):
        """12-09 도움말대로 '낱말만 보내면 메시지·공문 검색': 짧은 낱말이면 바로 찾아 보여 줌.
        찾은 것이 없거나 문장·질문이면 None (그때는 지금처럼 고르는 단추)."""
        t = text.strip()
        if not self.wordish(t):
            return None
        r = queries.search(self.db, t, limit=8)
        if not r["items"] and not r["events"]:
            return None
        text, buttons = self.search_text(t)
        request_id = secrets.token_hex(6)
        self.choice_requests[request_id] = {"chat_id": cid, "text": t}
        while len(self.choice_requests) > 10:
            del self.choice_requests[next(iter(self.choice_requests))]
        buttons = (buttons or []) + [[{"text": "🤖 이 낱말로 AI 검색", "callback_data": f"choice:{request_id}:ai"}]]
        parts = chunks(text)
        for i, part in enumerate(parts):
            self.send(part, cid, buttons if i == len(parts) - 1 else None)
        return text

    def send_search(self, cid, q):
        text, buttons = self.search_text(q)
        parts = chunks(text)
        for i, part in enumerate(parts):
            self.send(part, cid, buttons if i == len(parts) - 1 else None)
        return text

    # ---- 원문·파일 (달라고 할 때만) ----
    def set_refs(self, ids):
        self.db.set_meta("telegram_refs", list(ids)[:100])

    def ref_number(self, item_id):
        ids = self.db.get_meta("telegram_refs") or []
        return ids.index(item_id) + 1 if item_id in ids else "번호"

    def ref_item(self, n):
        ids = self.db.get_meta("telegram_refs") or []
        return ids[n - 1] if 0 < n <= len(ids) else None

    def send_original(self, cid, item_id):
        it = self.db.one("SELECT id, title, body, source, received_at FROM items WHERE id = ?", (item_id,))
        if not it:
            return self.reply(cid, "없는 자료입니다.")
        head = f"📄 [{SOURCE_NAMES.get(it['source'], it['source'])}] {it['title']}\n{it['received_at'][:16]}\n\n"
        body = it["body"] or ""
        buttons = self.cool_reply_buttons(it)
        if self.pdf_ready(item_id):   # 글만으로 보기 힘든 hwp·pdf 는 PDF 로도 (0.6.17)
            buttons = (buttons or []) + [[{"text": "📄 PDF 로 보기", "callback_data": f"pdf:{item_id}"}]]
        if len(body) > TEXT_AS_FILE:   # 아주 길면 글 파일로
            name = re.sub(r'[\\/:*?"<>|]', "_", it["title"])[:60] + ".txt"
            self.send_file(cid, name, body.encode("utf-8"), caption=head.strip())
            if buttons:   # 파일에는 단추를 달 수 없어 짧은 글로
                self.send("아래 단추로 답장하거나 PDF 로 볼 수 있습니다." if self.pdf_ready(item_id)
                          else "이 쪽지에 답장하려면 아래 단추를 누르세요.", cid, buttons)
            return head + f"(원문 {len(body):,}자 — 글 파일로 보냄)"
        parts = chunks(head + body)
        for i, part in enumerate(parts):
            self.send(part, cid, buttons if i == len(parts) - 1 else None)   # 단추는 마지막 조각에만
        return head + body

    def send_item_file(self, cid, item_id):
        it = self.db.one("SELECT id, title, file_path FROM items WHERE id = ?", (item_id,))
        if not it:
            return self.reply(cid, "없는 자료입니다.")
        p = item_file(self.config, it["file_path"], self.db)
        if not p:
            hint = f" 쿨메신저 쪽지의 첨부는 '첨부 {self.ref_number(item_id)}'." if self.config["telegram_cool_send"] else ""
            return self.reply(cid, "원본 파일이 없습니다 (쿨메신저 쪽지이거나 폴더에서 옮겨짐). '원문' 으로 글을 받으세요." + hint)
        if p.stat().st_size > FILE_LIMIT:
            return self.reply(cid, "파일이 너무 커서 텔레그램으로 보낼 수 없습니다 (50MB).")
        self.send_file(cid, p.name, p.read_bytes(), caption=it["title"][:200])
        return f"📎 {p.name}"

    def cool_has_files(self, item_id):
        """[📎 첨부 받기] 단추를 달 자료인지: 첨부 파일이 있는 쿨메신저 쪽지이고 쿨메신저 창 조작이 켜져 있음 (0.6.109)."""
        if not self.config["telegram_cool_send"]:
            return False
        it = self.db.one("SELECT source, body FROM items WHERE id = ?", (item_id,))
        return bool(it) and it["source"] == "cool" and bool(coolmsg.files_in_text(it["body"]))

    def pdf_ready(self, item_id):
        """[📄 PDF] 단추를 달 자료인지: PDF·hwp·hwpx·xlsx 원본 파일이 있는 자료 (쿨메신저 쪽지는 cool_buttons 가 따로)."""
        fp = self.db.one("SELECT file_path FROM items WHERE id = ?", (item_id,))
        p = fp and item_file(self.config, fp["file_path"], self.db)
        return bool(p) and p.suffix.lower() in (".pdf",) + preview.EXTENSIONS

    def send_item_pdf(self, cid, item_id):
        """자료를 PDF 로 보냄 (선생님 요청 2026-11-20 "첨부파일에서 추출한 글자만 나와서 보기 힘들어 … pdf로 볼 수 있게").
        원본 파일 받기와 같이 누를 때만 보냄. PDF 는 그대로, hwp·hwpx·xlsx 는 이 PC 의 한글·엑셀로 바꿈(preview, 원본은 그대로).
        쿨메신저 쪽지는 첨부를 쿨메신저로 받아 바꿈 ('첨부 n' 과 같은 길)."""
        it = self.db.one("SELECT id, title, source, file_path FROM items WHERE id = ?", (item_id,))
        if not it:
            return self.reply(cid, "없는 자료입니다.")
        if it["source"] == "cool" and not item_file(self.config, it["file_path"], self.db):
            return self.begin_cool_attach(cid, item_id, pdf=True)
        p = item_file(self.config, it["file_path"], self.db)
        if not p:
            return self.reply(cid, "원본 파일이 없어 PDF 로 볼 수 없습니다. '원문' 으로 글을 받으세요.")
        ext = p.suffix.lower()
        if ext not in (".pdf",) + preview.EXTENSIONS:
            return self.reply(cid, f"{ext or '이'} 파일은 PDF 로 바꿀 수 없습니다 (hwp·hwpx·xlsx·pdf 만). "
                                   f"'파일 {self.ref_number(item_id)}' 로 원본을 받으세요.")
        if p.stat().st_size > FILE_LIMIT:
            return self.reply(cid, "파일이 너무 커서 텔레그램으로 보낼 수 없습니다 (50MB).")
        if ext == ".pdf":
            self.send_file(cid, p.name, p.read_bytes(), caption=it["title"][:200])
            return f"📄 {p.name}"
        self.reply(cid, "⏳ 이 PC 의 한글·엑셀로 PDF 로 바꾸는 중… (1분쯤 걸릴 수 있습니다)")
        if self.sync:
            return self._send_pdf(cid, p, it["title"])
        self.background(self._send_pdf, (cid, p, it["title"]), "telegram-pdf", action="upload_document")
        return "바꾸는 중"

    def _send_pdf(self, cid, p, title):
        try:
            data = self.to_pdf(p)
        except preview.PreviewError as e:
            return self.reply(cid, f"⚠ PDF 로 바꾸지 못했습니다: {e}\n'파일 n' 으로 원본을 받을 수 있습니다.")
        except Exception as e:
            applog.exception("telegram", "PDF 바꾸기", e)
            return self.reply(cid, "⚠ PDF 로 바꾸는 중 오류가 났습니다. '파일 n' 으로 원본을 받을 수 있습니다.")
        try:
            self.send_file(cid, Path(p.name).stem + ".pdf", data, caption=(title or "")[:200])
        except Exception as e:
            self.note_error(e, "PDF 보내기")
            return self.reply(cid, "⚠ PDF 를 텔레그램으로 보내지 못했습니다.")
        return f"📄 {Path(p.name).stem}.pdf"

    def send_answer(self, cid, cmd):
        text = self.answer(cmd)
        ids = self.db.get_meta("telegram_refs", []) if cmd in ("refresh", "summary") else []
        buttons = self.item_buttons(ids, ids) if self.config["telegram_detail"] != "counts" else None
        self.send(text, cid, buttons)
        return text

    @staticmethod
    def _when(r, today):
        return f"{fmt_day(r['date'], today)}{' ' + r['time'] if r['time'] else ''} · " if r["date"] else ""

    def answer(self, cmd, today=None):
        today = today or date.today()
        detail = self.config["telegram_detail"]
        if cmd == "status":
            try:
                if ai.work_provider(self.config) != "local":   # 0.6.24 업무자료 AI 를 CLI 로
                    ai_status = (ai.model_label(ai.pick_model(self.config)) if self.config["ai_enabled"]
                                 else "AI 꺼짐 · 자료 검색은 가능")
                else:
                    names = ai.models(self.config["ai_base"]) if self.config["ai_enabled"] else []
                    ai_status = ("AI 연결됨 · 대화용 모델 있음" if names else
                                 "AI 켜짐 · 모델을 불러오세요" if self.config["ai_enabled"] else "AI 꺼짐 · 자료 검색은 가능")
            except ai.AIError as e:
                ai_status = f"AI 연결 오류: {e}"
            return (f"⚙ 업무 데스크 상태 · 버전 {VERSION}\n"
                    + f"텔레그램: {self.status}" + (f" · 마지막 확인 {self.last_poll}" if self.last_poll else "")
                    + (f" · 마지막 처리 {self.last_handled}" if self.last_handled else "")
                    + (f"\n최근 오류: {self.last_error}" if self.last_error else "") + "\n"
                    + ("업무자료 요약·검색 (로컬): " if ai.work_provider(self.config) == "local" else "업무자료 요약·검색 (CLI): ") + ai_status
                    + "\n일반 질문: " + providers.PROVIDERS.get(self.config["ai_provider"], "설정 확인 필요")
                    + (" · 텔레그램 실행 불가" if self.config["ai_provider"] == "browser" else " · /ask 질문")
                    + ("\nAI가 앞 질문에 답하는 중입니다." if self.asking else "")
                    + ("\n시간표 준비됨" if queries.my_lessons(self.db, self.config, today) is not None else "\n시간표 미등록")
                    + "\n업무자료 AI 연결은 설정 → 업무자료 AI 요약, 일반 질문 설정은 AI 질문에서 확인하세요.")
        if cmd == "today":
            s = queries.today_summary(self.db, today)
            lines = [f"📅 {fmt_day(today.isoformat(), today)} 업무"]
            if s["overdue"]:
                lines.append(f"\n⚠ 지난 마감 {len(s['overdue'])}건")
                lines += [fmt_event(e, today, detail) for e in s["overdue"][:5]]
            if s["due_today"]:
                lines.append(f"\n⏰ 오늘 마감 {len(s['due_today'])}건")
                lines += [fmt_event(e, today, detail) for e in s["due_today"][:10]]
            lines.append(f"\n오늘 일정 {len(s['today'])}건")
            lines += [fmt_event(e, today, detail) for e in s["today"][:10]]
            lines.append(f"\n7일 안 마감 {len(s['week_deadlines'])}건")
            lines += [fmt_event(e, today, detail) for e in s["week_deadlines"][:5]]
            # 텔레그램 '일정 추가'로 내일 이후에 넣은 일정도 보이게 (웹 브리핑의 '7일 안 일정' 칸과 같음, 0.6.112)
            if s["week_events"]:
                lines.append(f"\n7일 안 일정 {len(s['week_events'])}건")
                lines += [fmt_event(e, today, detail) for e in s["week_events"][:5]]
            lessons = queries.day_lessons(self.db, self.config, today)
            if lessons is not None:
                lines.insert(1, lesson_line(lessons))
            out = sum(1 for p in s["passes"] if p["kind"] == "out")
            early = sum(1 for p in s["passes"] if p["kind"] == "early")
            lines.append(f"\n🎫 오늘 조퇴 {early}명 · 외출 {out}명")
            found = ai_todos(self.db, today)   # 12-10 점검 고-5: 웹 브리핑처럼 AI 요약이 찾은 할 일도
            if found:
                lines.append(f"\n🤖 AI 가 찾은 할 일 {len(found)}건")
                lines += [f"- {self._when(r, today)}{self.mask(r['text'][:60])}" for r in found[:8]]
            return "\n".join(lines)
        if cmd == "todos":   # 12-09 '할 일' 을 보내면 검색이 아니라 꼭 할 일 목록 (앱 브리핑 '할 일' 칸과 같은 자료)
            rows = [t for t in queries.todos(self.db, today) if not t["done"]] + ai_todos(self.db, today)
            if not rows:
                return "✅ 꼭 할 일이 없습니다 👍"
            lines = [f"✅ 꼭 할 일 {len(rows)}건"]
            for t in rows[:20]:
                when = (fmt_day(t["date"], today) + (f" {t['time']}" if t.get("time") else "")) if t.get("date") else ""
                lines.append(f"☐ {self.mask(t['text'])}" + (f" · {when}" if when else "") + ("" if "id" in t else " 🤖"))
            if len(rows) > 20:
                lines.append(f"… 외 {len(rows) - 20}건 (업무 데스크 브리핑에서)")
            return "\n".join(lines)
        if cmd == "deadlines":
            evs = [e for e in queries.events_between(self.db, today, today + timedelta(days=7), include_done=False)
                   if e["kind"] == "deadline" and (e["end_date"] or e["date"]) <= (today + timedelta(days=7)).isoformat()]
            if not evs:
                return "7일 안의 마감이 없습니다 👍"
            return "⏰ 7일 안의 마감\n" + "\n".join(fmt_event(e, today, detail) for e in evs[:20])
        if cmd == "refresh":
            self.set_refs([])
            if not self.collector:
                return "수집기를 사용할 수 없습니다."
            if self.collector.lock.locked():
                return "이미 수집 중입니다. 잠시 뒤 다시 보내 주세요."
            if not self.sync and self.chat_id:   # 수집은 몇 분 걸릴 수 있어 폴링을 막지 않게 뒤에서
                self.background(self._refresh, (self.chat_id,), "telegram-refresh")
                return "🔄 지금 수집합니다. 끝나면 알려 드립니다. (그동안에도 다른 명령은 받습니다)"
            return self._refresh_text()
        if cmd == "summary":
            rows = self.db.query("SELECT * FROM items WHERE source != 'paste' ORDER BY received_at DESC LIMIT 3")
            self.set_refs([r["id"] for r in rows] if detail != "counts" else [])
            if not rows:
                return "아직 받은 자료가 없습니다."
            parts = []
            for n, r in enumerate(rows, 1):
                head = f"[{SOURCE_NAMES.get(r['source'], r['source'])}] {r['received_at'][5:16]} · {r['category']}"
                if detail == "counts":
                    parts.append(head)
                    continue
                head += f"\n[{n}] {r['title'][:60]}"
                if detail == "summary":
                    head += "\n" + "\n".join("  " + s for s in json.loads(r["summary"] or "[]")[:4])
                parts.append(head)
            return "📥 최근 받은 자료\n\n" + "\n\n".join(parts)
        return HELP

    def send_log(self, cid, arg=""):
        """사용 기록 파일을 선생님 채팅으로 (0.6.15). 내용·이름 없이 동작만 담긴 글 파일."""
        if not self.config["usage_log"]:
            return self.reply(cid, "사용 기록 남기기가 꺼져 있습니다. 업무 데스크 ⚙ 설정 → 업데이트·고급에서 켜면 그때부터 남습니다.")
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
