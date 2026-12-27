/* ===== Claude(Anthropic) 연결: Messages API(/v1/messages)를 브라우저에서 바로 호출. 키는 이 브라우저(localStorage)에만, 백업 파일 제외 ===== */
const CLM=[['claude-opus-5-5','Claude Opus 5.5 — 추천(기본)'],['claude-sonnet-5-5','Claude Sonnet 5.5 — 빠르고 저렴'],['claude-haiku-5-5','Claude Haiku 5.5 — 가장 저렴·빠름'],['claude-fable-5-2','Claude Fable 5.2 — 가장 뛰어남(비쌈)'],['claude-opus-5','Claude Opus 5'],['claude-sonnet-5','Claude Sonnet 5'],['claude-opus-4-8','Claude Opus 4.8'],['claude-sonnet-4-6','Claude Sonnet 4.6'],['claude-haiku-4-5','Claude Haiku 4.5']];
const CLFB=/^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5-[12])$/;/* 안전 분류기가 거절하면 서버가 다른 모델로 다시 처리(fallbacks) */
const cloud=v=>v=='gm'||v=='cl',bigP=v=>cloud(v)||v=='cx',provOf=n=>n==2&&sep2()?$('#prov2').value:$('#prov').value,isCl=n=>provOf(n)=='cl';
let NOFB=false;
const PNOTE={cl:'Claude API 키(sk-ant-…)는 console.anthropic.com → API Keys에서 만듭니다. 키는 이 브라우저에만 저장되고 백업 파일에 넣지 않습니다. 전사·채점 때 답안 캡처 이미지(이름 칸 가림 적용)와 채점기준이 Anthropic으로 전송됩니다.',
 gm:'Gemini API 키는 Google AI Studio(aistudio.google.com)에서 만듭니다. 키는 이 브라우저에만 저장되고 백업 파일에 넣지 않습니다. 답안 캡처 이미지(이름 칸 가림 적용)와 채점기준이 Google로 전송됩니다.',
 lm:'이 컴퓨터에서 실행 중인 LM Studio를 씁니다(서버 시작·CORS 허용 필요). 답안이 컴퓨터 밖으로 나가지 않습니다. 이미지를 읽는 👁 모델을 고르세요.',
 ol:'이 컴퓨터에서 실행 중인 Ollama를 씁니다(OLLAMA_ORIGINS=* 로 실행). 답안이 컴퓨터 밖으로 나가지 않습니다. 이미지를 읽는 모델을 고르세요.',
 cx:'이 컴퓨터에 설치·로그인한 Claude Code(또는 Gemini CLI)로 AI를 돌립니다(API 키 대신 CLI 계정 사용). 데스크톱 앱(EvalAI.exe)에서만 쓸 수 있습니다. 답안·문항은 CLI를 거쳐 Anthropic·Google로 전송되고, 호출마다 몇 초~수십 초 걸립니다.'};
/* v43: 연결 방식(API 키·로컬 AI)은 데스크톱 앱의 CLI 중계일 때 접어 둠 */
function provMoreUi(){const p=$('#prov').value,d=$('#provMore'),dk=!!window.EVALAI_DESKTOP&&p=='cx';if(!d)return;$('#provNow').textContent=dk?'이 컴퓨터의 CLI (API 키 필요 없음)':($('#prov').selectedOptions[0]?.textContent||'');$('#provHint').textContent=dk?'API 키·로컬 AI로 바꾸려면 펼치세요':'';if(d.dataset.p!==p){d.dataset.p=p;d.open=!dk}const cc=$('#cxConc');if(cc)cc.hidden=p!='cx'&&$('#prov2').value!='cx'}
function provVis(){const p=$('#prov').value;$('#url').hidden=cloud(p);$('#key').hidden=!cloud(p)&&p!='cx';$('#key').placeholder=p=='cl'?'Claude API 키 (sk-ant-…)':p=='cx'?'중계 암호 (중계 창에 나온 글자)':'Gemini API 키';$('#provNote').textContent=PNOTE[p]||'';if(window.EVALAI_DESKTOP&&p=='cx'){$('#url').hidden=true;$('#key').hidden=true}if(window.CX)CX.show();
 provMoreUi();const p2=$('#prov2').value;$('#key2').placeholder=p2=='cl'?'Claude API 키 (sk-ant-…)':p2=='cx'?'중계 암호 (중계 창에 나온 글자)':'API 키 (Gemini·Claude)'}
/* 연결마다 키를 따로 기억(Gemini ↔ Claude를 바꿔도 키가 지워지지 않게) — 이 브라우저에만 */
let PVK={1:null,2:null};
const kGet=p=>{try{return JSON.parse(localStorage.aikeys||'{}')[p]||''}catch{return''}},kSet=(p,k)=>{if(!p||p=='same')return;try{const o=JSON.parse(localStorage.aikeys||'{}');if(k)o[p]=k;else delete o[p];localStorage.aikeys=JSON.stringify(o)}catch{}};
async function clImg(u){/* data URL → Claude image 블록(PNG·JPEG·GIF·WebP, 5MB 이하로) */
 let m=String(u).match(/^data:(image\/(?:png|jpeg|gif|webp));base64,(.*)$/);
 if(!m||m[2].length>4.6e6){const im=await load(u),k=Math.min(1,2400/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);
  let q=.9,d=c.toDataURL('image/jpeg',q);while(d.length>4.6e6&&q>.4){q-=.15;d=c.toDataURL('image/jpeg',q)}c.width=0;m=d.match(/^data:(image\/jpeg);base64,(.*)$/)}
 return{type:'image',source:{type:'base64',media_type:m[1],data:m[2]}}}
/* OpenAI 형식 내용(text·image_url) → Claude 요청 → 응답을 앱이 쓰는 형식(choices·usage)으로 바꿔 돌려줌 */
async function clCall(n,M,content,o,mt,role){const T=Array.isArray(content)?content:[{type:'text',text:String(content)}],blocks=[];
 for(const x of T){if(x.type=='text')blocks.push({type:'text',text:x.text});else if(x.type=='image_url')blocks.push(await clImg(x.image_url?.url||''))}
 const B={model:M,max_tokens:mt,system:'요청한 JSON만 출력하세요.',messages:[{role:'user',content:blocks}]},H=hdr(n);
 if(o.rz&&role=='think'&&rzVal()&&!NORZ[n])B.output_config={effort:rzVal()};
 if(CLFB.test(M)&&!NOFB){B.fallbacks='default';H['anthropic-beta']='server-side-fallback-2026-07-01'}
 let r=null,d=null,http=0,err='';
 try{r=await post(base(n)+'/messages',{method:'POST',headers:H,body:JSON.stringify(B)});http=r.status;d=await r.json().catch(()=>null)}
 catch(e){if(B.fallbacks){NOFB=true;return clCall(n,M,content,o,mt,role)}err=(e.message||String(e))+' — 인터넷 연결이나 API 키를 확인하세요'}
 const em=d?.error?.message||'';
 if(http==400&&B.fallbacks&&/fallback|beta/i.test(em)){NOFB=true;return clCall(n,M,content,o,mt,role)}
 if(http==400&&B.output_config&&/effort|output_config/i.test(em)){NORZ[n]=true;return clCall(n,M,content,o,mt,role)}
 if(r&&!r.ok&&!err)err=FATAL[http]?FATAL[http]+(em?' (서버: '+em.slice(0,120)+')':''):`HTTP ${http}${em?': '+em:''}${http==404?' — 모델 ID를 확인하세요':''}`;
 const sr=d?.stop_reason||'',t=(d?.content||[]).filter(b=>b.type=='text').map(b=>b.text).join(''),u=d?.usage||{};
 const nd=r?.ok?{model:d?.model,choices:[{message:{content:t},finish_reason:sr=='max_tokens'?'length':sr=='refusal'?'safety (refusal)':sr||'stop'}],usage:{prompt_tokens:(u.input_tokens||0)+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0),completion_tokens:u.output_tokens||0}}:(d&&{error:{message:em}});
 return{r,d:nd,http,err}}
