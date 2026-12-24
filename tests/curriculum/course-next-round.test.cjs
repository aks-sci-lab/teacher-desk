// 웹 수강신청 다음 차수(web/curriculum/desk-course.js): 그 신청의 학년·과목 목록에 있는 폐강만 보낸다. 자료는 합성이다.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../../web/curriculum/desk-course.js"), "utf8");
const cut = source.slice(source.indexOf("  function closedSubjects("), source.indexOf("  let retakeProblem"));

test("다른 학년의 폐강과 앞 차수에서 이미 뺀 과목은 보내지 않고, 같은 이름은 폐강한 학년만 보낸다", () => {
  const course = (column, subject, name = subject) => ({ column, name, applicationSubject: subject ? { subject } : undefined });
  const state = { rounds: { 2: { courses: [course("a1", "화학"), course("a2", "세계사"), course("b1", "화학"), course("b2", "", "여행지리(3학년)"), course("b3", "기하")] } },
    roundClosures: { 2: { "1:a1": "closed", "1:a2": "closed", "2:b1": "open", "2:b2": "closed", "2:b3": "closed", "2:없음": "closed" } } };
  const ctx = vm.createContext({ state });
  vm.runInContext(cut, ctx);
  const closed = (subjects) => JSON.parse(JSON.stringify(ctx.closedSubjects({ round: 2, subjects })));
  assert.deepEqual(closed({ 2: ["화학", "물리학"] }), { 2: ["화학"] }, "세계사는 1차에서 이미 뺌");
  assert.deepEqual(closed({ 3: ["화학", "여행지리", "기하"] }), { 3: ["여행지리", "기하"] }, "3학년 화학은 열려 있음");
  assert.deepEqual(closed({ 2: ["화학"], 3: ["화학", "기하"] }), { 2: ["화학"], 3: ["기하"] });
  assert.deepEqual(closed({ 2: ["물리학"] }), {});
});
