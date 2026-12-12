// 채점 앱이 켤 때(14 의 시작 묶음이 15·16 보다 먼저 돎) 설정 요약이 16 의 CX 를 부르다 멈추지 않는지 (2026-12-11)
// 데스크 AI 모델(desk-cli/…)이 PC 설정(CFG3)에 저장된 뒤 두 번째로 열면 'CX is not defined' 로 평가 목록이 안 떴음.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CORE = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '01-core.js'), 'utf8');
const line = CORE.split('\n').find(l => l.startsWith('const mShort='));

test('CX 가 아직 없을 때도 모델 이름 줄임이 멈추지 않음', () => {
    assert.ok(line, '01-core.js 에 mShort 줄이 있어야 함');
    const ctx = vm.createContext({ NICE: [], CLM: [] });
    vm.runInContext(line.replace(/^const /, 'var '), ctx);
    assert.equal(vm.runInContext("mShort('desk-cli/claude-sonnet')", ctx), 'claude-sonnet');
    ctx.CX = { lab: v => '데스크 ' + v.slice(9) };
    assert.equal(vm.runInContext("mShort('desk-cli/claude-sonnet')", ctx), '데스크 claude-sonnet');
});
