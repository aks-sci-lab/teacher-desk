// 채점 앱 명렬(NM)은 연 평가의 학년도 것만 읽음(12-28): 새 명렬을 올려도 지난 평가의 학생 이름이 바뀌지 않게. 가짜 이름만, 브라우저 없이
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '09-home.js'), 'utf8');
const at = src.indexOf('var NM={');
const NM_SRC = src.slice(at, src.indexOf('\n/* =====', at));
const row = (y, name) => ({ id: '10101', g: 1, ban: 1, no: 1, name, y });

function app({ on = true, desk = { 2026: [row(2026, '김가온')], 2027: [row(2027, '최바다')] }, kept = [] } = {}) {
    const calls = [], puts = [], msgs = [], yes = [];
    const ctx = vm.createContext({ S: { pages: [] }, WSCUR: null, DBM: null, console,
        PCS: { on, roster: async (body, year) => {
            calls.push(body ? { ...body } : year);
            if (body?.rows && !body.ok && desk.ask) return { ask: [1] };
            if (body) return { saved: [1] };
            if (desk.down) throw new Error('끊김');
            return { rows: desk[year ?? 2027] || [] };
        } },
        tx: async (st, mode, f) => f({ get: () => kept, put: v => puts.push(v) }),
        msg: t => msgs.push(t), save: () => {}, homeRender: () => {}, appConfirm: async () => yes.shift() ?? false });
    vm.runInContext(NM_SRC, ctx);
    const names = () => ctx.NM.all().map(r => r.name).join();
    return { ctx, NM: ctx.NM, calls, puts, msgs, yes, names };
}

test('평가를 열면 그 평가 학년도 명렬, 첫 화면은 지금 명렬', async () => {
    const a = app();
    await a.NM.ensure(); assert.equal(a.names(), '최바다');
    a.ctx.WSCUR = { year: 2026 }; await a.NM.ensure(); assert.equal(a.names(), '김가온');
    await a.NM.ensure(); assert.deepEqual(a.calls, [null, 2026]);   // 같은 평가면 다시 안 읽음
    a.ctx.WSCUR = { made: new Date(2027, 1, 20).getTime() };   // 학년도를 안 정한 평가: 만든 날(2월은 앞 학년도)
    await a.NM.ensure(); assert.equal(a.names(), '김가온');
    assert.equal(a.puts.length, 0);   // 통째로 쓰지 않음
});

test('못 읽으면 다른 학년도 명렬을 쓰지 않고 비워 두고, 다음에 다시 읽음', async () => {
    const desk = { 2026: [row(2026, '김가온')], 2027: [row(2027, '최바다')] }, a = app({ desk });
    await a.NM.ensure(); desk.down = true;
    a.ctx.WSCUR = { year: 2026 }; await a.NM.ensure();
    assert.equal(a.names(), ''); assert.match(a.msgs[0], /읽지 못했습니다/);
    desk.down = false; await a.NM.ensure(); assert.equal(a.names(), '김가온');
});

test('올리면 그 평가 학년도로 보내고, 학생이 많이 다르면 되묻고 취소하면 저장하지 않음', async () => {
    const desk = { 2026: [row(2026, '김가온')], ask: true }, a = app({ desk });
    a.ctx.WSCUR = { year: 2026 };
    await a.NM.set([{ id: '10101', g: 1, name: '최바다' }], '새.csv');
    assert.deepEqual(a.calls.filter(c => c?.rows).map(c => [c.year, !!c.ok]), [[2026, false]]);
    a.yes.push(true); await a.NM.set([{ id: '10101', g: 1, name: '최바다' }], '새.csv');
    assert.deepEqual(a.calls.filter(c => c?.rows).map(c => !!c.ok), [false, false, true]);
    assert.match(a.msgs.at(-1), /2026학년도 1학년 명렬 1명/);
});

test('업무 데스크 밖에서는 전처럼 브라우저의 명렬 하나', async () => {
    const a = app({ on: false, kept: [row(undefined, '김가온')] });
    await a.NM.ensure(); a.ctx.WSCUR = { year: 2020 }; await a.NM.ensure();
    assert.equal(a.names(), '김가온'); assert.equal(a.calls.length, 0);
    await a.NM.set([{ id: '20101', g: 2, name: '이하늘' }], '');
    assert.deepEqual(a.puts[0].map(r => r.name), ['김가온', '이하늘']);
});
