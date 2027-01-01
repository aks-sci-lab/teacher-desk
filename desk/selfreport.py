"""앱 점검 — 쓰시는 동안 남은 기록으로 기능이 잘 됐는지 스스로 판정 (2027-01-02, 선생님 "내가 쓰는 동안 리포트를 통해 검증").

- 읽는 것: 이 PC 의 data/logs/desk.log(사용 기록, desk/applog.py)와 data/update.log 의 최근 7일. 새로 모으거나 밖으로 보내는 것 없음.
- 내보내는 것: 기능 이름·날짜·번 수·정해 둔 까닭 글만. 기록 줄의 글은 화면에 옮기지 않음(이름·내용이 섞일 수 있음).
- 판정은 **결과**로: '단추를 누름'·'서버가 200 으로 답함'만으로는 됨으로 치지 않고 '모름'(unsure). 됨으로 치는 줄은 일이 끝난 뒤
  결과를 본 코드가 남긴 것만(예: 쪽지 보내기는 쿨메신저 보낸 쪽지 기록과 맞춰 본 줄).
- 상태: bad 보실 것 · asked 고쳐 달라고 하신 것 · watch 고친 뒤 다시 보는 중 · good 잘 됨(서로 다른 날 이틀 이상, 안 된 적 없음)
  · again 안 됐다가 다시 됨 · some 조금 더 봄(하루만 됨) · unsure 쓰셨지만 기록으로는 모름 · none 이번 주에 안 쓰심.
- 기능을 고쳤으면 그 Rule 의 fixed 에 고친 판을 적는다 → 그 앞 판에서 안 된 것은 '고치고 다시 보는 중'으로 내려감.
"""

import re
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path

from . import applog

DAYS = 7
MANY = 3            # 이만큼 안 됐고 다섯 번에 한 번이 넘으면, 그 뒤 됐더라도 '보실 것' 에 남김
REPEAT, REPEAT_MIN = 5, 10   # 같은 화면 요청이 10분 안에 5번 거절되면 이상한 것
WAKE_MIN = 10
CACHE_SEC = 60

_LINE = re.compile(r"^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\.\d+ (\w+)\s+(\S+)\s+(.*)$")
_UPD = re.compile(r"^\ufeff?(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) (.*)$")
_STATUS = re.compile(r"(?:^| )status=(\d+)")


@dataclass(frozen=True)
class Rule:
    key: str
    name: str                 # 잘 됐을 때 보이는 기능 이름
    trouble: str              # 안 됐을 때 보이는 한 줄
    unit: str = "번"
    cat: str = "기록"
    ok: str = ""              # 결과를 확인한 줄. 묶음 (1) 이 있으면 그 수만큼
    bad: str = ""
    unsure: str = ""          # 쓰긴 했지만 결과를 모르는 줄
    by: str = ""              # 무엇을 보고 됨으로 치는지
    fixed: str = ""           # 고친 판


