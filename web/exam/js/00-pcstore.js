/* ===== M3-2(2026-12-09): 채점 자료를 이 PC(업무 데스크 data 폴더)에 저장 =====
   업무 데스크 안에서 열면(window.EVALAI_DESKTOP.store) 저장 한 곳 tx() 가 브라우저 IndexedDB 대신 두 번째 문의 /store/* 로 보냄.
   - 모양은 IndexedDB 그대로(이름 셋 × 칸 'k'·'img', 열쇠 S·S:id·X:·R:·F:·WS·ROSTER·STD·LOG) → 나머지 코드는 고치지 않음.
   - tx 안의 f(s) 가 부른 put·delete·clear 는 모아서 요청 하나(= PC 쪽 거래 하나), get·getAll·getAllKeys 는 읽어 와서 q.result 에 채움.
   - 쓰기는 들어온 차례대로 하나씩(IndexedDB 거래 차례와 같게), 읽기는 앞선 쓰기가 끝난 뒤.
   - 401(데스크를 다시 켜서 암호가 바뀜): 이 화면 파일을 다시 받아 새 암호를 읽고 한 번 더.
   - 처음 한 번: PC 쪽이 비어 있고 이 브라우저에 예전 자료가 있으면 PC 로 옮김(브라우저 자료는 지우지 않고 남겨 둠). 도중에 끊기면 다음에 이어서.
   - 채점 설정(localStorage cfg3)은 PC 에도 한 벌(키 'CFG3') → 다른 브라우저·새 PC 에서 열어도 같은 설정.
   데스크 밖(파일로 바로 열기 등)에서는 예전처럼 IndexedDB. */
