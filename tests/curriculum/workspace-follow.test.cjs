// 두 창을 함께 열었을 때(web/curriculum/workspace-follow.js): 고친 것이 없는 창은 새 자료를 스스로 다시 읽고, 있으면 멈춘다. 가짜 저장소로 본다.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "../../web/curriculum");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const record = (rev) => `{"workspaceStore":{"rev":"${rev}"},"core":"{}"}`;

function open() {
  const log = [], timers = [], listeners = {};
  const box = { stored: record("r1"), db: { rev: "r2", raw: '{"workflowStep":1,"applicationMenuGrade":"1","selectedId":"s9","students":[{"id":"s9"},{"id":"s1"}]}' } };
  const ctx = vm.createContext({ console, box, log, state: { workflowStep: 8, applicationMenuGrade: "2", selectedId: "s1" },
    document: { body: {}, visibilityState: "visible", activeElement: null, dialog: null, addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); }, querySelector() { return this.dialog; } },
    workspaceStoreRead: async () => box.db, readWorkspaceRecord: () => box.stored,
    workspaceStoreBusy: () => Boolean(ctx.writing), updateWorkspaceSaveStatus: (text, failed) => log.push(failed ? `막힘: ${text}` : text),
    showAppToast: (text) => log.push(text), workspacePayload: () => ({ mine: 1 }), workspaceStoreSplit: () => ({ core: "내 모습" }), stateJsonReplacer: undefined,
    CLASS_SECTIONS_VIEW: { running: false } });
  ctx.window = { setTimeout: (fn) => timers.push(fn), clearTimeout: () => { timers.length = 0; } };
  const parse = read("workspace-store.js");
  vm.runInContext(`var workspaceStoreState = { active: true, rev: "r1", lastCore: "" }, statePersistenceBlocked = false, workspaceSaveFailed = false,
    statePersistenceTimer = null, stateRevision = 5, stateViewOnlyDirty = true, lastSavedWorkspace = box.stored, protectedStoredState = null;
    function applyStoredWorkspace(loaded) { log.push("읽음"); box.applied = loaded; statePersistenceBlocked = false; workspaceStoreState.rev = loaded.rev; stateRevision += 9; return true; }\n`
    + parse.slice(parse.indexOf("function workspaceStoreParseRecord("), parse.indexOf("// IndexedDB를 읽기 전에")) + read("workspace-follow.js"), ctx);
  const run = async () => { const fn = timers.shift(); if (fn) await fn(); };
  const other = (rev) => { box.stored = record(rev); ctx.workspaceFollowStored(box.stored); };
  return { ctx, box, log, timers, listeners, run, other };
}

test("고친 것이 없으면 새 자료를 다시 읽고 저장을 이어 간다. 보던 단계·학년·학생은 그대로", async () => {
  const w = open();
  w.other("r2");
  assert.equal(w.ctx.statePersistenceBlocked, true, "읽기 전에는 덮어쓰지 못하게 막는다");
  await w.run();
  assert.equal(w.ctx.statePersistenceBlocked, false);
  const applied = JSON.parse(w.box.applied.raw);
  assert.deepEqual([applied.workflowStep, applied.applicationMenuGrade, applied.selectedId], [8, "2", "s1"]);
  assert.equal(w.ctx.workspaceStoreState.lastCore, "내 모습", "보던 자리가 달라도 저장하지 않아 두 창이 서로를 깨우지 않는다");
  assert.equal(w.ctx.stateViewOnlyDirty, false);
  assert.ok(!w.log.some((text) => text.startsWith("막힘")));
});

test("이 창에 저장 안 한 고침이 있거나, 기다리는 동안 고치면 다시 읽지 않고 멈춘다", async () => {
  for (const dirty of [(c) => { c.statePersistenceTimer = 7; }, (c) => { c.writing = true; }]) {
    const w = open();
    dirty(w.ctx);
    w.other("r2");
    assert.equal(w.timers.length, 0);
    assert.match(w.log.at(-1), /^막힘: 다른 창에서 자료가 변경/);
  }
  const w = open();
  w.other("r2");
  w.ctx.stateRevision += 1;
  await w.run();
  assert.equal(w.box.applied, undefined);
  assert.equal(w.ctx.statePersistenceBlocked, true);
  assert.match(w.log.at(-1), /^막힘/);
});

test("팝업이 열려 있거나 글을 쓰는 중이거나 편성을 계산하는 중이면 끝난 뒤에 읽는다", async () => {
  const input = { isConnected: true };
  for (const [on, off] of [
    [(w) => { w.ctx.document.dialog = {}; }, (w) => { w.ctx.document.dialog = null; }],
    [(w) => { w.ctx.document.activeElement = input; w.listeners.input[0]({ target: input }); }, (w) => w.listeners.change[0]({ target: input })],
    [(w) => { w.ctx.CLASS_SECTIONS_VIEW.running = true; }, (w) => { w.ctx.CLASS_SECTIONS_VIEW.running = false; }]]) {
    const w = open();
    on(w);
    w.other("r2");
    await w.run();
    assert.equal(w.box.applied, undefined);
    off(w);
    await w.run();
    assert.ok(w.box.applied);
  }
});

test("작은 기록이 아직 안 온 자료를 먼저 읽었으면 기다리고, 내가 쓴 기록의 알림은 무시한다", async () => {
  const w = open();
  w.other("r2");
  w.box.db = { ...w.box.db, rev: "r3" };
  await w.run();
  assert.equal(w.box.applied, undefined);
  w.other("r3");
  await w.run();
  assert.equal(w.box.applied.rev, "r3");
  w.ctx.workspaceFollowStored(record("r3"));
  assert.equal(w.ctx.statePersistenceBlocked, false);
});

test("다른 창에서 자료를 지워 기록이 없어지면 따라 지우지 않고 멈춘다", () => {
  const w = open();
  w.ctx.workspaceFollowStored(null);
  assert.equal(w.ctx.statePersistenceBlocked, true);
  assert.equal(w.timers.length, 0);
});

test("전학년 편제표를 보고 돌아오면 [이름 붙여 저장]과 줄 더하기가 다시 켜진다(늘 새로 정함)", () => {
  const app = read("app.js");
  assert.match(app, /for \(const id of \["addCurriculumPlanRow", "openCurriculumVersionSave"\]\) \$\(`#\$\{id\}`\)\.disabled = isDerivedAnnualPlan\(\);/);
});