RULES = [
    Rule("start", "앱 켜기", "업데이트 뒤 앱이 저절로 다시 안 켜졌어요", cat="server", ok=r"^POST /api/ui/claim$", by="켠 뒤 앱 창이 이어짐"),
    Rule("update", "앱 업데이트", "앱 업데이트를 못 했어요", cat="update", ok=r"^업데이트를 마쳤습니다", bad=r"^업데이트 실패",
         by="새 판으로 파일을 다 바꿈"),
    Rule("cool-send", "쪽지 보내기", "쪽지가 안 나갔거나 보낸 기록과 달라요", "통",
         ok=r"^메신저에서 보낸 쪽지 맞춰 보기: ok", bad=r"^메신저에서 보낸 쪽지 맞춰 보기: differ|^(?:쿨메신저|대기) 쪽지 보내기 (?:멈춤|오류)",
         unsure=r"^메신저에서 보낸 쪽지 맞춰 보기: unknown", by="쿨메신저 보낸 쪽지에 받는 분과 첨부가 그대로 있음"),
    Rule("cool-files", "쪽지에 파일 붙여 보내기", "쪽지에 붙인 파일이 보낸 기록과 달라요", "개",
         ok=r"^메신저에서 보낸 쪽지 맞춰 보기: ok \(첨부 (\d+)개\)", bad=r"^메신저에서 보낸 쪽지 맞춰 보기: differ \(첨부",
         unsure=r"^메신저에서 보낸 쪽지 맞춰 보기: unknown \(첨부", by="쿨메신저 보낸 쪽지의 첨부 이름·개수가 붙인 것과 같음"),
    Rule("cool-read", "읽은 쪽지 맞추기", "여기서 읽은 쪽지가 쿨메신저에는 안 읽음으로 남아요", "통",
         ok=r"^쿨메신저 읽음 표시 (\d+)통", bad=r"^쿨메신저 읽음 표시(?: 못 함| 멈춤|: 다른)", by="쿨메신저에서 그 쪽지를 찾아 고름"),
    Rule("cool-attach", "쪽지 첨부 받기", "쪽지 첨부를 못 받았어요", "개",
         ok=r"^쿨메신저 첨부 (\d+)개를 받았습니다", bad=r"^쿨메신저 첨부 받기 (?:멈춤|오류)|예전 파일 \d+개를 원래 이름으로 되돌리지 못했습니다",
         by="받은 파일이 폴더에 생기고 숨은 파일이 안 남음"),
    Rule("collect", "새 쪽지·파일 읽기", "새로 온 것 가운데 못 읽은 것이 있어요", "건", cat="collect|기록",
         ok=r"^수집\(.*\bitems=([1-9]\d*)", bad=r"^수집\(.*\berrors=[1-9]|^예약 수집 오류|^실시간 감시 오류", by="읽은 것이 앱에 들어옴"),
    Rule("repeat", "되풀이 공지 받기", "되풀이 공지를 못 받았어요", "통", ok=r"^되풀이 공지를 새 쪽지로 받음", by="지난번과 같은 글이 새 쪽지로 들어옴"),
    Rule("attach-file", "첨부 정리", "쪽지 첨부를 업무 폴더로 못 옮겼어요", "개",
         ok=r"^쿨메신저 첨부 (\d+)개를 업무 폴더로 분류함", bad=r"^쿨메신저 첨부를 업무 폴더로 옮기지 못함|^쿨메신저 첨부 분류 오류",
         by="파일이 업무 폴더로 옮겨짐"),
    Rule("gongmun", "공문 PC 저장", "에듀파인 공문을 업무 폴더로 못 옮겼어요", "개",
         ok=r"^에듀파인 공문 파일 (\d+)개를 업무 폴더로 분류함", bad=r"^에듀파인 공문 파일를 업무 폴더로 옮기지 못함|^에듀파인 공문 (?:분류 오류|본문을 읽지 못함)",
         by="공문 파일이 공문모음으로 옮겨짐"),
    Rule("tidy", "새 파일 정리", "새 파일 정리가 안 됐거나 되돌리셨어요", "개",
         ok=r"^새 파일 자동 정리: (\d+)개 옮김|^파일 정리\([^)]*\): ([1-9]\d*)개 옮김", bad=r"^새 파일 자동 정리 (?:준비 )?오류|^파일 정리 되돌리기",
         by="파일이 옮겨지고 되돌리지 않으심"),
    Rule("tidy-open", "열려 있던 파일 정리", "열려 있던 파일을 못 옮겼어요", "개", ok=r"^열려 있던 새 파일 (\d+)개를 닫으신 뒤 옮김", by="닫으신 뒤 옮겨짐"),
    Rule("recent-links", "최근 정리된 파일 바로 가기", "최근 정리된 파일 바로 가기를 못 만들었어요", "개",
         ok=r"^최근 정리된 파일 바로 가기 (\d+)개 만듦", bad=r"^최근 정리된 파일 바로 가기 (?:오류|\d+개 못 만듦)", by="바로 가기와 원래 파일이 그 자리에 있음"),
    Rule("open-other", "폴더 창에서 다른 파일 열기", "폴더 창에서 파일을 못 열었어요", ok=r"^폴더 창에서 앱이 안 읽는 파일을 원래 프로그램으로 엶",
         by="윈도우가 원래 프로그램을 띄움"),
    Rule("save-pc", "PC 다른 곳에 사본 저장", "PC 에 저장한 사본이 덜 써졌어요", cat="web", ok=r"^done PC 에 사본 저장", bad=r"^fail PC 에 사본 저장",
         by="저장한 파일 크기가 문서와 같음"),
    Rule("backup", "하루 한 번 백업", "내 자료 백업이 안 됐어요", ok=r"^내 자료: 오늘 자동 백업을 남김", bad=r"^자동 백업 오류|^자료 파일의 일부가 상함",
         by="백업 파일이 생김"),
    Rule("telegram", "텔레그램 보내기", "텔레그램으로 못 보낸 것이 있어요", cat="tg.out", ok=r"^send(?:Message|Document|Photo)$", bad=r"^send(?:Message|Document|Photo)$",
         by="텔레그램이 받았다고 답함"),
    Rule("tg-digest", "텔레그램 모아 보내기", "모아 둔 알림을 한 통으로 못 보냈어요", "통", cat="tg.alert|기록", ok=r"^한 통$", bad=r"^텔레그램 모아 보내기: ",
         by="모은 알림이 한 통으로 나감"),
    Rule("tg-progress", "텔레그램 진도 답", "텔레그램 진도 답을 못 보냈어요", ok=r"^텔레그램으로 반별 진도를 답함", by="앱 진도표로 만든 답이 나감"),
    Rule("tg-keys", "텔레그램 아래 단추", "텔레그램 단추를 눌러도 앞 화면이 남아요", ok=r"^텔레그램 아래 단추: 새 화면 하나만 남김",
         unsure=r"^텔레그램 아래 단추: 앞 화면을 못 지움", by="새 화면을 보내고 앞 화면을 지움"),
    Rule("ai", "AI 답", "AI 가 답을 못 했어요", cat="ai", ok=r"^(?:외부 AI 질문|CLI AI 질문|LM Studio 요청)$", bad=r"^(?:외부 AI 질문|CLI AI 질문|LM Studio 요청)$",
         by="AI 가 오류 없이 답함"),
    Rule("eval-answers", "평가 답 받기", "평가 답을 못 받아 왔어요", ok=r"^평가 자리표: 답 받아 옴", by="학생 답이 이 PC 에 들어옴"),
    Rule("doc-save", "한글 문서 저장", "저장한 한글 문서에 깨진 문단이 있어요", cat="hwpedit", bad=r"^저장한 글에 깨진 문단", unsure=r"^저장$"),
    Rule("doc-open", "한글 문서 열기", "한글 문서가 안 열렸어요", cat="web", ok=r"^done 한글 문서 열림", bad=r"^fail 한글 문서 열림", by="첫 쪽이 그려짐"),
    Rule("doc-math", "AI 문서 수식", "AI 문서의 식이 글로 남았어요", cat="web", ok=r"^done AI 문서 수식 바꿈", bad=r"^fail AI 문서 수식 바꿈", by="글로 남은 식이 없음"),
    Rule("typing", "한글 글자 입력", "한글 문서에서 글자가 늦게 나와요", cat="web", ok=r"^done 한글 글자 입력", bad=r"^fail 한글 글자 입력",
         by="글자가 0.2초 안에 보임"),
    Rule("board-mark", "전자칠판 했어요", "전자칠판 체크를 못 받았어요", "개", ok=r"^전자칠판 진도 체크 ([1-9]\d*)개 반영$", bad=r"^전자칠판 맞추기 오류",
         unsure=r"^전자칠판 진도 체크 \d+개 반영 \(늦게\)", by="2분 안에 PC 진도표에 체크됨"),
    Rule("pumui-paste", "품의 붙여 넣기", "품의 표를 못 담았어요", "개", ok=r"^품의 칸에 붙여 넣은 물건 (\d+)개 담음", by="물건이 품의에 들어감"),
    Rule("shop", "쇼핑몰에서 담기", "쇼핑몰에서 담은 물건이 잘못 읽혔어요", "개", ok=r"^쇼핑몰에서 물건 1개 담음",
         bad=r"^쇼핑몰에서 담은 물건(?:에 단가가 없음|을 고쳐 쓰심)", by="단가가 읽히고 담은 뒤 고치지 않으심"),
    Rule("cur-pick", "교육과정 파일 추천", "교육과정 파일 추천이 안 맞았어요", cat="web", ok=r"^done 교육과정 파일을 추천에서 고름",
         unsure=r"^done 교육과정 파일을 직접 찾음", by="추천에서 바로 고르심"),
    Rule("lesson-paste", "진도표 붙여 넣기", "진도표를 넣으셨다가 되돌리셨어요", cat="server",
         bad=r"^POST /api/lessons/courses/[^/]+/unpaste$", unsure=r"^POST /api/lessons/paste$", fixed="0.6.357"),
]
# 화면이 서버에 물었는데 오류(5xx)이거나 같은 거절이 거듭된 곳 → 어느 기능인지 쉬운 말로 (위에서부터 먼저 맞는 것)
AREAS = [
    ("evalwb", r"^/api/eval", "평가 화면에서 오류가 났어요"), ("messenger", r"^/api/(?:messenger|items|cool)", "메신저에서 오류가 났어요"),
    ("hwp", r"^/api/hwpedit", "한글 문서에서 오류가 났어요"), ("xlsx", r"^/api/xlsxedit", "엑셀 문서에서 오류가 났어요"),
    ("lessons", r"^/api/(?:lessons|timetable)", "수업 화면에서 오류가 났어요"), ("slides", r"^/api/(?:slide|decks)", "슬라이드에서 오류가 났어요"),
    ("files", r"^/api/(?:uploadpick|folderdoc|tidy|filetags|fileorg|saveas)", "파일 창에서 오류가 났어요"),
    ("seteuk", r"^/api/seteuk", "세특에서 오류가 났어요"), ("curri", r"^/api/(?:curriculum|coursecloud|homeroom)", "교육과정에서 오류가 났어요"),
    ("aichat", r"^/api/ai", "AI 채팅에서 오류가 났어요"), ("etc", r"^/api/", "앱 화면에서 오류가 났어요"),
]
AREA_FIXED = {}   # {"evalwb": "0.6.353"} 처럼: 그 판부터 고쳐진 곳
# 까닭을 알고 고친 요청 하나 (요청 글, 고친 판, 이름): 같은 칸의 다른 오류까지 가리지 않게 요청마다
REQ_FIXED = [(r"^GET /api/evalwb/[^/]+/seatmap$", "0.6.353", "eval-seats", "평가 화면이 학생 자리를 못 읽었어요")]
NORMAL = {401, 404, 409, 413, 422, 423}   # 다시 켠 뒤 새로 고침·겹침·없는 것: 고장이 아니라 앱이 막거나 알린 것


