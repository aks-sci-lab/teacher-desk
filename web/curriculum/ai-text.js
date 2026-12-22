"use strict";
// 업무 데스크 AI 채팅 '지금 화면 같이 보내기'에 건넬 글: 열어 둔 편제표 + 편제 점검표 결과
// (선생님 2026-12-22 "교육과정에서 AI 채팅으로 편제표 분석하면 어떤 자료를 참고하는거야?" — 이 창은 데스크 안의 다른 창이라 제목 줄만 가고 있었음).
// - 학생 이름·신청 결과는 넣지 않는다. 과목·학점과 점검 결과만.
// - 학년마다 입학생이 다르다는 것을 글 맨 앞에 적는다(학년 사이 같은 과목을 '중복'으로 읽지 않게).
// - 데스크 화면(같은 주소)은 curriculumAiText() 를 바로 부르고, 웹 화면(다른 주소)은 메시지로 받는다.

function curriculumAiPlanLines(plan, report) {
  const year = Number(plan.year);
  const lines = [`[열어 둔 편제표: ${plan.label}${plan.fileName ? ` · ${plan.fileName}` : ""}]`];
  if (plan.type === "annual") {
    lines.push(`한 학년도에 세 학년이 배우는 표. 학년마다 다른 입학생의 편제표에서 가져왔음: 1학년 = ${year} 입학생, 2학년 = ${year - 1} 입학생, 3학년 = ${year - 2} 입학생.`,
      "그래서 학년 사이에 같은 과목이 있어도 같은 학생이 두 번 배우는 중복이 아님. 중복·위계·총학점은 입학생별 편제표에서 봐야 함.");
  } else {
    lines.push(`${year} 입학생 한 무리가 3년 동안 배우는 표: 1학년 ${year}학년도, 2학년 ${year + 1}학년도, 3학년 ${year + 2}학년도. 지금 다른 학년 학생들은 다른 입학 연도의 편제표를 따름.`);
  }
  const round = planComplianceRound;
  for (const field of PLAN_COMPLIANCE_FIELDS) {
    const placed = report.model.placements.filter((item) => item.field === field && item.source !== "group");
    const groups = report.model.groups.filter((group) => group.fields.includes(field));
    if (!placed.length && !groups.length) continue;
    lines.push(`■ ${planComplianceFieldLabel(field)}`);
    const list = (source) => placed.filter((item) => item.source === source).map((item) => `${item.name} ${round(item.credit)}`).join(", ");
    for (const [source, title] of [["designated", "지정(학점)"], ["optional", "묶음 없는 학생 선택"], ["extra", "소인수·공동(학점 합계에서 뺌)"]]) {
      if (list(source)) lines.push(`${title}: ${list(source)}`);
    }
    for (const group of groups) lines.push(`선택 ${group.label}, 과목당 ${round(group.credit)}학점: ${group.options.map((option) => option.name).join(", ")}`);
  }
  return lines;
}

function curriculumAiCheckLines(plan, report) {
  if (report.revision?.revision === "2015") return ["[편제 점검표] 2015 개정 편제표라 앱의 점검표(2022 개정 기준)로 점검하지 않음"];
  const saved = planComplianceSaved(plan.key);
  const counts = planComplianceCounts(report, saved);
  const lines = [`[앱의 편제 점검표 결과: 확인필요 ${counts["확인필요"]}개, 문제없음 ${counts.O}개 — 앱이 규칙으로 계산한 값이니 학점 합계 등은 이것을 먼저 믿을 것]`];
  const fine = [];
  for (const item of report.items) {
    const shown = planComplianceDisplayStatus(item, saved);
    if (shown.acknowledged) lines.push(`- ${item.no}. ${item.text} → 선생님이 괜찮다고 확인함(${item.note})${saved?.ack?.[item.id]?.reason ? ` 까닭: ${saved.ack[item.id].reason}` : ""}`);
    else if (item.status === "O") fine.push(item);
    else lines.push(`- ${item.no}. ${item.text} → ${item.status}${item.note ? `: ${item.note}` : ""}`);
  }
  lines.push(...fine.map((item) => `- ${item.no}. ${item.text} → 문제없음${item.note ? `(${item.note})` : ""}`));
  const families = (report.stats?.families || []).filter((row) => row.required || row.min || row.max);
  if (families.length) {
    lines.push(`교과(군)별 학생 이수 학점(최소~최대, 필수): ${families.map((row) =>
      `${row.family} ${planComplianceRound(row.min)}~${planComplianceRound(row.max)}${row.required ? `(필수 ${row.required})` : ""}`).join(", ")}`);
  }
  return lines;
}

// 열어 둔 편제표가 없으면 빈 글
function curriculumAiText() {
  const key = planComplianceActiveKey();
  const result = key ? planComplianceFor(key) : null;
  if (!result) return "";
  return [...curriculumAiPlanLines(result.plan, result.report), ...curriculumAiCheckLines(result.plan, result.report)].join("\n");
}

// 웹 화면 안 칸: 바깥 창이 물으면 그 창에만 답하고, 그 뒤 바뀔 때마다 다시 보낸다.
// 이 창을 끼울 수 있는 곳은 서버(CSP frame-ancestors)가 데스크 화면과 공식 웹 화면으로 묶어 두므로 바깥 창(window.parent)은 그 둘뿐이다.
(() => {
  if (typeof window === "undefined" || !window.addEventListener || window.parent === window) return;
  let origin = "";
  let sent = null;
  const push = () => {
    let text = "";
    try { text = curriculumAiText(); } catch { /* 편제표를 못 읽으면 빈 글 */ }
    if (text === sent) return;
    sent = text;
    window.parent.postMessage({ type: "curriculum-ai-text", text }, origin);
  };
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.data?.type !== "curriculum-ai-text?") return;
    const first = !origin;
    origin = event.origin;
    sent = null;
    push();
    if (!first) return;
    let seen = stateRevision;
    window.setInterval(() => { if (stateRevision !== seen) { seen = stateRevision; push(); } }, 2000);
  });
})();
