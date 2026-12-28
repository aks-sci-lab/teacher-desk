// M4-2: 채점 앱이 태블릿 답 꾸러미(desk/evaltake.py)를 평가 쪽으로 합치는 순수 함수(TK.merge) — 가짜 이름만, 브라우저 없이
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '19-tablet.js'), 'utf8');
const ctx = vm.createContext({});
vm.runInContext(SRC, ctx);
const TK = vm.runInContext('TK', ctx);
const plain = v => JSON.parse(JSON.stringify(v));

const BAD = '<img src=x onerror=alert(1)></textarea>"><svg onload=alert(2)>';
const EL = n => ({ id: `e${n}`, n, name: `요소 ${n}`, max: 4, key: n === 2 ? ['물음 — 정답: 1번 산소'] : [],
    rub: { name: `요소 ${n}`, lv: [{ n: '상', pts: 4, d: '잘함' }, { n: '하', pts: 1, d: '' }] }, fig: false });
const STU = (code, cls, serial, name, state, extra = {}) => ({ eval_id: cls === '1학년 1반' ? 'ev1' : 'ev2', cls, code, serial, no: serial,
    name, sid: '', state, submitted: true, checks: [], texts: state === 'ok' ? { e1: `${name} 답 1`, e2: `${name} 답 2` } : {},
    imgs: {}, trimmed: [], fp: state === 'ok' ? `fp-${code}` : '', ...extra });
const pack = students => ({ v: 1, draft: 7, title: '탐구 보고서', els: [EL(1), EL(2)], ready: true,
    classes: [{ eval_id: 'ev1', name: '1학년 1반', state: 'closed' }, { eval_id: 'ev2', name: '1학년 2반', state: 'closed' }], students });

test('처음 넘기기: 요소 하나 = 문항 하나, 학생 쪽·결시 후보·미제출·제출 안 누름', () => {
    const S = { qs: [], pages: [] };
    const o = TK.merge(S, pack([
        STU('A', '1학년 1반', 1, '김가온', 'ok'),
        STU('B', '1학년 1반', 2, '이하늘', 'ok', { submitted: false, checks: ['화면 벗어남 4번'] }),
        STU('C', '1학년 1반', 3, '박나래', 'none'),
        STU('D', '1학년 2반', 1, '최다온', 'absent'),
    ]));
    assert.deepEqual(plain(S.qs.map(q => [q.id, q.type, q.pts, q.rub.length, q.hasQ])), [['e1', 'rubric', 4, 1, false], ['e2', 'rubric', 4, 1, true]]);
    assert.equal(S.qs[1].ans, '물음 — 정답: 1번 산소');
    assert.deepEqual(plain(o), { ...plain(o), add: 4, upd: 0, same: 0, absent: 1, none: 1, nosub: 1, rubDiff: false });
    assert.deepEqual(plain(S.pages.map(p => p.cls)), ['1학년 1반', '1학년 1반', '1학년 1반', '1학년 2반']);
    const [a, b, c, d] = S.pages;
    assert.deepEqual(plain(a.res.e1), { text: '김가온 답 1', ocr: true, tok: true, src: 'tablet' });
    assert.equal(a.stu.name, '김가온');
    assert.equal(a.layout, null);
    assert.equal(TK.note(a), '');
    assert.equal(TK.note(b), '제출 안 누름 · 확인할 것: 화면 벗어남 4번');
    assert.equal(c.res.e1.blank, true);
    assert.equal(c.res.e1.text, '');
    assert.equal(TK.note(c), '미제출(답 없음)');
    assert.equal(d.absent, true);
    assert.equal(d.res.e1.text, undefined);
    assert.equal(TK.note(d), '결시 후보(입장 안 함)');
});

