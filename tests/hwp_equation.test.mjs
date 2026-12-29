// 한글 편집기 수식 넣기·고치기 (2026-12-29). 수식 글 다루기는 엔진 없이, 문서에 넣기·고치기·저장은 RHWP_DIR(@rhwp/core 를 푼 폴더)이 있을 때만.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as T from '../web/js/hwp/eqscript.js';
import * as EQ from '../web/js/hwp/equation.js';
import * as TEX from '../web/js/hwp/eqlatex.js';
import { readableEq } from '../web/js/hwp/eqfont.js';
import * as I from '../web/js/hwp/inline.js';
import * as C from '../web/js/hwp/caret.js';
import * as CL from '../web/js/hwp/clip.js';

const J = JSON.stringify;
const at = r => [r.text, r.text.slice(r.start, r.end)];
const frame = name => [...T.FRAMES, ...T.MORE].find(f => f[0] === name).slice(1);

test('틀 넣기: 빈칸을 고르고, 고른 글은 감싸고, 첨자는 앞 글자에 붙음', () => {
    assert.deepEqual(at(T.putFrame('', 0, 0, ...frame('분수'))), ['{□} over {□}', '□']);
    assert.deepEqual(at(T.putFrame('a+b', 0, 3, ...frame('분수'))), ['{a+b} over {□}', '□']);
    assert.deepEqual(at(T.putFrame('x', 1, 1, ...frame('위 첨자'))), ['x ^{□}', '□']);
    assert.deepEqual(at(T.putFrame('ab', 0, 2, ...frame('아래 첨자'))), ['{ab} _{□}', '□']);
    assert.equal(T.putFrame('sqrt {□}', 6, 7, ...frame('위 첨자')).text, 'sqrt {□ ^{□}}');
    assert.equal(T.putFrame('sqrt {□}', 6, 7, ...frame('벡터')).text, 'sqrt {vec {□}}');
    assert.equal(T.putWord('2r', 1, 1, 'theta').text, '2 theta  r');   // 글자가 명령에 붙지 않게
    const u = T.UNITS.find(x => x[0] === 'm/s²');
    const r = T.putFrame('a=3', 3, 3, u[1], u[2]);
    assert.deepEqual([r.text, r.start], ['a=3`{rm {m/s ^{2}}}', r.text.length]);
});

