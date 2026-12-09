// 새 학년 학급(행정학급) 편성 계산 — 순수 계산, 화면 없음(G1, 2026-12-09).
// 선생님 요청 "분반편성 내용이아 참고해서 교육과정 탭 빌드해": 성적·성별·선택과목·분리/합반 조건으로 반을 고르게 나눈다.
// 꼭 지킬 것: 분리(같은 반 금지), 합반(같은 반), 고정 학생, 학급 단위 과목 반 ↔ 그 과목 고른 학생, 반 인원(목표 ±0).
// 고르게 할 것: 반 평균·반 안 표준편차·국수영 평균·상중하 인원·성별·선택과목 분포·같은 옛 반 몰림.
// 방법: 담금질(여러 번 다시 시작, 씨앗이 같으면 같은 답). 정수계획 도구는 쓰지 않으므로 '수학적 최적' 증명은 하지 않는다.
// 학생 자료는 이 PC 안에서만 계산한다(이 파일은 네트워크를 쓰지 않음). 이름은 번호 매기기에만 쓴다.
//
// input = {
//   students: [{ key, name?, gender: 'F'|'M'|'', score: 숫자|null, subjects?: { ko, ma, en }, courses?: [과목 key], oldRoom?, fixedRoom? }],
//   rooms: 반 수(숫자) 또는 [{ id, adjust(이 반은 n명 적게/많게) }],
//   separate: [[key, key, ...]]  묶음 안 전원 서로 다른 반,
//   together: [[key, key, ...]]  묶음 전원 같은 반,
//   unitCourses: { 과목 key: 맡을 반 수 }  학급 단위 과목(그 반 전원이 그 과목),
//   maxSize: 한 학급 최대 인원(기본 35, 꼭 지킬 것),
//   priority: 'balanced' | 'grades' | 'choices', seed, iterations, restarts
// }
var HOMEROOM_ASSIGN_VERSION = 1;
var HOMEROOM_PRIORITIES = {
  balanced: { label: "고르게", mean: 10, std: 2, subj: 4, tier: 3, gender: 5, course: 2, old: 0.5 },
  grades: { label: "성적 고르게 우선", mean: 30, std: 6, subj: 12, tier: 8, gender: 2, course: 1, old: 0.3 },
  choices: { label: "선택과목·성별 우선", mean: 10, std: 1, subj: 2, tier: 2, gender: 6, course: 6, old: 0.5 },
};
var HOMEROOM_SIZE_COST = 1000;
var HOMEROOM_MAX_SIZE = 35; // 한 학급 최대 인원(선생님 12-09 "한 학급에 최대 35명까지"), 조건 화면에서 바꿀 수 있음
var HOMEROOM_SEPARATE_COST = 100000;

function homeroomText(value) {
  return String(value ?? "").trim();
}

