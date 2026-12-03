// 0.6.44 한글 편집기 핵심(web/js/hwp/core.js) 시험.
// 글 바꾸기 계산(diff)은 늘 시험. rhwp 엔진으로 실제 문서를 고치는 시험은 RHWP_DIR(@rhwp/core 0.9.1 을 푼 폴더)이 있을 때만
// (28MB 엔진을 저장소에 넣지 않으려고). 예: RHWP_DIR=/tmp/rp/core node --test tests/hwpedit-core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { diff, pageSlots, readSlot, writeSlot, TABLE, applyChar, charProps } from '../web/js/hwp/core.js';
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
