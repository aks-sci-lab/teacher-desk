// 줄만 바꾼 칸(Shift+Enter)·다음 쪽으로 넘어간 표·손으로 줄을 많이 더한 표 (2026-12-24 3차 점검 A1·A2·B3). 가짜 자료만.
// 엔진 시험은 RHWP_DIR 이 있을 때만.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { groupLines, paraEdits } from '../web/js/hwp/paralines.js';
import { guardBoxes } from '../web/js/hwp/cellboxes.js';
import { diff, pageSlots, writeSlot } from '../web/js/hwp/core.js';
import { docMap, runPlan } from '../web/js/hwp/tableplan.js';
import { deletedText } from '../web/js/hwp/docguard.js';
import { insert } from '../web/js/hwp/rowcol.js';

const J = JSON.stringify;
const apply = (old, lines) => paraEdits(old, lines, diff).reduce((t, e) => { const c = [...t]; c.splice(e.off, e.del, ...e.ins); return c.join(''); }, old);

test('새 줄을 옛 문단의 줄 수대로 묶음', () => {
    assert.deepEqual(groupLines(['가', '나\n다', '라'], ['1', '2', '3', '4']), [['1'], ['2', '3'], ['4']]);
    assert.deepEqual(groupLines(['가', '나\n다', '라'], ['1', '2']), [['1'], ['2']]);
    assert.deepEqual(groupLines(['가\n나'], ['1', '2', '3', '4']), [['1', '2'], ['3'], ['4']]);
    assert.deepEqual(groupLines(['가'], ['']), [['']]);
});

test('문단 안에서는 줄마다 고치고 줄 바꿈은 안 건드림', () => {
    assert.equal(apply('년 월 일\n작성자 : (인)', ['2026년 12월 24일', '작성자 : 박하람 (인)']), '2026년 12월 24일\n작성자 : 박하람 (인)');
    assert.equal(apply('😀가\n나\n다', ['😀라', '마']), '😀라\n마');
    assert.ok(paraEdits('가\n나', ['다', '라'], diff).every(e => !e.ins.includes('\n')));
});

