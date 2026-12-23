"""🧾 품의 바구니 (에듀파인 품의 자동 작성 E1a, 계획 2026-12-09).

선생님이 살 물건을 한 곳에 모으고(직접 쓰기·엑셀 표 붙여 넣기), 금액·배송비·합계를 계산해 표로 복사한다.
에듀파인·쇼핑몰에는 닿지 않는다(쇼핑몰에서 담기는 E1b 확장, 에듀파인에 넣기는 E3). 바깥 접속 없음.

- 품의(pumui_drafts): 지금 쓰는 것 하나(state='open'). [새 품의] 는 지금 것을 'done' 으로 두고 새로 — 되돌리면 다시 'open'.
  끝낸 품의는 E4(지난 품의 배우기)·E2(개요 초안)가 다시 쓸 수 있게 지우지 않는다.
- 물건(pumui_items): 품명·규격·단위·수량·단가(일반 판매가, 원)·배송비·판매처·링크·담은 시각. 지우기는 deleted_at(되돌리기).
- 배송비는 판매처마다 한 번(같은 판매처 물건 여러 개면 가장 큰 배송비 하나). 판매처를 모르면 물건마다.
- 가격은 담은 시각 기준, 7일 넘으면 old=True (화면이 노랗게).
"""

import re
import threading
from datetime import datetime, timedelta
from urllib.parse import urlparse

from .db import now_str
from .tsvtext import one_line_cells

MAX_ITEMS = 200
STAGE_NAMES = {"write": "쓰는 중", "inserted": "에듀파인에 넣음", "approval": "결재 올림", "inspect": "검수", "done": "끝"}   # edufine.STAGES 와 같게
FIELDS = ("name", "spec", "unit", "qty", "price", "ship", "seller", "url", "note")
OLD_DAYS = 7

# 링크 주소 → 판매처 이름 (계획: 읽는 곳 G마켓·옥션·11번가·예스24, 네이버는 그곳에 없을 때만, 학교장터는 공식 연계)
SELLERS = [
    ("gmarket.co.kr", "G마켓"), ("auction.co.kr", "옥션"), ("11st.co.kr", "11번가"), ("yes24.com", "예스24"),
    ("smartstore.naver.com", "네이버"), ("shopping.naver.com", "네이버"), ("brand.naver.com", "네이버"),
    ("s2b.kr", "학교장터"), ("coupang.com", "쿠팡"),
]

# 붙여 넣은 표 머리 → 칸 (엑셀·산출기초조사서·견적서에서 흔한 이름)
HEADS = {
    "name": ("품명", "품목", "물품명", "상품명", "품목명", "이름", "도서명", "책 이름", "책이름"),
    "spec": ("규격", "옵션", "사양", "규격/사양", "모델"),
    "unit": ("단위",),
    "qty": ("수량", "개수", "수"),
    "price": ("단가", "가격", "판매가", "금액(단가)"),
    "amount": ("금액", "합계", "소계", "공급가액"),
    "ship": ("배송비", "택배비"),
    "seller": ("판매처", "구입처", "쇼핑몰", "업체"),
    "url": ("링크", "주소", "url", "URL"),
}
# 규격 칸에 덧붙이는 칸(여럿 가능): 도서 목록의 출판사·저자 등이 말없이 빠지던 것(12-10 가상 부장 점검 어-20)
EXTRA_HEADS = ("출판사", "출판사명", "저자", "지은이", "제조사", "브랜드", "색상", "크기")


def seller_of(url):
    host = (urlparse(url or "").hostname or "").lower()
    for dom, name in SELLERS:
        if host == dom or host.endswith("." + dom):
            return name
    return host.removeprefix("www.")[:30] if host else ""


def to_int(v, default=0):
    """'12,300원'·'1.2만'·12300.0 → 12300. 못 읽으면 default."""
    if isinstance(v, bool):
        return default
    if isinstance(v, (int, float)):
        return int(round(v))
    s = str(v or "").strip().replace(",", "").replace(" ", "")
    m = re.match(r"^(\d+(?:\.\d+)?)(만)?", s)
    if not m:
        return default
    n = float(m.group(1)) * (10000 if m.group(2) else 1)
    return int(round(n))