function homeroomRng(seed) {
  let a = (Math.floor(Number(seed)) || 1) >>> 0;
  const imul = Math.imul;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = imul(t ^ (t >>> 15), t | 1);
    t ^= t + imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function homeroomHash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// 입력이 바뀌었는지 알기 위한 서명(이름은 넣지 않음).
function homeroomSignature(input) {
  const src = input || {};
  const students = (src.students || []).map((s) => [homeroomText(s.key), s.gender || "", s.score ?? null, s.subjects ? [s.subjects.ko ?? null, s.subjects.ma ?? null, s.subjects.en ?? null] : null,
    (s.courses || []).map(homeroomText).sort(), homeroomText(s.oldRoom), homeroomText(s.fixedRoom)]);
  return homeroomHash(JSON.stringify([HOMEROOM_ASSIGN_VERSION, students, src.rooms, src.separate || [], src.together || [], src.unitCourses || {}]));
}

// 성적 열이 점수(높을수록 좋음)인지 등급(1~9, 낮을수록 좋음)인지 값 모양으로 짐작한다. 화면에서 확인받는다.
function homeroomGuessDirection(values) {
  const nums = (values || []).map(Number).filter((v) => Number.isFinite(v));
  if (!nums.length) return "score";
  return nums.every((v) => Number.isInteger(v) && v >= 1 && v <= 9) ? "grade" : "score";
}

// 등급이면 부호를 뒤집어 '높을수록 좋음'으로 맞춘다. 빈 값은 null.
function homeroomNormalizeScore(value, direction) {
  if (value === null || value === undefined || value === "") return null;
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  return direction === "grade" ? -v : v;
}

// 상·중·하: 점수 순으로 위 1/3·아래 1/3(엑셀 결과와 같은 3등분). 반환: 학생 순서대로 0(상)·1(중)·2(하).
function homeroomTiers(scores) {
  const n = scores.length;
  const order = scores.map((v, i) => i).sort((a, b) => (scores[b] - scores[a]) || (a - b));
  const k = Math.round(n / 3);
  const tiers = new Array(n).fill(1);
  order.forEach((idx, pos) => { if (pos < k) tiers[idx] = 0; else if (pos >= n - k) tiers[idx] = 2; });
  return tiers;
}

function homeroomRoomList(rooms) {
  if (Array.isArray(rooms)) return rooms.map((room, i) => ({ id: homeroomText(room?.id ?? i + 1) || String(i + 1), adjust: Math.trunc(Number(room?.adjust) || 0) }));
  const count = Math.max(0, Math.floor(Number(rooms) || 0));
  return Array.from({ length: count }, (_, i) => ({ id: String(i + 1), adjust: 0 }));
}

// 계산 전 점검: 꼭 지킬 것끼리 부딪히거나 불가능한 조건을 먼저 알린다. 메시지에는 학번(key)만 쓴다.
function homeroomPrecheck(input) {
  const model = homeroomModel(input);
  return model.issues;
}

function homeroomModel(input) {
  const src = input || {};
  const issues = [];
  const rooms = homeroomRoomList(src.rooms);
  const R = rooms.length;
  const raw = (src.students || []).filter((s) => homeroomText(s?.key));
  const N = raw.length;
  const index = new Map();
  raw.forEach((s, i) => {
    const key = homeroomText(s.key);
    if (index.has(key)) issues.push({ type: "duplicate", severity: "error", message: `학번 ${key} 이(가) 두 번 있습니다.`, keys: [key] });
    index.set(key, i);
  });
  if (!R) issues.push({ type: "rooms", severity: "error", message: "반 수를 1 이상으로 넣어 주세요." });
  // 점수: 빈 값은 평균으로 두고 몇 명인지 알린다.
  const fill = (values) => {
    const known = values.filter((v) => v !== null);
    const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
    return { values: values.map((v) => (v === null ? mean : v)), missing: values.length - known.length };
  };
  const score = fill(raw.map((s) => homeroomNormalizeScore(s.score, "score")));
  if (score.missing) issues.push({ type: "missingScore", severity: "warn", message: `성적이 없는 학생 ${score.missing}명은 학년 평균으로 계산했습니다.` });
  const subj = ["ko", "ma", "en"].map((name) => fill(raw.map((s) => homeroomNormalizeScore(s.subjects?.[name], "score"))));
  const hasSubj = subj.map((col) => col.missing < N);
  const tiers = raw.map((s) => (s.tier === 0 || s.tier === 1 || s.tier === 2 ? s.tier : null));
  const autoTiers = homeroomTiers(score.values);
  const tier = tiers.map((t, i) => (t === null ? autoTiers[i] : t));
  const gender = raw.map((s) => (s.gender === "F" || s.gender === "M" ? s.gender : ""));
  const unknownGender = gender.filter((g) => !g).length;
  if (unknownGender && unknownGender < N) issues.push({ type: "gender", severity: "warn", message: `성별이 비어 있는 학생 ${unknownGender}명은 성별 고르게에서 뺐습니다.` });
  // 선택과목·옛 반 → 번호
  const unitCourses = src.unitCourses || {};
  const unitKeys = Object.keys(unitCourses).filter((key) => Number(unitCourses[key]) > 0);
  const courseIds = new Map();
  const courses = raw.map((s) => {
    const list = [];
    for (const value of s.courses || []) {
      const key = homeroomText(value);
      if (!key || unitKeys.includes(key)) continue;
      if (!courseIds.has(key)) courseIds.set(key, courseIds.size);
      list.push(courseIds.get(key));
    }
    return list;
  });
  const oldIds = new Map();
  const oldRoom = raw.map((s) => {
    const key = homeroomText(s.oldRoom);
    if (!key) return -1;
    if (!oldIds.has(key)) oldIds.set(key, oldIds.size);
    return oldIds.get(key);
  });
  // 반 목표 인원
  const adjustSum = rooms.reduce((sum, room) => sum + room.adjust, 0);
  const base = R ? Math.floor((N - adjustSum) / R) : 0;
  const rest = R ? (N - adjustSum) - base * R : 0;
  const target = rooms.map((room, r) => base + room.adjust + (r < rest ? 1 : 0));
  const maxSize = Math.max(1, Math.floor(Number(src.maxSize) || HOMEROOM_MAX_SIZE));
  if (target.some((t) => t > maxSize)) issues.push({ type: "maxSize", severity: "error", message: `${N}명을 반 ${R}개로 나누면 한 반이 ${Math.max(...target)}명이라 최대 ${maxSize}명을 넘습니다. 반 수를 늘리거나 최대 인원을 바꿔 주세요.` });
  if (target.some((t) => t < 0)) issues.push({ type: "rooms", severity: "error", message: "반 인원 조절 값이 너무 커서 인원이 0보다 작은 반이 생깁니다." });
  // 학급 단위 과목 → 반 이름표(앞 반부터). 남는 반은 '' (이동).
  const label = new Array(R).fill("");
  let at = 0;
  for (const key of unitKeys) for (let k = 0; k < Number(unitCourses[key]) && at < R; k += 1) label[at++] = key;
  if (unitKeys.reduce((sum, key) => sum + Number(unitCourses[key]), 0) > R) issues.push({ type: "unit", severity: "error", message: "학급 단위 과목이 맡을 반 수의 합이 반 수보다 많습니다." });
  const studentUnit = raw.map((s) => (s.courses || []).map(homeroomText).filter((key) => unitKeys.includes(key)));
  const twoUnits = studentUnit.filter((list) => list.length > 1).length;
  if (twoUnits) issues.push({ type: "unit", severity: "error", message: `학급 단위 과목을 둘 이상 고른 학생이 ${twoUnits}명 있습니다(반은 하나만 고를 수 있음).` });
  const hasMoveRoom = label.includes("");
  const allowedOf = (i) => {
    const units = studentUnit[i];
    const allow = label.map((l) => (units.length ? l === units[0] : (hasMoveRoom ? l === "" : true)));
    return allow.some(Boolean) ? allow : label.map(() => true);
  };
  for (const key of unitKeys) {
    const want = studentUnit.filter((list) => list[0] === key).length;
    const seats = label.reduce((sum, l, r) => sum + (l === key ? target[r] : 0), 0);
    if (want !== seats) issues.push({ type: "unit", severity: "warn", message: `학급 단위 과목 '${key}': 고른 학생 ${want}명, 맡은 반 자리 ${seats}명 — 맞지 않으면 희망과 다른 학생이 생깁니다.` });
  }
  // 합반 묶음(같은 반) → 덩어리. 고정 학생도 덩어리 단위.
  const parent = raw.map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const keyIdx = (key, kind) => {
    const i = index.get(homeroomText(key));
    if (i === undefined) issues.push({ type: kind, severity: "warn", message: `${kind === "together" ? "합반" : "분리"} 조건의 학번 ${homeroomText(key)} 이(가) 명렬에 없어 뺐습니다.`, keys: [homeroomText(key)] });
    return i;
  };
  for (const group of src.together || []) {
    const ids = group.map((key) => keyIdx(key, "together")).filter((i) => i !== undefined);
    for (let k = 1; k < ids.length; k += 1) parent[find(ids[k])] = find(ids[0]);
  }
  const roomIndex = new Map(rooms.map((room, r) => [room.id, r]));
  const blockOf = new Array(N);
  const blocks = [];
  raw.forEach((s, i) => {
    const root = find(i);
    let b = blockOf[root];
    if (b === undefined) { b = blocks.length; blocks.push({ members: [], fixed: -1, allowed: null }); blockOf[root] = b; }
    blockOf[i] = b;
    blocks[b].members.push(i);
  });
  for (const block of blocks) {
    let allowed = label.map(() => true);
    for (const i of block.members) {
      const a = allowedOf(i);
      allowed = allowed.map((v, r) => v && a[r]);
      const fixedKey = homeroomText(raw[i].fixedRoom);
      if (fixedKey) {
        const r = roomIndex.get(fixedKey);
        if (r === undefined) issues.push({ type: "fixed", severity: "warn", message: `학번 ${homeroomText(raw[i].key)} 의 고정 반 '${fixedKey}' 이(가) 없습니다.`, keys: [homeroomText(raw[i].key)] });
        else if (block.fixed >= 0 && block.fixed !== r) issues.push({ type: "fixed", severity: "error", message: `합반 묶음 안 학생들의 고정 반이 서로 다릅니다(학번 ${homeroomText(raw[i].key)}).`, keys: [homeroomText(raw[i].key)] });
        else block.fixed = r;
      }
    }
    if (!allowed.some(Boolean)) {
      issues.push({ type: "unit", severity: "warn", message: `합반 묶음(학번 ${block.members.map((i) => homeroomText(raw[i].key)).join(", ")})이 서로 다른 학급 단위 과목을 골라 같은 반에 둘 수 없습니다.` });
      allowed = label.map(() => true);
    }
    if (block.fixed >= 0) allowed = allowed.map((_, r) => r === block.fixed);
    block.allowed = allowed;
    block.size = block.members.length;
  }
  // 분리: 묶음 안 모든 쌍. 같은 덩어리(합반)와 부딪히면 알림.
  const partners = raw.map(() => []);
  let pairCount = 0;
  for (const group of src.separate || []) {
    const ids = [...new Set(group.map((key) => keyIdx(key, "separate")).filter((i) => i !== undefined))];
    if (ids.length > R) issues.push({ type: "separate", severity: "error", message: `분리 묶음(학번 ${ids.map((i) => homeroomText(raw[i].key)).join(", ")})이 ${ids.length}명이라 반 ${R}개로는 모두 떼어 놓을 수 없습니다.` });
    for (let a = 0; a < ids.length; a += 1) for (let b = a + 1; b < ids.length; b += 1) {
      const x = ids[a];
      const y = ids[b];
      if (blockOf[x] === blockOf[y]) { issues.push({ type: "conflict", severity: "error", message: `학번 ${homeroomText(raw[x].key)}·${homeroomText(raw[y].key)} 이(가) 합반과 분리 조건에 함께 있습니다.`, keys: [homeroomText(raw[x].key), homeroomText(raw[y].key)] }); continue; }
      if (!partners[x].includes(y)) { partners[x].push(y); partners[y].push(x); pairCount += 1; }
    }
  }
  return { raw, N, R, rooms, target, maxSize, label, unitKeys, score: score.values, subj: subj.map((c) => c.values), hasSubj, tier, gender, courses, courseCount: courseIds.size,
    courseNames: [...courseIds.keys()], oldRoom, oldCount: oldIds.size, blocks, blockOf, partners, pairCount, issues, studentUnit };
}

// ---- 반 모음값(증분 계산) ----
function homeroomAgg(model) {
  const { R, courseCount, oldCount } = model;
  return { n: new Float64Array(R), sum: new Float64Array(R), sq: new Float64Array(R), subj: [0, 1, 2].map(() => new Float64Array(R)),
    tier: [0, 1, 2].map(() => new Float64Array(R)), female: new Float64Array(R), male: new Float64Array(R),
    course: Array.from({ length: courseCount }, () => new Float64Array(R)), old: Array.from({ length: oldCount }, () => new Float64Array(R)) };
}

function homeroomAggAdd(model, agg, i, r, sign) {
  const s = model.score[i];
  agg.n[r] += sign; agg.sum[r] += sign * s; agg.sq[r] += sign * s * s;
  for (let k = 0; k < 3; k += 1) agg.subj[k][r] += sign * model.subj[k][i];
  agg.tier[model.tier[i]][r] += sign;
  if (model.gender[i] === "F") agg.female[r] += sign; else if (model.gender[i] === "M") agg.male[r] += sign;
  for (const c of model.courses[i]) agg.course[c][r] += sign;
  if (model.oldRoom[i] >= 0) agg.old[model.oldRoom[i]][r] += sign;
}

function homeroomRange(arr, scale) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let r = 0; r < arr.length; r += 1) { const v = scale ? arr[r] / (scale[r] || 1) : arr[r]; if (v < lo) lo = v; if (v > hi) hi = v; }
  return arr.length ? hi - lo : 0;
}

