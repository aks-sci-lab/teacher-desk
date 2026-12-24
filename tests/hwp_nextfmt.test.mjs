// 12-25 기능 검증 26·32: 고른 글 없이 누른 글자 모양은 지금부터 치는 글자에만, 문서 처음·끝으로 가기. 엔진이 필요해 RHWP_DIR 이 있을 때만 (가짜 글)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as C from '../web/js/hwp/caret.js';
import * as NF from '../web/js/hwp/nextfmt.js';
import { fontPatch } from '../web/js/hwp/textops.js';

const dir = process.env.RHWP_DIR;

test('글자 모양은 커서 앞 글자를 읽고, 새로 치는 글자에만 들어감', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title='새 문서'))";
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    const bolds = para => Array.from({ length: doc.getParagraphLength(0, para) }, (_, i) => (JSON.parse(doc.getCharPropertiesAt(0, para, i)).bold ? 'B' : '-')).join('');
    const ed = { doc, caret: { sec: 0, para: 0, off: 0, cell: null }, nextFmt: null };
    const type = t => { const f = NF.take(ed), p = ed.caret; ed.caret = NF.paint(doc, C.insert(doc, p, t), p.off, f); };

    assert.equal(NF.put(ed, { bold: true }), true);   // 빈 문단: 바로 그 문단에
    type('굵게');
    assert.equal(NF.put(ed, { bold: false }), null);   // 글이 있으면 문서는 안 바뀜
    assert.equal(bolds(0), 'BB');
    assert.equal(NF.current(ed).bold, false);          // 막대에는 고른 모양
    type('보통');
    type('글');
    assert.equal(bolds(0), 'BB---');
    ed.caret = { ...ed.caret, off: 2 };
    assert.equal(NF.current(ed).bold, true);           // 커서 자리(바로 앞 글자)의 모양
    // 크기와 글꼴을 이어 고르면 함께, 커서를 옮기면 버려짐
    NF.put(ed, { fontSize: 2000 });
    NF.put(ed, fontPatch(doc, '맑은 고딕'));
    assert.deepEqual([NF.current(ed).fontSize, NF.current(ed).fontFamily], [2000, '맑은 고딕']);
    ed.caret = { ...ed.caret };
    assert.notEqual(NF.current(ed).fontSize, 2000);
    assert.equal(NF.take(ed), null);

    ed.caret = C.split(doc, { ...ed.caret, off: 5 });
    type('끝');
    assert.deepEqual(C.docEdge(doc, false), { sec: 0, para: 0, off: 0, cell: null });
    assert.deepEqual([C.docEdge(doc, true).para, C.docEdge(doc, true).off], [1, 1]);
});
