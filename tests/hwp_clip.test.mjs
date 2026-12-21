// 한글 편집기 복사·붙이기 (web/js/hwp/clip.js, K2). 가짜 글만 씀.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp2/package node --test tests/hwp_clip.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as K from '../web/js/hwp/clip.js';
import { GROUPS } from '../web/js/hwp/symbols.js';

const dir = process.env.RHWP_DIR;
const J = JSON.stringify;

test('HTML 표 읽기·한컴 문서 모델 찾기·붙이는 방법 고르기 (엔진 없이)', () => {
    // 합친 칸(가로·세로)·줄 바꿈·특수 문자
    const rows = K.htmlRows('<p>앞</p><table><tr><td colspan="2">김가온</td><td rowspan=2>A&amp;B</td></tr><tr><td>1<br>2</td><td>&lt;3&gt;</td></tr></table>');
    assert.deepEqual(rows, [['김가온', '', 'A&B'], ['1\n2', '<3>', '']]);
    assert.equal(K.htmlRows('<p>표 없음</p>'), null);
    assert.equal(K.textOf('<p>가</p><p>나&nbsp;다</p>'), '가\n나 다');
    // 한컴이 HTML 주석·속성에 싣는 문서 모델 (그대로 또는 base64)
    assert.equal(K.hwpJson('<p>x</p><!--sudal-clipboard:{"a":1}-->'), '{"a":1}');
    assert.equal(K.hwpJson('<div data-hwpjson="eyJhIjoxfQ=="></div>'), '{"a":1}');
    assert.equal(K.hwpJson('<div data-hwpjson="{&quot;a&quot;:1}"></div>'), '{"a":1}');
    assert.equal(K.hwpJson('<p>그냥 글</p>'), null);
    // 고르기 차례: 표 칸에 표 → 물음, 같은 문서 → 엔진 안 복사, 본문에 한컴 → 문서 모델, 서식 HTML, 글, 그림
    const html = '<table><tr><td>1</td></tr></table>';
    assert.equal(K.pasteKind({ text: '1', html }, { cell: true, same: true, body: false }), 'table');
    assert.equal(K.pasteKind({ text: '1', html }, { cell: false, same: true, body: true }), 'internal');
    assert.equal(K.pasteKind({ text: 'x', html: '<p>x</p><!--sudal-clipboard:{"a":1}-->' }, { body: true }), 'hwpjson');
    assert.equal(K.pasteKind({ text: 'x', html: '<p>x</p><!--sudal-clipboard:{"a":1}-->' }, { body: false }), 'html');
    assert.equal(K.pasteKind({ text: 'x', html: '<b>x</b>' }, {}), 'html');
    assert.equal(K.pasteKind({ text: 'x', html: '' }, {}), 'text');
    assert.equal(K.pasteKind({ text: '', html: '', img: {} }, {}), 'img');
    assert.equal(K.pasteKind({ text: '', html: '' }, {}), null);
    // 문자표: 공문 기호·원 숫자·단위가 있고 한 글자씩
    const all = GROUPS.flatMap(g => g[1]);
    for (const ch of ['※', '○', '□', '①', '⑳', '㉠', 'Ⅳ', '℃', '㎝', '±', '「']) assert.ok(all.includes(ch), ch);
    assert.ok(all.every(ch => [...ch].length === 1));
});

async function engine() {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    return () => { const d = HwpDocument.createEmpty(); d.createBlankDocument(); return d; };
}
const paras = d => Array.from({ length: d.getParagraphCount(0) }, (_, i) => d.getTextRange(0, i, 0, d.getParagraphLength(0, i)));
const cellText = (d, pp, path) => {
    const p = J(path), n = d.getCellParagraphLengthByPath(0, pp, p);
    return n ? d.getTextInCellByPath(0, pp, p, 0, n) : '';
};

