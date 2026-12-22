"use strict";
// [협의록 반영] 팝업(선생님 2026-12-22 "교과 협의록을 올리면 협의록에 편제표 수정이나 다른 수정 내용이 있으면 그걸 반영하는 기능").
// 협의록을 놓으면 → 이 PC 서버가 글을 뽑고 AI 가 바꿀 내용을 찾아 → '지금 → 바뀔 값' 목록 → 체크한 것만 반영.
// 저절로 바꾸지 않는다. 반영 전 모습과 반영한 모습을 변경 이력에 이름 붙여 남긴다. 협의록 글은 저장하지 않는다.
var MINUTES_ACCEPT = ".hwp,.hwpx,.docx,.pdf,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp";
var minutesView = null;   // { phase: drop|reading|review|done, name, text, items, progress, error, run }

// 편제표가 올라온 입학생: 입학년도 → 편제표(과목 데이터가 있는 것만, 전학년 표는 저절로 만들어지므로 뺌)
function minutesLayouts() {
  const years = new Set([...Object.keys(state.curriculumCohorts || {}), ...(state.curriculumPlanType === "annual" ? [] : [String(state.curriculumCohortYear)])]);
  const layouts = {};
  for (const year of [...years].filter((item) => /^\d{4}$/.test(item)).sort()) {
    const layout = planCompliancePlan(`cohort:${year}`)?.layout;
    if (layout?.planData && !layout.derived) layouts[year] = layout;
  }
  return layouts;
}

function minutesPlansText(layouts) {
  // 열어 둔 편제표를 먼저(LM Studio 는 뒤가 잘림)
  const active = String(state.curriculumCohortYear);
  return Object.keys(layouts).sort((a, b) => (b === active) - (a === active)).map((year) => {
    const result = planComplianceFor(`cohort:${year}`);
    return result ? curriculumAiPlanLines(result.plan, result.report).join("\n") : "";
  }).filter(Boolean).join("\n\n");
}

// ---- 파일 읽기(데스크 화면의 도구를 빌림) ----
async function minutesPhoto(blob, api) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return (await api.postBytes("/api/ai/chat/read-page", { photo: 1 }, new Uint8Array(await jpeg.arrayBuffer()))).text;
}

// source: File 또는 데스크 업무 폴더에서 끌어온 { path, name }
async function minutesReadFile(source, onProgress, alive) {
  const { api } = await import("/js/api.js");
  const raw = async () => source.path ? (await api.get(`/api/filetags/raw?from=chat&path=${encodeURIComponent(source.path)}`)).blob() : source;
  if (/\.(?:png|jpe?g|webp|gif|bmp)$/i.test(source.name)) return { text: await minutesPhoto(await raw(), api) };
  const bytes = async () => new Uint8Array(await (await raw()).arrayBuffer());
  const info = source.path ? await api.post("/api/ai/chat/extract-path", { path: source.path })
    : await api.postBytes("/api/ai/chat/extract", { name: source.name }, await bytes());
  if (!info.scanned) return { text: info.text, cut: info.truncated };
  const { readScannedPdf } = await import("/js/pdfscan.js");
  const read = await readScannedPdf(info, await bytes(), { alive, onProgress: (done, all) => onProgress(`스캔한 쪽을 읽는 중 ${done + 1}/${all}`) });
  return { text: read?.text || "", cut: read?.truncated };
}

async function startMinutes(source) {
  const run = {};
  const alive = () => minutesView?.run === run;
  minutesView = { phase: "reading", name: source.name, items: [], progress: "협의록 글을 읽는 중", error: "", run };
  renderMinutes();
  try {
    const layouts = minutesLayouts();
    if (!Object.keys(layouts).length) throw new Error("편제표를 먼저 올려 주세요.");
    const { text, cut } = await minutesReadFile(source, (progress) => { if (alive()) { minutesView.progress = progress; renderMinutes(); } }, alive);
    if (!alive()) return;
    if (!String(text || "").trim()) throw new Error("협의록에서 글을 찾지 못했어요.");
    const { api } = await import("/js/api.js");
    const plans = minutesPlansText(layouts);
    const items = [];
    for (let offset = 0; offset !== null;) {
      minutesView.progress = `AI 가 바꿀 내용을 찾는 중${offset ? ` ${Math.round(offset / Math.min(text.length, 40000) * 100)}%` : ""}`;
      renderMinutes();
      const part = await api.post("/api/curriculum/minutes", { name: source.name, text, plans, offset });
      if (!alive()) return;
      items.push(...part.items);
      offset = part.next;
    }
    minutesView.items = items.map((item, index) => ({ ...item, id: index, groupId: "" }));
    minutesView.cut = Boolean(cut);
    minutesView.phase = "review";
    for (const item of minutesView.items) item.picked = minutesResolve(item, layouts).status === "ready";
  } catch (error) {
    if (!alive()) return;
    minutesView.phase = "drop";
    minutesView.error = error.message || "협의록을 읽지 못했어요.";
  }
  renderMinutes();
}

