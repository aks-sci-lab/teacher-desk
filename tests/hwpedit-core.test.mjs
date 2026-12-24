// 0.6.44 한글 편집기 핵심(web/js/hwp/core.js) 시험.
// 글 바꾸기 계산(diff)은 늘 시험. rhwp 엔진으로 실제 문서를 고치는 시험은 RHWP_DIR(@rhwp/core 를 푼 폴더, core.js RHWP_VERSION 과 같은 판)이 있을 때만
// (28MB 엔진을 저장소에 넣지 않으려고). 예: RHWP_DIR=/tmp/rp/core node --test tests/hwpedit-core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { diff, pageSlots, readSlot, writeSlot, TABLE, PIC, HU_PER_CM, applyChar, charProps } from '../web/js/hwp/core.js';
import { composeStyleCss } from '../web/js/hwp/caret.js';
import * as C from '../web/js/hwp/caret.js';
import { withPast } from '../web/js/hwp/inline.js';
import * as CB from '../web/js/hwp/cellblock.js';
import * as RC from '../web/js/hwp/rowcol.js';
import * as TX from '../web/js/hwp/textops.js';

test('diff 는 같은 앞뒤를 남기고 가운데만 바꿈', () => {
    assert.deepEqual(diff('2026년 9 월 22 일', '2026년 12 월 1 일'), { off: 6, del: 6, ins: '12 월 1' });
    assert.deepEqual(diff('', '새 글'), { off: 0, del: 0, ins: '새 글' });
    assert.deepEqual(diff('같음', '같음'), { off: 2, del: 0, ins: '' });
    assert.deepEqual(diff('가😀나', '가나'), { off: 1, del: 1, ins: '' });   // 글자(유니코드) 단위
});

test('0.6.84 composeStyleCss 는 rhwp fontFamily 와 커서 옆 SVG 실제 글꼴·굵기·크기·색을 일치시킴', () => {
    const cssFromCp = composeStyleCss({
        left: '120px', top: '40px', height: 22,
        cp: { fontFamily: 'HY헤드라인M', fontSize: 1500, bold: true, textColor: '#1f4e79' },
    });
    assert.match(cssFromCp, /font-family:"HY헤드라인M"/);
    assert.match(cssFromCp, /font-weight:700/);
    assert.match(cssFromCp, /font-size:20px/);
    assert.match(cssFromCp, /color:#1f4e79/);

    const cssFromSvg = composeStyleCss({
        left: '120px', top: '40px', height: 22,
        cp: { fontFamily: '함초롬바탕', bold: false },
        svgSample: { fontFamily: '"휴먼엑스포", sans-serif', fontWeight: '800', fontSize: '19.5px', fill: '#000000' },
    });
    assert.match(cssFromSvg, /font-family:"휴먼엑스포", sans-serif/);
    assert.match(cssFromSvg, /font-weight:800/);
    assert.match(cssFromSvg, /font-size:19\.5px/);
    assert.match(cssFromSvg, /color:#000000/);
});

const dir = process.env.RHWP_DIR;
test('rhwp 로 hwpx 서식 칸 고치기·표·저장 뒤 다시 열기', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    // 가짜 서식: 이 저장소의 hwpx 만들기로 표 없는 문서 → 표는 rhwp 로 만들어 씀
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('회의록\\n작성자:', title='회의록'))";
    const bytes = execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') });
    const doc = new HwpDocument(new Uint8Array(bytes));
    let slots = pageSlots(doc, 0);
    const title = slots.find(s => s.kind === 'para' && s.text.includes('회의록'));
    assert.ok(title, '제목 문단');
    writeSlot(doc, title, '과학과 회의록');
    applyChar(doc, title, { bold: true });
    assert.equal(charProps(doc, title).bold, true);
    TABLE.newTable(doc, title, 2, 2);
    slots = pageSlots(doc, 0);
    const cell = slots.find(s => s.kind === 'cell');
    assert.ok(cell, '새 표 칸');
    writeSlot(doc, cell, '첫 줄\n둘째 줄');
    assert.equal(readSlot(doc, pageSlots(doc, 0).find(s => s.key === cell.key)), '첫 줄\n둘째 줄');
    const b = { table: cell.table, r1: cell.row, c1: cell.col, r2: cell.row, c2: cell.col, ar: cell.row, ac: cell.col };
    RC.insert(doc, b, 'below');
    RC.insert(doc, b, 'right');
    const again = new HwpDocument(doc.exportHwpx());
    const texts = pageSlots(again, 0).map(s => s.text);
    assert.ok(texts.includes('과학과 회의록'));
    assert.ok(texts.includes('첫 줄\n둘째 줄'));
});

test('0.6.91 PIC.fit 은 가로세로 비율을 지키고 너무 작은 크기는 막음', () => {
    assert.deepEqual(PIC.fit(400, 200, 8 * HU_PER_CM), { width: 8 * HU_PER_CM, height: 4 * HU_PER_CM });
    assert.equal(PIC.fit(10, 1000, 100).width, HU_PER_CM / 2);
    assert.throws(() => PIC.fit(0, 10, 1000), /크기/);
    assert.equal(PIC.cellMaxWidth({ kind: 'para' }), null);
    assert.ok(PIC.cellMaxWidth({ kind: 'cell', cellBox: { w: 200 } }) < 200 * 75);
});

test('0.6.91 rhwp 로 본문 줄·표 칸에 사진 넣고 hwpx 로 저장해 다시 열기', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('회의록\\n작성자:', title='회의록'))";
    const bytes = execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') });
    const doc = new HwpDocument(new Uint8Array(bytes));
    const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64'));
    let slots = pageSlots(doc, 0);
    const para = slots.find(s => s.kind === 'para' && s.text.includes('작성자'));
    const r = PIC.insert(doc, para, png, 'png', 10, 10, 6 * HU_PER_CM, '본문 사진');
    const pp = JSON.parse(doc.getPictureProperties(para.sec, r.paraIdx, r.controlIdx));
    assert.equal(pp.treatAsChar, true, '본문 사진은 글자처럼 그 줄에 붙음');
    assert.equal(pp.width, 6 * HU_PER_CM);
    TABLE.newTable(doc, slots.find(s => s.kind === 'para' && s.text.includes('회의록')), 2, 2);
    const cell = pageSlots(doc, 0).find(s => s.kind === 'cell');
    PIC.insert(doc, cell, png, 'png', 10, 10, 30 * HU_PER_CM, '칸 사진');   // 칸보다 크게 달라 해도 칸 안으로 줄어듦
    assert.throws(() => PIC.insert(doc, { kind: 'frame' }, png, 'png', 10, 10, 1000), /넣을 수 없/);
    assert.throws(() => PIC.insert(doc, para, new Uint8Array(0), 'png', 10, 10, 1000), /비어/);
    const out = doc.exportHwpx();
    const again = new HwpDocument(out);
    assert.ok(again.pageCount() >= 1);
    const names = execFileSync('python', ['-c', "import sys,zipfile,io; print('\\n'.join(zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).namelist()))"], { input: Buffer.from(out) }).toString();
    assert.equal((names.match(/BinData\/image\d+\.png/g) || []).length, 2, '사진 두 장이 파일 안에 들어감');
});

test('0.6.91 PIC.insertAt 은 커서 자리(줄 가운데·표 칸)에 사진을 넣고 새 커서 자리를 돌려 줌', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('회의록\\\\n작성자: 홍길동', title='회의록'))";
    const bytes = execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') });
    const doc = new HwpDocument(new Uint8Array(bytes));
    const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64'));
    const para = pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('작성자'));
    const before = doc.getParagraphLength(para.sec, para.para);
    const np = PIC.insertAt(doc, { sec: para.sec, para: para.para, off: 4, cell: null }, png, 'png', 10, 10, 3 * HU_PER_CM, '붙임');
    assert.equal(np.off, 4, '글자 자리 번호는 그대로');
    assert.equal(doc.getParagraphLength(para.sec, para.para), before, '글 길이는 그림을 세지 않음');
    TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('회의록')), 2, 2);
    const cell = pageSlots(doc, 0).find(s => s.kind === 'cell');
    const pos = { sec: cell.sec, para: cell.para, off: 0, cell: { pp: cell.para, path: cell.path } };
    assert.deepEqual(PIC.insertAt(doc, pos, png, 'png', 10, 10, 30 * HU_PER_CM, '칸', cell.cellBox.w), withPast(pos, 1), '넣은 그림 바로 뒤');
    assert.throws(() => PIC.insertAt(doc, null, png, 'png', 10, 10, 1000), /자리/);
    const out = new HwpDocument(doc.exportHwpx());
    assert.ok(out.pageCount() >= 1);
});

