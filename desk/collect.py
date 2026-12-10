"""폴더에서 새 자료를 모아 수신함에 넣습니다 (하루 3회 + '지금 수집').

- 에듀파인: 선생님이 저장한 공문 파일(.hwp .hwpx .pdf .txt)이 모이는 폴더
- 쿨메신저 쪽지: 설정한 이름의  %LOCALAPPDATA%\\CoolMessenger\\Memo\\<이름>.udb  (coolmsg.py)
- 쿨메신저 받은 파일(선택): 쿨메신저가 받은 파일을 저장하는 폴더의 문서·글 파일
"""

import hashlib
import json
import os
import re
import sqlite3
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

from . import coolmsg, extract, memohtml
from .config import tidy_on
from .db import now_str
from .docs import SUPPORTED, DocError, fix_surrogates, read_document

SOURCES = {"edufine": "edufine_folder", "cool": "coolmessenger_folder"}
SOURCE_NAMES = {"edufine": "에듀파인", "cool": "쿨메신저", "cool_sent": "쿨메신저(보냄)", "paste": "직접 입력", "school": "학사일정"}
MAX_FILES_PER_RUN = 500


def content_hash(text):
    return hashlib.sha256(" ".join(text.split()).encode("utf-8")).hexdigest()


def add_text_item(db, source, text, title=None, received_at=None, file_path=None, ref=None, images=None):
    """글 하나를 분석해 수신함에 저장. 같은 내용이 이미 있으면 None.
    source 가 'cool_sent'(내가 보낸 쪽지)이면 일정 후보·알림·AI 요약에 쓰지 않고 읽은 것으로 저장."""
    text = fix_surrogates(text).strip()
    title = fix_surrogates(title) if title else title
    if not text:
        return None
    h = content_hash(text)
    if db.one("SELECT id FROM items WHERE content_hash = ?", (h,)):
        return None
    received_at = received_at or now_str()
    ref = ref or datetime.strptime(received_at[:10], "%Y-%m-%d").date()
    analysis = extract.analyze(text, ref=ref, title=title)
    if source == "cool_sent":
        analysis = {**analysis, "events": []}   # 내가 쓴 글의 날짜는 일정이 아님
    item_id = db.add_item(source, analysis["title"], text, received_at, analysis,
                          content_hash=h, file_path=file_path, images=images)
    if item_id is None:
        return None
    if source == "cool_sent":
        db.execute("UPDATE items SET status = 'read' WHERE id = ?", (item_id,))
    return {"id": item_id, "events": len(analysis["events"]),
            "deadlines": sum(1 for e in analysis["events"] if e["kind"] == "deadline")}


# 윈도우가 파일 열기 자체를 거절할 때의 까닭 (파일 특성 값: OneDrive 등 '클라우드에만 있는 파일')
CLOUD_ATTRS = 0x400000 | 0x40000 | 0x1000   # RECALL_ON_DATA_ACCESS · RECALL_ON_OPEN · OFFLINE
CLOUD_REASON = ("이름만 있고 내용은 이 PC 에 없는 파일입니다 (Synology Drive·OneDrive 같은 동기화 프로그램이 남긴 자리 표시). "
                "동기화 프로그램을 지웠다면 이 파일들은 껍데기라 읽을 수 없습니다 → NAS·클라우드 웹 화면에서 폴더를 내려받아 "
                "보통 폴더(예: 문서\\공문)에 두고 그 폴더를 지정하세요. 아직 쓰고 있다면 폴더를 마우스 오른쪽 → "
                "'Synology Drive → 로컬에 유지(고정)' 또는 OneDrive '항상 이 장치에 유지'를 누르세요")
BLOCKED_REASON = "윈도우가 파일 열기를 막았습니다. 문서보안(DRM)·백신 프로그램이 막았거나, 클라우드에만 있는 파일일 수 있습니다"
# 윈도우 클라우드 파일 오류 번호 (파이썬은 모르는 번호를 모두 'Invalid argument' 로 보여 줌)
CLOUD_PROVIDER_OFF = 362          # ERROR_CLOUD_FILE_PROVIDER_NOT_RUNNING
SYNC_REASON = ("동기화 프로그램(Synology Drive·OneDrive 등)의 파일인데 동기화 중이거나 멈춰 있어 열 수 없습니다. "
               "동기화 프로그램 상태를 확인하세요. 그 프로그램을 지웠다면 이름만 남은 껍데기일 수 있어, "
               "NAS·클라우드에서 파일을 다시 받아 다른 폴더에 두는 것이 확실합니다")
PROVIDER_OFF_REASON = ("동기화 프로그램(Synology Drive·OneDrive 등)이 꺼져 있거나 지워져서 파일을 열 수 없습니다. "
                       "동기화 프로그램을 지웠다면 이 파일들은 이름만 남은 껍데기일 수 있습니다 (내용은 NAS·클라우드에 있음). "
                       "동기화 프로그램을 다시 설치해 내려받거나, NAS 에서 파일을 다시 받아 다른 폴더에 두세요")


def read_problem(path, err):
    """OSError → 선생님이 알아들을 수 있는 까닭."""
    try:
        attrs = getattr(os.stat(path), "st_file_attributes", 0)
    except OSError:
        attrs = 0
    win = getattr(err, "winerror", None)
    code = f" [윈도우 오류 {win}]" if win else ""
    if win == CLOUD_PROVIDER_OFF:
        return PROVIDER_OFF_REASON + code
    if win and 358 <= win <= 399:   # ERROR_CLOUD_FILE_* (동기화 중·잠김·요청 취소 등)
        return SYNC_REASON + code
    if attrs & CLOUD_ATTRS:
        return CLOUD_REASON + code
    if err.errno in (1, 13, 22):  # EPERM · EACCES · EINVAL ('Invalid argument')
        return BLOCKED_REASON + code
    return f"읽기 실패 ({err.strerror or err}){code}"