// ---- 반영 ----
async function applyMinutes() {
  const view = minutesView;
  if (!view || view.busy) return;
  if (typeof isWorkspaceStorageProtected === "function" && isWorkspaceStorageProtected()) throw new Error("저장 원본을 먼저 복원하세요.");
  view.busy = true;
  renderMinutes();
  try {
    await planHistoryCheck();
    const layouts = minutesLayouts();
    const picked = view.items.filter((item) => item.picked && minutesResolve(item, layouts).can);
    const result = minutesApply(picked, layouts);
    const years = Object.keys(result.layouts).filter((year) => result.layouts[year] !== layouts[year]);
    if (!years.length) throw new Error(result.failed[0]?.reason || "반영할 내용이 없어요.");
    // 반영 전 모습: 남은 버전이 없거나 저절로 남은 버전이면 이름을 붙여 지워지지 않게
    for (const year of years) {
      await planHistoryRecord(year, null, planHistoryContent(year));
      const last = state.curriculumVersions[year].at(-1);
      if (last.draft) await planHistoryRename(year, last.id, "협의록 반영 전");
    }
    const before = { cohorts: state.curriculumCohorts, versions: state.curriculumVersions, layout: state.curriculumImportedLayout,
      plan: state.curriculumPlan, rows: state.curriculumTemplateRows };
    state.curriculumCohorts = { ...state.curriculumCohorts };
    state.curriculumVersions = { ...state.curriculumVersions };
    const activeYear = state.curriculumPlanType === "annual" ? "" : String(state.curriculumCohortYear);
    const snapshot = years.includes(activeYear) ? curriculumSnapshot() : null;
    for (const year of years) {
      const layout = result.layouts[year];
      const active = year === activeYear;
      const stored = state.curriculumCohorts[year];
      const fileName = active ? state.curriculumPlanFileName : stored?.fileName || "";
      const plan = curriculumPlanFromLayout(layout, `${fileName} ${layout.sheetName || ""}`, curriculumVersionPlanRows(year));
      const templateRows = plan.map((row) => normalizeCurriculumPlanRow(row));
      if (active) Object.assign(state, { curriculumImportedLayout: layout, curriculumPlan: plan, curriculumTemplateRows: templateRows });
      state.curriculumCohorts[year] = { ...stored, fileName, importedLayout: layout, plan, templateRows };
      state.curriculumVersions[year] = [...(state.curriculumVersions[year] || [])];
      const count = result.done.filter((item) => item.year === year).length;
      recordCurriculumVersion(year, layout, { reason: `협의록 반영 ${count}곳 (${view.name})`, fileName });
    }
    if (!persistState()) {
      Object.assign(state, { curriculumCohorts: before.cohorts, curriculumVersions: before.versions, curriculumImportedLayout: before.layout,
        curriculumPlan: before.plan, curriculumTemplateRows: before.rows });
      throw new Error("저장하지 못해 편제표를 그대로 두었어요. 위쪽 저장 경고를 확인해 주세요.");
    }
    if (snapshot) recordCurriculumUndo(snapshot); else state.curriculumMutationRevision += 1;
    for (const year of years) {
      planHistoryOpen.delete(year);
      planHistorySeen.set(year, planHistoryContent(year));
    }
    view.phase = "done";
    view.done = result.done.map((item) => item.id);
    view.failed = result.failed.map(({ item, reason }) => ({ id: item.id, reason }));
    view.years = years;
    view.checks = minutesChecks(layouts, result.layouts, years);
    renderCurriculumStep();
    if (typeof planComplianceChanged === "function") planComplianceChanged();
    renderPlanHistoryButton();
  } finally {
    view.busy = false;
    renderMinutes();
  }
}

