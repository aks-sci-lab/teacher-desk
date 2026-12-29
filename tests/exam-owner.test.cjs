// 세특·메모·보고서의 주인(20-owner.js): 답안지를 빼거나 옮겨도 다음 학생에게 밀리지 않고, 옛 차례 기록은 짐작해서 붙이지 않음 — 가짜 이름만
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = n => fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', n), 'utf8');
const core = src('01-core.js');
const line = re => core.match(re)[0];
const pg = (n, more = {}) => ({ imgId: `img${n}`, file: '1-1.pdf', idx: n, n: 9, cls: '1-1', res: { q1: { score: n } },
    stu: { id: `1010${n}`, name: ['', '김가온', '이하늘', '박나래', '최다온', '정이든', '한소라'][n] }, ...more });
const noId = (n, more) => pg(n, { stu: undefined, ...more });

function app(S) {
    const ctx = vm.createContext({ console });
    vm.runInContext(`var S,WSCUR={id:'w'},$=()=>null,esc=s=>String(s),ja=s=>JSON.stringify(s),msg=()=>{},CSS={escape:s=>s},ID=0,uid=()=>'u'+(++ID),ASK=true;
        var save=async()=>{},appConfirm=async()=>ASK;
        ${line(/const clsOf=.*?classes=/s).replace(/,classes=$/, ';')} const classes=()=>[...new Set(S.pages.map(clsOf))];
        ${line(/^function stuNo\(.*$/m)}`, ctx);
    vm.runInContext(`${src('15-coach-report.js').match(/^const SR_Q=[\s\S]*$/m)[0].replace('const SR=', 'var SR=')}\n${src('20-owner.js')}\n${src('21-elemsum.js')}\nvar isRub=q=>!!q.rub,r2=x=>Math.round(x*100)/100;SR.render=()=>{};`, ctx);
    ctx.S = { qs: [{ id: 'q1', pts: 9 }], ...S };
    return ctx;
}
const sekOf = c => Object.fromEntries(c.SR.rows().filter(r => c.S.sek[r.k]).map(r => [r.no, c.S.sek[r.k].t]));

test('앞 답안지를 빼도 세특·메모·보고서가 그 학생에게 남고, 다시 넣으면 돌아옴', () => {
    const c = app({ pages: [1, 2, 3, 4, 5].map(n => pg(n)) });
    c.SR.o();
    c.SR.sekSet(c.S.pages[4].pid, '다섯째 글');
    c.SR.sekSet(c.S.pages[2].pid, '셋째 글');
    c.SR.memo(c.S.pages[3].pid, '넷째 메모');
    c.S.srep.push({ id: 'r', cls: '1-1', no: 5, name: '정이든', text: '보고서' });
    c.SR.o();
    c.S.pages[2].skip = true;
    c.SR.o();
    assert.deepEqual(sekOf(c), { 5: '다섯째 글' });
    assert.equal(c.SR.has(4), true);
    assert.equal(c.S.srmemo[c.S.pages[3].pid], '넷째 메모');
    assert.deepEqual([...c.RK.loose()].map(x => [x.why, x.no, x.name]), [['skip', 3, '박나래']]);
    c.S.pages[2].skip = false;
    c.S.pages.reverse();
    c.SR.o();
    assert.deepEqual(sekOf(c), { 3: '셋째 글', 5: '다섯째 글' });
    assert.equal(c.RK.loose().length, 0);
});

test('학번을 모르는 답안: 보고서는 처음 짝지은 답안지에 남음', () => {
    const c = app({ pages: [1, 2, 3].map(n => noId(n)), srep: [{ id: 'r', cls: '1-1', no: 3, name: '', text: '글' }] });
    c.SR.o();
    c.S.pages[0].skip = true;
    c.SR.o();
    assert.equal(c.SR.has(2), true);
    assert.equal(c.SR.has(1), false);
    c.S.pages.splice(2, 1);   // 지운 답안의 보고서를 다른 학생에게 붙이지 않음
    c.SR.o();
    assert.equal(c.S.srep[0].pid, '');
});

test('보고서 번호는 차례가 아니라 학번으로 맞춤', () => {
    const c = app({ pages: [pg(1), pg(3), pg(4)], srep: [{ id: 'r', cls: '1-1', no: 3, name: '박나래', text: '글' }] });
    c.SR.o();
    assert.equal(c.S.srep[0].pid, 'img3');
    c.SR.set('r', 'no', 4);   // 이름이 다른 답안지에는 안 붙임
    assert.notEqual(c.S.srep[0].pid, 'img4');
});