def _clean(d):
    out = {}
    for k in FIELDS:
        if k not in d:
            continue
        v = d[k]
        if k in ("qty", "price", "ship"):
            v = max(0, min(to_int(v, 0), 10**10))
            if k == "qty":
                v = max(1, min(v, 100000))
        else:
            # 남이 쓴 글(쇼핑몰 상품명)일 수 있음: 글자로만, 줄바꿈·제어 글자 빼고 길이 자르기
            v = re.sub(r"[\x00-\x1f\x7f]", " ", str(v or "")).strip()
            v = v[:500] if k == "url" else v[:120]
            if k == "url" and v and not re.match(r"^https?://", v, re.I):
                v = ""
        out[k] = v
    return out


# 12-15 전체 점검 고-2: 에듀파인 창을 처음 열면 품의 화면과 목록이 동시에 물어 빈 품의가 2개 생겼음 → 찾기·만들기를 한 번에 하나씩
_MAKE_LOCK = threading.Lock()


def current(db, make=True):
    row = db.one("SELECT * FROM pumui_drafts WHERE state = 'open' ORDER BY id DESC LIMIT 1")
    if row or not make:
        return row
    with _MAKE_LOCK:
        row = db.one("SELECT * FROM pumui_drafts WHERE state = 'open' ORDER BY id DESC LIMIT 1")
        if row:
            return row
        now = now_str()
        did = db.execute("INSERT INTO pumui_drafts(title, budget, summary, state, created_at, updated_at) VALUES ('', '', '', 'open', ?, ?)",
                         (now, now))
        return db.one("SELECT * FROM pumui_drafts WHERE id = ?", (did,))


def items(db, draft_id):
    return db.query("SELECT * FROM pumui_items WHERE draft_id = ? AND deleted_at IS NULL ORDER BY sort, id", (draft_id,))


def totals(rows):
    """{sub: 물건 값 합, ship: 배송비 합, total, ships: [{seller, ship}]} — 배송비는 판매처마다 한 번."""
    sub = sum(r["qty"] * r["price"] for r in rows)
    by_seller, ships = {}, []
    for r in rows:
        if not r["ship"]:
            continue
        key = (r["seller"] or "").strip()
        if key:
            by_seller[key] = max(by_seller.get(key, 0), r["ship"])
        else:
            ships.append({"seller": "", "ship": r["ship"], "item": r["name"]})
    ships = [{"seller": k, "ship": v} for k, v in by_seller.items()] + ships
    ship = sum(s["ship"] for s in ships)
    return {"sub": sub, "ship": ship, "total": sub + ship, "ships": ships}


