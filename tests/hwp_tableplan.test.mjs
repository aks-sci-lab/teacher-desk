// AI 가 표 모양을 이해해 채우고 표 양식도 고치기 (web/js/hwp/tableplan.js) — 선생님 2026-12-15 "좌표에만 의존하는 것 같아",
// "AI가 표 양식도 수정할 수 있게해", "표안의 표". 가짜 자료만(김가온·이하늘).
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_tableplan.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pageSlots } from '../web/js/hwp/core.js';
import * as TP from '../web/js/hwp/tableplan.js';

const J = JSON.stringify;
const root = path.resolve(import.meta.dirname, '..');
const dir = process.env.RHWP_DIR;
const PY = `
import sys
from desk import docwrite
sys.stdout.buffer.write(docwrite.hwpx_bytes('연수 계획\\n\\n| 교과 | 연수주제 | 주요 내용 |\\n|---|---|---|\\n| 화학(김가온) | AI 실험 | 첫째 |\\n| 물리(이하늘) |  |  |\\n\\n끝 줄', title='t'))
`;
async function open(nested = true) {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const doc = new HwpDocument(new Uint8Array(execFileSync('python3', ['-c', PY], { cwd: root, env: { ...process.env, PYTHONPATH: root } })));
    if (nested) {   // '주요 내용' 첫 칸(김가온 줄) 안에 2×2 표
        const r = JSON.parse(doc.createTableInCellByPath(0, 2, J([{ controlIndex: 0, cellIndex: 5, cellParaIndex: 0 }]), 0, J({ rows: 2, cols: 2 })));
        assert.equal(r.ok, true);
    }
    return doc;
}
const slotsOf = doc => Array.from({ length: doc.pageCount() }, (_, p) => pageSlots(doc, p)).flat();

test('표 지도: 표마다 줄·칸 그대로, 표 안의 표도 이름·자리와 함께', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const doc = await open();
    const map = TP.docMap(doc, slotsOf(doc));
    assert.deepEqual(map.tables.map(t => [t.name, t.rows, t.cols, t.parent?.name ?? null]), [['T1', 3, 3, null], ['T2', 2, 2, 'T1']]);
    const text = TP.mapText(map);
    assert.match(text, /\[표 T1\] 3줄 × 3칸/);
    assert.match(text, /2줄: #\d+ 화학\(김가온\) \| #\d+ AI 실험 \| \[표 T2 들어 있음\] #\d+ 첫째/);
    assert.match(text, /\[표 T2\] 2줄 × 2칸 · 표 T1 의 2줄 3칸 안에 든 표/);
    const inner = map.entries.filter(e => e.table === 'T2');
    assert.equal(inner.length, 4, '안쪽 표 칸 네 개 모두 번호가 있음');
    const empty = map.entries.find(e => e.table === 'T1' && e.row === 2 && e.col === 1);
    assert.equal(TP.whereOf(empty), 'T1 3줄 2칸 · 물리(이하늘) · 연수주제');
    assert.ok(map.entries.some(e => e.kind === 'para' && e.text === '연수 계획'));
});

