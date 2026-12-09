// 2단계 결과 반영(createRecords)이 압핀 블록 배정 엑셀 모양을 읽는지(2026-12-10, 선생님 "내년에는 앞핀 안쓰고 … 같이 할거야").
// 가짜 이름(김가온·이하늘)만 쓴다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const app = fs.readFileSync(path.join(__dirname, "..", "..", "web", "curriculum", "app.js"), "utf8");
function context() {
  const from = app.indexOf("function isSelected("), to = app.indexOf("function createCurriculumPlanRecords(");
  assert.ok(from >= 0 && to > from);
  const ctx = vm.createContext({ console, state: {}, document: {} });
  vm.runInContext(app.slice(from, to), ctx);
  return ctx;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const names = (list) => plain(list.map((course) => course.name));

test("압핀 학적 포함 시트: 지금 반·번호를 쓰고, 같은 과목 두 열(같은 블록 두 분반)은 한 과목", () => {
  const ctx = context();
  const top = [null, null, null, null, "과목", null, null, null, "스포츠생활2", "스포츠생활2", "주제 탐구 독서", "심화 영어"];
  const head = ["현재학년", "현재반", "현재번호", "현재학번", "학년", "반", "번호", "성명/학점", 4, 4, 4, 4];
  const rows = [top, head, [2, 6, 4, "20604", 3, 1, 1, "김가온", "C", null, "A", "E"], [2, 8, 5, "20805", 3, 1, 2, "이하늘", null, "C", "D", null]];
  const data = ctx.createRecords(rows);
  assert.deepEqual(names(data.courses), ["스포츠생활2", "주제 탐구 독서", "심화 영어"], "학기(1학기·2학기)로 나누지 않음");
  assert.equal(data.courses[0].semesterKey, "");
  assert.deepEqual(plain(data.students.map((s) => [s.grade, s.classroom, s.number])), [["2", "6", "4"], ["2", "8", "5"]], "현재학년·현재반·현재번호");
  assert.deepEqual(names(data.students[0].selections), ["스포츠생활2", "주제 탐구 독서", "심화 영어"]);
  assert.deepEqual(names(data.students[1].selections), ["스포츠생활2", "주제 탐구 독서"], "두 번째 열(교사 2 자리)도 같은 과목");
  assert.equal(data.students[0].totalCredits, 12);
});

test("압핀 업로드용 시트(과목명·학점 빈칸)도 학생·과목을 읽음", () => {
  const ctx = context();
  const rows = [["과목명", null, null, null, "주제 탐구 독서", "심화 영어"], ["학년", "반", "번호", "성명/단위", null, null], [3, 1, 1, "김가온", "a블록", "E"], [3, 1, 2, "이하늘", "D", null]];
  const data = ctx.createRecords(rows);
  assert.deepEqual(names(data.courses), ["주제 탐구 독서", "심화 영어"]);
  assert.deepEqual(names(data.students[1].selections), ["주제 탐구 독서"]);
});

test("예전 결과표(○ 표시)는 그대로: 같은 이름 두 열 = 1·2학기", () => {
  const ctx = context();
  const rows = [[null, null, null, null, "심화 영어", "심화 영어"], ["학년", "반", "번호", "성명/학점", 4, 4], [2, 1, 1, "김가온", "○", null], [2, 1, 2, "이하늘", null, 1]];
  const data = ctx.createRecords(rows);
  assert.deepEqual(plain(data.courses.map((c) => c.semesterKey)), ["1", "2"]);
  assert.deepEqual(names(data.students[1].selections), ["심화 영어(2학기)"]);
});
