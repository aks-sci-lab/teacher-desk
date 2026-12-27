"use strict";
// 교과 협의록 → 편제표 바꿀 내용(선생님 2026-12-22). 이 파일은 계산만: AI 가 찾은 줄을 실제 편제표에 맞춰 보고,
// 체크한 것만 차례로 적용한 새 편제표를 만든다. 화면은 minutes-view.js, AI 읽기는 desk/curminutes.py.
// - 짐작해서 넣지 않는다: 어느 입학생인지, 어느 학기·묶음인지, 학점이 얼마인지 모르면 '확인할 것'(ask)으로 돌린다.
// - 편제표를 바꾸는 일은 이미 있는 함수(buildCurriculumSubjectChange, curriculumData…)만 쓴다. 되면 새 표, 안 되면 까닭.
var MINUTES_KINDS = { add: "과목 추가", delete: "과목 삭제", credit: "학점", move: "학기 옮김", swap: "맞바꿈", rename: "과목 이름",
  replace: "과목 바꿈", division: "지정·선택", pick: "택 수", group_credit: "묶음 학점", other: "그 밖" };
var MINUTES_DIVISIONS = { "지정": "학교 지정 교육과정", "선택": "학생 선택 교육과정" };

class MinutesAsk extends Error {}   // 선생님이 정해 주면 되는 것. need: "year" | "group" 이면 화면이 고르기 칸을 보인다.
function minutesAsk(text, need = "") {
  const error = new MinutesAsk(text);
  error.need = need;
  return error;
}

function minutesTerm(grade, semester) {
  return `${grade}학년 ${semester}학기`;
}

function minutesGroups(layout, grade = "", semester = "") {
  return (layout.planData?.groups || []).filter((group) => !grade || group.fields.some((field) =>
    field.slice(3, 4) === String(grade) && (!semester || field.slice(4) === String(semester))));
}

function minutesGroupName(layout, group) {
  const order = minutesGroups(layout).filter((item) => planDataFieldLabel(item.fields) === planDataFieldLabel(group.fields));
  const names = (group.members || []).map((id) => layout.planData.subjects.find((subject) => subject.id === id)?.name).filter(Boolean);
  return `${planDataGroupLabel(group)}${order.length > 1 && names.length ? `(${names.slice(0, 2).join(", ")}${names.length > 2 ? " 등" : ""})` : ""}`;
}

// 어느 묶음인지: 화면에서 고른 것 → 협의록에 적힌 이름 → 그 학기에 하나뿐인 묶음. 여럿이면 묻는다.
function minutesFindGroup(layout, item, grade, semester) {
  if (item.groupId) {
    const chosen = layout.planData.groups.find((group) => group.id === item.groupId);
    if (chosen) return chosen;
  }
  const label = String(item.group || "").match(/([123])\s*-\s*([12])(?:\D*택\s*(\d+))?/);
  let list = minutesGroups(layout, label?.[1] || grade, label?.[2] || semester);
  if (label?.[3]) list = list.filter((group) => Number(group.pick) === Number(label[3]));
  if (item.subject && ["pick", "group_credit"].includes(item.do) && list.length !== 1) {
    const subject = planDataFindName(layout.planData, item.subject);
    const own = subject ? list.filter((group) => group.members.includes(subject.id)) : [];
    if (own.length) list = own;
  }
  if (list.length === 1) return list[0];
  if (!list.length) throw minutesAsk("그 학기에서 선택 묶음을 찾지 못했어요.");
  throw minutesAsk("선택 묶음이 여럿이에요. 어느 묶음인지 골라 주세요.", "group");
}

