// 차시 슬라이드 (web/js/slides/): 화면 없이 되는 계산과, 교실용 파일에 들어가면 안 되는 것. 원고는 지어낸 것
import test from 'node:test';
import assert from 'node:assert/strict';
import { richParts, blanks, eqAt, halves, eqGroups, judge, lostSay } from '../web/js/slides/split.js';
import { parseFaces, inRange } from '../web/js/slides/fonts.js';
import { buildHtml, playScript } from '../web/js/slides/export.js';
import { drawSlide, raise } from '../web/js/slides/draw.js';
import { noteParts } from '../web/js/slides/scene.js';
import { player } from '../web/js/slides/player.js';
import { Node } from './fake_dom.mjs';

test('글 속 $식$ 나누기: 달러 글자와 짝 없는 $ 는 글자로', () => {
    assert.deepEqual(richParts('속력 $v$ 는 $\\frac{1}{2}$'), [{ text: '속력 ' }, { tex: 'v' }, { text: ' 는 ' }, { tex: '\\frac{1}{2}' }]);
    assert.deepEqual(richParts('값 \\$5 와 $x'), [{ text: '값 $5 와 $x' }]);
    assert.deepEqual(richParts(''), []);
});

test('빈칸 괄호는 좁아지지 않음', () => {
    assert.equal(blanks('물은 ( ) 이다 (가)'), `물은 (${'\u00a0'.repeat(14)}) 이다 (가)`);
    assert.equal(blanks(`(${' '.repeat(20)})`).length, 22);
});

test("맨 바깥 첫 '=' 에서 나누기", () => {
    assert.equal(eqAt('U=k'), 1);
    assert.equal(eqAt('\\sum_{i=1}^{n} x_i=3'), 18);
    assert.equal(eqAt('\\left(a=b\\right)'), -1);
    assert.equal(eqAt('\\begin{matrix}a=b\\end{matrix}'), -1);
    assert.deepEqual(halves('U=k'), ['U{}', '{}=k']);
    assert.deepEqual(halves('=k'), ['', '{}=k']);
    assert.equal(halves('a+b'), null);
});

test("'=' 맞춤 묶음: 이어지는 줄끼리, 번호가 나오면 닫힘", () => {
    const eq = (id, tex, more = {}) => ({ id, t: 'eq', tex, ...more });
    const ids = list => eqGroups(list).map(g => g.map(x => x.id).join(''));
    assert.deepEqual(ids([eq('a', 'U=1'), { t: 'label' }, eq('b', '=2'), eq('c', '=3', { no: '(1)' }), eq('d', '=4')]), ['abc', 'd']);
    assert.deepEqual(ids([eq('a', 'U=1'), eq('b', 'K=2'), eq('c', 'K=3')]), ['a', 'bc']);
    assert.deepEqual(ids([eq('a', 'U=1', { of: '(1)' }), eq('b', 'K=2', { of: '(1)' }), eq('c', '=3', { of: '(2)' })]), ['ab', 'c']);
});

const item = (id, l, t, r, b, more = {}) => ({ id, t: 'text', box: { l, t, r, b }, col: { l: 128, r: 928 }, ...more });

test('재기: 넘침·단보다 넓은 식·겹침·못 그린 식', () => {
    const cols = [{ l: 128, r: 928 }, { l: 992, r: 1792 }];
    const got = judge({ cols, bad: 1, items: [item('a', 128, 300, 928, 1000), item('b', 128, 990, 500, 1040), item('c', 128, 500, 1900, 560, { t: 'eq' })] });
    assert.deepEqual(got.over, { down: 88, right: 108 });
    assert.deepEqual(got.wide, ['c']);
    assert.deepEqual(got.clash, [['a', 'b'], ['a', 'c']]);
    assert.equal(got.say.length, 5);
    const free = [item('a', 128, 300, 700, 800, { free: true }), item('b', 128, 300, 700, 800, { free: true })];
    assert.deepEqual(judge({ cols, items: free }).clash, []);   // 밑그림 위에 일부러 겹친 그림
});

test('재기: 채움은 단마다 맨 아래 항목까지, 여는 질문·확인 장은 안 봄', () => {
    const cols = [{ l: 128, r: 928 }, { l: 992, r: 1792 }];
    const items = [item('a', 128, 300, 900, 952), item('b', 992, 300, 1500, 540, { col: { l: 992, r: 1792 } })];
    const got = judge({ cols, items });
    assert.equal(got.fill, 0.75);
    assert.equal(got.sparse, false);
    const low = [item('a', 128, 300, 900, 400)];
    assert.equal(judge({ cols, items: low }).sparse, true);
    assert.equal(judge({ kind: 'ask', cols, items: low }).sparse, false);
    assert.deepEqual(judge({ cols: [], items: [] }).say, []);
});

test('글꼴 조각 고르기', () => {
    const [f] = parseFaces("@font-face { font-family: 'Noto Sans KR'; src: url(./files/a-0-400-normal.woff2) format('woff2'), url(./files/a.woff) format('woff'); unicode-range: U+AC00-AC10,U+41; }");
    assert.equal(f.file, 'files/a-0-400-normal.woff2');
    assert.equal(inRange(f.range, 0xAC05), true);
    assert.equal(inRange(f.range, 0x41), true);
    assert.equal(inRange(f.range, 0x42), false);
});