/* 연결 테스트: 글씨 이미지 1장으로 ① 전사 연결, 채점 연결을 따로 쓰면 ②도 확인 */
/* v43: 세 줄(글자 읽기·대조·채점)을 한꺼번에 시험 — 다시 시도 없이(QUICK) 90초 안에, 줄마다 ✔·걸린 시간 */
let QUICK=0;const AOK={},ANEED={};
async function aiTest(quiet){const c=document.createElement('canvas');c.width=520;c.height=120;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,520,120);x.fillStyle='#000';x.font='bold 48px "Malgun Gothic",sans-serif';x.fillText('채점 테스트 123',20,80);
 const im=img(c.toDataURL('image/png'));c.width=0;const out=$('#aitst'),xo=chk('xocr')&&$('#modelX').value;
 const run=async(el,model,role,o)=>{const e=$('#'+el);if(!model){e.textContent='';return true}e.className='ast';e.textContent='⏳ 시험 중…';const t0=Date.now();
  try{const d=await Promise.race([role=='ocr'?llm([{type:'text',text:'연결 테스트: 이미지의 글자를 그대로 읽어 JSON만 출력하세요: {"text":"읽은 글자"}'},im],'ocr',false,o):llm([{type:'text',text:'연결 테스트: JSON만 출력하세요: {"ok":true}'}],'think',false,o),new Promise((_,no)=>setTimeout(()=>no(new Error('90초 안에 답이 없음')),90000))]);
   const rd=role=='ocr'?String(d?.text??'').slice(0,20):'';e.className='ast ok';e.textContent=`✔ ${((Date.now()-t0)/1000).toFixed(1)}초${rd?` · "${rd}"`:''}`;e.title='';AOK[String(model).split('/')[0]]=1;delete ANEED[String(model).split('-cli')[0]];return true}
  catch(er){e.className='ast bad';e.textContent='✖ '+String(er.message||er).slice(0,70);e.title=String(er.message||er);return false}};
 out.textContent='시험 중…';msg('AI 연결 시험 중…');QUICK++;let r;
 try{r=await Promise.all([run('ast1',$('#model').value,'ocr'),run('astX',xo,'ocr',{model:xo}),run('ast2',$('#model2').value||$('#model').value,'think')])}finally{QUICK--}
 if(window.CX&&CX.info)CX.show();
 const ok=r.every(Boolean);out.textContent=ok?'✔ 모두 연결됨':'✖ 일부 연결 실패 — 줄 옆 메시지를 보세요';msg(out.textContent);
 if(!ok&&!quiet)throw Object.assign(new Error('연결 시험 실패: '+[...new Set([...document.querySelectorAll('.airole .ast.bad')].map(e=>e.title))].join(' / ').slice(0,300)+(provOf(1)=='cl'?'\n\nClaude: API 키(sk-ant-…)와 결제(크레딧) 상태, 모델 ID를 확인하세요.':'')),{quiet:false});return ok}
function prov(){const nv=$('#prov').value;if(nv=='cx')setTimeout(()=>CX.auto(),50);if(PVK[1]!==nv){kSet(PVK[1],$('#key').value);$('#key').value=kGet(nv);PVK[1]=nv}provVis();const p=PD[nv];$('#url').value=p[0];setModel(p[1]);if($('#prov2').value=='same')setModel('','model2');cfgSave();models()}
function prov2(){const v=$('#prov2').value;if(PVK[2]!==v){kSet(PVK[2],$('#key2').value);$('#key2').value=kGet(v);PVK[2]=v}provVis();if(v!='same'){const p=PD[v];$('#url2').value=p[0];setModel(cloud(v)?p[1]:'','model2')}else setModel('','model2');prov2Vis();cfgSave();models2()}
function prov2Vis(){const same=$('#prov2').value=='same',mn=$('#m2note');if(mn)mn.innerHTML=same?'점수·의견, 채점기준 제안·점검, 문서 분석 · 글만 다룸':`<b>다른 연결: ${esc(PN[$('#prov2').value]||'')}</b> (고급 설정 → ② 채점·추론 연결)`;$('#url2').style.display=$('#c2row').style.display=same?'none':''}

/* LLM (OpenAI 호환: LM Studio·Ollama·Gemini 공용) */
/* 역할별 연결: 'ocr'(전사·영역) → ① 연결, 'think'(채점·추론) → ② 연결(없으면 ①) */
/* v43.3: 데스크톱 앱에서 CLI 중계는 어느 칸(①·②)이든 프로그램이 켤 때 준 주소·암호를 씀 — 프로그램이 켤 때마다 암호를 바꾸므로, 저장해 둔 예전 암호(② 채점 연결 칸 등) 때문에 401이 나던 문제 */
const deskCx=n=>!!window.EVALAI_DESKTOP&&provOf(n)=='cx';
const base=(n)=>deskCx(n)?EVALAI_DESKTOP.base.replace(/\/$/,''):$(n==2?'#url2':'#url').value.trim().replace(/\/$/,'');
const hdr=(n)=>{const k=deskCx(n)?EVALAI_DESKTOP.token:$(n==2?'#key2':'#key').value.trim();if(provOf(n)=='cl')return{'Content-Type':'application/json','x-api-key':k,'anthropic-version':'2026-10-21','anthropic-dangerous-direct-browser-access':'true'};return{'Content-Type':'application/json',...(k?{Authorization:'Bearer '+k}:{})}};
const sep2=()=>$('#prov2').value!='same';
const img=u=>({type:'image_url',image_url:{url:u}});
/* 요청 한도(429)·서버 오류(5xx)·연결 실패는 기다렸다가 자동 재시도: 2·4·8·16·32초 (서버가 알려 준 대기 시간 우선, 중지 누르면 멈춤) */
async function post(url,opt){for(let k=0;;k++){let r=null,e=null;try{r=await fetch(url,opt)}catch(x){e=x}
 if(r&&r.status!=429&&r.status<500){r._tries=k;return r}if(k>=(QUICK?0:5)||stop){if(r){r._tries=k;return r}throw e||new Error('연결 실패')}
 const w=Math.min(60,(+r?.headers.get('retry-after')||0)||2*2**k);msg(`${r?.status==429?'AI 요청 한도 초과':'AI 서버·연결 오류'} — ${w}초 뒤 다시 시도 (${k+1}/5)`);
 for(let t=0;t<w*10&&!stop;t++)await sleep(100)}}
