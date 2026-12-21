/* 🎯 전사 정확도 시험 (2026-12-11 01-core 에서 옮겨 넓힘, 선생님 "문맥 추론 없이 한것과 문맥을 추론한 다음 한것을 비교")
   - 정답 전사(선생님이 직접 타이핑)와 모델별 전사를 견줘 글자 오류율·(?) 수·걸린 시간을 표로.
   - 조건: 문맥 없음(문제 글 없이) / 문맥 있음(실제 전사처럼 문제 글을 '참고'로 붙임). 같은 조건을 1~5번 되풀이.
   - 심은 오답: 선생님이 일부러 틀리게 쓴 낱말(예: 산소>수소)이 정답 쪽으로 바뀐 수 = 과잉 교정.
   - 묶음 비교: 본 전사 하나 + 대조 여러 개를 골라, 대조와 다른 낱말(또는 (?)·□)만 선생님이 본다고 할 때
     잡은 오류·놓친 오류·헛 경보·볼 낱말 수를 셈 → '같은 모델 5번' 과 '서로 다른 판독자 3개' 를 견줄 수 있음.
   실제 전사·채점 방식은 바꾸지 않음(이 창 안에서만 AI 를 부름). */
const OT={imgs:[],rows:[],main:null,cross:new Set(),
 CTX_HEAD:'[문제 — 어느 문항인지 알려 주는 참고일 뿐, 이 내용에 맞춰 글자를 읽지 마세요] ',
 CN:{blind:'문맥 없음',ctx:'문맥 있음'},

 /* ---- 계산(화면 없이 시험함: tests/exam-ocrtest.test.cjs) ---- */
 norm(t){return String(t||'').replace(/\(\?\)|□/g,'').replace(/[^\p{L}\p{N}]/gu,'')},
 toks(t){return String(t||'').split(/\s+/).filter(Boolean)},
 key(w){return String(w).replace(/\(\?\)|□/g,'').replace(/[^\p{L}\p{N}]/gu,'')},
 lev(a,b){let p=Array.from({length:b.length+1},(_,j)=>j);for(let i=1;i<=a.length;i++){const c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]!==b[j-1]?1:0));p=c}return p[b.length]},
 cer(ref,t){const R=OT.norm(ref);return R.length?OT.lev(R,OT.norm(t))/R.length:0},
 /* a 의 낱말 가운데 b 와 맞지 않는 낱말 번호(LCS 로 맞춤, 뜻 없는 낱말은 셈에서 뺌) */
 bad(a,b){const A=OT.toks(a),ka=A.map(OT.key),kb=OT.toks(b).map(OT.key),n=ka.length,m=kb.length,out=new Set();
  if(!n)return out;if(!m||n*m>4e6){ka.forEach((k,i)=>k&&out.add(i));return out}
  const L=Array.from({length:n+1},()=>new Uint16Array(m+1));
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=ka[i]===kb[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  let i=0,j=0;while(i<n&&j<m){if(ka[i]===kb[j]){i++;j++}else if(L[i+1][j]>=L[i][j+1]){if(ka[i])out.add(i);i++}else j++}
  while(i<n){if(ka[i])out.add(i);i++}return out},
 /* 다른 곳 목록 [[a 낱말들, b 낱말들]] — 표에 보이는 용도 */
 diffs(a,b){const A=OT.toks(a),B=OT.toks(b),ka=A.map(OT.key),kb=B.map(OT.key),n=A.length,m=B.length,d=[];if(!n||!m||n*m>4e6)return d;
  const L=Array.from({length:n+1},()=>new Uint16Array(m+1));
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=ka[i]===kb[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  let i=0,j=0,ra=[],rb=[];const flush=()=>{const x=ra.join(' '),y=rb.join(' ');if((x||y)&&OT.key(x)!==OT.key(y))d.push([x,y]);ra=[];rb=[]};
  while(i<n&&j<m){if(ka[i]===kb[j]){flush();i++;j++}else if(L[i+1][j]>=L[i][j+1])ra.push(A[i++]);else rb.push(B[j++])}
  while(i<n)ra.push(A[i++]);while(j<m)rb.push(B[j++]);flush();return d},
 /* 심은 오답 줄 "산소>수소"(학생이 쓴 낱말 > 문맥상 정답) → [[쓴 낱말, 정답]] */
 pairs(t){return String(t||'').split(/\n+/).map(l=>/^\s*(.+?)\s*(?:->|→|>)\s*(.+?)\s*$/.exec(l)).filter(Boolean).map(m=>[OT.norm(m[1]),OT.norm(m[2])]).filter(([w,c])=>w&&c&&w!==c)},
 count(s,w){if(!w)return 0;let n=0,i=0;while((i=s.indexOf(w,i))>=0){n++;i+=w.length}return n},
 /* 심은 오답 가운데 정답 쪽으로 바뀐 수: 정답 전사에 쓴 낱말 n번 → 전사에서 쓴 낱말이 줄고 정답 낱말이 는 만큼 */
 planted(ref,t,P){const R=OT.norm(ref),T=OT.norm(t);let n=0,x=0;
  for(const[w,c]of P){const k=OT.count(R,w);if(!k)continue;n+=k;
   const lost=Math.max(0,k-OT.count(T,w)),gain=Math.max(0,OT.count(T,c)-OT.count(R,c));x+=Math.min(lost,gain)}
  return{n,x}},
 /* 묶음: 본 전사 main 과 대조 전사들 others. 대조와 다른 낱말·(?)·□ 낱말 = 선생님이 볼 낱말 */
 evalSet(ref,main,others){const A=OT.toks(main),flag=new Set();
  A.forEach((w,i)=>{if(/\(\?\)|□/.test(w))flag.add(i)});
  for(const o of others)for(const i of OT.bad(main,o))flag.add(i);
  const wrong=OT.bad(main,ref),words=A.filter(w=>OT.key(w)).length;let hit=0;for(const i of wrong)if(flag.has(i))hit++;
  return{words,wrong:wrong.size,hit,miss:wrong.size-hit,fa:flag.size-hit,look:flag.size}},
 prompt(ctx){return`한국 학생 손글씨 답안 전사 정확도 시험입니다. 채점하지 말고 전사만 하세요.\n${ctx?OT.CTX_HEAD+ctx+'\n':''}${OCRLIT}인쇄된 글자는 빼고 손글씨만 쪽 순서대로 쓰세요. 확실하지 않은 글자는 바로 뒤에 (?)를 붙이세요. JSON만: {"text":"전사"}`},

 /* ---- 화면 ---- */
 open(){OT.imgs=[];OT.rows=[];OT.main=null;OT.cross=new Set();
  const o=[...$('#model').options].filter(z=>z.value&&z.value!='__custom'),pre=new Set([$('#model').value,$('#modelX')?.value,...GEM3,'claude-cli/opus','gemini-cli/gemini-2.5-flash']);
  const qs=(S.qs||[]).filter(q=>String(q.text||'').trim());
  $('#otBody').innerHTML=`<p class="hint">답안 칸 그림(이름·학번은 가린 것)과 선생님이 타이핑한 정답 전사로, 문맥을 줄 때와 안 줄 때·같은 모델 반복·서로 다른 모델을 견줍니다.</p>
  <div class="ots"><b>1. 답안 그림</b> <small>1~6쪽 · 실제와 비슷하게 답안 칸만 자른 그림이 좋습니다</small></div>
  <div class="f"><input type="file" accept="image/*,application/pdf" multiple onchange="go(()=>OT.files(this.files),this,'🎯 그림 읽기')"></div><div id="otImgs"></div>
  <div class="ots"><b>2. 정답 전사</b> <small>학생이 쓴 그대로(틀린 글자도 그대로)</small></div>
  <textarea id="otRef" rows="5" style="width:100%" placeholder="정답 전사"></textarea>
  <div class="ots"><b>3. 문제 글</b> <small>'문맥 있음' 조건에 실제 전사처럼 참고로 붙입니다</small></div>
  ${qs.length?`<div class="f"><select onchange="if(this.value)$('#otQ').value=this.value"><option value="">지금 평가의 문항에서 가져오기</option>${qs.map(q=>`<option value="${esc(q.text)}">${esc(q.id)}번 ${esc(String(q.text).slice(0,40))}</option>`).join('')}</select></div>`:''}
  <textarea id="otQ" rows="2" style="width:100%" placeholder="문제 글(비우면 '문맥 있음' 조건을 쓸 수 없음)"></textarea>
  <div class="ots"><b>4. 심은 오답</b> <small>선택 · 일부러 틀리게 쓴 낱말을 한 줄에 하나씩 "쓴 낱말>정답" (예: 산소>수소)</small></div>
  <textarea id="otPl" rows="2" style="width:100%" placeholder="산소>수소"></textarea>
  <div class="ots"><b>5. 모델·조건·횟수</b></div>
  <div class="f" id="otM" style="flex-wrap:wrap;gap:6px">${o.length?o.map(z=>`<label><input type="checkbox" value="${esc(z.value)}"${pre.has(z.value)?' checked':''}> ${esc(z.value)}</label>`).join(' '):'<small>먼저 ⚙ 설정에서 업무 데스크 AI 모델 목록을 불러오세요.</small>'}</div>
  <div class="f" style="flex-wrap:wrap;gap:12px"><label><input type="checkbox" id="otCb" checked> 문맥 없음</label><label><input type="checkbox" id="otCc" checked> 문맥 있음</label>
   <label>되풀이 <select id="otN">${[1,2,3,4,5].map(n=>`<option${n==1?' selected':''}>${n}</option>`).join('')}</select>번</label>
   <button class="btn sm vio" onclick="go(()=>OT.run(),null,'🎯 전사 정확도 시험')">▶ 시험 시작</button></div>
  <div id="otOut"></div>`;
  $('#otd').showModal()},
 async files(fl){const out=[];for(const f of fl){if(/pdf$/i.test(f.type)||/\.pdf$/i.test(f.name))out.push(...await toImgs(f,2,6,'🎯 '));else out.push(await new Promise(ok=>{const R=new FileReader();R.onload=()=>ok(R.result);R.readAsDataURL(f)}))}
  OT.imgs=out.slice(0,6);$('#otImgs').innerHTML=OT.imgs.map(u=>`<img src="${u}" style="height:90px;border:1px solid var(--line2);margin:2px">`).join('')+(out.length>6?' <small>(앞 6쪽만)</small>':'')},
 async run(){const ref=$('#otRef').value,ctx=$('#otQ').value.trim(),M=[...$('#otM').querySelectorAll('input:checked')].map(x=>x.value),N=+$('#otN').value||1;
  const C=[...($('#otCb').checked?['blind']:[]),...($('#otCc').checked&&ctx?['ctx']:[])];
  if(!OT.imgs.length||!OT.norm(ref)||!M.length)return appAlert('그림(또는 PDF), 정답 전사, 모델을 모두 정하세요.');
  if(!C.length)return appAlert($('#otCc').checked&&!ctx?'\'문맥 있음\' 조건에는 문제 글이 필요합니다. 문제 글을 넣거나 \'문맥 없음\'을 고르세요.':'조건을 하나 이상 고르세요.');
  const calls=M.length*C.length*N;
  if(!await appConfirm(`그림 ${OT.imgs.length}장을 ${calls}번 보냅니다(모델 ${M.length}개 × 조건 ${C.length}개 × ${N}번). 이름·학번 칸은 미리 가린 그림을 쓰세요. 진행할까요?`))return;
  const P=await Promise.all(OT.imgs.map(u=>prep(u))),pics=P.map(x=>img(x.url)),PL=OT.pairs($('#otPl').value),jobs=[];
  for(const m of M)for(const c of C)for(let k=1;k<=N;k++)jobs.push({m,c,k});
  OT.rows=[];OT.main=null;OT.cross=new Set();let done=0;
  await pool(jobs,conc(),async j=>{if(stop)return;msg(`🎯 ${j.m} · ${OT.CN[j.c]} · ${j.k}번째 전사 중… (${done}/${jobs.length})`);const t0=Date.now();let t='',er='';
   try{t=String((await llm([...pics,{type:'text',text:OT.prompt(j.c=='ctx'?ctx:'')}],'ocr',false,{model:j.m}))?.text||'')}catch(e){er=String(e.message||e).slice(0,100)}
   done++;OT.rows.push({...j,t,er,s:(Date.now()-t0)/1000,cer:er?null:OT.cer(ref,t),q:(t.match(/\(\?\)/g)||[]).length,pl:er?null:OT.planted(ref,t,PL),D:er?[]:OT.diffs(ref,t).slice(0,8)});
   OT.rows.sort((a,b)=>a.m.localeCompare(b.m)||a.c.localeCompare(b.c)||a.k-b.k);OT.rows.forEach((r,i)=>r.id=i);OT.show()});
  OT.main=OT.rows.findIndex(r=>!r.er);if(OT.main<0)OT.main=null;OT.show();
  msg('🎯 전사 정확도 시험 끝 — 표에서 본 전사와 대조를 골라 선생님이 볼 낱말 수를 견줘 보세요.')},
 pick(i){OT.main=i;OT.cross.delete(i);OT.show()},
 tog(i,on){on?OT.cross.add(i):OT.cross.delete(i);OT.show()},
 /* 묶기 단추: 같은 모델·조건 반복 / 서로 다른 판독자(모델·조건마다 1번째) */
 preset(kind){const m=OT.rows[OT.main];if(!m)return;OT.cross=new Set(OT.rows.filter(r=>!r.er&&r.id!==m.id&&(kind=='rep'?r.m==m.m&&r.c==m.c:r.k==1&&!(r.m==m.m&&r.c==m.c))).map(r=>r.id));OT.show()},
 show(){const R=OT.rows,ref=$('#otRef').value,N=OT.norm(ref).length;if(!R.length){$('#otOut').innerHTML='';return}
  const pl=R.some(r=>r.pl&&r.pl.n),pct=v=>v==null?'오류':(100*v).toFixed(1)+'%';
  const body=R.map(r=>`<tr><td style="white-space:nowrap"><label title="본 전사(채점에 쓰일 글)"><input type="radio" name="otMain"${OT.main===r.id?' checked':''}${r.er?' disabled':''} onchange="OT.pick(${r.id})"> 본</label> <label title="대조(본 전사와 다른 낱말을 표시)"><input type="checkbox"${OT.cross.has(r.id)?' checked':''}${r.er||OT.main===r.id?' disabled':''} onchange="OT.tog(${r.id},this.checked)"> 대조</label></td>
   <td>${esc(r.m)}</td><td>${OT.CN[r.c]} ${r.k}</td><td><b>${pct(r.cer)}</b></td><td>${r.er?'':r.q}</td>${pl?`<td>${r.pl&&r.pl.n?`${r.pl.x}/${r.pl.n}`:''}</td>`:''}<td>${r.s.toFixed(0)}초</td>
   <td><small>${r.er?esc(r.er):r.D.map(([a,b])=>`${esc(a)} → ${esc(b||'(빠짐)')}`).join(' · ')||'없음'}</small></td></tr>`).join('');
  $('#otOut').innerHTML=`<table class="ott"><tr><th>묶음</th><th>모델</th><th>조건·회</th><th>글자 오류율</th><th>(?) 수</th>${pl?'<th title="심은 오답 가운데 정답 쪽으로 바뀐 수(과잉 교정)">정답으로 바뀐 오답</th>':''}<th>시간</th><th>정답과 다른 곳 (정답 → 모델)</th></tr>${body}</table>
   <p class="hint">기준 글 ${N}자(띄어쓰기·문장부호 빼고).${pl?' 정답으로 바뀐 오답이 1개라도 있으면 그 조건은 본 전사로 쓰기 위험합니다.':''}</p>${OT.setHtml()}`},
 setHtml(){const m=OT.rows[OT.main];if(!m)return'';const X=OT.rows.filter(r=>OT.cross.has(r.id)),ref=$('#otRef').value,E=OT.evalSet(ref,m.t,X.map(r=>r.t));
  const sec=[m,...X].reduce((a,r)=>a+r.s,0),pc=E.words?Math.round(100*E.look/E.words):0;
  return`<div class="ots"><b>묶음 비교</b> <small>본 전사 ${esc(m.m)} · ${OT.CN[m.c]} ${m.k} + 대조 ${X.length}개</small></div>
  <div class="f" style="flex-wrap:wrap;gap:6px"><button class="btn ghost sm" onclick="OT.preset('rep')">같은 모델·조건 반복으로 묶기</button><button class="btn ghost sm" onclick="OT.preset('mix')">서로 다른 판독자로 묶기</button></div>
  <table class="ott"><tr><th>본 전사의 틀린 낱말</th><th>대조·(?)로 잡음</th><th>놓침</th><th>헛 경보</th><th>선생님이 볼 낱말</th><th>AI 호출</th></tr>
  <tr><td>${E.wrong}</td><td>${E.hit}</td><td><b>${E.miss}</b></td><td>${E.fa}</td><td><b>${E.look}</b> <small>/ ${E.words}낱말(${pc}%)</small></td><td>${1+X.length}번 · ${sec.toFixed(0)}초</td></tr></table>
  <p class="hint">놓침이 적고 볼 낱말이 적을수록 좋습니다. 놓침은 표시 없이 채점으로 넘어가는 오류입니다.</p>`}};
