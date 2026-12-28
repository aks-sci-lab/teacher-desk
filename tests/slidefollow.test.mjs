// 차례가 빠진 그림에 차례 물려주기 (web/js/slides/follow.js). 자리는 12-28 학교 PC 에서 먼저 보이던 장들을 본뜬 것
import test from 'node:test';
import assert from 'node:assert/strict';
import { follow } from '../web/js/slides/follow.js';

const at = (l, t, w, h, more = {}) => ({ l, t, r: l + w, b: t + h, ...more });
const panel = at(1080, 330, 712, 366, { at: 5, step: 4 });
const lens = [at(1396, 383, 79, 260, { i: 0, at: 6, line: true }), at(1080, 513, 712, 0, { i: 1, at: 7, line: true })];

test('차례에 나오는 색 상자 위의 그림은 그 상자와 함께', () => {
    assert.deepEqual(follow(lens, [panel], []), { 0: 4, 1: 4 });
    const inner = at(1380, 370, 120, 300, { at: 5, step: 6 });
    assert.deepEqual(follow(lens, [panel, inner], []), { 0: 6, 1: 4 });      // 겹친 상자면 작은 쪽
});

test('뜻을 모르는 것은 그대로 둠', () => {
    assert.deepEqual(follow(lens, [{ ...panel, step: 0 }], []), {});         // 처음부터 있는 상자
    assert.deepEqual(follow(lens, [{ ...panel, at: 9 }], []), {});           // 그림 위에 나중에 덮는 상자
    assert.deepEqual(follow(lens, [{ ...panel, l: 1300 }], []), { 0: 4 });   // 상자 밖으로 나간 선
    assert.deepEqual(follow(lens, [panel], [at(1104, 351, 128, 34, { step: 0 })]), {});   // 처음부터 있는 글이 놓인 상자 = 나중에 까는 강조
});

test('줄 사이의 화살표는 뒤에 나오는 줄과, 글 옆의 화살표는 그 글과 함께', () => {
    const arrow = [at(1432, 600, 0, 48, { i: 0, at: 6, line: true }), at(1412, 636, 40, 22, { i: 1, at: 7, line: true })];
    const up = at(1073, 321, 718, 258, { at: 1, step: 1 }), down = at(1072, 680, 720, 290, { at: 2, step: 3 });
    assert.deepEqual(follow(arrow, [up, down], []), { 0: 3, 1: 3 });
    const small = [at(138, 508, 20, 30, { i: 0, at: 3, line: true })], beside = at(184, 509, 606, 34, { step: 2 }), below = at(128, 556, 896, 192, { at: 2, step: 3 });
    assert.deepEqual(follow(small, [below], [beside]), { 0: 2 });
    assert.deepEqual(follow(small, [below], [{ ...beside, step: 0 }]), {});  // 처음부터 있는 글의 화살표
    assert.deepEqual(follow([{ ...small[0], line: false }], [below], [beside]), {});   // 네모·동그라미는 그림의 한 부분일 수 있음
    assert.deepEqual(follow([at(128, 540, 800, 0, { i: 0, at: 3, line: true })], [below], []), {});   // 가름줄
    assert.deepEqual(follow([at(138, 200, 20, 30, { i: 0, at: 3, line: true })], [below], [beside]), {});   // 가까운 글이 없음
});