def version_key(v):
    return tuple(int(n) for n in re.findall(r"\d+", v or "")) or (0,)


def _num(m):
    got = [g for g in m.groups() if g]
    return int(got[0]) if got else 1


def events(lines, update_lines=()):
    """기록 줄 → [(시각, 수준, 종류, 무엇, 뒷부분)] 시각 차례."""
    out = []
    for line in lines:
        m = _LINE.match(line)
        if m:
            what, _, kv = m.group(4).partition(" | ")
            out.append((m.group(1), m.group(2), m.group(3), what.strip(), kv))
    for line in update_lines:
        m = _UPD.match(line)
        if m:
            out.append((m.group(1), "INFO", "update", m.group(2).strip(), ""))
    return sorted(out, key=lambda e: e[0])


def _spot(rule, ev):
    """이 줄이 그 기능의 무엇인지: ('ok'|'bad'|'unsure', 수) 또는 None."""
    at, level, cat, what, kv = ev
    if cat not in rule.cat.split("|"):
        return None
    if cat == "collect":     # 수집 줄은 건수가 뒷부분에 있음(못 읽은 것이 하나라도 있으면 그것부터)
        what = f"{what} {kv}"
    if cat == "server":      # 서버 줄은 답 번호를 함께 봄(거절된 요청은 한 일이 아님)
        m = _STATUS.search(kv)
        if not m or m.group(1) != "200":
            return None
    if rule.ok and rule.ok == rule.bad:    # 같은 줄이 수준으로 갈림(걸린 시간을 재는 줄: 오류면 error 칸이 붙음)
        if not re.search(rule.ok, what):
            return None
        return ("bad" if level == "ERROR" or "error=" in kv else "ok"), 1
    for kind in ("bad", "ok", "unsure"):
        pat = getattr(rule, kind)
        m = re.search(pat, what) if pat else None
        if m:
            return kind, _num(m) if kind == "ok" else 1
    return None


