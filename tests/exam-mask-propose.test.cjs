/* 채점 앱: 가림 자리 제안(web/exam/js/23-mask-pages.js plan·propose·look) — 거꾸로 되거나 바뀌어 들어온 쪽, 양식이 다른 쪽을 알아채 이름을 가림 */
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const JS=f=>fs.readFileSync(path.join(__dirname,'..','web','exam','js',f),'utf8');
const W=150,H=848,NAME={x:.03,y:60/H,w:.94,h:40/H,k:'name'};
/* 가짜 쪽: box=[위,아래,왼,오른] 네모들, ink=손글씨 자리. 점은 0(흰색)~1 */
function sheet(box,seed=1,ink=[]){const A=new Float32Array(W*H),dot=(x,y,v=1)=>{if(x>=0&&x<W&&y>=0&&y<H)A[y*W+x]=Math.max(A[y*W+x],v)};let r=seed*7919;const rnd=()=>(r=(r*1103515245+12345)&0x7fffffff)/0x7fffffff;
 for(const[a,b,l,n]of box){for(let x=l;x<n;x++)for(const y of[a,a+1,b,b+1])dot(x,y);for(let y=a;y<b;y++){dot(l,y);dot(n-1,y)}}
 for(const[a,b,l,n]of ink)for(let k=0;k<(b-a)*(n-l)*.12;k++)dot(l+Math.floor(rnd()*(n-l)),a+Math.floor(rnd()*(b-a)),.8);return A}
const down=(A,d)=>{const B=new Float32Array(W*H);for(let y=0;y<H;y++)if(y-d>=0&&y-d<H)B.set(A.subarray((y-d)*W,(y-d+1)*W),y*W);return B},turn=A=>A.slice().reverse();
/* 양식: 앞쪽은 이름 칸(60~100)과 답 칸 둘, 뒤쪽은 답 칸 셋 */
const F1=[[60,100,12,138],[60,100,40,70],[60,100,90,110],[130,330,12,138],[360,520,12,138]],F2=[[40,150,12,138],[190,470,12,138],[500,560,12,60]],
 OTHER=[[30,75,12,138],[105,135,12,138],[105,135,50,80],[170,240,12,75],[170,240,80,138],[300,700,12,138]];
const front=(s,F=F1)=>sheet(F,s,[[66,96,42,68],[140,170+s*9%60,16,120],[370,400+s*13%60,16,110]]),back=s=>sheet(F2,s,[[50,80+s*11%50,16,120],[200,240+s*17%90,16,120]]);
function mk(pages){const P=JS('08-perf.js'),IMG={},c=vm.createContext({console,NMK:null,S:{sheet:{th:['F1','F2'],masks:[{pg:1,...NAME}],use:[1,2]}},wsEnter:async()=>{},msg(){},clsOf:()=>'1반',load:async u=>({u,width:W,height:H}),
  document:{createElement:()=>{let u;return{width:0,height:0,getContext:()=>({fillRect(){},drawImage(im){u=im.u},getImageData:()=>{const A=IMG[u],d=new Uint8ClampedArray(W*H*4);for(let i=0;i<W*H;i++)d[i*4]=d[i*4+1]=d[i*4+2]=255-A[i]*255;return{data:d}}})}}}});
 vm.runInContext('var PF={nameKind:m=>m,'+P.slice(P.indexOf(' two:('),P.indexOf(' /* dk(x,y)'))+'};'+JS('23-mask-pages.js')+';this.PF=PF',c);
 Object.assign(IMG,{F1:front(0),F2:back(0)});pages.forEach((A,i)=>IMG['p'+i]=A);c.PF.lineMask=async u=>({pg:1,x:.03,y:100/H,w:.94,h:40/H,...(u==='F2'?{}:{sure:1})});
 const st=pages.map(()=>({}));return{c,L:pages.map((_,i)=>({g:{img:'p'+i,file:'2반.pdf',n:pages.length},p:st[i>>1],i:i>>1,k:i%2+1}))}}
const near=(m,y)=>Math.abs(m.y*H-y)<=6,cls=(n,f=()=>0)=>Array.from({length:n},(_,i)=>[down(front(i+1),f(i)),down(back(i+1),f(i))]).flat();
const plan=async pages=>{const{c,L}=mk(pages);await c.PF.plan(L);return L};