test('빈칸 옮겨 다니기·여러 줄·괄호 살피기', () => {
    const s = '{□} over {□}';
    assert.equal(T.nextBlank(s, 1, 2), 10);
    assert.equal(T.nextBlank(s, 10, 11), 1);
    assert.equal(T.nextBlank(s, 1, 2, true), 10);
    assert.equal(T.nextBlank('x', 0, 0), -1);
    assert.deepEqual([T.blanks(s), T.blankAt(s, 1), T.blankAt(s, 2)], [2, 10, -1]);
    const e = 'eqalign {F&=ma#a&={F} over {m}} + 1';
    assert.equal(T.addRow(e, 12).text, 'eqalign {F&=ma#&=□#a&={F} over {m}} + 1');
    assert.equal(T.addRow(e, 24).text, 'eqalign {F&=ma#a&={F} over {m}#&=□} + 1');
    assert.equal(T.addRow('pmatrix {a&b#c&d}', 13).text, 'pmatrix {a&b#c&d#□&□}');
    assert.equal(T.addRow(e, e.length), null);
    assert.equal(T.addRow('{a} over {b}', 1), null);
    assert.equal(T.problem(e), '');
    assert.equal(T.problem('LEFT { a RIGHT }'), '');
    assert.match(T.problem('{a} over {b'), /짝/);
    assert.match(T.problem('a}'), /많아요/);
    assert.match(T.problem('LEFT ( a'), /RIGHT/);
    for (const [name, f] of [...T.FRAMES, ...T.MORE, ...T.UNITS]) assert.equal(T.problem(f), '', name);
    assert.deepEqual([EQ.colorNo('#ff0000'), EQ.colorNo('#0000FF'), EQ.colorNo('')], [0xff, 0xff0000, 0]);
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
// 본문 '앞' + 2×2 표(둘째 칸 안에 표 하나 더) → 자리 셋
function sites(doc) {
    doc.insertText(0, 0, 0, '앞');
    const t = JSON.parse(doc.createTable(0, 0, 1, 2, 2)), c = (i, ci = t.controlIdx) => ({ controlIndex: ci, cellIndex: i, cellParaIndex: 0 });
    const cell = (...p) => ({ sec: 0, para: t.paraIdx, off: 0, cell: { pp: t.paraIdx, path: p } });
    const r = JSON.parse(doc.createTableInCellByPath(0, t.paraIdx, J([c(1)]), 0, J({ rowCount: 2, colCount: 2 })));
    return { 본문: { sec: 0, para: 0, off: 0, cell: null }, '표 칸': cell(c(0)), '표 속 표 칸': cell(...r.cellPath) };
}
const view = (doc, p) => {   // '가√나' 꼴, 수식 글 목록
    const t = p.cell ? doc.getTextInCellByPath(0, p.cell.pp, J(p.cell.path), 0, C.paraLen(doc, p)) : doc.getTextRange(0, p.para, 0, C.paraLen(doc, p));
    const o = I.objects(doc, p);
    return Array.from({ length: t.length + 1 }, (_, i) => '√'.repeat(o.filter(x => x.offset === i).length) + (t[i] ?? '')).join('');
};
// 문단 안 수식을 차례로 ref 로 (고르기와 같은 길)
const refs = (doc, p) => I.objects(doc, p).map((o, i, all) => {
    const k = all.slice(0, i).filter(x => x.offset === o.offset).length, q = { ...p, off: o.offset };
    return EQ.eqSelected(doc, I.withPast(q, k), I.withPast(q, k + 1));
});
const scripts = (doc, p) => refs(doc, p).map(r => EQ.readEq(doc, r).script);

for (const site of ['본문', '표 칸', '표 속 표 칸']) {
    test(`${site}: 수식 넣기(처음·사이·끝·수식 바로 뒤)·고치기·찾기·저장 뒤 다시 열기`, { skip }, async () => {
        const doc = await blank(), p = sites(doc)[site], paras = doc.getParagraphCount(0);
        if (site === '본문') doc.deleteText(0, 0, 0, 1);
        let q = C.insert(doc, p, '가나');
        q = EQ.insertEq(doc, q, { script: '{a} over {b}', size: 1200, color: 0xff });         // 끝
        q = EQ.insertEq(doc, q, { script: 'x ^{2}', size: 1000 });                             // 수식 바로 뒤
        q = C.insert(doc, q, '다');
        EQ.insertEq(doc, { ...p, off: 1 }, { script: 'vec {F}', size: 1000 });                 // 사이
        q = EQ.insertEq(doc, p, { script: 'sqrt {2gh}', size: 1000 });                         // 처음
        assert.equal(I.toView(doc, q), 1);
        assert.equal(view(doc, p), '√가√나√√다');
        const all = ['sqrt {2gh}', 'vec {F}', '{a} over {b}', 'x ^{2}'];
        assert.deepEqual(scripts(doc, p), all);
        assert.equal(doc.getParagraphCount(0), paras, '잠깐 만든 문단이 남지 않음');

        // 그려진 자리를 누르면 그 수식
        const boxes = JSON.parse(doc.getPageControlLayout(0)).controls.filter(c => c.type === 'equation');
        assert.deepEqual(boxes.map(b => EQ.readEq(doc, EQ.eqAt(doc, 0, b.x + b.w / 2, b.y + b.h / 2)).script), all);
        const tall = boxes.find(b => b.h === Math.max(...boxes.map(x => x.h)));
        assert.equal(EQ.readEq(doc, EQ.eqAt(doc, 0, tall.x + 1, tall.y + 1)).script, '{a} over {b}');
        assert.equal(EQ.eqAt(doc, 0, 5, 5), null);

        // 하나씩 고치기: 그것만 바뀌고 색은 그대로, 되돌리면 처음으로
        const snap = doc.saveSnapshot();
        all.forEach((_, i) => {
            const end = EQ.writeEq(doc, refs(doc, p)[i], { script: `y _{${i}}`, size: 1500 });
            assert.deepEqual(scripts(doc, p), all.with(i, `y _{${i}}`), `고치기 ${i}`);
            assert.equal(view(doc, p), '√가√나√√다');
            assert.equal(I.toView(doc, end), [1, 3, 5, 6][i]);
            const r = EQ.readEq(doc, refs(doc, p)[i]);
            assert.deepEqual([r.size, r.color], [1500, i === 2 ? 0xff : 0]);
            doc.restoreSnapshot(snap);
        });
        assert.deepEqual(scripts(doc, p), all);

        EQ.writeEq(doc, refs(doc, p)[3], { script: 'E=mc ^{2}', size: 1100 });
        for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
            const re = new Doc(bytes);
            assert.equal(view(re, p), '√가√나√√다');
            assert.deepEqual(scripts(re, p), all.with(3, 'E=mc ^{2}'));
            assert.deepEqual([EQ.readEq(re, refs(re, p)[2]).size, EQ.readEq(re, refs(re, p)[2]).color], [1200, 0xff]);
        }
    });
}

test('표 칸에 수식을 넣어도 복사해 둔 것은 그대로 (글·수식), 없었으면 비움', { skip }, async () => {
    const doc = await blank(), s = sites(doc), cell = s['표 칸'];
    EQ.insertEq(doc, cell, { script: 'a', size: 1000 });
    assert.equal(doc.hasInternalClipboard(), false);
    EQ.insertEq(doc, s.본문, { script: 'x+1', size: 1000 });
    CL.copyInternal(doc, s.본문, I.withPast({ ...s.본문, off: 1 }, 0));   // '√앞'
    let q = EQ.insertEq(doc, cell, { script: 'b', size: 1000 });
    q = CL.pasteInternal(doc, q);
    assert.deepEqual([view(doc, cell), scripts(doc, cell)], ['√√앞√', ['b', 'x+1', 'a']]);
});

test('틀·기호·단위를 엔진이 모두 그림 (모르는 명령이 글자로 나오지 않음)', { skip }, async () => {
    const doc = await blank(), draw = s => [...doc.renderEquationPreview(s, 1000, 0).matchAll(/<text[^>]*>([^<]*)</g)].map(m => m[1]).join('');
    for (const [name, f] of [...T.FRAMES, ...T.MORE]) assert.doesNotMatch(draw(f.replaceAll('@', '□')).replace('lim', ''), /[a-z@]{2}/i, name);
    for (const [ch, w] of [...T.GREEK, ...T.SIGNS]) assert.equal([...draw(w)].length <= 1 || ch === '…', true, `${ch} ${w} → ${draw(w)}`);
});

test('수식 글꼴이 없는 PC 에서도 문서 속 수식이 읽히는 글자로 (있으면 그대로)', { skip }, async () => {
    const pua = /[\uE000-\uF8FF]/, text = svg => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, '')).join('').normalize('NFKC');
    const words = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+-=<>:,%', ...[...T.GREEK, ...T.SIGNS].map(x => x[1]), 'ALPHA', 'zeta', 'omicron', 'XI', 'UPSILON', 'CHI'];
    for (const fontName of ['HYhwpEQ', 'HancomEQN']) for (const w of words) {
        const doc = await blank(), r = JSON.parse(doc.insertEquation(0, 0, 0, w, 1000, 0));
        doc.setEquationProperties(0, 0, r.controlIdx, -1, -1, J({ fontName }));
        const svg = doc.renderPageSvg(0), got = text(readableEq(svg, () => false));
        assert.doesNotMatch(got, pua, `${fontName} ${w}`);
        if (pua.test(text(svg))) assert.equal(got , text(doc.renderEquationPreview(w, 1000, 0)), `${fontName} ${w}`);
        assert.equal(readableEq(svg, () => true), svg);
        doc.free();
    }
});

