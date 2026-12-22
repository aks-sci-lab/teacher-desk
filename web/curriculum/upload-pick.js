"use strict";
// 파일 올리기 칸을 누르면 업무 데스크의 추천 파일 창을 먼저 띄운다(2026-12-22, 선생님 "편제표에서 파일 선택할 때도 추천 파일 뜨도록").
// 이 창은 데스크 안에 끼워진 다른 창이라, 눌린 칸을 바깥(web/js/uploadframe.js)에 알리고 고른 파일을 받아 원래 칸에 넣어 준다.
// 각 화면의 올리기 코드는 그대로다. 바깥이 추천 창을 못 띄우면(업무 폴더를 안 씀, 따로 연 창) 원래 고르기 창이 열린다.
(() => {
  if (typeof window === "undefined" || typeof document === "undefined" || window.parent === window) return;
  let host = "";        // 추천 창을 띄워 주는 바깥 주소(인사를 받아야 켜짐). 이 창을 끼울 수 있는 곳은 CSP frame-ancestors 가 묶어 둠
  let waiting = null;   // { n, input }
  let bypass = null;
  let pointer = null;
  let count = 0;
  const post = (type, more = {}) => window.parent.postMessage({ type: `desk-upload-${type}`, ...more }, host);

  // 추천 창을 보는 사이 화면이 다시 그려졌으면 같은 이름의 새 칸으로
  const live = (input) => (input.isConnected ? input : document.getElementById(input.id));

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || typeof event.data?.type !== "string") return;
    const { type, n, files } = event.data;
    if (type === "desk-upload-hello") { host = event.origin; return; }
    if (event.origin !== host || !waiting || n !== waiting.n) return;
    const input = live(waiting.input);
    if (type === "desk-upload-native") {
      waiting = null;
      if (input) { bypass = input; input.click(); }
    } else if (type === "desk-upload-files") {
      waiting = null;
      if (!input || !Array.isArray(files) || !files.length) return;
      const transfer = new DataTransfer();
      files.forEach((file) => transfer.items.add(file));
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (type === "desk-upload-cancel") {
      waiting = null;
      input?.dispatchEvent(new Event("cancel", { bubbles: true }));
    }
  });

  document.addEventListener("pointerdown", (event) => {
    pointer = event.target;
    if (waiting) post("away");
  }, true);

  document.addEventListener("click", (event) => {
    const input = event.target;
    if (input?.tagName !== "INPUT" || input.type !== "file" || input.disabled) return;
    if (bypass === input) { bypass = null; return; }
    if (!host || !input.id) return;
    event.preventDefault();
    const at = [pointer, document.activeElement, input].find((node) => node?.isConnected && node.getBoundingClientRect && node !== document.body && node.getBoundingClientRect().width > 0);
    const { left, top, right, bottom } = at ? at.getBoundingClientRect() : {};
    // 편제표는 어느 입학생 자리인지도 알린다
    const year = input.id === "curriculumPlanInput" && typeof state !== "undefined" && state.curriculumPlanType !== "annual" ? String(state.curriculumCohortYear || "") : "";
    waiting = { n: ++count, input };
    post("open", { n: count, id: input.id, year, accept: input.accept || "", multiple: input.multiple, rect: { left, top, right, bottom } });
  }, true);
})();
