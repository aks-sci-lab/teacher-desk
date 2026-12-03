"""파일 정리 규칙 키우기 (0.6.93, 선생님 2026-12-03 "파일 정리 및 분류기능 고도화 — 채팅창과 소통하며 정리 규칙을 계속 발전시켜나가기,
마음에 드는 부분과 마음에 들지 않는 부분을 계속 채팅창에 입력하며 정리규칙을 계속 업데이트 시키면서 자동정리 기능 구현,
사진이나 프롬프트를 보면서 AI 가 판단해서 의견을 제시").

규칙의 원본은 예전 그대로 '정리 폴더 목록'(`fileorg_ai` 의 folders: '폴더이름: 낱말, 낱말' 줄들)입니다. 자동 정리(AutoTidy)·정리 도우미·AI 분류가
모두 이 글을 읽으므로, 이 모듈은 그 글을 **선생님의 말로 고치는 길**만 더합니다.

흐름: 선생님이 채팅창에 쓴 말('평가 폴더에 수행평가 파일이 안 들어가요', '이 규칙은 좋아요') + 최근에 되돌리거나 직접 옮긴 파일 + 규칙에 안 걸린 파일 이름
→ AI 가 '바꿀 일'(ops) 을 JSON 으로 제안 → 이 PC 에서 규칙 글에 적용해 보고 **지금 폴더의 파일이 어떻게 달라질지**(낱말 규칙으로만 세어 봄)를 보여 줌
→ 선생님이 [적용] 을 눌러야 저장(되돌리기 기록 남김). 파일은 이 모듈이 옮기지 않음.

개인정보: AI 에는 파일 이름(학생 이름은 [학생N] 으로 가림)·규칙·선생님의 말만 보냄. 파일 내용은 보내지 않음. 사진은 이 PC 의 LM Studio 로만(사진 읽기 규칙).
"""

import json
import re
import threading
import time
import uuid

from . import fileorg

LOG_META = "tidyrules_log"          # [{id, at, kind, text, ops, before, after, say}] 최근 100개
FEEDBACK_META = "tidyrules_feedback"  # [{at, kind: like|dislike, text}] 최근 50개
KEEP_LOG = 100
KEEP_FEEDBACK = 50
PROPOSAL_TTL = 30 * 60
MAX_OPS = 12
MAX_WORDS = 20
MAX_WORD_LEN = 20
SAMPLE_UNMATCHED = 30
SAMPLE_CORRECTIONS = 12
EFFECT_EXAMPLES = 12
MAX_TEXT = 1500

SYSTEM = ("너는 한국 중·고등학교 교사의 업무 파일 정리 규칙을 선생님과 함께 키워 가는 비서다. "
          "규칙은 '폴더이름: 낱말, 낱말' 줄들이고, 파일 이름에 낱말이 들어 있으면 그 폴더로 간다(위 줄부터 맞춘다). "
          "선생님이 마음에 든다·안 든다고 한 말과 최근 되돌리거나 직접 옮긴 파일을 보고 규칙을 고칠 방법을 제안한다. "
          "파일을 직접 옮기거나 지우지 않는다. 대답은 지정한 JSON 한 덩어리만 쓴다.")

PROPOSE_INSTRUCTION = """[지금 규칙] (위 줄부터 맞춤)
{rules}

[선생님이 방금 한 말]
{text}
{feedback}{corrections}{unmatched}{image_note}
위를 보고 규칙을 어떻게 고치면 좋을지 아래 JSON 한 덩어리로만 답해 줘 (앞뒤 설명 없이).
{{"say": "선생님께 드릴 의견 한두 문장(쉬운 말)", "ops": [ ... ]}}
ops 는 최대 {max_ops}개, 다음 모양만 쓴다 (고칠 것이 없으면 빈 목록):
- {{"op": "add_folder", "folder": "폴더이름", "words": ["낱말", ...]}}   새 폴더 줄
- {{"op": "add_words", "folder": "있는 폴더이름", "words": ["낱말", ...]}}   낱말 더하기
- {{"op": "remove_words", "folder": "있는 폴더이름", "words": ["낱말", ...]}}   낱말 빼기 (잘못 걸리는 낱말)
- {{"op": "rename_folder", "folder": "있는 폴더이름", "to": "새이름"}}
- {{"op": "remove_folder", "folder": "있는 폴더이름"}}
- {{"op": "move_first", "folder": "있는 폴더이름"}}   맨 위로 (먼저 맞춰 보게)
낱말은 파일 이름에 실제로 들어갈 짧은 말(한 낱말 {max_len}자 안)로. 지어내지 말고 위 파일 이름·말에서 찾아. 확실하지 않으면 ops 를 비우고 say 에 물어볼 것을 적어.
"""

