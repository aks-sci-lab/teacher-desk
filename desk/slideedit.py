"""차시 슬라이드 고치기 (PR 3, 2026-12-24): 화면에서 누르거나 끌어 고친 것 하나 = 새 판 하나. AI 는 부르지 않음.

고침은 ops 목록으로 받음(의견 달아 고치기도 같은 모양을 씀). 하나라도 못 하면 모두 하지 않음.
- set      {slide, id?, value}       : 항목(id 가 없으면 장)의 칸 바꾸기. 값이 null 이면 그 칸을 비움
- add      {slide, col, before?, value} : 항목 넣기(before 앞에, 없으면 그 단 맨 아래)
- del      {slide, id}               : 항목 빼기
- move     {slide, id, col, before?} : 항목 옮기기. col 이 단 수와 같으면 새 단
- addSlide {after?, value?}          : 빈 장 넣기(after 뒤에, 없으면 맨 앞)
- delSlide {slide} · moveSlide {slide, before?} · copySlide {slide}
- merge    {slide}                   : 바로 앞 장에 합치기
- design   {slide, value}            : 디자인. null 이면 빼고 기본 모양으로, "seen" 이면 그림을 확인했음
- look     {value}                   : 디자인의 색 분위기
- split    {slide, pair}             : 둘로 나누기. 나누는 계산은 화면(web/js/slides/fit.js splitHere)
마지막에 늘 lessonslides.check 를 지나므로 글을 모두 지운 항목은 빠지고, 누르는 차례는 0부터 다시 매겨짐.
"""
import copy
import json
import re

from . import lessonslides, slideclean, slidestore
from .lessonslides import SlideError

APP_ONLY = {"id", "t", "src", "cut", "alt"}   # 그림 파일과 자른 자리는 그림 넣기로만 바뀜
SLIDE_FIELDS = {"title", "eye", "note", "kind"}
WHY = {"moveSlide": "장 옮기기", "delSlide": "장 지우기", "addSlide": "장 넣기", "copySlide": "장 넣기", "merge": "장 합치기", "split": "장 나누기", "design": "디자인", "look": "색 분위기"}
PART = re.compile(r"\s*\((\d+)/(\d+)\)\s*$")


def _items(s):
    return [x for col in s["cols"] for x in col]


def _index(doc, sid):
    for i, s in enumerate(doc["slides"]):
        if s["id"] == sid:
            return i
    raise SlideError("그 장이 없어졌어요. 창을 다시 열어 주세요")


def _find(s, iid):
    for col in s["cols"]:
        for i, x in enumerate(col):
            if x["id"] == iid:
                return col, i
    raise SlideError("그 항목이 없어졌어요. 창을 다시 열어 주세요")


def _put_in(s, x, n, before):
    """n 번째 단의 before 앞에. n 이 단 수와 같으면 새 단."""
    if type(n) is not int or not 0 <= n <= len(s["cols"]) or n >= lessonslides.MAX_COLS:
        raise SlideError(f"단은 {lessonslides.MAX_COLS}개까지 둘 수 있어요")
    if n == len(s["cols"]):
        s["cols"].append([])
    col = s["cols"][n]
    if len(col) >= lessonslides.MAX_ITEMS:
        raise SlideError("한 단에 더 넣을 수 없어요. 장을 나눠 주세요")
    at = next((i for i, y in enumerate(col) if y["id"] == before), None) if before else len(col)
    if at is None:
        raise SlideError("넣을 자리가 없어졌어요. 창을 다시 열어 주세요")
    col.insert(at, x)


def _change(target, value, allowed):
    if not isinstance(value, dict) or not value or set(value) - allowed:
        raise SlideError("고칠 수 없는 칸이에요")
    for k, v in value.items():
        if v is None:
            target.pop(k, None)
        else:
            target[k] = v


def _fields(t):
    return (lessonslides.COMMON | lessonslides.ITEM_KEYS[t]) - APP_ONLY


