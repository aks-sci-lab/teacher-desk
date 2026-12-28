// 미제출 명단 창(web/js/views/evalmissing.js): 고른 반·상태만 보이고, 보이는 그대로 복사·인쇄 (2026-12-28)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const data = { title: '탐구 보고서', kind: 'tablet', classes: [
    { cls: '1-1', state: 'closed', total: 5, sent: 2, roster: true, odd: ['10199 (명렬에 없음)'], failed: false, students: [
        { no: 2, name: '이하늘', state: 'unsent', note: '' }, { no: 3, name: '박나래', state: 'blank', note: '재응시 1/5' }, { no: 5, name: '정라온', state: 'blank', note: '' }] },
    { cls: '1-2', state: 'open', total: 1, sent: 1, roster: true, odd: [], failed: false, students: [] },
    { cls: '1-3', state: 'draft', total: 4, sent: 0, roster: true, odd: [], failed: false, students: [] }] };
const calls = [];
const srv = { fresh: true, forms: [], webErr: '' };
const dom = installDom((method, path) => {
    calls.push(path);
    if (path === '/api/evalmissing/web') {
        if (srv.webErr) throw new Error(srv.webErr);
        // 가짜 화면은 ? 뒤를 떼므로 목록과 명단을 한 답에 담음
        return { ...structuredClone(data), kind: 'web', fresh: true, odd: ['20901 딴반이(다 냄, 명렬에 없는 학번)'], forms: srv.forms };
    }
    return { ...structuredClone(data), fresh: srv.fresh };
});
globalThis.Option ??= class {};
const { openMissing, copyText, tableRows, pickRows, classLine } = await import('../web/js/views/evalmissing.js');
const settle = () => new Promise(r => setTimeout(r, 20));
const button = text => dom.doc.body.querySelectorAll('button').find(b => b.textContent.startsWith(text));

test('복사 글과 표: 반마다 제출 안 함·작성 안 함을 나누고 비고를 뺄 수 있음', () => {
    assert.equal(copyText(data.title, data.classes, '오늘 10:00'),
        '[1-1] 탐구 보고서 안 낸 학생 3명 (오늘 10:00 기준)\n- 제출 안 함 1명: 2번 이하늘\n- 작성 안 함 2명: 3번 박나래(재응시 1/5), 5번 정라온');
    assert.doesNotMatch(copyText(data.title, data.classes, '', false), /재응시/);
    assert.deepEqual(tableRows('가', pickRows(data, { state: 'unsent' })), [['평가', '반', '번호', '이름', '상태', '비고'], ['가', '1-1', 2, '이하늘', '제출 안 함', '']]);
    assert.match(classLine(data.classes[2]), /아직 학생에게 열지 않았어요/);
});

test('창: 받아 둔 기록 → 새로 받은 답 차례로 부르고, 반·상태 칩으로 좁힘', async () => {
    openMissing({ evals: [{ label: '탐구 보고서', draft: 4 }], cls: '1-1' });
    await settle();
    assert.deepEqual(calls.filter(c => !c.endsWith('/web')), ['/api/evalmissing', '/api/evalmissing']);   // 가짜 화면은 ? 뒤를 떼고 알려 줌
    const body = () => dom.doc.body.querySelectorAll('.em-body')[0].textContent;
    assert.match(body(), /1-15명 중 2명 냄제출 안 함 12이하늘작성 안 함 23박나래재응시 1\/55정라온누구인지 확인할 답 1개/);
    assert.doesNotMatch(body(), /1-2/);
    button('작성 안 함').click();
    assert.doesNotMatch(body(), /이하늘/);
    assert.equal(button('인쇄').disabled, false);
    button('1-2').click();
    assert.equal(button('인쇄').disabled, true);   // 뽑을 학생이 없으면 못 누름
    button('모든 반').click();
    button('모두').click();
    assert.match(body(), /1-2.*모두 냈어요.*1-3아직 학생에게 열지 않았어요/);
});

test('클라우드에 연결되지 않으면 받아 둔 기록이라고 알림', async () => {
    dom.doc.body.replaceChildren();
    srv.fresh = false;
    openMissing({ evals: [{ label: '탐구 보고서', draft: 4 }] });
    await settle();
    assert.match(dom.doc.body.textContent, /마지막으로 받아 둔 기록으로 보여요/);
});

test('데스크 평가가 없어도 웹페이지로 받은 자기 평가서를 바로 보임', async () => {
    dom.doc.body.replaceChildren();
    srv.fresh = true;
    srv.forms = [{ id: 'f1', title: '2학기 자기 평가서', day: '2026-12-09', status: 'open' }, { id: 'f2', title: '1학기', day: '', status: 'closed' }];
    openMissing({ evals: [] });
    await settle();
    const text = dom.doc.body.textContent;
    assert.match(text, /웹페이지로 받은 자기 평가서|2학기 자기 평가서/);
    assert.match(text, /1학기 \(마감\)/);
    assert.match(text, /이하늘/);
    assert.match(text, /대상이 아닌 반의 답 1개: 20901 딴반이/);
    assert.match(text, /지금 다시 받아 오기/);
    const n = calls.length;
    button('지금 다시').click();
    await settle();
    assert.equal(calls.length, n + 1);
});

test('웹페이지 목록을 못 불러와도 데스크 평가 명단은 보임', async () => {
    dom.doc.body.replaceChildren();
    srv.webErr = '인터넷 없음';
    openMissing({ evals: [{ label: '탐구 보고서', draft: 4 }] });
    await settle();
    assert.match(dom.doc.body.textContent, /목록은 불러오지 못했어요.*이하늘/);
});
