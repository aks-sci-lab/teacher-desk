/* ===== 왼쪽 목록: 문항(클릭 = 그 문항만 · ☑ = 여러 문항 함께) · 답안 보기(보기 필터 바로가기, 건수 표시) ===== */
function qSet(L){L=S.qs.map(q=>q.id).filter(id=>L.includes(id));if(L.length>=2){S.qMulti=L;fillQf(true);$('#qf').value=QM}else $('#qf').value=L[0]||'';PG=0;save();render()}
function qnGo(id){$('#qf').value=id;PG=0;render()}
function qnTog(id,v){const cur=qSel()||[];qSet(v?[...cur,id]:cur.filter(x=>x!==id))}
function fnGo(k){$('#ff').value=k;PG=0;render()}
const FNAV=[['','전체 답안',null],['need','⚠ 모호·점수 변경',r=>needCheck(r)],['amb','⚠ 모호만',r=>!!r.amb&&!r.checked],['unv','✍ 전사 확인 전',r=>hasT(r)&&!r.tok],['regr','↻ 재채점 필요',(r,q)=>needGrade(r,q)],['smp','🎯 표본',r=>!!r.sample],['sum','🧮 요소 합과 다른 점수',(r,q)=>ES.off(r,q)],['hand','✋ 직접 점수 · 기준·글 바뀜',(r,q)=>KG.old(r,q)]];
function navRender(){const L=qSel(),FF=$('#ff').value,P=S.pages.filter(p=>!p.skip&&inCls(p)),cnt=(q,f)=>P.reduce((n,p)=>{const r=p.res[q.id];return n+(r&&f(r,q)?1:0)},0);
 $('#qnav').innerHTML=!S.qs.length?'<p class="sbe">문항이 없습니다 — 1단계에서 문제지를 올리세요.</p>':`<div class="nvr"><span class="nvx"></span><button class="nv${L?'':' on'}" onclick="qnGo('')"><span>전체 문항</span><span class="c">${S.qs.length}개</span></button></div>`+
  S.qs.map(q=>{const on=!!L&&L.includes(q.id),w=cnt(q,r=>needCheck(r)),g=cnt(q,(r,q)=>isGraded(r,q)),n=cnt(q,r=>hasT(r)||!!r.crop);
   return`<div class="nvr"><input type="checkbox" class="nvx" ${on?'checked':''} title="여러 문항 함께 보기에 넣기/빼기" onchange="qnTog(${ja(q.id)},this.checked)"><button class="nv${on?' on':''}" onclick="qnGo(${ja(q.id)})" title="${esc(q.text||'')}"><span><b>${esc(q.id)}</b>번 <small>${q.pts}점</small></span><span class="c">${w?`<i class="w">⚠${w}</i>`:''}<small>${onlyMode(q)?'전사만':n?`채점 ${g}/${n}`:''}</small></span></button></div>`}).join('');
 const SQ=S.qs.filter(q=>qIn(q.id)),tot=f=>SQ.reduce((n,q)=>n+cnt(q,f),0);
 $('#fnav').innerHTML=FNAV.map(([k,l,f])=>{const n=f?tot(f):null;if(f&&!n&&FF!==k)return'';return`<button class="nv${FF===k?' on':''}" onclick="fnGo('${k}')"><span>${l}</span><span class="c">${n==null?'':`<i class="${k=='need'||k=='amb'||k=='sum'?'w':''}">${n}</i>`}</span></button>`}).join('')}
/* ⚓ 앵커 답안: 교사가 확정한 예시 답안(만점·부분·0점 하나씩 권장)을 채점 지시문에 넣어, 비슷한 답안이 같은 요소 판정을 받게 함.
   문항당 최대 6개(지시문 길이·비용). 채점기준(rv)과는 별개라 지정해도 재채점 대상이 생기지 않음 — 이미 채점된 답안은 최종 일관성 재채점으로 반영 */
const ANCH_MAX=6;
function anchorTxt(q){const L=q.anchors||[];if(!L.length)return'';
 return'기준 예시 답안(교사가 확정한 점수 — 비슷한 답안은 같은 요소 판정을 따르세요):\n'+L.map(a=>`- [${a.score}/${q.pts}점${a.pat?' '+a.pat:''}] "${String(a.text).replace(/\s+/g,' ').slice(0,220)}"${a.note?' / 교사 메모: '+String(a.note).slice(0,80):''}`).join('\n')+'\n'}
const isAnchor=(p,q)=>(q.anchors||[]).some(a=>a.file===p.file&&a.idx===p.idx);
async function anchorAdd(i,qid){const p=S.pages[i],q=S.qs.find(x=>x.id===qid),r=p?.res[qid];if(!q||!r||!hasT(r))return;
 if(!r.rv||r.score===''||r.score==null)return appAlert('채점된 답안만 앵커로 지정할 수 있습니다.');
 q.anchors=q.anchors||[];if(isAnchor(p,q))return appAlert('이미 앵커로 지정된 답안입니다.');
 if(q.anchors.length>=ANCH_MAX)return appAlert(`앵커 답안은 문항당 ${ANCH_MAX}개까지입니다(채점 지시문이 길어져 비용이 늘어남). 문항 패널의 ⚓ 목록에서 하나를 뺀 뒤 지정하세요.`);
 if(!r.tok&&!await appConfirm('전사 확인 전인 답안입니다. 캡처와 비교해 전사문이 정확한가요?'))return;
 const note=await appPrompt(`${lab(i)} ${qid}번 답안(${r.score}/${q.pts}점 ${patKey(r)})을 앵커 답안으로 지정합니다.\n이 점수가 맞는 이유를 짧게 적으면 AI가 더 정확히 따릅니다(비워도 됨).`,r.tnote||'');if(note===null)return;
 q.anchors.push({text:String(r.text||'').slice(0,400),score:+r.score,pat:patKey(r),note:String(note).trim().slice(0,120),file:p.file,idx:p.idx,lab:lab(i),at:Date.now()});
 qpKey='';save();render();if($('#ptd').open)patRender();msg(`${qid}번 앵커 답안 ${q.anchors.length}개 — 이후 채점 지시문에 기준 예시로 들어갑니다. 이미 채점된 답안에 반영하려면 🔁 최종 일관성 재채점을 하세요.`)}
function anchorDel(qid,k){const q=S.qs.find(x=>x.id===qid);if(!q?.anchors?.[k])return;q.anchors.splice(k,1);qpKey='';save();render();msg(`${qid}번 앵커 답안을 뺐습니다(남은 ${q.anchors.length}개).`)}
function anchorPanel(q){if(onlyMode(q))return'';const L=q.anchors||[],sc=new Set(L.map(a=>a.score==q.pts?'full':a.score>0?'part':'zero'));
 return`<details class="qsec" data-k="anch"${qsecOpen('anch',L.length>0)}><summary>⚓ 앵커 답안 ${L.length}/${ANCH_MAX} <small>— 교사가 확정한 예시 답안을 채점 지시문에 넣어 판정을 고정${L.length&&sc.size<3?` · 권장: 만점·부분·0점 하나씩(빠진 것: ${[['full','만점'],['part','부분'],['zero','0점']].filter(x=>!sc.has(x[0])).map(x=>x[1]).join('·')})`:''}</small></summary><div class="tagp">${L.length?L.map((a,k)=>`<div class="anr"><b>${a.score}/${q.pts}</b><span>${a.pat?patChips(a.pat):''}</span><span class="ant">${esc(String(a.text).replace(/\s+/g,' ').slice(0,170))}${a.note?` <small>✍ ${esc(a.note)}</small>`:''}</span><small>${esc(a.lab||'')}</small><button class="btn ghost sm" onclick="anchorDel(${ja(q.id)},${k})" title="앵커에서 빼기">✕</button></div>`).join(''):'<small>답안 카드 점수 칸의 ⋯ 메뉴 또는 🧩 판정 패턴별 검토의 ⚓를 눌러 지정하세요. 만점·부분 점수·0점 예시를 하나씩 두면 가장 효과적입니다.</small>'}</div></details>`}
