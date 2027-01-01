"""선생님께 여쭐 것 — 앱에서 답하고 개발 쪽이 모아 읽기 (2026-12-09, 선생님 "나한테 응답이 필요한건 앱에다가 표시하고 응답도 자동으로 수집해").

- 물음은 앱과 같이 내려가는 두 문서에서 읽음(선생님이 따로 할 일 없음):
  · docs/PC-CHECKS.md — 학교 PC 에서 볼 것. 제목(##·###) 아래 '- ' 또는 '1. ' 로 시작하는 줄 하나가 항목 하나.
  · docs/ASKS.md — 여러 안 중 고르기. '## 이름: 질문' + 설명 줄 + '- 선택지' 줄((권함) 표시 가능).
- 답은 이 PC 의 data/asks-answers.json 한 파일에만 씀. 인터넷·클라우드·텔레그램으로 보내지 않음.
  개발 쪽 Claude 는 선생님이 허락한 앱 폴더 읽기로 이 파일을 가져감(읽는 법 docs/ASKS.md 맨 위).
- 답에는 항목 이름·됨/안 됨·고른 안·선생님이 쓴 짧은 메모만 들어감. 학생 이름·쪽지 내용은 넣지 않음.
- 개발자 모드(설정 '지금 버전' 7번)에서만 화면에 보이고 답을 받음 — 다른 선생님과 나눌 때 그분 자료가 개발 쪽에 모이지 않게.
"""

import hashlib
import json
import os
import re
from datetime import datetime
from pathlib import Path

from . import VERSION, selfreport

DOCS = Path(__file__).resolve().parents[1] / "docs"
CHECKS_FILE = DOCS / "PC-CHECKS.md"
ASKS_FILE = DOCS / "ASKS.md"
ANSWER_FILE = "asks-answers.json"
MEMO_MAX = 300
TITLE_MAX = 60
URGENT = "지금 꼭 볼 것"
STATUSES = {"ok": "됨", "fail": "안 됨"}
REPORT_STATUSES = {"fix": "고쳐 주세요", "fine": "괜찮아요"}

_ITEM = re.compile(r"^(?:\d+\.|-)\s+(.+?)\s*$")
_TAG = re.compile(r"^\(([^)]{1,40})\)\s*")
_BOLD = re.compile(r"^\*\*(.+?)\*\*\s*(\([^)]{1,40}\))?")
_STEP = re.compile(r"[①-⑳]")
_ASK_HEAD = re.compile(r"^##\s+([a-z0-9][a-z0-9-]{0,40})\s*[:：]\s*(.+?)\s*$")


class AsksError(Exception):
    pass


def _h(s, n=8):
    return hashlib.sha1(s.encode("utf-8")).hexdigest()[:n]


def plain(s):
    """마크다운 굵게·코드 표시를 걷어 낸 보통 글."""
    return re.sub(r"\*\*|`", "", s).strip()


def _title(body):
    """(제목, 나머지 설명)"""
    m = _BOLD.match(body)
    if m:
        rest = plain(body[m.end():]).lstrip(":： ")
        return plain(m.group(1) + (m.group(2) or "")), rest
    text = plain(body)
    for m in re.finditer(r"[:：](?:\s|$)", text):
        i = m.start()
        if i >= 1 and text[i - 1].isupper() and (i == 1 or not text[i - 2].isalnum()):
            continue                                # 'G: 경로' 같은 드라이브 글자는 넘김
        if 0 < i <= TITLE_MAX:
            return text[:i].strip(), text[i + 1:].strip()
        break
    return (text, "") if len(text) <= TITLE_MAX else (text[:TITLE_MAX - 1].rstrip() + "…", text)