test('보통 반과 조금 밀린 반은 살펴볼 표시 없이 밀린 만큼 옮겨 가린다',async()=>{const L=await plan(cls(5,()=>17));
 assert.deepEqual(L.map(x=>x.why+(x.off?'!':'')),Array(10).fill(''));for(const x of L)x.k===1?assert.ok(x.m.length===1&&near(x.m[0],77),JSON.stringify(x.m)):assert.equal(x.m.length,0)});

test('거꾸로 스캔된 앞쪽은 맨 아래의 이름을 가리고 알린다',async()=>{const P=cls(4);P[2]=turn(P[2]);const L=await plan(P);
 assert.deepEqual([L[2].why,L[2].tn,L[2].off],['flip',1,true]);assert.ok(near(L[2].m[0],H-100),JSON.stringify(L[2].m));assert.equal(L.filter(x=>x.off).length,1)});

test('이름이 있는 앞쪽이 뒤쪽 자리에 들어오면 거기서도 가리고 알린다',async()=>{const P=cls(4);[P[4],P[5]]=[P[5],P[4]];const L=await plan(P);
 assert.deepEqual([L[4].why,L[5].why],['pg','pg']);assert.ok(near(L[5].m[0],60),JSON.stringify(L[5].m));assert.equal(L.filter(x=>x.off).length,2)});

test('뒤쪽 자리에 다른 종이가 끼면 그 종이의 이름 줄을 짐작해 가린다',async()=>{const P=cls(4);P[3]=sheet(OTHER,9);const L=await plan(P);
 assert.equal(L[3].why,'odd');assert.equal(L[3].off,true);assert.ok(L[3].m.some(m=>near(m,100)),JSON.stringify(L[3].m))});

test('반 전체가 다른 활동지면 본보기 한 장만 살펴보게 하고 나머지는 그 장에 맞춰 옮긴다',async()=>{const P=Array.from({length:5},(_,i)=>[down(sheet(OTHER,i+1,[[310,340+i*20,16,120]]),i*3),back(i+1)]).flat(),L=await plan(P);
 const F=L.filter(x=>x.why);assert.deepEqual(F.map(x=>[x.k,x.why]),[[1,'rep']]);for(const x of L)if(x.k===1)assert.ok(x.alt&&x.m.some(m=>near(m,100+(x.i-F[0].i)*3)),JSON.stringify([x.i,x.m]))});

test('같이 스캔한 학생 모두는 모양이 같은 쪽끼리만 고친다',()=>{const{c}=mk([]),g={file:'2반.pdf',n:30},L=[{g,p:{},k:1,why:''},{g,p:{},k:1,why:'rep'},{g,p:{},k:1,why:'odd'},{g,p:{},k:2,why:''},{g:{file:'3반.pdf',n:30},p:{},k:1,why:''}];
 c.NMK={L};vm.runInContext('NMK=this.NMK',c);assert.deepEqual([...c.PF.mkSame(L[1])].map(x=>L.indexOf(x)),[0,1],'본보기를 고치면 나머지도');assert.deepEqual([...c.PF.mkSame(L[2])].map(x=>L.indexOf(x)),[2])});

/* 양식을 만들 때(tplMasks): 장마다 이름 칸이 있는 활동지는 모두 가리고, 뒤쪽의 표는 가리지 않음 */
const cx=(...a)=>a.map(x=>x/100);
test('다른 쪽은 1쪽 이름 줄과 칸막이가 같을 때만 가린다',async()=>{const{c}=mk([]),Z={앞:{sure:1,cx:cx(6,19,33,44,63,73,94)},뒤:{sure:1,cx:cx(7,20,34,45,64,74,95)},표:{sure:1,cx:cx(6,18,31,43,56,69,81)},줄없음:{}},pg=async(...k)=>[...await c.PF.tplMasks(k)].map(m=>m.pg).join();
 c.PF.lineMask=async u=>({pg:1,x:.03,y:.06,w:.94,h:.04,...Z[u]});assert.equal(await pg('앞','뒤'),'1,2');assert.equal(await pg('앞','표'),'1');assert.equal(await pg('앞','줄없음','앞'),'1,3');assert.equal(await pg('줄없음','표'),'1');
 assert.ok(!(await c.PF.tplMasks(['앞','뒤'])).some(m=>'cx'in m||'sure'in m),'셈에 쓴 값은 저장하지 않음')});