def _slept(evs):
    """업데이트를 시작했는데 WAKE_MIN 분이 넘도록 다시 켜진 줄이 없던 때 (1-1 에 13시간 꺼져 있었음)."""
    out, began = [], None
    for at, _level, cat, what, _kv in evs:
        if cat == "기록" and "업데이트 시작: " in what:
            began = at
        elif cat == "시작" and began:
            if datetime.fromisoformat(at) - datetime.fromisoformat(began) > timedelta(minutes=WAKE_MIN):
                out.append(began)
            began = None
    return out


def _requests(evs):
    """화면 요청의 오류: [(시각, 칸 열쇠, 한 줄, 고친 판)]. 5xx 는 한 번도, 그 밖의 거절은 10분 안에 5번 거듭될 때만."""
    out, runs = [], {}
    for at, _level, cat, what, kv in evs:
        m = _STATUS.search(kv) if cat == "server" else None
        st = int(m.group(1)) if m else 0
        if st < 400 or st in NORMAL:
            continue
        path = what.partition(" ")[2]
        fix = next((r for r in REQ_FIXED if re.search(r[0], what)), None)
        if fix:
            hit = (at, fix[2], fix[3], fix[1])
        else:
            key, _, text = next((a for a in AREAS if re.match(a[1], path)), AREAS[-1])
            hit = (at, "area-" + key, text, AREA_FIXED.get(key, ""))
        if st >= 500:
            out.append(hit)
            continue
        since = (datetime.fromisoformat(at) - timedelta(minutes=REPEAT_MIN)).isoformat(" ")
        run = runs.setdefault(what, {"hits": [], "told": 0})
        run["hits"] = [h for h in run["hits"] if h[0] >= since] + [hit]
        if len(run["hits"]) < REPEAT:
            run["told"] = 0
            continue
        out += run["hits"] if not run["told"] else [hit]   # 다섯 번째에 앞의 것까지 함께
        run["told"] = 1
    return out


