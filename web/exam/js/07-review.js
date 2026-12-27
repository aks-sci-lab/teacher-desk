/* v40: 태그로 걸러 볼 때 맨 위 한 줄 — 같은 태그 답안을 한 번에 판정·요소 점수·확인 */
var TB={
 cur(){const v=$('#tf')?.value||'';if(!v)return null;const[qid,t]=v.split(TSEP),q=S.qs.find(x=>x.id==qid);return q&&t?{q,t}:null},
 rows(q,t){return S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip&&(p.res[q.id]?.tags||[]).includes(t)).map(([p,i])=>[i,p.res[q.id]])},
 elNo(q,t){const no=tagElemOf(q,t);if(no)return no;const m=/^\s*\[(\d+)\]/.exec(t);return m?`[${m[1]}]`:''},
 opts(q,no){const k=(q.rub||[]).findIndex((el,j)=>rubNo(el,j)===no);if(isRub(q)&&k>=0)return(q.rub[k].lv||[]).map(l=>[+l.pts,l.n?`${l.n} ${l.pts}`:`${l.pts}점`,l.n||'']);
  const e=S.pages.map(p=>p.res[q.id]?.elems?.find(x=>x.no===no)).find(Boolean);if(!e?.max)return[];return[...new Set([e.max,half(e.max/2),0])].map(v=>[v,`${v}점`,''])},
 html(nb){const c=TB.cur();if(!c)return'';const{q,t}=c,R=TB.rows(q,t);if(!R.length)return'';const a=`${ja(q.id)},${ja(t)}`,open=R.filter(([,r])=>r.amb&&!r.checked).length,v0=(q.ruleV||{})[t],rule=(q.rules||{})[t],pend=(q.tagPend||{})[t]!==undefined,no=TB.elNo(q,t),O=no&&!dedMode(q)?TB.opts(q,no):[];
  return`<div class="tbar" role="group" aria-label="같은 태그 일괄 처리"><span class="chip">#${esc(t)}</span><small>${q.id}번 · ${R.length}건${open?` · <b style="color:#9a3412">모호 ${open}</b>`:''}${v0?` · 판정 <b>${TL[v0]}</b>`:rule?' · 규칙 있음':''}${pend?' · <b style="color:#6d28d9">⏳ 채점 대기</b>':''}</small>
   <span class="tbg"><small>모두</small>${[['ok','✔ 인정','grn'],['part','◐ 부분','amb'],['no','✘ 불인정','red']].map(([v,l,cl])=>`<button class="btn sm ${v0==v?cl:'ghost'}" onclick="tagDecide(${a},'${v}')" title="이 태그 답안 ${R.length}건을 '${TL[v]}'(으)로 판정 — 채점은 모호 처리를 다 마친 뒤 ⚡ 일괄 채점 때 한 번에">${l}</button>`).join('')}</span>
   ${O.length?`<span class="tbg" title="AI 없이 이 태그 답안의 ${esc(no)} 요소 점수를 한 번에 바꿉니다(바로 반영, ↶ 되돌리기 가능)"><small>${esc(no)} 요소</small>${O.map(([v,l])=>`<button class="btn sm ghost" onclick="TB.setEl(${a},${ja(no)},${v})">${esc(l)}</button>`).join('')}</span>`:''}
   ${open?`<button class="btn sm ghost" onclick="TB.ok(${a})" title="AI 점수를 그대로 두고 모호 ${open}건을 확인 완료로(AI 호출 없음)">✔ 지금 점수로 확인 ${open}</button>`:''}
   <span class="tbg"><input id="tbrule" value="${esc(rule||'')}" placeholder="판정 규칙 직접 쓰기 (예: 3쪽 넘으면 중)" onkeydown="if(event.key==='Enter')TB.rule(${a})"><button class="btn sm ghost" onclick="TB.rule(${a})" title="규칙을 저장 — 채점은 ⚡ 일괄 채점 때">💾</button></span>
   ${pend?`<button class="btn sm ghost" onclick="PJ.cancelTag(${a})" title="이 태그 판정·규칙을 이전으로 되돌림(아직 채점 전)">↺ 판정 취소</button>`:''}<span class="sp"></span>${nb?'':PJ.btn()}<button class="btn sm ghost" onclick="$('#tf').value='';PG=0;render()" title="태그 거르기 해제">✕</button></div>`},
 async setEl(qid,t,no,v){const q=S.qs.find(x=>x.id==qid);if(!q)return;const R=TB.rows(q,t).filter(([,r])=>r.elems?.some(e=>e.no===no));if(!R.length)return appAlert(`${no} 요소 점수가 있는 답안이 없습니다(채점 후 사용).`);
  const lv=(TB.opts(q,no).find(o=>o[0]===v)||[])[2]||'';if(!await appConfirm(`#${t} 태그 답안 ${R.length}건의 ${no} 요소를 ${lv?lv+' ':''}${v}점으로 바꿀까요?\nAI 호출 없이 바로 반영하고, ↶ 되돌리기로 되돌릴 수 있습니다.`))return;
  PJ.snap(`#${t} ${no} 요소 ${v}점 일괄`,R.map(x=>x[1]),[[q,t]]);
  for(const[,r]of R){const e=r.elems.find(x=>x.no===no);if(e.ai==null)e.ai=e.got;e.got=v;if(lv)e.lv=lv;r.score=Math.max(0,Math.min(q.pts,(isRub(q)?r2:half)(r.elems.reduce((s2,x)=>s2+x.got,0))));r.tEdit=true;
   if(r.pend)delete r.pend;if(r.amb&&!r.checked)r.ambOrig={why:r.ambWhy||'',tag:t};r.amb=false;r.ambWhy='';r.checked=true;r.ruling=`${no} ${lv?lv+' ':''}${v}점 (#${t} 일괄)`}
  if(q.tagPend)delete q.tagPend[t];qpKey='';save();render();msg(`#${t} ${R.length}건 ${no} 요소 → ${v}점 (↶ 되돌리기 가능)`)},
 ok(qid,t){const q=S.qs.find(x=>x.id==qid);if(!q)return;const R=TB.rows(q,t).filter(([,r])=>r.amb&&!r.checked);if(!R.length)return;PJ.snap(`#${t} 모호 ${R.length}건 확인`,R.map(x=>x[1]));
  for(const[,r]of R){r.ambOrig={why:r.ambWhy||'',tag:t};r.amb=false;r.ambWhy='';r.checked=true;r.ruling=`AI 점수 유지 (#${t} 일괄 확인)`}save();render();msg(`#${t} 모호 ${R.length}건을 지금 점수로 확인했습니다 (↶ 되돌리기 가능)`)},
 rule(qid,t){const q=S.qs.find(x=>x.id==qid),v=($('#tbrule')?.value||'').trim();if(!q)return;const pr=PJ.prevOf(q,t);q.rules=q.rules||{};if(v)q.rules[t]=v;else delete q.rules[t];if(q.ruleV)delete q.ruleV[t];PJ.tagMark(q,t,pr);
  const n=v?PJ.markTag(q,t,null,`#${t} 규칙`):0;qpKey='';save();render();msg(`#${t} 규칙을 저장했습니다${n?` · 모호 ${n}건 처리됨`:''} — 모호 처리를 다 마치면 ⚡ 일괄 채점 (${PJ.n()}건)`)}};
/* 태그 쪼개기: 섞인 쟁점을 AI가 하위 그룹으로 나눠 제안 → 교사가 이름·소속 조정 후 적용 */
let SP=null;
function tagSplit(qid,t){go(async()=>{const q=S.qs.find(x=>x.id==qid),big=bigP($('#prov2').value)||bigP($('#prov').value);
 const A=S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip&&hasT(p.res[qid])&&(p.res[qid].tags||[]).includes(t));if(A.length<3)throw new Error('쪼갤 답안이 너무 적습니다(3건 이상 필요).');
 const B=A.slice(0,big?80:30),map={},lines=B.map(([p,i])=>{const r=p.res[qid],l=lab(i);map[l]=i;return`${l}: 쟁점 "${String(r.ambWhy||r.ambOrig?.why||'').slice(0,80)}" / 답안: ${String(r.text||'').replace(/\s+/g,' ').slice(0,150)}`}).join('\n');
 msg(`#${t} 태그 답안 ${B.length}건을 쟁점별로 나누는 중…`);
 const d=await llm([{type:'text',text:`한국 고등학교 서술형 채점 보조. 아래 답안들은 모두 #${t} 태그(같은 쟁점)로 묶여 있지만 실제 쟁점이 섞여 있을 수 있습니다. 실제 쟁점이 같은 것끼리 2~5개 그룹으로 나누세요. 그룹마다 짧은 태그(요소 번호+핵심어, 15자 안팎)와 쟁점 설명을 붙이고, 모든 답안을 정확히 한 그룹에 넣으세요. 나눌 필요가 없으면 그룹 1개로 두세요.
[문항 ${q.id}] 모범답안: ${q.ans||'(없음)'} / 채점 기준: ${q.crit||'(없음)'}
${INJ}[답안 ${B.length}건]
${stuT(lines)}
JSON만: {"groups":[{"tag":"태그","desc":"쟁점 설명","members":["학생 표시"]}]}`}],'think');
 const G=[].concat(d.groups||[]).filter(g=>g&&typeof g=='object').map(g=>({tag:normTag(g.tag)||'쟁점',desc:String(g.desc||''),members:[].concat(g.members||[]).map(String)}));
 if(!G.length)throw new Error('AI가 그룹을 돌려주지 않았습니다.');const asg={};for(const l of Object.keys(map))asg[l]=-1;G.forEach((g,k)=>g.members.forEach(l=>{if(l in asg)asg[l]=k}));
 SP={qid,t,map,G,asg,more:A.length-B.length};spRender();$('#spd').showModal();msg(`#${t} 쪼개기 제안 — ${G.length}개 그룹. 확인 후 적용하세요.`)})}
function spRender(){const L=Object.keys(SP.map),opt=k=>`<option value="-1"${k==-1?' selected':''}>원래 태그 유지</option>`+SP.G.map((g,j)=>`<option value="${j}"${k==j?' selected':''}>${j+1}. #${esc(g.tag)}</option>`).join('');
 $('#spt').textContent=`#${SP.t} 태그 쪼개기`;
 $('#spb').innerHTML=SP.G.map((g,k)=>{const M=L.filter(l=>SP.asg[l]==k);return`<div class="spg"><b>${k+1}.</b> # <input id="spg_${k}" value="${esc(g.tag)}" onchange="SP.G[${k}].tag=normTag(this.value)||SP.G[${k}].tag;spRender()"> <small>${M.length}건 · ${esc(g.desc)}</small>
  ${M.map(l=>`<div class="spm"><b>${esc(l)}</b><span>${esc(String(S.pages[SP.map[l]].res[SP.qid].text||'').replace(/\s+/g,' ').slice(0,80))}</span><select onchange="SP.asg[${ja(l)}]=+this.value;spRender()">${opt(k)}</select></div>`).join('')}</div>`}).join('')+
  (()=>{const U=L.filter(l=>SP.asg[l]==-1);return U.length?`<div class="spg"><b>원래 태그(#${esc(SP.t)}) 유지 ${U.length}건</b>${U.map(l=>`<div class="spm"><b>${esc(l)}</b><span>${esc(String(S.pages[SP.map[l]].res[SP.qid].text||'').replace(/\s+/g,' ').slice(0,80))}</span><select onchange="SP.asg[${ja(l)}]=+this.value;spRender()">${opt(-1)}</select></div>`).join('')}</div>`:''})()+
  (SP.more?`<p style="color:var(--mut)">답안이 많아 ${SP.more}건은 이번 제안에 포함하지 않았습니다(원래 태그 유지).</p>`:'')}
