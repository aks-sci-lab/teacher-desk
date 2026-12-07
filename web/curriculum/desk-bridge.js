"use strict";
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

    // 3) 0.6.167 교육과정에서 엑셀(.xlsx) 내보내기 시 업무 데스크 엑셀 편집기에서도 바로 열 수 있게 전달
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (...args) {
      try {
        const dl = (this.getAttribute("download") || this.download || "").trim();
        const href = this.getAttribute("href") || "";
        if (/\.xlsx$/i.test(dl) && href.startsWith("blob:")) {
          fetch(href).then((r) => r.arrayBuffer()).then((buf) => {
            window.top.postMessage(
              { type: "desk-curriculum-xlsx", name: dl, bytes: new Uint8Array(buf) },
              window.location.origin
            );
          }).catch(() => { /* 전달 실패해도 원래 내려받기는 그대로 */ });
        }
      } catch { /* 무시 */ }
      return origClick.apply(this, args);
    };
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
