const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),ja=s=>esc(JSON.stringify(String(s)));
const num=id=>+$('#'+id).value||0,chk=id=>$('#'+id).checked,sleep=ms=>new Promise(r=>setTimeout(r,ms)),clone=o=>JSON.parse(JSON.stringify(o));
/* v24: PDF 작업 파일(worker)도 받아서 무결성 값을 확인한 뒤에만 씀. 조작한 PDF로 코드가 실행되는 취약점(CVE-2024-4367) 때문에 isEvalSupported:false로 엶 */
var PDFW=null;function pdfReady(){if(!window.pdfjsLib)return Promise.reject(new Error('PDF 라이브러리를 불러오지 못했습니다(인터넷 연결 확인)'));if(!PDFW)PDFW=(async()=>{const b=await(await fetch('https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js')).arrayBuffer(),h=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-384',b))));if('sha384-'+h!=='sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2')throw new Error('PDF 작업 파일의 무결성 값이 맞지 않습니다');pdfjsLib.GlobalWorkerOptions.workerSrc=URL.createObjectURL(new Blob([b],{type:'text/javascript'}))})().catch(e=>{PDFW=null;throw e});return PDFW}
function pdfOpen(data){return pdfReady().then(()=>pdfjsLib.getDocument({data,isEvalSupported:false}).promise)}
let S={qs:[],pages:[],tpl:{},tplImg:null},stop=false,busy=false,tm;
const rv=q=>[q.pts,q.crit,q.kw,q.text].join('|')+(q.ans||q.sim?'|'+(q.ans||'')+'|'+(q.sim||''):'')+(q.type&&q.type!='text'?'|t:'+q.type:'')+(q.type=='rubric'?'|r:'+JSON.stringify(q.rub||[]):'')+(q.type=='math'&&q.mx?'|mx:'+JSON.stringify(q.mx):'');/* 루브릭 문항만 루브릭 내용을 더함(서술형 문항의 값은 예전과 같음) */
/* 문항 유형: 일반 서술 / 수식 포함(LaTeX 전사·미리보기·동치 채점) / 그림·그래프(이미지로 채점) */
const TYPES=[['text','일반 서술'],['math','수식 포함'],['fig','그림·그래프'],['rubric','수행평가(루브릭)']],typeOf=q=>q?.type||'text';
/* ===== 수행평가(루브릭): q.rub = [{name:'평가 요소', lv:[{n:'상',pts:5,d:'수준 기준'},…]}] — 요소마다 수준 하나를 골라 점수를 더함. 배점 = 요소별 최고 점수의 합 ===== */
/* 수행평가(v5): 기본 = 채점기준(루브릭) + 학생 활동지로 채점. 문제지(과제 안내)와 모범답안은 '문제지 있음'을 켰을 때만(q.hasQ, 문제지 = q.qtext, 모범답안 = q.ans)
   hasQ가 없는 예전 자료는 모범답안이 적혀 있으면 켜진 것으로 봄 */
const rubHasQ=q=>!!(q&&(q.hasQ??!!String((q.ans||'')+(q.qtext||'')).trim())),rubQA=q=>isRub(q)&&rubHasQ(q)?[['문제지(과제 안내)',q.qtext]]:[],ansOf=q=>isRub(q)&&!rubHasQ(q)?'':q.ans;
const isRub=q=>typeOf(q)=='rubric',rubElMax=el=>Math.max(0,...(el?.lv||[]).map(l=>+l.pts||0)),rubMax=q=>(q.rub||[]).reduce((a,el)=>a+rubElMax(el),0),rubNo=(el,k)=>`[${k+1}]`;
const rubTxt=q=>(q.rub||[]).map((el,k)=>`${rubNo(el,k)} ${el.name||'평가 요소'} (최고 ${rubElMax(el)}점)\n`+(el.lv||[]).map(l=>` - ${l.n||'?'} ${+l.pts||0}점${String(l.d||'').trim()?': '+String(l.d).trim():''}`).join('\n')).join('\n');
const rubSum=E=>E.map(e=>`${e.no}${e.lv?e.lv:''}(${e.got??'-'})`).join(' ')+((E.find(e=>e.why)||{}).why?' — '+E.filter(e=>e.why).map(e=>e.no+' '+e.why).join(' / ').slice(0,200):'');
function rubNorm(a){return[].concat(a||[]).filter(e=>e&&typeof e=='object').map((e,k)=>({name:String(e.name??e['평가요소']??e['요소']??'평가 요소 '+(k+1)).trim(),lv:[].concat(e.lv??e.levels??e['수준']??[]).filter(l=>l&&typeof l=='object').map(l=>{const v=l.pts??l.score??l['점수'];return{n:String(l.n??l.name??l['수준']??'').trim(),pts:v==null||v===''||isNaN(+v)?'':+v,d:String(l.d??l.desc??l['기준']??'').trim()+(l.range?` (${l.range}점)`:'')}})})).filter(e=>e.lv.length)}
/* AI가 고른 수준을 루브릭에 있는 점수로 맞춤(수준 이름이 맞으면 그 점수, 아니면 가장 가까운 점수·같으면 낮은 쪽) */
function rubFix(r,q){const R=q.rub||[],A=Array.isArray(r.elems)?r.elems:[];
 r.elems=R.map((el,k)=>{const a=A.find(x=>String(x.no).replace(/\D/g,'')==String(k+1))||A[k]||{},L=el.lv||[];let m=L.find(l=>a.lv&&l.n&&String(a.lv).trim()===l.n);
  if(!m&&L.length&&a.got!=null&&isFinite(+a.got))m=[...L].sort((x,y)=>Math.abs(+x.pts-a.got)-Math.abs(+y.pts-a.got)||+x.pts-+y.pts)[0];
  return m?{no:rubNo(el,k),max:rubElMax(el),got:+m.pts,lv:m.n,ai:+m.pts,why:String(a.why||'').slice(0,120),...(String(a.q??'').trim()?{q:String(a.q).trim().slice(0,60)}:{})}:{no:rubNo(el,k),max:rubElMax(el),got:null,lv:'',why:''}});
 r.score=Math.max(0,Math.min(q.pts,r.elems.reduce((s,e)=>s+(+e.got||0),0)));r.comment=rubSum(r.elems)}
function rubHtml(r,q,i){const R=q.rub||[];if(!R.length)return'<div class="err">루브릭이 비어 있습니다 — ✏ 채점기준 편집에서 평가 요소·수준을 입력하세요.</div>';const a=`${i},${ja(q.id)}`,E=r?.elems||[];
 return`<div class="elg rub">`+R.map((el,k)=>{const e=E[k],ed=e&&e.ai!=null&&e.got!=null&&e.ai!==e.got;return`<div class="el${ed?' te':''}"><b title="${esc(el.name)}">${esc(rubNo(el,k)+' '+(el.name||''))}</b><span class="ew">${e?.why?esc(e.why):''}${ed?` <small>(AI ${e.ai}점 → 교사 수정)</small>`:''}</span><span class="ep">${e?.got!=null?e.got:'-'}<small>/${rubElMax(el)}</small></span><span class="eb">${(el.lv||[]).map(l=>`<button class="${e?.got!=null&&+e.got===+l.pts&&(!e.lv||e.lv===l.n)?'on':''}" title="${esc(l.n)} ${+l.pts}점${l.d?' — '+esc(l.d):''}" onclick="rubPick(${a},${k},${+l.pts||0},${ja(l.n)})">${esc(l.n)} ${+l.pts||0}</button>`).join('')}</span></div>`}).join('')+'</div>'}
/* 교사가 수준을 직접 고름: 모든 요소를 고르면 AI 없이도 채점 완료(전사하지 않은 답안은 전사 없이 완료 처리) */
function rubPick(i,qid,k,v,n){const p=S.pages[i],q=S.qs.find(x=>x.id===qid);if(!q)return;const R=q.rub||[],r=p.res[qid]=p.res[qid]||{};
 if(!Array.isArray(r.elems)||r.elems.length!==R.length)r.elems=R.map((el,j)=>({no:rubNo(el,j),max:rubElMax(el),got:r.elems?.[j]?.got??null,lv:r.elems?.[j]?.lv||'',ai:r.elems?.[j]?.ai,why:r.elems?.[j]?.why||''}));
 const e=r.elems[k];e.got=v;e.lv=n;r.tEdit=true;r.checked=true;r.score=Math.max(0,Math.min(q.pts,r.elems.reduce((s,x)=>s+(+x.got||0),0)));r.comment=rubSum(r.elems);
 if(r.elems.every(x=>x.got!=null)){if(!hasT(r)){r.ocr=true;r.manual=true;delete r.areaChanged}r.tok=true;r.rv=rv(q);r.gt=r.text||''}
 q.learn=(q.learn||[]).filter(c=>!(c.img===p.imgId&&c.idx===p.idx&&c.file===p.file&&c.no===e.no));
 if(e.ai!=null&&e.got!==e.ai)q.learn.push({img:p.imgId,file:p.file,idx:p.idx,no:e.no+' '+(R[k]?.name||''),max:e.max,ai:e.ai,t:e.got,why:e.why,note:r.tnote||'',text:String(r.text||'').slice(0,300),at:Date.now()});
 qpKey='';render();clearTimeout(tm);tm=setTimeout(save,300);msg(`${lab(i)} ${qid}번 ${e.no} ${n} ${v}점 → 합계 ${r.score}/${q.pts}${r.elems.some(x=>x.got==null)?` · 아직 고르지 않은 요소 ${r.elems.filter(x=>x.got==null).length}개`:''}`)}
const typeSel=(id,q)=>`<select id="${id}" title="수식 포함: LaTeX로 전사하고 미리보기·동치 채점 / 그림·그래프: ① OCR 연결(이미지 모델)이 이미지를 보고 채점 / 수행평가(루브릭): 평가 요소마다 수준(상·중·하 등)을 골라 점수 합산">${TYPES.map(([v,n])=>`<option value="${v}"${typeOf(q)==v?' selected':''}>${n}</option>`).join('')}</select>`;
/* $…$·$$…$$ 수식을 KaTeX로 그려 보여 줌(교사 확인용) */
function mathHtml(s){s=String(s||'');const tx=t=>esc(t).replace(/\n/g,'<br>');if(!window.katex)return tx(s);
 return s.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/).map(t=>{const d=/^\$\$[\s\S]+\$\$$/.test(t);if(!d&&!/^\$[^$\n]+\$$/.test(t))return tx(t);try{return katex.renderToString(t.slice(d?2:1,d?-2:-1),{throwOnError:false,displayMode:d})}catch{return tx(t)}}).join('')}
function liveUp(el,kw){const w=el.parentElement;w.querySelector('.kws').innerHTML=kwHtml(kw,el.value);const m=w.querySelector('.mprev');if(m)m.innerHTML=mathPrev(el.value)}
const mathPrev=t=>{const n=(String(t||'').match(/□/g)||[]).length,w=n?`<small class="pgw">⚠ 확실하지 않은 글자·기호 ${n}곳(□) — 원본과 비교해 고치세요</small> `:'';return/\$[^$]+\$/.test(t||'')?w+mathHtml(texConv(t)):w};/* 수식이 있을 때만 미리보기 */
/* 채점 근거 묶음: 모범답안 / 유사답안 인정 / 채점 기준·고려사항(부분정답) */
const critTxt=q=>[...(isRub(q)&&(q.rub||[]).length?[['루브릭',rubTxt(q)]]:[]),...rubQA(q),['모범답안',ansOf(q)],['유사답안',q.sim],['채점 기준',q.crit],['수식 채점',mxSum(q)]].filter(x=>String(x[1]||'').trim()).map(([k,v])=>`【${k}】 ${v}`).join('\n');
/* 학급: 여러 쪽 PDF는 파일 이름이 학급, 한 장짜리 파일 묶음은 올릴 때 이름을 정함 */
const clsOf=p=>p.cls||p.file.replace(/\.[^.]+$/,''),classes=()=>[...new Set(S.pages.map(clsOf))],inCls=p=>!S.cur||clsOf(p)===S.cur;
function stuNo(i){const p=S.pages[i],c=clsOf(p);let n=0;for(let j=0;j<=i;j++){const x=S.pages[j];if(!x.skip&&clsOf(x)===c)n++}return n}
const lab=i=>S.pages[i].skip?`${clsOf(S.pages[i])} 제외쪽`:`${clsOf(S.pages[i])} #${stuNo(i)}`;
/* ===== 여러 쪽 답안지: 학생 한 명 = S.pages 항목 하나. 1쪽은 그 항목 자체(img·imgId·w·h·file·idx), 2쪽부터는 p.more 배열(예전 자료는 more가 없어 1쪽짜리로 그대로 동작)
   영역 상자: [x,y,w,h] = 1쪽(예전 형식 그대로) / [x,y,w,h,쪽, x,y,w,h,쪽 …] = 쪽 지정·다음 쪽으로 이어지는 칸(위에서부터 이어 붙여 한 답안으로 전사) */
const pgsOf=p=>[p,...(p.more||[])],pgN=p=>1+(p.more?.length||0);
const PGF=['img','imgId','w','h','file','idx','n','absent','hx'],pgRec=x=>Object.fromEntries(PGF.map(k=>[k,x[k]]));
function setPgs(p,L){const R=L.map(pgRec);Object.assign(p,R[0]);if(R.length>1)p.more=R.slice(1);else delete p.more}
const segs=b=>{if(!Array.isArray(b)||b.length<4)return[];if(b.length==4)return[{x:+b[0],y:+b[1],w:+b[2],h:+b[3],pg:1}];const o=[];for(let k=0;k+4<b.length;k+=5)o.push({x:+b[k],y:+b[k+1],w:+b[k+2],h:+b[k+3],pg:Math.max(1,Math.round(+b[k+4])||1)});return o};
const unseg=G=>G.length==1&&G[0].pg==1?[G[0].x,G[0].y,G[0].w,G[0].h]:G.flatMap(s=>[s.x,s.y,s.w,s.h,s.pg]);
const blindFor=pg=>pfOn()&&(S.sheet.masks||[]).length?0:pg>1&&String($('#blind2')?.value??'').trim()!==''?num('blind2'):num('blind');/* 2쪽부터 가림: 비우면 1쪽과 같게 */
const pgTxt=p=>pgN(p)>1?`${p.file} ${p.idx}쪽 외 ${pgN(p)-1}쪽`:`${p.file} ${p.idx}쪽`;
const allImgIds=()=>[...new Set([S.tplImgId,...(S.tplMore||[]).map(m=>m.imgId),...S.pages.flatMap(p=>[p.imgId,...(p.more||[]).map(m=>m.imgId),...Object.values(p.res||{}).map(r=>r.cropId)])].filter(Boolean))];
const COL=['#2563eb','#059669','#d97706','#7c3aed','#db2777','#0891b2','#65a30d','#ea580c'];

/* 저장: IndexedDB(자료) + localStorage(설정) */
/* 이미지(답안지·캡처)는 'img' 저장소에 Blob으로 한 번만 쓰고, 자주 저장하는 'k'에는 글자·점수·좌표만 둠 → 용량·메모리 절약 */
/* ===== 평가별 자료(v4) =====
   처음부터 쓰던 자료(v2·v3와 같은 곳: DB 'essay-grader', 키 'S') = "기존 자료" 평가 하나로 그대로 둠 → 예전 파일로 열어도 같은 자료
   v4에서 새로 만든 평가는 다른 DB 'essay-grader-ws'(키 'S:평가id')에 따로 둠 → 예전 파일(v2·v3)이 열려도 건드리지 못함(이미지 정리로 지워지지 않음)
   평가 목록은 'essay-grader'의 키 'WS'. API 사용 로그는 평가와 상관없이 'essay-grader'에 하나 */
/* ===== v44.7: 앱은 한 창에서만 — 같은 앱을 다른 창(탭)에서 또 열면 그 창은 저장하지 않고 안내만 보여 줌.
   두 창이 같은 자료를 따로 고치면 나중에 저장한 창이 먼저 창의 작업을 덮어쓰기 때문.
   웹 잠금(navigator.locks, 잠금을 쥔 탭은 브라우저가 재우지 않음)으로 '주인 창'을 정하고, 창끼리는 BroadcastChannel로 말함(잠금이 없으면 물어보고 답 듣기).
   [이 창에서 쓰기]: 먼저 창이 고치던 것을 저장하고 멈춘 뒤 이 창이 새로 고쳐 최신 자료로 엶. 자료 쓰기(tx readwrite)는 주인 창이 된 뒤에만 함 */
const ONE=(()=>{const NAME='evalai-one-window',L=navigator.locks;let bc=null;try{bc=new BroadcastChannel(NAME)}catch{}
 const ID=(()=>{try{return crypto.randomUUID()}catch{return Date.now().toString(36)+Math.random().toString(36).slice(2)}})();
 let st='check',okR,release=null;const ok=new Promise(r=>okR=r);
 const gate=()=>st==='own'?Promise.resolve():st==='check'?ok:new Promise(()=>{});/* 멈춘 창·중복 창의 저장은 끝내 하지 않음(덮어쓰기 방지) */
 const own=()=>{st='own';okR();shut()};
 async function claim(){if(L){try{await L.request(NAME,{ifAvailable:true},lk=>{if(!lk){dup();return}own();return new Promise(r=>{release=r})})}catch(e){if(st==='check')ask();else if(st==='own'){st='stop';release=null;stopUi()}/* 다른 창이 잠금을 빼앗아 감 */}}else ask()}
 function ask(){if(!bc){own();return}let heard=false;const f=e=>{if(e.data?.t==='here'&&e.data.to===ID)heard=true};bc.addEventListener('message',f);bc.postMessage({t:'who',id:ID});
  setTimeout(()=>{bc.removeEventListener('message',f);heard?dup():own()},450)}
 bc&&bc.addEventListener('message',async e=>{const d=e.data||{};if(st!=='own')return;
  if(d.t==='who')bc.postMessage({t:'here',to:d.id});
  else if(d.t==='focus'){try{window.focus()}catch{}flash()}
  else if(d.t==='yield'){await flush();st='stop';stopUi();bc.postMessage({t:'yielded',to:d.id});if(release){release();release=null}}});
 async function flush(){const T=p=>Promise.race([Promise.resolve(p).catch(()=>{}),new Promise(r=>setTimeout(r,2500))]);
  try{await T(Promise.all([typeof save==='function'&&save(),typeof XC!=='undefined'&&XC&&XM.save(true),typeof XRC!=='undefined'&&XRC&&XR.save(true),typeof stdSave==='function'&&stdSave(true)]))}catch{}}
 let box=null;function ui(h){if(!box){box=document.createElement('div');box.id='oneWin';box.setAttribute('role','alertdialog');box.style.cssText='position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px';document.body.appendChild(box)}
  box.innerHTML=`<div style="background:#fff;border-radius:14px;max-width:540px;width:100%;padding:22px 24px;box-shadow:0 20px 50px rgba(0,0,0,.3);font:17px/1.6 Pretendard,system-ui,'Malgun Gothic',sans-serif;color:#1f2937">${h}</div>`;try{document.querySelectorAll('dialog[open]').forEach(x=>x.close())}catch{}}
 const BT=(t,on,c='')=>`<button class="btn ${c}" style="margin:4px 6px 0 0" onclick="${on}">${t}</button>`;
 const later=f=>document.body?f():document.addEventListener('DOMContentLoaded',f);
 function dupUi(){ui(`<div style="font-size:20px;font-weight:700;margin-bottom:6px">⚠ 앱이 이미 다른 창에서 열려 있습니다</div>
  <p style="margin:0 0 6px">통합 평가 도우미는 한 창에서만 쓸 수 있습니다. 두 창에서 같은 자료를 고치면 한쪽 작업이 다른 쪽 저장에 덮어써질 수 있어서, 이 창에서는 저장하지 않습니다.</p>
  <p style="margin:0 0 12px;color:#5b6472;font-size:15px">먼저 연 창을 쓰고 이 창은 닫아 주세요. 이 창에서 쓰고 싶으면 [이 창에서 쓰기]를 누르세요. 먼저 연 창이 고치던 것을 저장하고 멈춘 뒤, 이 창이 최신 자료로 다시 열립니다.</p>
  <div>${BT('먼저 연 창으로 가기','ONE.goOther()')}${BT('이 창에서 쓰기','ONE.take()','ghost')}${BT('이 창 닫기','ONE.close()','ghost')}</div><div id="oneMsg" style="margin-top:8px;color:#5b6472;font-size:14px"></div>`)}
 function stopUi(){ui(`<div style="font-size:20px;font-weight:700;margin-bottom:6px">이 창은 멈췄습니다</div>
  <p style="margin:0 0 12px">다른 창에서 통합 평가 도우미를 쓰기 시작해서, 이 창에서 고치던 것은 저장해 두고 멈췄습니다. 자료가 덮어써지지 않도록 이 창에서는 더 저장하지 않습니다.</p>
  <div>${BT('이 창 닫기','ONE.close()')}${BT('여기서 다시 쓰기','ONE.take()','ghost')}</div><div id="oneMsg" style="margin-top:8px;color:#5b6472;font-size:14px"></div>`)}
 const say=t=>{const m=document.getElementById('oneMsg');if(m)m.textContent=t};
 function shut(){if(box){box.remove();box=null}}
 function flash(){const t=document.title;let k=0;const i=setInterval(()=>{document.title=k++%2?t:'👋 여기 열려 있습니다';if(k>7){clearInterval(i);document.title=t}},600)}
 function dup(){st='dup';later(dupUi)}
 return{gate,claim,get state(){return st},
  goOther(){bc&&bc.postMessage({t:'focus'});say('먼저 연 창의 제목이 깜박입니다. 작업 표시줄에서 그 창을 고르고, 이 창은 닫아 주세요.');setTimeout(()=>{try{window.close()}catch{}},1500)},
  close(){try{window.close()}catch{}setTimeout(()=>say('창이 저절로 닫히지 않으면 창 오른쪽 위 ✕를 눌러 닫아 주세요.'),300)},
  async take(){if(st==='stop'){location.reload();return}say('먼저 연 창의 작업을 저장하는 중…');
   let done=false;const f=e=>{if(e.data?.t==='yielded'&&e.data.to===ID)done=true};bc&&bc.addEventListener('message',f);bc&&bc.postMessage({t:'yield',id:ID});
   if(L){try{await L.request(NAME,{signal:AbortSignal.timeout(5000)},()=>{})}catch{try{await L.request(NAME,{steal:true},()=>{})}catch{}}}/* 먼저 창이 잠금을 놓을 때까지(최대 5초) 기다렸다가, 답이 없으면 빼앗음 */
   else for(let k=0;k<25&&!done;k++)await new Promise(r=>setTimeout(r,200));
   location.reload()}}})();
ONE.claim();
const dbOpen=(n,v)=>new Promise((r,no)=>{const q=indexedDB.open(n,v);q.onupgradeneeded=()=>{const d=q.result;for(const s of['k','img'])if(!d.objectStoreNames.contains(s))d.createObjectStore(s)};q.onsuccess=()=>r(q.result);q.onerror=()=>no(q.error)});
const DBM=dbOpen('essay-grader',2);let DBW=null;const dbWs=()=>DBW||(DBW=dbOpen('essay-grader-ws',1));
let db=DBM,SK='S',WS={list:[],last:''},WSCUR=null;
const tx=(st,mode,f,D)=>(mode==='readwrite'?ONE.gate():Promise.resolve()).then(()=>D||db).then(d=>new Promise((ok,no)=>{const t=d.transaction(st,mode),q=f(t.objectStore(st));t.oncomplete=()=>ok(q?.result);t.onerror=t.onabort=()=>no(t.error||new Error('저장 실패'))}));
const uid=()=>crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const toBlob=(c,q=.92)=>new Promise(r=>c.toBlob(r,'image/jpeg',q));
const dataToBlob=async u=>(await fetch(u)).blob();
const urlToData=async u=>u.startsWith('data:')?u:new Promise(async(ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(new Error('이미지 읽기 실패'));r.readAsDataURL(await(await fetch(u)).blob())});
async function storeBlob(b,old){const id=uid();await tx('img','readwrite',s=>{s.put(b,id);if(old)s.delete(old)});return{id,url:URL.createObjectURL(b)}}
function lite(){return{...S,dv:4,wsid:WSCUR?.id||'',tplImg:null,...(S.tplMore?{tplMore:S.tplMore.map(({img,...m})=>m)}:{}),pages:S.pages.map(({img,...p})=>({...p,...(p.more?{more:p.more.map(({img,...m})=>m)}:{}),res:Object.fromEntries(Object.entries(p.res||{}).map(([k,{crop,...r}])=>[k,r]))}))}}
/* 저장 실패(용량 초과 등)는 삼키지 않고 위쪽 빨간 표시·알림으로 알림. 다음 저장이 성공하면 표시가 사라짐 */
let SAVEERR='';
function saveWarn(){const e=$('#saveWarn');if(!e)return;e.hidden=!SAVEERR;e.textContent=SAVEERR?'⚠ 저장 안 됨':'';e.title=SAVEERR?'자동 저장 실패: '+SAVEERR+' — 다음 저장이 성공하면 사라집니다':''}
async function save(){if(!WSCUR)return true;try{await tx('k','readwrite',s=>{s.put(lite(),SK)});wsTouch();if(SAVEERR){SAVEERR='';saveWarn();msg('저장이 다시 정상으로 됩니다.')}return true}
 catch(e){const first=!SAVEERR,q=/quota/i.test(String(e?.name||'')+' '+String(e?.message||''));SAVEERR=q?'저장 공간 부족':String(e?.message||'저장 실패').slice(0,80);saveWarn();
  msg(`⚠ 자동 저장 실패(${SAVEERR}) — 새로고침하면 마지막 저장 이후 작업이 사라질 수 있습니다.`);
  if(first)setTimeout(()=>alert(`⚠ 자동 저장에 실패했습니다: ${SAVEERR}\n\n새로고침하거나 창을 닫으면 마지막 저장 이후 작업이 사라질 수 있습니다.\n${q?'⋯ 관리 → 💾 전체 백업 저장으로 먼저 백업한 뒤, 끝난 학급의 답안지를 지워 공간을 확보하세요.':'⋯ 관리 → 💾 전체 백업 저장으로 먼저 백업하세요.'}`),0);return false}}
/* ===== 전체 백업: 문항·기준·답안지·캡처 이미지·점수·설정(API 키 제외)·API 로그를 JSON 파일 하나로 ===== */
const BKV=1;
const blobData=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(new Error('이미지 읽기 실패'));r.readAsDataURL(b)});
const NOCFG=['prov','url','key','model','prov2','url2','key2','model2','cvUrl','cvKey','cvGas'];/* 연결 설정은 컴퓨터마다 달라 백업에서 복원하지 않음 */
function backupSave(){go(async()=>{await save();const st=lite(),ids=allImgIds();
 const cfg=(()=>{try{const c=JSON.parse(localStorage.cfg3||'{}');delete c.key;delete c.key2;delete c.cvKey;return c}catch{return{}}})();
 const parts=['{"app":"essay-grader-backup","ver":'+BKV+',"at":'+JSON.stringify(new Date().toISOString())+',"cfg":'+JSON.stringify(cfg)+',"S":'+JSON.stringify(st)+',"std":'+JSON.stringify(STDL)+',"log":'+JSON.stringify(LOG)+',"imgs":{'];let n=0,miss=0;
 for(const id of ids){if(stop)throw new Error('백업을 중지했습니다(파일을 만들지 않았습니다).');const b=await tx('img','readonly',s=>s.get(id));if(!b){miss++;continue}parts.push((n?',':'')+JSON.stringify(id)+':'+JSON.stringify(await blobData(b)));n++;if(n%20==0){msg(`백업 만드는 중… 이미지 ${n}/${ids.length}`);setProg(n,ids.length)}}
 parts.push('}}');setProg(0,0);const blob=new Blob(parts,{type:'application/json'}),d=new Date(),z=v=>String(v).padStart(2,'0');
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`${S.kind=='perf'?'수행평가':'서술형'}채점_백업_${WSCUR?wsName(WSCUR).replace(/[\\/:*?"<>|\s]+/g,'_')+'_':''}${d.getFullYear()}${z(d.getMonth()+1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
 msg(`전체 백업을 저장했습니다 — 문항 ${S.qs.length}개 · 답안지 ${S.pages.length}장 · 이미지 ${n}개 포함 (${(blob.size/1048576).toFixed(1)}MB)${miss?` · 찾지 못한 이미지 ${miss}개`:''}. API 키는 넣지 않았습니다.`)})}
async function backupLoad(f){if(!f)return;msg('백업 파일을 읽는 중…');let d;try{d=JSON.parse(await f.text())}catch(e){throw new Error('백업 파일을 읽지 못했습니다(JSON 형식이 아님): '+e.message)}
 if(d?.app!=='essay-grader-backup'||!d.S||!Array.isArray(d.S.pages))throw new Error('이 앱의 전체 백업 파일이 아닙니다.');if(+d.ver>BKV)throw new Error('더 새 버전의 앱에서 만든 백업입니다. 새 버전 파일로 여세요.');
 const I=Object.entries(d.imgs||{});
 if(!confirm(`백업(${d.at?new Date(d.at).toLocaleString('ko-KR'):'날짜 모름'})을 불러올까요?\n문항 ${(d.S.qs||[]).length}개 · 답안지 ${d.S.pages.length}장 · 이미지 ${I.length}개\n\n⚠ 지금 이 브라우저의 자료는 모두 백업 내용으로 바뀝니다. 지금 자료도 필요하면 취소하고 먼저 "💾 전체 백업 저장"을 하세요.`)){msg('불러오기를 취소했습니다.');return}
 let n=0;for(const[id,u]of I){const b=await dataToBlob(u);await tx('img','readwrite',s=>{s.put(b,id)});if(++n%20==0){msg(`이미지 복원 중… ${n}/${I.length}`);setProg(n,I.length)}}setProg(0,0);
 await tx('k','readwrite',s=>{s.put(d.S,SK)});if(Array.isArray(d.log)){LOG=d.log;await logSave()}
 if(d.cfg&&typeof d.cfg=='object'){for(const id of CF)if(!NOCFG.includes(id)&&d.cfg[id]!=null)$('#'+id).value=d.cfg[id];for(const id of CB)if(d.cfg[id]!=null)$('#'+id).checked=!!d.cfg[id];cfgSave();applyView()}
 S={qs:[],pages:[],tpl:{},tplImg:null};await loadAll();if(WSCUR)S.kind=WSCUR.kind;if(Array.isArray(d.std?.list))stdMerge(d.std.list);stdMerge(S.std);PG=0;$('#ff').value='';$('#qf').value='';$('#pf').value='';qpKey='';
 msg(`백업을 불러왔습니다 — 문항 ${S.qs.length}개 · 답안지 ${S.pages.length}장 · 이미지 ${I.length}개. (AI 연결 설정·API 키는 이 컴퓨터 설정을 그대로 씁니다)`)}
/* 불러오기: 이미지 Blob → 화면용 주소. 예전 방식(이미지가 통째로 든 자료)은 자동 변환 */
async function loadAll(){const d=await tx('k','readonly',s=>s.get(SK));if(!d)return;S={...S,...d};S.tpl=S.tpl||{};let mig=0,miss=0;
 const get=id=>tx('img','readonly',s=>s.get(id)),hyd=async(o,f,idf)=>{const v=o[f];
  if(typeof v=='string'&&v.startsWith('data:')){const b=await storeBlob(await dataToBlob(v));o[idf]=b.id;o[f]=b.url;mig++}
  else if(o[idf]){const b=await get(o[idf]);o[f]=b?URL.createObjectURL(b):null;if(!b)miss++}else o[f]=null};
 for(const[n,p]of S.pages.entries()){if(n%10==0)msg(`저장된 답안지 불러오는 중… ${n}/${S.pages.length}`);await hyd(p,'img','imgId');for(const m of p.more||[])await hyd(m,'img','imgId');for(const r of Object.values(p.res||{})){await hyd(r,'crop','cropId');if(!r.crop)r.key=''}}
 await hyd(S,'tplImg','tplImgId');for(const m of S.tplMore||[])await hyd(m,'img','imgId');
 if(mig){await save();msg(`저장 방식을 새로 바꿨습니다(이미지 ${mig}개 분리).`)}else msg('준비됨.');if(miss)msg(`이미지 ${miss}개를 찾지 못했습니다. 해당 답안지는 다시 올려 주세요.`);gcImgs()}
/* 이미지 정리: 같은 DB를 함께 쓰는 다른 평가의 이미지는 남김 */
const idsOf=o=>[o?.tplImgId,...(o?.tplMore||[]).map(m=>m.imgId),...(o?.pages||[]).flatMap(p=>[p.imgId,...(p.more||[]).map(m=>m.imgId),...Object.values(p.res||{}).map(r=>r.cropId)])].filter(Boolean);
async function gcImgs(){if(!WSCUR)return;try{const oth=SK==='S'?[]:(await tx('k','readonly',s=>s.getAll())).filter(o=>o&&Array.isArray(o.pages)&&o.wsid!==WSCUR.id),keep=new Set([...allImgIds(),...oth.flatMap(idsOf)]),keys=await tx('img','readonly',s=>s.getAllKeys());
 const del=keys.filter(k=>!keep.has(k));if(del.length)await tx('img','readwrite',s=>{for(const k of del)s.delete(k)})}catch(e){console.warn(e)}}
let lastSave=0,needR=false;async function saveMaybe(){if(Date.now()-lastSave>2500){lastSave=Date.now();render(true);await save()}}
/* 전사 칸·기준 칸에 입력 중이면 자동 화면 갱신을 미뤘다가, 칸을 벗어날 때 갱신(입력 내용이 사라지지 않게) */
const typing=()=>{const a=document.activeElement;return!!a&&/^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName)&&!!a.closest('#list,#qp')};
document.addEventListener('focusout',()=>setTimeout(()=>{if(needR&&!typing()){needR=false;render()}},60));
setInterval(()=>{if(needR&&!typing()){needR=false;render()}},1000);
const CF=['prov','url','key','model','prov2','url2','key2','model2','ocrEng','cvUrl','cvKey','cvVia','cvGas','imgw','conc','cxCG','cxCC','modelX','batchN','rzEff','blind','blind2','skip','bkLv','mode','ys','delay','scale','contrast','imgh'],CB=['per','showcrit','clean','trim','blank','bkPg','capTop','zeroKeep','shortWhy','cvMath','dedAuto','elemMode','pipe','xocr'];
const PN={lm:'LM Studio',ol:'Ollama',gm:'Gemini',cl:'Claude',cx:'CLI 중계'};
/* v40: CLI 중계 추천 구성 — 전사 Gemini CLI(빠른 flash) · 채점 Claude Code(sonnet). 두 CLI가 따로 돌아 '전사하면서 바로 채점'이 빨라짐 */
/* v43: AI 연결 화면 재정비 — 역할별 세 줄(📝 글자 읽기 · 🔍 대조 · ✅ 채점), 빠른 구성, 쉬운 모델 이름, 세 모델 함께 시험 */
const NICE=[['claude-cli/opus','Claude Opus — 가장 정확 · 느림 (전사 실측 오류 0.2%)','Opus'],['claude-cli/sonnet','Claude Sonnet — 채점 추천 · 전사엔 ⚠ 낱말 바꿔치기(1.3%)','Sonnet'],['claude-cli/haiku','Claude Haiku — 빠름 · 전사엔 ⚠','Haiku'],
 ['gemini-cli/gemini-3-flash-preview','Gemini 3 Flash — 빠르고 정확 · 전사 추천 (미리보기)','Gemini 3 Flash'],['gemini-cli/gemini-3.1-pro-preview','Gemini 3.1 Pro — 정확 · 느림 (미리보기)','Gemini 3.1 Pro'],['gemini-cli/gemini-3-pro-preview','Gemini 3 Pro — 정확 · 느림 (미리보기)','Gemini 3 Pro'],
 ['gemini-cli/gemini-2.5-flash','Gemini 2.5 Flash — 3 Flash를 못 쓸 때','Gemini 2.5 Flash'],['gemini-cli/gemini-2.5-pro','Gemini 2.5 Pro — 정확 · 느림','Gemini 2.5 Pro'],
 ['codex-cli/default','OpenAI Codex — 기본 모델','Codex'],['agy-cli/default','Antigravity 기본 모델','Antigravity']];
const CXG={'claude-cli':'Claude Code','gemini-cli':'Gemini CLI','codex-cli':'OpenAI Codex','agy-cli':'Google Antigravity'};
const mShort=v=>{if(!v)return'';if(/^agy-cli\//.test(v))return v=='agy-cli/default'?'Antigravity':'Antigravity '+v.slice(8);const n=NICE.find(x=>x[0]==v);if(n)return n[2];const c=CLM.find(x=>x[0]==v);return c?c[1].split(' — ')[0]:v};
function g3st(){try{const g=JSON.parse(localStorage.g3||'null');if(g&&Date.now()-g.at<(g.ok?864e5:6e5))return g}catch{}return null}
/* 목록을 CLI별로 묶고 쉬운 이름·실측 표시로 바꿈(값=모델 ID는 그대로) */
function niceSel(id){const m=$('#'+id);if(!m)return;const cur=m.value,o=[...m.options].filter(x=>x.parentNode===m||x.parentNode.tagName=='OPTGROUP');if(!o.some(x=>/^(claude|gemini|codex|agy)-cli\//.test(x.value)))return;
 const g3=g3st(),lab=v=>{const n=NICE.find(x=>x[0]==v);let t=n?n[1]:/^agy-cli\//.test(v)?`${v.slice(8)}${/flash/.test(v)?' — 빠름 · 글자 읽기 추천':/pro/.test(v)?' — 정확 · 느림':/claude/.test(v)?' — Antigravity 안의 Claude':''}`:v;if(GEM3.includes(v)&&g3)t+=g3.ok?' ✔':' — 지금 못 씀(Gemini CLI Preview 꺼짐)';return t};
 const head=o.filter(x=>!/-cli\//.test(x.value)&&x.value!='__custom'),grp={};for(const x of o)if(/-cli\//.test(x.value))(grp[x.value.split('/')[0]]||=[]).push(x.value);
 const ord=v=>{const i=NICE.findIndex(x=>x[0]==v);return i<0?99:i};
 m.innerHTML=head.map(x=>`<option value="${esc(x.value)}">${esc(x.textContent)}</option>`).join('')+Object.keys(CXG).filter(k=>grp[k]).map(k=>`<optgroup label="${CXG[k]}">${grp[k].sort((a,b)=>ord(a)-ord(b)).map(v=>`<option value="${esc(v)}">${esc(lab(v))}</option>`).join('')}</optgroup>`).join('')+(o.some(x=>x.value=='__custom')?'<option value="__custom">✏ 모델 ID 직접 입력…</option>':'');
 m.value=cur;if(m.value!==cur&&cur)setModel(cur,id)}
/* 빠른 구성 단추(CLI 중계일 때) — 지금 설정과 같은 구성에 불이 들어옴 */
/* v44.0: 출제 편집을 한글처럼 — 실제 조판 미리보기(rhwp @rhwp/core 0.9.1, jsdelivr에서 받아 SHA-256 확인, 실패하면 예전 어림 미리보기), 글자 모양·형광펜(⟦f:⟧)·문단 모양(⟦p:⟧)·종이 안 표 편집·한글 단축키, 묶음 도구 막대·종이 모양 편집 화면·상태 줄 */
/* v43.4: Gemini는 Antigravity CLI(agy)로 — 2026-06부터 개인 Google 계정·AI Pro로는 Gemini CLI에 로그인할 수 없음(Google이 Antigravity로 옮김). agy가 있으면 Gemini 쪽 역할은 agy가 맡음 */
function cxHas(){const o=[...$('#model').options].map(x=>x.value);return{o,C:o.some(v=>/^claude-cli\//.test(v)),G:o.some(v=>/^gemini-cli\//.test(v)),A:o.some(v=>/^agy-cli\//.test(v))}}
function agyPick(o,kind){const a=o.filter(v=>/^agy-cli\//.test(v)&&v!='agy-cli/default'),f=re=>a.filter(v=>re.test(v)),pref=x=>x.find(v=>/medium/.test(v))||x.find(v=>/high/.test(v))||x.find(v=>!/low/.test(v))||x[0];
 return(kind=='pro'?pref(f(/gemini.*pro/)):pref(f(/gemini.*flash/)))||pref(f(/gemini/))||(o.includes('agy-cli/default')?'agy-cli/default':'')}
const GEMR=/^(gemini|agy)-cli\//;
function aiPreNow(){const m=$('#model').value,m2=$('#model2').value||m,x=chk('xocr')?$('#modelX').value:'';
 if(GEMR.test(m)&&/^claude-cli\//.test(m2)&&/^claude-cli\/opus/.test(x))return'rec';if(m=='claude-cli/opus'&&/^claude-cli\//.test(m2)&&!x)return'cl';if(GEMR.test(m)&&GEMR.test(m2)&&!x)return'gm';return''}
function aiPreUi(){const b=$('#aiPre');if(!b)return;const cx=$('#prov').value=='cx'&&!sep2(),{C,G,A}=cxHas(),GM=G||A;b.hidden=!cx||!(C||GM);if(b.hidden)return;const now=aiPreNow(),via=A?'Antigravity':'Gemini CLI',bt=(k,t,tip)=>`<button class="btn sm pb${now==k?' on':''}" onclick="go(()=>aiPreset('${k}'))" title="${tip}">${t}</button>`;
 b.innerHTML='<span>빠른 구성</span>'+(C&&GM?bt('rec','★ 추천: Gemini가 읽고 Claude가 채점',`글자 읽기 Gemini Flash(${via}) · 대조 Claude Opus · 채점 Claude Sonnet. 두 CLI가 따로 돌아 빠릅니다`):'')+(C?bt('cl','Claude만','글자 읽기 Claude Opus · 대조 끔 · 채점 Claude Sonnet'):'')+(GM?bt('gm','Gemini만',`글자 읽기 Gemini Flash · 채점 Gemini Pro (${via})`):'')+(!now?'<small class="hint">지금: 직접 고른 구성</small>':'')
  +(!A&&G&&g3st()?.ok===false&&now!='cl'?`<small class="hint warnl">Gemini 3 Flash를 아직 못 써서 2.5 Flash를 씁니다 — Gemini CLI를 최신으로 올리고 <code>/settings</code>에서 Preview features를 켠 뒤 <button class="lnk" onclick="go(async()=>{await g3ok(true);await aiPreset(aiPreNow()||'rec')})">다시 확인</button></small>`:'')+(C&&!A?`<small class="hint">💡 <button class="lnk" onclick="CX.cliConn('agy')">Google Antigravity를 연결</button>하면 ★ 추천 구성(Gemini가 읽고 Claude가 채점)을 쓸 수 있습니다(Google AI Pro 계정으로 로그인).</small>`:'')}
function cxSplitUi(){aiPreUi()}
/* Gemini 3 Flash를 쓸 수 있는지 — 다시 시도 없이 한 번만 묻고(최대 45초) 결과를 기억(되면 하루, 안 되면 10분) */
async function g3ok(force){const c=!force&&g3st();if(c)return c;let ok=false,why='';
 try{const r=await fetch(base(1)+'/chat/completions',{method:'POST',headers:hdr(1),body:JSON.stringify({model:'gemini-cli/gemini-3-flash-preview',max_tokens:20,messages:[{role:'user',content:'연결 확인입니다. OK 두 글자만 답하세요.'}]}),signal:AbortSignal.timeout(45000)});
  const d=await r.json().catch(()=>null);ok=r.ok&&!d?.error;if(!ok)why=String(d?.error?.message||('HTTP '+r.status)).slice(0,160)}catch(e){why=e.name=='TimeoutError'?'45초 안에 답이 없음':String(e.message||e).slice(0,160)}
 const g={ok,why,at:Date.now()};try{localStorage.g3=JSON.stringify(g)}catch{}return g}
async function aiPreset(k,quiet){if($('#prov').value!='cx')return;const{o,C,G,A}=cxHas(),pick=(...v)=>v.find(x=>o.includes(x))||'';
 if((k!='gm'&&!C)||(k!='cl'&&!G&&!A))return quiet||alert(k=='cl'?'Claude Code가 연결되어 있어야 합니다.':k=='gm'?'Google Antigravity가 연결되어 있어야 합니다.':'Claude Code와 Google Antigravity가 모두 연결되어 있어야 합니다(위 칩에서 연결).');
 let g=null;if(k!='cl'&&!A){msg('Gemini 3 Flash를 쓸 수 있는지 확인하는 중…');g=await g3ok()}
 const gf=A?agyPick(o,'flash'):g?.ok?'gemini-cli/gemini-3-flash-preview':pick('gemini-cli/gemini-2.5-flash')||o.find(v=>/^gemini-cli\//.test(v)&&!GEM3.includes(v));
 const S={rec:[gf,'claude-cli/opus',pick('claude-cli/sonnet')||o.find(v=>/^claude-cli\//.test(v))],cl:[pick('claude-cli/opus')||o.find(v=>/^claude-cli\//.test(v)),'',pick('claude-cli/sonnet')||o.find(v=>/^claude-cli\//.test(v))],gm:[gf,'',A?agyPick(o,'pro'):g?.ok?'gemini-cli/gemini-3.1-pro-preview':pick('gemini-cli/gemini-2.5-pro')||gf]}[k];
 if($('#prov2').value!='same'){$('#prov2').value='same';PVK[2]='same';prov2Vis()}
 setModel(S[0]);if(![...$('#model2').options].some(x=>x.value==S[2]))$('#model2').innerHTML='<option value="">(글자 읽기 모델과 같게)</option>'+$('#model').innerHTML;setModel(S[2],'model2');
 $('#xocr').checked=!!S[1];ocrWarnUi();if(S[1])$('#modelX').value=S[1];$('#pipe').checked=true;niceSel('model');niceSel('model2');cfgSave();aiPreUi();
 if(!quiet)msg(`구성: 읽기 ${mShort(S[0])}${S[1]?' · 대조 '+mShort(S[1]):''} · 채점 ${mShort(S[2])}${k!='cl'&&!A&&!g?.ok?' (Gemini 3 Flash는 아직 못 써서 2.5 Flash로 — Gemini CLI를 최신으로 올리고 /settings에서 Preview features를 켜면 됩니다)':''}`);
 return aiTest(true)}
async function cxSplit(){return aiPreset('rec')}
/* v43: 처음 쓸 때(손대지 않은 기본값이면) 연결된 CLI에 맞는 구성을 저절로 — 둘 다면 ★ 추천, Claude만이면 Claude만. 처음에 Claude만으로 정해졌다가 Gemini를 연결하면 추천으로 올림 */
async function aiDefault(){if($('#prov').value!='cx'||sep2()||aiDefault.on)return;let done='';try{done=localStorage.aiPre||''}catch{}const{C,G,A}=cxHas(),want=C&&(A||G)?'rec':C?'cl':(A||G)?'gm':'';if(!want)return;
 const untouched=!done&&['','claude-cli/sonnet'].includes($('#model').value)&&!$('#model2').value&&!chk('xocr'),up=done=='cl'&&want=='rec'&&aiPreNow()=='cl';if(!untouched&&!up)return;
 aiDefault.on=1;try{localStorage.aiPre=want}catch{}try{await aiPreset(want,true);msg(`AI 구성을 정했습니다 — ${aiSumTxt()} (⚙ 설정 · AI 연결에서 바꿀 수 있습니다)`)}catch{}finally{aiDefault.on=0}}
/* v41: 전사 정확도 실측(2026-11-30, 활동지 손글씨 1,268자) — Opus 0.2%, Sonnet 1.3%(비슷한 다른 낱말로 바꾸고 (?)도 안 붙임), Tesseract 90%.
   그래서 ⚡ 추천은 전사를 Gemini 3 Flash(안 되면 2.5 Flash)로, 🔍 교차 전사(Claude Opus가 한 번 더 읽고 다른 낱말에 (?))를 켬. 작은 모델로 전사하면 경고 */
const GEM3=['gemini-cli/gemini-3-flash-preview','gemini-cli/gemini-3.1-pro-preview','gemini-cli/gemini-3-pro-preview'];
const SMALLM=/haiku|sonnet|flash-lite|-mini\b|nano|(^|\/)gemma|qwen[\d.]*-?vl-?[2-4]b/i;
function ocrWarnUi(){const w=$('#ocrWarn');if(!w)return;const m=$('#model').value||'',x=chk('xocr');w.hidden=!SMALLM.test(m)||x;
 w.innerHTML=`⚠ <b>${esc(mShort(m))}</b>은(는) 손글씨를 <b>비슷한 다른 낱말로 바꿔 쓰고 (?)도 안 붙였습니다</b>(실측, 예: 수차→터빈). Opus·Gemini 3로 바꾸거나 아래 🔍 대조를 켜세요.`;
 const xs=$('#modelX');if(xs){xs.disabled=!x;const v=xs.value||(()=>{try{return JSON.parse(localStorage.cfg3||'{}').modelX}catch{return''}})()||'claude-cli/opus',o=[...$('#model').querySelectorAll('option')].filter(z=>z.value&&z.value!='__custom');if(o.length){xs.innerHTML='<option value="">(고르기)</option>'+o.map(z=>`<option value="${esc(z.value)}">${esc(z.textContent)}</option>`).join('');xs.value=o.some(z=>z.value==v)?v:((o.find(z=>/opus/.test(z.value))||{}).value||'');niceSel('modelX')}}}

/* 🔍 교차 전사: 다른 모델이 같은 그림을 같은 지시로 한 번 더 읽고, 낱말이 다른 곳은 첫 전사에 (?)를 붙여 ❓ 확인 목록에 올림 */
const XO={on(){const m=$('#modelX')?.value;return chk('xocr')&&!!m&&m!==$('#model').value},
 tok(t){return String(t||'').split(/\s+/).filter(Boolean)},
 key(w){return String(w).replace(/\(\?\)|□/g,'').replace(/[^\p{L}\p{N}]/gu,'')},
 /* 첫 전사 a, 교차 전사 b → a에서 b와 다른 낱말 뒤에 (?) + 다른 곳 목록 [[a 낱말, b 낱말]] */
 merge(a,b){const A=XO.tok(a),B=XO.tok(b),ka=A.map(XO.key),kb=B.map(XO.key),n=A.length,m=B.length;if(!n||!m||n*m>4e6)return{text:a,d:[]};
  const L=Array.from({length:n+1},()=>new Uint16Array(m+1));for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=ka[i]===kb[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  const bad=new Set(),d=[];let i=0,j=0,ra=[],rb=[];
  const flush=()=>{const sa=ra.filter(k=>ka[k]),sb=rb.filter(Boolean);if(sa.length+sb.length&&sa.map(k=>ka[k]).join('')!==sb.map(XO.key).join('')){sa.forEach(k=>bad.add(k));d.push([sa.map(k=>A[k]).join(' '),sb.join(' ')])}ra=[];rb=[]};
  while(i<n&&j<m){if(ka[i]===kb[j]){flush();i++;j++}else if(L[i+1][j]>=L[i][j+1])ra.push(i++);else rb.push(B[j++])}while(i<n)ra.push(i++);while(j<m)rb.push(B[j++]);flush();
  if(!bad.size)return{text:a,d};let k=-1;const text=String(a).replace(/\S+/g,w=>(++k,bad.has(k)&&!/\(\?\)$/.test(w)?w+'(?)':w));return{text,d:d.slice(0,40)}},
 async run(r,content){if(!XO.on()||!r.text)return;try{const d=await llm(content,'ocr',false,{model:$('#modelX').value}),t=String(d?.text||'');if(!t)return;const M=XO.merge(r.text,t);r.text=M.text;r.xd=M.d;r.xm=$('#modelX').value}catch(e){r.xd=null;r.xerr=String(e.message||e).slice(0,120)}}};
/* 🎯 전사 정확도 시험: 교사가 직접 타이핑한 정답 전사와 모델별 전사를 견줘 글자 오류율(CER)·(?) 수·걸린 시간을 표로 */
const OT={imgs:[],open(){OT.imgs=[];$('#otImgs').textContent='';$('#otOut').innerHTML='';const o=[...$('#model').options].filter(z=>z.value&&z.value!='__custom'),pre=new Set([$('#model').value,$('#modelX')?.value,...GEM3,'claude-cli/opus','gemini-cli/gemini-2.5-flash']);
  $('#otM').innerHTML=o.length?o.map(z=>`<label><input type="checkbox" value="${esc(z.value)}"${pre.has(z.value)?' checked':''}> ${esc(z.value)}</label>`).join(' '):'<small>먼저 ⚙ 설정에서 AI 연결과 ↻ 모델 목록을 불러오세요.</small>';$('#otd').showModal()},
 async files(fl){const out=[];for(const f of fl){if(/pdf$/i.test(f.type)||/\.pdf$/i.test(f.name))out.push(...await toImgs(f,2,6,'🎯 '));else out.push(await new Promise(ok=>{const R=new FileReader();R.onload=()=>ok(R.result);R.readAsDataURL(f)}))}
  OT.imgs=out.slice(0,6);$('#otImgs').innerHTML=OT.imgs.map(u=>`<img src="${u}" style="height:90px;border:1px solid var(--line2);margin:2px">`).join('')+(out.length>6?' <small>(앞 6쪽만)</small>':'')},
 norm(t){return String(t||'').replace(/\(\?\)|□/g,'').replace(/[^\p{L}\p{N}]/gu,'')},
 lev(a,b){let p=Array.from({length:b.length+1},(_,j)=>j);for(let i=1;i<=a.length;i++){const c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]!==b[j-1]?1:0));p=c}return p[b.length]},
 async run(){const ref=$('#otRef').value,M=[...$('#otM').querySelectorAll('input:checked')].map(x=>x.value);if(!OT.imgs.length||!OT.norm(ref)||!M.length)return alert('그림(또는 PDF), 정답 전사, 모델을 모두 정하세요.');
  if(!confirm(`그림 ${OT.imgs.length}장을 모델 ${M.length}개에 한 번씩 보냅니다(이름·학번 칸은 미리 가린 그림을 쓰세요). 진행할까요?`))return;
  const P=await Promise.all(OT.imgs.map(u=>prep(u))),R=OT.norm(ref),rows=[];
  const intro=`한국 학생 손글씨 답안 전사 정확도 시험입니다. 채점하지 말고 전사만 하세요.\n${OCRLIT}인쇄된 글자는 빼고 손글씨만 쪽 순서대로 쓰세요. 확실하지 않은 글자는 바로 뒤에 (?)를 붙이세요. JSON만: {"text":"전사"}`;
  for(const m of M){if(stop)break;msg(`🎯 ${m} 전사 중…`);const t0=Date.now();let t='',er='';try{t=String((await llm([...P.map(x=>img(x.url)),{type:'text',text:intro}],'ocr',false,{model:m}))?.text||'')}catch(e){er=String(e.message||e).slice(0,100)}
   const s=(Date.now()-t0)/1000,cer=er?null:OT.lev(R,OT.norm(t))/R.length,q=(t.match(/\(\?\)/g)||[]).length,D=er?[]:XO.merge(ref,t).d.slice(0,8);
   rows.push({m,cer,q,s,er,D});$('#otOut').innerHTML=OT.tbl(rows,R.length)}
  msg('🎯 전사 정확도 시험 끝 — 글자 오류율이 낮고, 틀린 곳에 (?)를 붙인 모델이 채점에 안전합니다.')},
 tbl(rows,N){return`<table class="ott"><tr><th>모델</th><th>글자 오류율</th><th>(?) 수</th><th>걸린 시간</th><th>정답과 다른 곳 (정답 → 모델)</th></tr>${rows.slice().sort((a,b)=>(a.cer??9)-(b.cer??9)).map(r=>`<tr><td>${esc(r.m)}</td><td><b>${r.er?'오류':(100*r.cer).toFixed(1)+'%'}</b></td><td>${r.er?'':r.q}</td><td>${r.s.toFixed(0)}초</td><td><small>${r.er?esc(r.er):r.D.map(([a,b])=>`${esc(a)} → ${esc(b||'(빠짐)')}`).join(' · ')||'없음'}</small></td></tr>`).join('')}</table><p class="hint">기준 글 ${N}자(띄어쓰기·문장부호 빼고). 오류율이 비슷하면 다른 곳에 (?)를 붙인 모델이 채점에 더 안전합니다.</p>`}};
function setOpen(){aiMove(false);setSum();cxSplitUi();ocrWarnUi();$('#setp').showModal()}
function setSum(){setTimeout(()=>{hsetSum();const b=$('#setb');if(b){b.title='설정 — '+$('#setsum').textContent;b.classList.toggle('warnb',!$('#model').value)}});$('#setsum').textContent=aiSumTxt()+` · 배율 ${$('#scale').value} · 가림 ${num('blind')}%`}
/* v43: 요약 — 읽기 · 대조 · 채점 */
function aiSumTxt(){const m=$('#model').value,m2=$('#model2').value,x=chk('xocr')&&$('#modelX').value;return`${$('#ocrEng').value=='clova'?'읽기 네이버 클로바 + ':'읽기 '}${m?mShort(m):'모델 미선택'}${x?' · 대조 '+mShort(x):''} · 채점 ${sep2()?PN[$('#prov2').value]+' ':''}${m2?mShort(m2):sep2()?'모델 미선택':mShort(m)}`}
function cfgSave(){setSum();cxSplitUi();ocrWarnUi();localStorage.cfg3=JSON.stringify({...Object.fromEntries(CF.map(i=>[i,$('#'+i).value])),...Object.fromEntries(CB.map(i=>[i,chk(i)]))})}
const PD={lm:['http://localhost:1234/v1',''],ol:['http://localhost:11434/v1',''],gm:['https://generativelanguage.googleapis.com/v1beta/openai','gemini-2.5-flash'],cl:['https://api.anthropic.com/v1','claude-opus-5-5'],cx:['http://127.0.0.1:8787/v1','claude-cli/sonnet']};
