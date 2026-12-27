"use strict";
// 편제표 변경 이력(선생님 2026-12-22 "편제표는 변경 이력이 남아서 버전별로 돌아갈 수 있도록").
// - 고치고 잠깐 쉬면 저절로 버전이 남는다. 10분 안에 이어서 고친 것은 한 버전으로 묶는다.
// - 저절로 남은 버전(draft)은 압축해 state.curriculumVersions[입학년도] 에 이름 붙인 버전과 시간 순으로 같이 둔다.
//   편제표 전체(snapshot)가 아니라 packed 로 두므로 변경 표시의 비교 기준(curriculumComparisonVersion)이나 원본 다시 읽기에는 끼어들지 않는다.
// - 저절로 남은 버전만 정리한다(최근 것 + 하루에 하나). 이름 붙인 버전·올린 파일·되돌린 버전은 지우지 않는다.
// - 되돌리기 전 모습도 버전으로 남기고, 2단계 선택 그룹 설정(브라우저 저장소)도 버전과 함께 되돌린다.
var PLAN_HISTORY_GROUP_MS = 10 * 60 * 1000;
var PLAN_HISTORY_RECENT = 15;
var PLAN_HISTORY_MAX = 30;
var PLAN_HISTORY_TICK_MS = 2000;
// 화면·계산용이라 편제표 내용이 아닌 칸
var PLAN_HISTORY_SKIP = ["changeBaseline", "changeBaselineError", "reconvertNotice", "reconvertPending", "showEmptySubjectRows"];
// 같은 편제표인지 견줄 때 보는 칸(저장소를 다시 읽을 때 저절로 채워지는 칸은 빼서 헛버전이 생기지 않게)
var PLAN_HISTORY_LAYOUT_KEYS = ["rows", "mergedRanges", "sheetMerges", "choiceBlockRanges", "formulas", "cellFills", "planData", "planTemplate"];
var PLAN_HISTORY_ROW_KEYS = ["grade", "division", "area", "detail", "subject", "baseCredit", "opCredit", "bundleName", "bundlePick",
  "semesterGroups", "sem11", "sem12", "sem21", "sem22", "sem31", "sem32"];
var planHistorySeen = new Map();   // 입학년도 → 마지막으로 본 모습 { sig, text }
var planHistoryOpen = new Map();   // 입학년도 → 지금 이어 쓰는 저절로 남은 버전 id
var planHistoryWork = Promise.resolve();
var planHistoryView = null;        // { year, id, mode, undo }

// ---- 내용·압축 ----
function planHistoryJson(value) {
  return JSON.stringify(value, typeof stateJsonReplacer === "function" ? stateJsonReplacer : undefined);
}

function planHistorySignature({ layout, plan, fileName }) {
  const text = planHistoryJson([
    PLAN_HISTORY_LAYOUT_KEYS.map((key) => {
      const value = layout?.[key];
      return value === undefined || (Array.isArray(value) && !value.length) ? null : value;
    }),
    (plan || []).map((row) => PLAN_HISTORY_ROW_KEYS.map((key) => typeof row?.[key] === "object" && row[key] ? row[key] : String(row?.[key] ?? ""))),
    String(fileName || "")
  ]);
  return typeof workspaceStoreHash === "function" ? workspaceStoreHash(text) : text;
}

function planHistoryVersionSignature(version) {
  if (!version) return "";
  return version.sig || (version.snapshot?.layout ? planHistorySignature(version.snapshot) : "");
}