test('0.6.96 PIC.listOnPage·move·resize·setInline·remove 단위 검증 (엔진 없이)', () => {
    const calls = [];
    const fakeDoc = {
        getPageControlLayout: () => JSON.stringify({
            controls: [
                { type: 'table', x: 10, y: 10, w: 300, h: 100 },
                { type: 'image', x: 50, y: 80, w: 100, h: 60, secIdx: 0, paraIdx: 1, controlIdx: 0 },
                { type: 'image', x: 120, y: 200, w: 80, h: 40, secIdx: 0, paraIdx: 0, parentParaIdx: 2, controlIdx: 0, cellPath: [{ tableControlIndex: 0, row: 0, col: 0, cellParaIndex: 0 }] },
            ],
        }),
        getPictureProperties: () => JSON.stringify({ treatAsChar: true, horzOffset: 0, vertOffset: 0 }),
        getCellPicturePropertiesByPath: () => JSON.stringify({ treatAsChar: false, horzOffset: 750, vertOffset: 300 }),
        setPictureProperties: (s, p, c, j) => { calls.push(['setPic', s, p, c, JSON.parse(j)]); return JSON.stringify({ ok: true }); },
        setCellPicturePropertiesByPath: (s, pp, cp, c, j) => { calls.push(['setCellPic', s, pp, JSON.parse(cp), c, JSON.parse(j)]); return JSON.stringify({ ok: true }); },
        deletePictureControl: (s, p, c) => { calls.push(['delPic', s, p, c]); return JSON.stringify({ ok: true }); },
        deleteCellPictureControlByPath: (s, pp, cp, c) => { calls.push(['delCellPic', s, pp, JSON.parse(cp), c]); return JSON.stringify({ ok: true }); },
    };
    const pics = PIC.listOnPage(fakeDoc, 0);
    assert.equal(pics.length, 2);
    assert.equal(pics[0].inCell, false);
    assert.equal(pics[1].inCell, true);

    assert.equal(PIC.move(fakeDoc, pics[0], 0.1, 0.2, { width: 794, height: 1123 }), null, '아주 작은 이동은 무시');
    PIC.move(fakeDoc, pics[0], 40, 30, { width: 794, height: 1123 });
    assert.equal(calls.at(-1)[0], 'setPic');
    assert.equal(calls.at(-1)[4].treatAsChar, false);
    assert.equal(calls.at(-1)[4].horzRelTo, 'Paper');
    assert.equal(calls.at(-1)[4].horzOffset, Math.round(90 * 75));
    assert.equal(calls.at(-1)[4].vertOffset, Math.round(110 * 75));

    PIC.move(fakeDoc, pics[1], 10, 20, { width: 794, height: 1123 });
    assert.equal(calls.at(-1)[0], 'setCellPic');
    assert.equal(calls.at(-1)[5].horzOffset, 750 + 10 * 75);
    assert.equal(calls.at(-1)[5].vertOffset, 300 + 20 * 75);

    PIC.resize(fakeDoc, pics[0], 200, 120);
    assert.equal(calls.at(-1)[4].width, 200 * 75);
    assert.equal(calls.at(-1)[4].height, 120 * 75);

    PIC.setInline(fakeDoc, pics[0], true);
    assert.equal(calls.at(-1)[4].treatAsChar, true);

    PIC.remove(fakeDoc, pics[0]);
    assert.equal(calls.at(-1)[0], 'delPic');
    PIC.remove(fakeDoc, pics[1]);
    assert.equal(calls.at(-1)[0], 'delCellPic');
});

test('0.6.96 rhwp 로 본문·표 칸 그림 이동·크기 조절·글자처럼 전환·삭제 및 저장 유지', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('회의록\\n작성자:', title='회의록'))";
    const bytes = execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') });
    const doc = new HwpDocument(new Uint8Array(bytes));
    const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64'));
    const info = JSON.parse(doc.getPageInfo(0));

    // 본문 그림 넣기 + 표 칸 그림 넣기
    const slots = pageSlots(doc, 0);
    const para = slots.find(s => s.kind === 'para' && s.text.includes('작성자'));
    PIC.insert(doc, para, png, 'png', 10, 10, 4 * HU_PER_CM, '본문');
    TABLE.newTable(doc, slots.find(s => s.kind === 'para' && s.text.includes('회의록')), 2, 2);
    const cell = pageSlots(doc, 0).find(s => s.kind === 'cell');
    PIC.insert(doc, cell, png, 'png', 10, 10, 2 * HU_PER_CM, '칸');

    const before = PIC.listOnPage(doc, 0);
    assert.equal(before.length, 2);
    const bodyPic = before.find(p => !p.inCell);
    const cellPic = before.find(p => p.inCell);
    assert.ok(bodyPic && cellPic);

    // 1) 본문 그림 이동 → 자유 배치 + 정확히 이동
    PIC.move(doc, bodyPic, 80, 60, info);
    const movedBody = PIC.listOnPage(doc, 0).find(p => !p.inCell);
    assert.ok(Math.abs(movedBody.x - (bodyPic.x + 80)) < 1.5, '본문 그림 X 이동');
    assert.ok(Math.abs(movedBody.y - (bodyPic.y + 60)) < 1.5, '본문 그림 Y 이동');
    assert.equal(PIC.props(doc, movedBody).treatAsChar, false);

    // 2) 본문 그림 크기 조절
    PIC.resize(doc, movedBody, 160, 120);
    const resizedBody = PIC.listOnPage(doc, 0).find(p => !p.inCell);
    assert.ok(Math.abs(resizedBody.w - 160) < 1.5, '본문 그림 너비 조절');
    assert.ok(Math.abs(resizedBody.h - 120) < 1.5, '본문 그림 높이 조절');

    // 3) 표 칸 그림 이동
    PIC.move(doc, cellPic, 16, 12, info);
    const movedCell = PIC.listOnPage(doc, 0).find(p => p.inCell);
    assert.ok(movedCell.x > cellPic.x + 10, '표 칸 그림 X 이동');
    assert.ok(movedCell.y > cellPic.y + 8, '표 칸 그림 Y 이동');

    // 4) hwpx 저장 뒤 다시 열어도 이동·크기 그대로 유지
    const reopened = new HwpDocument(doc.exportHwpx());
    const afterSave = PIC.listOnPage(reopened, 0).find(p => !p.inCell);
    assert.ok(Math.abs(afterSave.x - resizedBody.x) < 1.5, '저장 후 X 유지');
    assert.ok(Math.abs(afterSave.y - resizedBody.y) < 1.5, '저장 후 Y 유지');
    assert.ok(Math.abs(afterSave.w - 160) < 1.5, '저장 후 너비 유지');

    // 5) 글자처럼 되돌리기 + 삭제
    PIC.setInline(doc, resizedBody, true);
    assert.equal(PIC.props(doc, resizedBody).treatAsChar, true);
    for (const p of PIC.listOnPage(doc, 0)) PIC.remove(doc, p);
    assert.equal(PIC.listOnPage(doc, 0).length, 0, '그림 모두 삭제');
});


test('0.6.101 PIC.floatProps 는 글 앞으로(글 뒤 그림만 그대로), 글자처럼 되돌리면 처음 어울림으로 (엔진 없이)', () => {
    const calls = [];
    let wrap = 'Square';
    const fakeDoc = {
        getPictureProperties: () => JSON.stringify({ treatAsChar: false, textWrap: wrap }),
        setPictureProperties: (s, p, c, j) => { calls.push(JSON.parse(j)); return JSON.stringify({ ok: true }); },
    };
    const pic = { sec: 0, para: 1, ctrl: 0, x: 10, y: 20, w: 50, h: 50, inCell: false };
    assert.equal(PIC.floatProps(fakeDoc, pic, 10, 20).textWrap, 'InFrontOfText');
    wrap = 'BehindText';
    assert.equal(PIC.floatProps(fakeDoc, pic, 10, 20).textWrap, 'BehindText', '배경 그림은 글 뒤 그대로');
    PIC.setInline(fakeDoc, pic, true);
    assert.deepEqual(calls.at(-1), { treatAsChar: true, textWrap: 'Square' });
    assert.deepEqual(PIC.clampToPage({ w: 100, h: 100 }, -30, 2000, { width: 794, height: 1123 }), { x: 0, y: 1023 });
});