def steps(detail):
    """'① 누를 것 → 이렇게 보이면 됨 ② …' → [{'do', 'see'}] (12-11 선생님 "쉽게 할 수 있도록 전체 내용을 시퀀스로").
    동그라미 번호가 없으면 빈 목록(예전 모양 줄은 설명 글 그대로 보여 줌)."""
    marks, no = [], ord("①")
    for m in _STEP.finditer(detail):   # 차례대로 이어지는 번호만 단계(글 가운데 '⑧ 표'는 아님, 점검 110)
        if ord(m.group()) == no:
            marks.append(m)
            no += 1
    out = []
    for i, m in enumerate(marks):
        part = detail[m.end():marks[i + 1].start() if i + 1 < len(marks) else len(detail)].strip()
        do, arrow, see = part.rpartition("→")     # 마지막 '→' 뒤가 '…면 됨'·'메모에' 일 때만 '보이면 됨' 칸
        if not arrow or not re.search(r"됨|메모에", see):
            do, see = part, ""
        out.append({"do": do.strip(), "see": see.strip()})
    return out


def about(detail):
    """'💬 메신저 › 쪽지 창 — 무슨 기능. ① …' 의 ① 앞 한 줄 (12-11 선생님 '관리함 안 남기'·'첨부 이름 칩'을 보고 "이건 뭐야":
    카드 제목 아래에 어디서·무슨 기능인지 한 줄로 보여 줌). 없으면 빈 글."""
    m = _STEP.search(detail)
    return detail[:m.start()].strip().rstrip("—-·:：. ").strip() if m else ""


def read_checks(path=None):
    """PC-CHECKS.md → [{id, section, title, tag, about(어디서·무슨 기능), text(제목 뒤 설명), steps, order(파일 차례), hash, urgent}]"""
    try:
        lines = (path or CHECKS_FILE).read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    out, seen = [], set()
    top = sub = ""
    for raw in lines:
        if raw.startswith("## "):
            top, sub = re.sub(r"\s*\(.*?\)\s*$", "", plain(raw[3:])), ""
            continue
        if raw.startswith("### "):
            sub = plain(raw[4:])
            continue
        if not top:
            continue
        m = _ITEM.match(raw)
        if not m:
            continue
        body, tag = m.group(1), ""
        t = _TAG.match(body)
        if t:
            tag, body = t.group(1), body[t.end():]
        title, detail = _title(body)
        section = f"{top} · {sub}" if sub else top
        key = top + "|" + title
        cid = "c-" + _h(key)
        n = 2
        while cid in seen:                      # 같은 칸에 같은 제목이 또 있으면
            cid = "c-" + _h(f"{key}#{n}")
            n += 1
        seen.add(cid)
        out.append({"id": cid, "section": section, "title": title, "tag": tag,
                    "about": about(detail), "text": detail, "steps": steps(detail), "order": len(out) + 1, "hash": _h(raw.strip()), "urgent": top.startswith(URGENT)})
    return out


def read_decisions(path=None):
    """ASKS.md → [{id, question, note, choices:[{label, recommended}], hash}]"""
    try:
        lines = (path or ASKS_FILE).read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    out, cur = [], None
    for raw in lines:
        m = _ASK_HEAD.match(raw)
        if m:
            cur = {"id": "d-" + m.group(1), "question": plain(m.group(2)), "note": [], "choices": [], "raw": [raw]}
            out.append(cur)
            continue
        if raw.startswith("#"):
            cur = None
            continue
        if cur is None or not raw.strip():
            continue
        cur["raw"].append(raw)
        if raw.startswith("- "):
            label = plain(raw[2:])
            rec = "(권함)" in label
            cur["choices"].append({"label": label.replace("(권함)", "").strip(), "recommended": rec})
        else:
            cur["note"].append(plain(raw))
    for d in out:
        d["note"] = " ".join(d["note"])
        d["hash"] = _h("\n".join(d.pop("raw")))
    return [d for d in out if len(d["choices"]) >= 2]


def answer_path(data_dir):
    return Path(data_dir) / ANSWER_FILE


def load(data_dir):
    try:
        d = json.loads(answer_path(data_dir).read_text(encoding="utf-8"))
        return d if isinstance(d.get("answers"), dict) else {"answers": {}}
    except (OSError, ValueError, AttributeError):
        return {"answers": {}}


