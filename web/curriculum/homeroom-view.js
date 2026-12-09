// 6단계 [학급 편성] 팝업(G2, 2026-12-10) — 개발 중 기능이라 업무 데스크 개발자 모드에서만 단추가 보인다.
// 선생님 12-09: "A로 하면 될거 같은데 드래그 앤 드롭으로 학생 이동할 수 있게 하고(클릭하고 끌기 시작하면 이동 가능한 반만 표시)
// 그리고 정렬도 맞춰", "반 안에 투명한 그리드 그려서 학생들 배치 정갈하게", "한 학급에 최대 35명까지".
// - 자료: [올해 파일 올리기]로 넣은 state.classSections.homeroom[현학년](성별·성적·선택과목·분리/합반, 이름 없음).
//   이름은 이 창 메모리에서만(올린 파일·차수 명렬) 붙이고 저장하지 않는다.
// - 반 카드(A안): 카드 안 두 칸 격자(최대 인원만큼 자리), 번호 순(반마다 여학생 먼저 가나다)으로 저절로 정렬.
// - 끌기 시작하면 갈 수 없는 반(분리·최대 인원·고정·학급 단위 과목)은 흐리게, 이유는 카드에 적는다. 합반 묶음은 같이 옮긴다.
// - [자동 편성]은 homeroom-assign.js 계산을 조금씩 나눠 돌린다(화면이 멈추지 않게). 고친 것은 [되돌리기]로 하나씩.
// - [내년 반 배정표로 확정] → 6단계 classMaps. 확정 뒤 성적 지우기를 묻는다(선생님 12-09 답 '나').

var HOMEROOM_VIEW = { grade: "", history: [], running: false, drag: null, dev: null };

function homeroomViewEsc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// 업무 데스크 개발자 모드인지(데스크가 준 화면에서만 물어봄). 주소에 ?dev=1 이면 시험용으로 켬.
async function homeroomViewDevMode() {
  if (HOMEROOM_VIEW.dev !== null) return HOMEROOM_VIEW.dev;
  if (/[?&]dev=1\b/.test(window.location.search)) return (HOMEROOM_VIEW.dev = true);
  const token = document.querySelector('meta[name="desk-token"]')?.content || "";
  if (!token || token.startsWith("__")) return (HOMEROOM_VIEW.dev = false);
  try {
    const response = await fetch("/api/state", { headers: { "X-Desk-Token": token }, cache: "no-store" });
    HOMEROOM_VIEW.dev = Boolean(response.ok && (await response.json())?.settings?.dev_mode);
  } catch { HOMEROOM_VIEW.dev = false; }
  return HOMEROOM_VIEW.dev;
}

function homeroomViewData() {
  const store = classSectionsStore();
  const all = classSectionsPlain(store.homeroom) ? store.homeroom : {};
  const grade = HOMEROOM_VIEW.grade && all[HOMEROOM_VIEW.grade] ? HOMEROOM_VIEW.grade : Object.keys(all).sort()[0] || "";
  HOMEROOM_VIEW.grade = grade;
  return grade ? all[grade] : null;
}

// 이름: 이 창에서 올린 반 편성 결과 파일 > 6단계 차수 명렬. 없으면 학번 열쇠.
function homeroomViewNames() {
  const names = new Map();
  try {
    const round = typeof classSectionsDefaultRound === "function" ? (CLASS_SECTIONS_VIEW.round || classSectionsDefaultRound()) : "";
    if (round && typeof classSectionsStudentNames === "function") for (const [key, name] of classSectionsStudentNames(round)) if (name) names.set(key, name);
  } catch { /* 차수 자료 없음 */ }
  for (const s of (typeof YEARFILE_VIEW !== "undefined" && YEARFILE_VIEW.read?.homeroom?.students) || []) {
    const key = typeof yearfileCurrentKey === "function" ? yearfileCurrentKey(s.current) : "";
    if (key && s.name) names.set(key, s.name);
  }
  return names;
}