test('0.6.101 표 칸 그림을 꺼낼 본문 줄이 그 쪽에 없으면 되돌리고 칸 안에 둠 (엔진 없이)', () => {
    const calls = [];
    const path0 = [{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }];
    const fakeDoc = {   // 꺼내도 그 쪽 그림 목록이 그대로 = 그림이 다른 쪽으로 가 버린 경우
        getPageControlLayout: () => JSON.stringify({ controls: [{ type: 'image', x: 120, y: 200, w: 80, h: 40, secIdx: 0, paraIdx: 2, parentParaIdx: 2, controlIdx: 0, cellPath: path0 }] }),
        getPictureProperties: () => JSON.stringify({ textWrap: 'Square' }),
        getCellPicturePropertiesByPath: () => JSON.stringify({ horzOffset: 0, vertOffset: 0 }),
        setPictureProperties: () => { calls.push('setPic'); return '{"ok":true}'; },
        setCellPicturePropertiesByPath: () => { calls.push('setCellPic'); return '{"ok":true}'; },
        relocateFloatingPicture: (...a) => { calls.push(['relocate', a[5]]); return JSON.stringify({ ok: true, sec: 0, paraIdx: a[5], controlIdx: 0, cellPath: [] }); },
        saveSnapshot: () => { calls.push('save'); return 7; },
        restoreSnapshot: id => { calls.push(['restore', id]); return '{"ok":true}'; },
        discardSnapshot: () => calls.push('discard'),
    };
    const pic = PIC.listOnPage(fakeDoc, 0)[0];
    const slots = [
        { kind: 'cell', sec: 0, para: 2, path: path0, cellBox: { x: 110, y: 190, w: 200, h: 60 } },
        { kind: 'para', sec: 0, para: 9, y1: 700, y2: 720 },
    ];
    const r = PIC.move(fakeDoc, pic, 0, 500, { width: 794, height: 1123 }, slots);
    assert.deepEqual(calls.filter(c => Array.isArray(c) && c[0] === 'relocate'), [['relocate', 9]]);
    assert.ok(calls.some(c => Array.isArray(c) && c[0] === 'restore'), '꺼내기 되돌림');
    assert.equal(r.where, 'cell', '칸 안에 남음');
    assert.equal(calls.at(-1), 'setCellPic');
});

test('0.6.101 rhwp 로 그림을 놓은 자리 그대로: 본문 아무 곳, 표 칸 안·다른 칸·칸 밖(쪽 위로 꺼냄)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const lines = Array.from({ length: 8 }, (_, i) => `${i + 1}번째 줄 ` + '가나다라마바사 '.repeat(6)).join('\\n');
    const py = `import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('회의록\\n${lines}', title='회의록'))`;
    const bytes = execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') });
    const doc = new HwpDocument(new Uint8Array(bytes));
    const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64'));
    const info = JSON.parse(doc.getPageInfo(0));
    const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1, `${msg}: ${a} ≠ ${b}`);

    // 붙여넣기처럼 본문 줄 가운데에 글자처럼 넣고, 표 칸에도 하나
    const para = pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.startsWith('5번째'));
    PIC.insertAt(doc, { sec: para.sec, para: para.para, off: 3, cell: null }, png, 'png', 10, 10, 4 * HU_PER_CM, '본문');
    TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('회의록')), 2, 2);
    const cell = pageSlots(doc, 0).find(s => s.kind === 'cell');
    PIC.insertAt(doc, { sec: cell.sec, para: cell.para, off: 0, cell: { pp: cell.para, path: cell.path } }, png, 'png', 10, 10, 2 * HU_PER_CM, '칸', cell.cellBox.w);
    const byKey = k => PIC.listOnPage(doc, 0).find(p => p.key === k);

    // 1) 본문 그림: 위·아래·왼쪽·오른쪽 어디로 끌어도 놓은 자리 그대로 (붙어 있는 줄과 상관없이)
    let body = PIC.listOnPage(doc, 0).find(p => !p.inCell);
    for (const [dx, dy] of [[0, -300], [320, 520], [-120, -90], [-150, 40]]) {
        const want = { x: body.x + dx, y: body.y + dy };
        const r = PIC.move(doc, body, dx, dy, info);
        assert.equal(r.where, 'page');
        body = byKey(r.picKey);
        near(body.x, want.x, `본문 그림 가로 (${dx},${dy})`);
        near(body.y, want.y, `본문 그림 세로 (${dx},${dy})`);
    }
    assert.equal(PIC.props(doc, body).textWrap, 'InFrontOfText', '글 앞으로');
    // 그림을 붙어 있는 줄 위에 놓아도 그 줄 글이 그림을 피해 갈라지지 않음 (예전 '어울림'은 글이 양옆으로 밀림)
    const anchorY = pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.startsWith('5번째')).y1;
    body = byKey(PIC.move(doc, body, 300 - body.x, anchorY - body.y, info).picKey);
    const runs = JSON.parse(doc.getPageTextLayout(0)).runs.filter(r => Math.abs(r.y - anchorY) < 1);
    assert.ok(runs.every(r => r.x < 300 || r.x >= 300 + body.w || r.x + r.w <= 300), '줄이 그림 자리에서 끊기지 않음');
    assert.ok(runs.some(r => r.x < 300 && r.x + r.w > 300 + body.w), '그림 아래로 글이 그대로 지나감');

    // 2) 표 칸 그림: 같은 칸 안에서 왼쪽·오른쪽 자유롭게
    let cp = PIC.listOnPage(doc, 0).find(p => p.inCell);
    const cells = JSON.parse(doc.getPageControlLayout(0)).controls.find(c => c.type === 'table').cells;
    for (const dx of [120, -60]) {
        const want = cp.x + dx;
        const r = PIC.move(doc, cp, dx, 0, info);
        assert.equal(r.where, 'cell');
        cp = byKey(r.picKey);
        near(cp.x, want, `칸 안 가로 ${dx}`);
    }
    // 3) 오른쪽 칸에 놓으면 그 칸으로
    const right = cells.find(c => c.row === 0 && c.col === 1);
    let r = PIC.move(doc, cp, right.x + 20 - cp.x, 6, info);
    assert.equal(r.where, 'other-cell');
    cp = byKey(r.picKey);
    assert.equal(cp.cellPath[0].cellIndex, right.cellIdx);
    near(cp.x, right.x + 20, '다른 칸 가로');

    // 4) 표 밖(아래쪽 본문 위)에 놓으면 표에서 꺼내 쪽 위에 — 놓은 자리 그대로, 글 앞으로, 되돌리기 한 번에 칸으로 돌아옴
    const snap = doc.saveSnapshot();
    const before = PIC.listOnPage(doc, 0).map(p => [p.inCell, p.x, p.y]);
    const want = { x: 150, y: 700 };
    r = PIC.move(doc, cp, want.x - cp.x, want.y - cp.y, info);
    assert.equal(r.where, 'out');
    const out = byKey(r.picKey);
    assert.equal(out.inCell, false);
    near(out.x, want.x, '꺼낸 그림 가로');
    near(out.y, want.y, '꺼낸 그림 세로');
    assert.equal(PIC.props(doc, out).textWrap, 'InFrontOfText');
    assert.equal(PIC.props(doc, out).vertRelTo, 'Paper');
    assert.equal(PIC.listOnPage(doc, 0).length, 2, '그림 수는 그대로 (복사가 아니라 옮김)');
    const reopened = new HwpDocument(doc.exportHwpx());
    const saved = PIC.listOnPage(reopened, 0).filter(p => !p.inCell).map(p => [Math.round(p.x), Math.round(p.y)]);
    assert.ok(saved.some(([x, y]) => x === want.x && y === want.y), '저장 뒤 다시 열어도 그 자리');
    doc.restoreSnapshot(snap);
    assert.deepEqual(PIC.listOnPage(doc, 0).map(p => [p.inCell, p.x, p.y]), before, '되돌리면 칸 안 그대로');
});