// 그 입학년도의 지금 편제표. 없거나 전학년(3개년에서 저절로 만드는 표)이면 null.
function planHistoryContent(year) {
  if (!/^\d{4}$/.test(String(year))) return null;
  const layout = curriculumCohortLayout(year);
  if (!Array.isArray(layout?.rows) || layout.derived) return null;
  const active = String(year) === activeCurriculumVersionKey();
  const stored = state.curriculumCohorts?.[year];
  const content = {
    layout: Object.fromEntries(Object.entries(layout).filter(([key]) => !PLAN_HISTORY_SKIP.includes(key))),
    plan: curriculumVersionPlanRows(year),
    templateRows: (active ? state.curriculumTemplateRows : stored?.templateRows) || [],
    fileName: String((active ? state.curriculumPlanFileName : stored?.fileName) || "")
  };
  return { sig: planHistorySignature(content), text: planHistoryJson(content) };
}

async function planHistoryPack(text) {
  if (typeof CompressionStream !== "function") return `j:${text}`;
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return `z:${btoa(binary)}`;
}

async function planHistoryUnpack(packed) {
  const text = String(packed || "");
  if (text.startsWith("j:")) return JSON.parse(text.slice(2));
  if (!text.startsWith("z:")) throw new Error("이 버전의 편제표를 읽지 못했습니다.");
  const bytes = Uint8Array.from(atob(text.slice(2)), (char) => char.charCodeAt(0));
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}

async function planHistorySnapshot(version) {
  if (version?.snapshot?.layout?.rows) return version.snapshot;
  return version?.packed ? planHistoryUnpack(version.packed) : null;
}

// ---- 2단계 선택 그룹 설정(course-groups.js 가 입학년도마다 브라우저 저장소에 둠) ----
function planHistoryGroupsRead(year) {
  if (typeof localStorage === "undefined" || !/^\d{4}$/.test(String(year))) return null;
  try {
    const key = `curriculum-color-semester-groups-v3:${year}`;
    const groups = localStorage.getItem(key);
    return groups === null ? null : { groups, seeded: localStorage.getItem(`${key}-seeded`) || "[]" };
  } catch { return null; }
}

function planHistoryGroupsWrite(year, saved) {
  if (!saved || typeof saved.groups !== "string" || typeof saved.seeded !== "string") return;
  if (typeof validateApplicationGroupData === "function") validateApplicationGroupData(JSON.parse(saved.groups), JSON.parse(saved.seeded));
  const key = `curriculum-color-semester-groups-v3:${year}`;
  localStorage.setItem(key, saved.groups);
  localStorage.setItem(`${key}-seeded`, saved.seeded);
  if (typeof getApplicationGroupBackup === "function" && getApplicationGroupBackup().key === key &&
      typeof reloadApplicationGroupData === "function") reloadApplicationGroupData(false);
}

// ---- 저절로 남기기 ----
// 정리: 최근 것은 그대로, 그보다 오래된 것은 하루의 마지막 것만, 모두 합쳐 PLAN_HISTORY_MAX 개까지. draft 가 아닌 버전은 건드리지 않는다.
function planHistoryPrune(versions) {
  const drafts = versions.filter((version) => version.draft).reverse();
  const keep = new Set(drafts.slice(0, PLAN_HISTORY_RECENT));
  const days = new Set();
  for (const version of drafts.slice(PLAN_HISTORY_RECENT)) {
    const day = new Date(version.savedAt).toDateString();
    if (days.has(day) || keep.size >= PLAN_HISTORY_MAX) continue;
    days.add(day);
    keep.add(version);
  }
  return versions.filter((version) => !version.draft || keep.has(version));
}

async function planHistoryDraft(year, content, { note = "", now = new Date() } = {}) {
  const snapshot = JSON.parse(content.text);
  const plan = compactCurriculumEntries(snapshot.layout, snapshot.plan);
  const packed = await planHistoryPack(content.text);
  const groups = planHistoryGroupsRead(year);
  return {
    id: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    savedAt: now.toISOString(), startedAt: now.toISOString(), reason: note, basis: "", fileName: snapshot.fileName.slice(0, 200),
    auto: true, draft: true, plan, sig: content.sig, packed, ...(groups ? { groups } : {})
  };
}

