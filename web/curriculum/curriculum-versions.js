"use strict";
// 편제표 버전(이름 붙인 버전·올린 파일·되돌린 버전)을 남기고 견주는 계산. 저절로 남는 버전과 이력 팝업은 plan-history.js.

function curriculumCellNumber(value) {
  const text = String(value ?? "").replace(/\s+/g, "");
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : 0;
}

function cleanCurriculumSubjectName(name) {
  return String(name ?? "").replace(/↔/g, " ").replace(/^[*＊★☆■\s]+|[*＊★☆■\s]+$/g, "").replace(/\s+/g, " ").trim();
}

function curriculumCohortLayout(year) {
  year = String(year);
  const annualYear = year.match(/^annual:(\d{4})$/)?.[1];
  if (annualYear) {
    if (state.curriculumPlanType === "annual" && String(state.curriculumCohortYear) === annualYear) {
      return state.curriculumImportedLayout || null;
    }
    return state.curriculumAnnualPlans?.[annualYear]?.importedLayout || null;
  }
  if (state.curriculumPlanType !== "annual" &&
      String(state.curriculumCohortYear) === year && state.curriculumImportedLayout) return state.curriculumImportedLayout;
  return state.curriculumCohorts?.[year]?.importedLayout || null;
}

function activeCurriculumVersionKey() {
  return typeof curriculumPlanVersionKey === "function"
    ? curriculumPlanVersionKey()
    : state.curriculumPlanType === "annual"
      ? `annual:${state.curriculumCohortYear}`
      : String(state.curriculumCohortYear);
}

function curriculumVersionScopeLabel(key) {
  const annualYear = String(key).match(/^annual:(\d{4})$/)?.[1];
  return annualYear
    ? `${annualYear}학년도 전학년 편제표`
    : `${key}학년도 신입생 3개년 편제표`;
}

