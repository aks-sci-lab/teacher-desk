"use strict";
// 과목별 인원 표 바로 올리기(선생님 2026-12-22 "이 파일도 바로 올릴 수 있게 해줘").
// - 학생 한 명씩 적힌 결과가 아니라 '과목 / 인원 수 / 개설 학급수'만 학기별로 적은 표(…수강신청결과(3차))를 2단계 결과 자리에서 그대로 읽는다.
// - 읽은 과목은 차수 자료의 과목 열(courses)에 인원을 적어 둔다: course.tally = { enrollment, students, classes }. 학생은 만들지 않는다.
//   4단계 집계(aggregateRecords)가 그 학년에 학생이 없으면 이 인원을 쓰므로 4단계 확정 → 폐강 과목 빼기 → 5단계 시수 통계가 그대로 이어진다.
// - 학생별 결과가 이미 있는 학년은 덮지 않는다(앞 차수에서 복사해 온 것만 바꾼다).
var summaryView = null;   // { fileName, parsed, round, phase: "check"|"done", names: { "1:0": "편제표 이름" }, done }

function summaryText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function summaryNumber(value) {
  const text = String(value ?? "").replace(/[,명\s]/g, "");
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : null;
}

function summaryLabel(row) {
  const column = (row || []).findIndex((value) => summaryText(value));
  return { column, text: column < 0 ? "" : summaryText(row[column]).replace(/\s+/g, "") };
}

var SUMMARY_ROWS = { enrollment: /^(?:신청)?인원수?$/, ratio: /^인원수?[/÷]/, classCount: /^개설(?:학급|반|분반)수?$/, average: /^학급당(?:학생|인원)수?$/ };

function summaryRowKind(text) {
  return Object.keys(SUMMARY_ROWS).find((kind) => SUMMARY_ROWS[kind].test(text)) || "";
}

