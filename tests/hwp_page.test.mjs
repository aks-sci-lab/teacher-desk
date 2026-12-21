// 쪽 모양 계산 (web/js/hwp/pageops.js, K3 2026-12-15) — 편집 용지·쪽 번호·머리말/꼬리말.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_page.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as P from '../web/js/hwp/pageops.js';

const dir = process.env.RHWP_DIR;

test('mm·용지 이름·바뀐 글 범위 (엔진 없이)', () => {
    assert.equal(P.toMm(59528), 210);
    assert.equal(P.toMm(84186), 297);
    assert.equal(P.toMm(8504), 30);
    assert.equal(P.toHu(210), 59528);
    assert.equal(P.paperName(210, 297), 'A4');
    assert.equal(P.paperName(297, 210), 'A4', '가로로 적어도 A4');
    assert.equal(P.paperName(257, 364), 'B4');
    assert.equal(P.paperName(200, 300), '', '목록에 없으면 사용자 정의');
    assert.deepEqual(P.textDiff('가짜고등학교', '가짜중학교'), { from: 2, to: 4, text: '중' });
    assert.deepEqual(P.textDiff('같음', '같음'), { from: 2, to: 2, text: '' });
    assert.deepEqual(P.textDiff('', '새 글'), { from: 0, to: 0, text: '새 글' });
    assert.deepEqual(P.hfPos('첫줄\n둘째', 4), [1, 1]);
    assert.deepEqual(P.hfPos('첫줄\n둘째', 2), [0, 2]);
    assert.deepEqual(P.hfPos('첫줄', 0), [0, 0]);
});