// 반 모음값 → 지표(고르게 할 것). 비용과 결과 표가 같은 계산을 쓴다.
function homeroomStats(model, agg) {
  const R = model.R;
  const mean = new Float64Array(R);
  const std = new Float64Array(R);
  for (let r = 0; r < R; r += 1) {
    const n = agg.n[r] || 1;
    mean[r] = agg.sum[r] / n;
    std[r] = Math.sqrt(Math.max(0, agg.sq[r] / n - mean[r] * mean[r]));
  }
  const subj = [0, 1, 2].map((k) => (model.hasSubj[k] ? homeroomRange(agg.subj[k], agg.n) : 0));
  const tier = [0, 1, 2].map((k) => homeroomRange(agg.tier[k]));
  const genderKnown = model.gender.some(Boolean);
  const female = genderKnown ? homeroomRange(agg.female) : 0;
  const courseRanges = agg.course.map((row) => homeroomRange(row));
  const oldRanges = agg.old.map((row) => homeroomRange(row));
  let sizeDev = 0;
  for (let r = 0; r < R; r += 1) sizeDev += Math.abs(agg.n[r] - model.target[r]);
  return { meanRange: homeroomRange(mean), stdRange: homeroomRange(std), subjRange: subj, tierRange: tier, femaleRange: female,
    courseRanges, courseMax: courseRanges.length ? Math.max(...courseRanges) : 0, courseSum: courseRanges.reduce((a, b) => a + b, 0), oldRanges, sizeDev, mean, std };
}

