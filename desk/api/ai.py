"""서버 API: AI 요약·질문·오른쪽 채팅창·CLI 연결·AI 검색·쿨메신저 보내기(채팅창).

desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·check_date·api 등)와 기능 모듈

@api("GET", "/api/ai/weekly")
def ai_weekly_get(app, q, body):
    return {**app.ai_job.state(), "auto_window": aiclass.window(app.db, app.config)}


@api("GET", "/api/ai/auto-window")
def ai_auto_window(app, q, body):
    """자동 요약을 지금 돌려도 되는지 (내 수업 시간) · 설정 화면의 '다음 자동 요약' 표시."""
    return {**aiclass.window(app.db, app.config), "queue": app.item_ai.summary(), "pending": app.item_ai.pending()}


@api("POST", "/api/ai/weekly")
def ai_weekly_run(app, q, body):
    """요약 시작 (이미 하는 중이면 그대로). 결과는 GET 으로 확인."""
    need(app.config["ai_enabled"], ai.OFF_MSG)
    try:
        ai.check_local(app.config["ai_base"])
    except ai.AIError as e:
        raise ApiError(400, str(e))
    kind = "new" if body.get("kind") == "new" else "full"
    # 범위: visit(마지막으로 닫은 이후, 기본) / week(지난 1주일)
    since = visits.since(app.db) if body.get("range", "visit") == "visit" else None
    win = aiclass.window(app.db, app.config)
    if body.get("auto") is True and not win["allowed"]:   # 브리핑을 열 때 저절로: 수업 시간이 아니면 시작하지 않음
        return {**app.ai_job.state(), "auto_window": win}
    app.ai_job.start(kind, since=since)
    return {**app.ai_job.state(), "auto_window": win}


@api("POST", "/api/ai/hidden")
def ai_hidden(app, q, body):
    """요약 줄 지우기·되돌리기."""
    key = text_field(body.get("key"), "지울 줄", 400, True)
    return {"hidden": ai.set_hidden(app.db, key, body.get("hide", True) is not False)}


@api("POST", "/api/ai/check")
def ai_check(app, q, body):
    base = text_field(body.get("base"), "AI 주소", 200) or app.config["ai_base"]
    try:
        return ai.check(base, app.db)
    except ai.AIError as e:
        raise ApiError(400, str(e))


@api("GET", "/api/ai/guard")
def ai_guard(app, q, body):
    """0.6.50 설정 ② '로컬 LLM 거치기' 상태: 이 PC 의 LM Studio 가 있는지 + 마지막 결과 (가린 글자는 없음)."""
    out = {"last": app.db.get_meta("privacy_guard"), "local_ok": False, "local_model": ""}
    try:
        names = ai.models(app.config["ai_base"])
        out["local_ok"] = bool(names)
        out["local_model"] = app.config["ai_model"] or (names[0] if names else "")
    except ai.AIError as e:
        out["local_error"] = str(e)
    return out


@api("GET", "/api/ai/cache")
def ai_cache(app, q, body):
    """2026-12-08 설정 → AI 한 줄: 최근 API 요청의 캐시 적중 비율·잦은 어긋남 까닭 (토큰 수만, 글은 없음)."""
    from .. import aicache
    return aicache.summary(app.db)


@api("POST", "/api/ai/models")
def ai_models(app, q, body):
    """AI 모델 목록: local 은 이 PC 의 LM Studio, 그 밖은 외부 API (누를 때만, 질문·자료는 보내지 않음)."""
    provider = text_field(body.get("provider"), "AI 사용 방식", 20) or "local"
    try:
        if provider == "local":
            base = text_field(body.get("base"), "AI 주소", 200) or app.config["ai_base"]
            return {"models": ai.models(base), "current": app.config["ai_model"]}
        key = text_field(body.get("key"), "API 키", 512)
        return {"models": providers.list_models(app.config, provider, key),
                "current": app.config[f"ai_{provider}_model"] if provider in providers.EXTERNAL | providers.CLI else ""}
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e


# 0.6.26 CLI AI [연결] 단추: 상태 → 설치(뒤에서) → 로그인 창 → 시험 질문
CLI_JOB = cliconnect.Job()


def cli_provider(body):
    provider = text_field(body.get("provider"), "CLI", 20, True)
    need(provider in providers.CLI, "모르는 CLI 입니다")
    return provider


@api("GET", "/api/cli/status")
def cli_status(app, q, body):
    return {"tools": cliconnect.status(), "job": CLI_JOB.snapshot(),
            "work": app.config["ai_work_provider"], "general": app.config["ai_provider"]}


@api("POST", "/api/cli/install")
def cli_install(app, q, body):
    try:
        return {"job": CLI_JOB.start(cli_provider(body))}
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/cli/login")
def cli_login(app, q, body):
    try:
        return cliconnect.open_login(cli_provider(body))
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/cli/verify")
def cli_verify(app, q, body):
    provider = cli_provider(body)
    try:
        return cliconnect.verify(provider, app.config[f"ai_{provider}_model"])
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/ai/question")
def ai_question(app, q, body):
    provider = text_field(body.get("provider"), "AI 사용 방식", 20, True)
    question = text_field(body.get("question"), "일반 질문", providers.MAX_QUESTION, True)
    # 0.6.38 채팅창의 일반 질문도 앞 대화(일반 질문끼리만, 화면·업무 폴더를 보낸 대화는 화면이 빼고 보냄)를 이어서
    history = [t for t in (body.get("history") or []) if isinstance(t, dict)][-4:] if isinstance(body.get("history"), list) else []
    lines = []
    for t in history:
        qq, aa = (t.get("q") or "") if isinstance(t.get("q"), str) else "", (t.get("a") or "") if isinstance(t.get("a"), str) else ""
        lines += [f"나: {qq[:400]}" if qq else "", f"AI: {aa[:400]}" if aa else ""]
    lines = [x for x in lines if x]
    if lines and provider != "local":
        # 리뷰 반영: 앞 대화를 붙이면 복사한 쪽지·공문이 '자료 복사' 검사를 빠져나갈 수 있음 → 합치기 전에 하나씩 검사
        try:
            for piece in [question] + [x.split(": ", 1)[1] for x in lines]:
                providers.check_public(app.db, app.config, piece)
        except ai.AIError as e:
            raise ApiError(400, str(e)) from e
    if lines:
        question = ("[앞 대화]\n" + "\n".join(lines) + "\n\n[이번 질문]\n" + question)[-providers.MAX_QUESTION:]
    memory = ""
    if _menu_param(body.get("menu")) is not None:   # 0.6.161 일반 질문에도 🧠 기억을 붙임 (메뉴와 상관없이 모든 대화)
        from .. import chatmem
        memory, _ = chatmem.pick(app.db, question, _menu_param(body.get("menu")) or "", chatmem.BUDGET_CLI)
    try:
        text = providers.ask(app.db, app.config, question, provider=provider, confirmed=body.get("confirmed"), memory=memory)
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e
    return {"text": text, "provider": provider}


_AI_CHAT_LOCK = threading.Lock()


@api("POST", "/api/ai/chat/extract", raw=True)
def ai_chat_extract(app, q, body):
    """채팅창에 붙여 넣거나 끌어다 놓은 파일(엑셀·PDF·한글·워드·CSV·텍스트)에서 글자만 뽑아 돌려줌 (0.6.68).
    디스크·DB·로그에 파일 내용을 저장하지 않음."""
    from .. import docs, sidechat
    raw = body.get(RAW_KEY)
    need(isinstance(raw, (bytes, bytearray)) and len(raw) > 0, "파일 내용을 받지 못했습니다.")
    name = text_field(body.get("name"), "파일 이름", 200, True)
    try:
        return sidechat.extract_attachment(name, bytes(raw))
    except docs.DocError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/ai/chat/read-page", raw=True)
def ai_chat_read_page(app, q, body):
    """0.6.120 스캔 PDF 의 한 쪽 그림(화면의 pdf.js 가 만든 JPEG)을 사진 읽는 AI 로 옮겨 적음.
    그림·글은 저장하지 않음. 한 번에 한 쪽만 (채팅 질문과 같은 자물쇠)."""
    from .. import scanread
    raw = body.get(RAW_KEY)
    need(isinstance(raw, (bytes, bytearray)) and len(raw) > 0, "쪽 그림을 받지 못했습니다.")
    page = body.get("page") if isinstance(body.get("page"), int) and 0 < body.get("page") < 10000 else 0
    need(_AI_CHAT_LOCK.acquire(blocking=False), "앞의 AI 답을 아직 만드는 중입니다. 끝나면 다시 해 주세요.", 409)
    try:
        text, model = scanread.read_page(app.db, app.config, bytes(raw), page, photo=body.get("photo") in (1, "1", True))
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e
    finally:
        _AI_CHAT_LOCK.release()
    return {"text": text, "model": model}


@api("POST", "/api/ai/chat/extract-path")
def ai_chat_extract_path(app, q, body):
    """앱 안 파일 탐색기에서 끌어다 놓거나 첨부한 업무 폴더 파일에서 글자만 뽑아 돌려줌 (0.6.82).
    색인된 업무 폴더 안 파일만 허용하며, 디스크·DB·로그에 따로 저장하지 않음."""
    from .. import docs, filetags, sidechat
    path = text_field(body.get("path"), "파일 경로", 400, True)
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], path)
    except filetags.TagError as e:
        raise ApiError(400, str(e)) from e
    need(p.stat().st_size <= 50 * 1024 * 1024, "파일이 너무 큽니다 (50MB 이하만 첨부할 수 있습니다).")
    try:
        raw = p.read_bytes()
        return sidechat.extract_attachment(p.name, raw)
    except docs.DocError as e:
        raise ApiError(400, str(e)) from e
    except OSError as e:
        raise ApiError(400, f"파일을 읽지 못했습니다: {e}") from e



def _menu_param(v):
    """메뉴 id (0.6.142): 'messenger' 같은 영문 소문자·'-' 만, '' 또는 'general' 은 일반 대화, 없거나 이상하면 None.
    (주소 뒤 ?menu= 처럼 빈 값은 서버가 버리므로 화면은 일반 대화를 'general' 로 보냄)"""
    if v == "general":
        return ""
    return v if isinstance(v, str) and re.fullmatch(r"[a-z-]{0,30}", v) else None


@api("POST", "/api/ai/chat")
def ai_chat(app, q, body):
    """오른쪽 AI 채팅창의 '지금 화면 같이 보내기'·첨부 파일 참고 (0.6.33 · 0.6.68): 업무자료 AI 로만, 학생 이름 가림."""
    from .. import sidechat
    question = text_field(body.get("question"), "질문", sidechat.MAX_QUESTION, True)
    screen = body.get("screen") if isinstance(body.get("screen"), str) else ""
    view = body.get("view") if isinstance(body.get("view"), str) else ""
    history = body.get("history") if isinstance(body.get("history"), list) else []
    raw_shared = body.get("shared_convs") if isinstance(body.get("shared_convs"), list) else []
    shared_convs = [c for c in raw_shared if isinstance(c, str) and re.fullmatch(r"[A-Za-z0-9_-]{4,40}", c)][:sidechat.MAX_SHARED_CONVS]
    raw_att = body.get("attachments") if isinstance(body.get("attachments"), list) else []
    need(len(raw_att) <= sidechat.ATTACH_MAX_FILES, f"첨부 파일은 한 번에 최대 {sidechat.ATTACH_MAX_FILES}개까지 보낼 수 있습니다.")
    attachments = []
    for a in raw_att:
        if not isinstance(a, dict):
            continue
        aname = text_field(a.get("name"), "첨부 파일 이름", 200) or "첨부파일"
        atext = a.get("text") if isinstance(a.get("text"), str) else ""
        akind = text_field(a.get("kind"), "파일 종류", 20)
        need(len(atext) <= sidechat.ATTACH_MAX_EXTRACT + 100, "첨부 파일 글자가 너무 깁니다.")
        if atext.strip():
            attachments.append({"name": aname, "text": atext, "kind": akind})
    need(len(screen) <= 50000 and len(history) <= 20, "보낼 화면 글이 너무 깁니다.")
    form_meta = None
    if body.get("form_mode") is True:
        from .. import folderdoc
        meta = app.db.get_meta(folderdoc.FORM_META)
        if meta and folderdoc.saved_form(app.db, app.folderdoc.out_dir):
            form_meta = meta
    need(_AI_CHAT_LOCK.acquire(blocking=False), "앞의 AI 답을 아직 만드는 중입니다. 끝나면 다시 보내 주세요.", 409)
    try:
        kw = {"use_folder": body.get("folder") is True,
              "all_years": body.get("all_years") is True, "personal": body.get("personal") is True}
        raw_listed = body.get("listed") if isinstance(body.get("listed"), list) else []   # 0.6.176 화면·앞 답의 파일 목록
        listed = [x for x in raw_listed[:60] if isinstance(x, (str, dict))]
        if listed:
            kw["listed"] = listed
        if shared_convs:
            kw["shared_convs"] = shared_convs
        if attachments:
            kw["attachments"] = attachments
        if form_meta:
            kw["form_meta"] = form_meta
        info = {}
        menu = _menu_param(body.get("menu"))
        if menu is not None:   # 0.6.142 메뉴별 대화: 다른 메뉴 대화 중 관계있는 것만 골라 붙임
            conv = body.get("conv") if isinstance(body.get("conv"), str) else ""
            kw.update(menu=menu, conv=conv if re.fullmatch(r"[A-Za-z0-9_-]{0,40}", conv) else "")
        text, model, paths = sidechat.ask(app.db, app.config, question, screen, view, history, info=info, **kw)
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e
    finally:
        _AI_CHAT_LOCK.release()
    from .. import filetags
    form_fill = None
    if form_meta:
        text, form_fill = sidechat.extract_form_fill(text, form_meta)
    fold = info.get("folder")
    if fold is not None:   # 0.6.176 답에 쓴 파일만 + 파일마다 학년도·고른 까닭·일치 부분
        view = {f["path"]: f for f in fold["files"]}
        sources = [dict(b, **{k: view[b["path"]][k] for k in ("year", "year_from", "why", "match", "table")})
                   for b in filetags.brief_sources(app.db, list(view))]
    else:
        sources = filetags.brief_sources(app.db, paths)
    out = {"text": text, "model": model, "sources": sources}
    if fold is not None:
        out["folder"] = {k: fold[k] for k in ("read", "notes", "year", "excluded", "missing")}
    if info.get("cross"):
        out["cross"] = info["cross"]
    if info.get("memory"):   # 0.6.147 관계있는 기억 몇 개를 같이 보냈는지 · AI 가 저절로 남긴 기억
        out["memory"] = info["memory"]
    if info.get("remembered"):
        out["remembered"] = info["remembered"]
    for k in ("refs", "summary", "folding", "notified", "focus", "inbox"):   # 2026-12-09 답에 쓴 받은 쪽지·공문   # 0.6.154 참고 칩·접은 요약·접는 중, 0.6.156 알린 메뉴·이어 갈 메뉴
        if info.get(k):
            out[k] = info[k]
    if form_fill:
        out["form_fill"] = form_fill
    return out


# ---------------- AI 채팅창에서 앱 기능 실행 (0.6.38) ----------------
_COOL_PICKS = None
_CHAT_BOT = None


def _cool_picks():
    global _COOL_PICKS
    if _COOL_PICKS is None:
        from .. import chatact
        _COOL_PICKS = chatact.CoolPicks()
    return _COOL_PICKS


def _chat_bot(app):
    """텔레그램 읽기 명령의 글(시간표·오늘 업무)을 그대로 쓰려고. 텔레그램이 꺼져 있어도 글 만들기만은 됨."""
    global _CHAT_BOT
    if app.bot:
        return app.bot
    if _CHAT_BOT is None or _CHAT_BOT.db is not app.db:
        from .. import telegram
        _CHAT_BOT = telegram.Bot(app.db, app.config)
    return _CHAT_BOT


@api("POST", "/api/ai/chat/plan")
def ai_chat_plan(app, q, body):
    """채팅창 글이 일 시키기('○○에게 쪽지 보내 줘'·'내일 협의회 일정 넣어 줘')면 미리 채운 카드, 읽기 명령이면 바로 답.
    AI 없이 규칙으로, 아무것도 바꾸지 않음 (실행은 카드의 단추 → 원래 화면과 같은 API)."""
    from .. import chatact, chatmem
    question = text_field(body.get("question"), "질문", 2000, True)
    said = chatmem.intent(question)   # 0.6.147 "기억해 줘: …" · "… 잊어 줘" 는 AI 없이 바로
    if said:
        return _memory_said(app, said, _menu_param(body.get("menu")) or "")
    item = None
    if body.get("item_id") is not None:
        need(isinstance(body["item_id"], int), "항목 번호가 잘못되었습니다")
        item = app.db.one("SELECT id, source, title, body FROM items WHERE id = ?", (body["item_id"],))
    plan = chatact.plan(app.db, app.config, question, item=item)
    if plan:
        return {"match": True, "plan": plan, "cool_ready": os.name == "nt"}
    try:
        answer = chatact.quick_answer(app.db, app.config, question, _chat_bot(app))
    except Exception as e:   # 읽기 명령 글을 못 만들어도 채팅은 AI 로
        applog.exception("server", "채팅 읽기 명령", e)
        answer = None
    if answer:
        return {"match": True, "answer": answer}
    return {"match": False}


def _memory_said(app, said, menu):
    from .. import chatmem
    kind, words = said
    try:
        if kind == "remember":
            item, merged = chatmem.add(app.db, words, menu, "me")
            return {"match": True, "memory": {"action": "remember", "item": item, "merged": merged}}
        item = chatmem.find(app.db, words)
        if not item:
            return {"match": True, "answer": f"'{words}' 와 맞는 기억을 찾지 못했어요. 🧠 단추를 눌러 목록에서 지워 주세요."}
        chatmem.delete(app.db, item["id"])
        return {"match": True, "memory": {"action": "forget", "item": item}}
    except chatmem.MemoError as e:
        return {"match": True, "answer": str(e)}


@api("GET", "/api/ai/memory")
def ai_memory_list(app, q, body):
    """0.6.147 모든 메뉴가 같이 쓰는 AI 기억 목록 (이 PC desk.db)."""
    from .. import chatmem
    return {"items": chatmem.items(app.db), "max": chatmem.MAX_ITEMS, "auto": bool(app.config["ai_chat_save"])}


@api("POST", "/api/ai/memory")
def ai_memory_change(app, q, body):
    """기억 더하기(add)·고치기(update)·지우기(delete)·되돌리기(restore). 바꾼 뒤 목록을 돌려줌."""
    from .. import chatmem
    action = body.get("action")
    need(action in ("add", "update", "delete", "restore"), "할 일이 잘못되었습니다")
    out = {}
    try:
        if action == "add":
            item, merged = chatmem.add(app.db, text_field(body.get("text"), "기억", 2000, True), _menu_param(body.get("menu")) or "", "me")
            out = {"item": item, "merged": merged}
        elif action == "update":
            need(isinstance(body.get("id"), int), "기억 번호가 잘못되었습니다")
            out = {"item": chatmem.update(app.db, body["id"], text_field(body.get("text"), "기억", 2000, True))}
        elif action == "delete":
            need(isinstance(body.get("id"), int), "기억 번호가 잘못되었습니다")
            out = {"item": chatmem.delete(app.db, body["id"])}
        else:
            it = body.get("item") if isinstance(body.get("item"), dict) else {}
            out = {"item": chatmem.restore(app.db, {"text": text_field(it.get("text"), "기억", 2000, True),
                                                    "menu": _menu_param(it.get("menu")) or "", "source": it.get("source")})}
    except chatmem.MemoError as e:
        raise ApiError(400, str(e)) from e
    return {**out, "items": chatmem.items(app.db)}


@api("POST", "/api/cool/people")
def cool_people(app, q, body):
    """쿨메신저 조직도에서 받는 사람 찾기 (누르지 않음, 읽기만). 찾은 사람은 서버가 맡아 두고 화면에는 번호만."""
    from .. import coolsend
    name = text_field(body.get("name"), "받는 사람", 30, True)
    need(os.name == "nt", "쿨메신저 쪽지 보내기는 학교 PC(윈도우)에서만 됩니다")
    try:   # 12-10 부서 전체(나 빼고)는 한 줄로 — 고르면 한 통에 모두
        group = coolsend.find_dept(name, app.config.get("teacher_name") or "") if body.get("group") else None
        people = ([group] if group else []) if body.get("group") else coolsend.find_people(name)
    except coolsend.SendError as e:
        raise ApiError(400, str(e)) from e
    except Exception as e:   # 창 읽기 실패는 종류만
        applog.exception("server", "쿨메신저 조직도 읽기 실패", e)
        raise ApiError(400, "쿨메신저 조직도를 읽지 못했습니다. 쿨메신저가 켜져 있는지 확인해 주세요.") from e
    if not people:
        return {"token": None, "people": []}
    people = people[:8]
    show = [{"name": f"{p[0]['dept']} 전체 {len(p)}명", "dept": "나 빼고", "names": [x["name"] for x in p]} if isinstance(p, list) else {"name": p["name"], "dept": p["dept"]} for p in people]
    return {"token": _cool_picks().put(people), "people": show}


@api("POST", "/api/cool/send")
def cool_send(app, q, body):
    """채팅창 카드의 [📨 보내기]: 선생님이 확인한 받는 사람·제목·내용으로 한 통. 같은 카드로 두 번 보내지 않음."""
    from .. import coolsend
    title = text_field(body.get("title"), "제목", coolsend.TITLE_LIMIT)
    text = text_field(body.get("body"), "내용", coolsend.BODY_LIMIT, True)
    token = body.get("token")
    person, got = _cool_picks().take(token, body.get("person"))
    need(person, "받는 사람 확인이 오래되었거나 이미 보냈습니다. [받는 사람 찾기]를 다시 눌러 주세요.", 409)
    try:
        from .messenger import _a11y_retry
        sent = _a11y_retry(app, lambda: coolsend.send_many(person, title, text, log=app.db.log) if isinstance(person, list) else coolsend.send(person, title, text, log=app.db.log, via="AI 채팅창"))
    except (coolsend.Locked, coolsend.Away, coolsend.Busy) as e:   # 아무것도 누르지 않았음 → 다시 누를 수 있게
        _cool_picks().give_back(token, got)
        raise ApiError(409, f"{e} (아무것도 보내지 않았습니다. 잠시 뒤 다시 눌러 주세요.)") from e
    except coolsend.A11yOff as e:   # 0.6.125 쿨메신저가 접근성 옵션 없이 켜짐 → 화면이 [🔄 쿨메신저 다시 켜기]를 보여 줌
        _cool_picks().give_back(token, got)
        raise ApiError(423, str(e)) from e
    except coolsend.SendError as e:
        raise ApiError(400, str(e) + ("\n쓰던 쪽지 창은 PC 에 열어 두었습니다. 보내지는 않았습니다." if e.left_open else "")) from e
    return {"text": sent}


@api("POST", "/api/cool/fill-test")
def cool_fill_test(app, q, body):
    """개발 중 기능 '쿨메신저 보내기 시험': 쪽지 쓰기 창을 채우기만(보내지 않음) 하고 단계별 걸린 초를 돌려줌.
    선생님이 창이 매끄럽게 뜨는지 눈으로 보고 '지금 방식(화면 자동화)'을 다른 길과 견주려는 것. 본인에게, 보내지 않음."""
    need(bool(app.config.get("dev_mode")), "개발 중 기능이에요. 설정 '지금 버전' 7번에서 '개발 중 기능'을 켜 주세요.")
    from .. import coolsend
    need(os.name == "nt", "쿨메신저 쪽지 창 시험은 학교 PC(윈도우)에서만 됩니다")
    name = (app.config.get("teacher_name") or "").strip()
    need(name, "설정에 선생님 이름이 없어 본인에게 시험할 수 없어요. 설정에서 이름을 넣어 주세요.")
    title = text_field(body.get("title"), "제목", coolsend.TITLE_LIMIT) or "보내기 시험(안 보냄)"
    text = text_field(body.get("body"), "내용", coolsend.BODY_LIMIT) or "쿨메신저 창 시험입니다. 보내지 않습니다."
    try:   # 조직도에서 본인을 찾음 (읽기만, 누르지 않음)
        found = coolsend.find_people(name)
    except coolsend.SendError as e:
        raise ApiError(400, str(e)) from e
    except Exception as e:
        applog.exception("server", "쿨메신저 조직도 읽기 실패", e)
        raise ApiError(400, "쿨메신저 조직도를 읽지 못했어요. 쿨메신저가 켜져 있는지 확인해 주세요.") from e
    need(found, f"조직도에서 '{name}' 을(를) 찾지 못했어요. 쿨메신저가 켜져 있는지 확인해 주세요.")
    lines = []
    try:   # 채우기만 (send=False) — [보내기]는 누르지 않음
        res = coolsend.fill(coolsend.Draft(people=[found[0]], title=title, body=text),
                            send=False, log=lambda m, lv="info": lines.append(m), via="보내기 시험")
    except coolsend.SendError as e:
        raise ApiError(400, str(e) + (" (쓰던 쪽지 창은 PC 에 열려 있어요. 보내지는 않았습니다.)"
                                      if getattr(e, "left_open", False) else "")) from e
    return {"ok": True, "message": res["message"], "steps": res.get("steps", []),
            "people": res["people"], "notes": res["notes"], "log": lines}


@api("GET", "/api/ai/chat/log")
def ai_chat_log(app, q, body):
    """저장한 대화 (0.6.38 · 0.6.66 문서 단위 + 겹치는 태그 공유):
    doc_key 를 주면 그 문서(또는 ''=일반 대화) 목록 + 태그가 겹치는 문서 대화·공유 상태."""
    from .. import sidechat
    has_doc = "doc_key" in q
    doc_key = (q.get("doc_key") or "")[:400] if has_doc else None
    tag_path = (q.get("tag_path") or "")[:400] or None
    menu = _menu_param(q.get("menu")) if "menu" in q else None
    if menu is not None:
        doc_key, has_doc = "", False   # 메뉴 대화 (문서 아님)
    convs = sidechat.conversations(app.db, doc_key=doc_key, menu=menu)
    conv = q.get("conv") or (convs[0]["conv"] if convs else "")
    need(len(conv) <= 40, "대화 번호가 잘못되었습니다")
    out = {"save": bool(app.config["ai_chat_save"]), "convs": convs, "conv": conv,
           "turns": sidechat.turns_of(app.db, conv) if conv else []}
    if conv:
        from .. import chatsum
        out["summary"] = chatsum.brief(chatsum.get(app.db, conv))
    if has_doc and doc_key:
        out["related"] = sidechat.related_chats(app.db, doc_key, tag_path=tag_path)
        out["shared"] = sidechat.shared_list(app.db, doc_key)
    return out


@api("POST", "/api/ai/chat/log")
def ai_chat_log_add(app, q, body):
    from .. import sidechat
    if not app.config["ai_chat_save"]:
        return {"saved": False}
    conv = text_field(body.get("conv"), "대화 번호", 40, True)
    need(re.fullmatch(r"[A-Za-z0-9_-]{4,40}", conv), "대화 번호가 잘못되었습니다")
    kind = body.get("kind") if body.get("kind") in ("ai", "act", "find", "answer") else "ai"
    doc_key = text_field(body.get("doc_key"), "문서 경로", 400)
    doc_title = text_field(body.get("doc_title"), "문서 이름", 120)
    sidechat.save_turn(app.db, conv, text_field(body.get("q"), "질문", 4000), text_field(body.get("a"), "답", 20000),
                       body.get("screen") is True, text_field(body.get("note"), "메모", 300), kind,
                       doc_key=doc_key, doc_title=doc_title, menu=_menu_param(body.get("menu")) or "")
    return {"saved": True}


@api("GET", "/api/ai/chat/news")
def ai_chat_news(app, q, body):
    """전체 대화 맨 위 '메뉴별 소식' (0.6.154): 7일 안에 대화한 메뉴마다 한 줄 (규칙, AI 안 부름)."""
    from .. import chatsum, sidechat
    sidechat.ensure_log(app.db)
    return {"items": chatsum.news(app.db)}


@api("GET", "/api/ai/chat/summary")
def ai_chat_summary(app, q, body):
    """접어 둔 앞 대화 요약 (0.6.154): 답 뒤 뒤에서 접은 것을 화면이 한 번 더 물어봄."""
    from .. import chatsum, sidechat
    conv = q.get("conv") or ""
    need(re.fullmatch(r"[A-Za-z0-9_-]{4,40}", conv), "대화 번호가 잘못되었습니다")
    sidechat.ensure_log(app.db)
    return {"summary": chatsum.brief(chatsum.get(app.db, conv))}


@api("DELETE", "/api/ai/chat/summary")
def ai_chat_summary_clear(app, q, body):
    """요약 지우기: 다음 질문부터 지금처럼 앞 대화를 잘라 보내고, 또 넘치면 다시 접음."""
    from .. import chatsum
    conv = q.get("conv") or ""
    need(re.fullmatch(r"[A-Za-z0-9_-]{4,40}", conv), "대화 번호가 잘못되었습니다")
    chatsum.delete(app.db, conv)
    return {"ok": True}


@api("POST", "/api/ai/chat/share")
def ai_chat_share(app, q, body):
    """태그가 겹치는 다른 문서의 대화를 이 문서에서 '함께 참고' 로 켜거나 끄기 (0.6.66)."""
    from .. import sidechat
    doc_key = text_field(body.get("doc_key"), "문서 경로", 400, True)
    shared_conv = text_field(body.get("shared_conv"), "공유할 대화", 40, True)
    need(re.fullmatch(r"[A-Za-z0-9_-]{4,40}", shared_conv), "대화 번호가 잘못되었습니다")
    tag_path = text_field(body.get("tag_path"), "태그 경로", 400) or None
    on = body.get("on", True) is not False
    shared = sidechat.set_share(app.db, doc_key, shared_conv, on=on)
    return {"shared": shared, "related": sidechat.related_chats(app.db, doc_key, tag_path=tag_path)}


@api("DELETE", "/api/ai/chat/log")
def ai_chat_log_clear(app, q, body):
    from .. import sidechat
    conv = q.get("conv") or None
    has_doc = "doc_key" in q
    doc_key = (q.get("doc_key") or "")[:400] if has_doc else None
    need(conv is None or len(conv) <= 40, "대화 번호가 잘못되었습니다")
    menu = _menu_param(q.get("menu")) if "menu" in q else None
    if menu is not None:
        doc_key = ""
    sidechat.clear_log(app.db, conv=conv, doc_key=doc_key, menu=menu)
    app.db.log("AI 채팅 기록 지움" + ("" if conv or has_doc or menu is not None else " (모두)"))
    return {"ok": True}


_AI_SEARCH_LOCK = threading.Lock()


@api("POST", "/api/ai/search")
def ai_search(app, q, body):
    """화면의 'AI 로 찾기' (0.6.20): 텔레그램 AI 검색과 같은 길(assist.answer, 설정의 업무자료 AI, 학생 이름 가림)."""
    from .. import assist
    question = text_field(body.get("q"), "찾을 내용", 300, True)
    need(app.config["ai_enabled"], ai.OFF_MSG)
    need(_AI_SEARCH_LOCK.acquire(blocking=False), "앞의 AI 찾기가 아직 끝나지 않았습니다. 끝나면 다시 눌러 주세요.", 409)
    try:
        text, ids, _cited = assist.answer(app.db, app.config, question)
    except ai.AIError as e:
        raise ApiError(400, f"AI 답을 만들지 못했습니다: {e}") from e
    finally:
        _AI_SEARCH_LOCK.release()
    items = []
    for n, iid in enumerate(ids, 1):
        row = app.db.one("SELECT id, title, source FROM items WHERE id = ?", (iid,))
        if row:
            items.append({"n": n, "id": row["id"], "title": row["title"], "source": row["source"]})
    return {"text": text, "items": items}


@api("POST", "/api/ai/setup/spec")
def ai_setup_spec(app, q, body):
    try:
        return localai.hardware(app.config.data_dir)
    except localai.SetupError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/ai/setup/batch")
def ai_setup_batch(app, q, body):
    model = text_field(body.get("model"), "모델", 40, True)
    port = body.get("port", 1234)
    try:
        localai.validate_port(port)
        need(port != app.config["port"], "AI 포트와 업무 데스크 포트는 달라야 합니다.")
        data = localai.setup_batch(model, port)
    except localai.SetupError as e:
        raise ApiError(400, str(e)) from e
    return 200, data, "application/octet-stream", {
        "Content-Disposition": 'attachment; filename="setup-local-ai.bat"', "Cache-Control": "no-store"}


@api("POST", "/api/ai/setup/apply")
def ai_setup_apply(app, q, body):
    model = text_field(body.get("model"), "모델", 40, True)
    try:
        return localai.apply(app.config, model, body.get("port", 1234))
    except (localai.SetupError, ai.AIError, ValueError) as e:
        raise ApiError(400, str(e)) from e