def long_path(path):
    """윈도우는 260자가 넘는 경로를 그냥은 못 여는 경우가 있어 \\\\?\\ 를 붙임."""
    if os.name == "nt":
        full = str(Path(path).resolve())
        if len(full) >= 250 and not full.startswith("\\\\?\\"):
            return Path("\\\\?\\" + full)
    return Path(path)


def item_file(config, file_path, db=None):
    """항목의 원본 파일 (에듀파인·받은 파일 폴더 안에 아직 있는 문서), 없으면 None. 화면·텔레그램 공용.
    12-10 점검 고-4: 자료 정리가 업무 폴더로 옮겼으면 옮긴 기록(attach_files)을 따라감 — 업무 폴더 안만."""
    fp = file_path or ""
    if not fp or "#" in fp:
        return None
    roots = [config[k] for k in SOURCES.values() if config[k]]
    got = _inside(fp, roots)
    if got or db is None or not config.get("folderdoc_folder"):
        return got
    try:
        r = db.one("SELECT path FROM attach_files WHERE src = ? AND how != '되돌림' ORDER BY id DESC LIMIT 1", (fp,))
    except Exception:   # 표가 없는 옛 DB
        return None
    return _inside(r["path"], [config["folderdoc_folder"]]) if r else None


def _inside(fp, roots):
    try:
        p = Path(fp).resolve()
        allowed = [os.path.normcase(str(Path(r).resolve())).rstrip("\\/") + os.sep for r in roots]
        name = os.path.normcase(str(p))
        if p.is_file() and any(name.startswith(a) for a in allowed):
            return p
    except OSError:
        pass
    return None


# 에듀파인에서 내려받은 파일 이름 앞의 '(천상고등학교-13551 (본문) 울산광역시교육청 중등교육과) '
P_EDU_PREFIX = re.compile(r"^\([^()]*\((?:본문|붙임\s*\d*|첨부\s*\d*)\)[^)]*\)\s*")


def edufine_title(text, stem):
    """공문 제목: 본문의 '제목' 줄, 없으면 파일 이름 (앞의 문서번호·기관 묶음은 뗌)."""
    return extract.subject_line(text) or P_EDU_PREFIX.sub("", stem).strip() or stem


def retitle_edufine(db):
    """예전에 파일 이름을 그대로 제목으로 넣은 공문을 한 번 다시 이름 붙임 (손으로 고친 제목은 그대로)."""
    if db.get_meta("edufine_title") == 1:
        return 0
    n = 0
    for r in db.query("SELECT id, title, body, file_path FROM items WHERE source = 'edufine' AND file_path IS NOT NULL"):
        stem = Path(r["file_path"]).stem
        if r["title"] != stem[:len(r["title"])] or not r["title"]:
            continue
        new = edufine_title(r["body"] or "", stem)[:200]
        if new != r["title"]:
            db.execute("UPDATE items SET title = ? WHERE id = ?", (new, r["id"]))
            n += 1
    db.set_meta("edufine_title", 1)
    return n


def drop_admin_events(db):
    """예전에 시행·접수 날짜나 표어('오늘이 행복한 …')에서 잘못 뽑은 일정 후보를 한 번 지움.
    달력에 넣지 않은 항목의, 규칙으로 찾았고 손대지 않은(내용이 원문 그대로인) 일정만."""
    if db.get_meta("admin_events") == 1:
        return 0
    rows = db.query("SELECT e.id, e.date, e.text, i.body, i.received_at FROM events e JOIN items i ON i.id = e.item_id "
                    "WHERE i.registered = 0 AND e.source IS NULL")
    gone = []
    for r in rows:
        body = r["body"] or ""
        if not r["text"] or r["text"] not in body:
            continue  # 손으로 고친 일정
        try:
            ref = datetime.strptime(r["received_at"][:10], "%Y-%m-%d").date()
        except (TypeError, ValueError):
            continue
        # 지금 규칙으로는 그 줄에서 일정이 하나도 안 나옴 (날짜만 고친 일정은 남김)
        if extract.event_context(body, r["date"], ref) is None and not extract.extract_events(r["text"], ref):
            gone.append(r["id"])
    for eid in gone:
        db.execute("DELETE FROM events WHERE id = ?", (eid,))
    db.set_meta("admin_events", 1)
    return len(gone)


CLOUD_READS_PER_RUN = 5     # 0.6.32 수집 한 번에 내려받게 하는 '이름만 있는 파일' 수 (나머지는 다음 수집에)
STREAM_READS_PER_RUN = 20   # 0.6.36 구글 드라이브 스트리밍 폴더: 이미 받아 둔 파일인지 알 수 없어 새 파일 읽기를 한 번에 이만큼


def cloud_only(st):
    """윈도우 파일 특성: 내용이 아직 이 PC 에 없는(열면 내려받는) 동기화 파일."""
    return bool(getattr(st, "st_file_attributes", 0) & CLOUD_ATTRS)


def _moved_candidates(seen_rows, present, folder):
    """폴더 안에서 사라진 예전 경로 → (크기, 바뀐 시각) 별로. 같은 크기·시각의 새 경로는 '옮긴 파일'로 봄.
    파일을 옮기거나 이름만 바꾸면 바뀐 시각·크기는 그대로라, 다시 읽지 않아도 됨 (파일 정리·탐색기에서 옮기기)."""
    root = str(folder)
    out = {}
    for path, r in seen_rows.items():
        if path in present or not path.startswith(root) or r["error"]:
            continue
        out.setdefault((r["size"], r["mtime"]), []).append(r)
    return out


def _take_moved(db, moved_from, key, st):
    rows = moved_from.get((st.st_size, st.st_mtime))
    if not rows or len(rows) != 1:      # 같은 모양 파일이 둘 이상이면 어느 것인지 몰라 그냥 읽음
        return False
    old = rows.pop()
    if os.path.exists(old["path"]):
        return False
    move_seen_path(db, old["path"], key)
    return True


def move_seen_path(db, old, new):
    """수집 기록과 수신함 항목의 파일 경로를 새 자리로 (내용은 그대로)."""
    db.execute("DELETE FROM files_seen WHERE path = ?", (new,))
    db.execute("UPDATE files_seen SET path = ? WHERE path = ?", (new, old))
    db.execute("UPDATE items SET file_path = ? WHERE file_path = ?", (new, old))


