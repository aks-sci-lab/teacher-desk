// 2026-12-08 문서 작성 글자 입력 지연: 쪽 SVG 를 통째로 바꾸지 않고 바뀐 줄만 (web/js/hwp/svgpatch.js) — 엔진·브라우저 없이 도는 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import { changedLines, sameLineYs } from '../web/js/hwp/svgpatch.js';
import { sampleNearestSvgStyle } from '../web/js/hwp/caret.js';

const T = (x, y, ch) => `<text x="${x}" y="${y}" font-size="13" fill="#000000">${ch}</text>`;
const page = rows => ['<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100">', '<defs>',
    '<clipPath id="c1"><rect x="0" y="0" width="10" height="10"/></clipPath>', '</defs>',
    '<rect x="0" y="0" width="800" height="1100" fill="#ffffff"/>', ...rows, '</svg>'];

test('가운데 한 글자만 바뀌면 그 줄만', () => {
    const a = page([T(10, 20, '가'), T(20, 20, '나'), T(30, 20, '다')]);
    const b = page([T(10, 20, '가'), T(20, 20, '너'), T(30, 20, '다')]);
    assert.deepEqual(changedLines(a, b), { s: 6, ea: 7, eb: 7 });
});

test('줄 끝에 글자가 생기기만 하면 바로 앞 줄을 같이 (빈 범위로 끝내지 않음)', () => {
    const a = page([T(10, 20, '가'), T(20, 20, '나')]);
    const b = page([T(10, 20, '가'), T(20, 20, '나'), T(30, 20, '다')]);
    const d = changedLines(a, b);
    assert.ok(d && d.ea > d.s && d.eb > d.s);
    assert.deepEqual(a.slice(d.ea), b.slice(d.eb));
    assert.deepEqual(a.slice(0, d.s), b.slice(0, d.s));
});

test('한 줄로 닫히지 않는 마디(<g ...> 여는 줄)가 바뀌면 다른 길로 (null)', () => {
    const a = page(['<g clip-path="url(#c1)">' + T(10, 20, '가'), '</g>']);
    const b = page(['<g clip-path="url(#c1)">' + T(10, 20, '나'), '</g>']);
    assert.equal(changedLines(a, b), null);
});

test('쪽 크기(<svg> 줄)가 바뀌면 null', () => {
    const a = page([T(10, 20, '가')]);
    const b = [...a]; b[0] = b[0].replace('1100', '1200');
    assert.equal(changedLines(a, b), null);
});

test('줄 자리(y)가 같으면 다음 쪽은 나중에 확인해도 됨', () => {
    const a = page([T(10, 20, '가'), T(10, 40, '나')]).join('\n');
    assert.ok(sameLineYs(a, page([T(10, 20, '가'), T(20, 20, '더'), T(10, 40, '나')]).join('\n')));
    assert.ok(!sameLineYs(a, page([T(10, 20, '가'), T(10, 40, '나'), T(10, 60, '다')]).join('\n')));
    assert.ok(!sameLineYs(a, page([T(10, 20, '가'), T(10, 44, '나')]).join('\n')));
    assert.ok(!sameLineYs('', a));
});

test('조합 미리 보기 글자 모양: 먼 줄 글자는 재지 않음(getBBox 안 부름)', () => {
    let measured = 0;
    const node = (x, y, ch, font) => ({
        textContent: ch,
        getAttribute: k => ({ x: String(x), y: String(y), 'font-family': font })[k] ?? null,
        getBBox: () => { measured++; return { x, y: y - 12, width: 10, height: 14 }; },
        querySelector: () => null,
    });
    const nodes = [node(10, 20, '가', '먼글꼴')];
    for (let i = 0; i < 500; i++) nodes.push(node(10 + (i % 50) * 10, 400 + Math.floor(i / 50) * 20, '나', '먼글꼴'));
    nodes.push(node(100, 214, '다', '가까운글꼴'));
    const inner = { querySelectorAll: () => [], querySelector: () => ({ querySelectorAll: () => nodes }) };
    const r = sampleNearestSvgStyle(inner, 112, 200, 16);
    assert.equal(r.fontFamily, '가까운글꼴');
    assert.ok(measured < 10, `getBBox ${measured}번`);
});