// before: 고치기 앞 모습(남은 버전이 없으면 먼저 남긴다), after: 지금 모습(지웠으면 null)
async function planHistoryRecord(year, before, after, now = new Date()) {
  const stored = () => (Array.isArray(state.curriculumVersions?.[year]) ? state.curriculumVersions[year] : []);
  const matches = (content) => planHistoryVersionSignature(stored().at(-1)) === content?.sig;
  // 고치자마자 이름 붙여 저장했으면 마지막 버전이 이미 지금 모습 → 고치기 앞 모습은 그 버전 바로 앞에 넣는다
  const saved = after && matches(after) ? stored().at(-1) : null;
  const known = saved ? planHistoryVersionSignature(stored().at(-2)) === before?.sig : matches(before);
  const first = before && before.sig !== after?.sig && !known
    ? await planHistoryDraft(year, before, { note: after ? "고치기 전" : "지우기 전", now: new Date(new Date(saved?.savedAt || now).getTime() - 1) }) : null;
  const next = after ? await planHistoryDraft(year, after, { now }) : null;
  // 여기부터 끝까지는 한 번에(압축을 기다리는 동안 선생님이 이름 붙여 저장했을 수 있으므로 목록을 다시 읽는다)
  const versions = [...stored()];
  if (first) versions.splice(saved ? Math.max(0, versions.findIndex((version) => version.id === saved.id)) : versions.length, 0, first);
  if (next && planHistoryVersionSignature(versions.at(-1)) !== next.sig) {
    const open = versions.at(-1);
    if (open?.draft && planHistoryOpen.get(year) === open.id && now - new Date(open.startedAt) < PLAN_HISTORY_GROUP_MS) {
      versions.pop();
      // 실행취소로 고치기 앞과 같아졌으면 그 버전은 없던 것으로
      if (planHistoryVersionSignature(versions.at(-1)) !== next.sig) versions.push({ ...next, id: open.id, startedAt: open.startedAt });
    } else {
      versions.push(next);
      planHistoryOpen.set(year, next.id);
    }
  } else if (!first) return false;
  state.curriculumVersions = { ...state.curriculumVersions, [year]: planHistoryPrune(versions) };
  return true;
}

function planHistoryYears() {
  return [...new Set([...Object.keys(state.curriculumCohorts || {}), ...planHistorySeen.keys(), activeCurriculumVersionKey()])]
    .filter((year) => /^\d{4}$/.test(year));
}

// 지난번 본 모습과 다르면 버전을 남긴다. 한 번에 하나씩 차례로.
function planHistoryCheck() {
  planHistoryWork = planHistoryWork.then(async () => {
    if (typeof isWorkspaceStorageProtected === "function" && isWorkspaceStorageProtected()) return;
    let changed = false;
    for (const year of planHistoryYears()) {
      const content = planHistoryContent(year);
      const seen = planHistorySeen.get(year);
      if (content?.sig === seen?.sig) continue;
      if (seen) changed = await planHistoryRecord(year, seen, content) || changed;
      if (content) planHistorySeen.set(year, content); else planHistorySeen.delete(year);
    }
    if (changed) { renderPlanHistoryButton(); renderPlanHistory(); }
  }).catch((error) => console.warn("편제표 이력 남기기 실패:", error?.message || error));
  return planHistoryWork;
}

