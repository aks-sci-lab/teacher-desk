/* ===== 통합 평가 도우미 v8 (1단계): 성취기준 · 서술형 출제(문제 → 모범답안 → 채점기준 AI 초안) · 수식(간이 표기 · 규칙 검사) =====
   공통 자료 모델 DM=1 — 성취기준과 기준(모범답안·루브릭)을 한 번 만들고 출제 → 채점 → (2단계) 세특이 같은 id를 가리킴
   ▸ 성취기준 목록(모든 평가 공용, 편의용): DB 'essay-grader' 키 'STD' = {ver:1, list:[Std]}
       Std = {id, code:'[10통과2-03-01]', text:'성취기준 문장', subj:'과목', lv:{A:'성취수준 설명',…}(선택), at}
   ▸ 평가 자료 S(평가마다, 예전과 같은 곳에 저장): S.dm=1, S.std=[Std 사본](이 평가에서 쓰는 것 — 백업·다른 컴퓨터에서도 그대로)
       q.std=[Std.id]          문항(서술형·수행 공통)이 평가하는 성취기준
       q.mk={intent,lvl,src,at} 출제 정보(출제 의도·난이도·AI 초안 여부)
       q.mx={ans,tol,unit,sig,noUnit,steps:[],chain}  수식 채점 설정(유형 '수식 포함'만) — 최종 답 / 풀이 단계 / 단위·유효숫자 3갈래
       r.mx={fa,final,unit,sig,n}   채점할 때 앱이 규칙으로 검사한 결과(참고용 기록)
   ▸ 다음 단계에서 붙일 자리(지금은 쓰지 않음, 같은 S 안에 더함): S.plan(평가 계획 id, 3단계) · S.roster(학생 명부, 2단계 — 기기에만)
       q.rub[k].std(수행 요소별 성취기준, 3단계) · r.ev(채점 근거 인용, 2단계) · S.form(활동지 양식·칸 위치, 3단계) · r.cells(칸 답, 3단계) · r.src(입력 출처, 4단계) · S.sek(세특, 2단계)
   예전 버전(v7 이하)으로 열어도 새 칸은 무시되고 나머지는 그대로 동작함 */
const DM=1;
let STDL={ver:1,list:[]};
async function stdLoad(){try{const d=await tx('k','readonly',s=>s.get('STD'),DBM);if(d&&Array.isArray(d.list))STDL=d}catch(e){console.warn(e)}}
let stdT=0;function stdSave(now){clearTimeout(stdT);const f=()=>tx('k','readwrite',s=>{s.put(STDL,'STD')},DBM).catch(e=>msg('⚠ 성취기준 목록 저장 실패: '+e.message));if(now)return f();stdT=setTimeout(f,600)}
const stdKey=s=>String(s?.code||'').replace(/\s+/g,'')||String(s?.text||'').replace(/\s+/g,'').slice(0,40);
/* 평가·백업에 든 성취기준을 공용 목록에 합침(같은 코드면 그대로 둠) */
function stdMerge(A){let n=0;for(const s of A||[]){if(!s||!(s.code||s.text))continue;const k=stdKey(s),o=STDL.list.find(x=>x.id===s.id||stdKey(x)===k);if(o){if(!o.text&&s.text){o.text=s.text;n++}continue}STDL.list.push({...clone(s),id:s.id||uid()});n++}if(n)stdSave();return n}
const stdById=id=>(S.std||[]).find(s=>s.id===id)||STDL.list.find(s=>s.id===id);
const stdLab=s=>s?((s.code?s.code+' ':'')+String(s.text||'').slice(0,46)+(String(s.text||'').length>46?'…':'')):'(지워진 성취기준)';
function stdUse(id,on){S.std=S.std||[];if(on){const s=STDL.list.find(x=>x.id===id)||stdById(id);if(s&&!S.std.some(x=>x.id===id))S.std.push(clone(s))}else S.std=S.std.filter(x=>x.id!==id)}
const qStd=q=>(q?.std||[]).map(stdById).filter(Boolean);
const stdTxt=q=>qStd(q).map(s=>`${s.code||''} ${s.text||''}`.trim()).join('\n');
const ctxTxt=()=>{const w=WSCUR||{};return[w.subj?`과목·학년: ${w.subj}`:'',w.year?`${w.year}학년도 ${w.sem}학기${w.term?' '+w.term+'고사':''}`:''].filter(Boolean).join(' · ')};
const TYN=t=>(TYPES.find(x=>x[0]==t)||[,'일반 서술'])[1];
PURP.unshift([/서술형 평가 출제 보조/,'출제 초안'],[/성취기준만 골라/,'성취기준 정리']);

/* ===== 성취기준 창: 붙여넣기(코드로 읽기 · AI 정리) → 확인 → 목록에 추가, 이 평가에서 쓸 것 고르기 ===== */
let STP=[],STQ='';
function stdOpen(){STP=[];stdRender();if(!$('#stdd').open)$('#stdd').showModal()}
function stdRender(){const W=!!WSCUR;
 $('#stdb').innerHTML=`<section class="stdsec"><h4>① 교육과정 문서에서 붙여넣기</h4><p class="hint">교육과정 문서(PDF·한글)의 성취기준 부분을 복사해 붙여넣으세요. <b>[10통과2-03-01]</b>처럼 코드가 있으면 AI 없이 읽고, 표·줄바꿈이 섞여 읽기 어려우면 🤖 AI로 정리합니다(교육과정 글만 보내고 학생 정보는 보내지 않습니다). 앱에 성취기준을 넣어 두지 않는 것은 코드·문구가 틀릴 수 있어서입니다.</p>
  <textarea id="stdt" rows="4" placeholder="예: [10통과2-03-01] 에너지가 다양한 형태로 전환되는 과정을 설명하고 ..."></textarea>
  <div class="f">과목 <input id="stds" value="${esc(WSCUR?.subj||'')}" placeholder="예: 통합과학2" style="width:170px"><button class="btn" onclick="stdRule()">🔍 코드로 읽기 (AI 없음)</button><button class="btn vio" onclick="go(stdAIgo)">🤖 AI로 정리</button><button class="btn ghost sm" onclick="stdManual()">+ 직접 하나 쓰기</button></div><div id="stdpv"></div></section>
 <section class="stdsec"><h4>② 성취기준 목록 <small id="stdh"></small></h4><p class="hint">목록은 모든 평가가 함께 씁니다.${W?' <b>사용</b>을 체크한 것만 이 평가의 문항에 연결할 수 있습니다(백업 파일에도 함께 들어감).':''}</p><input id="stdq" placeholder="찾기 (코드·내용·과목)" value="${esc(STQ)}" oninput="STQ=this.value;stdListR()" style="width:100%"><div id="stdl"></div></section>`;
 stdPvR();stdListR()}
