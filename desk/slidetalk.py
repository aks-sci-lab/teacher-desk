"""연수·회의·학부모 안내 슬라이드 ([문서 작성]에서, 2026-12-28 선생님 "문서 작성에 넣는게 좋을까 수업에 넣는게 좋을까" → 둘 다, 엔진은 하나).

수업 슬라이드와 같은 원고(desk/lessonslides.py)·보관(slidestore.py)·창(web/js/slides/window.js)을 쓰고, 다른 것은 셋뿐:
- 차시가 없다 → 표 doc_slides 에 부탁과 자료를 적어 두고, 차시 번호를 쓰는 곳에는 -(슬라이드 번호) 를 넘긴다(slidestore.for_step·slidedraft._state 가 알아봄).
- 교과서가 아니라 고른 참고 자료로 쓴다. 자료 글은 이 PC 의 DB 에 함께 두어 의견 고치기와 내용 점검도 같은 자료를 본다.
- 자료에 없는 것을 지어내면 안 된다 → 부탁 글(slidetalkask.py), AI 가 쓴 숫자 가운데 자료에 없는 것을 앱이 찾아 '볼 곳' 으로 표시, 내용 점검이 자료와 견줌.
"""
import json
from datetime import date

from . import ai, docdraft, docmaterials, docput, folderdoc, foldersearch, lessons, slidedraft, slidedress, sliderules, slidestore, slidetalkask
from .db import now_str
from .lessonslides import SlideError

KINDS = ("cover", "explain", "summary")
MAX_TASK = 1000


def _plan(db, sid):
    """그 원고의 부탁과 자료 {task, who, size, refs, material, odd}. [문서 작성]에서 만든 것이 아니면 {}."""
    return slidedraft._state(db, -int(sid))["plan"]


def material_of(db, row):
    """의견 고치기·내용 점검이 볼 자료. 수업 슬라이드면 None."""
    return json.loads(row["talk"]) if row.get("talk") else None


def _materials(db, config, task, files, attachments, src, request, talk, must):
    """→ (자료 글, 쓴 파일 칩, 학생 정보가 있어 저절로 안 본 파일 수)"""
    left, info = [], {}
    if files is None:
        files = docmaterials.pick(db, config, f"{task} {(src or {}).get('title') or ''}", item_id=(src or {}).get("id"), left=left)
    paths = docmaterials.known(db, files)
    year = folderdoc.school_year()
    want = foldersearch.target_year(task, year) if foldersearch.named_years(task, year) else None
    request = request if len(request or "") > 300 else ""   # 짧은 부탁은 할 일 칸에 다 들어 있음(docask._slides). 칸을 고치면 고친 것만 따르게
    parts = (docdraft.asked_block(request, talk, must, False), docdraft.source_block(db, src, docdraft.SRC_CLI), docmaterials.text(db, config, paths, task, attachments, info, want))
    names = [s["name"] for s in db.students()]   # 이 PC 에 두는 글이라 이름을 되돌려 둠. 밖으로 갈 때는 ai.ask 가 가림
    return ai.unmask_names("\n\n".join(p for p in parts if p), names), docmaterials.view(paths, info) + [{"name": a["name"]} for a in attachments], len(left)


def make(db, config, task, who="연수", size="mid", files=None, attachments=(), src=None, request="", talk="", must=False):
    """원고 자리를 만들고 뒤에서 쓰기 시작 → 슬라이드 번호."""
    task = _task(task, who, size)
    _ready(config)
    lessons.ensure_schema(db)
    material, refs, left = _materials(db, config, task, files, attachments, src, request, talk, must)
    with db.lock:
        at = now_str()   # rev 0: 아직 다 쓰지 않음
        sid = db.execute("INSERT INTO lesson_slides(step_id, title, doc, rev, made_at, updated_at) VALUES(NULL, ?, ?, 0, ?, ?)", (task[:300], '{"v": 1, "slides": []}', at, at))
        slidedraft._save(db, -sid, plan={"task": task, "who": who, "size": size, "refs": refs, "material": material, "odd": []},
                         said=[f"학생 정보가 있을 수 있는 파일 {left}개는 보지 않았어요"] if left else [])
    _start(db, config, sid, task)
    return sid


def again(db, config, sid, task, who, size):
    """같은 자료로 처음부터 다시 쓰기. 지난 판은 남음."""
    task = _task(task, who, size)
    _ready(config)
    slidestore._row(db, sid)
    with db.lock:
        plan = _plan(db, sid)
        if not plan:
            raise SlideError("[문서 작성]에서 만든 슬라이드가 아니에요")
        slidedraft._save(db, -int(sid), plan={**plan, "task": task, "who": who, "size": size})
    _start(db, config, int(sid), task)


