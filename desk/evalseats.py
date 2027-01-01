"""수행평가 D4 — ③ 열기·④ 응시: 명렬 → 인증코드 짝, 자리표(진행·질문 수·확인할 것), 시간 연장·제출 다시 열기·질문 더 주기, 답 모아 보기.

선생님 결정·계획(구현 계획 D4): 반 명렬(엑셀 붙여넣기·우리 반 명단) → 학생마다 인증코드·일련번호, 큰 QR·코드 쪽지 인쇄,
자리표로 입장·작성 중·제출·질문 수를 실시간으로, 마감·시간 연장·기기 바꿈·제출 다시 열기, 답 모아 엑셀,
학생별 남은 질문 수·확인할 것 표시, 질문 더 주기(한 명·전체), AI 대기 줄.

- 학생 이름은 이 PC desk.db 의 eval_seat.label 에만(클라우드에는 인증코드만).
- '확인할 것'(화면 벗어남·붙여넣기 시도·긴 입력)은 참고 표시일 뿐 감점 근거가 아니다.
- 자리표 새로고침은 지난번 뒤로 바뀐 자리만 읽는다(REFRESH_GAP 초에 한 번) — 무료 사용량 절약. 30초마다 모든 자리를 읽던 때
  화면을 켜 둔 것만으로 하루 읽기 5만 번이 차서 학생이 못 들어왔다(2026-12-29).
  질문 수는 데스크가 답을 달며 남긴 eval_question 에서 센다(클라우드를 다시 읽지 않음).
"""

import json
import re
import time
from datetime import datetime, timezone

from . import evalgone, evalseatmatch, evalselfseat, selfeval, studentai, studentai_mode
from .evalcloud import EvalCloudError, Inc, SERVER, Ts, analyze_sheet, iso, make_write

REFRESH_GAP = 20          # 초: 자리표가 클라우드 자리 목록을 다시 읽는 가장 짧은 간격
MAX_EXTRA = 50            # 한 학생에게 더 줄 수 있는 질문 수
CHECK_AWAY = 3            # 화면을 이만큼 벗어나면 '확인할 것'
FULL_GAP = 1800           # 초: 이만큼 지나면 들어온 자리를 모두 한 번 다시 읽음(놓친 것이 있어도 맞춰지게)
OVERLAP_MS = 5000         # 바뀐 자리를 물을 때 조금 앞에서부터(같은 때 저장된 자리를 놓치지 않게)
_last_refresh = {}        # eval_id → 마지막 읽은 시각(초)
_seen = {}                # eval_id → (본 것 중 가장 새 서버 시각 ms, 모두 읽은 시각 초)


def parse_roster(text):
    """붙여 넣은 명렬 글 → [{"no": 번호|None, "name": 이름}]. 한 줄에 한 명(엑셀에서 '번호 이름' 두 칸을 복사해도 됨)."""
    out, seen = [], set()
    for line in (text or "").splitlines():
        cells = [c.strip() for c in re.split(r"\t|,|\s{2,}", line.strip()) if c.strip()]
        if len(cells) == 1:
            m = re.match(r"^(\d{1,5})[.)\s]+(.+)$", cells[0])
            cells = [m.group(1), m.group(2)] if m else cells
        if not cells or any(c in ("이름", "성명", "학생") for c in cells):   # 빈 줄·머리 줄
            continue
        no = next((c for c in cells if re.fullmatch(r"\d{1,5}", c)), None)
        name = next((c for c in cells if not re.fullmatch(r"\d{1,5}", c)), "")
        name = re.sub(r"\s+", " ", name)[:30]
        if not name or (no and (no, name) in seen):   # 번호 없이 같은 이름 둘은 서로 다른 학생
            continue
        seen.add((no, name))
        out.append({"no": int(no) if no else None, "name": name})
    return out[:120]


def label_of(row):
    return f"{row['no']} {row['name']}" if row.get("no") is not None else row["name"]