def _is_old(at, now=None):
    try:
        t = datetime.strptime(at, "%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError):
        return False
    return (now or datetime.now()) - t > timedelta(days=OLD_DAYS)


def state(db):
    d = current(db)
    rows = items(db, d["id"])
    out = []
    for r in rows:
        r = dict(r)
        r["amount"] = r["qty"] * r["price"]
        r["old"] = _is_old(r["price_at"])
        out.append(r)
    sm = totals(rows)
    d = dict(d)
    d["due_default"] = (datetime.now() + timedelta(days=DUE_DAYS)).strftime("%Y-%m-%d")
    d["fp"] = fingerprint(d, sm["total"])
    d["xlsx_stale"] = bool(d["xlsx_name"]) and d["xlsx_rev"] != d["rev"]
    d["stage_name"] = STAGE_NAMES.get(d.get("stage"), "쓰는 중")
    left = budget_left(d["budget"])
    sm = dict(sm, left=left, over=max(0, sm["total"] - left) if left else 0)
    return {"draft": d, "items": out, "sum": sm}


def budget_left(text):
    """예산 칸 글에서 남은 금액 읽기: '도서구입비 잔액 60,000원'·'6만원' → 60000. 금액이 없으면 0(견주지 않음).
    12-10 가상 부장 점검 '사': 도서 250,000원이 남은 예산 60,000원을 넘었는데 품의 창에서는 알 수 없었음.
    '원'·'만' 이 붙은 수만 금액으로 봄(세부사업 번호·연도와 헷갈리지 않게), 여럿이면 마지막 것."""
    found = re.findall(r"(\d[\d,]*(?:\.\d+)?)\s*(만\s*원|만|원)", str(text or ""))
    if not found:
        return 0
    num, unit = found[-1]
    n = float(num.replace(",", "") or 0) * (10000 if unit.startswith("만") else 1)
    return int(round(n))


# ---------------------------------------------------------------- 에듀파인 넣기 준비 (E3-0, 검토 고칠 것 3·5)
DUE_DAYS = 14   # 완료요구일자 처음 값: 오늘부터 2주 뒤 (선생님 12-09 '다' 권하는 답)


def fingerprint(d, total):
    """두 번 넣기 막기 지문: 품의 번호 + 판 + 합계 (시각은 넣지 않음 — 넣으면 늘 새 지문)."""
    return f"{d['id']}-{d['rev']}-{total}"


def mark_xlsx(db, name):
    d = current(db)
    db.execute("UPDATE pumui_drafts SET xlsx_name = ?, xlsx_rev = rev WHERE id = ?", (name, d["id"]))


def capture_view(db):
    """확장(연결 키)이 읽어 가는 지금 품의: 넣을 칸·견줄 품목 줄·합계·고를 엑셀 이름뿐 (판매처 링크·메모 없음)."""
    st = state(db)
    d = st["draft"]
    return {"id": d["id"], "rev": d["rev"], "fp": d["fp"], "title": d["title"], "summary": d["summary"],
            "due": d["due"] or d["due_default"], "total": st["sum"]["total"],
            "rows": [{"name": n, "spec": sp, "qty": q, "unit": u, "price": p, "amount": q * p}
                     for n, sp, u, q, p in edufine_rows(st)],
            "xlsx_name": d["xlsx_name"], "xlsx_stale": d["xlsx_stale"],
            "edufine_at": d["edufine_at"], "edufine_fp": d["edufine_fp"]}


def mark_inserted(db, fp):
    """확장이 에듀파인에 다 넣은 뒤 부름. 지문 앞 번호로 그 품의를 찾음(넣는 사이 다른 품의를 골라도 맞는 품의에, EF1).
    그 사이 품의가 바뀌었으면(지문 다름) 거절. 쓰는 중이던 품의는 '에듀파인에 넣음' 단계로."""
    m = re.match(r"^(\d+)-", str(fp or ""))
    d = db.one("SELECT * FROM pumui_drafts WHERE id = ?", (int(m.group(1)),)) if m else None
    if not d or fingerprint(d, totals(items(db, d["id"]))["total"]) != str(fp or ""):
        raise ValueError("그 사이 품의가 바뀌었어요. 엑셀을 다시 받아 주세요")
    now = now_str()
    db.execute("UPDATE pumui_drafts SET edufine_at = ?, edufine_fp = ?,"
               " stage = CASE stage WHEN 'write' THEN 'inserted' ELSE stage END,"
               " stage_at = CASE stage WHEN 'write' THEN ? ELSE stage_at END WHERE id = ?", (now, fp, now, d["id"]))
    return {"ok": True, "at": now}


def add(db, data, source="직접"):
    d = current(db)
    n = db.one("SELECT COUNT(*) AS n FROM pumui_items WHERE draft_id = ? AND deleted_at IS NULL", (d["id"],))["n"]
    if n >= MAX_ITEMS:
        raise ValueError(f"한 품의에 물건은 {MAX_ITEMS}개까지예요")
    v = _clean(data)
    if not v.get("name"):
        raise ValueError("품명을 적어 주세요")
    v.setdefault("qty", 1)
    if v.get("url") and not v.get("seller"):
        v["seller"] = seller_of(v["url"])
    top = db.one("SELECT MAX(sort) AS s FROM pumui_items WHERE draft_id = ?", (d["id"],))["s"]
    now = now_str()
    iid = db.execute(
        "INSERT INTO pumui_items(draft_id, name, spec, unit, qty, price, ship, seller, url, note, source, sort, added_at, price_at)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (d["id"], v["name"], v.get("spec", ""), v.get("unit", "개"), v["qty"], v.get("price", 0), v.get("ship", 0),
         v.get("seller", ""), v.get("url", ""), v.get("note", ""), source, (top or 0) + 1, now, now))
    _touch(db, d["id"])
    return iid


def update(db, iid, data):
    row = db.one("SELECT * FROM pumui_items WHERE id = ?", (iid,))
    if not row:
        raise KeyError(iid)
    v = _clean(data)
    if "name" in v and not v["name"]:
        raise ValueError("품명을 적어 주세요")
    if "sort" in data:
        v["sort"] = float(data["sort"])
    if "deleted" in data:
        v["deleted_at"] = now_str() if data["deleted"] else None
    if "price" in v and v["price"] != row["price"]:
        v["price_at"] = now_str()   # 가격을 고쳐 쓰면 그때가 기준
    if not v:
        return row
    sets = ", ".join(f"{k} = ?" for k in v)
    db.execute(f"UPDATE pumui_items SET {sets} WHERE id = ?", (*v.values(), iid))
    _touch(db, row["draft_id"])
    return db.one("SELECT * FROM pumui_items WHERE id = ?", (iid,))


