// 올해 파일 올리기(2026-12-09, 선생님 "올해는 이 파일로 작업 해야되니까 업로드 해서 쓸 수 있게"): 순수 읽기, 화면 없음.
// 세 가지 엑셀을 알아본다(모양만 보고, 학교마다 열 순서가 조금 달라도 머리글 글자로 찾음).
//  ① 블록 배정 파일(압핀 업로드용·학생과목선택(학적포함)): 학생마다 과목 열에 블록 글자(A~G), 같은 과목 열이 여럿이면 그 순번 = 구분(교사 자리)
//  ② 반 편성 결과 파일(전체편성결과·필수조건검증): 고유번호·성별·현재 반/번호·새 반/번호·성적·선택과목 ○, 분리·합반 쌍
//  ③ 시간표 시뮬레이션 파일(블록시간표): 요일 × 교시 칸에 'F블록'·'창체'
// 학생 이름은 화면 확인용으로만 돌려주고(이 PC 안), 이 파일은 네트워크·저장소를 쓰지 않는다.
// sheets: [{ name, rows: [[칸, …], …] }] (xlsx-parser.js parseWorkbook 결과와 같은 모양)

function yearfileText(value) {
  return String(value ?? "").trim();
}

function yearfileCompact(value) {
  return yearfileText(value).replace(/\s+/g, "");
}

function yearfileNum(value) {
  const n = Number(yearfileText(value));
  return Number.isFinite(n) && yearfileText(value) !== "" ? n : null;
}

function yearfileFindRow(rows, test, limit = 12) {
  for (let i = 0; i < Math.min(rows.length, limit); i += 1) if (test((rows[i] || []).map(yearfileCompact), i)) return i;
  return -1;
}

// 어떤 파일인지: 시트마다 종류를 붙여 돌려준다. 모르는 시트는 빠짐.
function yearfileDetect(sheets) {
  const out = [];
  for (const sheet of sheets || []) {
    const rows = sheet?.rows || [];
    if (yearfileFindRow(rows, (r) => r.includes("고유번호") && r.some((v) => v.startsWith("신학급"))) >= 0) out.push({ kind: "homeroom", sheet });
    else if (yearfileFindRow(rows, (r) => r.includes("구분") && r.some((v) => v.startsWith("학번"))) >= 0) out.push({ kind: "pairs", sheet });
    else if (yearfileFindRow(rows, (r) => r[0] === "요일" && r.includes("1교시")) >= 0 && rows.some((row) => (row || []).some((v) => /^[A-Za-z]블록$/.test(yearfileCompact(v))))) out.push({ kind: "timetable", sheet });
    else if (yearfileFindRow(rows, (r) => r.includes("학년") && r.includes("반") && r.some((v) => v.startsWith("성명"))) >= 0) out.push({ kind: "blocks", sheet, withCurrent: yearfileFindRow(rows, (r) => r.includes("현재학번")) >= 0 });
  }
  return out;
}