// 과목의 지금 자리 하나. 협의록에 학기가 없고 자리가 여럿이면 묻는다.
function minutesPlacement(layout, item) {
  const entry = curriculumDataCatalog(layout).find((subject) => planDataNameKey(subject.subject) === planDataNameKey(item.subject));
  if (!entry) throw minutesAsk(`'${item.subject || "과목 이름 없음"}' 과목이 이 편제표에 없어요.`);
  const places = entry.placements.filter((place) => (!item.grade || place.grade === item.grade) && (!item.semester || place.semester === item.semester));
  if (!places.length) {
    throw minutesAsk(`${entry.subject}은(는) 지금 ${entry.placements.map((place) => minutesTerm(place.grade, place.semester)).join(", ") || "학기 없음"}에 있어 협의록과 자리가 달라요.`);
  }
  if (places.length > 1) throw minutesAsk(`${entry.subject}이(가) ${places.map((place) => minutesTerm(place.grade, place.semester)).join(", ")}에 모두 있는데 어느 학기인지 적혀 있지 않아요. 편제표에서 직접 고쳐 주세요.`);
  const subject = planDataFindName(layout.planData, entry.subject);
  const field = `sem${places[0].grade}${places[0].semester}`;
  const group = planDataGroupsOf(layout.planData, subject.id).find((candidate) => candidate.fields.includes(field)) || null;
  if (subject.note) throw minutesAsk(`${entry.subject}은(는) 소인수·공동 교육과정 메모 과목이라 편제표에서 직접 고쳐 주세요.`);
  if (subject.cross?.length) throw minutesAsk(`${entry.subject}은(는) 교차집중 과목이라 편제표에서 직접 고쳐 주세요.`);
  return { entry, place: places[0], field, group };
}

function minutesEditSubject(layout, name, mutate) {
  return curriculumDataEdit(layout, (data) => {
    const subject = planDataIsolate(data, name);
    mutate(subject, data);
  }).layout;
}

function minutesJoinGroup(layout, name, field, group) {
  return group ? curriculumDataMoveSubjectToGroup(layout, name, field, group.id).layout : layout;
}

// 넣을 자리: 선택 과목이고 그 학기에 선택 묶음이 있으면 묶음을 정해야 한다('묶음 밖'은 화면에서 고른 것만).
function minutesTargetGroup(layout, item, grade, semester, division) {
  if (item.groupId === "none" || (division === "학교 지정 교육과정" && !item.group && !item.groupId)) return null;
  if (!minutesGroups(layout, grade, semester).length && !item.group) return null;
  return minutesFindGroup(layout, item, grade, semester);
}

function minutesOfficial(name) {
  const official = findCurriculumOfficialSubject(name);
  if (!official) throw minutesAsk(`'${name || "과목 이름 없음"}'은(는) 2022 개정 과목 목록에 없는 이름이에요. 편제표에서 직접 넣어 주세요.`);
  return official;
}

function minutesAddTo(layout, item, { name, grade, semester, credit, division }) {
  const group = minutesTargetGroup(layout, item, grade, semester, division);
  const amount = Number(credit) || (group ? planDataGroupCredit(layout.planData, group) : 0);
  if (!(amount > 0)) throw minutesAsk("몇 학점인지 적혀 있지 않아요.");
  if (group && Number(credit) > 0 && Number(credit) !== planDataGroupCredit(layout.planData, group)) {
    throw minutesAsk(`협의록은 ${credit}학점인데 넣을 묶음은 과목당 ${planDataGroupCredit(layout.planData, group)}학점이에요.`);
  }
  const added = buildCurriculumDataSubjectChange(layout, [], { action: "add", subject: name, grade, semester, credit: amount, division }).layout;
  return { layout: minutesJoinGroup(added, name, `sem${grade}${semester}`, group), group, amount };
}

