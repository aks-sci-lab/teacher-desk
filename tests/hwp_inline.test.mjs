// 글 사이에 수식(√)·글자처럼 넣은 그림(▣)·각주(※)가 낀 줄에서 커서·고르기·지우기·복사·쓰기·Enter 가 제자리에 되는지
// (2026-12-24, 물리 활동지에서 수식 뒤 '나눈'을 골라 지우면 옆 글자가 지워지던 것). 문단을 '가√나' 꼴 글로 보고 모든 자리에서 맞춰 봄.
// 엔진 시험은 RHWP_DIR(@rhwp/core 를 푼 폴더)이 있을 때만. 가짜 글만 씀.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as I from '../web/js/hwp/inline.js';
import * as C from '../web/js/hwp/caret.js';
import * as S from '../web/js/hwp/selection.js';
import * as CL from '../web/js/hwp/clip.js';
import * as HO from '../web/js/hwp/hanops.js';
import * as TX from '../web/js/hwp/textops.js';
import { PIC, TABLE, writeSlot } from '../web/js/hwp/core.js';

const J = JSON.stringify;
const body = (off = 0) => ({ sec: 0, para: 0, off, cell: null });

test('화면 자리 ↔ 글 자리: 개체를 하나씩 세고, 자리가 바뀌면 옛 past 는 버림 (엔진 없이)', () => {
    const doc = { getParagraphLength: () => 4, getControlCodes: () => J([1, 2, 2].map((offset, i) => ({ kind: '수식', section: 0, para: 0, path: [], offset, control: i, width: 1 }))) };
    // 가√나√√다라 — 화면 번호 0 1 2 3 4 5 6 7
    const at = [[0, 0], [1, 0], [1, 1], [2, 0], [2, 1], [2, 2], [3, 0], [4, 0]];
    at.forEach(([off, n], view) => {
        const p = I.fromView(doc, body(view));
        assert.deepEqual([p.off, I.past(p)], [off, n], `화면 ${view}`);
        assert.equal(I.toView(doc, p), view);
    });
    const p = I.withPast(body(2), 2);
    assert.equal(I.past({ ...p, off: 3 }), 0);
    assert.equal(S.compare(I.withPast(body(2), 1), p) < 0, true);
});

const dir = process.env.RHWP_DIR, skip = !dir && 'RHWP_DIR 없음';
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64'));
const SIGN = { 수식: '√', 그림: '▣', 각주: '※' };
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
function view(doc, p) {
    const t = S.readPara(doc, p), o = I.objects(doc, p);
    let s = '';
    for (let i = 0; i <= t.length; i++) s += o.filter(x => x.offset === i).map(x => SIGN[x.kind]).join('') + (t[i] ?? '');
    return s;
}
function put(doc, pos, spec) {   // spec 을 차례로 이어 넣고 끝 자리
    for (const ch of spec) {
        if (ch === '√' && pos.cell) {   // 엔진에 칸 안 수식 넣기가 없음 → 첫 문단에 만들어 복사
            doc.insertEquation(0, 0, 1, 'x', 1000, 0);
            CL.copyInternal(doc, body(1), I.withPast(body(1), 1));
            C.cutBetween(doc, body(1), I.withPast(body(1), 1));
            pos = CL.pasteInternal(doc, pos);
        } else if (ch === '√') pos = I.atPoint(doc, pos, p => { doc.insertEquation(p.sec, p.para, p.off, 'x', 1000, 0); return p; });
        else if (ch === '※') pos = I.atPoint(doc, pos, p => { if (p.cell) doc.insertFootnoteByPath(p.sec, p.cell.pp, J(p.cell.path), p.off); else doc.insertFootnote(p.sec, p.para, p.off); return p; });
        else if (ch === '▣') pos = PIC.insertAt(doc, pos, PNG, 'png', 10, 10, 600);
        else pos = C.insert(doc, pos, ch);
    }
    return pos;
}
function cellOf(doc) {
    doc.insertText(0, 0, 0, '앞');
    const t = JSON.parse(doc.createTable(0, 0, 1, 2, 2));
    return { sec: 0, para: t.paraIdx, off: 0, cell: { pp: t.paraIdx, path: [{ controlIndex: t.controlIdx, cellIndex: 1, cellParaIndex: 0 }] } };
}
function stops(doc, p, n) {
    const out = [p];
    while (out.length <= n) out.push(C.moveH(doc, out.at(-1), 1, false));
    return out;
}

