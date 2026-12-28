/* 채점 앱: 학생 스캔의 쪽을 양식 자리에 맞추기(web/exam/js/08-perf.js align) — 빈 활동지에 손글씨가 가득하면 쪽 모양만으로 앞뒤를 못 가려, 이름 칸이 있는 쪽으로 정함 */
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const JS=f=>fs.readFileSync(path.join(__dirname,'..','web','exam','js',f),'utf8'),P8=JS('08-perf.js'),cut=(a,b)=>P8.slice(P8.indexOf(a),P8.indexOf(b));
const D=24*34,vec=o=>{const v=new Float32Array(D);for(const[k,x]of Object.entries(o))v[k]=x;let q=0;for(const x of v)q+=x*x;q=Math.sqrt(q);return v.map(x=>x/q)};
/* 자리 0=앞쪽 무늬, 1=뒤쪽 무늬, 2·3=빈 활동지만의 무늬. 빈 활동지는 채워진 쪽과 거의 안 닮았고, 우연히 반대쪽과 조금 더 닮음(gap) */
function mk(pages,{gap=.15,table=()=>true,P=2,own=0}={}){const K=[...Array(P).keys()],SIG=Object.fromEntries(K.map(k=>['T'+(k+1),vec({[P+k]:1,[(k+1-own)%P]:gap})])),A=pages.map((x,i)=>{SIG['p'+i]=vec({[x.look??(x.f?0:1)]:1,[10+i]:.6});return{rec:{img:'p'+i,imgId:'p'+i},x}}),
 c=vm.createContext({console,S:{sheet:{th:K.map(k=>'T'+(k+1)),use:K.map(k=>k+1),at:1}},pfOn:()=>true,wsEnter:async()=>{},msg(){},corr:(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0),inkOf:async()=>.1,pgSig:async g=>SIG[g.img]});
 vm.runInContext('var PF={'+cut(' blankT(ink){',' period(sig,')+cut(' async align(A,mode,P)',' /* ===== v27 한 번에 올리기')+'};'+JS('23-mask-pages.js')+JS('24-page-order.js')+';PF.orderDlg=async()=>false;this.PF=PF',c);
 c.PF.lineMask=async u=>({y:.05,h:.04,...(u==='T1'||u[0]==='p'&&pages[+u.slice(1)].f&&table(+u.slice(1))?{sure:1}:{})});return{c,A}}
const F={f:1},B={},got=async(pages,o)=>{const{c,A}=mk(pages,o),R=await c.PF.align(A,'seq',2);return R&&R.G.map(g=>[...g].map(x=>x?A.indexOf(x)+1:0).join('+')).join(' ')};

test('손글씨가 가득해 양식과 닮지 않아도 반 전체의 앞뒤가 바뀌지 않는다',async()=>{const C=[F,B,F,B,F,B,F,B];
 assert.equal(await got(C),'1+2 3+4 5+6 7+8');
 assert.equal(await got(C,{gap:.08,table:()=>false}),'1+2 3+4 5+6 7+8','이름 칸을 못 찾아도 작은 차이로는 돌리지 않음')});

test('첫 학생의 앞쪽이 빠진 스캔은 이름 칸으로 자리를 알아낸다',async()=>{assert.equal(await got([B,F,B,F,B,F,B,F,B]),'0+1 2+3 4+5 6+7 8+9')});

test('한 학생만 장 순서가 바뀌었는데 쪽 모양이 헷갈려도 이름 칸이 있는 쪽을 앞에 둔다',async()=>{assert.equal(await got([F,B,F,B,{look:0},{f:1,look:1},F,B]),'1+2 3+4 6+5 7+8')});

/* 반 전체가 뒤쪽부터 스캔됨(24-page-order.js): 첫 장이 빠진 것과 쪽 모양만으로는 구별되지 않아 선생님께 여쭘 */
const ask=async(pages,yes,o)=>{const{c,A}=mk(pages,o),Q=[];vm.runInContext(JS('24-page-order.js'),c);c.PF.orderDlg=async(x,alt)=>{Q.push(alt.O.join());return yes};const R=await c.PF.align(A,'seq',o?.P||2);return[Q.join('|'),R.G.map(g=>[...g].map(x=>x?A.indexOf(x)+1:0).join('+')).join(' ')]};
test('반 전체가 뒤쪽, 앞쪽 차례면 한 번 여쭙고 고른 대로 묶는다',async()=>{const C=Array(8).fill([B,F]).flat();
 assert.deepEqual(await ask(C,true),['1,0',Array.from({length:8},(_,i)=>`${i*2+2}+${i*2+1}`).join(' ')]);
 assert.deepEqual((await ask([B,F,B,F,B,F,B,F,B],false)),['1,0','0+1 2+3 4+5 6+7 8+9']);
 assert.equal((await ask([B,F,B,F,F,B,F,B,F,B,F,B,F],true))[1],'2+1 4+3 5+0 7+6 9+8 11+10 13+12','가운데 한 장이 빠져도 뒤가 밀리지 않음')});
