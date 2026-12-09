// 새 학년 학급 편성 계산(homeroom-assign.js, G1): 꼭 지킬 것·고르게·불가능 알림·같은 씨앗 같은 답·번호 매기기.
// 모든 학생 자료는 합성(가명·무작위 점수)이다. 실제 명렬·성적은 넣지 않는다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const file = path.join(__dirname, "..", "..", "web", "curriculum", "homeroom-assign.js");
const H = require(file);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 엑셀 결과와 같은 크기: 307명·11반, 선택과목 18개 중 6개 + 학급 단위 과목 하나, 분리 43쌍·합반 3쌍.
function fake({ n = 307, rooms = 11, seed = 1, pairs = 43, together = 3, unit = true } = {}) {
  const random = rng(seed);
  const courses = Array.from({ length: 18 }, (_, k) => `과목${k + 1}`);
  const weights = courses.map(() => 0.2 + random() * 1.5);
  const students = [];
  for (let i = 0; i < n; i += 1) {
    const pick = new Set();
    while (pick.size < 6) {
      let x = random() * weights.reduce((a, b) => a + b, 0);
      let k = 0;
      while (x > weights[k]) { x -= weights[k]; k += 1; }
      pick.add(courses[k]);
    }
    const base = 40 + random() * 55;
    const old = 1 + (i % rooms);
    students.push({ key: String(20000 + old * 100 + Math.floor(i / rooms) + 1), name: i % 2 ? `이하늘${i}` : `김가온${i}`, gender: random() < 0.54 ? "F" : "M",
      score: Math.round(base * 10) / 10, subjects: { ko: base + random() * 20 - 10, ma: base + random() * 30 - 15, en: base + random() * 20 - 10 },
      courses: unit ? ["스포츠생활1", ...pick] : [...pick], oldRoom: String(old) });
  }
  const keys = students.map((s) => s.key);
  const separate = [];
  while (separate.length < pairs) {
    const a = keys[Math.floor(random() * n)];
    const b = keys[Math.floor(random() * n)];
    if (a !== b) separate.push([a, b]);
  }
  const tg = Array.from({ length: together }, (_, k) => [keys[k * 7 + 1], keys[k * 7 + 2]]);
  return { students, rooms, separate, together: tg, unitCourses: unit ? { 스포츠생활1: rooms } : {} };
}

const fast = { iterations: 30000, restarts: 2 };

test("꼭 지킬 것: 분리·합반·반 인원은 씨앗이 달라도 늘 지킨다", () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const input = fake({ seed });
    const result = H.homeroomAssign(input, { ...fast, seed });
    assert.equal(result.ok, true, `seed ${seed}`);
    const m = result.metrics;
    assert.equal(m.separateViolations, 0);
    assert.equal(m.togetherViolations, 0);
    assert.equal(m.sizeDev, 0);
    assert.equal(m.unitMismatch, 0);
    const sizes = result.rooms.map((room) => room.size);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `반 인원 차 ${sizes}`);
    assert.equal(sizes.reduce((a, b) => a + b, 0), 307);
    for (const [a, b] of input.separate) assert.notEqual(result.assign[a], result.assign[b]);
    for (const [a, b] of input.together) assert.equal(result.assign[a], result.assign[b]);
  }
});

test("고르게: 307명·11반을 몇 초 안에, 엑셀 결과 수준으로", () => {
  const input = fake({ seed: 3 });
  const start = Date.now();
  const result = H.homeroomAssign(input, { seed: 3 });
  const ms = Date.now() - start;
  assert.ok(ms < 8000, `${ms}ms`);
  const m = result.metrics;
  // 합격선(엑셀 결과: 평균 극차 0.57점, 표준편차 극차 2.61, 국수영 1.53/1.08/0.93, 상·하위권 극차 1~2명, 여학생 극차 1명, 선택과목 극차 최대 4명)
  assert.ok(m.meanRange <= 1.0, `평균 극차 ${m.meanRange}`);
  assert.ok(m.stdRange <= 4.0, `표준편차 극차 ${m.stdRange}`);
  for (const v of m.subjRange) assert.ok(v <= 2.5, `과목 평균 극차 ${v}`);
  for (const v of m.tierRange) assert.ok(v <= 2, `상중하 극차 ${v}`);
  assert.ok(m.femaleRange <= 2, `여학생 극차 ${m.femaleRange}`);
  assert.ok(m.courseMax <= 4, `선택과목 극차 ${m.courseMax}`);
});