def set_draft(db, data):
    d = current(db)
    v = {}
    for k, lim in (("title", 200), ("budget", 200), ("summary", 4000)):
        if k in data:
            v[k] = str(data[k] or "")[:lim]
    if "due" in data:
        due = str(data["due"] or "").strip()
        if due:
            try:
                due = datetime.strptime(due, "%Y-%m-%d").strftime("%Y-%m-%d")
            except ValueError:
                raise ValueError("언제까지는 2026-12-23 꼴 날짜로 적어 주세요")
        v["due"] = due
    v = {k: x for k, x in v.items() if x != d[k]}
    if v:
        sets = ", ".join(f"{k} = ?" for k in v)
        db.execute(f"UPDATE pumui_drafts SET {sets}, updated_at = ?, rev = rev + 1 WHERE id = ?", (*v.values(), now_str(), d["id"]))
    return current(db)


def new_draft(db):
    """지금 품의를 끝내 두고(지우지 않음) 빈 품의를 엶. 되돌리기용으로 끝낸 품의 번호를 돌려줌."""
    d = current(db)
    if not items(db, d["id"]) and not (d["title"] or d["summary"]):
        return None   # 이미 빈 품의
    db.execute("UPDATE pumui_drafts SET state = 'done', updated_at = ? WHERE id = ?", (now_str(), d["id"]))
    current(db)
    return d["id"]


def reopen(db, did):
    row = db.one("SELECT * FROM pumui_drafts WHERE id = ?", (did,))
    if not row:
        raise KeyError(did)
    cur = current(db, make=False)
    if cur and cur["id"] != did:
        if items(db, cur["id"]) or cur["title"] or cur["summary"]:
            db.execute("UPDATE pumui_drafts SET state = 'done', updated_at = ? WHERE id = ?", (now_str(), cur["id"]))
        else:
            db.execute("DELETE FROM pumui_drafts WHERE id = ?", (cur["id"],))
    db.execute("UPDATE pumui_drafts SET state = 'open', updated_at = ? WHERE id = ?", (now_str(), did))


def _touch(db, did):
    db.execute("UPDATE pumui_drafts SET updated_at = ?, rev = rev + 1 WHERE id = ?", (now_str(), did))


# ---------------------------------------------------------------- 엑셀 표 붙여 넣기
def _split(line):
    if "\t" in line:
        return [c.strip() for c in line.split("\t")]
    if "|" in line:
        return [c.strip() for c in line.strip().strip("|").split("|")]
    return [c.strip() for c in re.split(r"\s{2,}", line.strip())]


def _head_map(cells):
    m = {}
    extra = []
    for i, c in enumerate(cells):
        key = re.sub(r"\s|\(.*?\)", "", c) or c
        for f, names in HEADS.items():
            if f not in m and (c in names or key in names):
                m[f] = i
                break
        else:
            if c in EXTRA_HEADS or key in EXTRA_HEADS:
                extra.append(i)
    if "name" not in m or len(m) + len(extra) < 2:
        return None
    m["_extra"] = extra
    return m


def parse_table(text):
    """엑셀·한글 표를 복사해 붙인 글 → [{name, spec, unit, qty, price, ship, seller, url}].
    머리 줄(품명·규격·수량·단가…)이 있으면 그 차례로, 없으면 품명·규격·수량·단가 차례로 본다.
    합계·소계·배송비 줄과 품명이 빈 줄은 뺀다. 단가가 없고 금액만 있으면 금액 ÷ 수량."""
    lines = [ln for ln in one_line_cells(text).split("\n") if ln.strip() and not re.fullmatch(r"[\s|:\-+]+", ln)]
    if not lines:
        return []
    head, head_names = None, {}
    for i, ln in enumerate(lines[:3]):
        hm = _head_map(_split(ln))
        if hm:
            head_names = {"name": _split(ln)[hm["name"]]}
            head, lines = hm, lines[i + 1:]
            break
    out = []
    for ln in lines[:MAX_ITEMS]:
        cells = _split(ln)
        if head:
            get = lambda f: cells[head[f]] if f in head and head[f] < len(cells) else ""  # noqa: E731
        else:
            # 머리 없음: 첫 칸이 번호면 건너뜀. 품명·규격·수량·단가 (칸이 셋이면 품명·수량·단가)
            if cells and re.fullmatch(r"\d{1,3}\.?", cells[0]) and len(cells) > 2:
                cells = cells[1:]
            order = ["name", "spec", "qty", "price"] if len(cells) >= 4 else ["name", "qty", "price"]
            pos = dict(zip(order, range(len(cells))))
            get = lambda f: cells[pos[f]] if f in pos else ""  # noqa: E731
        name = get("name")
        if not name or re.fullmatch(r"(합\s*계|소\s*계|총\s*계|계|배송비|부가세|합계금액).*", name):
            continue
        qty = max(1, to_int(get("qty"), 1))
        price = to_int(get("price"), 0)
        if not price and get("amount"):
            price = to_int(get("amount"), 0) // qty
        spec = get("spec")
        unit = get("unit") or ("권" if head and re.search(r"도서|책", head_names.get("name", "")) else "개")
        if head and head["_extra"]:
            spec = ", ".join(x for x in [spec] + [cells[i] for i in head["_extra"] if i < len(cells)] if x)
        row = {"name": name, "spec": spec, "unit": unit, "qty": qty, "price": price,
               "ship": to_int(get("ship"), 0), "seller": get("seller"), "url": get("url")}
        out.append(_clean(row) | {"qty": qty})
    return out