// 편제표 레이아웃에서 학년·학기별 과목 항목을 읽는다. 병합된 과목 행(택n·교차집중 아래 숫자 행)과
// 학기 칸 메모(소인수/공동 ○학년 ○학기 ○학점)를 해석하고, 소계·창체 행은 제외한다.
function curriculumPlanEntries(layout) {
  if (layout?.planData && typeof curriculumDataPlanEntries === "function") return curriculumDataPlanEntries(layout);
  const result = { entries: [], issues: [] };
  if (!layout || !Array.isArray(layout.rows) || !layout.rows.length) return result;
  const columns = importedPlanColumnMap(layout);
  if (columns.subject < 0) {
    result.issues.push("편제표에서 과목명 열을 찾지 못했습니다.");
    return result;
  }
  if (!columns.semesters.some((column) => column >= 0)) {
    result.issues.push("편제표에서 학년·학기 열(1학년 1학기 ~ 3학년 2학기)을 찾지 못했습니다.");
    return result;
  }
  const rows = expandCurriculumLayoutRows(layout);
  const compact = (value) => String(value ?? "").replace(/\s+/g, "");
  const creditOf = (row, column) => column >= 0 ? curriculumCellNumber(row[column]) : 0;
  const contexts = importedPlanCourseContexts(layout, columns);
  const choiceSheetMerges = typeof curriculumSheetMerges === "function"
    ? curriculumSheetMerges(layout).filter((merge) => merge.kind !== "plain") : [];
  // 원본 양식의 '택n' 묶음 안에는 자기 학점 칸이 비어 있는 과목 행이 있다. 묶음 학점으로 그 학기에 편성된 것으로 본다.
  const choiceBlocks = typeof curriculumChoiceBlocks === "function" ? curriculumChoiceBlocks(layout, columns) : [];
  const contextRows = new Set(contexts.map((context) => context.rowIndex));
  const firstSemesterColumn = Math.min(...columns.semesters.filter((column) => column >= 0));
  // 과목명 칸이 비어 있고 앞쪽 열에 자기 값이 없는 바로 아래 행(택n·교차집중 아래 숫자 행)은 같은 과목으로 본다.
  const hasOwnLabel = (row) => {
    for (let column = 0; column < firstSemesterColumn; column++) {
      if (String(row?.[column] ?? "").trim() && !row?._mergedFillColumns?.has(column)) return true;
    }
    return false;
  };
  for (const context of contexts) {
    const subjectText = compact(context.subject);
    if (/소계|창의적체험|총이수|이수학점|합계|과목명|세부과목|교육과정|표기방법/.test(subjectText)) continue;
    if (["공통", "일반", "진로", "융합"].includes(subjectText)) continue;
    const names = context.subject.split(/[,，、]/).map(cleanCurriculumSubjectName).filter(Boolean);
    if (!names.length) continue;
    let endRow = context.rowIndex;
    while (endRow - context.rowIndex < 3 && endRow + 1 < rows.length && !contextRows.has(endRow + 1) &&
      !hasOwnLabel(rows[endRow + 1])) endRow++;
    const spanRows = [];
    for (let rowIndex = context.rowIndex; rowIndex <= endRow; rowIndex++) spanRows.push(rows[rowIndex] || []);
    const valuesAt = (column) => column < 0 ? [] : spanRows.map((row) => String(row[column] ?? "").trim()).filter(Boolean);
    const credit = creditOf(context.row, columns.opCredit) || creditOf(context.row, columns.baseCredit) ||
      creditOf(context.row, columns.genericCredit);
    const divisionText = compact(context.division);
    const division = divisionText.includes("학생선택") ? "학생선택" : divisionText.includes("학교지정") ? "학교지정" : "";
    const semesterTexts = columns.semesters.flatMap((column) => valuesAt(column));
    const choiceTag = semesterTexts.join(" ").match(/택\s*\d+/)?.[0]?.replace(/\s+/g, "") || "";
    const crossed = /교차/.test(semesterTexts.join(" ")) || context.subject.includes("↔");
    const area = String(context.area || "").replace(/↔/g, " ").replace(/\s+/g, " ").trim();
    const base = { area, division, detail: context.selectionType || "", names: names.length, crossed, choiceTag, rowIndex: context.rowIndex };
    const note = semesterTexts.find((value) => /[123]\s*학년/.test(value) && /학기/.test(value));
    if (note) {
      const kind = /공동/.test(note) ? "공동" : /소인수/.test(note) ? "소인수" : "";
      const grade = note.match(/([123])\s*학년/)?.[1] || "";
      const semesters = (note.match(/([12](?:\s*[,·]\s*[12])*)\s*학기/)?.[1] || "").split(/[,·]/).map((part) => part.trim()).filter(Boolean);
      const noteCredit = Number(note.match(/(\d+(?:\.\d+)?)\s*학점/)?.[1]) || credit;
      if (!grade || !semesters.length) {
        result.issues.push(`${names.join(", ")}: 학기 칸 메모 '${note}'의 학년·학기를 읽지 못했습니다.`);
        continue;
      }
      for (const semester of semesters) {
        names.forEach((subject, nameIndex) => result.entries.push({
          ...base, grade, semester, subject, nameIndex, credit: noteCredit, creditSource: "note", note,
          kind: kind || (division === "학생선택" || choiceTag ? "선택" : "지정")
        }));
      }
      continue;
    }
    columns.semesters.forEach((column, index) => {
      const values = valuesAt(column);
      const sheetMerge = choiceSheetMerges.find((merge) =>
        column >= merge.startColumn && column <= merge.endColumn &&
        context.rowIndex >= merge.startRow && context.rowIndex <= merge.endRow);
      const block = sheetMerge ? null : choiceBlocks.find((item) => item.column === column &&
        context.rowIndex >= item.startRow && context.rowIndex <= item.endRow && Number(item.credit) > 0);
      if (!sheetMerge && !block && (!values.length || values.every((value) => /^[-–—]+$/.test(value) || /^0(?:\.0+)?$/.test(value)))) return;
      const numeric = values.map(curriculumCellNumber).find((value) => value > 0);
      const readable = values.every((value) => curriculumCellNumber(value) > 0 || /택\s*\d+|교차|[-–—]/.test(value));
      if (!sheetMerge && !block && !numeric && !readable) {
        result.issues.push(`${names.join(", ")} ${Math.floor(index / 2) + 1}학년 ${(index % 2) + 1}학기 칸 '${values[0]}'을(를) 숫자로 읽지 못해 운영학점 ${credit}을(를) 사용했습니다.`);
      }
      names.forEach((subject, nameIndex) => result.entries.push({
        ...base,
        crossed: sheetMerge ? sheetMerge.kind === "cross" : /교차/.test(values.join(" ")) || context.subject.includes("↔"),
        grade: String(Math.floor(index / 2) + 1),
        semester: String((index % 2) + 1),
        subject,
        nameIndex,
        credit: sheetMerge?.credit || numeric || (!values.length && block ? block.credit : credit),
        creditSource: numeric ? "semester" : !values.length && block ? "block" : "credit",
        kind: sheetMerge || block || division === "학생선택" || choiceTag ? "선택" : "지정"
      }));
    });
  }
  return result;
}

