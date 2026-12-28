"""AI 채팅의 '○○ 문서 써 줘' 알아듣기 (선생님 2026-12-28 "채팅에 문서 작성 요청하면 문서 시안만 채팅창에 보여주지 말고 문서창을 띄워서 입력한걸 보여줘").

예전 규칙(chatact.plan_doc)은 '써 줘'로 끝나는 몇 가지 문서만 알아들어 '작성 부탁해'·'만들어 줄래?'·활동지·신청서·파일을 붙인 부탁이
일반 답으로 빠졌고, 그러면 긴 초안이 말풍선에만 나왔음. 여기서 AI 없이 규칙으로 정함:
- 새 문서를 써 달라는 말인가: 문서 이름 바로 뒤에 '써·작성해·만들어 …'. 인사말 한 줄·쪽지·문자·제목 추천처럼 짧은 글은 아님(지금처럼 채팅 답)
- 무엇을 보고 쓰나(from): 앞서 나눈 대화('방금 답을'·'위 내용으로'), 열어 둔 쪽지·공문, 지금 화면, 열린 문서
- 열린 문서를 고쳐 달라는 말인가(where='open'): '이 문서에 …'·'이 양식에 맞춰 …' → 열린 문서에 넣을 곳을 미리 보여 줌
바로 쓸지(go) 카드로 먼저 물을지: 참고할 만한 업무 폴더 파일이 있거나(고르는 것은 선생님), 무엇에 대한 문서인지 모르거나, 같은 종류 문서가 열려 있으면 카드.
화면은 web/js/aidock-docask.js, 쓰기는 desk/docdraft.py.
"""

import re

NOUN = (r"(?:보고서|결과\s*보고|회의록|협의록|계획서|계획안|운영안|계획|안내문|안내장|안내서|가정\s*통신문|통신문|기안문|(?<![가-힣])기안|공문|공고문|공지문|신청서|동의서"
        r"|의견서|요청서|협조문|제안서|추천서|소개서|통지서|회신문|답변서|활동지|학습지|설문지|점검표|체크리스트|요약본|문서|한글\s*파일|초안)")
_HOW = r"(?:좀|하나만?|한\s*(?:장|부|쪽)(?:짜리|으로)?|간단히|간단하게|짧게|새로|자세히|자세하게|먼저|미리|지금|바로|얼른|빨리|깔끔하게|한글(?:로|\s*(?:문서|파일)로)|문서\s*창(?:을\s*띄워서?|에다?가?|으로)|문서로)"
_JOSA = r"(?:으로|로|을|를|도|만)?"
_PLEASE = (r"(?:줘(?:요|봐)?|주세요|주십시오|주라|다오|줄래요?|줄\s*수\s*있(?:어요?|니|나요?|을까요?)|주실래요?|주시겠어요?|주실\s*수\s*있(?:어요?|나요|을까요)|봐\s*(?:줘요?|주세요)|볼래요?)")
_ASKED = r"부탁(?:해요?|해\s*(?:줘|주세요)|드려요|드립니다|드릴게요|합니다|할게요?)?"
_DO = (rf"(?:(?:써|작성해|만들어|잡아|짜|준비해|뽑아|입력해)\s*{_PLEASE}|(?:써|작성해|만들어)(?=\s*(?:[.!~]|$))|작성(?:을|좀|\s)*{_ASKED}|{_ASKED}"
       r"|(?:작성하고|쓰고|만들고)\s*싶어요?)")
_INTO = rf"(?:정리해|바꿔|옮겨|저장해|넣어|보여|띄워|열어)\s*{_PLEASE}"   # '회의록으로 정리해 줘'·'문서 창에 띄워 줘'
_END = r"\s*(?:[.!~?]+(?=\s|$)|(?=\s|$))"
P_CMD = re.compile(rf"(?P<noun>{NOUN})(?:\s*(?:초안|양식|서식|파일))?\s*(?:{_JOSA}\s*(?:{_HOW}\s*)*{_DO}"
                   rf"|(?:으로|로|을\s*문서\s*창에|를\s*문서\s*창에|\s*창에|\s*창으로)\s*(?:{_HOW}\s*)*{_INTO}){_END}")