const PCS=(()=>{const E=window.EVALAI_DESKTOP,on=!!(E&&E.store&&E.token&&typeof fetch==='function');
 const H=()=>({'Content-Type':'application/json',Authorization:'Bearer '+E.token});
 async function renew(){try{const t=await(await fetch('/exam/index.html',{cache:'no-store'})).text(),m=t.match(/window\.EVALAI_DESKTOP=(\{.*?\})<\/script>/);
  if(m){const n=JSON.parse(m[1]);if(n.token){E.token=n.token;return true}}}catch{}return false}
 async function req(path,init){for(let i=0;;i++){const r=await fetch(path,{...init,headers:{...(init.headers||{}),...H()}});
  if(r.status===401&&i===0&&await renew())continue;return r}}
 async function call(path,body){const r=await req(path,{method:'POST',body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d?.error?.message||(typeof d?.error==='string'?d.error:'')||('채점 자료 저장 실패('+r.status+')'));return d}
 async function blob(dbn,st,key){const r=await req('/store/blob?'+new URLSearchParams({db:dbn,store:st,key}),{});if(r.status===404)return undefined;
  if(!r.ok)throw new Error('그림을 읽지 못했어요('+r.status+')');return r.blob()}
 const b64=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]||'');r.onerror=()=>no(new Error('그림 읽기 실패'));r.readAsDataURL(b)});
 const plain=v=>v===undefined?null:JSON.parse(JSON.stringify(v));   /* IndexedDB 가 넣을 때 복사하듯, 부르는 순간의 모습을 떠 둠 */
 const MAXB=24*1024*1024;   /* 요청 하나 크기(두 번째 문 한도 64MB, base64 로 커지는 것 감안) */
 let wq=Promise.resolve(),ready=Promise.resolve();
 async function send(dbn,st,ops){let batch=[],size=0;const flush=async()=>{if(batch.length)await call('/store/tx',{db:dbn,store:st,ops:batch});batch=[];size=0};
  for(const o of ops){let x=o;if(o.op==='put')x=o.b?{op:'put',key:o.key,blob:await b64(o.b),type:o.b.type||''}:{op:'put',key:o.key,value:o.v};
   const n=x.blob?x.blob.length:x.value!==undefined?JSON.stringify(x.value).length:50;if(batch.length&&(size+n>MAXB||batch.length>=4000))await flush();batch.push(x);size+=n}
  await flush()}
 function tx(dbn,st,mode,f){const ops=[],reads=[],R=()=>({result:undefined});
  const s={put(v,k){ops.push(v instanceof Blob?{op:'put',key:k,b:v}:{op:'put',key:k,v:plain(v)});return R()},
   delete(k){ops.push({op:'delete',key:k});return R()},clear(){ops.push({op:'clear'});return R()},
   get(k){const q=R();reads.push({op:'get',key:k,q});return q},getAll(){const q=R();reads.push({op:'all',q});return q},getAllKeys(){const q=R();reads.push({op:'keys',q});return q}};
  let q;try{q=f(s)}catch(e){return Promise.reject(e)}
  if(ops.length&&mode!=='readwrite')return Promise.reject(new Error('읽기 거래에서 저장을 했어요.'));
  const run=async()=>{await ready;if(ops.length)await send(dbn,st,ops);
   for(const r of reads){if(r.op==='get'){if(st==='img'){r.q.result=await blob(dbn,st,r.key);continue}
     const d=await call('/store/read',{db:dbn,store:st,op:'get',key:r.key});r.q.result=!d.found?undefined:d.blob?await blob(dbn,st,r.key):d.value}
    else{const d=await call('/store/read',{db:dbn,store:st,op:r.op});r.q.result=r.op==='all'?d.values:d.keys}}
   return q?.result};
  if(!ops.length)return wq.then(run,run);   /* 읽기: 앞선 쓰기가 끝난 뒤(실패했어도) */
  const p=wq.then(run,run);wq=p.catch(()=>{});return p}
 /* 처음 한 번 옮기기: PC 가 비어 있을 때만. 브라우저 쪽은 그대로 두므로 실패해도 다음에 다시 함.
    옮기는 중 표시(pcMoving)를 먼저 남기고 다 옮긴 뒤에만 지움 — 전에는 도중에 끊기면 다음에 열 때 PC 에 이미 든 앞부분만 보고
    '옮김'으로 쳐서 뒤쪽(그림·다른 자료)이 영영 안 옮겨졌음. 이어서 옮길 때는 PC 에 없는 열쇠만(그 사이 PC 에서 고친 것을 옛 자료로 덮지 않음) */
 const idb=n=>new Promise((r,no)=>{const q=indexedDB.open(n);q.onsuccess=()=>r(q.result);q.onerror=()=>no(q.error);q.onupgradeneeded=()=>{try{q.transaction.abort()}catch{}}});
 const all=(d,st)=>new Promise((ok,no)=>{if(!d.objectStoreNames.contains(st))return ok([]);const t=d.transaction(st,'readonly'),o=t.objectStore(st),a=o.getAllKeys(),b=o.getAll();t.oncomplete=()=>ok(a.result.map((k,i)=>[k,b.result[i]]));t.onerror=()=>no(t.error)});
 async function migrate(){const K='desk.exam.pcMoved',G='desk.exam.pcMoving';let going=false;try{if(localStorage[K])return;going=!!localStorage[G]}catch{}
  if(!going){const has=await call('/store/read',{db:'essay-grader',store:'k',op:'keys'});if((has.keys||[]).length){try{localStorage[K]='pc-had'}catch{}return}}
  try{localStorage[G]='1'}catch{}
  let n=0;for(const dbn of['essay-grader','essay-grader-ws','essay-grader-exam']){let d;try{d=await idb(dbn)}catch{continue}
   try{for(const st of['k','img']){let rows=(await all(d,st)).filter(([k])=>typeof k==='string');
    if(going&&rows.length){const have=new Set((await call('/store/read',{db:dbn,store:st,op:'keys'})).keys||[]);rows=rows.filter(([k])=>!have.has(k))}
    if(!rows.length)continue;
    await send(dbn,st,rows.map(([k,v])=>v instanceof Blob?{op:'put',key:k,b:v}:{op:'put',key:k,v:plain(v)}));n+=rows.length}}finally{d.close()}}
  try{localStorage[K]=new Date().toISOString();delete localStorage[G]}catch{}if(n)PCS.moved=n}
 /* 설정: 이 브라우저에 처음부터 있던 것인지 앱이 켜면서 기본값을 쓴 것인지 가르려고, 다른 파일보다 먼저 봐 둠 */
 let hadCfg=false,booted=false;try{hadCfg=!!localStorage.cfg3}catch{}
 async function cfgBoot(){try{const d=await call('/store/read',{db:'essay-grader',store:'k',op:'get',key:'CFG3'});
   if(d.found&&d.value&&!hadCfg&&!sessionStorage['desk.exam.cfgPulled']){sessionStorage['desk.exam.cfgPulled']=1;localStorage.cfg3=JSON.stringify(d.value);location.reload();return}
   booted=true;if(!d.found)cfgPush()}catch{booted=true}}
 function cfgPush(){if(!on||!booted)return;let v;try{v=JSON.parse(localStorage.cfg3||'null')}catch{}if(v){delete v.key;delete v.key2;delete v.cvKey}/* API 키는 PC 표에 두지 않음(백업과 같게) */if(v)tx('essay-grader','k','readwrite',s=>{s.put(v,'CFG3')}).catch(()=>{})}
 if(on){ready=migrate().catch(e=>{console.warn('채점 자료 옮기기',e);PCS.moveErr=String(e?.message||e)});ready.then(cfgBoot);ready.then(()=>setTimeout(()=>{if(typeof msg!=='function')return;if(PCS.moved)msg(`브라우저에 있던 채점 자료 ${PCS.moved}개를 이 PC 로 옮겼어요. 이제 채점 자료는 이 PC 에 저장돼요(브라우저 쪽은 그대로 남겨 둠).`);else if(PCS.moveErr)msg('⚠ 브라우저에 있던 채점 자료를 PC 로 옮기지 못했어요: '+PCS.moveErr+' — 다음에 열 때 다시 해요.')},1500))}
 /* 업무 데스크 전체 명렬(12-28): body 없으면 그 학년도(year) 명렬 읽기, 있으면 올리기 {rows,year,ok}·지우기 {clear,year} */
 async function roster(body,year){await wq;if(body)return call('/desk/roster',body);const r=await req('/desk/roster'+(year?'?year='+year:''),{});
  if(!r.ok)throw new Error('명렬을 읽지 못했습니다('+r.status+')');return r.json()}
 return{on,tx,roster,renew,cfgPush,moved:0,moveErr:'',get ready(){return ready}}})();
