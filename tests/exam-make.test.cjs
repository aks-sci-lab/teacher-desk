// [문항 출제] 팝업(web/exam/js/25-make-items.js, 2026-12-29): 어느 시험지로 이어 줄지, AI 에 부탁할 글, 성취기준 연결. 가짜 자료만
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const js = n => fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', n), 'utf8');
const plain = v => JSON.parse(JSON.stringify(v));

function load(extra = {}) {
    const ctx = vm.createContext({ console, WS: { list: [] }, STDL: { list: [] }, busy: false, XC: null, XRC: null, WSCUR: null, ...extra });
    vm.runInContext(js('25-make-items.js') + ';globalThis.MQ=MQ;', ctx);
    return ctx;
}
const ROUND = (round, areas, more = {}) => ({ round, areas, name: '', when: '', method: '', mine: '', ...more });
const DATA = { year: 2026, term: 2, rows: [
    { subj: '통합과학1', grade: '1', plan: 1, rounds: [ROUND(1, [11], { method: '선택형 20 · 서술형 5' }), ROUND(2, [12])] },
    { subj: '물리학', grade: '2', plan: 2, rounds: [ROUND(1, []), ROUND(2, [])] }] };
const paper = (id, more) => ({ id, kind: 'exam', year: 2026, sem: 2, round: 1, subj: '통합과학 1', grade: '1학년', upd: 1, ...more });

test('이미 있는 시험지는 새로 만들지 않고 이어 줌(띄어쓰기·학년 표기가 달라도), 계획서에 없는 시험지도 고를 수 있음', () => {
    const { MQ } = load();
    const L = MQ.list(DATA, [paper('w1'), paper('w2', { subj: '화학', grade: '3' }), paper('x', { kind: 'essay' })]);
    assert.deepEqual(plain(L.map(t => [t.subj, t.round, t.ws || ''])), [['통합과학1', 1, 'w1'], ['통합과학1', 2, ''], ['물리학', 1, ''], ['물리학', 2, ''], ['화학', 1, 'w2']]);
    assert.equal(MQ.list(DATA, [paper('w1', { year: 2025 })])[0].ws, undefined);   // 작년 시험지와 섞지 않음
    assert.equal(MQ.list(DATA, [paper('w1', { grade: '2' })])[0].ws, undefined);
});

test('처음 고른 시험 = 누른 계획서 줄, 없으면 이맘때 시험', () => {
    const { MQ } = load(), L = MQ.list(DATA, []);
    assert.equal(MQ.first(L, 12, '중간'), 1);
    assert.equal(MQ.first(L, 0, '기말'), 1);
    assert.equal(MQ.first(L, 0, '중간'), 0);
});

test('새 시험지 문항 수는 계획서 글에서, 점수·비율은 문항 수로 읽지 않음', () => {
    const { MQ } = load(), n = t => { const d = MQ.dz(t); return `${d.mcN}/${d.mcPts}/${d.saN}/${d.saPts}`; };
    assert.equal(n('선택형 20 · 서술형 5'), '20/70/5/30');
    assert.equal(n('선택형 25'), '25/100/0/0');
    assert.equal(n('선택형 70점 · 서술형 30%'), '20/70/4/30');
    assert.equal(n(''), '20/70/4/30');
});

test('AI 에 부탁하는 글: 문항 수·난이도·고른 성취기준·조건만', () => {
    const { MQ } = load();
    const t = MQ.ask({ mc: 2, sa: 1, lvl: '보통', cond: '실험 자료 사용' }, [{ code: '[10가짜01-01]', text: '가짜 성취기준' }]);
    assert.match(t, /객관식 2문항, 서술형 1문항/);
    assert.match(t, /\[성취기준\]\n\[10가짜01-01\] 가짜 성취기준\n\[출제 조건\]\n실험 자료 사용$/);
    assert.doesNotMatch(MQ.ask({ mc: 3, sa: 0, lvl: '기초', cond: '' }, []), /서술형|성취기준|출제 조건/);
});

test('채점이나 AI 답이 도는 중이면 창을 열지 않고 알림만', async () => {
    const said = [], ctx = load({ busy: true, XA: { busy: false }, appAlert: async t => said.push(t) });
    await ctx.MQ.open(0);
    assert.equal(said.length, 1);
    assert.deepEqual(plain(ctx.MQ.L), []);
});

test('제안 문항의 성취기준은 앱 목록에 있는 코드만 연결', () => {
    const { MQ } = load({ STDL: { list: [{ id: 's1', code: '[10가짜01-01]' }, { id: 's2', code: '' }] } });
    assert.deepEqual(plain(MQ.ids(['10가짜01-01', '[지어낸 코드]'])), ['s1']);
    assert.deepEqual(plain(MQ.ids(undefined)), []);
});
