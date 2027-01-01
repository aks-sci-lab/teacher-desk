// AI 글 속 수식 → 한글 수식 개체 (2026-12-29). 문서에 넣는 시험은 RHWP_DIR(@rhwp/core 를 푼 폴더)이 있을 때만.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { toScript } from '../web/js/hwp/latex.js';
import * as M from '../web/js/hwp/mathtext.js';
import { problem } from '../web/js/hwp/eqscript.js';
import { answerToDoc, writeBlocks, writeMany } from '../web/js/hwp/bodyput.js';
import { writeKeep } from '../web/js/hwp/writekeep.js';
import { insertEq } from '../web/js/hwp/equation.js';
import { readSlot } from '../web/js/hwp/core.js';
import * as X from '../web/js/hwp/comment.js';

const R = String.raw;
const LATEX = [
    [R`F=ma`, 'F=ma'], [R`v=\sqrt{\frac{2E}{m}}`, 'v={sqrt {{{2E} over {m}}}}'], [R`\frac12 mv^2`, '{{1} over {2}} mv ^{2}'],
    [R`\vec{F}=m\vec a`, '{vec {F}}=m{vec {a}}'], [R`v_0^{2}`, 'v _{0} ^{2}'], [R`\sqrt[3]{x}`, '{root {3} of {x}}'],
    [R`mu`, 'm u'], [R`\mu mg`, 'mu mg'], [R`9.8\,\mathrm{m/s^2}`, '9.8`{rm {m/s ^{2}}}'], [R`30^\circ`, '30 DEG'], [R`30^{\circ}C`, '30 DEG C'],
    [R`\left(\frac{a}{b}\right)`, 'LEFT ( {{a} over {b}} RIGHT )'], [R`\left|\vec{F}\right|`, 'LEFT | {vec {F}} RIGHT |'],
    [R`\begin{aligned}F&=ma\\&=6\end{aligned}`, 'eqalign {F&=ma#&=6}'], [R`a=1 \\ b=2`, 'eqalign {&a=1#&b=2}'],
    [R`\begin{cases}x & x\ge0\\-x & x<0\end{cases}`, 'cases {x~~x GEQ 0#-x~~x<0}'], [R`\begin{pmatrix}a&b\\c&d\end{pmatrix}`, 'pmatrix {a&b#c&d}'],
    [R`\int_0^t v\,dt`, 'int _{0} ^{t} v`dt'], [R`\Delta x \cdot \Delta p \geq \frac{\hbar}{2}`, 'Delta x cdot Delta p GEQ {{ hbar } over {2}}'],
    [R`\text{속력}=\frac{\text{거리}}{\text{시간}}`, '{rm {"속력"}}={{{rm {"거리"}}} over {{rm {"시간"}}}}'], [R`f'(x)`, 'f prime (x)'], [R`\sin\theta`, 'sin theta'],
];
test('LaTeX → 한글 수식 글', () => {
    for (const [a, b] of LATEX) { assert.equal(toScript(a), b); assert.equal(problem(b), '', b); }
    for (const bad of [R`\frac{a`, R`\left( x`, '}', R`\sqrt[3`, '^', '\\', R`\begin{aligned} a`, R`\nosuch{x}`]) assert.equal(typeof toScript(bad), 'string');   // 끊긴 답에도 멈추지 않음
});

test('글 속 수식 찾기: 값·기호는 그대로, 표 줄은 안 갈라짐', () => {
    assert.equal(M.mark(R`힘은 $F=ma$ 이고 \(x^2\) 이다`), '힘은 ⟪F=ma⟫ 이고 ⟪x^2⟫ 이다');
    assert.equal(M.mark('$$\n|F|=ma\n$$'), R`⟪\vert F\vert =ma⟫`);
    for (const t of ['책값은 $5 이고 펜은 $7 이다', '$5~$7', '가격($) 과 단위($)', '비용 $ 3 $']) assert.equal(M.mark(t), t);
    assert.equal(M.readable(R`$v=\sqrt{\frac{2E}{m}}$, $\theta$, $\vec{F}$`), 'v=√(2E/m), θ, →F');
    assert.equal(M.withEqs('가나', [{ at: 1, script: 'x' }, { at: 2, script: 'y' }]), '가⟦x⟧나⟦y⟧');
    assert.equal(M.withEqs('가나', [{ at: 1, script: 'x' }], 0, 1), '가');
    const d = answerToDoc(R`# 등가속도
속력은 $v=v_0+at$ 이다.

| 물리량 | 식 |
|---|---|
| 크기 | $|F|$ |`);
    assert.deepEqual(d.blocks.at(-1).rows, [['물리량', '식'], ['크기', R`⟪\vert F\vert ⟫`]]);
});

