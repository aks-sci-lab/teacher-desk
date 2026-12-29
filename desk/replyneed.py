"""답장할 쪽지 찾기·보낸 쪽지 맞춰 보기 (0.6.134, 선생님 2026-12-04).

1) 답장할 쪽지 ("답장을 해야하는데 안한 메세지는 따로 표시하도록 하는것도 좋을거 같아")
   - 답장이 필요한지: 쪽지 AI 요약의 '답장 필요: 예/아니오' 줄이 있으면 그것(AI 판단).
     AI 요약이 아직 없으면 낱말 규칙: 보낸 분이 새로 쓴 글(따라 붙은 예전 글은 뺌)에 '회신·답장·답변·알려 주세요·
     의견 주세요'나 물음표가 있으면 답장할 쪽지('회신 주신 …' 같은 인사, '학생들에게 알려 주세요', '행정실로 연락'은 뺌). '회신 안 하셔도 됩니다' 같은 말이면 아님.
   - 답장했는지: 쿨메신저 '보낸 쪽지' 기록에 그 쪽지를 받은 뒤 그분께 보낸 쪽지가 있으면 답장한 것.
     쿨메신저 [회신]·💬 메신저 [보내기]·텔레그램 답장이 모두 쿨메신저로 보내므로 한 곳에서 알 수 있음.
   - [✓ 끝냄]을 누른 쪽지는 표시하지 않음 (답장 안 해도 되는 쪽지).
2) 보낸 쪽지 맞춰 보기 (선생님 결정 '모두 바로 보내기' — 여러 명·첨부도 바로 보내므로 보낸 뒤 확인)
   - 보내기 전 쿨메신저 보낸 쪽지 표의 마지막 줄 번호를 적어 두고, 보낸 뒤 새로 생긴 줄에서 받는 사람 수·이름과
     첨부 파일 이름을 맞춰 봄 (쪽지 파일은 읽기만).
"""

import re
import time

from . import coolmsg, extract
from .coolwin import clean_name

P_AI = re.compile(r"^\s*[-*•·]?\s*\**\s*답장\s*필요\s*\**\s*[:：]\s*\**\s*(.*)$", re.M)
ASK = re.compile(r"회신|답장|답변|알려\s*주|알려\s*줘|연락\s*(?:주|바랍|부탁)|의견\s*(?:을\s*)?(?:주|부탁|바랍|여쭙)|여쭙|여쭈|\?")
# 물어보는 말이 아닌 것 (12-28 점검 TG20): 이미 받은 답에 하는 인사('회신 주신 …', '답장 감사합니다'), 다른 분께 전하라는 말, 문의할 곳 안내
NOT_ASK = re.compile(r"(?:회신|답장|답변|의견|연락)\s*(?:을|를)?\s*(?:해\s*|보내\s*)?(?:주신|주셔서|주셨|하신|감사(?!하겠|드리겠|히\s*받겠)|고맙(?!겠))|알려\s*주(?:신|셔서|셨)"
                     r"|(?:학생|아이|학부모|보호자|학급|반)\s*(?:들|님|분들|님들)*\s*(?:에게|에게도|께|께도|한테)\s*(?:(?!고\s|결과)[^\n.?!]){0,20}?알려\s*(?:주|줘)"
                     r"|문의[^\n.?!]{0,20}?(?:으로|로|에|께|에게)\s*(?:직접\s*)?연락\s*(?:주|바랍|부탁)|(?:실|부|센터|업체|교육청)(?:으로|로|에)\s*(?:직접\s*)?연락\s*(?:주|바랍|부탁)")
NO_NEED = re.compile(r"(?:회신|답장|답변)\s*(?:은|는)?\s*(?:안\s*하셔도|하지\s*않으셔도|안\s*주셔도|필요\s*없|불필요|생략)")
P_URL = re.compile(r"https?://\S+")
P_FILES_LINE = re.compile(r"\(첨부 파일:[^\n]*\)?")
P_MORE = re.compile(r"\s*외\s*(\d+)\s*명\s*$")


def ai_says(summary):
    """쪽지 AI 요약의 '답장 필요' 줄 → True/False, 줄이 없거나 읽을 수 없으면 None."""
    m = P_AI.search(summary or "")
    if not m:
        return None
    v = m.group(1).strip().strip("*").strip()
    if re.match(r"(?:아니|없|불필요|no\b)", v, re.I):
        return False
    if re.match(r"(?:예|네|필요|있|yes\b)", v, re.I):
        return True
    return None