// ---- 0.6.104 그림을 다른 쪽으로 옮기기 (PIC.moveToPage) ----
const PNG10 = () => Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64'));
async function rhwpDoc(text) {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = `import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes(${JSON.stringify(text)}, title='회의록'))`;
    const bytes = execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') });
    return { HwpDocument, doc: new HwpDocument(new Uint8Array(bytes)) };
}
const allPics = doc => Array.from({ length: doc.pageCount() }, (_, p) => PIC.listOnPage(doc, p)).flat();
const fakeLines = n => Array.from({ length: n }, (_, i) => `${i + 1}번째 줄 ` + '가나다라마바사 '.repeat(6)).join('\n');

test('0.6.104 rhwp 로 본문 그림을 다른 쪽 놓은 자리 그대로 (1→2→3→1쪽, 마지막 쪽 뒤, 저장 뒤 다시 열기, 되돌리기)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await rhwpDoc(`회의록\n${fakeLines(60)}`);
    assert.ok(doc.pageCount() >= 3, `쪽 수 ${doc.pageCount()}`);
    const para = pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.startsWith('5번째'));
    PIC.insertAt(doc, { sec: para.sec, para: para.para, off: 3, cell: null }, PNG10(), 'png', 10, 10, 4 * HU_PER_CM, '본문');   // 글자처럼 붙은 그림
    const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1, `${msg}: ${a} ≠ ${b}`);
    const snap = doc.saveSnapshot();
    const before = allPics(doc).map(p => [p.page, p.x, p.y]);
    let pic = allPics(doc)[0];
    for (const [page, x, y] of [[1, 120, 300], [2, 400, 40], [0, 200, 900], [2, 300, 600]]) {
        const r = PIC.moveToPage(doc, pic, page, x, y);
        assert.equal(r.where, 'page');
        assert.equal(r.page, page);
        const pics = allPics(doc);
        assert.equal(pics.length, 1, '그림 수는 그대로 (옮김)');
        pic = pics[0];
        assert.equal(pic.key, r.picKey);
        assert.equal(pic.page, page, `${page + 1}쪽에 나옴`);
        near(pic.x, x, `${page + 1}쪽 가로`);
        near(pic.y, y, `${page + 1}쪽 세로`);
        const pr = PIC.props(doc, pic);
        assert.equal(pr.treatAsChar, false);
        assert.equal(pr.vertRelTo, 'Paper');
        assert.equal(pr.textWrap, 'InFrontOfText');
        assert.equal(JSON.parse(doc.getPageOfPosition(pic.sec, pic.para)).page, page, '붙은 문단이 그 쪽에서 시작');
    }
    // 저장(hwpx·hwp) 뒤 다시 열어도 같은 쪽 같은 자리
    for (const bytes of [doc.exportHwpx(), doc.exportHwp()]) {
        const re = allPics(new HwpDocument(bytes)).map(p => [p.page, Math.round(p.x), Math.round(p.y)]);
        assert.deepEqual(re, [[2, 300, 600]]);
    }
    // 마지막 쪽 뒤로 놓으면 마지막 쪽으로, 쪽 밖으로 넘치면 쪽 안으로
    const last = doc.pageCount() - 1;
    const r = PIC.moveToPage(doc, pic, last + 5, 100, 99999);
    pic = allPics(doc)[0];
    assert.equal(r.page, last);
    assert.equal(pic.page, last);
    const info = JSON.parse(doc.getPageInfo(last));
    near(pic.y, info.height - pic.h, '쪽 아래 끝');
    // 같은 쪽이면 move 와 같음
    assert.equal(PIC.moveToPage(doc, pic, last, pic.x + 10, pic.y - 10).where, 'page');
    // 되돌리기(편집기는 이 스냅숏 한 번)면 처음 자리
    doc.restoreSnapshot(snap);
    assert.deepEqual(allPics(doc).map(p => [p.page, p.x, p.y]), before);
});

test('0.6.104 rhwp 로 표 칸 그림을 다른 쪽 표 칸 안·본문으로, 쪽 전체가 표인 쪽에도', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await rhwpDoc(`회의록\n${fakeLines(60)}`);
    const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1, `${msg}: ${a} ≠ ${b}`);
    TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('회의록')), 2, 2);
    TABLE.newTable(doc, pageSlots(doc, 1).find(s => s.kind === 'para' && s.text.startsWith('27번째')), 2, 2);   // 2쪽에 표 (12-24 부터 새 표는 쪽 끝에 걸리면 다음 쪽으로 넘어가 아래 여백에 안 걸치므로 조금 위 줄에)
    const addCellPic = () => {
        const cell = pageSlots(doc, 0).find(s => s.kind === 'cell');
        PIC.insertAt(doc, { sec: cell.sec, para: cell.para, off: 0, cell: { pp: cell.para, path: cell.path } }, PNG10(), 'png', 10, 10, 1.5 * HU_PER_CM, '칸', cell.cellBox.w);
        return allPics(doc).find(p => p.inCell && p.page === 0);
    };
    // 1) 1쪽 표 칸 그림 → 2쪽 표 칸 위 (그림 가운데가 칸 안) → 그 칸 안으로
    let cp = addCellPic();
    const target = pageSlots(doc, 1).filter(s => s.kind === 'cell')[1];
    const want = { x: target.cellBox.x + 12, y: target.cellBox.y + target.cellBox.h / 2 - cp.h / 2 };
    let r = PIC.moveToPage(doc, cp, 1, want.x, want.y);
    assert.equal(r.where, 'other-cell');
    cp = allPics(doc).find(p => p.key === r.picKey);
    assert.ok(cp?.inCell, '칸 그림');
    assert.equal(cp.page, 1);
    assert.equal(cp.cellPath[0].cellIndex, target.path[0].cellIndex);
    near(cp.x, want.x, '다른 쪽 칸 가로');
    // 2) 다른 1쪽 표 칸 그림 → 3쪽 본문 (표 칸 밖) → 쪽 위로 꺼내 놓은 자리 그대로
    let cp2 = addCellPic();
    r = PIC.moveToPage(doc, cp2, 2, 250, 500);
    assert.equal(r.where, 'page');
    cp2 = allPics(doc).find(p => p.key === r.picKey);
    assert.equal(cp2.inCell, false);
    assert.equal(cp2.page, 2);
    near(cp2.x, 250, '꺼낸 그림 가로'); near(cp2.y, 500, '꺼낸 그림 세로');
    assert.equal(allPics(doc).length, 2, '그림 수 그대로');
    const re = allPics(new HwpDocument(doc.exportHwpx())).map(p => [p.page, p.inCell, Math.round(p.x)]).sort();
    assert.deepEqual(re, [[1, true, Math.round(cp.x)], [2, false, 250]].sort(), '저장 뒤 다시 열기');

    // 3) 쪽 전체가 표인 서식 (2쪽에 큰 표만): 표가 든 문단이 그 쪽에서 시작하면 거기에 붙여 놓은 자리 그대로
    const rows = Array.from({ length: 120 }, (_, i) => `| 칸 ${i} | 내용 ${i} |`).join('\n');
    const { doc: form } = await rhwpDoc(`회의록\n1번째 줄\n${rows}\n마지막 줄`);
    // 긴 새 표는 12-24 부터 쪽을 넘게 만들어짐 → 여기서 볼 '글자처럼 취급'해 다음 쪽으로 통째로 넘어간 표로 되돌려 둠
    const tp = pageSlots(form, 0).find(s => s.kind === 'cell' && s.text.startsWith('칸 '));
    form.setTableProperties(tp.sec, tp.para, tp.path[0].controlIndex, JSON.stringify({ treatAsChar: true }));
    assert.equal(pageSlots(form, 1).filter(s => s.kind === 'para').length, 0, '2쪽에는 본문 글 줄이 없음');
    const p1 = pageSlots(form, 0).find(s => s.kind === 'para' && s.text.startsWith('1번째'));
    PIC.insertAt(form, { sec: p1.sec, para: p1.para, off: 2, cell: null }, PNG10(), 'png', 10, 10, 2 * HU_PER_CM, '본문');
    r = PIC.moveToPage(form, allPics(form)[0], 1, 300, 450);
    const fp = allPics(form)[0];
    assert.equal(r.where, 'page');
    assert.deepEqual([fp.page, fp.inCell], [1, false]);
    near(fp.x, 300, '표 쪽 가로'); near(fp.y, 450, '표 쪽 세로');
});

