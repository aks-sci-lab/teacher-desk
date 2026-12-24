// 올해 파일 올리기(yearfile-import.js): 선생님 엑셀과 같은 모양의 가짜 시트로 시험. 이름은 가짜(김가온·이하늘).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const Y = require(path.join(__dirname, "..", "..", "web", "curriculum", "yearfile-import.js"));

// 블록 배정(학적 포함): 머리 두 줄, 같은 과목 두 열 = 구분 1·2
function blockSheet() {
  const top = [null, null, null, null, "과목", null, null, null, "스포츠생활2", "스포츠생활2", "주제 탐구 독서", "심화 영어", "융합과학 탐구(2학기)"];
  const head = ["현재학년", "현재반", "현재번호", "현재학번", "학년", "반", "번호", "성명/학점", 4, 4, 4, 4, 4];
  const rows = [top, head,
    [2, 6, 4, "20604", 3, 1, 1, "김가온", "C", null, "A", "E", null],
    [2, 8, 5, "20805", 3, 1, 2, "이하늘", null, "C", "D", null, "B"],
    [2, 1, 1, "20101", 3, 2, 1, "박나래", "c블록", null, null, "A", "A"],
    [null, null, null, null, null, null, null, null, null, null, null, null, null]];
  return { name: "학생과목선택(학적포함)", rows };
}

test("블록 배정 파일: 학생·과목·블록·구분, 내년 반 배정표", () => {
  const upload = { name: "압핀업로드용", rows: [["과목", null, null, null, "스포츠생활2"], ["학년", "반", "번호", "성명/학점", 4], [3, 1, 1, "김가온", "C"]] };
  const read = Y.yearfileReadBlocks([upload, blockSheet()]);
  assert.equal(read.withCurrent, true, "학적 포함 시트를 먼저");
  assert.equal(read.semester, "2");
  assert.equal(read.students.length, 3);
  assert.deepEqual(read.students[0].picks, [{ course: "스포츠생활2", block: "C", slot: 1 }, { course: "주제 탐구 독서", block: "A", slot: 1 }, { course: "심화 영어", block: "E", slot: 1 }]);
  assert.deepEqual(read.students[1].picks[0], { course: "스포츠생활2", block: "C", slot: 2 }, "두 번째 열 = 구분 2(교사 2)");
  assert.equal(read.students[2].picks[0].block, "C", "'c블록'도 읽음");
  assert.deepEqual(read.courses.find((c) => c.name === "스포츠생활2"), { name: "스포츠생활2", slots: 2, credits: 4 });
  assert.ok(read.issues.some((i) => i.type === "clash"), "한 학생이 같은 블록 두 과목");
  const sec = read.sections.find((s) => s.course === "스포츠생활2" && s.block === "C" && s.slot === 1);
  assert.equal(sec.size, 2);
  assert.deepEqual(Y.yearfileClassMap(read)["2-6-4"], { classroom: "1", number: 1 });
  // 업로드용 시트만 있어도 읽힘(현재 반 없음 → 배정표는 비어 있음)
  const only = Y.yearfileReadBlocks([upload]);
  assert.equal(only.withCurrent, false);
  assert.equal(only.students[0].picks[0].block, "C");
  assert.deepEqual(Y.yearfileClassMap(only), {});
});

test("반 편성 결과 파일: 성별·현재/새 반·성적·선택과목·분리/합반", () => {
  const result = { name: "① 전체편성결과", rows: [["① 전체 편성 결과"], ["설명"],
    ["고유번호", "성명", "성별", "현재학급(2학년)", "현재번호", "신학급(3학년)", "신번호", "전체평균", "성적구간", "국어(문학)", "수학(대수)", "영어Ⅰ", "화법과 언어", "기하"],
    ["20101", "김가온", "여", "2-1", 1, "3-2", 2, 88.5, "상", 93.4, 97.4, 81.8, "○", ""],
    ["20102", "이하늘", "남", "2-1", 2, "3-11", 3, 61.1, "하", 60, 49.2, 55.2, "", "○"]] };
  const pairs = { name: "④ 필수조건검증", rows: [["④"], [], ["No", "구분", "학생A", "학번A", "A반", "학생B", "학번B", "B반", "결과"],
    [1, "분리", "김가온", "20101", "3-2", "이하늘", "20102", "3-11", "충족"], [2, "합반", "가", "20103", "3-1", "나", "20104", "3-1", "충족"]] };
  const read = Y.yearfileReadHomeroom([result, pairs]);
  assert.equal(read.students.length, 2);
  const a = read.students[0];
  assert.equal(a.gender, "F");
  assert.deepEqual(a.current, { grade: "2", classroom: "1", number: "1" });
  assert.deepEqual(a.next, { grade: "3", classroom: "2", number: "2" });
  assert.equal(a.score, 88.5);
  assert.equal(a.tier, 0);
  assert.deepEqual(a.subjects, { ko: 93.4, ma: 97.4, en: 81.8 });
  assert.deepEqual(a.courses, ["화법과 언어"]);
  assert.deepEqual(read.students[1].courses, ["기하"]);
  assert.deepEqual(read.separate, [["20101", "20102"]]);
  assert.deepEqual(read.together, [["20103", "20104"]]);
});

