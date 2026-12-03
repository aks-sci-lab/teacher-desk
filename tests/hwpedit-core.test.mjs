// 0.6.44 한글 편집기 핵심(web/js/hwp/core.js) 시험.
// 글 바꾸기 계산(diff)은 늘 시험. rhwp 엔진으로 실제 문서를 고치는 시험은 RHWP_DIR(@rhwp/core 0.9.1 을 푼 폴더)이 있을 때만
// (28MB 엔진을 저장소에 넣지 않으려고). 예: RHWP_DIR=/tmp/rp/core node --test tests/hwpedit-core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { diff, pageSlots, readSlot, writeSlot, TABLE, PIC, HU_PER_CM, applyChar, charProps } from '../web/js/hwp/core.js';
import { composeStyleCss } from '../web/js/hwp/caret.js';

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
    TABLE.rowBelow(doc, cell);
    TABLE.colRight(doc, cell);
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
    assert.deepEqual(PIC.insertAt(doc, pos, png, 'png', 10, 10, 30 * HU_PER_CM, '칸', cell.cellBox.w), pos);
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

