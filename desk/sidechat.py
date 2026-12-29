"""오른쪽 AI 채팅창 (0.6.33): 지금 보고 있는 화면 글을 함께 보내 묻기.

- 화면 글은 업무자료이므로 설정의 '업무자료 AI'(기본 이 PC 의 LM Studio, 또는 선생님이 고른 CLI)로만 보냄.
- 학생 명단의 이름은 보내기 전에 가리고, 답에서도 한 번 더 가림.
- 0.6.37 '업무 폴더도 참고'(선생님 2026-12-01 "채팅창은 작업 폴더도 참고하게 시켜"): 문서 작성 색인에 이미 읽어 둔
  업무 폴더 파일 중 질문과 관계있는 것 몇 개의 관계있는 줄만 붙임 (파일을 새로 열지 않음, 이름 가림, FOLDER_CHARS 안쪽).
- 0.6.38 (선생님 2026-12-01 "부족한 거 같아서 구현 가능한 범위 안에서 확장해"):
  · 대화(질문·답)를 이 PC 의 desk.db(chat_log)에 저장해 새로 고쳐도 이어짐. 설정 ai_chat_save 로 끄기, 채팅창에서 지우기.
    화면 글·업무 폴더 글은 저장하지 않음. 60일·대화 100개가 넘으면 오래된 것부터 지움.
  · 앞 대화·업무 폴더 참고량을 업무자료 AI 에 맞춰: 이 PC 의 LM Studio(작은 모델)는 조금, CLI 는 더 많이 (limits()).
  · 일 시키기(쪽지·일정·결석계…)는 chatact.py 가 알아듣고 화면 카드에서 확인 뒤 실행.
"""

import re
import sqlite3
from datetime import date, datetime, timedelta

from . import ai, chatctx, chatinbox, chatmem, chatrelay, chatsum, docmeta, duelist, mathmark
from .chatattach import (  # noqa: F401  (2026-12-09 나눔, api/ai.py·evalwb·evalplan_src 가 sidechat.extract_attachment 로 씀)
    ATTACH_CHARS, ATTACH_IMAGE_EXTS, ATTACH_KIND, ATTACH_MAX_EXTRACT, ATTACH_MAX_FILES, _clip, _select_lines, attach_blocks, attach_context,
    extract_attachment)
from .chatform import extract_form_fill, form_context  # noqa: F401  (api/ai.py 가 sidechat.extract_form_fill 로 씀)
from .seteuk_text import chat_tone

MAX_QUESTION = 2000
MAX_SCREEN = 6000      # 작은 모델도 빨리 읽게 (assist.TOTAL 과 비슷) — LM Studio 기준
MAX_TURNS = 6          # 앞 대화 (LM Studio 기준, 0.6.38 3 → 6)
MAX_TURN_CHARS = 500
TIMEOUT = 300
FOLDER_FILES = 5        # 업무 폴더에서 붙일 파일 수 (LM Studio 기준, 0.6.38 3 → 5)
FOLDER_CHARS = 2400     # 업무 폴더 글 전체 (색인에 읽어 둔 글에서 관계있는 줄만, 파일을 새로 열지 않음)
FOLDER_MIN = 0.5        # 맨 위 파일 점수의 절반은 넘어야 함 (관계 적은 파일은 빼기)
TABLE_CHARS = 4000      # 0.6.176 시수표·시간표는 표 전체 (LM Studio 기준)
LISTED_CHARS = 2500     # 0.6.176 지금 화면·앞 답의 파일 목록
SHARED_CHARS = 1500     # 태그가 겹치는 문서에서 공유해 온 대화 참고량 (LM Studio 기준)
# CLI(Claude Code·Gemini·Codex)는 긴 글도 빨리 읽으므로 더 많이. 그래도 상한을 둬 이용 한도·시간을 아낌
CLI_LIMITS = {"screen": 12000, "turns": 10, "turn_chars": 1200, "files": 8,
              "folder_chars": 6000, "table_chars": 14000, "shared_chars": 3500, "attach_chars": 40000,   # 12-22 선생님이 고른 파일로 분석: 1.6만 → 4만 자
              "history_chars": 7000, "cross_chars": 3000, "memory_chars": chatmem.BUDGET_CLI,
              "summary_chars": chatsum.SUM_CLI, "news_chars": chatsum.NEWS_CLI, "relay_chars": 2000}
HISTORY_CHARS = 2400    # 0.6.142 앞 대화 전체 글자 예산 (LM Studio 기준, chatctx.compact_history)
CROSS_CHARS = 1200      # 0.6.142 다른 메뉴 대화에서 골라 붙이는 글자 예산 (chatctx.cross_context)
LOG_KEEP_DAYS = 60
LOG_KEEP_CONVS = 100
LOG_TEXT = 8000         # 질문 한 줄에 저장하는 글자 수
LOG_ANSWER = 20000      # 답 — 8,000자에서 말없이 잘려 저장되던 것 (12-28)
MAX_SHARED_CONVS = 3


