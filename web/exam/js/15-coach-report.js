/* ===== 🧑‍🏫 문제 코치(v15, 정기고사 출제: 객관식·서술형) =====
   문항을 쓰거나 고치는 중에 눌러 난이도·발문 명확성·성취기준 부합·조건/정답 모호성·선지(객관식)/모범답안·채점기준 일치(서술형)를 봅니다.
   AI에는 이 문항 내용(발문·자료·선지·정답·모범답안·채점기준·성취기준)만 보냅니다. 학생 자료는 보내지 않습니다.
   제안마다 [적용]을 누르면 그 칸의 글을 바꾸고, [되돌리기]로 원래대로 돌립니다. 결과는 이 창을 연 동안만 기억합니다(저장 안 함). */
const QC_ASP=[['diff','난이도'],['clar','발문 명확성'],['std','성취기준 부합'],['amb','조건·정답 모호성'],['fit','선지 / 모범답안·채점기준']];
const QC={id:'',last:{},okX:new Set(),opt:{asp:QC_ASP.map(a=>a[0]),focus:''},busy:false,
 /* 칸 목록: [경로, 이름, 고칠 수 있음] */
 fields(it){const F=[],mc=it.kind==='mc';F.push(['stem',mc?'발문·자료 설명':'공통 자료',1]);
  if(String(it.tbl||'').trim())F.push(['tbl','자료 표(탭으로 칸 구분)',1]);
  if(mc&&it.type==='exp')F.push(['exp','탐구 상자 「'+(it.expT||'실험 과정')+'」',1]);
  if(mc&&['box','exp','data'].includes(it.type))(it.box||[]).forEach((b,k)=>F.push([`box.${k}.t`,`<${it.boxT||'보기'}> ${XLAB[k]} — 교사 표시: ${b.ok?'옳음':'옳지 않음'}`,1]));
  if(mc&&it.type==='dialog')(it.dia||[]).forEach((d,k)=>F.push([`dia.${k}.t`,`대화 ${d.who||'?'} — 교사 표시: ${d.ok?'옳게 말함':'틀리게 말함'}`,1]));
  if(mc){F.push(['ask','물음'+(String(it.ask||'').trim()?'':' (칸이 비어 기본 물음이 나감)'),1]);
   const combo=XM.isCombo(it)&&it.chMode!=='manual';
   if(it.type==='blank')F.push(['','선지(빈칸 짝): '+[0,1,2,3,4].map(k=>'①②③④⑤'[k]+' '+(it.blanks||[]).map((b,j)=>`${b} ${XM.get(it,`chb.${k}.${j}`)}`).join(', ')).join(' / '),0]);
   else if(XM.chNum(it))F.push(['','선지: 번호만(지문 속 ①~⑤)',0]);
   else if(combo)F.push(['','선지(옳음 표시로 자동 조합): '+XM.choiceList(it).map((c,k)=>'①②③④⑤'[k]+' '+c).join('  '),0]);
   else[0,1,2,3,4].forEach(k=>F.push([`ch.${k}`,'선지 '+'①②③④⑤'[k],1]));
   F.push(['ans','정답 번호'+(combo?' (자동 조합 — <보기>의 옳음 표시를 바꿔야 함)':''),combo?0:1])}
  else(it.subs||[]).forEach((s,k)=>F.push([`subs.${k}.t`,`소문항 ${k+1}) 물음 [${XM.fmt(s.pts)}점]`,1],[`subs.${k}.ans`,`소문항 ${k+1}) 모범답안`,1],[`subs.${k}.crit`,`소문항 ${k+1}) 채점 기준`,1]));
  return F},
 val(it,p){if(p==='ans')return it.ans?'①②③④⑤'[it.ans-1]:'(정하지 않음)';if(p==='ask')return String(it.ask||'').trim()||XM.askText(it)||'';return String(XM.get(it,p)??'')},
 label(it){return it.kind==='mc'?XM.no(it)+'번 (객관식)':'서술형 '+XM.no(it)},
 open(id){const it=XM.it(id);if(!it)return;QC.id=id;QC.render();if(!$('#qcd').open)$('#qcd').showModal()},
 readOpt(){const o=QC.opt;if($('#qcf'))o.focus=$('#qcf').value;const A=[...document.querySelectorAll('#qcd .qcasp input')];if(A.length)o.asp=A.filter(x=>x.checked).map(x=>x.value)},
 prompt(it){const mc=it.kind==='mc',I=XC.info||{},std=(it.std||[]).map(id=>STDL.list.find(s=>s.id===id)).filter(Boolean),V=XC.xrw?.items?.[it.id];
  const asp=QC.opt.asp.length?QC.opt.asp:QC_ASP.map(a=>a[0]);
  const ASP={diff:'난이도: 예상 정답률(%)과 그 근거(필요한 사고 단계·함정), 교사가 정한 난이도와 맞는지, 변별에 도움이 되는지',
   clar:'발문 명확성: 모호한 낱말·지시어, 이중 부정, 한 문장에 여러 요구, 학생이 다르게 읽을 여지, 맞춤법·띄어쓰기',
   std:'성취기준 부합: 연결된 성취기준이 요구하는 능력(이해·적용·분석·설명)을 실제로 묻는지, 범위를 벗어난 내용·암기만 묻는지',
   amb:'조건·정답 모호성: 복수 정답·정답 없음 가능성, 빠진 조건(단위·유효숫자·범위·가정), 자료·<보기>가 정답 단서가 되는지, 개념·사실 오류',
   fit:mc?'선지: 오답 선지의 매력도(그럴듯한 오개념), 길이·형식·문법 균형, 정답만 튀는 단서, 선지끼리 겹치거나 포함 관계, 숫자 선지 순서'
    :'모범답안·채점기준 일치: 물음이 요구하는 것과 모범답안이 맞는지, 채점기준 요소 배점 합이 소문항 배점과 같은지, 부분점수·불인정 판정이 가능한지, 예상 오답 처리'};
  const F=QC.fields(it).map(([p,n,ed])=>`${p?`{${p}}`:'(읽기 전용)'} ${n}${ed||!p?'':' (읽기 전용)'}:\n${p?QC.val(it,p):''}`.trim()).join('\n\n');
  return`한국 고등학교 정기고사 문항 출제 코치입니다. 출제 교사가 지금 쓰고 있는 문항 하나를 검토하고, 교사가 바로 적용할 수 있는 구체적인 고쳐 쓰기를 제안하세요.
시험: ${XM.examName(XC)}
문항: ${QC.label(it)} · 형태 ${(XT.find(t=>t[0]===it.type)||[,it.type])[1]} · 배점 ${XM.fmt(mc?it.pts:XM.saPts(it))}점 · 교사가 정한 난이도 ${it.diff||'중'}${it.area?` · 내용 영역 ${it.area}`:''}
[성취기준]
${std.length?std.map(s=>`${s.code||''} ${s.text||''}`.trim()).join('\n'):'(연결 안 됨 — 성취기준 부합은 문항 내용으로 짐작하고, 연결하라고 제안하세요)'}
${V?`[평가 관리자 검토 의견 — 참고]\n${[V.t,...(V.iss||[]).map(e=>'- '+e.t)].filter(Boolean).join('\n')}\n`:''}${String(QC.opt.focus||'').trim()?`[교사가 특히 봐 달라는 점]\n${QC.opt.focus}\n`:''}
표기 약속: ⟦m:LaTeX⟧ 수식, ⟦c:화학식⟧ 화학식, ⟦u:글⟧ 밑줄, ⟦r:본문|덧말⟧ 덧말, ⟦f:모양|글⟧ 글자 모양(b 진하게·i 기울임·s 취소선·h 형광펜·^ 위첨자·_ 아래첨자), ⟦p:여백,첫줄⟧ 문단 모양. 고친 글에서도 이 표기를 그대로 두고, 새로 넣는 수식은 $LaTeX$로 쓰세요.

[문항 칸] — {칸 id} 이름: 내용
${F}

볼 것:
${asp.map((a,k)=>`${k+1}. ${ASP[a]}`).join('\n')}

규칙:
- 확실한 문제를 중요한 순서로 최대 8개. 문제가 없으면 suggestions는 빈 배열로 두고 잘된 점만 쓰세요. 일반론·뻔한 조언은 빼세요.
- 글을 고치는 제안은 field에 칸 id(중괄호 없이, 예: stem, ch.2, subs.0.crit), before에 그 칸에서 바꿀 부분을 글자 그대로 옮기고(칸 전체를 바꾸면 빈 문자열), after에 바꾼 글을 쓰세요. 덧붙이기라면 before에 붙일 자리 앞 문장을, after에 그 문장과 덧붙인 글을 쓰세요.
- 정답 번호를 바꾸자면 field "ans", after에 숫자 하나. 읽기 전용 칸이나 칸 밖의 조언(그림 바꾸기·옳음 표시 바꾸기·성취기준 연결 등)은 field를 빈 문자열로.
- 학생 이름 등 개인정보를 만들어 넣지 마세요.
JSON만:
{"summary":"총평 두세 문장","good":["잘된 점(짧게)"],"diff":{"est":"상|중|하","rate":"예상 정답률 예: 55~65%","match":"맞음|더 어려움|더 쉬움","why":"근거 한두 문장"},"std":{"fit":"높음|보통|낮음|판단 어려움","why":"한두 문장"},"suggestions":[{"aspect":"${asp.map(a=>QC_ASP.find(x=>x[0]===a)[1]).join('|')}","sev":"꼭|권장|참고","issue":"무엇이 왜 문제인지","field":"stem","before":"","after":"","note":"고친 이유(짧게)"}]}`},
 async run(){const it=XM.it(QC.id);if(!it||QC.busy)return;QC.readOpt();
  if(!$('#model')?.value)return appAlert('설정에서 AI 모델을 먼저 고르세요(평가 목록 화면 오른쪽 위 ⚙ 설정).');
  if(!QC.okX.has(XC.id)){if(!await appConfirm('이 문항 내용(정답·모범답안 포함)을 설정한 AI로 보냅니다. 학생 자료는 보내지 않습니다.\n시험 보안에 주의하세요. 학교 지침상 외부 AI 전송이 안 되면 로컬 AI(LM Studio·Ollama)를 쓰세요.\n\n이 시험에서는 다시 묻지 않습니다. 계속할까요?'))return;QC.okX.add(XC.id)}
  QC.busy=true;QC.render();
  try{const d=await llm([{type:'text',text:QC.prompt(it)}],'think',false,{temp:.2});
   const S=[].concat(d?.suggestions||[]).filter(s=>s&&(s.issue||s.after)).slice(0,12).map(s=>({aspect:String(s.aspect||''),sev:['꼭','권장','참고'].includes(s.sev)?s.sev:'권장',issue:String(s.issue||''),field:String(s.field||'').replace(/[{}]/g,'').trim(),before:String(s.before??''),after:String(s.after??''),note:String(s.note||''),st:''}));
   QC.last[it.id]={at:Date.now(),sig:JSON.stringify(it),summary:String(d?.summary||''),good:[].concat(d?.good||[]).map(String).filter(Boolean),diff:d?.diff||null,std:d?.std||null,sug:S}}
  catch(e){await appAlert('문제 코치 실패: '+e.message)}finally{QC.busy=false;if($('#qcd').open)QC.render()}},
 conv(p,t){t=String(t??'');if(p==='tbl')return t;return t.replace(/\$([^$\n]+)\$/g,(m,a)=>`⟦m:${texTidy(easyTex(a.trim()))}⟧`)},
 /* 제안을 칸에 적용할 새 값 계산(못 찾으면 null) */
 newVal(it,s){const p=s.field;if(!p)return null;if(p==='tbl')return XM.tblNorm(s.after);/* v32: 표는 통째로(| 구분·마크다운 표도 받음) */const F=QC.fields(it).find(f=>f[0]===p);if(!F||!F[2])return null;
  if(p==='ans'){const m=/[1-5]/.exec(s.after)||(/[①②③④⑤]/.exec(s.after));if(!m)return null;return/[1-5]/.test(m[0])?+m[0]:'①②③④⑤'.indexOf(m[0])+1}
  const cur=String(XM.get(it,p)??''),aft=QC.conv(p,s.after),bef=String(s.before||'');
  if(!bef.trim())return aft;if(cur.includes(bef))return cur.replace(bef,()=>aft);
  const cb=QC.conv(p,bef);if(cur.includes(cb))return cur.replace(cb,()=>aft);
  const sq=x=>x.replace(/\s+/g,' ').trim();if(sq(cur)===sq(bef)||sq(cur)===sq(cb))return aft;return null},
 async apply(k){const it=XM.it(QC.id),R=QC.last[QC.id];if(!it||!R)return;const s=R.sug[k],v=QC.newVal(it,s);
  if(v==null)return appAlert('이 칸에서 바꿀 글을 찾지 못했습니다(그 사이 글이 바뀌었거나 AI가 원문을 다르게 옮겼습니다). 📋 복사로 고친 글을 복사해 직접 넣으세요.');
  if(!String(s.before||'').trim()&&s.field!=='ans'&&String(XM.get(it,s.field)??'').trim()&&!await appConfirm(`「${QC.fname(it,s.field)}」 칸 전체를 제안한 글로 바꿀까요?`))return;
  s.prev=s.field==='ans'?it.ans:String(XM.get(it,s.field)??'');if(s.field==='ans')it.ans=v;else XM.put(it,s.field,v);
  s.st='done';XM.autoCombo(it);XM.save();XM.body();QC.render();msg('제안을 적용했습니다 — 미리보기에서 확인하세요(되돌리기 가능).')},
 undo(k){const it=XM.it(QC.id),s=QC.last[QC.id]?.sug[k];if(!it||!s||s.st!=='done')return;if(s.field==='ans')it.ans=s.prev;else XM.put(it,s.field,s.prev);s.st='';XM.autoCombo(it);XM.save();XM.body();QC.render()},
 skip(k){const s=QC.last[QC.id]?.sug[k];if(s){s.st=s.st==='skip'?'':'skip';QC.render()}},
 copy(k){const s=QC.last[QC.id]?.sug[k];if(!s)return;const t=s.after||s.issue;try{navigator.clipboard.writeText(t).then(()=>msg('고친 글을 복사했습니다.'),()=>appPrompt('복사하세요',t))}catch{appPrompt('복사하세요',t)}},
 fname(it,p){return(QC.fields(it).find(f=>f[0]===p)||[,p])[1]},
 diffHtml(a,b){/* 앞뒤 같은 부분은 두고 바뀐 곳만 색칠 */a=String(a||'');b=String(b||'');let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;let j=0;while(j<a.length-i&&j<b.length-i&&a[a.length-1-j]===b[b.length-1-j])j++;
  const r=s=>XM.rHtml(s);return`${r(a.slice(0,i))}${a.length-i-j>0?`<del>${r(a.slice(i,a.length-j))}</del>`:''}${b.length-i-j>0?`<ins>${r(b.slice(i,b.length-j))}</ins>`:''}${r(a.slice(a.length-j))}`},
 render(){const it=XM.it(QC.id),b=$('#qcb');if(!b)return;if(!it){b.innerHTML='<p class="hint">문항이 없습니다.</p>';return}
  const R=QC.last[it.id],o=QC.opt,mc=it.kind==='mc';$('#qct').textContent='🧑‍🏫 문제 코치 · '+QC.label(it);
  const stale=R&&R.sig!==JSON.stringify(it)&&R.sug.every(s=>s.st!=='done');
  const tag=(t,c)=>`<span class="qctag" style="--c:${c}">${esc(t)}</span>`,SEV={꼭:'#c0392b',권장:'#9a5b00',참고:'#5b6472'};
  const card=(s,k)=>{const cur=s.field&&s.field!=='ans'?String(XM.get(it,s.field)??''):'',can=QC.fields(it).find(f=>f[0]===s.field)?.[2];
   let show='';if(s.field==='ans')show=`정답 ${QC.val(it,'ans')} → <ins>${esc(s.after)}</ins>`;
   else if(s.after){const nv=s.st==='done'?null:QC.newVal(it,s);show=nv!=null&&cur?QC.diffHtml(cur,nv):`${s.before?`<del>${XM.rHtml(QC.conv(s.field,s.before))}</del> → `:''}<ins>${XM.rHtml(QC.conv(s.field,s.after))}</ins>`}
   return`<div class="qcs${s.st?' '+s.st:''}"><div class="f">${tag(s.sev,SEV[s.sev]||'#5b6472')}${s.aspect?tag(s.aspect,'#6d4ca0'):''}${s.field?`<small class="hint">칸: ${esc(QC.fname(it,s.field))}</small>`:''}<span class="sp"></span>
    ${s.st==='done'?`<b style="color:var(--grn)">✔ 적용함</b><button class="btn ghost sm" onclick="QC.undo(${k})">↶ 되돌리기</button>`:`${s.after&&can?`<button class="btn grn sm" onclick="QC.apply(${k})">✔ 적용</button>`:''}${s.after?`<button class="btn ghost sm" onclick="QC.copy(${k})" title="고친 글 복사">📋</button>`:''}<button class="btn ghost sm" onclick="QC.skip(${k})">${s.st==='skip'?'다시 보기':'넘기기'}</button>`}</div>
    <div>${esc(s.issue)}</div>${show?`<div class="qcdf">${show}</div>`:''}${s.note?`<small class="hint">${esc(s.note)}</small>`:''}</div>`};
  b.innerHTML=`<div class="qcopt"><div class="f qcasp"><b>볼 것</b>${QC_ASP.map(([v,n])=>`<label><input type="checkbox" value="${v}" ${o.asp.includes(v)?'checked':''} onchange="QC.readOpt()"> ${v==='fit'?(mc?'선지':'모범답안·채점기준 일치'):n}</label>`).join('')}</div>
   <input id="qcf" oninput="QC.readOpt()" placeholder="특히 봐 줄 점 (선택) 예: 정답률 50% 정도로 맞추고 싶어요 · 선지 ④가 너무 쉬운지" value="${esc(o.focus||'')}">
   <div class="f"><small class="hint">AI에는 이 문항 내용과 성취기준만 보냅니다(학생 자료 없음).${(it.std||[]).length?'':' ⚠ 성취기준이 연결되지 않았습니다 — 연결하면 부합 여부를 더 정확히 봅니다.'}</small><span class="sp"></span><button class="btn vio" onclick="QC.run()" ${QC.busy?'disabled':''}>${QC.busy?'⏳ 살펴보는 중…':R?'↻ 다시 코치 받기':'🧑‍🏫 코치 받기'}</button></div></div>
   ${R?`${stale?'<div class="warnl">코치를 받은 뒤 문항이 바뀌었습니다. 다시 받으면 지금 내용으로 봅니다.</div>':''}
   <div class="qcsum">${R.summary?`<p>${esc(R.summary)}</p>`:''}<div class="f">${R.diff?`<span><b>난이도</b> ${esc(R.diff.est||'?')}${R.diff.rate?' · 예상 정답률 '+esc(R.diff.rate):''} · 교사 표시 ${esc(it.diff||'중')}${R.diff.match?` → ${tag(R.diff.match,R.diff.match==='맞음'?'#22764a':'#9a5b00')}`:''}</span>`:''}${R.std?`<span><b>성취기준 부합</b> ${tag(R.std.fit||'?',R.std.fit==='높음'?'#22764a':R.std.fit==='낮음'?'#c0392b':'#9a5b00')}</span>`:''}</div>
    ${R.diff?.why?`<small class="hint">난이도 근거: ${esc(R.diff.why)}</small>`:''}${R.std?.why?`<small class="hint">성취기준: ${esc(R.std.why)}</small>`:''}${R.good.length?`<div><b>잘된 점</b> ${R.good.map(esc).join(' · ')}</div>`:''}</div>
   ${R.sug.length?`<h4 style="margin:6px 0">고칠 점 제안 ${R.sug.length}개 <small class="hint">적용하면 바로 저장되고 미리보기에 나옵니다</small></h4>${R.sug.map(card).join('')}`:'<p class="hint">AI가 고칠 점을 찾지 못했습니다.</p>'}
   <p class="hint">AI 의견은 참고용입니다. 정답·사실 판단과 최종 문항은 출제 교사가 정합니다. · ${new Date(R.at).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}</p>`:''}`}
};