test("같은 입력·같은 씨앗이면 같은 답, 서명은 입력이 바뀌면 바뀐다", () => {
  const input = fake({ seed: 5 });
  const a = H.homeroomAssign(input, { ...fast, seed: 9 });
  const b = H.homeroomAssign(input, { ...fast, seed: 9 });
  assert.deepEqual(a.assign, b.assign);
  assert.equal(a.signature, H.homeroomSignature(input));
  const changed = { ...input, separate: input.separate.slice(1) };
  assert.notEqual(H.homeroomSignature(changed), a.signature);
  // 이름은 서명에 들어가지 않는다(이름만 고쳐도 다시 계산 필요가 뜨지 않게)
  const renamed = { ...input, students: input.students.map((s) => ({ ...s, name: "가" })) };
  assert.equal(H.homeroomSignature(renamed), a.signature);
});

test("불가능한 조건은 계산 전에 알린다", () => {
  const input = fake({ n: 40, rooms: 3, pairs: 0, together: 0, unit: false });
  const k = input.students.map((s) => s.key);
  const issues = H.homeroomPrecheck({ ...input, separate: [[k[0], k[1], k[2], k[3]]], together: [[k[4], k[5]]] });
  assert.ok(issues.some((i) => i.type === "separate" && i.severity === "error"), "분리 묶음이 반 수보다 큼");
  const conflict = H.homeroomPrecheck({ ...input, separate: [[k[4], k[5]]], together: [[k[4], k[5]]] });
  assert.ok(conflict.some((i) => i.type === "conflict"), "합반과 분리가 엇갈림");
  const two = H.homeroomPrecheck({ ...input, students: input.students.map((s, i) => (i === 0 ? { ...s, courses: ["가", "나"] } : s)), unitCourses: { 가: 1, 나: 1 } });
  assert.ok(two.some((i) => i.type === "unit" && i.severity === "error"), "학급 단위 과목 둘");
  const missing = H.homeroomPrecheck({ ...input, separate: [[k[0], "99999"]] });
  assert.ok(missing.some((i) => i.message.includes("99999")), "명렬에 없는 학번");
  const blocked = H.homeroomAssign({ ...input, separate: [[k[0], k[1], k[2], k[3]]] }, fast);
  assert.equal(blocked.ok, false);
});

test("일부 반만 학급 단위 과목이면 그 과목 고른 학생만 그 반에", () => {
  const input = fake({ n: 120, rooms: 4, pairs: 5, together: 1, unit: false });
  // 60명이 '체육A'를 골라 2개 반을 통째로 쓴다.
  input.students.forEach((s, i) => { if (i % 2 === 0) s.courses = ["체육A", ...s.courses]; });
  input.together = [[input.students[0].key, input.students[2].key]];
  const result = H.homeroomAssign({ ...input, unitCourses: { 체육A: 2 } }, { ...fast, seed: 4 });
  assert.equal(result.ok, true);
  assert.equal(result.metrics.unitMismatch, 0);
  const unitRooms = Object.entries(result.unitAssign).filter(([, v]) => v === "체육A").map(([id]) => id);
  assert.equal(unitRooms.length, 2);
  input.students.forEach((s) => {
    const inUnit = unitRooms.includes(result.assign[s.key]);
    assert.equal(inUnit, s.courses.includes("체육A"));
  });
});