def own_text(body):
    """보낸 분이 새로 쓴 글만: 끝의 '(보낸 사람: …)'·첨부 줄·따라 붙은 예전 글(답장 머리줄 아래)·인터넷 주소는 뺌."""
    body = extract.P_MEMO_WHO_LINE.sub("", (body or "").rstrip())
    body = P_FILES_LINE.sub("", body)
    own, _ = extract.split_reply(body)
    return P_URL.sub("", own)


def rule_says(body):
    own = own_text(body)
    if NO_NEED.search(own):
        return False
    return bool(ASK.search(NOT_ASK.sub(" ", own)))


def needs_reply(body, summary=""):
    """답장이 필요한 쪽지인지: AI 요약의 판단이 있으면 그것, 없으면 낱말 규칙."""
    said = ai_says(summary)
    return rule_says(body) if said is None else said


def receiver_list(raw):
    """'(받는 사람: …)' 칸 → (이름 목록, '외 N명'의 N)."""
    raw = (raw or "").strip()
    more = P_MORE.search(raw)
    extra = int(more.group(1)) if more else 0
    if more:
        raw = raw[:more.start()]
    names = [clean_name(extract.person_parts(n)[0]) for n in re.split(r"\s*[,;]\s*", raw) if n.strip()]
    return [n for n in names if n], extra


def last_sent_to(db, since):
    """since 뒤에 보낸 쪽지의 받는 사람 이름 → 마지막으로 보낸 때 (보낸 쪽지 기록에서)."""
    out = {}
    for r in db.query("SELECT received_at, substr(body, -400) AS tail FROM items "
                      "WHERE source = 'cool_sent' AND received_at >= ?", (since,)):
        m = extract.P_MEMO_TO.search((r["tail"] or "").rstrip())
        if not m:
            continue
        for name in receiver_list(m.group(1))[0]:
            if r["received_at"] > out.get(name, ""):
                out[name] = r["received_at"]
    return out


def mark_rows(db, rows):
    """쪽지 목록 줄마다 reply_due(답장할 쪽지인데 아직 답장 안 함)를 붙임. rows 는 받은 쿨메신저 쪽지 목록
    (id·received_at·status·who, ai_summary 는 그대로 둔 채). 본문 전체는 여기서 한 번에 읽음."""
    memos = [r for r in rows if r.get("source") == "cool"]
    for r in rows:
        r["reply_due"] = False
    if not memos:
        return rows
    ids = [r["id"] for r in memos]
    bodies = {}
    for k in range(0, len(ids), 500):
        part = ids[k:k + 500]
        for b in db.query(f"SELECT id, body FROM items WHERE id IN ({','.join('?' * len(part))})", part):
            bodies[b["id"]] = b["body"]
    sent = last_sent_to(db, min(r["received_at"] for r in memos))
    for r in memos:
        name = clean_name((r.get("who") or {}).get("name") or "")
        if r.get("status") in ("done", "archived") or not name:
            continue
        if not needs_reply(bodies.get(r["id"], ""), r.get("ai_summary") or ""):
            continue
        r["reply_due"] = sent.get(name, "") < r["received_at"]
    return rows


# ---- 보낸 쪽지 맞춰 보기 ----
CHECK_WAIT = 10.0     # 보낸 뒤 쿨메신저가 쪽지 파일에 적을 때까지 기다리는 시간(초)
CHECK_STEP = 2.0


def sent_top(path):
    """보낸 쪽지 표의 마지막 rowid (표가 없으면 None). 보낸 뒤 '이 뒤에 생긴 줄'을 찾을 때 (읽기만, coolmsg.py 는 600줄이라 여기에)."""
    with coolmsg.Snapshot(path) as conn:
        info = coolmsg.detect_sent(conn)
        if not info:
            return None
        return conn.execute(f"SELECT MAX(rowid) FROM {coolmsg._q(info['table'])}").fetchone()[0] or 0


def _squash(text):
    return re.sub(r"\s+", "", text or "")