test('0.6.104 rhwp 로 다른 쪽에 옮긴 그림은 앞 쪽 글이 줄어도 그 쪽에 남음 (쪽 첫 문단에 붙이지 않음)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { doc } = await rhwpDoc(`회의록\n${fakeLines(60)}`);
    TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('회의록')), 2, 2);
    const cell = pageSlots(doc, 0).find(s => s.kind === 'cell');
    PIC.insertAt(doc, { sec: cell.sec, para: cell.para, off: 0, cell: { pp: cell.para, path: cell.path } }, PNG10(), 'png', 10, 10, 1.5 * HU_PER_CM, '칸', cell.cellBox.w);
    const para = pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.startsWith('5번째'));
    PIC.insertAt(doc, { sec: para.sec, para: para.para, off: 3, cell: null }, PNG10(), 'png', 10, 10, 3 * HU_PER_CM, '본문');
    const body = allPics(doc).find(p => !p.inCell);
    const r = PIC.moveToPage(doc, body, 1, 200, 20);   // 2쪽 맨 위에 놓음
    assert.equal(r.page, 1);
    const first = Math.min(...pageSlots(doc, 1).filter(s => s.kind === 'para').map(s => s.para));
    assert.notEqual(allPics(doc).find(p => p.key === r.picKey).para, first, '쪽 첫 문단이 아닌 문단에 붙음');
    PIC.remove(doc, allPics(doc).find(p => p.inCell));   // 1쪽 표 칸 사진을 지워 칸이 줄어듦 → 글이 위로 당겨짐
    const now = allPics(doc);
    assert.equal(now.length, 1);
    assert.deepEqual([now[0].page, Math.round(now[0].x), Math.round(now[0].y)], [1, 200, 20], '그대로 2쪽 같은 자리');
});

test('0.6.104 그 쪽에서 시작하는 본문 문단이 없으면 놓은 곳 표 칸 안으로, 칸도 없으면 손대지 않고 알림 (엔진 없이)', () => {
    // 2쪽(번호 1)은 1쪽에서 이어진 표만 있는 쪽: 본문 줄(문단 3)은 1쪽에서 시작
    const path0 = [{ controlIndex: 0, cellIndex: 4, cellParaIndex: 0 }];
    const calls = [];
    let pics = [{ type: 'image', x: 100, y: 100, w: 80, h: 40, secIdx: 0, paraIdx: 1, controlIdx: 0 }];
    const fakeDoc = {
        pageCount: () => 2,
        getPageInfo: () => JSON.stringify({ width: 794, height: 1123 }),
        getPageTextLayout: p => JSON.stringify({ runs: p === 1 ? [
            { charStart: 0, secIdx: 0, paraIdx: 3, x: 80, y: 60, w: 300, h: 16 },   // 앞 쪽에서 이어진 문단의 끝줄
            { charStart: 0, secIdx: 0, parentParaIdx: 2, controlIdx: 0, cellIdx: 4, cellPath: path0, x: 90, y: 200, w: 100, h: 16 },
        ] : [] }),
        getTableCellBboxesAtPage: () => JSON.stringify([{ cellIdx: 4, row: 2, col: 0, colSpan: 1, x: 80, y: 190, w: 300, h: 200 }]),
        getParagraphLength: () => 0, getCellParagraphCountByPath: () => 1, getCellParagraphLengthByPath: () => 0,   // 글은 비어 있음
        getPageOfPosition: () => JSON.stringify({ ok: true, page: 0 }),
        getPositionOfPage: () => JSON.stringify({ ok: true, sec: 0, para: 2 }),
        getPageControlLayout: p => JSON.stringify({ controls: pics.filter(c => (c.page ?? 0) === p) }),
        getPictureProperties: () => JSON.stringify({ treatAsChar: false, textWrap: 'InFrontOfText' }),
        getCellPicturePropertiesByPath: () => JSON.stringify({ horzOffset: 0, vertOffset: 0 }),
        setPictureProperties: () => { calls.push('setPic'); return '{"ok":true}'; },
        setCellPicturePropertiesByPath: () => { calls.push('setCellPic'); return '{"ok":true}'; },
        relocateFloatingPicture: (...a) => {
            calls.push(['relocate', a[5], a[7]]);
            if (a[7] !== '[]') pics = [{ type: 'image', page: 1, x: 90, y: 190, w: 80, h: 40, secIdx: 0, paraIdx: 0, parentParaIdx: 2, controlIdx: 0, cellPath: path0 }];
            return JSON.stringify({ ok: true, sec: 0, paraIdx: a[5], controlIdx: 0, cellPath: JSON.parse(a[7]) });
        },
        saveSnapshot: () => 1, restoreSnapshot: () => { calls.push('restore'); return '{"ok":true}'; }, discardSnapshot: () => {},
    };
    const pic = PIC.listOnPage(fakeDoc, 0)[0];
    // 칸 밖(왼쪽 여백)에 놓음 → 붙일 곳이 없어 오류, 그림은 그대로
    assert.throws(() => PIC.moveToPage(fakeDoc, pic, 1, 0, 10), /표로 꽉 차/);
    assert.ok(calls.includes('restore'), '시도한 것은 되돌림');
    assert.equal(PIC.listOnPage(fakeDoc, 0).length, 1, '그림은 1쪽에 그대로');
    // 표 칸 위에 놓음 → 그 칸 안으로
    calls.length = 0;
    const r = PIC.moveToPage(fakeDoc, pic, 1, 120, 260);
    assert.equal(r.where, 'cell-fallback');
    assert.equal(r.page, 1);
    assert.deepEqual(calls.find(c => Array.isArray(c) && c[2] !== '[]'), ['relocate', 2, JSON.stringify(path0)]);
});

// ---- 0.6.116 표 칸 그림 글 위로 · 그림 배치 메뉴 · 칸 세로 정렬 ----
async function cellWithLines(n, cols = 1) {
    const { HwpDocument, doc } = await rhwpDoc('회의록\n끝');
    TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('회의록')), 1, cols);
    const cell = pageSlots(doc, 0).find(s => s.kind === 'cell');
    let pos = C.hit(doc, 0, cell.cellBox.x + 10, cell.cellBox.y + 5);
    for (let i = 0; i < n; i++) { pos = C.insert(doc, pos, `${i}줄 가나다라마바사`); if (i < n - 1) pos = C.split(doc, pos); }
    return { HwpDocument, doc, cell, pos };
}
const cellRuns = doc => JSON.parse(doc.getPageTextLayout(0)).runs.filter(r => r.cellPath).map(r => [r.text, Math.round(r.x), Math.round(r.y)]);

test('0.6.116 rhwp 로 표 칸 그림을 글이 있는 줄 위로 끌어도 놓은 자리 그대로, 글은 그대로', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { doc, cell, pos } = await cellWithLines(8);
    PIC.insertAt(doc, C.split(doc, pos), PNG10(), 'png', 10, 10, 75 * 120, '', 500);
    let pic = PIC.listOnPage(doc, 0)[0];
    assert.equal(PIC.props(doc, pic).textWrap, 'Square', '엔진 기본: 어울림 (예전엔 이것 때문에 글 줄 위로 못 감)');
    const before = cellRuns(doc);
    const ty = cell.cellBox.y + 40;
    const r = PIC.move(doc, pic, 60, ty - pic.y);
    assert.equal(r.where, 'cell');
    pic = PIC.listOnPage(doc, 0)[0];
    assert.ok(Math.abs(pic.y - ty) < 1 && Math.abs(pic.x - (cell.cellBox.x + 6.8 + 60)) < 8, `그림 자리 ${pic.x},${pic.y} (목표 y ${ty})`);
    assert.equal(PIC.props(doc, pic).textWrap, 'InFrontOfText');
    assert.deepEqual(cellRuns(doc).slice(0, 16), before.slice(0, 16), '글 줄은 그대로');
});

