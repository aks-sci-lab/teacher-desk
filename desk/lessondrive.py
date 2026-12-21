"""수업 진도표 R2: 구글 드라이브에서 수업 자료 고르기 (선생님 2026-12-07 '전자칠판·진도까지' — 이 기능만 구글 로그인 허용, 권한 drive.file).

- 고르기 창은 도우미(127.0.0.1)가 주는 작은 창 `/drivepick/` 하나에서만 연다. 구글 스크립트(로그인·고르기 창)는
  이 창의 CSP 에만 열어 두고, 업무 데스크 화면·웹 화면 CSP 는 그대로 둔다(DESIGN.md '수업 진도표 R2').
- 구글 토큰은 그 작은 창 메모리에만(1시간, 저장 안 함). 서버는 구글에 접속하지 않고, 고른 파일의 이름·주소만 받는다.
- 고른 파일은 그 과목 '고른 자료' 칸(lesson_inbox)에 쌓이고, 선생님이 차시 줄로 끌어 놓으면 자료 링크가 된다
  (차시 줄에서 열었으면 바로 그 차시로).
"""

import json
from html import escape
from pathlib import Path

from . import lessons

# 선생님 구글 프로젝트(td-eval-90696)의 '웹 애플리케이션' OAuth 클라이언트·고르기 창 API 키.
# 둘 다 비밀값이 아님(브라우저에 그대로 보임) — API 키는 Picker API·웹 주소 제한으로 지킴. 설정 값이 있으면 그것을 씀.
DEFAULT_CLIENT_ID = "943354135130-cif8ibfoi3vtk9dd7hvfdbe4qi01fm2d.apps.googleusercontent.com"   # 웹 OAuth 클라이언트(공개 값, 등록 주소 http://127.0.0.1:8770)
DEFAULT_API_KEY = "AIzaSyDqBo6lIFy6ZD4RGDd25y8ZmCzRRVW1Mog"   # Picker 전용 API 키(공개 값, Picker API·127.0.0.1:8770 만 허용)
APP_ID = "943354135130"      # 프로젝트 번호 (고르기 창이 drive.file 권한을 이 앱에 주려면 필요)
SCOPE = "https://www.googleapis.com/auth/drive.file"

PAGE_DIR = Path(__file__).resolve().parent / "drivepick"

# 이 작은 창에서만 구글 로그인·고르기 창 허용. 인라인 스크립트 없음, 다른 페이지 안에 못 넣음
CSP = ("default-src 'self'; "
       "script-src 'self' https://accounts.google.com/gsi/client https://apis.google.com; "
       "style-src 'self' 'unsafe-inline' https://accounts.google.com; "
       "img-src 'self' data: https:; font-src 'self' https://fonts.gstatic.com; "
       "connect-src 'self' https://accounts.google.com https://www.googleapis.com https://content.googleapis.com; "
       "frame-src https://accounts.google.com https://docs.google.com https://drive.google.com https://content.googleapis.com; "
       "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")

MAX_INBOX = 100
MAX_PICK = 50


def ensure_schema(db):
    lessons.ensure_schema(db)   # lesson_inbox 표는 db_lessons.py(db.py 가 켤 때 만듦)


def ids(config):
    return {"client_id": config.get("lesson_drive_client_id") or DEFAULT_CLIENT_ID,
            "api_key": config.get("lesson_drive_api_key") or DEFAULT_API_KEY, "app_id": APP_ID, "scope": SCOPE}


def ready(config):
    i = ids(config)
    return bool(i["client_id"] and i["api_key"])


def page(token, config):
    """고르기 작은 창 HTML. 토큰·설정은 data- 칸에(인라인 스크립트 없이)."""
    html = (PAGE_DIR / "index.html").read_text(encoding="utf-8")
    data = escape(json.dumps({**ids(config), "token": token}, ensure_ascii=False), quote=True)
    return html.replace("__PICK_DATA__", data).encode("utf-8")


# ---------------------------------------------------------------- 고른 자료 칸
def inbox(db, cid):
    ensure_schema(db)
    return db.query("SELECT id, title, url, kind FROM lesson_inbox WHERE course_id = ? ORDER BY id", (cid,))


def add_picked(db, cid, files, step=None, today=""):
    """고르기 창이 보낸 [{title, url}] → step 이 있으면 그 차시 자료로, 없으면 고른 자료 칸으로. 넣은 수."""
    ensure_schema(db)
    lessons._course_row(db, cid)
    lessons._need(isinstance(files, list) and 0 < len(files) <= MAX_PICK, f"한 번에 {MAX_PICK}개까지 고를 수 있어요")
    if step is not None:
        s = lessons._step_row(db, step)
        lessons._need(s["course_id"] == cid, "다른 과목의 차시입니다")
    n = 0
    for f in files:
        if not isinstance(f, dict):
            continue
        title = f.get("title") if isinstance(f.get("title"), str) else ""
        try:
            url = lessons.clean_url(f.get("url"))
        except lessons.LessonError:
            continue
        if step is not None:
            try:
                lessons.add_link(db, step, url, title)
                n += 1
            except lessons.LessonError:
                pass
            continue
        if db.one("SELECT id FROM lesson_inbox WHERE course_id = ? AND url = ?", (cid, url)):
            continue
        lessons._need(db.one("SELECT COUNT(*) n FROM lesson_inbox WHERE course_id = ?", (cid,))["n"] < MAX_INBOX,
                      f"고른 자료 칸은 {MAX_INBOX}개까지예요. 차시에 먼저 넣어 주세요")
        db.execute("INSERT INTO lesson_inbox(course_id, title, url, kind, at) VALUES(?, ?, ?, ?, ?)",
                   (cid, title.strip()[:120] or lessons.guess_title(url), url, lessons.link_kind(url), today))
        n += 1
    return n


def place(db, iid, step):
    """고른 자료 하나를 차시 줄로 (끌어 놓기)."""
    ensure_schema(db)
    r = db.one("SELECT * FROM lesson_inbox WHERE id = ?", (iid,))
    lessons._need(r, "없는 자료입니다")
    s = lessons._step_row(db, step)
    lessons._need(s["course_id"] == r["course_id"], "다른 과목의 차시입니다")
    lid = lessons.add_link(db, step, r["url"], r["title"])
    db.execute("DELETE FROM lesson_inbox WHERE id = ?", (iid,))
    return lid


def drop(db, iid):
    ensure_schema(db)
    r = db.one("SELECT id, course_id, title, url FROM lesson_inbox WHERE id = ?", (iid,))
    lessons._need(r, "없는 자료입니다")
    db.execute("DELETE FROM lesson_inbox WHERE id = ?", (iid,))
    return r
