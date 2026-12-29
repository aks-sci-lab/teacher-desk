"""누르면 바로 써 주는 새 문서 (고1·고2, 선생님 2026-12-22 '문서 만들기 창 하나로' 첫 단계). 화면은 web/js/docmake.js.

예전 [쪽지로 문서 만들기]·[이 폴더 자료로 문서 만들기] 등은 일반 채팅 규칙('첫 줄에 결론, 15줄 안쪽')으로 쓴 글을 빈 문서에
넣어 제목·표 모양이 없었고, [초안 쓰기]·[보고서 초안]·[AI 로 기안문]은 채팅 칸에 글만 옮겨 놓았음.
여기서는 문서용 규칙으로 쓰게 한 뒤 학교 문서 모양(제목 상자·Ⅰ·□·○·표, docwrite.py)의 한글 파일로 만들어 돌려줌.
AI 로 보내는 길은 ai.ask 한 곳(이름·학번 가림). 파일은 만든 문서 폴더에만 (텔레그램으로 보낼 때의 이름 검사는 tg/docs.py 그대로).
"""

import re
import threading
from datetime import date
from pathlib import Path

from . import ai, docmaterials, docmeta, docput, docwrite, extract, folderdoc, foldersearch, gongmun, mathmark

MAX_TOKENS = 8000        # 긴 계획서가 4,096 에서 끊겼음 (2026-12-24). 이 PC 의 작은 AI 는 절반
SRC_LOCAL, SRC_CLI = 3000, 16000
_LOCK = threading.Lock()

SHAPE = """[글 모양] 문서에 그대로 들어갈 글만 쓴다. "초안을 썼어요" 같은 앞말, 맺음말, 설명, 참고한 파일 목록, ``` 은 쓰지 않는다.
# 문서 제목 (첫 줄, 한 번만)
## 큰 제목   / ### 대항목 (큰 제목 안을 나눌 때만). 제목에 번호·기호는 붙이지 않는다(프로그램이 Ⅰ. □ 를 붙임).
- 항목: 개조식 한 줄에 한 내용, 끝은 명사형('운영', '지원 예정')이나 '~함' / 아래 단계는 두 칸 들여 '  - 항목', 그 아래는 네 칸 '    - 항목' / 덧붙임은 '※ …'
| 칸 | 칸 |  (일정·역할·예산·집계처럼 여러 줄이 같은 모양이면 표로. 첫 줄은 머리줄, 칸은 6개 이하)
- 날짜 '2026. 12. 10.(목)', 시간 '14:00', 금액 '1,000원'. 자료의 표에 있는 달·시간·수는 빠뜨리지 말고 표로 옮긴다.
- 자료에 없는 날짜·숫자·이름은 지어내지 말고 '(확인 필요)' 라고 쓴다. 통째로 모르는 항목·표는 만들지 않는다('(확인 필요)' 는 꼭 있어야 할 곳에만).
- 안건·차시처럼 번호가 이어지는 내용은 자료에 있는 것을 빠뜨리지 않는다. 이 일과 관계없는 자료의 내용은 쓰지 않는다.
- '제공된 자료에는 없음'처럼 자료 사정이나 쓰는 과정을 말하는 글은 문서에 쓰지 않는다. 같은 말을 되풀이하지 않는다.
- """ + mathmark.RULE + "\n- " + docmeta.HIDDEN

# (이름, 알아보는 말, 짜임). 위에서부터 먼저 맞는 것
KINDS = (
    ("회의록", re.compile(r"회의록|협의록"), "첫머리에 일시·장소·참석자·안건을 | 항목 | 내용 | 표로. 큰 제목: 협의 내용(안건마다 ### 로 나눔) · 결정 사항 · 할 일(담당·기한 표)."),
    ("가정통신문", re.compile(r"통신문|안내문"), "학부모께 드리는 글. 인사 한두 문장(높임말 문장으로) → 일시·장소·대상·방법을 표로 → 큰 제목 '안내 사항'·'협조 사항' → 끝에 날짜와 '[내 정보]의 학교 이름 + 장'(모르면 '○○학교장'). 어려운 말은 풀어 쓴다."),
    ("한 장 요약", re.compile(r"요약"), "A4 한 쪽(표까지 모두 합쳐 700자 안쪽, 표는 6줄까지)을 절대 넘기지 않게. 큰 제목 2~3개, 항목마다 한 줄, 날짜·담당·할 일은 표 하나로."),
    ("회신", re.compile(r"회신"), "묻거나 부탁한 것에 차례대로 답하는 짧은 문서. 큰 제목 1~3개, 군더더기 없이 한 쪽 안쪽."),
    ("보고서", re.compile(r"보고"), "큰 제목: 개요(목적·기간·대상·장소를 표로) · 추진 내용 · 결과(수는 표로) · 평가 및 개선할 점. 자료가 짧으면 큰 제목을 줄인다."),
    ("계획서", re.compile(r"계획|운영안"), "큰 제목 3~5개: 추진 배경·목적(첫째에 목적·기간·대상·장소 표) · 운영 방침 · 세부 추진 계획(일정은 표) · 예산 · 기대 효과."),
)


