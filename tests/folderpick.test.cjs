// 저장 폴더 칩 이름 (folderpick.js chipLabel·dirChips) — 가상 교사 점검 바·378-3 (선생님 12-09 "추천대로")
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'folderpick.js'), 'utf8')
    .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const el = (tag, attrs, ...kids) => ({ tag, attrs, text: kids.flat().join('') });
const ctx = vm.createContext({ el, clear() {}, openPopover() {}, closePopover() {} });
vm.runInContext(source, ctx);

test('칩 이름: 올해가 아닌 학년도 폴더는 짧은 해를 앞에, 올해·이름에 해가 있으면 그대로', () => {
    assert.equal(ctx.chipLabel('2026학년도/교무부', 2026), '교무부');
    assert.equal(ctx.chipLabel('2025학년도/교무부', 2026), "'25 교무부");
    assert.equal(ctx.chipLabel('2025 수행평가', 2026), '2025 수행평가');
    assert.equal(ctx.chipLabel('양식', 2026), '양식');
    assert.equal(ctx.chipLabel('평가/2025학년도', 2026), '평가 › 2025학년도');   // 끝이 해뿐이면 앞 폴더까지 (해는 이미 보임)
    assert.equal(ctx.chipLabel('', 2026), '업무 폴더 맨 위');
});

test('업무 폴더에 없는 폴더 칩은 + 로 다르게', () => {
    const chips = ctx.dirChips([{ dir: '2026 수행평가', why: '같은 문서', new: true }, { dir: '2026학년도/학년부', why: '쪽지에' }], () => {});
    assert.equal(chips[0].tag, 'button.dirchip.new');
    assert.match(chips[0].text, /^\+ /);
    assert.match(chips[0].attrs.title, /새로 만들어/);
    assert.equal(chips[1].tag, 'button.dirchip');
    assert.equal(chips[1].text, '학년부');
});

test('이름만 같은 다른 폴더 칩은 위 폴더 이름을 붙이고, 같은 폴더는 한 번만', () => {
    const chips = ctx.dirChips([{ dir: '2026학년도/공문/12월', why: 'a' }, { dir: '2026학년도/평가/12월', why: 'b' },
        { dir: '2026학년도/공문/12월', why: 'c' }, { dir: '양식', why: 'd' }], () => {}, { max: 4 });
    assert.deepEqual(chips.map(c => c.text), ['공문 › 12월', '평가 › 12월', '양식']);
});