test('옛 차례 기록: 이름이 맞는 것만 옮기고 나머지는 물어봄', async () => {
    const old = { sek: { '1-1#1': { t: '하나' }, '1-1#2': { t: '둘' }, '1-1#9': { t: '아홉' } }, srmemo: { '1-1#2': '메모' },
        srep: [{ id: 'r', cls: '1-1', no: 1, name: '김가온', text: '글' }] };
    const c = app({ pages: [pg(1), pg(3, { skip: true }), pg(2), pg(4)], ...old });
    c.SR.o();
    assert.deepEqual(sekOf(c), { 1: '하나' });
    assert.deepEqual([...c.S.srold].map(o => [o.no, o.sek.t, o.memo]), [[2, '둘', '메모'], [9, '아홉', '']]);
    assert.match(c.RK.html(), /누구의 기록인지/);
    c.SR.o();
    assert.equal(c.S.srold.length, 2);   // 다시 열어도 늘지 않음
    c.SR.sekSet('img4', '원래 글');
    await c.RK.pick(c.S.srold[0].id, 'img4');
    assert.deepEqual([c.S.sek.img4.t, c.S.srmemo.img4], ['원래 글\n둘', '메모']);   // 있던 글은 지우지 않음
    await c.RK.del(c.S.srold[0].id);
    assert.equal(c.S.srold, undefined);
});

test('옛 기록 한 반 모두 지금 차례대로 / 태블릿 답안은 저절로', async () => {
    const c = app({ pages: [1, 2].map(n => pg(n)), sek: { '1-1#1': { t: '하나' }, '1-1#2': { t: '둘' } }, srmemo: {} });
    c.SR.o();
    assert.deepEqual(sekOf(c), {});
    await c.RK.all('1-1');
    assert.deepEqual(sekOf(c), { 1: '하나', 2: '둘' });
    const t = app({ pages: [1, 2].map(n => pg(n, { file: `1-1 ${n}`, tk: { eval_id: 'e', code: `c${n}`, serial: n } })), sek: { '1-1#2': { t: '둘' } } });
    t.SR.o();
    assert.deepEqual(sekOf(t), { 2: '둘' });
});

test('답안 없는 학생의 세특은 답안지가 오면 따라가고, 반 이름을 바꿔도 남음', () => {
    const c = app({ pages: [pg(1)], srep: [{ id: 'r', cls: '1-1', no: 2, name: '이하늘', text: '글' }] });
    c.SR.o();
    c.SR.sekSet('1-1#2', '둘');
    c.S.pages.forEach(p => { p.cls = '1학년 1반'; });
    c.RK.rename('1-1', '1학년 1반');
    c.S.pages.push(pg(2, { cls: '1학년 1반' }));
    c.SR.o();
    assert.equal(c.S.sek.img2.t, '둘');
    assert.deepEqual(Object.keys(c.S.sek), ['img2']);
});

test('쪽이 겹쳐도 답안지 번호는 하나씩', () => {
    const c = app({ pages: [pg(1), pg(2)] });
    c.SR.o();
    c.S.pages.push(pg(1, { stu: undefined }));   // 첫 쪽 그림이 옛 답안지 번호와 같은 새 답안지
    c.SR.o();
    assert.equal(new Set(c.S.pages.map(p => p.pid)).size, 3);
    assert.equal(c.S.pages[0].pid, 'img1');
});

