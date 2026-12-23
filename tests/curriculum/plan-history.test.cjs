"use strict";
// 편제표 변경 이력(plan-history.js): 저절로 남기기·묶기·정리·되돌리기·어긋남 알림. 가짜 자료만.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.join(__dirname, "..", "..", "web", "curriculum");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const T0 = Date.parse("2026-12-22T01:00:00Z");
const at = (minutes) => new Date(T0 + minutes * 60000);
const GROUP_KEY = "curriculum-color-semester-groups-v3:2026";

// 표 대신 과목 줄(학년|학기|이름|학점|구분)로 편제표를 흉내 낸다.
function setup(rows = ["2|1|물리학|3|선택", "2|1|문학|4|지정"]) {
  const storage = new Map();
  const layout = (items) => ({ rows: items.map((item) => item.split("|")) });
  const ctx = vm.createContext({
    console, Blob, Response, CompressionStream, DecompressionStream, btoa, atob, setTimeout,
    localStorage: { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => storage.set(key, String(value)) },
    document: { getElementById: () => null },
    $: () => ({ value: "2026" }),
    state: { curriculumPlanType: "cohort", curriculumCohortYear: "2026", curriculumCohorts: {}, curriculumVersions: {}, curriculumImportedLayout: layout(rows),
      curriculumPlan: [], curriculumTemplateRows: [], curriculumPlanFileName: "편제표.xlsx", curriculumMutationRevision: 0, classSections: {}, timetable: {} },
    applicationRoundNumbers: () => ["1"], roundStatusData: () => ({ students: ctx.students || [] }),
    syncActiveCurriculumCohort() {}, persistState: () => true
  });
  vm.runInContext(read("workspace-store.js"), ctx);
  vm.runInContext(read("result-import.js"), ctx);
  vm.runInContext(read("curriculum-versions.js"), ctx);
  vm.runInContext(read("plan-history.js"), ctx);
  vm.runInContext(`curriculumPlanEntries = (layout) => ({ issues: [], entries: layout.rows.map(([grade, semester, subject, credit, kind]) =>
    ({ grade, semester, subject, credit: Number(credit), kind, area: "", detail: "" })) })`, ctx);
  return { ctx, storage, list: () => ctx.state.curriculumVersions["2026"] || [],
    set: (items) => { ctx.state.curriculumImportedLayout = layout(items); return ctx.planHistoryContent("2026"); },
    now: () => ctx.planHistoryContent("2026"), current: () => ctx.state.curriculumImportedLayout.rows.map((row) => row.join("|")) };
}
const A = ["2|1|물리학|3|선택", "2|1|문학|4|지정"];
const B = ["2|1|문학|4|지정"];
const C = ["2|1|문학|5|지정"];
const D = ["2|1|문학|2|지정"];

test("처음 고치면 고치기 전 모습부터 남고, 10분 안에 이어 고친 것은 한 버전으로 묶인다", async () => {
  const { ctx, list, set, now } = setup();
  const a = now(), b = set(B);
  await ctx.planHistoryRecord("2026", a, b, at(0));
  assert.deepEqual(Array.from(list(), (v) => v.reason), ["고치기 전", ""]);
  const c = set(C);
  await ctx.planHistoryRecord("2026", b, c, at(5));
  assert.equal(list().length, 2, "묶임");
  assert.equal(list()[1].plan[0].c, 5, "마지막 모습으로");
  await ctx.planHistoryRecord("2026", c, set(D), at(16));
  assert.equal(list().length, 3, "10분이 지나면 새 버전");
  assert.ok(list().every((v) => v.draft && !v.snapshot && v.packed), "압축해 둔다");
  assert.equal(ctx.curriculumComparisonVersion(), null, "변경 표시의 비교 기준에는 끼어들지 않는다");
});

test("실행취소로 원래대로 돌아오면 빈 버전을 남기지 않는다", async () => {
  const { ctx, list, set, now } = setup();
  const a = now(), b = set(B);
  await ctx.planHistoryRecord("2026", a, b, at(0));
  await ctx.planHistoryRecord("2026", b, set(A), at(1));
  assert.deepEqual(Array.from(list(), (v) => v.reason), ["고치기 전"]);
});

test("연 뒤 아무것도 안 고치면 자료를 바꾸지 않는다(두 창이 부딪히지 않게)", async () => {
  const { ctx, list } = setup();
  await ctx.planHistoryCheck();
  await ctx.planHistoryCheck();
  assert.equal(list().length, 0);
});

test("이름 붙인 버전은 정리에서 남고, 저절로 남은 버전만 줄인다", () => {
  const { ctx } = setup();
  const versions = [];
  for (let index = 0; index < 80; index++) versions.push({ id: `d${index}`, draft: true, savedAt: at(index * 60 * 12).toISOString() });
  versions.splice(1, 0, { id: "named", reason: "확정안", savedAt: at(1).toISOString() });
  const kept = ctx.planHistoryPrune(versions);
  assert.ok(kept.some((v) => v.id === "named"));
  assert.equal(kept.filter((v) => v.draft).length, 30);
  assert.deepEqual(Array.from(kept.slice(-15), (v) => v.id), versions.slice(-15).map((v) => v.id), "최근 것은 모두");
});

