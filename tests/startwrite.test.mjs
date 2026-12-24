// 12-25 쓰려다 그만둔 받는 사람이 다음 쪽지에 남아 파일을 함께 받던 고장 (web/js/views/messenger.js startWrite·msgdraft.js dropIdle)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const P = (name, dept) => ({ label: `(${name})1`, dept, name });
const people = [P('김가온', '교무부'), P('이하늘', '학년부'), P('정다온', '교육과정부')];
const sent = [];
const { doc } = installDom(async (method, path, body) => {
    if (path === '/api/messenger/people') return { people, recent: [] };
    if (path === '/api/messenger/attach-work') return { id: `k/${body.path}`, name: body.path, path: body.path, size: 10 };
    if (path === '/api/messenger/send') { sent.push(body); return { text: '보냈습니다.', check: { state: 'ok', text: '' } }; }
    return path.startsWith('/api/items') ? [] : {};
});
Object.defineProperty(doc.body.constructor.prototype, 'clientWidth', { value: 300, configurable: true });   // 왼쪽 메신저 칸 너비 (한 칸 모양)
const { writeWithFiles } = await import('../web/js/views/messenger.js');
const { newDraft, dropIdle, idle, holding } = await import('../web/js/views/msgdraft.js');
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