// 한 줄을 편제표 하나에 적용. → { layout, where, before, after }. 못 하면 MinutesAsk(정하면 됨) 또는 Error.
function minutesBuild(layout, item) {
  const where = (place) => minutesTerm(place.grade, place.semester);
  if (item.do === "add") {
    const official = minutesOfficial(item.subject);
    if (planDataFindName(layout.planData, official.name)) throw minutesAsk(`${official.name}은(는) 이미 편제표에 있어요.`);
    if (!item.grade || !item.semester) throw minutesAsk("몇 학년 몇 학기에 넣을지 적혀 있지 않아요.");
    if (!item.division && !item.group && !item.groupId) throw minutesAsk("학교 지정인지 학생 선택인지 적혀 있지 않아요.");
    const division = MINUTES_DIVISIONS[item.division] || MINUTES_DIVISIONS["선택"];
    const done = minutesAddTo(layout, item, { name: official.name, grade: item.grade, semester: item.semester, credit: item.credit, division });
    return { layout: done.layout, where: minutesTerm(item.grade, item.semester), before: "없음",
      after: `${done.amount}학점 · ${done.group ? minutesGroupName(layout, done.group) : division.slice(0, 5)}` };
  }
  if (["pick", "group_credit"].includes(item.do)) {
    const group = minutesFindGroup(layout, item, item.grade, item.semester);
    const value = item.do === "pick" ? item.pick : item.credit;
    if (!(Number(value) > 0)) throw minutesAsk(item.do === "pick" ? "택 몇으로 바꿀지 적혀 있지 않아요." : "몇 학점으로 바꿀지 적혀 있지 않아요.");
    const credit = planDataGroupCredit(layout.planData, group);
    const values = item.do === "pick" ? { pick: value, credit } : { pick: group.pick, credit: value };
    return { layout: curriculumDataUpdateGroup(layout, group.id, values).layout, where: minutesGroupName(layout, group),
      before: item.do === "pick" ? `택${group.pick}` : `과목당 ${credit}학점`, after: item.do === "pick" ? `택${value}` : `과목당 ${value}학점` };
  }
  if (["rename", "division", "swap"].includes(item.do) || (item.do === "delete" && !item.grade && !item.semester)) {
    const entry = curriculumDataCatalog(layout).find((subject) => planDataNameKey(subject.subject) === planDataNameKey(item.subject));
    if (!entry) throw minutesAsk(`'${item.subject || "과목 이름 없음"}' 과목이 이 편제표에 없어요.`);
    const places = entry.placements.map(where).join(", ");
    if (item.do === "delete") {
      return { layout: buildCurriculumDataSubjectChange(layout, [], { action: "delete", subject: entry.subject }).layout, where: places,
        before: entry.placements.map((place) => `${place.credit}학점`).join(", "), after: "빠짐" };
    }
    if (item.do === "division") {
      const division = MINUTES_DIVISIONS[item.division];
      if (!division) throw minutesAsk("지정과 선택 중 무엇으로 바꾸는지 적혀 있지 않아요.");
      if (entry.division === division) return { layout, where: places, before: "", after: "" };
      return { layout: buildCurriculumDataSubjectChange(layout, [], { action: "division", subject: entry.subject, division }).layout, where: places,
        before: entry.division.slice(0, 5), after: division.slice(0, 5) };
    }
    if (item.do === "swap") {
      const other = curriculumDataCatalog(layout).find((subject) => planDataNameKey(subject.subject) === planDataNameKey(item.to_subject));
      if (!other) throw minutesAsk(`맞바꿀 '${item.to_subject || "과목 이름 없음"}' 과목이 이 편제표에 없어요.`);
      const at = other.placements.map(where).join(", ");
      return { layout: buildCurriculumDataSubjectChange(layout, [], { action: "swap", subject: entry.subject, targetSubject: other.subject }).layout,
        where: `${other.subject}과(와) 맞바꿈`, before: `${places} ↔ ${at}`, after: `${at} ↔ ${places}` };
    }
    const official = minutesOfficial(item.to_subject);
    if (planDataFindName(layout.planData, official.name) && planDataNameKey(official.name) !== planDataNameKey(entry.subject)) throw minutesAsk(`${official.name}은(는) 이미 편제표에 있어요.`);
    const next = minutesEditSubject(layout, entry.subject, (subject) => {
      const name = planComplianceReplaceName(subject.name, planDataCleanName(entry.subject), official.name);
      if (!name) throw new Error(`'${entry.subject}' 이름 칸을 고치지 못했어요.`);
      subject.name = name;
    });
    return { layout: next, where: places, before: entry.subject, after: official.name };
  }
  const { entry, place, field, group } = minutesPlacement(layout, item);
  if (item.do === "delete") {
    if (entry.placements.length === 1) {
      return { layout: buildCurriculumDataSubjectChange(layout, [], { action: "delete", subject: entry.subject }).layout, where: where(place), before: `${place.credit}학점`, after: "빠짐" };
    }
    if (group) throw minutesAsk("여러 학기 묶음에 든 과목이라 편제표에서 직접 빼 주세요.");
    const next = minutesEditSubject(layout, entry.subject, (subject) => { delete subject.credits[field]; delete subject.texts?.[field]; });
    return { layout: next, where: where(place), before: `${place.credit}학점`, after: "이 학기에서 빠짐" };
  }
  if (item.do === "credit") {
    if (!(Number(item.credit) > 0)) throw minutesAsk("몇 학점으로 바꿀지 적혀 있지 않아요.");
    if (group) throw minutesAsk(`${minutesGroupName(layout, group)} 묶음 과목이라 이 과목만 학점을 바꿀 수 없어요. 묶음 학점을 바꾸거나 묶음에서 빼야 해요.`);
    const next = minutesEditSubject(layout, entry.subject, (subject) => {
      const same = planDataNumber(subject.op) === Number(place.credit) && entry.placements.length === 1;
      subject.credits[field] = Number(item.credit);
      delete subject.texts?.[field];
      if (same) { subject.op = planDataNumberText(item.credit); subject.opFormula = false; }
    });
    return { layout: next, where: where(place), before: `${place.credit}학점`, after: `${item.credit}학점` };
  }
  if (entry.placements.length > 1) throw minutesAsk(`${entry.subject}이(가) 여러 학기에 있어 편제표에서 직접 ${item.do === "move" ? "옮겨" : "바꿔"} 주세요.`);
  if (item.do === "move") {
    if (!item.to_grade || !item.to_semester) throw minutesAsk("어느 학기로 옮길지 적혀 있지 않아요.");
    const division = MINUTES_DIVISIONS[item.division] || entry.division;
    const already = String(place.grade) === String(item.to_grade) && String(place.semester) === String(item.to_semester);
    let target = minutesTargetGroup(layout, item, item.to_grade, item.to_semester, division);
    // 협의록(AI)이 '지금 들어 있는 묶음'을 적기도 한다: 옮길 학기의 묶음이 아니면 그 이름은 빼고 다시 찾는다.
    if (target && !already && !target.fields.includes(`sem${item.to_grade}${item.to_semester}`)) target = minutesTargetGroup(layout, { ...item, group: "", groupId: "" }, item.to_grade, item.to_semester, division);
    if (already && target && target === group) return { layout, where: where(place), before: "", after: "" };
    const credit = Number(item.credit) || Number(place.credit);
    if (target && planDataGroupCredit(layout.planData, target) !== credit) {
      throw minutesAsk(`${credit}학점 과목인데 옮길 묶음은 과목당 ${planDataGroupCredit(layout.planData, target)}학점이에요.`);
    }
    const moved = buildCurriculumDataSubjectChange(layout, [], { action: "move", subject: entry.subject, grade: item.to_grade, semester: item.to_semester, credit, division }).layout;
    return { layout: minutesJoinGroup(moved, entry.subject, `sem${item.to_grade}${item.to_semester}`, target), where: entry.subject === item.subject ? "" : entry.subject,
      before: `${where(place)} ${place.credit}학점`, after: `${minutesTerm(item.to_grade, item.to_semester)} ${credit}학점${target ? ` · ${minutesGroupName(layout, target)}` : ""}` };
  }
  // replace: 그 자리에 새 과목을 넣고 옛 과목을 뺀다(교과가 달라도 구분·묶음은 그대로).
  const official = minutesOfficial(item.to_subject);
  if (planDataFindName(layout.planData, official.name)) throw minutesAsk(`${official.name}은(는) 이미 편제표에 있어요.`);
  const done = minutesAddTo(layout, { ...item, group: "", groupId: group ? group.id : "none" },
    { name: official.name, grade: place.grade, semester: place.semester, credit: item.credit || (group ? 0 : place.credit), division: entry.division });
  const next = buildCurriculumDataSubjectChange(done.layout, [], { action: "delete", subject: entry.subject }).layout;
  return { layout: next, where: where(place), before: `${entry.subject} ${place.credit}학점`, after: `${official.name} ${done.amount}학점` };
}

