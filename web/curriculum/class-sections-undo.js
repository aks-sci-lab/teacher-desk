// 6단계 분반 편성을 다시 계산해 덮기 전에 묻고, 덮은 뒤 되돌리기(2026-12-24).
// class-sections-edit.js 다음에 로드한다. 편성 계산(class-sections.js)은 건드리지 않고, 저장하기 직전·직후만 맡는다.
// 되돌리기는 마지막 한 번, 이 창을 새로 열기 전까지. 덮은 뒤 학생 옮기기처럼 결과를 또 바꾸면 사라진다(그 고침까지 지우지 않게).

function classSectionsUnassignedCount(result) {
  return new Set((result?.unassigned || []).map((item) => item.studentKey)).size;
}

// 손으로 고정한 학생 수(물음 창에 적어, 고정한 자리는 그대로임을 알린다).
function classSectionsPinnedCount(entry) {
  return Object.values(entry?.pins?.students || {}).filter((ids) => ids?.length).length;
}

// items: [{ label, pinned, previous: 저장된 결과, result: 새 결과 }] → 앞 결과가 있는 그룹마다 { label, pinned, moved, before, after }
function classSectionsOverwriteRows(items) {
  return (items || []).filter((item) => item.previous?.assign).map((item) => ({
    label: item.label || "",
    pinned: item.pinned || 0,
    moved: classSectionsEditChangedStudents(item.previous.assign, item.result?.assign).length,
    before: classSectionsUnassignedCount(item.previous),
    after: classSectionsUnassignedCount(item.result)
  }));
}

function classSectionsOverwriteText(rows) {
  const changed = rows.filter((row) => row.moved || row.after !== row.before);
  const worse = rows.some((row) => row.after > row.before);
  const lines = changed.map((row) => `${row.label ? `· ${row.label}: ` : "· "}분반이 바뀌는 학생 ${row.moved}명, 미배정 ${row.before}명 → ${row.after}명${row.after > row.before ? " (늘어남)" : ""}${row.pinned ? ` · 고정한 학생 ${row.pinned}명의 자리는 그대로` : ""}`);
  return { worse, text: `${worse ? "새 편성은 미배정 학생이 지금보다 많습니다.\n" : ""}지금 편성을 새 편성으로 바꿀까요?\n\n${lines.join("\n")}\n\n바꾼 뒤에도 [편성 되돌리기]로 돌아올 수 있습니다.` };
}

// 같은 학기 다른 그룹에 이미 편성이 있는지. 있으면 [자동 편성]은 지금 그룹만 편성하고(다른 학년 편성과 고정은 그대로),
// 함께 다시 하는 것은 [학기 전체 다시 편성]을 따로 눌러야 한다(2026-12-25).
function classSectionsOthersSolved(round, group, source) {
  return source.groups.some((item) => item.key !== group.key && item.semester === group.semester && classSectionsEntry(round, item.key, false)?.sectionResult?.assign);
}

// 덮어도 되는지: 앞 결과가 없거나 바뀌는 것이 없으면 묻지 않는다. onlyWorse면 미배정이 늘 때만 묻는다('바뀐 학생만 다시 계산').
async function classSectionsConfirmOverwrite(items, { onlyWorse = false } = {}) {
  const rows = classSectionsOverwriteRows(items);
  const { worse, text } = classSectionsOverwriteText(rows);
  if (!worse && (onlyWorse || !rows.some((row) => row.moved || row.after !== row.before))) return true;
  return classSectionsConfirm(text, { title: "새 편성으로 바꾸기", ok: "새 편성으로 바꾸기", cancel: "지금 편성 그대로", danger: worse });
}

// 덮기 직전의 편성을 기억한다. keep: 방금 덮은 것을 다른 방식으로 다시 바꿀 때(비교표에서 고르기) 처음 편성을 그대로 이어 기억한다.
function classSectionsUndoTake(round, keys, { keep = false } = {}) {
  const now = CLASS_SECTIONS_VIEW.undo;
  if (keep && keys.length === 1 && classSectionsUndoReady(round, keys[0]) && Object.keys(now.groups).length === 1) return { ...now };
  const pairs = classSectionsSettings().blockPairs?.[String(round)];
  const groups = {};
  for (const key of keys) {
    const entry = classSectionsEntry(round, key, true);
    groups[key] = { sectionResult: entry.sectionResult, inputStudents: entry.inputStudents, mode: entry.mode };
  }
  return { round, groups, pairs: pairs ? JSON.parse(JSON.stringify(pairs)) : null, stamps: {} };
}

function classSectionsUndoArm(undo) {
  if (!Object.values(undo.groups).some((item) => item.sectionResult?.assign)) { CLASS_SECTIONS_VIEW.undo = null; return; }
  undo.stamps = Object.fromEntries(Object.keys(undo.groups).map((key) => [key, classSectionsEntry(undo.round, key, false)?.sectionResult?.createdAt || ""]));
  CLASS_SECTIONS_VIEW.undo = undo;
}

function classSectionsUndoReady(round, groupKey) {
  const undo = CLASS_SECTIONS_VIEW.undo;
  if (!undo || undo.round !== round || !undo.groups[groupKey]) return false;
  return Object.entries(undo.stamps).every(([key, stamp]) => stamp && classSectionsEntry(round, key, false)?.sectionResult?.createdAt === stamp);
}

function classSectionsUndoButtonHtml(round, groupKey) {
  if (!classSectionsUndoReady(round, groupKey)) return "";
  return `<button class="button" id="classSectionsUndoAuto" type="button" title="방금 다시 계산하기 전의 편성으로 돌아갑니다"${CLASS_SECTIONS_VIEW.running ? " disabled" : ""}>편성 되돌리기</button>`;
}

function classSectionsUndoRun() {
  const context = classSectionsCurrent();
  if (!context?.group || CLASS_SECTIONS_VIEW.running || !classSectionsUndoReady(context.round, context.group.key)) return;
  const undo = CLASS_SECTIONS_VIEW.undo;
  for (const [key, before] of Object.entries(undo.groups)) {
    const entry = classSectionsEntry(undo.round, key, true);
    for (const name of ["sectionResult", "inputStudents", "mode"]) if (before[name] === undefined) delete entry[name]; else entry[name] = before[name];
  }
  const settings = classSectionsSettings();
  if (undo.pairs) settings.blockPairs = { ...(settings.blockPairs || {}), [String(undo.round)]: undo.pairs };
  else if (settings.blockPairs) delete settings.blockPairs[String(undo.round)];
  CLASS_SECTIONS_VIEW.undo = null;
  CLASS_SECTIONS_VIEW.compare = null;
  const count = Object.keys(undo.groups).length;
  classSectionsSetStatus(`${count > 1 ? `그룹 ${count}개를 ` : ""}앞 편성으로 되돌렸습니다 · 미배정 ${classSectionsUnassignedCount(context.entry.sectionResult)}명`);
  classSectionsChanged();
}