function curriculumVersionPlanRows(year) {
  year = String(year);
  const annualYear = year.match(/^annual:(\d{4})$/)?.[1];
  if (annualYear) {
    return state.curriculumPlanType === "annual" && String(state.curriculumCohortYear) === annualYear
      ? state.curriculumPlan
      : state.curriculumAnnualPlans?.[annualYear]?.plan || [];
  }
  return state.curriculumPlanType !== "annual" && String(state.curriculumCohortYear) === year
    ? state.curriculumPlan
    : state.curriculumCohorts?.[year]?.plan || [];
}

function compactCurriculumEntries(layout, planRows = []) {
  const semesterFields = ["sem11", "sem12", "sem21", "sem22", "sem31", "sem32"];
  const groupAssignments = new Map();
  const opCredits = new Map();   // 운영학점만 고친 것도 이력에 보이게
  for (const row of planRows) {
    const subject = normalizeResultCourseName(row.subject);
    if (!subject) continue;
    if (Number(row.opCredit)) opCredits.set(`${row.grade}|${subject}`, Number(row.opCredit));
    for (const [index, field] of semesterFields.entries()) {
      if (!String(row[field] || "").trim()) continue;
      const explicit = row.semesterGroups && Object.prototype.hasOwnProperty.call(row.semesterGroups, field);
      const group = explicit ? row.semesterGroups[field] : row.bundleName
        ? { name: row.bundleName, pick: row.bundlePick }
        : null;
      if (!group) continue;
      const semester = String((index % 2) + 1);
      groupAssignments.set(`${row.grade}|${semester}|${subject}`, {
        group: String(group.name || ""),
        pick: Math.max(0, Number(group.pick) || 0)
      });
    }
  }
  return curriculumPlanEntries(layout).entries.map((entry) => ({
    g: entry.grade, s: entry.semester, n: entry.subject, c: entry.credit, k: entry.kind, a: entry.area, t: entry.detail, crossed: entry.crossed,
    ...(opCredits.has(`${entry.grade}|${normalizeResultCourseName(entry.subject)}`) ? { o: opCredits.get(`${entry.grade}|${normalizeResultCourseName(entry.subject)}`) } : {}),
    ...(groupAssignments.get(`${entry.grade}|${entry.semester}|${normalizeResultCourseName(entry.subject)}`) || {})
  }));
}

function curriculumVersionSnapshot(layout, plan, fileName, templateRows = plan) {
  const copy = JSON.parse(JSON.stringify(layout));
  delete copy.changeBaseline;
  delete copy.changeBaselineError;
  return { layout: copy, plan: JSON.parse(JSON.stringify(plan)),
    templateRows: JSON.parse(JSON.stringify(templateRows)), fileName: String(fileName || "") };
}

function latestCurriculumSavedVersion(year = activeCurriculumVersionKey()) {
  return (state.curriculumVersions?.[year] || []).filter((version) => version.snapshot?.layout?.rows).at(-1) || null;
}