test("고치자마자 이름 붙여 저장해도 고치기 전 모습이 앞에 남고, 저절로 남은 같은 버전은 이름 붙인 버전이 대신한다", async () => {
  const { ctx, list, set, now } = setup();
  const a = now(), b = set(B);
  ctx.saveCurriculumDraftVersion({ reason: "확정안" });
  await ctx.planHistoryRecord("2026", a, b);
  assert.deepEqual(Array.from(list(), (v) => v.reason), ["고치기 전", "확정안"]);
  await ctx.planHistoryRecord("2026", b, set(C));
  ctx.saveCurriculumDraftVersion({ reason: "2차 확정안" });
  assert.deepEqual(Array.from(list(), (v) => v.reason), ["고치기 전", "확정안", "2차 확정안"]);
});

test("되돌리면 지금 모습과 선택 그룹도 남아 다시 돌아올 수 있다", async () => {
  const { ctx, storage, list, set, now, current } = setup();
  storage.set(GROUP_KEY, '[{"id":"g1"}]');
  await ctx.planHistoryCheck();
  set(B);
  await ctx.planHistoryCheck();
  ctx.validateApplicationGroupData = () => {};
  storage.set(GROUP_KEY, "[]");   // 과목이 빠지면서 2단계 그룹에서도 지워진 상황
  const oldId = list()[0].id;
  // 저절로 남은 첫 버전이 남긴 그룹은 그때 저장소 값
  list()[0].groups.groups = '[{"id":"g1"}]';
  const { beforeId } = await ctx.planHistoryRestore("2026", oldId);
  assert.deepEqual(Array.from(current()), A);
  assert.equal(storage.get(GROUP_KEY), '[{"id":"g1"}]', "선택 그룹도 그때 것으로");
  assert.ok(list().at(-1).rollbackOf === oldId && !list().at(-1).draft);
  const count = list().length;
  await ctx.planHistoryCheck();
  assert.equal(list().length, count, "되돌리기 자체가 또 버전을 만들지 않는다");
  await ctx.planHistoryRestore("2026", beforeId);
  assert.deepEqual(Array.from(current()), B);
  assert.equal(storage.get(GROUP_KEY), "[]");
  assert.equal(now().sig, ctx.planHistoryVersionSignature(list().at(-1)));
});

test("저장에 실패하면 편제표와 선택 그룹을 건드리지 않는다", async () => {
  const { ctx, storage, list, set, current } = setup();
  storage.set(GROUP_KEY, "[]");
  await ctx.planHistoryCheck();
  set(B);
  await ctx.planHistoryCheck();
  ctx.persistState = () => false;
  list()[0].groups = { groups: "[1]", seeded: "[]" };
  await assert.rejects(ctx.planHistoryRestore("2026", list()[0].id), /저장하지 못했습니다/);
  assert.deepEqual(Array.from(current()), B);
  assert.equal(storage.get(GROUP_KEY), "[]");
});

test("편제표를 지워도 지우기 전 모습이 남고 되돌아온다", async () => {
  const { ctx, list, current } = setup();
  await ctx.planHistoryCheck();
  ctx.state.curriculumImportedLayout = null;
  await ctx.planHistoryCheck();
  assert.equal(list().at(-1).reason, "지우기 전");
  await ctx.planHistoryRestore("2026", list().at(-1).id);
  assert.deepEqual(Array.from(current()), A);
});

test("저절로 남은 버전에 이름을 붙이면 정리되지 않는 온전한 버전이 된다", async () => {
  const { ctx, list, set } = setup();
  await ctx.planHistoryCheck();
  set(B);
  await ctx.planHistoryCheck();
  await ctx.planHistoryRename("2026", list()[0].id, "교육과정위원회 안");
  const version = list()[0];
  assert.equal(version.reason, "교육과정위원회 안");
  assert.ok(version.snapshot.layout.rows && !version.draft && !version.packed);
});

test("되돌리면 어긋나는 신청 학생·분반·시간표를 미리 알리고, 관계없는 학년은 조용하다", () => {
  const { ctx } = setup();
  ctx.students = [{ grade: "1", selections: [{ name: "화학", semesterKey: "1" }] }, { grade: "1", selections: [{ name: "물리학", semesterKey: "1" }] }];
  ctx.state.classSections = { "1": { "1:1:택1": { sectionResult: { sections: [{ courseName: "화학" }] } } } };
  ctx.state.timetable = { "1": { result: {} } };
  const entry = (g, n) => ({ g, s: "1", n, c: 3, k: "선택", a: "", t: "" });
  const lines = ctx.planHistoryImpact("2026", ctx.diffCurriculumPlans([entry("2", "화학")], []));
  assert.match(lines[0], /현 1학년 1차 신청에서 1명.*화학.*신청 결과는 그대로 남지만/);
  assert.match(lines[1], /6단계 분반 편성\(1차\)과 7단계 시간표/);
  assert.equal(ctx.planHistoryImpact("2026", ctx.diffCurriculumPlans([entry("3", "화학")], [])).length, 0);
  assert.equal(ctx.planHistoryImpact("2027", ctx.diffCurriculumPlans([entry("2", "화학")], [])).length, 0);
});

test("운영학점만 고친 것도 무엇이 바뀌었는지 보인다", () => {
  const { ctx } = setup();
  ctx.normalizeResultCourseName = (name) => String(name || "").trim();
  const plan = (opCredit) => ctx.compactCurriculumEntries(ctx.state.curriculumImportedLayout, [{ grade: "2", subject: "물리학", opCredit }]);
  const { changed } = ctx.diffCurriculumPlans(plan(3), plan(2));
  assert.deepEqual(Array.from(changed, (c) => [c.entry.n, Array.from(c.details).join()]), [["물리학", "운영학점 3 → 2"]]);
});
