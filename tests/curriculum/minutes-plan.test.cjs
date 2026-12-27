const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");

// 협의록에서 찾은 줄을 편제표에 맞춰 보고 적용하는 계산(minutes-plan.js). 가짜 편제표만 쓴다.
const { layout, plain } = require(path.join(__dirname, "helpers", "plan-context.cjs"));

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
  // 묶음 칸에 '지금 들어 있는 묶음'이 적혀 와도 옮긴다(점검 102)
  assert.deepEqual(places(ctx, run({ do: "move", subject: "물리학", grade: "2", semester: "1", to_grade: "2", to_semester: "2", group: "2-1 택2" }), "물리학"), [["22", 3]]);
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
