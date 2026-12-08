"use strict";
// 교육과정 자료를 이 PC(업무 데스크 data 폴더)에 자동 백업 (교육과정 C1, 2026-12-08).
// - 이 창이 자료를 저장하면(10분에 한 번까지, 창을 닫거나 숨길 때도) [파일로 백업하기]와 같은 모양을 데스크로 보낸다.
//   데스크는 하루 한 파일·최근 7일을 data/curriculum-backups 에 남긴다(desk/curbackup.py). 빈 자료는 보내지 않는다.
// - 원본 엑셀(브라우저 보관소 'curriculum-original-workbooks')은 PC 에 아직 없는 것만 한 번 보낸다.
// - 열었는데 이 브라우저 자료가 비어 있고 PC 백업이 있으면 '되살릴까요?'를 묻는다(다른 브라우저에서 열었을 때 등).
// - ⚙ 설정 → 내 자료에서 고른 백업은 주소 ?desk_restore=이름 으로 이 창이 열려 되살린다.
// 데스크가 준 화면(127.0.0.1, 토큰이 심긴 index.html)에서만 움직이고, 그 밖에서는 아무것도 하지 않는다.
(() => {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const token = document.querySelector('meta[name="desk-token"]')?.content || "";
  const local = /^(127\.0\.0\.1|localhost)$/.test(window.location.hostname);
  if (!local || !token || token.startsWith("__")) return;

  const SEND_EVERY_MS = 10 * 60 * 1000;
  const ARCHIVE_DB = "curriculum-original-workbooks";
  const ASKED_KEY = "desk-curriculum-restore-asked";
  let lastSentSavedAt = 0;
  let lastSentAt = 0;
  let sending = null;
  let ready = false;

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
  const blocked = () => typeof statePersistenceBlocked !== "undefined" && statePersistenceBlocked;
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

  // 지금 자료를 PC 로. force 면 10분 간격을 기다리지 않음(창을 닫을 때)
  function sendBackup({ force = false } = {}) {
    if (!ready || sending || blocked() || !hasWork()) return sending;
    const at = savedAt();
    if (at <= lastSentSavedAt && lastSentAt) return null;
    if (!force && Date.now() - lastSentAt < SEND_EVERY_MS) return null;
    if (typeof buildWorkspaceBackup !== "function" || typeof workspaceBackupGzip !== "function") return null;
    sending = (async () => {
      try {
        const text = JSON.stringify(buildWorkspaceBackup(), typeof stateJsonReplacer === "function" ? stateJsonReplacer : undefined);
        const packed = await workspaceBackupGzip(text);
        if (!packed) return;
        await raw("/api/curriculum/backup", await packed.arrayBuffer());
        lastSentSavedAt = at;
        lastSentAt = Date.now();
        await sendOriginals();
      } catch (error) {
        lastSentAt = Date.now();   // 데스크가 꺼져 있어도 계속 두드리지 않음
        console.warn("교육과정 PC 자동 백업 실패:", error?.message || error);
      } finally {
        sending = null;
      }
    })();
    return sending;
  }

  async function restoreFromPc(name, { confirmed }) {
    const response = await call("GET", `/api/curriculum/backup?name=${encodeURIComponent(name)}`);
    const bytes = await response.arrayBuffer();
    const file = { name: `PC 자동 백업 ${name}`, arrayBuffer: async () => bytes, text: async () => new TextDecoder().decode(bytes) };
    return restoreWorkspaceBackup(file, restoreOriginals, { confirmed });
  }

  const when = (iso) => {
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : iso;
  };

  async function start() {
    if (typeof workspaceStartupReady !== "undefined" && typeof workspaceStartupReady?.then === "function") {
      try { await workspaceStartupReady; } catch { /* 읽기 실패는 앱이 알림 */ }
    }
    ready = true;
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
    if (!hasWork() && !blocked()) {
      let alreadyAsked = false;
      try { alreadyAsked = sessionStorage.getItem(ASKED_KEY) === "1"; } catch { /* 무시 */ }
      if (!alreadyAsked) {
        try {
          const list = (await (await call("GET", "/api/curriculum/backups")).json()).backups || [];
          if (list.length && typeof restoreWorkspaceBackup === "function") {
            try { sessionStorage.setItem(ASKED_KEY, "1"); } catch { /* 무시 */ }
            const top = list[0];
            const text = `이 브라우저의 교육과정 자료가 비어 있어요.\n이 PC 에 ${when(top.created || top.at)} 자동 백업(학생 ${top.students}명)이 있어요.\n\n되살릴까요? (원본 엑셀도 함께 되살려요)`;
            const ok = typeof appConfirm === "function"
              ? await appConfirm(text, { title: "PC 백업에서 되살리기", ok: "되살리기", cancel: "빈 채로 쓰기" })
              : window.confirm(text);
            if (ok) await restoreFromPc(top.name, { confirmed: true });
          }
        } catch (error) {
          console.warn("교육과정 PC 백업 확인 실패:", error?.message || error);
        }
      }
    }
    sendBackup({ force: true });
  }

  window.setInterval(() => sendBackup(), 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sendBackup({ force: true }); });
  window.addEventListener("pagehide", () => sendBackup({ force: true }));
  // 시험에서 부르려고 밖으로(화면 동작에는 쓰지 않음)
  window.deskCurriculumBackup = { sendBackup, restoreFromPc, restoreOriginals };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
