// 6단계: 새 편성으로 덮기 전에 묻기·되돌리기(class-sections-undo.js). 학생 자료는 합성(번호만)이다.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "../../web/curriculum");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));

let tick = 0;
const result = (assign, unassigned = []) => ({ assign, sections: [], unassigned: unassigned.map((studentKey) => ({ studentKey, courseKey: "화학" })), explain: { feasible: !unassigned.length, summary: "" }, createdAt: `t${++tick}`, issues: [] });

function load(answers = []) {
  const entries = { g1: { sectionResult: result({ a: ["화학#1"], b: ["화학#2"] }), inputStudents: { a: ["화학"] }, mode: "move", pins: {} }, g2: { pins: {} } };
  const asked = [], log = [];
  const settings = { blockPairs: { 1: [{ a: "2:A", b: "3:B" }] } };
  const ctx = vm.createContext({
    CLASS_SECTIONS_VIEW: { round: "1", group: "g1", running: false, undo: null, compare: null }, CLASS_SECTIONS_MODE_LABELS: { move: "이동", even: "고르게" },
    classSectionsEntry: (_round, key) => entries[key], classSectionsSettings: () => settings,
    classSectionsConfirm: async (text) => { asked.push(text); return answers.shift() ?? false; },
    classSectionsCurrent: () => ({ round: "1", group: { key: "g1", semester: "1", label: "2학년" }, entry: entries.g1, source: { groups: [{ key: "g1", semester: "1", label: "2학년" }, { key: "g2", semester: "1", label: "3학년" }] } }),
    classSectionsBuildInput: () => ({ groupId: "1:g1" }), classSectionsPreviousRoomNames: () => ({}), classSectionsJointTeachers: () => ({ teachers: [], departmentTeachers: null }),
    classSectionsWeekCells: () => 35, classSectionsChangedStudents: () => [], classSectionsBlockPairs: () => [], classSectionsJointIssuesFor: () => [], classSectionsPlain: (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v),
    classSectionsSaveResult: (entry, next) => { entry.sectionResult = next; entry.inputStudents = { new: [] }; },
    classSectionsSetStatus: (text) => log.push(text), classSectionsChanged: () => log.push("저장"), renderClassSections() {}
  });
  const edit = read("class-sections-edit.js");
  const view = read("class-sections-view.js");
  const cut = (from, to) => view.slice(view.indexOf(from), view.indexOf(to, view.indexOf(from)));
  vm.runInContext(edit.slice(0, edit.indexOf("\n// ---- 앱 연결 ----")) + read("class-sections-undo.js")
    + cut("async function classSectionsSolveCurrent(", "// 함께 배정한 교사") + cut("async function classSectionsSolveSemesterCurrent(", "// ---- 블록 시간 추천 ----"), ctx);
  return { ctx, entries, asked, log, settings, solve: (reply) => { ctx.classSectionsRunSolver = async () => reply; } };
}

test("한 명 고정 뒤 [자동 편성]이 미배정을 늘리면 덮기 전에 보여 주고, 그대로를 고르면 앞 편성이 남는다", async () => {
  const w = load([false]);
  const before = w.entries.g1.sectionResult;
  w.solve({ groups: [{ result: result({ a: ["화학#2"], b: [] }, ["b"]) }, { result: result({}) }], issues: [] });
  await w.ctx.classSectionsSolveSemesterCurrent();
  assert.match(w.asked[0], /미배정 학생이 지금보다 많습니다/);
  assert.match(w.asked[0], /분반이 바뀌는 학생 2명, 미배정 0명 → 1명 \(늘어남\)/);
  assert.equal(w.entries.g1.sectionResult, before);
  assert.equal(w.ctx.classSectionsUndoReady("1", "g1"), false);
  assert.equal(w.ctx.CLASS_SECTIONS_VIEW.running, false);
});