def compare(memo, names, files):
    """보낸 쪽지 표의 한 줄과 보내려던 것(받는 사람 이름·파일 이름)을 맞춰 봄 → (맞음?, 다른 점 글 목록)."""
    listed, extra = receiver_list(memo.get("receiver") or "")
    want = [clean_name(n) for n in names if n]
    issues = []
    if len(listed) + extra != len(want):
        issues.append(f"받는 사람이 {len(want)}명이 아니라 {len(listed) + extra}명으로 적혀 있습니다")
    elif not extra:
        missing = [n for n in want if n not in listed]
        if missing:
            issues.append(f"받는 사람 {len(missing)}명이 기록과 다릅니다")
    got = memo.get("files") or []
    if files:
        lost = [f for f in files if f not in got]
        if lost or len(got) != len(files):
            issues.append(f"첨부 {len(files)}개 중 {len(files) - len(lost)}개만 기록에 있습니다"
                          if lost else f"첨부가 {len(files)}개가 아니라 {len(got)}개로 적혀 있습니다")
    elif got:
        issues.append(f"넣지 않은 첨부 {len(got)}개가 기록에 있습니다")
    return not issues, issues


class SentCheck:
    """보내기 전 before(), 보낸 뒤 after(). 쪽지 파일을 못 읽으면 state 'unknown' (보내기는 그대로)."""

    def __init__(self, name="", path="", sleep=time.sleep, clock=time.monotonic, wait=CHECK_WAIT):
        self.name, self.path, self.sleep, self.clock, self.wait = name, path, sleep, clock, wait
        self.file, self.top = None, None

    def before(self):
        try:
            self.file = coolmsg.resolve(self.name, self.path)
            self.top = sent_top(self.file)
        except Exception:   # 쪽지 파일을 못 찾거나 못 읽음 → 확인을 못 할 뿐 보내기는 막지 않음
            self.file, self.top = None, None
        return self

    def after(self, names, files, body):
        if self.file is None or self.top is None:
            return {"state": "unknown", "text": "쿨메신저 보낸 쪽지 기록을 읽을 수 없어 맞춰 보지 못했습니다."}
        end = self.clock() + self.wait
        head = _squash(body)[:20]
        while True:
            try:
                memos, _ = coolmsg.read_new_sent(self.file, self.top)
            except Exception:
                memos = []
            mine = [m for m in memos if head and _squash(m.get("body")).startswith(head)] or (memos if len(memos) == 1 else [])
            if mine:
                ok, issues = compare(mine[-1], names, files)
                if ok:
                    bits = [f"받는 사람 {len(names)}명"] + ([f"첨부 {len(files)}개"] if files else [])
                    return {"state": "ok", "text": f"보낸 쪽지 기록에서 확인했습니다 ({'·'.join(bits)})."}
                return {"state": "differ", "text": "보낸 쪽지 기록이 보내려던 것과 다릅니다: " + ", ".join(issues)
                        + ". 쿨메신저 보낸 쪽지함에서 확인해 주세요."}
            if self.clock() >= end:
                return {"state": "unknown", "text": "보낸 쪽지 기록에 아직 나타나지 않아 맞춰 보지 못했습니다. "
                        "쿨메신저 보낸 쪽지함에서 확인해 주세요."}
            self.sleep(CHECK_STEP)


def save_sent(app, wait=3):
    """방금 보낸 쪽지를 쿨메신저 보낸 쪽지 기록에서 바로 앱에 담음 → 담았으면 True (2026-12-29 선생님 "답장 보낸게 메신져에 표시 안되").
    수집과 같은 길(scan_cool_sent)·같은 자물쇠라 뒤이은 실시간 수집이 두 번 담지 않음. 못 담아도 보내기는 끝난 일이라 조용히 수집에 맡김."""
    from . import applog, collect
    from .cloudsync import paused
    lock = getattr(getattr(app, "collector", None), "lock", None)
    if lock is None or paused() or not lock.acquire(timeout=wait):
        return False
    try:
        stats = {"errors": []}
        path = coolmsg.resolve(app.config["coolmessenger_name"], app.config["coolmessenger_path"])
        collect.scan_cool_sent(app.db, path, stats)
        return not stats["errors"]
    except Exception as e:
        applog.exception("collect", "보낸 쪽지 바로 담기 실패", e)
        return False
    finally:
        lock.release()
