"""서버 API: AI 채팅창 넘겨주기 (0.6.156, Claude 프로젝트처럼 3단계) — 동작은 desk/chatrelay.py.
0.6.171 AI 답을 열린 한글 문서 칸에 바로 넣기(/api/ai/docput) — 동작은 desk/docput.py, 화면은 web/js/aidock-docput.js.

화면은 web/js/aidock-relay.js (받은 쪽 줄, [↗ ○○ 대화에서 이어 가기]). 말풍선 끌어 보내기는 0.6.178 에서 뺌.
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

import re

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import chatrelay, docput

_MENU = r"[a-z-]{1,30}"


def _menu(v, required=True):
    if not required and v in (None, "", "general"):
        return ""
    need(isinstance(v, str) and re.fullmatch(_MENU, v), "메뉴 이름이 잘못되었습니다")
    return v


@api("GET", "/api/ai/chat/relay")
def ai_chat_relay_list(app, q, body):
    """그 메뉴로 넘겨받은 것 (새것부터, 7일 · 저절로 온 것은 3일)."""
    return {"items": chatrelay.items(app.db, _menu(q.get("menu")))}


@api("POST", "/api/ai/chat/relay")
def ai_chat_relay_add(app, q, body):
    """[↗ 이어 가기](continue) → 그 메뉴 대화에 '○○ 대화에서 보냄'."""
    kind = body.get("kind") if body.get("kind") in ("continue",) else "continue"
    conv = body.get("conv") if isinstance(body.get("conv"), str) and re.fullmatch(r"[A-Za-z0-9_-]{0,40}", body.get("conv")) else ""
    try:
        item = chatrelay.add(app.db, _menu(body.get("to")), _menu(body.get("from"), False), kind,
                             text_field(body.get("q"), "질문", 4000), text_field(body.get("a"), "답", 20000), conv)
    except chatrelay.RelayError as e:
        raise ApiError(400, str(e)) from e
    return {"item": item}


@api("DELETE", "/api/ai/chat/relay")
def ai_chat_relay_delete(app, q, body):
    rid = q.get("id") or ""
    need(rid.isdigit(), "번호가 잘못되었습니다")
    chatrelay.delete(app.db, int(rid))
    return {"ok": True}


def path_list(v):
    """업무 폴더 파일 경로 목록 (없으면 None = 저절로 고르기)."""
    if v is None:
        return None
    need(isinstance(v, list) and len(v) <= 8 and all(isinstance(x, str) and len(x) <= 500 for x in v), "참고 파일은 8개까지예요")
    return v


def attachment_list(v):
    """채팅창에 붙인 파일 [{name, kind, text}] — /api/ai/chat 과 같은 모양·한도."""
    from .. import chatattach
    rows = v if isinstance(v, list) else []
    need(len(rows) <= chatattach.ATTACH_MAX_FILES, f"첨부 파일은 한 번에 최대 {chatattach.ATTACH_MAX_FILES}개까지 보낼 수 있습니다.")
    out = []
    for a in rows:
        if isinstance(a, dict) and isinstance(a.get("text"), str) and a["text"].strip():
            need(len(a["text"]) <= chatattach.ATTACH_MAX_EXTRACT + 100, "첨부 파일 글자가 너무 깁니다.")
            out.append({"name": text_field(a.get("name"), "첨부 파일 이름", 200) or "첨부파일", "text": a["text"],
                        "kind": text_field(a.get("kind"), "파일 종류", 20)})
    return out


# ---------------- 0.6.171 AI 답 → 문서 칸에 바로 넣기 ----------------
@api("POST", "/api/ai/docput")
def ai_docput(app, q, body):
    mode = "fill" if body.get("mode") == "fill" else "answer"   # fill: 앞선 답 없이 문서 전체를 읽고 빈칸 채우기
    answer = text_field(body.get("answer"), "답", 20000, mode == "answer")
    question = text_field(body.get("question"), "질문", 4000)
    doc_text = text_field(body.get("doc_text"), "문서 글", 20000)
    doc = text_field(body.get("doc"), "문서 이름", 300)
    cells = text_field(body.get("cells"), "문서 칸", 20000, True)
    raw_ids = body.get("ids") if isinstance(body.get("ids"), list) else []
    ids = [i for i in raw_ids if isinstance(i, int) and 0 < i < 100000][:5000]
    need(ids, "문서 칸 번호가 없습니다")
    raw_tables = body.get("tables") if isinstance(body.get("tables"), list) else []   # 표 이름 T1·T2 (표 고치기 ops 가 고를 수 있는 표)
    tables = [t for t in raw_tables if isinstance(t, str) and re.fullmatch(r"T\d{1,3}", t)][:300]
    kw = {}
    if mode == "fill":   # 참고 자료: 화면이 정한 것(files)이 있으면 그것만, 없으면 저절로 고름. 채팅창에 붙인 파일이 먼저
        kw = {"files": path_list(body.get("files")), "attachments": attachment_list(body.get("attachments")),
              "item_id": body.get("item_id") if type(body.get("item_id")) is int else None,
              "sofar": text_field(body.get("sofar"), "앞에서 채운 것", 6000)}
    part = body.get("part")   # 긴 문서를 구역으로 나눠 부를 때 {n: [지금, 모두], title}
    if isinstance(part, dict) and isinstance(part.get("n"), list) and len(part["n"]) == 2 and all(type(x) is int and 0 < x < 200 for x in part["n"]):
        kw["part"] = {"n": part["n"], "title": text_field(part.get("title"), "부분 제목", 200)}
    if type(body.get("after")) is int and 0 < body["after"] < 100000:   # 답이 잘려 이어 물을 때: 여기까지는 이미 고름
        kw["after"] = body["after"]
    try:
        return docput.plan(app.db, app.config, doc, question, answer, cells, ids, mode=mode, doc_text=doc_text, tables=tables, **kw)
    except docput.DocPutError as e:
        raise ApiError(400, str(e)) from e


# ---------------- 2026-12-28 댓글로 고치기: 댓글을 단 곳만 (desk/docfix.py) ----------------
@api("POST", "/api/ai/docfix")
def ai_docfix(app, q, body):
    from .. import docfix
    rows = body.get("items")
    need(isinstance(rows, list) and 0 < len(rows) <= docfix.MAX_ITEMS and all(isinstance(r, dict) for r in rows), "고칠 곳이 없습니다")
    need(all(isinstance(r.get("text"), str) and len(r["text"]) <= docfix.MAX_TEXT for r in rows), f"고칠 글이 너무 길어요 ({docfix.MAX_TEXT}자까지)")
    items = [{"text": r["text"], "where": text_field(r.get("where"), "자리", 200),
              "around": text_field(r.get("around"), "고칠 글이 든 문단", docfix.MAX_TEXT * 2)} for r in rows]
    raw = body.get("before") if isinstance(body.get("before"), list) else []   # 앞서 단 댓글과 그때 고친 글 (다시 고치기)
    before = [{"say": text_field(b.get("say"), "앞 댓글", 2000), "texts": [text_field(t, "앞서 고친 글", docfix.MAX_TEXT * 2) for t in (b.get("texts") or [])[:len(items)]]}
              for b in raw[-3:] if isinstance(b, dict) and isinstance(b.get("texts"), list)]
    try:
        return docfix.fix(app.db, app.config, text_field(body.get("doc"), "문서 이름", 300), text_field(body.get("say"), "댓글", 2000, True), items, before,
                          kind="xlsx" if body.get("kind") == "xlsx" else "", about=text_field(body.get("about"), "표 머리글", 2000), files=path_list(body.get("files")))
    except docput.DocPutError as e:
        raise ApiError(400, str(e)) from e


# ---------------- 2026-12-22 참고 파일 고르기 (공통 부품, desk/refpick.py · web/js/refpick.js) ----------------
@api("POST", "/api/ai/refs")
def ai_refs(app, q, body):
    """질문 → 자료가 필요한지와 업무 폴더 추천 파일. AI 를 부르지 않고 색인만 봄."""
    from .. import folderfresh, refpick
    question = text_field(body.get("question"), "질문", 2000, True)
    if refpick.words_of(question):   # 인사말까지 폴더를 훑지 않게
        folderfresh.before_search(app.db, app.config, question)
    menu = body.get("menu") if isinstance(body.get("menu"), str) else ""
    return refpick.suggest(app.db, app.config["folderdoc_folder"], question, menu, names=[s["name"] for s in app.db.students()])
