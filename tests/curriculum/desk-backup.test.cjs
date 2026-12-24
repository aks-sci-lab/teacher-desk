// PC 자동 저장(web/curriculum/desk-backup.js)이 언제 보내고 언제 PC 자료로 맞추는지 — 가짜 서버·가짜 저장소
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const folder = path.join(__dirname, "../../web/curriculum");
const read = (name) => fs.readFileSync(path.join(folder, name), "utf8");
const between = (src, from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

const BLANK = { fileName: "", importedLayout: null, templateRows: [], plan: [] };
const PLAN = { ...BLANK, fileName: "fake.xlsx", plan: [{ subject: "공통국어1", opCredit: "34" }] };
const emptyState = (extra = {}) => ({ students: [], courses: [], rounds: { 1: null }, curriculumImportedLayout: null, curriculumPlan: [],
  curriculumCohorts: { 2025: BLANK }, curriculumAnnualPlans: {}, curriculumVersions: {}, applicationRosters: {}, ...extra });
const storage = (init) => {
  const map = new Map(Object.entries(init));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

// opts: state, at(이 브라우저 저장 시각), sync({version, local}|null), pc({version, saved_at}|null)
async function open(opts) {
  const log = [];
  const pc = opts.pc ? { name: "교육과정-20261224.json.gz", ...opts.pc } : null;
  const reply = (body) => ({ ok: true, status: 200, json: async () => body, arrayBuffer: async () => new ArrayBuffer(1), headers: { get: () => "" } });
  const ctx = { console, URL, TextEncoder, TextDecoder, state: opts.state, savedAt: opts.at,
    localStorage: storage(opts.sync ? { "desk-curriculum-pc-sync": JSON.stringify(opts.sync) } : {}), sessionStorage: storage({}),
    document: { readyState: "complete", visibilityState: "visible", addEventListener() {}, querySelector: () => ({ content: "tok" }) },
    fetch: async (url, init) => {
      if (init.method === "POST") { log.push("보냄"); return reply({ saved: true, version: (pc?.version || 0) + 1 }); }
      return reply({ current: pc || {}, originals: [], backups: [] });
    },
    indexedDB: { open: () => { const r = {}; setTimeout(() => r.onerror?.(), 0); return r; } },
    buildWorkspaceBackup: () => ({}), workspaceBackupGzip: async () => ({ arrayBuffer: async () => new ArrayBuffer(1) }),
    restoreWorkspaceBackup: async () => { log.push("PC 것으로 맞춤"); return true; } };
  ctx.window = { location: { hostname: "127.0.0.1", href: "http://127.0.0.1:1/curriculum/" }, setInterval() {}, addEventListener() {}, history: { replaceState() {} } };
  vm.createContext(ctx);
  vm.runInContext(between(read("round-copy.js"), "function roundGradeTally(", "function roundCopyClone(")
    + between(read("app.js"), "function workspaceHasWork(", "function backupAgeLabel(")
    + "function workspaceBrowserSavedAt() { return savedAt; }\n" + read("desk-backup.js"), ctx);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  return { ctx, log, take: () => log.splice(0), focus: async () => { await ctx.window.deskCurriculumBackup.syncWithPc(); await settle(); } };
}
const synced = { sync: { version: 3, local: 100 }, pc: { version: 3, saved_at: 100 } };

test("빈 입학년도 칩을 보는 중에도 고친 것을 PC 로 보내고, 옛 자료로 덮지 않는다", async () => {
  const w = await open({ ...synced, at: 100, state: emptyState({ curriculumCohorts: { 2025: BLANK, 2026: PLAN } }) });
  assert.deepEqual(w.take(), []);
  await w.focus();
  assert.deepEqual(w.take(), []);          // 고친 것이 없으면 가만히(파일 고르고 돌아올 때 창이 다시 열리지 않음)
  w.ctx.savedAt = 200;                     // 편제표나 학교명을 고침
  await w.focus();
  assert.deepEqual(w.take(), ["보냄"]);
});

test("하나뿐인 편제표를 지운 직후 다른 창에 갔다 와도 되살아나지 않고, 빈 자료는 보내지 않는다", async () => {
  const w = await open({ ...synced, at: 100, state: emptyState({ curriculumCohorts: { 2026: PLAN } }) });
  Object.assign(w.ctx.state, { curriculumCohorts: { 2026: BLANK } });
  w.ctx.savedAt = 200;
  await w.focus();
  assert.deepEqual(w.take(), []);
  w.ctx.state.curriculumVersions = { 2026: [{ id: "지우기 전" }] };   // 몇 초 뒤 변경 이력에 남음
  await w.focus();
  assert.deepEqual(w.take(), ["보냄"]);
});

test("빈 새 창·저장소가 비워진 창은 PC 자료를 받고, 빈 자료로 덮지 않는다", async () => {
  for (const [at, sync] of [[0, null], [50, null], [0, synced.sync], [100, synced.sync]]) {
    const w = await open({ pc: synced.pc, sync, at, state: emptyState() });
    assert.deepEqual(w.take(), ["PC 것으로 맞춤"], `${at} ${JSON.stringify(sync)}`);
    w.ctx.window.deskCurriculumBackup.sendBackup({ force: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(w.take(), []);
  }
});

test("전체 초기화는 'PC 와 같은 판' 기록도 지운다(빈 창이 PC 자료를 이어 고치는 창으로 여겨지지 않게)", () => {
  const source = between(read("app.js"), "const WORKSPACE_RESET_KEYS =", "let workspaceResetting");
  const re = vm.runInNewContext(`${source}; WORKSPACE_RESET_KEYS`);
  assert.ok(re.test("desk-curriculum-pc-sync"));
  assert.ok(!re.test("desk-token"));
});