test('가리지 않는 쪽에 이름 칸처럼 보이는 줄이 있으면 처음 한 번만 본보기를 보인다',async()=>{const go=async(row,done,auto)=>{const{c,L}=mk(cls(3));c.S.sheet.auto=auto;c.pgsOf=()=>[{mk:{}},done?{mk:{}}:{}];c.S.pages=[{}];const lm=c.PF.lineMask;c.PF.lineMask=async u=>u==='F2'&&row?{sure:1}:lm(u);await c.PF.plan(L);await c.PF.rowHint(L);return L.filter(x=>x.off).map(x=>x.k+x.why).join()};
 assert.equal(await go(1),'2row');assert.equal(await go(1,1),'');assert.equal(await go(0),'');
 assert.equal(await go(0,0,true),'2none','스캔만으로 시작하면 가린 곳이 없는 쪽도 한 번(칸 없이 글자뿐인 이름 줄은 못 찾으므로)');assert.equal(await go(0,1,true),'')});
test('가린 곳이 없는 본보기는 이름이 없는 뒤쪽일 수 있어, 그대로 계속해도 다시 묻지 않는다',async()=>{const{c}=mk([]);let q=0,r;c.appConfirm=async()=>{q++;return true};c.$=()=>({close(){}});const go=async why=>{q=0;r=0;c.NMK={L:[{k:1,m:[1]},{k:2,off:true,why,m:[]}],res:v=>r=v};vm.runInContext('NMK=this.NMK',c);await c.PF.mkOk();return[q,r]};assert.deepEqual(await go('none'),[0,true]);assert.deepEqual(await go('pg'),[1,true])});
test('1쪽 아닌 쪽도 가리면 처음 한 번 본보기를 맨 앞에 보이고, 고치면 같이 스캔한 학생 모두에게 간다',async()=>{const go=async sn=>{const{c,L}=mk(cls(3));c.S.sheet.masks.push({pg:2,...NAME});c.S.sheet.sn=sn;c.pgsOf=()=>[{},{}];c.S.pages=[{}];await c.PF.plan(L);await c.PF.rowHint(L);c.NMK={L};vm.runInContext('NMK=this.NMK',c);const x=L.find(x=>x.off);return x?[x.k,x.why,c.PF.mkSame(x).length].join():''};
 assert.equal(await go(),'2,auto,3');assert.equal(await go([1,2]),'');
 const{c}=mk([]),g={file:'2반.pdf',n:30};for(const w of['row','none']){c.NMK={L:[w,'',''].map(why=>({g,p:{},k:2,why}))};vm.runInContext('NMK=this.NMK',c);assert.equal(c.PF.mkSame(c.NMK.L[0]).length,3,'본보기를 고치면 나머지도')}});
test('학생마다 파일 하나로 올린 반은 반으로 묶어, 본보기 한 장만 보이고 한 장을 고치면 모두에게 간다',async()=>{const go=async set=>{const{c,L}=mk(cls(4));set(c.S.sheet);for(const x of L)x.g={...x.g,file:x.i+1+'번.pdf',n:2};c.pgsOf=()=>[{},{}];c.S.pages=[{}];await c.PF.plan(L);await c.PF.rowHint(L);const F=L.filter(x=>x.off);c.NMK={L};vm.runInContext('NMK=this.NMK',c);
  return[F.map(x=>x.k+x.why).join(),c.PF.mkSame(F.find(x=>/auto|none/.test(x.why))).length,[...c.PF.mkGrp(L,x=>c.PF.setOf(x))].length].join()};
 assert.equal(await go(h=>h.auto=true),'2none,4,2');assert.equal(await go(h=>h.masks.push({pg:2,...NAME})),'2auto,4,2');
 const{c}=mk([]),x=(file,p,n)=>({g:{file,n},p,k:1}),a={},b={},d={},L=[x('2반.pdf',a,4),x('2반.pdf',b,4),x('늦게 낸 학생.pdf',d,2)];assert.deepEqual(L.map(y=>c.PF.setOf(y,L)),['2반.pdf','2반.pdf','1반 · 학생마다 파일 하나'],'한 파일에 여러 학생이면 그 파일끼리')});
test('한 장이 거꾸로 들어와 먼저 표시됐어도, 가린 곳이 없는 쪽의 본보기는 보인다',async()=>{const A=cls(4);A[3]=turn(A[3]);const{c,L}=mk(A);c.S.sheet.auto=true;c.pgsOf=()=>[{},{}];c.S.pages=[{}];await c.PF.plan(L);L[3].why='flip';L[3].off=true;await c.PF.rowHint(L);assert.deepEqual(L.filter(x=>x.off).map(x=>x.i+1+':'+x.k+x.why),['1:2none','2:2flip'])});