test('줄을 늘려 채우고, 안쪽 표 칸·배경·테두리까지 한 번에 — 미리보기는 문서를 안 바꿈', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const doc = await open();
    const map = TP.docMap(doc, slotsOf(doc));
    const id = (t, r, c) => map.entries.find(e => e.table === t && e.row === r && e.col === c).id;
    const plan = {
        items: [{ id: id('T1', 2, 1), text: '탐구 수업' }, { id: id('T2', 1, 1), text: '안쪽 칸' }],
        ops: [
            { table: 'T1', op: 'add_rows', after: 3, count: 2 },
            { table: 'T1', op: 'write', row: 4, col: 1, text: '생명(김가온)' },
            { table: 'T1', op: 'write', row: 5, col: 2, text: '야외 관찰' },
            { table: 'T1', op: 'fill', row: 1, col: 1, row2: 1, col2: 3, color: '#eeeeee' },
            { table: 'T2', op: 'border', row: 1, col: 1, line: 'double', sides: 'bottom' },
            { table: 'T1', op: 'delete_rows', from: 9 },
        ],
    };
    const pv = TP.previewPlan(doc, map, plan);
    assert.ok(pv.errors[5], '없는 줄 지우기는 그 고치기만 빠짐');
    assert.equal(Object.keys(pv.errors).length, 1);
    const t1 = pv.tables.find(t => t.name === 'T1');
    assert.equal(t1.rows, 5);
    assert.equal(t1.cells.find(k => k.row === 3 && k.col === 0).text, '생명(김가온)');
    assert.equal(JSON.parse(doc.getTableDimensionsByPath(0, 2, J([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }]))).rowCount, 3, '미리보기 뒤 문서는 그대로');

    plan.ops[5].on = false;
    TP.runPlan(doc, map, plan);
    const after = TP.docMap(doc, slotsOf(doc));
    const cell = (t, r, c) => after.entries.find(e => e.table === t && e.row === r && e.col === c);
    assert.equal(after.tables.find(t => t.name === 'T1').rows, 5);
    assert.equal(cell('T1', 2, 1).text, '탐구 수업');
    assert.equal(cell('T1', 4, 1).text, '야외 관찰');
    assert.equal(cell('T2', 1, 1).text, '안쪽 칸');
    const T1 = after.tables.find(t => t.name === 'T1');
    const props = JSON.parse(doc.getCellPropertiesByPath(0, 2, J([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }]), T1.cells[0].cellIdx));
    assert.equal(props.fillColor, '#eeeeee');
    assert.equal(cell('T1', 1, 0).text, '화학(김가온)', '다른 칸은 그대로');
});

test('합치기·나누기·너비, 안 되는 고치기는 오류(통째로 되돌림은 편집기 몫)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const doc = await open(false);
    const map = TP.docMap(doc, slotsOf(doc));
    TP.runPlan(doc, map, { ops: [{ table: 'T1', op: 'merge', row: 3, col: 2, row2: 3, col2: 3 }, { table: 'T1', op: 'width', col: 1, mm: 40 }] });
    let m = TP.docMap(doc, slotsOf(doc));
    assert.equal(m.tables[0].cells.find(k => k.row === 2 && k.col === 1).colSpan, 2);
    TP.runPlan(doc, m, { ops: [{ table: 'T1', op: 'split', row: 3, col: 2 }] });
    m = TP.docMap(doc, slotsOf(doc));
    assert.equal(m.tables[0].cells.find(k => k.row === 2 && k.col === 1).colSpan, 1);
    assert.throws(() => TP.runPlan(doc, m, { ops: [{ table: 'T1', op: 'delete_rows', from: 1, to: 3 }] }), /모두 지울 수는 없어요/);
    assert.throws(() => TP.runPlan(doc, m, { ops: [{ table: 'T9', op: 'add_rows' }] }), /T9 이 없어요/);
});

test('고치기 쉬운 말 (엔진 없이)', () => {
    assert.equal(TP.describe({ op: 'add_rows', after: 3, count: 2 }), '3줄 아래에 줄 2개 넣기');
    assert.equal(TP.describe({ op: 'merge', row: 1, col: 1, row2: 1, col2: 3 }), '1줄 1칸~1줄 3칸 합치기');
    assert.equal(TP.describe({ op: 'split', row: 2, col: 2, rows: 1, cols: 2 }), '2줄 2칸 1줄 × 2칸으로 나누기');
});