def judge(evs, replies=None):
    """줄들 → 기능마다 판정. replies: {열쇠: {"status": "fix"|"fine", "at": 시각}} (선생님이 누른 답)."""
    replies = replies or {}
    starts = [(e[0], e[3].split()[-1]) for e in evs if e[2] == "시작"]

    def old(at, fixed):
        """고친 판보다 앞 판에서 난 일인지 (그때 돌던 판 = 바로 앞 '시작' 줄, 없으면 바로 뒤 시작 줄보다 앞 판)."""
        if not fixed:
            return False
        run = [v for t, v in starts if t <= at]
        ver = run[-1] if run else (starts[0][1] if starts else "")
        return bool(ver) and version_key(ver) < version_key(fixed)

    found = {r.key: {"rule": r, "name": r.name, "trouble": r.trouble, "fixed": r.fixed, "ok": [], "bad": [], "unsure": []} for r in RULES}
    for ev in evs:
        for r in RULES:
            hit = _spot(r, ev)
            if hit:
                found[r.key][hit[0]].append((ev[0], hit[1]))
    found["start"]["bad"] += [(at, 1) for at in _slept(evs)]
    for at, key, text, fixed in _requests(evs):
        g = found.setdefault(key, {"rule": None, "name": text, "trouble": text, "fixed": fixed, "ok": [], "bad": [], "unsure": []})
        g["bad"].append((at, 1))
    out = []
    for key, g in found.items():
        rule = g["rule"]
        before = [b for b in g["bad"] if old(b[0], g["fixed"])]
        bad = [b for b in g["bad"] if b not in before]
        last_bad = bad[-1][0] if bad else ""
        ok_n, ok_days = sum(n for _, n in g["ok"]), {t[:10] for t, _ in g["ok"]}
        rep = replies.get(key) or {}
        answered = bool(bad) and str(rep.get("at", "")).replace("T", " ") >= last_bad
        ok_after = [o for o in g["ok"] if o[0] > last_bad]
        often = len(bad) >= MANY and len(bad) * 5 > len(bad) + len(g["ok"])
        if bad and answered:
            state = "asked" if rep.get("status") == "fix" else ("some" if g["ok"] else "unsure")
        elif bad:
            state = "again" if ok_after and not often else "bad"
        elif before and not [o for o in g["ok"] if o[0] > before[-1][0]]:
            state = "watch"
        elif len(ok_days) >= 2:
            state = "good"
        elif g["ok"]:
            state = "some"
        elif g["unsure"]:
            state = "unsure"
        else:
            state = "none"
        show = bad or before
        out.append({"key": key, "state": state, "name": g["name"],
                    "text": g["trouble"] if state in ("bad", "asked", "watch", "again") else g["name"],
                    "ok": ok_n, "unit": rule.unit if rule else "번", "by": rule.by if rule else "",
                    "bad": len(show), "days": sorted({t[:10] for t, _ in show}), "last": show[-1][0] if show else "",
                    "can_update": key == "update"})
    return out


