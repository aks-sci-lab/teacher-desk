// 한글 편집기 메모 (web/js/hwp/memo.js, 12-15 선생님 "메모 편집 기능도 문서 편집기에 넣어"). 가짜 글만 씀.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp2/package node --test tests/hwp_memo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as M from '../web/js/hwp/memo.js';

const dir = process.env.RHWP_DIR;
const J = JSON.stringify;

test('메모 자리 읽기 — 본문·표 칸·표 속 표, 그 밖은 목록에만 (엔진 없이)', () => {
    assert.deepEqual(M.anchorOf({ place: 'body', sectionIndex: 0, paraIndex: 5, startCharIdx: 3 }), { sec: 0, para: 5, off: 3, cell: null });
    const nested = M.anchorOf({ place: 'tableCell', sectionIndex: 0, paraIndex: 1, startCharIdx: 0,
        path: [{ type: 'cell', controlIndex: 0, cellIndex: 2, paraIndex: 1 }, { type: 'cell', controlIndex: 0, cellIndex: 4, paraIndex: 0 }] });
    assert.deepEqual(nested.cell, { pp: 1, path: [{ controlIndex: 0, cellIndex: 2, cellParaIndex: 1 }, { controlIndex: 0, cellIndex: 4, cellParaIndex: 0 }] });
    assert.equal(M.anchorOf({ place: 'header', sectionIndex: 0, paraIndex: 0 }), null);
    assert.equal(M.anchorOf({ place: 'tableCell', sectionIndex: 0, paraIndex: 1, path: [{ type: 'textBox', controlIndex: 0 }] }), null);
});

test('메모 넣기·읽기·고치기·답글·지우기, 저장해도 남음 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const doc = HwpDocument.createEmpty();
    doc.createBlankDocument();
    doc.insertText(0, 0, 0, '김가온 학생 계획');
    const t = JSON.parse(doc.createTable(0, 0, doc.getParagraphLength(0, 0), 2, 2));
    const cell = { sec: 0, para: t.paraIdx, off: 0, cell: { pp: t.paraIdx, path: [{ controlIndex: t.controlIdx, cellIndex: 1, cellParaIndex: 0 }] } };
    doc.insertTextInCellByPath(0, t.paraIdx, J(cell.cell.path), 0, '이하늘');
    const body = { sec: 0, para: 0, off: 0, cell: null };

    // 고른 범위 (뒤에서 앞으로 골라도), 여러 문단이면 첫 문단 끝까지, 고른 것 없으면 커서 자리
    const r = M.rangeFor(doc, { ...body, off: 3 }, body);
    assert.deepEqual([r.start.off, r.end.off], [0, 3]);
    assert.deepEqual(M.rangeFor(doc, null, { ...body, off: 2 }).end.off, 2);
    const a = M.add(doc, r.start, r.end, '이름 확인', '선생님');
    const rc = M.rangeFor(doc, cell, { ...cell, off: 3 });
    const b = M.add(doc, rc.start, rc.end, '칸 메모\n둘째 줄');
    let list = M.list(doc);
    assert.equal(list.length, 2);
    assert.deepEqual(list.map(m => m.text), ['이름 확인', '칸 메모\n둘째 줄']);
    assert.equal(list[0].author, '선생님');
    assert.deepEqual(list[1].at.cell, cell.cell, '표 칸 메모 자리');
    assert.equal(M.at(doc, { ...body, off: 2 }, list)?.id, a, '메모 범위 안 커서');
    assert.equal(M.at(doc, { ...body, off: 6 }, list), null);
    assert.equal(M.at(doc, { ...cell, off: 1 }, list)?.id, b);

    M.setText(doc, a, '이름 다시 확인');
    M.reply(doc, a, '확인했어요');
    list = M.list(doc);
    assert.equal(list[0].text, '이름 다시 확인');
    assert.deepEqual(list[0].replies.map(x => x.text), ['확인했어요'], '답글은 맨 위 메모 아래');
    M.remove(doc, b);
    assert.deepEqual(M.list(doc).map(m => m.id), [a]);
    assert.equal(doc.getTextRange(0, 0, 0, doc.getParagraphLength(0, 0)), '김가온 학생 계획', '본문 글은 그대로');

    for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
        const again = new HwpDocument(bytes);
        assert.deepEqual(M.list(again).map(m => m.text), ['이름 다시 확인']);
    }
    assert.match(M.colors(doc).fill, /^#/);
});
