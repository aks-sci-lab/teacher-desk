"use strict";
// 교육과정 자료를 이 PC(업무 데스크 data 폴더)에 자동 백업 (교육과정 C1, 2026-12-08).
// - 이 창이 자료를 저장하면(10분에 한 번까지, 창을 닫거나 숨길 때도) [파일로 백업하기]와 같은 모양을 데스크로 보낸다.
//   데스크는 하루 한 파일·최근 7일을 data/curriculum-backups 에 남긴다(desk/curbackup.py). 빈 자료는 보내지 않는다.
// - 원본 엑셀(브라우저 보관소 'curriculum-original-workbooks')은 PC 에 아직 없는 것만 한 번 보낸다.
// - 열었는데 이 브라우저 자료가 비어 있고 PC 자료가 있으면 묻지 않고 그걸로 맞춘다(C2-5, 예전 C1 은 '되살릴까요?').
// - ⚙ 설정 → 내 자료와 백업에서 고른 백업은 주소 ?desk_restore=이름 으로 이 창이 열려 되살린다.
// - 교육과정 C2-5(2026-12-09, 선생님 "그냥 합치면 안돼?"): PC 파일이 자료의 원본이다. 저장하면 몇 초 안에 PC 로 보내고,
//   열 때·다시 보일 때 PC 것이 더 새것이면(다른 창에서 고침) 그걸로 맞춘다. 그래서 웹 화면 안 칸(브라우저가 저장소를 따로 나눔)·
//   따로 창·데스크 창 어디서 열어도 같은 자료가 보인다. 두 곳에서 같이 고쳤으면 덮어쓰지 않고 "새로 불러올까요?"를 묻는다.
//   이 브라우저 저장소의 'PC 몇 번째 판과 같은지' 기록은 SYNC_KEY(localStorage)에 둔다.
// 데스크가 준 화면(127.0.0.1, 토큰이 심긴 index.html)에서만 움직이고, 그 밖에서는 아무것도 하지 않는다.
(() => {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const token = document.querySelector('meta[name="desk-token"]')?.content || "";
  const local = /^(127\.0\.0\.1|localhost)$/.test(window.location.hostname);
  if (!local || !token || token.startsWith("__")) return;

  const SEND_EVERY_MS = 3 * 1000;     // 저장 뒤 이만큼 안에 PC 로(C2-5, 예전 C1 은 10분)
  const RETRY_MS = 60 * 1000;         // 데스크가 꺼져 있을 때 다시 두드리는 간격
  const ARCHIVE_DB = "curriculum-original-workbooks";
  const SYNC_KEY = "desk-curriculum-pc-sync";             // {version: PC 판, local: 그 판과 같은 이 브라우저 저장 시각}
  const RESTORING_KEY = "desk-curriculum-pc-restoring";   // 되살리기 뒤 다시 열릴 때 '몇 번째 판으로 맞췄는지'(sessionStorage)
  let lastSentSavedAt = 0;
  let lastSentAt = 0;
  let failedAt = 0;
  let sending = null;
  let ready = false;
  let wiping = false;     // 전체 초기화 중(또는 끝나고 다시 열리기 전) → 보내지도 받지도 않음
  let conflict = false;   // 두 곳에서 같이 고침 → 묻는 동안 보내지 않음

  const headers = (extra = {}) => ({ "X-Desk-Token": token, ...extra });
  async function call(method, path, body, extra) {
    const response = await fetch(path, { method, headers: headers(extra), body, cache: "no-store" });
    if (!response.ok) {
      let message = `${response.status}`;
      try { message = (await response.json())?.error || message; } catch { /* 글자 아님 */ }
      throw new Error(message);
    }
    return response;
  }
  const raw = (path, bytes, meta = {}) => call("POST", path, bytes,
    { "Content-Type": "application/octet-stream", "X-Desk-Meta": encodeURIComponent(JSON.stringify(meta)) });

  const savedAt = () => (typeof workspaceBrowserSavedAt === "function" ? workspaceBrowserSavedAt() : 0);
  const readSync = () => { try { const v = JSON.parse(localStorage.getItem(SYNC_KEY) || "null"); return v && Number.isInteger(v.version) ? v : null; } catch { return null; } };
  const writeSync = (version, local, extra = {}) => { try { localStorage.setItem(SYNC_KEY, JSON.stringify({ version, local, ...extra })); } catch { /* 저장 못 하면 다음에 다시 견줌 */ } };
  const pcList = async () => (await call("GET", "/api/curriculum/backups")).json();
  // 다른 창이 방금 저장해 이 창의 자료가 옛것인 짧은 동안(app.js 가 다시 읽기 전)도 보내지 않는다.
  const behind = () => typeof workspaceStoreState !== "undefined" && workspaceStoreState.active && readWorkspaceRecord() !== lastSavedWorkspace;
  const blocked = () => (typeof statePersistenceBlocked !== "undefined" && statePersistenceBlocked) || behind();
  // 같은 브라우저의 두 창이 같은 자료를 함께 보내 서로 '두 곳에서 바뀜'으로 보지 않게 한 창씩 PC 와 주고받는다.
  const oneWindow = (work) => (typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request("desk-curriculum-pc", work) : work());
  const hasWork = () => typeof workspaceHasWork === "function" && workspaceHasWork();

  // 원본 보관소(앱과 같은 이름·판 번호·표 이름 — 없을 때 열면 앱과 똑같이 만든다)
  function archiveDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(ARCHIVE_DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("archives");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("원본 보관소를 열지 못했습니다."));
    });
  }
  async function archiveRun(mode, work) {
    const db = await archiveDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("archives", mode);
        const result = work(tx.objectStore("archives"));
        tx.oncomplete = () => resolve(result.value);
        tx.onerror = tx.onabort = () => reject(new Error("원본 보관소를 읽거나 쓰지 못했습니다."));
      });
    } finally { db.close(); }
  }
  const archiveKeys = () => archiveRun("readonly", (store) => {
    const out = {}; const request = store.getAllKeys();
    request.onsuccess = () => { out.value = request.result.map(String); };
    return out;
  });
  const archiveGet = (key) => archiveRun("readonly", (store) => {
    const out = {}; const request = store.get(key);
    request.onsuccess = () => { out.value = request.result; };
    return out;
  });
  const archivePut = (key, value) => archiveRun("readwrite", (store) => { store.put(value, key); return {}; });

  async function sendOriginals() {
    const onPc = new Set((await (await call("GET", "/api/curriculum/backups")).json()).originals || []);
    for (const key of await archiveKeys()) {
      if (onPc.has(key) || !/^(?:[a-z]+:)?[0-9A-Za-z-]{8,64}$/.test(key)) continue;
      const value = await archiveGet(key);
      if (value === undefined || value === null) continue;
      const binary = value instanceof ArrayBuffer || ArrayBuffer.isView(value);
      const bytes = binary ? value : new TextEncoder().encode(JSON.stringify(value));
      await raw("/api/curriculum/original", bytes, { key, kind: binary ? "bytes" : "json" });
    }
  }

  async function restoreOriginals() {
    const list = (await (await call("GET", "/api/curriculum/backups")).json()).originals || [];
    const have = new Set(await archiveKeys());
    for (const key of list) {
      if (have.has(key)) continue;
      const response = await call("GET", `/api/curriculum/original?key=${encodeURIComponent(key)}`);
      const kind = response.headers.get("X-Desk-Kind");
      const value = kind === "json" ? await response.json() : await response.arrayBuffer();
      await archivePut(key, value);
    }
  }

  // 지금 자료를 PC 로. force 면 간격을 기다리지 않음(창을 닫을 때). overwrite 면 다른 곳의 새 판을 알고도 덮음(선생님이 고름)
  function sendBackup({ force = false, overwrite = null } = {}) {
    if (!ready || wiping || sending || blocked() || !hasWork() || (conflict && overwrite === null)) return sending;
    const at = savedAt();
    if (at <= lastSentSavedAt && lastSentAt) return null;
    if (!force && failedAt && Date.now() - failedAt < RETRY_MS) return null;
    if (!force && Date.now() - lastSentAt < SEND_EVERY_MS) return null;
    if (typeof buildWorkspaceBackup !== "function" || typeof workspaceBackupGzip !== "function") return null;
    sending = oneWindow(async () => {
      try {
        // 차례를 기다리는 동안 다른 창이 이 자료를 이미 보냈으면 다시 보내지 않는다.
        if (blocked()) return;
        if (overwrite === null && readSync()?.local === at) { lastSentSavedAt = at; lastSentAt = Date.now(); return; }
        const text = JSON.stringify(buildWorkspaceBackup(), typeof stateJsonReplacer === "function" ? stateJsonReplacer : undefined);
        const packed = await workspaceBackupGzip(text);
        if (!packed) return;
        const base = overwrite !== null ? overwrite : (readSync()?.version ?? 0);
        const response = await fetch("/api/curriculum/backup", { method: "POST", cache: "no-store", body: await packed.arrayBuffer(),
          headers: headers({ "Content-Type": "application/octet-stream", "X-Desk-Meta": encodeURIComponent(JSON.stringify({ saved_at: at, base })) }) });
        const result = await response.json().catch(() => ({}));
        if (response.status === 409) { lastSentAt = Date.now(); askConflict(result.current); return; }
        if (!response.ok) throw new Error(result?.error || String(response.status));
        lastSentSavedAt = at;
        lastSentAt = Date.now();
        failedAt = 0;
        conflict = false;
        if (Number.isInteger(result.version)) writeSync(result.version, at);
        await sendOriginals();
      } catch (error) {
        lastSentAt = failedAt = Date.now();   // 데스크가 꺼져 있어도 계속 두드리지 않음
        console.warn("교육과정 PC 저장 실패:", error?.message || error);
      } finally {
        sending = null;
      }
    });
    return sending;
  }

  // 두 곳에서 같이 고침: 이 화면 것을 버리고 PC(다른 곳) 것을 불러올지, 이 화면 것으로 덮을지 묻는다
  async function askConflict(current) {
    if (conflict) return;
    if (current?.wiped) { await askWiped(current); return; }
    conflict = true;
    const text = "다른 곳(다른 창)에서 교육과정 자료를 더 새로 저장했어요.\n\n[새로 불러오기]를 누르면 그 자료로 바꿔요(이 화면에서 고친 것은 버려요).\n[이 화면 것 남기기]를 누르면 이 화면 자료로 PC 자료를 덮어요.";
    const reload = typeof appConfirm === "function"
      ? await appConfirm(text, { title: "교육과정 자료가 두 곳에서 바뀌었어요", ok: "새로 불러오기", cancel: "이 화면 것 남기기" })
      : window.confirm(text); // native-dialog-ok: 앱 확인 창이 없는 시험의 대체 길
    if (reload && current?.name) {
      await restoreFromPc(current.name, { confirmed: true, version: current.version });
      return;
    }
    lastSentSavedAt = 0;
    await sendBackup({ force: true, overwrite: current?.version ?? 0 });
  }

  // 다른 창에서 [전체 초기화]로 PC 자료를 지웠는데 이 창에는 옛 자료가 남음: 말없이 다시 올리지 않고 묻는다.
  // 두 번 다 답하지 않으면(Esc) 아무것도 하지 않고, 이 창을 다시 열 때 또 묻는다.
  async function askWiped(current) {
    if (conflict || typeof appConfirm !== "function") return;
    conflict = true;
    if (await appConfirm("다른 창에서 [전체 초기화]로 교육과정 자료를 모두 지웠어요.\n이 창에는 지우기 전 자료가 남아 있어요. 이 창도 비울까요?",
      { title: "다른 창에서 전체 초기화했어요", ok: "이 창도 비우기", cancel: "아니요", danger: true })) {
      await clearWorkspaceBrowser();
      return;
    }
    if (!await appConfirm("그럼 이 창의 자료를 남겨서 PC 에 다시 저장할까요?\n[나중에]를 누르면 저장하지 않고, 이 창을 다시 열 때 또 물어요.",
      { title: "이 창의 자료 남기기", ok: "PC 에 다시 저장", cancel: "나중에" })) return;
    lastSentSavedAt = 0;
    await sendBackup({ force: true, overwrite: current.version });
  }

  // [전체 초기화](app.js resetWorkspaceAll): PC 사본을 먼저 지운다. 못 지우면 오류를 내고, 그때 이 브라우저 자료는 그대로다.
  async function wipe() {
    wiping = true;
    try {
      if (sending) await sending;
      await call("POST", "/api/curriculum/wipe", JSON.stringify({ confirm: "초기화" }), { "Content-Type": "application/json" });
    } catch (error) {
      wiping = false;
      throw new Error(`PC 에 저장된 자료를 지우지 못해 멈췄습니다. 이 화면의 자료는 그대로입니다. (${error?.message || error})`);
    }
  }

  // PC 와 이 브라우저 견주기(열 때·다시 보일 때): 더 새 쪽으로 맞춘다
  async function syncWithPc({ opening = false } = {}) {
    if (wiping || sending || conflict || blocked()) return;
    let list, sync;
    try { [list, sync] = await oneWindow(async () => { const now = await pcList(); return [now, readSync()]; }); } catch (error) { console.warn("교육과정 PC 자료 확인 실패:", error?.message || error); return; }
    if (wiping || sending || blocked()) return;
    const cur = list.current && list.current.name ? list.current : null;
    const local = savedAt();
    const work = hasWork();
    if (list.current?.wiped) {
      // 지운 뒤의 빈 창: 이제부터 넣는 자료는 이 판에 이어서 보낸다. blank: 아직 넣은 것이 없어, 다른 창에서 새로 넣으면 묻지 않고 그걸로 맞춤
      if (!work) writeSync(list.current.version, local, { blank: true });
      else if (!sync || sync.version < list.current.version) await askWiped(list.current);
      else if (local > sync.local) sendBackup({ force: true });
      return;
    }
    if (!cur) { if (work) sendBackup({ force: true }); return; }
    // 빈 창: PC 자료를 받는다(이 창은 빈 자료를 보내지 않음). 단, PC 와 맞춘 뒤 이 창에서 고친 것이 있으면 일부러 비운 것이므로
    // PC 의 옛 자료로 되살리지 않는다(지운 편제표는 몇 초 뒤 변경 이력에 남고, 그때 이력과 함께 PC 로 간다).
    if (!work && !(sync && !sync.blank && local > sync.local)) {
      if (!opening && !sync) return;
      await restoreFromPc(cur.name, { confirmed: true, version: cur.version, quiet: true });
      return;
    }
    if (!sync) {
      // 처음(예전 C1 백업만 있거나 이 저장소를 처음 씀): 저장 시각이 더 새 쪽
      if (cur.saved_at > local) await restoreFromPc(cur.name, { confirmed: true, version: cur.version, quiet: true });
      else sendBackup({ force: true, overwrite: cur.version });
      return;
    }
    const pcChanged = cur.version > sync.version;
    const localChanged = local > sync.local;
    if (pcChanged && !localChanged) await restoreFromPc(cur.name, { confirmed: true, version: cur.version, quiet: true });
    else if (pcChanged && localChanged) askConflict(cur);
    else if (localChanged) sendBackup({ force: true });
  }

  async function restoreFromPc(name, { confirmed, version = null, quiet = false }) {
    // 되살리면 창이 다시 열림 → 다시 열린 창이 '이 판과 같음'을 적도록 남김. quiet: PC 와 맞추기(묻지 않고, 알림만)
    try { sessionStorage.setItem(RESTORING_KEY, JSON.stringify({ version: version ?? readSync()?.version ?? 0, quiet })); } catch { /* 무시 */ }
    const response = await call("GET", `/api/curriculum/backup?name=${encodeURIComponent(name)}`);
    const bytes = await response.arrayBuffer();
    if (wiping) return false;
    const file = { name: `PC 자동 백업 ${name}`, fromPc: true, arrayBuffer: async () => bytes, text: async () => new TextDecoder().decode(bytes) };
    const done = await restoreWorkspaceBackup(file, restoreOriginals, { confirmed });
    if (!done) { try { sessionStorage.removeItem(RESTORING_KEY); } catch { /* 무시 */ } }
    return done;
  }

  async function start() {
    if (typeof workspaceStartupReady !== "undefined" && typeof workspaceStartupReady?.then === "function") {
      try { await workspaceStartupReady; } catch { /* 읽기 실패는 앱이 알림 */ }
    }
    ready = true;
    // PC 자료로 맞춘 뒤 다시 열림: 지금 이 브라우저 자료 = 그 판
    let restored = null;
    try { restored = JSON.parse(sessionStorage.getItem(RESTORING_KEY) || "null"); sessionStorage.removeItem(RESTORING_KEY); } catch { /* 무시 */ }
    if (restored && Number.isInteger(restored.version)) {
      writeSync(restored.version, savedAt());
      lastSentSavedAt = savedAt();
      lastSentAt = Date.now();
      if (restored.quiet && typeof showAppToast === "function") showAppToast("이 PC 에 저장된 최신 교육과정 자료로 맞췄어요.");
      return;
    }
    const url = new URL(window.location.href);
    const asked = url.searchParams.get("desk_restore");
    if (asked) {
      url.searchParams.delete("desk_restore");
      window.history.replaceState(null, "", url.href);
      try { await restoreFromPc(asked, { confirmed: false }); } catch (error) {
        if (typeof showAppToast === "function") showAppToast(`PC 백업을 되살리지 못했습니다: ${error.message}`, "error");
      }
      return;
    }
    await syncWithPc({ opening: true });
  }

  window.setInterval(() => sendBackup(), SEND_EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") sendBackup({ force: true });
    else if (ready) syncWithPc();
  });
  window.addEventListener("focus", () => { if (ready && document.visibilityState === "visible") syncWithPc(); });
  window.addEventListener("pagehide", () => sendBackup({ force: true }));
  // 시험에서 부르려고 밖으로(화면 동작에는 쓰지 않음)
  // 맨 위 백업 표시: 저장할 때마다 이 PC 에 남으므로 '백업 없음' 경고 대신 이 글을 보인다(app.js renderBackupStatus)
  const label = (box) => {
    box.textContent = "이 PC에 저절로 백업";
    box.classList.toggle("is-stale", false);
    box.title = "저장할 때마다 이 PC에 남고, 날마다 한 개씩 최근 7일을 둡니다(업무 데스크 설정 → 내 자료와 백업).";
  };
  window.deskCurriculumBackup = { label, sendBackup, restoreFromPc, restoreOriginals, syncWithPc, wipe };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