IMAGE_NOTE = ("\n[사진] 선생님이 사진(화면 캡처·폴더 모습·문서 사진)을 함께 보냈다. 사진에서 보이는 파일·폴더 이름과 "
              "문서 제목을 근거로 판단해 (사진 속 사람 이름은 말하지 마).\n")

_proposals = {}
_lock = threading.Lock()


class RuleError(fileorg.OrgError):
    pass


# ---------------------------------------------------------------- 규칙 글 ↔ 목록
def rules_text(org):
    return org.ai_settings()["folders"]


def to_text(rules):
    return "\n".join(f"{name}: {', '.join(words)}" for name, words in rules)


def _clean_name(v):
    name = str(v or "").strip()
    if not name or fileorg.BAD_NAME.search(name) or name in (".", "..") or len(name) > 60:
        raise RuleError(f"폴더 이름 '{name[:30]}' 은 쓸 수 없습니다 (\\ / : * ? \" < > | 는 안 됨)")
    return name


def _clean_words(v):
    if not isinstance(v, (list, tuple)):
        raise RuleError("낱말 목록이 잘못되었습니다")
    out = []
    for w in v[:MAX_WORDS]:
        w = re.sub(r"[,，、:\n]", " ", str(w)).strip().lower().replace(" ", "")
        if w and len(w) <= MAX_WORD_LEN and w not in out:
            out.append(w)
    return out


def apply_ops(rules, ops):
    """[(폴더, [낱말])] + ops → (새 목록, 적용한 일 설명 줄들). 잘못된 일이 하나라도 있으면 RuleError (일부만 적용하지 않음)."""
    if not isinstance(ops, list) or len(ops) > MAX_OPS:
        raise RuleError(f"바꿀 일은 {MAX_OPS}개까지입니다")
    cur = [[n, list(w)] for n, w in rules]
    notes = []

    def find(name):
        key = fileorg._norm(name)
        for r in cur:
            if fileorg._norm(r[0]) == key:
                return r
        raise RuleError(f"'{str(name)[:30]}' 폴더가 지금 규칙에 없습니다")

    for op in ops:
        kind = op.get("op") if isinstance(op, dict) else None
        if kind == "add_folder":
            name, words = _clean_name(op.get("folder")), _clean_words(op.get("words"))
            if not words:
                raise RuleError(f"'{name}' 폴더에 넣을 낱말이 없습니다")
            if any(fileorg._norm(r[0]) == fileorg._norm(name) for r in cur):
                raise RuleError(f"'{name}' 폴더가 이미 있습니다 (낱말은 '낱말 더하기'로)")
            cur.append([name, words])
            notes.append(f"새 폴더 '{name}' ← {', '.join(words)}")
        elif kind == "add_words":
            r = find(op.get("folder"))
            new = [w for w in _clean_words(op.get("words")) if w not in r[1]]
            if not new:
                continue
            r[1].extend(new)
            notes.append(f"'{r[0]}' 에 낱말 더함: {', '.join(new)}")
        elif kind == "remove_words":
            r = find(op.get("folder"))
            gone = [w for w in _clean_words(op.get("words")) if w in r[1]]
            if not gone:
                continue
            r[1] = [w for w in r[1] if w not in gone]
            if not r[1]:
                raise RuleError(f"'{r[0]}' 의 낱말을 모두 빼면 규칙이 없어집니다 (폴더를 지우려면 '폴더 지우기'로)")
            notes.append(f"'{r[0]}' 에서 낱말 뺌: {', '.join(gone)}")
        elif kind == "rename_folder":
            r = find(op.get("folder"))
            to = _clean_name(op.get("to"))
            if any(x is not r and fileorg._norm(x[0]) == fileorg._norm(to) for x in cur):
                raise RuleError(f"'{to}' 폴더가 이미 있습니다")
            notes.append(f"폴더 이름 '{r[0]}' → '{to}' (이미 옮긴 파일의 폴더 이름은 그대로)")
            r[0] = to
        elif kind == "remove_folder":
            r = find(op.get("folder"))
            cur.remove(r)
            notes.append(f"'{r[0]}' 규칙 줄 지움 (폴더와 안의 파일은 그대로)")
        elif kind == "move_first":
            r = find(op.get("folder"))
            cur.remove(r)
            cur.insert(0, r)
            notes.append(f"'{r[0]}' 를 맨 위로 (먼저 맞춰 봄)")
        else:
            raise RuleError("알 수 없는 바꿀 일이 있습니다")
    out = [(n, w) for n, w in cur]
    if not out:
        raise RuleError("규칙이 모두 없어집니다")
    return out, notes