class DraftError(Exception):
    """화면에 그대로 보여 줄 한국어 메시지."""


def shape_for(task):
    """「받은 자료 제목」 안의 낱말은 빼고 종류를 봄 → 짜임 한 줄."""
    t = re.sub(r"「[^」]*」", " ", task or "")
    for name, pat, how in KINDS:
        if pat.search(t):
            return f"[짜임 — {name}] {how}"
    return "[짜임] 이 일에 맞는 학교 문서 짜임으로. 큰 제목은 2~5개."


def source_block(db, src, room):
    """무엇을 보고 쓰는지. 쪽지·공문은 화면이 잘라 보낸 글 대신 저장된 원문(과 AI 요약)을 씀."""
    if not src:
        return ""
    if src.get("files"):   # 업무 폴더 파일·폴더: 글은 아래 자료로 따로 감
        return f"[{src.get('kind') or '자료'}] {src.get('title') or ''} — 아래 자료가 선생님이 고른 파일"
    top = ""
    body, who = src.get("body") or "", src.get("from") or ""
    if src.get("id") and src.get("kind") in ("쪽지", "공문"):
        it = db.one("SELECT body, ai_summary, received_at, file_path FROM items WHERE id = ?", (int(src["id"]),))
        if it:
            body = "\n".join(x for x in (it["body"] or "", f"[AI 요약]\n{it['ai_summary']}" if it["ai_summary"] else "") if x)
            own = extract.name_number(it["file_path"])   # 글 속 번호는 다른 공문의 것일 수 있어, 파일 이름에 적힌 이 공문 번호만
            day = (it["received_at"] or "")[:10]
            top = " · ".join(x for x in (f"문서번호: {own}" if own else "", f"받은 날: {day}" if day else "") if x)
    head = f"[{src.get('kind') or '자료'}{f' · 보낸 분 {who}' if who else ''}] {src.get('title') or ''}"
    cut = "\n…(뒤는 줄임)" if len(body) > room else ""
    return "\n".join(x for x in (head, top, f"{body[:room]}{cut}") if x)


def clean(text):
    """AI 가 붙인 앞말·코드 울타리·끝의 참고 줄을 뺌."""
    lines = [x for x in (text or "").replace("\r", "").split("\n") if not re.fullmatch(r"\s*```\w*\s*", x)]
    first = next((i for i, x in enumerate(lines) if re.match(r"\s{0,3}#\s+\S", x)), None)
    if first and not any(x.strip().startswith(("|", "#")) for x in lines[:first]):
        lines = lines[first:]
    while lines and (not lines[-1].strip() or re.match(r"\s*[-*]?\s*(?:참고|참고한 파일|출처)\s*[:：]", lines[-1])
                     or re.fullmatch(r"\s*-{3,}\s*", lines[-1])):
        lines.pop()
    # 굵게·코드 표시는 한글 문서에서 글자로 보이므로 뺌
    return re.sub(r"`([^`\n]+)`", r"\1", re.sub(r"\*\*(?=\S)(.+?)(?<=\S)\*\*", r"\1", "\n".join(lines))).strip()


