// 저장 안 한 문서를 닫을 때 묻는 창 (web/js/edkit/closeask.js): 처음 초점은 [저장하고 닫기], 저장이 안 되면 닫지 않음.
// (2026-12-24 한글 문서에서 Enter 한 번에 '저장 안 하고 닫기'가 되던 것). 가짜 화면으로만 봄
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function ask(save) {
    const src = fs.readFileSync(path.join(__dirname, '../web/js/edkit/closeask.js'), 'utf8').replace(/^import .*$/m, '').replace('export function', 'function');
    const seen = { shut: 0, closed: 0, focus: '' };
    const el = (tag, props, ...kids) => ({ text: kids.join(''), click: props?.onclick, focus() { seen.focus = this.text; } });
    const ctx = vm.createContext({ el, guarded: f => f, modal: o => { seen.foot = o.foot; return { close: () => { seen.closed += 1; } }; } });
    vm.runInContext(src, ctx);
    ctx.askUnsaved('가정통신문.hwpx', { save, shut: () => { seen.shut += 1; } });
    seen.press = text => seen.foot.find(b => b.text === text).click();
    return seen;
}

test('단추 셋, 처음 초점(Enter)은 [저장하고 닫기]', () => {
    const w = ask(async () => true);
    assert.deepEqual(Array.from(w.foot, b => b.text), ['계속 고치기', '저장 안 하고 닫기', '저장하고 닫기']);
    assert.equal(w.focus, '저장하고 닫기');
});

test('저장이 됐을 때만 탭을 닫음', async () => {
    const ok = ask(async () => true);
    await ok.press('저장하고 닫기');
    assert.equal(ok.shut, 1);
    const no = ask(async () => false);   // 파일이 바뀌어 멈춤 등
    await no.press('저장하고 닫기');
    assert.deepEqual([no.shut, no.closed], [0, 1]);
    const bad = ask(async () => { throw new Error('저장 실패'); });
    await assert.rejects(bad.press('저장하고 닫기'));
    assert.equal(bad.shut, 0);
});

test('[계속 고치기]는 그대로, [저장 안 하고 닫기]는 저장 없이 닫음', () => {
    let saved = 0;
    const w = ask(async () => { saved += 1; return true; });
    w.press('계속 고치기');
    assert.equal(w.shut, 0);
    w.press('저장 안 하고 닫기');
    assert.deepEqual([w.shut, saved], [1, 0]);
});
