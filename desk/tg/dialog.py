"""텔레그램 봇: 묻고 답하며 입력하기: 결석계·일정 추가(날짜 달력)·조퇴증·외출증.

Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수
from .eventline import EventLineMixin


class DialogMixin(EventLineMixin):
    def begin_dialog(self, cid, kind, **extra):
        if kind in ("coolmemo", "replynum") and not self.config["telegram_cool_send"]:
            self.dialog = None
            return self.reply(cid, "쿨메신저 보내기가 꺼져 있습니다. 업무 데스크 ⚙ 설정 → 텔레그램에서 켤 수 있습니다.")
        self.dialog = {"id": secrets.token_hex(6), "kind": kind, "step": "query" if kind == "search" else "number",
                       "expires": time.monotonic() + DIALOG_TTL, **extra}
        if kind in ("general", "aisearch", "coolmemo", "replynum", "freenames"):
            self.dialog["step"] = "question"
        prompt = (DIALOG_PROMPTS[kind].format(**extra) if kind in DIALOG_PROMPTS else
                  "찾을 낱말을 보내세요. 예: 연수 신청\n자료만 검색하며 AI는 실행하지 않습니다." if kind == "search" else
                  "🤖 AI 로 찾을 질문을 보내세요. 이 PC 의 자료를 이 PC 의 AI 가 읽고 답합니다." if kind == "aisearch" else
                  "🤖 질문을 보내세요. 일반 질문 AI 로 답하며 업무자료는 붙이지 않습니다.\n학생 정보·비공개 자료는 쓰지 마세요."
                  if kind == "general" else "학생 번호를 함께 보내세요. 예: 7\n명단에 있는 번호만 쓸 수 있습니다.")
        self.send(prompt + "\n10분 안에 입력하세요. 그만하려면 '취소'.", cid, keyboard=True)
        return prompt

    def dialog_input(self, cid, text):
        dialog = self.dialog
        if not dialog:
            return self.send_menu(cid)
        if time.monotonic() > dialog["expires"]:
            self.dialog = None
            return self.reply(cid, "입력 시간이 10분을 넘었습니다. 메뉴에서 다시 시작해 주세요.")
        kind, step = dialog["kind"], dialog["step"]
        if kind == "search":
            if len(text) > 100:
                return self.reply(cid, "검색어를 100자 안쪽으로 보내세요. 그만하려면 '취소'.")
            self.dialog = None
            return self.send_search(cid, text)
        if kind == "event":
            return self.event_text_input(cid, dialog, text)
        if kind == "general":
            self.dialog = None
            return self.offer_general(cid, text)
        if kind == "aisearch":
            self.dialog = None
            return self.ask(cid, text)
        if kind == "coolreply":   # [답장] 단추 뒤에 받은 글 → 지금의 '답장 n 내용' 확인 단계([보내기]를 눌러야 나감)로
            self.dialog = None
            return self.begin_cool_reply_item(cid, dialog["item_id"], text)
        if kind == "free":
            return self.free_pick(cid, dialog, text.strip())
        if kind == "coolmemo":   # '김철수 내용' → '쪽지 김철수 내용' 과 같게 (보내기는 확인 뒤 [보내기])
            m = P_COOL_MEMO.match("쪽지 " + text.strip())
            if not m:
                return self.reply(cid, "받는 사람 이름과 내용을 띄어 보내세요. 예: 김철수 내일 협의회는 3시입니다. 그만하려면 '취소'.")
            self.dialog = None
            return self.begin_cool_memo(cid, m.group(1), m.group(2))
        if kind == "replynum":   # '답장 3' 만 보낸 뒤의 내용 (0.6.10)
            self.dialog = None
            return self.begin_cool_reply(cid, dialog["n"], text.strip())
        if kind == "freenames":
            found = assist.timetable_intent("빈 시간 " + text.strip())
            if not (found and found[1]["names"]):
                return self.reply(cid, "선생님 이름을 띄어 보내세요. 예: 김철수 이영희. 그만하려면 '취소'.")
            self.dialog = None
            return self.timetable_command(cid, *found)
        if kind == "doc":   # 할 작업 (고르는 중에 다시 보내면 그 말로 다시 찾음)
            return self.doc_task(cid, text.strip())
        if step == "number":
            if not text.isdigit() or len(text) > 5:
                return self.reply(cid, "학생 번호만 보내세요. 예: 7. 그만하려면 '취소'.")
            number = int(text)
            students = [s for s in self.db.students() if s["number"] == number]
            if len(students) != 1:
                return self.reply(cid, f"명단에서 {number}번 학생을 한 명으로 찾지 못했습니다. 번호를 다시 보내거나 앱 명단을 확인하세요.")
            dialog["number"] = number
            dialog["student_name"] = students[0]["name"]  # 이 PC 메모리에만, 답장·단추에는 싣지 않음
            if kind == "absence":
                dialog["step"] = "type"
                buttons = [[{"text": word, "callback_data": f"dlg:{dialog['id']}:type:{n}"}]
                           for n, word in enumerate(absence.TYPE_WORDS)]
                self.send(f"{number}번 결석 종류를 고르세요. 이름은 명단에서 이 PC 안에서만 찾습니다.", cid, buttons)
                return "결석 종류 선택"
            return self.pass_time_prompt(cid, dialog)
        if step == "time":
            args = text.split()
            count = 2 if kind == "out" else 1
            if len(args) != count or any(parse_time(word) is None for word in args):
                return self.reply(cid, "시각을 " + ("13:30 14:30" if kind == "out" else "13:30") + "처럼 보내세요.")
            return self.start_pass(cid, kind, [str(dialog["number"]), *args], day=dialog.get("pass_day"))
        if step == "pdate":
            return self.reply(cid, "위 달력에서 날짜를 눌러 주세요. 그만하려면 '취소'.")
        if step == "type":
            return self.reply(cid, "위의 결석 종류 단추를 눌러 주세요. 그만하려면 '취소'.")
        if step == "date":
            return self.confirm_absence(cid, dialog, text)
        return self.reply(cid, "위의 [앱에 저장] 또는 [취소]를 눌러 주세요.")

    def pass_time_prompt(self, cid, dialog, message_id=None):
        """조퇴증·외출증 시각 묻기. 날짜는 기본 오늘, [📅 다른 날짜] 로 달력에서 고름."""
        kind, day = dialog["kind"], dialog.get("pass_day")
        dialog["step"] = "time"
        prompt = (f"{dialog['number']}번 {KIND[kind]}" + (f" {fmt_day(day.isoformat(), date.today())}" if day else "")
                  + " 시각을 보내세요. " + ("예: 13:30 14:30 (나감·복귀)" if kind == "out" else "예: 13:30"))
        row = [] if day else [{"text": "지금 시각으로", "callback_data": f"dlg:{dialog['id']}:now"}]
        row.append({"text": "📅 다른 날짜" if not day else "📅 날짜 바꾸기", "callback_data": f"dlg:{dialog['id']}:pd"})
        return self.show(cid, message_id, prompt, [row])

    def confirm_absence(self, cid, dialog, period, message_id=None):
        try:
            fields = self.dialog_absence_fields(dialog, period)
            dates = self.validate_absence(fields)
        except absence.AbsenceError as e:
            return self.reply(cid, str(e))
        dialog.update(step="confirm", period=period)
        prompt = (f"{dialog['number']}번 결석계\n{fields['start_date']}~{fields['end_date']} · 수업일 {len(dates)}일\n"
                  "주말·가져온 학사일정 휴업일을 뺐습니다. 아직 저장하지 않았습니다.")
        dups = self.absence_duplicates(fields["student_number"], fields["student_name"], fields["start_date"], fields["end_date"])
        if dups:   # 이미 신청한 기간과 겹침 (신청할 때 알림)
            prompt = ("⚠ 중복 신청일 수 있습니다. 이미 있는 결석계:\n" + "\n".join(f"- {n}" for n in dups[:5]) + "\n\n" + prompt)
        return self.show(cid, message_id, prompt, [[
            {"text": "그래도 앱에 저장" if dups else "앱에 저장", "callback_data": f"dlg:{dialog['id']}:save"},
            {"text": "취소", "callback_data": f"dlg:{dialog['id']}:cancel"}]])

    def calendar_buttons(self, dialog, year, month):
        """한 달 달력 단추 (일~토). 휴업일·공휴일은 (12), 고른 시작일은 ▶12. callback: cm:YYYYMM 달 이동, cd:YYYYMMDD 날짜."""
        did, start = dialog["id"], dialog.get("cal_start")
        prev_y, prev_m = (year, month - 1) if month > 1 else (year - 1, 12)
        next_y, next_m = (year, month + 1) if month < 12 else (year + 1, 1)
        nop = {"text": " ", "callback_data": f"dlg:{did}:nop"}
        rows = [[{"text": "◀", "callback_data": f"dlg:{did}:cm:{prev_y:04d}{prev_m:02d}"},
                 {"text": f"{year}년 {month}월", "callback_data": f"dlg:{did}:nop"},
                 {"text": "▶", "callback_data": f"dlg:{did}:cm:{next_y:04d}{next_m:02d}"}],
                [{"text": w, "callback_data": f"dlg:{did}:nop"}
                 for w in (EVENT_WEEK_HEAD if dialog["kind"] == "event" else "일월화수목금토")]]
        last = calendar.monthrange(year, month)[1]
        # 학사일정 휴업일은 결석계·조퇴·외출에서만 사용하고, 일정 추가는 법정공휴일 표로 표시.
        closed = set() if dialog["kind"] == "event" else absence.closed_days(self.db, date(year, month, 1), date(year, month, last))
        for week in calendar.Calendar(firstweekday=6).monthdayscalendar(year, month):
            row = []
            for day in week:
                if not day:
                    row.append(nop)
                    continue
                d = date(year, month, day)
                row.append({"text": self.day_label(d, start, closed, dialog["kind"] == "event"),
                            "callback_data": f"dlg:{did}:cd:{d:%Y%m%d}"})
            rows.append(row)
        if dialog["kind"] == "event":
            rows.append([{"text": "취소", "callback_data": f"dlg:{did}:cancel"}])
        elif dialog["kind"] in KIND:   # 조퇴·외출: 날짜 하나만 고름
            rows.append([{"text": "오늘로", "callback_data": f"dlg:{did}:td"},
                         {"text": "취소", "callback_data": f"dlg:{did}:cancel"}])
        elif start:
            rows.append([{"text": "하루만", "callback_data": f"dlg:{did}:one"},
                         {"text": "시작일 다시 고르기", "callback_data": f"dlg:{did}:cr"},
                         {"text": "취소", "callback_data": f"dlg:{did}:cancel"}])
        else:
            rows.append([{"text": "취소", "callback_data": f"dlg:{did}:cancel"}])
        return rows

    # ---- 일정 추가: 달력에서 날짜 → 내용 한 줄 → 확인 → 등록 (등록 직후 취소 가능) ----
    def begin_event(self, cid, preset=None):
        preset = " ".join((preset or "").split())
        if preset and self.event_text_error(preset):
            return self.reply(cid, self.event_text_error(preset))
        said = self.event_parts(preset) if preset else {}   # '일정 추가 12/15 14:00 교과 협의회' 는 날짜·시각을 먼저 읽음 (12-28 점검 TG9)
        preset = said.get("text") or ""
        self.dialog = {"id": secrets.token_hex(6), "kind": "event", "step": "edate", "text": preset or None,
                       "expires": time.monotonic() + DIALOG_TTL}
        self.dialog.update({k: said[k] for k in ("time", "until") if said.get(k)})
        if preset and said.get("date"):
            self.dialog.update(date=said["date"], end=said["end"], said=True)
            return self.event_confirm(cid, self.dialog, None)
        today = date.today()
        return self.show_calendar(cid, self.dialog, None, today.year, today.month)

    @staticmethod
    def add_event_words(text):
        """일정 추가를 시작하는 말이면 미리 적은 내용('' 이면 없음), 아니면 None.
        '일정 등록 방법'·'새 일정 있어?' 처럼 뒤가 질문이면 None (검색·질문으로, 0.5.47 규칙)."""
        text = (text or "").strip()
        if P_ADD_EVENT_BARE.match(text):
            return ""
        m = P_ADD_EVENT.match(text)
        if not m:
            return None
        preset = (m.group(1) or "").strip()
        if preset and not text.startswith("/") and P_EVENT_QUESTION.search(preset):
            return None
        return preset

    @staticmethod
    def event_text_error(text):
        if not text:
            return "일정 내용을 글 한 줄로 보내세요. 예: 학년 협의회"
        if len(text) > EVENT_TEXT_LIMIT:
            return f"일정 내용이 너무 깁니다 ({EVENT_TEXT_LIMIT}자 이하로 줄여 보내세요)."
        if text.startswith("/") or text in COMMANDS or text in ARG_COMMANDS or DialogMixin.add_event_words(text) is not None:
            return "명령어로 보이는 글은 일정 내용으로 쓸 수 없습니다. 내용을 다시 보내거나 '취소' 를 보내세요."
        return None

    @staticmethod
    def plain_day(d):
        return f"{d.month}/{d.day}({WD[d.weekday()]})"

    def event_action(self, cid, dialog, action, message_id):
        """일정 추가 대화의 단추. 처리했으면 결과 글, 이 단계의 단추가 아니면 None."""
        step = dialog["step"]
        year, month = dialog.get("cal_month") or (date.today().year, date.today().month)
        if action == "nop":
            return ""
        if action.startswith("cm:") and step == "edate" and re.fullmatch(r"\d{6}", action[3:]):
            y, m = int(action[3:7]), int(action[7:9])
            if not (2000 <= y <= 2100 and 1 <= m <= 12):
                return self.reply(cid, "달력에 없는 달입니다.")
            return self.show_calendar(cid, dialog, message_id, y, m)
        if action.startswith("cd:") and step == "edate":
            try:
                picked = datetime.strptime(action[3:], "%Y%m%d").date()
            except ValueError:
                return self.reply(cid, "달력에 없는 날짜입니다.")
            dialog.update(date=picked, end=None, said=False)
            if dialog.get("text"):   # '일정 추가 학년 협의회' 처럼 내용을 함께 보냈으면 바로 확인
                return self.event_confirm(cid, dialog, message_id)
            dialog["step"] = "etext"
            return self.show(cid, message_id,
                             f"📅 {self.plain_day(picked)} · 일정 내용을 글 한 줄로 보내세요 ({EVENT_TEXT_LIMIT}자 이하). 예: 학년 협의회\n그만하려면 '취소'.",
                             [[{"text": "날짜 바꾸기", "callback_data": f"dlg:{dialog['id']}:ed"},
                               {"text": "취소", "callback_data": f"dlg:{dialog['id']}:cancel"}]])
        if action == "ed" and step in ("etext", "econfirm"):
            dialog["step"] = "edate"
            d = dialog.get("date") or date.today()
            return self.show_calendar(cid, dialog, message_id, d.year, d.month)
        if action in ("reg", "regd") and step == "econfirm":
            return self.register_event(cid, dialog, "deadline" if action == "regd" else "event", message_id)
        return None

    def event_text_input(self, cid, dialog, text):
        step = dialog["step"]
        if step == "edate":
            return self.reply(cid, "위 달력에서 날짜를 눌러 주세요. 그만하려면 '취소'.")
        if step == "econfirm":
            return self.reply(cid, "위의 [등록] 또는 [취소]를 눌러 주세요.")
        text = " ".join(text.split())
        error = self.event_text_error(text)
        if error:
            return self.reply(cid, error)
        said = self.event_parts(text, dated=True)
        dialog.update(text=said["text"], time=said["time"], until=said["until"])
        return self.event_confirm(cid, dialog, None)

    def event_confirm(self, cid, dialog, message_id):
        d, text = dialog["date"], dialog["text"]
        dialog["step"] = "econfirm"
        dup = self.db.one("SELECT id FROM events WHERE date = ? AND text = ?", (d.isoformat(), text))
        prompt = f"📅 {self.event_when(dialog)} {self.mask(text)} — 등록할까요?"
        if dialog.get("said") and d < date.today():
            prompt += "\n⚠ 지난 날짜입니다."
        if dup:
            prompt += "\n⚠ 같은 날 같은 내용이 이미 있습니다."
        holiday = holidays.holiday_name(d)
        if holiday:
            prompt += f"\n⚠ {holiday}입니다" if holiday.startswith("대체공휴일") else f"\n⚠ 공휴일({holiday})입니다"
        elif holidays.is_weekend(d):
            prompt += f"\n⚠ {'토요일' if d.weekday() == 5 else '일요일'}입니다"
        return self.show(cid, message_id, prompt, [
            [{"text": "그래도 등록" if dup else "등록", "callback_data": f"dlg:{dialog['id']}:reg"},
             {"text": "마감으로 등록", "callback_data": f"dlg:{dialog['id']}:regd"}],
            [{"text": "날짜 바꾸기", "callback_data": f"dlg:{dialog['id']}:ed"},
             {"text": "취소", "callback_data": f"dlg:{dialog['id']}:cancel"}]])

    def register_event(self, cid, dialog, kind, message_id):
        d, when = dialog["date"], self.event_when(dialog)
        text = dialog["text"] + (f" (~{dialog['until']})" if dialog.get("time") and dialog.get("until") else "")
        self.dialog = None   # 중복 클릭으로 두 번 등록하지 않음
        row = queries.insert_event(self.db, {"date": d.isoformat(), "kind": kind, "text": text, "time": dialog.get("time"),
                                             "end_date": dialog["end"].isoformat() if dialog.get("end") else None,
                                             "category": "제출·마감" if kind == "deadline" else "참고"})
        # 텔레그램에서 더한 것만 [방금 등록 취소] 로 지울 수 있음. 번호는 지우면 새 일정이 이어받을 수 있어 날짜·내용 앞 20자도 함께 적어 둠
        token = secrets.token_hex(3)   # 등록마다 하나 — 번호가 재사용돼도 옛 단추가 다른 일정을 지우지 못하게 단추에 함께 넣음
        entries = (self.db.get_meta("telegram_added_events") or [])[-19:] + [
            {"id": row["id"], "date": row["date"], "key": queries.added_event_key(text), "tok": token}]
        self.db.set_meta("telegram_added_events", entries)
        self.db.log(f"텔레그램에서 일정 추가 ({self.plain_day(d)} {'마감' if kind == 'deadline' else '일정'})")
        return self.show(cid, message_id,
                         f"✅ {when} {self.mask(dialog['text'])} 등록했습니다 ({'마감' if kind == 'deadline' else '일정'}). 달력에서 볼 수 있습니다.",
                         [[{"text": "방금 등록 취소", "callback_data": f"evu:{row['id']}:{token}"}]])

    def undo_event(self, cid, eid, message_id, token=""):
        # 취소 목록 읽기·검사·삭제·목록 갱신을 한 잠금 안에서 (화면에서 같은 번호를 지우고 다시 만드는 일과 엇갈리지 않게).
        # 텔레그램 답은 잠금을 푼 뒤에 보냄
        with self.db.lock:
            text = self._undo_event_locked(eid, token)
        return self.show(cid, message_id, text, [])

    def _undo_event_locked(self, eid, token):
        entries = self.db.get_meta("telegram_added_events") or []
        entry = next((e for e in entries if (e.get("id") if isinstance(e, dict) else e) == eid), None)
        if isinstance(entry, dict) and entry.get("tok") and entry["tok"] != token:
            entry = None   # 같은 번호를 이어받은 다른 등록의 단추가 아님 (이 단추는 이미 지워진 옛 등록의 것)
        if entry is None:
            return "이미 취소했거나 지울 수 없는 일정입니다."
        row = self.db.one("SELECT * FROM events WHERE id = ?", (eid,))
        rest = [e for e in entries if e is not entry]
        if not isinstance(entry, dict):   # 예전 형식(번호만): 같은 일정인지 확인할 수 없어 지우지 않음
            self.db.set_meta("telegram_added_events", rest)
            return "예전 방식으로 등록한 일정이라 같은 일정인지 확인할 수 없어 취소하지 않았습니다. 달력에서 직접 지워 주세요."
        # 그 번호의 지금 행이 등록한 그 일정(날짜·내용 앞 20자)일 때만 지움 — 화면에서 지운 번호를 새 일정이 이어받았을 수 있음
        if not row or row["item_id"] is not None or row["date"] != entry.get("date") \
                or queries.added_event_key(row["text"]) != entry.get("key"):
            self.db.set_meta("telegram_added_events", rest)
            return "이미 지워졌거나 바뀐 일정이라 취소하지 않았습니다."
        self.db.execute("DELETE FROM events WHERE id = ?", (eid,))
        queries.bump_events_rev(self.db)
        self.db.set_meta("telegram_added_events", rest)
        self.db.log("텔레그램에서 등록한 일정을 취소")
        return f"↩ 등록을 취소했습니다 ({self.plain_day(date.fromisoformat(row['date']))} {self.mask(row['text'] or '')})."

    @staticmethod
    def day_label(d, start, closed, event=False):
        """달력 칸에 쓸 글 (폰 7칸에서 잘리지 않게 보이는 글자 3자 이하, 0.5.88).
        일정 추가 달력: 공휴일은 숫자 뒤 '*' ('15*'), 주말은 요일 머리줄(🔴일·🔵토)로 구분하고 칸에는 숫자만.
        예전 '🔴15' 는 좁은 폰에서 '🔴1' 로 잘려 보였음 (선생님 신고 2026-11-10)."""
        if d == start:
            return f"▶{d.day}"
        if event:
            return f"{d.day}*" if holidays.holiday_name(d) else str(d.day)
        return f"({d.day})" if d in closed else str(d.day)

    def show_calendar(self, cid, dialog, message_id, year, month):
        if dialog["kind"] == "event":
            dialog["cal_month"] = (year, month)
            preset = f"\n내용: {cut(self.mask(dialog['text']), 40)}" if dialog.get("text") else ""
            first, last = holidays.year_range()
            text = (f"📅 일정을 넣을 날짜를 누르세요 (하루만 고릅니다).{preset}\n"
                    f"🔴일 🔵토 칸이 주말 · 숫자 뒤 * 는 공휴일 (공휴일 표: {first}~{last}년)")
            return self.show(cid, message_id, text, self.calendar_buttons(dialog, year, month))
        if dialog["kind"] in KIND:
            dialog["cal_month"] = (year, month)
            text = (f"{dialog['number']}번 {KIND[dialog['kind']]}증 날짜를 누르세요\n오늘 이후만 고를 수 있습니다. "
                    "(숫자)는 학사일정 휴업일·공휴일입니다.")
            return self.show(cid, message_id, text, self.calendar_buttons(dialog, year, month))
        start = dialog.get("cal_start")
        head = (f"{dialog['number']}번 결석 날짜\n"
                + (f"시작일 {start:%m/%d} · 끝나는 날을 누르세요 (같은 날을 또 누르거나 [하루만])"
                   if start else "결석이 시작되는 날을 누르세요"))
        text = head + "\n주말은 누를 수 있고 수업일 계산에서만 뺍니다. (숫자)는 학사일정 휴업일·공휴일입니다.\n글로 보내도 됩니다. 예: 10/29~11/3"
        dialog["cal_month"] = (year, month)
        return self.show(cid, message_id, text, self.calendar_buttons(dialog, year, month))

    def calendar_action(self, cid, dialog, action, message_id):
        """달력 단추. 처리했으면 결과 글, 아니면 None."""
        if dialog["kind"] in KIND and action in ("pd", "td") and dialog["step"] in ("time", "pdate"):
            if action == "pd":
                dialog["step"] = "pdate"
                today = date.today()
                return self.show_calendar(cid, dialog, message_id, today.year, today.month)
            dialog.pop("pass_day", None)   # 오늘로 돌아감
            return self.pass_time_prompt(cid, dialog, message_id)
        if dialog["kind"] in KIND and dialog["step"] == "pdate" and (action in ("nop",) or action.startswith(("cm:", "cd:"))):
            return self.pass_calendar_action(cid, dialog, action, message_id)
        if dialog["kind"] != "absence" or dialog["step"] != "date":
            return None
        year, month = dialog.get("cal_month") or (date.today().year, date.today().month)
        if action == "nop":
            return ""
        if action.startswith("cm:") and re.fullmatch(r"\d{6}", action[3:]):
            y, m = int(action[3:7]), int(action[7:9])
            if not (2000 <= y <= 2100 and 1 <= m <= 12):
                return self.reply(cid, "달력에 없는 달입니다.")
            return self.show_calendar(cid, dialog, message_id, y, m)
        if action == "cr":
            dialog.pop("cal_start", None)
            return self.show_calendar(cid, dialog, message_id, year, month)
        if action == "one" and dialog.get("cal_start"):
            return self.finish_calendar(cid, dialog, dialog["cal_start"], dialog["cal_start"], message_id)
        if action.startswith("cd:"):
            try:
                picked = datetime.strptime(action[3:], "%Y%m%d").date()
            except ValueError:
                return self.reply(cid, "달력에 없는 날짜입니다.")
            start = dialog.get("cal_start")
            if start is None or picked < start:   # 첫 선택이거나 시작일보다 앞이면 새 시작일
                dialog["cal_start"] = picked
                return self.show_calendar(cid, dialog, message_id, picked.year, picked.month)
            return self.finish_calendar(cid, dialog, start, picked, message_id)
        return None

    def pass_calendar_action(self, cid, dialog, action, message_id):
        if action == "nop":
            return ""
        if action.startswith("cm:"):
            if not re.fullmatch(r"\d{6}", action[3:]) or not (2000 <= int(action[3:7]) <= 2100 and 1 <= int(action[7:9]) <= 12):
                return self.reply(cid, "달력에 없는 달입니다.")
            return self.show_calendar(cid, dialog, message_id, int(action[3:7]), int(action[7:9]))
        try:
            picked = datetime.strptime(action[3:], "%Y%m%d").date()
        except ValueError:
            return self.reply(cid, "달력에 없는 날짜입니다.")
        if picked < date.today():
            return self.reply(cid, "지난 날짜는 고를 수 없습니다. 오늘 이후 날짜를 누르세요.")
        if picked == date.today():
            dialog.pop("pass_day", None)
        else:
            dialog["pass_day"] = picked
        return self.pass_time_prompt(cid, dialog, message_id)

    def finish_calendar(self, cid, dialog, start, end, message_id):
        period = f"{start.isoformat()}~{end.isoformat()}"
        dialog.pop("cal_start", None)
        text = self.confirm_absence(cid, dialog, period, message_id)
        if dialog["step"] == "date":   # 저장할 수 없는 기간(학사일정 없음 등): 달력으로 다시
            self.show_calendar(cid, dialog, message_id, start.year, start.month)
        return text

    def dialog_absence_fields(self, dialog, period):
        students = [s for s in self.db.students() if s["number"] == dialog["number"]]
        if len(students) != 1 or students[0]["name"] != dialog["student_name"]:
            raise absence.AbsenceError("학생 명단이 바뀌었습니다. 메뉴에서 다시 시작하세요.")
        if len(period) > 100:
            raise absence.AbsenceError("날짜만 100자 안쪽으로 보내세요. 예: 10/29~11/3")
        return absence.parse_command(
            f"{students[0]['name']} {dialog['number']} {dialog['type']} {period}")

    def create_absence(self, cid, text):
        try:
            fields = absence.parse_command(text)
            dates = self.validate_absence(fields)
        except absence.AbsenceError as e:
            return self.reply(cid, str(e))
        if self.absence_duplicates(fields["student_number"], fields["student_name"], fields["start_date"], fields["end_date"]):
            # 이미 신청한 기간과 겹치면 한 줄 명령도 바로 저장하지 않고 확인을 거침 (단계별 입력과 같은 화면)
            self.dialog = {"id": secrets.token_hex(6), "kind": "absence", "step": "date", "number": fields["student_number"],
                           "student_name": fields["student_name"], "type": fields["reason"],
                           "expires": time.monotonic() + DIALOG_TTL}
            return self.confirm_absence(cid, self.dialog, f"{fields['start_date']}~{fields['end_date']}")
        return self.save_absence(cid, fields, dates)

    def absence_duplicates(self, number, name, start, end):
        """같은 학생의 겹치는 결석계 줄들 (이름·사유 없이 발급 번호와 기간만)."""
        rows = self.db.query(
            "SELECT serial, start_date, end_date FROM absences WHERE (student_number = ? OR student_name = ?) "
            "AND start_date <= ? AND end_date >= ? ORDER BY start_date", (number, name, end, start))
        return [f"결석계 {r['serial']} ({fmt_range(r['start_date'], r['end_date'])})" for r in rows]

    def pass_duplicates(self, kind, number, name, day, time_out):
        """같은 학생의 같은 날 조퇴·외출 발급, 학부모 확인 대기 중인 신청, 그날을 덮는 결석계."""
        notes = []
        for r in self.db.query(
                "SELECT serial, kind, time_out FROM passes WHERE (student_number = ? OR student_name = ?) "
                "AND date = ? AND status != 'cancelled' ORDER BY time_out, id", (number, name, day)):
            notes.append(f"{KIND[r['kind']]}증 {r['serial']} 발급 ({r['time_out'] or '시각 없음'})")
        for p in (self.db.get_meta("telegram_pending") or {}).values():
            if p.get("stage") == "confirm" and p["number"] == number and p["date"] == day:
                notes.append(f"{KIND[p['kind']]}증 {self.pass_when(p)} 학부모 확인 대기 중")
        notes += self.absence_duplicates(number, name, day, day)
        return notes

    def show_duplicate_warning(self, cid, head, notes, yes_label, yes_data, no_data, message_id=None):
        text = f"⚠ {head}\n이미 있는 기록:\n" + "\n".join(f"- {n}" for n in notes[:5]) + "\n그래도 계속할까요?"
        return self.show(cid, message_id, text, [[{"text": yes_label, "callback_data": yes_data},
                                                  {"text": "취소", "callback_data": no_data}]])

    def validate_absence(self, fields):
        students = [s for s in self.db.students() if s["number"] == fields["student_number"]]
        if len(students) != 1 or students[0]["name"] != fields["student_name"]:
            raise absence.AbsenceError("입력한 번호·이름이 학생 명단과 일치하지 않습니다. 앱의 명단을 확인하세요.")
        dates = absence.school_dates(
            self.db, date.fromisoformat(fields["start_date"]), date.fromisoformat(fields["end_date"]),
            self.config["grade"], require_calendar=True)
        if not dates:
            raise absence.AbsenceError("해당 기간에는 결석 처리할 수업일이 없습니다. 주말·공휴일·휴업일을 제외했습니다.")
        return dates

    def save_absence(self, cid, fields, dates):
        saved = absence.save(self.db, fields)
        register.absorb_drafts(self.db, saved, self.config["grade"])   # 출석부 초안과 같은 날이 겹치지 않게 (0.6.22)
        return self.reply(cid, (
            f"✅ {fields['student_number']}번 결석계를 앱에 저장했습니다.\n"
            f"{fields['start_date']}~{fields['end_date']} · {len(dates)}일 (주말·공휴일·휴업일 제외)\n"
            f"작성 번호 {saved['serial']}\n상세 내용과 인쇄는 앱의 출결 → 결석계에서 확인하세요."))

    # ---- 조퇴증·외출증 (번호로, 사유는 단추로) ----
    def start_pass(self, cid, kind, args, now=None, day=None):
        word = KIND[kind]
        if not args:
            return self.begin_dialog(cid, kind)
        if not args[0].isdigit():
            return self.reply(cid, f"번호를 함께 보내세요. 예) {word} 7" + (" 13:30 14:30" if kind == "out" else " 13:30"))
        number = int(args[0])
        students = [s for s in self.db.students() if s["number"] == number]
        if len(students) != 1:
            return self.reply(cid, f"학생 명단에 {number}번이 없습니다 (또는 번호 중복). 업무 데스크의 학생 명단을 확인하세요.")
        if len(args) > (3 if kind == "out" else 2):
            return self.reply(cid, "번호와 시각만 보내세요. 예) " + ("외출 7 13:30 14:30" if kind == "out" else "조퇴 7 13:30"))
        times = [parse_time(a) for a in args[1:3]]
        if any(t is None for t in times):
            return self.reply(cid, "시각은 13:30 이나 1330 처럼 보내세요.")
        time_out = times[0] if times else rounded_now(now)
        time_return = (times[1] if len(times) > 1 else plus_hour(time_out)) if kind == "out" else None
        if time_return and time_return <= time_out:
            return self.reply(cid, "복귀 시각은 나가는 시각보다 뒤여야 합니다. 예: 13:30 14:30")
        self.dialog = None
        pending = {k: v for k, v in (self.db.get_meta("telegram_pending") or {}).items()}
        pid = secrets.token_hex(3)
        pending[pid] = {"kind": kind, "number": number, "time_out": time_out, "time_return": time_return,
                        "date": (day or (now or datetime.now()).date()).isoformat()}
        self.db.set_meta("telegram_pending", dict(list(pending.items())[-20:]))   # 최근 20개만 (학부모 확인 대기 포함)
        when = self.pass_when(pending[pid])
        notes = self.pass_duplicates(kind, number, students[0]["name"], pending[pid]["date"], time_out)
        if notes:   # 신청할 때 이미 있는 기록이 있으면 먼저 알리고, [그래도 신청] 을 눌러야 사유 고르기로 감
            pending[pid]["stage"] = "dup"
            self.db.set_meta("telegram_pending", dict(list(pending.items())[-20:]))
            self.show_duplicate_warning(cid, f"{number}번 {self.student_name(students[0]['name'])} {word}증 {when} — 중복 신청일 수 있습니다",
                                        notes, "그래도 신청", f"dk:{pid}:1", f"px:{pid}")
            return "중복 확인"
        buttons = [[{"text": r, "callback_data": f"pr:{pid}:{i}"}] for i, r in enumerate(REASONS[kind])]
        buttons.append([{"text": "사유 없이 발급", "callback_data": f"pr:{pid}:-"},
                        {"text": "취소", "callback_data": f"px:{pid}"}])
        text = f"🎫 {number}번 {self.student_name(students[0]['name'])} {word}증 {when}\n사유를 고르면 발급합니다."
        self.send(text, cid, buttons)
        return text

    @staticmethod
    def pass_when(p):
        """'13:30' 또는 '13:30~14:30', 오늘이 아니면 앞에 날짜 ('11/3(화) 13:30')."""
        when = p["time_out"] + (f"~{p['time_return']}" if p["time_return"] else "")
        return when if p["date"] == date.today().isoformat() else f"{fmt_day(p['date'], date.today())} {when}"

    def finish_pass(self, pid, choice, stage="reason"):
        """증 발급 2단계. stage 'reason': 사유를 고르면 학부모 확인 대기로 / 'confirm': 학부모 확인함(1)·거절(0)이면 발급.
        choice None 은 취소. 학부모 확인을 거치기 전에는 발급하지 않음 (사용자 결정 2026-10-30)."""
        pending = self.db.get_meta("telegram_pending") or {}
        p = pending.get(pid)
        if not p:
            return "이미 처리했거나 오래된 요청입니다."
        word = KIND[p["kind"]]
        if choice is None:
            pending.pop(pid)
            self.db.set_meta("telegram_pending", pending)
            return f"취소했습니다 ({p['number']}번 {word}증)."
        students = [s for s in self.db.students() if s["number"] == p["number"]]
        if len(students) != 1:
            return f"학생 명단에 {p['number']}번이 없습니다."
        who = f"{p['number']}번 {self.student_name(students[0]['name'])}"
        when = self.pass_when(p)
        if stage == "reason":
            if p.get("stage") == "dup":
                return "먼저 중복 확인에서 [그래도 신청]을 눌러 주세요."
            if p.get("stage") != "confirm":   # 사유 단추를 또 눌러도 처음 고른 사유·확인 단추를 그대로 둠
                reasons = REASONS[p["kind"]]
                p["reason"] = reasons[int(choice)] if choice.isdigit() and int(choice) < len(reasons) else ""
                p["stage"] = "confirm"
                self.db.set_meta("telegram_pending", pending)
            self.last_confirm_pid = pid
            phone = students[0]["parent_phone"]
            # 학부모 연락처는 확인 알림에만 (사용자 결정 2026-10-30). 사유는 싣지 않음
            return (f"📞 {who} {word}증 {when}\n학부모 연락처: {phone or '없음 (학생 명단에서 입력하세요)'}\n"
                    "학부모와 통화해 확인한 뒤 [학부모 확인함]을 누르면 발급합니다.")
        if p.get("stage") != "confirm":
            return "먼저 사유를 골라 주세요."
        pending.pop(pid)
        self.db.set_meta("telegram_pending", pending)
        if choice != "1":
            return f"🚫 {who} {word}증을 거절했습니다. 발급하지 않았습니다."
        saved = queries.issue_pass(self.db, {
            "kind": p["kind"], "student_name": students[0]["name"], "student_number": p["number"],
            "date": p["date"], "time_out": p["time_out"], "time_return": p["time_return"],
            "reason": p.get("reason", ""), "guardian_ok": 1, "share_reason": 0,
        })
        self.last_issued_pass_id = saved["id"]
        # 이름·사유는 답장에 쓰지 않음
        return (f"✅ {who} {word}증 발급 (학부모 확인) · {when}\n"
                f"발급 번호 {saved['serial']}\n인쇄할지, 학생에게 줄 웹 링크를 받을지 고르세요.")

    def queue_print(self, p, who):
        """기본 프린터로 인쇄를 요청하고 알릴 글을 돌려줌. 시작하지 못하면 대기열에서 빼서 나중에 되살아나지 않게 함."""
        printing.enqueue(self.db, int(p["id"]))
        try:
            started = printing.start_silent_pass(self.config, int(p["id"]))
        except printing.PrintError as e:
            printing.dequeue(self.db, int(p["id"]))
            return f"⚠️ {who} 자동 인쇄를 시작하지 못했습니다: {e}\n업무 데스크가 켜져 있는지 확인하세요."
        return f"🖨️ {who}을 기본 프린터로 {'보냈습니다.' if started else '보내는 중입니다.'}"