# 수집 폴더 안의 '파일 정리 도구' 작업 폴더와 이동 기록 파일은 업무 자료가 아님
# (학교 PC: 쿨메신저 폴더 안 '_파일정리도구\이동기록_….txt' 가 '이동 1718 / 건너뜀 0 / 실패 1' 쪽지처럼 수신함에 들어옴, 0.6.34)
TOOL_DIR_WORDS = ("파일정리",)
TOOL_FILE_PREFIXES = ("이동기록", "정리기록")


def is_tool_dir(name):
    return any(w in name.replace(" ", "") for w in TOOL_DIR_WORDS)


def is_tool_file(path, folder=None):
    p = Path(path)
    if p.stem.startswith(TOOL_FILE_PREFIXES):
        return True
    parts = p.parent.parts
    if folder:
        try:
            parts = p.parent.relative_to(folder).parts
        except ValueError:
            pass
    return any(is_tool_dir(d) for d in parts)


def archive_tool_items(db):
    """예전에 들어온 파일 정리 기록을 한 번 보관으로 (지우지 않음: 보관 목록에서 볼 수 있음)."""
    if db.get_meta("tool_files") == 1:
        return 0
    n = 0
    for r in db.query("SELECT id, file_path FROM items WHERE source IN ('cool', 'edufine') AND file_path IS NOT NULL "
                      "AND status != 'archived'"):
        if "#" not in Path(r["file_path"]).name and is_tool_file(r["file_path"].replace("\\", "/")):
            db.execute("UPDATE items SET status = 'archived' WHERE id = ?", (r["id"],))
            n += 1
    db.set_meta("tool_files", 1)
    if n:
        db.log(f"수신함: 파일 정리 도구의 이동 기록 {n}건을 보관으로 옮겼습니다")
    return n


def folder_title(text, path):
    """쿨메신저 폴더 파일의 제목: '제목' 줄, 첫 줄이 너무 짧으면('2027년 울산과학관') 파일 이름."""
    title = extract.subject_line(text)
    if title:
        return title
    first = extract.make_title(text, "")
    stem = P_EDU_PREFIX.sub("", path.stem).strip()
    if len(first) < 12 and len(stem) > len(first):
        return stem[:120]
    return first or stem


def retitle_cool_files(db):
    """예전에 첫 줄을 그대로 제목으로 넣은 쿨메신저 폴더 파일을 한 번 folder_title 로 (손으로 고친 제목은 그대로)."""
    if db.get_meta("cool_file_title") == 1:
        return 0
    n = 0
    for r in db.query("SELECT id, title, body, file_path FROM items WHERE source = 'cool' AND file_path IS NOT NULL"):
        if "#" in Path(r["file_path"]).name or r["title"] != extract.make_title(r["body"] or ""):
            continue
        new = folder_title(r["body"] or "", Path(r["file_path"].replace("\\", "/")))[:200]
        if new and new != r["title"]:
            db.execute("UPDATE items SET title = ? WHERE id = ?", (new, r["id"]))
            n += 1
    db.set_meta("cool_file_title", 1)
    return n


def scan_folder(db, source, folder, stats, retry_failed=False):
    folder = Path(folder)
    if not folder.is_dir():
        stats["errors"].append(f"{SOURCE_NAMES[source]} 폴더를 찾을 수 없습니다: {folder}")
        return
    files = []
    for root, dirs, names in os.walk(folder):
        dirs[:] = [d for d in dirs if not d.startswith(".") and not is_tool_dir(d)]
        for name in names:
            if name.startswith(("~$", ".")) or Path(name).suffix.lower() not in SUPPORTED \
                    or Path(name).stem.startswith(TOOL_FILE_PREFIXES):
                continue
            path = Path(root) / name
            try:  # 살펴보는 사이 지워졌거나 열 수 없는 파일은 건너뜀 (수집 전체가 멈추지 않게)
                files.append((path.stat(), path))
            except OSError:
                continue
    files.sort(key=lambda f: f[0].st_mtime)
    # 파일마다 묻지 않고 한 번에 읽어 둠
    seen_rows = {r["path"]: r for r in db.query("SELECT path, mtime, size, error, item_id FROM files_seen")}
    moved_from = _moved_candidates(seen_rows, {str(p) for _, p in files}, folder)
    failed = {}
    cloud_reads = stream_reads = 0
    from .cloudfs import is_stream
    stream = is_stream(folder)
    for st, path in files[-MAX_FILES_PER_RUN:]:
        key = str(path)
        seen = seen_rows.get(key)
        if seen and seen["mtime"] == st.st_mtime and seen["size"] == st.st_size \
                and not (seen["error"] and retry_failed):
            continue
        if not seen and _take_moved(db, moved_from, key, st):
            stats["moved"] = stats.get("moved", 0) + 1   # 0.6.32 옮긴 파일: 다시 읽지 않고 경로만 바꿈
            continue
        if stream:
            # 0.6.36 구글 드라이브 스트리밍(G:): 열면 내려받을 수 있음 → 새·바뀐 파일은 한 번에 조금씩
            stream_reads += 1
            if stream_reads > STREAM_READS_PER_RUN:
                stats["cloud_later"] = stats.get("cloud_later", 0) + 1
                continue
        elif cloud_only(st):
            # 0.6.32 '이름만 있는 파일'을 열면 동기화 프로그램이 내려받기를 시작해 PC 가 무거워짐 → 한 번에 조금씩만
            cloud_reads += 1
            if cloud_reads > CLOUD_READS_PER_RUN:
                stats["cloud_later"] = stats.get("cloud_later", 0) + 1
                continue
        item_id, error = None, None
        memo = memo_for_file(db, path.name) if source == "cool" else None
        if memo:
            # 12-09 결정 나: 쿨메신저로 받은 첨부 파일은 따로 한 줄을 만들지 않고 그 쪽지에 붙임 (쪽지 창 첨부 칸에서 열기)
            stats["attached"] = stats.get("attached", 0) + 1
            db.execute("INSERT INTO files_seen(path, mtime, size, item_id, error) VALUES(?,?,?,?,NULL) "
                       "ON CONFLICT(path) DO UPDATE SET mtime=excluded.mtime, size=excluded.size, item_id=excluded.item_id, error=NULL",
                       (key, st.st_mtime, st.st_size, memo))
            continue
        try:
            text = read_document(long_path(path))
            received = datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S")
            title = edufine_title(text, path.stem) if source == "edufine" else folder_title(text, path)
            res = add_text_item(db, source, text, title=title, received_at=received, file_path=key)
            if res:
                item_id = res["id"]
                stats["items"] += 1
                stats["events"] += res["events"]
                stats["deadlines"] += res["deadlines"]
                stats["new_ids"].append(item_id)
        except DocError as e:
            stats["errors"].append(f"{path.name}: {e}")
        except OSError as e:
            # 같은 까닭으로 매번 실패하지 않게 기록해 둠 → 파일이 바뀌거나 '지금 수집'을 누르면 다시 시도
            error = read_problem(path, e)
            failed.setdefault(error, []).append(path.name)
        db.execute("INSERT INTO files_seen(path, mtime, size, item_id, error) VALUES(?,?,?,?,?) "
                   "ON CONFLICT(path) DO UPDATE SET mtime=excluded.mtime, size=excluded.size, "
                   "item_id=COALESCE(excluded.item_id, files_seen.item_id), error=excluded.error",
                   (key, st.st_mtime, st.st_size, item_id, error))
    # 읽지 못한 파일은 까닭별로 한 줄씩 (19개면 19줄 대신 1줄)
    for reason, names in failed.items():
        if len(names) <= 2:
            stats["errors"] += [f"{n}: {reason}" for n in names]
        else:
            stats["errors"].append(f"{SOURCE_NAMES[source]} 파일 {len(names)}개를 읽지 못했습니다 — {reason} "
                                   f"(예: {', '.join(names[:3])} …)")