// 시트 하나 읽기. 이 양식이 아니면 null.
function parseSummarySheet(sheet) {
  const rows = sheet?.rows || [];
  const heads = rows.flatMap((row, index) => summaryLabel(row).text === "과목" ? [index] : []);
  if (!heads.length || !heads.some((index) => [1, 2, 3, 4].some((step) => summaryRowKind(summaryLabel(rows[index + step]).text) === "enrollment"))) return null;
  const top = rows.slice(0, heads[0]).map((row) => (row || []).map(summaryText).filter(Boolean).join(" "));
  const title = top.find((line) => /수강\s*신청|선택\s*과목/.test(line)) || top.find(Boolean) || "";
  const named = `${title} ${sheet.name || ""}`;
  const current = named.match(/현\s*([12])\s*학년/)?.[1];
  const target = current ? String(Number(current) + 1) : top.join(" ").match(/([23])\s*학년/)?.[1] || String(sheet.name || "").match(/([23])\s*학년/)?.[1] || "";
  const beside = (test) => {
    for (const row of rows.slice(0, heads[0])) {
      const at = (row || []).findIndex((value) => test.test(summaryText(value).replace(/\s+/g, "")));
      const value = at < 0 ? null : row.slice(at + 1).map(summaryNumber).find((number) => number !== null);
      if (value) return value;
    }
    return 0;
  };
  const students = beside(/^(?:총|전체|재적)학생수?$/), perClass = beside(/^학급당(?:학생|인원)수?$/);
  const result = { sheetName: sheet.name || "", title, grade: target ? String(Number(target) - 1) : "", targetGrade: target, round: named.match(/(\d+)\s*차/)?.[1] || "",
    students, classes: students && perClass ? Math.round(students / perClass) : 0, courses: [], blocks: [], unread: [], notes: [] };

  const unread = (index, text, reason) => {
    const last = result.unread.at(-1);
    if (last && last.to === index && last.reason === reason) { last.to = index + 1; if (text) last.text = last.text ? `${last.text} / ${text}` : text; }
    else result.unread.push({ from: index + 1, to: index + 1, text, reason });
  };
  let semester = "", block = null;
  for (let index = Math.max(0, heads[0] - 3); index < rows.length; index++) {
    const row = rows[index] || [];
    const label = summaryLabel(row);
    if (label.column < 0) { block = null; continue; }
    const term = label.text.match(/^(?:([123])학년)?([12])학기$/);
    if (term) {
      semester = term[2];
      block = null;
      if (term[1] && target && term[1] !== target) result.notes.push(`${index + 1}줄은 ${term[1]}학년이라고 적혀 있어요. 이 시트는 ${target}학년으로 읽었어요.`);
      continue;
    }
    if (index < heads[0]) continue;
    if (label.text !== "과목") {
      const names = row.filter((value) => summaryText(value) && summaryNumber(value) === null).map(summaryText);
      unread(index, names.join(", "), "줄 이름(과목·인원 수·개설 학급수)이 없는 줄이에요");
      continue;
    }
    // '과목' 줄부터 아래로 '인원 수 · 개설 학급수' 줄이 한 묶음이다.
    const found = {};
    let end = index;
    for (let next = index + 1; next < rows.length; next++) {
      const kind = summaryRowKind(summaryLabel(rows[next]).text);
      if (!kind || found[kind]) break;
      found[kind] = rows[next];
      end = next;
    }
    const total = row.findIndex((value) => /^총(?:개설)?(?:학급|반)수$/.test(summaryText(value).replace(/\s+/g, "")));
    if (!block) { block = { semester, courses: [], from: index + 1 }; result.blocks.push(block); }
    for (let column = label.column + 1; column < (total < 0 ? row.length : total); column++) {
      const name = summaryText(row[column]);
      const enrollment = summaryNumber(found.enrollment?.[column]);
      if (!name && enrollment === null) continue;
      if (!name || enrollment === null || !Number.isInteger(enrollment) || !semester) {
        unread(index, name || `${enrollment}명`, !name ? "인원은 있는데 과목 이름이 없어요" : !semester ? "몇 학기인지 적혀 있지 않아요" : "인원 수를 읽지 못했어요");
        continue;
      }
      const count = summaryNumber(found.classCount?.[column]);
      const course = { semester, name, enrollment, classCount: Number.isInteger(count) ? count : null, row: index + 1 };
      if (course.classCount === null) result.notes.push(`${name}(${semester}학기): 개설 학급수가 비어 있어 인원으로 계산한 값을 써요.`);
      block.courses.push(course);
      result.courses.push(course);
    }
    index = end;
  }
  summaryGroups(result);
  const seen = new Set();
  for (const course of result.courses) {
    const key = `${course.semester}|${normalizeResultCourseName(course.name)}`;
    if (seen.has(key)) result.notes.push(`${course.name}(${course.semester}학기)이(가) 두 번 적혀 있어 둘 다 읽었어요.`);
    seen.add(key);
  }
  return result;
}

// 묶음의 인원 합 = 학생 수 × 고르는 과목 수. 나누어떨어지면 '택n', 아니면 그 학기의 다음 묶음과 합쳐 다시 본다.
function summaryGroups(sheet) {
  for (const semester of ["1", "2"]) {
    let waiting = [];
    const used = new Map();
    for (const block of sheet.blocks.filter((item) => item.semester === semester)) {
      waiting.push(...block.courses);
      const picks = sheet.students ? waiting.reduce((sum, course) => sum + course.enrollment, 0) / sheet.students : 0;
      if (Math.round(picks) < 1 || Math.abs(picks - Math.round(picks)) > 0.02) continue;
      const base = `택${Math.round(picks)}`;
      used.set(base, (used.get(base) || 0) + 1);
      for (const course of waiting) course.group = used.get(base) > 1 ? `${base} (${used.get(base)})` : base;
      waiting = [];
    }
    if (waiting.length && sheet.students) {
      const sum = waiting.reduce((total, course) => total + course.enrollment, 0);
      sheet.notes.push(`${semester}학기 ${waiting[0].name} 등 ${waiting.length}과목은 인원 합(${sum}명)이 학생 수(${sheet.students}명)로 나누어떨어지지 않아요. 인원을 한 번 확인해 주세요.`);
    }
  }
}

