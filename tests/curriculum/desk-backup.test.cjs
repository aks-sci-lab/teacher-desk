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
  const pc = opts.pc?.wiped ? { name: "", ...opts.pc } : opts.pc ? { name: "교육과정-20261224.json.gz", ...opts.pc } : null;
  const reply = (body) => ({ ok: true, status: 200, json: async () => body, arrayBuffer: async () => new ArrayBuffer(1), headers: { get: () => "" } });
  const ctx = { console, URL, TextEncoder, TextDecoder, state: opts.state, savedAt: opts.at,
    localStorage: storage(opts.sync ? { "desk-curriculum-pc-sync": JSON.stringify(opts.sync) } : {}), sessionStorage: storage({}),
    document: { readyState: "complete", visibilityState: "visible", addEventListener() {}, querySelector: () => ({ content: "tok" }) },
    fetch: async (url, init) => {
      if (url.endsWith("/wipe")) { log.push(`PC 지움 ${init.body}`); if (opts.wipeFails) throw new Error("꺼짐"); return reply({ version: 9 }); }
      if (init.method === "POST") { log.push("보냄"); return reply({ saved: true, version: (pc?.version || 0) + 1 }); }
      return reply({ current: pc || {}, originals: [], backups: [] });
    },
    indexedDB: { open: () => { const r = {}; setTimeout(() => r.onerror?.(), 0); return r; } },
    buildWorkspaceBackup: () => ({}), workspaceBackupGzip: async () => ({ arrayBuffer: async () => new ArrayBuffer(1) }),
    appConfirm: async (text, { ok }) => { log.push(`물음: ${ok}`); return (opts.answers || []).shift() || false; },
    clearWorkspaceBrowser: async () => { log.push("이 창 비움"); },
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

const wiped = { version: 4, saved_at: 0, wiped: true };
const full = () => emptyState({ curriculumCohorts: { 2026: PLAN } });

test("전체 초기화 뒤 빈 창은 아무것도 받지 않고, 새로 넣은 자료부터 이어서 보낸다", async () => {
  const w = await open({ pc: wiped, sync: null, at: 0, state: emptyState() });
  assert.deepEqual(w.take(), []);
  assert.equal(JSON.parse(w.ctx.localStorage.getItem("desk-curriculum-pc-sync")).version, 4);
  Object.assign(w.ctx.state, full());
  w.ctx.savedAt = 300;
  await w.focus();
  assert.deepEqual(w.take(), ["보냄"]);
});

test("초기화한 빈 창은 다른 창에서 새로 넣은 자료를 묻지 않고 받는다", async () => {
  const w = await open({ pc: { version: 5, saved_at: 900 }, sync: { version: 4, local: 0, blank: true }, at: 50, state: emptyState() });
  assert.deepEqual(w.take(), ["PC 것으로 맞춤"]);
});

test("지우기 전 자료를 든 다른 창은 말없이 다시 올리지 않고 묻는다", async () => {
  for (const [answers, wanted] of [
    [[], ["물음: 이 창도 비우기", "물음: PC 에 다시 저장"]],
    [[true], ["물음: 이 창도 비우기", "이 창 비움"]],
    [[false, true], ["물음: 이 창도 비우기", "물음: PC 에 다시 저장", "보냄"]]]) {
    for (const sync of [null, { version: 3, local: 100 }]) {
      const w = await open({ pc: wiped, sync, at: 200, state: full(), answers: [...answers] });
      assert.deepEqual(w.take(), wanted);
    }
  }
});

test("PC 사본 지우기: 지우는 동안과 뒤에는 보내지 않고, 못 지우면 다시 보통대로", async () => {
  const w = await open({ ...synced, at: 100, state: full() });
  await w.ctx.window.deskCurriculumBackup.wipe();
  w.ctx.savedAt = 500;
  await w.focus();
  assert.deepEqual(w.take(), ['PC 지움 {"confirm":"초기화"}']);
  const bad = await open({ ...synced, at: 100, state: full(), wipeFails: true });
  await assert.rejects(bad.ctx.window.deskCurriculumBackup.wipe(), /이 화면의 자료는 그대로/);
  bad.take();
  bad.ctx.savedAt = 500;
  await bad.focus();
  assert.deepEqual(bad.take(), ["보냄"]);
});

test("전체 초기화는 'PC 와 같은 판' 기록도 지운다(빈 창이 PC 자료를 이어 고치는 창으로 여겨지지 않게)", () => {
  const source = between(read("app.js"), "const WORKSPACE_RESET_KEYS =", "let workspaceResetting");
  const re = vm.runInNewContext(`${source}; WORKSPACE_RESET_KEYS`);
  assert.ok(re.test("desk-curriculum-pc-sync"));
  assert.ok(!re.test("desk-token"));
});

test("다른 창이 저장해 이 창이 옛 자료인 동안은 보내지 않고, 그 창이 이미 보낸 자료는 다시 보내지 않는다", async () => {
  const w = await open({ ...synced, at: 100, state: emptyState({ curriculumCohorts: { 2026: PLAN } }) });
  Object.assign(w.ctx, { workspaceStoreState: { active: true }, lastSavedWorkspace: "옛 기록", readWorkspaceRecord: () => "새 기록" });
  w.ctx.savedAt = 200;
  await w.focus();
  assert.deepEqual(w.take(), []);
  w.ctx.lastSavedWorkspace = "새 기록";     // 새 자료를 다시 읽음
  w.ctx.localStorage.setItem("desk-curriculum-pc-sync", JSON.stringify({ version: 4, local: 200 })); // 저쪽 창이 이미 보냄
  w.ctx.window.deskCurriculumBackup.sendBackup({ force: true });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(w.take(), []);
});