/* ===== API 사용 로그: 호출마다 용도·문항·모델·토큰·시간·재시도·오류를 기록(최근 20,000건, 이 브라우저에만 저장) ===== */
let LOG=[],logT=0;
const PURP=[[/요소별 채점 보조/,'채점(요소별)'],[/감점 근거가 된 자리/,'감점 위치 찾기'],[/손글씨로 쓰인 자리를 찾으세요/,'애매한 자리 찾기'],[/^채점 도우미 채팅/,'채점 AI 채팅'],[/답안지 판독 보조/,'전사(OCR)'],[/서술형 묶음 채점 보조/,'채점(묶음)'],[/서술형 채점 보조/,'채점'],[/답안지 이미지에서 각 문항/,'답안 영역 인식'],[/채점기준 검토/,'모범답안 점검'],[/상충 분석/,'기준 충돌 분석'],[/채점기준 다듬기/,'수정 사례로 다듬기'],
 [/채점기준표 정리/,'양식 정리'],[/채점 규칙 정하기/,'태그 규칙 제안'],[/그룹으로 나누세요/,'태그 쪼개기'],[/태그끼리 묶어/,'태그 합치기'],[/문제지\/평가기준표/,'기준표 읽기(AI)'],[/^서술형 \S+번 \(배점/,'채점기준 제안'],[/^연결 테스트/,'연결 테스트'],[/채점기준표\(루브릭\)를 읽어/,'루브릭 표 읽기(AI)'],[/수행평가 활동지 판독/,'활동지 전사(OCR)'],[/수행평가 영역을 모두 찾아/,'평가계획서 읽기'],[/수행평가 채점 보조|루브릭 채점/,'채점']];
/* 역할: 이미지 전사·영역 인식 = ocr, 채점·점검·분석 = think (설정 ②가 '①과 같은 연결'이어도 역할로 구분) */
const ROLEN={ocr:'전사·영역',think:'채점·분석'},roleOf=e=>e.r||(/^(전사\(OCR\)|답안 영역 인식)$/.test(e.p)?'ocr':'think');
function logCall({n,M,content,d,ms,tries,status,err,fr,role}){const T=(Array.isArray(content)?content:[{type:'text',text:String(content)}]),txt=T.filter(x=>x.type=='text').map(x=>x.text).join('\n'),imgs=T.filter(x=>x.type=='image_url'),
  out=String(d?.choices?.[0]?.message?.content||''),u=d?.usage||{},q=(txt.match(/문항 (\S+?)(?:의|\s|\(|\])/)||txt.match(/\[문항 (\S+?)\]/)||[])[1]||'';
 const est=!(u.prompt_tokens>0),imgB=imgs.reduce((a,x)=>a+Math.round(String(x.image_url?.url||'').length*.75),0);
 const e={t:Date.now(),c:n,r:role=='think'?'think':'ocr',m:M,p:(PURP.find(([re])=>re.test(txt))||[,'기타'])[1],q:q.replace(/[^\w가-힣-]/g,''),it:est?Math.round(txt.length/1.6)+imgs.length*600:u.prompt_tokens,ot:est?Math.round(out.length/1.6):(u.completion_tokens||0),
  th:u.completion_tokens_details?.reasoning_tokens||0,ca:u.prompt_tokens_details?.cached_tokens||u.cached_tokens||0,na:(txt.match(/<ans id=/g)||[]).length||(/서술형 채점 보조/.test(txt)?1:0),est,ni:imgs.length,ib:imgB,ic:txt.length,oc:out.length,ms,tr:tries,st:status,fr:fr||'',er:err?String(err).slice(0,200):''};
 try{if(localStorage.logBody==='1'){e.rq=txt.slice(-600);e.rs=out.slice(0,600)}}catch{}
 LOG.push(e);if(LOG.length>20000)LOG=LOG.slice(-20000);clearTimeout(logT);logT=setTimeout(logSave,1500)}
async function logSave(){try{await tx('k','readwrite',st=>{st.put(LOG,'LOG')},DBM)}catch(e){console.warn(e)}}
async function logLoad(){try{LOG=(await tx('k','readonly',st=>st.get('LOG'),DBM))||[]}catch{LOG=[]}}
function logOpen(){try{$('#lgsave').checked=localStorage.logBody==='1';const P=JSON.parse(localStorage.logPrice||'{}');for(const k of['lp1i','lp1o','lp2i','lp2o','lpcur'])if(P[k]!=null)$('#'+k).value=P[k]}catch{}logRender();$('#lgd').showModal()}
function logPrice(){const P={};for(const k of['lp1i','lp1o','lp2i','lp2o','lpcur'])P[k]=$('#'+k).value;try{localStorage.logPrice=JSON.stringify(P)}catch{}logRender()}
function logRows(){const pd=$('#lgp').value,c=$('#lgc').value,now=new Date(),t0=pd=='today'?new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime():pd=='7'?Date.now()-7*864e5:0;return LOG.filter(e=>e.t>=t0&&(!c||roleOf(e)==c))}
const fmtN=v=>Math.round(v).toLocaleString('ko-KR');
function logCost(e){const pi=+$('#lp'+e.c+'i').value||0,po=+$('#lp'+e.c+'o').value||0;return(e.it*pi+e.ot*po)/1e6}
function logRender(){const L=logRows(),cur=$('#lpcur').value,hasP=['lp1i','lp1o','lp2i','lp2o'].some(k=>+$('#'+k).value>0),sum=f=>L.reduce((a,e)=>a+(+f(e)||0),0);
 const it=sum(e=>e.it),ot=sum(e=>e.ot),th=sum(e=>e.th),err=L.filter(e=>e.er).length,tr=sum(e=>e.tr),est=L.filter(e=>e.est).length,cost=hasP?sum(logCost):0,money=v=>cur=='원'?fmtN(v)+'원':'$'+v.toFixed(v<1?4:2);
 const grp=(key,label)=>{const M=new Map();for(const e of L){const k=key(e);const o=M.get(k)||{n:0,it:0,ot:0,ms:0,er:0,c:0};o.n++;o.it+=e.it;o.ot+=e.ot;o.ms+=e.ms;o.er+=e.er?1:0;o.c+=hasP?logCost(e):0;M.set(k,o)}
  const A=[...M].sort((a,b)=>(b[1].it+b[1].ot)-(a[1].it+a[1].ot)),mx=Math.max(1,...A.map(([,o])=>o.it+o.ot));
  return`<table class="lgt"><tr><th>${label}</th><th>호출</th><th>입력 토큰</th><th>출력 토큰</th><th>호출당 입력</th><th>호출당 출력</th><th>평균 시간</th><th>오류</th>${hasP?'<th>비용</th>':''}<th style="text-align:left">비중</th></tr>${A.map(([k,o])=>`<tr><td>${esc(k||'-')}</td><td>${fmtN(o.n)}</td><td>${fmtN(o.it)}</td><td>${fmtN(o.ot)}</td><td>${fmtN(o.it/o.n)}</td><td>${fmtN(o.ot/o.n)}</td><td>${(o.ms/o.n/1000).toFixed(1)}초</td><td>${o.er||''}</td>${hasP?`<td>${money(o.c)}</td>`:''}<td style="text-align:left"><span class="bar" style="width:${Math.round(120*(o.it+o.ot)/mx)}px"></span> ${Math.round(100*(o.it+o.ot)/Math.max(1,it+ot))}%</td></tr>`).join('')}</table>`};
 $('#lgb').innerHTML=!L.length?'<p>기록된 호출이 없습니다. 전사·채점 등을 실행하면 이후 호출부터 기록됩니다.</p>':
  `<div class="lgk"><div><small>호출</small><b>${fmtN(L.length)}</b><small>오류 ${err} · 재시도 ${tr}</small></div>${(()=>{const o=L.filter(e=>roleOf(e)=='ocr'),g=L.filter(e=>roleOf(e)=='think'),tk=A=>A.reduce((a,e)=>a+e.it+e.ot,0);return`<div><small>전사·영역 인식</small><b>${fmtN(tk(o))}</b><small>${o.length}회 · 호출당 ${o.length?fmtN(tk(o)/o.length):0}</small></div><div><small>채점·분석</small><b>${fmtN(tk(g))}</b><small>${g.length}회 · 호출당 ${g.length?fmtN(tk(g)/g.length):0}</small></div>`})()}<div><small>입력 토큰</small><b>${fmtN(it)}</b><small>호출당 ${fmtN(it/L.length)}${sum(e=>e.ca)?` · 캐시 ${fmtN(sum(e=>e.ca))}`:''}</small></div>${(()=>{const g=L.filter(e=>e.na&&!e.er),na=g.reduce((a,e)=>a+e.na,0);return na?`<div><small>채점 답안 1건당</small><b>${fmtN(g.reduce((a,e)=>a+e.it,0)/na)}</b><small>입력 토큰 · 출력 ${fmtN(g.reduce((a,e)=>a+e.ot,0)/na)}</small></div>`:''})()}<div><small>출력 토큰</small><b>${fmtN(ot)}</b><small>호출당 ${fmtN(ot/L.length)}${th?` · 추론 ${fmtN(th)}`:''}</small></div><div><small>합계</small><b>${fmtN(it+ot)}</b><small>${est?`추정 포함 ${est}건`:'API가 알려 준 실제 값'}</small></div><div><small>평균 응답 시간</small><b>${(sum(e=>e.ms)/L.length/1000).toFixed(1)}초</b><small>이미지 ${fmtN(sum(e=>e.ni))}장</small></div>${hasP?`<div><small>추정 비용</small><b>${money(cost)}</b><small>입력한 단가 기준</small></div>`:''}</div>
  <h4 style="margin:6px 0">용도별</h4>${grp(e=>e.p,'용도')}<h4 style="margin:6px 0">문항별</h4>${grp(e=>e.q?e.q+'번':'(문항 없음)','문항')}<h4 style="margin:6px 0">모델별</h4>${grp(e=>`${ROLEN[roleOf(e)]} · ${e.c==1?'①':'②'} ${e.m}`,'역할·연결·모델')}<h4 style="margin:6px 0">날짜별</h4>${grp(e=>new Date(e.t).toLocaleDateString('ko-KR'),'날짜')}
  <h4 style="margin:6px 0">최근 호출 50건</h4><table class="lgt"><tr><th>시각</th><th>용도</th><th>문항</th><th>입력</th><th>출력</th><th>이미지</th><th>시간</th><th>재시도</th><th style="text-align:left">결과</th></tr>${L.slice(-50).reverse().map(e=>`<tr><td>${new Date(e.t).toLocaleTimeString('ko-KR')}</td><td>${esc(e.p)}</td><td>${esc(e.q)}</td><td>${fmtN(e.it)}${e.est?'*':''}</td><td>${fmtN(e.ot)}${e.est?'*':''}</td><td>${e.ni||''}</td><td>${(e.ms/1000).toFixed(1)}초</td><td>${e.tr||''}</td><td class="l">${e.er?'<b style="color:var(--red)">오류</b> '+esc(e.er):'성공'}${e.fr&&!/^(stop|STOP|end_turn)$/.test(e.fr)?` <small>(종료: ${esc(e.fr)})</small>`:''}${e.rq?`<details><summary>내용</summary><small>요청 끝부분: ${esc(e.rq)}<br>응답: ${esc(e.rs)}</small></details>`:''}</td></tr>`).join('')}</table>
  <p style="color:var(--mut);font-size:13px">* 표시는 API가 사용량을 알려 주지 않아 글자 수로 추정한 값(한글 약 1.6자 = 1토큰, 이미지 1장 ≈ 600토큰)입니다. 로그는 이 브라우저에만 저장되며 최근 20,000건까지 보관합니다.</p>`}
function logCsv(){const L=logRows();if(!L.length)return void appAlert('기록이 없습니다.');const H=['시각','역할','모델','용도','문항','입력토큰','출력토큰','추론토큰','캐시토큰','답안수','추정','이미지수','이미지바이트','요청글자','응답글자','시간ms','재시도','HTTP','오류'];
 const rows=L.map(e=>[new Date(e.t).toLocaleString('ko-KR'),ROLEN[roleOf(e)],e.m,e.p,e.q,e.it,e.ot,e.th,e.ca||0,e.na||'',e.est?'추정':'',e.ni,e.ib,e.ic,e.oc,e.ms,e.tr,e.st,e.er]);
 const t='﻿'+[H,...rows].map(r=>r.map(csvQ).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t],{type:'text/csv'}));a.download='API사용로그.csv';a.click()}
