"use strict";
// 폐강 과목 빼기(선생님 2026-12-22 "내년도 수강신청이 완료되어 과목 개설이 확정된 경우 내년도 전학년 편제표에서 폐강된 과목을 삭제").
// - 폐강은 4단계에서 확정한 차수의 결정만 쓴다. 앞 차수에서 폐강해 이 차수 신청 목록에서 사라진 과목도 같이 찾는다.
// - 전학년 편제표는 입학생별 편제표에서 저절로 만드는 표다. 입학생별 편제표는 그대로 두고, 뺄 과목 목록(layout.closedCourses)을 전학년 표에
//   적어 두었다가 '그 과목이 없는 것처럼' 만든다 → 다시 만들어도 빠진 채이고, 변경 이력에서 예전 버전으로 되돌리면 목록도 함께 돌아간다.
// - 신청 결과·분반은 건드리지 않는다.
var closedView = null;   // { round, year, items, phase: "list"|"done", busy, done }

function closedKey(item) {
  return `${item.grade}${item.semester}|${normalizeResultCourseName(item.name)}`;
}

// ---- 전학년 편제표 만들기에 끼는 계산 ----
// 입학생 편제표 데이터에서 그 학기의 그 과목만 뺀다(받은 data 를 고침). 뺐으면 true.
function closedTrimData(data, item) {
  const field = `sem${item.grade}${item.semester}`;
  const target = normalizeResultCourseName(item.name);
  const inField = (subject) => Number(subject.credits?.[field]) > 0 || String(subject.texts?.[field] || "").trim() ||
    planDataGroupsOf(data, subject.id).some((group) => group.fields.includes(field)) ||
    (subject.note && new RegExp(`${item.grade}\\s*학년[\\s\\S]*${item.semester}\\s*학기`).test(subject.note));
  const found = planDataSubjects(data).find((subject) => inField(subject) &&
    planDataSubjectNames(subject.name).some((name) => normalizeResultCourseName(name) === target));
  if (!found) return false;
  if (found.cross?.includes(field)) throw new Error("교차집중 과목이라 한 학기만 뺄 수 없어요.");
  const name = planDataSubjectNames(found.name).find((part) => normalizeResultCourseName(part) === target);
  const subject = planDataNameParts(found.name).length > 1 ? planDataIsolate(data, name, found) : found;
  if (subject.note) subject.note = "";
  for (const key of ["credits", "texts"]) if (subject[key]) delete subject[key][field];
  for (const group of planDataGroupsOf(data, subject.id).filter((entry) => entry.fields.includes(field))) {
    if (group.fields.length > 1) {   // 두 학기에 걸친 묶음: 그 학기만 따로 떼어 뺀다
      data.groups.push({ ...planDataClone(group), id: `${group.id}-${field}`, fields: [field], members: group.members.filter((id) => id !== subject.id) });
      group.fields = group.fields.filter((entry) => entry !== field);
    } else group.members = group.members.filter((id) => id !== subject.id);
  }
  data.groups = (data.groups || []).filter((group) => group.members.length);
  return true;
}

// buildAnnualPlan(app.js)이 부른다: 폐강 과목을 뺀 입학생 편제표 사본. 원래 편제표는 바꾸지 않는다.
function annualClosedCohorts(cohorts, schoolYear, closed) {
  if (!closed?.length) return cohorts;
  const next = { ...cohorts };
  for (const [grade, year] of Object.entries(annualCohortYears(schoolYear))) {
    const list = closed.filter((item) => String(item.grade) === grade);
    const cohort = cohorts?.[year];
    if (!list.length || !cohort) continue;
    const layout = cohort.layout ? { ...cohort.layout, planData: planDataClone(cohort.layout.planData) } : null;
    const names = new Map(list.map((item) => [closedKey(item), item]));
    if (layout) for (const item of list) closedTrimData(layout.planData, item);
    const plan = (cohort.plan || []).map((row) => {
      const gone = ["1", "2"].filter((semester) => names.has(closedKey({ grade, semester, name: row.subject })));
      return gone.length ? { ...row, ...Object.fromEntries(gone.map((semester) => [`sem${grade}${semester}`, ""])) } : row;
    });
    next[year] = { ...cohort, plan, ...(layout ? { layout } : {}) };
  }
  return next;
}