// 이력 시점의 편제표를 만든 변환기 버전. 데이터가 없는 표 기반 이력은 비교할 때 지금 규칙으로 데이터로 바꾸므로 지금 변환기로 본다.
function curriculumVersionConverter(version) {
  const data = version?.snapshot?.layout?.planData;
  if (!data) return typeof PLAN_DATA_CONVERTER !== "undefined" ? PLAN_DATA_CONVERTER : 0;
  return Number(data.converter) || 1;
}

// '원본 다시 읽기(변환기 갱신)' 자동 기록인지(교사가 저장한 시점이 아니다)
function curriculumVersionIsReconvert(version) {
  return Boolean(version?.reconvert) || /^원본 다시 읽기\(변환기 갱신\)/.test(String(version?.reason || ""));
}

// 변경 표시의 비교 기준 시점. 마지막으로 저장한 시점이 기준이고, 그 뒤 '원본 다시 읽기(변환기 갱신)' 자동 기록만 있으면
// (교사의 편집이 아니므로) 그 앞 시점을 기준으로 둔다 — 단, 그 시점이 같은 변환기로 정규화돼 있을 때만(아니면 서식·자동 수정 차이가 변경으로 보인다).
function curriculumComparisonVersion(year = activeCurriculumVersionKey()) {
  const versions = (state.curriculumVersions?.[year] || []).filter((version) => version.snapshot?.layout?.rows);
  let index = versions.length - 1;
  while (index > 0 && curriculumVersionIsReconvert(versions[index]) &&
    curriculumVersionConverter(versions[index - 1]) >= curriculumVersionConverter(versions[index])) index--;
  return versions[index] || null;
}