async function logClear(){if(!await appConfirm('API 사용 로그를 모두 지울까요? (채점 자료는 그대로)'))return;LOG=[];logSave();logRender()}
/* 다시 보내도 소용없는 오류(결제·키·권한): 재시도하지 않고 즉시 전체 중지 */
const FATAL={401:'API 키가 잘못되었습니다(HTTP 401) — 설정의 API 키를 확인하세요.',402:'결제·크레딧 문제입니다(HTTP 402) — Google AI Studio에서 결제 수단·선불 크레딧·지출 한도를 확인하세요.',403:'API 사용 권한이 없습니다(HTTP 403) — 키의 권한·결제 프로젝트를 확인하세요.'};
const NOSCHEMA={};/* 응답 형식(JSON 스키마) 지정을 지원하지 않는 서버는 이후 지정 없이 보냄 */
/* v33: 서술형 평가를 정기고사 안으로 — 첫 화면 서술형 칸 없앰(예전 자료는 정기고사 칸 '지난 서술형 평가'), 시험 화면 📝 서술형 채점이 연결된 채점 자료를 만들고 서술형 문항·모범답안·채점기준을 옮김 */
/* v32: 학교 양식 그대로 미리보기(HPV, 내보내기와 같은 XML을 그림), 빈 문항은 시험지에서 뺌, AI 표(tbl 배열·마크다운 표 → 탭 표), 점수는 마지막 줄 끝에 들어가면 이어 쓰고 넘치면 다음 줄 오른쪽 끝 */
/* v30: v29(수행평가·점검 반영)에 v28.1(출제) 합침 */
/* v28.1: 새 정기고사 창에서 문항 수·배점까지 정하고 바로 1번 문항으로(설계 팝업 생략), 지난 시험 양식 자동 불러오기, ㄱㄴㄷ 글자 눌러 옳음 바꾸기 */
/* v28: 채팅에서 AI가 그린 그림은 고른 문항에 저절로 들어감 */
/* v27: 실행 중 팝업에 'AI 요청 N건(목적)'을 보이려고 모든 AI 호출을 이 감싸개로 */
async function llm(content,role,raw,o={}){const T=Array.isArray(content)?content:[{type:'text',text:String(content)}],txt=T.filter(x=>x&&x.type=='text').map(x=>x.text).join('\n'),p=(PURP.find(([re])=>re.test(txt))||[,role=='ocr'?'글자 읽기(AI)':'AI 분석'])[1];
 const sk=(()=>{try{const n=role=='think'&&sep2()?2:1;if(provOf(n)!=='cx')return'';const M=o.model?o.model:role=='think'?($('#model2').value||(n==1?$('#model').value:'')):$('#model').value;return String(M).split('/')[0]}catch{return''}})();
 if(sk)await SEM.get(sk);RUN.ai(p,1);try{return await llm0(content,role,raw,o)}finally{RUN.ai(p,-1);if(sk)SEM.put(sk)}}
/* v40: CLI 중계 — CLI별 동시 요청 수 제한(전사 Gemini·채점 Claude를 따로 셈) */
var SEM={c:{},q:{},max(k){const v=k=='gemini-cli'?$('#cxCG')?.value:k=='claude-cli'?$('#cxCC')?.value:$('#conc')?.value;return Math.max(1,+v||2)},
 get(k){if((SEM.c[k]||0)<SEM.max(k)){SEM.c[k]=(SEM.c[k]||0)+1;return Promise.resolve()}return new Promise(ok=>(SEM.q[k]=SEM.q[k]||[]).push(ok))},
 put(k){const Q=SEM.q[k]||[];if(Q.length&&(SEM.c[k]||0)<=SEM.max(k)){Q.shift()()}else SEM.c[k]=Math.max(0,(SEM.c[k]||0)-1)}};