test('다시 넘기기: 새 학생은 그 반 끝에만, 순서·점수 그대로, 바뀐 글은 재채점 표시가 생기게', () => {
    const S = { qs: [], pages: [] };
    TK.merge(S, pack([STU('A', '1학년 1반', 1, '김가온', 'ok'), STU('D', '1학년 2반', 1, '최다온', 'absent'), STU('B', '1학년 1반', 2, '이하늘', 'ok')]));
    const first = S.pages.map(p => p.tk.code);
    assert.deepEqual(plain(first), ['A', 'B', 'D']);
    // 채점된 것처럼: 점수·채점 당시 글(gt)
    S.pages[0].res.e1 = { ...S.pages[0].res.e1, score: 3, rv: 'x', gt: '김가온 답 1' };
    const o = TK.merge(S, pack([
        STU('A', '1학년 1반', 1, '김가온', 'ok', { texts: { e1: '고친 답', e2: '김가온 답 2' }, fp: 'fp-A2' }),
        STU('B', '1학년 1반', 2, '이하늘', 'ok'),
        STU('E', '1학년 1반', 3, '정바다', 'ok'),                       // 새 학생 → 1반 끝(2반 앞)
        STU('D', '1학년 2반', 1, '최다온', 'ok'),                       // 재응시: 결시 후보 쪽을 제자리에서 바꿈
    ]));
    assert.deepEqual(plain(S.pages.map(p => p.tk.code)), ['A', 'B', 'E', 'D']);
    assert.deepEqual([o.add, o.upd, o.same], [1, 2, 1]);
    const a = S.pages[0].res.e1;
    assert.equal(a.score, 3);                       // 점수는 남음
    assert.equal(a.text, '고친 답');
    assert.ok(a.gt != null && a.gt !== a.text);     // 채점 앱 textChanged → '재채점 필요'
    assert.equal(S.pages[3].absent, undefined);
    assert.equal(S.pages[3].res.e1.text, '최다온 답 1');
    assert.deepEqual(plain(o.draw.map(p => p.tk.code)), ['A', 'E', 'D']);   // 그대로인 학생은 카드를 다시 안 그림
});

test('같은 꾸러미를 두 번 받아도 쪽이 늘지 않음, 기준표가 바뀌면 묻기만(바로 안 바꿈)', () => {
    const S = { qs: [], pages: [] };
    const pk = pack([STU('A', '1학년 1반', 1, '김가온', 'ok')]);
    TK.merge(S, pk);
    const o = TK.merge(S, pk);
    assert.equal(S.pages.length, 1);
    assert.equal(o.same, 1);
    assert.equal(o.rubDiff, false);
    const pk2 = pack([STU('A', '1학년 1반', 1, '김가온', 'ok')]);
    pk2.els[0].rub.lv[0].pts = 5;
    pk2.els[0].max = 5;
    const o2 = TK.merge(S, pk2);
    assert.equal(o2.rubDiff, true);
    assert.equal(S.qs[0].pts, 4);
});

test('학생 글은 그대로 글자로만 넣음(화면에 그릴 때 채점 앱의 esc 를 거침)', () => {
    const S = { qs: [], pages: [] };
    TK.merge(S, pack([STU('A', '1학년 1반', 1, BAD, 'ok', { texts: { e1: BAD, e2: '' } })]));
    const p = S.pages[0];
    assert.equal(p.res.e1.text, BAD);
    assert.equal(typeof p.res.e1.text, 'string');
    assert.equal(p.res.e2.blank, true);
    assert.equal(p.stu.name, BAD);
    // 꼬리표 글도 글자뿐
    p.tk.checks = [BAD];
    p.tk.sub = true;
    assert.equal(TK.note(p), '확인할 것: ' + BAD);
});

