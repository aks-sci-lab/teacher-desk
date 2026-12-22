const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

// 과목별 인원 표(학생 이름 없이 과목·인원 수·개설 학급수만 적은 수강신청 결과) 바로 올리기. 표와 숫자는 모두 가짜다.
const root = path.join(__dirname, "..", "..", "web", "curriculum");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const app = read("app.js");
const plain = (value) => JSON.parse(JSON.stringify(value));
const pick = (name) => {
  const start = app.indexOf(`function ${name}(`), end = app.indexOf("\n    function ", start + 1);
  assert.ok(start >= 0 && end > start, name);
  return app.slice(start, end);
};

function context(extra = {}) {
  const ctx = vm.createContext({ document: { getElementById: () => null }, UNASSIGNED_GROUP: "미분류", ...extra });
  for (const name of ["normalizeRomanNumerals", "normalizeGroupName", "parseAssignedGroupLabel", "applicationGroupForCourse", "aggregateRecords", "aggregateApplicationSubject", "aggregateCourseDisplayName",
    "normalizeCourses", "parseCourseGroup", "parseSemesterFromCourseName"]) vm.runInContext(pick(name), ctx);
  vm.runInContext(read("round-copy.js"), ctx);
  vm.runInContext(read("result-import.js"), ctx);
  vm.runInContext(read("result-summary.js"), ctx);
  return ctx;
}

// 묶음 하나(과목 / 인원 수 / 인원수·분반기준 / 개설 학급수 / 학급당 학생수). columns: [이름, 인원, 학급수]
const block = (columns, total = false) => [
  ["", "과목", ...columns.map((item) => item[0]), ...(total ? ["총 학급수"] : [])],
  ["", "인원 수", ...columns.map((item) => String(item[1])), ...(total ? ["7", "100"] : [])],
  ["", "인원수/분반기준", ...columns.map((item) => String(item[1] / 27.5))],
  ["", "개설 학급수", ...columns.map((item) => String(item[2]))],
  ["", "학급당 학생수", ...columns.map((item) => String(item[1] / (item[2] || 1)))]
];
function sheet(grade, { round = "3", name = `${grade}학년`, hidden = false, extra = [] } = {}) {
  return { name, ...(hidden ? { hidden } : {}), rows: [
    ["", `${grade}학년(현${grade - 1}학년) 수강신청결과(${round}차)`, "", "", "", "", "2026.9."],
    ["", "총학생수", "100", "90%(개설기준)", "22.5"], ["", "학급당 학생수", "25", "110%(분반기준)", "27.5"],
    ["", `${grade}학년 1학기`],
    ...block([["물리학", 60, 2], ["세계시민과 지리", 40, 2], ["", "", ""], ["사회와 문화", 50, 2]], true), ...block([["화학", 30, 1], ["미적분Ⅱ", 20, 1]]),
    [], ...block([["일본어", 90, 3], ["프로그래밍", 10, 1]], true),
    [], ["", `${grade}학년 2학기`],
    ...block([["여행지리", 55, 2], ["금융과 경제생활", 45, 0]]), ...extra
  ] };
}

test("두 학년 표에서 학생 수·학기·과목·인원·개설 학급수와 택n을 읽고 총학급수·계산 줄은 과목으로 보지 않는다", () => {
  const ctx = context();
  const parsed = plain(ctx.parseResultSummary([sheet(3), sheet(2), sheet(2, { name: "2학년 (10학급기준)", round: "2", hidden: true }), { name: "메모", rows: [["회의 메모"]] }], "2027학년도 결과.xlsx"));
  assert.equal(parsed.round, "3");
  assert.equal(parsed.year, "2027");
  assert.deepEqual(parsed.grades.map((item) => [item.grade, item.targetGrade, item.students, item.classes, item.courses.length]), [["1", "2", 100, 4, 9], ["2", "3", 100, 4, 9]]);
  const [first] = parsed.grades;
  assert.deepEqual(first.courses.map((course) => [course.semester, course.name, course.enrollment, course.classCount, course.group]), [
    ["1", "물리학", 60, 2, "택2"], ["1", "세계시민과 지리", 40, 2, "택2"], ["1", "사회와 문화", 50, 2, "택2"], ["1", "화학", 30, 1, "택2"], ["1", "미적분Ⅱ", 20, 1, "택2"],
    ["1", "일본어", 90, 3, "택1"], ["1", "프로그래밍", 10, 1, "택1"], ["2", "여행지리", 55, 2, "택1"], ["2", "금융과 경제생활", 45, 0, "택1"]]);
  assert.deepEqual(first.unread, []);
  assert.deepEqual(first.notes, []);
  assert.deepEqual(parsed.skipped, [{ name: "2학년 (10학급기준)", reason: "엑셀에서 숨겨 둔 시트예요" }, { name: "메모", reason: "과목별 인원 표가 아니에요" }]);
});

test("줄 이름 없는 메모 표·빈 인원은 읽지 않은 줄로 보여 주고, 나누어떨어지지 않는 인원은 알린다", () => {
  const ctx = context();
  const parsed = plain(ctx.parseResultSummary([sheet(2, { extra: [["", "", "여행지리", "금융과 경제생활"], ["", "", "55", "45"], [], ...block([["논술", "미정", 1], ["교육의 이해", 33, 1]])] })]));
  const [first] = parsed.grades;
  assert.equal(first.courses.length, 10);
  assert.deepEqual(first.unread.map((item) => [item.to - item.from, item.text, item.reason]), [
    [1, "여행지리, 금융과 경제생활", "줄 이름(과목·인원 수·개설 학급수)이 없는 줄이에요"], [0, "논술", "인원 수를 읽지 못했어요"]]);
  assert.match(first.notes[0], /교육의 이해 등 1과목.*33명.*100명/);
});

