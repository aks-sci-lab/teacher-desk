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

// 그림 정리(gcImgs)가 올리는 중인 그림을 지우던 틈 (코드 분석 리포트 '그다음으로 볼 것', 2026-12-14)
// 답안지 올리기는 그림을 먼저 저장하고(storeBlob) 한참 뒤(빈 쪽 찾기·묶기 뒤) 목록에 넣는다. 그 사이 정리가 돌면 지워졌음.
function imgStore() {
    const L = CORE.split('\n');
    const src = [L.find(l => l.startsWith('const NEWIMG=')), L.find(l => l.startsWith('async function storeBlob(')),
        ...L.slice(L.findIndex(l => l.startsWith('async function gcImgs(')), L.findIndex(l => l.startsWith('async function gcImgs(')) + 3)];
    assert.ok(src.every(Boolean), '01-core.js 에 NEWIMG·storeBlob·gcImgs 가 있어야 함');
    const img = new Map();
    let n = 0;
    const ctx = vm.createContext({ console, WSCUR: { id: 'w1' }, SK: 'S', S: { pages: [] }, idsOf: () => [], URL: { createObjectURL: () => 'blob:x' },
        uid: () => 'id' + (++n), allImgIds: () => ctx.S.pages.map(p => p.imgId),
        tx: async (st, mode, f) => {
            await new Promise(r => setTimeout(r, 1));   // 실제 저장소처럼 한 박자 늦게
            const q = f({ put: (v, k) => { img.set(k, v); }, delete: k => { img.delete(k); }, getAllKeys: () => ({ result: [...img.keys()] }) });
            return q && q.result;
        } });
    vm.runInContext(src.join('\n').replace(/^const /m, 'var ') + '\nthis.storeBlob=storeBlob;this.gcImgs=gcImgs;', ctx);
    return { ctx, img };
}

test('올리는 중인 그림(아직 목록에 없음)은 정리가 돌아도 남고, 목록에 들어갔다 빠진 그림은 지운다', async () => {
    const { ctx, img } = imgStore();
    const a = await ctx.storeBlob('쪽1');
    await ctx.gcImgs();                                  // 올리는 사이에 다른 곳(학급 지우기 등)에서 정리가 돎
    assert.ok(img.has(a.id), '아직 목록에 없는 새 그림을 지우면 안 됨');
    const gc = ctx.gcImgs();                             // 정리가 도는 도중에 저장된 그림도
    const b = await ctx.storeBlob('쪽2');
    await gc;
    assert.ok(img.has(b.id));
    ctx.S.pages.push({ imgId: a.id }, { imgId: b.id });  // 목록에 넣음
    await ctx.gcImgs();
    assert.deepEqual([...img.keys()], [a.id, b.id]);
    ctx.S.pages.pop();                                   // 한 쪽을 지움 → 그 그림은 이제 정리 대상
    await ctx.gcImgs();
    assert.deepEqual([...img.keys()], [a.id]);
});

