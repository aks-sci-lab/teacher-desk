"""AI 가 슬라이드에 디자인 입히기 (PR 3, 2026-12-28 선생님 "디자인도 클로드처럼 할 수 있으면 좋을 것 같아").

한 장의 길: AI 가 조각을 씀(first) → 거르기(slideclean) → 화면이 그려서 재고 찍음(see) → AI 가 한 번 고침(again) → 다시 잼 → 나은 쪽을 새 판으로.
- 재기와 찍기는 화면만 할 수 있음 → 슬라이드 창이 닫혀 있으면 그 자리에서 기다림. 그동안 다른 장의 첫 조각은 계속 씀.
- 두 번 다 넘치거나 겹치면 넣지 않음(그 장은 기본 모양). 묻는 사이 선생님이 고친 장에도 넣지 않음.
- 그림(찍은 장)은 가릴 수 없으므로, 글에 가릴 이름·학번이 있는 장은 보내지 않고 재기만 함. 글은 ai.ask 가 가림.
- 모양 의견(desk/slidewish.py)도 같은 길: 지금 조각을 의견대로 고침(wish) → 재기 → 문제가 있을 때만 한 번 더. 원고에 넣지 않고 답으로 돌려줌.
- 한 번에 입힌 것은 판 하나로 합침 → ↶ 한 번에 모두 돌아감(revs).
"""
import json
import logging
import re
import threading
import time

from . import ai, lessonslides, privacy, privacynames, slideclean, slidedraft, slidedressask, slideedit, slidestore
from .lessonslides import SlideError

WHY = "디자인 입히기"
MAX_TOKENS, TIMEOUT, SLOW = 32000, 600, 1500   # SLOW: Antigravity 는 한 번에 121~278초(12-28 학교 PC), 넉넉히
P_REPLY = re.compile(r"\s*(?:```\w*\s*)?답\s*[:：]\s*([^<`]*)")   # 모양 의견의 답: 조각 앞 첫 줄
P_HINT = re.compile(r" \([^)]*\)$")             # 재기의 말 끝 괄호는 AI 에게 하는 말
MAX_PIC, MAX_SAY = 6 * 1024 * 1024, 40
API_LINES = 3                                  # 키 연결은 세 장씩 함께. CLI 는 프로그램이 한 줄로만 돌아 하나씩


def who(config):
    """{label, why, sees: 그린 그림을 보고 고칠 수 있는지, slow, lines}"""
    provider = ai.work_provider(config)
    if config["ai_enabled"] and provider == "agy_cli":   # 원고 쓰기는 못 하지만(교과서 그림) 디자인은 글만으로도 됨
        return {"label": "Antigravity CLI", "why": "", "sees": False, "slow": True, "lines": 1}
    got = slidedraft.who(config)
    if provider == "local" and got["why"]:
        got["why"] = "이 PC 의 LM Studio 로는 디자인을 입힐 수 없어요. 설정 → AI 에서 업무자료 AI 를 Claude 같은 외부 AI 로 고르면 돼요"
    return {**got, "sees": not got["why"], "slow": False, "lines": API_LINES if provider in ai.WORK_API else 1}


def can(slide):
    return slide["kind"] != "beyond" and bool(slide["cols"] or slide.get("title"))


def named(db, config, slide):
    """이 장의 글에 외부로 보내기 전에 가릴 것이 있는지."""
    text = json.dumps(lessonslides.plain(slide), ensure_ascii=False)
    return privacy.Masker([s["name"] for s in db.students()], privacynames.known(db, config)).rules(text) != text


def _bare(got):
    """다시 고친 답에도 '답: …' 줄이 딸려 오면 뗌."""
    m = P_REPLY.match(got)
    return got[m.end():] if m else got


