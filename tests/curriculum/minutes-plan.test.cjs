const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

// 협의록에서 찾은 줄을 편제표에 맞춰 보고 적용하는 계산(minutes-plan.js). 가짜 편제표만 쓴다.
const root = path.join(__dirname, "..", "..", "web", "curriculum");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));
const appFunction = (name) => {
  const start = app.indexOf(`function ${name}(`);
  const end = app.indexOf("\n    function ", start + 1);
  assert.ok(start >= 0 && end > start, name);
  return app.slice(start, end);
};

function context() {
  const ctx = vm.createContext({
    CURRICULUM_DETAIL_OPTIONS: ["공통", "일반선택", "진로선택", "융합선택"],
    CURRICULUM_SEMESTER_FIELDS: ["sem11", "sem12", "sem21", "sem22", "sem31", "sem32"],
    document: { getElementById: () => ({ addEventListener() {} }), querySelector: () => null, addEventListener() {} },
    escapeHtml: (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
  });
  for (const name of ["columnIndex", "columnName", "curriculumCellFill", "normalizeCurriculumDetail",
    "curriculumSelectionType", "normalizeCurriculumDivision", "normalizeCurriculumAreaName", "isSelectableDetail",
    "normalizeCurriculumPlanRow", "planSubjectKey", "sheetMergeReferenceSet", "importedPlanCoveredCells", "importedPlanCourseContexts",
    "curriculumSubjectNames", "importedPlanColumnMap", "expandCurriculumLayoutRows", "insertImportedPlanLayoutRow",
    "createCurriculumPlanRecords", "curriculumPlanFromLayout", "planRowsFromImportedLayout", "curriculumChangeAttributes"]) {
    vm.runInContext(appFunction(name), ctx);
  }
  const workbook = fs.readFileSync(path.join(root, "curriculum-workbook.js"), "utf8");
  vm.runInContext(workbook.slice(0, workbook.indexOf('document.getElementById("exportCurriculumPlan")')), ctx);
  const versions = fs.readFileSync(path.join(root, "curriculum-versions.js"), "utf8");
  vm.runInContext(versions.slice(0, versions.indexOf("function initCurriculumVersions(")), ctx);
  for (const file of ["curriculum-subject-list.js", "curriculum-choice-blocks.js", "curriculum-data.js", "curriculum-data-view.js", "curriculum-data-export.js", "curriculum-subject-actions.js", "course-checks.js", "curriculum-compliance.js", "minutes-plan.js"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    const cut = source.indexOf("\n// ---- 앱 연결");
    vm.runInContext((cut >= 0 ? source.slice(0, cut) : source).replace(/^(?:if .*)?initCurriculumSubjectActions\(\);$/m, ""), ctx);
  }
  return ctx;
}

// 가짜 편제표: 2-1 지정 문학·대수, 2-1 택2(3학점)·3-1 택1 두 묶음, 정보는 두 학기.
function layout() {
  const row = (values) => Object.assign(Array(14).fill(""), values);
  const sheet = {
    sheetName: "편제표", sourceRowOffset: 0, sourceColumnOffset: 0, rowInsertions: [], originalRowCount: 16,
    rows: [
      row({ 0: "2026학년도 신입생 3개년 교육과정 편제표" }), row({ 6: "가짜고등학교" }),
      row({ 0: "구분", 1: "교과(군)", 2: "세부과목", 4: "기준학점", 5: "운영학점", 6: "1학년", 8: "2학년", 10: "3학년", 12: "이수학점", 13: "필수이수학점" }),
      row({ 6: "1학기", 7: "2학기", 8: "1학기", 9: "2학기", 10: "1학기", 11: "2학기" }),
      row({ 0: "학교 지정 교육과정", 1: "국어", 2: "일반", 3: "문학", 4: "4", 5: "4", 8: "4", 12: "4", 13: "8" }),
      row({ 1: "수학", 2: "일반", 3: "대수", 4: "4", 5: "4", 8: "4", 12: "4", 13: "8" }),
      row({ 1: "정보", 2: "일반", 3: "정보", 4: "3", 5: "2", 6: "1", 7: "1", 12: "2" }),
      row({ 0: "학생 선택 교육과정", 1: "과학", 2: "일반", 3: "물리학", 4: "4", 5: "3", 8: "택2", 12: "6" }),
      row({ 2: "일반", 3: "생명과학", 4: "4", 5: "3", 8: "3" }), row({ 1: "사회", 2: "일반", 3: "세계사", 4: "4", 5: "3" }),
      row({ 1: "수학", 2: "진로", 3: "기하", 4: "4", 5: "3", 10: "택1", 12: "3" }), row({ 2: "융합", 3: "실용 통계", 4: "4", 5: "3", 10: "3" }),
      row({ 1: "사회", 2: "진로", 3: "경제", 4: "4", 5: "2", 10: "택1", 12: "2" }), row({ 2: "융합", 3: "여행지리", 4: "4", 5: "2", 10: "2" }),
      row({ 0: "이수학점 소계", 6: "1", 7: "1", 8: "14", 9: "0", 10: "5", 11: "0", 12: "21" }),
      row({ 0: "창의적 체험활동", 6: "3", 7: "3", 8: "3", 9: "3", 10: "3", 11: "3", 12: "18" })
    ],
    mergedRanges: ["A1:N1", "G2:N2", "A3:A4", "B3:B4", "C3:D4", "E3:E4", "F3:F4", "G3:H3", "I3:J3", "K3:L3", "M3:M4", "N3:N4", "A5:A7", "A8:A14", "I9:I10", "A15:F15", "A16:F16"],
    formulas: {}, cellFills: {}, rowHeights: {}, hiddenRows: [], columnWidths: [10, 10, 6, 24, 6, 6, 6, 6, 6, 6, 6, 6, 8, 8]
  };
  const ctx = context();
  assert.equal(ctx.ensureCurriculumPlanData(sheet), true, sheet.planDataError);
  assert.deepEqual(plain(sheet.planData.groups.map((group) => [group.fields[0], group.pick, group.members.length])), [["sem21", 2, 3], ["sem31", 1, 2], ["sem31", 1, 2]]);
  return { ctx, layouts: { 2026: sheet } };
}
const item = (values) => ({ do: "credit", year: "2026", subject: "", to_subject: "", grade: "", semester: "", to_grade: "", to_semester: "",
  credit: null, pick: null, division: "", group: "", quote: "근거", unsure: "", note: "", checked: true, ...values });
const places = (ctx, sheet, name) => plain(ctx.curriculumDataCatalog(sheet).find((entry) => entry.subject === name)?.placements.map((p) => [p.grade + p.semester, Number(p.credit)]) || null);

test("분명한 줄은 지금 값과 바뀔 값을 보이고, 보기만 해서는 편제표가 바뀌지 않는다", () => {
  const { ctx, layouts } = layout();
  const before = JSON.stringify(layouts);
  const found = ctx.minutesResolve(item({ subject: "문학", grade: "2", semester: "1", credit: 3 }), layouts);
  assert.deepEqual([found.status, found.where, found.before, found.after], ["ready", "2학년 1학기", "4학점", "3학점"]);
  assert.equal(JSON.stringify(layouts), before);
});

test("어느 입학생·묶음·학기인지 모르면 짐작하지 않고 확인할 것으로 보낸다", () => {
  const { ctx, layouts } = layout();
  const need = (values) => { const found = ctx.minutesResolve(item(values), layouts); assert.equal(found.can, undefined); return [found.status, found.need]; };
  assert.deepEqual(need({ year: "", subject: "문학", credit: 3 }), ["ask", "year"]);
  assert.deepEqual(need({ year: "2024", subject: "문학", credit: 3 }), ["ask", "year"]);
  assert.deepEqual(need({ do: "pick", grade: "3", semester: "1", pick: 2 }), ["ask", "group"]);
  assert.deepEqual(need({ subject: "정보", credit: 2 }), ["ask", ""]);
  assert.deepEqual(need({ subject: "없는과목", credit: 2 }), ["ask", ""]);
  assert.deepEqual(need({ do: "add", subject: "천문학", grade: "2", semester: "1", credit: 3, division: "지정" }), ["ask", ""]);
  assert.match(ctx.minutesResolve(item({ subject: "물리학", credit: 2 }), layouts).reason, /묶음 과목이라/);
});

test("논의 중이거나 근거 문장이 없으면 바꿀 수 있어도 확인할 것이다", () => {
  const { ctx, layouts } = layout();
  const unsure = ctx.minutesResolve(item({ do: "delete", subject: "세계사", unsure: "추후 논의" }), layouts);
  assert.deepEqual([unsure.status, unsure.can, unsure.reason], ["ask", true, "추후 논의"]);
  assert.match(ctx.minutesResolve(item({ subject: "문학", credit: 3, checked: false }), layouts).reason, /근거 문장을 협의록에서 찾지 못했어요/);
});

test("이미 같은 내용과 편제표에 자리가 없는 내용은 버리지 않고 따로 보인다", () => {
  const { ctx, layouts } = layout();
  assert.equal(ctx.minutesResolve(item({ subject: "문학", credit: 4 }), layouts).status, "info");
  assert.equal(ctx.minutesResolve(item({ do: "division", subject: "문학", division: "지정" }), layouts).status, "info");
  assert.deepEqual(plain(ctx.minutesResolve(item({ do: "other", year: "", note: "평가 비율 문구" }), layouts)), { status: "info", reason: "평가 비율 문구" });
});

test("새 선택 과목은 그 학기 묶음에 들어가고, 고른 묶음의 택 수만 바뀐다", () => {
  const { ctx, layouts } = layout();
  const added = ctx.minutesBuild(layouts[2026], item({ do: "add", subject: "화학", grade: "2", semester: "1", division: "선택" }));
  const group = added.layout.planData.groups.find((entry) => entry.fields.includes("sem21"));
  assert.equal(group.members.length, 4);
  assert.deepEqual(places(ctx, added.layout, "화학"), [["21", 3]]);
  const second = ctx.minutesGroups(layouts[2026], "3", "1")[1];
  const picked = ctx.minutesBuild(layouts[2026], item({ do: "pick", grade: "3", semester: "1", pick: 2, groupId: second.id })).layout.planData.groups;
  assert.deepEqual(plain(picked.map((entry) => entry.pick)), [2, 1, 2]);
});

test("옮기기·바꾸기·이름 고치기·빼기", () => {
  const { ctx, layouts } = layout();
  const run = (values) => ctx.minutesBuild(layouts[2026], item(values)).layout;
  assert.deepEqual(places(ctx, run({ do: "move", subject: "문학", to_grade: "2", to_semester: "2" }), "문학"), [["22", 4]]);
  const replaced = run({ do: "replace", subject: "세계사", to_subject: "사회와 문화" });
  assert.equal(places(ctx, replaced, "세계사"), null);
  assert.deepEqual(places(ctx, replaced, "사회와 문화"), [["21", 3]]);
  assert.equal(replaced.planData.groups[0].members.length, 3);
  assert.deepEqual(places(ctx, run({ do: "rename", subject: "문학", to_subject: "독서와 작문" }), "독서와 작문"), [["21", 4]]);
  assert.deepEqual(places(ctx, run({ do: "delete", subject: "정보", grade: "1", semester: "2" }), "정보"), [["11", 1]]);
  assert.equal(places(ctx, run({ do: "delete", subject: "정보" }), "정보"), null);
});

test("체크한 줄을 차례로 적용하고, 앞 줄이 자리를 비워야 되는 줄은 뒤에 다시 해 본다", () => {
  const { ctx, layouts } = layout();
  const before = JSON.stringify(layouts);
  const first = item({ do: "add", subject: "독서와 작문", grade: "2", semester: "1", credit: 4, division: "지정" });
  const result = ctx.minutesApply([item({ subject: "독서와 작문", credit: 3 }), first, item({ subject: "없는과목", credit: 1 })], layouts);
  assert.equal(result.done.length, 2);
  assert.match(result.failed[0].reason, /없어요/);
  assert.deepEqual(places(ctx, result.layouts[2026], "독서와 작문"), [["21", 3]]);
  assert.equal(JSON.stringify(layouts), before);
});

test("반영 전후 점검표에서 새로 걸리는 것과 풀리는 것을 가른다", () => {
  const { ctx } = layout();
  const report = (total, states) => ({ stats: { totalMin: total, totalMax: total }, items: Object.entries(states).map(([id, status]) => ({ id, status, note: status })) });
  const change = plain(ctx.minutesCheckChange(report(174, { a: "O", b: "확인필요", c: "확인필요" }), report(171, { a: "확인필요", b: "O", c: "확인필요" })));
  assert.deepEqual([change.before, change.after, change.added.map((x) => x.id), change.changed.length, change.fixed.map((x) => x.id)], ["174", "171", ["a"], 0, ["b"]]);
});