def _task(task, who, size):
    task = (task or "").strip()[:MAX_TASK]
    if not task:
        raise SlideError("어떤 슬라이드를 만들지 한 줄 적어 주세요")
    if who not in slidetalkask.WHO or size not in slidetalkask.SIZES:
        raise SlideError("쓰는 자리와 길이를 다시 골라 주세요")
    return task


def who(config):
    """{label, why: 못 쓰는 까닭, slow: 디자인 입히기가 오래 걸리는 AI}"""
    return {**slidedraft.who(config, pics=False), "slow": slidedress.who(config)["slow"]}


def _ready(config):
    why = who(config)["why"]
    if why:
        raise SlideError(why)


def _start(db, config, sid, task):
    slidedraft.writer(db, config).put({"kind": "talk", "step": -sid, "key": "talk", "title": task[:40], "pages": [], "run": _write})


def _write(w, job):
    db, config, step = w.db, w.config, job["step"]
    plan = slidedraft._state(db, step)["plan"]
    if not plan:
        return   # 쓰기 전에 지움
    today = date.today()
    got = slidedraft.loads(w._ask(slidetalkask.write(task=plan["task"], who=plan["who"], size=plan["size"], today=f"{today:%Y-%m-%d}", material=plan["material"],
                                                    me=docput.my_info(config, today, db, plan["task"])), slidetalkask.RULES))
    for s in (s for s in got["slides"] if isinstance(s, dict)):
        s["kind"] = s["kind"] if s.get("kind") in KINDS else "explain"
        s["cols"] = [[{**x, "step": 0} for x in c if isinstance(x, dict) and x.get("t") != "fig"] for c in s.get("cols") or [] if isinstance(c, list)]
    with db.lock:
        rev = slidestore._row(db, -step)["rev"]
        slides, symbols, said = slidedraft.tidy(got, f"t{rev + 1}")   # 다시 쓰면 번호가 달라 앞 원고의 의견이 엉뚱한 장에 붙지 않음
        deck = slidestore.for_step(db, step)
        title = got.get("title") if isinstance(got.get("title"), str) else ""
        doc = {"v": 1, "title": title.strip() or plan["task"], "ai": True, "look": deck["doc"].get("look") if deck else None, "slides": slides, "symbols": symbols}
        slidestore.put(db, config.data_dir, step, doc, "AI 원고")
        odd = sliderules.strange(doc, f"{plan['task']}\n{plan['material']}\n{today:%Y %m %d}")
        s = slidedraft._state(db, step)
        slidedraft._save(db, step, plan={**s["plan"], "odd": odd}, fit={x["id"]: 0 for x in slides}, said=(s["said"] + said)[-30:])
    db.log(f"발표 슬라이드 원고 AI 가 씀 ({len(slides)}장)")


def okay(db, sid, page):
    """[숫자 맞아요]: 그 장의 숫자는 다시 알리지 않음."""
    with db.lock:
        deck, plan = slidestore.view(slidestore._row(db, sid)), _plan(db, sid)
        mine = next((s for s in deck["doc"]["slides"] if s["id"] == page), None)
        if mine and plan:
            seen = {n for n, _ in sliderules.numbers(sliderules.words(mine))}
            slidedraft._save(db, -int(sid), plan={**plan, "odd": [n for n in plan["odd"] if n not in seen]})
        return slidestore.view(slidestore._row(db, sid))


def info(db, sid):
    """창이 쓰는 것: 부탁과 고른 자료 이름(자료 글은 보내지 않음)."""
    plan = _plan(db, sid)
    if not plan:
        raise SlideError("없는 슬라이드예요")
    return {**{k: plan[k] for k in ("task", "who", "size", "refs")}, "whos": list(slidetalkask.WHO)}


def decks(db, config):
    lessons.ensure_schema(db)
    w = slidedraft.writer(db, config)
    rows = db.query("SELECT s.id, s.title, s.updated_at at, json_array_length(s.doc, '$.slides') n FROM lesson_slides s JOIN doc_slides d ON d.slide_id = s.id ORDER BY s.updated_at DESC, s.id DESC")
    for r in rows:
        got = w.status(-r["id"])
        r["busy"] = bool(got["now"] or got["wait"])
    return rows