async function engine() {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    return HwpDocument;
}
const svgText = svg => (svg.match(/<text[^>]*>[^<]*<\/text>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('');
const clone = o => JSON.parse(JSON.stringify(o));

test('편집 용지·쪽 번호·머리말·꼬리말을 바꾸고 hwp·hwpx 로 저장해도 그대로, 되돌리기도 됨 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const HwpDocument = await engine();
    const doc = HwpDocument.createEmpty();
    doc.createBlankDocument();
    doc.insertText(0, 0, 0, '본문 첫 줄 김가온');
    const a = P.readPage(doc, 0, 0);
    assert.equal(P.paperName(a.paper.w, a.paper.h), 'A4');
    assert.equal(a.paper.landscape, false);
    assert.equal(a.paper.marginLeft, 30);
    assert.deepEqual(a.num, { pos: 0, fmt: 0, dash: false, start: 0 });
    assert.equal(a.head.exists, false);
    assert.deepEqual(P.writePage(doc, a, clone(a)), [], '아무것도 안 바꾸면 그대로');

    const snap = doc.saveSnapshot();
    const b = clone(a);
    b.paper.landscape = true;
    b.paper.marginLeft = 20;
    b.num = { pos: 5, fmt: 0, dash: true, start: 0 };
    b.head = { ...b.head, text: '가짜고등학교 업무\n둘째 줄', align: 'center' };
    b.foot = { ...b.foot, text: '꼬리 글', align: 'right' };
    assert.deepEqual(P.writePage(doc, a, b), ['편집 용지', '쪽 번호', '머리말', '꼬리말']);
    const info = JSON.parse(doc.getPageInfo(0));
    assert.ok(info.width > info.height, '가로 용지는 화면도 넓게');
    const c = P.readPage(doc, 0, 0);
    assert.equal(c.paper.landscape, true);
    assert.equal(c.paper.marginLeft, 20);
    assert.equal(c.paper.w, 210, '폭·길이는 세로 기준 그대로 (한컴과 같음)');
    assert.deepEqual(c.num, { pos: 5, fmt: 0, dash: true, start: 0 });
    assert.equal(c.head.text, '가짜고등학교 업무\n둘째 줄');
    assert.equal(c.head.align, 'center');
    assert.equal(c.foot.align, 'right');
    assert.match(svgText(doc.renderPageSvg(0)), /-1-/, '쪽 그림에 - 1 -');

    // 머리말 일부만 고치기: 바뀐 가운데만 바꿈 (둘째 줄·정렬 그대로)
    const d = clone(c);
    d.head.text = '가짜중학교 업무\n둘째 줄';
    d.num.fmt = 8;
    d.num.start = 3;
    assert.deepEqual(P.writePage(doc, c, d), ['쪽 번호', '머리말']);
    const e = P.readPage(doc, 0, 0);
    assert.equal(e.head.text, '가짜중학교 업무\n둘째 줄');
    assert.equal(e.head.align, 'center', '글만 고쳐도 정렬은 그대로');
    assert.equal(e.num.start, 3);
    assert.match(svgText(doc.renderPageSvg(0)), /-다-/, '시작 번호 3 → 가, 나, 다 모양으로 "다"');

    // 저장 → 다시 열어도 그대로
    for (const kind of ['hwp', 'hwpx']) {
        const r = kind === 'hwp' ? doc.exportHwpWithReport() : doc.exportHwpxWithReport();
        assert.equal(JSON.parse(r.contentLoss()).count, 0, `${kind} 저장에서 빠진 것 없음`);
        const back = new HwpDocument(r.takeBytes());
        const g = P.readPage(back, 0, 0);
        assert.equal(g.paper.landscape, true, `${kind} 가로`);
        assert.equal(g.paper.marginLeft, 20, `${kind} 왼쪽 여백`);
        assert.deepEqual(g.num, { pos: 5, fmt: 8, dash: true, start: 3 }, `${kind} 쪽 번호`);
        assert.equal(g.head.text, '가짜중학교 업무\n둘째 줄', `${kind} 머리말`);
        assert.equal(g.foot.text, '꼬리 글', `${kind} 꼬리말`);
    }

    // 머리말 비우면 지움, 쪽 번호 없음
    const f = clone(e);
    f.head.text = '';
    f.num.pos = 0;
    assert.deepEqual(P.writePage(doc, e, f), ['쪽 번호', '머리말']);
    const g = P.readPage(doc, 0, 0);
    assert.equal(g.head.exists, false);
    assert.equal(g.num.pos, 0);
    assert.doesNotMatch(svgText(doc.renderPageSvg(0)), /-다-/, '쪽 번호가 안 보임');

    // 되돌리기 (편집기 change() 의 엔진 스냅숏): 처음 모양으로
    doc.restoreSnapshot(snap);
    doc.discardSnapshot(snap);
    const h = P.readPage(doc, 0, 0);
    assert.equal(h.paper.landscape, false);
    assert.equal(h.head.exists, false);
    assert.equal(h.foot.exists, false);
    assert.equal(h.num.pos, 0);

    // 빠른 단추 '가로'
    assert.equal(P.toggleLandscape(doc, 0), true);
    assert.equal(P.toggleLandscape(doc, 0), false);
});

test('이미 있는 머리말(홀수 쪽만)은 새로 만들지 않고 그것을 고침 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const HwpDocument = await engine();
    const doc = HwpDocument.createEmpty();
    doc.createBlankDocument();
    doc.insertText(0, 0, 0, '본문');
    JSON.parse(doc.createHeaderFooter(0, true, 2));
    doc.insertTextInHeaderFooter(0, true, 2, 0, 0, '홀수 머리말');
    const a = P.readPage(doc, 0, 0);
    assert.equal(a.head.exists, true);
    assert.equal(a.head.applyTo, 2);
    assert.equal(a.head.side, '홀수 쪽');
    const b = clone(a);
    b.head.text = '홀수 머리말 고침';
    assert.deepEqual(P.writePage(doc, a, b), ['머리말']);
    assert.equal(JSON.parse(doc.getHeaderFooter(0, true, 2)).text, '홀수 머리말 고침');
    assert.equal(JSON.parse(doc.getHeaderFooter(0, true, 0)).exists, false, '양 쪽 머리말을 새로 만들지 않음');
});