function stdPvR(){const W=!!WSCUR,e=$('#stdpv');if(!e)return;e.innerHTML=STP.length?`<div class="stdpv">${STP.map((s,k)=>`<div class="stdr"><input type="checkbox" ${s.on?'checked':''} onchange="STP[${k}].on=this.checked;stdPvN()"><input value="${esc(s.code)}" placeholder="코드" style="width:150px" oninput="STP[${k}].code=this.value"><textarea rows="2" oninput="STP[${k}].text=this.value">${esc(s.text)}</textarea><small>${s.warn?`<span class="pgw">${esc(s.warn)}</span>`:s.dup?'이미 목록에 있음':''}</small></div>`).join('')}
  <p class="f"><span class="hint">읽은 결과를 원문과 비교해 고친 뒤 추가하세요.</span><span style="flex:1"></span><button class="btn ghost" onclick="STP=[];stdPvR()">지우기</button><button class="btn vio" id="stdaddb" onclick="stdAdd()"></button></p></div>`:'';stdPvN()}
function stdPvN(){const b=$('#stdaddb');if(b)b.textContent=`✅ 체크한 ${STP.filter(s=>s.on).length}개 추가${WSCUR?' (이 평가에서도 사용)':''}`}
function stdListR(){const W=!!WSCUR,use=new Set((S.std||[]).map(s=>s.id)),cnt=id=>(S.qs||[]).filter(q=>(q.std||[]).includes(id)).length,qq=STQ.trim().toLowerCase();
 const L=STDL.list.filter(s=>!qq||`${s.code} ${s.text} ${s.subj||''}`.toLowerCase().includes(qq)).sort((a,b)=>(W?(use.has(b.id)?1:0)-(use.has(a.id)?1:0):0)||String(a.subj||'').localeCompare(String(b.subj||''),'ko')||String(a.code).localeCompare(String(b.code),'ko',{numeric:true}));
 const h=$('#stdh');if(h)h.textContent=`${STDL.list.length}개${W?` · 이 평가에서 사용 ${use.size}개`:''}`;
 const e=$('#stdl');if(!e)return;e.innerHTML=L.length?L.map(s=>`<div class="stdr${W&&use.has(s.id)?' on':''}">${W?`<label title="이 평가의 문항에 연결할 수 있게 합니다"><input type="checkbox" ${use.has(s.id)?'checked':''} onchange="stdUse(${ja(s.id)},this.checked);save();stdListR()"> 사용</label>`:''}<input value="${esc(s.code)}" placeholder="코드" style="width:150px" oninput="stdEdit(${ja(s.id)},'code',this.value)"><textarea rows="1" oninput="stdEdit(${ja(s.id)},'text',this.value)">${esc(s.text)}</textarea><small>${esc(s.subj||'')}${W&&cnt(s.id)?` · 문항 ${cnt(s.id)}개`:''}</small><button class="btn ghost sm" style="color:var(--red)" onclick="stdDel(${ja(s.id)})" title="목록에서 지우기">🗑</button></div>`).join(''):'<p class="hint">아직 성취기준이 없습니다. 위에 붙여넣어 추가하세요.</p>'}
function stdEdit(id,k,v){const s=STDL.list.find(x=>x.id===id);if(s)s[k]=v;const c=(S.std||[]).find(x=>x.id===id);if(c)c[k]=v;stdSave();if(c){clearTimeout(tm);tm=setTimeout(save,500)}}
async function stdDel(id){const s=STDL.list.find(x=>x.id===id),n=(S.qs||[]).filter(q=>(q.std||[]).includes(id)).length;if(!s)return;
 if(!await appConfirm(`성취기준 ${s.code||''}을(를) 목록에서 지울까요?${n?`\n\n이 평가의 문항 ${n}개에 연결되어 있습니다. 목록에서만 지우고, 이 평가에 든 사본과 문항 연결은 남깁니다.`:''}`))return;STDL.list=STDL.list.filter(x=>x.id!==id);stdSave(true);stdListR()}
function stdPrep(A,src){const nz=t=>String(t||'').replace(/\s+/g,''),S0=nz(src);STP=A.map(s=>({on:true,code:String(s.code||'').trim(),text:String(s.text||'').replace(/\s+/g,' ').trim(),lv:s.lv||{},subj:$('#stds')?.value.trim()||'',dup:STDL.list.some(x=>stdKey(x)===stdKey(s)),warn:src&&s.text&&!S0.includes(nz(s.text).slice(0,24))?'⚠ 원문에서 같은 문장을 찾지 못함 — 확인 필요':''})).filter(s=>s.code||s.text);STP.forEach(s=>{if(s.dup)s.on=false});stdPvR()}
/* 코드로 읽기: [코드] 뒤의 글을 다음 [코드] 또는 빈 줄 전까지 */
function stdParse(t){t=String(t||'').replace(/\r/g,'');const M=[...t.matchAll(/\[\s*(\d{1,2}[^\[\]\n]{1,18}?\d{2})\s*\]/g)],out=[];
 M.forEach((m,k)=>{let b=t.slice(m.index+m[0].length,k+1<M.length?M[k+1].index:t.length);b=b.split(/\n\s*\n/)[0].replace(/\s+/g,' ').trim();if(b)out.push({code:'['+m[1].replace(/\s+/g,'')+']',text:b.slice(0,500)})});return out}
function stdRule(){const t=$('#stdt').value;if(!t.trim())return void appAlert('성취기준 글을 붙여넣으세요.');const A=stdParse(t);if(!A.length)return void appAlert('[코드] 형식의 성취기준을 찾지 못했습니다. 🤖 AI로 정리를 쓰거나 "+ 직접 하나 쓰기"로 넣으세요.');stdPrep(A,t);msg(`성취기준 ${A.length}개를 읽었습니다 — 확인 후 추가하세요.`)}
async function stdAIgo(){const t=$('#stdt').value;if(!t.trim())throw new Error('성취기준 글을 붙여넣으세요.');msg('AI가 성취기준을 정리하는 중…');
 const d=await llm([{type:'text',text:`교육과정 문서에서 붙여넣은 글입니다. 성취기준만 골라 JSON만 출력하세요: {"items":[{"code":"[코드] 그대로","text":"성취기준 문장 그대로","lv":{"A":"성취수준 A 설명(문서에 있을 때만)"}}]}
규칙: 문서에 있는 코드·문장을 글자 그대로 옮기세요. 문서에 없는 성취기준·코드·문장을 지어내지 마세요. 해설·고려사항·탐구 활동 예시는 빼세요. 성취수준 설명이 없으면 lv는 빈 객체로 두세요.${$('#stds').value.trim()?'\n과목: '+$('#stds').value.trim():''}\n\n[붙여넣은 글]\n${t.slice(0,15000)}`}],'think',false,{temp:0});
 const A=[].concat(d?.items||d?.standards||[]).filter(x=>x&&(x.code||x.text)).map(x=>({code:String(x.code||'').trim(),text:String(x.text||'').trim(),lv:Object.fromEntries(Object.entries(x.lv&&typeof x.lv=='object'?x.lv:{}).filter(([,v])=>String(v||'').trim()))}));
 if(!A.length)throw new Error('AI가 성취기준을 찾지 못했습니다.');stdPrep(A,t);msg(`AI가 성취기준 ${A.length}개를 정리했습니다 — 원문과 비교해 확인한 뒤 추가하세요.`)}