for (const site of ['본문', '표 칸']) for (const spec of ['가√나√√다', '√가', '√√', '가▣※나▣']) {
    test(`${site} '${spec}': 모든 자리에서 옮기기·누르기·쓰기·Enter·지우기·복사`, { skip }, async () => {
        const doc = await blank(), p0 = site === '본문' ? body() : cellOf(doc);
        put(doc, p0, spec);
        assert.equal(view(doc, p0), spec);
        const ch = [...spec], ps = stops(doc, p0, ch.length), snap = doc.saveSnapshot();
        const same = (got, want, m) => { assert.deepEqual(got, want, m); doc.restoreSnapshot(snap); };
        const seen = p => [view(doc, p0), I.toView(doc, p)];
        ps.forEach((p, i) => {
            assert.equal(I.toView(doc, p), i);
            if (i) assert.ok(C.same(C.moveH(doc, p, -1, false), ps[i - 1]), `← ${i}`);
            const r = C.rect(doc, p), h = C.hit(doc, r.pageIndex, r.x + 0.5, r.y + r.height / 2);
            assert.equal(I.toView(doc, h), i, `누르기 ${i}`);
            C.insert(doc, C.insert(doc, p, 'X'), 'Y');
            same(view(doc, p0), ch.toSpliced(i, 0, 'XY').join(''), `쓰기 ${i}`);
            const live = C.replaceRange(doc, p, 0, 'ㅎ');   // 한글 조합: ㅎ → 하
            C.insert(doc, C.replaceRange(doc, { ...live, off: live.off - 1 }, 1, '하'), '!');
            same(view(doc, p0), ch.toSpliced(i, 0, '하!').join(''), `조합 ${i}`);
            const next = C.split(doc, p), both = [view(doc, p0), view(doc, next)], back = C.backspace(doc, next);
            assert.deepEqual(both, [ch.slice(0, i).join(''), ch.slice(i).join('')], `Enter ${i}`);
            same(seen(back), [spec, i], `Enter 뒤 Backspace ${i}`);
            if (i < ch.length) same(seen(C.del(doc, p)), [ch.toSpliced(i, 1).join(''), i], `Delete ${i}`);
            if (i) same(seen(C.backspace(doc, p)), [ch.toSpliced(i - 1, 1).join(''), i - 1], `Backspace ${i}`);
            for (let j = i + 1; j < ps.length; j++) {
                assert.equal(S.selectedText(doc, p, ps[j]), ch.slice(i, j).filter(c => !'√▣※'.includes(c)).join(''));
                assert.ok(S.rects(doc, p, ps[j]).length, `칠하기 ${i}-${j}`);
                same(seen(S.deleteSelection(doc, ps[j], p)), [ch.toSpliced(i, j - i).join(''), i], `지우기 ${i}-${j}`);
                CL.copyInternal(doc, p, ps[j]);
                assert.equal(view(doc, p0), spec, '복사는 문서를 안 바꿈');
                same(seen(CL.pasteInternal(doc, p)), [ch.toSpliced(i, 0, ...ch.slice(i, j)).join(''), j], `복사 ${i}-${j}`);
            }
        });
        for (const d of [new Doc(doc.exportHwp()), new Doc(doc.exportHwpx())]) assert.equal(view(d, p0), spec, '저장하고 다시 열어도');
    });
}

