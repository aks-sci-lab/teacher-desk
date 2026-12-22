// 고른 글의 파란 칸 자리 (2026-12-22 선생님 "세번 클릭해서 전체 선택하려고 하는데 이렇게 선택되") + 조판 부호(Ctrl+G,C)는 화면에만.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 가짜 글만 씀.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import * as C from '../web/js/hwp/caret.js';
import * as S from '../web/js/hwp/selection.js';

const dir = process.env.RHWP_DIR;
const J = JSON.stringify;
const cellPos = (off = 0, cp = 0) => ({ sec: 0, para: 3, off, cell: { pp: 3, path: [{ controlIndex: 0, cellIndex: 1, cellParaIndex: cp }] } });

// 글자 겹침 ☑ 하나 + ' 가나 다라 마' (글자 8, 그려진 조각은 9) 가 세 줄로 접힌 가운데 정렬 칸. 글자 너비 10
function fakeDoc() {
    const run = (text, charStart, x, y, more = {}) => ({ text, charStart, x, y, w: text.length * 10, h: 12, secIdx: 0, paraIdx: 0, parentParaIdx: 3,
        charX: Array.from({ length: text.length + 1 }, (_, i) => i * 10), cellPath: cellPos().cell.path, ...more });
    const runs = [run('☑', 0, 100, 10), run(' 가나 ', 1, 110, 10), run('다라 ', 5, 115, 30), run('마', 8, 125, 50),
        run('옆 칸', 0, 300, 10, { cellPath: [{ controlIndex: 0, cellIndex: 2, cellParaIndex: 0 }] }), run('본문', 0, 50, 90, { cellPath: undefined, paraIdx: 4 })];
    return {
        getPageTextLayout: () => J({ runs }),
        getCellParagraphLengthByPath: () => 8,
        getControlCodes: () => J([{ section: 0, para: 3, path: cellPos().cell.path, offset: 0 }]),
        getCursorRectByPath: () => J({ pageIndex: 0, x: 0, y: 0, height: 12 }),
        getSelectionRectsInCellByPath: () => { throw new Error('엔진 계산을 쓰면 안 됨'); },
    };
}
const short = r => r.map(b => [b.x, b.y, b.width]);

test('표 칸: 글자 겹침이 있어도 문단 전체가 줄마다 빠짐없이 칠해짐', () => {
    const doc = fakeDoc(), r = S.paraRange(doc, cellPos(3));
    assert.deepEqual(short(S.rects(doc, r.anchor, r.caret)), [[100, 10, 50], [115, 30, 30], [125, 50, 10]]);
});

test('표 칸: 일부만 고르면 그 글자만', () => {
    const doc = fakeDoc();
    assert.deepEqual(short(S.rects(doc, cellPos(2), cellPos(6))), [[130, 10, 20], [115, 30, 20]]);
    assert.deepEqual(short(S.rects(doc, cellPos(6), cellPos(2))), [[130, 10, 20], [115, 30, 20]], '거꾸로 끌어도 같음');
});

async function engine() {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const doc = HwpDocument.createEmpty();
    doc.createBlankDocument();
    doc.insertText(0, 0, 0, '김가온');
    const t = JSON.parse(doc.createTable(0, 0, 3, 2, 4));
    return { doc, pos: { sec: 0, para: t.paraIdx, off: 0, cell: { pp: t.paraIdx, path: [{ controlIndex: t.controlIdx, cellIndex: 0, cellParaIndex: 0 }] } } };
}

test('표 칸: Shift+Enter 로 나눈 줄도 정렬마다 줄 전체 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    for (const alignment of ['left', 'center', 'right', 'justify']) {
        const { doc, pos } = await engine();
        C.insert(doc, pos, '가정통신문\n학교\n\n공지 내역');
        doc.applyParaFormatInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), J({ alignment }));
        const r = S.paraRange(doc, pos), got = S.rects(doc, r.anchor, r.caret);
        const runs = JSON.parse(doc.getPageTextLayout(0)).runs.filter(x => x.cellPath?.[0].cellIndex === 0);
        assert.equal(got.length, 4, alignment);
        runs.forEach((x, i) => {
            assert.ok(Math.abs(got[i].x - x.x) < 0.2 && Math.abs(got[i].y - x.y) < 0.2, `${alignment} ${i}줄 자리`);
            if (x.text) assert.ok(Math.abs(got[i].width - x.w) < 0.2, `${alignment} ${i}줄 너비`);
        });
    }
});

