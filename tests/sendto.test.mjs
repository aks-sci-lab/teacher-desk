// '최근 쪽지를 주고받은 분' 단추 (web/js/sendto.js): 조직도에 있는 분만, 이름이 같은 분이 둘이면 부서를 보고 고르게
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const people = [['(김가온)1', '교무부', '김가온'], ['(이하늘)2', '학년부', '이하늘'], ['(이하늘)9', '행정실', '이하늘']].map(([label, dept, name]) => ({ label, dept, name }));
const { doc } = installDom(async (m, path) => (path === '/api/messenger/people' ? { people, recent: ['없는분', '이하늘', '김가온'] } : {}));
const { sendToPopup } = await import('../web/js/sendto.js');

test('없는 분은 빼고, 이름이 같은 분은 아래 목록으로', async () => {
    await sendToPopup(doc.createElement('button'), [{ name: 'a.hwp', path: 'a.hwp' }]);
    const btns = doc.body.querySelectorAll('.st-person');
    assert.deepEqual(btns.map(b => b.textContent), ['이하늘', '김가온']);
    btns[0].click();
    assert.deepEqual(doc.body.querySelectorAll('.fp-row').map(r => r.textContent), ['이하늘학년부', '이하늘행정실']);
});
