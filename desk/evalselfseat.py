"""공통 QR 설문: 학번·이름으로 스스로 들어온 자리를 전체 명렬과 맞춰 이름 붙이기 (2026-12-16).

선생님 "설문에서 일련번호 없애고 큐알코드 하나만으로 하고 자신의 이름과 학번을 입력하도록 할게".
- 학생 페이지(pass/eval/js/cloud/selfseat.js)가 자리를 스스로 만들고, 클라우드에는 학번(sid)과 이름 지문(nh)만 올림.
  nh = SHA-256('평가|학번|이름') 앞 12자 — 이름 자체는 클라우드에 없음. 자리 주인은 그 기기라 남이 읽거나 덮어쓰지 못함.
- 데스크는 받아 온 자리(eval_selfseat)를 이 PC 의 전체 명렬(evalroster.desk_rows)과 맞춰 eval_seat.label 을 붙임:
  맞음 '3 김가온' · 이름 다름 '10303 (이름이 명렬과 달라요)' · 명렬에 없음 '10399 (명렬에 없음)' · 다른 반 '… · 1-4 반' · 같은 학번 둘째부터 '… (두 번 냄)'.
- 설문(서식 mode 'self')의 반 평가마다 평가 정보에 open:true 와 route {'1-3': 평가 번호}를 둬, 어느 반 QR 로 들어와도 학번의 반으로 감.
"""

import hashlib
import json
import re
import unicodedata

from . import evalroster, evalyear

SID = re.compile(r"[1-3][0-9]{4}")
NH = re.compile(r"[0-9a-f]{12}")
LABEL = re.compile(r"(\d{1,2}) ([^·(]+?)(?: · [1-3]-\d{1,2} 반)?(?: \(두 번 냄\))?")   # label() 이 붙인 '3 김가온' 꼴
# 옛 규칙(v3 이하)은 who 문서·학생이 만드는 자리를 막음 → 학생 화면이 인증코드 칸으로 남음(2026-12-16 선생님 "인증코드를 입력하라고 그래")
RULES_MSG = ("설문을 학번·이름으로 받으려면 평가 클라우드 규칙을 새 판(v4)으로 다시 게시해야 해요. "
             "⚙ 설정 → 학생 태블릿 평가 → [규칙 복사] → Firebase 콘솔 규칙에 붙여 넣고 [게시] 한 뒤, 여기서 [⟳ 고친 문항 다시 올리기]를 눌러 주세요.")


def norm_name(name):
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", str(name or "")))


def name_hash(eval_id, sid, name):
    """학생 페이지 nameHash 와 같은 값(평가|학번|이름 → SHA-256 앞 12자)."""
    return hashlib.sha256(f"{eval_id}|{sid}|{norm_name(name)}".encode("utf-8")).hexdigest()[:12]


def class_key(sid):
    return f"{sid[0]}-{int(sid[1:3])}"


def is_common(draft):
    """공통 QR(학번·이름으로 들어가기)을 쓰는 평가인가 — 설문·자기 평가서(mode 'self')."""
    sheet = draft.get("sheet") if isinstance(draft, dict) else None
    if isinstance(sheet, str):
        try:
            sheet = json.loads(sheet)
        except ValueError:
            sheet = None
    return isinstance(sheet, dict) and sheet.get("mode") == "self"


def entry_meta(classes):
    """반 평가 목록 [{eval_id, name}] → 평가 정보에 함께 둘 {open, route}. 반 이름이 '1-3' 모양인 반만 길에 넣음."""
    route = {}
    for c in classes:
        key = evalroster.norm(c.get("name"))
        if re.fullmatch(r"[1-3]-\d{1,2}", key) and key not in route:
            route[key] = c["eval_id"]
    return {"open": True, "route": route}