test('0.6.116 rhwp 로 그림 배치 바꾸기 (본문 다섯 가지·표 칸 셋, 자리 유지, 끌어도 고른 배치 유지, 저장 뒤 다시 열기)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await rhwpDoc(`회의록\n${fakeLines(6)}`);
    const para = pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.startsWith('2번째'));
    PIC.insertAt(doc, { sec: para.sec, para: para.para, off: 3, cell: null }, PNG10(), 'png', 10, 10, 75 * 80);
    let pic = PIC.listOnPage(doc, 0)[0];
    assert.equal(PIC.wrapOf(doc, pic), 'char');
    assert.deepEqual(PIC.wrapChoices(pic), ['char', 'Square', 'TopAndBottom', 'BehindText', 'InFrontOfText']);
    const at = { x: pic.x, y: pic.y };
    for (const m of ['InFrontOfText', 'Square', 'TopAndBottom', 'BehindText', 'char', 'Square']) {
        const snap = doc.saveSnapshot();
        PIC.setWrap(doc, pic, m);
        pic = PIC.listOnPage(doc, 0)[0];
        assert.equal(PIC.wrapOf(doc, pic), m, `${m} 로 바뀜`);
        if (m === 'InFrontOfText') assert.ok(Math.abs(pic.x - at.x) < 1 && Math.abs(pic.y - at.y) < 1, `글자처럼 → 글 앞으로 제자리 (${pic.x},${pic.y})`);
        doc.discardSnapshot(snap);
    }
    assert.equal(PIC.setWrap(doc, pic, 'Square'), null, '같은 배치면 바뀐 것 없음');
    PIC.move(doc, pic, 40, 30, JSON.parse(doc.getPageInfo(0)));
    pic = PIC.listOnPage(doc, 0)[0];
    assert.equal(PIC.wrapOf(doc, pic), 'Square', '어울림으로 고른 그림은 끌어도 어울림');
    for (const re of [new HwpDocument(doc.exportHwpx()), new HwpDocument(doc.exportHwp())])
        assert.equal(PIC.wrapOf(re, PIC.listOnPage(re, 0)[0]), 'Square', '저장 뒤 다시 열어도');

    // 표 칸 그림: 글자처럼 ↔ 글 앞으로 ↔ 글 뒤로, 어울림은 막음
    const t = await cellWithLines(3);
    PIC.insertAt(t.doc, t.pos, PNG10(), 'png', 10, 10, 75 * 60, '', 500);
    let cp = PIC.listOnPage(t.doc, 0)[0];
    assert.deepEqual(PIC.wrapChoices(cp), ['char', 'InFrontOfText', 'BehindText']);
    assert.throws(() => PIC.setWrap(t.doc, cp, 'Square'), /글자처럼·글 앞으로·글 뒤로/);
    for (const m of ['char', 'InFrontOfText', 'BehindText', 'char']) {
        PIC.setWrap(t.doc, cp, m);
        cp = PIC.listOnPage(t.doc, 0)[0];
        assert.equal(PIC.wrapOf(t.doc, cp), m);
    }
});

test('0.6.116 rhwp 로 표 칸 세로 정렬 위·가운데·아래 (저장 뒤 다시 열기)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await cellWithLines(6, 2);
    const cells = pageSlots(doc, 0).filter(s => s.kind === 'cell');
    const right = cells.find(s => s.cellBox.col === 1);
    C.insert(doc, C.hit(doc, 0, right.cellBox.x + 10, right.cellBox.y + 5), '짧은 글');
    const s = pageSlots(doc, 0).find(x => x.key === right.key);
    const y = () => JSON.parse(doc.getPageTextLayout(0)).runs.find(r => r.text.includes('짧은')).y;
    assert.equal(TABLE.cellVAlign(doc, s), 1, '엔진 기본은 가운데');
    const ys = {};
    for (const v of [0, 1, 2]) { TABLE.setVAlign(doc, s, v); assert.equal(TABLE.cellVAlign(doc, s), v); ys[v] = y(); }
    assert.ok(ys[0] < ys[1] && ys[1] < ys[2], `위 ${ys[0]} < 가운데 ${ys[1]} < 아래 ${ys[2]}`);
    assert.ok(Math.abs(ys[0] - s.cellBox.y) < 5, '위면 칸 맨 위');
    assert.equal(TABLE.setVAlign(doc, s, 2), null, '같으면 바뀐 것 없음');
    assert.throws(() => TABLE.setVAlign(doc, s, 5), /위·가운데·아래/);
    for (const re of [new HwpDocument(doc.exportHwpx()), new HwpDocument(doc.exportHwp())])
        assert.equal(JSON.parse(re.getCellProperties(0, s.para, 0, s.cellBox.cellIdx)).verticalAlign, 2, '저장 뒤 다시 열어도 아래');
});

test('0.6.116 칸 세로 정렬·그림 배치 (엔진 없이 가짜 doc)', () => {
    const calls = [];
    const fake = {
        getCellProperties: () => JSON.stringify({ verticalAlign: calls.length ? calls.at(-1)[4].verticalAlign : 1 }),
        setCellProperties: (...a) => { calls.push([...a.slice(0, 4), JSON.parse(a[4])]); return '{"ok":true}'; },
    };
    const s = { table: '0|2|0', cellBox: { cellIdx: 3 } };
    assert.equal(TABLE.cellVAlign(fake, s), 1);
    TABLE.setVAlign(fake, s, 0);
    assert.deepEqual(calls, [[0, 2, 0, 3, { verticalAlign: 0 }]]);
    assert.equal(TABLE.setVAlign(fake, s, 0), null);
    assert.equal(TABLE.cellVAlign(fake, { table: null }), null);
    assert.throws(() => TABLE.setVAlign(fake, { table: null }, 0), /표 칸을 먼저/);
    assert.deepEqual(PIC.wrapChoices({ inCell: true }), ['char', 'InFrontOfText', 'BehindText']);
    assert.equal(PIC.wrapChoices({ inCell: false }).length, 5);
});

// 쪽 경계에서 칸을 나누는 표(학교 서식에 흔함): 엔진이 만드는 표는 '나누지 않음'(pageBreak NONE) 이라 hwpx 글에서 CELL 로 바꿔 다시 엶
function splitRows(bytes) {
    const py = [
        'import sys, io, zipfile',
        'src = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); out = io.BytesIO()',
        'with zipfile.ZipFile(out, "w") as z:',
        '    for i in src.infolist():',
        '        d = src.read(i.filename)',
        '        if i.filename.startswith("Contents/section"): d = d.replace(b\'pageBreak="NONE"\', b\'pageBreak="CELL"\')',
        '        z.writestr(i, d, zipfile.ZIP_STORED if i.filename == "mimetype" else zipfile.ZIP_DEFLATED)',
        'sys.stdout.buffer.write(out.getvalue())',
    ].join('\n');
    return new Uint8Array(execFileSync('python', ['-c', py], { input: Buffer.from(bytes) }));
}

test('0.6.116 rhwp 로 다음 쪽으로 이어진 칸: 가운데 정렬이면 이어진 글·커서가 칸 한가운데, 위로 바꾸면 칸 맨 위부터', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await rhwpDoc(`회의록\n${Array.from({ length: 12 }, (_, i) => `앞 글 ${i}`).join('\n')}`);
    TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('앞 글 11')), 2, 2);
    const cells = pageSlots(doc, 0).filter(s => s.kind === 'cell');
    let pos = C.hit(doc, 0, cells[1].cellBox.x + 10, cells[1].cellBox.y + 5);
    for (let i = 0; i < 30; i++) { pos = C.insert(doc, pos, `${i}줄 내용`); if (i < 29) pos = C.split(doc, pos); }
    for (const ci of [0, 1]) doc.setCellProperties(0, cells[0].para, 0, ci, JSON.stringify({ height: 1500 * 75 }));   // 서식에서 높이를 크게 잡아 둔 칸
    const re = new HwpDocument(splitRows(doc.exportHwpx()));
    const s = pageSlots(re, 1).find(x => x.kind === 'cell' && x.text.trim());
    assert.ok(s, '2쪽으로 이어진 칸');
    const firstY = () => JSON.parse(re.getPageTextLayout(1)).runs.find(r => r.cellPath).y;
    const caretY = () => C.rect(re, C.hit(re, 1, s.cellBox.x + 20, s.cellBox.y + 5)).y;
    assert.ok(firstY() - s.cellBox.y > 100, `가운데: 이어진 글이 칸 위에서 ${firstY() - s.cellBox.y}px 아래`);
    assert.ok(caretY() - s.cellBox.y > 100, '커서도 같이 아래');
    TABLE.setVAlign(re, s, 0);
    assert.ok(firstY() - s.cellBox.y < 5, `위: 칸 맨 위부터 (${firstY() - s.cellBox.y}px)`);
    assert.ok(caretY() - s.cellBox.y < 5, '칸 맨 위를 누르면 커서도 맨 위');
});

