"""🧾 품의: 엑셀·한글 표를 복사해 붙인 글 읽기 (desk/pumui.py 에서 나눔, 12-24).

금액이 걸린 표라 짐작해서 넣지 않음:
- 합계 줄만 빼고, 뺀 줄은 모두 까닭과 함께 돌려줌(skipped). '계산기'·'계량컵'처럼 '계'로 시작하는 물건과 배송비 줄은 담음.
- 어느 칸이 품명·수량·단가인지 알 수 없으면 ask 로 묻고(화면이 칸을 고르게 함), 고른 것(pick)을 받아 다시 읽음.
- 표에 적힌 금액·합계와 읽은 값이 다르면 알림(check·warn).
"""

import re

from .tsvtext import one_line_cells

# 표 머리 → 칸 (엑셀·산출기초조사서·견적서·에듀파인 품목 양식에서 흔한 이름)
HEADS = {
    "name": ("품명", "품목", "물품명", "상품명", "품목명", "제품명", "물건", "도서명", "책이름"),
    "spec": ("규격", "옵션", "사양", "규격/사양", "모델", "모델명"),
    "unit": ("단위",),
    "qty": ("수량", "개수", "수"),
    "price": ("단가", "예상단가", "예정단가", "구입단가", "구매단가", "가격", "판매가"),
    "amount": ("금액", "합계", "소계", "공급가액", "공급가", "공급금액", "총금액", "예상금액", "합계금액", "총액"),
    "tax": ("세액", "부가세", "부가가치세", "부가세액", "VAT", "vat"),
    "ship": ("배송비", "택배비"),
    "seller": ("판매처", "구입처", "쇼핑몰", "업체"),
    "url": ("링크", "주소", "url", "URL"),
}
TOTAL_HEADS = ("합계", "합계금액", "총액", "총금액")   # 세액 칸이 따로 있는 견적서에서 세금까지 더한 금액
WEAK_NAMES = ("이름", "내용", "내역")   # 품명 칸이 따로 없을 때만 품명으로 봄 (에듀파인 양식의 첫 칸이 '내용')
WEAK_PRICES = ("정가", "할인가", "할인단가", "할인가격", "소비자가", "행사가", "구매가", "구입가")
# 규격 칸에 덧붙이는 칸(여럿 가능): 도서 목록의 출판사·저자 등이 말없이 빠지던 것(12-10 가상 부장 점검 어-20)
EXTRA_HEADS = ("출판사", "출판사명", "저자", "지은이", "제조사", "브랜드", "색상", "크기")
ORDER_HEADS = ("번호", "연번", "순번", "순", "no", "no.", "NO", "No", "No.", "NO.")

ASK = {"name": "품명", "qty": "수량", "price": "단가"}
SUM_WORD = re.compile(r"(총\s*)?(합\s*계|소\s*계|총\s*계|누\s*계|중\s*계|계|총\s*액|공급\s*가액)(\s*금\s*액)?"
                      r"\s*(\d+\s*(건|종|개|품목|점))?\s*([:：(（\[].*)?")
SHIP_WORD = re.compile(r"(배\s*송\s*비|택\s*배\s*비|배\s*송\s*료|운\s*송\s*비|운\s*임)\s*([:：(（\[].*)?")   # '배송비 포함 비커' 는 물건
EXTRA_WORD = re.compile(r"(부\s*가\s*세|부\s*가\s*가\s*치\s*세|세\s*액|V\.?A\.?T\.?)\s*([:：(（\[].*)?", re.I)
NUMBER = re.compile(r"[₩￦\\]?\s*\d[\d,]*(\.\d+)?\s*만?\s*"
                    r"(원|개|권|EA|세트|박스|상자|병|통|대|장|자루|벌|식|조|팩|부|본|묶음|켤레)?", re.I)


def to_int(v, default=0):
    """'12,300원'·'₩12,300'·'1.2만'·12300.0 → 12300. 못 읽으면 default."""
    if isinstance(v, bool):
        return default
    if isinstance(v, (int, float)):
        return int(round(v))
    s = re.sub(r"^[₩￦\\]", "", str(v or "").strip().replace(",", "").replace(" ", ""))
    m = re.match(r"^(\d+(?:\.\d+)?)(만)?", s)
    if not m:
        return default
    n = float(m.group(1)) * (10000 if m.group(2) else 1)
    return int(round(n))


