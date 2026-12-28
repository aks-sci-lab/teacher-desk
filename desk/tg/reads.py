"""텔레그램 봇: 읽기 글 — 주간 일정·안 읽은 자료·쿨메신저 목록·이달 통계·브리핑·검색·'오늘'·'할 일' 같은 답.

menu.py 가 600줄을 넘어 나눔(텔레그램 개편 T5 앞). MenuMixin 이 이 클래스를 물려받아 씁니다 (desk/tg/menu.py).
"""

from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수
from .. import aicarry
from .aitodo import ai_todos
from .alert import RED, memo_level

BRIEF_AI = "\n━━ 지난 1주일 요약"   # 브리핑에서 이 줄부터는 [🧠 AI 요약 보기] 를 누를 때만 (텔레그램 개편 T5)
FOLDER_HITS = 5                     # 찾기 결과에 붙이는 업무 폴더 파일 수 (이름만, 파일은 보내지 않음)


def _told(row, shown):
    """같은 날(날짜 없는 할 일은 아무 날)의 같은 글이 shown [(날짜, 글…)] 에 이미 있는지 (띄어쓰기만 다르거나 한쪽이 다른 쪽을 품으면 같은 글)."""
    a = re.sub(r"\W+", "", row["text"])
    return any((not row.get("date") or row["date"] == d) and any(a == b or min(len(a), len(b)) >= 6 and (a in b or b in a) for b in (re.sub(r"\W+", "", t or "") for t in texts))
               for d, *texts in shown)