test('주소 신호 모양: #take=번호&n=수 만, 다른 글은 무시', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '17-desk-open.js'), 'utf8');
    const re = new RegExp(src.match(/t=\/(\^#take=.*?\$)\/\.exec/)[1]);
    assert.ok(re.test('#take=12&n=ab3'));
    assert.ok(re.test('#take=12'));
    assert.ok(!re.test('#take=12&n=<x>'));
    assert.ok(!re.test('#take=abc'));
    assert.ok(!re.test('#take=1;alert(1)'));
});

test('브리핑에서 누른 반으로 채점 앱을 엶: 반 이름 모양이 달라도 찾고, 그 반이 없으면 전체로(12-28 점검 48)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '17-desk-open.js'), 'utf8');
    const re = new RegExp(src.match(/m=\/(\^#ws=.*?\$)\/\.exec/)[1]);
    assert.deepEqual([...re.exec('#ws=w1')].slice(1), ['w1', undefined]);
    assert.equal(decodeURIComponent(re.exec('#ws=w1&cls=' + encodeURIComponent('1-3'))[2]), '1-3');
    assert.ok(!re.test('#ws=w1&x=1'));
    const c = vm.createContext({ out: [], CL: [], S: { pages: [1] } });
    vm.runInContext(`const classes=()=>CL,setCls=x=>out.push(x),msg=x=>out.push(x);${src.match(/^function deskClsKey[\s\S]*?\n(?=function)/m)[0]}${src.match(/^function deskCls\([\s\S]*?\.\`\)\}/m)[0]}`, c);
    const go = (want, CL) => { c.out.length = 0; c.CL = CL; vm.runInContext(`deskCls(${JSON.stringify(want)})`, c); return [...c.out]; };
    for (const name of ['1학년 3반', '1-3', '103', '3반', '1학년3반']) assert.deepEqual(go('1-3', ['1학년 1반', '2학년 3반', name]), [name], name);
    assert.deepEqual(go('물리A', ['물리A', '물리B']), ['물리A']);
    const none = go('1-3', ['1학년 1반', '2학년 3반']);
    assert.equal(none[0], '');
    assert.match(none[1], /1-3 답안은 아직 없어서/);
    assert.deepEqual(go('', ['1-1']), [], '반을 안 눌렀으면 보던 대로');
});

test('태블릿 평가 채점 글 머리: 손글씨 전사본 → 태블릿에 직접 쓴 글(그 말만 바꿈)', () => {
    const c = vm.createContext({ llm: async x => x, WSCUR: { src: 'tablet' } });
    vm.runInContext(SRC, c);
    const fix = vm.runInContext('TK.fix', c);
    const t = `채점 보조. 맨 아래 학생 답안은 ${vm.runInContext('TK.HW', c)}.\n학생 답안 전사:\n가`;
    assert.equal(fix(t), `채점 보조. 맨 아래 학생 답안은 ${vm.runInContext('TK.TB', c)}.\n학생 답안 전사:\n가`);
    const parts = fix([{ type: 'text', text: t }, { type: 'image_url', image_url: { url: 'x' } }]);
    assert.ok(parts[0].text.includes('태블릿에 직접 쓴 글'));
    assert.equal(parts[1].type, 'image_url');
    // 04-grade.js 에 같은 말이 그대로 있어야 바꿀 수 있음
    const G = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '04-grade.js'), 'utf8');
    assert.ok(G.split(vm.runInContext('TK.HW', c)).length >= 3, '04-grade.js 의 손글씨 머리 문구가 바뀌면 19-tablet.js TK.HW 도');
});

test('사진·그림: 열쇠만 적어 두고 선생님 화면에만 보임, 답 카드(AI 로 갈 수 있는 그림)에는 안 들어감', () => {
    const S = { qs: [], pages: [] };
    const s = STU('A', '1학년 1반', 1, '김가온', 'ok', { imgs: { e1: [{ key: 'q5', kind: 'draw' }, { key: BAD, kind: BAD }] } });
    TK.merge(S, pack([s]));
    vm.runInContext('var WSCUR={draft:7},esc=s=>String(s??"").replace(/[&<>"\']/g,c=>"&#"+c.charCodeAt(0)+";")', ctx);
    ctx.URLSearchParams = URLSearchParams;
    const html = TK.figs(S.pages[0], 'e1');
    assert.equal((html.match(/<img /g) || []).length, 2);
    assert.ok(!html.includes('onerror=') && !html.includes('<svg'));
    assert.match(html, /draft=7&#38;eval=ev1&#38;code=A&#38;key=q5/);
    assert.equal(TK.figs(S.pages[0], 'e2'), '');
    assert.match(TK.figs(S.pages[0], 'e1', 1), /AI 채점에는 보내지 않으니/);
    assert.deepEqual(plain(S.pages[0].res.e1), { text: '김가온 답 1', ocr: true, tok: true, src: 'tablet' });
    TK.merge(S, pack([{ ...s, imgs: { e1: [{ key: 'q5', kind: 'draw' }] } }]));   // 예전에 넘긴 평가를 다시 넘기면 글이 같아도 열쇠가 채워짐
    assert.equal(S.pages[0].tk.figs.e1.length, 1);
});

test('지운 반을 다시 더한 학생(점검 144): 답안지가 둘로 늘지 않고 그 자리에서 이어지고, 이미 둘이면 하나만 남음', () => {
    const S = { qs: [], pages: [] };
    TK.merge(S, pack([STU('A', '1학년 1반', 1, '김가온', 'ok'), STU('B', '1학년 1반', 2, '이하늘', 'ok')]));
    S.pages[0].res.e1.score = 3;
    const again = { ...STU('N', '1학년 1반', 1, '김가온', 'ok', { eval_id: 'ev9', texts: { e1: '새 답', e2: '새 답' }, fp: 'fp-N' }), was: [['ev1', 'A']] };
    const o = TK.merge(S, pack([again, STU('B', '1학년 1반', 2, '이하늘', 'ok')]));
    assert.deepEqual([o.add, o.upd, o.same, S.pages.length], [0, 1, 1, 2]);
    assert.equal(S.pages[0].tk.code, 'N');
    assert.equal(S.pages[0].res.e1.text, '새 답');
    // 예전 판에서 이미 둘로 들어온 것: 새 반에 답이 없는 답안지는 뺌
    S.pages.push({ cls: '1학년 1반', skip: false, res: {}, stu: {}, tk: { eval_id: 'ev9', code: 'M', state: 'absent', fp: '' } });
    TK.merge(S, pack([{ ...STU('B', '1학년 1반', 2, '이하늘', 'ok'), was: [['ev9', 'M']] }]));
    assert.deepEqual(plain(S.pages.map(p => p.skip)), [false, false, true]);
});

test('종이 평가에서 들어와 새로 만든 채점은 그 평가에 이어짐(점검 66)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '17-desk-open.js'), 'utf8');
    const re = new RegExp(src.match(/fr=\/(\^#from=.*?\$)\/\.exec/)[1]);
    assert.deepEqual([...re.exec('#from=12.34&n=ab')].slice(1), ['12', '34']);
    assert.ok(!re.test('#from=12;x'));
    const c = vm.createContext({ WS: { list: [] }, deskOpenWs: { from: { draft: 12, area: 34 } } });
    vm.runInContext(src.match(/^function deskFrom[\s\S]*?return w\}/m)[0], c);
    const w = vm.runInContext("deskFrom({ kind: 'perf' })", c);
    assert.deepEqual(plain(w), { kind: 'perf', draft: 12, area: 34 });
    assert.deepEqual(plain(vm.runInContext("deskFrom({ kind: 'perf' })", c)), { kind: 'perf' }, '한 번만');
    c.deskOpenWs.from = { draft: 12, area: 34 };
    c.WS.list.push(w);
    assert.deepEqual(plain(vm.runInContext("deskFrom({ kind: 'perf' })", c)), { kind: 'perf' }, '이은 채점이 이미 있음');
});

test('종이 평가 ④ 에서 나와 다른 길로 들어오면 앞 평가 번호를 비움(점검 66 다시)', async () => {
    const read = (...p) => fs.readFileSync(path.join(__dirname, '..', 'web', ...p), 'utf8');
    const src = read('exam', 'js', '17-desk-open.js');
    const c = vm.createContext({
        location: { hash: '', pathname: '/exam/', search: '' }, history: { replaceState() {} }, WS: { list: [{ id: 'w1' }, { id: 'w2', draft: 13 }] },
        WSCUR: null, XC: null, XRC: null, busy: false, TK: { take: async () => {} }, appAlert() {}, deskCls() {}, went: [],
    });
    vm.runInContext(`${src.match(/^async function deskOpenWs[\s\S]*?deskCls\(cls\)\}/m)[0]}
        ${src.match(/^async function deskLeave[\s\S]*?===no\}/m)[0]}
        homeOpen = async () => { went.push('home'); WSCUR = null; }; wsEnter = async id => { went.push(id); WSCUR = { id }; }; deskOpenWs.ready = true;`, c);
    const go = async h => { c.location.hash = h; await vm.runInContext('deskOpenWs()', c); return plain(vm.runInContext('deskOpenWs.from ?? null', c)); };
    assert.deepEqual(await go('#from=12.34&n=a'), { draft: 12, area: 34 });
    assert.equal(await go('#from=0&n=b'), null, '그냥 들어옴');
    for (const h of ['#ws=w1', '#take=5&n=c']) {
        await go('#from=12&n=d');
        assert.equal(await go(h), null, h);
    }
    c.went.length = 0;
    await go('#from=13&n=e');
    assert.deepEqual(plain(c.went).pop(), 'w2', '이미 이은 채점이 있으면 그것을 엶');
    await go('#from=12&n=f');
    assert.deepEqual(plain(c.went).pop(), 'home', '다른 채점이 열려 있었으면 첫 화면으로');
    // [출제·채점 앱 열기]도 앞에 본 채점을 닫고 첫 화면으로(전에는 채점 앱이 다시 불려 와 저절로 첫 화면이었음). 채점 중이면 그 채점을 그대로
    c.went.length = 0;
    c.WSCUR = { id: 'w1' };
    c.busy = true;
    assert.equal(await go('#from=0&n=p'), null);
    assert.deepEqual([plain(c.went), c.WSCUR.id], [[], 'w1'], '채점 중');
    c.busy = false;
    assert.equal(await go('#from=0&n=q'), null);
    assert.deepEqual([plain(c.went), c.WSCUR], [['home'], null], '첫 화면');
    c.WSCUR = { id: 'w1' };
    vm.runInContext("homeOpen = async () => { went.push('못 나옴'); }", c);
    assert.equal(await go('#from=12&n=g'), null, '채점 중이라 못 나오면 번호를 남기지 않음(앞 평가에 이어지지 않게)');
    // [활동·루브릭 추가·편집] 창에서 고치던 것이 있으면 여쭙고, 취소하면 그 자리에 그대로·번호도 없음
    c.ed = { open: true };
    vm.runInContext("ED = {}; $ = () => ed; homeOpen = async () => { went.push('home'); WSCUR = null; }; edClose = async () => { went.push('물음'); };", c);
    for (const h of ['#from=12&n=h', '#ws=w2']) {
        c.went.length = 0;
        assert.equal(await go(h), null);
        assert.deepEqual([plain(c.went), c.WSCUR.id, c.ed.open], [['물음'], 'w1', true], h);
    }
    // 여쭙는 사이 데스크에서 그냥 채점 앱을 열었으면(#from=0) 늦게 확인해도 앞 평가 번호가 안 살아남
    let answer;
    c.wait = new Promise(r => { answer = r; });
    c.went.length = 0;
    vm.runInContext("edClose = async () => { went.push('물음'); await wait; ED = null; ed.open = false; };", c);
    const late = go('#from=12&n=i');
    const plainOpen = go('#from=0&n=j');
    answer();
    assert.equal(await late, null);
    assert.equal(await plainOpen, null);
    assert.deepEqual([plain(c.went), c.WSCUR], [['물음', 'home'], null], '한 번만 묻고 첫 화면으로');
    // 데스크 쪽: 평가의 ④ 가 번호를 넘기고(전에는 태블릿 길에만 있어 안 넘어감), 번호가 없으면 0 을 보냄
    assert.match(read('js', 'views', 'evalwb.js'), /side\?\.load\(wb\.cur\.ws \|\| '', wb\.takeCls\(\), \{ draft: wb\.cur\.id/);
    assert.match(read('js', 'views', 'exam.js'), /#from=\$\{from \? Number\(from\.draft\) : 0\}/);
});