def _num(cell):
    """칸 전체가 수량·금액 모양일 때만 수, 아니면 None ('500mL'·'3호' 는 수가 아님)."""
    return to_int(cell) if NUMBER.fullmatch(cell or "") else None


def _split(line):
    if "\t" in line:
        return [c.strip() for c in line.split("\t")]
    if "|" in line:
        return [c.strip() for c in line.strip().strip("|").split("|")]
    return [c.strip() for c in re.split(r"\s{2,}", line.strip())]


def _key(cell):
    return re.sub(r"\s|\(.*?\)|（.*?）", "", cell) or re.sub(r"\s", "", cell)


def _head_map(cells):
    """머리 줄이면 {칸 이름: 자리, _extra, _prices: 단가일 수 있는 자리들}. 머리 줄이 아니면 None."""
    keys = [_key(c) for c in cells]
    m = {}
    for f, names in HEADS.items():
        for i, k in enumerate(keys):
            if k in names and i not in m.values():
                m[f] = i
                break
    if "name" not in m:
        weak = [i for i, k in enumerate(keys) if k in WEAK_NAMES]
        if weak:
            m["name"] = weak[0]
    extra = [i for i, k in enumerate(keys) if k in EXTRA_HEADS]
    sure = [i for i, k in enumerate(keys) if k in HEADS["price"]]
    weak = [i for i, k in enumerate(keys) if k in WEAK_PRICES]
    sale = [i for i in weak if keys[i].startswith("할인")]
    prices = sorted(set(sure + sale)) if sure else weak
    if len(m) + len(extra) + (not sure and bool(weak)) < 2 or any(_num(c) is not None for c in cells):
        return None
    if "tax" in m:   # 금액 칸이 둘(공급가액·합계)이면 나눠 기억
        total = next((i for i, k in enumerate(keys) if k in TOTAL_HEADS), None)
        base = next((i for i, k in enumerate(keys) if k in HEADS["amount"] and i != total), None)
        m.pop("amount", None)
        m |= {f: i for f, i in (("amount", base), ("total", total)) if i is not None}
    m.pop("price", None)
    if len(prices) == 1:
        m["price"] = prices[0]
    return {**m, "_extra": extra, "_prices": prices}


def _first(cells):
    return next((c for c in cells if c), "")


def _is_sum(cells):
    """합계 줄: 번호 뒤 첫 글이 '합계'·'소계'·'계' 뿐 ('계산기'·'계량컵'은 아님)."""
    words = [c for c in cells if c]
    if len(words) > 1 and re.fullmatch(r"\d{1,3}\.?", words[0]):
        words = words[1:]
    return bool(words) and bool(SUM_WORD.fullmatch(words[0]))


def _no_head(rows):
    """머리 줄이 없는 표: 모든 줄의 숫자 자리가 맞을 때만 칸을 정함. 모르면 {}."""
    width = {len(r) for r in rows}
    if width == {1}:
        return {"name": 0}
    if len(width) != 1:
        return {}
    n = width.pop()
    off = 1 if n > 2 and all(re.fullmatch(r"\d{1,3}\.?", r[0]) for r in rows) else 0
    kinds = ["n" if all(_num(r[i]) is not None for r in rows) else "x" if any(_num(r[i]) is not None for r in rows) else "t"
             for i in range(off, n)]
    shape = "".join(kinds)
    for want, names in (("tt", "name spec"), ("tnn", "name qty price"), ("ttnn", "name spec qty price"), ("txnn", "name spec qty price"),
                        ("tnnn", "name qty price amount"), ("ttnnn", "name spec qty price amount"), ("txnnn", "name spec qty price amount"),
                        ("tttnn", "name spec unit qty price"), ("txtnn", "name spec unit qty price"),
                        ("tttnnn", "name spec unit qty price amount"), ("txtnnn", "name spec unit qty price amount")):
        if shape != want:
            continue
        m = {f: i + off for i, f in enumerate(names.split())}
        if "amount" in m and not all(to_int(r[m["qty"]]) * to_int(r[m["price"]]) == to_int(r[m["amount"]]) for r in rows):
            continue   # 끝 칸이 수량 × 단가가 아니면 무슨 숫자인지 모름
        return m
    return {}


def _with_tax(qty, price, base, tax, total):
    """세액 칸이 따로 있는 줄에서 세금까지 더한 금액. 모르면 0."""
    if total:
        return total
    before = base or qty * price
    if base and price and qty * price + tax == base:   # 금액 칸이 이미 세금 포함
        return base
    return before + tax if before else 0