// ① 블록 배정 파일. 학적 포함 시트가 있으면 그것을(현재 반·번호·학번까지), 없으면 업로드용 시트.
function yearfileReadBlocks(sheets) {
  const found = yearfileDetect(sheets).filter((item) => item.kind === "blocks");
  const pick = found.find((item) => item.withCurrent) || found[0];
  if (!pick) return { error: "블록 배정 시트(학년·반·번호·성명 머리글)를 찾지 못했습니다." };
  const rows = pick.sheet.rows;
  const h = yearfileFindRow(rows, (r) => r.includes("학년") && r.includes("반") && r.some((v) => v.startsWith("성명")));
  const head = (rows[h] || []).map(yearfileCompact);
  const top = (rows[h - 1] || []).map(yearfileText);
  const col = (name, from = 0) => head.findIndex((v, i) => i >= from && v === name);
  const cur = { grade: col("현재학년"), classroom: col("현재반"), number: col("현재번호"), id: col("현재학번") };
  const nameCol = head.findIndex((v) => v.startsWith("성명"));
  const next = { grade: head.lastIndexOf("학년", nameCol), classroom: head.lastIndexOf("반", nameCol), number: head.lastIndexOf("번호", nameCol) };
  const issues = [];
  // 과목 열: 이름 줄(h-1)의 이름, 같은 이름이 이어지면 구분 1·2·3
  const columns = [];
  const seen = new Map();
  for (let c = nameCol + 1; c < Math.max(top.length, head.length); c += 1) {
    const name = top[c];
    if (!name) continue;
    const slot = (seen.get(name) || 0) + 1;
    seen.set(name, slot);
    columns.push({ col: c, name, slot, credits: yearfileNum(rows[h]?.[c]) });
  }
  if (!columns.length) return { error: "과목 열을 찾지 못했습니다(성명 칸 오른쪽, 위 줄에 과목 이름)." };
  const courses = [...seen.entries()].map(([name, slots]) => ({ name, slots, credits: columns.find((item) => item.name === name && item.credits !== null)?.credits ?? null }));
  const students = [];
  const sizes = new Map();
  for (let r = h + 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const g = yearfileText(row[next.grade]);
    const k = yearfileText(row[next.classroom]);
    const n = yearfileText(row[next.number]);
    if (!g && !k && !n) continue;
    if (!g || !k || !n) { issues.push({ type: "row", message: `${r + 1}행: 학년·반·번호가 비어 있어 뺐습니다.` }); continue; }
    const picks = [];
    const used = new Map();
    for (const column of columns) {
      const value = yearfileCompact(row[column.col]).toUpperCase().replace(/블록$/, "");
      if (!value) continue;
      if (!/^[A-Z]$/.test(value)) { issues.push({ type: "cell", message: `${r + 1}행 ${column.name}: '${yearfileText(row[column.col])}' 는 블록 글자가 아닙니다.` }); continue; }
      if (used.has(value)) issues.push({ type: "clash", message: `${g}-${k}-${n}: ${used.get(value)}·${column.name} 이(가) 둘 다 ${value}블록입니다.` });
      used.set(value, column.name);
      picks.push({ course: column.name, block: value, slot: column.slot });
      const key = `${column.name}|${value}|${column.slot}`;
      sizes.set(key, (sizes.get(key) || 0) + 1);
    }
    const current = cur.grade >= 0 ? { grade: yearfileText(row[cur.grade]), classroom: yearfileText(row[cur.classroom]), number: yearfileText(row[cur.number]) } : null;
    students.push({ current, currentKey: current ? `${current.grade}-${current.classroom}-${current.number}` : "", studentId: cur.id >= 0 ? yearfileText(row[cur.id]) : "",
      next: { grade: g, classroom: k, number: n }, name: yearfileText(row[nameCol]), picks });
  }
  const sections = [...sizes.entries()].map(([key, size]) => { const [course, block, slot] = key.split("|"); return { course, block, slot: Number(slot), size }; })
    .sort((a, b) => a.course.localeCompare(b.course, "ko") || a.block.localeCompare(b.block) || a.slot - b.slot);
  const blocks = [...new Set(sections.map((s) => s.block))].sort();
  const semester = /2\s*학기/.test(columns.map((c) => c.name).join(" ")) && !/1\s*학기/.test(columns.map((c) => c.name).join(" ")) ? "2" : /1\s*학기/.test(columns.map((c) => c.name).join(" ")) ? "1" : "";
  return { kind: "blocks", sheet: pick.sheet.name, withCurrent: Boolean(pick.withCurrent), semester, courses, students, sections, blocks, issues };
}

// 블록 배정 → 6단계 내년 반 배정표 모양 { '현학년-반-번호': { classroom, number } } (현재 반·번호가 있을 때만)
function yearfileClassMap(blocksRead) {
  const map = {};
  for (const s of blocksRead?.students || []) if (s.currentKey) map[s.currentKey] = { classroom: s.next.classroom, number: Number(s.next.number) || s.next.number };
  return map;
}