// 비교 기준 안내: '10.12 14:30' + 시점 이름(변경 사유)
function curriculumBaselineLabel(baseline, year = activeCurriculumVersionKey()) {
  const version = baseline?.versionId ? (state.curriculumVersions?.[year] || []).find((item) => item.id === baseline.versionId) : null;
  const date = new Date(version?.savedAt || baseline?.savedAt || "");
  const pad = (value) => String(value).padStart(2, "0");
  const time = Number.isNaN(date.getTime()) ? "" : `${date.getMonth() + 1}.${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return { time, name: String(version?.reason || "").trim(), version };
}

function curriculumSavedBaseline(snapshot, id, savedAt) {
  return {
    version: 2, rows: JSON.parse(JSON.stringify(snapshot.layout.rows)),
    mergedRanges: [...(snapshot.layout.mergedRanges || [])],
    choiceBlockRanges: JSON.parse(JSON.stringify(snapshot.layout.choiceBlockRanges || [])),
    sheetMerges: JSON.parse(JSON.stringify(snapshot.layout.sheetMerges || [])),
    ...(snapshot.layout.planData ? { planData: JSON.parse(JSON.stringify(snapshot.layout.planData)),
      planTemplate: JSON.parse(JSON.stringify(snapshot.layout.planTemplate)) } : {}),
    plan: JSON.parse(JSON.stringify(snapshot.plan)),
    source: "saved", versionId: id, savedAt
  };
}

function recordCurriculumVersion(year, layout, { reason = "", basis = "", fileName = "", auto = false, rollbackOf = "", reconvert = false } = {}) {
  year = String(year);
  if (!/^(?:\d{4}|annual:\d{4})$/.test(year) || !layout) return null;
  const planRows = curriculumVersionPlanRows(year);
  const plan = compactCurriculumEntries(layout, planRows);
  if (!plan.length) return null;
  state.curriculumVersions ||= {};
  const versions = Array.isArray(state.curriculumVersions[year]) ? state.curriculumVersions[year] : [];
  const latest = versions.at(-1);
  const active = year === activeCurriculumVersionKey();
  const data = year.startsWith("annual:")
    ? state.curriculumAnnualPlans?.[year.slice(7)] : state.curriculumCohorts?.[year];
  const snapshot = curriculumVersionSnapshot(layout, planRows, fileName,
    active ? state.curriculumTemplateRows || [] : data?.templateRows || []);
  if (auto && latest?.snapshot && JSON.stringify(latest.snapshot) === JSON.stringify(snapshot)) return null;
  const now = new Date();
  // 2단계 선택 그룹 설정도 같이 남긴다: 편제표만 되돌리면 빠진 과목이 그룹에서도 지워지기 때문(plan-history.js)
  const groups = typeof planHistoryGroupsRead === "function" ? planHistoryGroupsRead(year) : null;
  const version = {
    id: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    savedAt: now.toISOString(),
    reason: String(reason).trim().slice(0, 200),
    basis: String(basis).trim().slice(0, 200),
    fileName: String(fileName || "").slice(0, 200),
    auto: Boolean(auto),
    plan, snapshot, ...(groups ? { groups } : {}), ...(rollbackOf ? { rollbackOf } : {}), ...(reconvert ? { reconvert: true } : {})
  };
  // 방금 저절로 남은 버전과 같은 모습이면 그 자리를 이름 붙인 버전이 대신한다
  if (latest?.draft && !rollbackOf && typeof planHistorySignature === "function" && planHistorySignature(snapshot) === latest.sig) versions.pop();
  versions.push(version);
  state.curriculumVersions[year] = versions;
  return version;
}

function saveCurriculumDraftVersion({ reason, basis = "" }) {
  if (typeof isWorkspaceStorageProtected === "function" && isWorkspaceStorageProtected()) throw new Error("저장 원본을 먼저 복원하세요.");
  if (!String(reason || "").trim()) throw new Error("버전 이름을 적어 주세요.");
  const year = activeCurriculumVersionKey();
  const layout = state.curriculumImportedLayout;
  if (!layout) throw new Error("저장할 편제표가 없습니다.");
  const before = layout.changeBaseline;
  const versions = [...(state.curriculumVersions?.[year] || [])];
  const version = recordCurriculumVersion(year, layout, { reason, basis, fileName: state.curriculumPlanFileName });
  if (!version) throw new Error("편제표의 과목 항목을 읽지 못했습니다.");
  layout.changeBaseline = curriculumSavedBaseline(version.snapshot, version.id, version.savedAt);
  if (!persistState()) {
    state.curriculumVersions[year] = versions;
    if (before) layout.changeBaseline = before;
    else delete layout.changeBaseline;
    throw new Error("버전을 저장하지 못했습니다. 지금 편제표는 그대로입니다. 저장 경고를 확인하고 다시 시도하세요.");
  }
  return version;
}

// snapshot: 저절로 남은 버전(압축해 둠)은 plan-history.js 가 풀어서 넘긴다
function rollbackCurriculumVersion(id, snapshot = null) {
  if (typeof isWorkspaceStorageProtected === "function" && isWorkspaceStorageProtected()) throw new Error("저장 원본을 먼저 복원하세요.");
  const year = activeCurriculumVersionKey();
  const versions = [...(state.curriculumVersions?.[year] || [])];
  const source = versions.find((version) => version.id === id);
  const saved = snapshot || source?.snapshot;
  if (!source || !saved?.layout?.rows) throw new Error("예전 요약 이력에는 전체 편제표가 없어 되돌릴 수 없습니다.");
  const before = {
    layout: state.curriculumImportedLayout, plan: state.curriculumPlan,
    templateRows: state.curriculumTemplateRows, fileName: state.curriculumPlanFileName
  };
  const restored = JSON.parse(JSON.stringify(saved));
  state.curriculumImportedLayout = restored.layout;
  state.curriculumPlan = restored.plan;
  state.curriculumTemplateRows = restored.templateRows || JSON.parse(JSON.stringify(restored.plan));
  state.curriculumPlanFileName = restored.fileName;
  try {
    const version = recordCurriculumVersion(year, restored.layout, {
      reason: `${curriculumVersionLabel(source, null)}${source.draft || !source.reason ? "" : ` '${source.reason}'`} 버전으로 되돌림`,
      fileName: restored.fileName, rollbackOf: source.id
    });
    if (!version) throw new Error("되돌릴 편제표를 읽지 못했습니다.");
    restored.layout.changeBaseline = curriculumSavedBaseline(version.snapshot, version.id, version.savedAt);
    if (!persistState()) throw new Error("되돌린 편제표를 저장하지 못했습니다. 지금 편제표를 그대로 둡니다.");
    state.curriculumMutationRevision += 1;
    state.curriculumUndoStack = [];
    return version;
  } catch (error) {
    state.curriculumVersions[year] = versions;
    state.curriculumImportedLayout = before.layout;
    state.curriculumPlan = before.plan;
    state.curriculumTemplateRows = before.templateRows;
    state.curriculumPlanFileName = before.fileName;
    if (typeof syncActiveCurriculumCohort === "function") syncActiveCurriculumCohort();
    throw error;
  }
}

function curriculumEntryKey(entry) {
  return `${entry.g}|${entry.s}|${normalizeResultCourseName(entry.n)}`;
}

function diffCurriculumPlans(before, after) {
  const beforeMap = new Map(before.map((entry) => [curriculumEntryKey(entry), entry]));
  const afterMap = new Map(after.map((entry) => [curriculumEntryKey(entry), entry]));
  let added = [];
  let removed = [];
  const changed = [];
  for (const [key, entry] of afterMap) {
    const previous = beforeMap.get(key);
    if (!previous) {
      added.push(entry);
      continue;
    }
    const details = [];
    if (previous.c !== entry.c) details.push(`학점 ${previous.c} → ${entry.c}`);
    if (previous.o !== undefined && entry.o !== undefined && previous.o !== entry.o) details.push(`운영학점 ${previous.o} → ${entry.o}`);
    if (previous.k !== entry.k) details.push(`${previous.k || "구분 없음"} → ${entry.k || "구분 없음"}`);
    if (previous.a !== entry.a) details.push(`교과군 ${previous.a || "미지정"} → ${entry.a || "미지정"}`);
    if (previous.t !== undefined && previous.t !== entry.t) details.push(`과목 종류 ${previous.t || "미지정"} → ${entry.t || "미지정"}`);
    if (Boolean(previous.crossed) !== Boolean(entry.crossed)) details.push(entry.crossed ? "교차집중 추가" : "교차집중 제거");
    if ((previous.group || "") !== (entry.group || "")) {
      details.push(`선택 그룹 ${previous.group || "미지정"} → ${entry.group || "미지정"}`);
    }
    if ((previous.pick ?? null) !== (entry.pick ?? null)) {
      details.push(`선택 수 ${previous.pick ?? "미지정"} → ${entry.pick ?? "미지정"}`);
    }
    if (details.length) changed.push({ entry, details });
  }
  for (const [key, entry] of beforeMap) if (!afterMap.has(key)) removed.push(entry);
  const moved = [];
  for (const from of removed) {
    const to = added.find((entry) => entry.g === from.g && normalizeResultCourseName(entry.n) === normalizeResultCourseName(from.n));
    if (!to) continue;
    moved.push({ from, to });
    added = added.filter((entry) => entry !== to);
  }
  removed = removed.filter((entry) => !moved.some((move) => move.from === entry));
  return { added, removed, changed, moved };
}

function curriculumChangeImpact(year, diff) {
  if (String(year).startsWith("annual:")) return null;
  const currentGrade = String(Number($("#schoolYear").value) - Number(year) + 1);
  if (currentGrade !== "1" && currentGrade !== "2") return null;
  const targetGrade = String(Number(currentGrade) + 1);
  const affected = [...diff.removed, ...diff.moved.map((move) => move.from)].filter((entry) => entry.g === targetGrade);
  if (!affected.length) return { currentGrade, round: "", count: 0, subjects: [] };
  const rounds = applicationRoundNumbers().slice().reverse();
  const round = rounds.find((item) => roundStatusData(item)?.students?.some((student) => String(student.grade) === currentGrade));
  if (!round) return { currentGrade, round: "", count: 0, subjects: affected.map((entry) => entry.n) };
  const targets = affected.map((entry) => ({ name: normalizeResultCourseName(entry.n), semester: entry.s }));
  const count = roundStatusData(round).students.filter((student) => String(student.grade) === currentGrade &&
    (student.selections || []).some((selection) => {
      const name = normalizeResultCourseName(selection.applicationSubject?.subject || selection.name);
      const semester = resultCourseSemester(selection);
      return targets.some((target) => target.name === name && (!semester || semester === target.semester));
    })).length;
  return { currentGrade, round, count, subjects: affected.map((entry) => entry.n) };
}

function curriculumDiffRows(diff) {
  const label = (entry) => `${entry.g}학년 ${entry.s}학기`;
  return [
    ...diff.added.map((entry) => ["추가", label(entry), entry.n, `${entry.k || ""} ${entry.c}학점`.trim()]),
    ...diff.removed.map((entry) => ["삭제", label(entry), entry.n, `${entry.k || ""} ${entry.c}학점`.trim()]),
    ...diff.moved.map(({ from, to }) => ["학기 이동", `${label(from)} → ${label(to)}`, to.n, from.c !== to.c ? `학점 ${from.c} → ${to.c}` : ""]),
    ...diff.changed.map(({ entry, details }) => ["변경", label(entry), entry.n, details.join(", ")])
  ];
}

// 시각 글: 오늘·어제, 올해는 '12/4(금) 09:12', 다른 해는 '2025. 12. 4.'(docs/UI-RULES.md 9번). now 가 null 이면 늘 날짜로(글로 남길 때)
function curriculumVersionLabel(version, now = new Date()) {
  const date = new Date(version?.savedAt || "");
  if (Number.isNaN(date.getTime())) return "저장 시각 모름";
  const pad = (value) => String(value).padStart(2, "0");
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const days = !now ? 2 : Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return `오늘 ${time}`;
  if (days === 1) return `어제 ${time}`;
  if (now && date.getFullYear() !== now.getFullYear()) return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()}. ${time}`;
  return `${date.getMonth() + 1}/${date.getDate()}(${"일월화수목금토"[date.getDay()]}) ${time}`;
}