const dir = process.env.RHWP_DIR, skip = !dir && 'RHWP_DIR 없음';
let Doc = null;
async function open(md, edit = '') {   // edit: 만든 hwpx 의 section0.xml(글자열 x) 을 고치는 파이썬 한 줄
    if (!Doc) {
        const m = await import(path.join(dir, 'rhwp.js'));
        globalThis.measureTextWidth = (f, t) => 10 * t.length;
        await m.default({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
        Doc = guardBoxes(m.HwpDocument);
    }
    const py = `
import io, sys, zipfile
from desk import docwrite
src = zipfile.ZipFile(io.BytesIO(docwrite.hwpx_bytes(sys.argv[1])))
out = io.BytesIO()
z = zipfile.ZipFile(out, "w")
for n in src.namelist():
    b = src.read(n)
    if n.endswith("section0.xml"):
        x = b.decode("utf-8")
        ${edit || 'pass'}
        b = x.encode("utf-8")
    z.writestr(src.getinfo(n), b)
z.close()
sys.stdout.buffer.write(out.getvalue())`;
    return new Doc(new Uint8Array(execFileSync('python3', ['-c', py, md], { cwd: path.resolve(import.meta.dirname, '..'), maxBuffer: 1e8 })));
}
const mapOf = doc => docMap(doc, Array.from({ length: doc.pageCount() }, (_, p) => pageSlots(doc, p)).flat());

test("줄만 바꾼 칸에 날짜·서명을 넣어도 아래 줄이 안 밀림", { skip }, async () => {
    const doc = await open('보고\n\n| 구분 | 확인 |\n|---|---|\n| 가 | 년 월 일@@작성자 : (인) |', 'x = x.replace("@@", "<hp:lineBreak/>")');
    const e = mapOf(doc).entries.find(x => /작성자/.test(x.text));
    assert.equal(e.text, '년 월 일\n작성자 : (인)');
    const n = () => doc.getCellParagraphCountByPath(e.sec, e.para, J(e.path));
    assert.equal(n(), 1);
    const put = text => { const m = mapOf(doc); runPlan(doc, m, { items: [{ id: m.entries.find(x => x.key === e.key).id, text }] }); return mapOf(doc).entries.find(x => x.key === e.key).text; };
    for (const [text, paras] of [['2026년 12월 24일\n작성자 : 박하람 (인)', 1], ['2026년 12월 24일\n작성자 : 박하람 (인)\n\n가온고등학교장 귀하', 3], ['날짜\n작성자 : 정나래 (인)\n끝', 2], ['한 줄', 1]]) {
        assert.equal(put(text), text);
        assert.equal(n(), paras);
    }
});

test('본문 문단의 줄 바꿈도 그대로', { skip }, async () => {
    const doc = await open('첫 줄@@둘째 줄', 'x = x.replace("@@", "<hp:lineBreak/>")');
    const s = pageSlots(doc, 0).find(x => /둘째/.test(x.text)), n = doc.getParagraphCount(0);
    writeSlot(doc, s, '첫 줄\n고친 줄');
    assert.equal(doc.getParagraphCount(0), n);
    assert.equal(doc.getTextRange(0, s.para, 0, doc.getParagraphLength(0, s.para)), '첫 줄\n고친 줄');
});

const LONG = `긴 표\n\n| 가 | 나 | 다 |\n|---|---|---|\n${Array.from({ length: 70 }, (_, i) => `| 가${i} | 나${i} | 다${i} |`).join('\n')}`;
const boxes = (doc, t) => [JSON.parse(doc.getTableCellBboxesByPath(t.sec, t.para, J([{ controlIndex: t.ctrl, cellIndex: 0, cellParaIndex: 0 }]))), JSON.parse(doc.getTableCellBboxes(t.sec, t.para, t.ctrl, 0))]
    .map(l => l.map(k => `${k.pageIndex}:${k.cellIdx}:${k.row}:${k.col}`).join(' '));

test('다음 쪽으로 넘어간 줄도 칸 지도에 있고, 그 줄에 넣고 지키기', { skip }, async () => {
    const doc = await open(LONG), m = mapOf(doc), t = m.tables[0];
    assert.ok(doc.pageCount() > 1);
    assert.equal(t.cells.length, 213);
    assert.ok(t.cells.every(k => k.row === 0 || k.text === `${'가나다'[k.col]}${k.row - 1}`));
    const [a, b] = boxes(doc, t);
    assert.equal(a, b);   // 편집기의 칸 블록·커서가 쓰는 번호도
    assert.match(deletedText(m, { table: 'T1', op: 'delete_rows', from: 65, to: 66 }), /가63.*다64/);
    runPlan(doc, m, { items: m.entries.filter(e => e.table).map(e => ({ id: e.id, text: `새 ${e.row}-${e.col}` })) });
    assert.ok(mapOf(doc).tables[0].cells.every(k => k.text === `새 ${k.row}-${k.col}`));
});

test("'글자처럼 취급' 표에 줄을 손으로 많이 더하면 다음 쪽으로 나뉘게, 조금 더하면 그대로", { skip }, async () => {
    const doc = await open('표\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |'), t = mapOf(doc).tables[0];
    const at = J([{ controlIndex: t.ctrl, cellIndex: 0, cellParaIndex: 0 }]), props = () => JSON.parse(doc.getTablePropertiesByPath(t.sec, t.para, at));
    doc.setTablePropertiesByPath(t.sec, t.para, at, J({ treatAsChar: true, pageBreak: 0 }));
    const add = n => insert(doc, { table: `${t.sec}|${t.para}|${t.ctrl}`, r1: 1, r2: 1, c1: 0, c2: 0 }, 'below', n);
    add(2);
    assert.equal(props().treatAsChar, true);
    for (let i = 0; i < 9; i++) add(10);
    assert.equal(props().treatAsChar, false);
    assert.equal(props().pageBreak, 2);
});
