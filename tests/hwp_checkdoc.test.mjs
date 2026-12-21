// '한컴 확인용 파일' 만들기 (web/js/hwp/checkdoc.js, E1 2026-12-14) — 가짜 글·이름(김가온·이하늘)만 씀.
// 엔진 시험이라 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_checkdoc.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildCheckDoc } from '../web/js/hwp/checkdoc.js';
import { fileEven } from '../web/js/hwp/tablecheck.js';
import { exportChecked } from '../web/js/hwp/exportcheck.js';
import { PIC } from '../web/js/hwp/core.js';
import { readPage } from '../web/js/hwp/pageops.js';

const dir = process.env.RHWP_DIR;

// 라이브러리 없이 빨간 PNG (화면에서는 canvas 로 만듦)
function png(w, h) {
    const tbl = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = tbl[(c ^ x) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const chunk = (t, d) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
        const td = Buffer.concat([Buffer.from(t), d]);
        const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
        return Buffer.concat([len, td, c]);
    };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(w).fill([220, 40, 40]).flat())]);
    return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]));
}

test('확인용 문서: 글자 모양·표(합친 칸 줄·칸 넣기·나누기 포함)·그림·2쪽이 들어가고, hwp·hwpx 로 저장해 다시 열어도 그대로 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const doc = HwpDocument.createEmpty();
    doc.createBlankDocument();
    const r = buildCheckDoc(doc, { bytes: png(40, 30), ext: 'png', w: 40, h: 30 }, '12-14 10:00');
    assert.equal(r.pages, 2);
    const title = JSON.parse(doc.getCharPropertiesAt(0, 0, 1));
    assert.equal(title.bold, true);
    assert.equal(title.fontSize, 1600);
    const body = JSON.parse(doc.getCharPropertiesAt(0, 1, 3));
    assert.equal(body.bold, false, '제목 아래 줄은 보통 글자');
    assert.notEqual(body.fontSize, 1600);
    const [a, b] = r.tables;
    const grid = t => JSON.parse(doc.getTableCellBboxes(0, t.para, t.ctrl, 0));
    assert.equal(grid(a).length, 16, '3×3 에 줄·칸 하나씩 → 4×4');
    assert.ok(fileEven(doc, 0, a.para, a.ctrl));
    assert.equal(grid(b).find(k => k.row === 0 && k.col === 0).rowSpan, 2, '세 줄 합친 칸에서 한 줄 지움');
    assert.ok(fileEven(doc, 0, b.para, b.ctrl));
    const [, , c, d] = r.tables;   // K4 ⑧: 합친 칸 표에 줄·칸 넣고 나눔
    assert.equal(grid(c).find(k => k.row === 0 && k.col === 0).rowSpan, 3, '아래로 합친 칸 안에 줄을 넣으면 세 줄');
    assert.equal(grid(c).find(k => k.row === 0 && k.col === 1).colSpan, 3, '옆으로 합친 칸 안에 칸을 넣으면 세 칸');
    assert.equal(Math.max(...grid(c).map(k => k.row + k.rowSpan)), 4, '다섯 줄 중 마지막 줄을 나눠 위 표는 네 줄');
    assert.equal(Math.max(...grid(d).map(k => k.row + k.rowSpan)), 1, '아래 표는 한 줄');
    assert.ok(fileEven(doc, 0, c.para, c.ctrl) && fileEven(doc, 0, d.para, d.ctrl));
    const pics = PIC.listOnPage(doc, 0);
    assert.equal(pics.length, 1, '그림은 1쪽에 하나');
    assert.equal(pics[0].para, r.picPara, '그림이 ④ 줄에 붙어 있음 (뒤 문단으로 딸려 가지 않음)');
    for (const ext of ['hwp', 'hwpx']) {
        const out = exportChecked(doc, ext);
        assert.equal(out.loss?.count ?? 0, 0, `${ext} 저장에서 빠진 것 없음`);
        const back = new HwpDocument(out.bytes);
        assert.equal(back.pageCount(), 2, `${ext} 다시 열어도 2쪽`);
        assert.equal(PIC.listOnPage(back, 0).length, 1, `${ext} 다시 열어도 1쪽에 그림`);
        assert.ok(fileEven(back, 0, c.para, c.ctrl) && fileEven(back, 0, d.para, d.ctrl), `${ext} 다시 열어도 ⑧ 두 표 너비가 줄마다 같음`);
        assert.equal(JSON.parse(back.getTableCellBboxes(0, c.para, c.ctrl, 0)).find(k => k.row === 0 && k.col === 1).colSpan, 3, `${ext} ⑧ 합친 칸 세 칸`);
        const e = r.tables[4], cellAt = (rr, cc) => JSON.parse(back.getTableCellBboxes(0, e.para, e.ctrl, 0)).find(k => k.row === rr && k.col === cc).cellIdx;   // K4b ⑨
        assert.deepEqual([[0, 3], [3, 0], [3, 3]].map(([rr, cc]) => back.getTextInCell(0, e.para, e.ctrl, cellAt(rr, cc), 0, 0, 20)), ['6', '12', '45'], `${ext} ⑨ 블록 합계`);
        assert.equal(JSON.parse(back.getCellProperties(0, e.para, e.ctrl, cellAt(0, 0))).borderTop.width, 7, `${ext} ⑨ 바깥 굵은 선`);
        assert.equal(JSON.parse(back.getTableProperties(0, e.para, e.ctrl)).repeatHeader, true, `${ext} ⑨ 제목 줄 반복`);
        back.insertTextInCell(0, e.para, e.ctrl, cellAt(0, 0), 0, 0, '1');
        assert.ok(JSON.parse(back.recalculateTableFormulas(0, e.para, e.ctrl, cellAt(0, 0), true)).changed.length >= 3, `${ext} ⑨ 다시 열어도 계산식`);
        const pg = readPage(back, 0, 0);   // G1(K3): 가로 용지·머리말·꼬리말·쪽 번호
        assert.equal(pg.paper.landscape, true, `${ext} 가로 용지`);
        assert.equal(pg.head.text, '한컴 확인용 문서 — 머리말', `${ext} 머리말`);
        assert.equal(pg.head.align, 'center', `${ext} 머리말 가운데`);
        assert.equal(pg.foot.align, 'right', `${ext} 꼬리말 오른쪽`);
        assert.deepEqual(pg.num, { pos: 5, fmt: 0, dash: true, start: 0 }, `${ext} 쪽 번호 아래 가운데 - 1 -`);
    }
});
