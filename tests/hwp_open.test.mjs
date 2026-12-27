// 표 너비가 0 으로 적힌 파일: 열 때 바로잡아 쪽이 한컴처럼 나뉘는지 (12-28 학교 PC 확인). 엔진 있는 시험은 RHWP_DIR 필요
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { eachTable } from '../web/js/hwp/tablecheck.js';
import { healWidths } from '../web/js/hwp/open.js';

const dir = process.env.RHWP_DIR, S = JSON.stringify, P = JSON.parse;

// 본문 표 하나(칸 0 안에 안쪽 표 하나)만 든 가짜 문서
function fake(outer, inner) {
    const calls = [], w = [outer, inner];
    const bad = () => { throw new Error('표가 아닙니다'); };
    return {
        calls,
        getParagraphCount: () => 1,
        getTableDimensions: (s, p, c) => c === 0 ? S({ cellCount: 1, rowCount: 1 }) : bad(),
        getTableCellBboxesByPath: () => S([{ cellIdx: 0, row: 0, col: 0 }]),
        getCellParagraphCountByPath: () => 1,
        getTableDimensionsByPath: (s, p, j) => P(j).length === 2 && P(j)[1].controlIndex === 0 ? S({ cellCount: 1 }) : bad(),
        getTableProperties: () => S({ tableWidth: w[0] }),
        getTablePropertiesByPath: () => S({ tableWidth: w[1] }),
        resizeTableCells: (s, p, c, j) => { calls.push(['바깥', P(j)[0].widthDelta]); return '{"ok":true}'; },
        resizeTableCellsByPath: (s, p, a, j) => { calls.push(['안쪽', P(j)[0].widthDelta]); return '{"ok":true}'; },
    };
}

test('너비가 적힌 표는 건드리지 않고, 0 인 표만 (안쪽 표도)', () => {
    const ok = fake(24488, 6000);
    assert.equal(healWidths(ok), 0);
    assert.deepEqual(ok.calls, []);
    const out = fake(0, 6000);
    assert.equal(healWidths(out), 1);
    assert.deepEqual(out.calls, [['바깥', 1], ['바깥', -1]]);
    const inn = fake(24488, 0);
    assert.equal(healWidths(inn), 1);
    assert.deepEqual(inn.calls, [['안쪽', 1], ['안쪽', -1]]);
});

test('표 너비 0 인 hwpx: 바로잡으면 쪽을 넘기고 글이 종이 안에, 칸 너비는 그대로', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument: H } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const d = H.createEmpty(); d.createBlankDocument();
    for (let i = 0; i < 5; i++) d.splitParagraph(0, i, 0);
    for (const para of [3, 2, 1, 0]) {   // 여러 쪽에 걸친 표 넷
        const t = P(d.createTableEx(S({ sectionIdx: 0, paraIdx: para, charOffset: 0, rowCount: 14, colCount: 2, treatAsChar: false })));
        d.setTableProperties(0, t.paraIdx, t.controlIdx, S({ pageBreak: 2, textWrap: 'TopAndBottom' }));
        for (let i = 0; i < 28; i++) d.insertTextInCell(0, t.paraIdx, t.controlIdx, i, 0, 0, `칸${i} 가짜 내용을 적습니다 `.repeat(8));
    }
    const py = `import sys, io, re, zipfile
src = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); out = io.BytesIO()
with zipfile.ZipFile(out, 'w') as z:
    for i in src.infolist():
        b = src.read(i)
        if i.filename.endswith('section0.xml'): b = re.sub(rb'(<hp:tbl [^>]*><hp:sz )width="\\d+"', rb'\\1width="0"', b)
        z.writestr(i, b)
sys.stdout.buffer.write(out.getvalue())`;
    const zero = new H(new Uint8Array(execFileSync('python3', ['-c', py], { input: d.exportHwpx(), maxBuffer: 1 << 26 })));
    const tables = []; eachTable(zero, (s, p, c) => tables.push([p, c]));
    const wide = doc => tables.map(([p, c]) => P(doc.getTableProperties(0, p, c)).tableWidth);
    const cells = doc => tables.flatMap(([p, c]) => Array.from({ length: 28 }, (_, i) => P(doc.getCellProperties(0, p, c, i)).width));
    const low = doc => Math.max(...Array.from({ length: doc.pageCount() }, (_, p) => P(doc.getPageTextLayout(p)).runs.map(r => r.y + r.h)).flat());
    const paper = P(zero.getPageInfo(0)).height, before = cells(zero);
    assert.deepEqual(wide(zero), [0, 0, 0, 0]);
    assert.ok(low(zero) > paper, `고치기 전에는 넘침 ${low(zero)}`);
    assert.equal(healWidths(zero), 4);
    assert.ok(wide(zero).every(w => w > 0));
    assert.deepEqual(cells(zero), before);
    assert.ok(low(zero) < paper, `${low(zero)}`);
    assert.equal(zero.pageCount(), d.pageCount());
    assert.equal(new H(zero.exportHwp()).pageCount(), d.pageCount());
});