test("학생별 결과표나 다른 엑셀은 이 양식으로 보지 않고, 학년·학생 수가 없으면 까닭을 알린다", () => {
  const ctx = context();
  assert.equal(ctx.parseResultSummary([{ name: "결과", rows: [["학년", "반", "번호", "성명", "물리학"], ["1", "1", "1", "김가온", "1"]] }]), null);
  assert.equal(ctx.parseResultSummary([{ name: "과목", rows: [["과목", "교과서"], ["물리학", "가"]] }]), null);
  const bare = sheet(2);
  bare.rows[1] = [];
  assert.deepEqual(plain(ctx.parseResultSummary([bare]).skipped), [{ name: "2학년", reason: "총 학생 수를 찾지 못했어요" }]);
});

test("편제표와 이름이 다른 과목은 비슷한 이름을 찾아 주고, 편제표에만 있는 과목을 학기와 함께 알린다", () => {
  const ctx = context();
  const [first] = ctx.parseResultSummary([sheet(2)]).grades;
  const subjects = ["물리학", "세계 시민과 지리", "사회 문화", "화학", "미적분 Ⅱ", "일본어", "생명과학"].map((subject) => ({ subject, semester: "1" }))
    .concat([{ subject: "여행지리", semester: "1·2" }, { subject: "금융과 경제생활", semester: "2" }, { subject: "물리학", semester: "2" }, { subject: "공동과목", semester: "1", separate: true }]);
  const compare = plain(ctx.summaryCompare(first, subjects));
  assert.deepEqual(compare.unknown.map((item) => [item.name, item.close]), [["사회와 문화", "사회 문화"], ["프로그래밍", ""]]);
  assert.deepEqual(compare.moved, []);
  assert.deepEqual(plain(ctx.summaryCompare(first, [{ subject: "여행지리", semester: "1" }]).moved), ["여행지리: 표는 2학기, 편제표는 1학기"]);
  assert.deepEqual(compare.missing, ["생명과학(1학기)", "물리학(2학기)"]);
  assert.equal(ctx.summaryCompare(first, []), null);
});

test("반영한 표는 4단계 집계에서 학생별 결과처럼 계산되고, 0학급은 폐강·적힌 학급수는 개설이다", () => {
  const ctx = context({ getApplicationGroupSettings: () => [] });
  const [first] = ctx.parseResultSummary([sheet(2)]).grades;
  const slice = ctx.summarySlice(first, { names: { 2: "사회 문화" } });
  const { data, closures } = ctx.roundReplaceGrade(null, {}, "1", slice);
  assert.equal(ctx.roundHasResults(data), true);
  assert.equal(ctx.roundHasResults({ students: [], courses: [] }), false);
  data.courses = ctx.normalizeCourses(JSON.parse(JSON.stringify(data.courses)));   // 저장했다가 다시 연 모습
  const { reports } = ctx.aggregateRecords(data.students, data.courses, 90, 110, data.classOverrides, data.semesterAssignments, data.groupAssignments, {}, closures);
  assert.deepEqual(plain(reports.map(({ summary }) => [summary.grade, summary.students, summary.classes, summary.averageClassSize])), [["1", 100, 4, 25]]);
  const groups = reports[0].semesters.flatMap((semester) => semester.groups.map((group) => [semester.name, group.category, group.choiceCount, group.totalClasses]));
  assert.deepEqual(plain(groups), [["2학년 1학기", "택2", 2, 8], ["2학년 1학기", "택1", 1, 4], ["2학년 2학기", "택1", 1, 2]]);
  const courses = reports[0].semesters.flatMap((semester) => semester.groups.flatMap((group) => group.courses));
  assert.deepEqual(plain(courses.filter((course) => /사회|미적분|금융/.test(course.name)).map((course) => [course.name, course.enrollment, course.classCount, course.atRisk, course.closed])),
    [["사회 문화", 50, 2, false, false], ["미적분Ⅱ", 20, 1, true, false], ["금융과 경제생활", 45, 0, false, true]]);
  assert.deepEqual(plain(closures), { "1:tally-1-4": "open", "1:tally-1-6": "open", "1:tally-1-8": "closed" });
});

test("새 차수로 복사한 표는 서명이 같고, 인원이 바뀌면 달라지며, 앞 차수 학생으로 덮지 않는다", () => {
  const ctx = context();
  const [first] = ctx.parseResultSummary([sheet(2)]).grades;
  const { data, closures } = ctx.roundReplaceGrade(null, {}, "1", ctx.summarySlice(first));
  const signature = ctx.roundGradeSignature(data, closures, "1");
  const copy = plain(data);
  assert.equal(ctx.roundGradeSignature(copy, closures, "1"), signature);
  copy.courses[0].tally.enrollment += 1;
  assert.notEqual(ctx.roundGradeSignature(copy, closures, "1"), signature);
  const students = [{ grade: "1", classroom: "1", number: "1", selections: [] }, { grade: "2", classroom: "1", number: "1", selections: [] }];
  assert.deepEqual(plain(ctx.roundMigrationPlan({ 2: { students, courses: [] }, 3: data }, () => false)).map((item) => [item.round, item.grade, item.action]), [["3", "2", "copy"]]);
});
