/* 채점 앱: 학생 스캔의 쪽을 양식 자리에 맞추기(web/exam/js/08-perf.js align) — 빈 활동지에 손글씨가 가득하면 쪽 모양만으로 앞뒤를 못 가려, 이름 칸이 있는 쪽으로 정함 */
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const JS=f=>fs.readFileSync(path.join(__dirname,'..','web','exam','js',f),'utf8'),P8=JS('08-perf.js'),cut=(a,b)=>P8.slice(P8.indexOf(a),P8.indexOf(b));
const D=24*34,vec=o=>{const v=new Float32Array(D);for(const[k,x]of Object.entries(o))v[k]=x;let q=0;for(const x of v)q+=x*x;q=Math.sqrt(q);return v.map(x=>x/q)};
/* 자리 0=앞쪽 무늬, 1=뒤쪽 무늬, 2·3=빈 활동지만의 무늬. 빈 활동지는 채워진 쪽과 거의 안 닮았고, 우연히 반대쪽과 조금 더 닮음(gap) */
function mk(pages,{gap=.15,table=()=>true}={}){const SIG={T1:vec({2:1,1:gap}),T2:vec({3:1,0:gap})},A=pages.map((x,i)=>{SIG['p'+i]=vec({[x.look??(x.f?0:1)]:1,[10+i]:.6});return{rec:{img:'p'+i,imgId:'p'+i},x}}),
 c=vm.createContext({console,S:{sheet:{th:['T1','T2'],use:[1,2],at:1}},pfOn:()=>true,wsEnter:async()=>{},msg(){},corr:(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0),inkOf:async()=>.1,pgSig:async g=>SIG[g.img]});
 vm.runInContext('var PF={'+cut(' blankT(ink){',' period(sig,')+cut(' async align(A,mode,P)',' /* ===== v27 한 번에 올리기')+'};'+JS('23-mask-pages.js')+';this.PF=PF',c);
 c.PF.lineMask=async u=>({y:.05,h:.04,...(u==='T1'||u[0]==='p'&&pages[+u.slice(1)].f&&table(+u.slice(1))?{sure:1}:{})});return{c,A}}
const F={f:1},B={},got=async(pages,o)=>{const{c,A}=mk(pages,o),R=await c.PF.align(A,'seq',2);return R&&R.G.map(g=>[...g].map(x=>x?A.indexOf(x)+1:0).join('+')).join(' ')};

test('손글씨가 가득해 양식과 닮지 않아도 반 전체의 앞뒤가 바뀌지 않는다',async()=>{const C=[F,B,F,B,F,B,F,B];
 assert.equal(await got(C),'1+2 3+4 5+6 7+8');
 assert.equal(await got(C,{gap:.08,table:()=>false}),'1+2 3+4 5+6 7+8','이름 칸을 못 찾아도 작은 차이로는 돌리지 않음')});

test('첫 학생의 앞쪽이 빠진 스캔은 이름 칸으로 자리를 알아낸다',async()=>{assert.equal(await got([B,F,B,F,B,F,B,F,B]),'0+1 2+3 4+5 6+7 8+9')});

test('한 학생만 장 순서가 바뀌었는데 쪽 모양이 헷갈려도 이름 칸이 있는 쪽을 앞에 둔다',async()=>{assert.equal(await got([F,B,F,B,{look:0},{f:1,look:1},F,B]),'1+2 3+4 6+5 7+8')});
