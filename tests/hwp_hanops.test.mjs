// 한컴 기본 단축키 계산 (web/js/hwp/hanops.js, K1 2026-12-14) — 가짜 글만 씀.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_hanops.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as HO from '../web/js/hwp/hanops.js';
import * as S from '../web/js/hwp/selection.js';
import * as C from '../web/js/hwp/caret.js';

test('자간·장평 한 걸음은 한컴 범위(자간 -50~50, 장평 50~200)에서 멈춤 (엔진 없이)', () => {
    assert.deepEqual(HO.charStep({ spacings: Array(7).fill(0) }, 'spacing', -1), { spacings: Array(7).fill(-1) });
    assert.equal(HO.charStep({ spacings: Array(7).fill(-50) }, 'spacing', -1), null, '끝이면 null (되돌리기에 안 쌓임)');
    assert.deepEqual(HO.charStep({}, 'ratio', 1), { ratios: Array(7).fill(101) }, '모르면 장평 100 에서');
    assert.equal(HO.charStep({ ratios: Array(7).fill(200) }, 'ratio', 1), null);
    assert.deepEqual(HO.spacingProps(-60), { spacings: Array(7).fill(-50) }, '창 값도 자름');
    assert.deepEqual(HO.ratioProps(250), { ratios: Array(7).fill(200) });
});

test('위·아래 첨자는 하나만 켜지고 다시 누르면 보통 (엔진 없이)', () => {
    assert.deepEqual(HO.scriptToggle({}, 'superscript'), { superscript: true, subscript: false });
    assert.deepEqual(HO.scriptToggle({ superscript: true }, 'subscript'), { superscript: false, subscript: true });
    assert.deepEqual(HO.scriptToggle({ subscript: true }, 'subscript'), { superscript: false, subscript: false });
});

test('줄 간격은 10%씩, 50~500%, 고정값 문단은 알림 (엔진 없이)', () => {
    assert.deepEqual(HO.lineStep({ lineSpacing: 160, lineSpacingType: 'Percent' }, 1), { lineSpacing: 170 });
    assert.deepEqual(HO.lineStep({ lineSpacing: 160, lineSpacingType: 'Percent' }, -1), { lineSpacing: 150 });
    assert.equal(HO.lineStep({ lineSpacing: 50, lineSpacingType: 'Percent' }, -1), null);
    assert.throws(() => HO.lineStep({ lineSpacing: 1800, lineSpacingType: 'Fixed' }, 1), /고정값/);
    assert.equal(HO.ptToSpace(10), 2000, '문단 간격 1pt = 200');
    assert.equal(HO.spaceToPt(13.333), 10);
    assert.equal(HO.paraSpacePt({ spacingBeforePx: 13.333, spacingBefore: 26.7 }, 'Before'), 10, '0.9.2 는 Px 를');
    assert.equal(HO.paraSpacePt({ spacingBefore: 26.67 }, 'Before'), 10, '0.9.1 은 두 배 값의 반');
    assert.equal(Object.keys(HO.COLOR_KEYS).length, 8, 'Ctrl+M 다음 글쇠 여덟 색');
});

const dir = process.env.RHWP_DIR;
async function blank() {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title='새 문서'))";
    return new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
}
const text = (doc, pos) => doc.getTextRange(pos.sec, pos.para, 0, C.paraLen(doc, pos));

test('낱말 지우기 범위: 앞으로는 낱말+뒤 빈칸, 뒤로는 앞 빈칸+낱말 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const doc = await blank();
    const p = C.insert(doc, { sec: 0, para: 0, off: 0, cell: null }, '김가온 학생 발표');
    const at = off => ({ ...p, off });
    let r = HO.wordRange(doc, at(4), true);   // '학생 ' 지움
    assert.deepEqual([r.start.off, r.end.off], [4, 7]);
    r = HO.wordRange(doc, at(6), false);   // '학생' 끝에서 Ctrl+Backspace → '학생'
    assert.deepEqual([r.start.off, r.end.off], [4, 6]);
    r = HO.wordRange(doc, at(7), false);   // 빈칸 뒤면 빈칸과 앞 낱말
    assert.deepEqual([r.start.off, r.end.off], [4, 7]);
    assert.equal(HO.wordRange(doc, at(0), false), null, '문단 처음');
    assert.equal(HO.wordRange(doc, at(10), true), null, '문단 끝');
    const q = S.deleteSelection(doc, at(4), at(7));
    assert.equal(text(doc, q), '김가온 발표');
});

test('한 줄 범위: 줄이 여럿인 문단은 화면 한 줄만, 한 줄 문단은 통째 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const doc = await blank();
    const long = '이하늘 '.repeat(60);
    C.insert(doc, { sec: 0, para: 0, off: 0, cell: null }, long);
    const pos = { sec: 0, para: 0, off: 3, cell: null };
    const r = HO.lineRange(doc, pos);
    assert.equal(r.start.off, 0);
    assert.ok(r.end.off > 3 && r.end.off < long.length, `첫 줄만: ${r.end.off}`);
    assert.equal(r.whole, false);
    const one = C.split(doc, { ...pos, off: long.length });
    C.insert(doc, one, '짧은 줄');
    const r2 = HO.lineRange(doc, { ...one, off: 1 });
    assert.deepEqual([r2.start.off, r2.end.off, r2.whole], [0, 4, true]);
    // 한 줄 문단을 비우고 없애면 다음 문단이 제 모양 그대로 올라옴. 마지막 문단은 그대로
    const third = C.split(doc, { ...one, off: 4 });
    C.insert(doc, third, '셋째');
    doc.applyParaFormat(0, one.para, JSON.stringify({ alignment: 'center' }));
    const at = S.deleteSelection(doc, r2.start, r2.end);
    const n = doc.getParagraphCount(0);
    assert.deepEqual(HO.dropEmptyPara(doc, at), { ...at, off: 0 });
    assert.equal(doc.getParagraphCount(0), n - 1);
    assert.equal(text(doc, at), '셋째');
    assert.equal(JSON.parse(doc.getParaPropertiesAt(0, at.para)).alignment, 'justify', '올라온 문단은 제 모양');
    assert.equal(HO.dropEmptyPara(doc, at), null, '글이 있으면 그대로');
});

test('자간·장평·첨자·문단 간격이 hwp·hwpx 저장 뒤에도 남음 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const doc = await blank();
    const { HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    C.insert(doc, { sec: 0, para: 0, off: 0, cell: null }, 'H2O 물');
    doc.applyCharFormat(0, 0, 0, 3, JSON.stringify({ ...HO.charStep({}, 'spacing', -5), ...HO.ratioProps(90) }));
    doc.applyCharFormat(0, 0, 1, 2, JSON.stringify(HO.scriptToggle({}, 'subscript')));
    doc.applyParaFormat(0, 0, JSON.stringify({ spacingBefore: HO.ptToSpace(10), ...HO.lineStep(JSON.parse(doc.getParaPropertiesAt(0, 0)), 1) }));
    for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
        const b = new HwpDocument(bytes);
        const c0 = JSON.parse(b.getCharPropertiesAt(0, 0, 0)), c1 = JSON.parse(b.getCharPropertiesAt(0, 0, 1));
        assert.equal(c0.spacings[0], -5);
        assert.equal(c0.ratios[0], 90);
        assert.equal(c1.subscript, true);
        const pp = JSON.parse(b.getParaPropertiesAt(0, 0));
        assert.equal(HO.paraSpacePt(pp, 'Before'), 10);
        assert.equal(Math.round(pp.lineSpacing), 170);
    }
});