// 한 줄이 지금 편제표에서 어떤 상태인지: ready(바로 반영 가능) · ask(선생님이 정하거나 확인) · info(이미 같음·바꿀 자리 없음)
// layouts: { 입학년도: layout }
function minutesResolve(item, layouts) {
  if (item.do === "other") return { status: "info", reason: item.note || "" };
  const years = Object.keys(layouts);
  if (!item.year) return { status: "ask", need: "year", reason: "어느 입학생의 편제표인지 적혀 있지 않아요. 골라 주세요." };
  if (!layouts[item.year]) return { status: "ask", need: years.length ? "year" : "", reason: `${item.year} 입학생 편제표가 올라와 있지 않아요.` };
  try {
    const { where, before, after } = minutesBuild(layouts[item.year], item);
    if (before === after) return { status: "info", reason: "편제표가 이미 그렇게 되어 있어요." };
    const doubts = [item.unsure, item.checked === false ? "근거 문장을 협의록에서 찾지 못했어요. 협의록을 직접 확인해 주세요." : ""].filter(Boolean);
    return { status: doubts.length ? "ask" : "ready", can: true, where, before, after, reason: doubts.join(" ") };
  } catch (error) {
    return { status: "ask", need: error.need || "", reason: [item.unsure, error.message].filter(Boolean).join(" ") };
  }
}