test('조판 부호는 쪽 그림만 바뀌고 글자 자리·저장 파일은 그대로 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { doc, pos } = await engine();
    C.insert(doc, pos, '이하늘 학생');
    const svg = doc.renderPageSvg(0), lay = doc.getPageTextLayout(0), hwp = Buffer.from(doc.exportHwp()), hwpx = Buffer.from(doc.exportHwpx());
    doc.setShowControlCodes(true);
    assert.match(doc.renderPageSvg(0), />↵</);
    assert.equal(doc.getPageTextLayout(0), lay);
    assert.ok(hwp.equals(Buffer.from(doc.exportHwp())) && hwpx.equals(Buffer.from(doc.exportHwpx())));
    doc.setShowControlCodes(false);
    assert.equal(doc.renderPageSvg(0), svg);
});

// 저장한 hwpx 의 '@@' 자리에 글자 겹침(네모 속 ✔)을 끼워 다시 엶 (엔진에 겹침 넣기 함수가 없어서)
const PATCH = `import sys,zipfile
z=zipfile.ZipFile(sys.argv[1]);o=zipfile.ZipFile(sys.argv[2],'w')
P='<hp:charPr prIDRef="%s"/>'
C='</hp:t><hp:compose circleType="SHAPE_RECTANGLE" charSz="-3" composeType="SPREAD" charPrCnt="10" composeText="\u2714">'+P%0*2+P%4294967295*8+'</hp:compose><hp:t>'
for i in z.infolist():
    d=z.read(i)
    o.writestr(i,d.decode('utf-8').replace('@@',C).encode('utf-8') if 'section' in i.filename else d)
o.close()`;
async function withOverlap(doc) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hwpov-')), a = path.join(tmp, 'a.hwpx'), b = path.join(tmp, 'b.hwpx');
    try {
        fs.writeFileSync(a, doc.exportHwpx());
        execFileSync('python', ['-c', PATCH, a, b]);
        const { HwpDocument } = await import(path.join(dir, 'rhwp.js'));
        return new HwpDocument(new Uint8Array(fs.readFileSync(b)));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

test('글자 겹침이 든 문단: 누른 자리·커서·글이 들어가는 자리가 같음 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    for (const inCell of [true, false]) {
        const e = await engine();
        const at = inCell ? e.pos : { sec: 0, para: 0, off: 0, cell: null };
        C.insert(e.doc, at, '@@가나@@다라');
        const doc = await withOverlap(e.doc), len = C.paraLen(doc, at), text = S.readPara(doc, at);
        assert.ok(text.startsWith('가나다라'), text);
        for (let off = 0; off <= len; off++) {
            const p = { ...at, off }, r = C.rect(doc, p);
            assert.equal(C.hit(doc, r.pageIndex, r.x + 1, r.y + 5).off, off, `${off}번 커서 자리를 누르면 ${off}`);
            const snap = doc.saveSnapshot();
            C.insert(doc, p, 'X');
            const run = JSON.parse(doc.getPageTextLayout(0)).runs.find(x => x.text.includes('X'));
            assert.ok(Math.abs(run.x + run.charX[run.text.indexOf('X')] - r.x) < 1, `${off}번: 글이 커서 자리에 들어감`);
            doc.restoreSnapshot(snap);
        }
    }
});

test('글자 겹침이 든 줄로 ↑↓ 옮겨도 같은 가로 자리 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const e = await engine();
    C.insert(e.doc, e.pos, '가나다라\n@@마바사아');
    const doc = await withOverlap(e.doc), from = { ...e.pos, off: 2 };
    C.delRange(doc, C.insert(doc, from, 'X') && from, 1);   // 엔진이 저장한 파일은 열자마자 줄 정보가 없음 → 한 번 고쳐 줄을 다시 나눔
    const down = C.moveV(doc, from, 1).pos, up = C.moveV(doc, down, -1).pos;
    assert.ok(down.cell.path[0].cellIndex === 0 && down.off > 5, '같은 칸 둘째 줄');
    assert.ok(Math.abs(C.rect(doc, down).x - C.rect(doc, from).x) < 8);
    assert.equal(up.off, 2);
});
