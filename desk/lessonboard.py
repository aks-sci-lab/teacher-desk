"""수업 진도표 R3: 전자칠판 화면 (선생님 2026-12-07 '전자칠판 화면·진도까지', 12-09 '비밀 링크·QR' 방식).

- PC 가 진도표(과목·반·차시·자료 주소·반별 진도)와 내 시간표 칸(요일·교시·과목·반)·교시 시각을 평가 클라우드
  (같은 Firebase·선생님 계정, desk/evalcloud.py) 문서 하나 `boards/{열쇠}` 에 올린다. 학생 정보는 없다(lessons.py 표 그대로).
- 칠판은 학생 페이지 자리(pass/board/, GitHub Pages)를 `#p=프로젝트&k=공개키&b=열쇠` 로 열어 읽고,
  [여기까지 했어요] 는 `boards/{열쇠}/marks/{번호}` 에 체크 하나를 만든다(익명 로그인, 규칙이 모양을 지킴).
  체크는 '뒤집기'가 아니라 **정한 상태**다(12-24): upto = 그 차시까지 ✓(뒤 차시 ✓ 는 그대로), toggle + 차시 번호 =
  그 줄만 ✓, toggle + 음수 차시 번호 = 그 줄만 뺌. 그래서 PC 에서 먼저 ✓ 했거나 같은 체크가 두 번 와도 결과가 같다.
  규칙(evalcloud.rules)이 받는 낱말은 그대로라 다시 게시하지 않아도 된다.
- PC 는 몇 분마다 체크를 읽어 진도표에 반영하고 지운 뒤, 바뀐 진도표를 다시 올린다(BoardSync).
- 열쇠는 24글자(약 2^124). 링크를 새로 만들면 옛 문서를 지워 옛 링크는 더 열리지 않는다.
- 칠판에는 카메라·긴 주소 치기가 어려우므로(선생님 12-09 "전자칠판에서 비밀 링크를 어떻게 열어?") 짧은 주소
  `ssaem-easy.web.app/b` + 6자리 연결 번호(10분)로 한 번 연결한다: `pairs/{번호}` 에 칠판 열쇠만 두고, 칠판은
  번호로 열쇠를 받아 그 기기에 기억한다. 번호는 맞추기마다·다시 만들 때·끌 때 지운다.
- 폰 QR 로 열기(선생님 12-15 "전자칠판에서는 스마트폰 qr로 인증하게 하고싶어"): 칠판이 16글자 번호를 스스로 만들어
  `t.me/<봇>?start=bd<번호>` QR 로 띄운다. 선생님이 폰 카메라로 찍어 텔레그램 [시작]을 누르면, 연결된 선생님 채팅에서 온
  것만 받아(telegram.py) `pairs/{16글자}` 에 칠판 열쇠를 2분 둔다. 칠판은 그 자리를 몇 초마다 읽다가 열쇠를 받는다.
  봇 이름은 `boardinfo/tg` 에 둔다(텔레그램이 연결됐을 때만). 6자리 번호는 텔레그램이 없을 때를 위해 그대로 둔다.
"""

import hashlib
import json
import re
import secrets
import string
import threading
import time
from datetime import date

from . import lessons, timetable
from .evalcloud import EvalCloudError, SERVER, Ts, make_write

KEY_ALPHABET = string.ascii_lowercase + string.digits
KEY_LEN = 24
META_KEY = "lesson_board_key"
META_HASH = "lesson_board_hash"
SYNC_SECONDS = 120
MAX_SNAP = 900_000
MARK_SOON = 120_000   # 칠판에서 누른 뒤 이 안(ms)에 진도표에 들어와야 함 (앱 점검)
MAX_MARKS = 200
META_PAIR = "lesson_board_pair"
META_GONE = "lesson_board_gone"     # 칠판에서 뺀 ✓ 의 원래 날짜(칠판 [되돌리기] 때 그 날짜로)
PAIR_LEN = 6
PAIR_SECONDS = 600
META_SCAN = "lesson_board_scan"
SCAN_RE = re.compile(r"^[A-Za-z0-9]{16}$")
SCAN_SECONDS = 120
META_BOT = "lesson_board_bot"
BOT_RE = re.compile(r"^[A-Za-z0-9_]{5,32}$")