def _columns(rows, m, names, pick):
    """칸 자리를 정함 → (자리, 물을 것). 이름만으로 모르면 금액(수량 × 단가)이 맞는 칸을 찾고, 그래도 모르면 물음."""
    cell = lambda r, i: r[i] if i is not None and 0 <= i < len(r) else ""   # noqa: E731
    used = {i for f, i in m.items() if not f.startswith("_")} | set(m.get("_extra", ()))
    free = [i for i in range(max(map(len, rows), default=0)) if i not in used and _key(names[i] if i < len(names) else "") not in ORDER_HEADS]
    numeric = [i for i in free if any(cell(r, i) for r in rows) and all(_num(cell(r, i)) is not None for r in rows if cell(r, i))]
    ask = []
    if "price" not in m:
        cand = m.get("_prices") or [i for i in numeric]
        fit = [i for i in cand if "qty" in m and "amount" in m and rows
               and all(to_int(cell(r, m["qty"])) * to_int(cell(r, i)) == to_int(cell(r, m["amount"])) for r in rows)]
        if len(fit) == 1:
            m["price"] = fit[0]
        elif len(m.get("_prices") or []) > 1 or (cand and "amount" not in m):
            ask.append("price")
    if "qty" not in m and [i for i in numeric if i != m.get("price") and i not in (m.get("_prices") or [])]:
        ask.append("qty")
    if "name" not in m:
        ask.append("name")
    for f in ASK:
        if f in pick:
            m.pop(f, None)
            if pick[f] >= 0:
                m[f] = pick[f]
    return m, [f for f in ASK if f in ask and f not in pick]