test('다른 문서로 복사: 표(합친 칸)·빈 줄·글이 그대로, 같은 문서는 엔진 안 복사 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const mk = await engine();
    const A = mk();
    A.insertText(0, 0, 0, '김가온 학생 계획');
    const t = JSON.parse(A.createTable(0, 0, A.getParagraphLength(0, 0), 3, 3));
    A.insertTextInCellByPath(0, t.paraIdx, J([{ controlIndex: t.controlIdx, cellIndex: 1, cellParaIndex: 0 }]), 0, '이하늘');
    A.mergeTableCells(0, t.paraIdx, t.controlIdx, 1, 1, 2, 1);
    const n = A.getParagraphCount(0);
    A.insertText(0, n - 1, 0, '끝 줄');
    const all = [{ sec: 0, para: 0, off: 0, cell: null }, { sec: 0, para: n - 1, off: 3, cell: null }];
    const html = K.selectionHtml(A, ...all);
    assert.match(html, /<table[\s\S]*이하늘[\s\S]*rowspan="2"[\s\S]*<\/table>\n<p>&nbsp;<\/p>\n<p[^>]*><span[^>]*>끝 줄/);
    assert.equal(K.htmlRows(html)[0][1], '이하늘');

    const B = mk();
    B.insertText(0, 0, 0, '새 문서: ');
    const end = K.pasteHtml(B, { sec: 0, para: 0, off: 6, cell: null }, html);
    assert.deepEqual(paras(B), ['새 문서: ', '김가온 학생 계획', '', '', '끝 줄']);
    assert.deepEqual(end, { sec: 0, para: 4, off: 3, cell: null });
    assert.deepEqual(JSON.parse(B.getTableDimensions(0, 2, 0)), { rowCount: 3, colCount: 3, cellCount: 8 });
    assert.equal(cellText(B, 2, [{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }]), '이하늘');
    const pa = JSON.parse(A.getCellProperties(0, t.paraIdx, t.controlIdx, 0)), pb = JSON.parse(B.getCellProperties(0, 2, 0, 0));
    assert.deepEqual([pb.width, pb.borderLeft, pb.fillType], [pa.width, pa.borderLeft, pa.fillType]);   // 너비·선 굵기·바탕 그대로

    // 문서 끝에 표로 끝나는 것을 붙이면 표 뒤 빈 문단에 커서 (가운데면 뒤 글 앞에)
    const E = mk();
    E.insertText(0, 0, 0, 'abcdef');
    assert.deepEqual(K.pasteHtml(E, { sec: 0, para: 0, off: 3, cell: null }, '<table><tr><td>1</td></tr></table>'), { sec: 0, para: 2, off: 0, cell: null });
    assert.deepEqual(paras(E), ['abc', '', 'def']);
    const end2 = K.pasteHtml(E, { sec: 0, para: 2, off: 3, cell: null }, '<table><tr><td>2</td></tr></table>');
    assert.deepEqual([paras(E).length, end2.para, end2.off], [5, 4, 0]);

    // 같은 문서: 엔진 안 복사는 표까지 그대로
    assert.equal(K.copyInternal(A, ...all), true);
    K.pasteInternal(A, { sec: 0, para: A.getParagraphCount(0) - 1, off: 3, cell: null });
    let tables = 0;
    for (let i = 0; i < A.getParagraphCount(0); i++) { try { if (JSON.parse(A.getTableDimensions(0, i, 0)).cellCount) tables++; } catch { /* 표 아님 */ } }
    assert.equal(tables, 2);

    // 한컴 문서 모델이 틀리면 문서는 그대로 두고 null
    const before = paras(B).join('|');
    assert.equal(K.pasteHwpJson(B, { sec: 0, para: 0, off: 0, cell: null }, '{"bodyText":[]}'), null);
    assert.equal(paras(B).join('|'), before);
});

test('표 칸에 표 붙이기 = 칸에 나눠 채우기, 칸 블록 복사 = 탭 글+표 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const mk = await engine();
    const C = mk();
    const t = JSON.parse(C.createTable(0, 0, 0, 3, 3));
    const key = `0|${t.paraIdx}|${t.controlIdx}`, P = i => [{ controlIndex: t.controlIdx, cellIndex: i, cellParaIndex: 0 }];
    C.insertTextInCellByPath(0, t.paraIdx, J(P(4)), 0, '원래 글');
    const rows = K.htmlRows('<table><tr><td>1</td><td>2</td></tr><tr><td>3<br>줄</td><td>4</td></tr><tr><td>5</td><td>6</td></tr></table>');
    const r = K.fillCells(C, key, 1, 1, rows);
    assert.deepEqual([r.filled, r.skipped], [4, 2]);
    assert.equal(cellText(C, t.paraIdx, P(4)), '1');   // 원래 글을 덮어씀
    assert.equal(cellText(C, t.paraIdx, P(5)), '2');
    assert.equal(C.getCellParagraphCountByPath(0, t.paraIdx, J(P(7))), 2);   // 줄 바꿈 = 칸 안 문단
    assert.equal(cellText(C, t.paraIdx, P(8)), '4');
    assert.equal(r.pos.cell.path[0].cellIndex, 8);

    const blk = K.blockCopy(C, { table: key, r1: 1, c1: 1, r2: 2, c2: 2 });
    assert.equal(blk.text, '1\t2\n"3\n줄"\t4');
    assert.deepEqual(K.htmlRows(blk.html), [['1', '2'], ['3\n줄', '4']]);

    // 한 칸 안 범위: 같은 문서 엔진 안 복사로 다른 칸에
    const a = { sec: 0, para: t.paraIdx, off: 0, cell: { pp: t.paraIdx, path: P(5) } };
    K.copyInternal(C, a, { ...a, off: 1 });
    const q = K.pasteInternal(C, { sec: 0, para: t.paraIdx, off: 0, cell: { pp: t.paraIdx, path: P(0) } });
    assert.equal(cellText(C, t.paraIdx, P(0)), '2');
    assert.equal(q.off, 1);
});
