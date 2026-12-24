const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");

// 확정한 폐강 과목을 내년도 전학년 편제표에서 빼는 계산(closed-courses.js). 가짜 편제표·가짜 인원만 쓴다.
const { layout, plain } = require(path.join(__dirname, "helpers", "plan-context.cjs"));

function setup() {
  const { ctx, layouts } = layout();
  const cohort = (year) => ({ fileName: `${year}.xlsx`, layout: plain(layouts[2026]), plan: ctx.planRowsFromImportedLayout(layouts[2026]) });
  const cohorts = { 2027: cohort(2027), 2026: cohort(2026), 2025: cohort(2025) };
  const build = (closed = []) => ctx.buildAnnualCurriculumLayout(ctx.annualClosedCohorts(cohorts, "2027", closed), "2027");
  return { ctx, cohorts, build };
}
const names = (ctx, sheet, term) => plain(ctx.curriculumPlanEntries(sheet).entries.filter((entry) => entry.grade + entry.semester === term).map((entry) => entry.subject));
const row = (term, name, decision, enrollment = 0) => ({ targetGrade: term[0], semester: term[1] || "", name, decision, enrollment });
const find = (items, name) => items.find((item) => item.name === name);

test("폐강 과목만 그 학년·학기에서 빠지고 입학생별 편제표는 그대로다", () => {
  const { ctx, cohorts, build } = setup();
  const before = JSON.stringify(cohorts);
  assert.deepEqual(names(ctx, build(), "21"), ["문학", "대수", "물리학", "생명과학", "세계사"]);
  const next = build([{ grade: "2", semester: "1", name: "세계사" }, { grade: "3", semester: "1", name: "기하" }]);
  assert.equal(next.annualForm, true);
  assert.deepEqual(names(ctx, next, "21"), ["문학", "대수", "물리학", "생명과학"]);
  assert.deepEqual(names(ctx, next, "31"), ["실용 통계", "경제", "여행지리"]);
  assert.ok(!next.rows.flat().some((value) => /세계사|기하/.test(value)), "행도 남지 않는다");
  assert.equal(JSON.stringify(cohorts), before);
});

test("한 학기만 폐강하면 다른 학기는 남고, 양식 데이터가 없는 편제표에서도 빠진다", () => {
  const { ctx, cohorts } = setup();
  const trimmed = ctx.annualClosedCohorts(cohorts, "2027", [{ grade: "1", semester: "2", name: "정보" }]);
  assert.deepEqual(names(ctx, { planData: trimmed[2027].layout.planData }, "11").includes("정보"), true);
  assert.deepEqual(names(ctx, { planData: trimmed[2027].layout.planData }, "12").includes("정보"), false);
  const plain2 = { 2026: { plan: [{ subject: "세계사", sem21: "3", sem22: "3" }] } };
  assert.deepEqual(plain(ctx.annualClosedCohorts(plain2, "2027", [{ grade: "2", semester: "1", name: "세 계사" }])[2026].plan), [{ subject: "세계사", sem21: "", sem22: "3" }]);
  assert.equal(plain2[2026].plan[0].sem21, "3");
});

test("같은 과목이 1·2학기에 다른 행으로 여러 과목과 함께 적혀 있어도 폐강한 학기에서 빠진다", () => {
  const { ctx, cohorts } = setup();
  const data = cohorts[2026].layout.planData;
  const base = { ...data.subjects.find((subject) => subject.name === "기하"), credits: {}, texts: {}, cross: null, note: "" };
  data.subjects.push({ ...base, id: "t1", name: "융합과학 탐구, 과학의 역사와 문화" }, { ...base, id: "t2", name: "융합과학 탐구, 과학의 역사와 문화" });
  data.groups.push({ id: "gt1", fields: ["sem21"], pick: 1, credit: 4, members: ["t1"] }, { id: "gt2", fields: ["sem22"], pick: 1, credit: 4, members: ["t2"] });
  const left = (terms) => {
    const next = ctx.annualClosedCohorts(cohorts, "2027", terms.map((semester) => ({ grade: "2", semester, name: "과학의 역사와 문화" })))[2026].layout;
    return ["21", "22"].map((term) => names(ctx, { planData: next.planData }, term).filter((name) => /융합과학|역사와/.test(name)));
  };
  assert.deepEqual(left(["1", "2"]), [["융합과학 탐구"], ["융합과학 탐구"]]);
  assert.deepEqual(left(["2"]), [["융합과학 탐구", "과학의 역사와 문화"], ["융합과학 탐구"]]);
});