// ---- 폐강 과목 찾기 ----
// 확정한 차수의 폐강 + 앞 차수에서 폐강하고 그 뒤 개설된 적 없는 과목. snapshots: [{ round, rows }] 차수 순서, 마지막이 확정한 차수.
function closedDecisions(snapshots) {
  const result = new Map();
  for (const { round, rows } of snapshots) {
    const byKey = new Map();
    for (const row of rows || []) {
      const item = { grade: String(row.targetGrade), semester: String(row.semester || ""), name: String(row.name || row.displayName || "") };
      const key = closedKey(item);
      const entry = byKey.get(key) || { ...item, round, enrollment: 0, closed: 0, open: 0, undecided: 0 };
      entry.enrollment += Number(row.enrollment) || 0;
      entry[row.decision === "closed" ? "closed" : row.decision === "open" ? "open" : "undecided"] += 1;
      byKey.set(key, entry);
    }
    for (const [key, entry] of byKey) result.set(key, entry);
  }
  return result;
}

// base: 아무것도 안 뺀 전학년 편제표, removed: 지금 빠져 있는 과목. → 목록 줄(status: closed 폐강 · ask 확인할 것 · back 이제 폐강이 아님)
function closedItems(base, decisions, removed, round) {
  const entries = curriculumPlanEntries(base).entries.filter((entry) => ["2", "3"].includes(entry.grade));
  const wasRemoved = new Set((removed || []).map(closedKey));
  const appliedTerms = new Set([...decisions.values()].filter((entry) => String(entry.round) === String(round)).map((entry) => `${entry.grade}${entry.semester}`));
  const items = [];
  const seen = new Set();
  for (const entry of entries) {
    const item = { grade: entry.grade, semester: entry.semester, name: planDataCleanName(entry.subject) };
    const key = closedKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    let decision = decisions.get(key);
    // 학기가 정해지지 않은 신청 과목: 그 학년에서 한 학기에만 있으면 그 학기로 본다
    const loose = decision ? null : decisions.get(closedKey({ ...item, semester: "" }));
    const terms = new Set(entries.filter((other) => other.grade === item.grade && normalizeResultCourseName(other.subject) === normalizeResultCourseName(item.name)).map((other) => other.semester));
    if (loose && terms.size === 1) decision = loose;
    const group = (base.planData?.groups || []).find((candidate) => candidate.fields.includes(`sem${item.grade}${item.semester}`) &&
      candidate.members.some((id) => planDataSubjectNames(base.planData.subjects.find((subject) => subject.id === id)?.name)
        .some((name) => normalizeResultCourseName(name) === normalizeResultCourseName(item.name))));
    const row = { ...item, key, credit: entry.credit, group: group ? planDataGroupLabel(group) : entry.kind === "선택" ? "선택" : "학교 지정",
      enrollment: decision ? decision.enrollment : null, round: decision?.round || "", removed: wasRemoved.has(key), reason: "" };
    if (decision?.closed && !decision.open) {
      const old = String(decision.round) !== String(round);
      row.status = "closed";
      if (old) row.reason = `${decision.round}차에서 폐강한 뒤 ${round}차 신청 목록에는 없는 과목이에요.`;
    } else if (decision?.closed) {
      row.status = "ask";
      row.reason = "같은 학기에 폐강과 개설이 함께 있어요. 4단계에서 확인해 주세요.";
    } else if (loose?.closed) {
      row.status = "ask";
      row.reason = "폐강으로 정했지만 신청 결과에 학기가 없고 편제표에는 두 학기에 있어요. 폐강한 학기만 체크하세요.";
    } else if (decision?.undecided) {
      row.status = "ask";
      row.reason = `기준보다 적은데 개설·폐강을 정하지 않았어요(신청 ${decision.enrollment}명).`;
    } else if (!decision && !loose && group && appliedTerms.has(`${item.grade}${item.semester}`)) {
      row.status = "ask";
      row.reason = `${round}차 신청 결과에 이 과목이 없어요. 신청받지 않은 과목이면 체크하세요.`;
    } else if (row.removed) {
      row.status = "back";
      row.reason = "예전에 뺐지만 지금은 폐강이 아니에요. 체크를 풀면 편제표에 다시 들어가요.";
    } else continue;
    row.picked = row.status === "closed" || (row.status === "ask" && row.removed);
    items.push(row);
  }
  return items;
}

// 뺀 뒤 남은 과목이 고를 수보다 적은 묶음
function closedShortGroups(layout) {
  return (layout.planData?.groups || []).map((group) => ({ label: planDataGroupLabel(group), pick: Number(group.pick) || 0, left: planDataNamesCount(layout.planData, group.members) }))
    .filter((group) => group.pick > group.left);
}

// ---- 앱 연결 ----
function closedYear() {
  return String(Number($("#schoolYear").value) + 1);
}

