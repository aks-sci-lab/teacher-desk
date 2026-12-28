/* 채점 앱: 다음 반을 올려 가림 칸이 달라져도 앞 반의 고친 점수·글이 지워지지 않게(web/exam/js/22-keep-graded.js) */
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const JS=f=>fs.readFileSync(path.join(__dirname,'..','web','exam','js',f),'utf8');
const M1='1,0.030,0.097,0.940,0.046n',M2='1,0.030,0.120,0.940,0.046n',B='0.0000,0.0000,1.0000,1.0000@1:0|0';
function mk(o={}){const c=vm.createContext({console,S:{pages:[],tplPf:{1:1},sheet:{masks:[]},...o.S},pfOn:()=>o.on!==false,busy:false,qpKey:'',
  clone:x=>structuredClone(x),save:async()=>{},render(){},msg(){},asked:[],appConfirm:async t=>{c.asked.push(t);return o.yes!==false},appAlert:async()=>{},
  handLock:r=>!!r.tEdit&&r.score!=='',PF:{cleanM:m=>m,sig:()=>o.sig||M2,note:(t,k)=>{c.S.pfNotes=[{t,k}]}}});vm.runInContext(JS('22-keep-graded.js')+';this.KG=KG',c);return c}
const read=(k,x={})=>({crop:'c',cropId:'i',key:k,text:'고친 글',score:9,rv:1,tok:true,checked:true,...x});
const J=x=>JSON.parse(JSON.stringify(x));

test('다음 반의 가림이 달라도 앞에 자른 답안은 그대로 둔다(읽었든 안 읽었든)',()=>{const{KG}=mk();
 assert.equal(KG.hold({},{id:'1'},read(B+'|M'+M1),B+'|M'+M2),true);
 assert.equal(KG.hold({},{id:'1'},{crop:'c',key:B+'|M'+M1},B+'|M'+M2),true);
 assert.equal(KG.hold({},{id:'1'},read(B+'|M'+M1),B),true)});

test('채점할 쪽만 달라져도 읽은 답은 그대로, 몇 쪽 그림인지 남긴다',()=>{const{KG}=mk(),r=read(B+'#a|M'+M1),k='0.0000,0.0000,1.0000,1.0000@1:0;0.0000,0.0000,1.0000,1.0000@2:0|0#a,b|M'+M1;
 assert.equal(KG.hold({},{id:'1'},r,k),true);assert.deepEqual(J(r.pgs),[1]);
 assert.equal(KG.hold({layout:{}},{id:'1'},read(B+'#a|M'+M1),k),false,'선생님이 그 학생 영역을 직접 고침')});

test('영역을 고치거나 쪽을 바꾸거나 그림이 없으면 전처럼 다시 자른다',()=>{const{KG}=mk();
 assert.equal(KG.hold({},{id:'2'},read(B+'|M'+M1),B.replace('1.0000@','0.5000@')+'|M'+M1),false);
 assert.equal(KG.hold({},{id:'1'},read('~'+B+'|M'+M1),B+'|M'+M2),false);
 assert.equal(KG.hold({},{id:'1'},read(B+'|M'+M1,{crop:null}),B+'|M'+M2),false);
 assert.equal(mk({on:false}).KG.hold({},{id:'1'},read(B+'|M'+M1),B+'|M'+M2),false)});

test('가림을 고친 답만 다시 자르고, 글과 점수를 둘지 지울지는 물어서 정한다',async()=>{const c=mk(),{KG}=c,q={id:'1'},n=B+'|M'+M2;
 let r=read(B+'|M'+M1);KG.mark(r,'keep');assert.equal(r.key[0],'=');assert.equal(KG.hold({},q,r,n),false);
 KG.mark(r,'all');assert.equal(r.key,'~'+B+'|M'+M1);KG.mark(r,'keep');assert.equal(r.key[0],'~','지우기로 한 것은 그대로');
 assert.equal(await KG.ask(3),'all');assert.match(c.asked[0],/답안이 3건.*고친 글.*지워집니다.*직접 넣은 점수는 바뀌지 않습니다/s);
 assert.equal(await mk({yes:false}).KG.ask(3),'keep')});

test('다시 읽기 전의 점수와 글을 남기고 되돌린다(그림은 새 것 그대로)',async()=>{const c=mk(),r=read(B,{areaChanged:true}),p={imgId:'x',res:{1:r}};c.S.pages=[p];c.KG.run();c.KG.keep(p,{id:'1'},r);
 assert.equal(c.S.pfNotes[0].k,'redo');Object.assign(r,{text:'AI 글',score:12,checked:false,crop:'새 그림',areaChanged:false});await c.KG.undo();
 assert.equal(r.text,'고친 글');assert.equal(r.score,9);assert.equal(r.checked,true);assert.equal(r.crop,'새 그림');assert.equal(r.areaChanged,undefined);assert.equal(c.S.redoBak,undefined)});

