// 덱을 보여 주는 틀(web/js/slides/deckframe.js·web/deck.html): 스크립트를 못 쓰게 막은 채로 남는지, 눌러 나오는 차례
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SANDBOX, stepsOf } from '../web/js/slides/deckframe.js';

const read = p => readFileSync(new URL(`../web/${p}`, import.meta.url), 'utf8');

test('틀은 스크립트와 바깥 주소를 막음', () => {
    assert.equal(SANDBOX, 'allow-same-origin');
    const html = read('deck.html');
    assert.match(html, /content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"/);
    assert.doesNotMatch(html, /<script|https?:\/\//i);
    assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<style'));
});

test('데스크 화면에는 덱의 글을 바로 넣지 않음', () => {
    assert.doesNotMatch(read('js/views/lesson-decks.js'), /innerHTML|insertAdjacentHTML|\.html\b|srcdoc/);
});

test('차례: 번호 없는 줄은 하나씩, 같은 번호는 함께', () => {
    assert.deepEqual(stepsOf([null, null]), [[0], [1]]);
    assert.deepEqual(stepsOf(['2', '1', '1', '10']), [[1, 2], [0], [3]]);
    assert.deepEqual(stepsOf(['1', null]), [[1], [0]]);
    assert.deepEqual(stepsOf([]), []);
});