class ReadsMixin:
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
        """안 읽은 자료, 제목까지. (글, 단추) — 앱의 받은 자료 숫자(안 읽은 것 + 할 일 남은 것)와 같은 함수로 셈."""
        left = queries.inbox_counts(self.db)["todo_left"]
        more = f" · 할 일 남은 자료 {left}건" if left else ""
        rows = self.db.query("SELECT id, source, received_at, category, title, body FROM items "
                             "WHERE status = 'new' AND source NOT IN ('cool_sent', 'school') ORDER BY received_at DESC, id DESC")
        if not rows:
            self.set_refs([])
            return "🆕 안 읽은 자료가 없습니다 👍" + more, None
        detail = self.config["telegram_detail"]
        if detail == "counts":
            self.set_refs([])
            by = {}
            for r in rows:
                name = SOURCE_NAMES.get(r["source"], r["source"])
                by[name] = by.get(name, 0) + 1
            return f"🆕 안 읽은 자료 {len(rows)}건 (" + " · ".join(f"{k} {v}" for k, v in by.items()) + ")" + more, None
        offset = max(0, min(offset, len(rows) - 1))
        page = rows[offset:offset + UNREAD_PAGE]
        ids = [r["id"] for r in rows[:offset + UNREAD_PAGE]][:100]   # '원문 n' 번호가 앞 쪽부터 이어지게
        self.set_refs(ids)
        lines = [f"🆕 안 읽은 자료 {len(rows)}건" + (f" ({offset + 1}~{offset + len(page)})" if len(rows) > UNREAD_PAGE else "") + more]
        for n, r in enumerate(page, offset + 1):
            lines.append(f"\n{n}. [{SOURCE_NAMES.get(r['source'], r['source'])}] {r['received_at'][5:10].replace('-', '/')} · {r['category']}"
                         + (f" · {self.mask(who)}" if (who := sender_of(r["body"]) if r["source"] == "cool" else "") else ""))
            lines.append(cut(self.mask(r["title"]), 70))
        lines.append("\n읽음 처리는 업무 데스크 받은 자료에서 합니다. 원문은 단추나 '원문 n'.")
        buttons = self.item_buttons([r["id"] for r in page], ids) or []
        if offset + UNREAD_PAGE < len(rows) and offset + UNREAD_PAGE < 100:
            buttons.append([{"text": f"더보기 ▸ ({len(rows) - offset - UNREAD_PAGE}건 더)",
                             "callback_data": f"mn:unread:{offset + UNREAD_PAGE}"}])
        return "\n".join(lines), buttons

    def cool_list_text(self):
        """최근 쿨메신저 쪽지 (0.6.10 '쪽지'·/cool): 번호를 매겨 '답장 n 내용'·'첨부 n'·'원문 n' 이 바로 되게. (글, 단추)"""
        rows = self.db.query("SELECT id, received_at, title, body FROM items WHERE source = 'cool' "
                             "ORDER BY received_at DESC, id DESC LIMIT ?", (COOL_LIST,))
        red = {r["id"] for r in rows if memo_level(self.db, r["id"])[0] == RED and not self.memo_seen(r["id"])}
        rows.sort(key=lambda r: r["id"] not in red)   # 답장할 쪽지(아직 안 본 것)를 맨 위로 (텔레그램 개편 T5)
        ids = [r["id"] for r in rows]
        self.set_refs(ids)
        on = self.config["telegram_cool_send"]
        new = [[{"text": "✉ 새 쪽지 보내기", "callback_data": "mn:memo"}]] if on else []
        if not rows:
            return "💬 받은 쿨메신저 쪽지가 아직 없습니다.", new or None
        lines = [f"💬 최근 쿨메신저 쪽지 {len(rows)}건" + (f" · 🔴 답장할 쪽지 {len(red)}" if red else "")]
        for n, r in enumerate(rows, 1):
            who = sender_of(r["body"])
            lines.append(f"\n{n}. {'🔴 ' if r['id'] in red else ''}{r['received_at'][5:10].replace('-', '/')}" + (f" · {self.mask(who)}" if who else ""))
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

    # ---- 브리핑 ----
    def brief_text(self, today=None):
        """오늘 일정·마감 + 지난 1주일 AI 요약 (지운 줄은 빼고). 자료 번호는 '원문 n' 으로."""
        today = today or date.today()
        lines = [self.answer("today", today).replace("업무", "브리핑", 1)]
        waiting = [p for p in (self.db.get_meta("telegram_pending") or {}).values() if p.get("stage") == "confirm"]
        if waiting:
            lines.append(f"\n■ 학부모 확인 대기 {len(waiting)}건: " + ", ".join(
                f"{p['number']}번 {KIND[p['kind']]} {self.pass_when(p)}" for p in waiting[:10]))
        res = self.db.get_meta("ai_weekly") or {}   # weekly_summary 가 저장한 요약 그대로 ({at, text, ids, updates})
        hidden = aicarry.gone_keys(self.db, today)   # 지운 줄·끝낸 자료의 줄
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
            lines.append("\n(AI 요약 없음 — 업무 데스크 브리핑에서 만들어집니다)" if not blocks else "\n(AI 요약 줄은 모두 지웠거나 끝낸 일입니다)")
            self.set_refs(refs)
            return "\n".join(lines)
        for kind in ("todo", "event"):   # 할 일·행사는 날짜 순 (날짜 없는 것은 뒤)
            merged[kind].sort(key=lambda r: ai.row_date(r[0], today) or date.max)
        merged["note"].sort(key=lambda r: not r[3])
        n_upd = len(res.get("updates") or [])
        lines.append(f"{BRIEF_AI} · {res.get('at', '')[5:16]}" + (f" (+새 자료 {n_upd}번)" if n_upd else "") + " ━━")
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
        """브리핑: 오늘 것만 먼저, 지난 1주일 AI 요약(긴 글)은 [🧠 AI 요약 보기] 를 누를 때만 (텔레그램 개편 T5)."""
        text = self.brief_text()
        head, sep, rest = text.partition(BRIEF_AI)
        if not sep:
            for part in chunks(text):
                self.send(part, cid)
            return text
        n = sum(1 for ln in rest.splitlines() if ln.startswith("- "))
        parts = chunks(head)
        for part in parts[:-1]:
            self.send(part, cid)
        self.send(parts[-1], cid, [[{"text": f"🧠 AI 요약 보기 ({n}줄)", "callback_data": "mn:brief-ai"}]])
        return head

    def brief_ai(self, cid, message_id):
        """[🧠 AI 요약 보기]: 그 메시지를 요약까지 펼침 (길면 요약을 새 메시지로). 번호는 지금 다시 매김."""
        text = self.brief_text()
        head, sep, rest = text.partition(BRIEF_AI)
        if not sep:
            return self.show(cid, message_id, text if len(text) <= TEXT_LIMIT else head, [])
        if len(text) <= TEXT_LIMIT and message_id is not None:
            return self.show(cid, message_id, text, [])
        if message_id is not None and len(head) <= TEXT_LIMIT:
            self.show(cid, message_id, head, [])   # 단추를 거둬 두 번 펼치지 않게
        for part in chunks(sep.lstrip("\n") + rest):
            self.send(part, cid)
        return rest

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
        files = self.folder_hits(q)
        if not items and not r["events"]:
            return f"🔍 '{q}' — 찾은 자료가 없습니다." + files, None
        return self.items_text(items, r["events"], f"🔍 '{q}'") + files, self.item_buttons(ids, ids)

    def folder_hits(self, q):
        """찾기 결과 끝에 붙이는 업무 폴더 파일 이름 (데스크 찾기 Ctrl+K 처럼, 텔레그램 개편 T5). 이름만 — 파일은 보내지 않음."""
        if not folder_on(self.config):
            return ""
        try:
            found = folderdoc.search(self.db, q, limit=FOLDER_HITS, one_copy=True)
        except Exception:   # 색인이 아직 없거나 읽는 중이어도 찾기는 됨
            return ""
        if not found:
            return ""
        names = [cut(self.mask(Path(f["path"]).name), 60) for f in found[:FOLDER_HITS]]
        return f"\n\n📂 업무 폴더 파일 {len(names)}개 (PC 에서 열기)\n" + "\n".join(f"• {n}" for n in names)

    def items_text(self, items, events, title):
        """자료 목록 글: 번호 · 출처 · 받은 날 · 분류 · 가까운 마감, 제목, 요약 두 줄 + 일정."""
        today = date.today()
        lines = [f"{title} 자료 {len(items)}건" + (f" · 일정 {len(events)}건" if events else "")]
        for n, it in enumerate(items, 1):
            row = self.db.one("SELECT summary FROM items WHERE id = ?", (it["id"],))
            summary = json.loads(row["summary"] or "[]")
            nxt = self.db.one("SELECT MIN(COALESCE(end_date, date)) AS d FROM events WHERE item_id = ? AND kind = 'deadline' "
                              "AND done = 0 AND COALESCE(end_date, date) >= ?",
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
                    + "\nAI 연결은 ⚙ 설정 → AI 에서 확인하세요.")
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
            shown = [(e["end_date"] or e["date"], e["item_title"] or e["text"], e["text"])   # 위에 이미 나온 마감과 같은 할 일은 또 쓰지 않음 (12-28 점검 TG1)
                     for e in s["overdue"][:5] + s["due_today"][:10] + s["week_deadlines"][:5]]
            mine = [t for t in queries.todos(self.db, today) if not t["done"] and not _told(t, shown)]   # 앱 브리핑 '할 일' 의 내 목록 (AI 채팅 '오늘 할 일 뭐야' 도 이 글)
            if mine:
                lines.append(f"\n✅ 내 할 일 {len(mine)}건")
                if detail != "counts":
                    lines += [f"- {self._when(t, today)}{self.mask(t['text'][:60])}" for t in mine[:15]]
                    if len(mine) > 15:
                        lines.append(f"… 외 {len(mine) - 15}건")
            shown += [(t["date"], t["text"], t["text"]) for t in mine[:15]]
            found = [r for r in ai_todos(self.db, today) if not _told(r, shown)]   # 12-10 점검 고-5: 웹 브리핑처럼 AI 요약이 찾은 할 일도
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
            rows = self.db.query("SELECT * FROM items WHERE source NOT IN ('paste', 'cool_sent') ORDER BY received_at DESC LIMIT 3")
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
