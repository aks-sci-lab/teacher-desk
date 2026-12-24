// 길어진 표가 한컴에서 안 잘리고 제목이 표 위에 남는지 (12-24 3차 점검 B1·B4). 엔진 있는 시험은 RHWP_DIR 필요
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pageSlots } from '../web/js/hwp/core.js';
import { docMap, runPlan } from '../web/js/hwp/tableplan.js';
import { fitAt, shifted } from '../web/js/hwp/fitpages.js';

const dir = process.env.RHWP_DIR, skip = !dir && 'RHWP_DIR 없음';
const S = JSON.stringify, P = JSON.parse;
let HW;
async function engine() {
    if (HW) return HW;
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    return (HW = HwpDocument);
}
const mapOf = d => docMap(d, Array.from({ length: d.pageCount() }, (_, p) => pageSlots(d, p)).flat());
const line = (d, p) => { const n = d.getParagraphLength(0, p); return n ? d.getTextRange(0, p, 0, n) : ''; };
const LONG = '이하늘 활동을 길게 적습니다. ';

// '머리 / 협의록 제목+[글자처럼 표] / 꼬리글'
function titled(H, rows = 4) {
    const d = H.createEmpty(); d.createBlankDocument();
    d.insertText(0, 0, 0, '머리');
    d.splitParagraph(0, 0, 2); d.insertText(0, 1, 0, '협의록 제목');
    d.splitParagraph(0, 1, 6); d.insertText(0, 2, 0, '꼬리글');
    const t = P(d.createTableEx(S({ sectionIdx: 0, paraIdx: 1, charOffset: 6, rowCount: rows, colCount: 2, treatAsChar: true })));
    assert.equal(t.paraIdx, 1);
    for (let i = 0; i < rows * 2; i++) d.insertTextInCell(0, 1, t.controlIdx, i, 0, 0, `칸${i}`);
    return d;
}

test('떼어 낸 제목 아래 문단 번호만 밀림', () => {
    const m = [{ sec: 0, para: 3 }, { sec: 1, para: 0 }];
    assert.deepEqual([shifted(m, 0, 2), shifted(m, 0, 3), shifted(m, 0, 3, true), shifted(m, 0, 4), shifted(m, 2, 9)], [2, 3, 4, 5, 9]);
});

test('표 앞의 제목은 따로 문단으로 떼어 표 위에 두고, 아래 본문 글은 제자리에 (B1)', { skip }, async () => {
    const d = titled(await engine()), m = mapOf(d);
    const cell = m.entries.filter(e => e.table).pop(), tail = m.entries.find(e => e.text === '꼬리글');
    const r = runPlan(d, m, { items: [{ id: cell.id, text: LONG.repeat(260) }, { id: tail.id, text: '바뀐 꼬리글' }] });
    assert.equal(r.fitted, 1);
    assert.deepEqual([0, 1, 2, 3].map(p => line(d, p).trim()), ['머리', '협의록 제목', '', '바뀐 꼬리글']);
    assert.equal(P(d.getTableProperties(0, 2, 0)).treatAsChar, false);
    assert.deepEqual(r.keys.map(k => k.split('|').slice(0, 3).join('|')).sort(), ['c|0|2', 'p|0|3']);
    const re = new (await engine())(d.exportHwpx());
    assert.deepEqual([1, 3].map(p => line(re, p).trim()), ['협의록 제목', '바뀐 꼬리글']);
});

test('짧은 표와 제목은 건드리지 않음', { skip }, async () => {
    const d = titled(await engine()), m = mapOf(d);
    assert.equal(runPlan(d, m, { items: [{ id: m.entries.find(e => e.table).id, text: '짧게' }] }).fitted, 0);
    assert.equal(line(d, 1).trim(), '협의록 제목');
    assert.equal(P(d.getTableProperties(0, 1, 0)).treatAsChar, true);
});

test('손으로 붙여 길어진 표도 제목이 위에 남고 커서가 따라감', { skip }, async () => {
    const d = titled(await engine());
    d.insertTextInCell(0, 1, 0, 7, 0, 0, LONG.repeat(260));
    const pos = { sec: 0, para: 1, off: 0, cell: { pp: 1, path: [{ controlIndex: 0, cellIndex: 7, cellParaIndex: 0 }] } };
    assert.equal(fitAt(d, pos), 1);
    assert.deepEqual([pos.para, pos.cell.pp], [2, 2]);
    assert.ok(d.getCellParagraphLengthByPath(0, 2, S(pos.cell.path)) > 1000);
});

test('칸 안의 표가 한 쪽보다 길어도 끝까지 보임, 칸 안 제목도 표 위에 (B4)', { skip }, async () => {
    const H = await engine();
    for (const title of ['', '참석자 의견']) {
        const d = H.createEmpty(); d.createBlankDocument();
        const o = P(d.createTableEx(S({ sectionIdx: 0, paraIdx: 0, charOffset: 0, rowCount: 2, colCount: 1, treatAsChar: true })));
        const at = { controlIndex: o.controlIdx, cellIndex: 0, cellParaIndex: 0 };
        if (title) d.insertTextInCellByPath(0, o.paraIdx, S([at]), 0, title);
        const inner = P(d.createTableInCellByPath(0, o.paraIdx, S([at]), title.length, S({ rowCount: 2, colCount: 2, treatAsChar: true })));
        const m = mapOf(d), cells = m.entries.filter(e => e.path?.length === 2);
        assert.equal(cells.length, 4, S(inner));
        assert.equal(runPlan(d, m, { items: cells.map((e, i) => ({ id: e.id, text: `${LONG.repeat(90)}끝${i}` })) }).fitted, 2);
        let seen = '', out = 0;
        for (let p = 0; p < d.pageCount(); p++) {
            const { height } = P(d.getPageInfo(p));
            for (const r of P(d.getPageTextLayout(p)).runs) if (r.y + r.h > height) out++; else seen += r.text;
        }
        assert.equal(out, 0, '종이 밖으로 나간 글');
        for (let i = 0; i < 4; i++) assert.ok(seen.includes(`끝${i}`), `${title} ${i}번째 칸 끝`);
        if (title) {
            assert.equal(d.getTextInCellByPath(0, o.paraIdx, S([at]), 0, title.length), title);
            assert.equal(P(d.getTableDimensionsByPath(0, o.paraIdx, S([{ ...at, cellParaIndex: 1 }, { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }]))).rowCount, 2);
        }
    }
});