function homeroomCost(model, agg, weights, sep) {
  const st = homeroomStats(model, agg);
  const over = (v) => (v > 1 ? v - 1 : 0);
  let cost = st.meanRange * weights.mean + st.stdRange * weights.std + (st.subjRange[0] + st.subjRange[1] + st.subjRange[2]) * weights.subj;
  cost += (over(st.tierRange[0]) + over(st.tierRange[1]) + over(st.tierRange[2])) * weights.tier + over(st.femaleRange) * weights.gender;
  for (const v of st.courseRanges) cost += over(v) * over(v) * weights.course; // 한 과목만 크게 몰리지 않게 제곱
  for (const v of st.oldRanges) cost += over(v) * weights.old;
  return cost + st.sizeDev * HOMEROOM_SIZE_COST + sep * HOMEROOM_SEPARATE_COST;
}

// 뜨거운 반복용 비용(할당 없음). homeroomCost 와 같은 값.
function homeroomCostFast(model, agg, w, sep) {
  const R = model.R;
  let lo = Infinity, hi = -Infinity, slo = Infinity, shi = -Infinity, size = 0;
  for (let r = 0; r < R; r += 1) {
    const n = agg.n[r] || 1;
    const m = agg.sum[r] / n;
    const d = Math.sqrt(Math.max(0, agg.sq[r] / n - m * m));
    if (m < lo) lo = m; if (m > hi) hi = m;
    if (d < slo) slo = d; if (d > shi) shi = d;
    const dev = agg.n[r] - model.target[r];
    size += dev < 0 ? -dev : dev;
  }
  let cost = (hi - lo) * w.mean + (shi - slo) * w.std + size * HOMEROOM_SIZE_COST + sep * HOMEROOM_SEPARATE_COST;
  for (let k = 0; k < 3; k += 1) {
    if (model.hasSubj[k]) {
      let a = Infinity, b = -Infinity;
      const row = agg.subj[k];
      for (let r = 0; r < R; r += 1) { const v = row[r] / (agg.n[r] || 1); if (v < a) a = v; if (v > b) b = v; }
      cost += (b - a) * w.subj;
    }
    const t = homeroomRange(agg.tier[k]);
    if (t > 1) cost += (t - 1) * w.tier;
  }
  if (model.genderKnown) { const f = homeroomRange(agg.female); if (f > 1) cost += (f - 1) * w.gender; }
  for (let c = 0; c < agg.course.length; c += 1) { const v = homeroomRange(agg.course[c]); if (v > 1) cost += (v - 1) * (v - 1) * w.course; }
  for (let o = 0; o < agg.old.length; o += 1) { const v = homeroomRange(agg.old[o]); if (v > 1) cost += (v - 1) * w.old; }
  return cost;
}