def file_name(out_dir, title):
    """'과학실 운영 계획.hwpx', 이미 있으면 '… (2).hwpx' (앞에 만든 문서를 덮지 않게)."""
    stem = re.sub(r"\s+", " ", re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", title or "")).strip(" .")[:50].strip() or "새 문서"
    n, p = 1, Path(out_dir) / f"{stem}.hwpx"
    while p.exists():
        n += 1
        p = Path(out_dir) / f"{stem} ({n}).hwpx"
    return p


def asked_block(request, talk, must, local):
    """채팅에서 시킨 말 전체와 앞서 나눈 대화 (2026-12-28, 화면은 aidock-docask.js)."""
    out = []
    if (request or "").strip():
        out.append(f"[선생님 부탁 전체] 여기 적힌 내용·조건을 빠뜨리지 않는다.\n{request.strip()[:2000]}")
    if (talk or "").strip():
        room = 2500 if local else 12000
        how = "선생님이 이 내용으로 문서를 쓰라고 했다. 사실을 빠뜨리거나 바꾸지 말고 문서 모양으로 옮긴다." if must else "이 문서와 관계있는 사실만 참고하고, 관계없으면 쓰지 않는다."
        out.append(f"[앞서 채팅에서 나눈 대화] {how}\n{talk.strip()[-room:]}")
    return "\n\n".join(out)


def write(db, config, out_dir, task, src=None, files=None, attachments=(), today=None, request="", talk="", talk_must=False):
    """→ {file, title, text, refs:[{path,name}], model}. files=None 이면 참고 자료를 저절로 고름, [] 이면 안 씀."""
    task = (task or "").strip()
    if not task:
        raise DraftError("무엇을 쓸지 한 줄 적어 주세요.")
    if not config["ai_enabled"]:
        raise DraftError("AI 가 꺼져 있어요. ⚙ 설정 → AI 에서 'AI 쓰기'를 켜 주세요.")
    if not _LOCK.acquire(blocking=False):
        raise DraftError("앞의 문서를 아직 쓰는 중이에요. 끝나면 다시 눌러 주세요.")
    try:
        local = ai.work_provider(config) == "local"
        if local:
            ai.check_local(config["ai_base"])
        ask_for = f"{task} {(src or {}).get('title') or ''}"
        left = []   # 학생 정보가 있어 저절로 안 본 파일
        if files is not None:
            paths = docmaterials.known(db, files)
        elif src and src.get("kind") in ("파일", "폴더"):
            paths = []   # (옛 화면) 선생님이 고른 그 파일·그 폴더만 봄
        else:
            paths = docmaterials.pick(db, config, ask_for, item_id=(src or {}).get("id"), left=left)
        names = [s["name"] for s in db.students()]
        if src and src.get("kind") in ("파일", "폴더") and files:
            src = {**src, "files": True}
        source = source_block(db, src, SRC_LOCAL if local else SRC_CLI)
        info = {}
        # 몇 학년도 문서인지 적었을 때만 앞선 해 자료를 '짜임만' 으로 (안 적었으면 지난 일을 정리하는 문서일 수 있음)
        year = folderdoc.school_year()
        want = foldersearch.target_year(ask_for, year) if foldersearch.named_years(ask_for, year) else None
        extra = docmaterials.text(db, config, paths, ask_for, attachments, info, want)
        asked = asked_block(request, talk, talk_must, local)
        known = "\n\n".join(x for x in (source, extra) if x) or ("" if talk_must else "(없음 — 아는 사실이 없으니 칸을 만들고 '(확인 필요)' 로 남긴다)")
        materials = "\n\n".join(x for x in (asked, known) if x)
        today_day = today or date.today()
        today = f"{today_day:%Y-%m-%d}"
        gian = gongmun.is_gian(re.sub(r"「[^」]*」", " ", task))
        me = docput.my_info(config, today_day, db, f"{ask_for} {request[:600]}")
        if gian:
            prompt = gongmun.GIAN_INSTRUCTION.format(today=today, task=task, materials=f"[내 정보]\n{me}\n\n{materials}")
        else:
            prompt = "\n".join((f'[문서 쓰기] 오늘은 {today}이다. 교사가 할 일: "{task}"', SHAPE, shape_for(task), "", "[내 정보] (학교 이름·내 이름·과목·부서가 들어갈 자리에만 쓴다)", me, "", "참고 자료:", materials))
        model = ai.pick_model(config)
        text = ai.ask(config["ai_base"], model, ai.mask_names(prompt, names), timeout=300, system=folderdoc.DRAFT_SYSTEM,
                      max_tokens=MAX_TOKENS // 2 if local else MAX_TOKENS, db=db)
    except ai.AIError as e:
        raise DraftError(str(e)) from e
    finally:
        _LOCK.release()
    text, cut = docmeta.split_cut(ai.unmask_names(text, names))
    no = docmeta.refusal(text)
    if no:   # 거절하는 말이 그대로 문서가 되지 않게
        raise DraftError(f"AI 가 문서를 쓰지 않고 이렇게 답했어요: {no}")
    text, said = docmeta.strip_doc(docmeta.strip_ends(clean(text)))   # 본문에 남은 "제공된 자료에는 …" 은 빼서 화면 알림으로
    if not text:
        raise DraftError("AI 가 빈 답을 보냈어요. 한 번 더 눌러 주세요.")
    title, text = gongmun.gian_draft(text) if gian else (None, text)
    head = re.match(r"\s*#{1,3}\s*(\S[^\n]{0,60})", text) or (gian and re.search(r"^[ \t]*제[ \t]*목[ \t:：]+(\S[^\n]{0,60})", text, re.M))
    title = title or (head.group(1).strip() if head else folderdoc.doc_title(task))
    title = mathmark.strip(title).strip()
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    p = file_name(out_dir, title)
    p.write_bytes(docwrite.hwpx_bytes(mathmark.mark(text), title=title))
    return {"file": p.name, "title": title, "text": text, "refs": docmaterials.view(paths, info), "said": said[:5], "left": len(left), "cut": cut, "model": ai.model_label(model)}