test("교차집중 과목은 한 학기만 빼지 않고 까닭을 알린다", () => {
  const { ctx, cohorts } = setup();
  const data = cohorts[2026].layout.planData;
  data.subjects.push({ ...data.subjects[0], id: "x1", name: "음악, 미술", credits: { sem21: 2, sem22: 2 }, cross: ["sem21", "sem22"], note: "" });
  assert.throws(() => ctx.annualClosedCohorts(cohorts, "2027", [{ grade: "2", semester: "1", name: "미술" }]), /교차집중/);
});

test("확정한 차수의 폐강은 체크하고, 미정·신청에 없는 과목·둘 다인 과목은 확인할 것이다", () => {
  const { ctx, build } = setup();
  const decisions = ctx.closedDecisions([{ round: "1", rows: [row("21", "물리학", "open", 40), row("21", "생명과학", "closed", 4),
    row("31", "기하", "", 7), row("31", "실용통계", "open", 30), row("31", "경제", "closed", 2), row("31", "경제", "open", 20)] }]);
  const items = plain(ctx.closedItems(build(), decisions, [], "1"));
  assert.deepEqual(items.map((item) => [item.name, item.status, item.picked]), [["생명과학", "closed", true], ["세계사", "ask", false],
    ["기하", "ask", false], ["경제", "ask", false], ["여행지리", "ask", false]]);
  assert.equal(find(items, "생명과학").enrollment, 4);
  assert.match(find(items, "세계사").reason, /신청 결과에 이 과목이 없어요/);
  assert.match(find(items, "기하").reason, /정하지 않았어요/);
  assert.match(find(items, "경제").reason, /폐강과 개설이 함께/);
});

test("앞 차수에서 폐강해 다음 차수 목록에서 사라진 과목도 찾고, 다시 개설한 과목은 빼지 않는다", () => {
  const { ctx, build } = setup();
  const first = { round: "1", rows: [row("21", "세계사", "closed", 3), row("21", "생명과학", "closed", 5), row("21", "물리학", "open", 40)] };
  const second = { round: "2", rows: [row("21", "생명과학", "open", 25), row("21", "물리학", "open", 38)] };
  const items = plain(ctx.closedItems(build(), ctx.closedDecisions([first, second]), [], "2"));
  assert.deepEqual(items.map((item) => [item.name, item.status]), [["세계사", "closed"]]);
  assert.match(items[0].reason, /1차에서 폐강한 뒤 2차/);
});

test("뺐는데 이제 폐강이 아닌 과목은 다시 넣는 쪽으로 보인다", () => {
  const { ctx, build } = setup();
  const decisions = ctx.closedDecisions([{ round: "1", rows: [row("21", "세계사", "open", 30), row("21", "생명과학", "open", 30), row("21", "물리학", "open", 30)] }]);
  const items = plain(ctx.closedItems(build(), decisions, [{ grade: "2", semester: "1", name: "세계사" }], "1"));
  assert.deepEqual(items.map((item) => [item.name, item.status, item.picked, item.removed]), [["세계사", "back", false, true]]);
});

test("학기가 적히지 않은 폐강은 편제표에 한 학기뿐일 때만 그 학기로 본다", () => {
  const { ctx, build } = setup();
  const items = plain(ctx.closedItems(build(), ctx.closedDecisions([{ round: "1", rows: [row("2", "세계사", "closed", 1)] }]), [], "1"));
  assert.deepEqual([items[0].name, items[0].semester, items[0].status], ["세계사", "1", "closed"]);
});

test("남은 과목이 고를 수보다 적은 묶음을 알려 준다", () => {
  const { ctx, build } = setup();
  assert.deepEqual(plain(ctx.closedShortGroups(build())), []);
  const short = plain(ctx.closedShortGroups(build([{ grade: "2", semester: "1", name: "세계사" }, { grade: "2", semester: "1", name: "물리학" }])));
  assert.deepEqual(short.map((group) => [group.pick, group.left]), [[2, 1]]);
});

test("같은 과목이 두 학기 묶음에 한 행씩 있으면 전학년 편제표에도 두 학기 모두 남는다", () => {
  const { ctx, cohorts, build } = setup();
  const data = cohorts[2025].layout.planData;
  const source = data.subjects.find((subject) => subject.name === "기하");
  data.subjects.splice(data.subjects.indexOf(source) + 4, 0, { ...plain(source), id: "x2", credits: {}, texts: {} });
  data.groups.push({ ...plain(data.groups[1]), id: "g9", fields: ["sem32"], members: ["x2"] });
  assert.ok(names(ctx, build(), "31").includes("기하"));
  assert.ok(names(ctx, build(), "32").includes("기하"));
  const closed = build([{ grade: "3", semester: "1", name: "기하" }]);
  assert.ok(!names(ctx, closed, "31").includes("기하"));
  assert.ok(names(ctx, closed, "32").includes("기하"));
});
