// 채점 중 저장은 2.5초에 한 번. 그 사이에 온 마지막 답도 이어서 꼭 저장되는지 (2026-12-28)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CORE = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '01-core.js'), 'utf8');
const line = CORE.split('\n').find(l => l.startsWith('let lastSave=0'));

test('짧은 사이에 온 답도 잠시 뒤 저장되고, 예약은 하나뿐이다', async () => {
    const jobs = new Map();
    let id = 0, now = 10_000;
    const ctx = vm.createContext({ Date: { now: () => now }, saved: 0, render() {}, setTimeout: (f, ms) => { jobs.set(++id, [f, ms]); return id; }, clearTimeout: n => jobs.delete(n) });
    vm.runInContext(line + '\nasync function save(){clearTimeout(saveT);saveT=0;saved++}this.go=saveMaybe;this.saveNow=save;', ctx);
    await ctx.go();
    assert.deepEqual([ctx.saved, jobs.size], [1, 0]);
    now += 400; await ctx.go();
    now += 100; await ctx.go();
    assert.deepEqual([ctx.saved, jobs.size], [1, 1]);
    const [f, ms] = [...jobs.values()][0];
    jobs.clear(); now += ms; await f();
    assert.equal(ctx.saved, 2);
    now += 100; await ctx.go(); await ctx.saveNow();
    assert.equal(jobs.size, 0);   // 먼저 저장했으면(평가를 닫을 때 등) 늦은 저장이 다른 평가에 들어가지 않게 거둠
    assert.match(CORE, /async function save\(\)\{clearTimeout\(saveT\);saveT=0;/);
});