test('세특으로 보내는 글: 이 학생과 다른 학생을 구별해 가리고, AI 글에서 번호·근거 부족 문장을 뺌(12-28)', async () => {
    const c = app({ pages: [1, 2, 3].map(n => pg(n)) });
    vm.runInContext(`var NM={R:()=>[{name:'김가온'},{name:'이하늘'},{name:'박나래'}]},SENT=[],ANS,INJ='',ctxTxt=()=>'',isRub=()=>false,stuT=t=>t;
        var llm=async p=>{SENT.push(p[0].text);return ANS};`, c);
    c.SR.o();
    const k = c.S.pages[0].pid;
    assert.equal(c.SR.mask('가온이가 재고 이하늘 학생이 끝까지 들음', k), '(이 학생)이가 재고 (다른 학생) 학생이 끝까지 들음');
    assert.equal(c.SR.mask('가온이와 하늘이', ''), '(학생)이와 (학생)이');
    c.SR.memo(k, '바퀴에 윤활제를 바름. 이하늘 학생이 의견을 끝까지 들음.');
    c.ANS = { t: '[12물리01-04] 바퀴에 윤활제를 발라 마찰을 줄임. 평가할 근거는 충분하지 않음.', basis: [] };
    await c.SR.sek1(k);
    assert.equal(c.S.sek[k].t, '바퀴에 윤활제를 발라 마찰을 줄임.');
    assert.ok(c.SENT[0].includes('(다른 학생) 학생이 의견을 끝까지') && !c.SENT[0].includes('하늘'));
    c.ANS = { t: '', basis: ['없음'] };
    await assert.rejects(c.SR.sek1(k), /쓸 근거가 없어요/);
    assert.equal(c.S.sek[k].t, '바퀴에 윤활제를 발라 마찰을 줄임.', '있던 글은 지우지 않음');
    assert.equal(c.SR.tidy('판단할 때 근거가 부족하여 0.5초 간격으로 다시 잼. 구체적으로 기술하기 어려움.'), '판단할 때 근거가 부족하여 0.5초 간격으로 다시 잼.');
});

test('평가별 세특: 채점 기준의 수준 설명을 함께 보내고, 자료에 없는 숫자를 알림(12-28)', async () => {
    const p = pg(1);
    p.res = { q1: { score: 4, elems: [{ no: 1, lv: '상' }] } };
    const c = app({ pages: [p], qs: [{ id: 'q1', pts: 4, text: '보고서', rub: [{ name: '자료 처리', lv: [{ n: '상', pts: 4, d: '세 번 되풀이해 재고 평균을 씀' }] }] }] });
    vm.runInContext(`var NM={R:()=>[]},SENT=[],ANS,INJ='',ctxTxt=()=>'',isRub=q=>!!q.rub,stuT=t=>t,esc=x=>x;var llm=async p=>{SENT.push(p[0].text);return ANS};`, c);
    c.SR.o();
    const k = c.S.pages[0].pid;
    c.ANS = { t: '3회 되풀이해 재고 0.35초를 얻음.' };
    await c.SR.sek1(k);
    assert.ok(c.SENT[0].includes('자료 처리 상(세 번 되풀이해 재고 평균을 씀)'));
    assert.deepEqual([...c.S.sek[k].nums], ['0.35']);
    assert.match(c.SR.numOdd(c.S.sek[k]), /0\.35/);
    c.SR.sekSet(k, '3회 되풀이해 잼.');
    assert.equal(c.SR.numOdd(c.S.sek[k]), '');
    assert.equal(c.SR.numOdd({ t: '옛 글 9' }), '');
});

test('손으로 고친 점수와 어긋난 옛 수준 판정·의견은 세특 근거로 보내지 않음(12-28 점검 145)', () => {
    const p = pg(1), rub = [{ name: '정리', lv: [{ n: '상', pts: 5, d: '자기 말로 씀' }, { n: '하', pts: 1, d: '나열만 함' }] }];
    const c = app({ pages: [p], qs: [{ id: 'q1', pts: 5, text: '정리', rub }] });
    c.SR.o();
    const k = c.S.pages[0].pid, txt = r => { c.S.pages[0].res = { q1: r }; return c.SR.scoreTxt(k); };
    assert.match(txt({ score: 5, elems: [{ no: '[1]', lv: '상', got: 5 }] }), /정리 상\(자기 말로 씀\)/);
    const low = txt({ score: 2, tEdit: true, elems: [{ no: '[1]', lv: '상', got: 5 }] });
    assert.match(low, /2\/5점 · 요소 수준 없음/);
    assert.doesNotMatch(low, /상|자기 말로 씀/);
    assert.doesNotMatch(txt({ score: 4, tEdit: true, elems: [{ no: '[1]', lv: '하', got: 1 }] }), /나열만/);
    delete c.S.qs[0].rub;
    assert.doesNotMatch(txt({ score: 1, tEdit: true, comment: '모두 맞음', elems: [{ no: '①', max: 5, got: 5 }] }), /모두 맞음/);
});

