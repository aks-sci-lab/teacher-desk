/* 채점 앱: 이름 가림을 쪽마다 두고, 확인하기 전에는 자르지도 보내지도 않음(web/exam/js/23-mask-pages.js) */
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const JS=f=>fs.readFileSync(path.join(__dirname,'..','web','exam','js',f),'utf8');
const J=x=>JSON.parse(JSON.stringify(x)),line=(f,s)=>JS(f).split('\n').find(l=>l.startsWith(s));
const NAME={x:.03,y:.1,w:.94,h:.05,k:'name'};
function mk(S,o={}){const P=JS('08-perf.js'),c=vm.createContext({console,S:{qs:[{id:'1'}],tpl:{1:[0,0,1,1,1]},...S},pfOn:()=>true,layout:p=>p.layout||c.S.tpl,WSCUR:null,wsEnter:async()=>{},esc:x=>x,msg(){},render(){},save:async()=>true,cropped:[],asked:[],
  crop:async p=>{c.cropped.push(p)},appConfirm:async t=>{c.asked.push(t);return o.yes!==false},clsOf:p=>p.cls||'1반',labN:i=>i+1});
 vm.runInContext(['const pgsOf','const segs'].map(s=>line('01-core.js',s)).join('\n')+`\nvar PF={cleanM:M=>M.map(m=>({pg:m.pg,x:+m.x.toFixed(4),y:+m.y.toFixed(4),w:+m.w.toFixed(4),h:+m.h.toFixed(4),...(m.k?{k:m.k}:{})})),note(){},`
  +P.slice(P.indexOf(' masks(pg,g){'),P.indexOf(' /* v44.10 이름 가림 칸'))+'};'+JS('22-keep-graded.js')+JS('23-mask-pages.js')+';this.PF=PF;this.KG=KG;this.set=v=>NMK=v',c);return c}
const pg=(x={})=>({img:'그림',imgId:'a',file:'1반.pdf',n:30,...x});

test('확인하지 않았거나 다른 자리로 옮긴 쪽은 준비 안 됨, 미제출 자리는 괜찮음',()=>{const{PF}=mk({sheet:{use:[1],masks:[]},pages:[]});
 assert.equal(PF.ready(pg({res:{}})),false);
 assert.equal(PF.ready(pg({mk:{p:1,m:[NAME]}})),true);
 assert.equal(PF.ready(pg({mk:{p:2,m:[]}})),false,'2쪽으로 확인한 쪽이 1쪽 자리로 옴');
 assert.equal(PF.ready(pg({absent:1})),true);
 assert.equal(PF.ready(pg({mk:{p:1,m:[]},layout:{1:[0,0,1,1,2]},more:[pg()]})),false,'그 학생만 따로 정한 영역의 2쪽');
 assert.equal(PF.ready(pg({mk:{p:1,m:[]},more:[pg()]})),true,'안 쓰는 쪽은 안 물음')});

test('옛 자료는 답에 적힌 가림을 이어 읽고, 열쇠가 글자까지 같다',()=>{const key='0.0150,0.0100,0.9700,0.9800@1:0|0#a,b|M1.000,0.030,0.097,0.940,0.046n;1.000,0.500,0.200,0.100,0.050|0',
 p=pg({res:{1:{key,cropId:'c'}},more:[pg()]}),mv=pg({res:{1:{key:'~'+key,cropId:'c'}}}),no=pg({res:{}}),none=pg({res:{1:{key:'0.0150@1:0|0',crop:'c'}}}),c=mk({sheet:{use:[1],masks:[{pg:1,...NAME,y:.5}]},pages:[p,mv,no,none]});
 c.PF.adopt();
 assert.deepEqual(J(p.mk),{p:1,m:[{x:.03,y:.097,w:.94,h:.046,k:'name'},{x:.5,y:.2,w:.1,h:.05}],s:0});assert.deepEqual(J(p.more[0].mk),{p:2,m:[],s:0});
 assert.equal('|M'+c.PF.sig(p),key.slice(key.indexOf('|M')));
 assert.equal(mv.mk,undefined,'쪽을 옮긴 학생은 다시 확인');assert.equal(no.mk,undefined);assert.deepEqual(J(none.mk),{p:1,m:[]});
 delete p.mk;c.PF.adopt();assert.equal(p.mk,undefined,'한 번만')});