// ② 반 편성 결과. 열은 머리글 글자로 찾는다. 선택과목 칸은 ○(또는 O·V·1).
function yearfileReadHomeroom(sheets) {
  const item = yearfileDetect(sheets).find((x) => x.kind === "homeroom");
  if (!item) return { error: "반 편성 결과 시트(고유번호·신학급 머리글)를 찾지 못했습니다." };
  const rows = item.sheet.rows;
  const h = yearfileFindRow(rows, (r) => r.includes("고유번호") && r.some((v) => v.startsWith("신학급")));
  const head = (rows[h] || []).map(yearfileCompact);
  const find = (test) => head.findIndex(test);
  const c = { id: find((v) => v === "고유번호"), name: find((v) => v === "성명"), gender: find((v) => v === "성별"), curRoom: find((v) => v.startsWith("현재학급")), curNo: find((v) => v === "현재번호"),
    newRoom: find((v) => v.startsWith("신학급")), newNo: find((v) => v === "신번호"), avg: find((v) => v === "전체평균" || v === "평균"), tier: find((v) => v === "성적구간") };
  const subj = { ko: find((v) => v.startsWith("국어")), ma: find((v) => v.startsWith("수학")), en: find((v) => v.startsWith("영어")) };
  const used = new Set([...Object.values(c), ...Object.values(subj)].filter((v) => v >= 0));
  const courseCols = head.map((v, i) => ({ i, name: yearfileText(rows[h][i]) })).filter((x) => x.name && !used.has(x.i));
  const roomPart = (value) => { const parts = yearfileText(value).split(/[-\s]/).filter(Boolean); return parts.length >= 2 ? { grade: parts[0], classroom: parts[1] } : { grade: "", classroom: parts[0] || "" }; };
  const tierOf = { 상: 0, 중: 1, 하: 2 };
  const students = [];
  for (let r = h + 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const id = yearfileText(row[c.id]);
    if (!id) continue;
    const g = yearfileText(row[c.gender]);
    const cur = roomPart(row[c.curRoom]);
    const nxt = roomPart(row[c.newRoom]);
    const courses = courseCols.filter((x) => /^[○oOvV✓1]$/.test(yearfileText(row[x.i]))).map((x) => x.name);
    students.push({ key: id, name: yearfileText(row[c.name]), gender: /^여|^F/i.test(g) ? "F" : /^남|^M/i.test(g) ? "M" : "",
      current: { grade: cur.grade, classroom: cur.classroom, number: yearfileText(row[c.curNo]) }, next: { grade: nxt.grade, classroom: nxt.classroom, number: yearfileText(row[c.newNo]) },
      score: c.avg >= 0 ? yearfileNum(row[c.avg]) : null, tier: c.tier >= 0 && yearfileText(row[c.tier]) in tierOf ? tierOf[yearfileText(row[c.tier])] : null,
      subjects: { ko: subj.ko >= 0 ? yearfileNum(row[subj.ko]) : null, ma: subj.ma >= 0 ? yearfileNum(row[subj.ma]) : null, en: subj.en >= 0 ? yearfileNum(row[subj.en]) : null }, courses });
  }
  const pairs = yearfileReadPairs(sheets);
  return { kind: "homeroom", sheet: item.sheet.name, students, courses: courseCols.map((x) => x.name), separate: pairs.separate, together: pairs.together, issues: pairs.issues };
}

// 분리·합반 쌍(필수조건검증 시트): 구분 + 학번A·학번B. 시트가 없으면 빈 목록.
function yearfileReadPairs(sheets) {
  const item = yearfileDetect(sheets).find((x) => x.kind === "pairs");
  const out = { separate: [], together: [], issues: [] };
  if (!item) return out;
  const rows = item.sheet.rows;
  const h = yearfileFindRow(rows, (r) => r.includes("구분") && r.some((v) => v.startsWith("학번")));
  const head = (rows[h] || []).map(yearfileCompact);
  const kind = head.indexOf("구분");
  const keys = head.map((v, i) => (v.startsWith("학번") ? i : -1)).filter((i) => i >= 0);
  for (let r = h + 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const k = yearfileText(row[kind]);
    const ids = keys.map((i) => yearfileText(row[i]).replace(/[^0-9]/g, "")).filter(Boolean);
    if (ids.length < 2) continue;
    if (/합/.test(k)) out.together.push(ids); else if (/분/.test(k)) out.separate.push(ids);
  }
  return out;
}