test("블록 시간표 파일: 블록별 요일·교시, 창체, 하루 두 번 경고", () => {
  const sheet = { name: "① 블록시간표", rows: [["①"], ["전제"], [],
    ["요일", "1교시", "2교시", "3교시", "4교시", "5교시", "6교시", "7교시"],
    ["월", "F블록", "C블록", "G블록", "D블록", "A블록", null, null],
    ["화", "E블록", "A블록", "B블록", "G블록", "F블록", null, null],
    ["금", "G블록", "F블록", "E블록", "D블록", "C블록", "B블록", "창체"],
    ["블록별 주당 시수", "A: 4"]] };
  const read = Y.yearfileReadTimetable([{ name: "② 학급별시간표", rows: [["요일", "1교시"], ["월", "이동(F)"]] }, sheet]);
  assert.deepEqual(read.blocks.A, ["월5", "화2"]);
  assert.deepEqual(read.blocks.G, ["월3", "화4", "금1"]);
  assert.deepEqual(read.creative, ["금7"]);
  assert.equal(read.issues.length, 0);
  const twice = Y.yearfileReadTimetable([{ name: "t", rows: [["요일", "1교시", "2교시"], ["월", "A블록", "A블록"]] }]);
  assert.ok(twice.issues.some((i) => i.type === "twice"));
});

test("여러 파일을 순서와 상관없이 종류별로", () => {
  const all = Y.yearfileReadAll([
    { name: "시간표.xlsx", sheets: [{ name: "x", rows: [["요일", "1교시"], ["월", "A블록"]] }] },
    { name: "블록.xlsx", sheets: [blockSheet()] },
    { name: "모름.xlsx", sheets: [{ name: "x", rows: [["아무것"]] }] },
  ]);
  assert.equal(all.blocks.length, 1);
  assert.deepEqual(all.timetable.blocks, { A: ["월1"] });
  assert.deepEqual(all.unknown, ["모름.xlsx"]);
  assert.equal(all.homeroom, null);
});

test("6단계에 넣을 모양: 학번 열쇠·배정표·학급 편성 자료(이름 없음)·블록 시간", () => {
  assert.equal(Y.yearfileKeyFromId("20312"), "2-3-12");
  assert.equal(Y.yearfileKeyFromId("abc"), "");
  const homeroom = { students: [
    { name: "김가온", gender: "F", current: { grade: "2", classroom: "01", number: "1" }, next: { grade: "3", classroom: "2", number: "2" }, score: 88.5, tier: 0, subjects: { ko: 90 }, courses: ["기하"] },
    { name: "이하늘", gender: "M", current: { grade: "2", classroom: "1", number: "2" }, next: { grade: "3", classroom: "11", number: "3" }, score: 61, tier: 2, subjects: {}, courses: [] }],
    separate: [["20101", "20102"], ["20101", "29999"]], together: [] };
  assert.deepEqual(Y.yearfileClassMapFromHomeroom(homeroom), { "2-1-1": { classroom: "2", number: 2 }, "2-1-2": { classroom: "11", number: 3 } });
  const data = Y.yearfileHomeroomData(homeroom, "결과.xlsx");
  assert.equal(data.grade, "2");
  assert.equal(data.students.length, 2);
  assert.ok(!JSON.stringify(data).includes("김가온"), "이름은 저장하지 않음");
  assert.deepEqual(data.separate, [["2-1-1", "2-1-2"]], "맞추지 못한 학번 쌍은 뺌");
  assert.ok(data.issues.length === 1);
  // 6단계 칸은 소문자 글자로 찾는다(대문자로 넣으면 칸에 안 보이고 겹침 검사에만 쓰였음)
  assert.deepEqual(Y.yearfileBlockTimes({ blocks: { B: ["월2"], A: ["월5", "화2"] } }), { a: "월5,화2", b: "월2" });
});

test("블록 배정 파일 → 6단계 분반·학생 고정(같은 블록 두 분반 = 순번대로)", () => {
  const read = Y.yearfileReadBlocks([blockSheet()]);
  const result = {
    blocks: [{ id: "b1", letter: "A" }, { id: "b3", letter: "C" }, { id: "b4", letter: "D" }, { id: "b5", letter: "E" }],
    sections: [
      { id: "s1", courseName: "스포츠생활2", ord: 1 }, { id: "s2", courseName: "스포츠생활2", ord: 2 },
      { id: "s3", courseName: "주제 탐구 독서", ord: 1 }, { id: "s4", courseName: "주제 탐구 독서", ord: 2 },
      { id: "s5", courseName: "심화 영어", ord: 1 }, { id: "s6", courseName: "심화 영어", ord: 2 }] };
  const pins = Y.yearfilePins(read, result);
  assert.deepEqual(pins.sections, { s1: "b3", s2: "b3", s3: "b1", s4: "b4", s5: "b1", s6: "b5" });
  assert.deepEqual(pins.students["2-6-4"], ["s1", "s3", "s6"]);
  assert.deepEqual(pins.students["2-8-5"], ["s2", "s4"], "구분 2 = 그 블록 두 번째 분반");
  assert.ok(pins.problems.some((p) => p.includes("융합과학")), "6단계에 없는 과목은 알려 줌");
  // 분반 수가 다르면 그 과목은 넘김
  const fewer = Y.yearfilePins(read, { blocks: result.blocks, sections: result.sections.filter((s) => s.id !== "s6") });
  assert.ok(fewer.problems.some((p) => p.startsWith("심화 영어")));
  assert.ok(!("s5" in fewer.sections));
  // 블록이 모자라면 알려 줌
  const noE = Y.yearfilePins(read, { blocks: result.blocks.filter((b) => b.letter !== "E"), sections: result.sections });
  assert.ok(noE.problems.some((p) => p.includes("E블록이 없습니다")));
});