def limits(config):
    """업무자료 AI 에 따라 화면 글·앞 대화·업무 폴더·첨부 파일 참고량."""
    if ai.work_provider(config) != "local":
        return dict(CLI_LIMITS)
    return {"screen": MAX_SCREEN, "turns": MAX_TURNS, "turn_chars": MAX_TURN_CHARS, "files": FOLDER_FILES,
            "folder_chars": FOLDER_CHARS, "shared_chars": SHARED_CHARS, "attach_chars": ATTACH_CHARS,
            "history_chars": HISTORY_CHARS, "cross_chars": CROSS_CHARS, "memory_chars": chatmem.BUDGET_LOCAL,
            "summary_chars": chatsum.SUM_LOCAL, "news_chars": chatsum.NEWS_LOCAL, "relay_chars": 800,
            "table_chars": TABLE_CHARS}

SYSTEM_CHAT = (
    "너는 한국 중·고등학교 교사의 업무 비서다. 교사가 업무 앱의 한 화면을 보면서 묻는다. "
    "함께 준 '지금 화면' 글·첨부 파일과 앞 대화를 참고해 한국어로 짧고 정확하게 답한다. "
    "자료에 없는 사실은 지어내지 말고, 모르면 모른다고 말한다. ○○ 로 가린 이름은 그대로 둔다."
)
RULES = """오늘은 {today}이다.
규칙: 첫 줄에 결론, 전체 15줄 안쪽, 인사말·맺음말 없이. 날짜는 '11/26(목)' 처럼 요일과 함께."""
# 빈 한글 문서를 열어 두고 물을 때: 답을 [빈 문서에 넣기] 하므로 선생님께 하는 말이 첫 줄(=파일 이름)이 되지 않게 (12-24 3차 점검 A3, 화면은 hwp/bodyput.js)
BLANK_DOC = ("\n\n교사가 빈 한글 문서를 열어 두었다. 문서를 써 달라는 부탁이면 '첫 줄에 결론' 대신 첫 줄에 '# 문서 제목' 을 쓰고 그 아래에는 문서에 들어갈 글만 쓴다. "
             "교사에게 할 말(넣지 않은 것·정할 것)은 문서 글이 모두 끝난 뒤 '---' 줄 아래에 '선생님께: …' 로만 적는다. 문서를 써 달라는 부탁이 아니면 평소처럼 답한다. 문서에 넣을 " + mathmark.RULE)
DAYS = "월화수목금토일"


def folder_context(db, question, folder=None, files=FOLDER_FILES, budget=FOLDER_CHARS, table_budget=TABLE_CHARS,
                   this_year=None, all_years=False, personal=False, names=(), found=None):
    """업무 폴더 색인에서 질문과 관계있는 파일 → (붙일 글, [경로]). 색인이 없거나 맞는 파일이 없으면 ('', []).
    folder: 지금 설정의 업무 폴더. 비었거나 색인이 다른(바꾸기 전) 폴더 것이면 보내지 않음.
    0.6.176 올해 학년도만·학생 개인 자료 빼기·시수표/시간표는 표 전체 (foldersearch.gather). found 에 화면용 결과를 채움."""
    from . import foldersearch
    try:
        r = foldersearch.gather(db, question, folder, files, budget, table_budget, this_year=this_year,
                                all_years=all_years, personal=personal, names=names)
    except Exception:   # 색인이 아직 없어도 채팅은 그대로
        return "", []
    if found is not None:
        found.update(r)
    head = foldersearch.prompt_block(r)
    if not r["text"]:
        return (f"(맞는 파일 없음)\n{head}" if head else ""), []
    return (head + "\n\n" if head else "") + r["text"], r["paths"]


def shared_context(db, convs, budget=SHARED_CHARS):
    """선생님이 공유를 켠 '태그가 겹치는 다른 문서'의 대화 몇 줄을 모아 AI 참고 글로 만듦."""
    if not convs or not hasattr(db, "query"):
        return ""
    ensure_log(db)
    blocks = []
    used = 0
    seen = set()
    for cid in convs:
        if not isinstance(cid, str) or not cid or cid in seen:
            continue
        seen.add(cid)
        if len(seen) > MAX_SHARED_CONVS:
            break
        rows = db.query("SELECT q, a, doc_title, doc_key FROM chat_log WHERE conv = ? AND kind != 'act' "
                        "ORDER BY id DESC LIMIT 6", (cid,))
        if not rows:
            continue
        rows = list(reversed(rows))
        title = (rows[-1].get("doc_title") or rows[-1].get("doc_key") or "관련 문서").split("/")[-1]
        lines = [f"[관련 문서: {title}]"]
        for r in rows:
            q, a = _clip(r.get("q"), 260), _clip(r.get("a"), 360)
            if q:
                lines.append(f"교사: {q}")
            if a:
                lines.append(f"비서: {a}")
        block = "\n".join(lines)
        if used + len(block) > budget:
            remain = budget - used
            if remain < 120:
                break
            block = _clip(block, remain)
        blocks.append(block)
        used += len(block) + 2
    return "\n\n".join(blocks)