def repair_comp_items(db, path, last):
    """0.4.0 까지 압축된 쪽지({COMP}...)가 풀리지 않은 채 들어간 항목을 지우고, 그 쪽지부터 다시 읽게 함."""
    bad = db.query("SELECT id, file_path FROM items WHERE source = 'cool' AND file_path LIKE ? "
                   "AND (body LIKE '{COMP}%' OR title LIKE '{COMP}%')", (f"{path}#%",))
    if not bad:
        return last
    rowids = [int(r["file_path"].rsplit("#", 1)[1]) for r in bad if r["file_path"].rsplit("#", 1)[1].isdigit()]
    for r in bad:
        db.execute("DELETE FROM items WHERE id = ?", (r["id"],))
    db.log(f"쿨메신저: 압축된 쪽지 {len(bad)}건을 풀어서 다시 읽습니다")
    if rowids and last is not None:
        return min(last, min(rowids) - 1)
    return last


def fill_missing_images(db, path):
    """0.5.2 전에 받은 쿨메신저 쪽지에도 사진 목록을 채움 (한 번, 사진 칸이 비어 있는 것만)."""
    rows = db.query("SELECT id, file_path FROM items WHERE source = 'cool' AND images IS NULL AND file_path LIKE ?",
                    (f"{path}#%",))
    ids = {}
    for r in rows:
        tail = r["file_path"].rsplit("#", 1)[1]
        if tail.isdigit():
            ids[int(tail)] = r["id"]
    if not ids:
        return
    found = coolmsg.images_for_rowids(path, ids)
    for rowid, item_id in ids.items():
        db.execute("UPDATE items SET images = ? WHERE id = ?",
                   (json.dumps(found.get(rowid, []), ensure_ascii=False), item_id))


def squash(s):
    return re.sub(r"\s+", "", s or "")


def cool_title(title, body):
    """쿨메신저 쪽지 제목.
    쿨메신저는 제목을 따로 안 쓰면 본문 앞 30글자 정도를 줄바꿈 없이 이어 제목으로 둠
    ('2027년 인사자문위원 선출 안내 안녕하세요~ 안내드립', '안광수님이 보낸글 >>2026/11/30 15:35:4').
    그런 제목이면 본문 첫머리 줄로 (답장 머리줄은 빼고, 새로 쓴 글이 없으면 '답장: 예전 글 첫 줄'). 0.6.34
    보낸 사람이 직접 쓴 제목('[협조] …', '설문')은 그대로 두되, 본문 첫 줄이 그 제목으로 시작하면 첫 줄로."""
    if not title:
        return None
    if squash(body).startswith(squash(title)) or extract.is_cool_head(title):
        own, quoted = extract.split_reply(body)
        lead = extract.lead_title(own)
        if lead:
            return lead
        quoted_lead = extract.lead_title(quoted, short=2)
        return f"답장: {quoted_lead}" if quoted_lead else title
    first = extract.make_title(body)
    if len(squash(first)) > len(squash(title)) and squash(first).startswith(squash(title)):
        return first
    return title


def _old_cool_title(title, body):
    """0.6.33 까지의 제목 규칙 (다시 정리할 때 손으로 고친 제목인지 가리는 데만 씀)."""
    if not title:
        return None
    first = extract.make_title(body)
    if len(squash(first)) > len(squash(title)) and squash(first).startswith(squash(title)):
        return first
    return title


CLEAN_VERSION = 3   # 0.6.34: 본문 앞부분을 잘라 만든 제목·답장 머리줄 제목을 첫머리 줄로 / 0.5.10: 글자 꾸밈 태그 사이 빈칸 없애기·관련 공문 날짜 빼기·잘린 제목


def cool_text(m):
    """수신함에 넣을 쪽지 글: 본문 + 첨부 파일 이름 줄(0.6.17, 쿨메신저 첨부 목록 열) + 끝의 보낸 사람 줄.
    보낸 사람 줄은 늘 맨 끝 (텔레그램 답장·AI 요약이 끝에서 찾음)."""
    files = m.get("files") or []
    return (m["body"] + (f"\n\n{coolmsg.FILES_LABEL} {', '.join(files)})" if files else "")
            + (f"\n\n(보낸 사람: {m['sender']})" if m["sender"] else ""))


