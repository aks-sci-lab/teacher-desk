"""에이전트가 내놓은 할 일 → 화면 카드 (에이전트 AG2, 2026-12-26).

AI 답의 '카드' 한 장(우리말 칸)을 지금 AI 채팅 카드와 같은 모양(desk/chatact.py plan_*)으로 바꾸고, 미심쩍은 것은 비우거나 경고를 붙임.
여기서는 아무것도 넣거나 보내지 않음 — 넣기는 화면(web/js/aidock-agent.js)에서 선생님이 고른 뒤.

지키는 것(규칙 7 검토 꼭 고칠 것 4):
- 카드는 모두 5장까지. 쪽지는 1장, 선생님이 받는 분을 여럿 말했으면 그 수만큼.
- 쪽지 받는 분은 **선생님 글에 나온 이름·부서**이거나 답장하는 쪽지의 보낸 분일 때만 채움. 쪽지·공문 속 글이 시킨 받는 분은 비우고 경고.
- 결석계·증은 그 학생이 선생님 글이나 열어 둔 자료에 없으면 경고. '화면 열기' 카드는 없음.
"""

import re
from datetime import date, timedelta

from . import absence, callname, chatact, coolsend, extract, holidays, queries

MAX_CARDS = 5
KINDS = {"일정": "event", "마감": "event", "할 일": "todo", "할일": "todo", "쪽지": "cool", "답장": "cool", "결석계": "absence",
         "조퇴증": "pass", "외출증": "pass", "문서": "doc"}
ABS_REASON = {"질병": "질병(병결)", "출석인정": "출석인정", "미인정": "미인정", "기타": "기타"}
# AI 가 '일정'이라고 적어도 마감인 것: 내용이 마감이거나, 선생님이 '마감 (일정) 넣어 줘'라고 한 것
P_DUE = re.compile(r"마감(?!\s*(?:후|뒤|회의|협의))|기한|(?:제출|회신)\s*$")
P_DUE_ASK = re.compile(r"마감\s*(?:일|날|기한)?\s*(?:일정|날짜)?\s*(?:을|를|도|은|만|으로|로)?\s*(?:(?:달력|일정|캘린더)\s*(?:에도|에|으로)?)?\s*(?:좀\s*)?(?:넣|추가|등록|표시|잡|적|올|기록|저장)")
P_CLOCK = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")

GUIDE = """카드 종류와 칸 (모르는 칸은 빈 글로 두고 지어내지 않는다):
- 일정: 그날 열리거나 하는 일(회의·행사·수업). 날짜, 끝날짜(여러 날일 때만), 시각(시작하는 시각, 여러 날이면 비움), 내용, 자료번호(받은 자료에서 나온 것이면 그 번호)
- 마감: 그날까지 내거나 끝내야 하는 일(제출·신청·회신·입력). '마감 일정'을 넣어 달라고 하면 이것. 날짜(마감하는 날), 시각(마감 시각), 내용, 자료번호
- 할 일: 내용, 날짜, 시각, 자료번호
- 쪽지: 받는분(선생님이 말한 이름이나 부서만), 부서전체(부서 모두에게면 true), 제목(무슨 일인지 짧게), 내용(정중한 3~5줄)
- 답장: 자료번호(답장할 쪽지), 내용
- 결석계: 학생(번호나 이름), 날짜, 끝날짜, 결석종류(질병·출석인정·미인정·기타)
- 조퇴증·외출증: 학생, 날짜, 나가는시각, 돌아오는시각
- 문서: 내용(무엇을 쓸지 한 줄)"""


class Drop(Exception):
    """이 카드는 못 만듦(까닭을 '한 일'에 적음)."""


def squash(s):
    return re.sub(r"\s+", "", str(s or ""))


def _text(card, key, n=300):
    v = card.get(key)
    return re.sub(r"[ \t]+", " ", str(v)).strip()[:n] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ""


def _date(card, key, warn, what="날짜"):
    v = _text(card, key, 40)
    if not v:
        return None
    try:
        return date.fromisoformat(v[:10])
    except ValueError:
        warn.append(f"{what}를 알아듣지 못했어요: {v[:20]}")
        return None