_cache = {"key": None, "at": 0.0, "evs": []}
_lock = threading.Lock()


def _gather(data_dir, now):
    """최근 7일 줄. 창을 열 때마다 몇 MB 를 다시 읽지 않게 1분은 그대로 씀."""
    with _lock:
        key = str(data_dir)
        if _cache["key"] == key and time.monotonic() - _cache["at"] < CACHE_SEC:
            return _cache["evs"]
        since = f"{now - timedelta(days=DAYS):%Y-%m-%d} 00:00:00"
        try:
            upd = (Path(data_dir) / "update.log").read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            upd = []
        evs = [e for e in events(applog.read_lines(DAYS + 1, now), upd) if e[0] >= since]
        _cache.update(key=key, at=time.monotonic(), evs=evs)
        return evs


def report(data_dir, replies=None, now=None):
    now = now or datetime.now()
    evs = _gather(data_dir, now)
    items = judge(evs, replies)
    return {"from": f"{now - timedelta(days=DAYS):%Y-%m-%d}", "to": f"{now:%Y-%m-%d}", "items": items,
            "todo": sum(1 for i in items if i["state"] == "bad"),
            "off": not applog.active(), "empty": not evs}


def known(key):
    return key in {r.key for r in RULES} | {"area-" + a[0] for a in AREAS} | {r[2] for r in REQ_FIXED}