// ③ 블록 시간표: { A: ['월5', '화2', …], … }, 창체 칸 목록.
function yearfileReadTimetable(sheets) {
  const item = yearfileDetect(sheets).find((x) => x.kind === "timetable");
  if (!item) return { error: "블록 시간표 시트(요일·1교시 머리글, 칸에 'A블록')를 찾지 못했습니다." };
  const rows = item.sheet.rows;
  const h = yearfileFindRow(rows, (r) => r[0] === "요일" && r.includes("1교시"));
  const head = (rows[h] || []).map(yearfileCompact);
  const periods = head.map((v) => Number((v.match(/^(\d+)교시$/) || [])[1]) || 0);
  const blocks = {};
  const creative = [];
  const days = ["월", "화", "수", "목", "금", "토"];
  for (let r = h + 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const day = yearfileCompact(row[0]).slice(0, 1);
    if (!days.includes(day)) break;
    for (let c = 1; c < row.length; c += 1) {
      const v = yearfileCompact(row[c]);
      if (!v || !periods[c]) continue;
      const m = v.match(/^([A-Za-z])블록$/);
      if (m) (blocks[m[1].toUpperCase()] = blocks[m[1].toUpperCase()] || []).push(`${day}${periods[c]}`);
      else if (/창체|창의/.test(v)) creative.push(`${day}${periods[c]}`);
    }
  }
  const issues = [];
  for (const [letter, times] of Object.entries(blocks)) {
    const perDay = new Map();
    for (const t of times) perDay.set(t[0], (perDay.get(t[0]) || 0) + 1);
    if ([...perDay.values()].some((n) => n > 1)) issues.push({ type: "twice", message: `${letter}블록이 하루에 두 번 있습니다.` });
  }
  return { kind: "timetable", sheet: item.sheet.name, blocks, creative, issues };
}

// 여러 파일을 한꺼번에: 올린 순서와 상관없이 종류별로 읽는다.
function yearfileReadAll(files) {
  const out = { blocks: [], homeroom: null, timetable: null, unknown: [] };
  for (const file of files || []) {
    const kinds = yearfileDetect(file.sheets).map((x) => x.kind);
    if (kinds.includes("homeroom")) out.homeroom = { file: file.name, ...yearfileReadHomeroom(file.sheets) };
    else if (kinds.includes("timetable")) out.timetable = { file: file.name, ...yearfileReadTimetable(file.sheets) };
    else if (kinds.includes("blocks")) out.blocks.push({ file: file.name, ...yearfileReadBlocks(file.sheets) });
    else out.unknown.push(file.name);
  }
  return out;
}

// ---- 6단계에 넣을 모양으로 바꾸기(화면은 yearfile-view.js) ----

// 학번(예 10312 = 1학년 3반 12번)을 '현학년-반-번호' 열쇠로. 모양이 다르면 빈 글자.
function yearfileKeyFromId(id) {
  const digits = yearfileText(id).replace(/[^0-9]/g, "");
  const m = digits.match(/^(\d)(\d{2})(\d{2})$/);
  return m ? `${Number(m[1])}-${Number(m[2])}-${Number(m[3])}` : "";
}

function yearfileCurrentKey(current) {
  if (!current || !current.grade || !current.classroom || !current.number) return "";
  const part = (v) => { const s = yearfileCompact(v).replace(/(학년|반|번)$/, ""); return /^\d+$/.test(s) ? String(Number(s)) : s; };
  return `${part(current.grade)}-${part(current.classroom)}-${part(current.number)}`;
}

// 반 편성 결과 → 내년 반 배정표 { '현학년-반-번호': { classroom, number } }
function yearfileClassMapFromHomeroom(homeroom) {
  const map = {};
  for (const s of homeroom?.students || []) {
    const key = yearfileCurrentKey(s.current);
    if (key && s.next?.classroom) map[key] = { classroom: s.next.classroom, number: Number(s.next.number) || s.next.number };
  }
  return map;
}

// 반 편성 결과 → 학급 편성(G2)이 쓸 자료. 이름은 빼고 열쇠(현학년-반-번호)로만. 성적은 이 PC 교육과정 자료에만 둔다.
function yearfileHomeroomData(homeroom, file = "") {
  const students = [];
  const issues = [];
  for (const s of homeroom?.students || []) {
    const key = yearfileCurrentKey(s.current);
    if (!key) { issues.push("현재 반·번호가 빈 학생이 있어 뺐습니다."); continue; }
    students.push({ key, gender: s.gender || "", score: s.score ?? null, tier: s.tier ?? null, subjects: s.subjects || {}, courses: s.courses || [],
      next: s.next?.classroom ? { classroom: s.next.classroom, number: s.next.number || "" } : null });
  }
  const known = new Set(students.map((s) => s.key));
  const pairs = (list) => (list || []).map((ids) => ids.map(yearfileKeyFromId)).filter((keys) => {
    const ok = keys.length >= 2 && keys.every((k) => known.has(k));
    if (!ok) issues.push(`학번을 학생과 맞추지 못한 쌍이 있습니다(${keys.filter((k) => !known.has(k)).length}명).`);
    return ok;
  });
  const grade = students[0]?.key.split("-")[0] || "";
  return { grade, file, savedAt: new Date().toISOString(), students, separate: pairs(homeroom?.separate), together: pairs(homeroom?.together), issues: [...new Set(issues)] };
}