// ---- 되돌리면 어긋나는 것 ----
// 현 1·2학년은 다음 학년 과목을 신청하므로, 그 학년 과목이 빠지거나 학기·학점이 달라질 때만 신청·분반과 어긋난다.
function planHistoryImpact(year, diff, target = null) {
  const lines = [];
  if (!/^\d{4}$/.test(String(year))) return lines;
  const grade = String(Number($("#schoolYear").value) - Number(year) + 1);
  const next = String(Number(grade) + 1);
  if (["1", "2"].includes(grade)) {
    const names = (entries) => {
      const list = [...new Set(entries.map((entry) => entry.n))];
      return `${list.slice(0, 3).join(", ")}${list.length > 3 ? ` 등 ${list.length}과목` : ""}`;
    };
    const gone = [...diff.removed, ...diff.moved.map((move) => move.from)].filter((entry) => entry.g === next);
    const changed = diff.changed.map((item) => item.entry).filter((entry) => entry.g === next);
    const affected = [...gone, ...changed];
    if (gone.length) {
      const impact = curriculumChangeImpact(year, diff);
      if (impact?.count) lines.push(`현 ${grade}학년 ${impact.round}차 신청에서 ${impact.count}명이 고른 과목이 빠지거나 학기가 바뀝니다(${names(gone)}). 신청 결과는 그대로 남지만 편제표와 맞지 않게 됩니다.`);
    }
    if (affected.length) {
      const targets = new Set(affected.map((entry) => normalizeResultCourseName(entry.n)));
      const rounds = new Set();
      for (const [round, groups] of Object.entries(state.classSections || {})) {
        if (!/^\d+$/.test(round)) continue;
        for (const [key, entry] of Object.entries(groups || {})) {
          if (key.startsWith(`${grade}:`) && entry?.sectionResult?.sections?.some((section) => targets.has(normalizeResultCourseName(section.courseName)))) rounds.add(round);
        }
      }
      if (rounds.size) {
        const table = [...rounds].some((round) => state.timetable?.[round]?.result);
        lines.push(`6단계 분반 편성(${[...rounds].join("·")}차)${table ? "과 7단계 시간표" : ""}에 든 과목이 달라집니다(${names(affected)}). 만든 결과는 남지만 다시 계산해야 맞습니다.`);
      }
    }
  }
  const current = planHistoryGroupsRead(year);
  if (target?.groups && current && (target.groups.groups !== current.groups)) lines.push("2단계 선택 그룹 설정도 그 버전 때의 것으로 함께 돌아갑니다.");
  else if (target && !target.groups && current && current.groups !== "[]" && (diff.removed.length || diff.moved.length)) {
    lines.push("이 버전에는 2단계 선택 그룹 설정이 들어 있지 않습니다. 빠지는 과목은 그룹에서도 빠집니다.");
  }
  return lines;
}

// ---- 되돌리기·이름 붙이기 ----
async function planHistoryRestore(year, id) {
  if (year !== activeCurriculumVersionKey()) throw new Error("편제표가 바뀌었습니다. 이력을 다시 열어 주세요.");
  await planHistoryCheck();
  const list = () => state.curriculumVersions?.[year] || [];
  const target = list().find((version) => version.id === id);
  const snapshot = await planHistorySnapshot(target);
  // 지금 모습(선택 그룹 포함)이 마지막 버전과 다르면 먼저 남긴다 → 되돌린 뒤에도 돌아올 수 있음
  const now = planHistoryContent(year);
  const groups = planHistoryGroupsRead(year);
  const last = list().at(-1);
  let beforeId = last?.id || "";
  if (now && (planHistoryVersionSignature(last) !== now.sig || (groups && last?.groups?.groups !== groups.groups))) {
    const kept = await planHistoryDraft(year, now, { note: "되돌리기 전" });
    state.curriculumVersions = { ...state.curriculumVersions, [year]: [...list(), kept] };
    beforeId = kept.id;
  }
  if (year !== activeCurriculumVersionKey()) throw new Error("편제표가 바뀌었습니다. 이력을 다시 열어 주세요.");
  const version = rollbackCurriculumVersion(id, snapshot);
  planHistoryOpen.delete(year);
  let groupError = "";
  if (target.groups) {
    try {
      planHistoryGroupsWrite(year, target.groups);
      version.groups = { ...target.groups };
    } catch (error) { groupError = error.message; }
  }
  const content = planHistoryContent(year);
  if (content) planHistorySeen.set(year, content);
  persistState();
  return { version, beforeId, groupError };
}

