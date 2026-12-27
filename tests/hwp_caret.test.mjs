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

test('첫 문단이 표인 문서: 표 뒤 문단 맨 앞에서 Backspace 해도 커서가 문서 맨 앞으로 가지 않음', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title='새 문서'))";
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    doc.createTable(0, 0, 0, 2, 2);
    const hasTable = i => [0, 1, 2, 3].some(c => { try { return JSON.parse(doc.getTableCellBboxes(0, i, c, 0)).length > 0; } catch { return false; } });
    let at = -1;
    for (let i = 0; i < doc.getParagraphCount(0); i++) if (hasTable(i)) at = i;
    assert.equal(at, 0, '표가 첫 문단에');
    if (doc.getParagraphCount(0) < 2) C.split(doc, { sec: 0, para: 0, off: C.paraLen(doc, { sec: 0, para: 0 }), cell: null });
    const n = doc.getParagraphCount(0);
    const p = C.insert(doc, { sec: 0, para: 1, off: 0, cell: null }, '표 아래 글');
    assert.equal(C.backspace(doc, { ...p, off: 0 }), null);   // 글이 있는 줄은 표에 합치지 않고 그대로
    assert.equal(text(doc, p), '표 아래 글');
    assert.equal(doc.getParagraphCount(0), n);
    assert.ok(hasTable(0), '표는 그대로');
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
    let p = C.insert(doc, { sec: 0, para: 0, off: 0, cell: null }, '한결등학교');
    const base = { ...p, off: 2 };
    let len = 0;
    for (const t of ['ㄱ', '고']) {   // 조합이 ㄱ → 고 로 바뀜
        C.delRange(doc, base, len);
        C.insert(doc, base, t);
        len = t.length;
        assert.equal(text(doc, p), t === 'ㄱ' ? '한결ㄱ등학교' : '한결고등학교');
    }
    C.delRange(doc, base, 0);   // 0 글자는 아무 일 없음
    assert.equal(text(doc, p), '한결고등학교');
});

// 2026-12-22 조합 글자 바꾸기는 쪽 나누기 한 번(replaceRange): 지우기+넣기와 문서·화면·커서가 똑같고 엔진 기록이 안 쌓임
test('조합 글자 바꾸기 replaceRange 는 지우기+넣기와 같은 결과 (2026-12-22)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const lines = Array.from({ length: 60 }, (_, i) => `${i + 1}번째 줄 가나다라`).join('\\n');
    const py = `import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('${lines}', title='회의록'))`;
    const bytes = new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') }));
    const a = new HwpDocument(bytes), b = new HwpDocument(bytes);
    let p = { sec: 0, para: 10, off: 3, cell: null }, q = p, len = 0;
    for (let i = 0; i < 90; i++) {   // 줄이 넘어가 아래 글이 밀릴 만큼
        for (const t of ['ㄱ', '가', '각']) {
            const base = { ...p, off: p.off - len };
            C.delRange(a, base, len); p = C.insert(a, base, t);
            q = C.replaceRange(b, { ...q, off: q.off - len }, len, t);
            len = t.length;
        }
        len = 0;
    }
    assert.deepEqual(q, p);
    assert.deepEqual(C.rect(b, q), C.rect(a, p));
    assert.equal(b.pageCount(), a.pageCount());
    for (let i = 0; i < a.pageCount(); i++) assert.equal(b.renderPageSvg(i), a.renderPageSvg(i));
    assert.deepEqual(b.exportHwpx(), a.exportHwpx());
    assert.ok(b.getEventLog().length < 200, '엔진 기록이 쌓이지 않음');
    assert.equal(C.replaceRange(b, { ...q, off: q.off - 1 }, 1, '').off, q.off - 1);   // 조합 취소 = 지우기만
});

test('replaceRange 는 엔진이 던져도 묶음을 닫음 (엔진 없이)', () => {
    const calls = [];
    const doc = { beginBatch: () => calls.push('시작'), endBatch: () => calls.push('끝'), deleteText: () => '{"ok":true}', insertText: () => { throw new Error('거절'); } };
    assert.throws(() => C.replaceRange(doc, { sec: 0, para: 0, off: 1, cell: null }, 1, '가'), /거절/);
    assert.deepEqual(calls, ['시작', '끝']);
});