// 체크한 줄을 차례로 적용. 앞 줄이 자리를 비워야 되는 줄(묶음에서 빼기 등)은 뒤에 다시 해 본다. layouts 는 바꾸지 않는다.
function minutesApply(items, layouts) {
  const next = { ...layouts };
  const done = [];
  let left = [...items];
  let errors = new Map();
  while (left.length) {
    const again = [];
    errors = new Map();
    for (const item of left) {
      try {
        next[item.year] = minutesBuild(next[item.year], item).layout;
        done.push(item);
      } catch (error) { errors.set(item, error.message); again.push(item); }
    }
    if (again.length === left.length) break;
    left = again;
  }
  return { layouts: next, done, failed: left.map((item) => ({ item, reason: errors.get(item) || "적용하지 못했어요." })) };
}

// 반영하면 점검표에서 달라지는 것: 새로 걸리는 항목·풀리는 항목·총 학점
function minutesCheckChange(before, after) {
  const status = (report) => new Map(report.items.map((item) => [item.id, item]));
  const old = status(before), now = status(after);
  const total = (report) => {
    const { totalMin: min, totalMax: max } = report.stats;
    return planComplianceRound(min) === planComplianceRound(max) ? `${planComplianceRound(min)}` : `${planComplianceRound(min)}~${planComplianceRound(max)}`;
  };
  const worse = [...now.values()].filter((item) => item.status === "확인필요" && (old.get(item.id)?.status !== "확인필요" || old.get(item.id).note !== item.note));
  return { before: total(before), after: total(after),
    added: worse.filter((item) => old.get(item.id)?.status !== "확인필요"), changed: worse.filter((item) => old.get(item.id)?.status === "확인필요"),
    fixed: [...old.values()].filter((item) => item.status === "확인필요" && now.get(item.id)?.status === "O") };
}