class Seats:
    def __init__(self, db, cloud, answerer=None):
        self.db, self.cloud, self.answerer = db, cloud, answerer

    def _row(self, eval_id, view=False):
        """view: 보기만 하는 일 — 클라우드에서 지웠어도 받은 답이 있으면 됨(상태 'gone'). 고치는 일은 클라우드에 있는 평가만."""
        status = evalgone.shown(self.db, eval_id)
        if not status:
            raise EvalCloudError("아직 올리지 않은 평가예요.", "notfound")
        if status == evalgone.GONE and not view:
            raise EvalCloudError(evalgone.MSG, "notfound")
        return {**self.db.one("SELECT * FROM eval_cloud WHERE eval_id = ?", (eval_id,)), "status": status}

    # ---- 명렬 → 인증코드 짝 ----
    def set_roster(self, eval_id, rows, publish, picks=None):
        """rows 순서대로 자리에 이름을 붙인다(맞추는 법은 evalseatmatch). 자리가 모자라면 publish(모자란 수) 로 인증코드를 더 만든다.
        이미 들어온 학생의 답이 누구 것인지 알 수 없으면 아무것도 바꾸지 않고 {"ask": [자리…], "rows": [고를 학생…]} 를 돌려줌
        → 선생님이 고른 picks({code: 줄 번째 | None}) 와 함께 다시 부름."""
        row = self._row(eval_id)
        rows = [r for r in rows if isinstance(r, dict) and str(r.get("name") or "").strip()][:120]
        if not rows:
            raise EvalCloudError("명렬에서 이름을 찾지 못했어요. 한 줄에 한 명씩 '번호 이름' 으로 넣어 주세요.")
        if row["status"] != "draft":   # 방금 들어온 학생을 빈 자리로 보지 않게 먼저 새로 읽음(못 읽으면 여기서 멈춤)
            self.refresh(eval_id, force=True)
        rows = [{"no": r.get("no"), "name": re.sub(r"\s+", " ", str(r["name"])).strip()[:30]} for r in rows]
        labels = [label_of(r) for r in rows]
        got = evalseatmatch.match(self._match_seats(eval_id), [evalseatmatch.split_label(lb) for lb in labels], picks)
        if got["ask"]:
            return {"ask": self._ask_info(eval_id, got["ask"]), "rows": [{"i": i, "label": labels[i]} for i in got["open"]]}
        pair, free = got["pair"], got["free"]
        need = len(got["new"]) - len(free)
        if need > 0:
            have = {s["code"] for s in self._match_seats(eval_id)}
            publish(need)
            free += [s["code"] for s in self._match_seats(eval_id) if s["code"] not in have]
        pair.update(zip(got["new"], free))   # noqa: B905  남는 자리는 이름 없이
        with self.db.lock:
            gone = [(evalseatmatch.gone_label(s["label"]) if s["label"] else None, eval_id, s["code"])
                    for s in self._match_seats(eval_id) if s["code"] in got["gone"]]
            self.db.execute("UPDATE eval_seat SET label = NULL, serial = NULL WHERE eval_id = ? AND label IS NOT NULL", (eval_id,))
            for i, code in pair.items():
                self.db.execute("UPDATE eval_seat SET label = ?, serial = ? WHERE eval_id = ? AND code = ?", (labels[i], i + 1, eval_id, code))
            self.db.conn.executemany("UPDATE eval_seat SET label = ? WHERE eval_id = ? AND code = ?", gone)
            self.db.conn.commit()
        return {**self.seat_map(eval_id, refresh=False), "named": len(rows), "gone": len(gone)}

    def _match_seats(self, eval_id):
        return [{"code": s["code"], "label": s["label"] or "", "used": bool(s["uid"]) or (s["status"] or "new") != "new"}
                for s in self.db.query("SELECT code, label, uid, status FROM eval_seat WHERE eval_id = ? ORDER BY rowid", (eval_id,))]

    def _ask_info(self, eval_id, asks):
        """물을 자리마다 알아볼 거리: 예전 이름·상태·제출 시각·받아 온 답 앞부분(이 PC 화면에만)."""
        out = []
        for a in asks:
            s = self.db.one("SELECT label, status, submitted_at FROM eval_seat WHERE eval_id = ? AND code = ?", (eval_id, a["code"]))
            said = next((x["text"] for x in self.seat_log(eval_id, a["code"])["answers"]), "")
            out.append({**a, "label": s["label"] or "", "status": s["status"] or "new", "submitted_at": s["submitted_at"] or "", "text": said[:120]})
        return out

    def clear_roster(self, eval_id):
        self._row(eval_id)
        with self.db.lock:
            self.db.execute("UPDATE eval_seat SET label = NULL, serial = NULL WHERE eval_id = ?", (eval_id,))
            self.db.conn.commit()

    # ---- 자리표 ----
    def _changed(self, eval_id, force, now):
        """클라우드에서 읽을 자리만. force 면 전부, 처음·FULL_GAP 마다는 학생이 들어온 자리(claimedAt 있음)만,
        그 사이에는 지난번 뒤로 들어오거나(claimedAt) 저장한(updatedAt) 자리만. 아무도 안 쓴 자리는 이 PC 가 만든 그대로라 읽지 않음."""
        rel, (newest, full_at) = f"evals/{eval_id}", _seen.get(eval_id, (0, 0))
        if force:
            seats, full_at = self.cloud.list(f"{rel}/seats"), now
        else:
            full = now - full_at >= FULL_GAP
            since = Ts(0 if full else max(0, newest - OVERLAP_MS))
            got = {}
            for field in ("claimedAt",) if full else ("claimedAt", "updatedAt"):
                got.update({s["id"]: s for s in self.cloud.query(rel, "seats", field, since, limit=1000, op="GREATER_THAN_OR_EQUAL")})
            seats, full_at = list(got.values()), now if full else full_at
        _seen[eval_id] = (max([newest] + [s.get(k) or 0 for s in seats for k in ("claimedAt", "updatedAt")]), full_at)
        return seats

    def refresh(self, eval_id, force=False):
        """클라우드에서 바뀐 자리만 읽어 이 PC 에 맞춤(REFRESH_GAP 초에 한 번). → 읽었으면 True"""
        now = time.time()
        if not force and now - _last_refresh.get(eval_id, 0) < REFRESH_GAP:
            return False
        _last_refresh[eval_id] = now
        seats = self._changed(eval_id, force, now)   # 인터넷으로 읽기는 DB 잠금 밖에서 (다른 화면이 멈추지 않게)
        evalselfseat.record(self.db, eval_id, seats)   # 공통 QR 설문: 스스로 만든 자리는 이 PC 에 줄부터(2026-12-16)
        with self.db.lock, self.db.conn:   # 한 번에 쓰고 한 번만 저장
            self.db.conn.executemany(
                "UPDATE eval_seat SET uid = ?, status = ?, done = ?, total = ?, submitted_at = ?, saved_at = ?, trace = ?, "
                "ai_extra = ? WHERE eval_id = ? AND code = ?",
                [(s.get("uid") or "", s.get("status") or "new", int(s.get("done") or 0), int(s.get("total") or 0),
                  iso(s.get("submittedAt")), iso(s.get("savedAt")), json.dumps(s.get("trace") or {}, ensure_ascii=False),
                  int(s.get("aiExtra") or 0), eval_id, s["id"]) for s in seats])
        evalselfseat.label(self.db, getattr(self.cloud, "config", {}), eval_id)
        return True

    def seat_map(self, eval_id, refresh=True):
        row = self._row(eval_id, view=True)
        refreshed = False
        if refresh and row["status"] == "open" and self.cloud.connected():
            refreshed = self.refresh(eval_id)
        try:
            sheet = json.loads(row["sheet"] or "{}")
        except ValueError:
            sheet = {}
        has_ai = any(it.get("kind") == "ai" and not it.get("off") for it in studentai._items(sheet))
        ai_n = studentai.settings(sheet)["n"] if has_ai else 0
        asked = {r["code"]: (r["n"] - r["b"], r["b"], r["rej"]) for r in self.db.query(   # 횟수를 돌려준 질문은 쓴 것에서 뺌
            "SELECT code, MAX(n) AS n, SUM(back) AS b, SUM(rej != '') AS rej FROM eval_question WHERE eval_id = ? GROUP BY code", (eval_id,))}
        out = []
        for s in self.db.query("SELECT * FROM eval_seat WHERE eval_id = ? ORDER BY serial IS NULL, serial, rowid", (eval_id,)):
            try:
                tr = json.loads(s["trace"] or "{}")
            except ValueError:
                tr = {}
            checks = []
            if (tr.get("away") or 0) >= CHECK_AWAY:
                checks.append(f"화면 벗어남 {tr['away']}번")
            if tr.get("pa"):
                checks.append(f"붙여넣기 시도 {tr['pa']}번")
            if tr.get("big"):
                checks.append(f"긴 입력 {tr['big']}번")
            used, backs, rejected = asked.get(s["code"], (0, 0, 0))
            extra = max(0, (s["ai_extra"] or 0) - backs)   # 선생님이 더 준 것만
            out.append({"code": s["code"], "label": s["label"] or "", "serial": s["serial"], "status": s["status"] or "new",
                        "entered": bool(s["uid"]), "done": s["done"] or 0, "total": s["total"] or 0,
                        "submitted_at": s["submitted_at"] or "", "saved_at": s["saved_at"] or "",
                        "asked": used, "rejected": rejected, "limit": (ai_n + extra) if has_ai else 0, "extra": extra,
                        "trace": {k: tr.get(k, 0) for k in ("away", "awayMs", "pa", "big")}, "checks": checks})
        ai = self.answerer.eval_status(eval_id) if self.answerer else {}
        return {"eval_id": eval_id, "status": row["status"], "closes_at": row["closes_at"], "has_ai": has_ai, "ai_n": ai_n,
                "seats": out, "ai": ai, "refreshed": refreshed, "url": self.cloud.student_url(eval_id)}

    # ---- 진행 중 고치기 ----
    def extend(self, eval_id, minutes):
        """마감을 minutes 분 늘림(이미 지났으면 지금부터). 닫혀 있었으면 다시 엶."""
        row = self._row(eval_id)
        if not isinstance(minutes, (int, float)) or not 1 <= minutes <= 600:
            raise EvalCloudError("늘릴 시간은 1~600분이에요.")
        now = int(time.time() * 1000)
        base = now
        if row["closes_at"] and row["status"] == "open":
            base = max(now, int(datetime.fromisoformat(row["closes_at"]).replace(tzinfo=timezone.utc).timestamp() * 1000))
        closes = int(base + minutes * 60_000)
        self.cloud.commit([make_write(self.cloud._name(f"evals/{eval_id}"), {"status": "open", "closesAt": Ts(closes),
                                      **studentai_mode.open_fields(self.cloud.config, row["sheet"])}, merge=True)])
        with self.db.lock:
            self.db.execute("UPDATE eval_cloud SET status = 'open', closes_at = ? WHERE eval_id = ?",
                            (datetime.fromtimestamp(closes / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M:%S"), eval_id))
            self.db.conn.commit()
        if self.answerer:
            self.answerer.poke()
        return self.seat_map(eval_id, refresh=False)

    def _seat(self, eval_id, code):
        code = (code or "").strip().upper()
        if not self.db.one("SELECT 1 FROM eval_seat WHERE eval_id = ? AND code = ?", (eval_id, code)):
            raise EvalCloudError("그 인증코드는 이 평가에 없어요.")
        return code

    def reopen(self, eval_id, code):
        """제출한 학생이 다시 쓸 수 있게: 제출 시각을 비우고 '쓰는 중'으로. 학생은 페이지를 새로고침해 같은 코드로 들어오면 이어 씀.
        닫힌 반이면 학생이 못 들어오고 제출 표시만 사라지므로 막고 길을 알려 줌(점검 22)."""
        if evalgone.class_state(self._row(eval_id)) != "open":
            raise EvalCloudError("이 반은 마감되어 있어 학생이 들어올 수 없어요. [⏱ 시간 늘리기]로 반을 먼저 연 뒤 다시 눌러 주세요(이미 낸 다른 학생은 그대로예요).")
        code = self._seat(eval_id, code)
        self.cloud.commit([make_write(self.cloud._name(f"evals/{eval_id}/seats/{code}"),
                                      {"status": "writing", "submittedAt": None, "savedAt": SERVER, "updatedAt": SERVER}, merge=True)])
        with self.db.lock:
            self.db.execute("UPDATE eval_seat SET status = 'writing', submitted_at = NULL WHERE eval_id = ? AND code = ?", (eval_id, code))
            self.db.conn.commit()

    def give_questions(self, eval_id, code, k):
        """AI 질문을 k 번 더 줌. code 가 있으면 그 학생만(자리 aiExtra), 없으면 모두(평가 ai.n)."""
        row = self._row(eval_id)
        if not isinstance(k, int) or not 1 <= k <= 20:
            raise EvalCloudError("더 줄 질문 수는 1~20번이에요.")
        if code:
            code = self._seat(eval_id, code)
            cur = (self.db.one("SELECT ai_extra FROM eval_seat WHERE eval_id = ? AND code = ?", (eval_id, code)) or {}).get("ai_extra") or 0
            backs = self.db.one("SELECT COUNT(*) AS n FROM eval_question WHERE eval_id = ? AND code = ? AND back = 1", (eval_id, code))["n"]
            if cur - backs + k > MAX_EXTRA:
                raise EvalCloudError(f"한 학생에게는 질문을 {MAX_EXTRA}번까지 더 줄 수 있어요.")
            # 서버에 있는 수에 더함: 자리표가 늦어 이 PC 값이 옛것이어도, 거절로 돌려준 횟수가 지워지지 않게
            self.cloud.commit([make_write(self.cloud._name(f"evals/{eval_id}/seats/{code}"), {"aiExtra": Inc(k), "updatedAt": SERVER}, merge=True, when=True)])
            new = cur + k
            with self.db.lock:
                self.db.execute("UPDATE eval_seat SET ai_extra = COALESCE(ai_extra, 0) + ? WHERE eval_id = ? AND code = ?", (k, eval_id, code))
                self.db.conn.commit()
            return {"code": code, "extra": new}
        sheet = json.loads(row["sheet"] or "{}")
        _, _, lim = analyze_sheet(sheet)
        if not lim:
            raise EvalCloudError("이 평가에는 켜진 AI 칸이 없어요.")
        sheet["ai"] = {**studentai.settings(sheet), "n": min(50, lim["n"] + k)}
        _, _, lim = analyze_sheet(sheet)
        sheet_json = json.dumps(sheet, ensure_ascii=False, separators=(",", ":"))
        self.cloud.commit([make_write(self.cloud._name(f"evals/{eval_id}"), {"ai": studentai_mode.limits(self.cloud.config, lim)}, merge=True),
                           make_write(self.cloud._name(f"evals/{eval_id}/pub/sheet"), {"json": sheet_json})])
        with self.db.lock:
            self.db.execute("UPDATE eval_cloud SET sheet = ? WHERE eval_id = ?", (sheet_json, eval_id))
            self.db.conn.commit()
        return {"n": lim["n"]}

    # ---- 한 학생 보기(12-10 가상 교사 정-사: 카드를 누르면 AI 질문·답과 쓴 답) ----
    def seat_log(self, eval_id, code):
        code = self._seat(eval_id, code)
        sheet = json.loads(self._row(eval_id, view=True)["sheet"] or "{}")
        names = {k: v[:40] for k, v in studentai.item_names(sheet).items()}
        rows = self.db.query("SELECT n, item, text, st, answer, at, rej, back FROM eval_question WHERE eval_id = ? AND code = ? ORDER BY n", (eval_id, code))
        labels = q_labels(rows)
        qs = [{"n": q["n"], "q": labels.get(q["n"]), "rej": q["rej"], "back": bool(q["back"]), "item": names.get(q["item"], ""), "text": q["text"] or "", "st": q["st"] or "",
               "answer": q["answer"] or "", "at": q["at"] or ""} for q in rows]
        from . import evaltake   # evaltake 가 이 파일을 부르므로 여기서
        full = {a["item"]: (a["t"], a["p"]) for a in self.db.query("SELECT item, t, p FROM eval_answer WHERE eval_id = ? AND code = ?", (eval_id, code))}
        raw = {k: v[0] for k, v in full.items()}
        figs = {}
        for f in evaltake.figures(sheet, full):
            figs.setdefault(f["item"], []).append(f["key"])
        answers = []
        for it in studentai._items(sheet):
            t = answer_text(it, raw.get(it.get("id")))
            if t:
                answers.append({"item": names.get(it.get("id"), ""), "text": t[:2000], **({"figs": figs[it["id"]]} if it.get("id") in figs else {})})
        return {"questions": qs, "answers": answers}

    # ---- 답 모아 보기(엑셀) ----
    def answers_table(self, eval_id):
        """학생마다 한 줄: 일련번호·이름·코드·상태·제출 시각·문항별 답(글로 풀어)·AI 질문 수·확인할 것. 답은 받아 온 것(eval_answer)만.
        공통 QR 설문에서 여러 기기로 들어온 학생은 화면처럼 한 줄(selfeval.view), 다른 기기에 남은 다른 글은 같은 칸 아래에 이어 적음."""
        row = self._row(eval_id, view=True)
        sheet = json.loads(row["sheet"] or "{}")
        items = [it for it in studentai._items(sheet) if it.get("kind") in ("lines", "choice", "scale", "table", "sort", "photo", "draw", "ai")
                 and not (it.get("kind") == "ai" and it.get("off"))]
        names = studentai.item_names(sheet)
        heads = ["일련번호", "학생", "인증코드", "상태", "제출 시각"] + [f"{i + 1}. {names.get(it.get('id'), '')[:30]}" for i, it in enumerate(items)] + ["AI 질문 수", "확인할 것"]
        ans = {}
        for a in self.db.query("SELECT code, item, t FROM eval_answer WHERE eval_id = ?", (eval_id,)):
            ans.setdefault(a["code"], {})[a["item"]] = a["t"]
        many = {s["code"]: s for s in selfeval.view(self.db, eval_id)["students"] if s.get("seats")}
        hide = {x["code"] for s in many.values() for x in s["seats"]} - set(many)
        asked = {}
        rows, seats = [], self.seat_map(eval_id, refresh=False)["seats"]
        for s in seats:
            asked[s["code"]] = s["asked"]
        for s in seats:
            if s["code"] in hide:
                continue
            m = many.get(s["code"])
            if m:
                s = {**s, "serial": m["serial"], "label": m["label"], "asked": sum(asked.get(x["code"], 0) for x in m["seats"]),
                     "checks": s["checks"] + [f"기기·브라우저 {len(m['seats'])}곳에서 들어옴"]}
            cells = [s["serial"] or "", s["label"], s["code"], STATUS_KO.get(s["status"], s["status"]), s["submitted_at"]]
            for it in items:
                if m:
                    texts = [answer_text(it, json.dumps(v)) for v in [m["answers"].get(it["id"])] + m["others"].get(it["id"], []) if v is not None]
                    cells.append("\n\n[다른 기기에서 쓴 글] ".join(t for t in texts if t))
                else:
                    cells.append(answer_text(it, (ans.get(s["code"]) or {}).get(it["id"])))
            cells += [s["asked"], " · ".join(s["checks"])]
            rows.append(cells)
        rows.sort(key=lambda r: (r[0] == "", r[0] or 0))   # 묶은 줄이 제 번호 자리로
        return {"title": row["title"], "heads": heads, "rows": rows, "pulled_at": row["pulled_at"] or ""}


def q_labels(rows):
    """{질문 번호 n: Q 번호} — 받아 준 질문만 차례대로. 활동지의 Q1·Q2·Q3 과 같게(pass/eval/js/studentai/questions.js qLabels 와 같은 셈)."""
    ns = sorted(r["n"] for r in rows if not r["rej"] and not r["back"])
    return {n: i + 1 for i, n in enumerate(ns)}


STATUS_KO = {"new": "입장 전", "in": "입장", "writing": "쓰는 중", "submitted": "제출"}


def answer_text(item, raw):
    """받아 온 답(JSON 글) → 엑셀 한 칸 글."""
    if raw is None:
        return ""
    try:
        v = json.loads(raw)
    except (ValueError, TypeError):
        return ""
    k = item.get("kind")
    if k == "lines":
        return str(v)
    if k == "choice":
        opts = item.get("opts") or []
        return ", ".join(opts[i] if isinstance(i, int) and 0 <= i < len(opts) else str(i) for i in (v or []))
    if k == "scale":
        rows, lv = item.get("rows") or [], item.get("lv") or []
        return " / ".join(f"{rows[r] if r < len(rows) else r + 1}: {lv[i]}" for r, i in enumerate(v or [])
                          if isinstance(i, int) and 0 <= i < len(lv))
    if k == "table":
        return " / ".join(" | ".join(str(c) for c in r) for r in (v or []) if any(str(c).strip() for c in r))
    if k == "sort":
        bins, cards = item.get("bins") or [], item.get("cards") or []
        return ", ".join(f"{cards[i] if i < len(cards) else i}→{bins[b] if 0 <= b < len(bins) else '?'}" for i, b in enumerate(v or []) if isinstance(b, int) and b >= 0)
    if k == "photo":
        return f"사진 {len(v or [])}장"
    if k == "draw":
        return "그림 있음" if (v or {}).get("strokes") else ""
    if k == "ai":
        return " / ".join(m.get("t", "") for m in (v or {}).get("log", []) if m.get("r") == "me" and not m.get("rej") and not m.get("back"))
    return ""