/* ===== 🧩 판정 패턴별 검토: 같은 요소 판정 조합(①○②△③×)끼리 묶어, 대표 답안 몇 개로 AI 채점을 묶음째 확인 =====
   검토 표시는 r.pok = 검토할 때의 패턴(채점이 바뀌어 패턴이 달라지면 자동으로 '미검토') · 목록 필터는 PAT={q,k} */
const patKey=r=>r?.elems?.length?r.elems.map(e=>e.no+(e.max&&e.got>=e.max?'○':e.got>0?'△':'×')).join(''):'';
const gKey=r=>patKey(r)||(isIdk(r)||r?.blank&&!r?.text?'무응답':'요소 없음');
let PAT=null,PTD=null;
function patGroups(q){const M=new Map();S.pages.forEach((p,i)=>{if(p.skip)return;const r=p.res[q.id];if(!r||!isGraded(r,q))return;const k=gKey(r);if(!M.has(k))M.set(k,[]);M.get(k).push(i)});return[...M].sort((a,b)=>b[1].length-a[1].length)}
const patChips=k=>/[○△×]$/.test(k)?k.match(/[^○△×]+[○△×]/g).map(x=>`<i class="pk ${{'○':'o','△':'h','×':'x'}[x.slice(-1)]}">${esc(x)}</i>`).join(''):`<i class="pk">${esc(k)}</i>`;
function patOpen(qid){const Q=S.qs.filter(q=>!onlyMode(q)&&S.pages.some(p=>!p.skip&&isGraded(p.res[q.id],q)));if(!Q.length)return void appAlert('채점된 답안이 없습니다. 먼저 채점하세요.');
 const q=Q.find(x=>x.id==qid)||Q.find(x=>x.id==qOne())||Q[0];PTD={q:q.id,open:{}};$('#ptq').innerHTML=Q.map(x=>`<option value="${esc(x.id)}"${x.id==q.id?' selected':''}>${esc(x.id)}번</option>`).join('');patRender();$('#ptd').showModal()}
function patRep(L,qid){const T=i=>String(S.pages[i].res[qid].text||'').length,A=[...L].sort((a,b)=>T(a)-T(b));return[...new Set([A[0],A[A.length>>1],A[A.length-1]])]}
function patRow(i,q){const r=S.pages[i].res[q.id],W=(r.elems||[]).filter(e=>!(e.max&&e.got>=e.max)).map(e=>`${esc(e.no)} ${e.ai!=null&&e.ai!==e.got?'교사 수정':esc(e.why||'')}`).join(' · ');
 return`<div class="ptx"><b>${esc(labN(i))}</b><span>${esc(String(r.text||'').replace(/\s+/g,' ').slice(0,220))||'<i>(빈 답안)</i>'}</span><span class="pts">${r.score}/${q.pts} <button class="lnk" onclick="patGo(${i},${ja(q.id)})">카드</button>${isAnchor(S.pages[i],q)?' ⚓':` <button class="lnk" onclick="anchorAdd(${i},${ja(q.id)})" title="이 답안을 앵커(기준 예시) 답안으로 지정">⚓</button>`}</span>${W?`<small>감점 근거: ${W}</small>`:''}</div>`}
function patRender(){const q=S.qs.find(x=>x.id==PTD.q),G=patGroups(q),tot=G.reduce((n,g)=>n+g[1].length,0),R=i=>S.pages[i].res[q.id],done=G.reduce((n,[k,L])=>n+L.filter(i=>R(i).pok===k).length,0);
 $('#pts').innerHTML=`${esc(q.id)}번 · 판정 패턴 <b>${G.length}</b>개 · 채점된 답안 ${tot}건(전체 학급) · 검토 완료 <b>${done}</b>건 — 대표 답안(짧은·중간·긴 답안)을 보고 맞으면 패턴째 확인하세요. 틀린 패턴은 "목록에서 보기"로 열어 요소 버튼으로 고치면 교사 수정 사례로 남습니다.`;
 $('#ptb').innerHTML=G.map(([k,L])=>{const sc=L.map(i=>+R(i).score||0),mn=Math.min(...sc),mx=Math.max(...sc),ok=L.filter(i=>R(i).pok===k).length,rep=PTD.open[k]?L:patRep(L,q.id),warn=!/△/.test(k)&&mn!==mx,rare=L.length<=2&&tot>=10,am=L.filter(i=>R(i).amb&&!R(i).checked).length;
  return`<div class="ptg${ok===L.length?' done':''}"><div class="pth"><span class="ptk">${patChips(k)}</span><b>${L.length}명</b><span>점수 ${mn===mx?mn:mn+'~'+mx} / ${q.pts}</span>${warn?'<span class="chip sus">⚠ 같은 판정인데 점수가 다름</span>':''}${rare?'<span class="chip sus">소수 패턴 — 꼼꼼히</span>':''}${am?`<span class="chip">⚠ 모호 ${am}건(따로 판정)</span>`:''}<span class="sp"></span><small>검토 ${ok}/${L.length}</small>
   <button class="btn ghost sm" onclick="patList(${ja(k)})" title="이 패턴 답안만 아래 목록에 표시(전체 학급)">목록에서 보기</button>${ok<L.length?`<button class="btn sm grn" onclick="patOk(${ja(k)})" title="AI 판정이 맞음 — 이 패턴 답안을 모두 검토 완료로 표시(점수 변경 표시도 확인 처리, 모호 답안은 제외)">✔ 이 패턴 맞음 (${L.length-ok}건)</button>`:'<span class="chip plain">✔ 검토 완료</span>'}</div>
   <div class="ptr">${rep.map(i=>patRow(i,q)).join('')}</div>${L.length>3?`<button class="lnk" onclick="PTD.open[${ja(k)}]=!PTD.open[${ja(k)}];patRender()">${PTD.open[k]?'▴ 대표 답안만':`▾ 나머지 ${L.length-rep.length}건도 보기`}</button>`:''}</div>`}).join('')||'<p>채점된 답안이 없습니다.</p>'}
function patOk(k){const q=S.qs.find(x=>x.id==PTD.q);let n=0;for(const[g,L]of patGroups(q))if(g===k)for(const i of L){const r=S.pages[i].res[q.id];r.pok=k;if(r.chg!=null&&!(r.amb&&!r.checked))r.checked=true;n++}
 save();render();patRender();msg(`${q.id}번 ${k} 패턴 ${n}건을 검토 완료로 표시했습니다.`)}
function patList(k){PAT={q:PTD.q,k};$('#ptd').close();S.cur='';$('#qf').value=PTD.q;$('#ff').value='';$('#tf').value='';$('#pf').value='';PG=0;render();document.querySelector('#list .card')?.scrollIntoView({behavior:'smooth'})}
function patGo(i,qid){$('#ptd').close();PAT=null;S.cur=clsOf(S.pages[i]);$('#ff').value='';$('#qf').value=qid;render();$('#pf').value=String(i+1);render();document.querySelector('#list .card')?.scrollIntoView({behavior:'smooth'})}
/* 쪽 넘김 */
let PG=0;const perPage=()=>{try{return+localStorage.perPage||20}catch{return 20}};
/* 학급 이동 바: 쪽 넘김 대신 학급별로 보기(학급을 고르면 그 반 학생 전체) */
const BIGN=80;
function clsNav(IDX,CL,big){const all=classes(),cnt=c=>IDX.filter(i=>clsOf(S.pages[i])===c).length,k=all.indexOf(S.cur);
 const chips=(S.cur?all:CL).map(c=>`<button class="ct${S.cur===c||big&&c===CL[0]?' on':''}" onclick="setCls(${ja(c)})">${esc(c)} <small>${S.cur&&S.cur!==c?'':cnt(c)+'명'}</small></button>`).join('');
 return`<div class="pgr cnav">${S.cur?`<button class="btn ghost sm" ${k<=0?'disabled':''} onclick="stepCls(-1)" title="이전 학급">◀</button>`:''}<b>학급</b><button class="ct${!S.cur?' on':''}" onclick="setCls('')">전체</button>${chips}${S.cur?`<button class="btn ghost sm" ${k>=all.length-1?'disabled':''} onclick="stepCls(1)" title="다음 학급">▶</button>`:''}
  <span style="flex:1"></span><small>${big?`학생이 많아 <b>${esc(CL[0])}</b>만 표시합니다 — 학급을 고르세요`:`${S.cur?esc(S.cur)+' · ':''}${IDX.length}명`}</small></div>`}