const LINE = '속력√은 이동 거리√를 시간√으로 나눈 값이다.';
test('물리 활동지: 끌어서 고른 낱말만 지우고 굵게 하고, 찾기·바꾸기·AI 글·쪽 나누기도 수식을 넘나들지 않음', { skip }, async () => {
    const doc = await blank(), p0 = body();
    put(doc, p0, LINE);
    const ps = stops(doc, p0, [...LINE].length), i = LINE.indexOf('나눈'), snap = doc.saveSnapshot();
    const is = (want, m) => { assert.equal(view(doc, p0), want, m); doc.restoreSnapshot(snap); };
    const [a, b] = [ps[i], ps[i + 2]].map(p => { const r = C.rect(doc, p); return C.hit(doc, 0, r.x + 1, r.y + 5); });
    assert.equal(S.selectedText(doc, a, b), '나눈');
    S.deleteSelection(doc, a, b);
    is(LINE.replace('나눈', ''));
    S.applyCharRange(doc, a, b, { bold: true });
    const at = off => JSON.parse(doc.getCharPropertiesAt(0, 0, off)).bold;
    assert.deepEqual([at(a.off - 1), at(a.off), at(b.off - 1), at(b.off)], [false, true, true, false]);
    doc.restoreSnapshot(snap);
    const word = w => TX.findAll(doc, w)[0];
    TX.replaceRange(doc, word('를').start, word('를').end, '을');
    is(LINE.replace('를', '을'), '바꾸기는 수식 뒤에 그대로');
    assert.equal(TX.replaceAll(doc, '은', '은은'), 1);
    is(LINE.replace('은', '은은'));
    writeSlot(doc, { kind: 'para', sec: 0, para: 0 }, LINE.replaceAll('√', '').replace('속력은', '속력이'));
    is(LINE.replace('은', '이'), 'AI 글 넣기');
    const c = C.moveH(doc, word('으로').start, 1), w = HO.wordRange(doc, c, false);
    S.deleteSelection(doc, w.start, w.end);
    is(LINE.replace('으로', '로'), 'Ctrl+Backspace');
    const next = TX.pageBreak(doc, word('으로').start);
    assert.equal(view(doc, next), '으로 나눈 값이다.');
    is('속력√은 이동 거리√를 시간√', '쪽 나누기');
    CL.pasteHtml(doc, word('으로').start, '<b>굵</b>');
    is(LINE.replace('으로', '굵으로'), '다른 곳에서 복사한 글');
    TABLE.newTable(doc, { kind: 'para', sec: 0, para: 0 }, 2, 2);
    is(LINE, '줄 끝에 표를 넣어도 줄이 안 갈라짐');
});

test('사진을 넣고 이어 치면 사진 뒤에, Enter 를 쳐도 사진은 그 줄에', { skip }, async () => {
    for (const site of ['본문', '표 칸']) {
        const doc = await blank(), p0 = site === '본문' ? body() : cellOf(doc);
        const at = PIC.insertAt(doc, C.insert(doc, p0, '사진'), PNG, 'png', 10, 10, 600);
        const next = C.split(doc, C.insert(doc, at, '설명'));
        assert.deepEqual([view(doc, p0), view(doc, next)], ['사진▣설명', ''], site);
        const two = C.split(doc, at);
        assert.deepEqual([view(doc, p0), view(doc, two)], ['사진▣', '설명'], site);
    }
});

test('긴 글 넣기: 여러 줄을 한 번에 넣어도 줄마다 쪽을 다시 나누지 않음 (400줄에 16초 걸리던 것)', { skip }, async () => {
    const doc = await blank(), lines = Array.from({ length: 600 }, (_, i) => `${i + 1}번째 줄 안내 글입니다`);
    const t0 = performance.now();
    writeSlot(doc, { kind: 'para', sec: 0, para: 0 }, lines.join('\n'));
    assert.ok(performance.now() - t0 < 5000, '600줄은 0.3초쯤');
    assert.equal(doc.getParagraphCount(0), 600);
    assert.equal(S.readPara(doc, { ...body(), para: 599 }), lines[599]);
    assert.ok(doc.pageCount() > 10);   // 끝난 뒤 쪽은 제대로 나뉨
    const src = fs.readFileSync(new URL('../web/js/views/hwpedit.js', import.meta.url), 'utf8');
    assert.match(src, /batch\(this\.doc, put\)/);   // 편집기에 붙여 넣는 길도 같음
});