class BoardError(Exception):
    pass


def new_key():
    return "".join(secrets.choice(KEY_ALPHABET) for _ in range(KEY_LEN))


def key(db):
    k = db.get_meta(META_KEY)
    return k if isinstance(k, str) and len(k) == KEY_LEN else None


def url(db, config):
    k = key(db)
    if not k:
        return None
    return (config["pass_page_url"].rstrip("/") + "/board/#"
            + f"p={config['evalcloud_project']}&k={config['evalcloud_api_key']}&b={k}")


def short_url():
    """칠판에서 손으로 칠 짧은 주소(웹 화면 사이트의 /b → 칠판 페이지)."""
    from .webhost import OFFICIAL_ORIGIN
    return OFFICIAL_ORIGIN.replace("https://", "") + "/b"


def pair_info(db, now=None):
    """지금 쓸 수 있는 연결 번호 {code, left(초)} 또는 None."""
    p = db.get_meta(META_PAIR)
    now = now or time.time()
    if isinstance(p, dict) and p.get("code") and p.get("exp", 0) > now:
        return {"code": p["code"], "left": int(p["exp"] - now)}
    return None


def _drop_pair(db, cloud, meta=META_PAIR):
    p = db.get_meta(meta)
    if isinstance(p, dict) and p.get("code"):
        try:
            cloud.commit([{"delete": cloud._name(f"pairs/{p['code']}")}])
        except EvalCloudError as e:
            if e.kind != "notfound":
                raise
    db.set_meta(meta, None)


def scan(db, cloud, code, now=None):
    """폰으로 칠판 QR 을 찍음(텔레그램 /start bd<번호>): 칠판이 만든 번호 자리에 칠판 열쇠를 2분 둠.
    링크가 아직 없으면 새로 만든다. 부르는 쪽(telegram)이 연결된 선생님 채팅인지 먼저 본다."""
    if not SCAN_RE.match(code or ""):
        raise BoardError("전자칠판 QR 이 아니에요")
    if not cloud.connected():
        raise BoardError("먼저 ⚙ 설정 → 학생 태블릿 평가에서 선생님 계정을 연결해 주세요")
    if not key(db):
        start(db, cloud)
    _drop_pair(db, cloud, META_SCAN)
    exp = (now or time.time()) + SCAN_SECONDS
    cloud.commit([make_write(cloud._name(f"pairs/{code}"), {"b": key(db), "exp": Ts(int(exp * 1000))})])
    db.set_meta(META_SCAN, {"code": code, "exp": exp})
    db.log("전자칠판을 휴대폰 QR 로 엶")


def phone_ready(db):
    """칠판 QR 을 휴대폰으로 찍어 열 수 있는지(텔레그램 연결 + 봇 이름 앎)."""
    name = db.get_meta("telegram_bot_user")
    return db.get_meta("telegram_chat_id") is not None and isinstance(name, str) and bool(BOT_RE.match(name))


def publish_bot(db, cloud):
    """칠판이 QR 을 만들 봇 이름을 올림(텔레그램이 연결됐을 때만, 바뀌었을 때만). 올렸거나 지웠으면 True."""
    name = db.get_meta("telegram_bot_user") if phone_ready(db) else ""
    if name == (db.get_meta(META_BOT) or "") or not cloud.connected():
        return False
    if name:
        cloud.commit([make_write(cloud._name("boardinfo/tg"), {"bot": name})])
    else:
        try:
            cloud.commit([{"delete": cloud._name("boardinfo/tg")}])
        except EvalCloudError as e:
            if e.kind != "notfound":
                raise
    db.set_meta(META_BOT, name)
    return True


