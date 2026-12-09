"""확장 자동 연결과 화면 구조 자동 기록 (2026-12-09, 선생님 "확장을 앱 폴더에 내장시켜서 폴더 참고시키면 브라우저 연결 필요 없을 것").

- 연결: 데스크가 켜질 때 앱 폴더 안 두 확장(browser-extension/, neis-work-auto/)에 desk-link.json(주소·연결 키)을 써 둔다.
  확장은 자기 폴더의 이 파일을 읽어 키를 붙여 넣지 않고도 /capture 로 보낸다. 파일은 git 에 올리지 않고,
  확장의 web_accessible_resources 에 넣지 않아 웹 페이지는 못 읽는다. 키 검사(X-Desk-Capture-Key)는 그대로.
- '브라우저 연결'을 설정에서 끄면(capture_auto 끔) 키와 파일을 지우고, 켤 때 다시 만든다.
- 구조 기록: 확장이 '자동 기록'을 켜 두면 새 화면을 열 때마다 화면 구조(값 없음)를 /capture/structure 로 보낸다.
  data/structures/<사이트>/<화면>.json 에 저장(같은 화면은 덮어씀). 학생 이름 같은 값은 확장이 담지 않고, 여기서도 한 번 더 가린다.
"""

import json
import re
from datetime import datetime

from . import capture as capture_mod

EXT_DIRS = ("browser-extension", "neis-work-auto")
LINK_NAME = "desk-link.json"
SITES = ("neis", "edufine", "other")
MAX_STRUCT = 2_000_000
SAFE_RE = re.compile(r"[^0-9A-Za-z가-힣._-]+")
# 혹시 섞여 온 값 가리기: 전화·주민번호·이메일(확장이 이미 값은 빼고 보냄)
PII_RES = (
    (re.compile(r"\d{6}-?[1-4]\d{6}"), "(주민번호)"),
    (re.compile(r"01[016789]-?\d{3,4}-?\d{4}"), "(전화)"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"), "(이메일)"),
)


def sync(app, root=None):
    """키를 (자동 연결이 켜져 있으면) 만들고, 확장 폴더의 연결 파일을 키와 맞춘다. 실패해도 앱은 계속."""
    cfg = app.config
    root = root or cfg.path.parent   # 앱 폴더(config.json 이 있는 곳 = teacher-desk). 시험의 임시 설정은 확장 폴더가 없어 건너뜀
    if not cfg["capture_key"] and cfg["capture_auto"]:
        cfg.set_value("capture_key", capture_mod.new_key())
    key = cfg["capture_key"]
    body = json.dumps({"base": f"http://127.0.0.1:{cfg['port']}", "key": key}, ensure_ascii=False)
    for name in EXT_DIRS:
        d = root / name
        if not (d / "manifest.json").is_file():
            continue
        f = d / LINK_NAME
        try:
            if key:
                if not f.is_file() or f.read_text(encoding="utf-8") != body:
                    f.write_text(body, encoding="utf-8")
            elif f.exists():
                f.unlink()
        except OSError:
            pass


def _safe(s, n=80):
    return SAFE_RE.sub("_", str(s or ""))[:n].strip("_") or "screen"


def _scrub(obj):
    if isinstance(obj, str):
        for rx, rep in PII_RES:
            obj = rx.sub(rep, obj)
        return obj
    if isinstance(obj, list):
        return [_scrub(x) for x in obj]
    if isinstance(obj, dict):
        return {str(k): _scrub(v) for k, v in obj.items()}
    return obj


def save_structure(app, body):
    site = body.get("site")
    if site not in SITES:
        site = "other"
    screen = _safe(body.get("screen"))
    data = body.get("structure")
    if not isinstance(data, dict):
        raise ValueError("structure 가 없습니다")
    text = json.dumps(_scrub(data), ensure_ascii=False, indent=1)
    if len(text) > MAX_STRUCT:
        raise ValueError("화면 구조가 너무 큽니다")
    d = app.config.data_dir / "structures" / site
    d.mkdir(parents=True, exist_ok=True)
    (d / f"{screen}.json").write_text(text, encoding="utf-8")
    idx_path = d / "index.json"
    try:
        idx = json.loads(idx_path.read_text(encoding="utf-8")) if idx_path.is_file() else {}
    except (OSError, json.JSONDecodeError):
        idx = {}
    idx[screen] = {"title": str(body.get("title") or "")[:80], "saved": datetime.now().isoformat(timespec="seconds")}
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=1), encoding="utf-8")
    return {"ok": True, "site": site, "screen": screen}