function spApply(){const q=S.qs.find(x=>x.id==SP.qid),t=SP.t;let n=0;
 for(const[l,k]of Object.entries(SP.asg)){if(k<0)continue;const nt=normTag(SP.G[k].tag);if(!nt||nt===t)continue;const r=S.pages[SP.map[l]].res[SP.qid];
  r.tags=[...new Set((r.tags||[]).map(x=>x===t?nt:x))];if(r.ambTag===t)r.ambTag=nt;if(r.ambOrig?.tag===t)r.ambOrig.tag=nt;n++}
 $('#spd').close();qpKey='';save();PG=0;render();msg(`#${t} 답안 ${n}건을 ${new Set(Object.values(SP.asg).filter(k=>k>=0)).size}개 태그로 나눴습니다.${(q.rules||{})[t]?` (#${t}의 기존 규칙은 원래 태그에만 남아 있습니다)`:''}`);SP=null}
/* 답안 하나의 태그 바꾸기 */
async function ansTag(i,qid){const r=S.pages[i].res[qid];if(!r)return;const cur=r.ambTag||r.ambOrig?.tag||(r.tags||[]).at(-1)||'',T=[...tagsOf(qid).keys()];
 const n=normTag(await appPrompt(`이 답안의 태그를 무엇으로 바꿀까요?${T.length?`\n기존 태그: ${T.join(', ')}`:''}\n(새 이름을 쓰면 새 태그가 생김)`,cur));if(!n||n===cur)return;
 r.tags=[...new Set([...(r.tags||[]).filter(x=>x!==cur),n])];if(r.ambTag===cur||!r.ambTag&&r.amb)r.ambTag=n;if(r.ambOrig&&(r.ambOrig.tag===cur||!r.ambOrig.tag))r.ambOrig.tag=n;qpKey='';save();render();msg(`${lab(i)} ${qid}번 태그: ${cur?'#'+cur+' → ':''}#${n}`)}
/* 기준 충돌 분석: 숫자로 확인되는 것은 자동 점검, 문장 사이의 모순은 AI가 찾고 해결안(기준 수정안·태그 규칙)을 제안 */
let CFA=null;
/* 채점기준표 양식 점검(AI 없이): 칸 역할·번호·중복·배점 합·판정 순서 */
const FORMRULE='채점기준표 양식(칸별 역할): [모범답안] 정답 문장 하나에 득점 요소를 ①②③으로 표시. [유사답안] 만점으로 인정하는 다른 표현만 요소 번호별로(부분점수·감점·오개념은 쓰지 않음). [채점 기준 및 채점시 고려사항(부분정답)] 요소별 배점(합=배점), 부분정답 표현과 점수, 불인정(0점) 표현, 공통 고려사항. 원문자 번호(①②③…)는 득점 요소에만 쓰고 공통 규칙은 ※로 표시. 같은 내용을 두 칸에 반복하지 않음.';
function rubricLint(q){if(isRub(q))return[];const L=[],A=String(q.ans||''),Sm=String(q.sim||''),C=String(q.crit||'');if(!(A+Sm+C).trim())return L;
 const nums=t=>[...new Set(t.match(/[①-⑳]/g)||[])],nA=nums(A),nAll=nums(Sm+'\n'+C);
 if(A.trim()&&!nA.length)L.push(['warn','모범답안에 득점 요소 번호(①②③)가 없습니다 — 번호를 붙이면 요소별 점수와 버튼이 정확해집니다.']);
 const ref=nA.length?nA:nums(C),extra=ref.length?nAll.filter(n=>!ref.includes(n)):[];if(extra.length)L.push(['warn',`유사답안·채점 기준에 모범답안에 없는 번호 ${extra.join('')}가 있습니다 — 공통 규칙이면 ※로 바꾸세요(AI가 없는 득점 요소로 오해할 수 있음).`]);
 if(/부분|감점|불인정|오개념|\d+(\.\d+)?\s*점/.test(Sm))L.push(['warn','유사답안 칸에 점수·부분정답·불인정 내용이 있습니다 — 유사답안은 만점 인정 표현만 쓰고, 나머지는 채점 기준 칸으로 옮기세요.']);
 const qt=t=>new Set((t.match(/['‘"“][^'’"”\n]{2,}['’"”]/g)||[]).map(x=>x.slice(1,-1).replace(/\s+/g,'')));const a=qt(Sm),b=qt(C);
 if(a.size>=3){let o=0;for(const x of a)if(b.has(x))o++;if(o/a.size>=.5)L.push(['warn',`유사답안과 채점 기준에 같은 표현이 ${o}개 겹칩니다 — 두 칸에 반복하면 채점 토큰이 늘고 나중에 한쪽만 고쳐 어긋나기 쉽습니다.`])}
 const pt={};for(const n of ref){const m=C.match(new RegExp(n+'[^\\n①-⑳]*?\\(?\\+?(\\d+(?:\\.\\d+)?)\\s*점'));if(m)pt[n]=+m[1]}
 if(ref.length>1&&Object.keys(pt).length===ref.length){const sum=Object.values(pt).reduce((x,y)=>x+y,0);if(Math.abs(sum-q.pts)>.01)L.push(['warn',`채점 기준의 요소 배점 합(${ref.map(n=>n+' '+pt[n]).join(' + ')} = ${sum}점)이 문항 배점(${q.pts}점)과 다릅니다.`])}
 if(/비문|오개념|부분/.test(Sm+C)&&!/판정\s*순서|우선/.test(C))L.push(['info','같은 요소에 오개념과 인정 표현이 함께 있을 때의 판정 순서를 ※로 적어 두면 채점이 덜 흔들립니다(예: ※ 판정 순서: 오개념 0점 → 만점 표현 → 부분정답).']);
 if(/비문/.test(Sm+C)&&!/비문[은는이]?[^\n]{0,30}(경우만|경우|해당)/.test(C))L.push(['info','"비문"의 범위를 정해 두면 모델이 일관되게 판단합니다(예: ※ 비문은 뜻을 알 수 없는 경우만, 맞춤법은 감점 안 함).']);
 return L}
const lintHtml=q=>{const L=rubricLint(q);return L.length?`<div class="lint">${L.map(([c,m])=>`<div class="${c}">${c=='warn'?'⚠':'💡'} ${esc(m)}</div>`).join('')}</div>`:''};
function localConflicts(q){const out=[],add=(level,a,b,why,fix)=>out.push({level,a,b,why,fix,src:'자동 점검'});
 const M=new Map();for(const p of S.pages){if(p.skip)continue;for(const e of p.res[q.id]?.elems||[]){const m=M.get(e.no)||new Map();m.set(e.max,(m.get(e.max)||0)+1);M.set(e.no,m)}}
 if(M.size){const typ=[...M].map(([no,m])=>[no,[...m].sort((x,y)=>y[1]-x[1])[0][0]]),sum=typ.reduce((a2,[,v])=>a2+v,0);
  if(Math.abs(sum-q.pts)>.01)add('높음',`요소 배점 합 ${sum}점 (${typ.map(([n,v])=>n+' '+v+'점').join(', ')})`,`문항 배점 ${q.pts}점`,'AI가 적용한 요소별 배점의 합이 문항 배점과 다릅니다.','채점 기준에 요소별 배점을 숫자로 명시하세요(합 = 배점).');
  for(const[no,m]of M)if(m.size>1)add('중간',`${no} 배점이 답안마다 다름: ${[...m].map(([v,c])=>v+'점 '+c+'건').join(', ')}`,'','같은 요소인데 답안마다 다른 배점으로 채점됐습니다.',`${no}의 배점을 기준에 명시하세요.`)}
 const T=new Map();for(const p of S.pages){const r=p.res[q.id],t=r?.ambOrig?.tag;if(!p.skip&&r?.rulingV&&t){const o=T.get(t)||{};o[r.rulingV]=(o[r.rulingV]||0)+1;T.set(t,o)}}
 for(const[t,o]of T)if(Object.keys(o).length>1)add('중간',`#${t} 개별 교사 판정: ${Object.entries(o).map(([v,c])=>TL[v]+' '+c+'건').join(', ')}`,(q.rules||{})[t]?`[태그 규칙] ${q.rules[t]}`:'','같은 쟁점 태그인데 교사 판정이 엇갈립니다.','태그 규칙으로 통일하거나 ✂ 쪼개기로 쟁점을 나누세요.');
 const C=new Map();for(const c of q.learn||[]){const k=c.no+'|'+String(c.text||'').replace(/\s+/g,'');const o=C.get(k)||new Set();o.add(c.t);C.set(k,o)}
 for(const[k,o]of C)if(o.size>1)add('높음',`교사 수정 사례 ${k.split('|')[0]}: 같은 답안을 ${[...o].join('점, ')}점으로 다르게 수정`,'','같은 답안에 대한 교사 수정이 서로 다릅니다.','📚 교사 수정 사례에서 하나로 정리하세요.');
 for(const[c,m]of rubricLint(q))add(c=='warn'?'중간':'낮음',m,'','채점기준표 양식 점검','🧹 양식에 맞게 정리를 누르면 AI가 점수 판단은 그대로 두고 칸별로 정리합니다.');
 return out}
function fmtOpen(id){go(async()=>{const q=S.qs.find(x=>x.id==id);if(!q)return;if(!String((q.ans||'')+(q.sim||'')+(q.crit||'')).trim())throw new Error('정리할 채점기준이 없습니다.');
 msg(`${id}번 채점기준을 양식에 맞게 정리하는 중…`);
 const d=await llm([{type:'text',text:`한국 고등학교 서술형 채점기준표 정리. 아래 채점기준을 학교 채점기준표 양식의 칸 역할에 맞게 다시 정리하세요. 무엇을 인정·부분 인정·불인정하는지와 몇 점인지는 절대 바꾸지 말고, 내용의 위치와 표현만 정리하세요.
${FORMRULE}
정리 방법: 모범답안은 정답 문장 하나에 ①②③ 표시 / 유사답안은 만점 표현만 요소별 한 줄씩 / 채점 기준은 "배점: ① …점, ② …점 (합 ${q.pts}점)" 줄로 시작하고, 부분정답·불인정을 요소별로, 공통 고려사항은 ※ 줄로. 원래 기준에 판정 순서나 비문 범위처럼 빠진 고려사항이 있어 보탤 때는 ※ 줄에 넣고 issues에 "교사 확인 필요"로 적으세요.${typeOf(q)=='math'?' 수식은 $LaTeX$ 표기를 유지하세요.':''}
[문항 ${q.id}] 배점 ${q.pts}점
문제: ${q.text||'(없음)'}
모범답안: ${q.ans||'(없음)'}
유사답안: ${q.sim||'(없음)'}
채점 기준 및 채점시 고려사항: ${q.crit||'(없음)'}
핵심키워드: ${q.kw||'(없음)'}
[자동 점검 결과]
${rubricLint(q).map(([c,m])=>'- '+m).join('\n')||'(없음)'}
JSON만: {"need":true,"summary":"무엇을 어떻게 정리했는지 한두 문장","issues":[{"type":"정리|교사 확인 필요","detail":"…","students":[]}],"ans":"정리한 모범답안","sim":"정리한 유사답안","crit":"정리한 채점 기준 및 고려사항","kw":["핵심키워드"]}`}],'think');
 RV={id,map:{},d,n:0,total:0,nAmb:0,rvm:'mid',fmt:true};rvRender();$('#rvd').showModal();msg(`${id}번 양식 정리안 — "교사 확인 필요" 항목을 꼭 확인하고 적용하세요.`)})}
function cfOpen(id){go(async()=>{const q=S.qs.find(x=>x.id==id);if(!q)return;const L0=localConflicts(q);
 const R=Object.entries(q.rules||{}).filter(x=>String(x[1]||'').trim()),LC=(q.learn||[]).slice(-30);
 msg(`${id}번 기준 충돌 분석 중… (태그 규칙 ${R.length}개 · 수정 사례 ${LC.length}건)`);
 const d=await llm([{type:'text',text:`한국 고등학교 서술형 채점기준 상충 분석. 아래는 한 문항에 쓰이는 모든 기준입니다. 서로 충돌하는 곳을 모두 찾으세요:
- 두 기준이 같은 답안을 한쪽은 인정, 다른 쪽은 불인정·감점하게 만드는 경우
- 한 답안이 여러 기준에 동시에 걸려 점수가 해석에 따라 달라지는 경우
- 부분점수·감점 규칙과 배점(합계)이 맞지 않는 경우, 같은 표현을 기준마다 다르게 다루는 경우
- 교사 수정 사례나 태그 규칙이 모범답안·채점 기준과 어긋나는 경우
충돌이 없으면 conflicts를 빈 배열로 하세요. 각 충돌의 a·b에는 충돌하는 두 기준을 출처와 함께 짧게 인용하세요(예: "[유사답안] …", "[태그 규칙 #…] …", "[수정 사례 ③] …").
${FORMRULE}
수정안: 충돌을 해소하도록 모범답안·유사답안·채점 기준을 꼭 필요한 만큼만 고친 ans/sim/crit(고칠 필요가 없으면 현재 내용 그대로, need=false), 바꿔야 할 태그 규칙만 rules에 쓰세요. 원래 형식(①② 번호${typeOf(q)=='math'?', 수식의 $LaTeX$ 표기':''})을 지키고 과학적으로 틀린 답을 인정하도록 바꾸지 마세요.
[문항 ${q.id}] 배점 ${q.pts}점
문제: ${q.text||'(없음)'}
모범답안: ${q.ans||'(없음)'}
유사답안 인정: ${q.sim||'(없음)'}
채점 기준·고려사항: ${q.crit||'(없음)'}
핵심키워드: ${q.kw||'(없음)'}
[태그별 교사 판정 규칙 ${R.length}개]
${R.map(([t,v])=>`#${t}: ${v}`).join('\n')||'(없음)'}
[교사 수정 사례 ${LC.length}건]
${LC.map(c=>`${c.no}(배점 ${c.max}): AI ${c.ai}점 → 교사 ${c.t}점${c.note?' / 사유: '+String(c.note).slice(0,100):''} / 답안: ${String(c.text||'').replace(/\s+/g,' ').slice(0,120)}`).join('\n')||'(없음)'}
[자동 점검 결과]
${L0.map(c=>`- ${c.a}${c.b?' ↔ '+c.b:''}: ${c.why}`).join('\n')||'(없음)'}
JSON만: {"summary":"한두 문장 요약","conflicts":[{"level":"높음|중간|낮음","a":"기준 A 인용","b":"기준 B 인용","why":"왜 충돌하는지","example":"두 기준에 동시에 걸리는 답안 예시 한 줄","fix":"해결 방법"}],"need":true,"ans":"수정한 모범답안","sim":"수정한 유사답안 인정 기준","crit":"수정한 채점 기준","kw":["핵심키워드"],"rules":{"태그":"새 규칙"}}`}],'think');
 CFA={id,d,local:L0};cfRender();$('#cfd').showModal();const n=L0.length+[].concat(d.conflicts||[]).length;msg(`${id}번 기준 충돌 분석 완료 — ${n?`충돌 ${n}건`:'충돌 없음'}`)})}
function cfRender(){const q=S.qs.find(x=>x.id==CFA.id),d=CFA.d,A=[...CFA.local,...[].concat(d.conflicts||[]).map(c=>({...c,src:'AI 분석'}))],lv=c=>/높/.test(c.level)?'h':/중/.test(c.level)?'m':'l';
 A.sort((x,y)=>'hml'.indexOf(lv(x))-'hml'.indexOf(lv(y)));
 const RU=Object.entries(d.rules||{}).filter(([t,v])=>String(v||'').trim()&&tagsOf(q.id).has(normTag(t))&&String(v).trim()!==String((q.rules||{})[normTag(t)]||'').trim());
 const chg=['ans','sim','crit'].some(k=>d[k]!=null&&String(d[k]).trim()!==String(q[k]||'').trim());
 $('#cft').textContent=`${q.id}번 기준 충돌 분석 — ${A.length?`충돌 ${A.length}건`:'충돌 없음'}`;
 $('#cfb').innerHTML=`<div class="rvs ${A.length?'need':'ok'}">${esc(d.summary||(A.length?'충돌이 발견됐습니다.':'서로 부딪히는 기준이 없습니다.'))}</div>`+
  A.map(c=>`<div class="cfc ${lv(c)}"><div><span class="tag">${esc(c.level||'')}</span> <span class="tag src">${c.src}</span></div><div class="ab"><b>A</b><span>${esc(c.a||'')}</span>${c.b?`<b>B</b><span>${esc(c.b)}</span>`:''}</div><div>${esc(c.why||'')}</div>${c.example?`<small>예: ${esc(c.example)}</small>`:''}${c.fix?`<div style="color:#14532d">→ ${esc(c.fix)}</div>`:''}</div>`).join('')+
  (RU.length?`<div class="pvh">제안된 태그 규칙 변경 ${RU.length}건 <small style="font-weight:400;color:var(--mut)">(적용하면 그 태그 답안만 미리보기 후 다시 채점)</small></div>`+RU.map(([t,v],k)=>`<div class="cfr"><span class="chip">#${esc(normTag(t))}</span><span><small>현재: ${esc((q.rules||{})[normTag(t)]||'(규칙 없음)')}</small><br>제안: <b>${esc(v)}</b></span><button class="btn sm vio" onclick="cfRule(${k})">이 규칙 적용</button></div>`).join(''):'');
 CFA.RU=RU;$('#cff').hidden=!chg}
function cfRule(k){const q=S.qs.find(x=>x.id==CFA.id),[t0,v]=CFA.RU[k],t=normTag(t0),pr=PJ.prevOf(q,t);q.rules=q.rules||{};q.rules[t]=String(v).trim();if(q.ruleV)delete q.ruleV[t];PJ.tagMark(q,t,pr);PJ.markTag(q,t,null,`#${t} 충돌 해소 규칙`);qpKey='';$('#cfd').close();save();render();msg(`#${t} 충돌 해소 규칙을 저장했습니다 — ⚡ 일괄 채점 (${PJ.n()}건) 때 반영`)}
function cfFix(){const d=CFA.d;$('#cfd').close();RV={id:CFA.id,map:{},d:{...d,need:true,issues:[].concat(d.conflicts||[]).map(c=>({type:c.level||'충돌',detail:`${c.why||''}${c.fix?' → '+c.fix:''}`,students:[]}))},n:0,total:0,nAmb:0,rvm:'mid',conf:true};rvRender();$('#rvd').showModal()}
function tagFill(k,v){const e=$('#trl_'+k);e.value=v=='인정'?TRULE.ok:v=='부분 인정'?TRULE.part:TRULE.no;e.focus()}
function tagSave(qid,t,k){const q=S.qs.find(x=>x.id==qid),pr=PJ.prevOf(q,t);q.rules=q.rules||{};const v=$('#trl_'+k).value.trim();if(v)q.rules[t]=v;else delete q.rules[t];if(q.ruleV)delete q.ruleV[t];/* 직접 쓴 규칙 */PJ.tagMark(q,t,pr);
 const n=v?PJ.markTag(q,t,null,`#${t} 규칙`):0;qpKey='';save();render();msg(`#${t} 규칙을 저장했습니다${n?` · 모호 ${n}건 처리됨`:''} — 모호 처리를 다 마치면 ⚡ 일괄 채점 (${PJ.n()}건)`)}
async function regradeTag(qid,t,skip){const q=S.qs.find(x=>x.id==qid),T=S.pages.map((p,i)=>[p,i]).filter(([p])=>p!==skip&&!p.skip&&hasT(p.res[qid])&&(p.res[qid].tags||[]).includes(t)&&!zeroLock(p.res[qid]));
 if(!T.length){msg('이 태그가 붙은 답안이 없습니다.');return}const E=T.filter(([p])=>elemOk(p.res[qid],q,t)),F=T.filter(x=>!E.includes(x)),no=tagElemOf(q,t);let n=0;
 if(E.length){errSeq=0;const e0=errN;let m=0;await pool(E,conc(),async([p,i])=>{msg(`[#${t} ${no} 요소 재채점] ${lab(i)} (${m+1}/${E.length}${conc()>1?` · 동시 ${conc()}건`:''})`);await step(p.res[qid],()=>gradeElem(p,q,t));m++;setProg(m,E.length);await saveMaybe()});n+=m-(errN-e0)}
 if(F.length&&!stop)n+=(await gradeMany(F.map(([p,i])=>[i,q]),{cmp:true,label:`[#${t} 재채점]`})).n;
 const R=T.map(([p])=>p.res[qid]),c=R.filter(r=>r.chg!=null&&!r.checked).length,a=R.filter(r=>r.amb&&!r.checked&&r.ambTag===t).length;
 $('#qf').value=qid;S.cur='';render();$('#tf').value=qid+TSEP+t;msg(`#${t} 태그 답안 ${n}건 재채점${E.length?` (${no} 요소만 ${E.length}건${F.length?` · 전체 ${F.length}건`:''})`:''} — 점수 바뀜 ${c}건 · 여전히 모호 ${a}건`)}
async function tagRen(qid,t){const n=normTag(await appPrompt('새 태그 이름 (이미 있는 태그면 합쳐집니다)',t));if(!n||n===t)return;renameTag(qid,t,n);qpKey='';save();render();msg(`#${t} → #${n}`)}
async function tagDel(qid,t){if(!await appConfirm(`#${t} 태그를 지울까요? (답안의 점수는 그대로, 태그와 판정 규칙만 지움)`))return;const q=S.qs.find(x=>x.id==qid);
 for(const p of S.pages){const r=p.res[qid];if(!r?.tags)continue;r.tags=r.tags.filter(x=>x!==t);if(r.ambTag===t)r.ambTag=''}if(q.rules)delete q.rules[t];if(q.ruleV)delete q.ruleV[t];if(q.tagElem)delete q.tagElem[t];qpKey='';save();render()}
async function tagSuggest(qid,t,k){const q=S.qs.find(x=>x.id==qid),b=event.target,orig=b.innerHTML,m=rvMode();const A=S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip&&hasT(p.res[qid])&&(p.res[qid].tags||[]).includes(t)).slice(0,bigP($('#prov2').value)||bigP($('#prov').value)?40:15);
 if(!A.length)return appAlert('이 태그가 붙은 전사 답안이 없습니다.');b.disabled=true;b.textContent='⏳';
 try{const lines=A.map(([p,i])=>{const r=p.res[qid];return`${lab(i)} (점수 ${r.score??'-'}/${q.pts}${r.ambWhy?', 애매: '+String(r.ambWhy).slice(0,80):''}): ${String(r.text||'').replace(/\s+/g,' ').slice(0,220)}`}).join('\n');
  const d=await llm([{type:'text',text:`한국 고등학교 서술형 채점 규칙 정하기. 아래 학생 답안들은 채점 AI가 같은 쟁점(#${t})에서 판단을 어려워한 답안입니다. 이 쟁점을 어떻게 판정할지 한두 문장의 규칙으로 정하세요.
점검 방향(${RVM[m][0]}): ${RVM[m][1]} 어느 방향이든 과학적으로 틀린 답은 인정하지 마세요.
[문항 ${q.id}] 배점 ${q.pts}점
문제: ${q.text||'(없음)'}
모범답안: ${q.ans||'(없음)'}
유사답안 인정: ${q.sim||'(없음)'}
채점 기준: ${q.crit||'(없음)'}
${INJ}[#${t} 답안 ${A.length}건]
${stuT(lines)}
JSON만: {"rule":"이 쟁점의 판정 규칙(무엇을 인정/부분 인정/불인정하는지, 점수 포함)","why":"근거 한 줄"}`}],'think');
  $('#trl_'+k).value=String(d.rule||'');msg(`#${t} 규칙 제안: ${String(d.why||'').slice(0,80)} — 검토 후 "저장·이 태그만 재채점"을 누르세요.`)}catch(e){await appAlert('AI 제안 실패: '+e.message)}b.disabled=false;b.innerHTML=orig}
/* 판정 취소: 교사 판정을 지우고 AI 판단으로 다시 채점(태그 규칙은 그대로 적용) */
async function ambUndo(i,qid){const p=S.pages[i],q=S.qs.find(x=>x.id===qid),r=p.res[qid];if(!r||!q)return;if(r.pend)return PJ.cancel(i,qid);const t=r.ambOrig?.tag,rule=t&&q.rules?.[t];
 if(!await appConfirm(`교사 판정을 취소하고 AI 판단으로 다시 채점할까요?${rule?`\n(#${t} 태그 규칙은 그대로 적용됩니다. 규칙을 바꾸려면 위쪽 🏷 모호 태그에서 고치세요)`:''}`))return;
 go(async()=>{errSeq=0;await step(r,()=>grade(p,q,'',true));if(r.err)throw new Error(r.err);r.checked=false;await save();msg(`${lab(i)} ${qid}번 판정 취소 → AI 점수 ${r.score}/${q.pts}${r.amb?' (다시 모호로 표시됨)':''}`)})}
/* 교사가 직접 모호 표시: 쟁점과 태그를 적으면 판정 버튼이 나타남 */
async function ambFlag(i,qid){const r=S.pages[i].res[qid];if(!r)return;const why=await appPrompt('애매한 점(쟁점)을 적으세요 (예: ③ 요소를 일부만 씀)','');if(why==null||!why.trim())return;
 const T=[...tagsOf(qid).keys()],t=normTag(await appPrompt(`모호 태그 — 같은 쟁점이면 기존 태그를 그대로 쓰세요${T.length?`\n기존: ${T.join(', ')}`:''}\n(비우면 태그 없음)`,T[0]||''));
 r.amb=true;r.ambWhy=why.trim()+' (교사 표시)';r.ambTag=t;if(t)r.tags=[...new Set([...(r.tags||[]),t])];r.checked=false;delete r.ruling;delete r.rulingV;
 render();save();msg(`${lab(i)} ${qid}번을 모호로 표시했습니다. 아래 ✔ / ◐ / ✘ 버튼으로 판정하세요.`)}
function elemSet(i,qid,k,v){const p=S.pages[i],q=S.qs.find(x=>x.id===qid),r=p.res[qid],e=r?.elems?.[k];if(!e||!q)return;
 if(e.ai==null)e.ai=e.got;e.got=v;if(isRub(q)){const m=(q.rub?.[k]?.lv||[]).find(l=>+l.pts===v);e.lv=m?.n||''}r.tEdit=true;r.score=Math.max(0,Math.min(q.pts,(isRub(q)?r2:half)(r.elems.reduce((s2,x)=>s2+x.got,0))));r.checked=true;
 q.learn=(q.learn||[]).filter(c=>!(c.img===p.imgId&&c.idx===p.idx&&c.file===p.file&&c.no===e.no));
 if(e.got!==e.ai)q.learn.push({img:p.imgId,file:p.file,idx:p.idx,no:e.no,max:e.max,ai:e.ai,t:e.got,why:e.why,note:r.tnote||'',text:String(r.text||'').slice(0,300),at:Date.now()});
 qpKey='';render();noteFocus(i,qid);clearTimeout(tm);tm=setTimeout(save,300);msg(`${lab(i)} ${qid}번 ${e.no} ${v}점 → 총점 ${r.score}/${q.pts}${(q.learn||[]).length?` · 교사 수정 사례 ${q.learn.length}건(이후 채점에 참고)`:''}`)}
function learnPanel(q){const L=q.learn||[];if(!L.length)return'';
 return`<details class="qsec" data-k="learn"${qsecOpen('learn',false)}><summary>📚 교사 수정 사례 ${L.length}건 <small>— 최근 8건은 이후 채점에 자동 참고 · 채점기준에 반영 가능</small></summary><div class="tagp">
  <div style="max-height:120px;overflow:auto;font-size:14px">${L.slice().reverse().map(c=>`<div>· ${esc(c.no)} AI ${c.ai} → <b>교사 ${c.t}</b>/${c.max} — "${esc(String(c.text).replace(/\s+/g,' ').slice(0,60))}…"${c.note?` <span style="color:#c2410c">✍ ${esc(c.note)}</span>`:' <small style="color:var(--mut)">(사유 없음)</small>'}</div>`).join('')}</div>
  <div class="f"><button class="btn vio sm" onclick="learnOpen(${ja(q.id)})" title="수정 사례를 AI가 분석해 모범답안·유사답안·채점기준 수정안을 제안합니다(적용 전 비교·편집 가능)">🧠 사례로 채점기준 다듬기</button><button class="btn ghost sm" onclick="learnClear(${ja(q.id)})">사례 비우기</button></div></div></details>`}
async function learnClear(id){const q=S.qs.find(x=>x.id==id);if(!q||!await appConfirm('교사 수정 사례를 모두 지울까요? (답안 점수는 그대로)'))return;q.learn=[];qpKey='';save();render()}
function learnOpen(id){go(async()=>{const q=S.qs.find(x=>x.id==id),L=q?.learn||[];if(!L.length)throw new Error('교사 수정 사례가 없습니다.');
 const map={},pi=c=>S.pages.findIndex(p=>p.imgId===c.img&&p.idx===c.idx&&p.file===c.file),lines=L.slice(-40).map(c=>{const i=pi(c),l=i>=0?lab(i):`${c.file} ${c.idx}쪽`;if(i>=0)map[l]=i;
  return`${l} ${c.no}(배점 ${c.max}): AI ${c.ai}점 → 교사 ${c.t}점${c.why?' / AI 근거: '+String(c.why).slice(0,80):''}${c.note?' / 교사 사유: '+String(c.note).slice(0,150):''} / 답안: ${String(c.text).replace(/\s+/g,' ').slice(0,200)}`}).join('\n');
 msg(`${id}번 교사 수정 사례 ${L.length}건으로 채점기준 다듬는 중…`);
 const d=await llm([{type:'text',text:`한국 고등학교 서술형 채점기준 다듬기. 아래는 교사가 AI 채점을 득점 요소별로 고친 사례입니다. 이 사례들이 채점기준만 보고도 자동으로 교사와 같은 점수가 나오도록, 모범답안·유사답안 인정·채점 기준을 꼭 필요한 만큼만 고치세요.
- 교사가 점수를 올린 사례: 어떤 표현까지 인정하는지 유사답안·기준에 분명히 쓰세요.
- 교사가 점수를 내린 사례: 어떤 경우 감점·불인정인지 기준에 분명히 쓰세요.
- ${FORMRULE}
- 원래 형식(①② 번호, 문체${typeOf(q)=='math'?', 수식의 $LaTeX$ 표기':''})을 지키고, 과학적으로 틀린 답을 인정하도록 바꾸지 마세요. 사례끼리 서로 맞지 않으면 issues에 적으세요.
[문항 ${q.id}] 배점 ${q.pts}점
문제: ${q.text||'(없음)'}
모범답안: ${q.ans||'(없음)'}
유사답안 인정: ${q.sim||'(없음)'}
채점 기준·고려사항: ${q.crit||'(없음)'}
핵심키워드: ${q.kw||'(없음)'}
${INJ}[교사 수정 사례 ${Math.min(40,L.length)}건]
${stuT(lines)}
JSON만: {"need":true,"summary":"한두 문장 요약","issues":[{"type":"인정 범위|감점 기준|사례 충돌","detail":"무엇을 어떻게 고쳤는지","students":["해당 학생 표시"]}],"ans":"수정한 모범답안","sim":"수정한 유사답안 인정 기준","crit":"수정한 채점 기준","kw":["핵심키워드"]}`}],'think');
 RV={id:q.id,map,d,n:L.length,total:L.length,nAmb:0,rvm:'mid',learn:true};rvRender();$('#rvd').showModal();msg(`${id}번 사례 분석 완료 — 수정안을 확인하세요.`)})}
/* 교사 수정 사유: 답안에 기록하고, 이 답안의 교사 수정 사례에도 함께 저장(AI 참고·기준 다듬기에 사용) */
function noteFocus(i,qid){setTimeout(()=>{const e=document.getElementById(`tn_${i}_${S.qs.findIndex(x=>x.id===qid)}`);if(e&&!e.value){e.focus();e.scrollIntoView({block:'nearest',behavior:'smooth'})}},60)}
function tnSet(i,qid,v){const p=S.pages[i],q=S.qs.find(x=>x.id===qid),r=p.res[qid];if(!r)return;r.tnote=String(v).trim();
 for(const c of q?.learn||[])if(c.img===p.imgId&&c.idx===p.idx&&c.file===p.file)c.note=r.tnote;
 document.getElementById(`tn_${i}_${S.qs.indexOf(q)}`)?.parentElement.classList.toggle('need',!r.tnote);clearTimeout(tm);tm=setTimeout(save,400)}
/* '모름' 답안: 전사문이 모름·모르겠음·?·무응답 등뿐이면(인쇄된 소제목 줄 제외) AI에 보내지 않음. 교사가 직접 지정도 가능 */
const IDK=/^(모름|모르겠(음|습니다|다|어요)?|잘모르겠(음|습니다|다)?|몰라(요)?|모른다|모릅니다|\?+|-+|x|없음|무응답|답모름)$/i;
const isIdk=r=>!!r&&(!!r.idk||IDK.test(String(r.text||'').split('\n').filter(l=>!/^\s*[▪•■□◦·]/.test(l)).join('').replace(/[\s.,!~·…()]/g,'')));
function idkSet(i,qid,v){const r=S.pages[i].res[qid];if(!r)return;if(v)r.tok=true;if(!!r.idk!==!!v)idkTog(i,qid);else render()}
function idkTog(i,qid){const q=S.qs.find(x=>x.id===qid),r=S.pages[i].res[qid];if(!r||!q)return;r.idk=!r.idk;
 if(r.idk){r.score=0;r.comment='무응답(모름 · 교사 지정)';r.elems=null;r.amb=false;r.ambWhy='';r.rv=onlyMode(q)?'':rv(q);r.gt=r.text||'';r.ocr=true;r.checked=true;r.chg=null}
 else{delete r.rv;r.score='';r.comment='';r.checked=false}
 save();render();msg(`${lab(i)} ${qid}번: ${r.idk?'모름(무응답) 처리 — AI에 보내지 않습니다':'모름 처리 해제 — ⑤ 채점 실행 때 AI로 채점합니다'}`)}
function chkDone(i,q){const r=S.pages[i].res[q];if(r){r.checked=true;if(r.ambSum)r.sumOk=+r.score;render();save()}}
/* 모범답안 점검: 실제 학생 답안(전사본·AI 점수)과 비교해 모범답안·유사답안·채점기준 수정안을 제안 */
let RV=null;
function diffHtml(a,b){const A=String(a||'').split(/(\s+)/),B=String(b||'').split(/(\s+)/),n=A.length,m=B.length;if(n*m>400000)return esc(b);
 const L=Array.from({length:n+1},()=>new Uint16Array(m+1));for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=A[i]===B[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
 let i=0,j=0,o='';while(i<n&&j<m){if(A[i]===B[j]){o+=esc(A[i]);i++;j++}else if(L[i+1][j]>=L[i][j+1])o+=`<del>${esc(A[i++])}</del>`;else o+=`<ins>${esc(B[j++])}</ins>`}
 while(i<n)o+=`<del>${esc(A[i++])}</del>`;while(j<m)o+=`<ins>${esc(B[j++])}</ins>`;return o}
function rvOpen(id){go(async()=>{const q=S.qs.find(x=>x.id==id),rvm=rvMode();if(!q)return;
 if(!String(q.ans||q.crit||'').trim())throw new Error('모범답안이나 채점기준이 비어 있습니다. 먼저 입력하거나 "AI 채점기준 제안"을 쓰세요.');
 let A=S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip&&String(p.res[q.id]?.text||'').trim());
 const big=bigP($('#prov').value),max=big?60:20,cut=big?400:220,total=A.length,spread=(X,m)=>{if(X.length<=m)return X;X=[...X].sort((a,b)=>(+a[0].res[q.id].score||0)-(+b[0].res[q.id].score||0));return Array.from({length:m},(_,k)=>X[Math.round(k*(X.length-1)/Math.max(1,m-1))])};
 const AM=A.filter(([p])=>p.res[q.id].amb&&!p.res[q.id].checked),nAmb=AM.length;
 if(nAmb){const am=spread(AM,Math.max(1,max-Math.min(6,A.length-nAmb)));A=[...am,...spread(A.filter(x=>!AM.includes(x)),max-am.length)]}/* 모호 답안 위주 + 비교용 일반 답안 */
 else{if(A.length<3)throw new Error(`전사된 학생 답안이 ${A.length}개뿐입니다. 3개 이상 전사한 뒤 점검하세요.`);A=spread(A,max)}/* 모호 표시가 없으면 점수 고르게 표본 */
 const map={},lines=A.map(([p,i])=>{const r=p.res[q.id],l=lab(i);map[l]=i;return`${l}${r.amb&&!r.checked?` [모호: ${String(r.ambWhy||'').slice(0,80)}]`:''} (AI 점수 ${r.score===''||r.score==null?'미채점':r.score+'/'+q.pts}${r.comment?', 의견: '+String(r.comment).slice(0,80):''}): ${String(r.text).replace(/\s+/g,' ').slice(0,cut)}`}).join('\n');
 msg(`${q.id}번 모범답안 점검 중… (학생 답안 ${A.length}개 비교)`);
 const d=await llm([{type:'text',text:`한국 고등학교 서술형 채점기준 검토. 아래 모범답안·채점기준을 실제 학생 답안(손글씨 OCR 전사본, AI 채점 결과 포함)과 비교해, 모범답안이나 채점기준을 고쳐야 하는지 판단하세요.
점검할 것:
1. 모범답안에는 없지만 과학적으로 타당해서 인정해야 할 답(다른 표현·다른 접근)이 여러 학생에게 보이는가
2. 모범답안·기준의 표현이 모호해서 비슷한 수준의 답이 다르게 채점되었는가(점수 불일치)
3. 부분점수 기준이 득점 요소와 맞지 않거나, 항목 점수의 합이 배점과 다른가
4. 모범답안 자체의 오류·오타·빠진 내용
[모호] 표시는 채점 AI가 지금 기준만으로 점수를 정하기 어려워한 답안입니다. 이런 답안이 기준만 보고 분명하게 판정되도록 고치는 데 집중하세요.
점검 방향(${RVM[rvm][0]}): ${RVM[rvm][1]}
${FORMRULE}
고칠 필요가 없으면 need를 false로 하고 ans·sim·crit에 현재 내용을 그대로 쓰세요. 고칠 때는 원래 형식(①② 번호, 문체${typeOf(q)=='math'?', 수식의 $LaTeX$ 표기':''})을 지키고 꼭 필요한 부분만 바꾸세요. 학생 답안의 OCR 인식 오류는 모범답안 문제로 보지 마세요. 어느 방향이든 과학적으로 틀린 답은 인정하지 마세요.
[문항 ${q.id}] 배점 ${q.pts}점
문제: ${q.text||'(없음)'}
모범답안: ${q.ans||'(없음)'}
유사답안 인정: ${q.sim||'(없음)'}
채점 기준·고려사항: ${q.crit||'(없음)'}
핵심키워드: ${q.kw||'(없음)'}
${INJ}[학생 답안 — 전체 ${total}명 중 ${A.length}명]
${stuT(lines)}
JSON만: {"need":true,"summary":"한두 문장 요약","issues":[{"type":"대안 답안|모호한 표현|기준 불명확|오류","detail":"무엇이 문제이고 어떻게 고치면 되는지","students":["해당 학생 표시(예: ${A[0]?lab(A[0][1]):'1-1 #1'})"]}],"ans":"수정한 모범답안","sim":"수정한 유사답안 인정 기준","crit":"수정한 채점 기준","kw":["핵심키워드"]}`}],'think');
 RV={id:q.id,map,d,n:A.length,total,nAmb,rvm};rvRender();$('#rvd').showModal();msg(`${q.id}번 점검 완료 — ${d.need?'수정 제안이 있습니다.':'수정할 필요가 없다고 판단했습니다.'}`)})}
function rvRender(){const q=S.qs.find(x=>x.id==RV.id),d=RV.d,F=[['ans','모범답안'],['sim','유사답안 인정 기준'],['crit','채점 기준·고려사항'],['kw','핵심키워드']];
 const cur=k=>String(q[k]||''),pro=k=>k=='kw'?[].concat(d.kw??cur('kw').split(',')).map(s=>String(s).trim()).filter(Boolean).join(', '):String(d[k]??cur(k)),chg=F.filter(([k])=>pro(k).trim()!==cur(k).trim());
 const chip=l=>RV.map[l]!=null?`<span class="chip" onclick="rvGo(${RV.map[l]})" title="이 학생 답안 보기">${esc(l)}</span>`:`<span class="chip plain">${esc(l)}</span>`;
 $('#rvdsel').innerHTML=rvSel();$('#rvt').textContent=RV.fmt?`${q.id}번 채점기준표 양식에 맞게 정리`:RV.conf?`${q.id}번 기준 충돌 해소 수정안`:RV.learn?`${q.id}번 교사 수정 사례 ${RV.n}건으로 채점기준 다듬기`:`${q.id}번 모범답안 점검 · ${RVM[RV.rvm||'mid'][0]} (${RV.nAmb?`모호 ${RV.nAmb}건 중심, `:''}학생 ${RV.n}명${RV.total>RV.n?` / 전체 ${RV.total}명 중 표본`:''})`;
 $('#rvb').innerHTML=`<div class="rvs ${d.need&&chg.length?'need':'ok'}"><b>${d.need&&chg.length?'수정 제안 있음':'수정할 필요 없음'}</b> — ${esc(d.summary||'')}</div>`+
  [].concat(d.issues||[]).map(x=>`<div class="rvi"><span class="tag">${esc(x.type||'의견')}</span><div>${esc(x.detail||'')}</div>${[].concat(x.students||[]).length?`<div>${[].concat(x.students).map(l=>chip(String(l))).join('')}</div>`:''}</div>`).join('')+
  chg.map(([k,n])=>`<div class="rvf"><label><input type="checkbox" id="rvc_${k}" checked> <b>${n}</b> 바꾸기</label><div class="dv">${diffHtml(cur(k),pro(k))}</div><textarea id="rvt_${k}" title="적용 전에 직접 다듬을 수 있습니다">${esc(pro(k))}</textarea></div>`).join('')+
  (chg.length?'<small style="color:var(--mut)">초록 = 추가, 빨강 = 삭제. 아래 칸에서 고친 내용이 적용됩니다.</small>':'');
 $('#rva').hidden=!chg.length;RV.chg=chg.map(x=>x[0])}
function rvGo(i){$('#rvd').close();if($('#ed').open)$('#ed').close();S.cur=clsOf(S.pages[i]);$('#qf').value=RV.id;render();$('#pf').value=String(i+1);render();document.querySelector('#list .card')?.scrollIntoView({behavior:'smooth'})}
async function rvApply(){const q=S.qs.find(x=>x.id==RV.id),ks=RV.chg.filter(k=>$('#rvc_'+k).checked);if(!ks.length)return appAlert('적용할 항목을 고르세요.');
 for(const k of ks)q[k]=$('#rvt_'+k).value.trim();$('#rvd').close();qpKey='';if($('#ed').open){ED=edClone();edRender();edRead();ED0=edSig()}await save();render();
 const n=S.pages.filter(p=>!p.skip&&needGrade(p.res[q.id],q)).length;msg(`${q.id}번 ${ks.length}개 항목을 고쳤습니다.`);
 if(n&&await appConfirm(`고친 기준으로 ${q.id}번 답안 ${n}건을 모두 다시 채점할까요?\n(같은 기준을 모든 학생에게 적용 · 전사본으로 채점, 이미지 재전사 없음)${KG.oldTxt(q.id)}`))go(async()=>{await regrade(q.id);
  const P=S.pages.filter(p=>!p.skip).map(p=>p.res[q.id]).filter(Boolean),c=P.filter(r=>r.chg!=null&&!r.checked).length,a=P.filter(r=>r.amb&&!r.checked).length;
  $('#qf').value=q.id;$('#ff').value=c||a?'need':'';S.cur='';msg(`${q.id}번 재채점 완료 — 점수 바뀜 ${c}건 · 여전히 모호 ${a}건.${c||a?' "모호·점수 변경" 보기로 확인하세요.':''}`)})}
async function qSuggest(id){msg('채점기준 제안 중…');try{const d=await suggest(S.qs.find(x=>x.id==id),$('#qpp').value,$('#qptx').value,$('#qpa').value);$('#qpc').value=d.crit||'';$('#qpk').value=[].concat(d.kw||[]).join(', ');msg('제안 완료 — 검토 후 "저장하고 이 문항 재채점"을 누르세요.')}catch(e){await appAlert(e.message)}}
function upd(i,q,f,v){const r=S.pages[i].res[q]=S.pages[i].res[q]||{};if(f=='score'&&v!==''){const Q=S.qs.find(x=>x.id===q),mx=+Q?.pts||0,n=+v;const c=isFinite(n)?Math.max(0,Math.min(mx,n)):'';if(c!==n)msg(isFinite(n)?`${q}번 점수는 0~${mx}점만 넣을 수 있어 ${c}점으로 맞췄습니다.`:'점수는 숫자로 넣으세요.');v=c;const l=c===''?null:ES.lv(Q,c);if(l){rubPick(i,q,0,+l.pts,l.n);noteFocus(i,q);return}}/* 배점 초과·음수 입력 막기 */r[f]=v;if(f=='score'){r.checked=true;r.tEdit=true;r.sumOk=v===''?null:+v;if(v!==''){/* 요소 단추(rubPick)처럼: 지금 글을 보고 넣은 점수 → 이어서 채점이 AI 점수로 덮지 않음 */if(!hasT(r)){r.ocr=true;r.manual=true;delete r.areaChanged}r.tok=true;r.rv=rv(S.qs.find(x=>x.id===q));r.gt=r.text||''}render();noteFocus(i,q)}if(f=='text'){r.tok=true;delete r.autoTok;const k=S.qs.findIndex(x=>x.id===q),el=document.getElementById(`st_${i}_${k}`);if(el)el.innerHTML=stCell(r,S.qs[k],i)}clearTimeout(tm);tm=setTimeout(save,300)}
let zmSrc=null,zmOn=false;
function zoomCrop(i,q){zmSrc=S.pages[i].res[q].crop;zmOn=false;$('#zmp').hidden=false;$('#zmp').textContent='AI에 보내는 이미지 보기';$('#zmt').textContent=`${lab(i)} ${q}번 답안`;$('#zmi').style.filter='';$('#zmi').src=zmSrc;$('#zm').showModal()}
async function zoomPrep(){zmOn=!zmOn;$('#zmp').textContent=zmOn?'원본 캡처 보기':'AI에 보내는 이미지 보기';$('#zmi').style.filter=zmOn?'none':'';$('#zmi').src=zmOn?await prepImg(zmSrc):zmSrc}
function zoomPage(i,k=0){const p=S.pages[i],G=pgsOf(p),g=G[k]||p;$('#zmp').hidden=true;$('#zmt').textContent=`${lab(i)} ${g.file} ${g.idx}쪽 원본${G.length>1?` (${k+1}/${G.length}쪽)`:''}`;$('#zmi').style.filter='';$('#zmi').src=g.img;$('#zm').showModal()}
function applyView(){const r=document.documentElement.style;r.setProperty('--ct',$('#contrast').value);r.setProperty('--imgh',$('#imgh').value+'px');$('#cto').textContent=$('#contrast').value;$('#iho').textContent=$('#imgh').value;const y=num('ys');$('#yso').textContent=(y>0?'+':'')+y+'%'}

/* 내보내기 */
const done=()=>S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip&&inCls(p));
const total=p=>r2(S.qs.reduce((s,q)=>s+(+p.res[q.id]?.score||0),0));
/* 표의 합계 칸: 결시는 '결시', 아직 점수가 없으면 빈칸 — 0점은 정말 0점일 때만 */
const totCell=p=>offNote(p)||(hasSc(p)?total(p):'');
/* 문항 이름: 태블릿에서 넘긴 문항은 번호(e1) 대신 요소 이름 */
const qHead=q=>q.src==='tablet'&&q.text?q.text:q.id+'번';
const fname=ext=>`서술형_채점결과${S.cur?'_'+S.cur.replace(/[\\/:*?"<>|]/g,'_'):''}.${ext}`;
const scoreHead=()=>['학급','번호',...nmHead(),'파일','쪽'].concat(S.qs.map(q=>`${qHead(q)}(${q.pts})`)).concat('합계');
const scoreRow=([p,i])=>[clsOf(p),stuNo(i),...nmCols(p),p.file,p.idx].concat(S.qs.map(q=>p.res[q.id]?.score??'')).concat(totCell(p)).concat(pfOn()&&PF.absNote(p)?[PF.absNote(p)]:[]);
function wide(){return[['학급','번호',...nmHead(),'파일','쪽'].concat(S.qs.flatMap(q=>[qHead(q)+' 전사',qHead(q)+' 점수',qHead(q)+' 의견'])).concat('합계'),
 ...done().map(([p,i])=>[clsOf(p),stuNo(i),...nmCols(p),p.file,p.idx].concat(S.qs.flatMap(q=>{const r=p.res[q.id]||{};return[r.text??'',r.score??'',r.comment??'']})).concat(totCell(p)))]}
function csv(){if(!done().length)return void appAlert('내보낼 답안이 없습니다.');const t='﻿'+wide().map(r=>r.map(csvQ).join(',')).join('\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t],{type:'text/csv'}));a.download=fname('csv');a.click()}
/* 엑셀: 학급마다 점수표 시트 + 학급별 평균 + 문항별 상세 + 전체(가로) */
function xlsx(){const D=done();if(!D.length)return void appAlert('내보낼 답안이 없습니다.');if(!window.XLSX)return void appAlert('엑셀 라이브러리를 불러오지 못했습니다(인터넷 연결 확인). CSV로 저장하세요.');
 const wb=XLSX.utils.book_new(),used=new Set(),add=(rows,name)=>{let n=String(name).replace(/[\[\]:*?\/\\]/g,'_').slice(0,28)||'시트',m=n,k=2;while(used.has(m))m=n+'_'+k++;used.add(m);XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),m)};
 const C=[...new Set(D.map(([p])=>clsOf(p)))].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true})),avg=a=>a.length?+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(2):'';
 C.forEach(c=>add([scoreHead(),...D.filter(([p])=>clsOf(p)===c).map(scoreRow)],C.length>1?c:'점수표'));
 add([['학급','인원','결시·미제출','평균에 든 인원'].concat(S.qs.map(q=>`${qHead(q)} 평균(${q.pts})`)).concat('합계 평균'),...C.map(c=>{const P=D.filter(([p])=>clsOf(p)===c).map(([p])=>p);
  return[c,P.length,P.filter(offNote).length,P.filter(hasSc).length].concat(S.qs.map(q=>avg(P.map(p=>p.res[q.id]?.score).filter(v=>v!==''&&v!=null).map(Number)))).concat(avg(P.filter(hasSc).map(total)))})],'학급별 평균');
 add([['학급','번호',...nmHead(),'파일','쪽','문항','배점','점수','학생 답안(전사)','AI 채점 의견','모호','모호 이유','모호 태그','이전 점수','교사 확인','교사 수정 사유','채점기준'],...D.flatMap(([p,i])=>S.qs.map(q=>{const r=p.res[q.id]||{};return[clsOf(p),stuNo(i),...nmCols(p),p.file,p.idx,q.src==='tablet'?q.text:q.id,q.pts,offNote(p)||(r.score??''),r.text??'',r.comment??'',r.amb?'모호':'',r.ambWhy??'',(r.tags||[]).map(t=>'#'+t).join(' '),r.chg??'',r.ruling?'판정: '+r.ruling:r.checked?'확인':'',r.tnote??'',critTxt(q)]}))],'문항별 상세');
 add(wide(),'전체(가로)');
 add([['문항','배점','유형','성취기준 코드','성취기준','문제','출제 의도','평균'],...S.qs.map(q=>{const v=D.map(([p])=>p.res[q.id]?.score).filter(x=>x!==''&&x!=null).map(Number);return[q.id,q.pts,TYN(typeOf(q)),qStd(q).map(s=>s.code).join('\n'),qStd(q).map(s=>s.text).join('\n'),q.text||'',q.mk?.intent||'',avg(v)]})],'문항·성취기준');XLSX.writeFile(wb,fname('xlsx'))}
function tsv(){if(!done().length)return void appAlert('복사할 답안이 없습니다.');const t=[scoreHead(),...done().map(scoreRow)].map(r=>r.join('\t')).join('\n');
 const ok=()=>msg(`${S.cur?'"'+S.cur+'" ':''}점수표를 복사했습니다. 한글·스프레드시트에 붙여넣으세요.`);
 const old=()=>{const a=document.createElement('textarea');a.value=t;a.style.cssText='position:fixed;left:-9999px';document.body.appendChild(a);a.select();let r=false;try{r=document.execCommand('copy')}catch{}a.remove();if(r)ok();else appAlert('이 브라우저에서 클립보드 복사가 막혔습니다. 💾 내보내기 → 📄 CSV 저장 또는 📊 엑셀 저장을 쓰세요.')};/* 복사 권한이 막힌 브라우저용 대체 */
 try{navigator.clipboard.writeText(t).then(ok,old)}catch{old()}}
async function clearPages(){if(await appConfirm('모든 학급의 답안지와 전사·채점 결과를 지울까요? (문항·채점기준·템플릿은 남습니다. 한 학급만 지우려면 학급을 고른 뒤 "이 학급 삭제")')){S.pages=[];S.cur='';save().then(ok=>ok&&gcImgs());render();msg('답안지를 비웠습니다.')}}
async function clearAll(){if(await appConfirm('문항·채점기준·템플릿·답안지를 모두 삭제할까요?\n(되돌릴 수 없습니다. 필요하면 취소하고 먼저 ⋯ 관리 → 💾 전체 백업 저장을 하세요)')){S={qs:[],pages:[],tpl:{},tplImg:null,cur:'',kind:S.kind};save().then(ok=>ok&&gcImgs());
 /* v29 공용 PC: API 사용 로그에 남은 요청·응답 글(학생 답안 일부)도 지울지 */
 const nb=LOG.filter(e=>e.rq||e.rs).length;if(nb&&await appConfirm(`API 사용 로그에 요청·응답 글(학생 답안 일부가 들어 있을 수 있음)이 ${nb}건 남아 있습니다. 함께 지울까요?\n(사용량 숫자 기록은 남깁니다)`)){LOG.forEach(e=>{delete e.rq;delete e.rs});logSave();try{localStorage.logBody='0'}catch{}}
 render();msg('전체 초기화했습니다.')}}

/* ③ 답안 영역 편집기: 장별/공통 템플릿, 드래그로 그리기·이동·테두리 조절(맞닿은 경계 연동) */
let E=null,drag=null;
const SEP='\u0002',baseQ=k=>String(k).split(SEP)[0];/* 편집기 안: 문항 첫 칸 = 문항 번호, 이어지는 칸 = 번호+SEP+n */
const toE=L=>{const o={};for(const[k,b]of Object.entries(L||{}))segs(b).forEach((s,j)=>{o[j?k+SEP+j:k]={x1:s.x,y1:s.y,x2:s.x+s.w,y2:s.y+s.h,pg:s.pg}});return o};
const fromE=L=>{const G={};for(const[k,b]of Object.entries(L))(G[baseQ(k)]=G[baseQ(k)]||[]).push([k,b]);
 return Object.fromEntries(Object.entries(G).map(([id,A])=>{A.sort((a,b)=>(a[1].pg||1)-(b[1].pg||1)||(a[0]===id?-1:b[0]===id?1:0)||a[1].y1-b[1].y1);return[id,unseg(A.map(([,b])=>({x:b.x1,y:b.y1,w:b.x2-b.x1,h:b.y2-b.y1,pg:b.pg||1})))]}))};
const ePg=e=>e?.pg||1,eKeys=id=>Object.keys(E.L).filter(k=>baseQ(k)===id).sort((a,b)=>ePg(E.L[a])-ePg(E.L[b])||(a===id?-1:b===id?1:0));
function layNp(){return Math.max(S.pps>1?S.pps:1,...S.pages.filter(p=>!p.skip).map(pgN),...Object.values(E?.L||{}).map(ePg),1+(S.tplMore?.length||0))}
async function layOpen(pi,fq,bgi){if(!S.qs.length)return appAlert('문항이 없습니다. ① 문제·기준을 올리거나 "채점기준 편집"에서 문항을 추가하세요.');
 const p=pi>=0?S.pages[pi]:null,bp=bgi!=null?S.pages[bgi]:null,hasTpl=Object.keys(S.tpl).length;
 E={pi,bgi:bgi??null,L:toE(clone(p?layout(p)||{}:hasTpl?S.tpl:bp?layout(bp)||{}:{})),sel:fq||S.qs[0].id,bg:null,im:null,pg:1};
 E.pg=ePg(E.L[E.sel]||E.L[eKeys(E.sel)[0]]);E.np=layNp();
 $('#layt').textContent=p?`${lab(pi)} ${pgTxt(p)} — 이 학생만 따로 지정`:'공통 영역 — 모든 학급·모든 답안지에 함께 적용';
 $('#lopt-tpl').hidden=!!p;$('#lopt-page').hidden=!p;$('#lall').checked=$('#ltpl').checked=false;$('#lreset').checked=true;$('#lexc').hidden=!bp;
 const first=S.pages.findIndex(x=>!x.skip);lbgFill(p?'p'+pi:bp?'p'+bgi:S.tplImg?'tpl':first>=0?'p'+first:'');lpgFill();
 $('#lay').showModal();await layBg();layFocus(E.sel)}
function lpgFill(){const e=$('#lpg');e.hidden=E.np<2;e.innerHTML=Array.from({length:E.np},(_,k)=>`<option value="${k+1}">${k+1}쪽 영역</option>`).join('');e.value=E.pg}
function lbgFill(v){$('#lbg').innerHTML=(S.tplImg?'<option value="tpl">불러온 양식 파일</option>':'')+S.pages.map((p,i)=>p.skip?'':`<option value="p${i}">배경: ${esc(labN(i))} ${esc(pgTxt(p))}</option>`).join('');if(v)$('#lbg').value=v}
const lbgUrl=(v,pg=1)=>v=='tpl'?(pg==1?S.tplImg:S.tplMore?.[pg-2]?.img):v?pgsOf(S.pages[+v.slice(1)]||{more:[]})[pg-1]?.img:null;
/* 고른 배경에 지금 쪽이 없으면(쪽이 모자란 학생) 그 쪽이 있는 다른 학생을 배경으로 */
async function layBg(){let v=$('#lbg').value,u=lbgUrl(v,E.pg);if(!u&&E.pg>1){const j=S.pages.findIndex(p=>!p.skip&&pgN(p)>=E.pg);if(j>=0){v='p'+j;$('#lbg').value=v;u=lbgUrl(v,E.pg);if(E.pi<0){E.bgi=j;$('#lexc').hidden=false}}}
 $('#lwempty').innerHTML=E.pg>1?`${E.pg}쪽이 있는 답안지가 없습니다.<br>양식 파일(여러 쪽 PDF)을 불러오거나, 여러 쪽 답안지를 먼저 올리세요.`:'배경으로 쓸 답안지가 없습니다.<br>② 답안지를 먼저 올리거나 위의 "양식 파일 불러오기"를 누르세요.';await laySetBg(u)}
function layPg(k,sel){E.pg=k;$('#lpg').value=k;if(sel)E.sel=sel;layBg()}
$('#lbg').onchange=()=>{const v=$('#lbg').value;if(E&&E.pi<0){E.bgi=v[0]=='p'?+v.slice(1):null;$('#lexc').hidden=E.bgi==null}layBg()};
async function laySetBg(u){E.bg=u||null;E.im=u?await load(u):null;$('#lwimg').src=u||'';$('#lwimg').hidden=!u;$('#lwempty').hidden=!!u;layDraw();laySide()}
async function layBgFile(f){if(!f)return;try{const B=await toImgs(f,+$('#scale').value||2,8,'',true),b=await storeBlob(B[0],S.tplImgId);S.tplImg=b.url;S.tplImgId=b.id;S.tplMore=[];
 for(const x of B.slice(1)){const m=await storeBlob(x);S.tplMore.push({img:m.url,imgId:m.id})}if(!S.tplMore.length)delete S.tplMore;
 E.np=layNp();lpgFill();lbgFill('tpl');await layBg();save();msg(`양식 파일을 배경으로 불러왔습니다${B.length>1?` (${B.length}쪽)`:''}.`)}catch(e){await appAlert(e.message)}}
function layDraw(){if(!E)return;const b=blindFor(E.pg);let h=E.bg&&b?`<div class="lblind" style="height:${b}%">개인정보 가림 영역 (API 미전송 · 캡처 제외)</div>`:'';
 if(E.bg)Object.entries(E.L).forEach(([k,e])=>{if(ePg(e)!==E.pg)return;const id=baseQ(k),n=S.qs.findIndex(q=>q.id===id);if(n<0)return;h+=`<div class="lbx${k===E.sel?' sel':''}" data-q="${esc(k)}" style="left:${e.x1*100}%;top:${e.y1*100}%;width:${(e.x2-e.x1)*100}%;height:${(e.y2-e.y1)*100}%;--c:${COL[n%COL.length]}"><b>${esc(id)}번${k!==id?' (이어짐)':''}</b>${['y1','y2','x1','x2'].map(k=>`<i data-e="${k}"></i>`).join('')}</div>`});
 $('#lwov').innerHTML=h}
function cropPrev(e){const im=E.im,bl=blindFor(ePg(e))/100,ys=num('ys')/100,y1=Math.max(e.y1+ys,bl),y2=Math.min(1,e.y2+ys);if(y2<=y1)return'';
 const sw=(e.x2-e.x1)*im.width,sh=(y2-y1)*im.height,k=Math.min(1,700/sw),c=document.createElement('canvas');c.width=Math.max(1,sw*k);c.height=Math.max(1,sh*k);c.getContext('2d').drawImage(im,e.x1*im.width,y1*im.height,sw,sh,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.75)}
function laySide(){const mp=E.np>1;$('#lside').innerHTML=`<small style="color:var(--mut)">문항 ${S.qs.length}개 · 영역 지정 ${S.qs.filter(q=>eKeys(q.id).length).length}개${mp?` · 지금 <b>${E.pg}쪽</b>을 보고 있습니다(위쪽 쪽 선택)`:''}</small>`+S.qs.map(q=>{const ks=eKeys(q.id),on=baseQ(E.sel)===q.id,pend=on&&!E.L[E.sel]&&E.sel!==q.id;
 return`<div class="lq${on?' sel':''}" onclick="layFocus(${ja(q.id)})"><div class="lqh"><b>${esc(q.id)}번</b><small>${q.pts}점</small>${ks.length?'':'<small class="warn">영역 없음 — 선택 후 이미지에서 드래그</small>'}<span style="flex:1"></span>${mp&&ks.length?`<button class="btn ghost sm" onclick="event.stopPropagation();layCont(${ja(q.id)})" title="답이 다음 쪽(또는 같은 쪽 다른 곳)으로 이어지는 문항: 칸을 하나 더 그려 위에서부터 이어 붙입니다">+ 이어지는 칸</button>`:''}</div>`+
  ks.map(k=>{const e=E.L[k],u=ePg(e)===E.pg&&E.im?cropPrev(e):'';return`<div class="lqh"><small class="mono">${mp?`${ePg(e)}쪽 · `:''}${(e.y1*100).toFixed(1)}–${(e.y2*100).toFixed(1)}%${k!==q.id?' · 이어짐':''}</small><span style="flex:1"></span>${ePg(e)!==E.pg?`<button class="btn ghost sm" onclick="event.stopPropagation();layPg(${ePg(e)},${ja(k)})">${ePg(e)}쪽 보기</button>`:''}<button class="btn ghost sm" onclick="event.stopPropagation();layDel(${ja(k)})">지우기</button></div>${u?`<img src="${u}">`:''}`}).join('')+
  (pend?`<small class="warn">↳ 이어지는 칸: ${E.pg}쪽 이미지에서 드래그하세요(쪽을 바꿔도 됩니다)</small>`:'')+'</div>'}).join('')}
function layCont(id){const n=Math.max(0,...Object.keys(E.L).filter(k=>baseQ(k)===id&&k!==id).map(k=>+k.split(SEP)[1]||0))+1,last=E.L[eKeys(id).slice(-1)[0]];E.sel=id+SEP+n;
 if(last&&ePg(last)===E.pg&&E.pg<E.np)layPg(E.pg+1);else{layDraw();laySide()}msg(`${id}번: 이어지는 칸을 드래그로 그리세요. 전사할 때 앞 칸 아래에 이어 붙입니다.`)}
function layFocus(q){const k=E.L[q]?q:eKeys(q)[0]||q;E.sel=k;const e=E.L[k];if(e&&ePg(e)!==E.pg){layPg(ePg(e));setTimeout(()=>{$('#lpane').scrollTop=Math.max(0,e.y1*$('#lw').clientHeight-60)},150);return}layDraw();laySide();if(e)$('#lpane').scrollTop=Math.max(0,e.y1*$('#lw').clientHeight-60)}
function layDel(q){delete E.L[q];layDraw();laySide()}
const lw=$('#lw'),lpt=e=>{const r=lw.getBoundingClientRect();return[Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))]};
lw.addEventListener('pointerdown',e=>{if(!E?.bg||e.button)return;const[x,y]=lpt(e),h=e.target.closest('[data-e]'),bx=e.target.closest('.lbx');e.preventDefault();lw.setPointerCapture(e.pointerId);
 if(h){const q=bx.dataset.q,k=h.dataset.e,ax=k[0],v=E.L[q][k];E.sel=q;
  drag={t:'edge',ax,links:chk('llink')?Object.entries(E.L).filter(([,b])=>ePg(b)===E.pg).flatMap(([id,b])=>[ax+'1',ax+'2'].filter(kk=>Math.abs(b[kk]-v)<.004).map(kk=>[id,kk])):[[q,k]]}}
 else if(bx){E.sel=bx.dataset.q;drag={t:'move',q:E.sel,p:[x,y],o:{...E.L[E.sel]}}}
 else drag={t:'draw',q:E.sel,p:[x,y],o:E.L[E.sel]?{...E.L[E.sel]}:null};
 layDraw()});
lw.addEventListener('pointermove',e=>{if(!drag)return;const[x,y]=lpt(e);
 if(drag.t=='edge'){const ax=drag.ax;let lo=0,hi=1;for(const[id,k]of drag.links){const b=E.L[id];if(k[1]=='1')hi=Math.min(hi,b[ax+'2']-.01);else lo=Math.max(lo,b[ax+'1']+.01)}
  const v=Math.min(hi,Math.max(lo,ax=='x'?x:y));for(const[id,k]of drag.links)E.L[id][k]=v}
 else if(drag.t=='move'){const o=drag.o,w=o.x2-o.x1,h=o.y2-o.y1,nx=Math.min(1-w,Math.max(0,o.x1+x-drag.p[0])),ny=Math.min(1-h,Math.max(0,o.y1+y-drag.p[1]));E.L[drag.q]={x1:nx,y1:ny,x2:nx+w,y2:ny+h,pg:o.pg||1}}
 else{const[a,b]=drag.p;E.L[drag.q]={x1:Math.min(a,x),y1:Math.min(b,y),x2:Math.max(a,x),y2:Math.max(b,y),pg:E.pg}}
 layDraw()});
lw.addEventListener('pointerup',()=>{if(!drag)return;if(drag.t=='draw'){const e=E.L[drag.q];if(!e||e.x2-e.x1<.01||e.y2-e.y1<.005){if(drag.o)E.L[drag.q]=drag.o;else delete E.L[drag.q]}}drag=null;layDraw();laySide()});
/* 여러 쪽이면 지금 쪽에 있는 문항 + 아직 영역이 없는 문항만 이 쪽에 나눔(한 쪽이면 예전과 같이 모든 문항) */
const layCand=()=>E.np>1?S.qs.filter(q=>{const ks=eKeys(q.id);return!ks.length||ePg(E.L[ks[0]])===E.pg}):S.qs;
function layEven(){const Q=layCand(),bs=Object.entries(E.L).filter(([k,b])=>ePg(b)===E.pg&&k===baseQ(k)).map(x=>x[1]),m=bs.length>=2,bl=blindFor(E.pg)/100,y1=m?Math.min(...bs.map(b=>b.y1)):Math.max(bl+.01,.15),y2=m?Math.max(...bs.map(b=>b.y2)):.95,
 x1=bs.length?Math.min(...bs.map(b=>b.x1)):.07,x2=bs.length?Math.max(...bs.map(b=>b.x2)):.93,st=(y2-y1)/Math.max(1,Q.length);
 Q.forEach((q,i)=>E.L[q.id]={x1,x2,y1:y1+i*st,y2:y1+(i+1)*st,pg:E.pg});layDraw();laySide()}
/* 표 구분선 자동 스캔: 어두운 픽셀이 길게 이어진 가로·세로선 → 가장 넓은 칸을 답안 칸으로 */
function peaks(a,th,gap){const o=[];let last=-1e9,best=0;for(const[v,r]of a){if(r<th)continue;if(v-last>gap){o.push(v);best=r}else if(r>best){o[o.length-1]=v;best=r}last=v}return o}
function layScan(){if(!E.im)return void appAlert('배경 답안지가 없습니다.');const im=E.im,W=Math.min(1400,im.width),H=Math.round(im.height*W/im.width),c=document.createElement('canvas');c.width=W;c.height=H;
 const x=c.getContext('2d');x.drawImage(im,0,0,W,H);const d=x.getImageData(0,0,W,H).data,dark=(px,py)=>{const j=(py*W+px)*4;return d[j]+d[j+1]+d[j+2]<495};
 const ya=Math.floor(H*Math.max(blindFor(E.pg)/100,.03)),yb=Math.floor(H*.98),xa=Math.floor(W*.04),xb=Math.floor(W*.96),rows=[];
 for(let y=ya;y<yb;y++){let n=0;for(let px=xa;px<xb;px+=2)if(dark(px,y))n++;rows.push([y,n/((xb-xa)/2)])}
 const hl=peaks(rows,.5,Math.max(3,H*.006)).map(v=>v/H);
 if(hl.length<2)return void appAlert('뚜렷한 가로 구분선을 찾지 못했습니다. "균등 분할" 후 직접 조정하세요.');
 const ta=Math.floor(hl[0]*H),tb=Math.floor(hl[hl.length-1]*H),cols=[];
 for(let px=0;px<W;px++){let n=0;for(let y=ta;y<tb;y+=2)if(dark(px,y))n++;cols.push([px,n/Math.max(1,(tb-ta)/2)])}
 const vl=peaks(cols,.6,Math.max(3,W*.006)).map(v=>v/W);let X1,X2,best=0;
 for(let j=1;j<vl.length;j++)if(vl[j]-vl[j-1]>best){best=vl[j]-vl[j-1];X1=vl[j-1];X2=vl[j]}
 if(best<.2){const bs=Object.values(E.L).filter(b=>ePg(b)===E.pg);X1=bs.length?Math.min(...bs.map(b=>b.x1)):.07;X2=bs.length?Math.max(...bs.map(b=>b.x2)):.93}
 let seg=[];for(let j=1;j<hl.length;j++)if(hl[j]-hl[j-1]>=.02)seg.push([hl[j-1],hl[j]]);const Q=layCand(),found=seg.length,n=Q.length;
 /* 칸이 문항보다 많으면(답안 줄·머리글) 가장 작은 칸을 작은 이웃과 합침 */
 while(seg.length>n){let m=0;seg.forEach((s,j)=>{if(s[1]-s[0]<seg[m][1]-seg[m][0])m=j});const nb=m==0?1:m==seg.length-1?m-1:(seg[m-1][1]-seg[m-1][0]<seg[m+1][1]-seg[m+1][0]?m-1:m+1),a=Math.min(m,nb);seg.splice(a,2,[seg[a][0],seg[a+1][1]])}
 seg.forEach((s,j)=>E.L[Q[j].id]={x1:X1,x2:X2,y1:s[0],y2:s[1],pg:E.pg});layDraw();laySide();
 msg(`표 칸 ${found}개 발견 → 문항 ${n}개에 ${seg.length}개 배정했습니다.${seg.length<n?' 남은 문항은 직접 그리세요.':''} 결과를 확인하고 필요하면 선을 끌어 맞추세요.`)}
async function layAI(){if(!E.bg)return appAlert('배경 답안지가 없습니다.');const b=$('#lai');b.disabled=true;b.textContent='⏳ AI 인식 중…';
 try{const L=await detectImg(E.bg,E.np>1?E.pg:0),k=Object.keys(L);if(!k.length)throw new Error('영역을 찾지 못했습니다.');
  for(const[id,b]of Object.entries(L)){if(!S.qs.some(q=>q.id===id))continue;const ks=eKeys(id),here=ks.find(x=>ePg(E.L[x])===E.pg),key=here||(ks.length?id+SEP+(Math.max(0,...ks.map(x=>+x.split(SEP)[1]||0))+1):id);E.L[key]={...toE({[id]:b})[id],pg:E.pg}}layDraw();laySide();msg(`AI가 ${k.length}개 문항 영역을 찾았습니다. 확인 후 적용하세요.`)}
 catch(e){await appAlert('AI 영역 인식 실패: '+e.message)}b.disabled=false;b.textContent='🤖 AI 영역 인식'}
function layApplied(){const c=S.pages.reduce((s,p)=>s+Object.values(p.res).filter(r=>r.areaChanged).length,0);return c?` 영역이 바뀐 답안 ${c}건은 ④ 실행 시 다시 전사합니다.`:''}
function laySave(){const L=fromE(E.L);let note='';
 if(E.pi<0){S.tpl=L;if(chk('lreset'))S.pages.forEach(p=>{p.layout=null});if($('#mode').value!='tpl'){$('#mode').value='tpl';cfgSave();note=' 영역 결정 방식을 "공통 템플릿 우선"으로 바꿨습니다.'}}
 else{const P=S.pages[E.pi];for(const p of chk('lall')?S.pages.filter(x=>x.file===P.file):[P]){p.layout=clone(L);p.lsrc='manual'}if(chk('ltpl'))S.tpl=clone(L)}
 $('#lay').close();go(async()=>{const P=S.pages.filter(p=>!p.skip&&layout(p));for(const[n,p]of P.entries()){msg(`캡처 다시 자르는 중… ${n+1}/${P.length}`);await crop(p)}msg('답안 영역을 적용했습니다.'+note+layApplied())})}
function layExcept(){const i=E.bgi,p=S.pages[i];if(p==null)return;p.layout=fromE(E.L);p.lsrc='manual';$('#lay').close();go(async()=>{await crop(p);msg(`${lab(i)}에만 따로 영역을 적용했습니다.`+layApplied())})}
function layRevert(){const p=S.pages[E.pi];p.layout=null;delete p.lsrc;$('#lay').close();go(async()=>{await crop(p);msg(`${lab(E.pi)}을 공통 템플릿으로 되돌렸습니다.`+layApplied())})}

