// 📄 문서 만들기 카드: 양식 하나와 참고 자료 여럿을 따로 (web/js/aidock-doccard.js, 선생님 2026-12-28) + 참고할 파일·폴더 직접 지정 (refpick.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const calls = [];
const D = '2026학년도/고교학점제';
const file = (name, more = {}) => ({ path: `${D}/${name}`, name, dir: D, mtime: 1796515200, ...more });
let folder = null, ai = { why: '', slow: false };
installDom((method, path, body) => {
    calls.push([method, path, body]);
    if (path === '/api/docmake/folder') return folder;
    if (path === '/api/slide-talk') return { decks: [], ai };
    if (path === '/api/docmake/write') return { name: '새 문서.hwpx', path: 'x' };
    return {};
});
const { actionCard } = await import('../web/js/aidock-actions.js');
const { refRows } = await import('../web/js/aidock-doccard.js');
const { createRefList } = await import('../web/js/refpick.js');
const { goesNow, docCtx } = await import('../web/js/aidock-docask.js');
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const button = (n, re) => n.querySelectorAll('button').find(b => re.test(b.textContent) && !b.hidden);
const rows = n => n.querySelectorAll('.rfp-row');
const checked = n => rows(n).filter(r => r.querySelector('input').checked).map(r => r.querySelector('.rfp-name').textContent);
const slot = n => n.querySelector('.dfc-slot').textContent;

const FORM = file('결과 보고서(00고).hwp', { form: 1 }), LAST = file('2025 결과 보고서(가온고).hwp', { old: 2025 }), PLAN = file('운영 계획.hwp'), FAIR = file('박람회 결과.hwp');
const card = (files = [FORM, LAST, PLAN, FAIR], more = {}) => actionCard({ kind: 'doc', task: '결과 보고서', files: files.map(f => ({ ...f })), left: 0, warn: [], ...more }, { done() {}, scroll() {} });

test('양식으로 보이는 파일은 양식 자리에, 나머지는 참고 자료에 체크되어 나온다', () => {
    const n = card();
    assert.match(slot(n), /결과 보고서\(00고\)\.hwp/);
    assert.deepEqual(checked(n), [LAST.name, PLAN.name, FAIR.name]);
    assert.ok(!rows(n).some(r => r.textContent.includes(FORM.name)));
    assert.match(rows(n)[0].textContent, /짜임만 참고 \(2025학년도\)/);
    assert.ok(button(n, /^양식에 채우기$/));
});

test('양식 없이로 바꾸면 새 문서로 쓰고, 다른 파일을 한 번 눌러 양식으로 올린다', () => {
    const n = card();
    button(n, /양식 없이/).click();
    assert.match(slot(n), /없음/);
    assert.ok(button(n, /^새 문서로 만들기$/));
    assert.ok(!checked(n).includes(FORM.name));   // 빈 서식을 참고 자료로 보내지 않음
    button(rows(n).find(r => r.textContent.includes(PLAN.name)), /^양식으로$/).click();
    assert.match(slot(n), /운영 계획\.hwp/);
    assert.deepEqual(checked(n), [LAST.name, FAIR.name]);
    button(n, /양식 없이/).click();
    assert.ok(checked(n).includes(PLAN.name));    // 양식에서 빼면 다시 참고 자료로
});

test('학생 이름이 확실히 나오는 파일은 양식 자리에 먼저 놓지 않고, 같은 이름의 다른 종류는 하나만 체크한다', () => {
    assert.match(slot(card([{ ...FORM, student: ['김가온', true] }, PLAN])), /없음/);
    assert.deepEqual(refRows([file('가.hwp'), file('가.pdf'), file('나.hwp')]).map(f => f.preset), [true, false, true]);
});