test('표 고치기가 60개를 넘어도 빠지지 않고, 빈 글이면 칸·줄을 비움 (12-22)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const doc = await open(false);
    const map = TP.docMap(doc, slotsOf(doc));
    const cell = map.entries.find(e => e.text === 'AI 실험'), last = map.entries.find(e => e.text === '끝 줄');
    const ops = Array.from({ length: 70 }, (_, i) => ({ table: 'T1', op: 'write', row: 3, col: 2, text: `글 ${i + 1}` }));
    TP.runPlan(doc, map, { items: [{ id: cell.id, text: '' }, { id: last.id, text: '' }], ops });
    const now = TP.docMap(doc, slotsOf(doc));
    const at = (r, c) => now.entries.find(e => e.table === 'T1' && e.row === r && e.col === c).text;
    assert.equal(at(2, 1), '글 70');
    assert.equal(at(1, 1), '');
    assert.ok(!now.entries.some(e => e.text === '끝 줄'));
});

async function fromMd(md) {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = 'import sys\nfrom desk import docwrite\nsys.stdout.buffer.write(docwrite.hwpx_bytes(sys.argv[1], title="t"))';
    const doc = new HwpDocument(new Uint8Array(execFileSync('python3', ['-c', py, md], { cwd: root, env: { ...process.env, PYTHONPATH: root } })));
    return { doc, reopen: b => new HwpDocument(b) };
}
const T0 = t => J([{ controlIndex: t.ctrl, cellIndex: 0, cellParaIndex: 0 }]);
const props = (doc, t) => JSON.parse(doc.getTablePropertiesByPath(t.sec, t.para, T0(t)));

test('채워서 한 쪽을 넘긴 표는 쪽을 넘어 나뉘게(한컴에서 아래가 안 잘림), 짧은 표는 그대로', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { doc, reopen } = await fromMd('교과협의록\n\n| 구분 | 내용 |\n|---|---|\n| 1. 안건 |  |\n| 2. 협의 |  |\n| 비고 |  |\n\n사이 줄\n\n| 이름 | 확인 |\n|---|---|\n| 김가온 |  |');
    const map = TP.docMap(doc, slotsOf(doc)), [t1, t2] = map.tables;
    for (const t of [t1, t2]) doc.setTablePropertiesByPath(t.sec, t.para, T0(t), J({ treatAsChar: true, pageBreak: 0 }));
    const r = TP.runPlan(doc, map, { items: map.entries.filter(e => e.table && e.row && e.col).map(e => ({ id: e.id, text: e.table === 'T1' ? '협의한 내용을 길게 적음 '.repeat(70) : '참석' })) });
    assert.equal(r.fitted, 1);
    assert.deepEqual([props(doc, t1).treatAsChar, props(doc, t1).pageBreak], [false, 2]);
    assert.deepEqual([props(doc, t2).treatAsChar, props(doc, t2).pageBreak], [true, 0]);
    const again = reopen(doc.exportHwp());
    const boxes = JSON.parse(again.getTableCellBboxesByPath(t1.sec, t1.para, T0(t1)));
    assert.ok(Math.max(...boxes.map(b => b.pageIndex)) > 0, '두 쪽에 걸침');
    assert.ok(Math.max(...boxes.map(b => b.y + b.h)) < JSON.parse(again.getPageInfo(0)).height, '저장하고 다시 열어도 종이 밖으로 안 나감');
});

test('일부만 빨간 줄을 통째로 바꾸면 많이 쓰던 모양으로, 빨간 낱말만 바꾸면 빨강 그대로', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { doc } = await fromMd('제목\n\n물리 과목은 역학을 배운다\n\n끝 줄');
    const map = TP.docMap(doc, slotsOf(doc)), e = map.entries.find(x => x.text.startsWith('물리'));
    const color = at => JSON.parse(doc.getCharPropertiesAt(e.sec, e.para, at)).textColor.toLowerCase();
    const base = color(5);
    doc.applyCharFormat(e.sec, e.para, 0, 2, J({ textColor: '#ff0000' }));
    TP.runPlan(doc, map, { items: [{ id: e.id, text: '화학 과목은 역학을 배운다' }] });
    assert.deepEqual([color(0), color(4)], ['#ff0000', base]);
    TP.runPlan(doc, map, { items: [{ id: e.id, text: '우리 학교는 여러 물질을 다룬다' }] });
    assert.deepEqual([0, 3, 9].map(color), [base, base, base]);
});