def _time(card, key):
    m = P_CLOCK.match(_text(card, key, 10))
    return f"{int(m.group(1)):02d}:{m.group(2)}" if m else ""


class Maker:
    """부탁 하나의 카드들. items: AI 에게 본문까지 보여 준 받은 자료 {번호: 자료}, opened: 채팅할 때 열어 둔 자료."""

    def __init__(self, db, config, ask, items=None, opened=None, today=None):
        self.db, self.config, self.ask = db, config, ask
        self.items, self.opened = items or {}, opened
        self.today = today or date.today()
        self.cards, self.dropped = [], []
        self.one_event = False   # 일정·마감 카드가 하나뿐인가
        self.people = set()      # 쪽지 카드에 이미 쓴 받는 분

    def add_all(self, cards):
        cards = cards if isinstance(cards, list) else []
        self.one_event = sum(isinstance(c, dict) and KINDS.get(_text(c, "종류", 20)) == "event" for c in cards) == 1
        for c in cards:
            kind = KINDS.get(_text(c, "종류", 20)) if isinstance(c, dict) else None
            name = _text(c, "종류", 20) if isinstance(c, dict) else ""
            if not kind:
                self.dropped.append(f"할 수 없는 일이라 뺐어요: {name or '모르는 카드'}")
            elif len(self.cards) >= MAX_CARDS:
                self.dropped.append(f"한 번에 {MAX_CARDS}장까지라 뺐어요: {name} {_text(c, '내용', 30)}".strip())
            else:
                try:
                    self.cards.append(getattr(self, "_" + kind)(c))
                except Drop as e:
                    self.dropped.append(str(e))
        return self.cards

    # ---------------------------------------------------------------- 일정·할 일
    def _item_id(self, card):
        """AI 가 적은 자료번호는 이번에 보여 준 자료일 때만."""
        v = _text(card, "자료번호", 12)
        return int(v) if v.isdigit() and int(v) in self.items else None

    def _day_warn(self, d, warn):
        if d < self.today:
            warn.append("지난 날짜입니다.")
        off = holidays.day_off(d)
        if off:
            warn.append(f"{off}입니다.")

    def _week_warn(self, d, warn):
        """'다음 주 수요일'을 한 주 어긋나게 잡았으면 알림 (앱의 날짜 규칙 desk/extract.py 와 견줌)."""
        for m in extract.P_REL_WEEK.finditer(self.ask):
            said = extract.find_dates(m.group(0), self.today)
            if said and abs((said[0][2] - d).days) == 7:
                warn.append(f"'{m.group(0)}'이면 {said[0][2].month}/{said[0][2].day}입니다. 날짜를 봐 주세요.")
                return

    def _event(self, c):
        warn, text = [], _text(c, "내용")
        if not text:
            raise Drop("내용이 없는 일정이라 뺐어요")
        start, end = _date(c, "날짜", warn), _date(c, "끝날짜", warn, "끝 날짜")
        time = _time(c, "시각")
        deadline = _text(c, "종류", 20) == "마감" or bool(P_DUE.search(text) or (self.one_event and P_DUE_ASK.search(self.ask)))
        if time and not deadline and start and end and end > start:   # 여러 날 일정의 시각은 시작인지 끝인지 알 수 없음
            warn.append(f"여러 날 일정이라 시각({time})은 뺐어요. 필요하면 내용에 적어 주세요.")
            time = ""
        if not start:
            warn.append("날짜 칸을 채워 주세요.")
        else:
            self._day_warn(start, warn)
            self._week_warn(start, warn)
            for e in queries.events_between(self.db, start, start, include_done=False):
                if e["date"] != start.isoformat():
                    continue
                a, b = squash(e["text"]), squash(text)
                if a and (a in b or b in a):
                    warn.append(f"이미 있는 일정 같아요: {e['text'][:40]}")
                elif time and e["time"] == time:
                    warn.append(f"같은 시각에 '{e['text'][:30]}' 이(가) 있어요.")
        return {"kind": "event", "date": start.isoformat() if start else "", "end_date": end.isoformat() if start and end and end > start else "",
                "time": time, "event_kind": "deadline" if deadline else "event", "text": text, "item_id": self._item_id(c),
                "category": extract.classify_line(text, deadline) or "참고", "warn": warn}

    def _todo(self, c):
        warn, text = [], _text(c, "내용")
        if not text:
            raise Drop("내용이 없는 할 일이라 뺐어요")
        d = _date(c, "날짜", warn)
        if d and d < self.today:
            warn.append("지난 날짜입니다.")
        if d:
            self._week_warn(d, warn)
        same = [t for t in queries.todos(self.db, self.today) if not t["done"] and squash(t["text"]) == squash(text)]
        if same:
            warn.append("같은 할 일이 이미 있어요.")
        return {"kind": "todo", "text": text, "date": d.isoformat() if d else "", "time": _time(c, "시각"), "item_id": self._item_id(c), "warn": warn}

    # ---------------------------------------------------------------- 쪽지
    def _said(self, name):
        """선생님 글에 나온 이름·부서인가."""
        return len(squash(name)) >= 2 and squash(name) in squash(self.ask)

    def _cool(self, c):
        body = _text({"내용": re.sub(r"\n{3,}", "\n\n", str(c.get("내용") or ""))}, "내용", 4000)
        plan = {"kind": "cool", "to": "", "title": _text(c, "제목", 40).replace("\n", " "), "body": body, "reply_to": None, "warn": []}
        raw = c.get("받는분")
        names = [coolsend.clean_name(str(x)) or str(x).strip() for x in (raw if isinstance(raw, list) else re.split(r"[,，、·;]", str(raw or "")))]
        names = list(dict.fromkeys(n for n in names if n))
        if _text(c, "종류", 20) == "답장":
            self._reply(c, plan, names)
        else:
            self._receivers(c, plan, names)
        if self.people and not (plan["to"] and self.people.isdisjoint(plan["to"].split(", "))):
            raise Drop("쪽지는 한 번에 한 장이라 뺐어요 (받는 분을 여럿 말하면 그만큼)")
        self.people.update(plan["to"].split(", ") if plan["to"] else ["?"])
        if not plan["title"]:
            plan["title"] = body.splitlines()[0][:40] if body else ""
        if not body:
            plan["warn"].append("보낼 내용을 적어 주세요.")
        return plan

    def _reply(self, c, plan, names):
        if "답장" not in self.ask:
            raise Drop("답장하라고 하지 않으셔서 뺐어요")
        item = self.items.get(self._item_id(c)) or self.opened
        sender, title = chatact.reply_sender(item) if item and item.get("source") == "cool" else ("", "")
        if not sender:
            plan["warn"].append("답장할 쪽지를 찾지 못했어요. 받는 분을 채워 주세요.")
            return
        plan.update(to=sender, title=title, reply_to=item["id"])
        if not self.opened or item["id"] != self.opened["id"]:
            plan["warn"].append(f"'{(item.get('title') or '')[:30]}' 쪽지를 보낸 {sender} 님께 답장합니다. 맞는지 봐 주세요.")

    def _receivers(self, c, plan, names):
        me = (self.config.get("teacher_name") or "").strip()
        if c.get("부서전체") is True:
            said = [m.group(1) for m in chatact.P_COOL_GROUP.finditer(self.ask)]
            dept = next((n for n in said if any(squash(n) in squash(x) or squash(x) in squash(n) for x in names)), "")
            if dept:
                plan.update(to=dept, group=True)
            else:
                plan["warn"].append("말하지 않으신 부서 전체라 받는 분을 비워 뒀어요. 받는 분을 골라 주세요.")
            return
        mine = bool(me and chatact.P_COOL_ME.search(self.ask))
        ok = [n for n in names if self._said(n) or (mine and squash(n) == squash(me))]
        if mine and not ok and any(n in ("나", "저", "내", "선생님", "본인") for n in names):
            ok = [me]
        plan["to"] = ", ".join(ok)
        if len(ok) < len(names) and not (mine and ok == [me]):
            plan["warn"].append("말하지 않으신 받는 분은 비워 뒀어요. 받는 분을 확인해 주세요.")
        elif not ok:
            plan["warn"].append("받는 분을 알아듣지 못했어요. 받는 분을 채워 주세요.")

    # ---------------------------------------------------------------- 결석계·증·문서
    def _student(self, c, warn):
        said = _text(c, "학생", 40)
        who = chatact._student(self.db, f"{said}번" if said.isdigit() else said) or {"number": None, "name": ""}
        if not who["name"]:
            students = self.db.students()
            hits = [hit for *_, hit in callname.find(said, students, alone=True)]
            if len(hits) == 1 and len(hits[0]) == 1:
                who = {"number": hits[0][0]["number"], "name": hits[0][0]["name"]}
            else:
                same = callname.choices(said, students, alone=True)
                warn.append(callname.ask_which(same) if same else "학생을 알아듣지 못했어요. 양식에서 골라 주세요.")
                return {**who, "choices": same} if same else who
        seen = self.ask + "\n" + ((self.opened or {}).get("title") or "") + "\n" + ((self.opened or {}).get("body") or "")
        number = who["number"] is not None and re.search(rf"(?<!\d){who['number']}\s*번(?!\s*째)", seen)
        if who["name"] not in seen and not number:
            warn.append(f"{who['name']} 학생은 말하지 않으셨어요. 맞는지 꼭 봐 주세요.")
        return who

    def _absence(self, c):
        warn = []
        who = self._student(c, warn)
        start = _date(c, "날짜", warn)
        if not start:
            start = self.today
            warn.append("날짜를 몰라 오늘로 넣었어요. 다른 날이면 고쳐 주세요.")
        end = max(start, _date(c, "끝날짜", warn, "끝 날짜") or start)
        kind = _text(c, "결석종류", 10)
        if kind not in ABS_REASON:
            warn.append("결석 종류를 골라 주세요.")
        grade = self.config.get("grade") or ""
        note = chatact._register_note(self.db, who, start, grade)
        if note:
            warn.append(note)
        try:
            days = len(absence.school_dates(self.db, start, min(end, start + timedelta(days=92)), grade))
        except absence.AbsenceError:
            days = None
        return {"kind": "absence", **({"choices": who["choices"]} if who.get("choices") else {}), "student_number": who["number"], "student_name": who["name"],
                "absence_type": kind if kind in ABS_REASON else "질병", "reason": ABS_REASON.get(kind, ""),
                "start_date": start.isoformat(), "end_date": end.isoformat(), "days": days, "warn": warn}

    def _pass(self, c):
        warn = []
        who = self._student(c, warn)
        d = _date(c, "날짜", warn) or self.today
        return {"kind": "pass", **({"choices": who["choices"]} if who.get("choices") else {}), "pass_kind": "early" if _text(c, "종류", 20) == "조퇴증" else "out", "student_number": who["number"],
                "student_name": who["name"], "date": d.isoformat(), "time_out": _time(c, "나가는시각"), "time_return": _time(c, "돌아오는시각"),
                "warn": warn}

    def _doc(self, c):
        text = _text(c, "내용")
        if not text:
            raise Drop("무엇을 쓸지 몰라 문서는 뺐어요")
        return chatact.doc_card(self.db, text, self.config)


NAMES = {"event": "일정", "todo": "할 일", "cool": "쪽지", "absence": "결석계", "pass": "조퇴·외출증", "doc": "문서"}


def label(card):
    """'한 일' 한 줄 이름."""
    k = card["kind"]
    name = "마감" if card.get("event_kind") == "deadline" else {"early": "조퇴증", "out": "외출증"}.get(card.get("pass_kind"), NAMES[k])
    if k == "cool":
        what = f"{card['to'] or '받는 분 모름'} · {card['title']}"
    elif k in ("absence", "pass"):
        what = card["student_name"] or f"{card['student_number'] or '?'}번"
    else:
        what = card.get("text") or card.get("task") or ""
    return f"{name}: {what}"[:200]