function stepCls(d){const all=classes(),k=all.indexOf(S.cur)+d;if(all[k]!=null){setCls(all[k]);$('#list').scrollIntoView({behavior:'smooth'})}}
async function clsRename(){const o=S.cur,n=(await appPrompt('새 학급 이름 (이미 있는 이름이면 그 학급과 합쳐집니다)',o)||'').trim();if(!n||n===o)return;S.pages.forEach(p=>{if(clsOf(p)===o)p.cls=n});RK.rename(o,n);S.cur=n;render();save();msg(`"${o}" → "${n}"으로 바꿨습니다.`)}
async function clsDel(){const c=S.cur;if(!await appConfirm(`"${c}" 학급의 답안지와 전사·채점 결과를 모두 지울까요?`))return;S.pages=S.pages.filter(p=>clsOf(p)!==c);S.cur='';render();save().then(ok=>ok&&gcImgs());msg(`"${c}" 학급을 삭제했습니다.`)}
let qpKey='';
function qpRender(){const F=qOne(),q=S.qs.find(x=>x.id==F),el=$('#qp'),pg=S.pages.filter(p=>!p.skip&&inCls(p));
 const sc=q?pg.map(p=>p.res[q.id]).filter(r=>r&&r.score!==''&&r.score!=null):[];
 $('#qinfo').textContent=q?`${S.cur?S.cur+' · ':''}채점 ${sc.length}/${pg.length}명 · 평균 ${sc.length?(sc.reduce((a,r)=>a+(+r.score||0),0)/sc.length).toFixed(2):'-'} / ${q.pts}점${ambN(q.id)?` · 확인 필요 ${ambN(q.id)}건`:''}`:'';
 const key=q?q.id+'|'+rv(q)+'|'+JSON.stringify([...tagsOf(q.id)])+JSON.stringify([q.rules||{},q.ruleV||{},(q.learn||[]).length,(q.anchors||[]).length,q.tagElem||{},elemNos(q.id),miniTag(q),q.mini?.at]):'';if(key===qpKey)return;qpKey=key;
 const fmt=v=>typeOf(q)=='text'?esc(v).replace(/\n/g,'<br>'):mathHtml(v),RO=q?[...(isRub(q)?[['루브릭',rubTxt(q)]]:[]),...rubQA(q),['모범답안',ansOf(q)],['유사답안',q.sim],['채점 기준·고려사항',q.crit],['수식 채점',mxSum(q)]].filter(x=>String(x[1]||'').trim()):[];/* 문항 필터를 풀면 q가 없음 */
 el.innerHTML=q?`<div class="card qpanel${qpMinOn()?' min':''}"><div class="qph"><button class="btn ghost sm qmin" onclick="qpMin()" title="${qpMinOn()?'채점기준 패널 펴기':'채점기준 패널 접기'}">${qpMinOn()?'▸':'▾'}</button><b>${esc(q.id)}번 채점기준</b><small>${q.pts}점 · ${TYPES.find(x=>x[0]==typeOf(q))[1]}${q.text?' · '+esc(q.text).slice(0,50):''}</small>${qStd(q).map(s=>`<span class="chip plain" title="${esc(s.text)}">${esc(s.code||'성취기준')}</span>`).join('')}${miniTag(q)?`<span class="chip mini${miniOk(q)?'':' old'}" ${isRub(q)?'hidden ':''}onclick="miniOpen(${ja(q.id)})" title="${miniOk(q)?'AI 채점 요청에는 압축본을 보냅니다(화면·문서는 원문). 눌러서 비교·수정':'채점기준 원문이 바뀌어 예전 압축본은 쓰지 않습니다. 눌러서 다시 압축'}">${miniTag(q)}</span>`:''}<span class="kws">${kwHtml(q.kw,'')}</span><span style="flex:1"></span>
  <span class="f" style="gap:4px"${isRub(q)?' hidden':''}>점검 방향 ${rvSel()}</span><button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="rvOpen(${ja(q.id)})" title="전사된 학생 답안과 비교해 모범답안·유사답안·채점기준 수정안을 제안">🔎 모범답안 점검</button><button class="btn ghost sm" onclick="go(()=>sampleGrade(${ja(q.id)}))" title="이 문항만 무작위 표본을 채점(문항별 표본 수, 7단계 표에서 조정)">🎯 표본 채점</button><button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="fmtOpen(${ja(q.id)})" title="점수 판단은 그대로 두고 모범답안·유사답안·채점 기준을 양식 칸 역할에 맞게 정리(비교 후 적용)">🧹 양식에 맞게 정리</button><button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="cfOpen(${ja(q.id)})" title="모범답안·유사답안·채점기준·태그 규칙·교사 판정·수정 사례 사이에 서로 부딪히는 곳을 찾아 해결안을 제안">⚖ 기준 충돌 분석</button><button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="miniOpen(${ja(q.id)})" title="화면·결재 문서용 원문은 그대로 두고, AI에 보내는 채점기준만 뜻을 유지한 채 짧게 압축(비교 후 저장) — 채점 비용 절감">✂ API용 기준 압축</button><button class="btn ghost sm" onclick="patOpen(${ja(q.id)})" title="같은 요소 판정 조합(①○②△③×)끼리 묶어 대표 답안으로 AI 채점을 묶음째 검토">🧩 판정 패턴별 검토</button><button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="qSuggest(${ja(q.id)})" title="AI가 채점기준·키워드를 제안(편집 칸에 채움)">✨ 기준 제안</button><button class="btn ghost sm" onclick="layOpen(-1,${ja(q.id)})" title="이 문항의 공통 답안 영역 편집">📐 영역</button></div>
  ${lintHtml(q)}<div class="qro">${RO.length?RO.map(([k,v])=>`<div class="ql"><b>${k}</b><span>${fmt(v)}</span></div>`).join(''):'<i>채점기준 없음 — 아래 "채점기준 편집"에서 입력하세요</i>'}</div>
  <details class="qsec" data-k="edit"${qsecOpen('edit',false)}><summary>✏ 채점기준 편집 <small>— 저장하면 이 문항만 전사본으로 다시 채점</small></summary>
  <div style="display:grid;gap:6px;margin-top:4px">${isRub(q)?`<div class="f"><button class="btn vio sm" onclick="edOpen()">✏ 루브릭(평가 요소·수준) 편집</button><small>배점은 요소별 최고 점수의 합으로 자동 계산됩니다</small></div>`:''}<div class="f">배점 <input id="qpp" type="number" step=".5" class="w4" value="${q.pts}"${isRub(q)?' readonly title="루브릭 최고 점수 합(자동)"':''}> 유형${typeSel('qpy',q)} <input id="qptx" style="flex:1" placeholder="문제 요약" value="${esc(q.text)}"></div>
  ${isRub(q)?`<div class="rbq" style="display:grid;gap:4px"><label class="f" style="gap:6px"><input type="checkbox" id="qphq"${rubHasQ(q)?' checked':''} onchange="$('#qphqb').hidden=!this.checked;$('#qpa').closest('.qc').hidden=!this.checked"> <b>문제지(과제 안내문)가 있음</b> <small>— 없으면 루브릭과 활동지만으로 채점</small></label><div id="qphqb" style="display:grid;gap:4px"${rubHasQ(q)?'':' hidden'}><label class="flab">문제지 내용</label><textarea id="qpqt" rows="3" placeholder="문제지에 있는 과제 안내나 질문">${esc(q.qtext||'')}</textarea></div></div>`:''}<div class="qg"><div class="qc"${isRub(q)&&!rubHasQ(q)?' data-hq="1" hidden':''}><label class="flab">${isRub(q)?'모범답안·예시 답안 <small>(문제지가 있을 때만)</small>':'모범답안'}</label><textarea id="qpa" placeholder="모범답안 — 정답 문장 하나에 득점 요소를 ①②③으로 표시 (예: ①코일을 통과하는 자기장의 ②세기가 변할 때 ③전류가 유도되어 흐르는 현상)">${esc(q.ans||'')}</textarea><label class="flab"${isRub(q)?' hidden':''}>유사답안 <small>만점 인정 표현만</small></label><textarea id="qps" rows="3"${isRub(q)?' hidden':''} placeholder="유사답안 — 만점으로 인정하는 다른 표현만 요소 번호별로 (부분점수·감점·오개념은 아래 칸에)">${esc(q.sim||'')}</textarea></div><div class="qc"><label class="flab">${isRub(q)?'채점 시 고려사항 <small>(선택 — 루브릭에 없는 공통 규칙)</small>':'채점 기준 및 채점시 고려사항 <small>(부분정답)</small>'}</label><textarea id="qpc" placeholder="채점 기준 및 채점시 고려사항(부분정답) — 요소별 배점(합=배점) · 부분정답 표현과 점수 · 불인정(0점) · 공통 규칙은 ※로 (예: ※ 판정 순서: 오개념 0점 → 만점 표현 → 부분정답)">${esc(q.crit)}</textarea><input id="qpk" placeholder="핵심키워드(쉼표)" value="${esc(q.kw)}"></div></div>
  <div class="f"><button class="btn amb" onclick="go(()=>qSave(${ja(q.id)}))">💾 저장하고 이 문항 재채점</button></div></div></details>
  ${tagPanel(q)}${anchorPanel(q)}${learnPanel(q)}</div>`:''}