# '초안·문서' 앞에 이것이 오면 문서가 아님 ('답장 초안 써 줘')
P_SMALL = re.compile(r"(?:답장|쪽지|메시지|메세지|문자|메일|이메일|댓글|세특|생기부|행발|종합\s*의견|엑셀|xlsx|스프레드시트|파워\s*포인트|피피티|ppt|슬라이드)(?:의|용|로|으로)?\s*$", re.I)
P_BLOCK = re.compile(r"어떻게|방법|쓰는\s*법|예시|양식\s*찾|추천|뭐야")
P_OTHER = re.compile(r"^\s*(?:라고|고|라는)|(?:쪽지|메시지|일정|할\s*일|마감|달력|캘린더|결석계|조퇴|외출)[^.\n]*(?:보내|전해|넣어|추가|등록|잡아|적어|써|끊어)")
# 발표 슬라이드 (desk/slidetalk.py, 개발 중 기능이라 개발자 모드에서만)
P_SLIDES = re.compile(rf"(?:발표\s*(?:용\s*)?)?(?:슬라이드|피피티|ppt|파워\s*포인트)(?:\s*(?:초안|자료|파일))?\s*{_JOSA}\s*(?:{_HOW}\s*)*{_DO}{_END}", re.I)
# 짧은 글을 써 달라는 말: 채팅 답으로 충분
P_PIECE = re.compile(r"(?:문구|문장|제목|인사말|한\s*줄|두\s*줄|세\s*줄|단락|쪽지|문자|메시지|메세지|답장|댓글|표어|이름)\s*(?:을|를|도|만)?\s*(?:좀|하나|한\s*개|\S*\s*개)?\s*(?:써|작성|만들|지어|뽑아|추천)")

_THIS = r"(?:이|그|저|요|지금|현재|열린|열어\s*(?:둔|놓은)|띄워\s*(?:둔|놓은)|보고\s*있는|작성\s*중인|받은)"
_USE = r"(?:의)?\s*(?:내용|글)?\s*(?:을|를)?\s*(?:으로|로|대로|보고|읽고|참고(?:해서?|하여)|바탕으로|토대로|기반으로|가지고|처럼|에\s*맞(?:춰서?|게))?"
P_CHAT = re.compile(r"(?:(?:방금|아까|앞서?|앞에서?|위(?:에서?)?|지금까지)\s*(?:의|에서?|나눈|한|쓴|말한|준|알려\s*준|정리한)?\s*(?:내용|답변?|글|초안|대화|이야기|얘기|것|거)|(?:이|그|요)\s*(?:대화|답변?|초안)|위\s*내용)" + _USE)
P_THAT = re.compile(r"(?<![가-힣])(?:이|그|요)\s*(?:내용|글)" + _USE + r"|(?<![가-힣])(?:이|그)(?:걸|것|거)(?:을|를)?" + _USE)
P_ITEM = re.compile(_THIS + r"\s*(?:쪽지|공문|메시지|메세지|메일)(?!\s*창)" + _USE)
P_SCREEN = re.compile(_THIS + r"\s*화면" + _USE)
P_FILE = re.compile(r"(?:" + _THIS + r"|첨부(?:한|된)?|붙인|올린)\s*(?:파일|자료|첨부)(?:들)?" + _USE)
P_OPEN = re.compile(r"(?<![가-힣])(?:이|지금|현재|열린|열어\s*(?:둔|놓은)|띄워\s*(?:둔|놓은)|보고\s*있는|작성\s*중인)\s*(?:한글\s*)?(?P<what>문서|양식|서식)")
_FROM_OPEN = re.compile(r"\s*(?:의)?\s*(?:내용|글)?\s*(?:을|를)?\s*(?:으로|로|보고|읽고|참고|바탕|토대|기반|가지고|처럼)")
P_EDIT = re.compile(rf"(?:채워|고쳐|바꿔|다듬어|수정해|넣어|추가해|줄여|늘려|완성해|써|작성해|입력해)\s*{_PLEASE}{_END}")
P_ELSE = re.compile(r"달력|캘린더|할\s*일|쪽지|메시지|텔레그램")
P_NEW = re.compile(r"새\s*(?:로|문서|한글)|따로|별도")
_LEAD = re.compile(r"^(?:그럼|그러면|이제|자|혹시|미안한데|그리고|저기|안녕(?:하세요)?)[\s,]+")
_BARE = re.compile(r"(?:간단한|짧은|새|새로운|한글|공식|문서|좋은|멋진|\s)*")


def _squash(text):
    return re.sub(r"\s+", " ", text or "").strip(" ,.·:;-~")


def is_small(text):
    """인사말 한 줄·쪽지·문자 초안처럼 문서 창이 필요 없는 짧은 글을 써 달라는 말."""
    return bool(P_PIECE.search(text) or any(P_SMALL.search(text[:m.start()]) for m in re.finditer("초안", text)))


