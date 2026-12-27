"""텔레그램 봇: '일정 추가 12/15 14:00 교과 협의회' 한 줄에서 날짜·시각·내용 나누기 (12-28 점검 TG9). dialog.py 의 DialogMixin 이 물려받음."""

import re
from datetime import date

from .. import eventsay, extract


class EventLineMixin:
    @staticmethod
    def event_parts(text, dated=False):
        """일정 글 → 날짜·끝 날짜·시각·끝나는 시각과 나머지 내용. 나머지가 비면 받은 글 그대로 내용으로.
        dated: 달력에서 날짜를 이미 골랐으면 글 속 날짜는 내용에 그대로 두고 시각만 꺼냄."""
        body, until = eventsay.clock_range(text)
        time_, start, end = extract.find_time(body), None, None
        found = [] if dated else extract.find_dates(body, date.today())
        if found:
            _, _, start, end = found[0]
            for s, e, *_ in sorted(found[:1], reverse=True):
                body = body[:s] + " " + body[e:]
        if time_:
            rx = min((m for m in (extract.P_TIME_COLON.search(body), extract.P_TIME_KO.search(body)) if m), key=lambda m: m.start())
            body = body[:rx.start()] + " " + body[rx.end():]
        body = re.sub(r"^(?:에|부터|까지|에서)\s+|\s(?:에|부터|에서)(?=\s)", " ", " ".join(body.split())).strip(" ,·")
        body = " ".join(body.split())
        if not body:
            return {"text": text, "date": None, "end": None, "time": None, "until": ""}
        return {"text": body, "date": start, "end": end, "time": time_, "until": until}

    def event_when(self, dialog):
        """'12/15(화)~12/17(목) 14:00~16:00'"""
        end, until = dialog.get("end"), dialog.get("until")
        return self.plain_day(dialog["date"]) + (f"~{self.plain_day(end)}" if end else "") \
            + (f" {dialog['time']}" + (f"~{until}" if until else "") if dialog.get("time") else "")