// 덩어리 b 가 지금 반에서 몇 번 분리 조건을 어기는지(쌍마다 양쪽에서 한 번씩 셈).
function homeroomSepOf(model, roomOf, b) {
  const block = model.blocks[b];
  let count = 0;
  for (const i of block.members) for (const p of model.partners[i]) if (roomOf[p] === roomOf[i]) count += 1;
  return count;
}

function homeroomPlaceBlock(model, state, b, r) {
  const block = model.blocks[b];
  const from = state.blockRoom[b];
  if (from >= 0) {
    for (const i of block.members) homeroomAggAdd(model, state.agg, i, from, -1);
    const list = state.roomBlocks[from];
    const at = state.pos[b];
    const last = list.pop();
    if (last !== b) { list[at] = last; state.pos[last] = at; }
  }
  state.blockRoom[b] = r;
  state.pos[b] = state.roomBlocks[r].length;
  state.roomBlocks[r].push(b);
  for (const i of block.members) { state.roomOf[i] = r; homeroomAggAdd(model, state.agg, i, r, 1); }
}

function homeroomInitial(model, rng) {
  const { R, blocks } = model;
  const state = { agg: homeroomAgg(model), roomOf: new Int32Array(model.N).fill(-1), blockRoom: new Int32Array(blocks.length).fill(-1),
    roomBlocks: Array.from({ length: R }, () => []), pos: new Int32Array(blocks.length) };
  const order = blocks.map((_, b) => ({ b, key: (blocks[b].fixed >= 0 ? 0 : 1) * 1e6 + blocks[b].allowed.filter(Boolean).length * 1e3 - blocks[b].size * 10 + rng() }));
  order.sort((x, y) => x.key - y.key);
  for (const { b } of order) {
    const block = blocks[b];
    let pick = -1;
    let bestScore = Infinity;
    for (let r = 0; r < R; r += 1) {
      if (!block.allowed[r]) continue;
      const room = state.agg.n[r];
      const free = model.target[r] - room;
      let sep = 0;
      for (const i of block.members) for (const p of model.partners[i]) if (state.roomOf[p] === r) sep += 1;
      const score = sep * 1e6 + (free >= block.size ? 0 : 1e4) - free + rng() * 0.5;
      if (score < bestScore) { bestScore = score; pick = r; }
    }
    homeroomPlaceBlock(model, state, b, pick < 0 ? 0 : pick);
  }
  let sep = 0;
  for (let b = 0; b < blocks.length; b += 1) sep += homeroomSepOf(model, state.roomOf, b);
  state.sep = sep / 2;
  return state;
}

