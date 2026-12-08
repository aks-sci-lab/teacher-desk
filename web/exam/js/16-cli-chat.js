/* ===== CLI 중계(v15): 앱 AI 요청을 이 컴퓨터의 Claude Code·Gemini CLI로 — ai-cli-bridge.js ===== */

/* ===== CLI 중계 v17: [🔗 Claude CLI 연결] 한 번 → evalai-cli:// 주소(브라우저가 '열기'를 물음) → 설치된 중계가 켜지고 이 앱을 허락 → 앱이 암호를 받아 연결 =====
   처음 한 번은 설치 프로그램(EvalAI-CLI-Setup.exe)을 실행해야 함: 웹 페이지는 보안상 컴퓨터에 프로그램을 설치·실행할 수 없음.
   설치 뒤에는 Windows 로그인 때 자동으로 켜지고, 꺼져 있어도 이 버튼이 주소로 켭니다. */

/* ===== v34: 쉬운 업데이트 — 판 표시, [업데이트 확인], 새 화면은 새로 고침만으로, 새 프로그램(exe)은 [지금 업데이트] 한 번(받기·서명 지문 확인·바꾸기·다시 켜기를 프로그램이 함) ===== */
var UPU={st:null,busy:false,
 cur(){return(document.querySelector('meta[name=evalai-ver]')||{}).content||'?'},
 async api(m,p){const E=window.EVALAI_DESKTOP;const r=await fetch(p,{method:m,headers:{Authorization:'Bearer '+E.token}});if(!r.ok)throw Object.assign(new Error('HTTP '+r.status),{status:r.status});return r.json()},
 badge(){let b=$('#upubadge');if(!b){b=document.createElement('div');b.id='upubadge';document.body.appendChild(b)}const E=window.EVALAI_DESKTOP,s=UPU.st;
  b.innerHTML=`<span>앱 v${esc(UPU.cur())}${E?' · 프로그램 v'+esc(E.ver):''}</span>`+(E?`<button onclick="UPU.check(true)" ${UPU.busy?'disabled':''}>${UPU.busy?'확인 중…':'업데이트 확인'}</button>`:'')},
 bar(html){let d=$('#upubar');if(!html){d&&d.remove();return}if(!d){d=document.createElement('div');d.id='upubar';d.className='deskupd';document.body.prepend(d)}d.innerHTML=html},
 show(manual){const s=UPU.st,E=window.EVALAI_DESKTOP;if(!s)return;
  if(/^(download|verify|install|restart)$/.test(s.step)){UPU.bar(`⏳ 프로그램 업데이트: ${esc(s.msg)}`);return}
  const parts=[];
  if(s.exeAvail)parts.push(`새 프로그램 <b>v${esc(s.latestExe)}</b>이 있습니다${s.must?' (꼭 필요한 업데이트)':''}. `+(s.auto?`<button onclick="UPU.exe()">지금 업데이트</button> <small>1분쯤 걸리고 저절로 다시 켜집니다</small>`:`<a href="${esc(s.url||E.exeUrl||'')}" target="_blank" rel="noopener">받으러 가기</a>`));
  else if(s.latestApp&&UPU.gt(s.latestApp,UPU.cur())&&UPU.gt(s.app,UPU.cur()))parts.push(`새 앱 화면 <b>v${esc(s.app)}</b>을 받아 두었습니다. <button onclick="UPU.reload()">지금 적용</button> <small>(화면만 새로 고침, 자료는 그대로)</small>`);
  if(s.step==='fail')parts.push(`<span class="warnl">${esc(s.msg)}</span>`);
  if(parts.length)UPU.bar(parts.join('<br>')+` <button onclick="UPU.bar('')">닫기</button>`);
  else{UPU.bar('');if(manual)msg(`최신입니다 — 앱 v${UPU.cur()} · 프로그램 v${E.ver}`)}},
 gt(a,b){const x=String(a).split('.').map(Number),y=String(b).split('.').map(Number);for(let i=0;i<Math.max(x.length,y.length);i++){if((x[i]||0)!==(y[i]||0))return(x[i]||0)>(y[i]||0)}return false},
 async check(manual){const E=window.EVALAI_DESKTOP;if(!E||UPU.busy)return;UPU.busy=true;UPU.badge();
  try{UPU.st=await UPU.api('POST','/update/check');UPU.show(manual)}
  catch(e){/* 예전 프로그램(v24 이하)에는 업데이트 창구가 없음 → 예전 안내 */if(e.status===404&&E.exeNew)UPU.bar(`새 데스크톱 프로그램(v${esc(E.exeNew)})이 있습니다. 이번 한 번만 직접 받아 주세요(다음부터는 앱에서 [지금 업데이트]로 됩니다). <a href="${esc(E.exeUrl)}" target="_blank" rel="noopener">받으러 가기</a> <button onclick="UPU.bar('')">닫기</button>`);else if(manual)msg('업데이트를 확인하지 못했습니다: '+e.message)}
  finally{UPU.busy=false;UPU.badge()}},
 reload(){if(typeof busy!=='undefined'&&busy&&!confirm('작업이 진행 중입니다. 그래도 새로 고칠까요?'))return;location.reload()},
 async exe(){if(!confirm('새 프로그램으로 업데이트할까요?\n\n받기 → 서명 지문 확인 → 바꾸기 → 다시 켜기를 프로그램이 저절로 합니다(1분쯤). 그동안 AI 요청은 잠시 멈춥니다. 자료는 그대로입니다.'))return;
  try{UPU.st=await UPU.api('POST','/update/exe');UPU.show()}catch(e){UPU.bar(`<span class="warnl">업데이트를 시작하지 못했습니다: ${esc(e.message)}</span> <button onclick="UPU.bar('')">닫기</button>`);return}
  const t0=Date.now();while(Date.now()-t0<300000){await sleep(1500);let r=null;try{r=await fetch('/update/status',{headers:{Authorization:'Bearer '+EVALAI_DESKTOP.token},signal:AbortSignal.timeout(3000)})}catch{}
   if(r&&r.ok){UPU.st=await r.json();UPU.show();if(UPU.st.step==='fail'||UPU.st.step==='none')return;continue}
   /* 새 프로그램이 켜지면 암호가 바뀌어 401 → 화면을 새로 받음 */
   if(r&&r.status===401){location.reload();return}
   UPU.bar('⏳ 새 프로그램이 켜지기를 기다리는 중…')}
  UPU.bar(`<span class="warnl">새 프로그램이 켜지지 않았습니다. EvalAI.exe를 다시 실행해 주세요.</span>`)},
 start(){UPU.badge();if(!window.EVALAI_DESKTOP)return;UPU.check(false);clearInterval(UPU.it);UPU.it=setInterval(()=>UPU.check(false),3600e3)}
};
document.addEventListener('DOMContentLoaded',()=>{if(!window.EVALAI_DESKTOP)UPU.badge()});
var CX={info:null,busy:false,err:'',stage:'',miss:false,
 root(){const u=$('#prov').value=='cx'&&$('#url').value.trim()?$('#url').value.trim():PD.cx[0];return u.replace(/\/+$/,'').replace(/\/v1$/,'')},
 key(){return($('#prov').value=='cx'?$('#key').value.trim():'')||kGet('cx')},
 async probe(){try{const k=CX.key(),r=await fetch(CX.root()+'/',{headers:k?{Authorization:'Bearer '+k}:{},signal:AbortSignal.timeout(1500)});const d=await r.json();CX.info=d?.app==='eval-ai-cli-bridge'?d:null}catch{CX.info=null}if(CX.info)CX.miss=false;CX.show();return CX.info},
 auto(){return CX.probe()},
 /* v18 데스크톱(EvalAI.exe)으로 열렸을 때: 같은 프로그램이 CLI를 맡으므로 확인·설치 없이 바로 연결 */
 cs:null,
 LAB:{claude:'Claude Code',gemini:'Gemini CLI',codex:'OpenAI Codex',agy:'Google Antigravity'},
 async cliConn(n,skip){if((n=='codex'||n=='agy')&&+EVALAI_DESKTOP.ver<22){CX.err=CX.LAB[n]+' 연결은 새 데스크톱 프로그램(v22)이 필요합니다 — 화면 위 안내대로 EvalAI.zip을 새로 받으세요.';CX.show();return}const SRC={claude:'claude.ai 공식 설치 스크립트, 필요하면 Git for Windows',gemini:'npm 패키지 @google/gemini-cli, 필요하면 Node.js',codex:'npm 패키지 @openai/codex, 필요하면 Node.js',agy:'antigravity.google 설치 스크립트'}[n];if(!skip&&!confirm(CX.info?.cli&&!CX.info.cli[n]?`${CX.LAB[n]}가 이 컴퓨터에 없습니다. 공식 방법으로 설치할까요?\n(${SRC})\n\n[확인]을 누르면 설치 창(검은 창)이 열리고 몇 분 걸립니다. 끝나면 로그인 창이 열립니다.`:CX.LAB[n]+'를 연결합니다.\n로그인이 필요하면 로그인 창이 이 컴퓨터에 열립니다. 계속할까요?'))return;CX.err='';delete ANEED[n];
  try{const r=await fetch(CX.root()+'/cli/connect',{method:'POST',headers:{Authorization:'Bearer '+EVALAI_DESKTOP.token,'Content-Type':'application/json'},body:JSON.stringify({name:n})});
   if(r.status===404)throw new Error('이 프로그램(v'+EVALAI_DESKTOP.ver+')에는 연결 기능이 없습니다 — 새 EvalAI.zip을 받아 압축을 풀고 그 EvalAI.exe를 실행하세요.');if(!r.ok)throw new Error('HTTP '+r.status);CX.cpoll()}catch(e){CX.err=e.message;CX.show()}},
 async cpoll(){clearTimeout(CX.pt);try{const r=await fetch(CX.root()+'/cli/status',{headers:{Authorization:'Bearer '+EVALAI_DESKTOP.token}});const d=await r.json();CX.cs=d.state;CX.show();
   const busy=Object.values(d.state).some(s=>/^(start|ask|install|login|test)$/.test(s.step));if(busy)CX.pt=setTimeout(CX.cpoll,2000);else if(Object.values(d.state).some(s=>s.step=='ok'))await CX.desk()}catch{CX.pt=setTimeout(CX.cpoll,4000)}},
 async setcli(){const v=($('#cxpath')?.value||'').trim();CX.err='';try{const r=await fetch(CX.root()+'/setcli',{method:'POST',headers:{Authorization:'Bearer '+EVALAI_DESKTOP.token,'Content-Type':'application/json'},body:JSON.stringify({name:/gemini/i.test(v)?'gemini':/codex/i.test(v)?'codex':/(^|[\\/])agy(\.(exe|cmd))?$/i.test(v)?'agy':'claude',path:v})});const d=await r.json().catch(()=>null);
  if(r.status===404)throw new Error('이 프로그램(v'+EVALAI_DESKTOP.ver+')은 경로 지정을 못 합니다 — 화면 위 안내대로 새 EvalAI.exe를 받으세요.');if(!r.ok)throw new Error(d?.error?.message||'HTTP '+r.status);await CX.desk()}catch(e){CX.err=e.message;CX.show()}},
 async desk(){const E=window.EVALAI_DESKTOP;if(!E)return;document.body.classList.add('desk');let first=false;try{first=!localStorage.deskInit;localStorage.deskInit='1'}catch{}
  if(first&&$('#prov').value!='cx'){$('#prov').value='cx';prov()}
  if($('#prov').value=='cx'&&$('#prov2').value=='cx'){const m2=$('#model2').value;$('#prov2').value='same';PVK[2]='same';prov2Vis();setModel(m2,'model2');cfgSave()}/* v43.3: 채점 연결도 같은 CLI 중계면 하나로 합침 */
  if($('#prov').value=='cx'){await CX.probe();$('#url').value=E.base;$('#key').value=E.token;kSet('cx',E.token);PVK[1]='cx';cfgSave();const m0=$('#model').value;await models();if(!/-cli\//.test(m0)){const o=[...$('#model').options].map(x=>x.value);setModel(o.includes(PD.cx[1])?PD.cx[1]:o.find(v=>/-cli\//.test(v))||'');cfgSave()}setSum();aiDefault()}
  else kSet('cx',E.token);
  UPU.start();
  CX.probe()},
 async done(token){if($('#prov').value!='cx'){$('#prov').value='cx';prov()}$('#key').value=token;kSet('cx',token);PVK[1]='cx';cfgSave();
  await models();if(!/^(claude|gemini)-cli\//.test($('#model').value)){const o=[...$('#model').options].map(x=>x.value);setModel(o.includes(PD.cx[1])?PD.cx[1]:o.find(v=>/-cli\//.test(v))||'');cfgSave()}
  setSum();msg('Claude CLI와 연결했습니다 — AI 요청이 이 컴퓨터의 Claude Code로 실행됩니다.')},
 /* v24: 웹(HTML 파일)에서 CLI 중계로 연결하는 기능(evalai-cli:// 주소·짝짓기·설치 파일)은 보안 때문에 뺐습니다. CLI는 데스크톱 앱(EvalAI.exe)에서만 씁니다. */
 use(){},pair(){},connect(){},
 show(){const e=$('#cxst');if(!e)return;const p=$('#prov').value,i=CX.info;
  if(window.EVALAI_DESKTOP){e.hidden=false;const E=EVALAI_DESKTOP;if(p=='cx'){$('#url').hidden=true;$('#key').hidden=true;const n=$('#provNote');if(n)n.textContent='데스크톱 앱이 이 컴퓨터의 Claude Code·Gemini CLI를 바로 씁니다. API 키가 필요 없고, AI 요청은 그 CLI 계정으로 Anthropic·Google에 전송됩니다(이름 칸은 가림).'}
   const miss=i&&!i.ready;
   /* v43: CLI마다 칩 하나 — 상태를 보여 주고, 누르면 설치 → 로그인 → 시험까지 */
   const chip=n=>{const s=CX.cs?.[n],lab=CX.LAB[n],on=s&&/^(start|ask|install|login|test)$/.test(s.step),inst=i?.cli?.[n],okd=s?.step=='ok'||(inst&&AOK[n+'-cli']),nl=inst&&!on&&s?.step!='ok'&&!AOK[n+'-cli']&&(ANEED[n]||i?.login?.[n]===false);
     const dead=n=='gemini'&&/no longer supported|Antigravity/i.test(s?.msg||'');const [cls,txt,tip]=dead?['bad','Gemini CLI · 개인 계정은 못 씀','2026년 6월부터 개인 Google 계정·Google AI Pro로는 Gemini CLI에 로그인할 수 없습니다(Google이 Antigravity로 옮김). 위 Google Antigravity를 연결하세요. Gemini CLI는 유료 API 키로만 됩니다']:on?['busy',`⏳ ${lab} · ${{ask:'화면의 설치 확인 창에서 [예]',install:'설치 중',login:'로그인 중',test:'시험 중',start:'시작'}[s.step]||'진행 중'}`,s.msg]:nl?['bad',`⚠ ${lab} · 로그인 필요 (눌러서 로그인)`,`이 컴퓨터의 ${lab}에 로그인되어 있지 않습니다. 누르면 로그인 창이 열립니다 — 로그인을 마치고 그 창을 닫으면 자동으로 다시 확인합니다`]:s?.step=='fail'?['bad',`⚠ ${lab} · 다시 연결`,s.msg]:okd?['ok',`✔ ${lab} · 연결됨`,'시험 질문에 답했습니다. 다시 누르면 로그인·시험을 다시 합니다']:inst?['',`${lab} · 설치됨 (눌러서 확인)`,'설치되어 있습니다. 누르면 시험 질문으로 로그인 상태를 확인합니다']:['add',`＋ ${lab} 연결`,'없으면 공식 방법으로 설치 → 로그인 창 → 시험 질문까지 저절로 합니다'];
     return`<button class="chip ${cls}" ${on?'disabled':''} onclick="CX.cliConn('${n}')" title="${esc(tip||'')}">${esc(txt)}</button>`};
   const live=['claude','gemini','codex','agy'].map(n=>CX.cs?.[n]).find(s=>s&&s.step!='idle'&&s.step!='ok');
   const other=['gemini','codex'],oShow=other.filter(n=>i?.cli?.[n]||(CX.cs?.[n]&&CX.cs[n].step!='idle'));
   const chips=`<div class="aichips">${chip('claude')}${chip('agy')}${oShow.map(chip).join('')}${oShow.length<2?`<details class="chipmore"><summary class="chip add">＋ 다른 CLI</summary>${other.filter(n=>!oShow.includes(n)).map(chip).join('')}</details>`:''}</div>${live?`<small class="hint">${esc(live.msg)}</small>`:''}`;
   e.innerHTML=p=='cx'?chips+(miss?`<details style="margin-top:6px"><summary><small>⚠ Claude Code를 찾지 못했습니다 — 이미 설치했다면 경로 직접 지정</small></summary><small>PowerShell이나 명령 프롬프트에서 <code>where.exe claude</code>를 실행하면 경로가 나옵니다. 그 경로를 아래에 붙여넣고 [저장]을 누르세요. (예: C:\\Users\\이름\\.local\\bin\\claude.exe 또는 …\\AppData\\Roaming\\npm\\claude.cmd)</small><div class="f"><input id="cxpath" placeholder="claude.exe 또는 claude.cmd 전체 경로" style="flex:1;min-width:260px"><button class="btn vio sm" onclick="CX.setcli()">저장</button><button class="btn ghost sm" onclick="CX.probe()">↻ 다시 찾기</button></div></details>`:'')+(CX.err?`<br><span class="warnl">${esc(CX.err)}</span>`:'')
    :`💡 데스크톱 앱입니다. API 키 없이 이 컴퓨터의 CLI로 쓰려면 <button class="btn vio sm" onclick="$('#prov').value='cx';prov();CX.desk()">CLI로 바꾸기</button>`;aiPreUi();return}
  e.hidden=p!='cx';if(e.hidden)return;
  e.innerHTML='⚠ <b>Claude Code·Gemini CLI 연결은 데스크톱 앱(EvalAI.exe)에서만 됩니다.</b> <small>웹(HTML 파일)에서는 위 연결 종류에서 Claude·Gemini API 키나 로컬 AI를 고르세요. (보안 때문에 v24부터 웹용 CLI 중계를 뺐습니다)</small>'},
};

/* ===== v21: 문항 개발 AI 채팅(출제 화면 오른쪽). 설정에서 고른 AI를 씀. 보내는 것: 시험 정보·문항 내용·성취기준·대화(학생 자료 없음) ===== */
/* ===== v39 채점 AI 채팅(GA): 서술형·수행평가 채점 화면 오른쪽 창.
   맥락 = 지금 보는 답안(전사·요소 점수·감점 근거) + 문항 기준(gParts) + 같은 문항 다른 답안(짧게) + 점수 분포.
   개인정보: 학생 표시는 이번 요청에서만 쓰는 A1·A2…(학급·번호·이름·파일 이름 안 보냄), 전사문은 SR.mask로 명렬 이름·학번·전화·메일 가림.
   프롬프트 주입(A6): 학생 글은 <ans> 안에만, INJ 규칙, 제안은 교사가 눌러야 반영(되돌리기 가능), 지시처럼 보이는 학생 글이 있으면 ⚠ 표시 */
var GA={busy:false,open:true,foc:null,ws:null,img:false,MAXN:80,
 DO:['elem','score','text','regrade','crit'],
 init(){try{const v=localStorage.gaOpen;GA.open=v?v==='1':innerWidth>=1400;GA.img=localStorage.gaImg==='1'}catch{GA.open=innerWidth>=1400}},
 on(){return!!WSCUR&&!document.body.classList.contains('home')&&!document.body.classList.contains('xmode')},
 L(){return S.gchat||(S.gchat=[])},
 sync(){const a=$('#gchat'),t=$('#gatab');if(!a)return;const id=WSCUR?.id||null;if(GA.ws!==id){GA.ws=id;GA.foc=null;a.innerHTML=''}
  const on=GA.on();document.body.classList.toggle('gaon',on&&GA.open);a.hidden=!(on&&GA.open);t.hidden=!(on&&!GA.open);if(!on||!GA.open)return;
  if(!$('#galog')){a.innerHTML=GA.html();GA.draw()}GA.head()},
 toggle(){GA.open=!GA.open;try{localStorage.gaOpen=GA.open?'1':'0'}catch{}GA.sync();if(GA.open)setTimeout(()=>$('#gain')?.focus(),30)},
 html(){return`<div class="xa-h"><b>💬 채점 AI</b><small id="gam"></small><span class="xsp"></span><button class="btn ghost sm" onclick="GA.clear()" title="이 평가의 대화 지우기">새 대화</button><button class="btn ghost sm" onclick="GA.toggle()" title="접기">⟩</button></div>
  <div class="ga-foc" id="gafoc"></div>
  <div id="galog"></div>
  <div class="xa-chips">${GA.CH.map((c,k)=>`<button onclick="GA.chip(${k})" title="${esc(c[1])}">${esc(c[0])}</button>`).join('')}</div>
  <label class="ga-img" title="지금 보는 답안의 캡처(개인정보 가림 적용)를 함께 보내 AI가 손글씨를 직접 봅니다. 이미지를 읽는 모델이어야 하고 요청이 조금 커집니다"><input type="checkbox" id="gaimg" ${GA.img?'checked':''} onchange="GA.img=this.checked;try{localStorage.gaImg=this.checked?'1':''}catch{}"> 🖼 보는 답안 그림도 보내기</label>
  <div class="xa-in"><textarea id="gain" rows="3" placeholder="예: 이 답안 왜 ②가 감점이야? / 기준 적용이 맞아? / '에너지 보존'만 쓴 답안들 점수 맞춰 줘" onkeydown="GA.key(event)"></textarea><button class="btn vio" id="gasend" onclick="GA.send()">보내기</button></div>
  <small class="hint">Enter 보내기 · Shift+Enter 줄바꿈 · AI에는 문항·채점기준·전사(이름·학번 가림)·점수만 보내고, 학생은 A1·A2…로만 부릅니다. 제안은 [적용]을 눌러야 반영됩니다.</small>`},
 CH:[['❓ 왜 이 점수?','지금 보는 답안이 왜 이 점수를 받았는지 요소별로 설명해 줘. 감점 근거가 답안의 어느 표현인지도 짚어 줘.'],
  ['⚖ 기준 적용 점검','지금 보는 답안에 채점 기준이 맞게 적용됐는지 점검해 줘. 잘못 적용된 요소가 있으면 고칠 점수를 제안해 줘.'],
  ['🔎 비슷한 답안 맞추기','지금 보는 답안과 같은 쟁점(비슷한 표현·같은 오류)을 가진 다른 답안을 찾아, 점수가 서로 어긋난 것을 맞추는 제안을 해 줘.'],
  ['✍ 전사 오류 찾기','전사문에서 손글씨를 잘못 읽은 것 같은 곳을 찾아 고칠 글을 제안해 줘.'],
  ['📊 점수 분포 점검','이 문항의 점수 분포와 채점 일관성을 점검하고, 너무 후하거나 박하게 채점된 답안이 있으면 알려 줘.']],
 chip(k){const t=$('#gain');if(!t)return;t.value=GA.CH[k][1];GA.send()},
 key(e){if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();GA.send()}},
 clear(){if(GA.L().length&&!confirm('이 평가의 채점 AI 대화를 지울까요? (이미 적용한 점수는 그대로입니다)'))return;S.gchat=[];save();GA.draw()},
 /* 답안 하나를 채팅 초점으로(카드의 💬, 큰 창의 💬, 전사 칸 클릭) */
 at(i,qid,open){const p=S.pages[i];if(!p)return;GA.foc={img:p.imgId,q:qid};if(open&&!GA.open){GA.open=true;try{localStorage.gaOpen='1'}catch{}}GA.sync();if(open)setTimeout(()=>$('#gain')?.focus(),30)},
 unfoc(){GA.foc=null;GA.head()},
 cur(){let i=-1,qid='';
  if(GA.foc){i=S.pages.findIndex(p=>p.imgId===GA.foc.img&&!p.skip);qid=GA.foc.q;if(i<0||!S.qs.some(q=>q.id===qid)){GA.foc=null;i=-1;qid=''}}
  if(i<0){const v=+($('#pf')?.value||0);if(v>0&&S.pages[v-1]&&!S.pages[v-1].skip)i=v-1}
  if(!qid){const v=$('#qf')?.value;const q=S.qs.find(x=>x.id==v);if(q)qid=q.id;else if(S.qs.length===1)qid=S.qs[0].id}
  return{i,q:S.qs.find(x=>x.id===qid)||null}},
 head(){const e=$('#gafoc');if(!e)return;const{i,q}=GA.cur();
  e.innerHTML=i>=0?`<span>보는 답안: <b>${esc(labN(i))}</b>${q?` · ${esc(q.id)}번`:' · 모든 문항'}</span>${GA.foc?'<button class="lnk" onclick="GA.unfoc()" title="답안 초점 풀기">✕</button>':''}`:q?`<span>보는 문항: <b>${esc(q.id)}번 전체</b> <small>답안 카드의 💬를 누르면 그 답안을 봅니다</small></span>`:`<span>보는 범위: <b>전체 문항</b> <small>문항이나 답안을 고르면 더 자세히 봅니다</small></span>`;
  const m=$('#gam');if(m)m.textContent=typeof XA!='undefined'?XA.mname():'';const s=$('#gasend');if(s)s.disabled=GA.busy},
 /* 점수 한 줄 */
 scTxt(r,q){const E=r.elems||[],sc=r.score===''||r.score==null?'미채점':`${r.score}/${q.pts}점`;
  return sc+(E.length?' ('+E.map(e=>`${e.no}${e.lv?' '+e.lv:''} ${e.got??'-'}/${e.max}`).join(', ')+')':'')+(r.checked?' · 교사 확인함':'')+(r.amb&&!r.checked?' · 모호 표시':'')},
 clean(t){return SR.mask(String(t||''),'').replace(/<\/?\s*(ans|student_text)\b[^>]*>/gi,'')},
 build(qt){const{i,q}=GA.cur(),refs={},used=new Set();let n=0,inj=false;
  const ref=(pi,qq)=>{const id='A'+(++n);refs[id]={img:S.pages[pi].imgId,q:qq.id};return id};
  const full=(pi,qq)=>{const r=S.pages[pi].res[qq.id]||{},t=GA.clean(r.text);if(INJRE.test(t))inj=true;used.add(pi+'|'+qq.id);
   return`[${ref(pi,qq)}] 문항 ${qq.id} · ${GA.scTxt(r,qq)}\n`+(r.elems||[]).map(e=>`  ${e.no}${e.lv?' 수준 '+e.lv:''} ${e.got??'-'}/${e.max}점${e.why?' — 근거: '+e.why:''}${e.q?' — 답안 인용: "'+GA.clean(e.q)+'"':''}`).join('\n')+((r.elems||[]).length?'\n':'')+
    (r.comment&&!(r.elems||[]).length?`  채점 의견: ${GA.clean(r.comment).slice(0,300)}\n`:'')+(r.amb?`  모호 이유: ${GA.clean(r.ambWhy).slice(0,200)}\n`:'')+(r.ruling?`  교사 판정: ${r.ruling}\n`:'')+(r.tnote?`  교사 메모: ${GA.clean(r.tnote).slice(0,200)}\n`:'')+(hasT(r)?'':'  (아직 전사 안 됨)\n')+
    `<ans id="${'A'+n}">\n${t.slice(0,4000)||'(빈 답안)'}\n</ans>`};
  const qdef=qq=>{try{return gParts(qq).head}catch{return`문항 ${qq.id} (배점 ${qq.pts}점)\n`}};
  let body='';
  if(i>=0){const Q=q?[q]:S.qs;body+=`[지금 보는 답안]\n${Q.map(qq=>full(i,qq)).join('\n')}\n\n`}
  if(q){const P=S.pages.map((p,k)=>[p,k]).filter(([p,k])=>!p.skip&&!used.has(k+'|'+q.id)&&hasT(p.res[q.id]));
   let T=P;if(P.length>GA.MAXN){const st=P.length/GA.MAXN;T=Array.from({length:GA.MAXN},(_,j)=>P[Math.floor(j*st)])}
   const G=S.pages.filter(p=>!p.skip&&p.res[q.id]&&p.res[q.id].score!==''&&p.res[q.id].score!=null).map(p=>+p.res[q.id].score),cnt={};G.forEach(v=>cnt[v]=(cnt[v]||0)+1);
   body+=`[${q.id}번 점수 분포] 채점 ${G.length}명${G.length?` · 평균 ${Math.round(G.reduce((a,b)=>a+b,0)/G.length*100)/100}점 · `+Object.keys(cnt).map(Number).sort((a,b)=>b-a).map(v=>`${v}점 ${cnt[v]}명`).join(', '):''}\n\n`;
   if(T.length)body+=`[${q.id}번 다른 답안 ${T.length}개${P.length>T.length?` (전체 ${P.length}개 중 고르게 뽑음)`:''} — 전사 앞부분]\n`+T.map(([p,k])=>{const r=p.res[q.id],t=GA.clean(r.text);if(INJRE.test(t))inj=true;const id=ref(k,q);return`[${id}] ${GA.scTxt(r,q)}\n<ans id="${id}">${t.replace(/\s+/g,' ').slice(0,220)||'(빈 답안)'}</ans>`}).join('\n')+'\n\n'}
  else if(i<0)body+=`[문항별 현황]\n${S.qs.map(qq=>{const G=S.pages.filter(p=>!p.skip&&p.res[qq.id]&&p.res[qq.id].score!==''&&p.res[qq.id].score!=null).map(p=>+p.res[qq.id].score);return`${qq.id}번 (${qq.pts}점): 채점 ${G.length}명${G.length?`, 평균 ${Math.round(G.reduce((a,b)=>a+b,0)/G.length*100)/100}`:''}, 모호 ${ambN(qq.id)}건`}).join('\n')}\n(특정 문항·답안을 자세히 보려면 교사가 화면에서 고르면 됩니다)\n\n`;
  const H=GA.L().slice(-10).map(m=>(m.r==='u'?'교사: ':'AI: ')+String(m.t).slice(0,1200)+(m.r==='a'&&m.acts?.length?` [제안 ${m.acts.length}개${m.acts.some(a=>a.st==='done')?`, 교사가 ${m.acts.filter(a=>a.st==='done').length}개 적용`:''}]`:'')).join('\n');
  const text=`채점 도우미 채팅 — 한국 고등학교 ${S.kind=='perf'?'수행평가(루브릭)':'서술형'} 채점을 교사와 대화로 점검합니다. 채점 기준을 엄격하고 일관되게 적용하고, 판단 근거를 답안의 실제 표현으로 짚으세요.
학생은 이번 대화에서만 쓰는 A1·A2… 기호로 부릅니다(학생을 추측하지 마세요). 아래 점수는 AI 채점 결과이고 '교사 확인함'은 교사가 고친 점수입니다.

[문항과 채점 기준]
${(q?[q]:S.qs).map(qdef).join('\n')}
${body}${INJ.replace('<student_text>·<ans>','<ans>')}${H?`[지금까지 대화]\n${H}\n`:''}
교사: ${qt}

JSON 하나만 출력하세요:
{"reply":"교사에게 하는 답(한국어, 간결하게, 마크다운 기호 없이, 답안은 A1처럼 기호로)",
 "acts":[
  {"do":"elem","ref":"A1","no":"요소 번호 그대로(예: ① 또는 [1])","got":점수,"lv":"수행평가면 루브릭 수준 이름 그대로","why":"짧은 이유"},
  {"do":"score","ref":"A1","score":점수,"why":""},
  {"do":"text","ref":"A1","before":"전사문에서 잘못 읽은 부분 글자 그대로","after":"고친 글","why":""},
  {"do":"regrade","refs":["A1","A2"],"rule":"이 답안들을 다시 채점할 때 줄 판정 한 문장(예: '에너지 보존만 쓰고 근거가 없으면 ②는 절반')","why":""},
  {"do":"crit","field":"ans|sim|crit","before":"고칠 부분 그대로(덧붙이면 빈 문자열)","after":"바꾼 글 또는 덧붙일 글","why":""}]}
규칙:
- 설명·질문·검토만 요청하면 acts는 빈 배열. 교사가 고치기·맞추기·일괄 조정을 요청했거나 명백한 채점 오류를 찾았을 때만 acts를 쓰세요.
- 요소 점수가 있는 답안은 score 대신 elem으로 고치세요(총점은 앱이 합산). score는 요소가 없는 답안만.
- 같은 쟁점의 여러 답안을 맞출 때는 답안마다 elem을 쓰거나, 판정 규칙이 분명하면 regrade 하나에 refs를 모으세요.
- 전사 오류(text)는 손글씨를 잘못 읽은 것만 고치고, 학생이 실제로 틀리게 쓴 내용은 고치지 마세요.
- crit는 채점기준 자체를 바꿔야 할 때만(유사답안 추가 등). 바꾸면 이 문항 전체를 다시 채점해야 합니다.
- 위에 없는 A 기호, 루브릭에 없는 수준, 배점을 넘는 점수는 쓰지 마세요. 확실하지 않으면 reply에 그렇다고 쓰세요.`;
  return{text,refs,q:q?.id||'',inj,fi:i,fq:q}},
 async send(){const t=$('#gain'),qt=(t?.value||'').trim();if(!qt||GA.busy||!WSCUR)return;
  if(!$('#model').value){alert('AI 모델이 없습니다. ⚙ 설정에서 AI를 연결하세요.');return}
  const W=WSCUR,L=GA.L(),P=GA.build(qt),{i}=GA.cur();
  L.push({r:'u',t:qt,at:Date.now(),foc:i>=0?labN(i)+(P.fq?' · '+P.fq.id+'번':''):P.fq?P.fq.id+'번 전체':''});t.value='';GA.busy=true;GA.draw();
  try{const C=[{type:'text',text:P.text}];
   if(GA.img&&i>=0&&P.fq){const r=S.pages[i].res[P.fq.id];if(r?.crop){try{C[0].text+='\n\n[첨부 그림: 지금 보는 답안의 손글씨 캡처(개인정보 칸 가림) — 전사문과 비교해 보세요]';C.unshift(img((await prep(r.crop)).url))}catch{}}}
   const d=await llm(C,'think',false,{temp:.3});
   const acts=[].concat(d?.acts||[]).filter(a=>a&&typeof a==='object'&&GA.DO.includes(a.do)).slice(0,60).map(a=>({do:a.do,ref:String(a.ref??''),refs:[].concat(a.refs||[]).map(String).slice(0,200),no:String(a.no??'').trim(),lv:String(a.lv??'').trim(),got:a.got,score:a.score,before:String(a.before??''),after:String(a.after??''),field:String(a.field??''),rule:String(a.rule??'').slice(0,400),why:String(a.why??'').slice(0,200),st:''}));
   L.push({r:'a',t:String(d?.reply||(acts.length?'':'(빈 답)')),acts,refs:P.refs,q:P.q,inj:P.inj,at:Date.now()})}
  catch(e){L.push({r:'a',t:'⚠ '+e.message,err:true,at:Date.now()})}
  finally{GA.busy=false;if(WSCUR===W){save();GA.draw()}}},
 /* 기호 → 지금 자료의 답안 */
 R(m,ref){const f=m?.refs?.[String(ref).trim()];if(!f)return null;const i=S.pages.findIndex(p=>p.imgId===f.img&&!p.skip),q=S.qs.find(x=>x.id===f.q);if(i<0||!q)return null;const p=S.pages[i];return{i,q,p,r:p.res[q.id]=p.res[q.id]||{}}},
 nm(x){return`${labN(x.i)} · ${x.q.id}번`},
 noK(s){return String(s||'').replace(/[\s\[\]()]/g,'')},
 /* 제안 하나를 검사하고 적용할 값 계산(적용 전 화면 표시에도 씀) */
 check(m,a){const E=(t)=>({err:t});
  if(a.do==='crit'){const q=S.qs.find(x=>x.id===m.q);if(!q)return E('문항을 찾지 못했습니다.');if(!['ans','sim','crit'].includes(a.field))return E('바꿀 칸을 알 수 없습니다.');const o=String(q[a.field]||'');
   if(a.before){if(!o.includes(a.before))return E('채점기준에서 바꿀 글을 찾지 못했습니다(그 사이 바뀌었을 수 있음).');return{q,v:o.replace(a.before,a.after)}}return{q,v:(o.trim()?o.trim()+'\n':'')+a.after}}
  if(a.do==='regrade'){const X=a.refs.map(r=>GA.R(m,r)).filter(Boolean).filter(x=>hasT(x.r));if(!X.length)return E('다시 채점할 답안을 찾지 못했습니다.');if(!a.rule.trim())return E('판정 문장이 없습니다.');return{X}}
  const x=GA.R(m,a.ref);if(!x)return E(`${a.ref} 답안을 찾지 못했습니다(지워졌거나 제외됨).`);
  if(a.do==='score'){const v=Math.max(0,Math.min(+x.q.pts,half(+a.score)));if(!isFinite(+a.score))return E('점수가 숫자가 아닙니다.');return{x,v,old:x.r.score}}
  if(a.do==='text'){const o=String(x.r.text||'');if(!a.before)return E('고칠 부분이 없습니다.');if(!o.includes(a.before))return E('전사에서 고칠 글을 찾지 못했습니다(그 사이 바뀌었을 수 있음).');return{x,v:o.replace(a.before,a.after)}}
  if(a.do==='elem'){const k0=GA.noK(a.no);
   if(isRub(x.q)){const R=x.q.rub||[];let k=R.findIndex((el,j)=>GA.noK(rubNo(el,j))===k0||k0===String(j+1)||GA.noK(el.name)===k0);if(k<0)return E(`루브릭에 ${a.no} 요소가 없습니다.`);
    const Lv=R[k].lv||[];let l=Lv.find(z=>a.lv&&z.n===a.lv);if(!l&&a.got!=null&&isFinite(+a.got))l=Lv.find(z=>+z.pts===+a.got);if(!l)return E(`${rubNo(R[k],k)} 요소에 그 수준(${a.lv||a.got})이 없습니다.`);
    return{x,k,v:+l.pts||0,n:l.n,old:x.r.elems?.[k]?.got,no:rubNo(R[k],k)}}
   const El=x.r.elems||[];if(!El.length)return E('이 답안은 요소 점수가 없습니다 — 총점으로 고치세요.');const k=El.findIndex(e=>GA.noK(e.no)===k0);if(k<0)return E(`요소 ${a.no}를 찾지 못했습니다.`);
   if(!isFinite(+a.got))return E('점수가 숫자가 아닙니다.');const e=El[k];return{x,k,v:Math.max(0,Math.min(+e.max||0,half(+a.got))),old:e.got,no:e.no}}
  return E('알 수 없는 제안입니다.')},
 snap(x){const{crop,...r}=x.r;return{img:x.p.imgId,q:x.q.id,r:JSON.parse(JSON.stringify(r)),learn:JSON.parse(JSON.stringify(x.q.learn||[]))}},
 /* 되돌리기: 그 제안이 바꾼 칸만 되돌림(같은 답안에 다른 제안을 적용했어도 그것은 그대로) */
 F:{text:['text','tok','autoTok'],pts:['score','elems','comment','checked','tEdit','tnote','marks','dedK','tok','rv','gt','ocr','manual']},
 restore(s,kind){const p=S.pages.find(p=>p.imgId===s.img),q=S.qs.find(x=>x.id===s.q);if(!p||!q)return;const r=p.res[s.q]=p.res[s.q]||{},o=JSON.parse(JSON.stringify(s.r)),K=GA.F[kind];
  if(K){for(const k of K){if(k in o)r[k]=o[k];else delete r[k]}}else{const crop=r.crop;for(const k of Object.keys(r))delete r[k];Object.assign(r,o);if(crop)r.crop=crop}
  if(kind!=='text')q.learn=s.learn;try{DED.sync(r)}catch{}},
 apply(mi,k,quiet){const m=GA.L()[mi],a=m?.acts?.[k];if(!a||a.st)return false;const c=GA.check(m,a);if(c.err){if(!quiet)alert(c.err);return false}
  if(a.do==='regrade'){if(!confirm(`${c.X.length}개 답안을 이 판정으로 다시 채점할까요? (AI 호출 ${c.X.length}회)\n\n판정: ${a.rule}`))return false;
   go(async()=>{a.prev=[];let d=0;for(const x of c.X){if(stop)break;a.prev.push(GA.snap(x));msg(`💬 채팅 판정으로 다시 채점 ${++d}/${c.X.length}…`);await step(x.r,()=>grade(x.p,x.q,a.rule,true));if(!x.r.err){x.r.ruling='채팅 판정';x.r.tEdit=true}}a.st='done';qpKey='';await save();GA.draw();msg(`채팅 판정으로 ${d}개 답안을 다시 채점했습니다 — 되돌리려면 채팅의 ↶를 누르세요.`)},null,'💬 채팅 판정으로 다시 채점');return true}
  if(a.do==='crit'){a.prev={q:c.q.id,f:a.field,v:c.q[a.field]};c.q[a.field]=c.v;a.st='done';qpKey='';save();render();GA.draw();msg(`${c.q.id}번 채점기준을 고쳤습니다 — 이 문항은 다시 채점이 필요합니다(⑥ 채점 실행 또는 ↻ 재채점).`);return true}
  const x=c.x;a.prev=[GA.snap(x)];a.ov=c.old;if(a.why&&!String(x.r.tnote||'').trim()&&a.do!=='text')x.r.tnote='채팅 제안: '+a.why.slice(0,100);
  if(a.do==='elem'){if(isRub(x.q))rubPick(x.i,x.q.id,c.k,c.v,c.n);else elemSet(x.i,x.q.id,c.k,c.v)}
  else if(a.do==='score')upd(x.i,x.q.id,'score',c.v);
  else if(a.do==='text'){upd(x.i,x.q.id,'text',c.v);render()}
  try{DED.sync(x.r)}catch{}a.st='done';GA.draw();return true},
 applyAll(mi){const m=GA.L()[mi];let n=0;(m?.acts||[]).forEach((a,k)=>{if(!a.st&&['elem','score','text'].includes(a.do)&&GA.apply(mi,k,true))n++});save();GA.draw();msg(`채팅 제안 ${n}개를 적용했습니다.`)},
 undo(mi,k){const m=GA.L()[mi],a=m?.acts?.[k];if(!a||a.st!=='done'||busy)return;
  if(a.do==='crit'){const q=S.qs.find(x=>x.id===a.prev?.q);if(q)q[a.prev.f]=a.prev.v}else for(const s of[].concat(a.prev||[]).reverse())GA.restore(s,a.do==='text'?'text':a.do==='regrade'?'':'pts');
  a.st='';qpKey='';save();render();GA.draw();msg('채팅 제안을 되돌렸습니다.')},
 /* 전사를 고친 답안 하나 다시 채점 */
 regr(mi,k){const m=GA.L()[mi],a=m?.acts?.[k],x=GA.R(m,a?.ref);if(!x)return;go(async()=>{await step(x.r,()=>grade(x.p,x.q,'',true));if(x.r.err)throw new Error(x.r.err);a.rg=1;await save();GA.draw();msg(`${GA.nm(x)} 다시 채점: ${x.r.score}/${x.q.pts}점`)},null,'💬 고친 전사로 다시 채점')},
 see(mi,ref){const x=GA.R(GA.L()[mi],ref);if(!x)return msg('그 답안을 찾지 못했습니다.');GA.at(x.i,x.q.id);if(x.r.crop)ZE.open(x.i,x.q.id);else msg(GA.nm(x)+' — 답안 캡처가 아직 없습니다.')},
 /* 답 글 안의 A1 기호를 화면 이름(누르면 큰 창)으로 */
 rt(m,mi){return esc(m.t).replace(/\bA(\d{1,4})\b/g,(s)=>{const x=GA.R(m,s);return x?`<button class="lnk ga-ref" onclick="GA.see(${mi},'${s}')" title="큰 창으로 보기">${esc(GA.nm(x))}</button>`:s}).replace(/\n/g,'<br>')},
 desc(m,a){const c=a.st&&(a.do==='text'||a.do==='crit')?(a.do==='crit'||GA.R(m,a.ref)?{x:GA.R(m,a.ref)}:{err:'답안을 찾지 못했습니다.'}):GA.check(m,a),D={elem:'요소 점수',score:'총점',text:'전사 고침',regrade:'판정으로 다시 채점',crit:'채점기준 고침'};let w='';
  if(a.do==='elem'&&!c.err)w=`<b>${esc(GA.nm(c.x))}</b> ${esc(c.no)}${c.n?' '+esc(c.n):''}: ${(a.st?a.ov:c.old)??'-'} → <b>${c.v}점</b>`;
  else if(a.do==='score'&&!c.err){const o=a.st?a.ov:c.old;w=`<b>${esc(GA.nm(c.x))}</b> 총점: ${o===''||o==null?'-':o} → <b>${c.v}점</b>`}
  else if(a.do==='text'&&!c.err)w=`<b>${esc(GA.nm(c.x))}</b> 전사: <del>${esc(a.before)}</del> → <ins>${esc(a.after)}</ins>`;
  else if(a.do==='regrade'&&!c.err)w=`<b>${c.X.length}개 답안</b> (${c.X.slice(0,6).map(x=>esc(GA.nm(x))).join(', ')}${c.X.length>6?' …':''})<br>판정: ${esc(a.rule)}`;
  else if(a.do==='crit'&&!c.err)w=`<b>${esc(m.q)}번 ${{ans:'모범답안',sim:'유사답안',crit:'채점 기준'}[a.field]}</b>: ${a.before?`<del>${esc(a.before)}</del> → `:'덧붙임 '}<ins>${esc(a.after)}</ins>`;
  else w=`<span class="ga-bad">⚠ ${esc(c.err)}</span>`;
  return{w,bad:!!c.err&&!a.st,lab:D[a.do]}},
 draw(){const e=$('#galog');if(!e)return;const L=GA.L(),b=(t,f,c='ghost')=>`<button class="btn ${c} sm" onclick="${f}">${t}</button>`;
  e.innerHTML=(L.length?'':`<div class="xa-empty"><b>채점을 AI와 대화로 점검하세요.</b><br>지금 보는 답안(전사·요소 점수·감점 근거)과 채점기준, 같은 문항의 다른 답안을 AI가 함께 봅니다. 답안 카드의 <b>💬 AI에 묻기</b>를 누르면 그 답안을 봅니다.<br><br>예) "이 답안 ② 감점이 맞아?"<br>예) "'열에너지'라고만 쓴 답안들 점수 맞춰 줘"<br>예) "전사에 잘못 읽은 글자 있어?"</div>`)+
   L.map((m,i)=>m.r==='u'?`<div class="xa-m u">${m.foc?`<small>📍 ${esc(m.foc)}</small><br>`:''}${esc(m.t).replace(/\n/g,'<br>')}</div>`:`<div class="xa-m a${m.err?' err':''}">${m.inj?'<div class="ga-inj">⚠ 함께 보낸 학생 답안에 지시문처럼 보이는 글이 있습니다. AI 제안을 더 꼼꼼히 확인하세요.</div>':''}${GA.rt(m,i)}
    ${(m.acts||[]).length?`<div class="xa-ed"><div class="f"><b>제안 ${m.acts.length}개</b><span class="xsp"></span>${m.acts.filter(a=>!a.st&&['elem','score','text'].includes(a.do)&&!GA.check(m,a).err).length>1?b('모두 적용',`GA.applyAll(${i})`,'vio'):''}</div>${m.acts.map((a,k)=>{const D=GA.desc(m,a);return`<div class="xa-e${a.st?' done':''}"><small>${D.lab}${a.why?' — '+esc(a.why):''}</small><div>${D.w}</div><div class="f" style="justify-content:flex-end;gap:4px">${a.ref&&GA.R(m,a.ref)?b('🔍 보기',`GA.see(${i},'${esc(a.ref)}')`):''}${a.st?(a.do==='text'&&!a.rg?b('↻ 이 답안 다시 채점',`GA.regr(${i},${k})`,'vio'):'')+b('↶ 되돌리기',`GA.undo(${i},${k})`):D.bad?'':b(a.do==='regrade'?'↻ 다시 채점':'적용',`GA.apply(${i},${k})`,'vio')}</div></div>`}).join('')}</div>`:''}</div>`).join('')+
   (GA.busy?'<div class="xa-m a">⏳ 생각하는 중…</div>':'');
  e.scrollTop=e.scrollHeight;GA.head()}
};
GA.init();
/* 전사 칸에 들어가면 그 답안이 채팅 초점, 큰 창을 닫으면 거기서 본 답안이 초점 */
document.addEventListener('focusin',e=>{const t=e.target;if(!t||!t.closest||!t.closest('#list'))return;const m=/^(\d+)_(\d+)$/.exec(t.dataset?.k||'');if(!m)return;const p=S.pages[+m[1]],q=S.qs[+m[2]];if(!p||!q)return;GA.foc={img:p.imgId,q:q.id};GA.head()});
$('#zme')?.addEventListener('close',()=>{const p=S.pages[ZE.i];if(p&&S.qs.some(q=>q.id===ZE.q)){GA.foc={img:p.imgId,q:ZE.q};GA.head()}});
var XA={busy:false,open:true,
 init(){try{XA.open=localStorage.xaOpen!=='0'}catch{}},
 L(){return XC.chat||(XC.chat=[])},
 html(){if(!XA.open)return`<button class="xa-tab" onclick="XA.toggle()" title="문항 개발 AI 채팅 열기">💬 AI</button>`;
  return`<aside id="xchat"><div class="xa-h"><b>💬 출제 AI</b><small id="xam">${esc(XA.mname())}</small><span class="xsp"></span><button class="btn ghost sm" onclick="XA.clear()" title="대화 지우기">새 대화</button><button class="btn ghost sm" onclick="XA.toggle()" title="접기">⟩</button></div>
   <div id="xalog"></div>
   <div class="xa-chips">${XA.CH.map((c,k)=>`<button onclick="XA.chip(${k})">${esc(c[0])}</button>`).join('')}</div>
   <div id="xaatt" class="xa-att"></div><div class="xa-in"><textarea id="xain" rows="3" placeholder="예: 이 문항 오답 선지를 더 그럴듯하게 / 이 성취기준으로 객관식 3문항 / 한글에서 복사한 문제를 붙여넣고 '문항으로 만들어 줘'" onkeydown="XA.key(event)"></textarea><button class="btn vio" id="xasend" onclick="XA.send()">보내기</button></div>
   <small class="hint">Enter 보내기 · Shift+Enter 줄바꿈 · AI에는 시험 정보·문항 내용·대화만 보냅니다(학생 자료 없음).</small></aside>`},
 mname(){const p=$('#prov')?.value,m=$('#model2')?.value||$('#model')?.value;return m?`${PN[p]||''} · ${m}`:'AI 모델 없음 — ⚙ 설정'},
 CH:[['🖼 그림 그리기','지금 문항에 맞는 그림을 수능 시험지 그림처럼 그려 줘.'],['✨ 이 문항 다듬기','지금 문항의 발문·선지를 더 명확하고 정확하게 다듬어 줘. 바꿀 곳만 고쳐 줘.'],['🎯 오답 선지 강화','지금 문항의 오답 선지를 학생들이 흔히 가진 오개념에 맞춰 더 그럴듯하게 바꿔 줘.'],['➕ 비슷한 문항','지금 문항과 같은 성취기준·형태로 내용이 다른 새 문항을 하나 만들어 줘.'],['⬆ 난이도 올리기','지금 문항을 한 단계 더 어렵게(사고 단계를 늘려) 고쳐 줘.'],['📝 서술형으로','지금 문항의 내용으로 서술형 문항(소문항·모범답안·채점 기준 포함)을 새로 만들어 줘.'],['🔍 정답 검증','지금 문항의 정답이 맞는지, 복수 정답·정답 없음 가능성이 없는지 풀어서 확인해 줘.']],
 chip(k){const t=$('#xain');t.value=XA.CH[k][1];XA.send()},
 key(e){if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();XA.send()}},
 toggle(){XA.open=!XA.open;try{localStorage.xaOpen=XA.open?'1':'0'}catch{}XM.render()},
 clear(){if(XA.L().length&&!confirm('이 시험의 AI 대화를 지울까요?'))return;XC.chat=[];XM.save();XA.draw()},
 ser(it){if(!it)return'(선택한 문항 없음)';const F=QC.fields(it).map(([p,n])=>p?`{${p}} ${n}: ${QC.val(it,p)}`:'').filter(Boolean).join('\n');
  const std=(it.std||[]).map(id=>STDL.list.find(s=>s.id===id)).filter(Boolean).map(s=>`${s.code||''} ${s.text||''}`.trim());
  return`${QC.label(it)} · 형태 ${(XT.find(t=>t[0]===it.type)||[,it.type])[1]} · 배점 ${XM.fmt(it.kind==='mc'?it.pts:XM.saPts(it))}점 · 난이도 ${it.diff||'중'}${it.area?' · 내용 영역 '+it.area:''}\n[성취기준] ${std.join(' / ')||'(연결 안 됨)'}\n${F}`},
 prompt(q){const I=XC.info||{},D=XC.dz||{},it=XM.it(XSEL),MC=XC.items.filter(i=>i.kind==='mc'),SA=XC.items.filter(i=>i.kind==='sa');
  const list=XC.items.map(i=>`${QC.label(i)}: ${XM.plain(i.stem||XM.askText(i)||'').replace(/\s+/g,' ').slice(0,40)||'(비어 있음)'}`).join('\n');
  const H=XA.L().slice(-12).map(m=>(m.r==='u'?'교사: ':'AI: ')+String(m.t).slice(0,1500)+(m.r==='a'&&m.items?.length?` [문항 ${m.items.length}개 제안]`:'')+(m.r==='a'&&m.edits?.length?` [수정 ${m.edits.length}곳 제안]`:'')).join('\n');
  return`한국 고등학교 정기고사 출제를 돕는 AI입니다. 출제 교사와 대화하며 문항을 만들고 다듬습니다. 정확한 교과 내용과 평가 원리(타당도·명확성·변별)를 지키세요.
시험: ${XM.examName(XC)}${I.subj?' · 과목 '+I.subj:''}${I.grade?' · '+I.grade+'학년':''}
설계: 객관식 ${D.mcN||0}문항 ${D.mcPts||0}점, 서술형 ${D.saN||0}문항 ${D.saPts||0}점 (지금 객관식 ${MC.length}, 서술형 ${SA.length})
[문항 목록]
${list||'(아직 없음)'}

[지금 보고 있는 문항 — 칸 id는 {중괄호}]
${XA.ser(it)}

표기 약속: ⟦m:LaTeX⟧ 수식, ⟦c:화학식⟧ 화학식, ⟦u:글⟧ 밑줄, ⟦f:모양|글⟧ 글자 모양, ⟦p:여백,첫줄⟧ 문단 모양. 새로 쓰는 수식은 $LaTeX$로 쓰세요.
${H?`[지금까지 대화]\n${H}\n`:''}
교사: ${q}

JSON 하나만 출력하세요:
{"reply":"교사에게 하는 답(한국어, 간결하게, 마크다운 기호 없이)",
 "edits":[{"field":"칸 id(예: stem, ask, ch.2, box.0.t, subs.0.crit, ans)","before":"그 칸에서 바꿀 부분을 글자 그대로(칸 전체면 빈 문자열)","after":"바꾼 글","why":"짧은 이유"}],
 "items":[{"kind":"mc 또는 sa","type":"simple|box|dialog|data|exp","stem":"발문·자료 글","ask":"물음(예: …옳은 것은?)","tbl":[["자료 표가 필요하면 제목 행","칸2"],["값","값"]],"box":["<보기> 진술(ㄱ 없이)"],"ok":[옳은 <보기> 진술 번호, 0부터],"dia":[{"who":"A","t":"학생 말","ok":true}],"ch":["선지1","선지2","선지3","선지4","선지5"],"ans":정답 번호 1~5,"diff":"상|중|하","subs":[{"t":"소문항 물음","ans":"모범답안","crit":"채점 기준(요소별 점수)","pts":0}],"svg":"문항에 그림이 필요하면 SVG(없으면 빼기)","why":"출제 의도·정답 근거"}],
 "figs":[{"cap":"그림 설명(짧게)","svg":"<svg …>…</svg>"}]}
규칙:
- 지금 문항을 고치라는 요청이면 edits만, 새 문항을 만들라는 요청(붙여넣은 문제를 옮기는 것 포함)이면 items만 쓰세요. 질문·검토·상담이면 둘 다 빈 배열.
- 지금 문항이 비어 있으면(아직 아무것도 안 쓴 칸) 그 칸을 채우는 것도 items로 쓰세요. 앱이 그 빈 칸에 넣습니다.
- 객관식 box·dialog·exp형은 ch를 쓰지 말고 box(또는 dia)와 ok만 쓰세요(앱이 ㄱㄴㄷ 조합 선지와 정답을 만듭니다). simple·data형은 ch 5개와 ans.
- 서술형(sa)은 subs에 소문항마다 물음·모범답안·채점 기준을 쓰세요.
- 그림을 그려 달라는 요청이면 figs에, 새 문항에 그림이 꼭 필요하면 그 문항의 svg에 SVG 코드를 쓰세요. 수능 과학탐구 시험지 그림처럼: 흰 바탕에 검은 선(굵기 1.2~1.5), 색 없음(구분이 필요하면 회색 음영·빗금만), 글자는 serif(바탕체) 13~15px, 표지는 (가)(나)·A·B·P·Q처럼 짧게, 그래프는 화살표 축·눈금·축 이름과 단위(예: 시간(s)), 실험 장치는 단면도처럼 단순하게. 그림 안에 제목·설명 문장·정답 단서는 넣지 마세요. viewBox를 쓰고 너비 600 이하, <script>·외부 그림·foreignObject는 쓰지 마세요.
- 교사가 그림(사진·캡처)을 함께 보내면 그 그림을 보고 답하세요.
- 표(실험 결과·자료 등)는 stem에 쓰지 말고 tbl에 2차원 배열로 쓰세요(첫 행은 제목 행, 칸 안에는 짧은 글·수·단위만, 마크다운 | 표 금지). 표를 고칠 때 edits의 field는 tbl, after는 줄마다 한 행·칸은 | 로 구분.
- 쓰지 않는 칸은 빼도 됩니다. 사실·계산이 확실하지 않으면 reply에 그렇다고 쓰세요.`},
 async send(){const t=$('#xain'),q=(t?.value||'').trim();if(!q||XA.busy||!XC)return;
  if(!$('#model').value){alert('AI 모델이 없습니다. 첫 화면 ⚙ 설정에서 AI를 연결하세요.');return}
  const X=XC,on=XSEL,att=XA.att.splice(0);XA.drawAtt();XA.L().push({r:'u',t:q,at:Date.now(),nimg:att.length||undefined});t.value='';XA.busy=true;XA.draw();
  try{const d=await llm([{type:'text',text:XA.prompt(q)+(att.length?`\n\n[교사가 함께 보낸 그림 ${att.length}장 — 아래 이미지]`:'')},...att.map(u=>({type:'image_url',image_url:{url:u}}))],'think',false,{temp:.4});
   const figs=[].concat(d?.figs||[]).filter(f=>f&&/<svg[\s>]/i.test(String(f.svg||''))).slice(0,4).map(f=>({cap:String(f.cap||''),svg:XA.clean(f.svg)})).filter(f=>f.svg);
   const items=[].concat(d?.items||[]).filter(x=>x&&typeof x==='object').slice(0,10).map(x=>{try{return XA.mk(x)}catch{return null}}).filter(Boolean);
   let edits=[].concat(d?.edits||[]).filter(e=>e&&e.field&&e.after!=null).slice(0,30).map(e=>({field:String(e.field).replace(/[{}]/g,'').trim(),before:String(e.before??''),after:String(e.after??''),why:String(e.why||''),st:''}));
   /* 빈 칸을 edits로 채우려 한 경우: 고칠 글이 없으니 문항 하나로 바꿔 [빈 칸에 넣기]로 */
   const cur=XM.it(XSEL);if(!items.length&&edits.length&&cur&&XM.isBlank(cur)){try{items.push(XA.mk(XA.fromEdits(cur,edits)));edits=[]}catch{}}
   edits=edits.slice(0,12);
   X.chat.push({r:'a',t:String(d?.reply||(items.length||edits.length||figs.length?'':'(빈 답)')),items,edits,figs,on,at:Date.now()});
   /* v28: AI가 그린 그림은 보낼 때 고른 문항에 바로 넣음(문항을 고르지 않았으면 [문항에 넣기] 단추로) */
   const tg=X===XC&&XM.it(on);if(tg&&figs.length){let n=0;for(const f of figs)if(await XA.svgTo(tg.id,f.svg)){f._st='done';n++}if(n)msg(QC.label(tg)+'에 AI 그림 '+n+'장을 바로 넣었습니다 — 필요 없으면 그림 칸에서 지우세요.')}}
  catch(e){X.chat.push({r:'a',t:'⚠ '+e.message,err:true,at:Date.now()})}
  finally{XA.busy=false;if(X===XC){XM.save();XA.draw()}}},
 att:[],
 /* SVG 정리: <svg>…</svg>만, 스크립트·이벤트·외부 주소·foreignObject 뺌(그림으로만 그려서 실행되지 않지만 한 번 더) */
 clean(v){let t=String(v||'');const a=t.search(/<svg[\s>]/i),z=t.toLowerCase().lastIndexOf('</svg>');if(a<0||z<a)return'';t=t.slice(a,z+6);
  t=t.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi,'').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi,'').replace(/(href\s*=\s*)("|')\s*(?!#)[^"']*\2/gi,'$1$2#$2');
  if(!/xmlns=/.test(t))t=t.replace(/<svg/i,'<svg xmlns="http://www.w3.org/2000/svg"');return t.length<400000?t:''},
 svgUrl(v){return'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(v)},
 svgPng(v){return new Promise((ok,no)=>{const im=new Image();im.onload=()=>{let w=im.naturalWidth||600,h=im.naturalHeight||400;const m=/viewBox\s*=\s*["'][\d.\-]+[\s,]+[\d.\-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);if(m&&(!im.naturalWidth||!/\swidth=/i.test(v.slice(0,v.indexOf('>'))))){w=+m[1];h=+m[2]}
   const k=Math.min(3,1600/Math.max(w,1)),c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);c.toBlob(b=>b?ok(b):no(new Error('그림 변환 실패')),'image/png')};im.onerror=()=>no(new Error('AI가 그린 그림(SVG)을 읽지 못했습니다'));im.src=XA.svgUrl(v)})},
 async svgTo(id,v){try{const b=await XA.svgPng(v);await XM.imgAdd(id,[new File([b],'AI그림.png',{type:'image/png'})]);return true}catch(e){alert('그림을 넣지 못했습니다: '+e.message);return false}},
 async figAdd(mi,k){const f=XA.L()[mi]?.figs?.[k],it=XM.it(XSEL);if(!f||!it)return alert('그림을 넣을 문항을 왼쪽에서 고르세요.');await XA.svgTo(it.id,f.svg);f._st='done';XM.save();XA.draw();msg(QC.label(it)+'에 그림을 넣었습니다 — 크기는 그림 칸에서 고치세요.')},
 /* 채팅칸에 붙여넣은 그림: 긴 변 1600px로 줄여 AI에 함께 보냄 */
 async attach(F){for(const f of F){try{const bm=await createImageBitmap(f),k=Math.min(1,1600/Math.max(bm.width,bm.height)),c=document.createElement('canvas');c.width=Math.round(bm.width*k);c.height=Math.round(bm.height*k);c.getContext('2d').drawImage(bm,0,0,c.width,c.height);XA.att.push(c.toDataURL('image/jpeg',.9))}catch{}}XA.att=XA.att.slice(-4);XA.drawAtt()},
 drawAtt(){const e=$('#xaatt');if(e)e.innerHTML=XA.att.map((u,k)=>`<span><img src="${u}" alt=""><button onclick="XA.att.splice(${k},1);XA.drawAtt()" title="빼기">✕</button></span>`).join('')+(XA.att.length?'<small>이 그림을 메시지와 함께 보냅니다</small>':'')},
 fromEdits(cur,E){const d={kind:cur.kind,type:cur.type,diff:cur.diff,ch:[],box:[],ok:[],subs:[]};
  for(const e of E){const p=e.field.split('.'),v=e.after;
   if(p.length===1&&['stem','ask','exp','tbl'].includes(p[0]))d[p[0]]=v;else if(p[0]==='ans')d.ans=v;
   else if(p[0]==='ch')d.ch[+p[1]]=v;else if(p[0]==='box'&&p[2]==='t')d.box[+p[1]]=v;else if(p[0]==='box'&&p[2]==='ok'){if(/true|옳|1/.test(v))d.ok.push(+p[1])}
   else if(p[0]==='subs'){const k=+p[1];d.subs[k]=d.subs[k]||{};d.subs[k][p[2]]=p[2]==='pts'?+String(v).replace(/[^\d.]/g,''):v}}
  d.ch=[...d.ch].map(x=>x||'');d.box=[...d.box].map(x=>x||'');d.subs=[...d.subs].map(x=>x||{});if(!d.box.length)delete d.box;return d},
 /* AI가 준 문항 → 앱 문항 */
 mk(d){const cv=s=>QC.conv('',String(s??'')),kind=d.kind==='sa'?'sa':'mc';let type=kind==='sa'?'sa':(['simple','box','dialog','data','exp'].includes(d.type)?d.type:'simple');
  const it=XM.newItem(kind,type);it.stem=cv(d.stem);it.ask=cv(d.ask);/* v32: 자료 표 */it.tbl=XM.tblNorm(d.tbl);if(!it.tbl){const m=XM.tblFromStem(it.stem);if(m){it.stem=m.stem;it.tbl=m.tbl}}if(it.tbl&&kind==='mc'&&type==='simple')it.type=type='data';it.diff=['상','중','하'].includes(d.diff)?d.diff:'중';if(+d.pts>0)it.pts=+d.pts;it.why=String(d.why||'');if(/<svg[\s>]/i.test(String(d.svg||'')))it.svg=XA.clean(d.svg);
  if(kind==='mc'){const ok=new Set([].concat(d.ok??[]).map(Number));
   if(type==='dialog'&&Array.isArray(d.dia)&&d.dia.length)it.dia=d.dia.slice(0,5).map((x,k)=>({who:String(x?.who||'ABCDE'[k]),t:cv(x?.t),ok:!!x?.ok}));
   else if(type!=='simple'&&Array.isArray(d.box)&&d.box.length)it.box=d.box.slice(0,4).map((x,k)=>({t:cv(String(x).replace(/^\s*[ㄱ-ㅎ]\s*[.)]\s*/,'')),ok:ok.has(k)}));
   else{if(type!=='data')it.type='simple';it.box=it.box.map(b=>({t:'',ok:false}))}
   if(Array.isArray(d.ch)&&d.ch.length)it.ch=d.ch.slice(0,5).map(c=>cv(String(c).replace(/^\s*[①②③④⑤]\s*/,''))).concat(['','','','','']).slice(0,5);
   if(!XM.isCombo(it)){const a=String(d.ans??'').match(/[1-5①②③④⑤]/);if(a)it.ans=/[1-5]/.test(a[0])?+a[0]:'①②③④⑤'.indexOf(a[0])+1}
   XM.autoCombo(it)}
  else{const S=Array.isArray(d.subs)&&d.subs.length?d.subs:[{t:d.ask||'',ans:d.ans||'',crit:''}];it.subs=S.slice(0,6).map(s=>({t:cv(s?.t),pts:+s?.pts||0,lines:3,ans:cv(s?.ans),crit:String(s?.crit||'')}))}
  return it},
 /* v22: 설계로 만든 빈 칸이 있으면 거기에(지금 고른 빈 칸 먼저), 없으면 끝에 새로 */
 slot(kind){const cur=XM.it(XSEL);return cur&&cur.kind===kind&&XM.isBlank(cur)?cur:XC.items.find(i=>i.kind===kind&&XM.isBlank(i))||null},
 tgt(kind){const s=XA.slot(kind);return s?`${QC.label(s)} 빈 칸에 넣기`:'새 문항으로 넣기'},
 fillIn(dst,src){const keep={id:dst.id,imgs:dst.imgs,std:dst.std,area:dst.area,by:dst.by,pts:dst.pts,tbl:dst.tbl,grpN:dst.grpN};const nw=JSON.parse(JSON.stringify(src));delete nw.why;delete nw._st;delete nw.svg;
  for(const k2 of Object.keys(dst))delete dst[k2];Object.assign(dst,nw,keep);if(!(+dst.pts>0)&&+src.pts>0)dst.pts=+src.pts;if(dst.kind==='sa'&&src.subs?.some(s=>+s.pts>0))dst.subs=JSON.parse(JSON.stringify(src.subs));delete dst._st},
 add(mi,k){const m=XA.L()[mi],src=m?.items?.[k];if(!src)return;const s=XA.slot(src.kind);let it;
  if(s){XA.fillIn(s,src);it=s}else{it=JSON.parse(JSON.stringify(src));it.id=uid();delete it.why;delete it._st;delete it.svg;if(it.kind==='mc'){const n=XC.items.filter(i=>i.kind==='mc').length;XC.items.splice(n,0,it)}else XC.items.push(it)}
  if(src.svg)XA.svgTo(it.id,src.svg);src._st='added';XSEL=it.id;if(it.kind==='mc')XM.redist();else{XM.save();XM.body()}XA.draw();msg(`${QC.label(it)}에 넣었습니다 — 가운데에서 확인하고 고치세요.`)},
 addAll(mi){const m=XA.L()[mi];(m?.items||[]).forEach((x,k)=>{if(!x._st)XA.add(mi,k)})},
 repl(mi,k){const m=XA.L()[mi],src=m?.items?.[k],cur=XM.it(XSEL);if(!src||!cur)return;if(src.kind!==cur.kind)return alert('지금 문항과 종류(객관식/서술형)가 달라 덮어쓸 수 없습니다. 새 문항으로 넣으세요.');
  if(!XM.isBlank(cur)&&!confirm(`지금 문항(${QC.label(cur)})의 내용을 이 제안으로 바꿀까요? 그림·성취기준·배점은 그대로 둡니다.`))return;
  XA.fillIn(cur,src);if(src.svg)XA.svgTo(cur.id,src.svg);src._st='repl';if(cur.kind==='mc')XM.redist();else{XM.save();XM.body()}XA.draw();msg('지금 문항을 바꿨습니다.')},
 edit(mi,k){const m=XA.L()[mi],e=m?.edits?.[k],it=XM.it(m?.on||XSEL);if(!e||!it)return alert('그 문항을 찾지 못했습니다.');const v=QC.newVal(it,e);
  if(v==null)return alert('그 칸에서 바꿀 글을 찾지 못했습니다(그 사이 글이 바뀌었을 수 있습니다). 고친 글을 직접 옮겨 넣으세요.');
  e.prev=e.field==='ans'?it.ans:String(XM.get(it,e.field)??'');if(e.field==='ans')it.ans=v;else XM.put(it,e.field,v);e.st='done';XM.autoCombo(it);XSEL=it.id;XM.save();XM.body();XA.draw()},
 undo(mi,k){const m=XA.L()[mi],e=m?.edits?.[k],it=XM.it(m?.on);if(!e||!it||e.st!=='done')return;if(e.field==='ans')it.ans=e.prev;else XM.put(it,e.field,e.prev);e.st='';XM.autoCombo(it);XM.save();XM.body();XA.draw()},
 editAll(mi){const m=XA.L()[mi];(m?.edits||[]).forEach((e,k)=>{if(!e.st)XA.edit(mi,k)})},
 pv(it){try{return XM.itemPv(it,false).replace(/(>)\s*0\.\s*/,'$1').replace(/서술형 0\]/,'서술형]').replace(/(^|>|\s)0-(\d+)\)/g,'$1$2)')}catch{return esc(XM.plain(it.stem||'')+' '+XM.plain(XM.askText(it)||''))}},
 draw(){const e=$('#xalog');if(!e)return;const L=XA.L(),b=(t,f,c='ghost')=>`<button class="btn ${c} sm" onclick="${f}">${t}</button>`;
  e.innerHTML=(L.length?'':`<div class="xa-empty"><b>문항 개발을 AI와 대화로 하세요.</b><br>지금 보고 있는 문항과 시험 정보를 AI가 함께 봅니다. 아래 단추를 누르거나 원하는 것을 쓰세요.<br><br>예) "에너지 전환 성취기준으로 객관식 3문항 만들어 줘"<br>예) 한글에서 복사한 문제를 붙여넣고 "문항으로 넣어 줘"</div>`)+
   L.map((m,i)=>m.r==='u'?`<div class="xa-m u">${m.nimg?`<small>🖼 그림 ${m.nimg}장</small><br>`:''}${esc(m.t).replace(/\n/g,'<br>')}</div>`:`<div class="xa-m a${m.err?' err':''}">${esc(m.t).replace(/\n/g,'<br>')}
    ${(m.edits||[]).length?`<div class="xa-ed"><div class="f"><b>수정 제안 ${m.edits.length}곳</b>${XM.it(m.on)?` <small>(${esc(QC.label(XM.it(m.on)))})</small>`:''}<span class="xsp"></span>${m.edits.some(x=>!x.st)?b('모두 적용',`XA.editAll(${i})`,'vio'):''}</div>${m.edits.map((x,k)=>`<div class="xa-e${x.st?' done':''}"><small>${esc(XM.it(m.on)?QC.fname(XM.it(m.on),x.field):x.field)}${x.why?' — '+esc(x.why):''}</small>${x.before?`<del>${esc(x.before)}</del>`:''}<ins>${esc(x.after)}</ins>${x.st?b('↶ 되돌리기',`XA.undo(${i},${k})`):b('적용',`XA.edit(${i},${k})`)}</div>`).join('')}</div>`:''}
    ${(m.items||[]).map((x,k)=>`<div class="xa-it${x._st?' done':''}"><div class="f"><b>제안 문항 ${k+1}</b><small>${x.kind==='sa'?'서술형':(XT.find(t=>t[0]===x.type)||[,''])[1]} · ${esc(x.diff||'')}</small><span class="xsp"></span>${x._st?`<small>${x._st==='added'?'✔ 넣음':'✔ 바꿈'}</small>`:b('➕ '+XA.tgt(x.kind),`XA.add(${i},${k})`,'vio')+(XM.it(XSEL)&&XM.it(XSEL).kind===x.kind&&XA.slot(x.kind)!==XM.it(XSEL)?b(`지금 문항(${esc(QC.label(XM.it(XSEL)))})에 덮어쓰기`,`XA.repl(${i},${k})`):'')}</div><div class="xa-pv">${XA.pv(x)}${x.svg?`<img class="xa-fig" src="${XA.svgUrl(x.svg)}" alt="">`:''}</div>${x.why?`<small class="hint">${esc(x.why)}</small>`:''}</div>`).join('')}
    ${(m.figs||[]).map((f,k)=>`<div class="xa-it${f._st?' done':''}"><div class="f"><b>그림 ${k+1}</b><small>${esc(f.cap)}</small><span class="xsp"></span>${f._st?'<small>✔ 문항에 넣음</small>':b('🖼 '+(XM.it(XSEL)?QC.label(XM.it(XSEL))+'에 넣기':'문항에 넣기'),`XA.figAdd(${i},${k})`,'vio')}</div><img class="xa-fig" src="${XA.svgUrl(f.svg)}" alt=""></div>`).join('')}
    ${(m.items||[]).filter(x=>!x._st).length>1?`<div class="f">${b('➕ 제안 문항 모두 넣기',`XA.addAll(${i})`,'vio')}</div>`:''}</div>`).join('')+
   (XA.busy?'<div class="xa-m a">⏳ 생각하는 중…</div>':'');
  e.scrollTop=e.scrollHeight;const s=$('#xasend');if(s)s.disabled=XA.busy;const n=$('#xam');if(n)n.textContent=XA.mname()}
};
XA.init();document.addEventListener('paste',e=>{if(!XC||$('#exam').hidden||XTAB!=='items'||document.querySelector('dialog[open]'))return;const cd=e.clipboardData;if(!cd||String(cd.getData('text/plain')||'').trim())return;const F=[...(cd.files||[])].filter(f=>/^image\//.test(f.type));if(!F.length)return;e.preventDefault();if(e.target.closest&&e.target.closest('#xchat'))XA.attach(F);else{const it=XM.it(XSEL);if(!it)return alert('그림을 넣을 문항을 왼쪽에서 고르세요.');XM.imgAdd(it.id,F).then(()=>msg(QC.label(it)+'에 붙여넣은 그림을 넣었습니다.'))}});/* v42.2 수행평가: 학생 한 명만 보는 중 Shift+Enter = ✔ 확인 · 다음 (글 칸에서는 안 됨) */
document.addEventListener('keydown',e=>{if(e.key!=='Enter'||!e.shiftKey||e.ctrlKey||e.altKey||document.querySelector('dialog[open]')||/^(TEXTAREA|INPUT|SELECT)$/.test(e.target?.tagName||'')||e.target?.isContentEditable)return;try{if(!WSCUR||!pfOn())return;const v=$('#pf')?.value;if(!v)return;const i=+v-1;if(!S.pages[i])return;e.preventDefault();PF.flags(S.pages[i]).length?PF.okNext(i):(PF.nextI(i)>=0&&PF.goStu(PF.nextI(i)))}catch(x){}});
document.addEventListener('selectionchange',()=>{if(XC&&XTAB==='items')XM.fmtBar()});
window.addEventListener('resize',()=>{if(XC&&XTAB==='items'&&$('#xdesk'))XM.tpLay()});
document.addEventListener('keydown',e=>{if(!XC||$('#exam').hidden||XTAB!=='items'||!e.altKey||document.querySelector('dialog[open]'))return;if(e.key==='ArrowDown'){e.preventDefault();XM.go(1)}else if(e.key==='ArrowUp'){e.preventDefault();XM.go(-1)}});
