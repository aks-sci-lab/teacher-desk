/* [문항 출제] 팝업 MQ (선생님 2026-12-29 "문항 출제 기능은 너무 접근이 어려워"): 업무 데스크 [평가]의 [문항 출제] → 주소 끝 #mk=… (17-desk-open.js) → 이 창.
   새 출제 기능이 아니라 있는 길로 이어 줌: 시험·성취기준을 평가계획서에서 미리 채우고 → 그 시험지(정기고사 XM)를 찾거나 새로 준비해 열고 → 출제 AI(XA)에게 부탁까지 함.
   - 창을 여는 것만으로는 아무것도 만들지 않음(시험지는 [만들기]를 누를 때). 취소하면 데스크 [평가]로 돌아감.
   - AI 로 가는 글은 XA 가 보내던 것(시험 정보·문항·성취기준·출제 조건)뿐. 학생 자료 없음. */
const MQ={L:[],k:0,std:[],on:new Set(),file:'',no:0,o:{mc:2,sa:1,lvl:'보통',cond:''},
 nz:t=>String(t||'').replace(/\s+/g,'').toLowerCase(),
 gr:t=>(/[1-3]/.exec(String(t||''))||[''])[0],
 same:(w,t)=>w.kind==='exam'&&+w.year===+t.year&&+w.sem===+t.sem&&+(w.round||1)===+t.round&&MQ.nz(w.subj)===MQ.nz(t.subj)&&(!MQ.gr(w.grade)||!MQ.gr(t.grade)||MQ.gr(w.grade)===MQ.gr(t.grade)),
 /* 고를 시험: 평가계획서의 지필 줄(없으면 1차·2차) + 이미 만들어 둔 시험지. ws = 있는 시험지 번호 */
 list(d,W){const X=(W||[]).filter(w=>w.kind==='exam').sort((a,b)=>(b.upd||0)-(a.upd||0)),used=new Set(),L=[];
  for(const r of d?.rows||[])for(const x of r.rounds){const t={year:d.year,sem:d.term,round:x.round,subj:r.subj,grade:r.grade,plan:r.plan,areas:x.areas||[],name:x.name,when:x.when,method:x.method,mine:x.mine},w=X.find(v=>MQ.same(v,t));if(w){t.ws=w.id;used.add(w.id)}L.push(t)}
  for(const w of X)if(!used.has(w.id))L.push({year:w.year,sem:w.sem,round:w.round||1,subj:w.subj||'',grade:w.grade||'',plan:null,areas:[],ws:w.id,old:true});
  return L},
 /* 처음 고를 것: 누른 계획서 줄 → 이맘때 시험(중간·기말) → 맨 앞 */
 first(L,area,term){const a=area?L.findIndex(t=>t.areas.includes(area)):-1;if(a>=0)return a;const b=L.findIndex(t=>!t.old&&t.round===(term==='기말'?2:1));return b>=0?b:0},
 lab:t=>`${t.subj||'과목 없음'}${MQ.gr(t.grade)?` ${MQ.gr(t.grade)}학년`:''} · ${t.sem}학기 ${t.round}차${t.name&&!/^지필\s*\d차$/.test(t.name)?` ${t.name}`:t.round==2?' 기말고사':' 중간고사'}`,
 /* 계획서 방법 글('선택형 20 · 서술형 5')의 문항 수로 새 시험지를 준비. 글에 없으면 채점 앱이 늘 쓰던 20·4 */
 dz(method){const n=re=>{const m=re.exec(String(method||''));return m?+m[1]:null},mc=n(/(?:선택형|객관식|선다형)\s*(\d{1,2})(?!\d|\s*(?:점|%))/),sa=n(/(?:서[·,]?\s*논술형|서술형|논술형|단답형)\s*(\d{1,2})(?!\d|\s*(?:점|%))/);
  if(mc==null&&sa==null)return{mcN:20,mcPts:70,saN:4,saPts:30};
  const a=Math.min(40,mc||0),b=Math.min(20,sa||0);return a||b?{mcN:a,mcPts:a?b?70:100:0,saN:b,saPts:b?a?30:100:0}:{mcN:20,mcPts:70,saN:4,saPts:30}},
 ask(o,St){return`새 문항을 만들어 줘: ${[o.mc?`객관식 ${o.mc}문항`:'',o.sa?`서술형 ${o.sa}문항(모범답안·채점 기준까지)`:''].filter(Boolean).join(', ')}, 난이도 ${o.lvl}. 문항끼리 묻는 내용이 겹치지 않게.${St.length?`\n[성취기준]\n${St.map(s=>`${s.code} ${s.text}`.trim()).join('\n')}`:''}${o.cond?`\n[출제 조건]\n${o.cond}`:''}`},
 async get(q){const E=window.EVALAI_DESKTOP;if(!(E&&E.store&&E.token))return null;try{const r=await fetch('/desk/exams?'+q,{headers:{Authorization:'Bearer '+E.token}});return r.ok?await r.json():null}catch{return null}},
 async open(area,year,term){if(busy||XA.busy){await appAlert('채점이나 AI 답이 아직 도는 중이에요. 끝난 뒤 [문항 출제]를 다시 눌러 주세요.');return}
  if((WSCUR||XRC)&&!await deskLeave())return;   // 다른 채점을 열어 두었으면 저장하고 나옴(성취기준 붙여넣기가 그 평가에 섞이지 않게)
  const no=++MQ.no,d=await MQ.get(area?`area=${area}`:year?`year=${year}&term=${term}`:'');if(no!==MQ.no)return;
  MQ.L=MQ.list(d,WS.list);const D=wsDef();
  if(!MQ.L.length)for(const round of[1,2])MQ.L.push({year:year||D.year,sem:term||D.sem,round,subj:'',grade:'',plan:null,areas:[],hand:true});
  MQ.k=MQ.first(MQ.L,area,D.term);MQ.on.clear();MQ.dlg();MQ.draw();const g=$('#mqd');if(!g.open)g.showModal();await MQ.pick(MQ.k)},
 dlg(){if($('#mqd'))return;const d=document.createElement('dialog');d.id='mqd';d.style.width='min(760px,95vw)';document.body.appendChild(d);d.addEventListener('cancel',e=>{e.preventDefault();MQ.cancel()})},
 cancel(){MQ.no++;$('#mqd').close();if(window.parent!==window)window.parent.postMessage({type:'td-exam-mk-cancel'},'*')},
 /* 시험을 고르면 그 과목 성취기준: 평가계획서에 넣은 파일 + 채점 앱 목록에서 같은 과목 것 */
 async pick(k){MQ.read();MQ.k=+k;const t=MQ.L[MQ.k],no=++MQ.no;MQ.on.clear();MQ.std=[];MQ.file='';MQ.wait=!!t.plan;MQ.draw();
  const d=t.plan?await MQ.get('plan='+t.plan):null;if(no!==MQ.no)return;MQ.wait=false;MQ.file=d?.file||'';MQ.fill(d?.rows||[]);MQ.read();MQ.draw()},
 fill(rows){const t=MQ.L[MQ.k],m=new Map();for(const s of [...rows,...STDL.list.filter(s=>t.subj&&MQ.nz(s.subj)===MQ.nz(t.subj))]){const k=stdKey(s),o=m.get(k);if(k&&(!o||!o.text&&s.text))m.set(k,{code:s.code||'',text:s.text||''})}MQ.std=[...m].map(([k,s])=>({k,...s}));if(MQ.std.length===1)MQ.on.add(MQ.std[0].k)},
 tog(k,on){on?MQ.on.add(k):MQ.on.delete(k)},
 read(){const o=MQ.o,v=id=>$('#'+id)?.value;if(!$('#mqmc'))return;o.mc=+v('mqmc')||0;o.sa=+v('mqsa')||0;o.lvl=v('mqlv');o.cond=v('mqc').trim();const t=MQ.L[MQ.k];if(t?.hand&&$('#mqsj'))for(const x of MQ.L){x.subj=v('mqsj').trim();x.grade=v('mqg').trim()}},
 /* 제안 문항(XA.mk)에 AI가 적은 성취기준 코드 → 앱 목록에 있는 것만 연결 */
 ids(v){const n=c=>String(c||'').replace(/[\s\[\]]/g,''),L=[].concat(v||[]).map(n).filter(Boolean);return STDL.list.filter(s=>s.code&&L.includes(n(s.code))).map(s=>s.id)},
 /* 성취기준 창(붙여넣기)을 닫으면 새로 넣은 것이 목록에 */
 addStd(){MQ.read();const t=MQ.L[MQ.k],had=new Set(STDL.list.map(s=>s.id));stdOpen();if($('#stds')&&!$('#stds').value)$('#stds').value=t.subj;
  $('#stdd').addEventListener('close',()=>{for(const s of STDL.list)if(!had.has(s.id)&&!MQ.std.some(x=>x.k===stdKey(s))){MQ.std.push({k:stdKey(s),code:s.code||'',text:s.text||''});MQ.on.add(stdKey(s))}MQ.read();MQ.draw()},{once:true})},
 warn(t,ai){const e=$('#mqw');e.hidden=!t;e.textContent=t||'';if(ai){const b=document.createElement('button');b.className='btn ghost sm';b.textContent='AI 설정 열기';b.onclick=()=>deskAiOpen();e.append(' ',b)}},
 draw(){const o=MQ.o,t=MQ.L[MQ.k],num=(id,n,max)=>`<select id="${id}">${[...Array(max+1).keys()].map(i=>`<option value="${i}"${i===n?' selected':''}>${i}</option>`).join('')}</select>`;
  $('#mqd').innerHTML=`<h3>문항 출제</h3><div class="mkf">
  <div class="f"><label class="f">시험 <select id="mqx" onchange="MQ.pick(this.value)" style="max-width:min(520px,70vw)">${MQ.L.map((x,k)=>`<option value="${k}"${k===MQ.k?' selected':''}>${esc(MQ.lab(x))}${x.ws?' · 시험지 있음':''}</option>`).join('')}</select></label><small class="hint">${esc([t.when,t.method,t.mine?`내 몫 ${t.mine}`:''].filter(Boolean).join(' · '))}</small></div>
  ${t.hand?`<div class="f">과목 <input id="mqsj" value="${esc(t.subj)}" placeholder="예: 통합과학1" style="width:170px"> 학년 <input id="mqg" value="${esc(t.grade)}" placeholder="1" style="width:50px"></div>`:''}
  <div class="mkst"><div class="f"><b>성취기준</b><small class="hint">${MQ.wait?'평가계획서에서 찾는 중…':MQ.file?`평가계획서 파일에서 찾은 것이에요. 이번에 낼 것을 고르세요.`:MQ.std.length?'이번에 낼 것을 고르세요.':'평가계획서 파일에서 찾지 못했어요. 붙여넣거나, 아래 출제 조건만 적어도 돼요.'}</small><span class="xsp"></span><button class="btn ghost sm" onclick="MQ.addStd()">성취기준 붙여넣기</button></div>${MQ.std.map(s=>`<label class="mks"><input type="checkbox" ${MQ.on.has(s.k)?'checked':''} onchange="MQ.tog(${ja(s.k)},this.checked)"> <b>${esc(s.code)}</b> ${esc(s.text)}</label>`).join('')}</div>
  <div class="f">객관식 ${num('mqmc',o.mc,5)} 문항 · 서술형 ${num('mqsa',o.sa,5)} 문항 · 난이도 <select id="mqlv">${['기초','보통','도전'].map(v=>`<option${o.lvl===v?' selected':''}>${v}</option>`).join('')}</select></div>
  <label class="f col">출제 조건 (선택)<textarea id="mqc" rows="2" placeholder="예: 실생활 맥락의 자료 제시 · 교과서 3단원 실험 활용">${esc(o.cond)}</textarea></label>
  <p class="hint">문항은 이 시험지에 저장되고, 시험을 본 뒤 시험지 위쪽 [서술형 채점]을 누르면 모범답안·채점 기준까지 그대로 채점에 써요.</p>
  <div class="warnl" id="mqw" role="alert" hidden></div>
  <div class="f"><button class="btn ghost" onclick="MQ.go(false)" title="AI 없이 시험지를 열어 직접 씁니다">직접 쓰기</button><span class="xsp"></span><button class="btn ghost" onclick="MQ.cancel()">취소</button><button class="btn vio" id="mqgo" onclick="MQ.go(true)">AI로 문항 만들기</button></div></div>`},
 async go(ai){MQ.read();MQ.warn();const t=MQ.L[MQ.k],o=MQ.o,St=MQ.std.filter(s=>MQ.on.has(s.k));
  if(MQ.going)return;
  if(!t.subj&&!t.ws)return MQ.warn('과목을 적어 주세요.');
  if(busy||XA.busy)return MQ.warn('채점이나 AI 답이 아직 도는 중이에요. 끝난 뒤 다시 눌러 주세요.');
  if(ai){if(!o.mc&&!o.sa)return MQ.warn('객관식이나 서술형 문항 수를 하나 이상 골라 주세요.');
   if(!St.length&&!o.cond)return MQ.warn('성취기준을 고르거나 출제 조건을 적어 주세요.')}
  MQ.going=true;
  try{if(ai&&!$('#model').value){await CX.desk();if(!$('#model').value)return MQ.warn('연결된 AI 가 없어요.',true)}
   if(!await MQ.enter(t))return;
   if(St.length)stdMerge(St.map(s=>({code:s.code,text:s.text,subj:t.subj})));
   if(!ai)return;
   if(!XA.open){XA.open=true;XM.render()}
   $('#xain').value=MQ.ask(o,St);o.cond='';XA.send()}
  finally{MQ.going=false}},
 /* 시험지로: 열려 있으면 그대로, 있으면 열고, 없으면 새로 준비(학교 양식·출제 교사는 XM.enter 가 지난 시험에서 가져옴) */
 async enter(t){const cur=XC&&XC.id===t.ws;if(!cur&&!await deskLeave())return false;if($('#mqd').open)$('#mqd').close();if(cur)return true;
  if(t.ws)await wsEnter(t.ws);
  else{const w={id:uid(),kind:'exam',year:+t.year,sem:+t.sem,round:+t.round,subj:t.subj,grade:MQ.gr(t.grade),made:Date.now(),upd:Date.now()};XM._ndz=MQ.dz(t.method);WS.list.push(w);await wsSaveIdx();t.ws=w.id;await wsEnter(w.id,true)}
  return XC?.id===t.ws}};