// 나눠서 돌리는 계산기: 화면이 멈추지 않게 step(회수)로 조금씩(일꾼이 없을 때). 씨앗이 같으면 같은 답.
function homeroomAssignStart(input, options = {}) {
  const model = homeroomModel(input);
  model.genderKnown = model.gender.some(Boolean);
  const priority = HOMEROOM_PRIORITIES[options.priority || input?.priority] ? (options.priority || input.priority) : "balanced";
  const weights = HOMEROOM_PRIORITIES[priority];
  const seed = Math.floor(Number(options.seed ?? input?.seed) || 1);
  const restarts = Math.max(1, Math.floor(Number(options.restarts ?? input?.restarts) || 4));
  const iterations = Math.max(100, Math.floor(Number(options.iterations ?? input?.iterations) || 150000));
  const rng = homeroomRng(seed);
  const hard = model.issues.filter((issue) => issue.severity === "error");
  const movable = model.blocks.map((block, b) => b).filter((b) => model.blocks[b].fixed < 0 && model.blocks[b].allowed.filter(Boolean).length > 1);
  let restart = 0;
  let iter = 0;
  let state = null;
  let cost = 0;
  let best = null;
  const T0 = 2;
  const T1 = 0.005;
  const total = restarts * iterations;
  function begin() { state = homeroomInitial(model, rng); cost = homeroomCostFast(model, state.agg, weights, state.sep); iter = 0; keep(); }
  function keep() { if (!best || cost < best.cost - 1e-9) best = { cost, roomOf: Int32Array.from(state.roomOf), restart }; }
  function tryMove() {
    const a = movable[Math.floor(rng() * movable.length)];
    const ra = state.blockRoom[a];
    const allowA = model.blocks[a].allowed;
    let rb = Math.floor(rng() * (model.R - 1));
    if (rb >= ra) rb += 1;
    if (!allowA[rb]) return;
    const list = state.roomBlocks[rb];
    let b = -1;
    if (rng() < 0.85 && list.length) {
      b = list[Math.floor(rng() * list.length)];
      if (model.blocks[b].fixed >= 0 || !model.blocks[b].allowed[ra]) return;
    }
    const before = homeroomSepOf(model, state.roomOf, a) + (b >= 0 ? homeroomSepOf(model, state.roomOf, b) : 0);
    homeroomPlaceBlock(model, state, a, rb);
    if (b >= 0) homeroomPlaceBlock(model, state, b, ra);
    const after = homeroomSepOf(model, state.roomOf, a) + (b >= 0 ? homeroomSepOf(model, state.roomOf, b) : 0);
    // a·b 사이 쌍은 앞뒤 모두 다른 반이라 0, 나머지는 덩어리마다 한 번씩만 들어감
    const sep = state.sep + (after - before);
    const next = homeroomCostFast(model, state.agg, weights, sep);
    const temp = T0 * Math.pow(T1 / T0, iter / iterations);
    if (next <= cost || rng() < Math.exp((cost - next) / temp)) { cost = next; state.sep = sep; if (cost < best.cost) keep(); return; }
    homeroomPlaceBlock(model, state, a, ra);
    if (b >= 0) homeroomPlaceBlock(model, state, b, rb);
  }
  const runner = {
    model, priority, seed, hard,
    done: Boolean(hard.length) || !model.R || !model.N,
    progress() { return runner.done ? 1 : (restart * iterations + iter) / total; },
    step(budget = 5000) {
      if (runner.done) return true;
      if (!state) begin();
      for (let k = 0; k < budget; k += 1) {
        if (movable.length && model.R > 1) tryMove();
        iter += 1;
        if (iter >= iterations) {
          restart += 1;
          if (restart >= restarts) { runner.done = true; return true; }
          begin();
        }
      }
      return false;
    },
    result() { return homeroomBuildResult(model, best ? best.roomOf : null, { priority, seed, signature: homeroomSignature(input), hard }); },
  };
  return runner;
}

function homeroomAssign(input, options = {}) {
  const runner = homeroomAssignStart(input, options);
  while (!runner.step(20000)) { /* 끝까지 */ }
  return runner.result();
}

