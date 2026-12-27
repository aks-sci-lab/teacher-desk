// ⚙ 설정 네 칸(2026-12-25)의 줄 표: 줄 수, 예전 이름으로 여는 길, 찾기, 찾는 말의 칸 이름이 작은 창에 진짜 있는지
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CARDS, ROWS, OLD_IDS, GONE, rowOf, findRows } from '../web/js/setrows.js';

const views = new URL('../web/js/views/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, views), 'utf8');
const all = CARDS.flatMap(c => c.rows);

test('네 칸에 줄이 빠짐없이 한 번씩, 한 칸에 여섯 줄까지(노트북 한 화면)', () => {
    assert.deepEqual(CARDS.map(c => c.title), ['기본', 'AI', '연결', '고급']);
    assert.deepEqual([...all].sort(), Object.keys(ROWS).sort());
    for (const c of CARDS) assert.ok(c.rows.length + (c.note ? 1 : 0) <= 6, c.title);
});

test('줄마다 지금 값을 보여 주는 글과 창이 있음 (스위치만 있는 줄은 창 없음)', () => {
    const src = read('settings.js');
    const boxes = src.slice(src.indexOf('const BOXES'), src.indexOf('// ----', src.indexOf('const BOXES')));
    const status = src.slice(src.indexOf('const STATUS'), src.indexOf('const isOn'));
    for (const id of all) {
        assert.match(status, new RegExp(`^    ${id}: `, 'm'), `${id} 지금 값`);
        assert.equal(new RegExp(`[ {]${id}: `).test(boxes), !ROWS[id].only, `${id} 작은 창`);
    }
});

test('예전 묶음 이름과 [설정 열기]에 적힌 이름은 모두 창이 열림', () => {
    for (const [old, row] of Object.entries(OLD_IDS)) { assert.ok(ROWS[row], old); assert.equal(rowOf(old), row); }
    assert.equal(rowOf('ai'), 'which');
    assert.equal(rowOf('없는것'), '');
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => (d.name === 'vendor' ? []
        : d.isDirectory() ? walk(new URL(`${d.name}/`, dir)) : d.name.endsWith('.js') ? [new URL(d.name, dir)] : []));
    let seen = 0;
    for (const file of walk(new URL('../web/js/', import.meta.url)))
        for (const m of fs.readFileSync(file, 'utf8').matchAll(/(?:goSettings|settingsBtn|openSettings)\('([^']+)'/g)) { seen++; assert.ok(rowOf(m[1]), `${file.pathname.split('/').pop()}: ${m[1]}`); }
    assert.ok(seen > 10, String(seen));
});

test('안내 글은 바뀐 설정 이름을 가리킴 (점검 158)', () => {
    const old = /설정\s*[→›]\s*(평가 클라우드|드라이브|내 자료(?!와))/;
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => (['vendor', '__pycache__'].includes(d.name) ? []
        : d.isDirectory() ? walk(new URL(`${d.name}/`, dir)) : /\.(js|py|html)$/.test(d.name) ? [new URL(d.name, dir)] : []));
    const bad = ['../web/', '../desk/'].flatMap(d => walk(new URL(d, import.meta.url))).filter(f => old.test(fs.readFileSync(f, 'utf8')));
    assert.deepEqual(bad.map(f => f.pathname.split('/').pop()), []);
});

test('찾는 말에 적은 칸 이름은 작은 창에 진짜 있음 (이름을 바꾸면 여기도)', () => {
    const src = [...fs.readdirSync(views).filter(f => /^settings.*\.js$/.test(f)), 'setfields.js', 'cloud.js', 'evalcloud.js', 'mydata.js'].map(read).join('\n').replaceAll("\\'", "'");
    for (const id of all) for (const [name] of ROWS[id].fields) assert.ok(src.includes(name), `${ROWS[id].title} › ${name}`);
});

test('설정 찾기: 예전에 못 찾던 말도 찾고, 줄이 먼저, 없어진 칸은 알려 줌', () => {
    const rows = q => findRows(q).map(h => h.row);
    assert.equal(rows('백업')[0], 'backup');
    assert.equal(rows('캡처')[0], 'ext');
    for (const q of ['글씨', '폰트', '크게', '캡쳐', '제미나이', '초기화']) assert.ok(findRows(q).length, q);   // 점검 161
    assert.equal(rows('담임 이름')[0], 'school');
    assert.deepEqual(rows('텔레그램')[0], 'telegram');
    assert.equal(findRows('담임 이름')[0].mark, '선생님 이름');
    assert.match(findRows('글자 크기').find(h => h.gone).where, /Ctrl/);
    assert.equal(findRows('메뉴 이름').find(h => h.gone).row, 'menus');
    assert.deepEqual(findRows('   '), []);
    assert.deepEqual(findRows('없는말없는말'), []);
    for (const [title, , , row] of GONE) assert.ok(!row || ROWS[row], title);
});