function closedStored(year) {
  if (state.curriculumPlanType === "annual" && String(state.curriculumCohortYear) === year) syncActiveCurriculumCohort();
  return state.curriculumAnnualPlans?.[year] || null;
}

// 지금 할 수 없으면 까닭, 할 수 있으면 "".
function closedBlocked() {
  const round = String(state.currentRound);
  if (!isRoundLocked(round)) return `${round}차 결과가 아직 확정되지 않았어요. 4단계 '집계·개설 확정'에서 개설·폐강을 정하고 확정하면 뺄 수 있어요.`;
  if (!state.roundStatuses[round].snapshot?.rows?.length) return `${round}차 확정 기록에 과목이 없어요. 확정을 해제하고 다시 확정해 주세요.`;
  const year = closedYear();
  const missing = annualSourceStatus(annualSourceCohorts(), year).filter((source) => !source.rows);
  if (missing.length) return `${year}학년도 전학년 편제표를 만들려면 ${missing.map((source) => `${source.year} 입학생`).join("·")} 편제표가 필요해요. 1단계에서 올려 주세요.`;
  const stored = closedStored(year)?.importedLayout;
  if (stored && !stored.derived) return `${year}학년도 전학년 편제표가 예전에 엑셀로 올린 표예요. 1단계에서 [다시 만들기]로 바꾼 뒤 해 주세요.`;
  return "";
}

function closedSnapshots(round) {
  const rounds = Object.keys(state.rounds || {}).filter((item) => Number(item) < Number(round)).sort((a, b) => a - b);
  return [...rounds, round].map((item) => {
    try { return { round: item, rows: courseOpeningSnapshot(item)?.rows || [] }; } catch { return { round: item, rows: [] }; }
  });
}

function closedLayout(year, closed) {
  const layout = buildAnnualCurriculumLayout(annualClosedCohorts(annualSourceCohorts(), year, closed), year);
  ensureCurriculumPlanData(layout);
  if (!layout.planData) throw new Error("전학년 편제표를 만들지 못했어요. 입학생별 편제표를 확인해 주세요.");
  return layout;
}

function closedPicked() {
  return closedView.items.filter((item) => item.picked).map(({ grade, semester, name }) => ({ grade, semester, name }));
}

function closedPreview() {
  const { year, items } = closedView;
  const picked = closedPicked();
  const errors = [];
  const possible = picked.filter((item) => {
    try { annualClosedCohorts(annualSourceCohorts(), year, [item]); return true; }
    catch (error) { errors.push(`${item.name}: ${error.message}`); return false; }
  });
  const before = closedLayout(year, items.filter((item) => item.removed));
  const after = closedLayout(year, possible);
  const { annual, sections } = planComplianceAnnualContext(year);
  const report = (layout) => planComplianceReport(layout, { settings: planComplianceCurrentSettings(), rules: planComplianceAppRules(), annual, sections, cohortYear: "" });
  return { possible, errors, check: minutesCheckChange(report(before), report(after)), short: closedShortGroups(after) };
}

function applyClosed() {
  const view = closedView;
  const blocked = closedBlocked();
  if (blocked) throw new Error(blocked);
  if (typeof isWorkspaceStorageProtected === "function" && isWorkspaceStorageProtected()) throw new Error("저장 원본을 먼저 복원하세요.");
  const { year, round } = view;
  const key = `annual:${year}`;
  const { possible } = closedPreview();
  const active = state.curriculumPlanType === "annual" && String(state.curriculumCohortYear) === year;
  const old = { plans: { ...state.curriculumAnnualPlans }, versions: { ...state.curriculumVersions } };
  const put = () => { if (active) loadCurriculumPlanData("annual", year); };
  try {
    if (!closedStored(year)?.importedLayout && !buildAnnualPlan(year)) throw new Error(status.textContent);
    state.curriculumVersions = { ...state.curriculumVersions, [key]: [...(state.curriculumVersions?.[key] || [])] };
    const stored = state.curriculumAnnualPlans[year];
    recordCurriculumVersion(key, stored.importedLayout, { reason: "폐강 과목 빼기 전", fileName: stored.fileName, auto: true });
    if (!buildAnnualPlan(year, { closed: possible })) throw new Error(status.textContent);
    put();
    const next = state.curriculumAnnualPlans[year];
    recordCurriculumVersion(key, next.importedLayout, { reason: possible.length ? `폐강 과목 ${possible.length}개 뺌 (${round}차 확정)` : "뺀 폐강 과목을 모두 다시 넣음", fileName: next.fileName });
    if (!persistState()) throw new Error("저장하지 못해 편제표를 그대로 두었어요. 위쪽 저장 경고를 확인해 주세요.");
  } catch (error) {
    state.curriculumAnnualPlans = old.plans;
    state.curriculumVersions = old.versions;
    put();
    throw error;
  }
  view.phase = "done";
  view.count = possible.length;
  renderCurriculumStep();
  if (typeof planComplianceChanged === "function") planComplianceChanged();
}