// 12-15 선생님 "표에서 화살표로 칸 이동이 안되": ←→ 는 칸 끝에서 옆 칸·표 밖으로, ↑ 는 표 첫 줄에서 표 위 글로 (한컴처럼)
test('표 칸 화살표: 옆 칸·표 밖으로 넘어가기', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title='새 문서'))";
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    let p = { sec: 0, para: 0, off: 0, cell: null };
    p = C.insert(doc, p, '김가온'); p = C.split(doc, p);
    const r = JSON.parse(doc.createTable(0, p.para, 0, 3, 3));   // 1번 문단에 3×3 표, 그 뒤 빈 문단
    const T = r.paraIdx, after = T + 1;
    const at = (i, off = 0) => ({ sec: 0, para: T, off, cell: { pp: T, path: [{ controlIndex: r.controlIdx, cellIndex: i, cellParaIndex: 0 }] } });
    const idx = q => q.cell?.path[0].cellIndex;
    let c = C.insert(doc, at(4), '이하늘');
    assert.equal(c.off, 3);
    assert.equal(idx(C.moveH(doc, c, 1)), 5, '칸 끝에서 → = 오른쪽 칸 처음');
    assert.equal(C.moveH(doc, c, 1).off, 0);
    assert.equal(idx(C.moveH(doc, at(4), -1)), 3, '칸 처음에서 ← = 왼쪽 칸 끝');
    assert.deepEqual(C.moveH(doc, at(5), -1), { ...at(4), off: 3 }, '← 로 들어간 칸은 글 끝에');
    assert.deepEqual(C.moveH(doc, at(0), -1), { sec: 0, para: 0, off: 3, cell: null }, '첫 칸에서 ← = 표 앞 글 끝');
    assert.deepEqual(C.moveH(doc, at(8), 1), { sec: 0, para: after, off: 0, cell: null }, '끝 칸에서 → = 표 뒤 글');
    assert.deepEqual(C.moveH(doc, c, 1, false), c, 'Shift 고르기(cross=false)는 칸 안에서 멈춤');
    assert.deepEqual(C.moveH(doc, { sec: 0, para: 0, off: 3, cell: null }, 1), at(0), '표 앞 글 끝에서 → = 첫 칸');
    assert.equal(idx(C.moveH(doc, { sec: 0, para: after, off: 0, cell: null }, -1)), 8, '표 뒤 글 처음에서 ← = 끝 칸');
    // ↑ 표 첫 줄 → 표 위 글 (표만 든 빈 문단에 멈추지 않음), ↓ 끝 줄 → 표 아래 글
    for (const i of [0, 1, 2]) assert.equal(C.moveV(doc, at(i), -1).pos.para, 0, `${i}번 칸 ↑`);
    assert.equal(idx(C.moveV(doc, at(1), 1).pos), 4, '↓ = 아래 칸');
    assert.equal(C.moveV(doc, at(7), 1).pos.para, after, '끝 줄 ↓ = 표 아래 글');
    assert.ok(C.moveV(doc, { sec: 0, para: after, off: 0, cell: null }, -1).pos.cell, '표 아래 글 ↑ = 표 끝 줄');
});

// 12-15 선생님 "표에서 여러셀을 선택한 경우 Alt+Shift+N은 자간 줄이기, Alt+Shift+W 가 작동하지 않아": 칸 블록이면 글자·문단 모양을 고른 칸 모두에
test('칸 블록 글자·문단 모양은 고른 칸 모두에 (blockSlot)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    const CB = await import('../web/js/hwp/cellblock.js');
    const { applyChar, applyPara, charProps } = await import('../web/js/hwp/core.js');
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title='새 문서'))";
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    const r = JSON.parse(doc.createTable(0, 0, 0, 2, 3));
    const at = i => ({ sec: 0, para: r.paraIdx, off: 0, cell: { pp: r.paraIdx, path: [{ controlIndex: r.controlIdx, cellIndex: i, cellParaIndex: 0 }] } });
    for (const i of [0, 1, 2, 3, 4, 5]) C.insert(doc, at(i), '김가온');
    const table = `0|${r.paraIdx}|${r.controlIdx}`;
    const b = CB.span(doc, table, 0, 4);   // 왼쪽 위 2×2 (0·1·3·4번 칸)
    const s = CB.blockSlot(doc, b, null);
    assert.equal(s.cells.length, 4);
    applyChar(doc, s, { spacings: [-3, -3, -3, -3, -3, -3, -3], bold: true });
    applyPara(doc, s, { alignment: 'center' });
    const cp = i => JSON.parse(doc.getCellCharPropertiesAtByPath(0, r.paraIdx, JSON.stringify(at(i).cell.path), 0));
    const pp = i => JSON.parse(doc.getCellParaPropertiesAtByPath(0, r.paraIdx, JSON.stringify(at(i).cell.path)));
    for (const i of [0, 1, 3, 4]) { assert.equal(cp(i).spacings[0], -3, `${i}번 칸 자간`); assert.equal(cp(i).bold, true); assert.equal(pp(i).alignment, 'center'); }
    for (const i of [2, 5]) { assert.equal(cp(i).spacings[0], 0, `${i}번 칸은 그대로`); assert.notEqual(pp(i).alignment, 'center'); }
    assert.equal(charProps(doc, s).bold, true, '모양 읽기는 블록 첫 칸');
});

