// 12-25 쓰려다 그만둔 받는 사람이 다음 쪽지에 남아 파일을 함께 받던 고장 (web/js/views/messenger.js startWrite·msgdraft.js dropIdle)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const P = (name, dept) => ({ label: `(${name})1`, dept, name });
const people = [P('김가온', '교무부'), P('이하늘', '학년부'), P('정다온', '교육과정부'), P('한서진', '교무부'), P('한서진', '행정실')];
const sent = [];
const { doc } = installDom(async (method, path, body) => {
    if (path === '/api/messenger/people') return { people, recent: [] };
    if (path === '/api/messenger/attach-work') return { id: `k/${body.path}`, name: body.path, path: body.path, size: 10 };
    if (path === '/api/messenger/send') { sent.push(body); return { text: '보냈습니다.', check: { state: 'ok', text: '' } }; }
    return path.startsWith('/api/items') ? [] : {};
});
Object.defineProperty(doc.body.constructor.prototype, 'clientWidth', { value: 300, configurable: true });   // 왼쪽 메신저 칸 너비 (한 칸 모양)
const { writeWithFiles, fillMemo } = await import('../web/js/views/messenger.js');
const { newDraft, dropIdle, idle, holding } = await import('../web/js/views/msgdraft.js');
const { pickPeople } = await import('../web/js/views/msgwho.js');
const wait = async ok => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()); };
const mc = () => doc.body.querySelectorAll('.mc').at(-1);
const chips = () => mc()?.querySelectorAll('.mc-chip').map(x => x.textContent.replace(/×$/, '')) || [];
const FILE = [{ path: 'a.hwp', name: 'a.hwp' }];

test('받는 사람만 고르고 만 초안은 버리고, 쓴 것·붙인 것·붙이는 중인 것은 남긴다', async () => {
    const d = newDraft();
    d.to.push(people[0]);
    assert.ok(idle(d));
    await holding(d, async () => { dropIdle(d); assert.equal(d.to.length, 1, '파일을 붙이는 중'); });
    d.body = '쓰던 글';
    dropIdle(d);
    assert.equal(d.to.length, 1);
    d.body = ' ';
    dropIdle(d);
    assert.equal(d.to.length, 0);
});

test('[쪽지로]로 고른 분만 받고, 쓰던 쪽지에 더해지면 받는 분을 모두 적는다', async () => {
    await writeWithFiles([], [people[0]]);          // 김가온을 고르고 그만둠
    await writeWithFiles(FILE, [people[1]]);         // 다른 분께 파일
    await wait(() => mc()?.querySelector('.mc-files').textContent.includes('a.hwp'));
    assert.deepEqual(chips(), ['이하늘학년부']);
    assert.equal(mc().querySelector('.mc-send').textContent, '보내기 → 이하늘');
    assert.ok(mc().querySelector('.mc-all').hidden);
    await writeWithFiles([], [people[2]]);          // 파일이 붙은(쓰던) 쪽지에 한 분 더
    await wait(() => chips().length === 2);
    assert.equal(mc().querySelector('.mc-all').textContent, '쓰던 쪽지에 받는 분을 더했어요. 받는 분 2명: 이하늘, 정다온');
    assert.equal(sent.length, 0);
});

test('AI 채팅에서 부탁한 쪽지는 쓰기 칸을 채워 열기만 하고, 쓰던 쪽지는 남기고, 같은 이름은 고르게 한다', async () => {
    await fillMemo({ to: '김가온, 한서진, 박없음', title: '회의', body: '내일 3시입니다' });
    await wait(() => chips()[0] === '김가온교무부');
    assert.equal(mc().querySelector('.mc-body').value, '내일 3시입니다');
    assert.match(mc().querySelector('.mc-wait').textContent, /쓰던 쪽지 → 이하늘/);   // 앞 시험에서 쓰던 것
    const asks = () => mc().querySelectorAll('.mc-ask');
    assert.equal(asks().length, 2);
    mc().querySelector('.mc-send').click();
    assert.match(mc().querySelector('.mc-status').textContent, /한서진, 박없음 선생님을 고르거나/);
    asks()[0].querySelectorAll('button').find(b => b.textContent === '행정실').click();
    assert.deepEqual(chips(), ['김가온교무부', '한서진행정실']);
    asks()[0].querySelector('.mc-x').click();   // 주소록에 없는 분은 빼기
    assert.equal(asks().length, 0);
    assert.equal(sent.length, 0);                // 보내기는 선생님이
});

test('부서 전체는 나 빼고, 받는 사람을 못 알아들었으면 빈 칸으로', () => {
    assert.deepEqual(pickPeople('교무부', people, { group: true, me: '한서진' }).to.map(p => p.name), ['김가온']);
    assert.deepEqual(pickPeople('', people), { to: [], ask: [] });
});