// 결과 → 반별 학생·지표. 꼭 지킬 것을 다시 세어 적는다(계산을 믿지 않고 검사).
function homeroomBuildResult(model, roomOf, info = {}) {
  const base = { ok: false, version: HOMEROOM_ASSIGN_VERSION, priority: info.priority || "balanced", seed: info.seed || 1, signature: info.signature || "", issues: model.issues };
  if (!roomOf) return { ...base, rooms: [], assign: {} };
  const agg = homeroomAgg(model);
  model.raw.forEach((_, i) => homeroomAggAdd(model, agg, i, roomOf[i], 1));
  const st = homeroomStats(model, agg);
  let separateViolations = 0;
  model.partners.forEach((list, i) => { for (const p of list) if (p > i && roomOf[p] === roomOf[i]) separateViolations += 1; });
  let togetherViolations = 0;
  model.blocks.forEach((block) => { if (block.members.some((i) => roomOf[i] !== roomOf[block.members[0]])) togetherViolations += 1; });
  let unitMismatch = 0;
  model.raw.forEach((_, i) => { const units = model.studentUnit[i]; const l = model.label[roomOf[i]]; if (units.length ? units[0] !== l : (l !== "" && model.label.includes(""))) unitMismatch += 1; });
  const maxSizeViolations = model.rooms.filter((room, r) => agg.n[r] > model.maxSize).length;
  let fixedViolations = 0;
  model.blocks.forEach((block) => { if (block.fixed >= 0 && block.members.some((i) => roomOf[i] !== block.fixed)) fixedViolations += 1; });
  const assign = {};
  const rooms = model.rooms.map((room, r) => {
    const n = agg.n[r];
    const keys = model.raw.map((s, i) => (roomOf[i] === r ? homeroomText(s.key) : null)).filter(Boolean);
    keys.forEach((key) => { assign[key] = room.id; });
    return { id: room.id, unit: model.label[r], target: model.target[r], size: n, keys,
      mean: st.mean[r], std: st.std[r], subj: [0, 1, 2].map((k) => (model.hasSubj[k] && n ? agg.subj[k][r] / n : null)),
      tiers: [0, 1, 2].map((k) => agg.tier[k][r]), female: agg.female[r], male: agg.male[r] };
  });
  const courseRanges = Object.fromEntries(model.courseNames.map((name, c) => [name, st.courseRanges[c]]));
  const metrics = { meanRange: st.meanRange, stdRange: st.stdRange, subjRange: st.subjRange, tierRange: st.tierRange, femaleRange: st.femaleRange,
    courseRanges, courseMax: st.courseMax, courseSum: st.courseSum, sizeDev: st.sizeDev, separatePairs: model.pairCount,
    separateViolations, togetherViolations, unitMismatch, fixedViolations, maxSize: model.maxSize, maxSizeViolations };
  const ok = !info.hard?.length && !maxSizeViolations && !separateViolations && !togetherViolations && !fixedViolations && !st.sizeDev;
  const unitAssign = Object.fromEntries(model.rooms.map((room, r) => [room.id, model.label[r]]));
  return { ...base, ok, rooms, assign, unitAssign, metrics };
}

// '다른 방향' 안 여러 개(차선안 = 비슷한 답이 아니라 우선을 바꾼 안). 첫 안과 다른 학생 수를 적는다.
function homeroomAssignPlans(input, priorities = ["balanced", "grades", "choices"], options = {}) {
  const plans = priorities.map((priority) => homeroomAssign(input, { ...options, priority }));
  const first = plans[0]?.assign || {};
  plans.forEach((plan) => { plan.differs = Object.keys(plan.assign).filter((key) => plan.assign[key] !== first[key]).length; });
  return plans;
}

// 새 반 번호: 기본은 반마다 여학생 먼저 가나다순, 이어서 남학생(엑셀 결과 방식). 'all' 은 성별 없이 가나다순.
// students: [{ key, name, gender }], assign: { key: 반 } → { key: { classroom, number } } (6단계 내년 반 배정표 모양)
function homeroomNumbering(students, assign, mode = "genderFirst") {
  const byRoom = new Map();
  for (const s of students || []) {
    const key = homeroomText(s.key);
    const room = assign?.[key];
    if (!room) continue;
    if (!byRoom.has(room)) byRoom.set(room, []);
    byRoom.get(room).push(s);
  }
  const rank = (g) => (mode === "all" ? 0 : g === "F" ? 0 : g === "M" ? 1 : 2);
  const out = {};
  for (const [room, list] of byRoom) {
    list.sort((a, b) => (rank(a.gender) - rank(b.gender)) || homeroomText(a.name).localeCompare(homeroomText(b.name), "ko") || homeroomText(a.key).localeCompare(homeroomText(b.key), "ko", { numeric: true }));
    list.forEach((s, i) => { out[homeroomText(s.key)] = { classroom: String(room), number: i + 1 }; });
  }
  return out;
}

// 분리·합반 엑셀 줄 → 묶음. 줄마다 '구분'(분리/합반)과 학번 칸들. 학번은 숫자만 남긴다.
function homeroomPairsFromRows(rows, columns) {
  const separate = [];
  const together = [];
  const kindCol = columns?.kind ?? -1;
  const keyCols = columns?.keys || [];
  for (const row of rows || []) {
    const kind = homeroomText(kindCol >= 0 ? row[kindCol] : "분리");
    const keys = keyCols.map((c) => homeroomText(row[c]).replace(/[^0-9]/g, "")).filter(Boolean);
    if (keys.length < 2) continue;
    if (/합/.test(kind) || /같/.test(kind)) together.push(keys); else if (/분|떼/.test(kind) || !kind) separate.push(keys);
  }
  return { separate, together };
}