// 엑셀 전체 읽기. 이 양식의 시트가 하나도 없으면 null(원래 학생별 결과 읽기로 넘어간다).
function parseResultSummary(sheets, fileName = "") {
  const grades = [], skipped = [];
  for (const sheet of sheets || []) {
    const parsed = parseSummarySheet(sheet);
    const name = sheet?.name || "이름 없는 시트";
    if (!parsed) { if ((sheet?.rows || []).some((row) => summaryLabel(row).column >= 0)) skipped.push({ name, reason: "과목별 인원 표가 아니에요" }); continue; }
    if (sheet.hidden) skipped.push({ name, reason: "엑셀에서 숨겨 둔 시트예요" });
    else if (!parsed.grade) skipped.push({ name, reason: "몇 학년 표인지 적혀 있지 않아요" });
    else if (!parsed.students) skipped.push({ name, reason: "총 학생 수를 찾지 못했어요" });
    else if (!parsed.courses.length) skipped.push({ name, reason: "읽은 과목이 없어요" });
    else if (grades.some((item) => item.grade === parsed.grade)) skipped.push({ name, reason: `${parsed.targetGrade}학년 표가 앞에 이미 있어요` });
    else grades.push(parsed);
  }
  if (!grades.length && !skipped.some((item) => !/표가 아니에요/.test(item.reason))) return null;
  const year = String(fileName).match(/(20\d{2})\s*학년도/)?.[1] || grades.map((item) => item.title.match(/(20\d{2})\s*학년도/)?.[1]).find(Boolean) || "";
  return { grades: grades.sort((a, b) => a.grade - b.grade), skipped, year,
    round: grades.map((item) => item.round).find(Boolean) || String(fileName).match(/(\d+)\s*차/)?.[1] || "" };
}

// 편제표와 과목 이름 맞춰 보기. subjects = collectApplicationSubjects 의 그 학년 과목. → { unknown: [{ index, name, semester, close, names }], moved: [편제표와 학기가 다른 과목], missing: [이름(학기)] }
function summaryCompare(sheet, subjects) {
  const key = (name) => normalizeResultCourseName(name);
  const loose = (name) => key(name).replace(/[^가-힣a-zA-Z0-9]/g, "").replace(/[와과및의]/g, "");
  const list = (subjects || []).filter((item) => !item.separate);
  if (!list.length) return null;
  const known = new Set(list.map((item) => key(item.subject)));
  const file = new Set(sheet.courses.map((course) => key(course.name)));
  const rest = [...new Set(list.filter((item) => !file.has(key(item.subject))).map((item) => summaryText(item.subject)))];
  const unknown = sheet.courses.flatMap((course, index) => known.has(key(course.name)) ? [] : [{ index, name: course.name, semester: course.semester, names: rest,
    close: rest.find((name) => loose(name) === loose(course.name)) || "" }]);
  const terms = new Map();
  for (const item of list) terms.set(key(item.subject), `${terms.get(key(item.subject)) || ""}${item.semester || "12"}`);
  const moved = sheet.courses.filter((course) => known.has(key(course.name)) && !terms.get(key(course.name)).includes(course.semester)).map((course) => `${course.name}: 표는 ${course.semester}학기, 편제표는 ${course.semester === "1" ? 2 : 1}학기`);
  const taken = new Set(unknown.map((item) => item.close).filter(Boolean));
  const here = new Set(sheet.courses.map((course) => `${key(course.name)}|${course.semester}`));
  const missing = [];
  for (const item of list) {
    const name = summaryText(item.subject);
    const own = String(item.semester || "").split("·").filter((term) => /^[12]$/.test(term));
    // 두 학기 과목은 한 학기에만 열려도 있는 것으로 본다.
    if (taken.has(name) || (own.length === 1 ? here.has(`${key(name)}|${own[0]}`) : file.has(key(name)))) continue;
    const label = own.length === 1 ? `${name}(${own[0]}학기)` : name;
    if (!missing.includes(label)) missing.push(label);
  }
  return { unknown, moved, missing };
}