// ---- 0.6.117 표 칸 블록 (한글 F5) ----
test('0.6.117 칸 블록 넓히기·합친 칸 덮기·방향키 (엔진 없이 가짜 doc)', () => {
    // 3×3 표, (0,0)-(0,1) 합친 칸
    const cells = [
        { cellIdx: 0, row: 0, col: 0, rowSpan: 1, colSpan: 2 }, { cellIdx: 1, row: 0, col: 2, rowSpan: 1, colSpan: 1 },
        ...[1, 2].flatMap(r => [0, 1, 2].map(c => ({ cellIdx: 2 + (r - 1) * 3 + c, row: r, col: c, rowSpan: 1, colSpan: 1 }))),
    ].map(k => ({ ...k, pageIndex: 0, x: k.col * 100, y: k.row * 20, w: 100 * k.colSpan, h: 20 }));
    const fake = { getTableCellBboxes: () => JSON.stringify(cells) };
    const t = '0|2|0';
    // (1,1) 에서 (0,1) 로 끌면 합친 칸 (0,0~1) 이 걸쳐 (0,0)~(1,1) 로 넓어짐
    const b = CB.span(fake, t, 3, 0);
    assert.deepEqual([b.r1, b.c1, b.r2, b.c2], [0, 0, 1, 1]);
    assert.equal(CB.count(fake, b), 3);
    // 방향키: 칸 하나씩 옮기기 / 넓히기 / 표 전체
    const one = CB.blockOf(fake, t, 4);   // (1,2)
    assert.deepEqual([one.r1, one.c1], [1, 2]);
    const left = CB.moveBlock(fake, one, 0, -1, false);
    assert.deepEqual([left.r1, left.c1, left.r2, left.c2], [1, 1, 1, 1]);
    const ext = CB.moveBlock(fake, one, 1, -2, true);
    assert.deepEqual([ext.r1, ext.c1, ext.r2, ext.c2], [1, 0, 2, 2]);
    const up = CB.moveBlock(fake, CB.blockOf(fake, t, 3), -1, 0, false);   // (1,1) 위 = 합친 칸
    assert.deepEqual([up.r1, up.c1, up.r2, up.c2], [0, 0, 0, 1]);
    const all = CB.whole(fake, one);
    assert.equal(CB.count(fake, all), 8);
    assert.throws(() => CB.merge(fake, one), /두 개 넘게/);
});

test('0.6.117 rhwp 로 칸 블록: 합치기·풀기·나누기·배경색·세로 정렬·글 지우기·크기·같게 (저장 뒤 다시 열기)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await rhwpDoc('회의록\n끝');
    TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('회의록')), 3, 3);
    const t = pageSlots(doc, 0).find(s => s.kind === 'cell').table;
    const grid = () => CB.tableCells(doc, t).map(k => `${k.row},${k.col}:${k.rowSpan}x${k.colSpan}`).join(' ');
    const w = i => CB.tableCells(doc, t).find(k => k.cellIdx === i).boxes[0].w;
    const start = grid();
    // 합치기 → 풀기(1줄 1칸 나누기)
    const snap = doc.saveSnapshot();
    CB.merge(doc, CB.span(doc, t, 0, 4));
    assert.match(grid(), /^0,0:2x2 /);
    CB.split(doc, CB.blockOf(doc, t, 0), 1, 1);
    assert.equal(grid(), start, '1줄 1칸으로 나누면 합치기가 풀림');
    // 나누기 1×2
    CB.split(doc, CB.blockOf(doc, t, 4), 1, 2);
    assert.equal(CB.tableCells(doc, t).length, 10, '가운데 칸이 둘로 → 열이 늘고 위·아래 칸은 합친 칸이 됨 (9 → 10)');
    doc.restoreSnapshot(snap);
    // 배경색·세로 정렬 (블록 전체)
    const row0 = CB.span(doc, t, 0, 2);
    CB.fill(doc, row0, '#fff2cc');
    assert.ok(doc.renderPageSvg(0).includes('#fff2cc'));
    assert.equal(CB.fill(doc, row0, '#fff2cc'), null, '같으면 바뀐 것 없음');
    CB.vAlign(doc, row0, 2);
    assert.equal(CB.props(doc, row0).verticalAlign, 2);
    // 글 지우기
    let pos = C.hit(doc, 0, CB.tableCells(doc, t)[0].boxes[0].x + 10, CB.tableCells(doc, t)[0].boxes[0].y + 5);
    pos = C.insert(doc, pos, '첫 칸'); pos = C.split(doc, pos); C.insert(doc, pos, '둘째 줄');
    assert.ok(CB.clearText(doc, row0));
    assert.equal(doc.getCellParagraphLengthByPath(0, +t.split('|')[1], JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }])), 0);
    assert.equal(CB.clearText(doc, row0), null, '빈 칸이면 바뀐 것 없음');
    // 크기: Ctrl(표도 커짐) / Alt(표 너비 그대로)
    const w0 = w(0), w1 = w(1);
    CB.resize(doc, CB.blockOf(doc, t, 0), 'w', 20);
    assert.ok(Math.abs(w(0) - w0 - 20) < 1 && Math.abs(w(1) - w1) < 1, '첫 열만 넓어짐');
    CB.resize(doc, CB.blockOf(doc, t, 0), 'w', 10, true);
    assert.ok(Math.abs(w(0) - w0 - 30) < 1 && Math.abs(w(1) - w1 + 10) < 1, '옆 칸이 그만큼 좁아짐');
    CB.equalize(doc, CB.span(doc, t, 0, 2), 'width');
    const ws = [0, 1, 2].map(i => Math.round(CB.tableCells(doc, t).filter(k => k.row === 0)[i].boxes[0].w));
    assert.ok(Math.max(...ws) - Math.min(...ws) <= 1, `첫 줄 너비 같게 ${ws}`);
    for (const re of [new HwpDocument(doc.exportHwpx()), new HwpDocument(doc.exportHwp())]) {
        const p = JSON.parse(re.getCellProperties(0, +t.split('|')[1], 0, 0));
        assert.equal(p.verticalAlign, 2); assert.equal(String(p.fillColor).toLowerCase(), '#fff2cc');
    }
});

test('0.6.118 rhwp 로 개체 속성 한 번에 (크기·바깥 여백·설명, 본문·표 칸 사진, 저장 뒤 다시 열기)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await rhwpDoc(`회의록\n${fakeLines(3)}`);
    const para = pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.startsWith('2번째'));
    PIC.insertAt(doc, { sec: para.sec, para: para.para, off: 0, cell: null }, PNG10(), 'png', 10, 10, 75 * 80);
    let pic = PIC.listOnPage(doc, 0)[0];
    PIC.resize(doc, pic, 120, 90);
    PIC.setProps(doc, pic, { outerMarginLeft: 567, outerMarginRight: 567, outerMarginTop: 567, outerMarginBottom: 567, description: '가짜 사진' });
    pic = PIC.listOnPage(doc, 0)[0];
    assert.ok(Math.abs(pic.w - 120) < 1 && Math.abs(pic.h - 90) < 1);
    for (const re of [new HwpDocument(doc.exportHwpx()), new HwpDocument(doc.exportHwp())]) {
        const p = PIC.props(re, PIC.listOnPage(re, 0)[0]);
        assert.equal(p.outerMarginLeft, 567); assert.equal(p.description, '가짜 사진');
    }
    const t = await cellWithLines(2);
    PIC.insertAt(t.doc, t.pos, PNG10(), 'png', 10, 10, 75 * 60, '', 500);
    const cp = PIC.listOnPage(t.doc, 0)[0];
    PIC.setProps(t.doc, cp, { description: '칸 사진' });
    assert.equal(PIC.props(t.doc, PIC.listOnPage(t.doc, 0)[0]).description, '칸 사진');
});