test('1쪽부터 시작하는 스캔은 쪽이 빠지거나 바뀌어도 여쭙지 않는다',async()=>{for(const C of[Array(6).fill([F,B]).flat(),[F,B,F,B,F,B,F],[F,B,F,F,B,F,B,F,B],[F,B,F,B,B,F,B,F,B],[F,B,B,F,F,B,F,B]])assert.equal((await ask(C,true))[0],'',C.map(x=>x.f?'앞':'뒤').join(''))});
test('세 쪽 활동지가 끝 쪽부터 스캔돼도 한 학생의 세 쪽을 묶는다',async()=>{const p=k=>k?{look:k}:{f:1,look:0},C=(n,O)=>Array(n).fill(O.map(p)).flat(),want=(n,f)=>Array.from({length:n},(_,i)=>f(i*3)).join(' ');
 for(const n of[4,12])assert.equal((await ask(C(n,[2,1,0]),true,{P:3,own:1,gap:.25}))[1],want(n,i=>`${i+3}+${i+2}+${i+1}`),n+'명');
 assert.deepEqual(await ask(C(12,[0,1,2]),true,{P:3,own:1,gap:.25}),['',want(12,i=>`${i+1}+${i+2}+${i+3}`)])});

/* 빈 활동지 없이 학생 스캔만으로 시작할 때(24-page-order.js frontPg): 스캔 첫 쪽을 1쪽으로 짐작하지 않고, 헷갈리면 앞쪽을 여쭘. pages 의 row = 이름 칸처럼 보이는 줄이 있는 쪽 */
const front=async(pages,pick,{P=2,old,mode='seq'}={})=>{const Q=[],c=vm.createContext({console,corr:(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0),pgSig:async g=>vec({[g.img]:1})}),N=pages.length,first=[...Array(P).keys()].map(k=>pages.findIndex(x=>x.look===pages[k].look)),D={mode,rep:first,of:new Map(pages.map((x,t)=>[t,x.look]))};
 vm.runInContext('var PF={'+cut(' blankT(ink){',' period(sig,')+'};'+JS('24-page-order.js')+';this.PF=PF',c);c.PF.lineMask=async u=>pages[u].row?{sure:1}:{};c.PF.frontAsk=async(L,row)=>{Q.push(row===2?'여러 쪽':row?'줄':'쪽 수');return pick};
 await c.PF.frontPg(D,[...Array(N).keys()],pages.map(x=>vec({[x.look]:1})),pages.map(()=>.1),old);return[Q.join(),D.rep.map(t=>pages[t].look).join(),D.fr]};
const f={look:0,row:1},b={look:1},f0={look:0},t={look:1,row:1},rep=(n,...x)=>Array(n).fill(x).flat();
test('스캔만으로 시작해도 앞쪽부터 스캔한 반은 앞쪽을 여쭙지 않는다',async()=>{for(const C of[rep(6,f,b),rep(6,f0,b),[...rep(5,f,b),f0,b]])assert.deepEqual(await front(C,1),['','0,1',undefined]);
 assert.equal((await front(rep(6,b,f),1,{mode:'file'}))[0],'','학생마다 파일 하나면 그대로')});
test('스캔 첫 쪽에 이름 칸이 없고 다른 쪽에 있거나 쪽 수가 남으면 앞쪽을 여쭙고, 고른 쪽을 1쪽으로 한다',async()=>{
 assert.deepEqual(await front(rep(6,b,f),1),['줄','0,1',1],'뒤쪽부터 스캔한 반');assert.deepEqual(await front(rep(6,b,f).slice(0,-1),1),['줄','0,1',1]);
 assert.deepEqual(await front(rep(6,f0,t),0),['줄','0,1',1],'앞쪽 이름은 글자뿐, 뒤쪽에 짧은 표: 첫 쪽을 고르면 그대로');
 assert.deepEqual(await front(rep(6,f,t),0),['여러 쪽','0,1',1],'뒤쪽에도 이름 칸처럼 보이는 표');assert.deepEqual(await front(rep(6,t,f),1),['여러 쪽','0,1',1],'그런 활동지를 뒤쪽부터 스캔: 첫 쪽의 표를 이름 칸으로 알고 넘어가지 않음');
 assert.deepEqual(await front(rep(6,f0,b).slice(1),1),['쪽 수','0,1',1],'이름 칸을 못 찾아도 첫 장이 빠지면 쪽 수가 남음');
 for(const C of[[...rep(5,f,b),f],[...rep(2,f,b),f,...rep(3,f,b)]])assert.deepEqual(await front(C,0),['쪽 수','0,1',1],'첫 쪽에만 이름 칸이 보여도 쪽 수가 남으면 물음')});
test('다시 묶을 때는 지금 1쪽을 그대로 1쪽으로 두고, 이미 고른 평가는 다시 여쭙지 않는다',async()=>{
 assert.deepEqual(await front(rep(6,b,f),0,{old:{th:['0'],at:1}}),['','0,1',undefined],'1쪽 = 앞쪽');assert.deepEqual(await front(rep(6,b,f),0,{old:{th:['1'],at:1,fr:1}}),['','1,0',1],'선생님이 고른 1쪽 = 뒤쪽')});
