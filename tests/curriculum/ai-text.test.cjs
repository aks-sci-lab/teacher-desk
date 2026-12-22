"use strict";
// AI 채팅에 건네는 편제표 글(ai-text.js): 입학 연도 설명·점검표 결과·바깥 창에만 답하기. 가짜 자료만.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.join(__dirname, "..", "..", "web", "curriculum");
const source = fs.readFileSync(path.join(root, "ai-text.js"), "utf8");

function setup(plan, extra = {}) {
  const placements = [{ name: "문학", field: "sem21", credit: 4, source: "designated" }, { name: "화학", field: "sem21", credit: 3, source: "group" }];
  const report = {
    revision: { revision: "2022" }, stats: { families: [{ family: "국어", required: 8, min: 29, max: 32 }] },
    model: { placements, groups: [{ fields: ["sem21"], label: "2-1 택3", credit: 3, options: [{ name: "화학" }, { name: "세계사" }] }] },
    items: [{ id: "a1", no: 1, text: "총 이수 학점", status: "O", note: "교과 175학점" }, { id: "a3", no: 3, text: "기준 학점", status: "확인필요", note: "정보 2학점" },
      { id: "a7", no: 7, text: "국영수 비율", status: "확인필요", note: "10학점 초과" }],
    ...extra
  };
  const ctx = vm.createContext({
    PLAN_COMPLIANCE_FIELDS: ["sem11", "sem21"], planComplianceFieldLabel: (field) => `${field[3]}학년 ${field[4]}학기`, planComplianceRound: Number,
    planComplianceActiveKey: () => (plan ? plan.key : ""), planComplianceFor: () => ({ plan, report }),
    planComplianceSaved: () => ({ ack: { a7: { on: true, reason: "과학중점" } } }), planComplianceCounts: () => ({ O: 2, "확인필요": 1 }),
    planComplianceDisplayStatus: (item, saved) => ({ status: item.status, acknowledged: Boolean(saved.ack[item.id]) })
  });
  vm.runInContext(source, ctx);
  return ctx;
}
const cohort = { key: "cohort:2026", type: "cohort", year: "2026", label: "2026학년도 입학생(현 1학년) 편제표", fileName: "가짜.xlsx" };

test("편제표와 점검표 결과를 글로 만들고, 확인필요를 앞에 둔다", () => {
  const text = setup(cohort).curriculumAiText();
  assert.match(text, /2026 입학생 한 무리.*2학년 2027학년도/);
  assert.match(text, /■ 2학년 1학기\n지정\(학점\): 문학 4\n선택 2-1 택3, 과목당 3학점: 화학, 세계사/);
  assert.ok(!text.includes("1학년 1학기"), "빈 학기는 뺌");
  assert.ok(text.indexOf("3. 기준 학점 → 확인필요: 정보 2학점") < text.indexOf("1. 총 이수 학점 → 문제없음(교과 175학점)"));
  assert.match(text, /7\. 국영수 비율 → 선생님이 괜찮다고 확인함.*과학중점/);
  assert.match(text, /국어 29~32\(필수 8\)/);
});

test("전학년 편제표는 학년마다 입학생이 다르고 중복이 아니라고 알린다", () => {
  const text = setup({ ...cohort, key: "annual:2026", type: "annual", label: "2026학년도 전학년 편제표" }).curriculumAiText();
  assert.match(text, /1학년 = 2026 입학생, 2학년 = 2025 입학생, 3학년 = 2024 입학생/);
  assert.match(text, /중복이 아님/);
});

test("2015 개정 편제표는 점검하지 않았다고 알리고, 열어 둔 편제표가 없으면 빈 글", () => {
  const text = setup(cohort, { revision: { revision: "2015" } }).curriculumAiText();
  assert.match(text, /점검하지 않음/);
  assert.ok(!text.includes("확인필요"));
  assert.equal(setup(null).curriculumAiText(), "");
});

test("바깥 창이 물을 때만 그 창에 답하고, 다른 창의 말은 듣지 않는다", () => {
  const sent = [];
  let listen, tick;
  const parent = { postMessage: (data, origin) => sent.push([data, origin]) };
  const ctx = vm.createContext({ stateRevision: 1, planComplianceActiveKey: () => "",
    window: { parent, addEventListener: (type, handler) => { listen = handler; }, setInterval: (handler) => { tick = handler; } } });
  vm.runInContext(source, ctx);
  listen({ source: {}, origin: "https://evil.example", data: { type: "curriculum-ai-text?" } });
  assert.equal(sent.length, 0);
  listen({ source: parent, origin: "https://desk.example", data: { type: "curriculum-ai-text?" } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1], "https://desk.example");
  ctx.stateRevision = 2;
  tick();
  assert.equal(sent.length, 1, "글이 그대로면 다시 안 보냄");
});