def cool_sent_text(m):
    """보낸 쪽지 글: 본문 + 첨부 파일 이름 줄 + 끝의 받는 사람 줄 (보낸 사람 줄은 없음: 텔레그램 답장 단추가 붙지 않게)."""
    files = m.get("files") or []
    return (m["body"] + (f"\n\n{coolmsg.FILES_LABEL} {', '.join(files)})" if files else "")
            + (f"\n\n(받는 사람: {m['receiver']})" if m.get("receiver") else ""))


def scan_cool_sent(db, path, stats):
    """쿨메신저 '보낸 쪽지' 표(tbl_send)에서 새로 보낸 쪽지를 '쿨메신저 보냄' 으로 (0.6.19).
    받은 쪽지 표만 읽어서 보낸 쪽지가 수신함에 하나도 안 나오던 것 (선생님 "보낸 메세지는 조회가 안되는데")."""
    key = f"cool_sent_rowid:{path}"
    try:
        memos, top = coolmsg.read_new_sent(path, db.get_meta(key))
    except coolmsg.CoolError as e:
        stats["errors"].append(f"쿨메신저(보낸 쪽지): {e}")
        return
    for m in memos:
        received = (m["when"] or datetime.now()).strftime("%Y-%m-%d %H:%M:%S")
        add_text_item(db, "cool_sent", cool_sent_text(m), title=cool_title(m["title"], m["body"]), received_at=received,
                      file_path=f"{path}#sent:{m['rowid']}", images=m.get("images") or [])
    if top is not None:
        db.set_meta(key, top)


EVENT_RULES = 2   # 일정 찾기 규칙이 바뀌면 올림 (0.5.21: 시각이 끼인 기간 하나로, 이름표 줄은 행사명으로 / 0.5.39: '…일자' 기준일은 일정 아님)


def rescan_events(db):
    """일정 찾기 규칙이 바뀌면 예전 일정 후보를 한 번 다시 찾음.
    달력에 넣지 않았고, 일정을 하나도 손대지 않은(끝냄·AI·직접 더함 없음, 날짜가 원문에 있는) 항목만."""
    if (db.get_meta("event_rules") or 0) >= EVENT_RULES:
        return 0
    items = db.query("SELECT id, title, body, received_at FROM items WHERE registered = 0 AND source != 'school'")
    events = {}
    for e in db.query("SELECT item_id, date, end_date, time, kind, category, text, done, source FROM events "
                      "WHERE item_id IS NOT NULL ORDER BY id"):
        events.setdefault(e["item_id"], []).append(e)
    changed = 0
    for it in items:
        old = events.get(it["id"])
        body = it["body"] or ""
        if not old or any(e["done"] or e["source"] for e in old):
            continue
        try:
            ref = datetime.strptime(it["received_at"][:10], "%Y-%m-%d").date()
        except (TypeError, ValueError):
            continue
        found = {x.isoformat() for line in body.splitlines() for _, _, d, end in extract.find_dates(line, ref)
                 for x in (d, end) if x}
        if any(e["date"] not in found for e in old):
            continue  # 날짜를 손으로 고친 일정이 있음
        new = extract.analyze(body, ref=ref, title=it["title"])["events"]
        shape = lambda es: sorted((e["date"], e.get("end_date") or "", e.get("time") or "", e["kind"], e["text"]) for e in es)  # None 과 글자를 섞어 비교하면 오류
        if shape(new) != shape(old):
            db.replace_events(it["id"], new)
            changed += 1
    db.set_meta("event_rules", EVENT_RULES)
    if changed:
        db.log(f"일정 후보 {changed}건을 새 규칙으로 다시 찾았습니다 (달력에 넣지 않은 것만)")
    return changed


def reclean_cool_items(db, path):
    """글 정리 방식이 바뀌면 이미 받은 쿨메신저 쪽지를 한 번 다시 정리 (일정은 달력에 넣지 않은 것만 다시 찾음)."""
    key = f"cool_clean:{path}"
    if (db.get_meta(key) or 0) >= CLEAN_VERSION:
        return
    rows = db.query("SELECT id, title, body, summary, registered, received_at, file_path FROM items "
                    "WHERE source = 'cool' AND file_path LIKE ?", (f"{path}#%",))
    ids = {}
    for r in rows:
        tail = r["file_path"].rsplit("#", 1)[1]
        if tail.isdigit():
            ids[int(tail)] = r["id"]
    memos = coolmsg.memos_for_rowids(path, ids) if ids else {}
    by_id = {r["id"]: r for r in rows}
    changed = 0
    for rowid, item_id in ids.items():
        m, it = memos.get(rowid), by_id.get(item_id)
        if not m or not it or not m["body"]:
            continue
        text = fix_surrogates(cool_text(m)).strip()
        title = cool_title(m["title"], m["body"]) or it["title"]
        if not (it["title"] in (m["title"], _old_cool_title(m["title"], m["body"]))
                or extract.is_cool_head(it["title"]) or squash(m["body"]).startswith(squash(it["title"]))):
            title = it["title"]   # 선생님이 손으로 고친 제목은 그대로
        ref = datetime.strptime(it["received_at"][:10], "%Y-%m-%d").date()
        a = extract.analyze(text, ref=ref, title=title)
        if text == it["body"]:   # 본문 그대로: 제목·기본 요약만 (일정 후보는 손으로 고쳤을 수 있어 그대로)
            summary = json.dumps(a["summary"], ensure_ascii=False)
            if title != it["title"] or summary != it["summary"]:
                db.execute("UPDATE items SET title = ?, summary = ? WHERE id = ?", (title, summary, item_id))
                changed += 1
            continue
        db.execute("UPDATE items SET title = ?, body = ?, summary = ?, doc_numbers = ?, content_hash = ? WHERE id = ?",
                   (a["title"], text, json.dumps(a["summary"], ensure_ascii=False),
                    json.dumps(a["doc_numbers"], ensure_ascii=False), content_hash(text), item_id))
        if not it["registered"]:  # 아직 달력에 넣지 않은 일정 후보만 새로 찾은 것으로
            db.replace_events(item_id, a["events"])
        changed += 1
    drop_head_events(db)
    db.set_meta(key, CLEAN_VERSION)
    if changed:
        db.log(f"쿨메신저: 받은 쪽지 {changed}건을 읽기 쉽게 다시 정리했습니다")


