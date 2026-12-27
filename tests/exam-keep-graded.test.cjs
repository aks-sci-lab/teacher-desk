/* 채점 앱: 다음 반을 올려 가림 칸이 달라져도 앞 반의 고친 점수·글이 지워지지 않게(web/exam/js/22-keep-graded.js) */
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const JS=f=>fs.readFileSync(path.join(__dirname,'..','web','exam','js',f),'utf8');
const M1='1,0.030,0.097,0.940,0.046n',M2='1,0.030,0.120,0.940,0.046n',B='0.0000,0.0000,1.0000,1.0000@1:0|0';
function mk(o={}){const c=vm.createContext({console,S:{pages:[],tplPf:{1:1},sheet:{masks:[]},...o.S},pfOn:()=>o.on!==false,busy:false,qpKey:'',
  clone:x=>structuredClone(x),save:async()=>{},render(){},msg(){},asked:[],appConfirm:async t=>{c.asked.push(t);return o.yes!==false},appAlert:async()=>{},
  PF:{cleanM:m=>m,sig:()=>o.sig||M2,note:(t,k)=>{c.S.pfNotes=[{t,k}]}}});vm.runInContext(JS('22-keep-graded.js')+';this.KG=KG',c);return c}
const read=(k,x={})=>({crop:'c',cropId:'i',key:k,text:'고친 글',score:9,rv:1,tok:true,checked:true,...x});
const J=x=>JSON.parse(JSON.stringify(x));

test('다음 반의 가림이 달라도 앞에 자른 답안은 그대로 둔다(읽었든 안 읽었든)',()=>{const{KG}=mk();
 assert.equal(KG.hold({},{id:'1'},read(B+'|M'+M1),B+'|M'+M2,''),true);
 assert.equal(KG.hold({},{id:'1'},{crop:'c',key:B+'|M'+M1},B+'|M'+M2,''),true);
 assert.equal(KG.hold({},{id:'1'},read(B+'|M'+M1),B,''),true)});

test('채점할 쪽만 달라져도 읽은 답은 그대로, 몇 쪽 그림인지 남긴다',()=>{const{KG}=mk(),r=read(B+'#a|M'+M1),k='0.0000,0.0000,1.0000,1.0000@1:0;0.0000,0.0000,1.0000,1.0000@2:0|0#a,b|M'+M1;
 assert.equal(KG.hold({},{id:'1'},r,k,''),true);assert.deepEqual(J(r.pgs),[1]);
 assert.equal(KG.hold({layout:{}},{id:'1'},read(B+'#a|M'+M1),k,''),false,'선생님이 그 학생 영역을 직접 고침')});

test('영역을 고치거나 쪽을 바꾸거나 그림이 없으면 전처럼 다시 자른다',()=>{const{KG}=mk();
 assert.equal(KG.hold({},{id:'2'},read(B+'|M'+M1),B.replace('1.0000@','0.5000@')+'|M'+M1,''),false);
 assert.equal(KG.hold({},{id:'1'},read('~'+B+'|M'+M1),B+'|M'+M2,''),false);
 assert.equal(KG.hold({},{id:'1'},read(B+'|M'+M1,{crop:null}),B+'|M'+M2,''),false);
 assert.equal(mk({on:false}).KG.hold({},{id:'1'},read(B+'|M'+M1),B+'|M'+M2,''),false)});

test('양식을 고쳐 [지우고 다시 읽기]여도 다른 가림으로 확인한 반은 그대로 둔다',()=>{const M3=M2.replace('0.046','0.076'),{KG}=mk({S:{sheet:{lin:[M2]}}}),q={id:'1'},n=B+'|M'+M3;
 assert.equal(KG.hold({},q,read(B+'|M'+M2),n,'all'),false);
 assert.equal(KG.hold({},q,read(B+'|M'+M2),n,'new'),true);
 assert.equal(KG.hold({},q,{crop:'c',key:B+'|M'+M2},n,'new'),false);
 for(const how of['','new','all'])assert.equal(KG.hold({},q,read(B+'|M'+M1),n,how),true,'앞 반 이름 칸은 다른 자리');
 assert.equal(KG.hold({},q,{crop:'c',key:B+'|M'+M1},n,'all'),true)});

test('가림이 바뀌고 읽은 답이 있을 때만 묻고, 지워진다는 것을 알린다',async()=>{const P=[{res:{1:read(B+'|M'+M1)}},{res:{1:read(B+'|M'+M2)}}],old={masks:[{y:1}],use:[1]};
 let c=mk({S:{pages:P}});assert.equal(await c.KG.ask(old,{masks:[{y:2}],use:[1]}),'all');assert.match(c.asked[0],/답안이 1건.*고친 점수와 글.*지워집니다.*읽은 답안 1건은/s);assert.deepEqual(J(c.KG.lin),[M2]);
 c=mk({S:{pages:P},yes:false});assert.equal(await c.KG.ask(old,{masks:[{y:2}],use:[1]}),'new');
 c=mk({S:{pages:P}});assert.equal(await c.KG.ask(old,{masks:[{y:1}],use:[1]}),'new');assert.equal(c.asked.length,0);
 assert.equal(await c.KG.ask(null,{masks:[],use:[1]}),'new');assert.deepEqual(J(c.KG.lin),[])});

test('다시 읽기 전의 점수와 글을 남기고 되돌린다(그림은 새 것 그대로)',async()=>{const c=mk(),r=read(B,{areaChanged:true}),p={imgId:'x',res:{1:r}};c.S.pages=[p];c.KG.run();c.KG.keep(p,{id:'1'},r);
 assert.equal(c.S.pfNotes[0].k,'redo');Object.assign(r,{text:'AI 글',score:12,checked:false,crop:'새 그림',areaChanged:false});await c.KG.undo();
 assert.equal(r.text,'고친 글');assert.equal(r.score,9);assert.equal(r.checked,true);assert.equal(r.crop,'새 그림');assert.equal(r.areaChanged,undefined);assert.equal(c.S.redoBak,undefined)});

test('다시 자르기와 지우기 자리에 끼워져 있다',()=>{
 assert.match(JS('03-pages.js'),/KG\.hold\(p,q,r,key,redo\)\)continue/);assert.match(JS('04-grade.js'),/areaChanged\)\{KG\.keep\(p,q,r\);resetRes\(r\)/);
 assert.match(JS('08-perf.js'),/redo=await KG\.ask\(old,E\);S\.sheet=/);assert.match(JS('08-perf.js'),/lin:KG\.lin/)});
