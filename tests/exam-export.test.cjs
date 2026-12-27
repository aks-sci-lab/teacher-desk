// 채점 앱: ⚡ 일괄 채점이 손으로 고친 점수를 건너뛰는지, 결시가 표에서 0점으로 보이지 않는지, CSV 가 수식으로 읽히지 않는지 (점검 2026-12-24 의 45·40·41·42·24)
// 화면 없이 web/exam/js 의 진짜 코드 조각만 돌린다. 자료는 지어낸 글.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = n => fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', n), 'utf8').split('\n');
// 선언은 줄 맨 앞에서 시작하고 이어지는 줄은 빈칸으로 시작 (tests/exam-grade.test.cjs 와 같은 방법)
function block(lines, start) {
    const i = lines.findIndex(l => l.startsWith(start));
    assert.ok(i >= 0, `'${start}' 로 시작하는 줄이 있어야 함`);
    let j = i + 1;
    while (j < lines.length && /^[ \t]/.test(lines[j])) j++;
    return lines.slice(i, j).join('\n');
}
const CORE = read('01-core.js'), LIST = read('06-list.js'), REVIEW = read('07-review.js');
const SRC = `
let S={qs:[],pages:[]},PV=null,qpKey='',PG=0,stop=false,errN=0,errSeq=0,ASKED=[],SAID='',SHEETS=[];
const typeOf=q=>q?.type||'text',esc=s=>String(s),TSEP='|||',hasT=r=>!!r&&r.text!=null,zeroLock=()=>false,num=()=>1,lab=i=>'#'+(i+1);
const NM={has:()=>false},nmHead=()=>[],nmCols=()=>[],pfOn=()=>false,PF={},stuNo=i=>i+1,clsOf=p=>p.cls,inCls=()=>true,critTxt=()=>'',TYN=t=>t,qStd=()=>[],fname=e=>'x.'+e;
const render=()=>{},save=async()=>{},clone=o=>JSON.parse(JSON.stringify(o)),setProg=()=>{},conc=()=>1,msg=t=>{SAID=t},appConfirm=async t=>{ASKED.push(t);return true};
const BOX={checked:[]},NODE={showModal(){},close(){},innerHTML:'',textContent:'',hidden:false},$=()=>NODE,document={querySelectorAll:()=>BOX.checked.map(k=>({dataset:{k}}))};
const go=f=>{go.p=f()},pool=async(L,n,f)=>{for(const x of L)await f(x)},step=async(r,f)=>f(),grade=async P=>{const r=Object.values(P.res)[0];r.score=5},gradeElem=grade,reEl=()=>[];
const window={XLSX:1},XLSX={utils:{book_new:()=>({}),aoa_to_sheet:r=>r,book_append_sheet:(w,s,n)=>SHEETS.push([n,s])},writeFile(){}};
${['const isRub=', 'const hasSc=', 'const r2=', 'const csvQ=', 'const pgsOf='].map(n => block(CORE, n)).join('\n')}
${['const TRULE=', 'const partTxt=', 'function pvRender(', 'function pvApply(', 'var PJ='].map(n => block(LIST, n)).join('\n')}
${['const done=', 'const total=', 'const totCell=', 'const qHead=', 'const scoreHead=', 'const scoreRow=', 'function wide(', 'function xlsx('].map(n => block(REVIEW, n)).join('\n')}
this.T={PJ,pvApply,scoreHead,scoreRow,wide,xlsx,csvQ,partTxt,partRule,ruleNow,offNote,totCell,go,BOX,NODE,set S(v){S=v},get PV(){return PV},get SAID(){return SAID},get ASKED(){return ASKED},get SHEETS(){return SHEETS}};`;
const load = S => { const c = vm.createContext({}); vm.runInContext(SRC, c); c.T.S = S; return c.T; };
const plain = v => JSON.parse(JSON.stringify(v));