def _edited(s):
    if s.get("beyond"):
        s["beyond"]["edited"] = True   # 확인한 글과 달라짐 → 출처 줄에 '선생님이 고침'


def op_set(doc, op):
    s = doc["slides"][_index(doc, op.get("slide"))]
    if op.get("id"):
        col, i = _find(s, op["id"])
        _change(col[i], op.get("value"), _fields(col[i]["t"]))
    else:
        _change(s, op.get("value"), SLIDE_FIELDS)
        if (s["kind"] == "beyond") != bool(s.get("beyond")):
            raise SlideError("교과서 밖 장의 종류는 바꿀 수 없어요")
    if set(op["value"]) - {"note", "step"}:
        _edited(s)


def op_add(doc, op):
    s = doc["slides"][_index(doc, op.get("slide"))]
    v = op.get("value")
    if not isinstance(v, dict) or v.get("t") not in lessonslides.ITEM_KEYS or (s.get("beyond") and v["t"] not in lessonslides.BEYOND_ITEMS):
        raise SlideError("이 장에는 넣을 수 없는 항목이에요")
    x = {"t": v["t"], "step": max((y["step"] for y in _items(s)), default=-1) + 1}
    _change(x, {k: w for k, w in v.items() if k != "t"}, _fields(v["t"]))
    _put_in(s, {**x, "id": ""}, op.get("col"), op.get("before"))
    _edited(s)


def op_del(doc, op):
    s = doc["slides"][_index(doc, op.get("slide"))]
    col, i = _find(s, op.get("id"))
    col.pop(i)
    _edited(s)


def op_move(doc, op):
    s = doc["slides"][_index(doc, op.get("slide"))]
    if op.get("before") == op.get("id"):
        return
    col, i = _find(s, op.get("id"))
    x = col.pop(i)
    x.pop("at", None)   # 손으로 놓은 자리는 풀림
    _put_in(s, x, op.get("col"), op.get("before"))


def op_add_slide(doc, op):
    at = _index(doc, op["after"]) + 1 if op.get("after") else 0
    s = {"id": "", "kind": "explain", "title": "새 장", "sec": doc["slides"][at - 1]["sec"] if at else "", "eye": "", "note": "", "cols": []}
    if op.get("value"):
        _change(s, op["value"], SLIDE_FIELDS)
    doc["slides"].insert(at, s)


def op_del_slide(doc, op):
    doc["slides"].pop(_index(doc, op.get("slide")))
    if not doc["slides"]:
        raise SlideError("마지막 한 장은 지울 수 없어요. 슬라이드를 모두 지우려면 [지우기]를 눌러 주세요")


def op_move_slide(doc, op):
    if op.get("before") == op.get("slide"):
        return
    s = doc["slides"].pop(_index(doc, op.get("slide")))
    doc["slides"].insert(_index(doc, op["before"]) if op.get("before") else len(doc["slides"]), s)


def op_copy_slide(doc, op):
    i = _index(doc, op.get("slide"))
    s = copy.deepcopy(doc["slides"][i])
    s["id"] = ""   # 항목 번호는 check 가 겹친 것을 보고 새로 매김 → 디자인의 자리표도 함께 바뀜
    doc["slides"].insert(i + 1, s)