test('밀린 스캔을 알아채 가림도 그만큼 옮긴다',()=>{const{PF}=mk({pages:[]}),a=new Float32Array(848);for(const y of[60,61,88,89,150,240,300,301,390])a[y]=4000;for(let y=0;y<848;y++)a[y]+=(y*37%11)*20;
 for(const d of[0,17,-23,34]){const b=new Float32Array(848);for(let y=0;y<848;y++)b[y]=(a[y-d]||0)+(y*53%13)*15;const r=PF.shift(a,b);assert.equal(r.d,d);assert.ok(r.s>.45,String(r.s))}
 const z=new Float32Array(848);for(const y of[30,120,200,275,350])z[y]=z[y+1]=4000;assert.ok(PF.shift(a,z).s<.45,'다른 양식');
 assert.deepEqual(J(PF.mvM([{x:0,y:.01,w:1,h:.05,k:'name'}],-.03)).map(m=>[m.y,+m.h.toFixed(3)]),[[0,.03]])});

test('확인하면 쪽마다 적고 자르며, 읽은 답은 글과 점수를 두고 그림만 다시 가린다',async()=>{const r={key:'k|M1',crop:'c',text:'고친 글',rv:1},p=pg({res:{1:r},mk:{p:1,m:[{x:0,y:0,w:1,h:.1}]}}),q=pg({res:{}}),c=mk({sheet:{use:[1],masks:[{pg:1,...NAME}],th:[]},pages:[p,q]},{yes:false});
 await c.PF.mkApply({L:[{p,g:p,k:1,m:[NAME]},{p:q,g:q,k:1,m:[NAME]}],o:{},tpl:{1:[{...NAME,y:.2}]}});
 assert.deepEqual([J(p.mk),J(q.mk)],[{p:1,m:[NAME]},{p:1,m:[NAME]}]);assert.equal(r.key,'=k|M1');assert.equal(r.text,'고친 글');assert.equal(c.asked.length,1);
 assert.equal(c.cropped.length,2);assert.equal(c.S.sheet.masks[0].y,.2,'다음에 올릴 때 제안할 자리');
 c.cropped.length=0;await c.PF.mkApply({L:[{p,g:p,k:1,m:[NAME]}],o:{all:1},tpl:{}});assert.deepEqual([c.cropped.length,c.asked.length],[0,1],'바뀐 것이 없으면 아무것도 안 함')});

test('확인할 쪽이 없으면 창이 안 뜨고, AI 로 보내는 길은 모두 확인을 거친다',async()=>{const c=mk({sheet:{use:[1],masks:[]},pages:[pg({mk:{p:1,m:[]}}),pg({skip:true})]});assert.equal(await c.PF.askMasks(),true);
 const p3=JS('03-pages.js'),p8=JS('08-perf.js'),p9=JS('09-home.js');
 assert.match(p3,/async function crop\(p\)\{const L=layout\(p\);if\(!L\)return;if\(pfOn\(\)&&!PF\.ready\(p\)\)/);
 assert.match(p3,/async function ensureLayout\(i,force\)\{const p=S\.pages\[i\];\s*if\(pfOn\(\)&&!PF\.ready\(p\)&&!await PF\.askMasks\(\)\)throw/);
 assert.match(p8,/await upPages\(fs\);[\s\S]{0,120}if\(!await PF\.askMasks\(\)\)/);assert.match(p9,/if\(!await PF\.askMasks\(\)\)\{await save\(\)/);
 assert.match(p8,/if\(g&&!PF\.okPg\(g,pg\)\)throw/);
 const gr=JS('04-grade.js')+JS('05-flow.js');assert.ok([...gr.matchAll(/await crop\(p\)/g)].length<=[...gr.matchAll(/await ensureLayout\(i\)/g)].length,'자르기 전에 늘 ensureLayout');
 assert.match(JS('01-core.js'),/'absent','hx','mk'\]/)});

test('이름이 있는 1쪽이 2쪽 자리로 옮겨 와도 가림을 그대로 제안한다',async()=>{const g=pg({mk:{p:1,m:[NAME]}}),{PF}=mk({sheet:{use:[1,2],masks:[{pg:1,...NAME}]},pages:[]}),it={g,k:2};
 await PF.propose(it,{});assert.deepEqual(J(it.m),[NAME])});
