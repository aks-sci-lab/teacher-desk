// 표 속 표 — 화살표로 들어가고 나오기·칸 블록(F5·끌기)으로 고르고 합치기·배경색·글 지우기·줄 지우기 (12-15 선생님 "표안의 표는 셀 선택이 안되는거 같아")
// rhwp 엔진이 필요해서 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp2/package node --test tests/hwp_nested.test.mjs. 가짜 글만 씀.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as C from '../web/js/hwp/caret.js';
import * as B from '../web/js/hwp/cellblock.js';
import * as RC from '../web/js/hwp/rowcol.js';
import { applyChar, charProps } from '../web/js/hwp/core.js';

const dir = process.env.RHWP_DIR;
const J = JSON.stringify;

// 바깥 2×2 표 첫 칸: 0번 문단 '바깥', 1번 문단에 3×3 표 속 표, 2번 문단 빈 문단
async function make() {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const doc = HwpDocument.createEmpty();
    doc.createBlankDocument();
    doc.insertText(0, 0, 0, '김가온');
    const t = JSON.parse(doc.createTable(0, 0, 3, 2, 2));
    const T = t.paraIdx;
    const outer = (i, cp = 0, off = 0) => ({ sec: 0, para: T, off, cell: { pp: T, path: [{ controlIndex: t.controlIdx, cellIndex: i, cellParaIndex: cp }] } });
    const q = C.split(doc, C.insert(doc, outer(0), '바깥'));
    const n = JSON.parse(doc.createTableInCellByPath(0, T, J(q.cell.path), 0, J({ rowCount: 3, colCount: 3 })));
    assert.equal(n.ok, true);
    const inner = (i, cp = 0, off = 0) => ({ sec: 0, para: T, off, cell: { pp: T, path: [...n.cellPath.slice(0, -1), { controlIndex: n.controlIdx, cellIndex: i, cellParaIndex: cp }] } });
    return { doc, T, outer, inner };
}
const depth = p => p?.cell?.path.length || 0;
const idx = p => p.cell.path[p.cell.path.length - 1].cellIndex;

test('표 속 표: ↑↓ 는 경로대로, ←→ 는 표 속 표 첫·끝 칸에서 바깥 칸 문단으로 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { doc, outer, inner } = await make();
    // ↓: '바깥' → 표 속 표 첫 줄 → 둘째 줄 → … 끝 줄 → 바깥 칸 표 아래 문단
    let p = C.moveV(doc, outer(0, 0, 1), 1).pos;
    assert.equal(depth(p), 2, '바깥 칸 글에서 ↓ = 표 속 표 첫 줄');
    assert.equal(idx(p), 0);
    assert.equal(idx(C.moveV(doc, inner(1), 1).pos), 4, '표 속 표 안에서 ↓ = 바로 아래 칸 (바깥 표 칸으로 튀지 않음)');
    const out = C.moveV(doc, inner(7), 1).pos;
    assert.equal(depth(out), 1);
    assert.equal(out.cell.path[0].cellParaIndex, 2, '끝 줄 ↓ = 바깥 칸의 표 아래 문단');
    assert.equal(C.moveV(doc, inner(1), -1).pos.cell.path[0].cellParaIndex, 0, '첫 줄 ↑ = 바깥 칸의 표 위 글');
    assert.equal(depth(C.moveV(doc, outer(0, 2), -1).pos), 2, '표 아래 문단에서 ↑ = 표 속 표 끝 줄');
    // ← →
    assert.equal(idx(C.moveH(doc, outer(0, 0, 2), 1)), 0, "'바깥' 끝에서 → = 표 속 표 첫 칸");
    assert.deepEqual(C.moveH(doc, inner(0), -1), outer(0, 0, 2), '첫 칸에서 ← = 바깥 칸의 표 앞 글 끝');
    assert.deepEqual(C.moveH(doc, inner(8), 1), outer(0, 2, 0), '끝 칸에서 → = 바깥 칸의 표 뒤 문단');
    assert.equal(idx(C.moveH(doc, outer(0, 2), -1)), 8, '표 뒤 문단 처음에서 ← = 표 속 표 끝 칸');
    assert.equal(idx(C.moveH(doc, inner(4, 0, 0), 1)), 5, '표 속 표 칸끼리도 옆 칸으로');
});

test('표 속 표 칸 블록: 고르기·배경색·글자 모양·글 지우기·합치기·나누기·줄 지우기 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { doc, T, inner } = await make();
    const key = B.tableKey(inner(4));
    assert.match(key, /^0\|\d+\|\[/, '표 속 표 열쇠는 경로');
    assert.equal(B.tableRef(key).pp, T);
    const b = B.span(doc, key, 0, 4);
    assert.deepEqual([b.r1, b.c1, b.r2, b.c2], [0, 0, 1, 1]);
    assert.equal(B.count(doc, b), 4);
    assert.equal(B.boxes(doc, b).length, 4, '화면에 그릴 상자');
    C.insert(doc, inner(4), '이하늘');
    assert.equal(B.fill(doc, b, '#fff2cc'), true);
    assert.equal(String(B.props(doc, b).fillColor).toLowerCase(), '#fff2cc');
    applyChar(doc, B.blockSlot(doc, b, null), { bold: true });
    assert.equal(charProps(doc, { kind: 'cell', sec: 0, para: T, path: inner(4).cell.path }).bold, true, '블록 칸 모두에 진하게');
    assert.equal(B.clearText(doc, b), true);
    assert.equal(C.paraLen(doc, inner(4)), 0);
    B.merge(doc, b);
    assert.equal(B.tableCells(doc, key).length, 6, '네 칸이 하나로');
    assert.equal(B.split(doc, B.blockOf(doc, key, 0), 1, 1), true, '합친 칸 풀기');
    assert.equal(B.tableCells(doc, key).length, 9);
    assert.throws(() => B.equalize(doc, b, 'width'), /표 속 표/);
    const pos = RC.deleteRows(doc, B.blockOf(doc, key, 3));
    assert.equal(depth(pos), 2, '지운 뒤 커서도 표 속 표 칸');
    assert.equal(JSON.parse(doc.getTableDimensionsByPath(0, T, J(B.cellPath(B.tableRef(key), 0)))).rowCount, 2);
    const gone = RC.deleteTable(doc, B.blockOf(doc, key, 0));
    assert.equal(depth(gone), 1, '표 속 표를 지우면 커서는 바깥 칸 그 문단');
    assert.ok(doc.exportHwp().length > 0);
});