function homeroomViewPlan(data) {
  if (!classSectionsPlain(data.plan)) data.plan = {};
  const plan = data.plan;
  if (!classSectionsPlain(plan.assign) || !Object.keys(plan.assign).length) {
    plan.assign = Object.fromEntries(data.students.filter((s) => s.next?.classroom).map((s) => [s.key, String(s.next.classroom)]));
  }
  const used = Object.values(plan.assign).map(Number).filter((n) => n > 0);
  if (!plan.rooms) plan.rooms = used.length ? Math.max(...used) : Math.max(1, Math.ceil(data.students.length / 30));
  if (!plan.maxSize) plan.maxSize = HOMEROOM_MAX_SIZE;
  if (!plan.priority) plan.priority = "balanced";
  if (!plan.numbering) plan.numbering = "genderFirst";
  return plan;
}

function homeroomViewInput(data, plan) {
  return { students: data.students.map((s) => ({ key: s.key, gender: s.gender, score: s.score, subjects: s.subjects, courses: s.courses, oldRoom: s.key.split("-")[1] })),
    rooms: plan.rooms, separate: data.separate || [], together: data.together || [], maxSize: plan.maxSize, priority: plan.priority };
}

function homeroomViewSave() {
  if (typeof classSectionsChanged === "function") classSectionsChanged(false);
}

