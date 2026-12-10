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

test('0.6.67 드래그 선택(selection.js): 범위 정규화·글자 읽기·지우기·글자 모양·단어/문단/전체 선택', async () => {
    const S = await import('../web/js/hwp/selection.js');
    // 가짜 rhwp 문서(본문 2문단 + 표 칸 2문단)로 엔진 없이도 CI 에서 바로 검증
    const body = ['가을 체험학습 안내', '일시: 10월 15일 과학관'];
    const cellParas = ['과학관 2층', '준비물 필기도구'];
    const formatted = [];
    const doc = {
        getParagraphCount: () => body.length,
        getParagraphLength: (s, p) => body[p].length,
        getTextRange: (s, p, o, n) => body[p].slice(o, o + n),
        deleteText: (s, p, o, n) => { body[p] = body[p].slice(0, o) + body[p].slice(o + n); return '{"ok":true}'; },
        deleteRange: (s, sp, so, ep, eo) => {
            body[sp] = body[sp].slice(0, so) + body[ep].slice(eo);
            body.splice(sp + 1, ep - sp);
            return JSON.stringify({ ok: true, paraIdx: sp, charOffset: so });
        },
        applyCharFormat: (s, p, so, eo, json) => { formatted.push(['body', p, so, eo, JSON.parse(json)]); return '{"ok":true}'; },
        getSelectionRects: (s, sp, so, ep, eo) => JSON.stringify([{ pageIndex: 0, x: 10, y: 20, width: 60, height: 14, sp, so, ep, eo }]),
        getCellParagraphCountByPath: () => cellParas.length,
        getCellParagraphLengthByPath: (s, pp, pj) => cellParas[JSON.parse(pj)[0].cellParaIndex].length,
        getTextInCellByPath: (s, pp, pj, o, n) => cellParas[JSON.parse(pj)[0].cellParaIndex].slice(o, o + n),
        deleteTextInCellByPath: (s, pp, pj, o, n) => {
            const i = JSON.parse(pj)[0].cellParaIndex;
            cellParas[i] = cellParas[i].slice(0, o) + cellParas[i].slice(o + n);
            return '{"ok":true}';
        },
        deleteRangeInCellByPath: (s, pp, pj, sp, so, ep, eo) => {
            cellParas[sp] = cellParas[sp].slice(0, so) + cellParas[ep].slice(eo);
            cellParas.splice(sp + 1, ep - sp);
            return JSON.stringify({ ok: true, paraIdx: sp, charOffset: so });
        },
        applyCharFormatInCellByPath: (s, pp, pj, so, eo, json) => {
            formatted.push(['cell', JSON.parse(pj)[0].cellParaIndex, so, eo, JSON.parse(json)]);
            return '{"ok":true}';
        },
        getSelectionRectsInCellByPath: () => JSON.stringify([{ pageIndex: 0, x: 30, y: 40, width: 40, height: 14 }]),
    };

    const a = { sec: 0, para: 1, off: 4, cell: null };
    const b = { sec: 0, para: 0, off: 3, cell: null };
    // 역방향 드래그도 시작 ≤ 끝으로 정렬
    const rng = S.normalize(a, b);
    assert.deepEqual([rng.start.para, rng.start.off, rng.end.para, rng.end.off], [0, 3, 1, 4]);
    assert.equal(S.selectedText(doc, a, b), '체험학습 안내\n일시: ');
    assert.equal(S.rects(doc, a, b).length, 1);

    // 선택 범위에만 진하게 적용
    assert.equal(S.applyCharRange(doc, a, b, { bold: true }), true);
    assert.deepEqual(formatted, [['body', 0, 3, 10, { bold: true }], ['body', 1, 0, 4, { bold: true }]]);

    // 두 번 클릭 낱말 선택 · 세 번 클릭 문단 선택 · Ctrl+A 전체 선택
    const wr = S.wordRange(doc, { sec: 0, para: 0, off: 4, cell: null });
    assert.equal(S.selectedText(doc, wr.anchor, wr.caret), '체험학습');
    const pr = S.paraRange(doc, { sec: 0, para: 0, off: 4, cell: null });
    assert.equal(S.selectedText(doc, pr.anchor, pr.caret), '가을 체험학습 안내');
    const ar = S.allRange(doc, { sec: 0, para: 0, off: 0, cell: null });
    assert.equal(S.selectedText(doc, ar.anchor, ar.caret), '가을 체험학습 안내\n일시: 10월 15일 과학관');

    // 본문 여러 문단 범위 지우기
    const afterDel = S.deleteSelection(doc, a, b);
    assert.deepEqual([afterDel.para, afterDel.off], [0, 3]);
    assert.deepEqual(body, ['가을 10월 15일 과학관']);

    // 표 칸 안 선택·지우기, 서로 다른 표 칸은 묶이지 않음
    const c1 = { sec: 0, para: 2, off: 0, cell: { pp: 2, path: [{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }] } };
    const c2 = { sec: 0, para: 2, off: 3, cell: { pp: 2, path: [{ controlIndex: 0, cellIndex: 1, cellParaIndex: 1 }] } };
    const otherCell = { sec: 0, para: 2, off: 1, cell: { pp: 2, path: [{ controlIndex: 0, cellIndex: 2, cellParaIndex: 0 }] } };
    assert.equal(S.sameContainer(c1, c2), true);
    assert.equal(S.sameContainer(c1, otherCell), false);
    assert.equal(S.normalize(c1, otherCell), null);
    assert.equal(S.selectedText(doc, c1, c2), '과학관 2층\n준비물');
    S.deleteSelection(doc, c1, c2);
    assert.deepEqual(cellParas, [' 필기도구']);
});