test('폴더를 지정하면 할 일을 같이 보내 관련 있는 파일만 체크하고, 미리 체크한 추천은 비킨다', async () => {
    calls.length = 0;
    folder = { files: [{ ...file('회의록.hwp'), why: [], preset: true }, { ...file('상담 기록.hwp'), why: ['학생 정보가 있을 수 있음'], preset: false }], student: 1, old: 2 };
    const list = createRefList({ files: [{ ...PLAN, preset: true }, FAIR], task: () => '결과 보고서' });
    assert.deepEqual(list.picked().map(f => f.name), [PLAN.name]);
    list.addFile(FAIR);                       // 직접 고른 것은 남음
    await list.addFolder(D);
    assert.deepEqual(calls.at(-1), ['POST', '/api/docmake/folder', { dir: D, task: '결과 보고서' }]);
    assert.deepEqual(list.picked().map(f => f.name), [FAIR.name, '회의록.hwp']);
    assert.match(list.node.querySelector('.rfp-dirs').textContent, /고교학점제.*학생 정보가 있을 수 있는 1개는 꺼 뒀어요\. 2년 넘은 문서 2개는 뺐어요/s);
    button(list.node, /^✕$/).click();         // 폴더를 빼면 처음 추천으로
    assert.deepEqual(list.picked().map(f => f.name).sort(), [FAIR.name, PLAN.name].sort());
});

test('끌어 놓은 파일은 맨 위에 체크되고, 못 읽는 파일과 넘치는 수는 까닭을 말한다', () => {
    const list = createRefList({ files: [{ ...PLAN, preset: true }], max: 2 });
    assert.equal(list.addFile({ path: 'a/사진.jpg', name: '사진.jpg' }), false);
    assert.match(list.node.textContent, /읽지 못하는 파일/);
    assert.equal(list.addFile({ path: 'a/새 자료.hwp', name: '새 자료.hwp' }), true);
    assert.equal(rows(list.node)[0].querySelector('.rfp-name').textContent, '새 자료.hwp');
    assert.equal(list.addFile({ path: 'a/또.hwp', name: '또.hwp' }), false);
    assert.match(list.node.textContent, /2개까지/);
});

test('서식을 붙이고 써 달라고 하면 새 문서로 바로 쓰지 않고 카드의 양식 자리에 놓는다', () => {
    const at = (...names) => ({ helper: () => null, turns: () => [], files: { used: () => names.map((name, id) => ({ id, name, file: {} })), take() {} } });
    const plan = () => ({ kind: 'doc', go: true, where: 'new', task: '결과 보고서', files: [] });
    let p = plan();
    assert.equal(goesNow(p, '결과 보고서 써 줘', at('결과 보고서 서식(00고).hwp')), false);
    assert.deepEqual([p.form.name, p.nofile], ['결과 보고서 서식(00고).hwp', false]);
    p = plan();
    goesNow(p, '결과 보고서 써 줘', at('결과 보고서 서식.hwp', '실적.xlsx'));
    assert.equal(p.nofile, true);             // 같이 붙인 파일이 참고 자료
    assert.equal(goesNow(plan(), '결과 보고서 써 줘', at('실적.xlsx')), true);
    assert.equal(goesNow({ ...plan(), task: '설문지 양식' }, '설문지 양식 만들어 줘', at('옛 양식.hwp')), true);
    assert.equal(docCtx(at('서식.hwp'), true).form, true);
    assert.equal(docCtx(at('실적.xlsx'), true).form, false);
});

test('[슬라이드]를 고르면 걸리는 시간을, 쓸 수 없는 AI 면 까닭과 [설정 열기]를 보인다', async () => {
    calls.length = 0;
    const n = card(), say = () => n.querySelector('.dfc-say').textContent;
    assert.equal(calls.length, 0);            // 한글 문서일 때는 묻지 않음
    button(n, /^슬라이드$/).click();
    await tick();
    assert.match(say(), /1~2분.*1분쯤/);
    button(n, /^슬라이드 만들기$/).click();
    await tick();
    const sent = calls.find(c => c[0] === 'POST' && c[1] === '/api/slide-talk')[2];
    assert.deepEqual(sent.files, [LAST, PLAN, FAIR, FORM].filter(f => checked(n).includes(f.name)).map(f => f.path));   // 서버는 경로만 받음(12-29 '8개까지예요' 로 막히던 것)
    assert.ok(sent.files.length);
    ai = { why: '이 PC 의 LM Studio 로는 원고를 쓸 수 없어요', slow: false };
    button(n, /^한글 문서$/).click();
    button(n, /^슬라이드$/).click();
    await tick();
    assert.match(say(), /LM Studio 로는.*설정 열기/);
});