// 읽은 시트 → 차수 자료의 그 학년 몫(round-copy.js roundReplaceGrade 가 받는 모양). names: { 과목 차례: 편제표 이름 }, groupOf(과목): 2단계에서 정한 그룹 이름
function summarySlice(sheet, { names = {}, openingPercent = 90, classes = 0, groupOf = null } = {}) {
  const slice = { students: [], courses: [], classOverrides: {}, semesterAssignments: {}, groupAssignments: {}, closures: {} };
  sheet.courses.forEach((item, index) => {
    const column = `tally-${sheet.grade}-${index}`, key = `${sheet.grade}:${column}`;
    slice.courses.push({ column, name: names[index] || item.name, semesterKey: item.semester, category: "과목", rawGroup: "", applicationCurrentGrade: sheet.grade,
      tally: { enrollment: item.enrollment, students: sheet.students, classes: sheet.classes } });
    if (item.group) slice.groupAssignments[column] = `${item.semester}학기 ${item.group}`;
    if (item.classCount !== null) {
      slice.classOverrides[key] = item.classCount;
      // 표에 개설 학급수가 적혀 있으면 기준보다 적어도 열기로 한 과목, 0이면 폐강이다.
      if (item.classCount === 0) slice.closures[key] = "closed";
      else if (item.enrollment * (classes || sheet.classes) * 100 < sheet.students * openingPercent) slice.closures[key] = "open";
    }
  });
  // 같은 묶음의 과목 가운데 2단계 그룹에 든 것이 있으면 나머지도 그 그룹 이름을 따른다(한 묶음이 두 줄로 갈라지지 않게).
  if (groupOf) for (const label of new Set(Object.values(slice.groupAssignments))) {
    const members = slice.courses.filter((course) => slice.groupAssignments[course.column] === label);
    const set = new Set(members.map(groupOf).filter(Boolean));
    if (set.size === 1) for (const course of members) slice.groupAssignments[course.column] = `${course.semesterKey}학기 ${[...set][0]}`;
  }
  return slice;
}

// ---- 앱 연결 ----
// 이 양식이면 확인 팝업을 열고 true. app.js handleWorkbook 이 학생별 결과로 읽기 전에 부른다.
function openResultSummary(sheets, fileName) {
  const parsed = parseResultSummary(sheets, fileName);
  if (!parsed) return false;
  if (typeof clearResultImportPreview === "function") clearResultImportPreview();
  summaryView = { fileName, parsed, round: parsed.round || String(state.currentRound), phase: "check", names: {}, compare: {} };
  for (const sheet of parsed.grades) {
    let subjects = null;
    try { subjects = collectApplicationSubjects({ includeExcluded: true, currentGrade: sheet.grade })?.[sheet.targetGrade]; } catch { subjects = null; }
    summaryView.compare[sheet.grade] = summaryCompare(sheet, subjects);
    for (const item of summaryView.compare[sheet.grade]?.unknown || []) if (item.close) summaryView.names[`${sheet.grade}:${item.index}`] = item.close;
  }
  const dialog = summaryDialog();
  if (!dialog.open) dialog.showModal();
  renderSummary();
  status.style.color = "#596780";
  status.textContent = "과목별 인원 표를 읽었어요. 확인 창에서 읽은 내용을 보고 반영하세요.";
  return true;
}