def _save(data_dir, store):
    p = answer_path(data_dir)
    p.parent.mkdir(parents=True, exist_ok=True)
    store["about"] = "선생님이 업무 데스크 '확인해 주실 것' 창에서 한 답. 이 PC 에만 있음. 읽는 법 docs/ASKS.md"
    store["app_version"] = VERSION
    store["updated"] = datetime.now().isoformat(timespec="seconds")
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(store, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, p)


def _todo(item, ans):
    """답이 없거나, '안 됨' 이었는데 그 뒤 항목 글이 바뀐(고쳤다는 뜻) 것 → 다시 볼 것."""
    if not ans:
        return True
    return ans.get("status") == "fail" and ans.get("hash") != item["hash"]


def listing(data_dir, checks_path=None, asks_path=None):
    answers = load(data_dir)["answers"]
    checks = read_checks(checks_path)
    decisions = read_decisions(asks_path)
    for c in checks:
        a = answers.get(c["id"])
        c["answer"] = a
        c["todo"] = _todo(c, a)
        c["changed"] = bool(a) and c["todo"]
    for d in decisions:
        a = answers.get(d["id"])
        d["answer"] = a
        d["todo"] = not a or a.get("hash") != d["hash"]
    return {
        "checks": checks, "decisions": decisions,
        "report": selfreport.report(data_dir, {k[2:]: a for k, a in answers.items() if k.startswith("r-")}),
        "counts": {"urgent": sum(1 for c in checks if c["urgent"] and c["todo"]),
                   "checks": sum(1 for c in checks if c["todo"]),
                   "decisions": sum(1 for d in decisions if d["todo"])},
        "file": str(answer_path(data_dir)),
    }


def _memo(v):
    v = re.sub(r"\s+", " ", str(v or "")).strip()
    return v[:MEMO_MAX]


def answer(data_dir, item_id, status=None, choice=None, memo="", checks_path=None, asks_path=None):
    """답 하나 저장. 확인은 status ok/fail, 결정은 choice(0부터). status 'clear' 는 답 지우기."""
    store = load(data_dir)
    if status == "clear":
        store["answers"].pop(str(item_id), None)
        _save(data_dir, store)
        return {"ok": True}
    now = datetime.now().isoformat(timespec="seconds")
    if str(item_id).startswith("c-"):
        item = next((c for c in read_checks(checks_path) if c["id"] == item_id), None)
        if not item:
            raise AsksError("목록에 없는 항목이에요. 앱을 새로 고쳐 주세요.")
        if status not in STATUSES:
            raise AsksError("됨 / 안 됨 중에서 골라 주세요.")
        rec = {"kind": "check", "section": item["section"], "title": item["title"],
               "status": status, "status_text": STATUSES[status], "hash": item["hash"]}
    elif str(item_id).startswith("d-"):
        item = next((d for d in read_decisions(asks_path) if d["id"] == item_id), None)
        if not item:
            raise AsksError("목록에 없는 질문이에요. 앱을 새로 고쳐 주세요.")
        try:
            n = int(choice)
            label = item["choices"][n]["label"]
        except (TypeError, ValueError, IndexError):
            raise AsksError("선택지를 골라 주세요.") from None
        rec = {"kind": "decide", "question": item["question"], "choice": n + 1, "choice_text": label, "hash": item["hash"]}
    elif str(item_id).startswith("r-"):   # 앱 점검(desk/selfreport.py)의 '보실 것': 고쳐 주세요 / 괜찮아요
        if not selfreport.known(item_id[2:]) or status not in REPORT_STATUSES:
            raise AsksError("목록에 없는 항목이에요. 앱을 새로 고쳐 주세요.")
        item = next((i for i in selfreport.report(data_dir)["items"] if i["key"] == item_id[2:]), {})
        rec = {"kind": "report", "title": item.get("text", item_id[2:]), "status": status, "status_text": REPORT_STATUSES[status],
               "count": item.get("bad", 0), "last": item.get("last", "")}
    else:
        raise AsksError("알 수 없는 항목이에요.")
    rec.update({"memo": _memo(memo), "at": now, "app_version": VERSION})
    store["answers"][item_id] = rec
    _save(data_dir, store)
    return {"ok": True, "answer": rec}