def drop_head_events(db):
    """답장·전달 머리줄('…님이 보낸글 >>날짜')에서 잘못 뽑은 일정 후보를 지움 (0.6.34).
    달력에 넣지 않았고, 끝냄·손으로 더함·고침이 없는 후보 가운데 내용이 머리줄인 것만."""
    n = 0
    for e in db.query("SELECT e.id, e.text, e.date, e.end_date, e.time, i.received_at FROM events e JOIN items i ON i.id = e.item_id "
                      "WHERE i.source = 'cool' AND i.registered = 0 AND e.done = 0 AND e.source IS NULL "
                      "AND (e.text LIKE '%보낸글%' OR e.text LIKE '%보낸 글%' OR e.text LIKE '%보낸 메시지%')"):
        if not extract.is_cool_head(e["text"]) or e["end_date"]:
            continue
        try:   # 날짜·시각을 손으로 고쳤으면(머리줄에 없는 날짜·시각) 그대로 둠
            ref = datetime.strptime(e["received_at"][:10], "%Y-%m-%d").date()
        except (TypeError, ValueError):
            continue
        if e["date"] in {d.isoformat() for _, _, d, _ in extract.find_dates(e["text"], ref)} \
                and (not e["time"] or e["time"][:5] in e["text"]):
            db.execute("DELETE FROM events WHERE id = ?", (e["id"],))
            n += 1
    return n


RESEND_MINUTES = 10   # 같은 사람이 이 시간 안에 앞 쪽지 내용을 담아 다시 보내면 앞 쪽지는 보관으로


def memo_core(body):
    """수신함 쪽지 글에서 새로 쓴 본문만 (끝의 보낸 사람 줄·첨부 이름 줄·답장 아래 인용한 예전 글을 뺌), 빈칸 없이."""
    body = re.sub(r"\n*\(보낸 사람: [^\n]*\)\s*$", "", body or "")
    body = body.split("\n\n" + coolmsg.FILES_LABEL)[0]
    return squash(extract.split_reply(body)[0])


def memo_files(body):
    """수신함 쪽지 글의 첨부 파일 이름들."""
    m = re.search(re.escape(coolmsg.FILES_LABEL) + r" ([^\n]*)\)", body or "")
    return {f.strip() for f in m.group(1).split(", ")} if m else set()


def memo_for_file(db, name):
    """쿨메신저 받은 파일 폴더의 파일을 보낸 쪽지 번호 (그 쪽지 '첨부 파일' 줄에 같은 이름, 가장 최근 것). 없으면 None.
    같은 이름이 또 받아져 '이름(1).hwp' 가 되어도 찾음."""
    names = {name, re.sub(r"\s*\(\d+\)(?=\.[^.]+$)", "", name)}
    for n in names:
        for r in db.query("SELECT id, body FROM items WHERE source = 'cool' AND body LIKE ? ORDER BY received_at DESC, id DESC LIMIT 5",
                          (f"%{coolmsg.FILES_LABEL}%{n}%",)):
            if n in memo_files(r["body"]):
                return r["id"]
    return None


def sender_of(body):
    m = re.search(r"\(보낸 사람: ([^\n]*)\)\s*$", body or "")
    return m.group(1) if m else ""