// 그 차수의 그 학년에 지금 무엇이 있는지 → { use: 반영할지, text }
function summaryTarget(round, grade) {
  const data = roundStatusData(round);
  if (isRoundLocked(round)) return { use: false, text: `${round}차는 이미 확정했어요. 4단계에서 확정을 해제한 뒤 다시 올려 주세요.` };
  const count = (data?.students || []).filter((student) => String(student.grade) === grade).length;
  const source = state.rounds?.[round]?.gradeSources?.[grade];
  if (count && source?.kind !== "copy") return { use: false, text: `${round}차에 학생별 결과 ${count}명이 이미 있어서 그대로 둬요. 학생별 결과가 더 자세해요.` };
  if (count) return { use: true, text: `${round}차에는 ${source.round}차에서 복사한 학생별 결과가 있어요. 이 표로 바꿔요. ${source.round}차 결과는 그대로예요.` };
  if (roundGradeTally(data, grade)) return { use: true, text: `${round}차에 앞서 올린 표를 이 표로 바꿔요. 4단계에서 고친 학급 수와 개설·폐강도 이 표 값으로 바뀌어요.` };
  return { use: true, text: "" };
}

function applySummary() {
  const { parsed, round, fileName, names } = summaryView;
  if (typeof isWorkspaceStorageProtected === "function" && isWorkspaceStorageProtected()) throw new Error("저장 원본을 먼저 복원하세요.");
  const sheets = parsed.grades.filter((sheet) => summaryTarget(round, sheet.grade).use);
  if (!sheets.length) throw new Error("반영할 학년이 없어요.");
  let openingPercent = 90;
  try { openingPercent = aggregateThresholds().openingPercent; } catch { /* 기본값 */ }
  if (!Object.hasOwn(state.rounds, round)) { state.rounds[round] = null; state.roundClosures[round] = {}; }
  if (round !== String(state.currentRound)) switchRound(round);
  state.applicationImportRevision++;
  const groups = typeof getApplicationGroupSettings === "function" ? getApplicationGroupSettings() : [];
  for (const sheet of sheets) {
    const picked = Object.fromEntries(sheet.courses.map((_, index) => [index, names[`${sheet.grade}:${index}`]]).filter(([, name]) => name));
    const slice = summarySlice(sheet, { names: picked, openingPercent, classes: Number(nextYearClassBases()[sheet.targetGrade]) || 0,
      groupOf: (course) => applicationGroupForCourse(course, sheet.grade, groups)?.name || "" });
    writeRoundGrade(round, sheet.grade, slice, { kind: "tally", round, at: new Date().toISOString() });
    state.rounds[round].gradeFiles = { ...state.rounds[round].gradeFiles, [sheet.grade]: fileName };
  }
  state.rounds[round].fileName = state.fileName = resultFileNameLabel(state.rounds[round]);
  $("#fileName").textContent = state.fileName;
  renderRoundStatus();
  renderWorkflowLayout();
  if (!persistState()) throw new Error("화면에는 반영했지만 저장하지 못했어요. 위쪽 저장 경고를 확인해 주세요.");
  summaryView.phase = "done";
  summaryView.done = sheets.map((sheet) => `${sheet.targetGrade}학년 ${sheet.courses.length}과목`).join(", ");
  status.style.color = "#287956";
  status.textContent = `${round}차 과목별 인원 표를 반영했습니다: ${summaryView.done}. 4단계에서 확인하고 확정하세요.`;
}