# ---------------------------------------------------------------- 표 복사
def table_text(st):
    """엑셀·산출기초조사서에 붙여 넣을 탭 표: 번호·품명·규격·단위·수량·단가·금액·판매처 + 배송비 줄 + 합계."""
    head = ["번호", "품명", "규격", "단위", "수량", "단가", "금액", "판매처"]
    lines = ["\t".join(head)]
    for i, r in enumerate(st["items"], 1):
        lines.append("\t".join(str(x) for x in (i, r["name"], r["spec"], r["unit"], r["qty"], r["price"],
                                                r["qty"] * r["price"], r["seller"])))
    n = len(st["items"])
    for s in st["sum"]["ships"]:
        n += 1
        label = f"배송비({s['seller']})" if s["seller"] else f"배송비({s.get('item', '')})"
        lines.append("\t".join(str(x) for x in (n, label, "", "식", 1, s["ship"], s["ship"], s["seller"])))
    lines.append("\t".join(["", "합계", "", "", "", "", str(st["sum"]["total"]), ""]))
    return "\n".join(lines)


# 에듀파인 품의등록 품목 [파일] 올리기 양식 = 에듀파인이 내려 주는 '품목내역통합.xls'(선생님 12-10 "엑셀 양식이 달라"):
# 옛 엑셀(.xls), 시트 '품목내역', 1줄 머리 5칸(내용·규격·단위·수량·예상단가), 2줄부터 물건. 금액은 에듀파인이 계산.
# (12-09 에 받은 '품목내역.xlsx' 9칸은 품목 표를 내려받은 모양이었음)
EDUFINE_HEAD = ["내용", "규격", "단위", "수량", "예상단가"]
EDUFINE_SHEET = "품목내역"


def edufine_rows(st):
    """[내용, 규격, 단위, 수량, 예상단가] 목록 — 배송비는 판매처마다 한 줄('식' 1)."""
    rows = []
    for r in st["items"]:
        rows.append([r["name"], r["spec"], r["unit"] or "개", r["qty"], r["price"]])
    for s in st["sum"]["ships"]:
        label = f"배송비({s['seller']})" if s["seller"] else f"배송비({s.get('item', '')})"
        rows.append([label, "", "식", 1, s["ship"]])
    return rows


def edufine_name(st, now=None):
    """다운로드 폴더에 옛 파일과 헷갈리지 않게 제목 앞 10자·시각을 넣은 이름 (예: 에듀파인_품목_과학실실험물품_1209-2250)."""
    title = re.sub(r'[\\/:*?"<>|\s]+', "", (st["draft"].get("title") or ""))[:10]
    stamp = (now or datetime.now()).strftime("%m%d-%H%M")
    return "_".join(x for x in ("에듀파인_품목", title, stamp) if x)


def edufine_xls(st):
    """에듀파인 [파일] 올리기에 고를 옛 엑셀(.xls) 바이트 — 양식과 같은 시트 이름·칸 차례·칸 너비."""
    # 12-11 학교 PC "읽을 시트가 없다": 처음부터 만든 파일 대신 에듀파인 원본 양식을 뼈대로 물건 줄만 채움(desk/xls_edufine.py)
    from . import xls_edufine
    return xls_edufine.write(edufine_rows(st))