def build_prompt(question, screen="", view="", history=(), today=None, folder="", lim=None, shared="", attached="", form_meta=None,
                 cross="", memory="", summary=None, news="", relay="", listed="", inbox="", due=""):
    today = today or date.today()
    lim = lim or {"screen": MAX_SCREEN, "turns": MAX_TURNS, "turn_chars": MAX_TURN_CHARS,
                  "folder_chars": FOLDER_CHARS, "shared_chars": SHARED_CHARS, "attach_chars": ATTACH_CHARS}
    parts = [RULES.format(today=f"{today:%Y-%m-%d}({DAYS[today.weekday()]})")]
    form_block = form_context(form_meta)
    if form_block:
        parts.append(form_block)
    screen = _clip(screen, lim["screen"])
    if screen:
        parts.append(f"[지금 화면: {_clip(view, 40) or '업무 데스크'}]\n{screen}")
    if attached:
        parts.append("[선생님이 채팅창에 첨부한 파일 — 이 내용을 바탕으로 정확히 답할 것]\n"
                     + _clip(attached, lim.get("attach_chars", ATTACH_CHARS) + 300))
    if shared:
        parts.append("[태그가 겹치는 다른 문서에서 공유한 대화 — 필요할 때만 참고]\n"
                     + _clip(shared, lim.get("shared_chars", SHARED_CHARS) + 100))
    if relay:   # 0.6.156 다른 메뉴에서 넘겨받은 것 (chatrelay: 끌어 놓기·이어 가기·저절로 알림)
        parts.append("[다른 메뉴 대화에서 이 메뉴로 넘겨받은 것 — 선생님이 보냈거나 이 메뉴 이야기가 나온 것]\n" + _clip(relay, lim.get("relay_chars", 800) + 100))
    if news:   # 0.6.154 전체 대화: 메뉴마다 최근 대화 한두 줄 (chatsum.news_context)
        parts.append("[메뉴별 소식 — 최근 7일 메뉴마다 나눈 대화. 메뉴를 넘나드는 질문에 쓸 것]\n" + _clip(news, lim.get("news_chars", 1200) + 100))
    # 2026-12-08 캐시: 여기까지는 같은 대화에서 잘 안 바뀌는 칸(앞부분 캐시 대상). 아래는 질문마다 바뀌는 칸 —
    # 기억은 질문과 관계있는 것부터 골라 순서가 바뀌므로 앞에 두면 캐시가 늘 어긋남 (providers._DYNAMIC_MARKS)
    if memory:   # 0.6.147 모든 메뉴가 같이 쓰는 기억 (chatmem.pick 이 관계있는 것 먼저 골라 줌)
        parts.append("[기억 — 선생님이 전에 정하거나 알려 준 것. 질문과 관계있을 때만 쓰고, 서로 다르면 나중에 적은 것이 맞음]\n" + _clip(memory, lim.get("memory_chars", 600) + 100))
    if cross:
        parts.append("[다른 메뉴에서 나눈 대화 중 이 질문과 관계있어 보이는 것 — 관계없으면 쓰지 말 것]\n"
                     + _clip(cross, lim.get("cross_chars", CROSS_CHARS) + 100))
    if listed:   # 0.6.176 지금 화면·바로 앞 답에 있던 파일 목록 ('이 목록 기준이 뭐야?')
        parts.append("[지금 화면·바로 앞 답에 있던 파일 목록 — 목록·기준을 물으면 이것으로 답할 것]\n" + _clip(listed, LISTED_CHARS))
    if folder:
        parts.append("[업무 폴더에서 찾은 관련 파일 — 질문과 관계없으면 쓰지 말 것. 실제로 쓴 파일만 답 끝에 '참고: 파일 이름'"
                     "(쓰지 않았으면 '참고' 줄을 쓰지 말 것)]\n"
                     + _clip(folder, lim["folder_chars"] + lim.get("table_chars", TABLE_CHARS) + 600))
    if inbox:   # 2026-12-09 받은 쪽지·공문 중 질문 낱말이 맞는 것 (chatinbox)
        parts.append("[받은 쪽지·공문에서 찾은 것 — 질문과 관계없으면 쓰지 말 것. 썼으면 답 끝에 '참고: [받은 자료 번호] 제목'. "
                     "받은 자료 전부가 아니라 질문 낱말이 맞는 몇 건뿐이므로 '모두 1건'처럼 단정하지 말고, 여러 건을 묻는 말이면 찾은 자료만 보고 답했다고 밝힐 것]\n" + inbox)
    if due:     # 12-28 '내야 하는 것' 물음에 앱이 가진 마감·할 일 (duelist)
        parts.append("[앱이 모은 마감·할 일 — '내야 하는 것·할 일'은 이 목록을 빠짐없이 보고 답할 것. 다른 학년·다른 담당 것과 취소된 것은 빼고, "
                     "같은 일은 한 번만. 규칙과 AI 로 모은 것이라 빠진 것이 있을 수 있다고 한 줄로 밝힐 것]\n" + due)
    # 0.6.142 앞 대화는 글자 예산 안에서 (최근 두 번은 넉넉히, 그 앞은 첫 문장만, 넘치면 오래된 것부터 뺌)
    hist_budget, _ = chatctx.budgets(lim, len(screen), len(attached or ""))
    if summary:   # 0.6.154 넘친 앞 대화를 AI 가 줄여 둔 것 (chatsum.fold)
        parts.append(f"[앞 대화 요약 — 이 대화의 앞 대화 {summary['folded']}번을 줄인 것]\n" + _clip(summary["text"], lim.get("summary_chars", 500)))
    lines = chatctx.compact_history(history, lim["turns"], lim["turn_chars"], hist_budget)
    if lines:
        parts.append("[앞 대화]\n" + lines)
    parts.append(f"질문: {question.strip()}")
    return "\n\n".join(parts)