def read(text, pick=None, limit=200):
    """→ {rows: [{name, spec, unit, qty, price, ship, seller, url, check}], skipped: [{text, why}], warn: [글],
          ask: [물을 칸], cols: [{i, name}], map: {칸: 자리}}. ask 가 있으면 rows 는 아직 맞는지 모르는 값."""
    pick = {f: int(i) for f, i in (pick or {}).items() if f in ASK and isinstance(i, int) and not isinstance(i, bool)}
    raw = [_split(ln) for ln in one_line_cells(text).split("\n") if ln.strip() and not re.fullmatch(r"[\s|:\-+]+", ln)]
    m, names, skipped, warn = None, [], [], []
    for i, cells in enumerate(raw[:3]):
        m = _head_map(cells)
        if m:
            names, raw, before = cells, raw[i + 1:], raw[:i]
            skipped += [{"text": " · ".join(c for c in b if c), "why": "표 제목 줄"} for b in before]
            break
    if m is None and len(raw) > 1 and len(raw[0]) >= 3 and not any(_num(c) is not None for c in raw[0]) \
            and any(_num(c) is not None for r in raw[1:] for c in r):
        m, names, raw = {}, raw[0], raw[1:]   # 숫자 없는 첫 줄 = 이름을 모르는 머리 줄
    rows, sums = [], []
    for cells in raw:
        if _is_sum(cells):
            sums.append(cells)
            skipped.append({"text": " · ".join(c for c in cells if c), "why": "합계 줄"})
        else:
            rows.append(cells)
    if m is None:
        m = _no_head([r for r in rows if not SHIP_WORD.fullmatch(_first(r))] or rows)
        ask = [] if m else [f for f in ASK if f not in pick]
        m = m | pick
    else:
        m, ask = _columns([r for r in rows if not SHIP_WORD.fullmatch(_first(r))], m, names, pick)
    m = {f: i for f, i in m.items() if f.startswith("_") or i >= 0}
    book = "name" in m and names and re.search(r"도서|책", names[m["name"]])
    out, taxed = [], 0   # taxed: 단가에 더한 세액
    for cells in rows:
        get = lambda f: cells[m[f]] if f in m and m[f] < len(cells) else ""  # noqa: E731,B023
        line = " · ".join(c for c in cells if c)
        name = get("name")
        first = next((c for c in cells if c and not re.fullmatch(r"\d{1,3}\.?", c)), "")
        fee = SHIP_WORD.fullmatch(first) or EXTRA_WORD.fullmatch(first)
        if fee:   # 배송비·부가세 줄: 품명 칸이 아닌 데 적혀 있어도 한 줄로 담음
            nums = [n for n in (_num(c) for i, c in enumerate(cells) if c != first and i != m.get("qty")) if n]
            fee_price = to_int(get("amount")) or to_int(get("price")) or (nums[-1] if nums else 0)
            if not fee_price:
                skipped.append({"text": line, "why": "금액이 없는 줄"})
                continue
            out.append({"name": first, "spec": "", "unit": "식", "qty": 1, "price": fee_price, "ship": 0, "seller": get("seller"), "url": "",
                        "check": "부가세가 단가에 이미 들어 있으면 빼세요" if EXTRA_WORD.fullmatch(first) else ""})
            continue
        if SUM_WORD.fullmatch(name):   # 앞 칸(구분 등)이 있고 품명 칸에 '합계' 라고 적힌 줄
            sums.append(cells)
            skipped.append({"text": line, "why": "합계 줄"})
            continue
        if not name and "name" in m:
            skipped.append({"text": line, "why": "품명이 빈 줄"})
            continue
        if any(re.match(r"[-−△▲(]\s*[₩￦]?\d", get(f)) for f in ("price", "amount")):
            skipped.append({"text": line, "why": "빼는 금액(할인)은 담지 못해요"})
            continue
        q, p, a = (_num(get(f)) for f in ("qty", "price", "amount"))
        if get("qty") and q == 0:
            skipped.append({"text": line, "why": "수량이 0"})
            continue
        qty, price, check = q or 1, p or 0, []
        if get("qty") and q is None:
            qty = max(1, to_int(get("qty"), 1))
            check.append(f"수량 '{get('qty')}' 확인")
        if get("price") and p is None:
            price = to_int(get("price"))
            check.append(f"단가 '{get('price')}' 확인")
        tax = to_int(get("tax"))
        if tax or get("total"):   # 견적서: 단가를 세금 포함으로 (에듀파인 예상단가는 실제 낼 금액)
            a = _with_tax(qty, price, a or 0, tax, _num(get("total")) or 0)
            if a and qty * price != a:
                price, taxed = a // qty, taxed + tax
        elif not price and a:
            price = a // qty
        if a and qty * price != a and not check:
            check.append(f"표의 금액은 {a:,}원")
        spec = ", ".join(x for x in [get("spec")] + [cells[i] for i in m.get("_extra", ()) if i < len(cells)] if x)
        out.append({"name": name, "spec": spec, "unit": get("unit") or ("권" if book else "개"), "qty": qty, "price": price,
                    "ship": to_int(get("ship")), "seller": get("seller"), "url": get("url"), "check": ", ".join(check)})
    if len(out) > limit:
        warn.append(f"한 번에 {limit}개까지 담을 수 있어 나머지 {len(out) - limit}개는 빠져요")
        out = out[:limit]
    if taxed and not ask:
        warn.append(f"세액 {taxed:,}원을 단가에 더해 부가세 포함 금액으로 담아요")
    if sums and not ask:   # 표에 적힌 마지막 합계와 견줌
        last = sums[-1]
        said = _num(last[m["amount"]]) if m.get("amount", 99) < len(last) else None
        if "tax" in m:
            cell = lambda f: (_num(last[m[f]]) or 0) if m.get(f, 99) < len(last) else 0  # noqa: E731
            said = cell("total") or (cell("amount") and cell("amount") + cell("tax"))
        said = said or next((n for n in (_num(c) for c in reversed(last)) if n), 0)
        mine = sum(r["qty"] * r["price"] for r in out)
        with_ship = mine + sum(r["ship"] for r in out)
        if said and said not in (mine, with_ship):
            warn.append(f"표에 적힌 합계는 {said:,}원인데 읽은 물건의 합계는 {mine:,}원이에요. 빠지거나 다른 줄이 없는지 봐 주세요")
    width = max([len(r) for r in rows] + [len(names)], default=0)
    cols = []
    for i in range(width):
        eg = next((r[i] for r in rows if i < len(r) and r[i]), "")
        head = names[i] if i < len(names) and names[i] else f"{i + 1}번째 칸"
        cols.append({"i": i, "name": f"{head} (예: {eg[:20]})" if eg else head})
    return {"rows": out, "skipped": skipped, "warn": warn, "ask": [{"f": f, "label": ASK[f]} for f in ask], "cols": cols,
            "map": {f: m[f] for f in ASK if f in m}}