def _source(text, talk, item, doc, attached):
    """무엇을 보고 쓰나 → (이름, 그 말을 뺀 글)."""
    if attached and P_FILE.search(text):
        return "file", P_FILE.sub(" ", text, count=1)
    if item and P_ITEM.search(text):
        return "item", P_ITEM.sub(" ", text, count=1)
    if P_SCREEN.search(text):
        return "screen", P_SCREEN.sub(" ", text, count=1)
    m = P_OPEN.search(text) if doc == "text" else None
    use = m and _FROM_OPEN.match(text[m.end():])
    if use:
        return "open", text[:m.start()] + " " + text[m.end() + use.end():]
    if P_CHAT.search(text):
        return ("chat" if talk else ""), P_CHAT.sub(" ", text, count=1)
    if P_THAT.search(text):   # '이 내용으로'·'이걸': 붙인 파일 → 열어 둔 쪽지·공문(나눈 대화도 같이 감) → 나눈 대화 → 열린 문서
        kind = "file" if attached else "item" if item else "chat" if talk else "open" if doc == "text" else ""
        return kind, P_THAT.sub(" ", text, count=1)
    return "", text


def parse(text, talk=False, item=False, doc="", doc_name="", attached=False):
    """채팅 글 → {"task", "from", "where", "same", "bare", "core"} 또는 None.
    talk: 앞서 나눈 대화가 있는지, item: 열어 둔 쪽지·공문이 있는지, doc: 열린 문서 ''·'blank'·'text', attached: 붙인 파일이 있는지.
    same: 새 문서인지 열린 문서인지 헷갈림(같은 종류 문서가 열려 있음), bare: 무엇에 대한 문서인지 적지 않음, core: 가리키는 말을 뺀 글."""
    text = (text or "").strip()
    if not text or len(text) > 2000:
        return None
    here = _open_edit(text) if doc == "text" else None
    if here:
        return here
    for m in P_CMD.finditer(text):
        start = max(text.rfind("\n", 0, m.start()), *(x.end() - 1 for x in re.finditer(r"[.!?]\s", text[:m.start()])), -1) + 1
        head, before, after = text[start:m.start()], text[:start], text[m.end():]
        if P_SMALL.search(head) or P_BLOCK.search(head + m[0]) or P_OTHER.search(after) or P_BLOCK.search(after):
            continue
        kind, rest = _source(head + m["noun"], talk, item, doc, attached)
        if not kind and before:   # '이 쪽지 봐. 회신 문서 써 줘'
            kind = _source(before, talk, item, doc, attached)[0]
        if not kind and re.match(r"문서|초안|한글", m["noun"]) and re.search(_INTO, m[0]):
            continue   # '시간표 문서 창에 띄워 줘' 는 있는 것을 여는 말
        task = _squash(re.sub(r"\s*문서\s*창\S*\s*$", "", _LEAD.sub("", rest.strip())))
        noun = _squash(m["noun"])
        task = task or noun
        about = _squash(f"{before} {after}")
        bare = not about and bool(_BARE.fullmatch(task[:-len(noun)] if task.endswith(noun) else ""))
        key = re.sub(r"\s", "", noun)
        same = doc == "text" and not kind and not P_NEW.search(head + m[0]) and key not in ("문서", "초안", "한글파일") and key in re.sub(r"\s", "", doc_name or "")
        if about and "\n" not in text and len(about) <= 100:   # '회의록 써 줘. 안건은 …' 의 짧은 설명은 할 일 앞에
            task = f"{about} {task}"
        core = _source(text, talk, item, doc, attached)[1]
        lost = not kind and not item and bool(P_ITEM.search(text))   # '이 공문으로' 라는데 앞에 뜬 쪽지·공문이 없음
        return {"task": task[:300], "from": kind, "where": "new", "same": bool(same), "bare": bare and not kind, "core": core, "lost": lost}
    return None


def _open_edit(text):
    """열린 문서에 쓰거나 고쳐 달라는 말. '이 문서 보고 안내문 써 줘' 는 새 문서라 아님."""
    m = P_OPEN.search(text)
    here = None if m else re.search(r"(?<![가-힣])여기(?:에|다)(?:가)?\s", text)
    if not (m or here) or not P_EDIT.search(text) or P_BLOCK.search(text) or P_ELSE.search(text) or P_NEW.search(text):
        return None
    if m and m["what"] == "문서" and _FROM_OPEN.match(text[m.end():]) and P_CMD.search(text[m.end():]):
        return None
    return {"task": _squash(text)[:300], "from": "", "where": "open", "same": False, "bare": False, "core": text}