function minutesChecks(before, after, years) {
  const settings = planComplianceCurrentSettings(), rules = planComplianceAppRules();
  const report = (layout, year) => planComplianceReport(layout, { settings, rules, cohortYear: year });
  return years.map((year) => {
    const diff = diffCurriculumPlans(compactCurriculumEntries(before[year], curriculumVersionPlanRows(year)), compactCurriculumEntries(after[year], curriculumVersionPlanRows(year)));
    const old = report(before[year], year);
    return { year, check: old.revision.revision === "2015" ? null : minutesCheckChange(old, report(after[year], year)), impact: planHistoryImpact(year, diff) };
  });
}

// ---- 화면 ----
function minutesDialog() {
  let dialog = document.getElementById("minutesDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML("beforeend", `<dialog class="ph-dialog cm-dialog" id="minutesDialog" aria-labelledby="minutesTitle">
    <header class="ph-head"><h2 id="minutesTitle">협의록 반영</h2><span id="minutesFile"></span>
      <button class="button button-quiet" type="button" data-cm-close>닫기</button></header>
    <div class="cm-body" id="minutesBody" aria-live="polite"></div>
    <input class="hidden" id="curriculumMinutesInput" type="file" accept="${MINUTES_ACCEPT}" aria-label="협의록 파일"></dialog>`);
  dialog = document.getElementById("minutesDialog");
  const fail = (error) => showAppToast(`협의록 반영 실패: ${error.message}`, "error");
  dialog.addEventListener("click", (event) => minutesClick(event).catch(fail));
  dialog.addEventListener("change", (event) => minutesChange(event));
  dialog.addEventListener("close", () => { minutesView = null; });
  dialog.addEventListener("dragover", (event) => {
    if (minutesView?.phase === "reading" || minutesView?.busy) return;
    event.preventDefault();
    document.getElementById("minutesBody").classList.add("is-over");
  });
  dialog.addEventListener("dragleave", () => document.getElementById("minutesBody").classList.remove("is-over"));
  dialog.addEventListener("drop", (event) => {
    event.preventDefault();
    document.getElementById("minutesBody").classList.remove("is-over");
    if (minutesView?.phase === "reading" || minutesView?.busy) return;
    let desk = null;
    try { desk = JSON.parse(event.dataTransfer.getData("application/x-teacher-desk-file") || "null"); } catch { /* 데스크 파일 아님 */ }
    const source = desk?.path ? { path: desk.path, name: desk.name || desk.path.split("/").at(-1) } : event.dataTransfer.files[0];
    if (source) startMinutes(source);
  });
  return dialog;
}

function minutesTitleOf(item) {
  if (["pick", "group_credit"].includes(item.do)) return item.group || item.subject || "선택 묶음";
  return item.subject || "과목";
}

function minutesSelect(item, need, layouts) {
  if (need === "year" || item.askedYear) {
    return `<label>입학생 <select data-cm-year="${item.id}"><option value="">고르기</option>${Object.keys(layouts).map((year) =>
      `<option value="${year}"${item.year === year ? " selected" : ""}>${year} 입학생</option>`).join("")}</select></label>`;
  }
  return "";
}

function minutesGroupSelect(item, need, layouts) {
  if ((need !== "group" && !item.groupId) || !layouts[item.year]) return "";
  const layout = layouts[item.year];
  const grade = item.to_grade || item.grade, semester = item.to_semester || item.semester;
  const outside = !["pick", "group_credit"].includes(item.do);
  return `<label>선택 묶음 <select data-cm-group="${item.id}"><option value="">고르기</option>${minutesGroups(layout, grade, semester).map((group) =>
    `<option value="${escapeHtml(group.id)}"${item.groupId === group.id ? " selected" : ""}>${escapeHtml(minutesGroupName(layout, group))}</option>`).join("")}${
    outside ? `<option value="none"${item.groupId === "none" ? " selected" : ""}>묶음 밖</option>` : ""}</select></label>`;
}

function minutesRowHtml(item, found, layouts, { check = true, note = "" } = {}) {
  const selects = check ? minutesSelect(item, found.need, layouts) + minutesGroupSelect(item, found.need, layouts) : "";
  const reason = note || found.reason;
  const change = found.can ? `<span class="cm-change"><s>${escapeHtml(found.before)}</s> → <b>${escapeHtml(found.after)}</b></span>` : "";
  return `<li class="cm-row${check ? "" : " is-plain"}"><label class="cm-main">${check ? `<input type="checkbox" data-cm-pick="${item.id}"${item.picked && found.can ? " checked" : ""}${found.can ? "" : " disabled"}>` : ""}
      <span class="cm-kind">${escapeHtml(MINUTES_KINDS[item.do])}</span>
      <span class="cm-what"><strong>${escapeHtml(item.do === "other" ? item.note || item.quote : minutesTitleOf(item))}</strong>${
        item.year ? ` <span>${item.year} 입학생${found.where ? ` · ${escapeHtml(found.where)}` : ""}</span>` : ""} ${change}</span></label>
    ${reason && item.do !== "other" ? `<p class="cm-reason">${escapeHtml(reason)}</p>` : ""}
    ${selects ? `<div class="cm-selects">${selects}</div>` : ""}
    ${item.quote ? `<p class="cm-quote">“${escapeHtml(item.quote)}”</p>` : ""}</li>`;
}

function minutesChecksHtml(checks, done = false) {
  return checks.map(({ year, check, impact }) => {
    const list = (title, items, kind) => items.length ? `<p class="${kind}">${title}</p><ul>${items.map((item) => `<li>${escapeHtml(item.text)}${item.note && kind === "is-warn" ? ` <span>${escapeHtml(item.note)}</span>` : ""}</li>`).join("")}</ul>` : "";
    return `<section><h4>${year} 입학생</h4>${check ? `<p>교과 총 학점 <b>${check.before === check.after ? `${check.after} (그대로)` : `${check.before} → ${check.after}`}</b></p>${
      list("점검표에서 새로 걸리는 것", check.added, "is-warn")}${list("이미 걸려 있고 내용이 달라지는 것", check.changed, "is-warn")}${list("점검표에서 풀리는 것", check.fixed, "is-good")}${
      check.added.length + check.changed.length + check.fixed.length ? "" : "<p>점검표 결과는 그대로예요.</p>"}` : "<p>2015 개정 편제표라 점검표는 보지 않아요.</p>"}${
      impact.length ? `<p class="is-warn">${done ? "함께 확인할 것" : "반영하면 확인할 것"}</p><ul>${impact.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>` : ""}</section>`;
  }).join("");
}

function renderMinutes() {
  const body = document.getElementById("minutesBody");
  if (!minutesView || !body) return;
  const view = minutesView;
  document.getElementById("minutesFile").textContent = view.phase === "drop" ? "" : view.name;
  if (view.phase === "drop") {
    body.innerHTML = `<div class="cm-drop"><strong>교과 협의록을 여기에 놓으세요</strong>
      <p>한글·워드·PDF·엑셀·사진. AI 가 바꿀 내용을 찾아 목록으로 보여 드리고, 체크한 것만 반영해요.</p>
      <button class="button button-primary" type="button" data-cm-file>파일 고르기</button>${view.error ? `<p class="cm-error" role="alert">${escapeHtml(view.error)}</p>` : ""}</div>`;
    return;
  }
  if (view.phase === "reading") {
    body.innerHTML = `<div class="cm-drop" role="status"><strong>${escapeHtml(view.progress)}…</strong><p>길면 1~2분 걸려요. 편제표는 아직 바뀌지 않아요.</p></div>`;
    return;
  }
  const layouts = minutesLayouts();
  const list = (title, help, rows) => rows.length ? `<section class="cm-section"><h3>${title} <span>${help}</span></h3><ul>${rows.join("")}</ul></section>` : "";
  if (view.phase === "done") {
    const rest = view.items.filter((item) => !view.done.includes(item.id));
    body.innerHTML = `<div class="cm-list"><p class="ph-done" role="status">${view.done.length}곳을 반영했어요. 반영 전 모습은 변경 이력에 남아 있어요. <button class="button" type="button" data-cm-history>변경 이력 보기</button></p>
      ${list("반영하지 않은 것", "", rest.map((item) => minutesRowHtml(item, minutesResolve(item, layouts), layouts, { check: false, note: view.failed.find((entry) => entry.id === item.id)?.reason || "" })))}</div>
      <aside class="cm-side"><h3>반영한 뒤</h3>${minutesChecksHtml(view.checks, true)}</aside>`;
    return;
  }
  const found = new Map(view.items.map((item) => [item, minutesResolve(item, layouts)]));
  const rows = (status) => view.items.filter((item) => found.get(item).status === status).map((item) => minutesRowHtml(item, found.get(item), layouts, { check: status !== "info" }));
  const picked = view.items.filter((item) => item.picked && found.get(item).can);
  const result = minutesApply(picked, layouts);
  const years = Object.keys(result.layouts).filter((year) => result.layouts[year] !== layouts[year]);
  const top = body.querySelector(".cm-list")?.scrollTop || 0;
  body.innerHTML = `<div class="cm-list">${view.items.length ? "" : '<p class="ph-empty">이 협의록에서 바꿀 내용을 찾지 못했어요. 다른 파일을 놓아도 돼요.</p>'}
      ${view.cut ? '<p class="cm-reason">협의록이 길어 앞 40,000자까지만 읽었어요. 뒷부분은 파일을 나눠 다시 놓아 주세요.</p>' : ""}
      ${list("바꿀 내용", "체크한 것만 반영해요", rows("ready"))}
      ${list("확인할 것", "분명하지 않아 체크하지 않았어요. 맞으면 고르거나 체크하세요", rows("ask"))}
      ${list("반영하지 않는 내용", "편제표에 바꿀 자리가 없거나 이미 같아요", rows("info"))}</div>
    <aside class="cm-side"><h3>반영하면</h3>${years.length ? minutesChecksHtml(minutesChecks(layouts, result.layouts, years)) : '<p class="ph-empty">체크한 것이 없어요.</p>'}
      ${result.failed.length ? `<p class="is-warn">함께 반영할 수 없는 것</p><ul>${result.failed.map(({ item, reason }) => `<li>${escapeHtml(minutesTitleOf(item))}: ${escapeHtml(reason)}</li>`).join("")}</ul>` : ""}
      <div class="cm-acts"><button class="button" type="button" data-cm-file${view.busy ? " disabled" : ""}>다른 협의록</button>
        <button class="button button-primary" type="button" data-cm-apply${result.done.length && !view.busy ? "" : " disabled"}>${view.busy ? "반영하는 중…" : `${result.done.length}곳 반영하기`}</button></div></aside>`;
  body.querySelector(".cm-list").scrollTop = top;
}

async function minutesClick(event) {
  const at = (selector) => event.target.closest(selector);
  if (at("[data-cm-close]")) document.getElementById("minutesDialog").close();
  else if (at("[data-cm-file]")) document.getElementById("curriculumMinutesInput").click();
  else if (at("[data-cm-apply]")) await applyMinutes();
  else if (at("[data-cm-history]")) {
    const year = minutesView.years[0];
    document.getElementById("minutesDialog").close();
    if (!minutesYearOpen(year)) document.querySelector(`[data-cohort-view="${year}"]`)?.click();
    await openPlanHistory();
  }
}

function minutesYearOpen(year) {
  return state.curriculumPlanType !== "annual" && String(state.curriculumCohortYear) === String(year);
}

function minutesChange(event) {
  const { target } = event;
  if (target.id === "curriculumMinutesInput") {
    const file = target.files[0];
    target.value = "";
    if (file) startMinutes(file);
    return;
  }
  const { cmPick, cmYear, cmGroup } = target.dataset;
  const item = minutesView?.items.find((entry) => String(entry.id) === (cmPick ?? cmYear ?? cmGroup));
  if (!item) return;
  if (cmPick !== undefined) item.picked = target.checked;
  else {
    if (cmYear !== undefined) Object.assign(item, { year: target.value, askedYear: true, groupId: "" });
    else item.groupId = target.value;
    item.picked = Boolean(minutesResolve(item, minutesLayouts()).can);   // 직접 골라 되는 것이 되었으면 체크까지
  }
  renderMinutes();
}

function openMinutes() {
  const dialog = minutesDialog();
  minutesView = { phase: "drop", name: "", items: [], error: "" };
  if (!dialog.open) dialog.showModal();
  renderMinutes();
}

// 데스크 안에서만(AI·파일 읽기가 이 PC 서버에 있음)
if (typeof document !== "undefined" && document.getElementById) {
  const button = document.getElementById("openMinutes");
  const token = document.querySelector?.('meta[name="desk-token"]')?.content || "";
  if (button && token && !token.startsWith("__")) {
    button.hidden = false;
    button.addEventListener("click", openMinutes);
  }
}
