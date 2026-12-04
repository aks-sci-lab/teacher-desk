"""브라우저 단축키로 보낸 화면(에듀파인 등)을 수신함에 넣기.

브라우저 확장 프로그램(browser-extension/)이 단축키를 누른 순간의 화면 글자를 이 PC 의 업무 데스크로만 보냅니다.
- 에듀파인(*.use.go.kr) 화면은 '에듀파인' 출처, 나이스(*.neis.go.kr) 화면은 '직접 입력' 출처에 '나이스 · …' 제목으로.
- 설정에서 '단축키 연결'을 켜야 받습니다 (연결 키가 있어야 하고, 꺼 두면 모두 거절).
- 받은 글은 '에듀파인' 출처로 수신함에 들어가 날짜·마감을 찾습니다 (공문 파일을 읽을 때와 같은 규칙).
"""

import re
import secrets
from datetime import datetime
from urllib.parse import urlparse

from . import extract
from .collect import add_text_item

MAX_TEXT = 200000
# 확장 프로그램 옛 버전(0.1)이 보낸 글에도 섞여 들어오는 에듀파인 바깥 틀의 안내문
BOILERPLATE = ("접근성모드로 전환을 원하시면",)
# 에듀파인 목록 화면 (보낸 칸의 주소 끝 → 수신함 제목)
LIST_NAMES = {
    "retrieveSanctnWaitDocList.do": "결재 대기 문서 목록",
    "retrieveDocRegistRegstrList.do": "문서등록대장 목록",
}
EXT_ORIGIN = re.compile(r"^(chrome-extension|moz-extension)://[A-Za-z0-9._-]+$")


def is_extension_origin(origin):
    return bool(origin and EXT_ORIGIN.match(origin))


def new_key():
    return secrets.token_urlsafe(24)


def clean_text(text):
    """화면 글자 정리: 줄 끝 공백·빈 줄 묶음·바로 이어서 되풀이되는 줄을 줄임."""
    text = text.replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n").replace(" ", " ")
    out, blank, last = [], 0, None
    for line in text.split("\n"):
        line = line.rstrip()
        if any(b in line for b in BOILERPLATE):
            continue
        if not line.strip():
            blank += 1
            continue
        if line.strip() == last:
            continue
        if blank and out:
            out.append("")
        out.append(line)
        blank, last = 0, line.strip()
    return "\n".join(out).strip()


def list_title(frame_url, now=None):
    """목록 화면을 보낸 것이면 '결재 대기 문서 목록 (11/02 09:10)' 같은 제목 (같은 제목이 쌓이지 않게 시각을 붙임)."""
    try:
        name = (urlparse(frame_url).path or "").rsplit("/", 1)[-1]
    except ValueError:
        return None
    label = LIST_NAMES.get(name) or ("에듀파인 목록" if name.endswith("List.do") else None)
    if not label:
        return None
    return f"{label} ({(now or datetime.now()).strftime('%m/%d %H:%M')})"


def is_neis(url):
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return False
    return host == "neis.go.kr" or host.endswith(".neis.go.kr")


def short_where(url):
    """기록용 위치: 주소의 호스트만 (경로·검색어에는 개인 정보가 있을 수 있어 남기지 않음)."""
    try:
        return urlparse(url).hostname or "알 수 없는 곳"
    except ValueError:
        return "알 수 없는 곳"


# 목록 한 줄을 공문 한 건으로 바꿀 때 쓰는 칸 (보이는 순서). 상태·처리현황처럼 자주 바뀌는 칸은 빼서
# 같은 공문을 다시 보내도 중복으로 알아보게 함
ROW_FIELDS = ("문서번호", "문서종류", "문서유형", "등록일자", "기안(접수)일자", "기안일시",
              "기안/접수", "기안(발송)부서", "기안(담당)자", "결재/담당", "수신/발신")
MAX_ROWS = 300
DATE_RE = re.compile(r"(\d{4})[.\-/]\s?(\d{1,2})[.\-/]\s?(\d{1,2})\.?(?:\s*\(.\))?(?:\s+(\d{1,2}):(\d{2}))?")