function stdManual(){STP.push({on:true,code:'',text:'',lv:{},subj:$('#stds')?.value.trim()||''});stdPvR()}
function stdAdd(){const L=STP.filter(s=>s.on&&(s.code.trim()||s.text.trim()));if(!L.length)return void appAlert('추가할 성취기준을 체크하세요.');let n=0;
 for(const s of L){const k=stdKey(s);let o=STDL.list.find(x=>stdKey(x)===k);if(!o){o={id:uid(),code:s.code.trim(),text:s.text.trim(),subj:s.subj,lv:s.lv||{},at:Date.now()};STDL.list.push(o);n++}if(WSCUR)stdUse(o.id,true)}
 stdSave(true);if(WSCUR)save();STP=[];$('#stdt').value='';stdPvR();stdListR();msg(`성취기준 ${n}개를 목록에 추가했습니다${WSCUR?` · 이 평가에서 사용 ${(S.std||[]).length}개`:''}.`)}

/* ===== 간이 표기 → LaTeX: $ 사이에 x^2, a/b, sqrt(x), pi, vec(F), 30deg 처럼 치면 칸을 벗어날 때 LaTeX로 바꿔 저장(미리보기는 바로) ===== */
const TEXG='alpha|beta|gamma|delta|Delta|epsilon|theta|lambda|mu|pi|rho|sigma|Sigma|tau|phi|omega|Omega';
function texConv(s){s=String(s??'');if(!s.includes('$'))return s;return s.replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g,(m,a,b)=>a!=null?'$$'+easyTex(a)+'$$':'$'+easyTex(b)+'$')}
function parEnd(s,i){const o=s[i],c=o=='('?')':o=='{'?'}':']';let d=0;for(let k=i;k<s.length;k++){if(s[k]==o)d++;else if(s[k]==c&&--d==0)return k}return-1}
function parStart(s,i){const c=s[i],o=c==')'?'(':c=='}'?'{':'[';let d=0;for(let k=i;k>=0;k--){if(s[k]==c)d++;else if(s[k]==o&&--d==0)return k}return-1}
const unpar=t=>{t=t.trim();if(t[0]=='('&&parEnd(t,0)==t.length-1)return t.slice(1,-1);return t};
/* 보이는 대로 입력창(키보드 (a)/(b), sqrt(…))에서 생기는 군더더기 괄호와 f^-1(x) 위첨자 끌림을 정리 */
function texTidy(t){t=String(t||'');
 const grp=(s,k)=>{let d=0;for(let j=k;j<s.length;j++){if(s[j]=='\\'){j++;continue}if(s[j]=='{')d++;else if(s[j]=='}'){d--;if(!d)return j}}return -1};
 for(let g=0;g<60;g++){let hit=false;
  for(const m of t.matchAll(/\\(frac|sqrt)\{|\}\{/g)){const k=m.index+m[0].length-1,e=grp(t,k);if(e<0)continue;const in_=t.slice(k+1,e);
   const L=/^\\left\(/,R=/\\right\)$/;if(!L.test(in_)||!R.test(in_))continue;const body=in_.slice(6,-7);
   let d=0,ok=true;for(const x of body.matchAll(/\\left|\\right/g)){d+=x[0]=='\\left'?1:-1;if(d<0){ok=false;break}}if(!ok||d)continue;
   if(m[0]=='}{'&&!/\\frac\{/.test(t.slice(0,m.index+1).slice(-200)))continue;
   t=t.slice(0,k+1)+body+t.slice(e);hit=true;break}
  if(!hit)break}
 t=t.replace(/\^\{(-1)\\left\(([^{}]*?)\\right\)\}/g,'^{$1}\\left($2\\right)');
 /* 키 큰 내용(분수·루트·합 등)이 없는 \left( … \right)는 보통 괄호로: f(x) 사이가 벌어지지 않게 */
 for(let g=0;g<40;g++){const m=/\\left\(((?:(?!\\left|\\right).)*?)\\right\)/.exec(t);if(!m)break;const tall=/\\(frac|dfrac|sqrt|sum|int|prod|lim|begin|overline)|\^\{[^}]*[\^_]/.test(m[1]);t=t.slice(0,m.index)+(tall?'\\left⦅'+m[1]+'\\right⦆':'('+m[1]+')')+t.slice(m.index+m[0].length)}
 return t.replace(/⦅/g,'(').replace(/⦆/g,')')}
function easyTex(t){let s=String(t),g=0;const raw=!s.includes('\\');
 if(raw){s=s.replace(/\{([^{}|]+)\|([^{}]+)\}/g,(_,a,b)=>`\\left\\lbrace ${a.trim()}\\mid ${b.trim()}\\right\\rbrace`).replace(/([A-Za-z)])\s+o\s+([A-Za-z(])/g,'$1\\circ $2');/* 분수: a/b, (a+b)/2, sqrt(x)/2 — 연산자 범위가 모호하면 괄호를 쓰도록 미리보기로 확인 */
  while(g++<40){let k=-1;for(let j=0,d=0;j<s.length;j++){const c=s[j];if(c=='('||c=='{')d++;else if(c==')'||c=='}')d--;else if(c=='/'&&d==0){k=j;break}}if(k<0)break;
   let a=k-1;while(a>=0&&s[a]==' ')a--;let L0;if(a>=0&&(s[a]==')'||s[a]=='}')){L0=parStart(s,a);if(L0<0)break;while(L0>0&&/[A-Za-z]/.test(s[L0-1]))L0--}else{L0=a;while(L0>=0&&/[A-Za-z0-9.^_]/.test(s[L0]))L0--;L0++}
   let b=k+1;while(b<s.length&&s[b]==' ')b++;let R1;if(s[b]=='('){R1=parEnd(s,b)}else{R1=b;while(R1<s.length&&/[A-Za-z0-9.]/.test(s[R1]))R1++;if(s[R1]=='('&&/[A-Za-z]$/.test(s.slice(b,R1)))R1=parEnd(s,R1);else R1--;while(R1>=0&&(s[R1+1]=='^'||s[R1+1]=='_')){const n=R1+2;if(s[n]=='(')R1=parEnd(s,n);else{let m=n;while(m<s.length&&/[A-Za-z0-9.]/.test(s[m]))m++;R1=m-1}}}
   if(L0>a||R1<b||R1<0)break;const A=s.slice(L0,a+1),B=s.slice(b,R1+1);s=s.slice(0,L0)+`\\frac{${unpar(A)}}{${unpar(B)}}`+s.slice(R1+1)}
  s=s.replace(/\^(\d{2,}|-\d+)/g,'^{$1}').replace(/_(\d{2,}|[A-Za-z]{2,})/g,'_{$1}')}
 for(const[op,cl]of[['^(','^{'],['_(','_{']])while(g++<80){const k=s.indexOf(op);if(k<0)break;const e=parEnd(s,k+1);if(e<0)break;s=s.slice(0,k)+cl+s.slice(k+2,e)+'}'+s.slice(e+1)}
 const call=(nm,f)=>{const re=new RegExp('(^|[^\\\\A-Za-z])'+nm+'\\(');for(let n=0;n<30;n++){const m=re.exec(s);if(!m)break;const st=m.index+m[1].length,o=st+nm.length,e=parEnd(s,o);if(e<0)break;s=s.slice(0,st)+f(s.slice(o+1,e))+s.slice(e+1)}};
 call('sqrt',x=>`\\sqrt{${x}}`);call('vec',x=>`\\vec{${x}}`);call('abs',x=>`\\left|${x}\\right|`);call('bar',x=>`\\overline{${x}}`);
 s=s.replace(/(^|[^\\A-Za-z])(sin|cos|tan|log|ln|exp)(?=\s*\(|\s+[A-Za-z0-9])/g,'$1\\$2').replace(new RegExp('(^|[^\\\\A-Za-z])('+TEXG+')(?![A-Za-z])','g'),'$1\\$2')
  .replace(/(\d)\s*deg\b/g,'$1^{\\circ}').replace(/\+-/g,'\\pm ').replace(/>=/g,'\\ge ').replace(/<=/g,'\\le ').replace(/!=/g,'\\ne ').replace(/->/g,'\\rightarrow ').replace(/~=/g,'\\approx ').replace(/\*/g,'\\times ');
 return s}

/* ===== 수식 계산(최종 답 비교용): LaTeX·간이 표기 식을 계산 함수로. 못 읽으면 null ===== */
function texNorm(s){s=easyTex(String(s||'').replace(/^\$+|\$+$/g,''));let g=0;
 const rep=(nm,n,f)=>{for(;g<200;g++){const k=s.indexOf(nm);if(k<0)return;let p=k+nm.length,opt='';if(s[p]=='['){const e=parEnd(s,p);opt=s.slice(p+1,e);p=e+1}const A=[];for(let j=0;j<n;j++){while(s[p]==' ')p++;if(s[p]!='{'){A.push(s[p]||'');p++;continue}const e=parEnd(s,p);if(e<0)return;A.push(s.slice(p+1,e));p=e+1}s=s.slice(0,k)+f(A,opt)+s.slice(p)}};
 s=s.replace(/_\{([A-Za-z0-9]+)\}/g,'_$1').replace(/\\(left|right|displaystyle|,|;|!|:|quad)/g,' ').replace(/\\(mathrm|text|mathbf|operatorname)\{([^{}]*)\}/g,' $2 ');
 for(const f of['\\dfrac','\\tfrac','\\frac'])rep(f,2,A=>`((${A[0]})/(${A[1]}))`);rep('\\sqrt',1,(A,o)=>o?`((${A[0]})^(1/(${o})))`:`sqrt(${A[0]})`);rep('\\vec',1,A=>A[0]);rep('\\overline',1,A=>A[0]);
 s=s.replace(/\^\{?\\circ\}?|°/g,'').replace(/\\(times|cdot)/g,'*').replace(/\\div/g,'/').replace(/[×·]/g,'*').replace(/÷/g,'/').replace(/[−–]/g,'-').replace(/\\(sin|cos|tan|ln|log|exp)/g,'$1').replace(new RegExp('\\\\('+TEXG+')','g'),'$1').replace(/[{}]/g,m=>m=='{'?'(':')');
 return/\\/.test(s)?null:s}
function texFn(src){const s=texNorm(src);if(s==null)return null;const T=[];const re=/\s*(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z]+(?:_(?:\d+|[A-Za-z]))?|[-+*/^(),=])/gy;let m,p=0;
 while(p<s.length){re.lastIndex=p;m=re.exec(s);if(!m){if(/^\s*$/.test(s.slice(p)))break;return null}T.push(m[1]);p=re.lastIndex}
 const FN=['sqrt','sin','cos','tan','ln','log','exp'],V=new Set();let i=0;
 /* 기호 이름: 여러 글자는 함수·그리스 문자·pi만, 나머지는 한 글자씩(곱) */
 const T2=[];for(const t of T){if(/^[A-Za-z]/.test(t)&&!FN.includes(t)&&!TEXG.split('|').includes(t)&&!/_/.test(t)&&t.length>1)T2.push(...t.split(''));else T2.push(t)}
 const peek=()=>T2[i],nx=()=>T2[i++];
 const atomStart=t=>t!=null&&(/^[\d.A-Za-z(]/.test(t));
 function E(){let v=Tm();while(peek()=='+'||peek()=='-'){const o=nx(),r=Tm();const a=v;v=o=='+'?x=>a(x)+r(x):x=>a(x)-r(x)}return v}
 function Tm(){let v=U();for(;;){if(peek()=='*'||peek()=='/'){const o=nx(),r=U(),a=v;v=o=='*'?x=>a(x)*r(x):x=>a(x)/r(x)}else if(atomStart(peek())){const r=P(),a=v;v=x=>a(x)*r(x)}else break}return v}
 function U(){if(peek()=='-'){nx();const a=U();return x=>-a(x)}if(peek()=='+'){nx();return U()}return P()}
 function P(){const b=A();if(peek()=='^'){nx();const e=U();return x=>Math.pow(b(x),e(x))}return b}
 function A(){const t=nx();if(t==null)throw 0;if(t=='('){const v=E();if(nx()!=')')throw 0;return v}
  if(/^[\d.]/.test(t)){const n=+t;if(!isFinite(n))throw 0;return()=>n}
  if(FN.includes(t)){const a=P();const f={sqrt:Math.sqrt,sin:Math.sin,cos:Math.cos,tan:Math.tan,ln:Math.log,log:Math.log10,exp:Math.exp}[t];return x=>f(a(x))}
  if(t=='pi')return()=>Math.PI;if(/^[A-Za-z]/.test(t)){V.add(t);return x=>x[t]}throw 0}
 try{const f=E();if(i<T2.length)return null;return{f,V:[...V]}}catch{return null}}
/* 두 식이 같은지: 변수에 임의 값을 몇 번 넣어 비교(같음 true / 다름 false / 판단 못함 null) */
function texSame(a,b){const A=texFn(a),B=texFn(b);if(!A||!B)return null;const V=[...new Set([...A.V,...B.V])];let ok=0;
 for(let t=0;t<8;t++){const x={};for(const v of V)x[v]=.5+Math.random()*2;const p=A.f(x),q=B.f(x);if(!isFinite(p)||!isFinite(q))continue;if(Math.abs(p-q)>1e-6*Math.max(1,Math.abs(p),Math.abs(q)))return false;ok++}return ok>=3?true:null}
/* 학생 전사에서 최종 답 찾기: '답'·'∴'·'따라서'가 있는 마지막 줄(없으면 마지막 줄)의 마지막 '=' 뒤 */
function mxFinal(text){const L=String(text||'').split('\n').map(x=>x.trim()).filter(Boolean);if(!L.length)return'';let ln=[...L].reverse().find(x=>/(답|∴|따라서|그러므로)/.test(x))||L[L.length-1];
 const seg=[...ln.matchAll(/\$([^$]+)\$/g)].map(m=>m[1]);let s=seg.length?seg[seg.length-1]:ln.replace(/^.*?(답|∴|따라서|그러므로)\s*[:：은는]?\s*/,'');
 const k=Math.max(s.lastIndexOf('='),s.lastIndexOf('\\approx'),s.lastIndexOf('≈'));if(k>=0)s=s.slice(k).replace(/^(=|\\approx|≈)/,'');return s.trim()}
/* 수치와 단위 나누기: 12.5 m/s, 1.2\times10^{3}\,\mathrm{J}, 3.0×10^-2 kg */
function mxNum(s){s=String(s||'').replace(/\\[,;!]|\\quad/g,' ').trim();const m=s.match(/^([+-]?\s*(?:\d+\.?\d*|\.\d+))(?:\s*(?:\\times|×|x|\\cdot|·|\*)\s*10\s*\^\s*\{?\s*([+-−]?\d+)\s*\}?|\s*[eE]([+-]?\d+))?/);if(!m)return null;
 const man=m[1].replace(/\s+/g,''),ex=+String(m[2]??m[3]??0).replace('−','-'),v=+man*Math.pow(10,ex);if(!isFinite(v))return null;const u=s.slice(m[0].length).trim();return{v,man,unit:u}}
const unitN=u=>String(u||'').replace(/\\(mathrm|text|rm)\s*\{([^{}]*)\}/g,'$2').replace(/\\(cdot|,|;|!)|[{}\s·]|\\/g,'').replace(/\^?2|²/g,'2').replace(/\^?3|³/g,'3').replace(/^\$|\$$/g,'');
const sigOf=man=>{let t=String(man||'').replace(/^[+-]/,'');if(t.includes('.')){t=t.replace('.','').replace(/^0+/,'');return t.length}t=t.replace(/^0+/,'').replace(/0+$/,'');return t.length};
function mxCheck(q,text){const X=q?.mx;if(typeOf(q)!='math'||!X||!String(text||'').trim())return null;const fa=mxFinal(text);if(!fa)return{fa:'',final:X.ans?'?':'',unit:'',sig:''};
 const o={fa,final:'',unit:'',sig:''},ex=String(X.ans||'').trim(),um=fa.match(/^(.*?)\s*(?:\\[,;!]\s*)*\\(?:mathrm|text|rm)\s*\{([^{}]*)\}\s*$/),core=um?um[1]:fa,st=mxNum(core);if(st&&um&&!st.unit)st.unit=um[2];const sUnit=st?st.unit:um?um[2]:'';
 if(ex){const en=mxNum(ex.replace(/^\$|\$$/g,''));
  const numEx=en&&(!unitN(en.unit)||(String(X.unit||'').trim()&&unitN(en.unit)===unitN(X.unit)));
  if(numEx){let sv=st?st.v:null;if(sv==null){const F=texFn(core);if(F&&!F.V.length){const v=F.f({});if(isFinite(v))sv=v}}
   if(sv==null)o.final='?';else{const tol=Math.max(0,+X.tol||0)/100,d=Math.abs(sv-en.v);o.final=(en.v==0?d<=Math.max(tol,1e-9):d<=Math.abs(en.v)*Math.max(tol,1e-9))?'ok':'bad';o.val=sv}}
  else{const sm=texSame(st&&!st.unit?st.man:fa,ex);o.final=sm===true?'ok':sm===false?'bad':'?'}}
 if(!X.noUnit&&String(X.unit||'').trim()){const su=unitN(sUnit);o.unit=!su?'miss':su===unitN(X.unit)?'ok':'diff'}
 if(!X.noUnit&&+X.sig>0&&st&&!st.frac){o.n=sigOf(st.man);o.sig=o.n==+X.sig?'ok':'bad'}return o}
const MXF={ok:'✔ 일치',bad:'✘ 다름','?':'? 판단 못함'},MXU={ok:'✔ 맞음',miss:'⚠ 빠짐',diff:'⚠ 다름(환산 확인)'};
function mxNote(q,r){const c=mxCheck(q,r?.text);if(!c)return'';const X=q.mx,P=[];P.push(`최종 답으로 읽은 것: ${c.fa||'(찾지 못함)'}`);if(c.final)P.push(`모범 최종 답(${X.ans}${X.tol!=null&&mxNum(X.ans)?` ±${X.tol}%`:''})과 ${c.final=='ok'?'일치':c.final=='bad'?'다름':'같은지 판단 못함'}`);if(c.unit)P.push(`단위 ${c.unit=='ok'?'맞음':c.unit=='miss'?'빠짐':'다름(환산하면 같은지 확인)'}`);if(c.sig)P.push(`유효숫자 ${c.n}개(기준 ${X.sig}개)`);
 return`\n[앱 규칙 검사 — 참고용, 전사 오류일 수 있으니 풀이로 확인] ${P.join(' · ')}`}
function mxHtml(q,r){if(typeOf(q)!='math'||!q.mx||!hasT(r))return'';const c=mxCheck(q,r.text);if(!c)return'';const X=q.mx;
 return`<div class="mxl" title="앱이 규칙으로 먼저 검사한 결과입니다(AI 채점에 참고로 보냄). 전사 오류일 수 있으니 풀이를 보고 판단하세요">∑ 앱 검사 · 최종 답 <b>${c.fa?mathHtml('$'+c.fa.replace(/\$/g,'')+'$'):'못 찾음'}</b>${c.final?` <span class="mx ${c.final}">${MXF[c.final]}</span>`:''}${c.unit?` · 단위 <span class="mx ${c.unit}">${MXU[c.unit]}</span>`:''}${c.sig?` · 유효숫자 <span class="mx ${c.sig}">${c.n}개${c.sig=='ok'?' ✔':` (기준 ${X.sig})`}</span>`:''}</div>`}
const mxSum=q=>{const X=q?.mx;if(typeOf(q)!='math'||!X)return'';return[X.ans?`최종 답 ${X.ans}${X.unit?' '+X.unit:''}${mxNum(X.ans)?` (허용 ±${X.tol??1}%)`:''}`:'',(X.steps||[]).length?`풀이 단계 ${X.steps.length}개: ${X.steps.map((s,k)=>`${k+1}) ${s}`).join(' ')}`:'',X.noUnit?'단위·유효숫자 감점 없음':[X.unit&&!X.ans?`단위 ${X.unit}`:'',X.sig?`유효숫자 ${X.sig}개`:''].filter(Boolean).join(' · '),X.chain!==false?'연쇄 감점 방지':''].filter(Boolean).join(' / ')};
function mxRule(q){const X=q?.mx;if(typeOf(q)!='math'||!X)return'';
 return'수식 채점 3갈래(요소마다 따로 판정): [최종 답] '+(X.ans?`모범 최종 답 ${X.ans}${X.unit?' '+X.unit:''}${mxNum(X.ans)?`(허용 오차 ±${X.tol??1}%)`:''}. 꼴이 달라도 같은 값·같은 식이면 인정. `:'채점 기준대로. ')+((X.steps||[]).length?`[풀이] 모범 풀이 단계: ${X.steps.map((s,k)=>`${k+1}) ${s}`).join(' ')}. 학생 풀이에 각 단계가 있는지·맞는지 보세요. `:'')+(X.chain!==false?'연쇄 감점 방지: 앞 단계 계산 실수를 뒤 단계에서 그대로 이어 쓴 경우, 뒤 단계는 식·논리가 맞으면 인정하고 실수한 단계에서만 감점. ':'')+(X.noUnit?'[단위] 단위·유효숫자로 감점하지 마세요. ':(X.unit||X.sig?`[단위] ${X.unit?`단위 ${X.unit}이(가) 필요(빠지거나 틀리면 채점 기준대로). `:''}${X.sig?`유효숫자 ${X.sig}개. `:''}`:''))+'앱 규칙 검사 결과가 있으면 참고하되, 전사 오류일 수 있으니 학생 풀이로 확인하세요.\n'}
function mxEd(i,q){const m=q.mx||{};return`<details class="mxe"${m.ans||m.unit||(m.steps||[]).length?' open':''}><summary>∑ 수식 채점 설정 <small>최종 답 · 풀이 단계 · 단위/유효숫자 — 채운 것만 앱이 규칙으로 먼저 검사하고 AI에 알려 줍니다</small></summary><div class="mxg">
 <div class="f"><label>최종 답 <input id="mxa${i}" value="${esc(m.ans||'')}" placeholder="예: 12.5 또는 2x+2" style="width:170px"></label><label title="수치 답일 때 허용하는 상대 오차">허용 오차 ±<input id="mxt${i}" type="number" step="any" min="0" class="w4" value="${m.tol??1}">%</label><label>단위 <input id="mxu${i}" class="w8" value="${esc(m.unit||'')}" placeholder="예: m/s"></label><label>유효숫자 <input id="mxs${i}" type="number" min="0" max="9" class="w4" value="${m.sig??''}" placeholder="-">개</label><label><input type="checkbox" id="mxn${i}"${m.noUnit?' checked':''}> 단위·유효숫자 감점 없음</label><label title="앞 단계 계산 실수를 뒤 단계가 그대로 이어 쓴 경우, 뒤 단계는 논리가 맞으면 인정"><input type="checkbox" id="mxc${i}"${m.chain!==false?' checked':''}> 연쇄 감점 방지</label></div>
 <label class="flab">모범 풀이 단계 <small>한 줄에 한 단계 (예: 운동 방정식 세우기 $F=ma$)</small></label><textarea id="mxp${i}" rows="3" placeholder="1단계&#10;2단계&#10;…">${esc((m.steps||[]).join('\n'))}</textarea><div class="mprev"></div></div></details>`}
function mxRead(i,q){if(!$('#mxa'+i))return;const v=id=>$('#'+id+i).value.trim(),m={ans:texConv(v('mxa')),tol:v('mxt')===''?1:Math.max(0,+v('mxt')||0),unit:v('mxu'),sig:v('mxs')===''?null:Math.max(0,+v('mxs')||0)||null,noUnit:$('#mxn'+i).checked,steps:v('mxp').split('\n').map(x=>texConv(x.trim())).filter(Boolean),chain:$('#mxc'+i).checked};
 if(!m.ans&&!m.unit&&!m.sig&&!m.steps.length&&!m.noUnit&&m.chain)delete q.mx;else q.mx=m}

/* ===== 편집 창: 성취기준 연결 · 출제 의도 · ✨① 문제 → ✨② 모범답안 → ✨③ 채점기준 ===== */
function stdEd(i,q){const L=(q.std||[]).map(id=>[id,stdById(id)]),U=(S.std||[]).filter(s=>!(q.std||[]).includes(s.id));
 return`<div class="stdl"><b>성취기준</b>${L.map(([id,s])=>`<span class="chip plain" title="${esc(s?.text||'')}">${esc(s?.code||stdLab(s))} <button class="lnk" onclick="edStd(${i},${ja(id)},false)" title="연결 해제">✕</button></span>`).join('')||'<small class="hint">연결 안 됨</small>'}${U.length?`<select onchange="if(this.value)edStd(${i},this.value,true)"><option value="">+ 연결…</option>${U.map(s=>`<option value="${esc(s.id)}">${esc(stdLab(s))}</option>`).join('')}</select>`:''}<button class="btn ghost sm" onclick="edRead();stdOpen()" title="성취기준 붙여넣기·목록 관리">📚 성취기준${(S.std||[]).length?'':' 추가'}</button></div>`}
function edStd(i,id,on){edRead();const q=ED[i];q.std=(q.std||[]).filter(x=>x!==id);if(on){q.std.push(id);stdUse(id,true)}if(!q.std.length)delete q.std;edRender()}
async function edAI(b,fn){edRead();const t=b.textContent;b.disabled=true;b.textContent='⏳ 만드는 중…';try{if(await fn()!==false)msg('AI 초안을 넣었습니다 — 검토·수정한 뒤 저장하세요(저장 전에는 반영되지 않음).')}catch(e){await appAlert(e.message)}finally{if(b.isConnected){b.disabled=false;b.textContent=t}}}
const mkHead=q=>`한국 고등학교 서술형 평가 출제 보조. 교사가 검토·수정할 초안을 만듭니다.\n${ctxTxt()?ctxTxt()+'\n':''}${stdTxt(q)?`[성취기준]\n${stdTxt(q)}\n`:''}문항 ${q.id}번 · 유형 ${TYN(typeOf(q))} · 배점 ${q.pts||'(미정)'}점${q.mk?.lvl?' · 난이도 '+q.mk.lvl:''}\n${String(q.mk?.intent||'').trim()?`출제 의도: ${q.mk.intent}\n`:''}`;
const MKRULE=`출제 규칙:
- 성취기준이 요구하는 이해·적용·설명 능력을 글로 서술하게 하세요(한 단어 답·단순 암기 지양).
- 배점에 맞게 채점할 수 있는 득점 요소가 2~4개 나오도록, 답의 범위와 조건(포함할 내용·분량)을 문제에 분명히 쓰세요.
- 자료(상황·표·실험 결과)는 글로 제시하고, 그림이 필요하면 [그림: 무엇을 그릴지]로 쓰세요(교사가 넣음).
- 수식은 $...$ 안에 LaTeX로 쓰세요(JSON 문자열에서는 역슬래시를 \\\\로).
- 실존 학생·인물의 개인정보를 넣지 마세요.
`;
function mkStem(i,b){edAI(b,async()=>{const q=ED[i];if(!qStd(q).length&&!String(q.mk?.intent||'').trim()&&!String(q.text||'').trim())throw new Error('성취기준을 연결하거나, 출제 의도(또는 문제 칸에 메모)를 먼저 적어 주세요.');
 if(String(q.text||'').trim().length>40&&!await appConfirm('지금 문제 칸의 내용을 AI 초안으로 바꿀까요?\n(지금 내용은 AI에 교사 메모로 함께 보냅니다)'))return false;
 const d=await llm([{type:'text',text:mkHead(q)+`지금 문제 칸(교사 메모 — 참고): ${q.text||'(없음)'}\n`+MKRULE+'JSON만: {"text":"문제 전문(발문·자료·조건)","intent":"출제 의도·평가 요소 한두 문장"}'}],'think',false,{temp:.4});
 if(!String(d?.text||'').trim())throw new Error('AI가 문제를 만들지 않았습니다.');q.text=texConv(String(d.text));if(d.intent&&!String(q.mk?.intent||'').trim())q.mk={...(q.mk||{}),intent:String(d.intent),src:'ai',at:Date.now()};edRender()})}
function mkAns(i,b){edAI(b,async()=>{const q=ED[i];if(!String(q.text||'').trim())throw new Error('문제를 먼저 쓰거나 ✨① 문제 초안을 만드세요.');if(!(+q.pts>0))throw new Error('배점을 먼저 넣으세요.');
 if(String((q.ans||'')+(q.sim||'')).trim()&&!await appConfirm('모범답안·유사답안 칸을 AI 초안으로 바꿀까요?'))return false;const M=typeOf(q)=='math';
 const d=await llm([{type:'text',text:mkHead(q)+`[문제]\n${q.text}\n모범답안 작성 규칙:
- 모범답안은 학생이 쓸 만한 정답 문장(또는 짧은 문단) 하나로 쓰고, 득점 요소 앞에 ①②③을 붙이세요. 요소는 2~4개, 요소별 배점 합이 ${q.pts}점이 되게 나눌 수 있어야 합니다.
- 유사답안은 만점으로 인정할 다른 표현만 요소 번호별로 한 줄씩(부분점수·오답은 쓰지 마세요).
- 핵심키워드는 채점할 때 꼭 확인할 낱말 3~6개.${M?`
- 수식 문항: 모범답안은 풀이 과정으로 쓰고 단계마다 ①②③을 붙이세요. final = 최종 답(수치면 숫자만, 식이면 LaTeX), unit = 단위(없으면 빈 문자열), steps = 모범 풀이 단계(한 단계 한 줄, 수식은 $...$), sig = 문제에 정한 유효숫자 개수(없으면 null).`:''}
- 수식은 $...$ 안에 LaTeX로 쓰세요(JSON 문자열에서는 역슬래시를 \\\\로). 성취기준·문제에 없는 내용을 요구하지 마세요.
JSON만: {"ans":"①… ②… ③…","sim":"① … / ② …","kw":["…"]${M?',"final":"","unit":"","steps":["…"],"sig":null':''}}`}],'think',false,{temp:.2});
 if(!String(d?.ans||'').trim())throw new Error('AI가 모범답안을 만들지 않았습니다.');
 q.ans=texConv(String(d.ans));q.sim=texConv([].concat(d.sim||[]).join('\n'));if(d.kw&&!String(q.kw||'').trim())q.kw=[].concat(d.kw).join(', ');
 if(M){const m=q.mx||{};if(d.final!=null&&String(d.final).trim()&&!String(m.ans||'').trim())m.ans=texConv(String(d.final).replace(/^\$|\$$/g,''));if(d.unit&&!m.unit)m.unit=String(d.unit);if(Array.isArray(d.steps)&&!(m.steps||[]).length)m.steps=d.steps.map(x=>texConv(String(x))).filter(Boolean);if(d.sig!=null&&+d.sig>0&&m.sig==null)m.sig=+d.sig;q.mx={tol:1,chain:true,...m}}
 q.mk={...(q.mk||{}),src:'ai',at:Date.now()};edRender()})}
function sg(i,b){b=b||window.event?.target;edAI(b,async()=>{const q=ED[i];if(!String((q.text||'')+(q.ans||'')).trim())throw new Error('문제와 모범답안을 먼저 넣으세요(✨① · ✨②).');if(String(q.crit||'').trim()&&!await appConfirm('채점 기준 칸을 AI 초안으로 바꿀까요?'))return false;
 const d=await suggest(q,q.pts,q.text,q.ans);if(!String(d?.crit||'').trim())throw new Error('AI가 채점 기준을 만들지 않았습니다.');q.crit=texConv(String(d.crit));if(d.kw)q.kw=[].concat(d.kw).join(', ');edRender()})}

/* ===== ✨ AI로 문항 출제(여러 문항 한 번에) → 고른 것만 편집 창으로 ===== */
let MK=null;
const idNext=(id,taken)=>{let s=String(id||'').trim()||'1';const bump=x=>{const m=x.match(/^(.*?)(\d+)$/);return m?m[1]+(+m[2]+1):x+'-2'};while(taken.has(s))s=bump(s);return s};
const qTaken=()=>new Set([...(S.qs||[]).map(q=>q.id),...($('#ed').open&&ED?ED.map(q=>q.id):[])]);
function mkNext(){const T=qTaken(),n=[...T].map(x=>+String(x).split('-')[0]).filter(v=>isFinite(v));return idNext(String(n.length?Math.max(...n)+1:1),T)}
function mkOpen(){if(!WSCUR)return;if($('#ed').open)edRead();MK={items:[],opt:MK?.opt||{type:'text',n:2,pts:4,lvl:'보통',cond:'',full:false,std:[]}};MK.opt.id=mkNext();MK.opt.std=MK.opt.std.filter(id=>(S.std||[]).some(s=>s.id===id));if(!MK.opt.std.length&&(S.std||[]).length==1)MK.opt.std=[S.std[0].id];mkRender();$('#mkd').showModal()}
function mkRead(){const o=MK.opt,v=id=>$('#'+id)?.value;if(!$('#mky'))return;o.type=v('mky');o.n=+v('mkn')||1;o.pts=+v('mkp')||0;o.lvl=v('mkl');o.id=v('mki').trim();o.cond=v('mkc');o.full=$('#mkfull').checked}
function mkStdTog(id,on){const o=MK.opt;o.std=o.std.filter(x=>x!==id);if(on)o.std.push(id)}
function mkRender(){const o=MK.opt,SL=S.std||[];
 $('#mkb').innerHTML=`<div class="mkf"><div class="mkst"><b>평가할 성취기준</b> <button class="btn ghost sm" onclick="mkRead();stdOpen()">📚 성취기준 추가·관리</button>${SL.length?SL.map(s=>`<label class="mks"><input type="checkbox" ${o.std.includes(s.id)?'checked':''} onchange="mkStdTog(${ja(s.id)},this.checked)"> <b>${esc(s.code)}</b> ${esc(s.text)}</label>`).join(''):'<div class="warnl">이 평가에 쓸 성취기준이 없습니다. 📚 성취기준에서 교육과정 문서의 성취기준을 붙여넣어 추가하세요(없어도 아래 출제 조건만으로 만들 수 있습니다).</div>'}</div>
 <div class="f">유형 <select id="mky">${TYPES.filter(t=>t[0]!='rubric').map(([v,n])=>`<option value="${v}"${o.type==v?' selected':''}>${n}</option>`).join('')}</select> 문항 수 <select id="mkn">${[1,2,3,4,5].map(n=>`<option${o.n==n?' selected':''}>${n}</option>`).join('')}</select> 문항당 배점 <input id="mkp" type="number" step=".5" min="0" class="w4" value="${o.pts}">점 · 난이도 <select id="mkl">${['기초','보통','도전'].map(v=>`<option${o.lvl==v?' selected':''}>${v}</option>`).join('')}</select> · 시작 번호 <input id="mki" class="w4" value="${esc(o.id||'')}"></div>
 <label class="flab">출제 조건 <small>(선택) 상황·자료·형식·분량, 수업에서 다룬 내용 등</small></label><textarea id="mkc" rows="2" placeholder="예: 실생활 맥락의 자료 제시 · 2~3문장 서술 · 교과서 3단원 실험 활용">${esc(o.cond||'')}</textarea>
 <label><input type="checkbox" id="mkfull" ${o.full?'checked':''}> 모범답안·채점기준 초안까지 한 번에 만들기 <small style="color:var(--mut)">(끄면 문제만 만들고, 편집 창에서 ✨② 모범답안 → ✨③ 채점기준을 차례로 누릅니다 — 단계마다 확인하기 좋음)</small></label>
 <p class="hint">AI에는 성취기준·출제 조건·과목만 보냅니다(학생 자료 없음).</p><p class="f"><span style="flex:1"></span><button class="btn vio" onclick="go(mkGen)">✨ 문항 초안 만들기</button></p></div>
 <div id="mkpv">${MK.items.map((x,k)=>`<div class="mkc"><div class="f"><label><input type="checkbox" ${x.on?'checked':''} onchange="MK.items[${k}].on=this.checked"> <b>문항</b></label><input class="w4" value="${esc(x.id)}" oninput="MK.items[${k}].id=this.value"><small>${(x.std||[]).map(id=>esc(stdById(id)?.code||'')).join(' ')}</small></div><textarea rows="4" oninput="MK.items[${k}].text=this.value">${esc(x.text)}</textarea><div class="mprev">${mathPrev(x.text)}</div>${x.intent?`<small class="hint">출제 의도: ${esc(x.intent)}</small>`:''}${x.ans?`<details><summary>모범답안·채점기준 초안</summary><div class="mkab">${mathHtml(['【모범답안】 '+x.ans,x.sim?'【유사답안】 '+x.sim:'','【채점 기준】 '+(x.crit||''),x.mx?'【수식 채점】 '+mxSum({type:'math',mx:x.mx}):''].filter(Boolean).join('\n'))}</div></details>`:''}</div>`).join('')}</div>
 ${MK.items.length?`<p class="f"><span class="hint">AI 초안입니다. 쓸 문항만 체크하세요. 편집 창에서 고친 뒤 <b>저장</b>해야 반영됩니다.</span><span style="flex:1"></span><button class="btn vio" onclick="mkApply()">✏ 체크한 문항을 편집 창으로</button></p>`:''}`}
async function mkGen(){mkRead();const o=MK.opt,St=o.std.map(stdById).filter(Boolean),M=o.type=='math';if(!St.length&&!String(o.cond||'').trim())throw new Error('성취기준을 고르거나 출제 조건을 적어 주세요.');msg('AI가 문항 초안을 만드는 중…');
 const d=await llm([{type:'text',text:`한국 고등학교 서술형 평가 출제 보조. 교사가 검토·수정할 초안을 만듭니다.\n${ctxTxt()?ctxTxt()+'\n':''}${St.length?'[성취기준]\n'+St.map(s=>`${s.code} ${s.text}`).join('\n')+'\n':''}만들 것: ${TYN(o.type)} 문항 ${o.n}개, 문항당 배점 ${o.pts}점, 난이도 ${o.lvl}. 문항끼리 묻는 내용이 겹치지 않게.${o.cond?'\n출제 조건: '+o.cond:''}\n${MKRULE}${o.full?`- ans = 모범답안(득점 요소 앞에 ①②③, 요소별 배점 합 = 배점), sim = 만점으로 인정할 다른 표현(요소별), crit = '배점: ① …점, ② …점' 줄로 시작하는 부분점수·불인정 기준(공통 규칙은 ※ 줄), kw = 핵심키워드.${M?' 수식 문항: 요소마다 [최종 답]·[풀이]·[단위] 중 하나를 요소 번호 뒤에 표시, final = 최종 답, unit = 단위, steps = 모범 풀이 단계.':''}\n`:''}JSON만: {"items":[{"text":"문제 전문","intent":"출제 의도·평가 요소","std":["관련 성취기준 코드"]${o.full?`,"ans":"","sim":"","crit":"","kw":[]${M?',"final":"","unit":"","steps":[]':''}`:''}}]}`}],'think',false,{temp:.5});
 const A=[].concat(d?.items||d?.questions||[]).filter(x=>x&&String(x.text||'').trim());if(!A.length)throw new Error('AI가 문항을 만들지 않았습니다.');
 const T=qTaken(),ck=c=>String(c||'').replace(/[\s\[\]]/g,'');let id=o.id||mkNext();
 MK.items=A.map(x=>{id=idNext(id,T);T.add(id);const it={on:true,id,text:texConv(String(x.text)),intent:String(x.intent||''),std:(()=>{const L=St.filter(s=>[].concat(x.std||[]).some(c=>ck(c)&&ck(c)===ck(s.code))).map(s=>s.id);return L.length?L:[...o.std]})()};
  if(o.full){it.ans=texConv(String(x.ans||''));it.sim=texConv([].concat(x.sim||[]).join('\n'));it.crit=texConv(String(x.crit||''));it.kw=[].concat(x.kw||[]).join(', ');if(M&&(x.final||x.unit||(x.steps||[]).length))it.mx={ans:texConv(String(x.final||'').replace(/^\$|\$$/g,'')),tol:1,unit:String(x.unit||''),sig:null,noUnit:false,steps:[].concat(x.steps||[]).map(s=>texConv(String(s))).filter(Boolean),chain:true}}return it});
 mkRender();msg(`문항 초안 ${A.length}개를 만들었습니다 — 쓸 문항을 체크해 편집 창으로 보내세요.`)}
function mkApply(){mkRead();const L=MK.items.filter(x=>x.on);if(!L.length)return void appAlert('체크한 문항이 없습니다.');const open=$('#ed').open;if(open)edRead();else{ED=edClone();ED0=edSig()}
 const T=new Set(ED.map(q=>q.id));for(const x of L){const id=idNext(x.id,T);T.add(id);ED.push({id,pts:MK.opt.pts,text:x.text,ans:x.ans||'',sim:x.sim||'',crit:x.crit||'',kw:x.kw||'',type:MK.opt.type,_oid:null,...(x.std?.length?{std:x.std}:{}),mk:{intent:x.intent,lvl:MK.opt.lvl,src:'ai',at:Date.now()},...(x.mx?{mx:x.mx}:{})});for(const s of x.std||[])stdUse(s,true)}
 $('#mkd').close();edRender();if(!open)$('#ed').showModal();setTimeout(()=>{const e=$('#eb').lastElementChild;e?.scrollIntoView?.({block:'start'})},50);
 msg(`문항 ${L.length}개를 편집 창에 넣었습니다 — ${MK.opt.full?'모범답안·채점기준 초안을 확인하고':'✨② 모범답안 → ✨③ 채점기준을 차례로 만들고'} 저장하세요.`)}

/* 칸을 벗어날 때 $…$ 안의 간이 표기를 LaTeX로 바꿈(편집 창·채점기준 패널·전사 칸·출제 창), 미리보기는 입력하는 대로 */
document.addEventListener('change',e=>{const t=e.target;if(!t||!(t.tagName=='TEXTAREA'||t.tagName=='INPUT'&&t.type=='text'))return;if(!t.closest?.('#ed,#qp,#list,#mkd'))return;const v=t.value;if(!v.includes('$'))return;const n=texConv(v);if(n!==v){t.value=n;t.dispatchEvent(new Event('input',{bubbles:true}))}},true);
document.addEventListener('input',e=>{const t=e.target;if(!t?.closest?.('#ed,#mkd'))return;const m=t.nextElementSibling;if(m?.classList?.contains('mprev'))m.innerHTML=mathPrev(t.value)},true);

/* 시작 */