test('여러 줄·근호·행렬이 제 상자 안에 그려짐 (다음 줄에 안 가림)', { skip }, async () => {
    const Y = /<text x="0" y="0" transform="matrix\([^)]* ([\d.-]+)\)"/g;
    for (const script of ['eqalign {F&=ma#&=2 times 3#&=6}', 'v=sqrt {{2GM} over {R}}', 'pmatrix {a&b#c&d}', 'cases {x#-x}', '{a} over {b}', 'x', 'sum _{i=1} ^{n} {m}']) {
        const doc = await blank(), t = Date.now();
        EQ.insertEq(doc, { sec: 0, para: 0, off: 0, cell: null }, { script, size: 1000, color: 0 });
        const read = () => { for (let c = 0; c < 6; c++) try { return JSON.parse(doc.getEquationProperties(0, 0, c, -1, -1)); } catch { /* 구역·단 표시 */ } };
        const p = read(), max = Math.max(...[...doc.renderPageSvg(0).matchAll(Y)].map(m => +m[1]));
        assert.ok(max <= p.height / 75 + 1.5, `${script}: ${max} / ${p.height / 75}`);
        assert.ok(p.baseline >= 20 && p.baseline <= 90);
        assert.ok(Date.now() - t < 1000);
        const ref = EQ.eqSelected(doc, I.withPast({ sec: 0, para: 0, off: 0, cell: null }, 0), I.withPast({ sec: 0, para: 0, off: 0, cell: null }, 1));
        EQ.writeEq(doc, ref, { script, size: 1000 });
        assert.equal(read().baseline, p.baseline);
        doc.free();
    }
});