def pair(db, cloud, now=None):
    """칠판 연결 번호 새로 만들기(옛 번호는 지움). → {code, left}"""
    k = key(db)
    if not k:
        raise BoardError("먼저 칠판 링크를 만들어 주세요")
    if not cloud.connected():
        raise BoardError("먼저 ⚙ 설정 → 학생 태블릿 평가에서 선생님 계정을 연결해 주세요")
    _drop_pair(db, cloud)
    now = now or time.time()
    code = "".join(secrets.choice(string.digits) for _ in range(PAIR_LEN))
    exp = now + PAIR_SECONDS
    cloud.commit([make_write(cloud._name(f"pairs/{code}"), {"b": k, "exp": Ts(int(exp * 1000))})])
    db.set_meta(META_PAIR, {"code": code, "exp": exp})
    return pair_info(db, now)


def week_slots(db, today=None):
    """내 시간표 이번 주 칸(교체 반영): [{d, p, subj, cls}] — 잠긴 칸(창체 등)은 뺌."""
    tt, me = db.get_meta("timetable"), db.get_meta("timetable_me")
    if not tt or me is None or not (0 <= me < len(tt.get("teachers") or [])):
        return []
    mon = timetable.monday(today or date.today())
    cur = timetable.week_state(tt, mon, db.get_meta("timetable_swaps") or [])[me]
    out = []
    for k, l in cur.items():
        if l.get("locked") or not l.get("subj"):
            continue
        d, p = (int(x) for x in k.split("-"))
        out.append({"d": d, "p": p, "subj": l["subj"], "cls": lessons.class_key(l.get("cls"))})
    return sorted(out, key=lambda s: (s["d"], s["p"]))


def snapshot(db, today=None):
    """칠판에 올릴 것 — 학생 정보 없음. 시험(test_lessons)이 칸 이름을 지킴."""
    courses = []
    for c in lessons.all_courses(db):
        courses.append({
            "id": c["id"], "subj": c["subj"], "title": c["title"], "classes": c["classes"],
            "steps": [{"id": s["id"], "no": s["no"], "unit": s["unit"], "title": s["title"],
                       "links": [{"title": l["title"], "url": "" if l["kind"] == "file" else l["url"], "kind": l["kind"]}
                                 for l in s["links"]]}
                      for s in c["steps"]],
            "done": {cls: {str(k): v for k, v in d.items()} for cls, d in c["done"].items()},
        })
    from . import bell
    return {"v": 1, "courses": courses, "slots": week_slots(db, today),
            "periods": db.get_meta("timetable_periods") or bell.DEFAULT_PERIODS}


def _rel(k):
    return f"boards/{k}"


def push(db, cloud, force=False):
    """바뀌었을 때만 올림. 올렸으면 True."""
    k = key(db)
    if not k:
        return False
    snap = json.dumps(snapshot(db), ensure_ascii=False, separators=(",", ":"))
    if len(snap.encode("utf-8")) > MAX_SNAP:
        raise BoardError("진도표가 너무 커서 칠판에 올리지 못했어요. 지난 과목을 지워 주세요.")
    h = hashlib.sha256(snap.encode("utf-8")).hexdigest()
    if not force and db.get_meta(META_HASH) == h:
        return False
    cloud.commit([make_write(cloud._name(_rel(k)), {"v": 1, "snap": snap, "at": SERVER})])
    db.set_meta(META_HASH, h)
    return True


def apply_mark(db, cid, cls, sid, mode="upto", day=None):
    """칠판 체크 하나를 정한 상태로 맞춤. 이미 그 상태면 그대로."""
    if mode != "toggle":
        lessons.mark(db, cid, cls, sid, "done", day)
        return
    step = abs(sid)
    at = (lessons.course(db, cid)["done"].get(cls) or {}).get(step)      # 지금 ✓ 의 날짜(없으면 안 한 줄)
    if (sid > 0) == bool(at):
        return
    gone, spot = db.get_meta(META_GONE) or {}, f"{cid}|{cls}|{step}"
    if at:
        gone[spot] = at
        db.set_meta(META_GONE, dict(list(gone.items())[-MAX_MARKS:]))
    lessons.mark(db, cid, cls, step, "toggle", day or gone.get(spot))


