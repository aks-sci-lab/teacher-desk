// 6단계 [올해 파일 올리기] 팝업(2026-12-10, 선생님 "올해는 이 파일로 작업 해야되니까 업로드 해서 쓸 수 있게").
// 엑셀 여러 개를 한꺼번에 끌어 놓으면 yearfile-import.js 가 종류를 알아보고, 고른 것만 6단계에 넣는다.
//  - 반 편성 결과 → 내년 반 배정표(classMaps) + 학급 편성 자료(store.homeroom: 성별·성적·선택과목·분리/합반, 이름 없음)
//  - 블록 배정 → (반 편성 결과가 없으면) 내년 반 배정표 + 지금 그룹 분반·학생 고정(pins) 뒤 다시 계산
//  - 블록 시간표 → 지금 그룹 블록 요일·교시 칸(blockTimes)
// 성적·분리 묶음은 이 PC 교육과정 자료에만 둔다(밖으로 보내지 않음). 넣은 뒤 [되돌리기] 로 한 번에 되돌린다.

var YEARFILE_VIEW = { read: null, undo: null };

function yearfileEsc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function yearfileDialog() {
  let dialog = document.getElementById("yearfileDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML("beforeend", `<dialog class="app-dialog yf-dialog" id="yearfileDialog" aria-labelledby="yearfileTitle">
    <form method="dialog"><h3 id="yearfileTitle">올해 파일 올리기</h3>
    <p class="cs-note">올해 쓰던 엑셀(블록 배정·반 편성 결과·블록 시간표)을 한꺼번에 끌어 놓으면 무엇인지 알아보고 6단계에 넣습니다. 성적·분리 묶음은 이 PC 교육과정 자료에만 남습니다.</p>
    <label class="dropzone yf-drop" id="yearfileDrop"><strong>엑셀 파일을 여기에 끌어 놓기</strong><span>또는 눌러서 고르기(여러 개 가능)</span>
      <input class="visually-hidden-file" id="yearfileInput" type="file" accept=".xlsx" multiple></label>
    <div id="yearfileBody" role="status" aria-live="polite"></div>
    <div class="cs-actions"><button class="button button-primary" type="button" id="yearfileApply" disabled>6단계에 넣기</button>
      <button class="button" type="button" id="yearfileUndo" hidden>되돌리기</button>
      <button class="button" value="cancel">닫기</button></div></form></dialog>`);
  dialog = document.getElementById("yearfileDialog");
  const drop = dialog.querySelector("#yearfileDrop");
  drop.addEventListener("dragover", (event) => { event.preventDefault(); drop.classList.add("dragover"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragover"));
  drop.addEventListener("drop", (event) => { event.preventDefault(); drop.classList.remove("dragover"); yearfileLoad([...(event.dataTransfer?.files || [])]); });
  dialog.querySelector("#yearfileInput").addEventListener("change", (event) => { const files = [...(event.target.files || [])]; event.target.value = ""; yearfileLoad(files); });
  dialog.querySelector("#yearfileApply").addEventListener("click", () => yearfileApply());
  dialog.querySelector("#yearfileUndo").addEventListener("click", () => yearfileUndo());
  // 닫으면 읽은 파일을 비운다: 안 쓰고 닫은 파일이 다음 파일과 함께 들어가지 않게. 넣은 뒤 [되돌리기]는 그대로 남는다.
  dialog.addEventListener("close", () => { YEARFILE_VIEW.read = null; if (typeof renderClassSections === "function") renderClassSections(); });
  return dialog;
}

function yearfileOpen() {
  const dialog = yearfileDialog();
  yearfileRender();
  if (!dialog.open) dialog.showModal();
}

async function yearfileLoad(files) {
  const list = files.filter((file) => /\.xlsx$/i.test(file.name));
  const body = document.getElementById("yearfileBody");
  if (!list.length) { if (body) body.innerHTML = '<p class="cs-note is-warn">.xlsx 파일만 읽습니다.</p>'; return; }
  if (body) body.innerHTML = `<p class="cs-note">${list.length}개 파일을 읽는 중…</p>`;
  const read = [];
  for (const file of list) {
    try { read.push({ name: file.name, sheets: await parseWorkbook(await file.arrayBuffer()) }); }
    catch (error) { read.push({ name: file.name, sheets: [], error: String(error?.message || error) }); }
  }
  // 같은 종류를 또 올리면 새 것으로 바꾼다(블록 배정은 학기별로 둘까지).
  const next = yearfileReadAll(read.filter((item) => !item.error));
  const prev = YEARFILE_VIEW.read || { blocks: [], homeroom: null, timetable: null, unknown: [] };
  const blocks = [...prev.blocks.filter((old) => !next.blocks.some((item) => item.semester === old.semester)), ...next.blocks];
  YEARFILE_VIEW.read = { blocks, homeroom: next.homeroom || prev.homeroom, timetable: next.timetable || prev.timetable,
    unknown: [...next.unknown, ...read.filter((item) => item.error).map((item) => `${item.name}(못 읽음)`)] };
  yearfileRender();
}

// 지금 6단계 그룹(차수 결과가 없으면 null)
function yearfileContext() {
  try { const context = typeof classSectionsCurrent === "function" ? classSectionsCurrent() : null; return context?.group ? context : null; } catch { return null; }
}

function yearfileBlocksFor(context) {
  const list = YEARFILE_VIEW.read?.blocks || [];
  if (!context) return null;
  const semester = String(context.group.semester || "");
  return list.find((item) => item.semester && item.semester === semester) || (list.length === 1 && !list[0].semester ? list[0] : null);
}

function yearfileOption(id, label, { checked = true, disabled = "" } = {}) {
  return `<label class="yf-option${disabled ? " is-off" : ""}"><input type="checkbox" id="${id}"${checked && !disabled ? " checked" : ""}${disabled ? " disabled" : ""}> ${yearfileEsc(label)}${disabled ? ` <span class="cs-note">— ${yearfileEsc(disabled)}</span>` : ""}</label>`;
}

function yearfileIssues(list) {
  const items = (list || []).map((item) => (typeof item === "string" ? item : item.message)).filter(Boolean);
  if (!items.length) return "";
  return `<details class="yf-issues"><summary>확인할 것 ${items.length}건</summary><ul>${items.slice(0, 30).map((text) => `<li>${yearfileEsc(text)}</li>`).join("")}</ul></details>`;
}

function yearfileRender() {
  const body = document.getElementById("yearfileBody");
  const apply = document.getElementById("yearfileApply");
  if (!body) return;
  const read = YEARFILE_VIEW.read;
  const undo = document.getElementById("yearfileUndo");
  if (undo) undo.hidden = !YEARFILE_VIEW.undo;
  if (!read || (!read.blocks.length && !read.homeroom && !read.timetable)) {
    body.innerHTML = read?.unknown?.length ? `<p class="cs-note is-warn">알아보지 못한 파일: ${yearfileEsc(read.unknown.join(", "))}</p>` : "";
    if (apply) apply.disabled = true;
    return;
  }
  const context = yearfileContext();
  const where = context ? `${context.round}차 · ${context.group.label}` : "";
  const rows = [];
  const h = read.homeroom;
  if (h) {
    if (h.error) rows.push(`<div class="yf-row"><strong>반 편성 결과</strong><p class="cs-note is-warn">${yearfileEsc(h.error)}</p></div>`);
    else {
      const female = h.students.filter((s) => s.gender === "F").length;
      const scored = h.students.filter((s) => s.score !== null).length;
      rows.push(`<div class="yf-row"><strong>반 편성 결과</strong> <span class="cs-note">${yearfileEsc(h.file)}</span>
        <p>학생 ${h.students.length}명(여 ${female}) · 분리 ${h.separate.length}쌍 · 합반 ${h.together.length}쌍${scored ? ` · 성적 ${scored}명` : ""}</p>
        ${yearfileOption("yfHomeroomMap", "내년 반 배정표로 넣기")}${yearfileOption("yfHomeroomKeep", "학급 편성 자료(성별·성적·선택과목·분리/합반)로 보관")}
        ${yearfileIssues(h.issues)}</div>`);
    }
  }
  const target = yearfileBlocksFor(context);
  for (const b of read.blocks) {
    if (b.error) { rows.push(`<div class="yf-row"><strong>블록 배정</strong><p class="cs-note is-warn">${yearfileEsc(b.file)}: ${yearfileEsc(b.error)}</p></div>`); continue; }
    const isTarget = b === target;
    const pinOff = !context ? "6단계에 차수 결과가 있어야 합니다" : !isTarget ? `지금 그룹(${context.group.semester}학기)과 학기가 다릅니다` : !context.entry?.sectionResult ? "먼저 [자동 편성]을 한 번 눌러 분반을 만드세요" : "";
    const mapOff = h && !h.error ? "반 편성 결과로 넣습니다" : !b.withCurrent ? "현재 반·번호(학적 포함 시트)가 없습니다" : "";
    const id = yearfileEsc(b.semester || "x");
    rows.push(`<div class="yf-row"><strong>블록 배정${b.semester ? ` ${yearfileEsc(b.semester)}학기` : ""}</strong> <span class="cs-note">${yearfileEsc(b.file)}</span>
      <p>학생 ${b.students.length}명 · 과목 ${b.courses.length} · 분반 ${b.sections.length} · 블록 ${yearfileEsc(b.blocks.join(""))}</p>
      ${yearfileOption(`yfBlocksMap-${id}`, "내년 반 배정표로 넣기", { disabled: mapOff, checked: !mapOff })}
      ${yearfileOption(`yfBlocksPins-${id}`, `분반 블록·학생 배정을 파일대로 고정하고 다시 계산${where && isTarget ? `(${where})` : ""}`, { disabled: pinOff })}
      ${yearfileIssues(b.issues)}</div>`);
  }
  const t = read.timetable;
  if (t) {
    if (t.error) rows.push(`<div class="yf-row"><strong>블록 시간표</strong><p class="cs-note is-warn">${yearfileEsc(t.error)}</p></div>`);
    else {
      const letters = Object.keys(t.blocks).sort();
      rows.push(`<div class="yf-row"><strong>블록 시간표</strong> <span class="cs-note">${yearfileEsc(t.file)}</span>
        <p>블록 ${letters.length}개(${yearfileEsc(letters.map((l) => `${l} ${t.blocks[l].length}시간`).join(" · "))})${t.creative.length ? ` · 창체 ${yearfileEsc(t.creative.join(","))}` : ""}</p>
        ${yearfileOption("yfTimes", `블록 요일·교시 칸에 넣기${where ? `(${where})` : ""}`, { disabled: context ? "" : "6단계에 차수 결과가 있어야 합니다" })}
        ${yearfileIssues(t.issues)}</div>`);
    }
  }
  if (read.unknown.length) rows.push(`<p class="cs-note is-warn">알아보지 못한 파일: ${yearfileEsc(read.unknown.join(", "))}</p>`);
  body.innerHTML = rows.join("");
  if (apply) apply.disabled = !body.querySelector("input[type=checkbox]:not(:disabled)");
}

function yearfileChecked(id) {
  const box = document.getElementById(id);
  return Boolean(box && box.checked && !box.disabled);
}

function yearfileClone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

async function yearfileApply() {
  const read = YEARFILE_VIEW.read;
  if (!read) return;
  const store = classSectionsStore();
  const context = yearfileContext();
  const entry = context?.entry || null;
  const done = [];
  // 되돌리기용: 바꿀 곳만 통째로 적어 둔다.
  const undo = { classMaps: yearfileClone(store.classMaps), homeroom: yearfileClone(store.homeroom), entry,
    blockTimes: entry ? yearfileClone(entry.blockTimes) : null, pins: entry ? yearfileClone(entry.pins) : null };
  const h = read.homeroom && !read.homeroom.error ? read.homeroom : null;
  if (h && yearfileChecked("yfHomeroomMap")) {
    const result = classSectionsMergeClassMap(yearfileClassMapFromHomeroom(h));
    done.push(result.text);
  }
  if (h && yearfileChecked("yfHomeroomKeep")) {
    const data = yearfileHomeroomData(h, h.file);
    if (!classSectionsPlain(store.homeroom)) store.homeroom = {};
    if (data.grade) { store.homeroom[data.grade] = data; done.push(`학급 편성 자료: 현 ${data.grade}학년 ${data.students.length}명 보관(분리 ${data.separate.length}·합반 ${data.together.length})`); }
  }
  let pinned = false;
  for (const b of read.blocks.filter((item) => !item.error)) {
    const id = b.semester || "x";
    if (yearfileChecked(`yfBlocksMap-${id}`)) done.push(classSectionsMergeClassMap(yearfileClassMap(b)).text);
    if (entry?.sectionResult && yearfileChecked(`yfBlocksPins-${id}`)) {
      const pins = yearfilePins(b, entry.sectionResult);
      entry.pins.sections = { ...entry.pins.sections, ...pins.sections };
      entry.pins.students = { ...entry.pins.students, ...pins.students };
      pinned = true;
      done.push(`분반 ${Object.keys(pins.sections).length}개·학생 ${Object.keys(pins.students).length}명 고정${pins.problems.length ? ` · 확인 ${pins.problems.length}건(${pins.problems.slice(0, 2).join(" / ")})` : ""}`);
    }
  }
  const t = read.timetable && !read.timetable.error ? read.timetable : null;
  if (t && entry && yearfileChecked("yfTimes")) {
    // 이 그룹에 있는 블록만 넣는다(없는 블록의 시간은 화면에 안 보여 고칠 수 없으므로 넣지 않고 알린다).
    const shown = classSectionsBlockLetters(context.source, context.group, entry);
    const all = Object.entries(yearfileBlockTimes(t));
    const fit = all.filter(([letter]) => shown.includes(letter));
    const extra = all.filter(([letter]) => !shown.includes(letter)).map(([letter]) => letter.toUpperCase());
    Object.assign(entry.blockTimes, Object.fromEntries(fit));
    if (fit.length) done.push(`블록 요일·교시 ${fit.length}개 넣음`);
    if (extra.length) done.push(`이 그룹은 블록이 ${shown.length}개라 ${extra.join("·")}블록 시간은 넣지 않음`);
  }
  if (!done.length) return;
  YEARFILE_VIEW.undo = undo;
  const message = `올해 파일을 넣었습니다: ${done.join(" · ")}`;
  if (typeof classSectionsSetStatus === "function") classSectionsSetStatus(message);
  if (typeof classSectionsChanged === "function") classSectionsChanged(false);
  const body = document.getElementById("yearfileBody");
  if (body) body.insertAdjacentHTML("afterbegin", `<p class="cs-note yf-done">${yearfileEsc(message)}</p>`);
  const undoButton = document.getElementById("yearfileUndo");
  if (undoButton) undoButton.hidden = false;
  if (pinned && typeof classSectionsSolveCurrent === "function") await classSectionsSolveCurrent("solve");
}

function yearfileUndo() {
  const undo = YEARFILE_VIEW.undo;
  if (!undo) return;
  const store = classSectionsStore();
  if (undo.classMaps === undefined) delete store.classMaps; else store.classMaps = undo.classMaps;
  if (undo.homeroom === undefined) delete store.homeroom; else store.homeroom = undo.homeroom;
  if (undo.entry) { undo.entry.blockTimes = undo.blockTimes || {}; undo.entry.pins = undo.pins || { sections: {}, students: {}, teachers: {} }; }
  YEARFILE_VIEW.undo = null;
  if (typeof classSectionsSetStatus === "function") classSectionsSetStatus("올해 파일 넣기를 되돌렸습니다. 고정을 풀었으면 [자동 편성]으로 다시 계산하세요.");
  if (typeof classSectionsChanged === "function") classSectionsChanged(false);
  yearfileRender();
  const body = document.getElementById("yearfileBody");
  if (body) body.insertAdjacentHTML("afterbegin", '<p class="cs-note yf-done">되돌렸습니다.</p>');
}

if (typeof document !== "undefined") {
  const start = () => document.getElementById("classSectionsYearFilesOpen")?.addEventListener("click", yearfileOpen);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
}