# ---------------------------------------------------------------- 영향 미리 세어 보기
def effect(old_rules, new_rules, files, limit=EFFECT_EXAMPLES):
    """파일 이름(낱말 규칙만)으로 규칙을 바꾸면 들어갈 폴더가 달라지는 파일. files = [상대 경로]."""
    changed, total_old, total_new = [], 0, 0
    for rel in files:
        stem = rel.rsplit("/", 1)[-1].rsplit(".", 1)[0]
        a, b = fileorg.match_folder(stem, old_rules), fileorg.match_folder(stem, new_rules)
        total_old += bool(a)
        total_new += bool(b)
        if a != b:
            changed.append({"file": rel.rsplit("/", 1)[-1], "from": a or "", "to": b or ""})
    return {"files": len(files), "matched_before": total_old, "matched_after": total_new,
            "changed": len(changed), "examples": changed[:limit]}


# ---------------------------------------------------------------- 마음에 듦·안 듦 기록
def _meta_list(db, key):
    v = db.get_meta(key)
    return v if isinstance(v, list) else []


def record_feedback(db, kind, text):
    """채팅창에서 한 말을 기록 (다음 제안의 재료). kind: like | dislike."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()[:300]
    if kind not in ("like", "dislike") or not text:
        raise RuleError("기록할 말이 없습니다")
    rows = _meta_list(db, FEEDBACK_META)
    rows.append({"at": time.strftime("%Y-%m-%d %H:%M"), "kind": kind, "text": text})
    db.set_meta(FEEDBACK_META, rows[-KEEP_FEEDBACK:])


def feedback_rows(db, limit=10):
    return _meta_list(db, FEEDBACK_META)[-limit:]


def corrections(db, limit=SAMPLE_CORRECTIONS):
    """선생님이 자동 정리를 되돌리거나 직접 다른 폴더로 옮긴 파일 [{file, from, to, how}] (자동 정리 기록에서)."""
    try:
        rows = db.query("SELECT src, dst, how, state FROM auto_tidy WHERE (state = 'undone' AND how NOT IN ('삭제', '이름변경', '중복격리')) "
                        "OR how IN ('직접', '거절') "
                        "ORDER BY id DESC LIMIT ?", (limit * 3,))
    except Exception:   # 표가 아직 없으면 기록 없음
        return []
    out, seen = [], set()
    for r in rows:
        name = r["src"].rsplit("/", 1)[-1]
        if name in seen:
            continue
        seen.add(name)
        if r["how"] == "거절":
            out.append({"file": name, "from": "", "to": "", "how": "AI 가 옮기려던 것을 승인 안 함", "dir": ""})
        elif r["state"] == "undone":
            out.append({"file": name, "from": "", "to": "", "how": "되돌림", "dir": r["src"].rsplit("/", 1)[0] if "/" in r["src"] else ""})
        else:
            out.append({"file": name, "from": "", "to": r["dst"].rsplit("/", 1)[0] if "/" in r["dst"] else "", "how": "직접", "dir": ""})
        if len(out) >= limit:
            break
    return out


# ---------------------------------------------------------------- 제안
def _files(org, app_dir=None):
    """지금 업무 폴더의 파일 상대 경로들 (이름만 읽음)."""
    from . import tidy
    try:
        root = tidy._root(org, app_dir)
    except Exception:
        return []
    return [rel for rel, _, _ in tidy.listing(root)]


def _extract_json(text):
    text = (text or "").strip()
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    if m:
        text = m.group(1)
    else:
        a, b = text.find("{"), text.rfind("}")
        if a < 0 or b <= a:
            raise RuleError("AI 답을 읽지 못했습니다. 다시 말씀해 주세요")
        text = text[a:b + 1]
    try:
        v = json.loads(text)
    except ValueError:
        raise RuleError("AI 답을 읽지 못했습니다. 다시 말씀해 주세요")
    return v if isinstance(v, dict) else {}


def build_prompt(db, org, text, files, with_image=False):
    from . import fileorg as fo
    rules = rules_text(org)
    parsed = fo.parse_rules(rules)
    fb = feedback_rows(db)
    fb_txt = ""
    if fb:
        fb_txt = "\n[앞서 선생님이 한 말] (좋음/별로)\n" + "\n".join(
            f"- {'좋음' if r['kind'] == 'like' else '별로'}: {r['text']}" for r in fb) + "\n"
    cor = corrections(db)
    cor_txt = ""
    if cor:
        cor_txt = "\n[선생님이 되돌리거나 직접 옮긴 파일] (자동 정리가 틀렸다는 신호)\n" + "\n".join(
            f"- {c['file']} → {c['how']}" + (f" (옮긴 폴더: {c['to']})" if c["to"] else "") for c in cor) + "\n"
    un = []
    for rel in files:
        stem = rel.rsplit("/", 1)[-1].rsplit(".", 1)[0]
        if not fo.match_folder(stem, parsed):
            un.append(rel.rsplit("/", 1)[-1])
        if len(un) >= SAMPLE_UNMATCHED:
            break
    un_txt = ("\n[규칙에 안 걸리는 파일 이름 예]\n" + "\n".join(f"- {n}" for n in un) + "\n") if un else ""
    return PROPOSE_INSTRUCTION.format(rules=rules, text=text, feedback=fb_txt, corrections=cor_txt, unmatched=un_txt,
                                      image_note=IMAGE_NOTE if with_image else "", max_ops=MAX_OPS, max_len=MAX_WORD_LEN)


def propose(db, org, text, ask, names=(), image_ask=None, image=None, app_dir=None):
    """선생님의 말(+사진)로 규칙 고칠 제안을 만듦. ask(prompt, system, max_tokens) — 업무자료 AI.
    image_ask(prompt, system, max_tokens, image_bytes) — 이 PC 의 LM Studio (사진은 여기로만).
    돌려주는 것: {id, say, notes, text(새 규칙 글), before, effect, ops}. 규칙은 아직 안 바뀜."""
    from .ai import mask_names
    text = re.sub(r"[ \t]+", " ", str(text or "")).strip()[:MAX_TEXT]
    if not text and not image:
        raise RuleError("바꾸고 싶은 점이나 마음에 든·안 든 점을 적어 주세요")
    files = _files(org, app_dir)
    prompt = mask_names(build_prompt(db, org, text or "(사진을 보고 판단해 줘)", files, with_image=bool(image)), names)
    if image:
        if image_ask is None:
            raise RuleError("사진은 이 PC 의 LM Studio 로만 볼 수 있습니다. 설정 → AI 를 확인하세요")
        answer = image_ask(prompt, SYSTEM, 900, image)
    else:
        answer = ask(prompt, SYSTEM, 900)
    data = _extract_json(answer)
    ops = data.get("ops") if isinstance(data.get("ops"), list) else []
    say = re.sub(r"\s+", " ", str(data.get("say") or "")).strip()[:400]
    before = rules_text(org)
    old = fileorg.parse_rules(before)
    new, notes = apply_ops(old, ops) if ops else (old, [])
    pid = uuid.uuid4().hex[:10]
    out = {"id": pid, "say": say, "notes": notes, "ops": ops, "before": before, "text": to_text(new),
           "effect": effect(old, new, files), "created": time.time(), "changed": bool(notes)}
    with _lock:
        for k in [k for k, v in _proposals.items() if time.time() - v["created"] > PROPOSAL_TTL]:
            _proposals.pop(k, None)
        _proposals[pid] = {**out, "user_text": text}
    return out


def apply(db, org, pid):
    """제안을 규칙으로 저장. 그 사이 규칙이 바뀌었으면 거절 (되돌리기 기록용으로 이전 글을 남김)."""
    with _lock:
        p = _proposals.get(str(pid))
    if not p or time.time() - p["created"] > PROPOSAL_TTL:
        raise RuleError("제안이 오래되었습니다. 다시 말씀해 주세요")
    if not p["changed"]:
        raise RuleError("바뀌는 것이 없는 제안입니다")
    if rules_text(org) != p["before"]:
        raise RuleError("그 사이 정리 규칙이 바뀌었습니다. 다시 말씀해 주세요")
    org.set_ai_settings(folders=p["text"])
    rec = {"id": uuid.uuid4().hex[:10], "at": time.strftime("%Y-%m-%d %H:%M"), "kind": "change", "text": p["user_text"][:300],
           "say": p["say"], "notes": p["notes"], "before": p["before"], "after": p["text"]}
    log = _meta_list(db, LOG_META)
    log.append(rec)
    db.set_meta(LOG_META, log[-KEEP_LOG:])
    with _lock:
        _proposals.pop(str(pid), None)
    if p["user_text"]:
        try:
            record_feedback(db, "like", p["user_text"])   # 적용했다는 것은 그 말대로 키우고 싶다는 뜻
        except RuleError:
            pass
    return {"ok": True, "record": rec["id"], "notes": p["notes"]}


def history(db, limit=10):
    return [{k: r.get(k) for k in ("id", "at", "text", "say", "notes", "kind", "undone")} for r in _meta_list(db, LOG_META)[-limit:]][::-1]


def undo(db, org, rid=None):
    """가장 최근(또는 고른) 규칙 변경을 이전 글로 되돌림. 그 뒤에 규칙이 또 바뀌었으면 거절."""
    log = _meta_list(db, LOG_META)
    cand = [r for r in log if not r.get("undone") and (rid is None or r["id"] == rid)]
    if not cand:
        raise RuleError("되돌릴 규칙 변경이 없습니다")
    rec = cand[-1]
    if rules_text(org) != rec["after"]:
        raise RuleError("그 뒤에 규칙이 또 바뀌어서 이 변경만 되돌릴 수 없습니다. 맨 나중 변경부터 되돌리세요")
    org.set_ai_settings(folders=rec["before"])
    rec["undone"] = True
    db.set_meta(LOG_META, log)
    return {"ok": True, "record": rec["id"]}


# ---------------------------------------------------------------- 삭제 후보 찾기 (실제 삭제는 tidy.AutoTidy.trash 가 격리 폴더로 옮김, 0.6.107)
def find_files(org, query, limit=50, app_dir=None):
    """파일 이름에 낱말(공백으로 여러 개면 모두)이 든 파일 [{path, name}] — 삭제 후보 보여 주기용 (이름만 봄)."""
    words = [w for w in re.split(r"\s+", str(query or "").lower().strip()) if w][:5]
    if not words:
        raise RuleError("지울 파일의 이름 낱말을 적어 주세요")
    out = []
    for rel in _files(org, app_dir):
        low = rel.rsplit("/", 1)[-1].lower()
        if all(w in low for w in words):
            out.append({"path": rel, "name": rel.rsplit("/", 1)[-1]})
            if len(out) >= limit:
                break
    return out