test("고정 학생과 반 인원 조절", () => {
  const input = fake({ n: 100, rooms: 4, pairs: 3, together: 0, unit: false });
  input.students[0].fixedRoom = "3";
  const result = H.homeroomAssign({ ...input, rooms: [{ id: "1" }, { id: "2" }, { id: "3", adjust: -2 }, { id: "4" }] }, { ...fast, seed: 2 });
  assert.equal(result.assign[input.students[0].key], "3");
  assert.equal(result.metrics.fixedViolations, 0);
  const size = Object.fromEntries(result.rooms.map((room) => [room.id, room.size]));
  assert.equal(size["3"], 23);
  assert.equal(size["1"] + size["2"] + size["4"], 77);
});

test("다른 방향 안: 우선을 바꾼 안은 첫 안과 학생 배정이 다르다", () => {
  const plans = H.homeroomAssignPlans(fake({ seed: 7 }), ["balanced", "grades", "choices"], fast);
  assert.deepEqual(plans.map((p) => p.priority), ["balanced", "grades", "choices"]);
  assert.equal(plans[0].differs, 0);
  assert.ok(plans[1].differs > 30 && plans[2].differs > 30);
  assert.ok(plans.every((p) => p.ok));
});

test("새 번호: 반마다 여학생 먼저 가나다순, 이어서 남학생", () => {
  const students = [
    { key: "1", name: "하늘", gender: "M" }, { key: "2", name: "가온", gender: "M" },
    { key: "3", name: "다온", gender: "F" }, { key: "4", name: "나래", gender: "F" }, { key: "5", name: "마루", gender: "F" },
  ];
  const assign = { 1: "1", 2: "1", 3: "1", 4: "1", 5: "2" };
  const map = H.homeroomNumbering(students, assign);
  assert.deepEqual(map["4"], { classroom: "1", number: 1 });
  assert.deepEqual(map["3"], { classroom: "1", number: 2 });
  assert.deepEqual(map["2"], { classroom: "1", number: 3 });
  assert.deepEqual(map["1"], { classroom: "1", number: 4 });
  assert.deepEqual(map["5"], { classroom: "2", number: 1 });
  const all = H.homeroomNumbering(students, assign, "all");
  assert.equal(all["2"].number, 1);
});

test("성적 방향 짐작·상중하 3등분", () => {
  assert.equal(H.homeroomGuessDirection([1, 2, 3, 5, 4]), "grade");
  assert.equal(H.homeroomGuessDirection([88.5, 76.1, 3]), "score");
  assert.equal(H.homeroomNormalizeScore("2", "grade"), -2);
  assert.equal(H.homeroomNormalizeScore("", "score"), null);
  const scores = Array.from({ length: 9 }, (_, i) => i * 10);
  const tiers = H.homeroomTiers(scores);
  assert.deepEqual(tiers, [2, 2, 2, 1, 1, 1, 0, 0, 0]);
});

test("분리·합반 엑셀 줄 가져오기(구분·학번 두 칸)", () => {
  const rows = [["1", "분리", "가", "20116", "3-8", "나", "20223", "3-6"], ["2", "합반", "다", "20301", "", "라", "20302", ""], ["3", "분리", "", "", "", "", "", ""]];
  const out = H.homeroomPairsFromRows(rows, { kind: 1, keys: [3, 6] });
  assert.deepEqual(out.separate, [["20116", "20223"]]);
  assert.deepEqual(out.together, [["20301", "20302"]]);
});

test("일꾼(Worker) 소스가 혼자 돌고, 계산 파일은 네트워크·저장소를 쓰지 않는다", () => {
  const source = fs.readFileSync(file, "utf8");
  for (const word of ["fetch(", "XMLHttpRequest", "localStorage", "indexedDB", "sendBeacon", "WebSocket"]) assert.ok(!source.includes(word), word);
  const posted = [];
  const ctx = vm.createContext({ self: { postMessage: (value) => posted.push(value) } });
  vm.runInContext(H.homeroomWorkerSource(), ctx);
  ctx.self.onmessage({ data: { id: 7, input: fake({ n: 60, rooms: 3, pairs: 4, together: 1 }), priorities: ["balanced"], options: { iterations: 2000, restarts: 1 } } });
  assert.equal(posted.length, 1);
  assert.equal(posted[0].ok, true);
  assert.equal(posted[0].value[0].ok, true);
});

