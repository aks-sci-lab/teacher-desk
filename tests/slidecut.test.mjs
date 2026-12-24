// 교과서 그림 잘라 넣기 (web/js/slides/cutmath.js): 쪽·이름표 찾기, 둘레 다듬기, 글자 크기. 글은 지어낸 것
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageFor, captionAt, twins, boxOf, pull, trim, tinted, letterSize, shave, whiteOut } from '../web/js/slides/cutmath.js';
import { drawSlide } from '../web/js/slides/draw.js';
import { Node } from './fake_dom.mjs';

const word = (str, l, t, h = 10) => ({ str, l, t, r: l + str.length * h * 0.6, b: t + h });

test('열 쪽: 찍힌 번호로, 다시 자를 땐 자르던 쪽, 모르면 고른 첫 쪽', () => {
    const nos = [null, 69, 70, 71];
    assert.equal(pageFor({ page: 70 }, [2, 3, 4], nos), 3);
    assert.equal(pageFor({ page: 70, cut: { p: 4 } }, [2, 3, 4], nos), 4);
    assert.equal(pageFor({ page: 99 }, [2, 3], nos), 2);
    assert.equal(pageFor({}, [2, 3], nos), 2);
});

test('그림 설명 줄: 로마 숫자 글자가 달라도, 본문 문장 말고 작은 글자 줄', () => {
    const items = [word('그림 Ⅲ. 1-1과 같이 꺾인다', 10, 20, 12), word('그림 III. 1-1', 10, 200, 8), word('볼록 렌즈', 75, 200, 8), word('그림 III. 1-10', 10, 300, 7)];
    assert.deepEqual(captionAt(items, '그림 Ⅲ. 1-1')?.slice(0, 2), [10, 200]);
    assert.deepEqual(captionAt(items, '그림 Ⅲ. 1-1(가)')?.slice(0, 2), [10, 200]);
    assert.equal(captionAt(items, '그림 Ⅲ. 1-2'), null);
    assert.equal(captionAt(items, '탐구 사진'), null);
    assert.deepEqual(captionAt(items, '그림 1-1')?.slice(0, 2), [10, 200]);   // 원고가 로마 숫자를 빼고 적은 것
    assert.equal(captionAt(items, '그림 1-2'), null);
});

test('함께 채울 자리: 이름과 쪽이 같은 빈 자리만', () => {
    const f = (id, ref, page = 70, src) => ({ id, t: 'fig', ref, page, src }), figs = [f('a', '그림 1-8'), f('b', '그림1-8'), f('c', '그림 1-8(가)'), f('d', '그림 1-8', 71), f('e', '그림 1-8', 70, 'img:x.png')];
    assert.deepEqual(twins(figs, figs[0], n => n === 'x.png').map(x => x.id), ['b']);
    assert.deepEqual(twins([f('a', '사진'), f('b', '사진')], f('a', '사진'), () => ''), []);
});

test('상자: 어느 쪽으로 끌어도 같고, 그냥 누른 것은 아님, 모서리는 뒤집히지 않음', () => {
    assert.deepEqual(boxOf([0.5, 0.6], [0.1, 0.2]), [0.1, 0.2, 0.5, 0.6]);
    assert.equal(boxOf([0.5, 0.6], [0.505, 0.6]), null);
    assert.deepEqual(pull([0.1, 0.2, 0.5, 0.6], 'rb', [0.7, 0.8]), [0.1, 0.2, 0.7, 0.8]);
    assert.deepEqual(pull([0.1, 0.2, 0.5, 0.6], 'lt', [0.9, 0.1]), [0.48, 0.1, 0.5, 0.6]);
});

test('둘레의 흰 자리만 다듬음', () => {
    const width = 100, height = 100, data = new Uint8ClampedArray(width * height * 4).fill(255);
    assert.deepEqual(trim([0, 0, 0.5, 0.5], { data, width, height }), [0, 0, 0.5, 0.5]);
    for (let y = 40; y < 60; y++) for (let x = 20; x < 80; x++) data[(y * width + x) * 4] = 0;
    assert.deepEqual(trim([0, 0, 0.5, 0.5], { data, width, height }).map(n => +n.toFixed(3)), [0.09, 0.19, 0.41, 0.31]);
});

