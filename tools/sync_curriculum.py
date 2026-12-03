"""교육과정 관리(aks-sci-lab/curriculum-planner) 배포본을 web/curriculum/ 에 동기화하는 도구 (0.6.79).

사용법:
  python tools/sync_curriculum.py /경로/curriculum-planner
  (먼저 해당 저장소에서 `node scripts/build-deploy.js` 를 실행해 dist/ 를 만든 뒤 복사합니다)
"""

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "web" / "curriculum"
BRIDGE_TAG = '  <script src="desk-bridge.js" defer></script>\n'
SKIP = {".nojekyll", "README.md"}

BRIDGE_JS = '''"use strict";
// 업무 데스크(teacher-desk) iframe 안에서 교육과정 관리(curriculum-planner)를 쓸 때의 보조 다리 (0.6.79).
// - 구글 로그인 페이지(accounts.google.com)는 iframe 안에서 열리지 않으므로,
//   iframe 안에서 로그인 단추를 누르면 같은 주소(127.0.0.1)의 새 창으로 로그인을 마친 뒤
//   공유 localStorage 세션을 받아 iframe 화면에 바로 반영합니다.
(() => {
  const SESSION_KEY = "curriculum-teacher-session-v1";
  const POPUP_FLAG = "desk_curriculum_oauth_popup";
  const inFrame = (() => {
    try { return window.self !== window.top; } catch { return true; }
  })();

  function hasSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return !!(raw && JSON.parse(raw)?.session?.access_token);
    } catch {
      return false;
    }
  }

  if (inFrame) {
    // 1) iframe 안에서 로그인 단추를 누르면 같은 origin 팝업에서 구글 OAuth 진행
    document.addEventListener("click", (e) => {
      const btn = e.target?.closest?.("#cloudTeacherGoogleLogin, #curriculumGoogleLogin");
      if (!btn || btn.disabled) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const loginUrl = new URL("index.html", window.location.href);
      loginUrl.searchParams.set("desk_oauth", "1");
      const w = window.open(loginUrl.href, "desk_curriculum_oauth", "width=560,height=740");
      if (!w) {
        const msg = document.getElementById("teacherLoginMessage") || document.getElementById("cloudTeacherMessage");
        if (msg) msg.textContent = "팝업이 차단되었습니다. 위 [↗ 새 창에서 열기]를 눌러 로그인해 주세요.";
      }
    }, true);

    // 2) 팝업(또는 다른 탭)에서 로그인·로그아웃하면 iframe 화면을 바로 맞춤
    window.addEventListener("storage", (e) => {
      if (e.key === SESSION_KEY && e.newValue !== e.oldValue) {
        window.location.reload();
      }
    });
    return;
  }

  // 3) 로그인 팝업으로 열린 최상위 창: ?desk_oauth=1 제거 후 자동으로 구글 로그인 시작
  const cur = new URL(window.location.href);
  if (cur.searchParams.get("desk_oauth") === "1") {
    try { sessionStorage.setItem(POPUP_FLAG, "1"); } catch { /* 무시 */ }
    cur.searchParams.delete("desk_oauth");
    window.history.replaceState(null, "", cur.href);
    window.addEventListener("load", () => {
      const btn = document.getElementById("cloudTeacherGoogleLogin");
      if (btn && !btn.disabled) btn.click();
    }, { once: true });
    return;
  }

  // 4) 구글 로그인 후 돌아온 팝업: 세션이 저장되면 팝업을 닫아 업무 데스크로 복귀
  let fromPopup = false;
  try { fromPopup = sessionStorage.getItem(POPUP_FLAG) === "1"; } catch { /* 무시 */ }
  if (fromPopup) {
    const start = Date.now();
    const timer = window.setInterval(() => {
      if (hasSession()) {
        window.clearInterval(timer);
        try { sessionStorage.removeItem(POPUP_FLAG); } catch { /* 무시 */ }
        window.close();
      } else if (Date.now() - start > 15000) {
        window.clearInterval(timer);
        try { sessionStorage.removeItem(POPUP_FLAG); } catch { /* 무시 */ }
      }
    }, 300);
  }
})();
'''


def sync(src_dir: Path):
    src_dir = src_dir.resolve()
    build_script = src_dir / "scripts" / "build-deploy.js"
    if build_script.is_file():
        subprocess.run(["node", str(build_script)], cwd=src_dir, check=True)
        dist = src_dir / "dist"
    else:
        dist = src_dir
    if not (dist / "index.html").is_file():
        raise SystemExit(f"index.html 을 찾을 수 없습니다: {dist}")

    if DEST.exists():
        shutil.rmtree(DEST)
    DEST.mkdir(parents=True, exist_ok=True)

    count = 0
    for item in sorted(dist.rglob("*")):
        rel = item.relative_to(dist)
        if rel.name in SKIP:
            continue
        target = DEST / rel
        if item.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, target)
            count += 1

    (DEST / "desk-bridge.js").write_text(BRIDGE_JS, encoding="utf-8")
    index_path = DEST / "index.html"
    html = index_path.read_text(encoding="utf-8")
    if "desk-bridge.js" not in html:
        if "</body>" not in html:
            raise SystemExit("index.html 에 </body> 태그가 없습니다")
        head, tail = html.rsplit("</body>", 1)
        html = head + BRIDGE_TAG + "</body>" + tail
        index_path.write_text(html, encoding="utf-8")
    print(f"동기화 완료: {count + 1}개 파일 → {DEST}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("사용법: python tools/sync_curriculum.py <curriculum-planner 폴더 경로>")
    sync(Path(sys.argv[1]))