test('기준표의 보기를 학생이 한 일로 옮기지 않게: 채점 의견이 있으면 의견을, 없으면 보기가 없는 설명만 보냄(12-28 재시험)', () => {
    const lv = d => [{ n: '상', pts: 5, d }, { n: '하', pts: 1, d: '값만 옮김' }];
    const c = app({ pages: [pg(1)], qs: [{ id: 'q1', pts: 10, text: '자료', rub: [{ name: '정리', lv: lv('엑셀 그래프나 표준편차 등으로 정리함') }, { name: '해석', lv: lv('경향을 근거와 함께 말함') }] }] });
    c.SR.o();
    const k = c.S.pages[0].pid, el = (a, b) => [{ no: '[1]', got: 5, lv: '상', ...a }, { no: '[2]', got: 5, lv: '상', ...b }];
    const txt = (a, b, o) => { c.S.pages[0].res = { q1: { score: 10, elems: el(a, b), ...o } }; return c.SR.scoreTxt(k); };
    const why = txt({ why: '세 번 재고 표로 묶음' }, {});
    assert.match(why, /정리 상 — 채점 의견: 세 번 재고 표로 묶음/);
    assert.match(why, /해석 상\(경향을 근거와 함께 말함\)/);
    assert.doesNotMatch(why, /엑셀|표준편차/);
    assert.match(txt({}, {}), /정리 상, 해석/, '보기가 든 설명은 의견이 없어도 안 보냄');
    /* 선생님이 요소 단추로 수준을 바꿈: 점수와 판정은 맞지만 옛 의견은 반대 */
    const low = txt({ got: 1, lv: '하', ai: 5, why: '세 번 재고 표로 묶음' }, { ai: 5 }, { score: 6, tEdit: true });
    assert.match(low, /정리 하\(값만 옮김\)/);
    assert.doesNotMatch(low, /세 번/);
    for (const d of ['예: 그래프', '막대그래프 또는 표를 씀', '그림이나 표로 나타냄', '표·그래프 등의 자료', '표/그래프로']) assert.ok(c.ES.EX.test(d), d);
    for (const d of ['과제 목표에 맞는 내용을 자기 말로 씀', '동등한 자료를 견줌', '등장한 개념을 설명함']) assert.ok(!c.ES.EX.test(d), d);
    delete c.S.qs[0].rub;
    assert.match(txt({}, {}, { comment: '식을 바르게 세움' }), /채점 의견: 식을 바르게 세움/);
    const one = txt({ no: '①', got: 0, ai: 5, why: '모두 맞음' }, { no: '②', ai: 5, why: '단위를 씀' }, { score: 5, tEdit: true, comment: '모두 맞음' });
    assert.match(one, /채점 의견: ② 단위를 씀/);
    assert.doesNotMatch(one, /모두 맞음/);
});

test('평가별 세특: 말투는 데스크가 넣어 준 글을 쓰고, 한도를 넘으면 한 번 줄임(12-29 관찰 말투)', async () => {
    const c = app({ pages: [pg(1)] });
    vm.runInContext(`var NM={R:()=>[]},SENT=[],ANS=[],INJ='',ctxTxt=()=>'',isRub=()=>false,stuT=t=>t;
        var EVALAI_DESKTOP={seteuk:{tone:'- 말투: 관찰',plain:'- 메모 없음',shrink:'{limit}자 안으로 줄여 주세요\\n{text}'}};
        var llm=async p=>{SENT.push(p[0].text);const a=ANS.shift();if(a instanceof Error)throw a;return a};`, c);
    c.SR.o();
    const k = c.S.pages[0].pid, long = '설계하는 모습을 보임. '.repeat(50).trim();
    const run = async (...ans) => { c.SENT.length = 0; c.ANS.push(...ans); await c.SR.sek1(k); return c.S.sek[k].t; };
    assert.equal(await run({ t: '설계하는 모습을 보임.' }), '설계하는 모습을 보임.');
    assert.equal(c.SENT.length, 1);
    assert.ok(c.SENT[0].includes('- 말투: 관찰') && !c.SENT[0].includes("'~함.'"));
    assert.ok(c.SENT[0].includes('- 메모 없음'));
    c.SR.memo(k, '발표가 좋았음');
    await run({ t: '글임.' });
    assert.ok(!c.SENT[0].includes('- 메모 없음'));
    assert.equal(await run({ t: long }, '"줄인 모습을 보임."'), '줄인 모습을 보임.');
    assert.equal(c.SENT[1], `500자 안으로 줄여 주세요\n${long}`);
    assert.equal(await run({ t: long }, vm.runInContext("new Error('끊김')", c)), long);   // 못 줄이면 처음 글 그대로
});