/* ===== 📝 학생 활동 자기 보고서 받기 → 채점 근거 · 세특 초안(v15, 서술형·수행평가 평가 안) =====
   자료(같은 S 안, 백업에 포함): S.srep=[{id,cls,no,name,file,text,src,at,ai}] 보고서(한 학생 여러 개 가능)
   S.sek={열쇠:{t,basis,at,ed}} 세특 초안 · S.srmemo={열쇠:교사 메모}(열쇠 = 답안지 번호 p.pid, 20-owner.js) · S.srq 보고서 양식 문항 · S.srOpt={len,ocr,useAns}
   학생 짝: 보고서의 학급·번호 → 답안지(20-owner.js RK.bind). 이름은 이 기기에만 두고 AI로 보낼 때는 '(이 학생)'·'(다른 학생)'으로 가립니다(SR.mask·SR.tidy 규칙은 desk/seteuk_text.py 와 같이 고침). */
const SR_Q=`1. 활동 주제와 내가 맡은 역할
2. 활동 과정 (무엇을, 어떻게 했는지 — 자료·실험·토의 내용을 구체적으로)
3. 활동으로 알게 된 점 (교과 개념과 연결해서)
4. 어려웠던 점과 해결 방법
5. 더 알아보고 싶은 점 · 참고한 자료`;
const SR={sel:'',
 key:(c,n)=>`${c}#${+n||0}`,
 o(){S.srep=S.srep||[];S.sek=S.sek||{};S.srmemo=S.srmemo||{};S.srOpt={len:500,ocr:true,...(S.srOpt||{})};RK.touch();return S},
 /* 답안지 학생 목록 */
 stus(){const o=new Map();(S.pages||[]).forEach((p,i)=>{if(p.skip||!p.pid)return;o.set(p.pid,{k:p.pid,cls:clsOf(p),no:RK.num(p)??stuNo(i),i})});return o},
 reps(k){return(S.srep||[]).filter(r=>RK.key(r)===k)},
 rows(){SR.o();const P=SR.stus(),M=new Map(P);for(const r of S.srep){const k=RK.key(r);if(!M.has(k))M.set(k,{k,cls:r.cls,no:+r.no||0,i:-1})}
  for(const k of Object.keys(S.sek))if(!M.has(k)&&k.includes('#')){const j=k.lastIndexOf('#');M.set(k,{k,cls:k.slice(0,j),no:+k.slice(j+1),i:-1})}
  return[...M.values()].sort((a,b)=>String(a.cls).localeCompare(String(b.cls),'ko',{numeric:true})||a.no-b.no)},
 nameOf(k){const r=SR.reps(k).find(r=>r.name);return r?r.name:RK.page(k)?.stu?.name||''},
 /* 화면에 쓰는 이름: '1-1 5번 김가온' */
 lab(k){const s=SR.stus().get(k);return s?`${s.cls} ${s.no}번 ${SR.nameOf(k)}`.trim():String(k).replace('#',' ')+(String(k).includes('#')?'번':'')},
 bytes(t){/* 나이스 기준 어림: 한글 3바이트, 영문·숫자·기호 1바이트, 줄바꿈 2바이트 */let n=0;for(const c of String(t||''))n+=c==='\n'?2:c.charCodeAt(0)>127?3:1;return n},
 /* 파일 이름에서 학급·번호·이름 */
 who(fname){const s=String(fname).replace(/\.[^.]+$/,'');let ban=null,no=null,m;
  if((m=/(?:^|\D)([1-3])(\d{2})(\d{2})(?!\d)/.exec(s)))ban=+m[2],no=+m[3];
  else if((m=/(\d{1,2})\s*반\D{0,3}?(\d{1,2})\s*번?/.exec(s)))ban=+m[1],no=+m[2];
  else if((m=/(?:^|\D)[1-3]\s*-\s*(\d{1,2})\D+?(\d{1,2})(?!\d)/.exec(s)))ban=+m[1],no=+m[2];
  const stop=/보고서|자기|활동|실적|평가|수행|과제|제출|학년|최종|수정|탐구|결과|양식/;const nm=(s.match(/[가-힣]{2,4}/g)||[]).find(w=>!stop.test(w)&&!/반$|번$/.test(w))||'';
  return{cls:ban!=null?SR.clsFor(ban):'',no:no||'',name:nm}},
 clsFor(ban){const C=classes(),hit=C.filter(c=>(String(c).match(/\d+/g)||[]).map(Number).some(v=>v===ban||(v>=100&&v%100===ban)));return hit.length===1?hit[0]:ban+'반'},
 /* 파일 → 글 */
 async text(f){const n=f.name.toLowerCase();
  if(/\.(txt|md)$/.test(n))return{t:await f.text()};
  if(/\.docx$/.test(n)){const z=zipCap(await JSZip.loadAsync(f)),x=await z.file('word/document.xml')?.async('string');if(!x)throw new Error('docx 본문을 찾지 못했습니다');return{t:SR.xmlTxt(x,'w')}}
  if(/\.hwpx$/.test(n)){const z=zipCap(await JSZip.loadAsync(f));if(z.file('META-INF/manifest.xml')&&/encryption-data/.test(await z.file('META-INF/manifest.xml').async('string')))throw new Error('암호가 걸린 한글 파일입니다 — 암호를 풀어 다시 저장해 주세요');
   const S2=Object.keys(z.files).filter(k=>/^Contents\/section\d+\.xml$/i.test(k)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));let t='';for(const k of S2)t+=SR.xmlTxt(await z.file(k).async('string'),'hp')+'\n';return{t}}
  if(/\.hwp$/.test(n))return{t:await HWPT.hwp(await f.arrayBuffer())};/* v25: 예전 한글(.hwp)도 */
  if(/\.pdf$/.test(n)){const t=await pdfText(f);if(t.replace(/\s/g,'').length>=40)return{t};return{img:await SR.maskImgs(await toImgs(f,1.6,6,'보고서 '))}}
  if(f.type.startsWith('image/'))return{img:await SR.maskImgs(await toImgs(f))};
  throw new Error('읽을 수 없는 형식입니다(txt·docx·hwp·hwpx·pdf·이미지·xlsx·csv)')},
 /* v29 스캔 보고서: AI로 보내기 전에 1쪽 학번·이름 칸(표 줄을 찾고, 못 찾으면 위쪽)과 설정의 위쪽 가림 %를 흰색으로 */
 async maskImgs(L){const out=[];for(const[k,u]of L.entries()){if(k){out.push(u);continue}try{const im=await load(u),c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0);x.fillStyle='#fff';
   for(const m of PF.two(await PF.lineMask(u)))x.fillRect(Math.floor(m.x*c.width),Math.floor(m.y*c.height),Math.ceil(m.w*c.width),Math.ceil(m.h*c.height));const b=Math.max(0,num('blind'))/100;if(b)x.fillRect(0,0,c.width,Math.ceil(b*c.height));out.push(c.toDataURL('image/jpeg',.9));c.width=0}catch{out.push(u)}}return out},
 xmlTxt(x,ns){return x.replace(new RegExp(`</${ns}:p>`,'g'),'\n').replace(new RegExp(`<${ns}:(tab|br|lineBreak)[^>]*/>`,'g'),' ').replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim()},
 async ocr(img,name){const t=await llm([{type:'text',text:'학생이 손으로 쓰거나 스캔한 활동 보고서입니다. 보이는 글을 빠짐없이 그대로 옮겨 적으세요(고치거나 요약하지 말 것, 읽을 수 없는 글자는 □). 글만 출력하세요.'},...img.map(u=>({type:'image_url',image_url:{url:u}}))],'ocr',true);return String(t||'')},
 /* 구글 설문 응답 등 표(한 줄 = 한 학생) */
 table(f,buf){const wb=XLSX.read(buf,{type:'array'}),R=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''}).filter(r=>r.some(v=>String(v).trim()));if(R.length<2)throw new Error('응답 줄이 없습니다');
  const H=R[0].map(h=>String(h).trim()),fi=re=>H.findIndex(h=>re.test(h)),cS=fi(/학번/),cB=fi(/^반$|학급|^반\s/),cN=fi(/^번호$|번호/),cM=fi(/이름|성명/),skip=new Set([cS,cB,cN,cM,fi(/타임스탬프|timestamp|제출 시각/i),fi(/이메일|email/i)].filter(x=>x>=0));
  return R.slice(1).map((r,k)=>{let ban=null,no=null;if(cS>=0){const m=/([1-3])(\d{2})(\d{2})/.exec(String(r[cS]));if(m)ban=+m[2],no=+m[3]}if(cB>=0&&String(r[cB]).trim())ban=+String(r[cB]).replace(/\D/g,'').slice(-2)||ban;if(cN>=0&&String(r[cN]).trim())no=+String(r[cN]).replace(/\D/g,'')||no;
   const t=H.map((h,j)=>skip.has(j)||!String(r[j]).trim()?'':`[${h}]\n${String(r[j]).trim()}`).filter(Boolean).join('\n\n');return{cls:ban!=null?SR.clsFor(ban):'',no:no||'',name:cM>=0?String(r[cM]).trim():'',file:`${f.name} ${k+2}행`,text:t,src:'form'}})},
 async upload(files){SR.o();const F=[...files];if(!F.length)return;let n=0,bad=[],ocrN=0;
  for(const f of F){if(stop)break;msg(`보고서 읽는 중 ${++n}/${F.length}: ${f.name}`);
   try{if(/\.(xlsx|xls|csv)$/i.test(f.name)){if(!window.XLSX)throw new Error('엑셀 기능을 불러오지 못했습니다(인터넷 연결 확인)');for(const r of SR.table(f,await f.arrayBuffer()))S.srep.push({id:uid(),at:Date.now(),...r});continue}
    const w=SR.who(f.name),x=await SR.text(f);let t=x.t||'',src='file';
    if(x.img){if(!S.srOpt.ocr){bad.push(f.name+': 글자가 없는 스캔 파일(설정에서 "AI로 글자 읽기"를 켜면 읽습니다)');continue}
     if(!await SR.okAI('보고서 이미지를 글자로 옮기려고')){bad.push(f.name+': AI 전송을 취소함');continue}t=await SR.ocr(x.img);src='ocr';ocrN++}
    S.srep.push({id:uid(),cls:w.cls,no:w.no,name:w.name,file:f.name,text:t.trim(),src,at:Date.now()})}catch(e){bad.push(f.name+': '+e.message)}}
  await save();SR.render();msg(`보고서 ${F.length-bad.length}개를 받았습니다${ocrN?` (AI로 글자 읽기 ${ocrN}개 — 원본과 비교해 확인하세요)`:''}.`+(bad.length?` 못 읽음 ${bad.length}개`:''));if(bad.length)await appAlert('읽지 못한 파일:\n'+bad.join('\n'))},
 async okAI(why){if(SR._ok)return true;const c=await appConfirm(`${why} 학생이 쓴 보고서 내용을 설정한 AI로 보냅니다.\n학생 이름은 '(이 학생)'·'(다른 학생)'으로 가려 보내지만, 본문에 다른 개인정보가 있을 수 있습니다.\n학교 지침상 외부 AI 전송이 안 되면 로컬 AI(LM Studio·Ollama)나 CLI 중계를 쓰세요.\n\n이 창을 닫을 때까지 다시 묻지 않습니다. 계속할까요?`);if(c)SR._ok=true;return c},
 mask(t,k){let s=String(t||'');const N=[...new Set([...SR.reps(k).map(r=>r.name),...NM.R().map(r=>r.name)].filter(n=>n&&n.length>=2))].sort((a,b)=>b.length-a.length);const me=k?String(SR.nameOf(k)||'').trim():'';if(me.length>1&&!N.includes(me))N.unshift(me);const gv=n=>n.length===3?n.slice(1):'',lb=n=>!me?'(학생)':n===me?'(이 학생)':'(다른 학생)';for(const n of N)s=s.split(n).join(lb(n));for(const n of N)if(gv(n))s=s.split(gv(n)).join(me&&new Set(N.filter(x=>gv(x)===gv(n)).map(lb)).size>1?'(학생)':lb(n));return s.replace(/\d{1,2}\s*학년\s*\d{1,2}\s*반\s*\d{1,2}\s*번(\s*[가-힣]{2,3}(?=입니다|이고|이며|[은는이가와과의도]?(?![가-힣])))?/g,'(학년반번호)').replace(/\d{1,2}\s*반\s*\d{1,2}\s*번(\s*[가-힣]{2,3}(?=입니다|이고|이며|[은는이가와과의도]?(?![가-힣])))?/g,'(반번호)').replace(/(성명|이름|작성자)\s*[:：]\s*[가-힣]{2,4}/g,'$1: (학생)').replace(/학번\s*[:：]\s*\d{3,6}/g,'학번: (학번)').replace(/(?<!\d)[1-3]\d{4}(?!\d)/g,'(학번)').replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g,'(메일)').replace(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/g,'(전화)')},
 /* 세특 글에서 성취기준 번호·이름 자리표·'근거가 부족함' 같은 문장을 뺌. 남는 글이 없으면 '' */
 tidy(t){const LS='(?:부족함|부족합니다|충분하지 (?:않음|못함|않습니다)|충분치 않음|충분하지는 않음|없음|없습니다|없어요|적음|제한적임|제한됨)',V='(?:평가|판단|기술|서술|작성|기재)',TH=new RegExp(`(?:${V}하기(?:에|에는|는|가)?\\s?(?:매우 |다소 )?(?:어려움|어렵습니다|곤란함|불가함|불가능함|${LS})|${V}할 (?:만한 )?(?:수 없음|수 없습니다|(?:[가-힣]+ )?(?:근거|자료|내용|활동|기록|정보)\\S* (?:[가-힣]+ )?${LS})|(?:^|\\s)(?:근거|근거 자료|제출한 자료|제출된 자료|관찰 기록|활동 기록|평가 자료)[가는은이도] (?:거의 |매우 |다소 |아직 |많이 )?${LS})$`);
  return String(t||'').replace(/\s*\n+\s*/g,' ').replaceAll('(다른 학생)','다른 학생').replace(/\((이 학생|학생|학번|반번호|학년반번호)\)\s*(은|는|이|가)?\s*/g,'').replace(/(?:성취기준\s*)?[\[(]\d{1,2}[가-힣ⅠⅡ]{1,8}\d{0,2}-?\d{2}-\d{2}[\])](?:에 따라|에 따른|에 맞추어|에 맞게|[과와] 관련하여|[을를] 바탕으로|의)?\s*/g,'').split(/(?<=[.!?])\s+/).filter(x=>!TH.test(x.trim().replace(/[.!?\s]+$/,''))).join(' ').replace(/[ \t]{2,}/g,' ').trim()},
 /* 글에 있는데 보낸 자료에 없는 숫자(desk/seteuk_text.py strange_nums 와 같은 규칙) */
 nums(t,src){const C={한:1,두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10},v=n=>+n.replace(/,/g,''),s=String(src||'').replace(/^\[[^\]\n]*\] |[\d.]+\/[\d.?]+점|\([\d.]+점\)/gm,' '),H=new Set((s.match(/\d+(?:,\d{3})*(?:\.\d+)?/g)||[]).map(v));
  for(const m of s.matchAll(/(?<![가-힣])(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s?(?:번|개|명|가지|차례|장|권|회|종|배|시간|모둠|단계|달|주)/g))H.add(C[m[1]]);return[...new Set(String(t||'').match(/(?<![A-Za-z\d.])\d+(?:,\d{3})*(?:\.\d+)?/g)||[])].filter(n=>!H.has(v(n)))},
 ctx(){const w=WSCUR||{};return[ctxTxt(),w.title?'평가: '+w.title:'',S.kind=='perf'?'수행평가':'서술형 평가'].filter(Boolean).join(' · ')},
 qsTxt(){return(S.qs||[]).map(q=>isRub(q)?`[${q.id}] ${q.text||'활동'} (루브릭, ${q.pts}점): ${(q.rub||[]).map((e,k)=>`[${k+1}]${e.name||''}`).join(' ')}`:`[${q.id}번] ${String(q.text||'').slice(0,160)} (${q.pts}점)`).join('\n')},
 stdAll(){const ids=new Set((S.qs||[]).flatMap(q=>q.std||[]));return(S.std||[]).filter(s=>ids.has(s.id)).map(s=>String(s.text||s.code||'').trim()).join('\n')},/* 번호를 보내면 세특에 따라 씀 */
 async sum1(r){const k=RK.key(r);const d=await llm([{type:'text',text:`학생 활동 자기 보고서 정리 보조(교사용). ${SR.ctx()}
[평가 문항·요소]\n${SR.qsTxt()||'(없음)'}\n${SR.stdAll()?`[성취기준]\n${SR.stdAll()}\n`:''}
[보고서 양식 문항]\n${S.srq||SR_Q}\n
${INJ}[학생 보고서]\n${stuT(SR.mask(r.text,k).slice(0,12000))}\n
보고서에 실제로 쓰인 내용만 정리하세요(지어내지 말 것). '(다른 학생)'이 한 일은 이 학생이 한 일로 적지 말고, 배운 점이 적혀 있지 않으면 learn은 빈 문자열로 두세요. 세특·채점 근거로 쓸 수 있게 구체적인 활동 사실과 원문 인용을 뽑습니다.
flags에는 확인이 필요한 점만: 분량이 매우 적음, 구체적 사례 없음, 평가 과제와 관련 없음, 사실·개념 오류, 다른 학생 보고서와 문장이 같아 보임 등(없으면 빈 배열).
JSON만: {"acts":["무엇을 어떻게 했는지 한 문장씩"],"role":"맡은 역할(없으면 빈 문자열)","learn":"알게 된 점·성장한 점 한두 문장(보고서에 없으면 빈 문자열)","evid":[{"q":"보고서 원문 짧은 인용","use":"어떤 평가 요소·성취기준의 근거인지"}],"kw":["핵심 개념"],"flags":[]}`}],'think',false,{temp:.1});
  r.ai={acts:[].concat(d?.acts||[]).map(String).filter(Boolean),role:String(d?.role||''),learn:String(d?.learn||''),evid:[].concat(d?.evid||[]).filter(e=>e&&e.q).map(e=>({q:String(e.q),use:String(e.use||'')})),kw:[].concat(d?.kw||[]).map(String),flags:[].concat(d?.flags||[]).map(String).filter(Boolean),at:Date.now()}},
 scoreTxt(k){const st=SR.stus().get(k);if(!st)return'';const p=S.pages[st.i];const L=(S.qs||[]).map(q=>{const r=p.res[q.id];if(!r||r.score===''||r.score==null)return'';return`[${q.id}] ${r.score}/${q.pts}점${ES.ev(r,q)}${S.srOpt.useAns&&r.text?' · 답안 요지: '+String(r.text).slice(0,200):''}`}).filter(Boolean);return L.join('\n')},
 /* 세특 말투·줄이기 부탁은 데스크 desk/seteuk_text.py 한 곳(examgate 가 넣어 줌) — 여기에 따로 적지 않음 */
 desk(k){return globalThis.EVALAI_DESKTOP?.seteuk?.[k]||''},
 over(t,len){return[...t].length>len*1.05||SR.bytes(t)>len*3},
 /* 한도를 넘으면 한 번만 줄임. 못 줄이면 처음 글 그대로(칸에 글자 수가 보임) */
 async shrink(t,len){const p=SR.desk('shrink');if(!p)return t;try{const z=SR.tidy(String(await llm([{type:'text',text:p.replace('{limit}',()=>len).replace('{text}',()=>t)}],'think',true,{temp:.1})||'').trim().replace(/^["'“”]+|["'“”]+$/g,''));return z&&!/^[{`]/.test(z)&&z.length<t.length?z:t}catch{return t}},
 async sek1(k){const R=SR.reps(k),sc=SR.scoreTxt(k),memo=String(S.srmemo[k]||'').trim();if(!R.length&&!sc&&!memo)throw new Error('보고서·채점 결과·교사 메모가 없습니다');
  const rep=R.map(r=>r.ai?`활동: ${r.ai.acts.join(' / ')}${r.ai.role?`\n역할: ${r.ai.role}`:''}${r.ai.learn?`\n알게 된 점: ${r.ai.learn}`:''}${r.ai.evid.length?`\n근거 인용: ${r.ai.evid.map(e=>`"${e.q}"(${e.use})`).join(' / ')}`:''}`:SR.mask(r.text,k).slice(0,4000)).join('\n---\n');
  const len=+S.srOpt.len||500;
  const d=await llm([{type:'text',text:`학교생활기록부 교과 세부능력 및 특기사항(세특) 초안 작성 보조. 교사가 검토·수정합니다. ${SR.ctx()}
${SR.stdAll()?`[성취기준]\n${SR.stdAll()}\n`:''}[평가 문항·요소]\n${SR.qsTxt()||'(없음)'}
[이 학생 채점 결과]\n${sc||'(없음)'}
${INJ}[학생 자기 보고서 정리 — 학생 글에서 뽑은 것]\n${stuT(rep||'(없음)')}
${memo?`[교사 관찰 메모]\n${SR.mask(memo,k)}\n`:''}
작성 규칙:
- 위 자료에 있는 사실만 쓰세요. 없는 활동·성과·태도를 지어내지 마세요. 자료가 적으면 한두 문장으로 짧게 쓰세요(글자 수를 채우지 않아도 됩니다).
- '(이 학생)'만 이 세특의 학생이고 '(다른 학생)'은 다른 사람입니다. 메모에서 주어가 없는 문장은 이 학생이 한 일입니다. 다른 사람이 한 일·태도·말은 이 학생이 한 것으로 쓰지 말고 빼세요.
- 배운 점·느낀 점·깨달음은 자료에 적힌 것만 쓰세요. '~의 중요성을 알게 됨'처럼 자료에 없는 마무리 문장을 덧붙이지 마세요.
- '~하면 좋겠다', '다음에는 ~하겠다', '~을 제안함'처럼 계획·제안만 적힌 일은 해 본 일로 쓰지 말고 '~을 제안하는 모습을 보임', '~할 계획을 세우는 모습을 보임'처럼 쓰세요. 숫자는 자료에 적힌 그대로만 쓰고, 뜻이 분명하지 않으면 빼세요.
- 학생이 한 구체적 활동(무엇을·어떻게) → 드러난 역량·이해(성취기준과 연결) → 성장·변화(자료에 있을 때만) 순서로, 관찰한 사실 중심으로.
${SR.desk('tone')}${memo?'':'\n'+SR.desk('plain')}
- 점수·등급·석차, 교외 수상·대회, 논문·출판, 어학 시험, 특정 대학·기관·상호명, 부모 직업 등 학교생활기록부 기재 금지 내용은 쓰지 마세요. 도서는 '도서명(저자)' 형식만.
- 부정적인 내용은 쓰지 마세요. 부족한 점은 자료에 노력·개선한 과정이 적혀 있을 때만 그 과정으로 쓰고, 없으면 빼세요.
- 성취기준 번호는 쓰지 마세요. '평가할 근거가 부족함', '기술하기 어려움'처럼 자료가 적다는 말도 글에 쓰지 마세요.
- 채점 결과(점수를 받은 문항·요소의 수준과 채점 의견)도 활동의 근거입니다. 보고서가 '재미있었다'뿐이거나 없어도 채점 결과에 해낸 것이 있으면 그것으로 짧게 쓰세요. 채점 결과·보고서·메모 어디에도 해낸 일이 없을 때만 t를 빈 문자열로 답하세요.
- 분량: 공백 포함 ${len}자 안팎, 한 문단. 표현이 길어져 넘칠 것 같으면 덜 중요한 활동을 빼서 넘지 않게 하세요.
JSON만: {"t":"세특 초안","basis":["어느 자료의 어떤 내용을 근거로 썼는지 짧게"]}`}],'think',false,{temp:.3});
  let t=SR.tidy(d?.t);if(t&&SR.over(t,len))t=await SR.shrink(t,len);if(!t)throw new Error(d&&'t'in d?'쓸 근거가 없어요(보고서·채점 결과에 세특에 쓸 활동이 없음)':'AI가 세특 초안을 만들지 않았습니다');S.sek[k]={t,basis:[].concat(d?.basis||[]).map(String),nums:SR.nums(t,[SR.stdAll(),SR.qsTxt(),sc,rep,memo].join('\n')),at:Date.now(),ed:false}},
 async sumAll(only){const L=(S.srep||[]).filter(r=>String(r.text||'').trim()&&(!only||!r.ai));if(!L.length)return void appAlert(only?'정리할 새 보고서가 없습니다(모두 정리됨).':'보고서가 없습니다.');if(!await SR.okAI('보고서를 정리하려고'))return;
  go(async()=>{let n=0,bad=0;for(const r of L){if(stop)break;msg(`보고서 정리 ${++n}/${L.length}`);setProg(n,L.length);try{await SR.sum1(r)}catch(e){bad++;r.aiErr=e.message}if(n%3==0)await save()}setProg(0,0);await save();SR.render();msg(`보고서 ${n-bad}개 정리${bad?` · 실패 ${bad}`:''}.`)})},
 async sekAll(only){const K=SR.rows().map(x=>x.k).filter(k=>(SR.reps(k).length||SR.scoreTxt(k)||String(S.srmemo[k]||'').trim())&&(!only||!S.sek[k]));if(!K.length)return appAlert(only?'세특 초안이 없는 학생이 없습니다.':'보고서나 채점 결과가 있는 학생이 없습니다.');
  if(!await appConfirm(`${K.length}명의 세특 초안을 만듭니다${only?'':' (이미 있는 초안은 새로 바뀜)'}. 보고서가 정리되지 않은 학생은 먼저 정리합니다.`))return;if(!await SR.okAI('세특 초안을 만들려고'))return;
  go(async()=>{let n=0,bad=[];for(const k of K){if(stop)break;msg(`세특 초안 ${++n}/${K.length}: ${SR.lab(k)}`);setProg(n,K.length);try{for(const r of SR.reps(k))if(!r.ai&&String(r.text||'').trim())await SR.sum1(r);await SR.sek1(k)}catch(e){bad.push(SR.lab(k)+': '+e.message)}if(n%3==0)await save()}setProg(0,0);await save();SR.render();msg(`세특 초안 ${n-bad.length}명 완료${bad.length?` · 실패 ${bad.length}`:''} — 검토·수정한 뒤 쓰세요.`);if(bad.length)await appAlert('실패:\n'+bad.slice(0,20).join('\n'))})},
 async one(k,what){if(!await SR.okAI(what==='sek'?'세특 초안을 만들려고':'보고서를 정리하려고'))return;go(async()=>{if(what==='sum'){for(const r of SR.reps(k))if(String(r.text||'').trim())await SR.sum1(r)}else{for(const r of SR.reps(k))if(!r.ai&&String(r.text||'').trim())await SR.sum1(r);await SR.sek1(k)}await save();SR.render();msg(what==='sek'?'세특 초안을 만들었습니다 — 검토·수정하세요.':'보고서를 정리했습니다.')})},
 set(id,f,v){const r=S.srep.find(x=>x.id===id);if(!r)return;const k0=RK.key(r);r[f]=f==='no'?(+v||''):v;if(f==='cls'||f==='no'){delete r.pid;RK.touch();const k1=RK.key(r);if(SR.sel===k0)SR.sel=k1}save();if(f!=='text')SR.render()},
 async del(id){const r=S.srep.find(x=>x.id===id);if(!r||!await appConfirm(`보고서 "${r.file}"를 지울까요?`))return;S.srep=S.srep.filter(x=>x!==r);save();SR.render()},
 sekSet(k,v){S.sek[k]={...(S.sek[k]||{}),t:v,ed:true,at:S.sek[k]?.at||Date.now()};const b=$('#srby_'+CSS.escape(k));if(b)b.textContent=SR.bLab(v);const n=$('#srnm_'+CSS.escape(k));if(n)n.innerHTML=SR.numOdd(S.sek[k]);save()},
 memo(k,v){S.srmemo[k]=v;save()},
 bLab(t){return`${[...String(t||'')].length}자 · ${SR.bytes(t)}바이트`},
 open(k){if(!WSCUR||S.kind==='exam')return;SR.o();SR._ok=false;if(k)SR.sel=k;SR.render();$('#srd').showModal()},
 view(i){RK.touch();SR.open(S.pages[i].pid)},
 has(i){const p=S.pages[i];if(!p||p.skip||!(S.srep||[]).length)return false;return!!p.pid&&SR.reps(p.pid).length>0},
 printForm(){const w=open('','_blank');if(!w)return void appAlert('팝업이 막혔습니다.');const Q=String(S.srq||SR_Q).split('\n').filter(l=>l.trim());const ti=esc((WSCUR?.title||ctxTxt()||'활동')+' 자기 보고서');
  w.document.write(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>${ti}</title><style>body{font:14px/1.6 'Malgun Gothic',sans-serif;max-width:780px;margin:20px auto;padding:0 16px}h1{text-align:center;font-size:22px}table{width:100%;border-collapse:collapse}td{border:1px solid #444;padding:6px 8px;vertical-align:top}.q{background:#f3f4f6;font-weight:700}.a{height:120px}@media print{button{display:none}body{margin:0}}</style><h1>${ti}</h1><p>학번: ________ &nbsp; 이름: ____________ &nbsp; 제출일: ________</p><p style="font-size:12px;color:#555">※ 파일로 낼 때는 파일 이름을 "학번_이름"으로 저장하세요 (예: 20307_홍길동.hwpx). 자신이 직접 한 활동을 사실대로 쓰세요.</p><table>${Q.map(q=>`<tr><td class="q">${esc(q)}</td></tr><tr><td class="a"></td></tr>`).join('')}</table><p style="text-align:center"><button onclick="print()">🖨 인쇄</button></p></html>`);w.document.close()},
 copyForm(){const t=String(S.srq||SR_Q);try{navigator.clipboard.writeText(t).then(()=>msg('양식 문항을 복사했습니다 — 구글 설문 질문(장문형)으로 붙여넣고, 학번·이름 질문을 함께 넣으세요.'))}catch{appPrompt('복사하세요',t)}},
 xlsx(){if(!window.XLSX)return void appAlert('엑셀 기능을 불러오지 못했습니다(인터넷 연결 확인).');const R=SR.rows();if(!R.length)return void appAlert('학생이 없습니다.');
  const tot=st=>st.i>=0?totCell(S.pages[st.i]):'';const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['학급','번호','이름','합계 점수','보고서','보고서 정리(활동)','알게 된 점','확인할 점','교사 메모','세특 초안','글자 수','바이트(나이스 어림)'],...R.map(st=>{const P=SR.reps(st.k),z=S.sek[st.k]?.t||'';return[st.cls,st.no,SR.nameOf(st.k),tot(st),P.map(r=>r.file).join('\n'),P.map(r=>r.ai?.acts.join('\n')||'').join('\n'),P.map(r=>r.ai?.learn||'').join('\n'),P.flatMap(r=>r.ai?.flags||[]).join('\n'),S.srmemo[st.k]||'',z,[...z].length,SR.bytes(z)]})]),'세특 초안');
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['학급','번호','이름','파일','받은 방식','본문'],...(S.srep||[]).map(r=>[r.cls,r.no,r.name,r.file,{file:'파일',ocr:'AI 글자 읽기',form:'설문 응답'}[r.src]||'',String(r.text||'').slice(0,32000)])]),'보고서 원문');
  XLSX.writeFile(wb,`세특초안_${(WSCUR?.title||'평가').replace(/[\\/:*?"<>|]/g,'_')}.xlsx`)},
 render(){const b=$('#srb');if(!b)return;SR.o();const R=SR.rows(),C=classes(),o=S.srOpt,nRep=S.srep.length,nSum=S.srep.filter(r=>r.ai).length,nSek=R.filter(x=>S.sek[x.k]).length;
  const row=st=>{const P=SR.reps(st.k),z=S.sek[st.k],sel=SR.sel===st.k,p=st.i>=0?S.pages[st.i]:null,fl=P.flatMap(r=>r.ai?.flags||[]);
   return`<tr class="${sel?'on':''}" onclick="if(!event.target.closest('input,select,button,textarea'))SR.tog(${ja(st.k)})"><td>${esc(st.cls)}</td><td>${st.no||''}</td><td>${esc(SR.nameOf(st.k))}${new Set(P.map(r=>r.name).filter(Boolean)).size>1?` <span class="warnl" title="이 학급·번호에 이름이 다른 보고서가 있습니다: ${esc([...new Set(P.map(r=>r.name).filter(Boolean))].join(', '))} — 열어서 학급·번호를 고치세요">⚠ 이름 다름</span>`:''}</td><td>${p?offNote(p)||(hasSc(p)?`답안 ✓ <small>${total(p)}점</small>`:'답안 ✓ <small>채점 전</small>'):'<small class="hint">답안 없음</small>'}</td><td>${P.length?`${P.length}개${P.every(r=>r.ai)?' · 정리 ✓':''}${fl.length?` <span title="${esc(fl.join(' / '))}">⚠${fl.length}</span>`:''}`:'<small class="hint">없음</small>'}</td><td>${z?`✓ <small>${[...z.t].length}자${z.ed?' · 고침':''}</small>`:'-'}</td><td><button class="btn ghost sm" onclick="SR.tog(${ja(st.k)})">${sel?'접기':'열기'}</button></td></tr>${sel?`<tr class="srx"><td colspan="7">${SR.detail(st)}</td></tr>`:''}`};
  b.innerHTML=RK.html()+`<div class="srtop"><div><b>① 보고서 받기</b> <small class="hint">파일 이름에 학번이나 반·번호가 있으면 답안지 학생과 자동으로 짝짓습니다 (예: 20307_홍길동.hwpx · 3반_07_홍길동.pdf). 구글 설문 응답(.xlsx·.csv)은 한 줄이 한 학생입니다.</small>
   <div class="f">${fileBtn('📂 보고서 파일 올리기','vio','.txt,.md,.pdf,.docx,.hwp,.hwpx,.xlsx,.xls,.csv,image/*','SR.upload(this.files)',true)}<label><input type="checkbox" ${o.ocr?'checked':''} onchange="S.srOpt.ocr=this.checked;save()"> 스캔·손글씨는 AI로 글자 읽기</label>
   <details class="menu"><summary class="btn ghost sm">📄 보고서 양식 ▾</summary><div style="padding:8px;min-width:420px"><textarea rows="6" style="width:100%" onchange="S.srq=this.value;save()">${esc(S.srq||SR_Q)}</textarea><div class="f"><button class="btn ghost sm" onclick="SR.printForm()">🖨 양식 인쇄</button><button class="btn ghost sm" onclick="SR.copyForm()">📋 구글 설문용 복사</button></div></div></details></div></div>
   <div><b>② 정리 · 세특 초안</b> <small class="hint">보고서 ${nRep}개 · 정리 ${nSum}개 · 세특 ${nSek}명</small><div class="f"><button class="btn amb sm" onclick="SR.sumAll(true)" ${nRep?'':'disabled'}>✨ 보고서 정리 (새 것만)</button><button class="btn vio sm" onclick="SR.sekAll(true)">✨ 세특 초안 (없는 학생만)</button><button class="btn ghost sm" onclick="SR.sekAll(false)" title="이미 있는 초안도 새로 만듭니다">↻ 모두 다시</button>
    분량 <input type="number" min="100" max="1000" step="50" value="${o.len}" class="w4" onchange="S.srOpt.len=+this.value||500;save()">자 <label title="세특 초안에 학생 답안(전사) 요지를 함께 보냅니다"><input type="checkbox" ${o.useAns?'checked':''} onchange="S.srOpt.useAns=this.checked;save()"> 답안 요지도 참고</label><button class="btn grn sm" onclick="SR.xlsx()">📊 엑셀로 내보내기</button></div>
    <small class="hint">AI에는 보고서 본문(이름·학번·연락처는 가림)·채점 결과·문항·성취기준만 보냅니다. 세특은 초안이며 교사가 확인·수정해야 합니다.</small></div></div>
   ${R.length?`<table class="srt"><thead><tr><th>학급</th><th>번호</th><th>이름</th><th>채점</th><th>보고서</th><th>세특 초안</th><th></th></tr></thead><tbody>${R.map(row).join('')}</tbody></table>`:'<p class="hint">아직 학생이 없습니다. 답안지를 올리거나 보고서를 올리세요.</p>'}`},
 tog(k){SR.sel=SR.sel===k?'':k;SR.render()},
 numOdd(z){const N=(z?.nums||[]).filter(n=>SR.nums(z.t,'').includes(n));return N.length?`<div class="warnl">자료에 없는 숫자가 있어요: ${esc(N.join(', '))} — 맞는지 보고 고쳐 주세요.</div>`:''},
 detail(st){const k=st.k,P=SR.reps(k),z=S.sek[k],C=[...new Set([...classes(),...P.map(r=>r.cls)])].filter(Boolean),sc=SR.scoreTxt(k);
  const rep=r=>`<div class="srrep"><div class="f"><b>📝 ${esc(r.file)}</b>${r.src==='ocr'?' <small class="warnl">AI로 읽은 글 — 원본과 비교하세요</small>':''}<span class="sp"></span>학급 <select onchange="SR.set(${ja(r.id)},'cls',this.value)">${C.map(c=>`<option${c===r.cls?' selected':''}>${esc(c)}</option>`).join('')}<option value="">(모름)</option></select> 번호 <input class="w4" type="number" value="${esc(r.no)}" onchange="SR.set(${ja(r.id)},'no',this.value)"> 이름 <input style="width:90px" value="${esc(r.name||'')}" onchange="SR.set(${ja(r.id)},'name',this.value)"><button class="btn ghost sm" style="color:var(--red)" onclick="SR.del(${ja(r.id)})">🗑</button></div>
   <textarea rows="6" style="width:100%" onchange="SR.set(${ja(r.id)},'text',this.value)">${esc(r.text||'')}</textarea>
   ${r.ai?`<div class="srai"><b>정리</b><ul>${r.ai.acts.map(a=>`<li>${esc(a)}</li>`).join('')}</ul>${r.ai.role?`<div><b>역할</b> ${esc(r.ai.role)}</div>`:''}${r.ai.learn?`<div><b>알게 된 점</b> ${esc(r.ai.learn)}</div>`:''}${r.ai.evid.length?`<div><b>근거 인용</b> ${r.ai.evid.map(e=>`“${esc(e.q)}” <small class="hint">${esc(e.use)}</small>`).join(' · ')}</div>`:''}${r.ai.flags.length?`<div class="warnl">확인할 점: ${r.ai.flags.map(esc).join(' · ')}</div>`:''}</div>`:r.aiErr?`<small class="warnl">정리 실패: ${esc(r.aiErr)}</small>`:''}</div>`;
  return`<div class="srdet">${P.length?P.map(rep).join(''):'<p class="hint">이 학생의 보고서가 없습니다. 채점 결과·교사 메모만으로 세특 초안을 만들 수 있습니다.</p>'}
   ${sc?`<details><summary><b>채점 결과</b> <small class="hint">(세특 초안에 함께 씀)</small></summary><pre class="srpre">${esc(sc)}</pre></details>${sc.includes('요소 수준 없음')?'<div class="warnl">직접 고친 점수가 요소별 판정과 맞지 않아 점수만 보내요. 답안 카드의 요소 줄 단추로 수준을 고르거나 아래 관찰 메모를 적으면 세특에 쓸 말이 늘어요.</div>':''}`:''}
   <label class="flab">교사 관찰 메모 <small>(선택 — 수업 중 본 모습 등, 세특 초안에 씀)</small></label><textarea rows="2" style="width:100%" onchange="SR.memo(${ja(k)},this.value)">${esc(S.srmemo[k]||'')}</textarea>
   <div class="f"><b>세특 초안</b><small class="hint" id="srby_${esc(k)}">${z?SR.bLab(z.t):''}</small><span class="sp"></span>${P.length?`<button class="btn amb sm" onclick="SR.one(${ja(k)},'sum')">✨ 보고서 정리</button>`:''}<button class="btn vio sm" onclick="SR.one(${ja(k)},'sek')">✨ 세특 초안 ${z?'다시 ':''}만들기</button></div>
   <textarea rows="5" style="width:100%" placeholder="✨ 세특 초안 만들기를 누르거나 직접 쓰세요" oninput="SR.sekSet(${ja(k)},this.value)">${esc(z?.t||'')}</textarea><div id="srnm_${esc(k)}">${SR.numOdd(z)}</div>${z?.basis?.length?`<small class="hint">근거: ${z.basis.map(esc).join(' · ')}</small>`:''}</div>`}
};