test('바탕에 색이 있는 쪽이면 다듬지 못했다고 알림', () => {
    const px = v => ({ data: new Uint8ClampedArray(400).fill(v), width: 10, height: 10 });
    assert.deepEqual([tinted(px(255)), tinted(px(200))], [false, true]);
});

test('정리 장의 다시 적은 식은 흐리지 않음', () => {
    globalThis.document = { createElement: t => new Node(t) };
    globalThis.window = { katex: { render() {} } };
    const draw = kind => drawSlide({ id: 's', kind, title: '가', cols: [[{ id: 'e', t: 'eq', tex: 'a=b', again: true, step: 0 }]] }, { ids: false, img: () => null }).querySelector('.again');
    assert.ok(draw('derive'));
    assert.equal(draw('summary'), null);
    delete globalThis.document;
    delete globalThis.window;
});

test('대강 끌어 함께 들어온 본문 줄은 빼고, 그림 속 글자와 설명 줄은 둠', () => {
    const body = t => word('가'.repeat(60), 50, t), items = [body(100), body(115), word('문단 끝', 50, 130), word('물체', 100, 200, 7), word('그림 1-1 볼록 렌즈가 만드는 상이다'.repeat(2), 60, 300, 7), body(330), body(345)];
    const page = { width: 500, height: 1000, items };
    const got = shave([0.1, 0.105, 0.9, 0.35], page).map(n => Math.round(n * 1000));
    assert.deepEqual(got, [100, 143, 900, 329]);
    assert.deepEqual(shave([0.1, 0.15, 0.9, 0.32], page), [0.1, 0.15, 0.9, 0.32]);   // 본문이 안 걸림
    assert.deepEqual(shave([0.1, 0.1, 0.9, 0.145], page), [0.1, 0.1, 0.9, 0.145]);   // 글만 고른 것은 끈 그대로
    assert.deepEqual(shave([0, 0, 1, 1], { ...page, items: [] }), [0, 0, 1, 1]);
});

test('놓인 크기에서 글자가 몇 px 인지', () => {
    const page = { width: 500, height: 700, items: [word('물체', 100, 100, 8), word('밖의 큰 글', 10, 600, 30)] };
    assert.equal(letterSize(page, [0.1, 0.1, 0.5, 0.3], 600), 24);
    assert.equal(letterSize(page, [0.6, 0.6, 0.9, 0.7], 600), 0);
});

test('가린 문제는 자른 그림의 자리에 맞춰 덮음', () => {
    const got = [], canvas = { width: 200, height: 100, getContext: () => ({ fillRect: (...a) => got.push(a.map(Math.round)) }) };
    whiteOut(canvas, [[0.25, 0.5, 0.75, 1]], [0, 0.5, 0.5, 1]);
    assert.deepEqual(got, [[100, 0, 200, 100]]);
});

test('자른 그림에는 출처 줄이 늘 붙고, 자른 자리·책 지문은 그린 결과에 안 들어감', () => {
    globalThis.document = { createElement: t => new Node(t) };
    const fig = more => ({ id: 'f', t: 'fig', page: 70, ref: '그림 1-1', say: '볼록 렌즈', step: 0, src: 'img:a.png', ...more });
    const draw = x => drawSlide({ id: 's', kind: 'explain', title: '상', cols: [[x]] }, { ids: false, img: () => 'data:,' });
    const n = draw(fig({ cut: { book: '책지문비밀', name: '가짜 물리학', p: 3, box: [0.1, 0.2, 0.5, 0.6] } }));
    assert.equal(n.querySelector('.org').textContent, '가짜 물리학 70쪽 그림 1-1');
    assert.ok(!n.all().some(x => [x.textContent, ...x.attrs.values()].some(t => String(t).includes('비밀'))));
    assert.equal(draw(fig()).querySelector('.org'), null);   // 직접 넣은 그림
    delete globalThis.document;
});