test("조금씩 돌리기(step)는 한 번에 돌린 것과 같은 답", () => {
  const input = fake({ n: 90, rooms: 3, pairs: 6, together: 1 });
  const runner = H.homeroomAssignStart(input, { ...fast, seed: 11 });
  let calls = 0;
  while (!runner.step(997)) calls += 1;
  assert.ok(calls > 10);
  assert.equal(runner.progress(), 1);
  assert.deepEqual(runner.result().assign, H.homeroomAssign(input, { ...fast, seed: 11 }).assign);
});

test("끌어 옮기기: 놓을 수 있는 반만 ok, 옮긴 뒤 지표 다시 계산", () => {
  const input = fake({ n: 120, rooms: 4, pairs: 0, together: 1, unit: false });
  const k = input.students.map((s) => s.key);
  input.students.forEach((s, i) => { if (i % 2 === 0) s.courses = ["체육A", ...s.courses]; });
  const result = H.homeroomAssign({ ...input, unitCourses: { 체육A: 2 } }, { ...fast, seed: 1 });
  const full = { ...input, unitCourses: { 체육A: 2 } };
  // 분리 조건 하나 더한 입력으로 옮길 곳 보기
  const other = k.find((key) => result.assign[key] !== result.assign[k[0]] && input.students.find((s) => s.key === key).courses.includes("체육A"));
  const targets = H.homeroomMoveTargets({ ...full, separate: [[k[0], other]] }, result.assign, k[0]);
  assert.equal(Object.keys(targets).length, 3);
  assert.equal(targets[result.assign[other]].ok, false);
  assert.ok(targets[result.assign[other]].reasons.some((r) => r.includes("분리")));
  const unitFree = Object.entries(result.unitAssign).find(([, v]) => v === "")[0];
  assert.equal(targets[unitFree].ok, false, "학급 단위 과목 고른 학생은 이동 반에 못 감");
  const tg = input.together[0];
  assert.deepEqual(H.homeroomMoveTargets(full, result.assign, tg[0])[Object.keys(H.homeroomMoveTargets(full, result.assign, tg[0]))[0]].members.sort(), tg.slice().sort());
  const moved = { ...result.assign, [k[0]]: Object.keys(targets).find((id) => targets[id].ok) };
  const after = H.homeroomEvaluate(full, moved);
  assert.equal(after.metrics.sizeDev, 2);
  assert.equal(after.ok, false);
});

test("한 학급 최대 35명(기본): 넘으면 계산 전에 알리고, 다 찬 반으로는 못 옮김", () => {
  const big = fake({ n: 108, rooms: 3, pairs: 0, together: 0, unit: false });
  const issues = H.homeroomPrecheck(big);
  assert.ok(issues.some((i) => i.type === "maxSize" && i.severity === "error"), "108명/3반 = 36명");
  assert.ok(!H.homeroomPrecheck({ ...big, maxSize: 36 }).some((i) => i.type === "maxSize"));
  const input = fake({ n: 105, rooms: 3, pairs: 0, together: 0, unit: false });
  const result = H.homeroomAssign(input, { ...fast, seed: 3 });
  assert.equal(result.ok, true);
  assert.equal(result.metrics.maxSize, 35);
  const key = input.students[0].key;
  const targets = H.homeroomMoveTargets(input, result.assign, key);
  for (const t of Object.values(targets)) { assert.equal(t.ok, false); assert.ok(t.reasons.some((r) => r.includes("35명"))); }
  const moved = { ...result.assign, [key]: Object.keys(targets)[0] };
  assert.equal(H.homeroomEvaluate(input, moved).metrics.maxSizeViolations, 1);
});