def op_merge(doc, op):
    i = _index(doc, op.get("slide"))
    if not i:
        raise SlideError("앞 장이 없어요")
    a, b = doc["slides"][i - 1], doc["slides"][i]
    if a.get("beyond") or b.get("beyond"):
        raise SlideError("교과서 밖 추천 장은 합칠 수 없어요. 출처가 섞이지 않게 하려는 거예요")
    have, later = {x["id"] for x in _items(a)}, max((x["step"] for x in _items(a)), default=-1) + 1
    for n, col in enumerate(b["cols"]):
        keep = [{**x, "step": x["step"] + later} for x in col if not (x["id"].endswith("r") and x["id"][:-1] in have)]   # 나눌 때 다시 적어 둔 식·그림은 뺌
        if n < len(a["cols"]):
            a["cols"][n] += keep
        elif keep:
            a["cols"].append(keep)
    if any(len(c) > lessonslides.MAX_ITEMS for c in a["cols"]):
        raise SlideError("두 장의 내용이 너무 많아 합칠 수 없어요")
    ta, tb = PART.search(a["title"]), PART.search(b["title"])
    if ta and tb and ta[2] == tb[2] == "2":
        a["title"] = a["title"][:ta.start()]
    a["title"] = a["title"] or b["title"]
    a["note"] = "\n".join(dict.fromkeys(t for t in (a["note"], b["note"]) if t))
    doc["slides"].pop(i)


def op_split(doc, op):
    i = _index(doc, op.get("slide"))
    old, pair = doc["slides"][i], op.get("pair")
    if old.get("beyond"):
        raise SlideError("교과서 밖 추천 장은 나눌 수 없어요")
    if not (isinstance(pair, list) and len(pair) == 2 and all(isinstance(s, dict) and isinstance(s.get("cols"), list) and all(isinstance(c, list) and c for c in s["cols"]) for s in pair)):
        raise SlideError("여기서는 나눌 수 없어요")
    new = [x for s in pair for c in s["cols"] for x in c if isinstance(x, dict)]
    if not {x["id"] for x in _items(old)} <= {x.get("id") for x in new}:
        raise SlideError("나누다가 빠진 항목이 있어 그대로 두었어요")
    pair = lessonslides.yield_ids(pair, doc["slides"][:i] + doc["slides"][i + 1:])
    doc["slides"][i:i + 1] = [{**old, "title": pair[0].get("title"), "cols": pair[0]["cols"]}, {**old, "id": "", "title": pair[1].get("title"), "note": "", "design": None, "cols": pair[1]["cols"]}]   # 메모는 앞 장에만(인쇄에 두 번 나오지 않게)


def op_design(doc, op):
    s = doc["slides"][_index(doc, op.get("slide"))]
    if "design" not in s or op.get("value") not in (None, "seen"):
        raise SlideError("이 장에는 입힌 디자인이 없어요")
    if op["value"]:
        s["design"]["seen"] = slideclean.mark(s)
    else:
        del s["design"]


def op_look(doc, op):
    if op.get("value") not in slideclean.LOOKS:
        raise SlideError("모르는 색 분위기예요")
    doc["look"] = op["value"]


OPS = {"set": op_set, "add": op_add, "del": op_del, "move": op_move, "addSlide": op_add_slide, "delSlide": op_del_slide,
       "moveSlide": op_move_slide, "copySlide": op_copy_slide, "merge": op_merge, "split": op_split, "design": op_design, "look": op_look}


def apply(doc, ops):
    """원고에 고침을 차례로. 받은 doc 을 바꿈."""
    if not isinstance(ops, list) or not 0 < len(ops) <= 50:
        raise SlideError("고칠 것이 없어요")
    for op in ops:
        fn = OPS.get(op.get("op")) if isinstance(op, dict) else None
        if not fn:
            raise SlideError("모르는 고치기예요. 업무 데스크를 새로 고친 뒤 다시 해 주세요")
        fn(doc, op)
    return doc


def edit(db, data_dir, sid, ops, rev):
    """→ 새 원고. 바뀐 것이 없으면 새 판을 만들지 않음."""
    with db.lock:
        row = slidestore._row(db, sid)
        slidestore._check_rev(row, rev)
        old = json.loads(row["doc"])
        doc, _ = lessonslides.check(apply(copy.deepcopy(old), ops), lessonslides.ids(old["slides"]) | slidestore.noted(db, sid))
        if doc == old:
            return slidestore.view(row)
        return slidestore.save(db, data_dir, row, doc, WHY.get(ops[0]["op"], slidestore.EDIT))