/* 접이식 구역 열림 상태 기억 */
const qsecOpen=(k,def)=>{let o={};try{o=JSON.parse(localStorage.qsec||'{}')}catch{}return(o[k]??def)?' open':''};
document.addEventListener('toggle',e=>{const d=e.target;if(!d.matches?.('details.qsec'))return;let o={};try{o=JSON.parse(localStorage.qsec||'{}')}catch{}o[d.dataset.k]=d.open;try{localStorage.qsec=JSON.stringify(o)}catch{}},true);
async function qSave(id){const q=S.qs.find(x=>x.id==id);q.pts=+$('#qpp').value||0;q.text=$('#qptx').value;q.ans=$('#qpa').value;q.sim=$('#qps').value;q.crit=$('#qpc').value;q.kw=$('#qpk').value;q.type=$('#qpy').value;if($('#qphq')){q.hasQ=$('#qphq').checked;q.qtext=$('#qpqt').value}if(isRub(q)&&(q.rub||[]).length)q.pts=rubMax(q);qpKey='';await save();render();await regrade(id)}
const ambAll=id=>S.pages.filter(p=>!p.skip&&p.res[id]?.amb&&!p.res[id].checked).length;
/* 모범답안 점검 방향: 깐깐하게 / 균형 / 너그럽게 (이 브라우저에 기억) */
const RVM={strict:['깐깐하게','모호한 답안이 대부분 "불인정 또는 감점"으로 분명히 판정되도록 기준을 구체화하세요. 핵심 용어·득점 요소를 정확히 쓴 경우만 인정하고, 불완전한 표현이나 일부만 언급한 경우의 감점 기준을 명시하세요. 다른 표현은 과학적으로 동등하고 명확할 때만 유사답안으로 인정하세요.'],
 mid:['균형','모호한 답안이 기준만 보고 분명하게 판정되도록, 타당한 다른 표현은 인정하고 부족한 답의 감점 기준은 명확히 하세요.'],
 easy:['너그럽게','의미가 통하고 과학적으로 틀리지 않으면 인정되도록 유사답안 인정 범위를 넓히고, 득점 요소를 일부만 쓴 경우의 부분점수 기준을 명시하세요.']};