// 가짜 화면의 칸 → 글(속성까지)
const dump = n => n.nodeType === 3 ? n.data : `<${n.tagName} class="${n.className}" ${[...n.attrs].map(a => a.join('=')).join(' ')}>${n.childNodes.map(dump).join('')}</>`;

// 식 도구 흉내: 무엇을 줘도 빈 그림 하나
const fakeMath = { tex2svg: () => ({ querySelector: () => ({ querySelector: () => null, querySelectorAll: () => [], getAttribute: () => '0 0 1000 1000', setAttribute() {}, removeAttribute() {}, attributes: [], outerHTML: '<svg></svg>' }) }),
    tex2mml: t => `<math>${t}</math>` };

test('식의 원문은 화면에만 있고(파워포인트로 옮길 때 씀) 교실용 파일에는 안 들어감', () => {
    globalThis.document = { createElement: t => new Node(t) };
    globalThis.window = { MathJax: fakeMath };
    const slide = { id: 's', kind: 'explain', title: '가 $p_1$', cols: [[{ id: 'a', t: 'eq', tex: 'q_1+r', step: 0 }, { id: 'b', t: 'eq', tex: 'u=v', step: 0 }]] };
    assert.match(dump(drawSlide(slide)), /data-tex=p_1/);
    assert.doesNotMatch(dump(drawSlide(slide, { ids: false })), /data-tex/);
    delete globalThis.document;
    delete globalThis.window;
});

test('파워포인트: 메모 속 식은 따로 넘기고, 못 옮긴 것은 장마다 알림', () => {
    globalThis.window = { MathJax: fakeMath };
    assert.deepEqual(noteParts('가 $x$ 나\n다', richParts), [[{ t: '가 ' }, { mml: '<math>x</math>' }, { t: ' 나' }], [{ t: '다' }]]);
    delete globalThis.window;
    assert.equal(lostSay({}), '');
    assert.match(lostSay({ 3: ['글: 가', '글: 가'], 7: ['식: x'] }), /3장: 글: 가\n7장: 식: x/);
});

test('교실용 파일에는 메모·계산식·답 표시·항목 번호가 없음', () => {
    globalThis.document = { createElement: t => new Node(t) };
    globalThis.window = {};
    const slide = { id: 'sX', kind: 'derive', eye: '머리', title: '제목', note: '메모비밀', cols: [[
        { id: 'itemX', t: 'eq', tex: 'a=b', step: 0, answer: true, calc: '계산비밀', unit: '단위비밀', of: '묶음비밀' },
        { id: 'itemY', t: 'text', text: '보이는 글', step: 1 }]] };
    const html = buildHtml({ title: '<가짜>', sheets: [dump(drawSlide(slide, { ids: false }))], fonts: '', script: playScript(), hash: 'H' });
    assert.match(html, /보이는 글/);
    assert.match(html, /<title>&lt;가짜&gt;<\/title>/);
    assert.match(html, /script-src 'sha256-H'/);
    for (const bad of ['비밀', 'itemX', 'sX', 'data-id', 'answer', 'https:', '<link']) assert.ok(!html.includes(bad), bad);
    delete globalThis.document;
    delete globalThis.window;
});

test('넘기는 함수는 바깥 이름을 부르지 않음 (글로 옮겨 넣어도 그대로 돌아야 함)', () => {
    const alone = new Function(`return (${player.toString()});`)();
    const win = { addEventListener() {}, removeEventListener() {} };
    const doc = { defaultView: win, documentElement: {}, createElement: t => new Node(t) };
    const sheet = new Node('div');
    sheet.querySelectorAll = () => [];
    const stage = Object.assign(new Node('div'), { ownerDocument: doc, clientWidth: 1920, clientHeight: 1080 });
    stage.querySelectorAll = () => [sheet, sheet];
    const play = alone(stage);
    play.next();
    assert.equal(play.at(), 1);
    play.prev();
    assert.equal(play.at(), 0);
});

test('교과서 밖 장: 출처는 글자 한 줄까지. 주소·근거 문장·확인한 날은 저장 파일에 안 들어감', () => {
    globalThis.document = { createElement: t => new Node(t) };
    const slide = { id: 'b1', kind: 'beyond', eye: '교과서 밖', title: '도는 의자', note: '', cols: [[{ id: 'b1a', t: 'text', text: '빛은 3×10^8 m/s', step: 0 }]],
        beyond: { type: 'life', sources: [{ org: '가짜 과학관', title: '의자 이야기', date: '2025-03-04', checked: '2026-12-24', url: 'https://sci.go.kr/chair', quotes: ['근거비밀'] }] } };
    const html = dump(drawSlide(slide, { ids: false }));
    assert.match(html, /출처: 가짜 과학관, 의자 이야기, 2025-03-04/);
    for (const bad of ['sci.go.kr', '비밀', '2026-12-24', '^8']) assert.ok(!html.includes(bad), bad);
    assert.deepEqual(raise('10^-19 C와 cm^2, a^').map(x => (typeof x === 'string' ? x : x.tagName || x.tag || '')).length, 5);
    delete globalThis.document;
});