const QR = { id: 'e1', src: 'tablet', type: 'rubric', text: '질문의 질', pts: 5, tagPend: { 쟁점: { r: null, v: null } }, ruleV: { 쟁점: 'ok' }, rub: [{ name: '질문의 질', lv: [{ n: '상', pts: 5 }, { n: '중', pts: 3 }, { n: '하', pts: 1 }] }] };
const pg = (cls, r, over = {}) => ({ cls, file: cls + ' 1', idx: 1, res: { e1: r }, ...over });
const ans = o => ({ text: '답', tags: ['쟁점'], score: 1, ...o });

test('일괄 채점: 손으로 고친 답안은 대상에서 빠지고 몇 명인지 알리며 점수가 그대로', async () => {
    const S = { qs: [clone(QR)], pages: [pg('1-1', ans()), pg('1-1', ans({ score: 3, tEdit: true, checked: true })), pg('1-1', ans({ score: 1 }))] };
    const T = load(S);
    assert.equal(T.PJ.n(), 2);
    await T.PJ.run(); await T.go.p;
    assert.match(T.ASKED[0], /손으로 고친 답안 1명은 건너뛰고/);
    assert.match(T.NODE.innerHTML, /건너뛴 답안 1명/);
    T.BOX.checked = [0, 1];
    T.pvApply();
    assert.deepEqual(S.pages.map(p => p.res.e1.score), [5, 3, 5]);
    assert.match(T.SAID, /손으로 고친 1명은 그대로/);
    assert.equal(S.qs[0].tagPend.쟁점, undefined);
});

test('판정을 모은 뒤 손으로 고치면 건너뛰고, 고친 답안을 콕 집어 판정하면 다시 채점', async () => {
    const S = { qs: [{ ...clone(QR), tagPend: {} }], pages: [pg('1-1', ans()), pg('1-1', ans({ score: 3, tEdit: true }))] };
    const T = load(S);
    for (const p of S.pages) T.PJ.mark(p.res.e1, { v: 'ok', mode: 'one', rule: '', why: '', tag: '', label: '인정' });
    assert.equal(T.PJ.n(), 2);
    Object.assign(S.pages[0].res.e1, { score: 2, tEdit: true });   // 모은 뒤에 고침
    assert.deepEqual(plain(T.PJ.targets().map(x => x.i)), [1]);
    assert.deepEqual(plain(T.PJ.targets(true).map(x => x.i)), [0]);
    await T.PJ.run(); await T.go.p; T.BOX.checked = [0]; T.pvApply();
    assert.equal(S.pages[0].res.e1.score, 2);
    assert.equal(S.pages[0].res.e1.pend, undefined);
    assert.equal(T.PJ.n(), 0);
});

test('손으로 고친 답안만 남으면 채점하지 않고 판정만 비움', async () => {
    const S = { qs: [clone(QR)], pages: [pg('1-1', ans({ score: 3, tEdit: true }))] };
    const T = load(S);
    await T.PJ.run();
    assert.equal(T.ASKED.length, 0);
    assert.match(T.SAID, /그대로 두었습니다/);
    assert.equal(T.PJ.tags().length, 0);
});

test("'부분 인정': 수준 점수가 정해진 기준표에는 절반이라고 하지 않음", () => {
    const T = load({ qs: [], pages: [] });
    assert.doesNotMatch(T.partTxt(QR) + T.partRule(QR), /절반/);
    /* 예전 판에서 저장된 글도 보낼 때는 새 글로(12-28 점검 162), 선생님이 직접 쓴 규칙은 그대로 */
    const old = '이 쟁점의 표현은 해당 요소 점수의 절반만 인정';
    assert.equal(T.ruleNow(QR, old), T.partRule(QR));
    assert.doesNotMatch(T.ruleNow(QR, '단위 → 부분 인정(해당 요소 점수의 절반만 줌)'), /절반/);
    assert.equal(T.ruleNow(QR, '절반 쪽 넘으면 중'), '절반 쪽 넘으면 중');
    assert.equal(T.ruleNow({ type: 'text' }, old), old);
    assert.match(T.partTxt({ type: 'text' }) + T.partRule({ type: 'text' }), /절반.*절반/);
});