function homeroomWorkerSource() {
  const fns = [homeroomText, homeroomRng, homeroomHash, homeroomSignature, homeroomGuessDirection, homeroomNormalizeScore, homeroomTiers, homeroomRoomList,
    homeroomPrecheck, homeroomModel, homeroomAgg, homeroomAggAdd, homeroomRange, homeroomStats, homeroomCost, homeroomCostFast, homeroomSepOf,
    homeroomPlaceBlock, homeroomInitial, homeroomAssignStart, homeroomAssign, homeroomBuildResult, homeroomAssignPlans];
  return `"use strict";\nvar HOMEROOM_ASSIGN_VERSION = ${HOMEROOM_ASSIGN_VERSION};\nvar HOMEROOM_PRIORITIES = ${JSON.stringify(HOMEROOM_PRIORITIES)};\nvar HOMEROOM_SIZE_COST = ${HOMEROOM_SIZE_COST};\nvar HOMEROOM_MAX_SIZE = ${HOMEROOM_MAX_SIZE};\nvar HOMEROOM_SEPARATE_COST = ${HOMEROOM_SEPARATE_COST};\n${fns.map((fn) => fn.toString()).join("\n")}\nself.onmessage = function (event) { var d = event.data || {}; try { self.postMessage({ id: d.id, ok: true, value: homeroomAssignPlans(d.input, d.priorities, d.options) }); } catch (error) { self.postMessage({ id: d.id, ok: false, error: String(error && error.message || error) }); } };`;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { homeroomAssign, homeroomAssignStart, homeroomAssignPlans, homeroomPrecheck, homeroomModel, homeroomCost, homeroomCostFast, homeroomAgg, homeroomAggAdd,
    homeroomNumbering, homeroomTiers, homeroomGuessDirection, homeroomNormalizeScore, homeroomSignature, homeroomPairsFromRows, homeroomWorkerSource, HOMEROOM_PRIORITIES };
}

// 끌어 옮기기(G2): 학생 하나(합반이면 묶음 전체)를 놓을 수 있는 반. 꼭 지킬 것(분리·고정·학급 단위 과목)에 걸리면 놓을 수 없음,
// 인원은 끌어 놓은 뒤 '인원 차'로 알려 줌(맞바꾸기면 그대로). 반환 { 반: { ok, reasons:[...] } }, 지금 반은 빠짐.
function homeroomMoveTargets(input, assign, key) {
  const model = homeroomModel(input);
  const i = model.raw.findIndex((s) => homeroomText(s.key) === homeroomText(key));
  if (i < 0) return {};
  const block = model.blocks[model.blockOf[i]];
  const roomOf = model.raw.map((s) => model.rooms.findIndex((room) => room.id === String(assign?.[homeroomText(s.key)] ?? "")));
  const from = roomOf[i];
  const out = {};
  model.rooms.forEach((room, r) => {
    if (r === from) return;
    const reasons = [];
    const size = roomOf.filter((x) => x === r).length;
    if (size + block.members.length > model.maxSize) reasons.push(`최대 ${model.maxSize}명이 다 참`);
    if (block.fixed >= 0 && block.fixed !== r) reasons.push("고정 학생");
    else if (!block.allowed[r]) reasons.push(model.label[r] ? `학급 단위 과목 '${model.label[r]}' 반` : "학급 단위 과목을 고른 학생");
    for (const m of block.members) for (const p of model.partners[m]) if (roomOf[p] === r) reasons.push(`분리 조건(학번 ${homeroomText(model.raw[p].key)})`);
    out[room.id] = { ok: !reasons.length, reasons: [...new Set(reasons)], members: block.members.map((m) => homeroomText(model.raw[m].key)) };
  });
  return out;
}

// 손으로 옮긴 뒤 지표 다시 계산(꼭 지킬 것 검사 포함).
function homeroomEvaluate(input, assign, info = {}) {
  const model = homeroomModel(input);
  const roomOf = Int32Array.from(model.raw.map((s) => Math.max(0, model.rooms.findIndex((room) => room.id === String(assign?.[homeroomText(s.key)] ?? "")))));
  return homeroomBuildResult(model, roomOf, { ...info, signature: homeroomSignature(input), hard: model.issues.filter((issue) => issue.severity === "error") });
}

if (typeof module !== "undefined" && module.exports) Object.assign(module.exports, { homeroomMoveTargets, homeroomEvaluate });
