// 12-23 선생님 "셀 선택 좀 더 자연스럽게": 표 칸 블록 넓히기(합친 칸)·그리는 모양·끌기 지킴이 (엔진 없이 가짜 doc)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as CB from '../web/js/hwp/cellblock.js';

// 6줄 × 2칸, 왼쪽 (1~3줄) 합친 칸 — 선생님 사진처럼 세로로 고르는 표
const cells = [
    { cellIdx: 0, row: 0, col: 0 }, { cellIdx: 1, row: 0, col: 1 },
    { cellIdx: 2, row: 1, col: 0, rowSpan: 3 }, { cellIdx: 3, row: 1, col: 1 },
    { cellIdx: 4, row: 2, col: 1 }, { cellIdx: 5, row: 3, col: 1 },
    { cellIdx: 6, row: 4, col: 0 }, { cellIdx: 7, row: 4, col: 1 },
    { cellIdx: 8, row: 5, col: 0 }, { cellIdx: 9, row: 5, col: 1 },
].map(k => ({ rowSpan: 1, colSpan: 1, ...k })).map(k => ({ ...k, pageIndex: 0, x: k.col * 100, y: k.row * 20, w: 100, h: 20 * k.rowSpan }));
const fake = { getTableCellBboxes: () => JSON.stringify(cells) };
const T = '0|2|0';
const rect = b => [b.r1, b.c1, b.r2, b.c2];

test('합친 칸에서 Shift+↑ 가 위 줄로 넓어지고 Shift+↓ 로 다시 줄어듦 (움직이는 끝 칸 er·ec)', () => {
    const one = CB.blockOf(fake, T, 2);
    assert.deepEqual(rect(one), [1, 0, 3, 0]);
    const up = CB.moveBlock(fake, one, -1, 0, true);
    assert.deepEqual(rect(up), [0, 0, 3, 0], '세 줄 합친 칸 위로');
    const back = CB.moveBlock(fake, up, 1, 0, true);
    assert.deepEqual(rect(back), [1, 0, 3, 0], '다시 아래 = 합친 칸만');
    const down = CB.moveBlock(fake, back, 1, 0, true);
    assert.deepEqual(rect(down), [1, 0, 4, 0], '합친 칸 끝(3줄) 다음 줄로 바로');
    const right = CB.moveBlock(fake, down, 0, 1, true);
    assert.deepEqual(rect(right), [1, 0, 4, 1]);
    const top = CB.moveBlock(fake, CB.moveBlock(fake, one, -1, 0, true), -1, 0, true);
    assert.deepEqual(rect(top), [0, 0, 3, 0], '표 끝에서는 그대로');
});

test('끌어 만든 블록에서 이어 넓히기: 끝 칸에서 이어 감, 합친 칸을 지나도 한 번에 한 칸', () => {
    const drag = CB.span(fake, T, 1, 3);   // (0,1) → (1,1)
    assert.deepEqual(rect(drag), [0, 1, 1, 1]);
    assert.deepEqual([drag.er, drag.ec], [1, 1]);
    const more = CB.moveBlock(fake, drag, 1, 0, true);
    assert.deepEqual(rect(more), [0, 1, 2, 1]);
    const left = CB.moveBlock(fake, more, 0, -1, true);   // 왼쪽 열엔 합친 칸(1~3줄)이 있어 그만큼 덮음
    assert.deepEqual(rect(left), [0, 0, 3, 1]);
    const all = CB.whole(fake, drag);
    assert.deepEqual([all.er, all.ec], [5, 1]);
    assert.deepEqual(rect(CB.moveBlock(fake, all, -1, 0, true)), [0, 0, 4, 1], '표 전체에서 Shift+↑ = 아래 끝이 한 줄 위로');
});

test('칸 블록 모양: 쪽마다 한 겹·칸별 테두리 없음·블록 동안 글 칸 표시 숨김·끌다 표 밖으로 나가도 블록 유지', () => {
    const css = fs.readFileSync(new URL('../web/css/editor.css', import.meta.url), 'utf8');
    const rule = css.match(/\.hwp-cblock \{[^}]*\}/)[0];
    assert.doesNotMatch(rule, /outline|border|radius|box-shadow/, '칸마다 테두리·둥근 모서리 없음');
    assert.match(rule, /opacity: \.16/, '엑셀 고른 범위(16%)와 같은 옅은 색');
    assert.match(css, /\.hwp-wrap\.cblocking \.hwp-hit:hover, \.hwp-wrap\.cblocking \.hwp-hit\.on \{ outline: 0; background: none; \}/);
    const blk = fs.readFileSync(new URL('../web/js/views/hwpblock.js', import.meta.url), 'utf8');
    assert.match(blk, /classList\.toggle\('cblocking'/);
    assert.match(blk, /layers\.set\(x\.page, inner\.appendChild\(el\('div\.hwp-cblock'\)\)\)/, '칸 조각은 한 겹 안에');
    assert.match(blk, /export function dragStep/);
    const edit = fs.readFileSync(new URL('../web/js/views/hwpedit.js', import.meta.url), 'utf8');
    assert.match(edit, /BL\.dragStep\(this, this\.anchor, pos, hit\)/);
    assert.doesNotMatch(edit, /if \(this\.cellBlock\) \{ this\.cellBlock = null; BL\.draw\(this\); \}/, '끌다 표 밖으로 나가면 블록을 지우던 줄 없음');
});

test('되돌리기: 커서와 칸 블록은 그 일을 할 때 있던 것 하나만 (12-24: 블록이 다른 칸에 남아 이어 지우면 엉뚱한 칸이 지워짐)', () => {
    const edit = fs.readFileSync(new URL('../web/js/views/hwpedit.js', import.meta.url), 'utf8');
    const body = edit.match(/\n {4}step\(from, to\) \{([\s\S]*?)\n {4}\}\n/)[1];
    const step = new Function('BL', 'from', 'to', body);
    const BL = { copy: ed => ed.cellBlock && { ...ed.cellBlock } };
    const make = () => ({ doc: { saveSnapshot: () => 1, restoreSnapshot() {}, discardSnapshot() {} }, desk: { focus() {} }, history: [], future: [],
        flushTyping() {}, redraw() {}, refreshTools() {}, setCaret(c) { this.caret = c; } });
    const X = { cell: 'X' }, Y = { b: 'Y', mode: 1 }, Z = { b: 'Z', mode: 2 };

    const ed = Object.assign(make(), { caret: null, cellBlock: Y, history: [{ snap: 0, caret: X, block: null }] });   // X 칸에 치고 Y 를 블록으로 잡은 뒤 Ctrl+Z
    step.call(ed, BL, ed.history, ed.future);
    assert.deepEqual([ed.caret, ed.cellBlock], [X, null], '커서가 돌아오면 블록은 풀림');
    step.call(ed, BL, ed.future, ed.history);
    assert.deepEqual([ed.caret, ed.cellBlock], [null, Y], '다시 실행하면 그때 블록');

    const fill = Object.assign(make(), { caret: null, cellBlock: Z, history: [{ snap: 0, caret: null, block: Y }] });   // Y 에 색을 넣고 Z 를 잡은 뒤 Ctrl+Z
    step.call(fill, BL, fill.history, fill.future);
    assert.deepEqual([fill.caret, fill.cellBlock], [null, Y], '블록에 한 일은 그 블록으로');
});