def ask(db, config, question, screen="", view="", history=(), today=None, use_folder=False, shared_convs=(), attachments=(), form_meta=None,
        menu=None, conv="", info=None, listed=(), all_years=False, personal=False, blank_doc=False,
        more="", halt=None):
    """menu 를 주면(0.6.142, ''=일반 대화) 다른 메뉴 대화 중 관계있는 것을 골라 붙이고 info["cross"] 에 무엇을 붙였는지 적음.
    0.6.147 기억: 관계있는 기억을 붙이고(info["memory"] = 개수), 대화 저장이 켜져 있으면 답 끝 [기억할 것] 을 저절로 저장(info["remembered"]).
    화면 글(과 첨부 파일·업무 폴더 관련 파일·공유한 관련 문서 대화·채울 양식)을 곁들인 질문 → (답 글, 쓴 모델 이름, 참고한 파일 경로).
    more·halt: [이어서 쓰기]로 이어 갈 앞 답·[그만] (ai.ask)."""
    if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
        raise ai.AIError(f"질문은 1~{MAX_QUESTION}자로 입력하세요.")
    if not config["ai_enabled"]:
        raise ai.AIError("업무자료 AI 가 꺼져 있습니다. 설정 → AI 에서 'AI 쓰기' 를 켜거나, "
                         "'지금 화면 같이 보내기' 를 끄고 일반 질문으로 물어보세요.")
    base = config["ai_base"]
    if ai.work_provider(config) == "local":
        ai.check_local(base)
    names = [s["name"] for s in db.students()]
    lim = limits(config)
    asked = list(history or ())[-3:]   # 요약으로 접히기 전의 앞 질문
    found = {}
    from . import folderdoc, foldersearch
    this_year = folderdoc.school_year(datetime(today.year, today.month, today.day).timestamp()) if today else None
    folder, paths = (folder_context(db, question, config["folderdoc_folder"], lim["files"], lim["folder_chars"],
                                    lim.get("table_chars", TABLE_CHARS), this_year=this_year, all_years=all_years,
                                    personal=personal, names=names, found=found)
                     if use_folder else ("", []))
    listed_text = foldersearch.listed_context(db, listed, names, this_year) if listed else ""
    try:   # 2026-12-09 받은 자료도 (못 읽어도 채팅은 그대로)
        got = [] if form_meta else chatinbox.pick(db, question)
    except Exception:
        got = []
    try:
        gone = chatinbox.gone_notes(db, got, today)
        due, due_items = ("", []) if form_meta else duelist.context(db, question, today, got)
    except Exception:
        gone, due, due_items = {}, "", []
    inbox = chatinbox.context(got, chatinbox.CHARS_LOCAL if ai.work_provider(config) == "local" else chatinbox.CHARS_CLI, question,
                              today, gone)
    got = got + due_items
    shared = shared_context(db, shared_convs, lim.get("shared_chars", SHARED_CHARS)) if shared_convs else ""
    attached, sent = attach_blocks(attachments, question, lim.get("attach_chars", ATTACH_CHARS)) if attachments else ("", [])
    if info is not None and sent:   # 12-22 답 아래 '참고한 파일'에 얼마나 보냈는지
        info["attached"] = sent
    cross, used, summary, news, n_news, relay, n_relay = "", [], None, "", 0, "", 0
    auto = bool(config.get("ai_chat_save", True))   # 대화 저장을 끄면 AI 가 저절로 기억하지도, 앞 대화를 접지도 않음
    if menu is not None:
        hist_budget, cross_budget = chatctx.budgets(lim, len(screen or ""), len(attached))
        try:
            ensure_log(db)
            if conv and auto:   # 0.6.154 접어 둔 요약이 있으면 요약 + 그 뒤 대화만
                summary, history = chatsum.history_after(db, conv, history)
            relay, n_relay = chatrelay.context(db, menu, min(lim.get("relay_chars", 800), cross_budget // 2 + 200))
            cross_budget = max(0, cross_budget - len(relay))
            sums = chatsum.menu_summaries(db, chatctx.named_menus(question, menu))
            cross, used = chatctx.cross_context(db, question, menu, conv, cross_budget, summaries=sums)
            if menu == "":   # 전체 대화는 메뉴별 소식을 같이 (화면·첨부가 길면 반)
                news, n_news = chatsum.news_context(db, lim["news_chars"] * cross_budget // max(1, lim["cross_chars"]))
        except Exception:   # 기록을 못 읽어도 채팅은 그대로
            cross, used, news, n_news, relay, n_relay = "", [], "", 0, "", 0
    try:
        memory, mem_ids = chatmem.pick(db, question, menu or "", lim.get("memory_chars", chatmem.BUDGET_LOCAL))
    except Exception:   # 기억을 못 읽어도 채팅은 그대로
        memory, mem_ids = "", []
    if info is not None:
        info["cross"] = used
        info["memory"] = len(mem_ids)
        info["refs"] = chatsum.refs(memory if mem_ids else "", len(mem_ids), summary, cross, used, news, n_news, relay, n_relay)
        if summary:
            info["summary"] = chatsum.brief(summary)
    prompt = ai.mask_names(build_prompt(question, screen, view, history, today, folder, lim, shared=shared, attached=attached,
                                        form_meta=form_meta, cross=cross, memory=memory, summary=summary, news=news, relay=relay,
                                        listed=listed_text, inbox=inbox, due=due), names)
    model = ai.pick_model(config)
    tone = chat_tone(question, *(t.get("q") for t in asked if isinstance(t, dict)))   # '더 짧게' 처럼 이어 묻는 말에도 세특 말투
    text = ai.ask(base, model, prompt, timeout=TIMEOUT, system=SYSTEM_CHAT + tone + (BLANK_DOC if blank_doc else "") + (chatmem.GUIDE if auto else ""),
                  max_tokens=1600 if form_meta else 1200, db=db, more=ai.mask_names(more, names) if more else "", halt=halt)
    text, cut = docmeta.strip_note(text)   # 스스로 이어 받고도 못 마친 답 → 화면이 [이어서 쓰기]
    if info is not None and cut:
        info["cut"] = True
    text, facts = chatmem.split_answer(ai.unmask_names(text, names))
    if info is not None and use_folder:   # 0.6.176 답에 쓴 파일만 추천 · 파일별 학년도·고른 까닭·일치 부분 · 뺀 것
        used_paths = foldersearch.cited(text, paths)
        by = {f["path"]: f for f in found.get("files", [])}
        info["folder"] = {"files": [by[p] for p in used_paths if p in by], "read": len(paths),
                          "notes": found.get("notes", []), "excluded": found.get("excluded", {}),
                          "year": found.get("year"), "missing": found.get("missing", "")}
    if info is not None and got:
        info["inbox"] = chatinbox.cited(text, got)
    text = chatinbox.tidy(text, got)
    if auto and facts:
        try:
            saved = chatmem.save_auto(db, facts, menu or "", conv, names)
        except Exception:
            saved = []
        if info is not None and saved:
            info["remembered"] = saved
    if auto and menu is not None and info is not None:   # 0.6.156 다른 메뉴 이야기는 그 메뉴에도 알림 · 전체 대화는 [↗ 이어 가기]
        try:
            info["notified"] = chatrelay.notify(db, question, text, menu, conv)
        except Exception:
            pass
        if menu == "":
            info["focus"] = chatrelay.focus_menu(question)
    if auto and conv and menu is not None and chatsum.overflowing(history, lim, hist_budget):
        started = chatsum.fold_later(db, config, conv, names)   # 넘친 앞 대화는 답을 보여 준 뒤 뒤에서 요약으로 접음
        if info is not None and started:
            info["folding"] = True
    return text, ai.model_label(model), paths



# ---------------------------------------------------------------- 대화 기록 (0.6.38 · 0.6.66 문서 단위 + 태그 공유, 이 PC 의 desk.db 에만)
def _add_col(db, col):
    """옛 표에 칸 더하기. 처음 켤 때 요청 두 개가 같이 오면 한쪽이 먼저 더해 'duplicate column' 이 나므로 그건 넘김 (12-09 첫 시작 500)."""
    try:
        db.execute(f"ALTER TABLE chat_log ADD COLUMN {col} TEXT NOT NULL DEFAULT ''")
    except sqlite3.OperationalError as e:
        if "duplicate column" not in str(e):
            raise


def ensure_log(db):
    db.execute("CREATE TABLE IF NOT EXISTS chat_log (id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, "
               "at TEXT NOT NULL, q TEXT NOT NULL DEFAULT '', a TEXT NOT NULL DEFAULT '', screen INTEGER NOT NULL DEFAULT 0, "
               "note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'ai', "
               "doc_key TEXT NOT NULL DEFAULT '', doc_title TEXT NOT NULL DEFAULT '')")
    cols = {r["name"] for r in db.query("PRAGMA table_info(chat_log)")}
    for col in ("doc_key", "doc_title", "menu"):   # menu: 0.6.142 메뉴별 대화 ('' = 일반 대화, 예전 대화도 여기로)
        if col not in cols:
            _add_col(db, col)
    db.execute("CREATE INDEX IF NOT EXISTS chat_log_conv ON chat_log(conv, id)")
    db.execute("CREATE INDEX IF NOT EXISTS chat_log_doc ON chat_log(doc_key, id)")
    db.execute("CREATE INDEX IF NOT EXISTS chat_log_menu ON chat_log(menu, id)")
    db.execute("CREATE TABLE IF NOT EXISTS chat_shares (doc_key TEXT NOT NULL, shared_conv TEXT NOT NULL, "
               "created_at TEXT NOT NULL, PRIMARY KEY(doc_key, shared_conv))")


def save_turn(db, conv, q, a, screen=False, note="", kind="ai", now=None, doc_key="", doc_title="", menu="", fix=False):
    """대화 한 번(질문·답). fix: [이어서 쓰기]로 길어진 답 — 새 줄을 더하지 않고 그 질문의 답을 바꿈. 화면 글·업무 폴더 글은 넣지 않음. 오래된 대화는 여기서 정리."""
    ensure_log(db)
    now = now or datetime.now()
    old = fix and db.one("SELECT id FROM chat_log WHERE conv = ? AND q = ? ORDER BY id DESC LIMIT 1", (conv, (q or "")[:LOG_TEXT]))
    if old:
        db.execute("UPDATE chat_log SET a = ? WHERE id = ?", ((a or "")[:LOG_ANSWER], old["id"]))
        return
    dk = (doc_key or "").strip()[:400]
    dt = (doc_title or "").strip()[:120]
    mn = menu if isinstance(menu, str) and re.fullmatch(r"[a-z-]{0,30}", menu) else ""
    db.execute("INSERT INTO chat_log(conv, at, q, a, screen, note, kind, doc_key, doc_title, menu) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
               (conv, now.strftime("%Y-%m-%d %H:%M:%S"), (q or "")[:LOG_TEXT], (a or "")[:LOG_ANSWER],
                1 if screen else 0, (note or "")[:300], kind if kind in ("ai", "act", "find", "answer") else "ai", dk, dt, mn))
    prune(db, now)


def prune(db, now=None):
    now = now or datetime.now()
    db.execute("DELETE FROM chat_log WHERE at < ?", ((now - timedelta(days=LOG_KEEP_DAYS)).strftime("%Y-%m-%d %H:%M:%S"),))
    old = db.query("SELECT conv FROM chat_log GROUP BY conv ORDER BY MAX(id) DESC LIMIT -1 OFFSET ?", (LOG_KEEP_CONVS,))
    for r in old:
        db.execute("DELETE FROM chat_log WHERE conv = ?", (r["conv"],))
    db.execute("DELETE FROM chat_shares WHERE shared_conv NOT IN (SELECT DISTINCT conv FROM chat_log)")
    chatsum.tidy(db)   # 지운 대화의 접은 요약도 (0.6.154)
    chatrelay.tidy(db, now)   # 7일 지난 넘겨주기 (0.6.156)


def conversations(db, limit=30, doc_key=None, menu=None):
    """최근 대화 목록: 첫 질문·마지막 때·몇 번·문서 이름. doc_key 를 주면 그 문서만,
    doc_key '' 와 menu 를 주면 그 메뉴(''=일반 대화) 대화만 (0.6.142)."""
    ensure_log(db)
    prune(db)   # 리뷰 반영: 새로 저장하지 않아도 60일 지난 대화는 읽을 때 정리
    if doc_key is None:
        rows = db.query("SELECT conv, MIN(id) AS first, MAX(id) AS last, MAX(at) AS at, COUNT(*) AS n "
                        "FROM chat_log GROUP BY conv ORDER BY MAX(id) DESC LIMIT ?", (limit,))
    elif doc_key == "" and menu is not None:
        rows = db.query("SELECT conv, MIN(id) AS first, MAX(id) AS last, MAX(at) AS at, COUNT(*) AS n "
                        "FROM chat_log WHERE doc_key = '' AND menu = ? GROUP BY conv ORDER BY MAX(id) DESC LIMIT ?", (menu, limit))
    else:
        rows = db.query("SELECT conv, MIN(id) AS first, MAX(id) AS last, MAX(at) AS at, COUNT(*) AS n "
                        "FROM chat_log WHERE doc_key = ? GROUP BY conv ORDER BY MAX(id) DESC LIMIT ?", (doc_key, limit))
    out = []
    for r in rows:
        first = db.one("SELECT q FROM chat_log WHERE id = ?", (r["first"],))
        last = db.one("SELECT doc_key, doc_title, menu FROM chat_log WHERE id = ?", (r["last"],))
        out.append({
            "conv": r["conv"], "at": r["at"], "n": r["n"],
            "title": _clip((first or {}).get("q") or "", 40),
            "doc_key": (last or {}).get("doc_key") or "",
            "doc_title": (last or {}).get("doc_title") or "",
            "menu": (last or {}).get("menu") or "",
        })
    return out


def turns_of(db, conv, limit=200):
    ensure_log(db)
    prune(db)
    rows = db.query("SELECT id, at, q, a, screen, note, kind, doc_key, doc_title FROM chat_log "
                    "WHERE conv = ? ORDER BY id DESC LIMIT ?", (conv, limit))
    return [{**r, "screen": bool(r["screen"])} for r in reversed(rows)]


UNDO_KIND = "chat_conv"   # desk/undo.py 에 담는 이름


def clear_log(db, conv=None, doc_key=None, menu=None):
    """대화 지우기. 대화 하나(conv)면 되돌리기 표(token)를 돌려줌. 한꺼번에 지우기는 화면이 먼저 묻고, 되돌리기 없이 다 지움
    (전에 하나씩 지워 되돌리기에 남아 있던 대화도 같이)."""
    from . import undo
    ensure_log(db)
    token = None
    if conv:
        chatsum.ensure(db)
        rows = {t: db.query(f"SELECT * FROM {t} WHERE {c} = ?", (conv,)) for t, c in UNDO_TABLES}
        if rows["chat_log"]:
            token = undo.stash(db, UNDO_KIND, {t: [dict(r) for r in v] for t, v in rows.items()})
        db.execute("DELETE FROM chat_log WHERE conv = ?", (conv,))
        db.execute("DELETE FROM chat_shares WHERE shared_conv = ?", (conv,))
    elif doc_key == "" and menu is not None:
        db.execute("DELETE FROM chat_log WHERE doc_key = '' AND menu = ?", (menu,))
        db.execute("DELETE FROM chat_shares WHERE shared_conv NOT IN (SELECT DISTINCT conv FROM chat_log)")
    elif doc_key is not None:
        db.execute("DELETE FROM chat_log WHERE doc_key = ?", (doc_key,))
        db.execute("DELETE FROM chat_shares WHERE doc_key = ? OR shared_conv NOT IN (SELECT DISTINCT conv FROM chat_log)", (doc_key,))
    else:
        db.execute("DELETE FROM chat_log")
        db.execute("DELETE FROM chat_shares")
    if not conv:
        db.execute("DELETE FROM undo_log WHERE kind = ?", (UNDO_KIND,))
    chatsum.tidy(db)
    return token


UNDO_TABLES = (("chat_log", "conv"), ("chat_shares", "shared_conv"), ("chat_sum", "conv"))


def undelete(db, data):
    """지운 대화 하나를 같은 번호로 되살림 (다른 문서에서 켠 [함께 참고]·접은 요약까지)."""
    ensure_log(db)
    chatsum.ensure(db)
    for table, _ in UNDO_TABLES:
        for row in data.get(table) or []:
            cols = list(row)
            db.execute(f"INSERT OR IGNORE INTO {table}({', '.join(cols)}) VALUES({', '.join('?' * len(cols))})", [row[c] for c in cols])


def rename_doc(db, old, new):
    """파일 정리로 업무 폴더 파일이 옮겨지면 문서 대화와 공유 연결도 새 경로로 따라감."""
    if not old or not new or old == new:
        return
    ensure_log(db)
    new_name = new.split("/")[-1]
    db.execute("UPDATE chat_log SET doc_key = ?, doc_title = ? WHERE doc_key = ?", (new, new_name, old))
    db.execute("DELETE FROM chat_shares WHERE doc_key = ? AND shared_conv IN "
               "(SELECT shared_conv FROM chat_shares WHERE doc_key = ?)", (old, new))
    db.execute("UPDATE chat_shares SET doc_key = ? WHERE doc_key = ?", (new, old))


def shared_list(db, doc_key):
    """이 문서에서 '함께 참고' 로 켠 다른 문서 대화 목록."""
    if not doc_key:
        return []
    ensure_log(db)
    prune(db)
    rows = db.query(
        "SELECT s.shared_conv AS conv, MIN(l.id) AS first, MAX(l.id) AS last, MAX(l.at) AS at, COUNT(l.id) AS n "
        "FROM chat_shares s JOIN chat_log l ON l.conv = s.shared_conv "
        "WHERE s.doc_key = ? GROUP BY s.shared_conv ORDER BY s.created_at DESC",
        (doc_key,),
    )
    out = []
    for r in rows:
        first = db.one("SELECT q FROM chat_log WHERE id = ?", (r["first"],))
        last = db.one("SELECT doc_key, doc_title FROM chat_log WHERE id = ?", (r["last"],))
        dk = (last or {}).get("doc_key") or ""
        out.append({
            "conv": r["conv"], "at": r["at"], "n": r["n"],
            "title": _clip((first or {}).get("q") or "", 40),
            "doc_key": dk,
            "doc_title": (last or {}).get("doc_title") or dk.split("/")[-1],
        })
    return out


def set_share(db, doc_key, shared_conv, on=True, now=None):
    """이 문서에서 다른 문서의 대화를 함께 참고로 켜거나 끔 (문서당 최대 MAX_SHARED_CONVS 개)."""
    ensure_log(db)
    dk = (doc_key or "").strip()[:400]
    if not dk or not shared_conv:
        return []
    if on:
        exists = db.one("SELECT 1 FROM chat_log WHERE conv = ? LIMIT 1", (shared_conv,))
        if not exists:
            return shared_list(db, dk)
        now = now or datetime.now()
        db.execute("INSERT OR REPLACE INTO chat_shares(doc_key, shared_conv, created_at) VALUES(?, ?, ?)",
                   (dk, shared_conv, now.strftime("%Y-%m-%d %H:%M:%S")))
        extra = db.query("SELECT shared_conv FROM chat_shares WHERE doc_key = ? ORDER BY created_at DESC LIMIT -1 OFFSET ?",
                         (dk, MAX_SHARED_CONVS))
        for r in extra:
            db.execute("DELETE FROM chat_shares WHERE doc_key = ? AND shared_conv = ?", (dk, r["shared_conv"]))
    else:
        db.execute("DELETE FROM chat_shares WHERE doc_key = ? AND shared_conv = ?", (dk, shared_conv))
    return shared_list(db, dk)


def related_chats(db, doc_key, tag_path=None, limit=10):
    """태그가 겹치는 다른 문서에 저장된 대화 목록 (학년도 태그 제외, 겹치는 태그 가중치 순 → 최신순)."""
    from . import filetags
    ensure_log(db)
    prune(db)
    path = (tag_path or doc_key or "").strip()
    if not path:
        return []
    filetags.ensure_schema(db)
    mine = db.query("SELECT tag, kind FROM file_tags WHERE path = ? AND hidden = 0 AND kind != 'year'", (path,))
    if not mine:
        return []
    score = {}
    shared_tags = {}
    for t in mine:
        w = filetags.KIND_WEIGHT.get(t["kind"], 1.0)
        for o in db.query("SELECT path FROM file_tags WHERE tag = ? AND hidden = 0 AND path != ?", (t["tag"], path)):
            p = o["path"]
            if p == doc_key:
                continue
            score[p] = score.get(p, 0.0) + w
            shared_tags.setdefault(p, []).append(t["tag"])
    if not score:
        return []
    paths = list(score.keys())
    placeholders = ",".join("?" * len(paths))
    rows = db.query(
        f"SELECT conv, doc_key, MIN(id) AS first, MAX(id) AS last, MAX(at) AS at, COUNT(*) AS n "
        f"FROM chat_log WHERE doc_key IN ({placeholders}) GROUP BY conv ORDER BY MAX(id) DESC",
        paths,
    )
    if not rows:
        return []
    linked = {r["shared_conv"] for r in db.query("SELECT shared_conv FROM chat_shares WHERE doc_key = ?", (doc_key,))}
    out = []
    for r in rows:
        dk = r["doc_key"]
        first = db.one("SELECT q FROM chat_log WHERE id = ?", (r["first"],))
        last = db.one("SELECT doc_title FROM chat_log WHERE id = ?", (r["last"],))
        out.append({
            "conv": r["conv"],
            "doc_key": dk,
            "doc_title": (last or {}).get("doc_title") or dk.split("/")[-1],
            "shared_tags": shared_tags.get(dk, [])[:6],
            "score": round(score.get(dk, 0.0), 1),
            "at": r["at"],
            "n": r["n"],
            "title": _clip((first or {}).get("q") or "", 40),
            "shared": r["conv"] in linked,
        })
    out.sort(key=lambda x: (x["score"], x["at"]), reverse=True)
    return out[:limit]