// ---- 화면 ----
function closedDialog() {
  let dialog = document.getElementById("closedDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML("beforeend", `<dialog class="ph-dialog cm-dialog" id="closedDialog" aria-labelledby="closedTitle">
    <header class="ph-head"><h2 id="closedTitle">폐강 과목 빼기</h2><span id="closedScope"></span>
      <button class="button button-quiet" type="button" data-cc-close>닫기</button></header>
    <div class="cm-body" id="closedBody" aria-live="polite"></div></dialog>`);
  dialog = document.getElementById("closedDialog");
  dialog.addEventListener("click", (event) => {
    try { closedClick(event); } catch (error) { showAppToast(`폐강 과목 빼기 실패: ${error.message}`, "error"); }
  });
  dialog.addEventListener("change", (event) => {
    const item = closedView?.items.find((entry) => entry.key === event.target.dataset.ccPick);
    if (!item) return;
    item.picked = event.target.checked;
    renderClosed();
  });
  dialog.addEventListener("close", () => { closedView = null; });
  return dialog;
}

function openClosedCourses() {
  const dialog = closedDialog();
  const round = String(state.currentRound), year = closedYear();
  closedView = { round, year, items: [], phase: "list", blocked: closedBlocked() };
  if (!closedView.blocked) {
    const removed = closedStored(year)?.importedLayout?.closedCourses || [];
    closedView.items = closedItems(closedLayout(year, []), closedDecisions(closedSnapshots(round)), removed, round);
  }
  if (!dialog.open) dialog.showModal();
  renderClosed();
}

function closedRowHtml(item) {
  return `<li class="cm-row"><label class="cm-main"><input type="checkbox" data-cc-pick="${escapeHtml(item.key)}"${item.picked ? " checked" : ""}>
      <span class="cm-kind">${item.grade}학년 ${item.semester}학기</span>
      <span class="cm-what"><strong>${escapeHtml(item.name)}</strong> <span>${escapeHtml(item.group)}${/학점/.test(item.group) ? "" : ` · ${escapeHtml(item.credit)}학점`}${
        item.enrollment === null ? "" : ` · 신청 ${item.enrollment}명${String(item.round) === closedView.round ? "" : `(${escapeHtml(item.round)}차)`}`}${item.removed ? " · 이미 뺌" : ""}</span></span></label>
    ${item.reason ? `<p class="cm-reason">${escapeHtml(item.reason)}</p>` : ""}</li>`;
}

function renderClosed() {
  const body = document.getElementById("closedBody");
  if (!closedView || !body) return;
  const { year, round, items, blocked, phase } = closedView;
  document.getElementById("closedScope").textContent = `${year}학년도 전학년 편제표 · ${round}차 결과`;
  if (blocked) {
    body.innerHTML = `<div class="cm-drop"><strong>아직 뺄 수 없어요</strong><p>${escapeHtml(blocked)}</p></div>`;
    return;
  }
  if (phase === "done") {
    body.innerHTML = `<div class="cm-drop" role="status"><strong>${closedView.count ? `${year}학년도 전학년 편제표에서 폐강 과목 ${closedView.count}개를 뺐어요` : "뺐던 과목을 모두 다시 넣었어요"}</strong>
      <p>입학생별 편제표와 신청 결과는 그대로예요. 빼기 전 모습은 전학년 편제표의 변경 이력에 남아 있어요.</p>
      <button class="button button-primary" type="button" data-cc-show>전학년 편제표 보기</button></div>`;
    return;
  }
  const { possible, errors, check, short } = closedPreview();
  const same = JSON.stringify(possible.map(closedKey).sort()) === JSON.stringify(items.filter((item) => item.removed).map(closedKey).sort());
  const list = (status, title, help) => {
    const rows = items.filter((item) => item.status === status).map(closedRowHtml);
    const all = status === "ask" && rows.length > 1 ? ` <button class="button button-quiet" type="button" data-cc-all>${items.some((item) => item.status === "ask" && !item.picked) ? "모두 체크" : "모두 풀기"}</button>` : "";
    return rows.length ? `<section class="cm-section"><h3>${title} <span>${help}</span>${all}</h3><ul>${rows.join("")}</ul></section>` : "";
  };
  const lines = (title, texts) => texts.length ? `<p class="is-warn">${title}</p><ul>${texts.map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ul>` : "";
  const waiting = items.filter((item) => item.picked && item.status === "closed" && item.enrollment && String(item.round) === round);
  const stale = typeof roundSnapshotStale === "function" ? roundSnapshotStale(round) : [];
  const top = body.querySelector(".cm-list")?.scrollTop || 0;
  body.innerHTML = `<div class="cm-list">${items.some((item) => item.status === "closed") ? "" : `<p class="ph-empty">${round}차 확정 결과에서 폐강으로 정한 과목이 전학년 편제표에 없어요.</p>`}
      ${list("closed", "폐강 과목", "체크한 과목을 편제표에서 빼요")}
      ${list("ask", "확인할 것", "분명하지 않아 체크하지 않았어요")}
      ${list("back", "다시 넣을 과목", "")}</div>
    <aside class="cm-side"><h3>빼고 나면</h3><p>교과 총 학점 <b>${check.before === check.after ? `${check.after} (그대로)` : `${check.before} → ${check.after}`}</b></p>
      ${lines("고를 과목이 모자라는 묶음", short.map((group) => `${group.label}: 남은 과목이 ${group.left}개예요.`))}
      ${lines("신청한 학생이 남은 과목(다시 신청받아야 해요)", waiting.map((item) => `${item.grade}-${item.semester} ${item.name} ${item.enrollment}명`))}
      ${lines("점검표에서 새로 걸리는 것", check.added.map((item) => `${item.text} ${item.note}`))}
      ${lines("이미 걸려 있고 내용이 달라지는 것", check.changed.map((item) => `${item.text} ${item.note}`))}
      ${lines("뺄 수 없는 것", errors)}
      ${lines("확정한 뒤 바뀐 것", stale.length ? [`${roundSnapshotStaleText(stale)}. 확정을 해제하고 다시 확정하면 맞춰져요.`] : [])}
      ${short.length || waiting.length || check.added.length || check.changed.length || errors.length || stale.length ? "" : "<p>묶음과 점검표는 그대로예요.</p>"}
      <div class="cm-acts"><button class="button button-primary" type="button" data-cc-apply${same ? " disabled" : ""}>${same ? (possible.length ? "이미 모두 뺐어요" : "뺄 과목이 없어요") : possible.length ? `${possible.length}과목 빼기` : "모두 다시 넣기"}</button></div></aside>`;
  body.querySelector(".cm-list").scrollTop = top;
}

function closedClick(event) {
  const at = (selector) => event.target.closest(selector);
  if (at("[data-cc-close]")) document.getElementById("closedDialog").close();
  else if (at("[data-cc-apply]")) { applyClosed(); renderClosed(); }
  else if (at("[data-cc-all]")) {
    const asks = closedView.items.filter((item) => item.status === "ask");
    const picked = asks.some((item) => !item.picked);
    for (const item of asks) item.picked = picked;
    renderClosed();
  } else if (at("[data-cc-show]")) {
    const { year } = closedView;
    document.getElementById("closedDialog").close();
    switchWorkflowStep(1);
    switchCurriculumAnnualPlan(year);
  }
}

// 내년도 전학년 편제표를 볼 때(1단계)와 차수 확정 막대(4단계)에 같은 팝업을 여는 단추. 확정 전에는 눌리지 않고 까닭을 title 로 보인다.
function renderClosedButtons() {
  const next = document.getElementById("openClosedPlan"), confirm = document.getElementById("openClosedRound");
  const locked = isRoundLocked(String(state.currentRound));
  if (next) {
    next.hidden = !(state.curriculumPlanType === "annual" && String(state.curriculumCohortYear) === closedYear());
    next.disabled = !locked;
    next.title = locked ? "4단계에서 폐강으로 확정한 과목을 이 편제표에서 한 번에 뺍니다." : `${state.currentRound}차 결과를 4단계에서 확정하면 누를 수 있어요.`;
  }
  if (confirm) confirm.classList.toggle("hidden", !locked);
}

if (typeof document !== "undefined" && document.getElementById) {
  for (const id of ["openClosedPlan", "openClosedRound"]) document.getElementById(id)?.addEventListener("click", () => {
    try { openClosedCourses(); } catch (error) { showAppToast(`폐강 과목을 찾지 못했어요: ${error.message}`, "error"); }
  });
}