def source_of(item):
    """열어 둔 쪽지·공문 → 화면이 쓰는 자료 모양 (web/js/memoctx.js 와 같음)."""
    from . import chatact
    memo = str(item.get("source") or "").startswith("cool")
    return {"kind": "쪽지" if memo else "공문", "id": item["id"], "title": item.get("title") or "", "source": item.get("source") or "",
            "status": item.get("status") or "", "from": chatact.reply_sender(item)[0] if memo else "", "body": (item.get("body") or "")[:3000]}


def plan(db, config, text, ctx, item=None):
    """→ (문서 카드 dict, 가리키는 말을 뺀 글) 또는 (None, ''). ctx: 화면이 알려 준 것 {talk, doc, doc_name, attached, form: 붙인 것이 서식 하나뿐}."""
    from . import chatact
    from .config import folder_on
    if got := _slides(db, config, text, ctx, item):
        return got, text
    got = parse(text, bool(ctx.get("talk")), bool(item), ctx.get("doc") or "", ctx.get("doc_name") or "", bool(ctx.get("attached")))
    if not got:
        return None, ""
    base = {"kind": "doc", "task": got["task"], "request": text.strip(), "from": got["from"], "where": got["where"]}
    if got["from"] == "item":
        base["src"] = source_of(item)
    if got.get("lost") and not ctx.get("attached"):
        return {**base, "go": False, "files": [], "left": 0, "nofile": True, "warn": ["어느 쪽지·공문인지 못 찾았어요. 그 창을 열어 둔 채 다시 부탁해 주세요."]}, got["core"]
    if got["where"] == "open" or got["from"] or ctx.get("attached"):
        pool = chatact.doc_card(db, got["task"], config) if ctx.get("form") and got["where"] == "new" and not got["from"] else {}   # 서식만 붙임: 화면이 카드에 참고 자료도 보여 줌
        return {**base, "go": True, "files": pool.get("files", []), "left": pool.get("left", 0), "warn": []}, got["core"]
    if got["bare"] and not ctx.get("talk"):
        return {**base, "go": False, "files": [], "left": 0, "nofile": True, "warn": ["무엇에 대한 문서인지 적어 주세요. 예: 과학의 날 운영 계획서"]}, got["core"]
    if _wants_files(db, config, got["task"]):
        return {**chatact.doc_card(db, got["task"], config), **base, "go": False}, got["core"]
    if got["same"]:
        return {**base, "go": False, "files": [], "left": 0, "nofile": True, "warn": []}, got["core"]
    return {**base, "go": True, "files": [], "left": 0, "warn": [] if folder_on(config) else [chatact.folder_off_text(config) + "."]}, got["core"]


def _slides(db, config, text, ctx, item):
    """'학부모 총회 슬라이드 만들어 줘' → 문서 만들기 카드를 [슬라이드] 로 고른 채. 무엇을 보고 쓸지 고르게 늘 카드로."""
    from . import chatact
    m = P_SLIDES.search(text or "") if (config or {}).get("dev_mode") and len(text or "") <= 2000 else None
    if not m or P_BLOCK.search(text):
        return None
    kind, rest = _source(text[:m.start()], bool(ctx.get("talk")), bool(item), ctx.get("doc") or "", bool(ctx.get("attached")))
    task = _squash(_LEAD.sub("", f"{rest} {text[m.end():]}".strip()))
    base = {"kind": "doc", "task": task[:300], "request": text.strip(), "from": kind, "where": "new", "go": False, "slides": True}
    if kind == "item":
        base["src"] = source_of(item)
    if kind or ctx.get("attached") or not task:
        return {**base, "files": [], "left": 0, "own": True, "warn": [] if task or kind else ["어떤 발표인지 적어 주세요. 예: 학부모 총회 안내"]}
    return {**chatact.doc_card(db, task, config), **base}


def _wants_files(db, config, task):
    """이름이 맞는 업무 폴더 파일이 있어 선생님이 골라야 하는가 (채팅 질문과 같은 기준, desk/refpick.py)."""
    from . import refpick
    from .config import folder_on
    folder = (config or {}).get("folderdoc_folder") or ""
    if db is None or not folder or not folder_on(config):
        return False
    try:
        return refpick.suggest(db, folder, task, make=True, names=[s["name"] for s in db.students()])["need"]
    except Exception:   # 색인이 없어도 문서는 씀
        return False