test('LaTeX 창: 틀·줄 더하기·살피기·붙여 넣은 $ 빼기', () => {
    const R = String.raw, tex = name => [...TEX.FRAMES, ...TEX.MORE].find(f => f[0] === name).slice(1);
    assert.deepEqual(at(TEX.putFrame('a+b', 0, 3, ...tex('분수'))), [R`\frac{a+b}{□}`, '□']);
    assert.equal(TEX.putFrame('x', 1, 1, ...tex('위 첨자')).text, 'x ^{□}');
    const u = TEX.UNITS.find(x => x[0] === 'm/s²');
    assert.equal(TEX.script(TEX.putFrame('a=3', 3, 3, u[1], u[2]).text), 'a=3`{rm {m/s ^{2}}}');
    const e = R`\begin{aligned} F &= ma \\ &= \frac{1}{2} \end{aligned} + 1`;
    assert.equal(TEX.addRow(e, 20).text, R`\begin{aligned} F &= ma \\ &= □ \\ &= \frac{1}{2} \end{aligned} + 1`);
    assert.equal(TEX.addRow(e, 35).text, R`\begin{aligned} F &= ma \\ &= \frac{1}{2} \\ &= □ \end{aligned} + 1`);
    assert.equal(TEX.addRow(R`\begin{pmatrix} a & b \end{pmatrix}`, 18).text, R`\begin{pmatrix} a & b \\ □ & □ \end{pmatrix}`);
    assert.equal(TEX.addRow(e, e.length), null);
    for (const [name, f] of [...TEX.FRAMES, ...TEX.MORE, ...TEX.UNITS, ...TEX.GREEK, ...TEX.SIGNS]) assert.deepEqual([TEX.problem(f), TEX.advice(f)], ['', ''], name);
    assert.match(TEX.problem(R`\frac{a}{b`), /짝/);
    assert.equal(TEX.problem(R`\left\{ a \right\}`), '');
    assert.match(TEX.problem(R`\left( a`), /right/);
    assert.match(TEX.problem(R`\begin{cases} a`), /end/);
    assert.match(TEX.advice(R`\foo{x}`), /foo/);
    assert.match(TEX.advice('{a} over {b}'), /한컴 수식/);
    assert.deepEqual([TEX.script('$$x^2$$'), TEX.script(R`\[ x^2 \]`)], ['x ^{2}', 'x ^{2}']);
    assert.equal(TEX.toLatex('DELTA x= {1} over {2} at ^{2}'), R`\Delta x=\frac{1}{2}at^{2}`);
    // 휴대폰 보기 앱은 한컴 문서 표에 있는 이름(Delta)만 알아들음 (선생님 12-29 화면: DELTA 가 글자로 나옴)
    for (const [ch, w] of T.GREEK) assert.match(w, /^[A-Z]?[a-z]+$/, ch);
    assert.equal(TEX.script(R`\Delta x + \mathrm{\Omega}`), 'Delta x + {rm {Omega}}');
});

test('한컴 수식 → LaTeX → 한컴 수식이 같은 모양으로 그려짐', { skip }, async () => {
    const doc = await blank(), draw = s => doc.renderEquationPreview(s, 1000, 0);
    const list = ['a=9.8`{rm {m/s ^{2}}}', 'p _{1} ^{2} =4`{rm {kg cdot m/s}}', 'R=5`{rm {OMEGA}}', 'vec {F} =m vec {a}', 'LEFT | {vec {F}} RIGHT |', 'theta = omega t+ phi', 'DELTA x cdot DELTA p GEQ {hbar} over {2}',
        'eqalign {F&=ma#&=2 times 3#&=6`{rm {N}}}', 'f= cases {x``(x GEQ 0)#-x``(x<0)}', 'pmatrix {a&b#c&d}', 'lim _{t rarrow 0} {{Delta x} over {Delta t}}', '1 over 2', '{a+b} ^{2}', '{rm "속력"}=v',
        'x= {-b +- sqrt {b ^{2} -4ac}} over {2a}', '30 DEG', 'LEFT { a RIGHT }', '{1} over {{1} over {2}}', ...[...T.FRAMES, ...T.MORE, ...T.UNITS].map(x => (x[2] ? `x ${x[1]}` : x[1]).replace('@', '□')), ...[...T.GREEK, ...T.SIGNS].map(x => x[1])];
    for (const s of list) assert.equal(draw(TEX.script(TEX.toLatex(s))), draw(s), `${s} → ${TEX.toLatex(s)}`);
    for (const [name, f] of [...TEX.FRAMES, ...TEX.MORE]) assert.doesNotMatch([...draw(TEX.script(f.replaceAll('@', '□'))).matchAll(/<text[^>]*>([^<]*)</g)].map(m => m[1]).join('').replace('lim', ''), /[a-z@]{2}/i, name);
});