class Dresser:
    """앱마다 하나. runs[슬라이드] = 한 번 누른 것의 진행."""

    def __init__(self, db, config):
        self.db, self.config, self.lock = db, config, threading.RLock()
        self.jobs, self.runs, self.threads, self.blind = [], {}, 0, set()   # blind: 그림을 받지 않는 모델
        self.missed = {}   # 모양 의견을 못 고친 까닭 {(슬라이드, 장): 글}

    # ---- 화면이 부르는 것 ----
    def start(self, sid, sizes):
        """sizes: {장 번호: {자리표: [너비 em, 높이 em]}} 화면이 잰 글 크기."""
        ready = who(self.config)
        if ready["why"]:
            raise SlideError(ready["why"])
        doc = json.loads(slidestore._row(self.db, sid)["doc"])
        slides = [s for s in doc["slides"] if s["id"] in sizes and can(s)]
        if not slides:
            raise SlideError("디자인을 입힐 장이 없어요")
        with self.lock:
            busy = {j["page"] for j in self.jobs if j["sid"] == sid}
            new = [s for s in slides if s["id"] not in busy]
            if not any(j["sid"] == sid and not j.get("wish") for j in self.jobs):
                self.runs[sid] = {"total": 0, "done": 0, "kept": 0, "said": [], "error": "", "revs": [], "fails": 0, "at": time.monotonic()}
            self.runs[sid]["total"] += len(new)
            self.jobs += [{"sid": sid, "page": s["id"], "base": lessonslides.plain(s), "sizes": sizes[s["id"]], "do": "first", "round": 1, "html": "", "tries": [], "say": [], "pic": None} for s in new]
            self._go(ready["lines"])

    def seen(self, sid, page, turn, say, pic=None):
        """화면이 그려 본 결과. say: 잰 문제들, pic: 찍은 장(PNG·JPG)."""
        with self.lock:
            j = next((j for j in self.jobs if j["sid"] == sid and j["page"] == page and j["do"] == "see" and j["round"] == turn), None)
            if not j:
                return
            j["tries"].append((say, j["html"]))
            early = slideclean.early(j["html"], j["base"])
            if j.get("wish"):
                early = [t for t in early if t not in slideclean.early(j["wish"]["was"], j["base"])]   # 전부터 그랬던 것은 묻지 않음
            ready = who(self.config)
            sees = ready["sees"] and pic and str(ai.work_provider(self.config)) not in self.blind and not named(self.db, self.config, j["base"])
            if turn == 1 and (say or early or sees and not j.get("wish")):
                j.update(do="again", say=say[:MAX_SAY], early=early, pic=pic if sees else None)
                self._go(ready["lines"])
                return
        self._finish(j)

    def wish(self, sid, slide, html, sizes, said, say, pic, end):
        """모양 의견대로 고치기 시작. said: [(어디, 의견)], end(조각 또는 None, 답): 다 고쳤을 때 부름."""
        ready = who(self.config)
        if ready["why"]:
            raise SlideError(ready["why"])
        base = lessonslides.plain(slide)
        if not ready["sees"] or str(ai.work_provider(self.config)) in self.blind or named(self.db, self.config, base):
            pic = None
        with self.lock:
            if any(j["sid"] == sid and j["page"] == slide["id"] for j in self.jobs):
                raise SlideError("이 장은 지금 AI 가 디자인하는 중이에요. 끝난 뒤에 보내 주세요")
            self.missed.pop((sid, slide["id"]), None)
            self.jobs.append({"sid": sid, "page": slide["id"], "base": base, "sizes": sizes, "do": "wish", "round": 1, "html": html, "tries": [], "say": say[:MAX_SAY], "pic": pic,
                              "wish": {"was": html, "said": said, "reply": "", "end": end}, "at": time.monotonic()})
            self._go(ready["lines"])

    def wishes(self, sid):
        """모양 의견의 진행 {asking: {장: 초(-1 은 차례를 기다림)}, see: 화면이 재야 할 장들, errors}"""
        with self.lock:
            mine = [j for j in self.jobs if j["sid"] == sid and j.get("wish")]
            return {"asking": {j["page"]: -1 if j["do"] == "wish" and not j.get("on") else int(time.monotonic() - j["at"]) for j in mine},
                    "see": [{"page": j["page"], "round": j["round"], "html": j["html"]} for j in mine if j["do"] == "see"],
                    "errors": {p: t for (s, p), t in self.missed.items() if s == sid}}

    def stop(self, sid):
        with self.lock:
            self.jobs = [j for j in self.jobs if j["sid"] != sid or j.get("wish")]

    def clear(self, sid):
        """알림 줄 지우기."""
        with self.lock:
            if not any(j["sid"] == sid and not j.get("wish") for j in self.jobs):
                self.runs.pop(sid, None)

    def status(self, sid):
        with self.lock:
            run, mine = self.runs.get(sid), [j for j in self.jobs if j["sid"] == sid and not j.get("wish")]
            if not run:
                return None
            return {"total": run["total"], "done": run["done"], "kept": run["kept"], "said": run["said"], "error": run["error"], "revs": run["revs"], "busy": bool(mine),
                    "secs": int(time.monotonic() - run["at"]), "now": [j["page"] for j in mine if j.get("on")],
                    "see": [{"page": j["page"], "round": j["round"], "html": j["html"]} for j in mine if j["do"] == "see"]}

    # ---- 뒤에서 도는 것 ----
    def _go(self, lines):
        while self.threads < min(lines, sum(j["do"] != "see" for j in self.jobs)):
            self.threads += 1
            threading.Thread(target=self._run, name="slide-dress", daemon=True).start()

    def _next(self):
        """의견은 선생님이 기다리므로 맨 먼저, 그다음 고칠 것: 한 장씩 끝나야 화면에 하나씩 나타남."""
        ready = [j for j in self.jobs if not j.get("on") and j["do"] != "see"]
        return min(ready, key=lambda j: (not j.get("wish"), j["do"] != "again"), default=None)

    def _run(self):
        while True:
            with self.lock:
                j = self._next()
                if not j:
                    self.threads -= 1
                    return
                j["on"] = True
            try:
                self._write(j)
            except Exception as e:   # noqa: BLE001 — 한 장이 안 돼도 나머지는 계속, 까닭은 화면에
                known = isinstance(e, (ai.AIError, SlideError, slideclean.Reject))
                if not known:
                    logging.getLogger(__name__).exception("디자인 입히기 오류")
                self._failed(j, e, str(e) if known else "디자인을 입히다가 문제가 생겼어요")
            finally:
                with self.lock:
                    j["on"] = False

    def _write(self, j):
        doc = json.loads(slidestore._row(self.db, j["sid"])["doc"])
        slide, look, signs, wish = j["base"], doc.get("look") or slideclean.LOOKS[0], doc["symbols"][-80:], j.get("wish")
        said = wish["said"] if wish else ()
        if j["do"] == "first":
            got = self._ask(slidedressask.first(slide, look, j["sizes"], signs))
        elif j["do"] == "wish":
            got = self._ask(slidedressask.wish(slide, look, j["sizes"], signs, j["html"], said, j["say"], bool(j["pic"])), j["pic"])
            if m := P_REPLY.match(got):
                wish["reply"], got = m[1].strip(), got[m.end():]
            if "<" not in got:
                if not wish["reply"]:
                    raise slideclean.Reject("조각이 없어요")
                return self._end(j, None)
        else:
            got = self._ask(slidedressask.again(slide, look, j["sizes"], signs, j["html"], j["say"], bool(j["pic"]), j["early"], said), j["pic"])
        try:
            html, _ = slideclean.clean(_bare(got), slide, doc["symbols"])
        except slideclean.Reject as e:
            if j["do"] == "again":   # 고친 것이 못 쓸 것이면 처음 것으로
                return self._finish(j)
            html, _ = slideclean.clean(_bare(self._ask(slidedressask.again(slide, look, j["sizes"], signs, got[:slideclean.MAX], [str(e)], said=said))), slide, doc["symbols"])
        if j["do"] == "wish" and html == slideclean.clean(wish["was"], slide, doc["symbols"])[0]:
            return self._end(j, None)
        with self.lock:
            j.update(html=html, round=2 if j["do"] == "again" else 1, do="see", pic=None)
            if j["sid"] in self.runs:
                self.runs[j["sid"]]["fails"] = 0

    def _ask(self, prompt, pic=None):
        config, provider = self.config, ai.work_provider(self.config)
        ask = lambda images: ai.ask(config["ai_base"], ai.pick_model(config), prompt, timeout=SLOW if provider == "agy_cli" else TIMEOUT, system=slidedressask.RULES,
                                    max_tokens=MAX_TOKENS, db=self.db, images=images, effort=slidedraft.EFFORT)
        if not pic:
            return ai.whole(ask(()))
        try:
            return ai.whole(ask([pic]))
        except ai.AIError as e:
            if provider != "compat" or e.kind == "cut":
                raise
            self.blind.add(provider)   # OpenAI 호환 서버의 모델은 그림을 못 받는 것이 있음 → 이제부터 글만
            return ai.whole(ask(()))

    def _end(self, j, html, error=""):
        """모양 의견 하나를 끝냄. html 이 없으면 답만."""
        with self.lock:
            if j not in self.jobs:
                return
            self.jobs.remove(j)
            if error:
                self.missed[(j["sid"], j["page"])] = error
        if not error:
            j["wish"]["end"](html, j["wish"]["reply"])

    def _finish(self, j):
        """나은 쪽을 원고에. 두 번 다 문제가 있으면 넣지 않음."""
        if j.get("wish"):
            wrong, html = min(reversed(j["tries"]), key=lambda t: len(t[0]))
            return self._end(j, html, f"의견대로 고치니 글이 자리에 안 맞아 그대로 두었어요({P_HINT.sub('', wrong[0])}). 조금 다르게 적어 다시 보내 주세요" if wrong else "")
        with self.lock:
            if j not in self.jobs:   # 그사이 멈춤
                return
            self.jobs.remove(j)
            run = self.runs[j["sid"]]
        wrong, html = min(reversed(j["tries"]), key=lambda t: len(t[0]))   # 같으면 고친 것
        said = f"고칠 곳이 남아 기본 모양으로 두었어요: {P_HINT.sub('', wrong[0])}" if wrong else self._keep(j, html, run)
        with self.lock:
            run["done"] += 1
            run["kept"] += not said
            if said:
                run["said"].append({"page": j["page"], "text": said})

    def _keep(self, j, html, run):
        db, sid = self.db, j["sid"]
        with db.lock:
            try:
                row = slidestore._row(db, sid)
                doc = json.loads(row["doc"])
                s = doc["slides"][slideedit._index(doc, j["page"])]
            except SlideError:
                return "그사이 지워진 장이에요"
            if lessonslides.plain(s) != j["base"]:
                return "그사이 내용이 바뀌어 넣지 않았어요"
            s["design"] = {"html": html}
            slidestore.save(db, self.config.data_dir, row, doc, WHY)
            if row["rev"] in run["revs"]:   # 이어서 입힌 것은 판 하나로
                db.execute("DELETE FROM lesson_slide_revs WHERE slide_id = ? AND rev = ?", (row["id"], row["rev"]))
            run["revs"].append(row["rev"] + 1)
        return ""

    def _failed(self, j, e, text):
        if j.get("wish"):
            return self._end(j, None, "AI 의 답을 쓸 수 없어요. 의견을 조금 더 자세히 적어 다시 보내 주세요" if isinstance(e, slideclean.Reject) else text)
        with self.lock:
            run = self.runs.get(j["sid"])
            if j not in self.jobs or not run:
                return
            run["fails"] += not isinstance(e, slideclean.Reject)
            if getattr(e, "fatal", False) or run["fails"] > 1:   # 키·잔액 문제나 이어진 실패: 나머지도 안 될 것
                run["error"] = text
                self.jobs = [x for x in self.jobs if x["sid"] != j["sid"] or x.get("wish")]
                return
            self.jobs.remove(j)
            run["done"] += 1
            run["said"].append({"page": j["page"], "text": "AI 의 답을 쓸 수 없어 기본 모양으로 두었어요" if isinstance(e, slideclean.Reject) else text})


_DRESSERS, _LOCK = {}, threading.Lock()


def dresser(db, config):
    with _LOCK:
        got = _DRESSERS.get(str(config.data_dir))
        if not got or got.db is not db:
            got = _DRESSERS[str(config.data_dir)] = Dresser(db, config)
        return got