// 블록 시간표 → 6단계 '블록 요일·교시' 칸 글자 { a: '월5,화3,…' }. 6단계 칸은 블록 글자를 소문자로 찾는다(classSectionsBuildInput).
function yearfileBlockTimes(timetable) {
  return Object.fromEntries(Object.entries(timetable?.blocks || {}).sort(([a], [b]) => a.localeCompare(b)).map(([letter, times]) => [letter.toLowerCase(), times.join(",")]));
}

// 블록 배정 파일 → 6단계 지금 결과의 분반·학생 고정.
// result: 6단계 sectionResult(sections[id, courseName, ord, blockId, blockLetter], blocks[id, letter]).
// 과목마다 파일의 분반(블록·순번 차례)과 앱의 분반(ord 차례)을 하나씩 짝짓는다. 분반 수가 다르면 그 과목은 넘기고 알려 준다.
function yearfilePins(blocksRead, result) {
  const problems = [];
  const sections = {};
  const students = {};
  const blockOf = new Map((result?.blocks || []).map((b) => [String(b.letter).toUpperCase(), b.id]));
  const appByCourse = new Map();
  for (const s of result?.sections || []) {
    const name = yearfileCompact(s.courseName);
    if (!appByCourse.has(name)) appByCourse.set(name, []);
    appByCourse.get(name).push(s);
  }
  const fileByCourse = new Map();
  for (const s of blocksRead?.sections || []) {
    const name = yearfileCompact(s.course);
    if (!fileByCourse.has(name)) fileByCourse.set(name, []);
    fileByCourse.get(name).push(s);
  }
  const idOf = new Map();
  const skipped = [];
  for (const [name, list] of fileByCourse) {
    const app = (appByCourse.get(name) || []).slice().sort((a, b) => a.ord - b.ord);
    if (!app.length) { skipped.push(list[0].course); continue; }
    if (app.length !== list.length) { problems.push(`${list[0].course}: 파일 ${list.length}분반, 6단계 ${app.length}분반이라 넘겼습니다(4단계·6단계 분반 수를 맞추세요).`); continue; }
    const missing = [...new Set(list.map((s) => s.block).filter((letter) => !blockOf.has(letter)))];
    if (missing.length) { problems.push(`${list[0].course}: 6단계에 ${missing.join("·")}블록이 없습니다(블록 수를 늘리세요).`); continue; }
    list.forEach((s, i) => { sections[app[i].id] = blockOf.get(s.block); idOf.set(`${name}|${s.block}|${s.slot}`, app[i].id); });
  }
  if (skipped.length) problems.push(`6단계 이동 분반에 없는 과목(학급 단위 등이면 괜찮음): ${skipped.join(", ")}`);
  let missingKey = 0;
  for (const st of blocksRead?.students || []) {
    const key = st.currentKey ? yearfileCurrentKey(st.current) : "";
    if (!key) { missingKey += 1; continue; }
    const ids = st.picks.map((p) => idOf.get(`${yearfileCompact(p.course)}|${p.block}|${p.slot}`)).filter(Boolean);
    if (ids.length) students[key] = ids;
  }
  if (missingKey) problems.push(`현재 반·번호가 없는 학생 ${missingKey}명은 고정하지 못했습니다(학적 포함 시트를 올리세요).`);
  return { sections, students, problems };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { yearfileDetect, yearfileReadBlocks, yearfileClassMap, yearfileReadHomeroom, yearfileReadPairs, yearfileReadTimetable, yearfileReadAll,
    yearfileKeyFromId, yearfileCurrentKey, yearfileClassMapFromHomeroom, yearfileHomeroomData, yearfileBlockTimes, yearfilePins };
}
