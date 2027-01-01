"""텔레그램 봇: 시간표·우리 반 지금 수업·같이 비는 시간.

Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .. import bell
from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수


class TimetableMixin:
    def lessons_text(self, text, today=None):
        today = today or date.today()
        if queries.my_lessons(self.db, self.config, today) is None:
            return "불러온 시간표가 없습니다. 업무 데스크 → 시간표에서 학교 시간표 엑셀을 불러오세요."
        lines = []
        days = assist.lesson_days(text, today)
        if not days:   # 12-09 금요일 '내일 수업'(토)·주말 '오늘': 예전엔 오늘 수업을 보여 줌 → 다음 월요일
            days = [today + timedelta(days=7 - today.weekday())]
            lines.append("주말이라 다음 월요일을 보여 드립니다.")
        for d in days:
            ls = queries.day_lessons(self.db, self.config, d)
            lines.append(f"📚 {fmt_day(d.isoformat(), today)} 내 수업 {len(ls)}시간")
            lines += [f"  {l['p']}교시{' ' + l['start'] if l.get('start') else ''} {l['cls']} {l['subj']}"
                      + (" (교체)" if l["moved"] else "") + queries.note_text(l) for l in ls] or ["  없음"]
        return "\n".join(lines)

    # ---- 시간표: 학급 시간표·지금 수업·같이 비는 시간 (0.5.65, 선생님 이름·학급·과목·교시만, 학생 이름 없음) ----
    def timetable_command(self, cid, kind, args, today=None, now=None):
        today = today or date.today()
        if kind == "progress":       # 수업 진도표 R4 — 시간표 없이 진도표만으로도
            text = self.progress_text(args.get("cls", ""))
            out = self.reply(cid, text)
            if text.startswith("📘"):
                self.db.log("텔레그램으로 반별 진도를 답함")
            return out
        tt = self.db.get_meta("timetable")
        if not tt:
            return self.reply(cid, "불러온 시간표가 없습니다. 업무 데스크 → 시간표에서 학교 시간표 엑셀을 불러오세요.")
        if kind == "free":
            return self.begin_free(cid, tt, args, today)
        cls = timetable.find_class(tt, args["cls"])
        if not cls:
            return self.reply(cid, f"시간표에 {args['cls']} 학급이 없습니다. 예: 2-3 시간표 (학급: {', '.join(timetable.class_list(tt)[:8])}…)")
        if kind == "class_now":
            return self.reply(cid, self.mask(self.class_now_text(tt, cls, now or datetime.now())))
        days = assist.lesson_days(args["text"], today)[:5]
        weekend = not days
        if weekend:   # 주말이라 수업일이 없으면 다음 월요일
            days = [today + timedelta(days=7 - today.weekday())]
        text = "\n".join(self.class_day_text(tt, cls, d, today) for d in days)
        if weekend:
            text = "주말이라 다음 월요일을 보여 드립니다.\n" + text
        return self.reply(cid, self.mask(text))

    # ---- 전자칠판을 휴대폰 QR 로 열기 (12-15, desk/lessonboard.py scan) ----
    def board_scan(self, cid, code):
        from .. import lessonboard
        from ..evalcloud import EvalCloudError
        sync, cloud = getattr(self, "lessonboard", None), getattr(self, "evalcloud", None)
        if sync is None or cloud is None:
            return self.reply(cid, "⚠️ 지금은 전자칠판을 열 수 없어요. 업무 데스크를 다시 켠 뒤 QR 을 다시 찍어 주세요.")
        try:
            with sync.lock:
                lessonboard.scan(self.db, cloud, code)
        except (lessonboard.BoardError, EvalCloudError) as e:
            return self.reply(cid, f"⚠️ 전자칠판을 열지 못했어요: {e}")
        return self.reply(cid, "✅ 전자칠판을 열었어요. 칠판 화면이 몇 초 안에 수업 화면으로 바뀌어요.")

    def remember_bot_name(self):
        """칠판 QR 에 넣을 봇 이름(@ 뒤)을 기억하고, 칠판 링크가 있으면 바로 올림."""
        try:
            name = (self.api("getMe", {}, timeout=15) or {}).get("username")
        except Exception:
            return
        if name and name != self.db.get_meta("telegram_bot_user"):
            self.db.set_meta("telegram_bot_user", name)
        sync, cloud = getattr(self, "lessonboard", None), getattr(self, "evalcloud", None)
        if sync is not None and cloud is not None:
            from .. import lessonboard
            try:
                with sync.lock:
                    lessonboard.publish_bot(self.db, cloud)
            except Exception as e:   # 인터넷이 안 되면 칠판 맞추기(2분)가 다시 올림
                self.db.log(f"전자칠판 봇 이름 올리기 못 함: {type(e).__name__}", "warn")

    def progress_text(self, want=""):
        """반별 다음 차시(수업 진도표 R4). 과목·반·차시 제목·자료 이름만 — 학생 정보 없음, 자료 주소는 안 보냄."""
        from .. import lessons
        rows = []
        for c in lessons.all_courses(self.db):
            for cls in c["classes"]:
                if want and cls != want and not (want.isdigit() and cls.endswith(f"-{want}")):
                    continue
                steps = {s["id"]: s for s in c["steps"]}
                s = steps.get(c["next"].get(cls))
                n = len(c["done"].get(cls) or {})
                if s:
                    links = ", ".join(l["title"] for l in s["links"][:3])
                    rows.append(f"• {cls} {c['title']}: 다음 {s['no']}차시 {s['title']}" + (f" (자료: {links})" if links else "")
                                + f" — {n}/{len(c['steps'])}")
                else:
                    rows.append(f"• {cls} {c['title']}: " + ("모두 했어요" if c["steps"] else "차시를 아직 안 넣었어요"))
        if not rows:
            return (f"{want}{'' if '-' in want or not want else '반'} 진도표가 없습니다. " if want else "진도표가 없습니다. ") + \
                "업무 데스크 왼쪽 메뉴 [수업] 에서 만들 수 있습니다."
        return "📘 반별 수업 진도\n" + "\n".join(rows[:30])

    def period_span(self, p):
        t = (self.db.get_meta("timetable_periods") or {}).get(str(p)) or {}
        return f" {t['start']}~{t.get('end', '')}" if t.get("start") else ""

    def class_day_text(self, tt, cls, d, today):
        swaps = self.db.get_meta("timetable_swaps") or []
        lessons = timetable.class_lessons_on(tt, cls, d, swaps)
        note = timetable.day_note(queries.school_day_events(self.db, d, d), d, timetable.grade_of(cls))
        lines = [f"📚 {fmt_day(d.isoformat(), today)} {cls} 시간표 {len({l['period'] for l in lessons})}시간"]
        if note:
            lines.append((f"⛔ 수업 없음({note['text'][:30]})" if note["level"] == "off" else f"⚠ 학사일정 확인({note['text'][:30]})"))
        lines += [f"  {l['period']}교시{self.period_span(l['period'])} {l['subj']} {l['teacher']}" + (" (교체)" if l["moved"] else "")
                  for l in lessons] or ["  없음"]
        return "\n".join(lines)

    def class_now_text(self, tt, cls, now):
        """지금(쉬는 시간이면 다음) 교시의 과목·선생님. 교시 시간은 시간표 화면에서 정한 것(meta.timetable_periods)."""
        periods = self.db.get_meta("timetable_periods") or bell.DEFAULT_PERIODS   # 안 정했으면 화면처럼 기본 교시표
        today = now.date()
        if today.weekday() >= len(tt["days"]) or today.weekday() >= 5:
            return f"오늘은 주말이라 {cls} 수업이 없습니다."
        lessons = timetable.class_lessons_on(tt, cls, today, self.db.get_meta("timetable_swaps") or [])
        note = timetable.day_note(queries.school_day_events(self.db, today, today), today, timetable.grade_of(cls))
        if note and note["level"] == "off":
            return f"⛔ 오늘은 {cls} 수업이 없는 날입니다 ({note['text'][:30]})."
        spans = []
        for p, t in periods.items():
            try:
                start = datetime.combine(today, datetime.strptime(t["start"], "%H:%M").time())
                end = datetime.combine(today, datetime.strptime(t["end"], "%H:%M").time())
            except (KeyError, ValueError, TypeError):
                continue
            spans.append((int(p), start, end))
        spans.sort()

        def who(p):
            rows = [l for l in lessons if l["period"] == p]
            return " · ".join(f"{l['subj']} {l['teacher']}" + (" (교체)" if l["moved"] else "") for l in rows) or "수업 없음"
        warn = f"\n⚠ 학사일정 확인({note['text'][:30]})" if note else ""
        for p, start, end in spans:
            if start <= now < end:
                return f"🔔 지금 {cls} {p}교시 ({start:%H:%M}~{end:%H:%M})\n  {who(p)}{warn}"
        upcoming = [x for x in spans if x[1] > now]
        if upcoming:
            p, start, end = upcoming[0]
            lead = "아직 수업 전입니다" if now < spans[0][1] else "지금은 쉬는 시간입니다"
            return f"⏳ {lead}. 다음은 {cls} {p}교시 ({start:%H:%M}~{end:%H:%M})\n  {who(p)}{warn}"
        return f"오늘 {cls} 수업이 모두 끝났습니다."

    def free_candidates(self, tt, name):
        """이름에 맞는 선생님 번호들 (이름이 정확히 같은 사람이 있으면 그들, 없으면 이름에 낱말이 든 사람)."""
        exact = [t["id"] for t in tt["teachers"] if t["name"].replace(" ", "") == name]
        return exact or [t["id"] for t in tt["teachers"] if name in t["name"].replace(" ", "")]

    def teacher_label(self, tt, tid):
        from collections import Counter
        t = tt["teachers"][tid]
        subj = Counter(l["subj"] for l in t["lessons"].values() if l.get("subj")).most_common(1)
        return t["name"] + (f" ({subj[0][0]})" if subj else "")

    def begin_free(self, cid, tt, args, today):
        if not args["names"]:
            return self.reply(cid, "같이 비는 시간을 볼 선생님 이름을 함께 보내세요. 예: 빈 시간 김철수 이영희 (나는 자동으로 들어갑니다)")
        groups = []
        # 12-09 결정 마: 화면에서 저장한 모임 이름('빈 시간 과학과 협의회')이면 그 선생님들로 (나는 따로 들어감)
        from .. import ttgroups
        me = self.db.get_meta("timetable_me")
        saved = ttgroups.find(self.db, "".join(args["names"]))
        if saved:
            tids, missing = ttgroups.resolve(tt, saved)
            tids = [t for t in tids if t != me]
            if not tids:
                return self.reply(cid, f"'{saved['name']}' 모임의 선생님을 지금 시간표에서 찾지 못했습니다.")
            text = self.free_text(tt, tids, args["next"], today)
            head = f"👥 모임 '{saved['name']}'" + (f" (시간표에 없는 분: {', '.join(missing)})" if missing else "")
            return self.reply(cid, self.mask(head + "\n" + text))
        for name in args["names"]:
            found = self.free_candidates(tt, name)
            if not found:
                return self.reply(cid, f"시간표에서 '{name}' 선생님을 찾지 못했습니다. 이름을 다시 확인하세요.")
            groups.append(found[:9])
        dialog = {"id": secrets.token_hex(6), "kind": "free", "step": "pick", "names": args["names"], "groups": groups,
                  "chosen": [g[0] if len(g) == 1 else None for g in groups], "next": args["next"],
                  "expires": time.monotonic() + DIALOG_TTL}
        if None not in dialog["chosen"]:
            return self.reply(cid, self.mask(self.free_text(tt, dialog["chosen"], args["next"], today)))
        self.dialog = dialog
        return self.free_ask(cid, tt, dialog, None)

    def free_ask(self, cid, tt, dialog, message_id):
        idx = dialog["chosen"].index(None)
        cands = dialog["groups"][idx]
        text = (f"'{dialog['names'][idx]}' 이(가) 여러 명입니다. 번호를 보내거나 단추를 누르세요.\n"
                + "\n".join(f"{n}. {self.teacher_label(tt, tid)}" for n, tid in enumerate(cands, 1)))
        buttons = [[{"text": f"{n}", "callback_data": f"dlg:{dialog['id']}:fp:{n}"} for n in range(1, len(cands) + 1)],
                   [{"text": "취소", "callback_data": f"dlg:{dialog['id']}:cancel"}]]
        return self.show(cid, message_id, text, buttons)

    def free_pick(self, cid, dialog, choice, message_id=None):
        tt = self.db.get_meta("timetable")
        if not tt or dialog["step"] != "pick" or None not in dialog["chosen"]:
            return self.reply(cid, "이미 처리했거나 오래된 선택입니다. 다시 보내 주세요.")
        idx = dialog["chosen"].index(None)
        cands = dialog["groups"][idx]
        if not choice.isdigit() or not 1 <= int(choice) <= len(cands):
            return self.reply(cid, f"1~{len(cands)} 번호를 보내거나 단추를 눌러 주세요. 그만하려면 '취소'.")
        dialog["chosen"][idx] = cands[int(choice) - 1]
        if None in dialog["chosen"]:
            return self.free_ask(cid, tt, dialog, message_id)
        self.dialog = None
        return self.show(cid, message_id, self.mask(self.free_text(tt, dialog["chosen"], dialog["next"], date.today())), [])

    def free_text(self, tt, tids, nxt, today):
        """'나' 와 고른 선생님들이 모두 비는 교시 (이번 주는 남은 날만, 다음 주는 월~)."""
        me = self.db.get_meta("timetable_me")
        notes = []
        if me is not None and 0 <= me < len(tt["teachers"]):
            tids = [me] + [t for t in tids if t != me]
        else:
            notes.append("(내 이름이 시간표에 정해져 있지 않아 '나' 는 빼고 계산했습니다)")
        tids = list(dict.fromkeys(tids))
        mon = timetable.monday(today)
        if nxt or today.weekday() >= 5:
            mon += timedelta(days=7)
            if not nxt:
                notes.append("(이번 주는 끝나서 다음 주로 계산했습니다)")
        evs = queries.school_day_events(self.db, mon, mon + timedelta(days=6))
        periods = self.db.get_meta("timetable_periods") or {}
        cells = [c for c in timetable.common_free(tt, tids, mon, self.db.get_meta("timetable_swaps") or [], evs)
                 if c["date"] >= today.isoformat() and not (c["note"] and c["note"]["level"] == "off")]
        names = {t: ("나" if t == me else tt["teachers"][t]["name"]) for t in tids}

        def span(p):
            t = periods.get(str(p)) or {}
            return f" {t['start']}~{t.get('end', '')}" if t.get("start") else ""
        week = f"{'다음' if mon > timetable.monday(today) else '이번'} 주 {mon.month}/{mon.day}~{(mon + timedelta(days=6)).month}/{(mon + timedelta(days=6)).day}"
        lines = [f"🕒 같이 비는 시간 · {' · '.join(names[t] for t in tids)} · {week}"]
        allfree = [c for c in cells if len(c["free"]) == len(tids)]
        if allfree:
            by_day = {}
            for c in allfree:
                by_day.setdefault((c["date"], c["day"], bool(c["note"])), []).append(c)
            for (d, day, maybe), cs in by_day.items():
                dd = date.fromisoformat(d)
                lines.append(f"  {day}({dd.month}/{dd.day}) " + ", ".join(f"{c['period']}교시{span(c['period'])}" for c in cs)
                             + (" ⚠ 학사일정 확인" if maybe else ""))
        else:
            best = timetable.rank_free(cells)[:10]
            lines.append("모두 비는 시간이 없습니다." + (" 많이 비는 순:" if best else ""))
            for c in best:
                dd = date.fromisoformat(c["date"])
                busy = ", ".join(names[b["tid"]] + (f"({' '.join(x for x in (b.get('cls'), b.get('subj')) if x)})" if b.get("cls") or b.get("subj") else "")
                                 for b in c["busy_lessons"])
                lines.append(f"  {c['day']}({dd.month}/{dd.day}) {c['period']}교시{span(c['period'])} · "
                             f"{c['total']}명 중 {c['free_n']}명 빔 · 수업: {busy}"
                             + (" ⚠ 학사일정 확인" if c["note"] else ""))
        near = [c for c in cells if allfree and len(tids) > 2 and len(c["free"]) == len(tids) - 1]
        if near:
            lines.append("거의 다 비는 시간 (한 명만 수업):")
            for c in near[:5]:
                dd = date.fromisoformat(c["date"])
                lines.append(f"  {c['day']}({dd.month}/{dd.day}) {c['period']}교시{span(c['period'])} · 수업: "
                             + ", ".join(names[t] for t in c["busy"]))
        return "\n".join(lines + notes)