/* v44.1: CLI가 '로그인 안 됨'(Not logged in · Please run /login)이면 다시 시도하지 않고, 칩을 '로그인 필요'로 바꾸고 로그인 창을 열지 물음 */
const NOLOGIN=/\[로그인 필요:|not logged in|please run \/login|login required|invalid api key|oauth token has expired|authentication_error|not authenticated/i;
function cliNoLogin(err,M){if(!NOLOGIN.test(err||''))return'';const k=(/\[로그인 필요:(\w+)\]/.exec(err)||[])[1]||String(M||'').split('-cli')[0];if(!CX.LAB[k])return'';ANEED[k]=1;delete AOK[k+'-cli'];if(CX.info)CX.show();return k}
let LOGQ=0;function loginOffer(k){if(Date.now()-LOGQ<60000)return;LOGQ=Date.now();msg(`${CX.LAB[k]||'AI'}에 로그인되어 있지 않습니다 — 업무 데스크 ⚙ 설정 → AI 에서 다시 연결해 주세요.`);setTimeout(async ()=>{if(await appConfirm(`${CX.LAB[k]||'AI'}에 로그인되어 있지 않습니다.\n\n업무 데스크 ⚙ 설정 → AI 를 열까요?`))deskAiOpen()},50)}/* M2: CLI 로그인은 업무 데스크가 맡음 */
async function llm0(content,role,raw,o={}){const n=role=='think'&&sep2()?2:1,M=o.model||(role=='think'?($('#model2').value||(n==1?$('#model').value:'')):$('#model').value);
 if(!M)throw new Error(n==2?'채점 모델을 고르세요(⚙ 설정 → AI 연결 → ✅ 채점).':'글자 읽기 모델을 고르세요(⚙ 설정 → AI 연결 → 📝 글자 읽기).');
 /* 출력 한도를 넉넉히 지정. 정상 응답(200)인데 비었거나 잘렸거나 JSON이 깨졌으면 한 번 더 시도 */
 let last='';
 for(let at=0;at<2;at++){if(AUTO&&agCapHit())throw agCapErr();/* 자동 진행 비용 상한 */const cl=isCl(n),mt=cl?16000*(at+1):(role=='think'?8192:4096)*(at+1),t0=Date.now(),useS=!cl&&!!o.schema&&!raw&&!NOSCHEMA[n];let r=null,d=null,err='',http=0;
  const B={model:M,temperature:o.temp??.1,max_tokens:mt,messages:[{role:'system',content:'요청한 JSON만 출력하세요.'},{role:'user',content}]};
  if(useS)B.response_format={type:'json_schema',json_schema:{name:o.schemaName||'result',schema:o.schema}};
  if(o.rz&&role=='think'&&rzVal()&&!NORZ[n])B.reasoning_effort=rzVal();
  if(cl)({r,d,http,err}=await clCall(n,M,content,o,mt,role));
  else try{r=await post(base(n)+'/chat/completions',{method:'POST',headers:hdr(n),body:JSON.stringify(B)});http=r.status;
   d=await r.json().catch(()=>null);const eo=(Array.isArray(d)?d[0]:d)?.error;/* Gemini는 오류를 [{error:…}] 배열로 보내기도 함 */
   if(!r.ok||eo){const em=typeof eo=='string'?eo:eo?.message||'';err=deskCx(n)&&em?em:/* 데스크 안에서는 데스크가 한 말 그대로(동의 전에 '결제를 확인하세요'가 앞에 붙던 것, 점검 115) */FATAL[http]?FATAL[http]+(em?' (서버: '+em.slice(0,120)+')':''):`HTTP ${http}${em?': '+em:''}`;if(http==401&&deskCx(n))err='프로그램(EvalAI)이 다시 켜져 연결 암호가 바뀌었습니다. 화면을 새로 고친 뒤(F5) 다시 하세요 — 자료는 그대로입니다.'}}catch(e){err=e.message||String(e)}
  {const lk=deskCx(n)&&cliNoLogin(err,M);if(lk){logCall({n,M,content,d,ms:Date.now()-t0,tries:r?._tries||0,status:http,err,fr:'',role});const e=new Error(`${CX.LAB[lk]}에 로그인되어 있지 않습니다. 업무 데스크 ⚙ 설정 → AI 에서 다시 연결하세요.`);e.fatal=true;loginOffer(lk);throw e}}
  if(Array.isArray(d))d=null;
  const ch=d?.choices?.[0],m=ch?.message||{},fr=String(ch?.finish_reason||'');let t=m.content;if(Array.isArray(t))t=t.map(x=>x?.text||'').join('');t=String(t??'');
  if(!t.trim()&&m.reasoning_content)t=String(m.reasoning_content);/* 일부 로컬 추론 모델은 답을 reasoning_content에만 넣음 */
  if(!err&&!t.trim())err=fr=='length'?`AI 응답이 출력 길이 제한${deskCx(n)?'':`(${mt}토큰)`}에 걸려 비었습니다.`:/* 업무 데스크 연결은 데스크가 정한 한도를 써서 숫자를 적지 않음 *//filter|safety|block/i.test(fr)?'AI가 안전 필터로 응답을 막았습니다(finish_reason='+fr+').':`AI가 빈 응답을 보냈습니다${fr?` (finish_reason=${fr})`:''}.`;
  logCall({n,M,content,d,ms:Date.now()-t0,tries:r?._tries||0,status:http,err,fr,role});
  if(err){last=err;
   if(FATAL[http]){const e=new Error(err);e.fatal=true;throw e}
   if(B.reasoning_effort&&http==400&&!o._rz){NORZ[n]=true;o._rz=1;at--;continue}/* 추론 강도 지정 거부 → 지정 없이 같은 시도 다시 */
   if(useS&&http==400&&at==0){NOSCHEMA[n]=true;continue}/* 스키마 지정 거부 → 지정 없이 다시 */
   if(at==0&&r?.ok&&(fr=='length'||!t.trim()&&!/filter|safety|block/i.test(fr)))continue;
   throw new Error(err+(at&&r?.ok?' (다시 시도해도 같음 — 모델을 바꾸거나 잠시 뒤 다시 해 보세요)':''))}
  if(num('delay')>0)await sleep(num('delay')*1000);
  if(raw)return rawTxt(t);
  try{return pj(t)}catch(e){last=e.message;if(at==0)continue;/* JSON 해석 실패: 한 번 더 */throw new Error(e.message+(fr=='length'?' — 응답이 길이 제한으로 잘렸습니다':''))}}
 throw new Error(last)}
/* 전사문 그대로 받기: <think>·코드블록·머리말 제거, 실수로 JSON이 오면 text만 */
function rawTxt(t){t=String(t||'').replace(/<think>[\s\S]*?<\/think>/g,'').trim();const f=t.match(/```[a-z]*\n?([\s\S]*?)```/i);if(f)t=f[1].trim();
 if(/^\{[\s\S]*"text"/.test(t)){try{return String(pj(t).text??'')}catch{}}return t.replace(/^전사(문)?\s*[:：]\s*/,'').trim()}
/* 응답에서 첫 번째 완전한 JSON만 안전하게 추출(앞뒤 설명·코드블록·<think> 무시) */
function pj(t){t=String(t||'').replace(/<think>[\s\S]*?<\/think>/g,'').replace(/```(?:json)?/gi,'').replace(/(?<!\\)\\(?=(?:frac|times|theta|text|tan|tau|tfrac|rightarrow|rho|right|neq|nabla|nu|beta|bar|binom|begin|boldsymbol)(?![a-zA-Z]))/g,'\\\\');let e=null;/* \frac 등이 JSON 이스케이프(\f \t \n \r \b)로 깨지지 않게 */
 for(let a=0;a<t.length;a++){if(t[a]!='{'&&t[a]!='[')continue;let dp=0,q=false,x=false;
  for(let i=a;i<t.length;i++){const c=t[i];if(q){if(x)x=false;else if(c=='\\')x=true;else if(c=='"')q=false}else if(c=='"')q=true;else if(c=='{'||c=='[')dp++;else if((c=='}'||c==']')&&--dp==0){try{const r=JSON.parse(t.slice(a,i+1));if(!Array.isArray(r)||typeof r[0]=='object')return r}catch(er){try{const r=JSON.parse(t.slice(a,i+1).replace(/(?<!\\)\\(?!["\\/bfnrtu])/g,'\\\\'));if(!Array.isArray(r)||typeof r[0]=='object')return r}catch{e=er}}break}}}
 throw new Error(t.trim()?'AI 응답을 JSON으로 읽지 못했습니다'+(e?' ('+e.message+')':'')+' / 응답 앞부분: '+t.slice(0,100):'AI 응답이 비어 있습니다')}
function setModel(v,id){const m=$('#'+(id||'model'));if(v&&![...m.options].some(o=>o.value==v))m.add(new Option((CLM.find(c=>c[0]==v)||[,v])[1],v),[...m.options].find(o=>o.value=='__custom')||null);m.value=v||''}
async function modelPick(id){const m=$('#'+id);if(m.value!=='__custom')return;const v=(await appPrompt('모델 ID를 입력하세요 (예: claude-opus-5-5)',PVK[id=='model'?1:2]=='cl'?'claude-':'')||'').trim();setModel(v||m.dataset.prev||'',id);cfgSave();setSum()}
async function listModels(n){const b=base(n),lm=$(n==2?'#prov2':'#prov').value=='lm';let L=null;
 if(($(n==2?'#prov2':'#prov').value)=='cl'){let ids=[],why='';/* 고정 목록 + 계정에서 쓸 수 있는 모델(/v1/models) */
  if($(n==2?'#key2':'#key').value.trim()){try{const r=await fetch(b+'/models?limit=100',{headers:hdr(n)}),d=await r.json();if(!r.ok)why=d?.error?.message||('HTTP '+r.status);else ids=(d.data||[]).map(m=>m.id)}catch(e){why=e.message}}else why='API 키 없음';
  const L2=[...CLM.map(([id,lb])=>({id,lb,vis:true})),...ids.filter(i=>/^claude/.test(i)&&!CLM.some(c=>c[0]==i)).map(id=>({id,vis:true}))];
  if(why&&$(n==2?'#key2':'#key').value.trim())msg('Claude 모델 목록을 계정에서 확인하지 못해 기본 목록을 보여 줍니다('+why.slice(0,80)+')');
  return{L:L2,o:L2.map(x=>`<option value="${esc(x.id)}">${esc(x.lb||x.id)}</option>`).join('')+'<option value="__custom">✏ 모델 ID 직접 입력…</option>'}}
 if(lm){try{const d=await(await fetch(b.replace(/\/v1$/,'')+'/api/v0/models')).json();if(Array.isArray(d.data))L=d.data.filter(m=>m.type!='embeddings').map(m=>({id:m.id,vis:m.type=='vlm',on:m.state=='loaded'}))}catch{}}
 if(!L){const d=await(await fetch(b+'/models',{headers:hdr(n)})).json();if(d.error)throw new Error(d.error.message||'목록 오류');L=(d.data||d.models||[]).map(m=>({id:String(m.id||m.name).replace('models/','')}))}
 L=L.filter(x=>!/embed|tts|imagen|veo|aqa|audio|live|robotics/i.test(x.id));if(L.some(x=>/^gemini-cli\//.test(x.id)))for(const g of GEM3)if(!L.some(x=>x.id==g))L.push({id:g});const gen=x=>/-image/i.test(x.id)?1:0;
 L.sort((a,b)=>gen(a)-gen(b)||(b.on?1:0)-(a.on?1:0)||(b.vis?1:0)-(a.vis?1:0)||a.id.localeCompare(b.id));
 return{L,o:L.map(x=>`<option value="${esc(x.id)}">${x.on?'● ':''}${esc(x.id)}${x.vis?' 👁':''}${gen(x)?' (이미지 생성용·비추천)':''}${GEM3.includes(x.id)?' (미리보기 — Gemini CLI에서 Preview features 켜기)':''}</option>`).join('')+'<option value="__custom">✏ 모델 ID 직접 입력…</option>'}}
const connErr=(e,manual,n)=>{msg(`모델 목록 불러오기 실패(${n==2?'② 채점':'AI'} 연결): 서버 주소·API Key를 확인하세요.`);if(manual)appAlert('서버 연결 실패: '+e.message+'\nLM Studio: 서버 시작·CORS 허용을 확인하세요.\nOllama: OLLAMA_ORIGINS=* 로 실행하세요.\nGemini: API Key를 확인하세요.')};
async function models(manual){const cur=$('#model').value,cur2=$('#model2').value;
 try{const{L,o}=await listModels(1);$('#model').innerHTML=o;
  const pick=L.find(x=>x.id==cur)?cur:(L.find(x=>x.on&&x.vis)||L.find(x=>x.vis)||L.find(x=>x.on)||L[0])?.id;setModel(pick);
  if(!sep2()){$('#model2').innerHTML='<option value="">(글자 읽기 모델과 같게)</option>'+o;setModel(L.find(x=>x.id==cur2)?cur2:'','model2')}
  niceSel('model');niceSel('model2');cfgSave();msg(`AI 연결: 모델 ${L.length}개 확인${L.some(x=>x.vis)?' (👁 = 이미지 인식 가능, ● = 로드됨)':''}`);if(sep2())models2()}
 catch(e){if(cur)setModel(cur);if(cur2)setModel(cur2,'model2');connErr(e,manual,1)}}
async function models2(manual){if(!sep2())return models(manual);const cur2=$('#model2').value;
 try{const{L,o}=await listModels(2);$('#model2').innerHTML='<option value="">(채점 모델 선택)</option>'+o;niceSel('model2');setModel(L.find(x=>x.id==cur2)?cur2:(L.find(x=>x.on)||L[0])?.id||'','model2');cfgSave();msg(`② 채점 연결: 모델 ${L.length}개 확인`)}
 catch(e){if(cur2)setModel(cur2,'model2');connErr(e,manual,2)}}

/* 상태 표시 */
const msg=t=>$('#msg').textContent=t;
let PS={t:0,d:0,at:0};
function setProg(d,t){$('#pbar').style.width=t?(100*d/t)+'%':'0';if(!t||d<PS.d||t!==PS.t)PS={t,d,at:Date.now()};let eta='';
 if(t&&busy&&d>PS.d){const r=(d-PS.d)/((Date.now()-PS.at)/1000),sec=(t-d)/r;if(isFinite(sec)&&d<t)eta=sec>=90?` · 약 ${Math.round(sec/60)}분 남음`:` · 약 ${Math.max(1,Math.round(sec))}초 남음`}
 $('#pstat').textContent=t?`${d} / ${t}${eta}`:''}
async function go(f,el,lab){if(busy){await appAlert(`다른 작업(${RUN.lab||'작업'})이 진행 중입니다. 오른쪽 아래 실행 중 창에서 중지한 뒤 다시 시도하세요.`);if(el)el.value='';return}
 busy=true;stop=false;document.body.classList.add('busy');RUN.begin(lab||(typeof agentRun!='undefined'&&f===agentRun?'🤖 자동 진행 (영역·전사·채점)':''),el);let ok=true;
 try{await f()}catch(e){ok=false;msg('오류: '+e.message);RUN.end(false);await appAlert('오류: '+e.message)}finally{busy=false;document.body.classList.remove('busy');if(el)el.value='';if(ok)RUN.end(true);render(true);save();if(typeof RECROP!='undefined'&&RECROP)setTimeout(recropAll,0)}}
/* ===== v27 ⏳ 실행 중 창: 오래 걸리는 작업(go로 실행하는 모든 작업)과 AI 요청이 진행되는 동안 오른쪽 아래에 작업 이름·지금 하는 일·진행률·경과 시간·중지 단추를 띄움.
   popover(맨 위 층)라 설정·편집 창 위에도 보임. 0.6초 안에 끝나는 일은 띄우지 않음. 작업 이름 = 방금 누른 단추 글자(go 세 번째 인자로 지정 가능) */
var RUN={lab:'',last:'',t0:0,A:{},on:0,min:false,tm:null,dlg:0,done:null,
 click(e){const b=e.target?.closest?.('button,label.btn,summary.btn,[role=button]');if(b&&!b.closest('#runp')){RUN.last=(b.textContent||'').replace(/\s+/g,' ').trim().slice(0,48);RUN.lt=Date.now()}},
 W:{},
 wsum(){const now=Date.now(),L=Object.entries(RUN.W).map(([p,w])=>[p,w.ms+(w.s?now-w.s:0),w.n]).filter(x=>x[1]>=1000).sort((a,b)=>b[1]-a[1]),f=ms=>{const s=Math.round(ms/1000);return`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`};return L.map(([p,ms,n])=>`${p} ${f(ms)} (${n}건)`).join(' · ')},
 begin(lab,el){RUN.W={};const fl=el?.closest?.('label')?.textContent?.replace(/\s+/g,' ').trim().slice(0,48);RUN.lab=lab||fl||(Date.now()-(RUN.lt||0)<5000?RUN.last:'')||'작업';RUN.last='';RUN.t0=Date.now();RUN.done=null;RUN.kick()},
 end(ok){RUN.done={ok,at:Date.now()};const ws=RUN.wsum();if(ws)setTimeout(()=>{if(!busy)msg(($('#msg').textContent||'').replace(/ · ⏱.*$/,'')+' · ⏱ '+ws)},50);RUN.kick()},
 ai(p,d){{const w=RUN.W[p]=RUN.W[p]||{ms:0,n:0,s:0},a0=RUN.A[p]||0,now=Date.now();if(d>0){w.n++;if(!a0)w.s=now}else if(a0+d<=0&&w.s){w.ms+=now-w.s;w.s=0}}RUN.A[p]=(RUN.A[p]||0)+d;if(RUN.A[p]<=0)delete RUN.A[p];if(d>0&&!busy&&!RUN.t0x)RUN.t0x=Date.now();if(!Object.keys(RUN.A).length)RUN.t0x=0;RUN.kick()},
 active(){return busy||Object.keys(RUN.A).length>0},
 kick(){if(!RUN.tm)RUN.tm=setInterval(RUN.tick,500);RUN.tick()},
 el(){let e=document.getElementById('runp');if(!e){e=document.createElement('div');e.id='runp';e.setAttribute('popover','manual');e.setAttribute('role','status');e.setAttribute('aria-live','polite');document.body.appendChild(e)}return e},
 tick(){const e=RUN.el(),act=RUN.active(),t0=busy?RUN.t0:RUN.t0x,now=Date.now(),D=RUN.done;
  if(!act){if(D&&now-D.at<1800&&now-RUN.t0>600){RUN.draw(e,true)}else{RUN.hide(e);clearInterval(RUN.tm);RUN.tm=null}return}
  if(now-t0<600)return;RUN.draw(e,false)},
 hide(e){try{if(e.matches(':popover-open'))e.hidePopover()}catch{}e.hidden=true},
 draw(e,fin){const now=Date.now(),t0=busy?RUN.t0:RUN.t0x||now,s=Math.max(0,Math.round((now-t0)/1000)),el=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
  const A=Object.entries(RUN.A),lab=busy?RUN.lab:A.length?A.map(([p])=>p).join(' · '):RUN.lab,m=($('#msg')?.textContent||'').trim(),pw=$('#pbar')?.style.width||'0',ps=($('#pstat')?.textContent||'').trim();
  const nd=document.querySelectorAll('dialog[open]').length;e.hidden=false;
  try{if(!e.matches(':popover-open')||nd!==RUN.dlg){if(e.matches(':popover-open'))e.hidePopover();e.showPopover()}}catch{}RUN.dlg=nd;/* 나중에 연 창보다 위로 */
  if(fin){const ok=RUN.done?.ok;e.className='runp fin';const ws=RUN.wsum();e.innerHTML=`<b>${ok?'✔ 끝났습니다':'⚠ 오류로 멈췄습니다'}</b> <span>${esc(RUN.lab)}</span>${ws?`<small>⏱ ${esc(ws)}</small>`:''}`;return}
  if(RUN.min){e.className='runp mini';e.innerHTML=`<button class="runx" onclick="RUN.min=false;RUN.tick()" title="펼치기">⏳ 실행 중 · ${esc(lab).slice(0,24)} · ${el}${ps?' · '+esc(ps.split(' · ')[0]):''}</button>`;return}
  e.className='runp';e.innerHTML=`<div class="runh"><b>⏳ 실행 중</b><span>${el}</span><button class="runx" onclick="RUN.min=true;RUN.tick()" title="작게 접기">–</button></div>
   <div class="runt">${esc(lab)}</div>${m&&busy?`<div class="runm">${esc(m).slice(0,160)}</div>`:''}
   ${busy&&pw!=='0'&&pw!=='0%'?`<div class="runb"><i style="width:${pw}"></i></div><small>${esc(ps)}</small>`:''}
   ${A.length?`<small>🤖 AI 요청 ${A.reduce((a,[,n])=>a+n,0)}건 진행 중: ${A.map(([p,n])=>esc(p)+(n>1?' '+n+'건':'')).join(', ')}</small>`:''}${RUN.wsum()?`<small class="runw" title="단계별로 AI 요청이 돌던 시간(동시에 돌면 겹쳐 셈)">⏱ ${esc(RUN.wsum())}</small>`:''}
   ${busy?`<div class="runa"><small>끝난 것은 그대로 저장됩니다</small><button class="btn red sm" onclick="stop=true;this.disabled=true;this.textContent='멈추는 중…'"${stop?' disabled':''}>${stop?'멈추는 중…':'■ 중지'}</button></div>`:''}`}};
document.addEventListener('click',RUN.click,true);

/* 파일 → 이미지 */
async function toImgs(f,scale,max,pre='',asBlob){
 if(f.type.startsWith('image/'))return asBlob?[f]:[await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(new Error('이미지 읽기 실패'));r.readAsDataURL(f)})];
 if(!window.pdfjsLib)throw new Error('PDF.js 로드 실패(인터넷 연결 확인)');
 const p=await pdfOpen(await f.arrayBuffer()),o=[];
 const N=Math.min(p.numPages,max||999);
 for(let i=1;i<=N;i++){msg(`${pre}${f.name} ${i}/${p.numPages}쪽 변환`);setProg(i,N);const g=await p.getPage(i),v=g.getViewport({scale}),c=document.createElement('canvas');c.width=v.width;c.height=v.height;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);await g.render({canvasContext:x,viewport:v}).promise;o.push(asBlob?await toBlob(c):c.toDataURL('image/jpeg',.92));
  g.cleanup();c.width=c.height=0}/* 큰 캔버스 메모리를 바로 돌려줌(여러 쪽 PDF에서 브라우저가 멈추지 않게) */
 await p.destroy();setProg(0,0);return o}
const load=u=>new Promise((r,no)=>{const i=new Image();i.onload=()=>r(i);i.onerror=()=>no(new Error('이미지 로드 실패'));i.src=u});

/* ① 문제·평가기준 */
const nid=x=>String(x).replace(/서술형|문항|번|\s/g,'');
async function pdfText(f){if(!window.pdfjsLib||!/\.pdf$/i.test(f.name))return'';let o='';const p=await pdfOpen(await f.arrayBuffer());
 for(let i=1;i<=Math.min(p.numPages,15);i++){const t=await(await p.getPage(i)).getTextContent();o+=t.items.map(x=>x.str+(x.hasEOL?'\n':'')).join('')+'\n'}return o}
/* 【서술형N】 / 1) … (4점) 형식의 시험지는 AI 없이 직접 문항·배점 추출 */
function parseExam(t){t=t.replace(/\s+/g,' ');const hs=[...t.matchAll(/【\s*서술형\s*(\d+)\s*】/g)],out=[];
 hs.forEach((h,i)=>{const sec=t.slice(h.index+h[0].length,i+1<hs.length?hs[i+1].index:undefined),subs=[...sec.matchAll(/(?:^|\s)(\d)\)\s([\s\S]*?)\((\d+(?:\.\d+)?)\s*점\)/g)];
  if(subs.length)subs.forEach(m=>out.push({id:h[1]+'-'+m[1],pts:+m[3],text:m[2].trim().slice(0,150),crit:'',kw:''}));
  else{const m=sec.match(/\((\d+(?:\.\d+)?)\s*점\)/);out.push({id:h[1],pts:m?+m[1]:0,text:sec.trim().slice(0,150),crit:'',kw:''})}});
 return out.filter((q,i)=>out.findIndex(x=>x.id==q.id)==i).sort((a,b)=>a.id.localeCompare(b.id,'ko',{numeric:true}))}
function norm(d){const a=Array.isArray(d)?d:(d.questions||d.items||d['문항']||Object.values(d).find(Array.isArray)||[]),j=v=>[].concat(v??[]).join('\n');
 return a.filter(q=>q&&typeof q=='object').map((q,i)=>({id:nid(q.id??q['번호']??q.no??i+1),pts:+(q.pts??q['배점']??q.points)||0,text:j(q.text??q['문제']),ans:j(q.ans??q['모범답안']),sim:j(q.sim??q['유사답안']),crit:j(q.crit??q['채점기준']??q.criteria),kw:[].concat(q.kw??q['핵심키워드']??q.keywords??[]).join(', '),type:(t=>/math|수식/i.test(t)?'math':/fig|그림|그래프/i.test(t)?'fig':/rubric|루브릭|수행/i.test(t)||rubNorm(q.rub??q['루브릭']).length?'rubric':'text')(String(q.type??q['유형']??'')),...(rubNorm(q.rub??q['루브릭']).length?{rub:rubNorm(q.rub??q['루브릭'])}:{})})).map(q=>q.type=='rubric'&&q.rub&&!(q.pts>0)?{...q,pts:rubMax(q)}:q)}
/* 채점기준표 양식(모범답안 / 유사답안 / 채점 기준 및 채점시 고려사항(부분정답) / 배점)은 AI 없이 칸별로 읽음 */
function parseRubric(t){t=t.replace(/\s+/g,' ');const ix=[...t.matchAll(/모\s*범\s*답\s*안/g)];if(!ix.length)return[];
 const idRe=/(?:^|\s)(?:서술형\s*)?(\d+(?:-\d+)?)\s*번?\s*$/,ids=[];let m0=t.slice(0,ix[0].index).match(idRe);ids[0]=m0?m0[1]:'';
 const out=ix.map((m,k)=>{let b=t.slice(m.index+m[0].length,k+1<ix.length?ix[k+1].index:t.length),pts=0;
  const pm=b.match(/(?:^|\s)(\d{1,2}(?:\.\d+)?)(?=\s|$)/);if(pm){pts=+pm[1];b=b.slice(0,pm.index)+' '+b.slice(pm.index+pm[0].length)}/* 병합된 배점 칸: 블록 안의 첫 단독 숫자 */
  if(k+1<ix.length){const n=b.match(idRe);if(n){ids[k+1]=n[1];b=b.slice(0,n.index)}}/* 끝에 붙은 다음 문항 번호 */
  const iS=b.search(/유\s*사\s*답\s*안/),cm=b.match(/채\s*점\s*기\s*준(?:\s*및\s*채\s*점\s*시?\s*고\s*려\s*사\s*항)?\s*(?:\(\s*부\s*분\s*정\s*답\s*\))?/),iC=cm?cm.index:-1;
  const e1=[iS,iC].filter(x=>x>=0).reduce((a,x)=>Math.min(a,x),b.length);
  return{pts,ans:b.slice(0,e1).trim(),sim:iS>=0?b.slice(iS,iC>iS?iC:b.length).replace(/^유\s*사\s*답\s*안/,'').trim():'',crit:iC>=0?b.slice(iC+cm[0].length).trim():''}});
 return out.map((q,k)=>({id:ids[k]||String(k+1),idOk:!!ids[k],text:'',kw:'',...q})).filter(q=>q.ans)}
async function upRubric(f){
 msg('문제·평가기준 분석 중…');let why='',note='';
 const isTxt=/\.(txt|md|json)$/i.test(f.name),txt=await docText(f),has=txt.trim().length>80;/* v25: 한글(.hwp·.hwpx)도 */
 let qs=[];if(/\.json$/i.test(f.name)){try{qs=norm(JSON.parse(txt))}catch{}}
 if(!qs.length&&has)qs=parseExam(txt);const hasCrit=/채점\s*기준|평가\s*기준|모범\s*답안|예시\s*답안/.test(txt);
 const tbl=has?parseRubric(txt):[];
 if(tbl.length){const base=qs.length?qs:clone(S.qs),fill=(q,r)=>Object.assign(q,{ans:r.ans,sim:r.sim,crit:r.crit,pts:r.pts||q.pts});
  if(base.length&&tbl.every(r=>r.idOk&&base.some(q=>q.id==r.id))){tbl.forEach(r=>fill(base.find(q=>q.id==r.id),r));qs=base;note+=`채점기준표 ${tbl.length}문항을 문항 번호에 맞춰 채웠습니다.\n`}
  else if(base.length===tbl.length){base.forEach((q,i)=>fill(q,tbl[i]));qs=base;note+=`채점기준표 ${tbl.length}문항을 문항 순서대로 채웠습니다. 번호·배점이 맞는지 확인하세요.\n`}
  else if(!base.length){qs=tbl.map(({idOk,...q})=>q);note+=`채점기준표에서 ${tbl.length}문항을 읽었습니다.${tbl.some(r=>!r.idOk)?' 문항 번호를 찾지 못한 칸은 1, 2, 3…으로 매겼으니 고쳐 주세요.':''}\n`}
  else note+=`채점기준표 칸 수(${tbl.length})와 문항 수(${base.length})가 달라 AI로 읽었습니다.\n`}
 if(!qs.length||(hasCrit&&!qs.some(q=>q.crit||q.ans))){
  try{const c=[{type:'text',text:'문제지/평가기준표에서 서술형 문항을 모두 추출해 JSON만 출력. 소문항은 "2-1"처럼 문항번호를 쓰세요: {"questions":[{"id":"문항번호","pts":배점숫자,"text":"문제 요약","ans":"모범답안","sim":"유사답안 인정 기준","crit":"채점 기준·고려사항(부분점수, 없으면 빈 문자열)","kw":["핵심키워드"],"type":"text(일반 서술)|math(수식·계산)|fig(그림·그래프)|rubric(수행평가 루브릭)","rub":[{"name":"평가 요소","lv":[{"n":"상","pts":점수,"d":"이 수준의 기준"}]}]}]}\n수행평가 채점기준표(평가 요소 × 수준(상·중·하 등) × 점수 표)이면 type을 rubric으로 하고 rub에 평가 요소마다 수준·점수·기준을 그대로 옮기세요(서술형이면 rub는 빼세요).\n수식은 $...$ 안에 LaTeX로 쓰세요(JSON 문자열에서는 역슬래시를 \\\\로). 채점기준표가 [모범답안 / 유사답안 / 채점 기준 및 채점시 고려사항(부분정답) / 배점] 표라면 각 칸을 ans / sim / crit / pts에 그대로 옮기세요(①② 같은 번호 유지).'+(has?'\n\n[문서 텍스트]\n'+txt.slice(0,12000):'')}];
   if(!has&&!HWPT.isHwp(f))(await toImgs(f,1.6,6)).forEach(u=>c.push(img(u)));
   const l=norm(await llm(c,has?'think':'ocr'));
   if(!l.length)throw new Error('AI가 문항을 반환하지 않았습니다.');
   if(qs.length)qs.forEach(q=>{const m=l.find(x=>x.id==q.id);if(m){q.crit=m.crit;q.kw=m.kw;q.ans=m.ans;q.sim=m.sim;if(m.rub){q.rub=m.rub;q.type='rubric';if(!(q.pts>0))q.pts=rubMax(m)}}});else qs=l}
  catch(e){why=e.message}}
 if(!qs.length)throw new Error('문항을 찾지 못했습니다.'+(why?'\n'+why:'')+'\n(문서에 【서술형1】, 1) … (4점) 형식이 있으면 AI 없이도 읽을 수 있습니다.)');
 if(why)note+=`AI 응답을 쓰지 못해 문서에서 직접 읽었습니다(${why.slice(0,80)}).\n`;
 if(!qs.some(q=>q.crit||q.ans||!onlyMode(q))&&!S.qs.some(o=>qs.some(q=>q.id===o.id)&&(o.crit||o.ans||!onlyMode(o))))note+='문서에 채점기준이 없어 비워 두었습니다. 편집 창의 "AI 채점기준 제안"으로 채우세요.\n';
 if(S.kind=='perf'){let cv=0;for(const q of qs)if(q.type!='rubric'){cv++;q.type='rubric';if(String((q.text||'')+(q.ans||'')).trim()){q.hasQ=true;q.qtext=q.qtext||q.text}if(!(q.rub||[]).length)q.rub=[rubNewEl()]}else if(q.hasQ==null)q.hasQ=!!String(q.ans||'').trim();
  if(cv)note+=`수행평가이므로 읽어 온 문항 ${cv}개를 루브릭 문항으로 바꿨습니다. 문제·모범답안은 "문제지 있음" 칸에 넣었으니, 평가 요소·수준을 채우세요.\n`}
 const M=mergeQs(qs);if(M.kept)note+=`기존 문항 ${M.kept}개는 번호가 같아 태그 판정 규칙·교사 수정 사례·API 압축본 등을 그대로 유지하고, 새 문서에 비어 있는 칸은 기존 내용을 남겼습니다.\n`;if(M.lost.length)note+=`기존 문항 ${M.lost.join(', ')}번은 새 문서에 없어 목록에서 빠집니다(저장 전 '닫기'로 취소할 수 있습니다).\n`;
 msg(`문항 ${qs.length}개를 읽었습니다. 확인 후 저장을 눌러야 반영됩니다.`);edOpen(M.out);if(note)setTimeout(()=>appAlert(note),50)}
/* 다시 올린 문서를 기존 문항과 번호로 맞춤: 문서에서 읽은 칸만 바꾸고, 태그 규칙(rules)·수정 사례(learn)·압축본(mini)·앵커 등 나머지는 유지 */
function mergeQs(nq){const old=new Map(S.qs.map(q=>[q.id,q]));let kept=0;
 const out=nq.map(q=>{const o=old.get(q.id);if(!o)return{...q,_oid:null};kept++;const m={...clone(o),...q,_oid:o.id};
  for(const k of['text','ans','sim','crit','kw'])if(!String(q[k]??'').trim()&&String(o[k]??'').trim())m[k]=o[k];if(!(+q.pts>0)&&+o.pts>0)m.pts=o.pts;if((!q.type||q.type=='text')&&o.type)m.type=o.type;return m});
 return{out,kept,lost:S.qs.filter(o=>!nq.some(q=>q.id===o.id)).map(o=>o.id)}}

/* ② 답안지 */
function rng(t,n){const o=new Set();for(const m of String(t).matchAll(/(\d+)\s*(?:[-~–]\s*(\d+))?/g))for(let i=+m[1];i<=+(m[2]||m[1])&&i<=n;i++)o.add(i);return o}
/* 파일 하나씩 변환 → 바로 등록·저장 (학급 메뉴가 파일마다 즉시 생기고, 메모리를 적게 씀) */
async function upPages(fs){if(multiUp())return upPagesMulti(fs);const sc=+$('#scale').value||2,base=f=>f.name.replace(/\.[^.]+$/,'');let n=0,oneCls=null;const C=[],SK=[],P0=S.pages.length;
 for(const[k,f]of fs.entries()){if(stop){msg('업로드를 중지했습니다(앞의 파일은 등록됨).');break}
  const pre=fs.length>1?`[파일 ${k+1}/${fs.length}] `:'',im=await toImgs(f,sc,0,pre,true);let cls=clsGuess(f)||base(f);/* '1학년 1반 중화 반응 스캔.pdf' → '1-1반'(점검 63·65: 파일 이름 통째가 학급 이름이 됐음) */
  if(im.length==1&&(clsGuess(f)||S.kind=='perf'))cls=clsGuess(f)||(oneCls=oneCls??(S.cur||'1반'));
  else if(im.length==1){if(oneCls===null){const d=S.cur||(fs.length==1?base(f):'학급'+(classes().length+1)),a=await appPrompt('한 장짜리 파일(학생별 이미지·PDF)을 넣을 학급 이름\n(여러 쪽짜리 PDF는 파일 이름이 학급 이름이 됩니다)',d);
    if(a===null){msg('나머지 업로드를 취소했습니다(앞의 파일은 등록됨).');break}oneCls=a.trim()||d}cls=oneCls}
  const sk=rng(S.kind=='perf'?'':$('#skip').value,im.length);/* 수행평가는 1쪽·끝쪽 등 '제외할 쪽'을 쓰지 않음 */if(!C.includes(cls))C.push(cls);
  for(let i=0;i<im.length;i++){msg(`${pre}${f.name} ${i+1}/${im.length}쪽 등록`);const b=await storeBlob(im[i]),o=await load(b.url),p={file:f.name,cls,idx:i+1,n:im.length,img:b.url,imgId:b.id,w:o.width,h:o.height,skip:im.length>1&&sk.has(i+1),layout:null,res:{}};S.pages.push(p);n++;if(p.skip)SK.push(`${f.name} ${i+1}쪽`);if(!p.skip&&layout(p))await crop(p)}
  im.length=0;render();await save()}
 /* 빈 쪽 찾기: 학급 PDF는 파일마다, 낱장 이미지는 학급마다 올린 순서로(한 쪽 답안지를 양면 스캔하면 2쪽마다 빈 뒷면) */
 let BK=0;if(bkOn()){const st=new Map();for(const p of S.pages.slice(P0)){if(p.skip)continue;const k=p.n>1?'f'+p.file:'c'+p.cls;if(!st.has(k))st.set(k,[]);st.get(k).push(p)}let c=0;
  for(const A of st.values()){const ink=[];for(const p of A){if(++c%5==0)msg(`빈 쪽 찾는 중… ${c}쪽`);ink.push(await inkOf(p.img))}const{R}=bkPick(ink,1,'seq');
   for(const[k,why]of R){if(pfOn()&&why=='blank')continue;/* 수행평가 양식이 있으면 학생이 비워 둔 쪽을 빼지 않음(쪽 밀림 방지) — 양면 스캔 뒷면만 */const p=A[k];p.skip=true;p.blank={ink:ink[k],why};p.grp=1;p.res={};BK++}}if(BK)await save()}
 if(C.length)S.cur=C.length==1?C[0]:'';render();
 if(BK)setTimeout(async ()=>{await appAlert(`🧻 빈 쪽 ${BK}쪽을 뺐습니다(양면 스캔 뒷면 등). 필기가 흐린 쪽이 빠졌을 수 있으니 📑 쪽 묶음 확인에서 "빈 쪽으로 제거됨"을 보고, 필요하면 "포함"을 누르세요.`);PGW=false;pgOpen()},60);
 if(SK.length)setTimeout(()=>appAlert(`설정의 "제외할 쪽"(${$('#skip').value})에 따라 ${SK.length}쪽을 제외했습니다:\n${SK.slice(0,12).join('\n')}${SK.length>12?'\n…':''}\n\n표지가 아니라 학생 답안이면 3단계 "쪽 선택(제외)…"에서 체크를 풀어 포함하세요.`),50);
 if(n)msg(`답안지 ${n}쪽을 올렸습니다 (학급: ${C.join(', ')}${SK.length?` · 제외 ${SK.length}쪽`:''}). `+(Object.keys(S.tpl).length?'공통 템플릿으로 바로 캡처했습니다.':'③ 답안 영역 편집에서 템플릿을 만들거나, ④ 실행 시 AI가 영역을 찾습니다.'))}
