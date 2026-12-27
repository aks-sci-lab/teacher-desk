"use strict";
// 웹 수강신청 [신청 현황]·[대신 고르기](desk-course.js 가 부름). 학생 이름은 이 PC 명렬에서만 붙인다.
// eslint-disable-next-line no-unused-vars
function deskCourseStatus({ act, api, button, confirmBox, nameOf, say, printCodes, synced }) {
  let statusView = "all";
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
    // 거르기: 안 낸 학생·확인할 학생만(100명을 모두 내려 보지 않게)
    const need = (x) => x.check.length || (prereq.get(x.code) || []).length;
    const filters = document.createElement("div");
    filters.className = "cloud-status-filter";
    const views = [["all", `모두 ${r.rows.length}`, () => true], ["late", `안 낸 학생 ${late}`, (x) => !x.submitted], ["check", `확인할 학생 ${r.rows.filter(need).length}`, need]];
    const applyFilter = () => {
      if (!views.some(([key]) => key === statusView)) statusView = "all";
      const keep = views.find(([key]) => key === statusView)[2];
      r.rows.forEach((x, index) => { body.children[index].hidden = !keep(x); });
      [...filters.children].forEach((el, index) => el.setAttribute("aria-pressed", String(views[index][0] === statusView)));
    };
    for (const [key, text] of views) filters.appendChild(button(text, () => { statusView = key; panel.querySelector(".cloud-teacher-edit")?.remove(); applyFilter(); }));
    panel.appendChild(filters);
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
        const more = document.createElement("details");
        more.className = "cloud-status-more";
        const summary = document.createElement("summary");
        summary.textContent = "⋯";
        summary.title = "다른 기기로 풀기 · 코드 다시 주기";
        summary.setAttribute("aria-label", `${x.classroom}반 ${x.number}번 더보기`);
        more.append(summary, button("다른 기기로 풀기", () => act(async () => { await api("release", { id: c.id, code: x.code }); say(`${x.classroom}반 ${x.number}번: 다른 기기에서 같은 코드로 들어갈 수 있어요.`); })),
          button("코드 다시 주기", () => act(async () => {
            if (!(await confirmBox(`${x.classroom}반 ${x.number}번 ${name}의 코드를 새로 줄까요? 옛 코드는 못 써요. 고른 과목은 그대로예요.`, "코드 다시 주기", "새 코드"))) return;
            const n = await api("reissue", { id: c.id, code: x.code });
            printCodes({ id: c.id, title: c.title, codes: [{ ...n, name }] });
            await showStatus(c, parent);
          })));
        tools.append(button("대신 고르기", () => editFor(c, r, x, tr)), more);
      }
      tr.appendChild(tools);
      body.appendChild(tr);
    }
    table.appendChild(body);
    panel.appendChild(table);
    applyFilter();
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
    // 묶음(학기·택 수)마다 나눠 보이고 고른 수를 함께 적는다
    const all = r.subjects[x.grade] || [];
    const groups = (r.groups || []).filter((g) => String(g.grade) === String(x.grade)).map((g) => ({ ...g, courses: all.filter((s) => g.courses.includes(s)) }));
    const rest = all.filter((s) => !groups.some((g) => g.courses.includes(s)));
    if (rest.length) groups.push({ name: groups.length ? "묶음 밖" : "과목", semester: "", courses: rest, count: null });
    const picked = (g) => g.courses.filter((s) => sel.includes(s)).length;
    const wrong = () => groups.filter((g) => g.count !== null && picked(g) !== Number(g.count));
    const draw = () => {
      chips.replaceChildren(...groups.map((g) => {
        const box = document.createElement("div");
        box.className = "cloud-edit-chips";
        const name = document.createElement("strong");
        const off = g.count !== null && picked(g) !== Number(g.count);
        name.className = off ? "is-off" : "";
        name.textContent = `${g.name}${g.count === null ? "" : ` ${picked(g)}/${g.count}`}`;
        box.append(name, ...g.courses.map((s) => {
        const b = button(s, () => { sel = sel.includes(s) ? sel.filter((v) => v !== s) : [...sel, s]; draw(); }, `button ${sel.includes(s) ? "button-primary" : "button-quiet"}`);
        b.setAttribute("aria-pressed", String(sel.includes(s)));
        return b;
        }));
        return box;
      }));
    };
    draw();
    td.append(chips, button("저장", () => act(async () => {
      const off = wrong();
      if (off.length && !(await confirmBox(`고른 수가 안 맞아요: ${off.map((g) => `${g.name} ${picked(g)}/${g.count}`).join(", ")}\n\n그래도 저장할까요?`, "고른 수 확인", "그대로 저장"))) { say("저장하지 않았어요."); return; }
      await api("select", { id: c.id, code: x.code, sel });
      await showStatus(c, row.closest(".cloud-event-card"));
      await synced(c.id);
      say(`${x.classroom}반 ${x.number}번 과목을 바꿨어요(교사가 고침으로 남아요).`);
    }), "button button-primary"), button("닫기", () => tr.remove()));
    tr.appendChild(td);
    row.after(tr);
  }

  return showStatus;
}