const rvMode=()=>{try{return RVM[localStorage.rvMode]?localStorage.rvMode:'mid'}catch{return'mid'}};
const rvSel=()=>`<select class="rvm" onchange="setRvm(this.value)" title="모범답안 점검 때 기준을 어느 쪽으로 다듬을지 고릅니다">${Object.entries(RVM).map(([k,[n]])=>`<option value="${k}"${rvMode()==k?' selected':''}>${n}</option>`).join('')}</select>`;
function setRvm(v){try{localStorage.rvMode=v}catch{}document.querySelectorAll('.rvm').forEach(x=>x.value=v)}
function ambList(){const L=S.qs.map(q=>[q,ambAll(q.id),S.pages.filter(p=>!p.skip&&p.res[q.id]?.rv).length]).filter(x=>x[1]);
 $('#amdsel').innerHTML=rvSel();$('#amb').innerHTML=L.length?L.sort((a,b)=>b[1]-a[1]).map(([q,n,t])=>`<div class="aml"><b>${esc(q.id)}번</b><span>모호 ${n}건 / 채점 ${t}건 (${Math.round(100*n/Math.max(1,t))}%)<br>${[...tagsOf(q.id)].filter(x=>x[1].open).map(([g,o])=>`<span class="chip" onclick="$('#amd').close();tagGo(${ja(q.id)},${ja(g)})">#${esc(g)} ${o.open}</span>`).join('')}</span><button class="btn ghost sm" onclick="$('#amd').close();$('#qf').value=${ja(q.id)};$('#ff').value='amb';render()">답안 보기</button><button class="btn amb sm" onclick="$('#amd').close();rvOpen(${ja(q.id)})">🔎 기준 점검</button></div>`).join('')
  :'<p>모호 표시가 남은 답안이 없습니다. (채점 후 AI가 기준만으로 판단하기 어려운 답안에 표시합니다)</p>';$('#amd').showModal()}
/* 모호 판정: 교사가 인정/부분/불인정을 정하면 그 판정을 지시로 넣어 이 답안만 다시 채점(텍스트, 저렴).
   '같은 경우 모두 적용'이면 판정을 채점기준에 추가하고 같은 문항 다른 답안도 다시 채점할지 묻는다 */
function ambDecide(i,qid,v){const p=S.pages[i],q=S.qs.find(x=>x.id===qid),r=p.res[qid];if(!r||!q)return;
 const L={ok:'인정',part:'부분 인정',no:'불인정'}[v],why=String(r.ambWhy||r.ambOrig?.why||r.pend?.why||'애매한 부분').trim(),all=document.getElementById(`ambAll_${i}_${S.qs.indexOf(q)}`)?.checked,tag=r.ambTag||r.ambOrig?.tag||r.pend?.tag;
 const rule=`${why} → ${L}`+(v=='part'?partTxt(q):v=='ok'?'(해당 요소를 충족한 것으로 봄)':'(해당 요소를 충족하지 않은 것으로 봄)');
 /* v40: 판정만 기록(바로 채점하지 않음) → 모호 처리를 다 마치면 ⚡ 일괄 채점으로 한 번에 */
 let mode='one';
 if(all&&tag){const pr=PJ.prevOf(q,tag);q.rules=q.rules||{};q.rules[tag]=rule;if(q.ruleV)delete q.ruleV[tag];PJ.tagMark(q,tag,pr);mode='tag'}/* 태그가 있으면 태그 규칙으로 */
 else if(all){q.crit=(String(q.crit||'').trim()?String(q.crit).trim()+'\n':'')+`[교사 판정] ${rule}`;mode='crit'}/* 태그가 없는 예전 답안은 채점기준에 추가(다른 답안은 10단계 재채점) */
 PJ.mark(r,{v,rule,mode,why,tag:tag||'',label:L+(mode=='tag'?` (#${tag} 규칙)`:mode=='crit'?' (기준에 추가)':'')});
 const m=mode=='tag'?PJ.markTag(q,tag,null,`#${tag} 규칙`):0;
 qpKey='';save();render();setTimeout(()=>noteFocus(i,qid),300);msg(`${lab(i)} ${qid}번 '${L}' 판정을 모아 두었습니다${m?` (같은 태그 모호 ${m}건도 처리됨)`:''} — 모호 처리를 다 마치면 ⚡ 일괄 채점 (${PJ.n()}건)`)}
const TSEP='|||';
function fillTf(){const e=$('#tf'),v=e.value,fq=qOne(),Q=S.qs.filter(q=>qIn(q.id)),L=Q.flatMap(q=>[...tagsOf(q.id)].map(([t,o])=>[q.id,t,o]));
 const k=fq+'|'+JSON.stringify(L);if(e.dataset.k!==k){e.innerHTML='<option value="">전체</option>'+L.map(([qid,t,o])=>`<option value="${esc(qid+TSEP+t)}">${fq?'':esc(qid)+'번 · '}#${esc(t)} (${o.open?`모호 ${o.open} / `:''}${o.n}건)</option>`).join('');e.dataset.k=k}
 e.value=[...e.options].some(o=>o.value==v)?v:''}
function tagGo(qid,t){PG=0;dockTog(false);$('#qf').value=qid;render();$('#tf').value=qid+TSEP+t;$('#ff').value='';render();document.querySelector('#list .card')?.scrollIntoView({behavior:'smooth'})}
function tagPanel(q){const M=[...tagsOf(q.id)].sort((a,b)=>b[1].open-a[1].open||b[1].n-a[1].n);if(!M.length)return'';const open=M.reduce((s2,x)=>s2+x[1].open,0);
 return`<details class="qsec" data-k="tags"${qsecOpen('tags',open>0)}><summary>🏷 모호 태그 ${M.length}개${open?` · <b style="color:#9a3412">모호 남음 ${open}건</b>`:''} <small>— 태그별 판정 규칙을 정하고 그 태그 답안만 다시 채점(적용 전 미리보기)</small></summary><div class="tagp">`+
  M.map(([t,o],k)=>{const a=`${ja(q.id)},${ja(t)}`,rule=(q.rules||{})[t],v0=(q.ruleV||{})[t];return`<div class="tagr"><div class="tg1"><span class="chip" onclick="tagGo(${a})" title="이 태그 답안만 보기">#${esc(t)}</span><small>${o.open?`<b style="color:#9a3412">모호 ${o.open}</b>/`:''}${o.n}건${v0?` · <b style="color:#14532d">${TL[v0]}</b>`:rule?' · 규칙':''}</small></div>
   <input id="trl_${k}" value="${esc(rule||'')}" placeholder="판정 규칙 (예: 이 표현은 ③ 요소로 인정 / 절반 인정 / 불인정)">${(()=>{const N=elemNos(q.id),cur=tagElemOf(q,t),sug=tagElemSug(t),set=(q.tagElem||{})[t]!=null;if(!N.length)return'';const NN=cur&&!N.includes(cur)?[...N,cur]:N;
    return`<label class="tge" title="이 태그가 어느 득점 요소의 쟁점인지 — 연결하면 이 태그 재채점 때 그 요소만 다시 채점(나머지 요소 점수는 그대로, 비용·흔들림 줄임)${dedMode(q)?'. 감점식 기준이라 지금은 전체 재채점':''}">요소 <select onchange="tagElemSet(${a},this.value)"><option value=""${cur?'':' selected'}>전체 재채점</option>${NN.map(x=>`<option value="${esc(x)}"${x===cur?' selected':''}>${esc(x)}만</option>`).join('')}</select>${cur&&!set&&cur===sug?'<small> (태그에서 추정)</small>':''}${cur&&dedMode(q)?'<small> (감점식 → 전체)</small>':''}</label>`})()}
   <div class="ta">${[['ok','✔','grn','인정'],['part','◐','amb','부분 인정'],['no','✘','red','불인정']].map(([v,n,c,l])=>`<button class="btn sm ${v0==v?c:'ghost'}" ${v0==v?`disabled title="현재 태그 판정: ${l}"`:`title="이 태그 답안 전체를 '${l}'(으)로 판정(미리보기 후 적용)"`} onclick="tagDecide(${a},'${v}')">${n}</button>`).join('')}<button class="btn sm vio" onclick="tagSave(${a},${k})" title="입력한 규칙을 저장하고 이 태그 답안만 다시 채점(미리보기 후 적용)">💾</button>
   <details class="menu sm"><summary class="btn ghost" title="더 보기">⋯</summary><div><button onclick="tagSuggest(${a},${k})">🔎 AI 규칙 제안 <small>점검 방향 반영</small></button><button onclick="tagSplit(${a})">✂ 태그 쪼개기 <small>섞인 쟁점을 하위 태그로</small></button>${rule?`<button onclick="tagUnrule(${a})">↺ 규칙 삭제 <small>AI 판단으로 되돌림</small></button>`:''}<button onclick="tagRen(${a})">✎ 이름 바꾸기·합치기</button><button class="danger" onclick="tagDel(${a})">🗑 태그 삭제</button></div></details></div></div>`}).join('')+'</div></details>'}
/* 태그 전체 판정: 규칙 저장 → 그 태그 답안 전체 재채점(개별 교사 판정도 이 규칙으로 바뀜) → 판정 표시 */
const TRULE={ok:'이 쟁점의 표현은 해당 요소를 충족한 것으로 인정',part:'이 쟁점의 표현은 해당 요소 점수의 절반만 인정',no:'이 쟁점의 표현은 해당 요소로 인정하지 않음'},TL={ok:'인정',part:'부분 인정',no:'불인정'};
/* 루브릭은 수준마다 점수가 정해져 있어(5·3·1) '절반'(2.5)이 없음 → 한 단계 아래 수준으로 */
const partTxt=q=>isRub(q)?'(해당 요소는 기준표에서 최고보다 한 단계 아래 수준으로 줌)':'(해당 요소 점수의 절반만 줌)',partRule=q=>isRub(q)?'이 쟁점의 표현은 해당 요소를 기준표에서 최고보다 한 단계 아래 수준으로 인정':TRULE.part,
 /* 예전 판에서 저장된 '절반만' 글(12-28 점검 162): 기준표에는 절반이 없으므로 AI 에 보낼 때 새 글로 */
 ruleNow=(q,v)=>{const s=String(v||'').trim();return!isRub(q)?s:s===TRULE.part?partRule(q):s.replace('(해당 요소 점수의 절반만 줌)',partTxt(q))};
function tagDecide(qid,t,v){const q=S.qs.find(x=>x.id==qid);if(!q)return;const P=S.pages.filter(p=>!p.skip&&hasT(p.res[qid])&&(p.res[qid].tags||[]).includes(t));
 if(!P.length)return void appAlert('이 태그가 붙은 전사 답안이 없습니다.');const pr=PJ.prevOf(q,t);
 q.rules=q.rules||{};q.ruleV=q.ruleV||{};q.rules[t]=v=='part'?partRule(q):TRULE[v];q.ruleV[t]=v;qpKey='';PJ.tagMark(q,t,pr);
 /* v40: 바로 채점하지 않고 판정만 기록 → 모호 처리를 다 마치면 ⚡ 일괄 채점 */
 const n=PJ.markTag(q,t,v,`${TL[v]} (#${t} 태그 판정)`);save();render();if($('#inb')?.open)inbRender();msg(`#${t} ${P.length}건 → '${TL[v]}' 판정을 모아 두었습니다${n?` (모호 ${n}건 처리됨)`:''} — 모호 처리를 다 마치면 ⚡ 일괄 채점 (${PJ.n()}건)`)}
async function tagUnrule(qid,t){const q=S.qs.find(x=>x.id==qid);if(!q)return;const n=S.pages.filter(p=>!p.skip&&hasT(p.res[qid])&&(p.res[qid].tags||[]).includes(t)).length;
 if(!await appConfirm(`#${t} 태그 규칙을 지울까요?${n?`\n이 태그 답안 ${n}건은 ⚡ 일괄 채점 때 AI 판단으로 다시 채점합니다.`:''}`))return;
 PJ.tagMark(q,t,PJ.prevOf(q,t));if(q.rules)delete q.rules[t];if(q.ruleV)delete q.ruleV[t];qpKey='';save();render();if(n)msg(`#${t} 규칙을 지웠습니다 — ⚡ 일괄 채점 때 이 태그 답안 ${n}건을 AI 판단으로 다시 채점합니다.`)}
/* 태그 규칙 적용 전 미리보기: 대상 답안을 임시로 다시 채점(복사본) → 점수 변화를 보여 주고 교사가 고른 답안에만 반영.
   적용할 때 다시 호출하지 않으므로 비용은 한 번뿐 */
let PV=null;
/* 요소 단위 재채점: 태그를 득점 요소 하나(q.tagElem[태그]='②')에 연결해 두면, 그 태그 재채점 때 그 요소 기준·태그 규칙·답안만 보내 그 요소 점수만 다시 매김.
   감점식 기준·루브릭(수준 점수는 기준표에 있는 것만)·요소 점수 없음·채점 뒤 기준/전사 변경·그림 문항·모름/빈 답안은 기존 전체 재채점 */
const CIRC='①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const tagElemSug=t=>{const c=[...String(t||'').trim()][0]||'';return CIRC.includes(c)?c:''};/* AI 태그 앞의 요소 번호(예: "③ 자기장 생성 표현") */
const tagElemOf=(q,t)=>{const v=(q.tagElem||{})[t];return v!=null?v:tagElemSug(t)};/* ''로 저장 = 연결 안 함 */
const dedMode=q=>/감점/.test(String(q.crit||'').replace(/감점\s*(안|하지|없|않|제외|대상\s*아님)[^\n]*/g,''));
const elemNos=qid=>{const o=new Set();for(const p of S.pages){for(const e of p.res[qid]?.elems||[])o.add(e.no)}return[...o].sort((a,b)=>CIRC.indexOf(a)-CIRC.indexOf(b))};
function elemOk(r,q,t){const no=tagElemOf(q,t);return no&&!dedMode(q)&&typeOf(q)!='fig'&&!isRub(q)&&hasT(r)&&!isIdk(r)&&!(r.blank&&!String(r.text||'').trim())&&r.rv===rv(q)&&!textChanged(r)&&(r.elems||[]).some(e=>e.no===no)&&!ES.diff(r,q)?no:''}
/* 요소 하나의 기준: 모범답안에서 그 번호 구간 + 유사답안·채점 기준에서 그 번호가 든 줄 */
function elemCrit(q,no){const cut=a=>{a=String(a||'');const k=a.indexOf(no);if(k<0)return'';let j=a.length;for(const c of CIRC){const m=a.indexOf(c,k+1);if(m>k&&m<j)j=m}return a.slice(k,j).trim().replace(/[,，;·]$/,'')},C=miniOf(q),seg=cut(C.ans),
  ln=v=>String(v||'').split('\n').filter(x=>x.includes(no)).map(x=>x.trim().startsWith('※')?x.trim():cut(x)).join('\n');/* 한 줄에 여러 요소가 있으면 그 요소 부분만 */
 return(seg?`모범답안 ${no} 부분: ${seg}\n`:'')+(ln(C.sim)?`유사답안 인정(${no}): ${ln(C.sim)}\n`:'')+(ln(C.crit)?`채점 기준(${no}): ${ln(C.crit)}\n`:'')}
const ELSCH={type:'object',properties:{got:{type:'number'},why:{type:'string'},amb:{type:'boolean'},ambWhy:{type:'string'}},required:['got','why','amb','ambWhy']};
async function gradeElem(p,q,t){const r=p.res[q.id],no=elemOk(r,q,t);if(!no)return grade(p,q,'',true);
 const k=r.elems.findIndex(e=>e.no===no),e=r.elems[k],before=r.score,rule=ruleNow(q,(q.rules||{})[t]);
 const body=`한국 고등학교 서술형 채점 보조. 득점 요소 ${no} 하나만 다시 채점합니다. 맨 아래 학생 답안은 손글씨 전사본입니다(오탈자·인식 오류가 있을 수 있으니 문맥으로 판단).
문항 ${q.id} · 요소 ${no} (요소 배점 ${e.max}점)
${elemCrit(q,no)}${rule?`교사 판정 규칙(#${t}, 반드시 따르세요): ${rule}\n`:''}다른 요소는 판단하지 말고 ${no}만 판단하세요. got=${no} 득점(0~${e.max}, 0.5단위), why는 근거 25자 이내. 기준·규칙만으로 판단하기 어려우면 amb=true, ambWhy에 한 줄(아니면 빈 문자열).
JSON만: {"got":숫자,"why":"근거","amb":true 또는 false,"ambWhy":""}
${INJ}학생 답안 전사:
${stuT(r.text||'(빈 답안)')}`;
 let d,own=HS.on(r),kept;try{d=await llm([{type:'text',text:body}],'think',false,{schema:ELSCH,schemaName:'elem',temp:0,rz:1})}finally{kept=HS.kept(r);if(own)HS.off(r)}if(kept)return;const g=+d?.got;
 if(d?.got===''||d?.got==null||!isFinite(g))throw new Error(`${no} 요소 재채점 응답에 점수가 없습니다.`);
 const E=clone(r.elems);E[k]={no,max:e.max,got:Math.min(e.max||Infinity,Math.max(0,half(g))),why:String(d.why??'').slice(0,120),re:t};/* re = 이 태그로 이 요소만 다시 채점함(전체 재채점하면 elems가 새로 바뀌어 사라짐) */
 r.elems=E;r.score=Math.max(0,Math.min(q.pts,half(E.reduce((s2,x)=>s2+x.got,0))));r.comment=elemSum(E);
 r.amb=isAmb(d.amb);r.ambWhy=r.amb?String(d.ambWhy||''):'';r.ambTag=r.amb?t:'';r.tEdit=E.some(x=>x.ai!=null&&x.ai!==x.got);
 r.chg=before!==''&&before!=null&&+before!==r.score?+before:null;r.checked=false;delete r.ruling;delete r.rulingV;delete r.ambOrig;r.rv=rv(q);r.gt=r.text||''}
const reEl=r=>(r?.elems||[]).filter(e=>e.re);
const reElTxt=r=>{const L=reEl(r);return L.length?`${L.map(e=>e.no).join('')} 요소만 다시 채점(#${L[0].re})`:''};
function tagElemSet(qid,t,v){const q=S.qs.find(x=>x.id==qid);if(!q)return;q.tagElem=q.tagElem||{};q.tagElem[t]=v;qpKey='';save();render();msg(v?`#${t} → ${v} 요소에 연결: 이 태그 재채점 때 ${v} 요소만 다시 채점합니다${dedMode(q)?' (단, 감점식 기준이라 지금은 전체 재채점)':''}.`:`#${t} 요소 연결 해제 — 이 태그 재채점은 답안 전체를 다시 채점합니다.`)}
async function previewTag(qid,t,o={}){const q=S.qs.find(x=>x.id==qid),A=S.pages.map((p,i)=>[p,i]).filter(([p])=>p!==o.skip&&!p.skip&&hasT(p.res[qid])&&(p.res[qid].tags||[]).includes(t)&&!zeroLock(p.res[qid])),T=A.filter(([p])=>!PJ.byHand(p.res[qid])),held=A.filter(([p])=>PJ.byHand(p.res[qid])).map(([p,i])=>({p,i,q,r:p.res[qid]}));
 if(!T.length){msg(held.length?`이 태그가 붙은 다른 답안 ${held.length}건은 모두 선생님이 손으로 고친 점수라 그대로 둡니다.`:'이 태그가 붙은 다른 답안이 없습니다.');render();return}
 const items=T.map(([p,i])=>({p,i,r:p.res[qid],tmp:null}));let n=0;errSeq=0;
 await pool(items,conc(),async it=>{const tmp=clone(it.r);msg(`[미리보기] #${t} ${lab(it.i)} (${n+1}/${items.length}${conc()>1?` · 동시 ${conc()}건`:''})`);await step(tmp,()=>gradeElem({...it.p,res:{[qid]:tmp}},q,t));it.tmp=tmp;n++;setProg(n,items.length)});
 PV={qid,t,items,held,o};pvRender();$('#pvd').showModal();const ne=items.filter(x=>reEl(x.tmp).length).length;msg(`#${t} 미리보기 완료${ne?` (${tagElemOf(q,t)} 요소만 다시 채점 ${ne}건${ne<items.length?` · 전체 재채점 ${items.length-ne}건`:''})`:''} — 적용할 답안을 고르세요.`)}
function pvRender(){const q0=S.qs.find(x=>x.id==PV.qid),I=PV.items,QQ=x=>x.q||q0,ok=x=>x.tmp&&!x.tmp.err,ch=I.filter(x=>ok(x)&&x.tmp.score!==x.r.score),same=I.filter(x=>ok(x)&&x.tmp.score===x.r.score),bad=I.filter(x=>!ok(x));
 $('#pvt').textContent=PV.multi?'⚡ 모호 판정 일괄 채점 미리보기':`#${PV.t} 규칙 적용 미리보기`;$('#pvc1').hidden=$('#pvc2').hidden=!!PV.multi;$('#pvc3').hidden=!PV.multi;$('#pvs').textContent=`대상 ${I.length}건 · 점수 바뀜 ${ch.length}건 · 같음 ${same.length}건${bad.length?` · 오류·미완료 ${bad.length}건`:''}${PV.o.note?' · '+PV.o.note:''}${PV.held?.length?` · ✍ 손으로 고친 답안 ${PJ.heldTxt(PV.held)}은 건너뜀`:''}`;
 const row=(x,on)=>{const k=I.indexOf(x),dn=ok(x)&&+x.tmp.score<+x.r.score;return`<label class="pvr${dn?' down':''}"><input type="checkbox" class="pvc" data-k="${k}" ${on?'checked':''} ${ok(x)?'':'disabled'}><b>${esc(lab(x.i))}${PV.multi?` <small style="font-weight:400;color:var(--mut)">${esc(x.q.id)}번${x.pend?` · ${esc(x.pend.label||'')}`:x.t?` · #${esc(x.t)}`:''}</small>`:''}</b><span class="pvs">${x.r.score??'-'} → <b>${ok(x)?x.tmp.score:'—'}</b> / ${QQ(x).pts}</span><span class="pvx">${esc(String(x.r.text||'').replace(/\s+/g,' ').slice(0,110))}</span><small>${esc(ok(x)?x.tmp.comment||'':x.tmp?.err||'미완료')}${ok(x)&&reEl(x.tmp).length?' · ↻ '+esc(reElTxt(x.tmp)):''}${ok(x)&&x.tmp.amb?' · ⚠ 여전히 모호':''}${x.r.ruling&&!PV.multi?' · 기존 교사 판정 있음(적용하면 바뀜)':''}</small></label>`};
 $('#pvb').innerHTML=(ch.length?`<div class="pvh">점수가 바뀌는 답안 ${ch.length}건 <small style="font-weight:400;color:var(--mut)">(기본 선택 · 빨강 = 점수 내려감)</small></div>`+ch.map(x=>row(x,true)).join(''):'<p>점수가 바뀌는 답안이 없습니다.</p>')+
  (same.length?`<div class="pvh">점수가 같은 답안 ${same.length}건 <small style="font-weight:400;color:var(--mut)">(선택하면 근거·모호 표시만 갱신)</small></div>`+same.map(x=>row(x,false)).join(''):'')+
  (bad.length?`<div class="pvh">오류·미완료 ${bad.length}건</div>`+bad.map(x=>row(x,false)).join(''):'')+
  (PV.held?.length?`<div class="pvh">건너뛴 답안 ${PJ.heldTxt(PV.held)} <small style="font-weight:400;color:var(--mut)">(선생님이 손으로 고친 점수라 다시 채점하지 않고 그대로 둡니다)</small></div>`+PV.held.map(x=>`<div class="pvr"><span>✍</span><b>${esc(lab(x.i))} <small style="font-weight:400;color:var(--mut)">${esc(x.q.id)}번</small></b><span class="pvs"><b>${x.r.score??'-'}</b> / ${x.q.pts}</span><span class="pvx">${esc(String(x.r.text||'').replace(/\s+/g,' ').slice(0,110))}</span><small>${esc(x.r.tnote||'')}</small></div>`).join(''):'')}
function pvAll(v){document.querySelectorAll('#pvb .pvc:not([disabled])').forEach(c=>c.checked=v)}
function pvApply(){const sel=[...document.querySelectorAll('#pvb .pvc:checked')].map(c=>PV.items[+c.dataset.k]);
 PJ.snap(PV.multi?`⚡ 일괄 채점 적용 ${sel.length}건`:`#${PV.t} 규칙 적용 ${sel.length}건`,PV.multi?PV.items.concat(PV.held||[]).map(x=>x.r):sel.map(x=>x.r),PV.multi?PV.tags:[]);
 if(PV.multi){const ch=sel.filter(x=>x.tmp.score!==x.r.score).length;for(const x of sel){const r=x.r,keep={crop:r.crop,cropId:r.cropId,key:r.key};for(const k of Object.keys(r))delete r[k];Object.assign(r,x.tmp,keep)}PJ.after(sel);$('#pvd').close();qpKey='';save();PG=0;render();msg(`⚡ 일괄 채점을 ${sel.length}건에 적용했습니다 (점수 바뀜 ${ch}건${PV.held?.length?` · 손으로 고친 ${PJ.heldTxt(PV.held)}은 그대로`:''} · ↶ 되돌리기 가능).`);PV=null;return}
 for(const x of sel){const r=x.r,keep={crop:r.crop,cropId:r.cropId,key:r.key};for(const k of Object.keys(r))delete r[k];Object.assign(r,x.tmp,keep)}
 PV.o.after?.(sel);$('#pvd').close();qpKey='';save();$('#qf').value=PV.qid;S.cur='';PG=0;render();$('#tf').value=PV.qid+TSEP+PV.t;render();
 msg(`#${PV.t} 규칙을 ${sel.length}건에 적용했습니다 (점수 바뀜 ${sel.filter(x=>x.tmp.chg!=null).length}건).`);PV=null}
function pvClose(revert){if(PV?.multi){$('#pvd').close();render();msg('적용하지 않았습니다 — 판정은 그대로 모아 두었습니다(⚡ 일괄 채점으로 다시 실행).');PV=null;return}if(revert)PV?.o.revert?.();$('#pvd').close();qpKey='';save();render();msg(revert?'적용하지 않았고 규칙도 이전으로 되돌렸습니다.':'답안에는 적용하지 않고 규칙만 저장했습니다(이후 채점에 적용).');PV=null}
/* 규칙을 바꾸기 전 상태를 기억했다가 되돌리기 */
const ruleSnap=(q,t)=>{const r=(q.rules||{})[t],v=(q.ruleV||{})[t];return()=>{q.rules=q.rules||{};q.ruleV=q.ruleV||{};if(r==null)delete q.rules[t];else q.rules[t]=r;if(v==null)delete q.ruleV[t];else q.ruleV[t]=v}};
/* v40: 모호 판정은 모아 두었다가 한 번에 채점(PD). 답안 판정 = r.pend{v,rule,mode,why,tag,label,prev}, 태그 판정·규칙 = q.tagPend[태그]={r:이전 규칙,v:이전 판정}.
   판정하면 그 답안은 바로 '모호 처리됨'(모호 수에서 빠짐) · AI 호출은 ⚡ 일괄 채점 때 한 번에 → 미리보기에서 골라 적용 → ↶ 되돌리기 */
var PJ={U:null,
 /* 선생님이 손으로 고친 점수인가: 판정(pend)을 모은 뒤 점수가 달라졌으면 그 뒤에 손으로 고친 것, 그 전에 고쳤어도 답안을 콕 집어 판정했으면 다시 채점 */
 sig:r=>JSON.stringify([r.score??null,(r.elems||[]).map(e=>e.got)]),
 byHand:r=>r.pend&&r.pend.sig!=null?r.pend.sig!==PJ.sig(r):!!r.tEdit,
 heldTxt:H=>{const n=new Set(H.map(x=>x.p)).size;return`${n}명${H.length>n?`(${H.length}건)`:''}`},
 mark(r,o){o.prev=r.pend?r.pend.prev:{amb:!!r.amb,checked:!!r.checked,ambWhy:r.ambWhy||'',ambOrig:r.ambOrig||null,rulingV:r.rulingV??null,ruling:r.ruling??null};o.sig=PJ.sig(r);r.pend=o;
  r.ambOrig={why:o.why||'',tag:o.tag||''};if(o.v)r.rulingV=o.v;else delete r.rulingV;r.ruling=o.label;r.amb=false;r.ambWhy='';r.checked=true},
 unmark(r){const P=r.pend?.prev;delete r.pend;if(!P)return;r.amb=P.amb;r.checked=P.checked;r.ambWhy=P.ambWhy;for(const k of['ambOrig','rulingV','ruling'])if(P[k]==null)delete r[k];else r[k]=P[k]},
 tagMark(q,t,pr){q.tagPend=q.tagPend||{};if(!(t in q.tagPend))q.tagPend[t]={r:pr.r??null,v:pr.v??null}},
 prevOf(q,t){return{r:(q.rules||{})[t]??null,v:(q.ruleV||{})[t]??null}},
 /* 같은 태그의 아직 모호한 답안을 '이 태그 판정으로 처리됨'으로 표시 */
 markTag(q,t,v,label){let n=0;for(const p of S.pages){const r=p.res[q.id];if(p.skip||!r||r.tEdit||!(r.amb&&!r.checked)||!(r.ambTag===t||(r.tags||[]).includes(t)))continue;PJ.mark(r,{v:v||null,rule:'',mode:'tag',why:r.ambWhy||r.ambOrig?.why||'',tag:t,label});n++}return n},
 tags(){return S.qs.flatMap(q=>Object.keys(q.tagPend||{}).map(t=>[q,t]))},
 ans(){const L=[];S.pages.forEach((p,i)=>{if(p.skip)return;for(const q of S.qs){const r=p.res[q.id];if(r?.pend)L.push([i,q,r])}});return L},
 /* 다시 채점할 답안. held=true 면 반대로 '손으로 고쳐서 건너뛰는' 답안 */
 targets(held=false){const M=new Map();
  for(const[q,t]of PJ.tags())S.pages.forEach((p,i)=>{const r=p.res[q.id];if(!p.skip&&hasT(r)&&(r.tags||[]).includes(t)&&(r.pend||!zeroLock(r))){const k=i+TSEP+q.id;if(!M.has(k))M.set(k,{p,i,q,r,t,pend:r.pend||null})}});
  for(const[i,q,r]of PJ.ans()){const k=i+TSEP+q.id;if(!M.has(k)&&hasT(r))M.set(k,{p:S.pages[i],i,q,r,t:'',pend:r.pend})}
  return[...M.values()].filter(x=>PJ.byHand(x.r)===held)},
 n(){try{return PJ.targets().length}catch{return 0}},
 btn(){const n=PJ.n();return(n||PJ.targets(true).length?`<button class="btn sm vio" onclick="PJ.run()" title="모아 둔 모호 판정(답안 ${PJ.ans().length}건 · 태그 ${PJ.tags().length}개)으로 대상 답안을 한 번에 다시 채점합니다 — 미리보기에서 고른 뒤 적용">⚡ 일괄 채점 ${n}건</button>`:'')+(PJ.U?`<button class="btn ghost sm" onclick="PJ.undo()" title="${esc(PJ.U.label)} — 적용 전으로 되돌립니다(새로 고침 전까지)">↶ 되돌리기</button>`:'')},
 async run(){const T=PJ.targets(),held=PJ.targets(true);if(!T.length&&held.length){for(const x of held)delete x.r.pend;for(const[q,t]of PJ.tags())delete q.tagPend[t];qpKey='';save();render();return msg(`모아 둔 판정이 붙은 답안 ${PJ.heldTxt(held)}은 모두 선생님이 손으로 고친 점수라 그대로 두었습니다.`)}
  if(!T.length)return msg('일괄 채점할 판정이 없습니다. 답안 카드나 태그 막대에서 ✔ ◐ ✘로 먼저 판정하세요.');
  const nt=PJ.tags().length,na=PJ.ans().length;if(!await appConfirm(`모아 둔 모호 판정으로 ${T.length}건을 한 번에 다시 채점할까요?\n(답안 판정 ${na}건 · 태그 판정·규칙 ${nt}개)${held.length?`\n\n✍ 선생님이 손으로 고친 답안 ${PJ.heldTxt(held)}은 건너뛰고 점수를 그대로 둡니다.`:''}\n\n결과는 미리보기에서 확인하고 고른 답안에만 적용합니다.`))return;
  go(async()=>{let n=0;errSeq=0;const e0=errN;
   await pool(T,conc(),async it=>{if(stop)return;const tmp=clone(it.r);delete tmp.pend;const P={...it.p,res:{[it.q.id]:tmp}};msg(`[⚡ 일괄 채점] ${lab(it.i)} · ${it.q.id}번 (${n+1}/${T.length}${conc()>1?` · 동시 ${conc()}건`:''})`);
    await step(tmp,()=>it.t?gradeElem(P,it.q,it.t):grade(P,it.q,it.pend?.mode=='one'?ruleNow(it.q,it.pend.rule):'',true));it.tmp=tmp;n++;setProg(n,T.length)});setProg(0,0);
   const H=T.filter(x=>PJ.byHand(x.r));/* 도는 사이 손으로 고친 답안은 건너뜀 */PV={multi:true,items:T.filter(x=>!H.includes(x)),held:held.concat(H),tags:PJ.tags().map(([q,t])=>[q,t]),o:{note:`답안 판정 ${na}건 · 태그 ${nt}개${errN>e0?` · 오류 ${errN-e0}건`:''}`}};pvRender();$('#pvd').showModal();msg(`⚡ 일괄 채점 미리보기 — ${T.length}건. 적용할 답안을 고르세요.`)})},
 /* 미리보기 적용 뒤: 판정 표시를 다시 붙이고 대기 표시를 지움 */
 after(sel){const S2=new Set(sel);for(const x of PV.items){const r=x.r;if(S2.has(x)){if(x.pend){const o=x.pend;r.ambOrig={why:o.why||'',tag:o.tag||''};if(o.v)r.rulingV=o.v;r.ruling=o.label;r.tEdit=o.mode=='one'||r.tEdit;r.amb=false;r.ambWhy='';r.checked=true}
    else if(x.t&&(x.q.ruleV||{})[x.t]){const v=x.q.ruleV[x.t];r.ambOrig={why:r.ambOrig?.why||'',tag:x.t};r.rulingV=v;r.ruling=`${TL[v]} (#${x.t} 태그 판정)`;r.amb=false;r.ambWhy='';r.checked=true}}
   delete r.pend}
  for(const x of PV.held||[])delete x.r.pend;
  for(const[q,t]of PV.tags){if(q.tagPend)delete q.tagPend[t]}},
 cancel(i,qid){const r=S.pages[i]?.res[qid];if(!r?.pend)return;PJ.unmark(r);save();render();msg(`${lab(i)} ${qid}번 판정 대기를 취소했습니다(모호로 되돌림).`)},
 cancelTag(qid,t){const q=S.qs.find(x=>x.id==qid),o=q?.tagPend?.[t];if(!o)return;q.rules=q.rules||{};q.ruleV=q.ruleV||{};if(o.r==null)delete q.rules[t];else q.rules[t]=o.r;if(o.v==null)delete q.ruleV[t];else q.ruleV[t]=o.v;delete q.tagPend[t];
  let n=0;for(const p of S.pages){const r=p.res[qid];if(r?.pend?.mode=='tag'&&r.pend.tag===t){PJ.unmark(r);n++}}qpKey='';save();render();msg(`#${t} 태그 판정을 취소했습니다${n?` (답안 ${n}건 모호로 되돌림)`:''}.`)},
 /* 되돌리기: 바꾸기 전 답안 복사본으로(그림 주소는 그대로) */
 snap(label,R,tags){PJ.U={label,items:R.map(r=>[r,clone(r)]),tags:(tags||[]).map(([q,t])=>[q,t,q.tagPend?.[t]])}},
 undo(){const U=PJ.U;if(!U)return;for(const[r,old]of U.items){const keep={crop:r.crop,cropId:r.cropId,key:r.key};for(const k of Object.keys(r))delete r[k];Object.assign(r,old,keep)}for(const[q,t,o]of U.tags)if(o){q.tagPend=q.tagPend||{};q.tagPend[t]=o}
  PJ.U=null;qpKey='';save();render();msg(`↶ 되돌렸습니다: ${U.label} (답안 ${U.items.length}건)`)}};