def archive_resent(db, item_id, body, received_at):
    """같은 사람이 곧바로 다시 보낸 쪽지 ('설문' 09:08 → '설문부탁드립니다~~ [설문] …' 09:09): 새 쪽지가 앞 쪽지
    내용을 그대로 담고 있으면 앞 쪽지를 '보관'으로 옮겨 수신함에 한 줄만 보이게 (0.6.34). 지우지 않음."""
    sender, core, files = sender_of(body), memo_core(body), memo_files(body)
    if not sender or len(core) < 4:
        return 0
    try:
        t = datetime.strptime(received_at[:19], "%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError):
        return 0
    since = (t - timedelta(minutes=RESEND_MINUTES)).strftime("%Y-%m-%d %H:%M:%S")
    n = 0
    # 달력에 넣은 쪽지는 보관하면 일정이 달력·브리핑에서 빠지므로 그대로 둠
    # 사진이 든 쪽지는 사진을 비교할 수 없어 그대로, 받은 시각이 같으면 먼저 저장된 것만 '앞 쪽지'
    for r in db.query("SELECT id, body FROM items WHERE source = 'cool' AND id != ? AND status IN ('new', 'read') "
                      "AND registered = 0 AND (images IS NULL OR images IN ('', '[]')) AND received_at >= ? "
                      "AND (received_at < ? OR (received_at = ? AND id < ?))",
                      (item_id, since, received_at[:19], received_at[:19], item_id)):
        old = memo_core(r["body"])
        if sender_of(r["body"]) == sender and len(old) >= 4 and old in core \
                and memo_files(r["body"]) <= files:   # 앞 쪽지 첨부가 새 쪽지에 다 있어야 같은 자료
            db.execute("UPDATE items SET status = 'archived' WHERE id = ?", (r["id"],))
            n += 1
    return n


def archive_resent_all(db):
    """예전에 받은 쪽지에도 한 번 (최근 60일)."""
    if db.get_meta("cool_resent") == 1:
        return 0
    since = (datetime.now() - timedelta(days=60)).strftime("%Y-%m-%d")
    n = 0
    for r in db.query("SELECT id, body, received_at FROM items WHERE source = 'cool' AND status IN ('new', 'read') "
                      "AND received_at >= ? ORDER BY received_at DESC", (since,)):
        n += archive_resent(db, r["id"], r["body"], r["received_at"])
    db.set_meta("cool_resent", 1)
    if n:
        db.log(f"쿨메신저: 곧바로 다시 보낸 쪽지의 앞 쪽지 {n}건을 보관으로 옮겼습니다")
    return n


def cool_me(name, path):
    """'나'의 쿨메신저 이름: 설정의 이름, 없으면 .udb 파일 이름."""
    return (name or "").strip() or Path(path).stem


def scan_cool_memo(db, name, stats, path=""):
    """쿨메신저 쪽지 기록에서 지난번 이후 새 쪽지만 가져옴 (경로를 직접 지정했으면 그 파일)."""
    try:
        path = coolmsg.resolve(name, path)
        key = f"cool_last_rowid:{path}"
        last = repair_comp_items(db, path, db.get_meta(key))
        fill_missing_images(db, path)
        memohtml.fill_missing(db, path, lambda p, ids: {r: m.get("raw") for r, m in coolmsg.memos_for_rowids(p, ids).items()})
        try:
            reclean_cool_items(db, path)
        except coolmsg.CoolError:
            raise
        except Exception as e:  # 다시 정리하다 실패해도 새 쪽지 받기는 계속 (다음 수집 때 다시 시도)
            stats["errors"].append(f"쿨메신저: 받은 쪽지 다시 정리 실패 ({type(e).__name__}: {e})")
        _, memos, top = coolmsg.read_new(path, last, me=cool_me(name, path))
    except coolmsg.CoolError as e:
        stats["errors"].append(f"쿨메신저: {e}")
        return
    for m in memos:
        text = cool_text(m)
        received = (m["when"] or datetime.now()).strftime("%Y-%m-%d %H:%M:%S")
        sent = m.get("mine")
        res = add_text_item(db, "cool_sent" if sent else "cool", text, title=cool_title(m["title"], m["body"]), received_at=received,
                            file_path=f"{path}#{m['rowid']}", images=m.get("images") or [])
        if res:   # 12-09 원문처럼 보이게: 표·굵게·밑줄·색·링크를 걸러 둔 원문 (desk/memohtml.py)
            memohtml.save(db, res["id"], m.get("raw"))
        if res and not sent:   # 내가 보낸 쪽지는 새 자료 수·알림에 세지 않음
            archive_resent(db, res["id"], text, received)
            stats["items"] += 1
            stats["events"] += res["events"]
            stats["deadlines"] += res["deadlines"]
            stats["new_ids"].append(res["id"])
    db.set_meta(key, top)
    try:
        archive_resent_all(db)
    except Exception as e:
        stats["errors"].append(f"쿨메신저: 다시 보낸 쪽지 정리 실패 ({type(e).__name__}: {e})")
    try:
        scan_cool_sent(db, path, stats)
    except Exception as e:   # 보낸 쪽지를 못 읽어도 받은 쪽지는 그대로 (다음 수집 때 다시 시도)
        stats["errors"].append(f"쿨메신저: 보낸 쪽지 읽기 실패 ({type(e).__name__}: {e})")


class Collector:
    """수집 실행기. 동시에 두 번 돌지 않게 잠금."""

    def __init__(self, db, config, notify=None):
        self.db, self.config, self.notify = db, config, notify
        self.lock = threading.Lock()
        self.last_watch_errors = set()
        self.logged_errors = {}   # 0.6.98 같은 경고(숫자만 다른 것 포함)는 하루 한 번만 기록: {모양: 날짜}


    def _first_today(self, errors):
        """오늘 처음 보는 모양의 경고만 남김 (앱을 다시 켜면 다시 한 번 기록)."""
        today = datetime.now().strftime("%Y-%m-%d")
        out = []
        for e in errors:
            k = error_shape(e)
            if self.logged_errors.get(k) != today:
                self.logged_errors[k] = today
                out.append(e)
        return out
    def run(self, reason="manual", slot_keys=()):
        from .cloudsync import paused
        if paused():   # 다른 PC 가 쓰는 중(드라이브 읽기 전용, 0.5.96): 이 PC 에서는 수집하지 않음
            return {"busy": True, "paused": True}
        if not self.lock.acquire(blocking=False):
            return {"busy": True}
        started = time.monotonic()
        try:
            run_id = self.db.execute("INSERT INTO runs(started_at, reason, slot_keys) VALUES(?,?,?)",
                                     (now_str(), reason, json.dumps(list(slot_keys))))
            stats = {"items": 0, "events": 0, "deadlines": 0, "errors": [], "new_ids": [], "sources": []}
            run_error = None
            try:
                if self.config["coolmessenger_name"] or self.config["coolmessenger_path"]:
                    stats["sources"].append("cool")
                    scan_cool_memo(self.db, self.config["coolmessenger_name"], stats,
                                   self.config["coolmessenger_path"])
                try:
                    retitle_edufine(self.db)
                    archive_tool_items(self.db)
                    retitle_cool_files(self.db)
                    drop_admin_events(self.db)
                    rescan_events(self.db)
                except Exception as e:  # 예전 자료 정리가 실패해도 수집은 계속
                    stats["errors"].append(f"예전 자료 정리 실패: {e}")
                from . import edufolder   # 공문 폴더가 옮겨져 없어졌으면 업무 폴더 안 알맞은 폴더로 스스로 맞춤
                healed = edufolder.heal(self.config)
                if healed:
                    self.db.log(f"에듀파인 공문 폴더가 없어 업무 폴더 안 '{Path(healed[1]).name}' 폴더로 맞췄습니다")
                for source, key in SOURCES.items():
                    folder = self.config[key]
                    if source == "edufine" and tidy_on(self.config) and edufolder.is_edu_dir(self.config, folder):
                        stats["sources"].append(source)
                        continue   # '에듀파인 받은 공문' 은 자동 분류(attachfile.scan_edufine)가 읽어 수신함에 넣음 — 두 번 넣지 않게
                    if folder:
                        stats["sources"].append(source)
                        scan_folder(self.db, source, folder, stats, retry_failed=reason in ("manual", "telegram"))
            except Exception as e:  # 예상 못 한 오류: 그때까지 모은 것은 남기고 기록 (수집 기록이 '진행 중'으로 남지 않게)
                run_error = f"{type(e).__name__}: {e}"
                stats["errors"].append(f"수집 중 오류: {run_error}")
            self.db.execute("UPDATE runs SET finished_at = ?, stats = ?, error = ? WHERE id = ?",
                            (now_str(), json.dumps(stats, ensure_ascii=False), run_error, run_id))
            label = {"schedule": "예약", "manual": "수동", "watch": "실시간", "telegram": "텔레그램"}.get(reason, reason)
            msg = f"수집({label}): 새 항목 {stats['items']}건, 일정 {stats['events']}건(마감 {stats['deadlines']}건)"
            if not stats["sources"]:
                msg += " — 수집할 폴더가 설정되지 않았습니다"
            # 실시간 감시는 자주 돌므로 새 자료가 있거나 처음 보는 문제일 때만 기록
            errors = stats["errors"][:20]
            if reason == "watch":
                errors = [e for e in errors if e not in self.last_watch_errors]
                self.last_watch_errors = set(stats["errors"])
            if reason in ("watch", "schedule"):   # 0.6.98 없는 폴더·껍데기 파일 경고가 1분마다 쌓이지 않게 (직접 누른 수집은 늘 기록)
                errors = self._first_today(errors)
            from . import applog   # 0.6.15 사용 기록: 수집마다 걸린 시간·건수 (실시간 감시는 새 자료·새 오류가 있을 때만)
            if reason not in ("watch", "schedule") or stats["items"] or errors:
                applog.event("collect", f"수집({label})", "warn" if stats["errors"] else "info",
                             ms=(time.monotonic() - started) * 1000, items=stats["items"], events=stats["events"],
                             deadlines=stats["deadlines"], errors=len(stats["errors"]) or None, sources=",".join(stats["sources"]))
            if reason != "watch" or stats["items"] or errors:
                self.db.log(msg)
            for err in errors:
                self.db.log(err, "warn")
            if self.notify:
                try:
                    self.notify(stats, reason)
                except Exception as e:  # 알림 실패가 수집 결과를 막지 않게
                    self.db.log(f"알림 실패: {e}", "warn")
            return stats
        finally:
            self.lock.release()


def error_shape(msg):
    """경고의 '모양': 숫자만 다른 같은 경고(파일 3개·4개 …)를 같은 것으로 봄."""
    return re.sub(r"\d+", "#", msg)


def diagnose(folder, limit=200):
    """폴더 구조만 살펴봅니다 (메시지 내용은 읽지 않음). 쿨메신저 전용 읽기 코드를 만들 때 씁니다."""
    folder = Path(folder)
    if not folder.is_dir():
        return {"error": f"폴더를 찾을 수 없습니다: {folder}"}
    by_ext, files, dbs = {}, [], []
    supported = cloud = local_supported = 0
    for root, dirs, names in os.walk(folder):
        for name in names:
            p = Path(root) / name
            try:
                st = p.stat()
            except OSError:
                continue
            is_cloud = bool(getattr(st, "st_file_attributes", 0) & CLOUD_ATTRS)
            cloud += is_cloud
            supported += p.suffix.lower() in SUPPORTED
            local_supported += p.suffix.lower() in SUPPORTED and not is_cloud
            ext = p.suffix.lower() or "(없음)"
            e = by_ext.setdefault(ext, {"count": 0, "bytes": 0})
            e["count"] += 1
            e["bytes"] += st.st_size
            if len(files) < limit:
                files.append({"path": str(p.relative_to(folder)), "bytes": st.st_size,
                              "modified": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
                              "kind": "클라우드에만 있음" if is_cloud else sniff(p)})
            if not is_cloud and sniff(p) == "sqlite" and len(dbs) < 10:
                dbs.append(sqlite_shape(p, folder))
    files.sort(key=lambda f: f["modified"], reverse=True)
    total = sum(e["count"] for e in by_ext.values())
    return {"folder": str(folder), "total": total, "supported": supported, "cloud_only": cloud,
            "local_supported": local_supported, "cloud_hint": CLOUD_REASON if cloud else None,
            "extensions": by_ext, "recent_files": files[:60], "databases": dbs,
            "note": "파일 이름·크기·형식과 데이터베이스의 표·열 이름만 담았습니다. 메시지 내용은 없습니다."}


def sniff(path):
    try:
        with open(path, "rb") as f:
            head = f.read(16)
    except OSError:
        return "읽기 실패"
    if head.startswith(b"SQLite format 3"):
        return "sqlite"
    if head.startswith(b"\xD0\xCF\x11\xE0"):
        return "복합문서(hwp/doc)"
    if head.startswith(b"PK"):
        return "zip(hwpx 등)"
    if head.startswith(b"%PDF"):
        return "pdf"
    if head.lstrip().startswith((b"<", b"\xef\xbb\xbf<")):
        return "xml/html"
    if head.startswith((b"{", b"[")):
        return "json"
    try:
        head.decode("utf-8")
        return "글자(utf-8)"
    except UnicodeDecodeError:
        return "알 수 없음"


def sqlite_shape(path, folder):
    """표 이름·열 이름·행 개수만 (읽기 전용으로 열기)."""
    out = {"path": str(path.relative_to(folder)), "tables": []}
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=1)
        try:
            for (name,) in conn.execute("SELECT name FROM sqlite_master WHERE type='table'"):
                quoted = '"' + name.replace('"', '""') + '"'
                cols = [r[1] for r in conn.execute(f"PRAGMA table_info({quoted})")]
                count = conn.execute(f"SELECT COUNT(*) FROM {quoted}").fetchone()[0]
                out["tables"].append({"name": name, "columns": cols, "rows": count})
        finally:
            conn.close()
    except sqlite3.Error as e:
        out["error"] = f"열 수 없음 ({e}) — 암호화되었거나 쿨메신저가 사용 중일 수 있습니다"
    return out