def who_key(eval_id, sid, name):
    """명렬 맞춰 보기 문서 이름(학생 페이지 whoKey 와 같음): SHA-256('who|평가|학번|이름') 앞 24자."""
    return hashlib.sha256(f"who|{eval_id}|{sid}|{norm_name(name)}".encode("utf-8")).hexdigest()[:24]


def sync_entry(cloud, classes, db=None, config=None):
    """설문의 모든 반 평가에 같은 {open, route} 를 쓰고, 명렬이 있는 반은 명렬 맞춰 보기 문서(who)를 맞춤
    (2026-12-16 선생님 "학번 이름 확인해서 다르면 바로 입력하라고 표시되게"). 이름은 올리지 않고 지문만."""
    from .evalcloud import EvalCloudError, make_write   # evalcloud 가 이 파일을 부르므로 함수 안에서
    if not classes:
        return 0
    try:
        return _sync(cloud, classes, db, config, make_write)
    except EvalCloudError as e:
        if e.kind == "denied":
            raise EvalCloudError(RULES_MSG, "denied")
        raise


def _sync(cloud, classes, db, config, make_write):
    base = entry_meta(classes)
    writes = []
    for c in classes:
        rows = evalroster.for_eval(db, config, c["eval_id"], c["name"]) if db is not None else []
        key = evalroster.norm(c["name"])
        want = set()
        if rows and re.fullmatch(r"[1-3]-\d{1,2}", key):
            g, ban = key.split("-")
            want = {who_key(c["eval_id"], f"{g}{int(ban):02d}{r['no']:02d}", r["name"]) for r in rows if r["no"]}
        have = {d["id"] for d in cloud.list(f"evals/{c['eval_id']}/who")} if db is not None else set()
        writes += [{"delete": cloud._name(f"evals/{c['eval_id']}/who/{h}")} for h in sorted(have - want)]
        writes += [make_write(cloud._name(f"evals/{c['eval_id']}/who/{h}"), {"v": 1}) for h in sorted(want - have)]
        writes.append(make_write(cloud._name(f"evals/{c['eval_id']}"), {**base, "check": bool(want)}, merge=True))
    cloud.commit(writes)
    return len(classes)


def _roster(db, config, year):
    """학번 → {no, name} (이 PC 의 그 학년도 전체 명렬)."""
    out = {}
    for r in evalroster.desk_rows(db, config, year):
        if r["no"]:
            out.setdefault(f"{r['g']}{r['ban']:02d}{r['no']:02d}", {"no": r["no"], "name": r["name"]})
    return out


def record(db, eval_id, seats):
    """클라우드에서 읽은 자리 중 학번·지문이 있는 것을 이 PC 에 적음(eval_seat 에 없으면 줄도 만듦). → 적은 수"""
    rows = [(eval_id, s["id"], s["sid"], s["nh"]) for s in seats
            if isinstance(s.get("sid"), str) and SID.fullmatch(s["sid"]) and isinstance(s.get("nh"), str) and NH.fullmatch(s["nh"])]
    if rows:
        with db.lock, db.conn:
            db.conn.executemany("INSERT OR IGNORE INTO eval_seat (eval_id, code, status) VALUES (?,?, 'new')", [r[:2] for r in rows])
            db.conn.executemany("INSERT INTO eval_selfseat (eval_id, code, sid, nh) VALUES (?,?,?,?) "
                                "ON CONFLICT(eval_id, code) DO UPDATE SET sid = excluded.sid, nh = excluded.nh", rows)
    return len(rows)


