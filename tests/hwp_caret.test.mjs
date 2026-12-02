// 0.6.56 한글 편집기 커서로 바로 쓰기(web/js/hwp/caret.js) 시험. rhwp 엔진이 필요해서 RHWP_DIR 이 있을 때만.
// 예: RHWP_DIR=/tmp/rp/core node --test tests/hwp_caret.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as C from '../web/js/hwp/caret.js';

const dir = process.env.RHWP_DIR;
const text = (doc, pos) => pos.cell ? doc.getTextInCellByPath(pos.sec, pos.cell.pp, JSON.stringify(pos.cell.path), 0, C.paraLen(doc, pos))
    : doc.getTextRange(pos.sec, pos.para, 0, C.paraLen(doc, pos));

test('빈 문서에 커서로 쓰기·Enter·지우기·옮기기', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title='새 문서'))";
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    assert.equal(doc.getParagraphCount(0), 1);   // 제목 없이 빈 문단 하나

    let p = { sec: 0, para: 0, off: 0, cell: null };
    p = C.insert(doc, p, '가을 체험학습');
    assert.deepEqual([p.para, p.off], [0, 7]);
    p = C.split(doc, p);
    p = C.insert(doc, p, '일시: 10월');
    assert.equal(text(doc, p), '일시: 10월');
    assert.ok(C.rect(doc, p).y > C.rect(doc, { ...p, para: 0 }).y);   // 둘째 줄은 아래에
    p = C.backspace(doc, p);
    assert.equal(text(doc, p), '일시: 10');
    // 문단 맨 앞에서 지우기 → 앞 문단에 붙음
    p = C.moveH(doc, { ...p, off: 0 }, 0);
    p = C.backspace(doc, { ...p, off: 0 });
    assert.deepEqual([p.para, p.off], [0, 7]);
    assert.equal(text(doc, p), '가을 체험학습일시: 10');
    // 다시 나누고 ← 로 앞 문단 끝, → 로 돌아오기
    p = C.split(doc, p);
    assert.deepEqual(C.moveH(doc, p, -1), { ...p, para: 0, off: 7 });
    assert.deepEqual(C.moveH(doc, { ...p, para: 0, off: 7 }, 1), p);
    // Delete 는 뒤 글자, 문단 끝이면 다음 문단을 붙임
    C.del(doc, { ...p, para: 0, off: 7 });
    assert.equal(doc.getParagraphCount(0), 1);
    // 위아래·Home/End
    assert.equal(C.lineEdge(doc, { ...p, para: 0, off: 3 }, true).off, C.paraLen(doc, { ...p, para: 0 }));
    assert.equal(C.lineEdge(doc, { ...p, para: 0, off: 3 }, false).off, 0);
    // 누른 자리 찾기
    const r = C.rect(doc, { sec: 0, para: 0, off: 2, cell: null });
    const h = C.hit(doc, r.pageIndex, r.x + 1, r.y + r.height / 2);
    assert.equal(h.para, 0);
    // 표 칸 안에서도
    doc.createTable(0, 0, C.paraLen(doc, { ...p, para: 0 }), 2, 2);
    const bb = JSON.parse(doc.getTableCellBboxes(0, 1, 0, 0)).find(c => c.row === 1 && c.col === 1)
        || JSON.parse(doc.getTableCellBboxes(0, 0, 0, 0)).find(c => c.row === 1 && c.col === 1);
    const q = C.hit(doc, 0, bb.x + 5, bb.y + bb.h / 2);
    assert.ok(q.cell, '표 칸');
    let c = C.insert(doc, q, '과학관');
    c = C.split(doc, c);
    c = C.insert(doc, c, '2층');
    assert.equal(text(doc, c), '2층');
    c = C.backspace(doc, { ...c, off: 0 });
    assert.equal(text(doc, c), '과학관2층');
    // 저장 뒤 다시 열어도 남음
    const again = new HwpDocument(doc.exportHwpx());
    assert.ok(again.getTextRange(0, 0, 0, again.getParagraphLength(0, 0)).startsWith('가을 체험학습'));
});

test('여러 쪽 SVG 의 자르기 틀 id 가 겹치지 않게 (표 칸 글 잘림)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    const { scopeSvgIds } = await import('../web/js/hwp/core.js');
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const md = Array.from({ length: 12 }, (_, i) => `## ${i + 1}. 항목\n${'긴 글 '.repeat(80)}\n| 가 | 나 |\n|---|---|\n| ${i} | 값 |`).join('\n');
    const py = `import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes(sys.argv[1], title='t'))`;
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py, md], { cwd: path.resolve(import.meta.dirname, '..') })));
    assert.ok(doc.pageCount() > 1);
    const raw = [], ids = new Map();
    for (let p = 0; p < doc.pageCount(); p++) {
        raw.push(doc.renderPageSvg(p));
        const s = scopeSvgIds(raw[p], `h1p${p}-`);
        const own = new Set([...s.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
        for (const id of own) { assert.ok(!ids.has(id), `id 겹침 ${id}`); ids.set(id, p); }
        for (const m of s.matchAll(/url\(#([^)]+)\)/g)) assert.ok(own.has(m[1]), `같은 쪽 안의 틀을 가리켜야 함: ${m[1]}`);
    }
    // 고치기 전에는 실제로 겹쳤음 (rhwp 가 쪽마다 같은 번호를 씀)
    const rawIds = raw.flatMap(s => [...s.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
    assert.ok(new Set(rawIds).size < rawIds.length);
});
