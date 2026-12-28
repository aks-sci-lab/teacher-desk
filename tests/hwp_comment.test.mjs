// 댓글로 고치기 (web/js/hwp/comment.js, web/js/edkit/textdiff.js) — 낱말 견주기, 고른 곳 자리, 고친 글 넣기·따라가기.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { wordDiff } from '../web/js/edkit/textdiff.js';
import * as C from '../web/js/hwp/comment.js';

const dir = process.env.RHWP_DIR, root = path.resolve(import.meta.dirname, '..');
const skip = !dir && 'RHWP_DIR 없음';
const join = (d, no) => d.filter(p => p.k !== no).map(p => p.t).join('');

test('낱말 견주기: 지운 것과 새 글을 이으면 옛 글·고친 글 그대로', () => {
    for (const [a, b] of [['가 나 다', '가 라 다'], ['', '새 글'], ['지울 글', ''], ['첫 줄\n둘째  줄', '첫 줄\n셋째 줄 더'], ['같음', '같음'],
        [Array(900).fill('가').join(' '), Array(900).fill('나').join(' ')]]) {
        const d = wordDiff(a, b);
        assert.equal(join(d, 'ins'), a);
        assert.equal(join(d, 'del'), b);
    }
    assert.deepEqual(wordDiff('매주 수요일에 한다', '매주 금요일에 한다'), [{ t: '매주 ', k: '' }, { t: '수요일에', k: 'del' }, { t: '금요일에', k: 'ins' }, { t: ' 한다', k: '' }]);
});

test('일부만 고른 글: 고른 조각만 꺼내고, 고친 조각은 제자리에', () => {
    const t = { key: 'p|0|1', kind: 'para', text: '가나😀다라', from: 2, to: 4 };
    assert.equal(C.pieceOf(t), '😀다');
    assert.equal(C.wholeOf(t, '새'), '가나새라');
    assert.equal(C.pieceOf({ text: '통째' }), '통째');
});

const slot = (para, text) => ({ key: `p|0|${para}`, kind: 'para', sec: 0, para, text });
test('문서가 바뀌면 댓글이 따라감: 위에 문단이 늘기·그 글을 직접 고침·지움', () => {
    const before = [slot(0, '제목'), slot(1, '첫 문단'), slot(2, '둘째 문단')], ts = [{ key: 'p|0|2', kind: 'para', text: '둘째 문단' }];
    const go = now => C.carry(C.linkOf(before, now), before, now, ts);
    assert.deepEqual(go([slot(0, '제목'), slot(1, '새 문단'), slot(2, '첫 문단'), slot(3, '둘째 문단')]), { targets: [{ ...ts[0], key: 'p|0|3' }], edited: false });
    assert.deepEqual(go([slot(0, '제목'), slot(1, '첫 문단'), slot(2, '둘째 고침')]), { targets: [{ key: 'p|0|2', kind: 'para', text: '둘째 고침' }], edited: true });
    assert.equal(go([slot(0, '제목'), slot(1, '첫 문단')]), null);
});

test('엔진: 댓글 단 곳만 바뀌고 나머지·표 모양은 그대로, 저장해도 같음', { skip }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const { pageSlots, writeSlot, TABLE, readSlot } = await import('../web/js/hwp/core.js');
    const py = `import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes(${JSON.stringify('첫 문단입니다\n둘째 문단입니다\n표 자리\n끝 문단')}, title=''))`;
    const doc = new HwpDocument(new Uint8Array(execFileSync('python3', ['-c', py], { cwd: root })));
    const now = () => C.allSlots(doc, Array.from({ length: doc.pageCount() }, () => ({ unrendered: true })));
    TABLE.newTable(doc, now().find(s => s.text === '표 자리'), 2, 2);
    now().filter(s => s.kind !== 'para').forEach((s, i) => writeSlot(doc, s, ['가', '나', '첫 줄\n둘째 줄', '라'][i]));
    const texts = d => Array.from({ length: d.pageCount() }, (_, p) => pageSlots(d, p)).flat().map(s => s.text);
    const old = texts(doc), slots = now(), at = t => slots.find(s => s.text === t);
    const ref = (t, x = {}) => ({ key: at(t).key, kind: at(t).kind, text: t, ...x });
    // 칸 안 둘째 줄 일부 + 본문 문단 지우기 + 본문 일부, 안 바뀐 곳은 null
    const cell = at('첫 줄\n둘째 줄');
    const pos = C.posAt(doc, cell, 7);
    assert.equal(C.offIn(doc, cell, pos), 7);
    assert.equal(C.partRects(doc, cell, { from: 4, to: 6 }).length, 1);
    C.apply(doc, slots, [ref('첫 문단입니다', { from: 0, to: 1 }), ref('둘째 문단입니다'), ref('첫 줄\n둘째 줄', { from: 4, to: 6 }), ref('라')], ['제일 앞', '', '두 번째', null]);
    const want = old.filter(t => t !== '둘째 문단입니다').map(t => (t === '첫 문단입니다' ? '제일 앞 문단입니다' : t === '첫 줄\n둘째 줄' ? '첫 줄\n두 번째 줄' : t));
    assert.deepEqual(texts(doc), want);
    assert.deepEqual(texts(new HwpDocument(doc.exportHwpx())), want);
    assert.throws(() => C.apply(doc, now(), [{ key: now().find(s => s.text === '끝 문단').key, kind: 'para', text: '옛 글' }], ['새 글']), /글이 바뀌었어요/);
    assert.equal(readSlot(doc, now().find(s => s.text === '끝 문단')), '끝 문단');
});
