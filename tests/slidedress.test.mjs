// 디자인을 입힌 장 (web/js/slides/dress.js·gauge.js): 화면 없이 되는 셈. 원고는 지어낸 것
import test from 'node:test';
import assert from 'node:assert/strict';
import { barShapes, dressed, withLook, wordsAt } from '../web/js/slides/dress.js';
import { gauge } from '../web/js/slides/gauge.js';
import { SHEET_CSS } from '../web/js/slides/theme.js';
import { readFileSync } from 'node:fs';

test('막대와 화살표의 길이는 값의 비율과 같음', () => {
    const one = (at, w = 300, h = 100) => barShapes(at, w, h)[0][1];
    assert.deepEqual(one({ kind: 'bar', v: '1', max: '4' }), { x: 0, y: 75, width: 300, height: 25 });
    assert.deepEqual(one({ kind: 'bar', v: '1', from: '2', max: '4' }), { x: 0, y: 25, width: 300, height: 25 });
    assert.deepEqual(one({ kind: 'bar', dir: 'right', v: '1', from: '1', max: '3' }), { x: 100, y: 0, width: 100, height: 100 });
    const tip = v => +one({ kind: 'arrow', v, max: '2' }).d.match(/L([\d.]+) /)[1];
    assert.equal(tip('2'), 2 * tip('1'));
});

test('칸은 틈까지 넣어 셈해서 상자 밖으로 안 나감', () => {
    const box = (v, cell, w, h) => { const all = barShapes({ kind: 'cells', v, cell }, w, h).map(x => x[1]); return [all.length, Math.max(...all.map(r => r.x + r.width)), Math.max(...all.map(r => r.y + r.height)), new Set(all.map(r => r.x)).size]; };
    assert.deepEqual(box('4', '96', 192, 192).filter((_, i) => i !== 1 && i !== 2), [4, 2]);   // 너비 = 칸×2 → 두 칸씩 두 줄
    for (const [v, cell, w, h] of [['4', '72', 144, 144], ['9', '90', 100, 100], ['16', '72', 150, 600], ['7', '60', 420, 60], ['100', '80', 200, 200]]) {
        const [n, r, b] = box(v, cell, w, h);
        assert.equal(n, +v);
        assert.ok(r <= w + 1 && b <= h + 1, `${v}칸: ${r}×${b} / ${w}×${h}`);
    }
});

test('색 분위기는 디자인을 안 입힌 장에도, 고른 적이 없으면 처음 색 그대로', () => {
    const [bare, on] = withLook([{ title: '가' }, { title: '나', design: { html: '<p></p>' } }], 'warm');
    assert.deepEqual([bare.tone, on.tone, on.design.look], ['warm', 'warm', 'warm']);
    const [old, first] = withLook([{ title: '가' }, { title: '나', design: { html: '<p></p>' } }]);
    assert.deepEqual([old.tone, first.design.look], [undefined, 'lesson']);
});

test('자리표의 글은 늘 원고에서', () => {
    const s = { title: '제목', sec: '소단원' }, card = { t: 'card', head: '가', text: '나' }, table = { t: 'table', head: ['머리'], rows: [['1', '2']] };
    assert.deepEqual([wordsAt(s, null, 'title', {}), wordsAt(s, null, 'eye', {}), wordsAt(s, card, 'c', { part: 'text' }), wordsAt(s, { t: 'list', items: ['ㄱ', 'ㄴ'] }, 'l', { n: '1' }),
        wordsAt(s, table, 't', { r: '0', c: '1' }), wordsAt(s, table, 't', { r: 'head', c: '0' }), wordsAt(s, { t: 'text', text: '글' }, 'x', {}), wordsAt(s, table, 't', {})],
    ['제목', '소단원', '나', 'ㄴ', '2', '머리', '글', undefined]);
});

test('어긋나거나 넘친 장은 기본 모양', () => {
    const d = { html: '<p>가</p>' };
    assert.deepEqual([{}, { design: d }, { design: { ...d, off: true } }, { design: { ...d, over: true } }].map(dressed), [false, true, false, false]);
    assert.deepEqual(withLook([{ design: { ...d } }, {}], undefined).map(s => s.design?.look), ['lesson', undefined]);
});

const text = (t, x, y, w, more = {}) => ({ k: 'text', paras: [{ runs: [{ t }], fs: 34, n: 1, lh: 48, y, x, w, ix: x, iw: w, c: '14213D', ...more }] });
const say = (...items) => gauge({ bg: 'EEF1F5', items, lost: [] });

test('재기: 나감·겹침·작은 글자·흐린 글자·가림', () => {
    assert.deepEqual(say(text('가나다', 128, 200, 300), text('라마바', 128, 260, 300)), []);
    const has = (list, word) => assert.ok(list.some(t => t.includes(word)), `${word}: ${list.join(' / ')}`);
    has(say(text('가', 1700, 200, 300)), '오른쪽으로 176px');
    has(say(text('가', 128, 1010, 300)), '아래로');
    has(say(text('가', 128, 200, 300), text('나', 200, 210, 300)), '겹침');
    has(say(text('가', 128, 200, 300, { fs: 20 })), '20px');
    has(say(text('가', 128, 200, 300, { c: 'E0E4EA' })), '비슷함');
    const rect = { k: 'shape', g: 'rect', x: 100, y: 180, w: 400, h: 200, f: '2B6CB0' };
    has(say(text('가', 128, 200, 300), rect), '가림');
    const frac = { ...rect, y: 252 };   // 글 줄(200~244)은 비켰지만 글 속 분수(~256)는 덮음
    assert.deepEqual(say(text('가', 128, 200, 300), frac), []);
    has(say(text('가', 128, 200, 300, { mt: 196, mb: 256 }), frac), '가림');
    has(say(rect, text('가', 128, 200, 600, { c: 'FFFFFF' })), '칸 밖으로');
    has(say({ ...rect, x: 1800 }), '화면 밖');
    has(say({ k: 'shape', g: 'path', d: '', b: { x: 0, y: 1000, w: 10, h: 200 } }), '화면 밖');
    has(say({ k: 'pic', x: 200, y: 200, w: 300, h: 0 }), '너무 작음');
    has(gauge({ bg: 'FFFFFF', items: [], lost: ['글: 가'] }), '나오지 않는');
});

test('서버가 허용한 색·글자 이름은 모두 모양에 있음', () => {
    const py = readFileSync(new URL('../desk/slideclean.py', import.meta.url), 'utf8'), css = SHEET_CSS.slice(SHEET_CSS.indexOf('.dz {'));
    for (const look of py.match(/^LOOKS = \(([^)]*)\)/m)[1].match(/\w+/g)) {
        const own = css.match(new RegExp(`\\.t-${look} \\{([^}]*)\\}`))[1];
        for (const c of py.match(/--\(\?:([\w|]+)\)/)[1].split('|')) assert.ok(own.includes(`--${c}:`), `${look} ${c}`);
    }
    for (const c of py.match(/^CLASSES = set\("([^"]*)"/m)[1].split(' ')) if (c !== 'w7') assert.ok(css.includes(`.dz .${c} {`) || css.includes(`.dz .${c}, `), c);
});
