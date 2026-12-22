const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// 편제표 데이터 계산 파일들을 올린 vm 과 작은 가짜 편제표(minutes-plan·closed-courses 시험이 같이 씀)
const root = path.join(__dirname, "..", "..", "..", "web", "curriculum");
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
  for (const file of ["curriculum-subject-list.js", "curriculum-choice-blocks.js", "curriculum-data.js", "curriculum-data-view.js", "curriculum-data-export.js", "curriculum-subject-actions.js", "course-checks.js", "curriculum-compliance.js", "curriculum-annual.js", "result-import.js", "minutes-plan.js", "closed-courses.js"]) {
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

module.exports = { layout, plain, root };