def label(db, config, eval_id):
    """이 평가의 스스로 들어온 자리에 이름 붙이기(명렬과 맞춤·다른 반·두 번 냄). → 붙인 자리 수"""
    seats = db.query("SELECT s.code, s.sid, s.nh, e.status, e.label, e.rowid AS r FROM eval_selfseat s "
                     "JOIN eval_seat e ON e.eval_id = s.eval_id AND e.code = s.code WHERE s.eval_id = ?", (eval_id,))
    if not seats:
        return 0
    cls = db.one("SELECT name FROM eval_class WHERE eval_id = ?", (eval_id,))
    key = evalroster.norm(cls["name"]) if cls else ""
    roster = _roster(db, config, evalyear.of_eval(db, eval_id))
    for s in seats:   # 명렬에서 못 찾아도, 전에 붙인 이름이 학생이 적은 이름 지문과 맞으면 그 학생이 맞음(명렬을 지우거나 바꿔도 이름을 잃지 않게)
        m = LABEL.fullmatch(s["label"] or "")
        r = roster.get(s["sid"])
        if m and not (r and name_hash(eval_id, s["sid"], r["name"]) == s["nh"]) and name_hash(eval_id, s["sid"], m[2]) == s["nh"]:
            s["was"] = {"no": int(m[1]), "name": m[2]}
    # 같은 학번이 여럿이면 낸 것·이름이 맞는 것·먼저 들어온 것을 첫째로
    order = sorted(seats, key=lambda s: (s["status"] != "submitted",
                                         not (s.get("was") or s["sid"] in roster and name_hash(eval_id, s["sid"], roster[s["sid"]]["name"]) == s["nh"]), s["r"]))
    seen, out = set(), []
    for s in order:
        sid, r = s["sid"], s.get("was") or roster.get(s["sid"])
        if r and name_hash(eval_id, sid, r["name"]) == s["nh"]:
            text, serial = f"{r['no']} {r['name']}", r["no"]
        else:
            text, serial = f"{sid} ({'이름이 명렬과 달라요' if r else '명렬에 없음'})", 900 + int(sid[3:])
        if re.fullmatch(r"[1-3]-\d{1,2}", key) and class_key(sid) != key:
            text += f" · {class_key(sid)} 반"
            serial = 800 + int(sid[3:])
        if sid in seen:
            text += " (두 번 냄)"
            serial = 1000 + int(sid[3:])
        seen.add(sid)
        out.append((text[:60], serial, eval_id, s["code"]))
    with db.lock, db.conn:
        db.conn.executemany("UPDATE eval_seat SET label = ?, serial = ? WHERE eval_id = ? AND code = ?", out)
    return len(out)


def apply(db, config, eval_id, seats):
    """받아 온 자리 목록으로 적고 이름 붙이기(evalcloud.pull·evalseats.refresh 가 부름). 스스로 든 자리가 없으면 아무것도 안 함."""
    if record(db, eval_id, seats) or db.one("SELECT 1 FROM eval_selfseat WHERE eval_id = ?", (eval_id,)):
        return label(db, config, eval_id)
    return 0


def class_board(db, config, eval_id, name):
    """설문 반의 명렬 학생마다 들어왔는지(전체 명렬에서 바로, 2026-12-16 선생님 "설문에서도 학급 명렬 바로 불러오는 기능").
    → [{no, name, key(학생을 가리키는 표), status: none·in·writing·submitted}] — 이름은 이 PC 화면에만(클라우드로 안 감)."""
    rows = evalroster.for_eval(db, config, eval_id, name)
    if not rows:
        return []
    key = evalroster.norm(name)
    g, ban = key.split("-")
    got = {}
    for s in db.query("SELECT s.sid, s.nh, e.status FROM eval_selfseat s JOIN eval_seat e ON e.eval_id = s.eval_id AND e.code = s.code "
                      "WHERE s.eval_id = ?", (eval_id,)):
        got.setdefault((s["sid"], s["nh"]), []).append(s["status"] or "in")
    rank = {"submitted": 3, "writing": 2, "in": 1, "new": 1}
    out = []
    for r in rows:
        sid = f"{g}{int(ban):02d}{(r['no'] or 0):02d}"
        sts = got.get((sid, name_hash(eval_id, sid, r["name"])), [])
        out.append({"no": r["no"], "name": r["name"], "key": name_hash(eval_id, sid, r["name"]), "status": max(sts, key=lambda x: rank.get(x, 0)) if sts else "none"})
    return out