function homeroomViewDialog() {
  let dialog = document.getElementById("homeroomDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML("beforeend", `<dialog class="app-dialog hr-dialog" id="homeroomDialog" aria-labelledby="homeroomTitle">
    <div class="hr-top"><h3 id="homeroomTitle">학급 편성</h3><div class="hr-controls" id="homeroomControls"></div>
      <button class="button" type="button" id="homeroomClose">닫기</button></div>
    <div class="hr-metrics" id="homeroomMetrics" role="status" aria-live="polite"></div>
    <div class="hr-grid" id="homeroomGrid"></div></dialog>`);
  dialog = document.getElementById("homeroomDialog");
  dialog.querySelector("#homeroomClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { if (typeof renderClassSections === "function") renderClassSections(); });
  dialog.addEventListener("change", homeroomViewChange);
  dialog.addEventListener("click", homeroomViewClick);
  dialog.addEventListener("pointerdown", homeroomViewPointerDown);
  return dialog;
}

function homeroomViewOpen() {
  const dialog = homeroomViewDialog();
  HOMEROOM_VIEW.names = homeroomViewNames();
  HOMEROOM_VIEW.history = [];
  homeroomViewRender();
  if (!dialog.open) dialog.showModal();
}

function homeroomViewRender() {
  const data = homeroomViewData();
  const controls = document.getElementById("homeroomControls");
  const grid = document.getElementById("homeroomGrid");
  const metricsBox = document.getElementById("homeroomMetrics");
  if (!controls || !grid) return;
  if (!data || !data.students?.length) {
    controls.innerHTML = "";
    metricsBox.innerHTML = "";
    grid.innerHTML = '<p class="cs-empty">학급 편성 자료가 없습니다. 6단계 [올해 파일 올리기]에서 반 편성 결과 엑셀을 넣으세요.</p>';
    return;
  }
  const esc = homeroomViewEsc;
  const plan = homeroomViewPlan(data);
  const input = homeroomViewInput(data, plan);
  const result = homeroomEvaluate(input, plan.assign, { priority: plan.priority });
  const byKey = new Map(data.students.map((s) => [s.key, s]));
  const names = HOMEROOM_VIEW.names || new Map();
  const numbering = homeroomNumbering(data.students.map((s) => ({ key: s.key, gender: s.gender, name: names.get(s.key) || "" })), plan.assign, plan.numbering);
  const priorities = Object.entries(HOMEROOM_PRIORITIES).map(([id, p]) => `<option value="${id}"${plan.priority === id ? " selected" : ""}>${esc(p.label)}</option>`).join("");
  controls.innerHTML = `<span class="cs-note">현 ${esc(HOMEROOM_VIEW.grade)}학년 ${data.students.length}명</span>
    <label>반 수 <input class="cs-num" type="number" min="1" max="30" value="${plan.rooms}" id="homeroomRooms"></label>
    <label>한 반 최대 <input class="cs-num" type="number" min="10" max="60" value="${plan.maxSize}" id="homeroomMax"></label>
    <label>우선 <select id="homeroomPriority">${priorities}</select></label>
    <label>번호 <select id="homeroomNumbering"><option value="genderFirst">여학생 먼저 가나다</option><option value="all"${plan.numbering === "all" ? " selected" : ""}>전체 가나다</option></select></label>
    <button class="button" type="button" id="homeroomRun"${HOMEROOM_VIEW.running ? " disabled" : ""}>${HOMEROOM_VIEW.running ? "계산 중…" : "자동 편성"}</button>
    <button class="button" type="button" id="homeroomUndo"${HOMEROOM_VIEW.history.length ? "" : " disabled"}>되돌리기${HOMEROOM_VIEW.history.length ? ` ${HOMEROOM_VIEW.history.length}` : ""}</button>
    <button class="button button-primary" type="button" id="homeroomConfirm">내년 반 배정표로 확정</button>`;
  const m = result.metrics || {};
  const fmt = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "-" : Number(v).toFixed(d));
  const bad = (n) => (n ? " is-bad" : "");
  metricsBox.innerHTML = `<span class="hr-pill" title="반 평균 성적의 가장 큰 차">평균 차 ${fmt(m.meanRange, 2)}</span>
    <span class="hr-pill" title="반 안 표준편차의 가장 큰 차">표준편차 차 ${fmt(m.stdRange, 2)}</span>
    <span class="hr-pill" title="국어·수학·영어 반 평균의 가장 큰 차">국수영 차 ${(m.subjRange || []).map((v) => fmt(v, 1)).join("·")}</span>
    <span class="hr-pill" title="반마다 상·중·하 인원의 가장 큰 차">상중하 차 ${(m.tierRange || []).join("·")}</span>
    <span class="hr-pill" title="반마다 여학생 수의 가장 큰 차">여학생 차 ${m.femaleRange ?? "-"}</span>
    <span class="hr-pill" title="선택과목별 반 인원 차 중 가장 큰 값">선택과목 차 ${m.courseMax ?? "-"}</span>
    <span class="hr-pill${bad(m.separateViolations)}">분리 어김 ${m.separateViolations ?? 0}/${m.separatePairs ?? 0}</span>
    <span class="hr-pill${bad(m.togetherViolations)}">합반 어김 ${m.togetherViolations ?? 0}</span>
    <span class="hr-pill${bad(m.maxSizeViolations)}">${plan.maxSize}명 넘는 반 ${m.maxSizeViolations ?? 0}</span>
    ${(result.issues || []).filter((i) => i.severity === "error").map((i) => `<span class="hr-pill is-bad">${esc(i.message)}</span>`).join("")}`;
  const rows = Math.ceil(plan.maxSize / 2);
  grid.innerHTML = result.rooms.map((room) => {
    const list = room.keys.slice().sort((a, b) => (numbering[a]?.number || 0) - (numbering[b]?.number || 0));
    const chips = list.map((key) => {
      const s = byKey.get(key);
      const name = names.get(key) || key;
      return `<div class="hr-chip${s?.gender === "F" ? " is-f" : s?.gender === "M" ? " is-m" : ""}" data-hr-key="${esc(key)}" title="${esc(key)}${s?.score !== null && s?.score !== undefined ? ` · 평균 ${s.score}` : ""}${s?.courses?.length ? ` · ${esc(s.courses.join(", "))}` : ""}"><span class="hr-no">${numbering[key]?.number || ""}</span><span class="hr-name">${esc(name)}</span></div>`;
    }).join("");
    const empty = Math.max(0, rows * 2 - list.length);
    return `<section class="hr-card${room.size > plan.maxSize ? " is-over" : ""}" data-hr-room="${esc(room.id)}" aria-label="${esc(room.id)}반">
      <header><strong>${esc(room.id)}반</strong> <span>${room.size}명</span><em>여 ${room.female} · 남 ${room.male} · 평균 ${fmt(room.mean)}</em></header>
      <p class="hr-why" aria-live="polite"></p>
      <div class="hr-seats" style="grid-template-rows: repeat(${rows}, var(--hr-row))">${chips}${'<div class="hr-seat"></div>'.repeat(empty)}</div></section>`;
  }).join("");
}

function homeroomViewChange(event) {
  const data = homeroomViewData();
  if (!data) return;
  const plan = homeroomViewPlan(data);
  const target = event.target;
  if (target.id === "homeroomRooms") plan.rooms = Math.max(1, Math.min(30, Number(target.value) || plan.rooms));
  else if (target.id === "homeroomMax") plan.maxSize = Math.max(10, Math.min(60, Number(target.value) || HOMEROOM_MAX_SIZE));
  else if (target.id === "homeroomPriority") plan.priority = target.value;
  else if (target.id === "homeroomNumbering") plan.numbering = target.value === "all" ? "all" : "genderFirst";
  else return;
  homeroomViewSave();
  homeroomViewRender();
}

function homeroomViewPush(plan, label) {
  HOMEROOM_VIEW.history.push({ assign: { ...plan.assign }, label });
  if (HOMEROOM_VIEW.history.length > 30) HOMEROOM_VIEW.history.shift();
}

async function homeroomViewClick(event) {
  const button = event.target.closest("button");
  if (!button) return;
  const data = homeroomViewData();
  if (!data) return;
  const plan = homeroomViewPlan(data);
  if (button.id === "homeroomUndo") {
    const last = HOMEROOM_VIEW.history.pop();
    if (last) { plan.assign = last.assign; homeroomViewSave(); }
    return homeroomViewRender();
  }
  if (button.id === "homeroomRun") return homeroomViewRun(data, plan);
  if (button.id === "homeroomConfirm") return homeroomViewConfirm(data, plan);
}

// 계산을 조금씩(한 번에 2만 걸음) 나눠 돌려 화면이 멈추지 않게.
function homeroomViewRun(data, plan) {
  if (HOMEROOM_VIEW.running) return;
  const runner = homeroomAssignStart(homeroomViewInput(data, plan), { priority: plan.priority, seed: 1 });
  HOMEROOM_VIEW.running = true;
  homeroomViewRender();
  const tick = () => {
    const done = runner.step(20000);
    const button = document.getElementById("homeroomRun");
    if (button) button.textContent = `계산 중… ${Math.round(runner.progress() * 100)}%`;
    if (!done) return void setTimeout(tick, 0);
    HOMEROOM_VIEW.running = false;
    const result = runner.result();
    if (result.assign && Object.keys(result.assign).length) {
      homeroomViewPush(plan, "자동 편성");
      plan.assign = result.assign;
      homeroomViewSave();
    }
    homeroomViewRender();
  };
  setTimeout(tick, 0);
}

async function homeroomViewConfirm(data, plan) {
  const names = HOMEROOM_VIEW.names || new Map();
  const map = homeroomNumbering(data.students.map((s) => ({ key: s.key, gender: s.gender, name: names.get(s.key) || "" })), plan.assign, plan.numbering);
  const missing = data.students.filter((s) => !names.get(s.key)).length;
  const ask = `${Object.keys(map).length}명의 새 반·번호를 6단계 내년 반 배정표에 넣을까요?${missing ? `\n\n이름을 모르는 학생 ${missing}명은 번호가 학번 차례입니다(반 편성 결과 엑셀을 이 창에서 다시 올리면 이름 차례).` : ""}`;
  if (!(await classSectionsConfirm(ask, { title: "내년 반 배정표로 확정", ok: "넣기" }))) return;
  const merged = classSectionsMergeClassMap(map);
  homeroomViewSave();
  if (typeof classSectionsSetStatus === "function") classSectionsSetStatus(`학급 편성을 확정했습니다. ${merged.text}`);
  const scored = data.students.some((s) => s.score !== null || Object.values(s.subjects || {}).some((v) => v !== null));
  if (scored && await classSectionsConfirm("확정했으니 이 PC 교육과정 자료에 남은 성적(평균·국수영)을 지울까요? 성별·선택과목·분리 조건은 남습니다.", { title: "성적 지우기", ok: "지우기", cancel: "남겨 두기" })) {
    for (const s of data.students) { s.score = null; s.subjects = {}; s.tier = null; }
    homeroomViewSave();
    if (typeof classSectionsSetStatus === "function") classSectionsSetStatus(`학급 편성을 확정하고 성적을 지웠습니다. ${merged.text}`);
  }
  homeroomViewRender();
}

// ---- 끌어 옮기기(마우스·터치 같은 길) ----
function homeroomViewPointerDown(event) {
  const chip = event.target.closest(".hr-chip");
  if (!chip || event.button > 0 || HOMEROOM_VIEW.running) return;
  HOMEROOM_VIEW.drag = { key: chip.dataset.hrKey, chip, x: event.clientX, y: event.clientY, started: false, ghost: null, targets: null, over: null };
  document.addEventListener("pointermove", homeroomViewPointerMove);
  document.addEventListener("pointerup", homeroomViewPointerUp, { once: true });
}

function homeroomViewStartDrag(drag) {
  const data = homeroomViewData();
  const plan = homeroomViewPlan(data);
  drag.started = true;
  drag.targets = homeroomMoveTargets(homeroomViewInput(data, plan), plan.assign, drag.key);
  const grid = document.getElementById("homeroomGrid");
  grid.classList.add("is-dragging");
  for (const card of grid.querySelectorAll(".hr-card")) {
    const id = card.dataset.hrRoom;
    const target = drag.targets[id];
    if (!target) { card.classList.add("is-from"); continue; }
    card.classList.toggle("is-blocked", !target.ok);
    card.querySelector(".hr-why").textContent = target.ok ? "" : target.reasons.join(" · ");
  }
  const members = Object.values(drag.targets)[0]?.members || [drag.key];
  for (const key of members) grid.querySelector(`.hr-chip[data-hr-key="${CSS.escape(key)}"]`)?.classList.add("is-moving");
  drag.ghost = drag.chip.cloneNode(true);
  drag.ghost.classList.add("hr-ghost");
  if (members.length > 1) drag.ghost.insertAdjacentHTML("beforeend", `<span class="hr-more">+${members.length - 1}</span>`);
  document.body.appendChild(drag.ghost);
}

function homeroomViewPointerMove(event) {
  const drag = HOMEROOM_VIEW.drag;
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    homeroomViewStartDrag(drag);
  }
  drag.ghost.style.transform = `translate(${event.clientX + 8}px, ${event.clientY + 8}px)`;
  const card = document.elementFromPoint(event.clientX, event.clientY)?.closest?.(".hr-card");
  if (drag.over && drag.over !== card) drag.over.classList.remove("is-over-ok");
  drag.over = card || null;
  if (card && drag.targets[card.dataset.hrRoom]?.ok) card.classList.add("is-over-ok");
}

function homeroomViewPointerUp(event) {
  document.removeEventListener("pointermove", homeroomViewPointerMove);
  const drag = HOMEROOM_VIEW.drag;
  HOMEROOM_VIEW.drag = null;
  if (!drag || !drag.started) return;
  drag.ghost?.remove();
  const card = document.elementFromPoint(event.clientX, event.clientY)?.closest?.(".hr-card");
  const target = card ? drag.targets[card.dataset.hrRoom] : null;
  if (target?.ok) {
    const data = homeroomViewData();
    const plan = homeroomViewPlan(data);
    homeroomViewPush(plan, "옮기기");
    for (const key of target.members) plan.assign[key] = card.dataset.hrRoom;
    homeroomViewSave();
  }
  homeroomViewRender();
}

if (typeof document !== "undefined") {
  const start = async () => {
    const button = document.getElementById("classSectionsHomeroomOpen");
    if (!button) return;
    button.addEventListener("click", homeroomViewOpen);
    button.hidden = !(await homeroomViewDevMode());
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
}
