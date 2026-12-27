"use strict";
// 웹 수강신청 관리 — 업무 데스크 Firebase 판 (교육과정 C2-3, 2026-12-08 · C2-4 에서 옛 Supabase 판을 걷어 냄).
// 업무 데스크 창(127.0.0.1 + 서버가 심은 토큰)에서만 움직이고, 패널(#supabaseTeacherPanel — 이름은 옛것 그대로)을 맡는다.
// - 클라우드 일은 모두 데스크 API(/api/coursecloud → desk/coursecloud.py)가 한다. 이 창에는 클라우드 열쇠가 없다.
// - 클라우드에는 학년·반·번호와 과목만 올라간다. 이름은 이 PC 의 명렬(state.applicationRosters)로 이 창이 붙인다.
// - 학생은 쪽지의 QR(학생 페이지 pass/course/)로 들어간다. 실시간 구독 없이 연동한 신청만 2분마다 바뀐 자리를 받아 집계표에 반영한다.

// app.js·course-groups.js 가 부르는 이름(예전엔 supabase-client.js 가 만듦). 데스크 밖이면 아래 기본값 그대로.
var requireTeacherLogin = () => {
  const box = document.getElementById("cloudTeacherMessage");
  if (box) box.textContent = "웹 수강신청은 업무 데스크 안에서 교육과정을 열었을 때만 쓸 수 있어요.";
  return false;
};
var unlinkApplicationRound = () => {};
var updateApplicationGradeControls = () => {};
var updateRetakeReadiness = () => {};