test("바꾸기를 고르면 덮고, [편성 되돌리기]로 그룹 모두·블록 쌍까지 돌아온다", async () => {
  const w = load([true]);
  const before = w.entries.g1.sectionResult;
  w.solve({ groups: [{ result: result({ a: ["화학#2"], b: ["화학#1"] }) }, { result: result({ c: ["물리#1"] }) }], issues: [],
    pairing: { pairs: [{ a: { grade: "2", letter: "C" }, b: { grade: "3", letter: "C" } }] } });
  await w.ctx.classSectionsSolveSemesterCurrent();
  assert.notEqual(w.entries.g1.sectionResult, before);
  assert.match(w.ctx.classSectionsUndoButtonHtml("1", "g1"), /편성 되돌리기/);
  w.ctx.classSectionsUndoRun();
  assert.equal(w.entries.g1.sectionResult, before);
  assert.deepEqual(plain(w.entries.g1.inputStudents), { a: ["화학"] });
  assert.equal(w.entries.g2.sectionResult, undefined);
  assert.deepEqual(plain(w.settings.blockPairs), { 1: [{ a: "2:A", b: "3:B" }] });
  assert.equal(w.ctx.classSectionsUndoButtonHtml("1", "g1"), "");
});

test("처음 편성·바뀌는 것 없음은 묻지 않고, '바뀐 학생만'은 미배정이 늘 때만 묻는다", async () => {
  const w = load([true]);
  w.solve(result({ a: ["화학#1"], b: ["화학#2"] }));
  await w.ctx.classSectionsSolveCurrent("solve");
  w.solve(result({ a: ["화학#2"], b: ["화학#2"] }));
  await w.ctx.classSectionsSolveCurrent("partial");
  assert.equal(w.asked.length, 0);
  w.solve(result({ a: ["화학#2"], b: [] }, ["b"]));
  await w.ctx.classSectionsSolveCurrent("partial");
  assert.equal(w.asked.length, 1);
  w.entries.g1.sectionResult = undefined;
  await w.ctx.classSectionsSolveCurrent("solve");
  assert.equal(w.asked.length, 1);
});

test("덮은 뒤 학생을 옮기는 등 결과를 또 고치면 되돌리기는 사라지고, 비교표에서 다시 고르면 처음 편성을 기억한다", async () => {
  const w = load([true]);
  const before = w.entries.g1.sectionResult;
  w.solve(result({ a: ["화학#2"], b: ["화학#1"] }));
  await w.ctx.classSectionsSolveCurrent("solve");
  const kept = w.ctx.classSectionsUndoTake("1", ["g1"], { keep: true });
  w.entries.g1.sectionResult = result({ a: ["화학#3"] });
  assert.equal(w.ctx.classSectionsUndoReady("1", "g1"), false);
  w.ctx.classSectionsUndoArm(kept);
  w.ctx.classSectionsUndoRun();
  assert.equal(w.entries.g1.sectionResult, before);
});

test("다른 학년에 편성이 있으면 [자동 편성]은 지금 그룹만 바꾸고, 함께 다시 할 때는 어느 학년이 바뀌는지와 고정한 학생 수를 적는다", async () => {
  const w = load([false]);
  const source = w.ctx.classSectionsCurrent().source;
  assert.equal(w.ctx.classSectionsOthersSolved("1", source.groups[0], source), false);   // 3학년은 아직 → 처음처럼 함께
  assert.equal(w.ctx.classSectionsOthersSolved("1", source.groups[1], source), true);    // 2학년 편성이 있음 → 3학년만
  const before = w.entries.g1.sectionResult;
  w.ctx.classSectionsCurrent = () => ({ round: "1", group: source.groups[1], entry: w.entries.g2, source });
  w.solve(result({ c: ["물리#1"] }));
  await w.ctx.classSectionsSolveCurrent("solve");
  assert.equal(w.asked.length, 0);
  assert.equal(w.entries.g1.sectionResult, before);
  assert.deepEqual(plain(w.entries.g2.sectionResult.assign), { c: ["물리#1"] });
  w.entries.g1.pins = { students: { a: ["화학#1"], b: [] } };
  w.solve({ groups: [{ result: result({ a: ["화학#1"], b: ["화학#1"] }) }, { result: result({ c: ["물리#1"] }) }], issues: [] });
  await w.ctx.classSectionsSolveSemesterCurrent();
  assert.match(w.asked[0], /· 2학년: 분반이 바뀌는 학생 1명, 미배정 0명 → 0명 · 고정한 학생 1명의 자리는 그대로/);
});