test('다시 자르기와 지우기 자리에 끼워져 있다',()=>{
 assert.match(JS('03-pages.js'),/KG\.hold\(p,q,r,key\)\)continue/);assert.match(JS('04-grade.js'),/areaChanged\)\{KG\.keep\(p,q,r\);KG\.wipe\(r\)/);
 assert.match(JS('03-pages.js'),/r\.key\[0\]!=='='&&\(r\.text/)});

test('알림 ✕ 는 되돌리기를 남기고, 되돌리기만 남았을 때는 물어보고 지운다',async()=>{const go=async(notes,o)=>{const c=mk(o);c.S.redoBak={L:[{}]};c.S.pfNotes=notes;await c.KG.clear();return[c.asked.length,c.S.pfNotes.map(x=>x.k),!!c.S.redoBak]};
 assert.deepEqual(await go([{k:'warn'},{k:'redo'}]),[0,['redo'],true]);
 assert.deepEqual(await go([{k:'redo'}],{yes:false}),[1,['redo'],true]);
 assert.deepEqual(await go([{k:'redo'}]),[1,[],false]);
 const c=mk();c.S.pfNotes=[{k:'warn'}];await c.KG.clear();assert.deepEqual([c.asked.length,c.S.pfNotes.length],[0,0])});

test('글을 고친 뒤 점수를 직접 넣으면 이어서 채점이 AI 점수로 덮지 않는다',()=>{const L=(f,re)=>JS(f).match(re)[0],r=read(B,{gt:'AI 가 읽은 글',rv:7,score:12});
 const c=vm.createContext({S:{qs:[{id:'1',pts:20}],pages:[{res:{1:r}},{res:{1:{crop:'c'}}}]},ES:{lv:()=>null},KG:{part:()=>false},rv:()=>7,onlyMode:()=>false,zeroLock:()=>false,render(){},noteFocus(){},msg(){},save(){},setTimeout:()=>0,clearTimeout(){},tm:0});
 vm.runInContext([L('03-pages.js',/^const hasT=.*$/m),L('03-pages.js',/^const textChanged=.*$/m),L('03-pages.js',/^const handLock=.*$/m),L('03-pages.js',/^const isGraded=.*$/m),L('07-review.js',/^function upd\(.*$/m)].join('\n')+';this.G=isGraded;this.upd=upd',c);
 assert.equal(c.G(r,c.S.qs[0]),false,'글만 고침 → 다시 채점');
 c.upd(0,'1','score','7');assert.deepEqual([r.score,r.checked,c.G(r,c.S.qs[0])],[7,true,true]);
 r.text='또 고친 글';assert.equal(c.G(r,c.S.qs[0]),true,'그 뒤에 글을 또 고쳐도 선생님 점수 그대로');
 const n=c.S.pages[1].res[1];c.upd(1,'1','score','5');assert.deepEqual([n.score,n.manual,c.G(n,c.S.qs[0])],[5,true,true],'아직 안 읽은 답에 넣은 점수')});

/* 2026-12-28 점검: [다시 전사]·처음부터 다시 전사·보강한 쪽·쪽 순서·빈칸 표시·⚡ 일괄 채점 도중에는 직접 넣은 점수가 묻지 않고 없어졌음 */
test('점수를 지우는 자리는 직접 넣은 점수를 남기거나 먼저 묻는다',()=>{const G=JS('04-grade.js'),F=JS('05-flow.js');
 assert.equal((G.match(/resetRes\(/g)||[]).length,2,'다시 전사 단추 둘만 바로 지움');
 assert.match(G,/async function rowRun\(i,qid\)\{const r0=.*?;if\(handLock\(r0\)&&!await appConfirm\(/);assert.match(G,/async function pageRun\(i\)\{const h=.*?filter\(handLock\).*?appConfirm\(/);
 assert.equal((G.match(/KG\.wipe\(/g)||[]).length,2);assert.doesNotMatch(F,/r\.score=''/);assert.equal((F.match(/KG\.zap\(r\)/g)||[]).length,4);
 assert.match(JS('06-list.js'),/const H=T\.filter\(x=>PJ\.byHand\(x\.r\)\);.*?held:held\.concat\(H\)/);
 assert.match(JS('08-perf.js'),/onclick="KG\.clear\(\)"[^>]*>✕/,'알림 ✕ 가 [되돌리기]까지 지우지 않음')});
test('[↻ N쪽씩 다시 묶기]는 쪽 수가 모두 맞아도 보인다(잘못 묶인 반만 바로잡게). 학생마다 파일 하나면 안 보인다',()=>{
 const c=vm.createContext({S:{pps:2,pages:[{n:2}]},pgN:p=>p.n});vm.runInContext(JS('03-pages.js').match(/^const rgOk=.*$/m)[0]+';this.R=()=>[rgOk(),rgNeed()].join()',c);
 assert.equal(c.R(),'true,false');c.S.grp='file';assert.equal(c.R(),'false,false');c.S.grp='seq';c.S.pps=1;assert.equal(c.R(),'false,true');
 assert.match(JS('03-pages.js'),/PGI==null&&\(rgOk\(\)\|\|rgNeed\(\)\)\?`<button/)});