function summaryDialog() {
  let dialog = document.getElementById("summaryDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML("beforeend", `<dialog class="ph-dialog cm-dialog" id="summaryDialog" aria-labelledby="summaryTitle">
    <header class="ph-head"><h2 id="summaryTitle">과목별 인원 표 올리기</h2><span id="summaryFile"></span>
      <button class="button button-quiet" type="button" data-rs-close>닫기</button></header>
    <div class="cm-body" id="summaryBody" aria-live="polite"></div></dialog>`);
  dialog = document.getElementById("summaryDialog");
  dialog.addEventListener("click", (event) => {
    if (event.target.closest("[data-rs-close]")) dialog.close();
    else if (event.target.closest("[data-rs-go]")) { dialog.close(); switchWorkflowStep(4); }
    else if (event.target.closest("[data-rs-apply]")) {
      try { applySummary(); } catch (error) { showAppToast(`반영하지 못했어요: ${error.message}`, "error"); }
      renderSummary();
    }
  });
  dialog.addEventListener("change", (event) => {
    if (event.target.dataset.rsRound !== undefined) summaryView.round = event.target.value;
    else if (event.target.dataset.rsName) summaryView.names[event.target.dataset.rsName] = event.target.value;
    else return;
    renderSummary();
  });
  dialog.addEventListener("close", () => { summaryView = null; });
  return dialog;
}

function summaryGradeHtml(sheet) {
  const target = summaryTarget(summaryView.round, sheet.grade);
  const unknown = new Map((summaryView.compare[sheet.grade]?.unknown || []).map((item) => [item.index, item]));
  const terms = ["1", "2"].map((semester) => {
    const list = sheet.courses.map((course, index) => ({ ...course, index })).filter((course) => course.semester === semester);
    if (!list.length) return "";
    const chips = list.map((course) => `<li${unknown.has(course.index) && !summaryView.names[`${sheet.grade}:${course.index}`] ? ' class="is-unknown"' : ""}><b>${escapeHtml(course.name)}</b> ${course.enrollment}명${course.classCount === null ? "" : ` · ${course.classCount}학급`}</li>`).join("");
    return `<h4>${semester}학기 <span>${list.length}과목 · 개설 ${list.reduce((sum, course) => sum + (course.classCount || 0), 0)}학급</span></h4><ul class="rs-courses">${chips}</ul>`;
  }).join("");
  const names = [...unknown.values()].map((item) => {
    const key = `${sheet.grade}:${item.index}`, value = summaryView.names[key] || "";
    return `<li class="cm-row"><label class="rs-name"><span><strong>${escapeHtml(item.name)}</strong> ${item.semester}학기</span>
      <select data-rs-name="${key}" aria-label="${escapeHtml(item.name)} 편제표 과목 고르기"><option value="">표에 적힌 이름 그대로</option>${item.names.map((name) =>
        `<option${name === value ? " selected" : ""}>${escapeHtml(name)}</option>`).join("")}</select></label></li>`;
  }).join("");
  return `<section class="cm-section"><h3>${sheet.targetGrade}학년 <span>현 ${sheet.grade}학년 ${sheet.students}명 · ${sheet.classes ? `${sheet.classes}학급 · ` : ""}${sheet.courses.length}과목 · 시트 '${escapeHtml(sheet.sheetName)}'</span></h3>
    ${target.text ? `<p class="rs-note${target.use ? "" : " is-stop"}">${escapeHtml(target.text)}</p>` : ""}${terms}
    ${names ? `<h4>편제표와 이름이 다른 과목 <span>같은 과목이면 편제표 이름을 골라 주세요</span></h4><ul>${names}</ul>` : ""}</section>`;
}

function renderSummary() {
  const body = document.getElementById("summaryBody");
  if (!summaryView || !body) return;
  const { parsed, round, fileName, phase } = summaryView;
  document.getElementById("summaryFile").textContent = fileName;
  if (phase === "done") {
    body.innerHTML = `<div class="cm-drop" role="status"><strong>${round}차 결과로 반영했어요 (${escapeHtml(summaryView.done)})</strong>
      <p>4단계에서 확인하고 확정하면 폐강 과목 빼기와 5단계 시수 통계에 이어져요.</p>
      <button class="button button-primary" type="button" data-rs-go>4단계에서 확인하기</button></div>`;
    return;
  }
  const lines = (title, texts, kind = "is-warn") => texts.length ? `<div><p class="${kind}">${title}</p><ul>${texts.map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ul></div>` : "";
  const rounds = [...new Set([...applicationRoundNumbers(), round, parsed.round].filter(Boolean))].sort((a, b) => a - b);
  const many = parsed.grades.length > 1;
  const at = (sheet, text) => many ? `${sheet.targetGrade}학년 ${text}` : text;
  const unread = parsed.grades.flatMap((sheet) => sheet.unread.map((item) =>
    at(sheet, `${item.from === item.to ? item.from : `${item.from}~${item.to}`}줄${item.text ? ` '${item.text.slice(0, 50)}'` : ""}: ${item.reason}`)));
  const unmatched = parsed.grades.map((sheet) => (summaryView.compare[sheet.grade]?.unknown || []).filter((item) => !summaryView.names[`${sheet.grade}:${item.index}`]).length);
  const unmatchedLines = parsed.grades.flatMap((sheet, index) => unmatched[index] ? [at(sheet, `${unmatched[index]}과목. 같은 과목이면 왼쪽 아래에서 편제표 이름을 골라 주세요.`)] : []);
  const chosen = (sheet) => new Set(sheet.courses.map((_, index) => summaryView.names[`${sheet.grade}:${index}`]).filter(Boolean));
  const missing = parsed.grades.flatMap((sheet) => (summaryView.compare[sheet.grade]?.missing || []).filter((label) => !chosen(sheet).has(label.replace(/\([12]학기\)$/, ""))).map((label) => at(sheet, label)));
  const noPlan = parsed.grades.filter((sheet) => !summaryView.compare[sheet.grade]).map((sheet) => `${Number($("#schoolYear").value) - Number(sheet.grade) + 1} 입학생 편제표가 없어 ${sheet.targetGrade}학년 과목 이름은 맞춰 보지 못했어요.`);
  const wrongYear = parsed.year && Number(parsed.year) !== Number($("#schoolYear").value) + 1
    ? [`파일은 ${parsed.year}학년도인데 앱은 ${Number($("#schoolYear").value) + 1}학년도 과목 신청을 준비하고 있어요. 학년도를 확인해 주세요.`] : [];
  const ready = parsed.grades.some((sheet) => summaryTarget(round, sheet.grade).use);
  const top = body.querySelector(".cm-list")?.scrollTop || 0;
  body.innerHTML = `<div class="cm-list">${parsed.grades.map(summaryGradeHtml).join("") || '<p class="ph-empty">반영할 수 있는 시트가 없어요. 오른쪽 까닭을 확인해 주세요.</p>'}</div>
    <aside class="cm-side"><label class="rs-round">몇 차 결과인가요? <select data-rs-round>${rounds.map((item) =>
      `<option value="${item}"${item === round ? " selected" : ""}>${item}차${Object.hasOwn(state.rounds, item) ? "" : " (새로 만들기)"}</option>`).join("")}</select></label>
      ${lines("학년도가 달라요", wrongYear)}
      ${lines("읽지 않은 줄", unread)}
      ${lines("읽지 않은 시트", parsed.skipped.map((item) => `${item.name}: ${item.reason}`))}
      ${lines("편제표에 없는 이름", unmatchedLines)}
      ${lines("편제표와 학기가 다른 과목", parsed.grades.flatMap((sheet) => (summaryView.compare[sheet.grade]?.moved || []).map((text) => at(sheet, text))))}
      ${lines("편제표에 있는데 표에 없는 과목", missing)}
      ${lines("확인해 주세요", [...parsed.grades.flatMap((sheet) => sheet.notes.map((note) => at(sheet, note))), ...noPlan])}
      <div><p class="is-good">이 표로 할 수 있는 것</p><p>4단계 개설 확정, 폐강 과목 빼기, 5단계 시수 통계</p></div>
      <div><p class="is-warn">학생별 결과가 있어야 하는 것</p><p>3단계 확인서, 재신청 대상자, 6단계 분반. 표에 학생 이름이 없어서 나중에 학생별 결과를 올려야 해요.</p></div>
      <div class="cm-acts"><button class="button button-primary" type="button" data-rs-apply${ready ? "" : " disabled"}>${ready ? `${round}차 결과로 반영` : "반영할 학년이 없어요"}</button></div></aside>`;
  body.querySelector(".cm-list").scrollTop = top;
}