def row_date(row):
    """줄의 등록일자·기안일시 → 수신함 받은 시각 ('2026-12-03 09:10:00'). 없으면 None."""
    for k in ("등록일자", "기안일시", "기안(접수)일자"):
        m = DATE_RE.search(str(row.get(k) or ""))
        if not m:
            continue
        y, mo, d, hh, mm = m.groups()
        try:
            return datetime(int(y), int(mo), int(d), int(hh or 0), int(mm or 0)).strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            continue
    return None


def row_text(label, row):
    """목록 한 줄 → 수신함 글 (제목 줄 + 칸 이름: 값)."""
    title = " ".join(str(row.get("제목") or "").split())[:300]
    lines = [f"제목: {title}"]
    for k in ROW_FIELDS:
        v = " ".join(str(row.get(k) or "").split())[:300]
        if v:
            lines.append(f"{k}: {v}")
    lines.append(f"(에듀파인 {label}에서 단축키로 받음)")
    return title, "\n".join(lines)


def receive_rows(app, rows, frame_url):
    """에듀파인 목록 표(#tbList)를 칸별로 읽어 온 줄들 → 공문 한 건씩 수신함에 (같은 줄은 중복)."""
    try:
        name = (urlparse(frame_url).path or "").rsplit("/", 1)[-1]
    except ValueError:
        name = ""
    label = (LIST_NAMES.get(name) or "목록").replace(" 목록", "")
    total = added = events = deadlines = 0
    for row in rows[:MAX_ROWS]:
        if not isinstance(row, dict) or not str(row.get("제목") or "").strip():
            continue
        total += 1
        title, text = row_text(label, row)
        res = add_text_item(app.db, "edufine", text, title=title, received_at=row_date(row))
        if res:
            added += 1
            events += res["events"]
            deadlines += res["deadlines"]
    if not total:
        return {"ok": False, "error": "목록에서 공문 줄을 찾지 못했습니다"}
    app.db.log(f"단축키로 받음(에듀파인 {label}): {total}줄 중 새 공문 {added}건")
    return {"ok": True, "rows": total, "added": added, "duplicate": added == 0,
            "events": events, "deadlines": deadlines}


def receive(app, body):
    """확장 프로그램이 보낸 {text, title, url} 를 수신함에 저장. 같은 내용이면 duplicate.
    에듀파인 목록이면 확장 프로그램이 칸별로 읽은 rows 도 오며, 그때는 공문 한 건씩 나눠 넣음."""
    rows = body.get("rows")
    if isinstance(rows, list) and rows and not is_neis(str(body.get("url") or "")):
        return receive_rows(app, rows, str(body.get("frame_url") or ""))
    text = clean_text(str(body.get("text") or ""))[:MAX_TEXT]
    if len(text) < 10:
        return {"ok": False, "error": "보낼 글이 거의 없습니다 (화면이 다 열린 뒤 다시 눌러 보세요)"}
    ext_title = " ".join(str(body.get("title") or "").split())[:200]
    url = str(body.get("url") or "")
    if is_neis(url):   # 나이스 화면은 공문이 아니라 '직접 입력' 출처로, 제목은 '나이스 · 화면 이름 (시각)'
        source = "paste"
        page = ext_title if ext_title and "나이스" not in ext_title else "화면"
        title = f"나이스 · {page} ({datetime.now().strftime('%m/%d %H:%M')})"[:200]
    else:
        source = "edufine"
        title = extract.subject_line(text) or list_title(str(body.get("frame_url") or "")) or ext_title or None
    res = add_text_item(app.db, source, text, title=title)
    where = short_where(url)
    if not res:
        return {"ok": True, "duplicate": True}
    app.db.log(f"단축키로 받음({where}): 일정 {res['events']}건, 마감 {res['deadlines']}건")
    return {"ok": True, "duplicate": False, "id": res["id"], "events": res["events"], "deadlines": res["deadlines"]}