// 12-15 선생님 "백스페이스를 누르면 빈페이지가 삭제되지 않고 유지되": 표 바로 뒤 빈 문단은 Backspace 로 지움
test('표 뒤 빈 문단 Backspace — 다음 쪽 빈 문단은 지워 빈 쪽이 사라짐 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const make = rows => { const d = HwpDocument.createEmpty(); d.createBlankDocument(); d.insertText(0, 0, 0, '표'); return { d, t: JSON.parse(d.createTable(0, 0, 1, rows, 2)) }; };
    const end = d => ({ sec: 0, para: d.getParagraphCount(0) - 1, off: 0, cell: null });
    // 표가 첫 쪽을 꽉 채워 표 뒤 빈 문단들이 둘째 쪽에 있음 (가짜 표 49줄)
    const { d, t } = make(49);
    assert.equal(d.pageCount(), 2);
    let p = C.backspace(d, { sec: 0, para: t.paraIdx + 1, off: 0, cell: null });
    assert.equal(p.cell?.pp, t.paraIdx, '커서는 표 끝 칸으로');
    assert.equal(p.cell.path[0].cellIndex, 97);
    p = C.backspace(d, end(d));
    assert.ok(p, '문서 끝 빈 문단도 빈 쪽이면 지움');
    assert.equal(d.getParagraphCount(0), t.paraIdx + 1);
    assert.equal(d.pageCount(), 1, '빈 쪽이 사라짐');
    // 표와 같은 쪽의 문서 끝 빈 문단은 그대로 (표 아래 글 쓸 자리)
    const s = make(3);
    assert.ok(C.backspace(s.d, { sec: 0, para: s.t.paraIdx + 1, off: 0, cell: null }), '끝이 아닌 빈 문단은 지움');
    assert.equal(C.backspace(s.d, end(s.d)), null);
    assert.equal(s.d.getParagraphCount(0), s.t.paraIdx + 2);
    // 글이 있는 문단은 그대로
    s.d.insertText(0, s.t.paraIdx + 1, 0, '김가온');
    assert.equal(C.backspace(s.d, { sec: 0, para: s.t.paraIdx + 1, off: 0, cell: null }), null);
});

test('표 위의 빈 줄 지우기: 가운데·문서 맨 앞, 글이 있으면 그대로', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title='새 문서'))";
    const blank = new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') }));
    const at = para => ({ sec: 0, para, off: 0, cell: null });
    for (const key of [C.del, C.backspace]) {   // 맨 앞 빈 줄 + 가운데 맞춘 표
        const doc = new HwpDocument(blank);
        doc.splitParagraph(0, 0, 0);
        doc.createTable(0, 1, 0, 2, 2);
        doc.applyParaFormat(0, 1, JSON.stringify({ alignment: 'center' }));
        const n = doc.getParagraphCount(0), size = doc.getPageInfo(0);
        const p = key(doc, at(0));
        assert.equal(doc.getParagraphCount(0), n - 1);
        assert.deepEqual([p.para, p.cell.pp, p.cell.path[0].cellIndex], [0, 0, 0]);   // 커서는 표 첫 칸
        assert.equal(JSON.parse(doc.getParaPropertiesAt(0, 0)).alignment, 'center');
        const again = new HwpDocument(doc.exportHwpx());
        assert.equal(again.getPageInfo(0), size);   // 쪽 여백 등 구역 설정이 남음
        assert.equal(key(again, at(0)), null);      // 이제 지울 빈 줄이 없음
    }
    const doc = new HwpDocument(blank);
    doc.insertText(0, 0, 0, '앞');
    doc.splitParagraph(0, 0, 1);
    doc.splitParagraph(0, 1, 0);
    doc.createTable(0, 2, 0, 2, 2);
    const n = doc.getParagraphCount(0);
    assert.equal(C.del(doc, at(1)).cell.pp, 1);
    assert.equal(doc.getParagraphCount(0), n - 1);
    assert.equal(C.del(doc, { ...at(0), off: 1 }), null);   // 글이 있는 줄은 표와 합치지 않음
});