def pull(db, cloud):
    """칠판이 남긴 체크를 진도표에 반영하고 클라우드에서 지움. 반영한 수."""
    k = key(db)
    if not k:
        return 0
    marks = cloud.list(f"{_rel(k)}/marks")[:MAX_MARKS]
    marks.sort(key=lambda m: (m.get("at") or 0, m["id"]))
    n, late, now = 0, False, time.time() * 1000
    for m in marks:
        try:
            c, cls, s = int(m.get("c")), str(m.get("k") or ""), int(m.get("s"))
            mode = m.get("m") if m.get("m") in ("upto", "toggle") else "upto"
            apply_mark(db, c, cls, s, mode)
            n += 1
            late = late or now - (m.get("at") or 0) > MARK_SOON
        except (TypeError, ValueError, lessons.LessonError):
            pass    # 그사이 지운 과목·차시면 버림
    if marks:
        cloud.commit([{"delete": cloud._name(f"{_rel(k)}/marks/{m['id']}")} for m in marks])
        db.log(f"전자칠판 진도 체크 {n}개 반영" + (" (늦게)" if late else ""))   # 늦게: PC 가 꺼져 있었을 수도 있음
    return n


def sync(db, cloud):
    if not key(db) or not cloud.connected():
        return {"pulled": 0, "pushed": False}
    for meta in (META_PAIR, META_SCAN):
        p = db.get_meta(meta)
        if isinstance(p, dict) and p.get("exp", 0) <= time.time():
            _drop_pair(db, cloud, meta)
    publish_bot(db, cloud)
    n = pull(db, cloud)
    return {"pulled": n, "pushed": push(db, cloud, force=n > 0)}


def _delete_board(db, cloud, k):
    try:
        names = [cloud._name(f"{_rel(k)}/marks/{m['id']}") for m in cloud.list(f"{_rel(k)}/marks")]
        cloud.commit([{"delete": n} for n in names] + [{"delete": cloud._name(_rel(k))}])
    except EvalCloudError as e:
        if e.kind != "notfound":
            raise


def start(db, cloud):
    """칠판 링크 만들기(이미 있으면 새로: 옛 링크는 못 열게). 올린 뒤 주소."""
    if not cloud.connected():
        raise BoardError("먼저 ⚙ 설정 → 학생 태블릿 평가에서 선생님 계정을 연결해 주세요")
    old = key(db)
    if old:
        _drop_pair(db, cloud)
        _drop_pair(db, cloud, META_SCAN)
        _delete_board(db, cloud, old)
    db.set_meta(META_KEY, new_key())
    db.set_meta(META_HASH, None)
    push(db, cloud, force=True)
    publish_bot(db, cloud)
    db.log("전자칠판 링크를 새로 만듦")


def stop(db, cloud):
    old = key(db)
    if old and cloud.connected():
        _drop_pair(db, cloud)
        _drop_pair(db, cloud, META_SCAN)
        _delete_board(db, cloud, old)
    db.set_meta(META_PAIR, None)
    db.set_meta(META_SCAN, None)
    db.set_meta(META_KEY, None)
    db.set_meta(META_HASH, None)
    db.log("전자칠판 링크를 끔")


class BoardSync:
    """링크가 있으면 2분마다 칠판 체크 읽기·진도표 올리기(인터넷이 안 되면 다음에)."""

    def __init__(self, db, cloud, seconds=SYNC_SECONDS):
        self.db, self.cloud, self.seconds = db, cloud, seconds
        self.stop_event = threading.Event()
        self.lock = threading.Lock()
        self.last_error = None

    def run_once(self):
        with self.lock:
            try:
                r = sync(self.db, self.cloud)
                self.last_error = None
                return r
            except (EvalCloudError, BoardError) as e:
                self.last_error = str(e)
                return None

    def loop(self):
        while not self.stop_event.wait(self.seconds):
            if key(self.db):
                try:
                    self.run_once()
                except Exception as e:  # 칠판 맞추기가 앱을 멈추지 않게 기록만
                    self.db.log(f"전자칠판 맞추기 오류: {e}", "error")

    def start(self):
        threading.Thread(target=self.loop, name="lesson-board", daemon=True).start()