(() => {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const byId = (id) => document.getElementById(id);
  // 학년 탭 안내 단추(어느 창이든): 그룹 확인 → 신청 관리(또는 결과 엑셀) → 집계
  byId("applicationGuideGroups")?.addEventListener("click", () => byId("applicationGroupsTab").click());
  byId("applicationGuideResults")?.addEventListener("click", () => {
    byId(state.applicationMode === "web" ? "applicationOnlineTab" : "applicationResultsTab").click();
  });
  byId("applicationGuideAggregate")?.addEventListener("click", () => {
    if (typeof switchWorkflowStep === "function") switchWorkflowStep(4);
  });
  // 옛 Supabase 판이 이 브라우저에 남긴 로그인 값은 지움(C2-4, 쓸 곳 없음)
  try {
    for (const key of ["curriculum-teacher-session-v1", "curriculum-google-pkce"]) localStorage.removeItem(key);
    sessionStorage.removeItem("curriculum-test-bot-link-v1");
  } catch { /* 저장소를 못 쓰면 지울 것도 없음 */ }

  const token = document.querySelector('meta[name="desk-token"]')?.content || "";
  if (!/^(127\.0\.0\.1|localhost)$/.test(window.location.hostname) || !token || token.startsWith("__")) {
    const box = byId("cloudTeacherAccount");
    if (box) box.textContent = "웹 수강신청은 업무 데스크 안에서 교육과정을 열었을 때만 쓸 수 있어요.";
    byId("cloudTeacherControls")?.querySelectorAll("button, input, select").forEach((el) => { el.disabled = true; });
    return;
  }

  const LINKS_KEY = "curriculum-desk-course-links-v1";   // 집계표에 연동한 신청 번호(이 브라우저에만, 이름 없음)
  const SYNC_MS = 2 * 60 * 1000;
  let status = { connected: false, rules_ok: null, courses: [] };
  let pendingRoster = null;
  let latestCodes = null;       // {id, title, codes:[{code, grade(신청 학년), classroom, number, url, name}]}
  let printing = null;
  let busy = false;
  let syncTimer = null;
  const snapshots = new Map();
  const links = new Set((() => { try { return JSON.parse(localStorage.getItem(LINKS_KEY) || "[]"); } catch { return []; } })());
  const saveLinks = () => { try { localStorage.setItem(LINKS_KEY, JSON.stringify([...links])); } catch { /* 저장 못 해도 이번 창은 됨 */ } };

  async function call(method, body) {
    const response = await fetch("/api/coursecloud", {
      method, cache: "no-store",
      headers: { "X-Desk-Token": token, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await response.json(); } catch { /* 글자 아님 */ }
    if (!response.ok) throw new Error(data?.error || `업무 데스크가 답하지 않았어요(${response.status}).`);
    return data;
  }
  const api = (action, extra = {}) => call("POST", { action, ...extra });

  const menuGrade = () => String(state.applicationMenuGrade || "1");          // 지금 학년(1·2)
  const targetGrade = () => String(Number(menuGrade()) + 1);                  // 신청 학년(2·3)
  const schoolYear = () => byId("schoolYear").value.trim();
  const say = (text) => { byId("cloudTeacherMessage").textContent = text; };
  const confirmBox = (text, title, ok) => (typeof window.appConfirm === "function"
    ? window.appConfirm(text, { title, ok }) : Promise.resolve(window.confirm(text))); // native-dialog-ok: 앱 확인 창이 없는 시험의 대체 길

  // 이름 붙이기: 이 PC 명렬(웹 신청을 만들 때 저장됨)에서 학년도·지금 학년·반·번호로
  function rosterNames(year, current) {
    const list = state.applicationRosters?.[year]?.[current]?.students || [];
    return new Map(list.map((s) => [`${String(s.classroom).trim()}:${String(s.number).trim()}`, s.name]));
  }
  function nameOf(course, grade, classroom, number) {
    const year = course?.year || schoolYear();
    return rosterNames(year, String(Number(grade) - 1)).get(`${classroom}:${number}`) || "";
  }

  // ---- 화면 틀: 구글 로그인 대신 업무 데스크 연결 ----
  function setupChrome() {
    byId("applicationOnlineTab").textContent = "웹 수강신청 관리";
  }

  function renderAccount() {
    const box = byId("cloudTeacherAccount");
    if (!status.connected) {
      box.textContent = "업무 데스크 ⚙ 설정 → 학생 태블릿 평가에서 선생님 계정을 먼저 연결해 주세요(수강신청도 같은 계정을 써요).";
    } else if (status.rules_ok === false) {
      box.textContent = "게시된 Firebase 규칙이 예전 것이에요. 업무 데스크 ⚙ 설정 → 학생 태블릿 평가 → [규칙 복사] 뒤 Firebase 콘솔 → Firestore → 규칙에 전부 바꿔 붙여 넣고 [게시]해 주세요(모든 기능 규칙이 하나로 들어 있어 한 번이면 돼요). 그 전에는 학생이 들어오지 못해요.";
    } else {
      box.textContent = "업무 데스크 평가 클라우드 계정으로 연결됨 · 학생 이름은 클라우드에 올라가지 않아요.";
    }
    box.dataset.state = status.connected && status.rules_ok !== false ? "ok" : "warn";
  }
  const ready = () => status.connected && status.rules_ok !== false;

  async function refresh() {
    status = await call("GET");
    renderAccount();
    renderList();
    updateRetakeReadiness();
    scheduleSync();
  }

  async function act(work) {
    if (busy) return;
    busy = true;
    const panel = byId("supabaseTeacherPanel");
    const buttons = [...panel.querySelectorAll("button")];
    const before = buttons.map((b) => b.disabled);
    buttons.forEach((b) => { b.disabled = true; });
    say("처리 중…");
    try {
      await work();
    } catch (error) {
      say(error.message);
    } finally {
      busy = false;
      buttons.forEach((b, i) => { if (b.isConnected) b.disabled = before[i]; });
      byId("cloudCreateEvent").disabled = !pendingRoster || !ready();
      byId("cloudDownloadCodes").disabled = !latestCodes;
      updateRetakeReadiness();
    }
  }

  // ---- 새 신청 만들기 ----
  byId("cloudRosterInput").addEventListener("change", (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const grade = menuGrade();
    const year = schoolYear();
    act(async () => {
      pendingRoster = null;
      if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("학생 명렬은 .xlsx 형식이어야 합니다.");
      const all = parseApplicationRoster(await parseWorkbook(await file.arrayBuffer()));
      if (menuGrade() !== grade || schoolYear() !== year) throw new Error("파일을 읽는 중 학년 메뉴 또는 학년도가 바뀌었습니다. 해당 학년에서 다시 올려 주세요.");
      const roster = validateApplicationRosterGrade(all, grade);
      const subjects = getGroupedApplicationSubjects();
      if (!subjects?.[targetGrade()]?.length) throw new Error(`${targetGrade()}학년 학생선택교육과정 과목을 찾지 못했습니다. 편제표를 확인하세요.`);
      setApplicationTargetGrades([targetGrade()]);
      pendingRoster = roster;
      byId("cloudRosterSummary").textContent = `${file.name} · 현재 ${grade}학년 ${roster.length}명 · 신청 대상: ${targetGrade()}학년`;
      say("명렬을 확인했습니다. ① 과목·그룹 확인 탭에서 그룹·선택 수를 확인한 뒤 '수강신청 생성'을 누르세요. 이름은 이 PC 에만 남아요.");
    });
  });

  // 지금 편제표·그룹으로 데스크에 보낼 설정(이름 없음). 옛 applicationSetup + courseCheckAttachToSetup 과 같은 과목·그룹·점검 정보.
  function buildSetup(roster) {
    const all = getGroupedApplicationSubjects();
    if (!all) throw new Error("1단계에서 편제표를 먼저 불러오세요.");
    const target = targetGrade();
    const full = { "1": [], "2": [], "3": [] };
    full[target] = all[target] || [];
    const legacy = { schoolName: byId("schoolName").value.trim(), schoolYear: schoolYear(), round: state.currentRound, subjects: full,
      groups: getCourseApplicationGroups([target]), roster: [] };
    if (typeof courseCheckAttachToSetup === "function") courseCheckAttachToSetup(legacy);
    const label = (c) => (typeof applicationCourseLabel === "function" ? applicationCourseLabel(c) : c.subject);
    const courses = legacy.subjects[target].map((c) => ({
      subject: c.subject, credit: c.credit, semester: String(c.semester ?? ""), label: label(c), area: c.area || c.category || "",
      groupSubject: c.groupSubject || "", family: typeof courseCheckFamily === "function" ? courseCheckFamily(c.area || c.category, c.groupSubject || c.subject) : "",
      ...(c.requires ? { requires: c.requires } : {}),
    }));
    return {
      title: `${legacy.schoolName ? `${legacy.schoolName} ` : ""}${legacy.schoolYear}학년도 ${legacy.round}차 · ${target}학년 수강신청`,
      year: legacy.schoolYear, round: Number(legacy.round) || 1,
      subjects: { [target]: legacy.subjects[target].map((c) => c.subject) },
      courses: { [target]: courses },
      groups: legacy.groups.map((g) => ({ id: g.id, name: g.name, grade: String(g.grade), semester: String(g.semester ?? ""), courses: g.courses, count: g.count, ...(g.checks ? { checks: g.checks } : {}) })),
      seats: roster.map((s) => ({ grade: target, classroom: Number(s.classroom), number: Number(s.number) })),
      days: 7,
      // 집계표에 되돌려 넣을 때 쓸 편제 정보(과목 객체·그룹) — 이 PC data 에만, 클라우드로 안 감
      local: { schoolName: legacy.schoolName, schoolYear: legacy.schoolYear, currentGrade: menuGrade(), subjects: { [target]: legacy.subjects[target] }, groups: legacy.groups },
    };
  }

  function withNames(result, course) {
    return { id: result.id, title: result.title, codes: (result.codes || []).map((c) => ({ ...c, name: nameOf(course || result, c.grade, c.classroom, c.number) })) };
  }

  byId("cloudCreateEvent").addEventListener("click", () => act(async () => {
    if (!ready()) throw new Error("업무 데스크 계정 연결·규칙 게시를 먼저 마쳐 주세요(위 안내).");
    if (Number(state.currentRound) > 1) throw new Error("2차 이후는 아래 '다음 차수 수강신청 생성'에서 만드세요.");
    if (!pendingRoster) throw new Error("학생 명렬을 먼저 올려 주세요.");
    validateApplicationRosterGrade(pendingRoster, menuGrade());
    if (latestCodes && !(await confirmBox("방금 만든 신청의 코드 쪽지를 인쇄하거나 저장했나요? 새 신청을 만들면 그 코드는 목록의 [코드 쪽지 인쇄]로 다시 볼 수 있어요.", "새 신청 만들기", "만들기"))) return;
    const setup = buildSetup(pendingRoster);
    // 명렬(현 학년 전체)은 이 PC 에만 — 결과에 이름을 붙이고 담임반 현황·출석부에서 미제출 학생까지 세는 데 씀
    if (typeof storeApplicationRoster === "function") storeApplicationRoster(pendingRoster, { grade: menuGrade(), year: setup.year, source: `${setup.round}차 웹 신청 생성` });
    const created = await api("create", { setup, status: "open" });
    latestCodes = withNames(created, { year: setup.year });
    links.add(created.id);
    saveLinks();
    pendingRoster = null;
    byId("cloudRosterSummary").textContent = "신청을 만들었어요. 다른 신청을 만들려면 명렬을 다시 올려 주세요.";
    await refresh();
    say(`${setup.round}차 신청을 열었어요(${created.codes.length}명, 7일). [코드 쪽지 인쇄]로 학생마다 QR 쪽지를 나눠 주세요.`);
    openCodes(latestCodes);
  }));

  // ---- 코드 엑셀·쪽지 인쇄(QR 에 학생 링크+코드) ----
  function downloadCodes(data) {
    downloadRowsXlsx([["신청번호", "현재학년", "반", "번호", "이름", "코드", "학생링크"],
      ...data.codes.map((c) => [data.id, Number(c.grade) - 1, c.classroom, c.number, c.name, c.code, c.url])], "학생별_신청코드.xlsx");
  }
  byId("cloudDownloadCodes").addEventListener("click", () => { if (latestCodes) downloadCodes(latestCodes); });

  function qrSvg(text) {
    if (typeof qrcode !== "function") throw new Error("QR코드 기능을 불러오지 못했습니다. 창을 새로고침하세요.");
    const qr = qrcode(0, "M");
    qr.addData(text, "Byte");
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true, alt: "내 수강신청 페이지로 가는 QR코드" });
  }
  function slipMarkup(list) {
    return list.map((c) => `<section class="print-page"><h2>수강신청 안내</h2>
      <p>${escapeHtml(String(Number(c.grade) - 1))}학년 ${escapeHtml(String(c.classroom))}반 ${escapeHtml(String(c.number))}번 <strong>${escapeHtml(c.name || "")}</strong> · ${escapeHtml(c.grade)}학년 과목 신청</p>
      <p>휴대폰·태블릿 카메라로 QR코드를 찍으면 바로 내 신청 화면이 열려요.</p>
      <figure class="code-qr">${qrSvg(c.url)}<figcaption>내 수강신청 페이지</figcaption></figure>
      <p style="font-size:28px">내 코드: <strong>${escapeHtml(c.code)}</strong></p>
      <p>이 쪽지는 나만 쓰세요. 마감 전까지는 다시 들어가 바꿀 수 있어요. 다른 기기로 바꾸려면 선생님께 말해 주세요.</p></section>`).join("");
  }
  const printList = () => {
    const room = byId("cloudPrintClass").value;
    return printing.codes.filter((c) => !room || String(c.classroom) === room);
  };
  function openCodes(data) {
    if (!data?.codes?.length) throw new Error("인쇄할 코드가 없어요(다시 고를 학생이 없거나 신청이 비었어요).");
    printing = data;
    const filter = byId("cloudPrintClass");
    filter.replaceChildren(new Option("전체", ""));
    for (const room of [...new Set(data.codes.map((c) => String(c.classroom)))].sort((a, b) => Number(a) - Number(b))) filter.appendChild(new Option(`${room}반`, room));
    byId("cloudCodePreview").innerHTML = slipMarkup(printList());
    byId("cloudCodeDialog").showModal();
  }
  byId("cloudPrintCodes").addEventListener("click", () => act(async () => {
    if (!latestCodes) throw new Error("아래 목록에서 신청의 [코드 쪽지 인쇄]를 눌러 주세요.");
    openCodes(latestCodes);
    say("쪽지 인쇄 창을 열었어요.");
  }));
  byId("cloudPrintClass").addEventListener("change", () => { if (printing) byId("cloudCodePreview").innerHTML = slipMarkup(printList()); });
  byId("cloudCodeClose").addEventListener("click", () => byId("cloudCodeDialog").close());
  byId("cloudCodePrint").addEventListener("click", () => {
    try {
      byId("printBatch").innerHTML = slipMarkup(printList());
      window.print();
    } catch (error) { say(error.message); }
  });

  // ---- 목록 ----
  function button(text, onClick, cls = "button button-quiet") {
    const el = document.createElement("button");
    el.type = "button";
    el.className = cls;
    el.textContent = text;
    el.addEventListener("click", onClick);
    return el;
  }
  const stateText = (c) => (c.deleted ? "클라우드에서 지움(결과는 PC 에)" : c.status === "open" ? `접수 중 · 마감 ${c.closes_at.slice(5, 16)}` : c.status === "draft" ? "준비 중" : "마감");
  const visibleCourses = () => status.courses.filter((c) => (c.grades || []).includes(targetGrade()));

  function renderList() {
    const list = byId("cloudEventList");
    list.replaceChildren();
    const courses = visibleCourses();
    if (!courses.length) list.textContent = `현재 ${menuGrade()}학년의 웹 수강신청이 없습니다.`;
    for (const c of courses) {
      const section = document.createElement("section");
      section.className = "cloud-event-card desk-course-card";
      const row = document.createElement("div");
      row.className = "cloud-action-row";
      const title = document.createElement("p");
      title.className = "cloud-event-title";
      title.textContent = `${c.title} · ${stateText(c)} · 낸 학생 ${c.submitted}/${c.seats} · 들어온 기기 ${c.entered}${links.has(c.id) ? " · 집계표 연동 중" : ""}`;
      section.append(title, row);
      if (!c.deleted) {
        row.appendChild(button("신청 현황 · 대신 고르기", () => act(() => showStatus(c, section)), "button button-primary"));
        row.appendChild(button(links.has(c.id) ? "집계표 연동 해제" : "집계표 연동", () => act(async () => {
          if (links.has(c.id)) { links.delete(c.id); snapshots.delete(String(c.round)); } else links.add(c.id);
          saveLinks();
          if (links.has(c.id)) await syncLinked();
          renderList();
          say(links.has(c.id) ? "집계표에 연동했어요. 2분마다 새 신청을 반영해요." : "연동을 풀었어요. 집계표의 결과는 그대로예요.");
        }), "button button-secondary"));
        row.appendChild(button("코드 쪽지 인쇄", () => act(async () => {
          latestCodes = withNames(await api("codes", { id: c.id }), c);
          openCodes(latestCodes);
        })));
        row.appendChild(button(c.status === "open" ? "신청 마감" : "다시 열기(7일)", () => act(async () => {
          if (c.status === "open" && !(await confirmBox(`${c.title}을(를) 마감할까요?\n\n마감하면 학생이 더 고칠 수 없어요. 필요하면 '다시 열기'로 되돌릴 수 있어요.`, "신청 마감", "신청 마감"))) return;
          await api(c.status === "open" ? "close" : "open", { id: c.id, days: 7 });
          await refresh();
          say(c.status === "open" ? "마감했어요." : "다시 열었어요(7일).");
        })));
      }
      row.appendChild(button("결과 엑셀 저장", () => act(async () => {
        const r = await api("results", { id: c.id });
        downloadRowsXlsx([["차수", "학년", "반", "번호", "성명", "선택과목", "낸 시각", "바꾼 횟수", "마지막에 바꾼 사람", "확인할 점"],
          ...r.rows.filter((x) => x.submitted).map((x) => [r.round, Number(x.grade) - 1, x.classroom, x.number, nameOf(r, x.grade, x.classroom, x.number), x.sel.join(", "),
            x.submitted_at, x.n, x.by === "teacher" ? "교사" : "학생", x.check.length ? `그룹 수 다름: ${x.check.join(", ")}` : ""])], `웹_수강신청_결과_${r.round}차.xlsx`);
        say("결과를 엑셀로 저장했어요(이름은 이 PC 명렬에서 붙였어요).");
      })));
      if (!c.deleted) {
        row.appendChild(button("클라우드에서 지우기", () => act(async () => {
          if (!(await confirmBox(`${c.title}의 학생 자리를 클라우드에서 지울까요?\n\n지우기 전에 결과를 다시 받아 이 PC(data\\course-results)에 남겨요. 학생은 더 들어올 수 없어요. 되돌릴 수 없어요.`, "클라우드에서 지우기", "지우기"))) return;
          const r = await api("delete", { id: c.id });
          await refresh();
          say(`클라우드에서 ${r.deleted}개를 지웠어요. 결과는 이 PC 에 남아 있어요.`);
        }), "button button-danger"));
      }
      list.appendChild(section);
    }
  }

  // 신청 현황: 반·번호·이름(이 PC 명렬)·낸 과목·그룹 수 확인 + 학생마다 [대신 고르기] [다른 기기로 풀기] [코드 다시 주기]
  async function showStatus(c, parent) {
    await api("pull", { id: c.id });
    const r = await api("results", { id: c.id });
    parent.querySelector(".cloud-application-status")?.remove();
    const panel = document.createElement("section");
    panel.className = "cloud-application-status";
    const head = document.createElement("h5");
    const late = r.rows.filter((x) => !x.submitted).length;
    const bad = r.rows.filter((x) => x.check.length).length;
    // 위계(선이수) 경고: 옛 판과 같은 계산(course-checks.js). 경고만 하고 막지 않음
    const prereq = new Map(r.rows.map((x) => {
      if (!x.submitted || typeof courseCheckTeacherReview !== "function") return [x.code, []];
      const cur = String(Number(x.grade) - 1);
      const review = courseCheckTeacherReview({ subjects: r.courses, groups: r.groups, entries: [{ grade: cur, selections: x.sel, submittedAt: x.submitted_at }] }, cur);
      return [x.code, review.available ? (review.rows[0]?.violations || []) : []];
    }));
    const warned = [...prereq.values()].filter((v) => v.length).length;
    head.textContent = `신청 현황 · 낸 학생 ${r.rows.length - late}/${r.rows.length}${bad ? ` · 그룹 수 다시 확인 ${bad}명` : ""}${warned ? ` · ⚠ 위계 경고 ${warned}명` : ""} · 받은 시각 ${r.pulled_at.slice(11, 16)}`;
    panel.appendChild(head);
    const cardTitle = parent.querySelector(".cloud-event-title");
    if (cardTitle) cardTitle.textContent = cardTitle.textContent.replace(/낸 학생 \d+\/\d+/, `낸 학생 ${r.rows.length - late}/${r.rows.length}`);
    const table = document.createElement("table");
    table.className = "cloud-status-table";
    table.innerHTML = "<thead><tr><th>반</th><th>번호</th><th>이름</th><th>낸 과목</th><th>확인</th><th></th></tr></thead>";
    const body = document.createElement("tbody");
    for (const x of r.rows) {
      const tr = document.createElement("tr");
      const name = nameOf(r, x.grade, x.classroom, x.number);
      const cells = [x.classroom, x.number, name || "(명렬 없음)", x.submitted ? x.sel.join(", ") : "아직 안 냄",
        [x.check.length ? `그룹 수 다름: ${x.check.join(", ")}` : "", ...prereq.get(x.code).map((v) => `⚠ 위계 경고 ${v.course}: ${v.brief}`), x.by === "teacher" ? "교사가 고침" : "", x.entered ? "" : "기기 없음", x.can_change ? "" : "이번 차수 그대로"].filter(Boolean).join(" · ")];
      for (const v of cells) { const td = document.createElement("td"); td.textContent = String(v); tr.appendChild(td); }
      const tools = document.createElement("td");
      if (!c.deleted && !r.deleted) {
        tools.append(button("대신 고르기", () => editFor(c, r, x, tr)),
          button("다른 기기로 풀기", () => act(async () => { await api("release", { id: c.id, code: x.code }); say(`${x.classroom}반 ${x.number}번: 다른 기기에서 같은 코드로 들어갈 수 있어요.`); })),
          button("코드 다시 주기", () => act(async () => {
            if (!(await confirmBox(`${x.classroom}반 ${x.number}번 ${name}의 코드를 새로 줄까요? 옛 코드는 못 써요. 고른 과목은 그대로예요.`, "코드 다시 주기", "새 코드"))) return;
            const n = await api("reissue", { id: c.id, code: x.code });
            latestCodes = { id: c.id, title: c.title, codes: [{ ...n, name }] };
            openCodes(latestCodes);
            await showStatus(c, parent);
          })));
      }
      tr.appendChild(tools);
      body.appendChild(tr);
    }
    table.appendChild(body);
    panel.appendChild(table);
    parent.appendChild(panel);
    say("신청 현황을 받아 왔어요. 이름은 이 PC 명렬에서 붙였어요.");
  }

  // 교사가 대신 고르기: 그 학년 과목 칩을 눌러 고르고 [저장](바꾼 사람 = 교사로 남음)
  function editFor(c, r, x, row) {
    row.parentElement.querySelector(".cloud-teacher-edit")?.remove();
    const tr = document.createElement("tr");
    tr.className = "cloud-teacher-edit";
    const td = document.createElement("td");
    td.colSpan = 6;
    let sel = [...x.sel];
    const chips = document.createElement("div");
    chips.className = "cloud-edit-chips";
    const draw = () => {
      chips.replaceChildren(...(r.subjects[x.grade] || []).map((s) => {
        const b = button(s, () => { sel = sel.includes(s) ? sel.filter((v) => v !== s) : [...sel, s]; draw(); }, `button ${sel.includes(s) ? "button-primary" : "button-quiet"}`);
        b.setAttribute("aria-pressed", String(sel.includes(s)));
        return b;
      }));
    };
    draw();
    td.append(chips, button("저장", () => act(async () => {
      await api("select", { id: c.id, code: x.code, sel });
      say(`${x.classroom}반 ${x.number}번 과목을 바꿨어요(교사가 고침으로 남아요).`);
      await showStatus(c, row.closest(".cloud-event-card"));
      if (links.has(c.id)) await syncLinked();
    }), "button button-primary"), button("닫기", () => tr.remove()));
    tr.appendChild(td);
    row.after(tr);
  }

  // ---- 집계표 연동(연동한 신청만, 2분마다 바뀐 자리만 받아 이름을 붙여 applyCloudApplicationResults) ----
  async function syncLinked() {
    const linked = status.courses.filter((c) => links.has(c.id));
    const rounds = [...new Set(linked.map((c) => String(c.round)))];
    const locked = [];
    for (const round of rounds) {
      if (typeof isRoundLocked === "function" && isRoundLocked(round)) { locked.push(round); continue; }
      const subjects = { "1": [], "2": [], "3": [] };
      const groups = [];
      const entries = [];
      const seen = new Set();
      for (const c of linked.filter((x) => String(x.round) === round)) {
        if (!c.deleted) await api("pull", { id: c.id });
        const r = await api("results", { id: c.id });
        for (const [g, list] of Object.entries(r.local?.subjects || {})) {
          for (const course of list) if (!subjects[g].some((v) => v.subject === course.subject)) subjects[g].push(course);
        }
        for (const g of r.local?.groups || []) if (!groups.some((v) => v.id === g.id)) groups.push(g);
        for (const x of r.rows.filter((v) => v.submitted)) {
          const key = `${x.grade}:${x.classroom}:${x.number}`;
          if (seen.has(key)) throw new Error(`${round}차에 같은 학생(${Number(x.grade) - 1}학년 ${x.classroom}반 ${x.number}번)이 두 신청에 있어요. 하나의 연동을 풀어 주세요.`);
          seen.add(key);
          entries.push({ type: "course-application", grade: String(Number(x.grade) - 1), classroom: String(x.classroom), number: String(x.number),
            name: nameOf(r, x.grade, x.classroom, x.number) || `${x.classroom}반 ${x.number}번`, selections: x.sel });
        }
      }
      const snap = JSON.stringify({ entries, subjects, groups });
      if (snapshots.get(round) !== snap) {
        applyCloudApplicationResults(round, entries, subjects, groups);
        snapshots.set(round, snap);
      }
    }
    byId("cloudSyncStatus").textContent = linked.length
      ? `집계표 연동 ${linked.length}개 신청 · 최근 반영 ${new Date().toLocaleTimeString("ko-KR")} · 2분마다${locked.length ? ` · 확정된 ${locked.map((r) => `${r}차`).join(", ")}는 반영 안 함` : ""}`
      : "집계표에 연동한 신청 없음";
  }
  function scheduleSync() {
    if (syncTimer) window.clearInterval(syncTimer);
    syncTimer = null;
    if (!links.size || !status.connected) return;
    syncTimer = window.setInterval(() => {
      if (document.hidden || busy) return;
      syncLinked().catch((error) => { byId("cloudSyncStatus").textContent = `자동 반영 실패: ${error.message}`; });
    }, SYNC_MS);
  }

  // ---- 다음 차수(폐강 과목 고른 학생만 / 전체 다시 고르기) ----
  // 폐강 확정 과목을 이 신청의 학년별로: { "3": ["과목"] }. 집계표에는 다른 학년과 앞 차수에서 이미 뺀 과목의 폐강도 있어,
  // 이 신청의 과목 목록에 있는 것만 보낸다(결정 열쇠는 '현 학년:열', 신청 학년은 그다음 학년).
  function closedSubjects(source) {
    const data = state.rounds?.[String(source.round)];
    const out = {};
    for (const [key, verdict] of Object.entries(state.roundClosures?.[String(source.round)] || {})) {
      if (verdict !== "closed") continue;
      const sep = key.indexOf(":");
      const course = data?.courses.find((item) => String(item.column) === key.slice(sep + 1));
      if (!course) continue;
      const subject = course.applicationSubject?.subject || course.name.replace(/\([23]학년\)$/, "").trim();
      const grade = String(Number(key.slice(0, sep)) + 1);
      if (!source.subjects?.[grade]?.includes(subject)) continue;
      if (!out[grade]?.includes(subject)) (out[grade] ||= []).push(subject);
    }
    return out;
  }
  let retakeProblem = "";   // 만들지 못한 까닭. 알림 줄은 화면 위쪽이라 안 보일 수 있어 단추 바로 위에도 적는다.
  function updateRetakeReadiness() {
    const select = byId("cloudRetakeSource");
    const previous = select.value;
    select.replaceChildren();
    for (const c of visibleCourses().filter((x) => x.year === schoolYear() && !x.deleted)) select.appendChild(new Option(`${c.round}차 · ${c.status === "open" ? "접수 중(먼저 마감)" : "마감"} · ${c.title}`, c.id));
    select.value = [...select.options].some((o) => o.value === previous) ? previous : select.options[0]?.value || "";
    const source = status.courses.find((c) => c.id === select.value);
    const data = source ? state.rounds?.[String(source.round)] : null;
    const closed = data ? Object.values(closedSubjects(source)).flat() : [];
    const lines = retakeProblem ? [retakeProblem] : [];
    if (!source) lines.push("이 학년·학년도의 이전 신청이 없어요.");
    else {
      lines.push(`${source.round}차 · ${source.status === "open" ? "접수 중 — 먼저 마감하세요." : "마감 완료"}`);
      lines.push(data ? `집계표 명단 ${data.students.length}명 · 폐강 확정 ${closed.length}과목${closed.length ? `(${closed.join(", ")})` : ""}` : "먼저 집계표에 연동하세요.");
      lines.push(byId("cloudRetakeMode").value === "affected" ? "폐강 과목을 고른 학생만 다시 고름 · 나머지 과목은 잠금(🔒)" : "전체 학생 다시 고름 · 폐강 안 된 과목은 미리 골라 둠");
      lines.push("다시 고를 학생에게만 새 코드 쪽지가 나와요.");
    }
    byId("cloudRetakeReadiness").textContent = lines.join("\n");
    byId("cloudReviewRetake").disabled = !data;
    byId("cloudCreateRetake").disabled = busy || !ready() || !data || source.status === "open" || !closed.length;
  }
  byId("cloudRetakeSource").addEventListener("change", () => { retakeProblem = ""; updateRetakeReadiness(); });
  byId("cloudRetakeMode").addEventListener("change", updateRetakeReadiness);
  byId("cloudReviewRetake").addEventListener("click", () => {
    const source = status.courses.find((c) => c.id === byId("cloudRetakeSource").value);
    if (!source || !state.rounds?.[String(source.round)]) return;
    switchRound(String(source.round));
    switchWorkflowStep(4);
  });
  byId("cloudCreateRetake").addEventListener("click", () => act(async () => {
    retakeProblem = "";
    try { await createRetake(); } catch (error) { retakeProblem = `다음 차수를 만들지 못했어요. ${error.message}`; throw error; }
  }));
  async function createRetake() {
    const source = status.courses.find((c) => c.id === byId("cloudRetakeSource").value);
    if (!source) throw new Error("이전 차수 신청을 고르세요.");
    if (source.status === "open") throw new Error("이전 차수 신청을 먼저 마감하세요.");
    if (typeof syncActiveRound === "function") syncActiveRound();
    const closed = closedSubjects(source);
    if (!Object.keys(closed).length) throw new Error("집계표에서 폐강 과목을 먼저 확정하세요.");
    const mode = byId("cloudRetakeMode").value === "all" ? "all" : "affected";
    const made = await api("next_round", { id: source.id, cancelled: closed, mode, days: 7 });
    latestCodes = withNames(made, source);
    links.add(made.id);
    saveLinks();
    await refresh();
    say(`${made.round}차 신청을 열었어요 · 다시 고를 학생 ${made.codes.length}명. 그 학생들 쪽지만 인쇄하면 돼요.`);
    if (made.codes.length) openCodes(latestCodes);
  }

  // ---- 앱 다른 곳이 부르는 이름(옛 supabase-client.js 와 같은 이름) ----
  requireTeacherLogin = () => {
    if (ready()) return true;
    say(status.connected ? "클라우드 규칙을 먼저 게시해 주세요(위 안내)." : "업무 데스크 ⚙ 설정 → 학생 태블릿 평가에서 선생님 계정을 먼저 연결해 주세요.");
    return false;
  };
  unlinkApplicationRound = (round) => {
    for (const c of status.courses) if (String(c.round) === String(round)) links.delete(c.id);
    snapshots.delete(String(round));
    saveLinks();
    renderList();
  };
  updateApplicationGradeControls = () => {
    pendingRoster = null;
    byId("cloudCreateEvent").disabled = true;
    byId("cloudRosterSummary").textContent = `현재 ${menuGrade()}학년 명렬을 올리세요.`;
    renderList();
    updateRetakeReadiness();
  };
  window.updateRetakeReadiness = updateRetakeReadiness;
  window.deskCourseCloud = { refresh, syncLinked, buildSetup, api };   // 시험·확인용

  byId("cloudRefreshEvents").addEventListener("click", () => act(async () => { await refresh(); say("목록을 새로 받아 왔어요."); }));
  setupChrome();
  refresh().catch((error) => say(`업무 데스크에 연결하지 못했어요: ${error.message}`));
})();