test('0.6.67 표 칸 빠른 입력: 지연 페이지네이션 사용 및 흐름 변화 시 자동 flush', () => {
    let flushed = 0;
    const calls = [];
    const doc = {
        insertTextInCellDeferredPagination: (s, pp, ci, cell, cp, off, t) => {
            calls.push(['ins', t]);
            return JSON.stringify({ ok: true, charOffset: off + t.length, cellFlowChanged: t === '줄바뀜' });
        },
        deleteTextInCellDeferredPagination: (s, pp, ci, cell, cp, off) => {
            calls.push(['del', off]);
            return JSON.stringify({ ok: true, charOffset: off, cellFlowChanged: false });
        },
        flushDeferredPagination: () => { flushed += 1; return '{"pageCount":1}'; },
    };
    const pos = { sec: 0, para: 1, off: 0, cell: { pp: 1, path: [{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }] } };
    const p1 = C.insert(doc, pos, '가', { deferred: true });
    assert.equal(p1.off, 1);
    assert.equal(p1._deferred, true);
    assert.equal(flushed, 0);
    // 줄 높이가 바뀌면(cellFlowChanged) 즉시 flush
    const p2 = C.insert(doc, p1, '줄바뀜', { deferred: true });
    assert.equal(p2._deferred, false);
    assert.equal(flushed, 1);
    const p3 = C.backspace(doc, p2, { deferred: true });
    assert.equal(p3.off, 3);
    assert.equal(p3._deferred, true);
    C.flushPagination(doc);
    assert.equal(flushed, 2);
});

test('한글 조합 중 글자를 가운데에 끼워 바꾸면 뒤 글자가 밀림 (delRange, 2026-12-10)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title='새 문서'))";
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    let p = C.insert(doc, { sec: 0, para: 0, off: 0, cell: null }, '천상등학교');
    const base = { ...p, off: 2 };
    let len = 0;
    for (const t of ['ㄱ', '고']) {   // 조합이 ㄱ → 고 로 바뀜
        C.delRange(doc, base, len);
        C.insert(doc, base, t);
        len = t.length;
        assert.equal(text(doc, p), t === 'ㄱ' ? '천상ㄱ등학교' : '천상고등학교');
    }
    C.delRange(doc, base, 0);   // 0 글자는 아무 일 없음
    assert.equal(text(doc, p), '천상고등학교');
});