async function planHistoryRename(year, id, name) {
  const version = (state.curriculumVersions?.[year] || []).find((item) => item.id === id);
  const reason = String(name || "").trim().slice(0, 200);
  if (!version || !reason) return false;
  if (version.draft) {
    const snapshot = await planHistorySnapshot(version);
    version.snapshot = snapshot;
    for (const key of ["draft", "packed", "sig", "startedAt"]) delete version[key];
  }
  version.reason = reason;
  version.auto = false;
  planHistoryOpen.delete(year);
  return persistState();
}

// ---- 이력 팝업 ----
function planHistoryChangeText(previous, version) {
  if (!previous) return `과목 ${new Set(version.plan.map((entry) => entry.n)).size}개`;
  const diff = diffCurriculumPlans(previous.plan, version.plan);
  const total = diff.added.length + diff.removed.length + diff.moved.length + diff.changed.length;
  if (!total) return previous.fileName !== version.fileName ? "파일만 바뀜" : "편성은 그대로(표 모양·서식만)";
  const one = diff.changed.length ? `${diff.changed[0].entry.n} ${diff.changed[0].details[0]}`
    : diff.added.length ? `${diff.added[0].n} 추가` : diff.removed.length ? `${diff.removed[0].n} 빠짐` : `${diff.moved[0].to.n} 학기 옮김`;
  return total > 1 ? `${one} 외 ${total - 1}곳` : one;
}

function planHistoryListHtml(versions, selected) {
  return versions.map((version, index) => {
    const name = version.draft ? version.reason : version.reason || "이름 없음";
    const latest = index === versions.length - 1;
    return `<li><button type="button" class="ph-item${version.draft ? "" : " is-named"}" data-ph-id="${escapeHtml(version.id)}" aria-current="${version.id === selected}">
      <span class="ph-when">${escapeHtml(curriculumVersionLabel(version))}${latest ? ' <em class="ph-tag">지금</em>' : ""}</span>
      ${name ? `<b>${escapeHtml(name)}</b>` : ""}
      <span class="ph-what">${escapeHtml(planHistoryChangeText(versions[index - 1], version))}</span></button></li>`;
  }).reverse().join("");
}

// 고른 버전의 편제표를 학기 여섯 칸으로. diff(앞 → 이 버전)가 있으면 달라지는 과목에 표시(색 + 글자).
function planHistoryBoardHtml(plan, diff) {
  const marks = new Map();
  for (const entry of diff?.added || []) marks.set(curriculumEntryKey(entry), ["in", "추가"]);
  for (const { from, to } of diff?.moved || []) marks.set(curriculumEntryKey(to), ["in", `${from.s}학기에서 옮김`]);
  for (const { entry, details } of diff?.changed || []) marks.set(curriculumEntryKey(entry), ["change", details.join(", ")]);
  const gone = [...(diff?.removed || []).map((entry) => [entry, "빠짐"]), ...(diff?.moved || []).map(({ from, to }) => [from, `${to.s}학기로 옮김`])];
  const item = (entry, mark) => `<li${mark ? ` class="is-${mark[0]}"` : ""}><span>${escapeHtml(entry.n)}</span><i>${escapeHtml(entry.c)}</i>${mark ? `<small>${escapeHtml(mark[1])}</small>` : ""}</li>`;
  const list = (entries) => entries.map((entry) => item(entry, marks.get(curriculumEntryKey(entry)))).join("");
  return ["1", "2", "3"].flatMap((g) => ["1", "2"].map((s) => {
    const entries = plan.filter((entry) => entry.g === g && entry.s === s);
    const fixed = entries.filter((entry) => entry.k !== "선택");
    const picks = entries.filter((entry) => entry.k === "선택");
    const removed = gone.filter(([entry]) => entry.g === g && entry.s === s);
    return `<section class="ph-term"><h4>${g}학년 ${s}학기</h4>${
      removed.length ? `<ul>${removed.map(([entry, text]) => item(entry, ["out", text])).join("")}</ul>` : ""}${
      fixed.length ? `<h5>지정</h5><ul>${list(fixed)}</ul>` : ""}${picks.length ? `<h5>선택</h5><ul>${list(picks)}</ul>` : ""}${
      entries.length || removed.length ? "" : '<p class="ph-empty">과목 없음</p>'}</section>`;
  })).join("");
}

