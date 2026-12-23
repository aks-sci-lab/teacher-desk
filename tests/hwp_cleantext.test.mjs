// 안 보이는 제어 글자가 섞인 글을 넣고 hwp 로 저장해도 뒤 글이 안 사라지는지 (web/js/hwp/cleantext.js, 2026-12-24 점검). 가짜 글만.
// 엔진 시험은 RHWP_DIR 이 있을 때만.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cleanText, cleanHtml, cleanMd, guardText } from '../web/js/hwp/cleantext.js';
import { answerToDoc, writeBlocks } from '../web/js/hwp/bodyput.js';
import { TABLE } from '../web/js/hwp/core.js';
import { fitAt } from '../web/js/hwp/fitpages.js';
import { brokenText } from '../web/js/hwp/exportcheck.js';

const ch = n => String.fromCharCode(n);
const CODES = [...Array(32).keys(), 0x7f, 0x85, 0x9f, 0x2028, 0x2029, 0xfffe, 0xffff, 0xd800].filter(n => n !== 9 && n !== 10);

test('글 거르기: 줄바꿈 뜻은 줄바꿈으로, 나머지는 지움', () => {
    assert.equal(cleanText(`가${ch(11)}나\r\n다\r라${ch(1)}마\t바`), '가\n나\n다\n라마\t바');
    assert.equal(cleanText(`좋아요 😀${ch(0xd83d)}!`), '좋아요 😀!');
    assert.equal(cleanText(null), '');
    assert.equal(cleanHtml(`<p>가${ch(11)}나&#11;다&#x1;라&#12354;</p>`), '<p>가<br>나<br>다라&#12354;</p>');
    assert.equal(cleanMd(`| 가 | 나${ch(11)}다 |\n앞${ch(11)}뒤`), '| 가 | 나 다 |\n앞\n뒤');
    assert.deepEqual(answerToDoc(`| 가 | 나 |\n|---|---|\n| 1 | 2${ch(11)}3 |`).blocks[0].rows[1], ['1', '2 3']);
    assert.equal(brokenText({}), '');
    assert.match(brokenText({ broken: 2 }), /문단 2개/);
});

test('엔진 감싸기: 글 넣는 함수만, 글자 수는 그대로, JSON 안의 글도 (엔진 없이)', () => {
    const got = [];
    class Doc { insertText(...a) { got.push(a); return 'ok'; } setThing(j) { got.push(j); } getText(t) { return t; } pasteHtml(s, h) { got.push(h); } }
    guardText(guardText(Doc));
    const d = new Doc();
    assert.equal(d.insertText(0, 1, `가${ch(11)}나${ch(3)}다`), 'ok');
    assert.deepEqual(got.pop(), [0, 1, '가\n나 다']);
    d.setThing(JSON.stringify({ a: [`가${ch(2)}나`, 3], b: null }));
    assert.deepEqual(JSON.parse(got.pop()), { a: ['가 나', 3], b: null });
    const same = '{"x":  1}';
    d.setThing(same);
    assert.equal(got.pop(), same);
    d.pasteHtml(0, `<b>가${ch(11)}</b>`);
    assert.equal(got.pop(), '<b>가<br></b>');
    assert.equal(d.getText(ch(1)), ch(1));
});

const dir = process.env.RHWP_DIR;
async function engine() {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    guardText(HwpDocument);
    return HwpDocument;
}

test('모든 제어 글자를 칸·본문에 넣고 hwp·hwpx 로 저장해도 뒤 글이 남음 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const H = await engine();
    const d = H.createEmpty(); d.createBlankDocument();
    d.insertText(0, 0, 0, '첫 줄');
    const t = JSON.parse(d.createTable(0, 0, 3, CODES.length, 1));
    const at = i => JSON.stringify([{ controlIndex: t.controlIdx, cellIndex: i, cellParaIndex: 0 }]);
    const want = CODES.map((c, i) => { const s = `앞글${ch(c)}뒤에 이어지는 긴 글 ${i}`; d.insertTextInCellByPath(0, t.paraIdx, at(i), 0, s); return s.length; });
    const last = d.getParagraphCount(0) - 1;
    d.insertText(0, last, 0, CODES.map(c => `앞${ch(c)}뒤글입니다`).join(''));
    const body = d.getParagraphLength(0, last);
    for (const b of [d.exportHwp(), d.exportHwpx()]) {
        const r = new H(b);
        CODES.forEach((c, i) => {
            const n = r.getCellParagraphLengthByPath(0, t.paraIdx, at(i));
            assert.equal(n, want[i], `칸 U+${c.toString(16)}`);
            assert.ok(r.getTextInCellByPath(0, t.paraIdx, at(i), 0, n).endsWith(`뒤에 이어지는 긴 글 ${i}`));
        });
        assert.equal(r.getParagraphLength(0, last), body);
    }
});

test('빈 문서에 넣은 긴 표는 쪽을 넘어 나뉨 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const H = await engine();
    for (const n of [3, 90]) {
        const d = H.createEmpty(); d.createBlankDocument();
        const rows = Array.from({ length: n }, (_, i) => [`${i + 1}`, '김가온 이하늘 활동 내용']);
        writeBlocks(d, { kind: 'para', sec: 0, para: 0, key: 'p' }, [{ text: '제목' }, { rows }, { text: '끝' }]);
        let tp = -1;
        for (let p = 0; p < d.getParagraphCount(0); p++) { try { if (JSON.parse(d.getTableDimensions(0, p, 0)).rowCount === n) tp = p; } catch { /* 표 아님 */ } }
        assert.ok(tp >= 0);
        const boxes = JSON.parse(d.getTableCellBboxes(0, tp, 0, 0));
        const page = JSON.parse(d.getPageInfo(0));
        assert.ok(Math.max(...boxes.map(b => b.y + b.h)) <= page.height, `${n}줄 표가 종이 밖으로 나감`);
    }
});

test('[표 넣기] 표도 쪽을 넘고, 글자처럼 취급 표는 붙여 넣어 길어지면 나뉨 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const H = await engine();
    const d = H.createEmpty(); d.createBlankDocument();
    const t = TABLE.newTable(d, { kind: 'para', sec: 0, para: 0 }, 2, 2);
    assert.equal(JSON.parse(d.getTableProperties(0, t.paraIdx, t.controlIdx)).pageBreak, 2);
    d.setTableProperties(0, t.paraIdx, t.controlIdx, JSON.stringify({ treatAsChar: true }));
    const path = [{ controlIndex: t.controlIdx, cellIndex: 1, cellParaIndex: 0 }];
    const pos = { sec: 0, para: t.paraIdx, off: 0, cell: { pp: t.paraIdx, path } };
    assert.equal(fitAt(d, pos), 0, '짧은 표는 그대로');
    d.insertTextInCellByPath(0, t.paraIdx, JSON.stringify(path), 0, '이하늘 활동 내용을 길게 적습니다. '.repeat(200));
    assert.equal(fitAt(d, pos), 1);
    assert.ok(new Set(JSON.parse(d.getTableCellBboxes(0, t.paraIdx, t.controlIdx, 0)).map(b => b.pageIndex)).size > 1);
    assert.equal(fitAt(d, { sec: 0, para: 0, off: 0, cell: null }), 0);
});