test('0.6.119 찾기 결과 → 자리·문서 순서 (본문 글이 같은 문단의 표보다 먼저)', () => {
    const body = TX.matchRange({ sec: 0, para: 2, charOffset: 3, length: 3 });
    assert.deepEqual(body.start, { sec: 0, para: 2, off: 3, cell: null });
    assert.equal(body.end.off, 6);
    const cell = TX.matchRange({ sec: 0, para: 3, charOffset: 0, length: 3, cellContext: { parentPara: 3, ctrlIdx: 0, cellIdx: 1, cellPara: 0 } });
    assert.deepEqual(cell.start.cell, { pp: 3, path: [{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }] });
    assert.ok(TX.before(body.start, cell.start));
    assert.ok(TX.before({ sec: 0, para: 3, off: 9, cell: null }, cell.start), '같은 문단이면 본문 글이 먼저');
    assert.ok(!TX.before(cell.end, cell.start));
    assert.equal(TX.formatLabel({ font: '맑은 고딕', char: { fontSize: 1200, bold: true } }), '맑은 고딕 · 12pt · 진하게');
    assert.ok(TX.hasMark({ shadeColor: '#FFF200' }) && !TX.hasMark({ shadeColor: '#ffffff' }));
});

test('0.6.119 rhwp 로 찾기·바꾸기 (본문·표 칸, 하나씩·모두, 처음부터 다시)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await rhwpDoc('회의록\n첫째 김가온 가나다 김가온');
    TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.startsWith('첫째')), 1, 2);
    writeSlot(doc, pageSlots(doc, 0).find(s => s.kind === 'cell'), '김가온 칸');
    assert.equal(TX.findAll(doc, '김가온').length, 3);
    assert.equal(TX.findAll(doc, '').length, 0);
    let m = TX.findNext(doc, '김가온', null);
    assert.equal(m.index, 0);
    m = TX.findNext(doc, '김가온', m.end);
    assert.equal(m.index, 1);
    m = TX.findNext(doc, '김가온', m.end);
    assert.ok(m.start.cell, '셋째는 표 칸 안');
    const w = TX.findNext(doc, '김가온', m.end);
    assert.ok(w.wrapped && w.index === 0, '끝까지 가면 처음부터');
    assert.equal(TX.findNext(doc, '김가온', w.start, false).index, 2, '앞으로 찾기');
    // 하나씩: 칸 안 → 본문
    const end = TX.replaceRange(doc, m.start, m.end, '이하늘');
    assert.equal(end.off, 3);
    const first = TX.findNext(doc, '김가온', null);
    TX.replaceRange(doc, first.start, first.end, '이하늘');
    const texts = pageSlots(doc, 0).map(s => s.text);
    assert.ok(texts.includes('첫째 이하늘 가나다 김가온') && texts.includes('이하늘 칸'), texts.join('/'));
    assert.equal(TX.replaceAll(doc, '이하늘', '박다온'), 2);
    assert.equal(TX.replaceAll(doc, '없는말', 'x'), 0);
    const again = new HwpDocument(doc.exportHwpx());
    assert.equal(TX.findAll(again, '박다온').length, 2);
});

test('0.6.119 rhwp 로 쪽 나누기·문단 번호·글머리표·글꼴·형광펜·모양 복사 (저장 뒤 다시 열기)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { HwpDocument, doc } = await rhwpDoc('회의록\n첫째 줄\n둘째 줄\n셋째 줄');
    const slot = t => pageSlots(doc, 0).find(s => s.kind === 'para' && s.text === t);
    // 문단 번호 → 같은 단추 다시 = 없앰, 글머리표
    TX.setHead(doc, slot('첫째 줄'), 'Number');
    assert.equal(TX.headOf(doc, slot('첫째 줄')), 'Number');
    TX.setHead(doc, slot('둘째 줄'), 'Bullet');
    assert.equal(TX.headOf(doc, slot('둘째 줄')), 'Bullet');
    TX.setHead(doc, slot('첫째 줄'), 'Number');
    assert.equal(TX.headOf(doc, slot('첫째 줄')), 'None');
    // 글꼴은 번호(fontId)로
    const s3 = slot('셋째 줄');
    applyChar(doc, s3, { ...TX.fontPatch(doc, '맑은 고딕'), bold: true, shadeColor: TX.MARKS[0][0] });
    assert.equal(charProps(doc, s3).fontFamily, '맑은 고딕');
    assert.ok(TX.hasMark(charProps(doc, s3)));
    assert.equal(TX.charPatch(doc, { fontFamily: '맑은 고딕', bold: true }).fontFamily, undefined);
    // 모양 복사: 셋째 줄 모양 → 첫째 줄
    const f = TX.grabFormat(doc, { sec: s3.sec, para: s3.para, off: 2, cell: null });
    assert.equal(f.font, '맑은 고딕');
    assert.equal(f.char.bold, true);
    const s1 = slot('첫째 줄');
    applyChar(doc, s1, TX.charPatch(doc, f.char));
    assert.equal(charProps(doc, s1).fontFamily, '맑은 고딕');
    assert.equal(charProps(doc, s1).bold, true);
    // 쪽 나누기: 둘째 줄 앞에서 → 쪽이 하나 늘고, 표 칸 안은 거절
    const n = doc.pageCount();
    const s2 = slot('둘째 줄');
    const p = TX.pageBreak(doc, { sec: s2.sec, para: s2.para, off: 0, cell: null });
    assert.equal(doc.pageCount(), n + 1);
    assert.equal(p.cell, null);
    assert.ok(pageSlots(doc, 1).some(s => s.text === '둘째 줄'), '둘째 줄이 다음 쪽으로');
    assert.throws(() => TX.pageBreak(doc, { sec: 0, para: 1, off: 0, cell: { pp: 1, path: [] } }), /본문/);
    for (const re of [new HwpDocument(doc.exportHwpx()), new HwpDocument(doc.exportHwp())]) {
        assert.equal(re.pageCount(), n + 1);
        assert.ok(pageSlots(re, 1).some(s => s.text === '둘째 줄'));
        const r3 = pageSlots(re, 1).find(s => s.text === '셋째 줄');
        assert.equal(charProps(re, r3).fontFamily, '맑은 고딕');
        assert.equal(TX.headOf(re, pageSlots(re, 1).find(s => s.text === '둘째 줄')), 'Bullet');
    }
});

test('0.6.136 rhwp 로 표 칸에 큰 그림 붙여넣기: 글자처럼 제 줄에, 남은 공간이 있으면 같은 쪽, 칸보다 크게 못 늘림', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const t = await cellWithLines(3);
    const box = t.cell.cellBox;
    // 글 끝(줄 가운데)에 칸 너비 거의 가득한 그림
    PIC.insertAt(t.doc, t.pos, PNG10(), 'png', 600, 300, 75 * 2000, '붙여넣은 사진', box.w);
    let pic = PIC.listOnPage(t.doc, 0)[0];
    assert.ok(pic, '같은 쪽(1쪽)에 그림');
    assert.equal(PIC.props(t.doc, pic).treatAsChar, true, '글자처럼 취급 (글과 함께 흐름)');
    assert.ok(pic.x < box.x + 20, `글 뒤가 아니라 제 줄 맨 앞 (그림 x ${Math.round(pic.x)}, 칸 x ${Math.round(box.x)})`);
    assert.ok(pic.x + pic.w <= box.x + box.w + 1, '칸 밖으로 안 나감');
    assert.ok(C.paraLen(t.doc, t.pos) > 0, '앞 글은 그대로');
    // 크기 키우기: 칸 너비까지만, 비율 그대로
    PIC.resize(t.doc, pic, pic.w * 3, pic.h * 3);
    const big = PIC.listOnPage(t.doc, 0)[0] || PIC.listOnPage(t.doc, 1)[0];
    assert.ok(big.x + big.w <= box.x + box.w + 1, `늘려도 칸 안 (${Math.round(big.x + big.w)} ≤ ${Math.round(box.x + box.w)})`);
    assert.ok(Math.abs(big.w / big.h - pic.w / pic.h) < 0.05, '비율 그대로');
    // 작은 그림(칸의 반 아래)은 글 뒤에 그대로 붙음
    const s = await cellWithLines(1);
    PIC.insertAt(s.doc, s.pos, PNG10(), 'png', 10, 10, 75 * 30, '', s.cell.cellBox.w);
    const small = PIC.listOnPage(s.doc, 0)[0];
    assert.ok(small.x > s.cell.cellBox.x + 40, '작은 그림은 글 뒤');
    assert.equal(PIC.props(s.doc, small).treatAsChar, true);
});