function initCurriculumVersions() {
  const dialog = document.getElementById("curriculumVersionDialog");
  const openButton = document.getElementById("openCurriculumVersionSave");
  if (!dialog || !openButton) return;
  document.getElementById("saveCurriculumVersion").addEventListener("click", () => {
    const reasonInput = document.getElementById("curriculumVersionReason");
    const basisInput = document.getElementById("curriculumVersionBasis");
    if (!state.curriculumImportedLayout) return;
    if (!reasonInput.value.trim()) {
      status.style.color = "#a44939";
      status.textContent = "버전 이름을 적은 뒤 저장하세요.";
      reasonInput.focus();
      return;
    }
    try {
      saveCurriculumDraftVersion({ reason: reasonInput.value, basis: basisInput.value });
      if (typeof planHistoryCheck === "function") planHistoryCheck();   // 고치자마자 저장해도 고치기 전 모습이 남고, 지금 모습을 본 것으로 기억
    } catch (error) {
      status.style.color = "#a44939";
      status.textContent = `버전 저장 실패: ${error.message}`;
      return;
    }
    reasonInput.value = "";
    basisInput.value = "";
    dialog.close?.();
    renderCurriculumStep();
    status.style.color = "#287956";
    status.textContent = `${curriculumVersionScopeLabel(activeCurriculumVersionKey())}의 지금 모습을 이름 붙여 저장했습니다. 변경 표시는 이제 이 버전과 견줍니다.`;
  });
  openButton.addEventListener("click", () => {
    if (!state.curriculumImportedLayout) return;
    document.getElementById("curriculumVersionDialogScope").textContent = `${curriculumVersionScopeLabel(activeCurriculumVersionKey())}에 저장합니다.`;
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
    document.getElementById("curriculumVersionReason").focus();
  });
  document.getElementById("cancelCurriculumVersion")?.addEventListener("click", () => dialog.close());
  document.getElementById("curriculumVersionReason")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); document.getElementById("saveCurriculumVersion").click(); }
  });
}

if (typeof document !== "undefined" && document.getElementById) initCurriculumVersions();