function planHistoryComparison(year) {
  const versions = state.curriculumVersions?.[year] || [];
  const index = Math.max(0, versions.findIndex((version) => version.id === planHistoryView?.id));
  const version = versions[index];
  if (!version) return null;
  const latest = versions.at(-1);
  const layout = curriculumCohortLayout(year);
  const now = layout ? compactCurriculumEntries(layout, curriculumVersionPlanRows(year)) : [];
  const same = version === latest && Boolean(layout);
  const previous = versions[index - 1] || null;
  const mode = same || planHistoryView.mode === "previous" ? "previous" : "current";
  return { versions, version, previous, same, mode, restorable: Boolean(version.packed || version.snapshot?.layout?.rows),
    back: diffCurriculumPlans(now, version.plan),
    diff: mode === "previous" ? (previous ? diffCurriculumPlans(previous.plan, version.plan) : null) : diffCurriculumPlans(now, version.plan) };
}

function planHistoryCount(diff) {
  const parts = [["추가", diff.added], ["빠짐", diff.removed], ["학기 옮김", diff.moved], ["바뀜", diff.changed]].filter(([, list]) => list.length);
  return parts.length ? parts.map(([label, list]) => `${label} ${list.length}`).join(" · ") : "달라진 과목 없음";
}

function planHistoryDialog() {
  let dialog = document.getElementById("planHistoryDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML("beforeend", `<dialog class="ph-dialog" id="planHistoryDialog" aria-labelledby="planHistoryTitle">
    <header class="ph-head"><h2 id="planHistoryTitle">편제표 변경 이력</h2><span id="planHistoryScope"></span>
      <button class="button button-quiet" type="button" data-ph-close>닫기</button></header>
    <div class="ph-body"><ol class="ph-list" id="planHistoryList" aria-label="버전 목록"></ol>
      <div class="ph-main" id="planHistoryMain" aria-live="polite"></div></div>
  </dialog>`);
  dialog = document.getElementById("planHistoryDialog");
  dialog.addEventListener("click", (event) => planHistoryClick(event).catch((error) => showAppToast(`이력 처리 실패: ${error.message}`, "error")));
  dialog.addEventListener("close", () => { planHistoryView = null; });
  return dialog;
}

function renderPlanHistory() {
  const dialog = document.getElementById("planHistoryDialog");
  if (!planHistoryView || !dialog) return;
  const { year } = planHistoryView;
  const main = document.getElementById("planHistoryMain");
  const list = document.getElementById("planHistoryList");
  document.getElementById("planHistoryScope").textContent = curriculumVersionScopeLabel(year);
  const view = planHistoryComparison(year);
  if (!view) {
    list.innerHTML = "";
    main.innerHTML = '<p class="ph-empty">아직 남은 버전이 없어요. 편제표를 올리거나 고치면 저절로 남습니다.</p>';
    return;
  }
  const { version, versions, previous, same, mode, restorable, back, diff } = view;
  planHistoryView.id = version.id;
  const top = list.scrollTop;
  list.innerHTML = planHistoryListHtml(versions, version.id);
  list.scrollTop = top;
  const warnings = same || !restorable ? [] : planHistoryImpact(year, back, version);
  const undo = planHistoryView.undo && versions.some((item) => item.id === planHistoryView.undo) ? planHistoryView.undo : "";
  main.innerHTML = `${undo ? `<p class="ph-done" role="status">되돌렸어요. 되돌리기 전 모습도 목록에 남아 있어요. <button class="button" type="button" data-ph-restore="${escapeHtml(undo)}">되돌리기 취소</button></p>` : ""}
    <div class="ph-bar"><div><strong>${escapeHtml(curriculumVersionLabel(version))}${version.reason ? ` · ${escapeHtml(version.reason)}` : ""}</strong>
        <span>${escapeHtml([version.fileName, version.basis].filter(Boolean).join(" · "))}</span></div>
      <button class="button" type="button" data-ph-name${restorable ? "" : " disabled"}>${version.draft ? "이름 붙이기" : "이름 바꾸기"}</button>
      <button class="button button-primary" type="button" data-ph-restore="${escapeHtml(version.id)}"${same || !restorable ? " disabled" : ""}>${
        same ? "지금 편제표예요" : restorable ? "이 버전으로 되돌리기" : "요약만 있어 되돌릴 수 없어요"}</button></div>
    ${warnings.length ? `<div class="ph-warn"><b>되돌리면 확인할 것</b><ul>${warnings.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul></div>` : ""}
    <div class="ph-compare">${same ? "" : `<button type="button" data-ph-mode="current" aria-pressed="${mode === "current"}">지금과 비교</button>`}
      <button type="button" data-ph-mode="previous" aria-pressed="${mode === "previous"}"${previous ? "" : " disabled"}>바로 앞 버전과 비교</button>
      <span>${diff ? `${mode === "current" && curriculumDiffRows(diff).length ? "되돌리면 " : ""}${escapeHtml(planHistoryCount(diff))}` : "처음 버전"}</span>
      <button class="button button-quiet" type="button" data-ph-export${diff && curriculumDiffRows(diff).length ? "" : " disabled"}>변경 내역 엑셀</button></div>
    <div class="ph-board">${planHistoryBoardHtml(version.plan, diff)}</div>`;
}

function renderPlanHistoryButton() {
  const button = document.getElementById("openPlanHistory");
  if (!button) return;
  const year = activeCurriculumVersionKey();
  const count = (state.curriculumVersions?.[year] || []).length;
  document.getElementById("planHistoryCount").textContent = count ? `${count}` : "";
  button.disabled = !count && !state.curriculumImportedLayout;
}

async function openPlanHistory(id = "") {
  const dialog = planHistoryDialog();
  await planHistoryCheck();
  const year = activeCurriculumVersionKey();
  // 예전 판에서 고친 뒤 남기지 않은 모습이면 지금 모습도 목록에 넣는다(맨 위 '지금'이 늘 화면의 편제표가 되게)
  const content = planHistoryContent(year);
  if (content && await planHistoryRecord(year, null, content)) {
    planHistoryOpen.delete(year);   // 이어서 고친 것과 묶이지 않게
    renderPlanHistoryButton();
  }
  planHistoryView = { year, id: id || (state.curriculumVersions?.[year] || []).at(-1)?.id || "", mode: "current", undo: "" };
  if (!dialog.open) dialog.showModal();
  renderPlanHistory();
}

async function planHistoryClick(event) {
  const at = (selector) => event.target.closest(selector);
  if (event.target.id === "planHistoryDialog" || at("[data-ph-close]")) { document.getElementById("planHistoryDialog").close(); return; }
  if (!planHistoryView || planHistoryView.busy) return;
  const { year } = planHistoryView;
  const item = at("[data-ph-id]");
  if (item) { planHistoryView.id = item.dataset.phId; renderPlanHistory(); return; }
  const mode = at("[data-ph-mode]");
  if (mode) { planHistoryView.mode = mode.dataset.phMode; renderPlanHistory(); return; }
  if (at("[data-ph-export]")) { exportPlanHistory(year); return; }
  if (at("[data-ph-name]")) {
    const version = planHistoryComparison(year).version;
    const name = await appPrompt("이 버전의 이름을 적어 주세요. 이름 붙인 버전은 저절로 지워지지 않아요.",
      { title: version.draft ? "버전에 이름 붙이기" : "이름 바꾸기", ok: "저장", value: version.draft ? "" : version.reason });
    if (name && await planHistoryRename(year, version.id, name)) { renderCurriculumStep(); renderPlanHistory(); }
    return;
  }
  const restore = at("[data-ph-restore]");
  if (!restore) return;
  const target = (state.curriculumVersions?.[year] || []).find((version) => version.id === restore.dataset.phRestore);
  const undoing = target?.id === planHistoryView.undo;
  if (target && !undoing) {
    const lines = planHistoryImpact(year, planHistoryComparison(year).back, target);
    if (lines.length && !await appConfirm(`${lines.map((line) => `· ${line}`).join("\n")}\n\n지금 모습도 이력에 남아 다시 돌아올 수 있어요. 되돌릴까요?`,
      { title: "되돌리기 전에 확인해 주세요", ok: "되돌리기" })) return;
  }
  if (!planHistoryView) return;
  planHistoryView.busy = true;
  try {
    const { version, beforeId, groupError } = await planHistoryRestore(year, restore.dataset.phRestore);
    if (planHistoryView) Object.assign(planHistoryView, { id: version.id, mode: "previous", undo: undoing ? "" : beforeId });
    renderCurriculumStep();
    if (typeof planComplianceChanged === "function") planComplianceChanged();
    if (typeof renderWorkspaceContext === "function") renderWorkspaceContext();
    showAppToast(groupError ? `편제표는 되돌렸지만 선택 그룹 설정은 되돌리지 못했습니다: ${groupError}` : undoing ? "되돌리기를 취소했어요." : "편제표를 되돌렸어요.", groupError ? "error" : "success");
  } finally {
    if (planHistoryView) planHistoryView.busy = false;
    renderPlanHistory();
  }
}

function exportPlanHistory(year) {
  const { version, previous, mode, diff } = planHistoryComparison(year);
  const label = (item) => `${curriculumVersionLabel(item, null)}${item.reason ? ` ${item.reason}` : ""}`;
  const title = mode === "previous" ? `${label(previous)} → ${label(version)}` : `지금 편제표 → ${label(version)}`;
  downloadBlob(createWorkbookBlob([{
    name: "변경 내역", widths: [12, 22, 34, 30], merges: ["A1:D1", "A2:D2"],
    rows: [
      [{ v: `${curriculumVersionScopeLabel(year)} 변경 내역`, s: 1 }],
      [{ v: title, s: 8 }],
      [{ v: "구분", s: 2 }, { v: "학년·학기", s: 2 }, { v: "과목", s: 2 }, { v: "내용", s: 2 }],
      ...curriculumDiffRows(diff).map((row) => row.map((value, index) => ({ v: value, s: index >= 2 ? 3 : 4 })))
    ]
  }]), `${year.replace(":", "-")}_편제표_변경내역.xlsx`);
}

async function startPlanHistory() {
  if (typeof document === "undefined" || !document.getElementById("openPlanHistory")) return;
  document.getElementById("openPlanHistory").addEventListener("click", () => openPlanHistory());
  try { await workspaceStartupReady; } catch { /* 읽기 실패는 앱이 알린다 */ }
  await planHistoryCheck();   // 연 때의 모습을 기억만 한다(아무것도 안 고치면 자료를 바꾸지 않아 다른 창과 부딪히지 않음)
  renderPlanHistoryButton();
  let checked = stateRevision;
  let last = stateRevision;
  window.setInterval(() => {
    if (stateRevision === checked) return;
    if (stateRevision !== last) { last = stateRevision; return; }   // 아직 고치는 중
    checked = stateRevision;
    planHistoryCheck();
  }, PLAN_HISTORY_TICK_MS);
}

if (typeof document !== "undefined" && document.getElementById) startPlanHistory();