const dir = process.env.RHWP_DIR, skip = !dir && 'RHWP_DIR 없음';
let Doc;
async function blank() {
    if (!Doc) {
        const m = await import(path.join(dir, 'rhwp.js'));
        globalThis.measureTextWidth = (f, t) => 10 * t.length;
        await m.default({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
        Doc = m.HwpDocument;
    }
    const doc = Doc.createEmpty();
    doc.createBlankDocument();
    return doc;
}
const para = i => ({ kind: 'para', sec: 0, para: i, key: `p|0|${i}` });
const seen = (doc, s) => M.withEqs(readSlot(doc, s), M.eqsIn(doc, s));

test('AI 답을 새 문서로: 본문·표 칸의 수식이 진짜 수식, 저장 뒤에도', { skip }, async () => {
    const doc = await blank();
    const { blocks, title } = answerToDoc(R`# 운동 $F=ma$ 정리
첫째 $v=v_0+at$ 이고 $s=\frac{1}{2}at^2$\(v^2\)
둘째 줄

| 이름 | 식 |
|---|---|
| 힘 | $F=ma$ 단위 |
끝 $x^2$`);
    assert.equal(title, '운동 F=ma 정리');
    writeBlocks(doc, para(0), blocks);
    for (const d of [doc, new Doc(doc.exportHwp()), new Doc(doc.exportHwpx())]) {
        assert.equal(seen(d, para(1)), '첫째 ⟦v=v _{0}+at⟧ 이고 ⟦s={{1} over {2}}at ^{2}⟧⟦v ^{2}⟧');
        assert.equal(seen(d, para(0)), '운동 ⟦F=ma⟧ 정리');
        assert.equal(JSON.parse(d.searchAllText('⟪', true, true)).length, 0);
        assert.equal(JSON.parse(d.getControlCodes('["수식"]')).length, 6);
    }
});

test('서버가 쓴 문서의 표시를 열 때 바꿈 · 여러 칸에 넣기', { skip }, async () => {
    const doc = await blank();
    doc.insertText(0, 0, 0, '식 ⟪a^2⟫ 끝');
    const t = JSON.parse(doc.createTable(0, 0, 9, 2, 2)), cell = i => ({ kind: 'cell', sec: 0, para: t.paraIdx, path: [{ controlIndex: t.controlIdx, cellIndex: i, cellParaIndex: 0 }] });
    writeMany(doc, [{ s: cell(0), text: R`위 $\theta$` + '\n아래 $x$' }, { s: cell(3), text: '그냥 글' }]);
    assert.equal(seen(doc, cell(0)), '위 ⟦theta⟧\n아래 ⟦x⟧');
    doc.insertTextInCellByPath(0, t.paraIdx, JSON.stringify(cell(1).path), 0, '⟪b⟫⟪c⟫');
    assert.ok(M.unplaced(doc) > 0);
    assert.equal(M.placeAll(doc), 3);
    assert.equal(M.unplaced(doc), 0);
    assert.equal(M.placeAll(doc), 0);
    assert.equal(seen(doc, para(0)), '식 ⟦a ^{2}⟧ 끝');
    assert.equal(seen(doc, cell(1)), '⟦b⟧⟦c⟧');
    writeKeep(doc, cell(2), '$x$', { math: false });
    assert.equal(readSlot(doc, cell(2)), '$x$');
});

test('댓글로 고치기: 있는 수식은 그대로·고친 것만 바뀌고·빠진 것은 지움', { skip }, async () => {
    const doc = await blank(), s = para(0);
    doc.insertText(0, 0, 0, '속력은 이고 힘은 이다');
    insertEq(doc, { sec: 0, para: 0, off: 9, cell: null }, { script: 'F=ma', size: 1400, color: 0xff });
    insertEq(doc, { sec: 0, para: 0, off: 3, cell: null }, { script: 'v={s} over {t}', size: 1200, color: 0 });
    const t = { key: s.key, kind: 'para', text: readSlot(doc, s) }, eqs = M.eqsIn(doc, s);
    assert.equal(X.pieceWith(t, eqs), '속력은⟦v={s} over {t}⟧ 이고 힘은⟦F=ma⟧ 이다');
    const snap = doc.saveSnapshot();
    X.apply(doc, [s], [t], [R`빠르기는 $v=\frac{d}{t}$ 이고 힘은 ⟦F=ma⟧ 이에요`]);
    assert.equal(seen(doc, s), '빠르기는 ⟦v={{d} over {t}}⟧ 이고 힘은 ⟦F=ma⟧ 이에요');
    assert.deepEqual(M.eqsIn(doc, s).map(e => [e.size, e.color])[1], [1400, 0xff]);
    doc.restoreSnapshot(snap);
    X.apply(doc, [s], [t], ['힘은 ⟦F=ma⟧ 이다']);
    assert.equal(seen(doc, s), '힘은 ⟦F=ma⟧ 이다');
    doc.restoreSnapshot(snap);
    const part = { ...t, from: 7, to: 9 };   // '힘은' 만 고름 → 나머지 수식은 그대로
    X.apply(doc, [s], [part], ['알짜힘은']);
    assert.equal(seen(doc, s), '속력은⟦v={s} over {t}⟧ 이고 알짜힘은⟦F=ma⟧ 이다');
});

test('바꾼 수식을 엔진이 모두 그림 (모르는 명령이 글자로 나오지 않음)', { skip }, async () => {
    const doc = await blank();
    for (const [, b] of LATEX) {
        const svg = doc.renderEquationPreview(b, 1000, 0), text = [...svg.matchAll(/<text[^>]*>([^<]*)</g)].map(m => m[1]).join('');
        assert.doesNotMatch(text.normalize('NFKC').replace(/&lt;/g, '<'), /over|sqrt|root|vec|LEFT|RIGHT|eqalign|cases|matrix|GEQ|DELTA|Delta|DEG|prime|cdot|hbar|theta|rm|["{}#&]/, b);
    }
});