test('결시는 합계 0 이 아니라 결시, 점수 없는 학생은 빈칸, 진짜 0점은 0', () => {
    const S = { qs: [clone(QR)], pages: [
        pg('1-1', { score: 5, text: '답' }), pg('1-3', {}, { absent: true, tk: { state: 'absent' } }), pg('1-1', { score: 0, text: '' }), pg('1-2', { text: '아직' }),
        pg('1-1', {}, { absent: 1, more: [{ absent: 1 }] }), pg('1-1', { score: 4 }, { absent: true, tk: {} })] };
    const T = load(S);
    assert.deepEqual(plain(S.pages.map(T.totCell)), [5, '결시', 0, '', '미제출', 4]);   // 결시라도 선생님이 넣은 점수(인정점)는 점수대로
    assert.deepEqual(plain(T.scoreHead().slice(-2)), ['질문의 질(5)', '합계']);
    assert.equal(T.wide()[2].at(-1), '결시');
    T.xlsx();
    const by = Object.fromEntries(plain(T.SHEETS));
    assert.deepEqual(Object.keys(by).slice(0, 3), ['1-1', '1-2', '1-3']);
    assert.deepEqual(by['학급별 평균'][1], ['1-1', 4, 1, 3, 3, 3]);
    assert.deepEqual(by['학급별 평균'][3].slice(0, 4), ['1-3', 1, 1, 0]);
});

test('CSV: 수식으로 읽힐 글은 글자로, 숫자는 그대로', () => {
    const { csvQ } = load({ qs: [], pages: [] });
    assert.equal(csvQ('=HYPERLINK("http://x","눌러")'), '"\'=HYPERLINK(""http://x"",""눌러"")"');
    assert.deepEqual([' =1', '+a', '- 항목', '@x', '-3', '2.5', null].map(csvQ), ['"\' =1"', '"\'+a"', '"\'- 항목"', '"\'@x"', '"-3"', '"2.5"', '""']);
});
function clone(o) { return JSON.parse(JSON.stringify(o)); }

test('태블릿 평가(활동지 양식 없음)의 채점 결과 표: 오류 없이 점수, 결시는 결시', () => {
    const cut = (L, start) => { const i = L.findIndex(l => l.startsWith(start)); assert.ok(i >= 0, start); return L[i]; };
    const home = read('09-home.js'), perf = read('08-perf.js');
    const i = perf.findIndex(l => l.startsWith(' resHtml(tp){')), j = perf.findIndex((l, k) => k > i && l.includes('</table></div>`}'));
    const ctx = vm.createContext({ KG: { chip: () => '' } });
    vm.runInContext(SRC.replace('PF={}', 'PF={uncT:()=>false,' + cut(home, ' absNote(p){') + perf.slice(i, j + 1).join('\n').replace(/,$/, '') + '}').replace('const typeOf', 'const labN=i=>lab(i),typeOf').replace('this.T=', 'this.R=t=>PF.resHtml(t);this.T='), ctx);
    ctx.T.S = { qs: [clone(QR)], pages: [pg('1-1', { score: 2.5, text: '답' }), pg('1-1', {}, { absent: true, tk: {} }), pg('1-1', { text: '답' })] };
    const cells = [...ctx.R(5).matchAll(/<td class="n">(.*?)<\/td>/g)].map(m => m[1]);
    assert.deepEqual(cells, ['2.5<small>/5</small>', '결시', '-<small>/5</small>']);
});

test('자기 보고서·세특 표의 [열기] 단추에 할 일이 있음', () => {
    const line = read('15-coach-report.js').find(l => l.includes("'접기':'열기'"));
    assert.match(line, /<button class="btn ghost sm" onclick="SR\.tog\(/);
});
