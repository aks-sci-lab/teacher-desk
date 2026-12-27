/* ===== 10단계 작업 흐름 ===== */
let VIEW='normal';
function stepInfo(){const P=S.pages.filter(p=>!p.skip),Q=S.qs;let n=0,t=0,k=0,bl=0,cand=0,gn=0,g=0,amb=0,need=0,smp=0;
 for(const p of P)for(const q of Q){const r=p.res[q.id],L=layout(p);if(L&&!L[q.id])continue;n++;if(isIdk(r)||(r?.blank&&!r.text)){bl++;if(r?.autoBlank&&!r.tok)cand++}
  if(hasT(r)){t++;if(r.tok)k++}if(!onlyMode(q)){gn++;if(isGraded(r,q))g++;if(r?.sample)smp++;if(r?.amb&&!r.checked)amb++;if(needGrade(r,q))need++}}
 return{q:Q.length,nr:Q.filter(q=>!onlyMode(q)).length,lint:Q.reduce((a,q)=>a+rubricLint(q).filter(x=>x[0]=='warn').length,0),pages:P.length,area:!!Object.keys(S.tpl||{}).length||P.some(p=>p.layout),n,t,k,bl,cand,gn,g,amb,need,smp}}
const pc=(a,b)=>b?Math.round(100*a/b)+'%':'-';
function steps(){const I=stepInfo();return[
 {t:S.kind=='perf'?'활동·채점기준':'출제·문제',st:I.q?`문항 ${I.q}`:'',done:I.q>0},
 {t:S.kind=='perf'?'루브릭 확인':'모범답안·채점기준',st:I.q?`${I.nr}/${I.q}${I.lint?` · ⚠${I.lint}`:''}`:'',done:I.q>0&&I.nr==I.q,warn:I.lint>0},
 {t:'답안지 업로드',st:I.pages?`${I.pages}명`:'',done:I.pages>0},
 {t:'답안 영역',st:I.area?'지정됨':'',done:I.area},
 {t:'빈칸·모름 확인',st:S.blankScan?`${I.bl}건${I.cand?` · 확인 ${I.cand}`:''}`:'',done:!!S.blankScan&&!I.cand,warn:I.cand>0},
 {t:'전사·내용 확인',st:I.n?`전사 ${pc(I.t,I.n)} · 확인 ${pc(I.k,I.t)}`:'',done:I.n>0&&I.t>=I.n&&I.k>=I.t},
 S.kind=='perf'?{t:'표본 채점 (수행평가 없음)',st:'건너뜀',done:true}:{t:'표본 채점·기준 검토',st:I.smp?`표본 ${I.smp}`:'',done:!!S.sampleDone},
 {t:'전체 채점',st:I.gn?pc(I.g,I.gn):'',done:I.gn>0&&I.g>=I.gn},
 {t:'기준 검토·태그 정리',st:I.g?(I.amb?`모호 ${I.amb}`:'모호 없음'):'',done:I.g>0&&!I.amb,warn:I.amb>0},
 {t:'필요한 답안 재채점',st:I.g?(I.need?`${I.need}건`:'없음'):'',done:I.g>0&&!I.need,warn:I.need>0}]}
const curStep=()=>{const L=steps();if(S.step>=1&&S.step<=10)return S.step;const k=L.findIndex(x=>!x.done);return k<0?10:k+1};
/* 1~3단계(문제·채점기준·답안지 업로드)에서는 학생 답안 목록·학생 필터를 숨김 — 4단계 답안 영역부터 표시(지금 답안지 보기로 잠깐 표시 가능) */
let LISTON=false;
function setStep(k){S.step=k;if(S.kind=='perf')S.pfAdv=true;LISTON=false;SPX=0;render();save();$('#stepPanel').scrollIntoView?.({block:'nearest'});const b=$('#stepper .cur');if(b&&matchMedia('(max-width:1000px)').matches)$('#stepper').scrollLeft=b.offsetLeft-$('#stepper').offsetLeft}
/* 단계 안내 접기: 상태를 메모리에 두고(저장소가 막혀도 동작) 가능하면 기억 */
let SPMINI=(()=>{try{return localStorage.spMini==='1'}catch{return false}})();
function spOpen(v){SPMINI=!v;try{localStorage.spMini=v?'':'1'}catch{}}
/* v40: 답안 목록이 보이는 단계에서는 단계 안내를 한 줄(제목·할 일 단추·이전/다음)로 — 작업 영역(스캔·전사·점수)을 넓게. [안내 펼치기]를 누른 단계만 펼침 */
let SPX=0;
function spToggle(v){spOpen(v);SPX=v?curStep():0;try{stepRender()}catch(e){msg('단계 안내 표시 오류: '+e.message)}}
const spMini=()=>SPMINI||!document.body.classList.contains('nolist')&&SPX!==curStep();
const fileBtn=(label,cls,acc,fn,multi)=>`<label class="btn ${cls}" role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.querySelector('input').click()}">${label}<input type="file" hidden ${multi?'multiple':''} accept="${acc}" onchange="go(()=>${fn},this)"></label>`;
const qRows=(cols)=>`<div class="mini"><table><tr>${cols.map(c=>`<th>${c[0]}</th>`).join('')}</tr>${S.qs.map(q=>`<tr>${cols.map(c=>`<td>${c[1](q)}</td>`).join('')}</tr>`).join('')}</table></div>`;
const goQ=id=>`<button class="btn ghost sm" onclick="$('#qf').value=${ja(id)};PG=0;qpTog(false);render();$('#qf').value=${ja(id)};render()">기준 보기</button>`;
function stepPanelHtml(k){const I=stepInfo();
 const H=(t,d)=>`<div class="h"><div class="step-title"><span class="step-label">작업 ${k} / 10</span><h2 id="stepTitle">${t}</h2><small>${d}</small></div><button class="btn ghost sm" onclick="spToggle(false)" aria-expanded="true" title="단계 안내 접기">안내 접기</button></div>`;
 switch(k){
 case 1:if(S.kind=='perf')return H('활동과 채점기준(루브릭)','수행평가는 채점기준(루브릭)과 학생 활동지로 채점합니다')+`<div class="d">활동(문항)을 추가하고 평가 요소·수준별 점수를 입력하세요. 학교마다 다른 채점기준표는 편집 창의 <b>📷 채점기준표 사진·PDF로 읽기</b>(AI가 읽고 선생님이 확인·수정)나 <b>📋 표 붙여넣기</b>로 넣을 수 있습니다. <b>문제지가 있는 활동만</b> 편집 창에서 "문제지(과제 안내문)가 있음"을 켜고 문제와 모범답안을 넣으세요. 없으면 비워 두면 됩니다.</div>
  <div class="acts"><button class="btn vio" onclick="edOpen()">✏ 활동·루브릭 추가·편집</button><button class="btn ghost" onclick="stdOpen()">📚 성취기준 ${(S.std||[]).length?`(${(S.std||[]).length})`:''}</button>${fileBtn('📑 채점기준표·문제지 파일에서 읽기 (선택)','','.pdf,.hwp,.hwpx,image/*,.txt,.md,.json','upRubric(this.files[0])')}</div>${I.q?qRows([['문항',q=>esc(q.id)],['활동',q=>esc(String(q.text||'').slice(0,40))||'-'],['배점',q=>q.pts],['루브릭',q=>isRub(q)?((q.rub||[]).length?`✔ ${(q.rub||[]).length}요소`:'<b style="color:var(--red)">없음</b>'):'(수행 문항 아님)'],['문제지',q=>isRub(q)?(rubHasQ(q)?'있음':'없음 — 루브릭·활동지로 채점'):'-'],['성취기준',stdCell]]):''}`;
 return H('출제·문제','성취기준을 고르고 문제를 만들거나, 이미 만든 시험지에서 문항을 읽습니다')+`<div class="d"><b>새로 출제</b>: ① <b>📚 성취기준</b>에 교육과정 문서의 성취기준을 붙여넣고 → ② <b>✨ AI로 문항 출제</b>(또는 편집 창의 <b>✨① 문제 초안</b>) → ③ 편집 창에서 <b>✨② 모범답안 초안</b> → <b>✨③ 채점기준 초안</b>을 차례로 만들고 고쳐 저장하세요. AI 초안은 저장해야 반영됩니다.<br><b>이미 만든 시험지</b>: 문제지(PDF·이미지·txt)를 올리면 【서술형N】·1) … (4점) 형식은 AI 없이도 읽습니다. 수식은 $...$ 안에 쓰고, x^2 · a/b · sqrt(x) · pi 같은 간이 표기도 됩니다(칸을 벗어나면 LaTeX로 바뀜).</div>
  <div class="acts"><button class="btn ghost" onclick="stdOpen()">📚 성취기준 ${(S.std||[]).length?`(${(S.std||[]).length})`:'붙여넣기'}</button><button class="btn vio" onclick="mkOpen()">✨ AI로 문항 출제</button><button class="btn ghost" onclick="edOpen()">✏ 문항 직접 추가·편집</button>${fileBtn('📄 문제지 업로드','ghost','.pdf,.hwp,.hwpx,image/*,.txt,.md,.json','upRubric(this.files[0])')}</div>${I.q?qRows([['문항',q=>esc(q.id)],['배점',q=>q.pts],['유형',q=>TYPES.find(x=>x[0]==typeOf(q))[1]],['성취기준',stdCell],['문제',q=>esc(String(q.text||'').slice(0,60))],['초안',q=>[q.text?'문제':'',q.ans?'모범답안':'',q.crit?'채점기준':''].filter(Boolean).join('·')||'-']]):''}`;
 case 2:return (S.kind=='perf'?H('루브릭 확인','활동마다 평가 요소·수준·점수가 다 들어 있는지 확인합니다'):H('모범답안과 채점기준','채점기준표(모범답안 / 유사답안 / 채점 기준 및 고려사항)를 문항에 채웁니다'))+`<div class="d">채점기준표를 올리면 문항 번호(없으면 순서)대로 기존 문항에 채웁니다.${S.kind=='perf'?'':' 채점기준표가 없으면 편집 창에서 <b>✨② 모범답안 초안 → ✨③ 채점기준 초안</b>으로 만들 수 있습니다. 수식 문항은 편집 창의 <b>∑ 수식 채점 설정</b>(최종 답·풀이 단계·단위)을 채우면 채점 때 앱이 먼저 규칙으로 검사합니다.'} ⚠ 표시는 양식 점검 결과입니다 — 🧹 양식 정리로 고칠 수 있습니다.</div>
  <div class="acts">${fileBtn('📑 채점기준표 업로드','','.pdf,.hwp,.hwpx,image/*,.txt,.md,.json','upRubric(this.files[0])')}<button class="btn ghost" onclick="edOpen()">✏ 채점기준 편집</button></div>
  ${I.q?qRows([['문항',q=>esc(q.id)],['성취기준',stdCell],['기준',q=>!onlyMode(q)?(isRub(q)?`✔ 루브릭 ${(q.rub||[]).length}요소`:'✔ 있음'+(typeOf(q)=='math'?(q.mx?' · ∑ 수식 설정':' · <small>∑ 수식 설정 없음</small>'):'')):'<b style="color:var(--red)">없음</b>'],['양식 점검',q=>{const L=rubricLint(q);return L.length?L.map(([c,m])=>`${c=='warn'?'⚠':'💡'} ${esc(m.split(' — ')[0])}`).join('<br>'):'✔ 문제 없음'}],['API 압축',q=>miniOk(q)?`✂ ${fmtN(miniLen(q))}→${fmtN(miniLen(q.mini))}자`:q.mini?'<span style="color:var(--mut)">오래됨(원문 전송)</span>':'-'],['',q=>`${goQ(q.id)} <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="fmtOpen(${ja(q.id)})">🧹 양식 정리</button> <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="miniOpen(${ja(q.id)})" title="AI에 보내는 채점기준만 압축(원문은 그대로)">✂ API 압축</button>`]]):'<div class="warnl">먼저 1단계에서 문항을 만드세요.</div>'}`;
 case 3:{const N=S.pps??1,G=S.grp||'seq',nb=I.pages?pgBad():0,mp=S.pages.some(p=>!p.skip&&pgN(p)>1);
  const GD={seq:N>1?`학급 전체를 스캔한 PDF 한 파일이면 1~${N}쪽이 첫 학생, 다음 ${N}쪽이 둘째 학생… 순서로 묶습니다. 학생별 이미지 여러 장이면 파일 이름 순서대로 ${N}장씩 묶습니다.`:'한 쪽 = 학생 한 명(예전 방식). 여러 쪽짜리 PDF는 파일 이름이 학급 이름이 됩니다.',file:'학생 한 명의 답안지를 PDF 하나(또는 이미지 하나)로 스캔한 경우: 파일 하나 = 학생 한 명. 쪽수가 학생마다 달라도 됩니다.',name:'이미지 파일 이름 끝 번호를 쪽 번호로 봅니다: 3반_05_1.jpg · 3반_05_2.jpg → "3반_05" 학생의 1·2쪽.'};
  return H('답안지 업로드','학급별 PDF 또는 학생별 이미지 · 학생 한 명이 여러 쪽이어도 됩니다')+`<div class="d">올리기 전에 <b>학생 한 명의 답안지 쪽수</b>와 <b>묶는 방법</b>을 고르세요. 표지 등 제외할 쪽은 설정의 "제외할 쪽"에서 정합니다. 올린 뒤 <b>📑 쪽 묶음 확인</b>에서 쪽 순서를 바꾸거나, 다른 학생으로 옮기거나, 나누고 합칠 수 있습니다.</div>
  <div class="f">학생 한 명 답안지 <select onchange="ppsSet(+this.value)">${[[1,'1쪽 (기본)'],[2,'2쪽'],[3,'3쪽'],[4,'4쪽'],[5,'5쪽'],[6,'6쪽'],[8,'8쪽'],[10,'10쪽'],[0,'학생마다 다름']].map(([v,t])=>`<option value="${v}"${N==v?' selected':''}>${t}</option>`).join('')}</select>
   묶는 방법 <select onchange="S.grp=this.value;save();render()">${[['seq',N>1?`올린 순서대로 ${N}쪽씩`:'한 쪽 = 학생 한 명'],['file','파일 하나 = 학생 한 명'],['name','파일 이름으로 (…_1, …_2)']].map(([v,t])=>`<option value="${v}"${G==v?' selected':''}>${t}</option>`).join('')}</select></div>
  <p class="hint">${GD[G]}${N===0&&G=='seq'?' <b style="color:#b45309">쪽수가 학생마다 다르면 "파일 하나 = 학생 한 명"이나 "파일 이름으로"를 고르세요.</b>':''}</p>
  <div class="acts">${fileBtn('📥 답안지 업로드','','.pdf,image/*','upPages([...this.files]).then(()=>NM.run()).then(()=>DUP.scan()).then(()=>render())',1)}<button class="btn ghost" onclick="pgOpen()">📑 쪽 묶음 확인${nb?` ⚠${nb}`:''}</button><button class="btn ghost" onclick="skOpen()">쪽 선택(제외)…</button></div>${I.pages?`<div class="${nb?'warnl':'okl'}">${classes().length}개 학급 · 학생 ${I.pages}명${mp?` · 여러 쪽 학생 ${S.pages.filter(p=>!p.skip&&pgN(p)>1).length}명`:''}${nb?` · ⚠ 쪽 부족·순서 의심·캡처 실패 ${nb}명 — 📑 쪽 묶음 확인`:''}</div>`:''}`}
 case 4:return H('답안 영역 편집','모든 학급에 공통으로 적용할 문항별 답안 칸')+`<div class="d">표 구분선 자동 스캔·AI 인식·드래그로 공통 영역(템플릿)을 만드세요. 어긋난 장은 그 장만 예외로 지정할 수 있습니다.${S.pages.some(p=>!p.skip&&pgN(p)>1)||S.pps>1?' <b>답안지가 여러 쪽이면</b> 편집 창 위쪽에서 쪽을 바꿔 가며 문항 칸을 그리고, 다음 쪽으로 넘어가는 답은 "+ 이어지는 칸"으로 이어 그리세요(전사할 때 한 답안으로 이어 붙입니다).':''}</div>
  <div class="acts"><button class="btn vio" onclick="layOpen(-1)">📐 답안 영역 편집</button></div>${I.area?'<div class="okl">답안 영역이 지정되어 있습니다.</div>':(I.pages?'<div class="warnl">영역이 없으면 전사할 때 AI가 장마다 찾습니다(호출 증가).</div>':'')}`;
 case 5:return H('빈칸·모름 확인','전사 전에 빈 답안과 "모름" 답안을 골라 AI 호출을 줄입니다')+`<div class="d">① <b>빈칸 자동 찾기</b>는 AI 없이 글씨가 거의 없는 칸을 찾습니다. ② 아래 캡처를 보며 ⬜ 빈칸 · 🤷 모름 · ✏ 답 있음을 고르세요(다시 누르면 해제). 문항을 하나 고르면 같은 문항 답안끼리 비교하기 쉽습니다. 체크한 답안은 전사·채점 모두 AI에 보내지 않고 0점입니다.</div>
  <div class="acts"><button class="btn" onclick="go(scanBlank)">🔍 빈칸 자동 찾기 <small>(AI 없음)</small></button><label><input type="checkbox" id="bonly" ${BONLY?'checked':''} onchange="BONLY=this.checked;render()"> 빈칸·모름 후보만</label></div>
  <div class="${I.cand?'warnl':'okl'}">빈칸·모름 ${I.bl}건${I.cand?` · 자동으로 찾았지만 아직 확인하지 않은 ${I.cand}건`:''}${S.blankScan?'':' · 아직 자동 찾기를 하지 않았습니다'}</div>`;
 case 6:return H('전사 후 내용 확인','손글씨를 글로 옮기고 교사가 확인합니다')+`<div class="d">전사가 끝나면 "✍ 확인 전만 보기"로 캡처와 전사문을 비교해 고치세요. <b>Ctrl+Enter</b> 확인하고 다음 · <b>Alt+M</b> 모름 체크 · <b>Alt+↑↓</b> 이동.</div>
  <div class="acts"><button class="btn dark" onclick="go(startOcr)">▶ 전사(OCR) 실행</button><button class="btn ghost" onclick="$('#ff').value='unv';PG=0;render()">✍ 확인 전만 보기</button></div>
  <div class="${I.t>=I.n&&I.k>=I.t&&I.n?'okl':'warnl'}">전사 ${I.t}/${I.n} · 교사 확인 ${I.k}/${I.t}</div>`;
 case 7:return H('표본 채점·기준 검토','일부만 먼저 채점해 기준을 다듬습니다(전체 채점 후 재채점 감소)')+`<div class="d">문항별로 무작위 표본(확인된 전사 우선)을 채점합니다. 이어서 ⚠ 모호 문항 점검·🔎 모범답안 점검·⚖ 기준 충돌 분석으로 기준을 고치고 태그 규칙을 정하세요.</div>
  <div class="acts">전체 문항 공통 표본 <input id="spn" type="number" min="3" max="200" value="${S.sampleN||20}" class="w4" onchange="S.sampleN=+this.value||20">명 <button class="btn" onclick="go(sampleGrade)">🎯 전체 문항 표본 채점</button><button class="btn ghost" onclick="$('#ff').value='smp';PG=0;render()">표본만 보기</button><button class="btn amb" onclick="ambList()">⚠ 모호 문항 점검</button><button class="btn ghost" onclick="S.sampleDone=true;save();render()">✔ 기준 검토 마침</button></div>
  ${I.q?qRows([['문항',q=>esc(q.id)],['표본',q=>S.pages.filter(p=>!p.skip&&p.res[q.id]?.sample&&isGraded(p.res[q.id],q)).length],['모호',q=>ambAll(q.id)],['문항별 표본',q=>onlyMode(q)?'<small>기준 없음</small>':`<input id="spn_${S.qs.indexOf(q)}" type="number" min="3" max="200" class="w4" value="${q.sampleN||S.sampleN||20}" onchange="S.qs[${S.qs.indexOf(q)}].sampleN=+this.value||20;save()">명 <button class="btn sm" onclick="go(()=>sampleGrade(${ja(q.id)}))" title="이 문항만 표본을 더 채점(이미 채점된 표본 수를 빼고 모자란 만큼)">🎯 이 문항 표본</button>`],['',q=>`${goQ(q.id)} <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="rvOpen(${ja(q.id)})">🔎 점검</button> <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="cfOpen(${ja(q.id)})">⚖ 충돌</button>`]]):''}`;
 case 8:return H('수정된 기준으로 전체 채점','확인된 전사문을 기준으로 채점합니다')+`<div class="d">표본에서 다듬은 기준·태그 규칙이 모든 답안에 적용됩니다. 모름·빈칸은 AI 없이 0점입니다.</div>
  ${I.k<I.t?`<div class="warnl">교사 확인 전 전사 ${I.t-I.k}건 — 채점 창에서 함께 채점할지 고를 수 있습니다(권장: 확인 후 채점).</div>`:''}${!S.sampleDone?'<div class="warnl">7단계 표본 검토를 마치지 않았습니다. 기준이 덜 다듬어졌다면 재채점이 늘 수 있습니다.</div>':''}
  <div class="acts"><button class="btn dark" onclick="go(startGrade)">▶ 전체 채점 실행</button></div><div class="${I.g>=I.gn&&I.gn?'okl':'warnl'}">채점 ${I.g}/${I.gn}</div>`;
 case 9:return H('전체 채점 후 기준 검토·태그 정리','전체 답안의 모호 태그를 정리하고 기준을 확정합니다')+`<div class="d">비슷한 태그는 🧩 합치기, 섞인 태그는 ✂ 쪼개기(태그 패널 ⋯)로 정리한 뒤 태그별 판정 규칙을 정하세요. 규칙 적용은 미리보기로 확인합니다.</div>
  <div class="acts"><button class="btn amb" onclick="ambList()">⚠ 모호 문항 점검</button></div>
  ${I.q?qRows([['문항',q=>esc(q.id)],['태그',q=>tagsOf(q.id).size],['모호',q=>ambAll(q.id)],['',q=>`${goQ(q.id)} <button class="btn ghost sm" onclick="patOpen(${ja(q.id)})">🧩 패턴 검토</button> <button class="btn ghost sm" onclick="tagMerge(${ja(q.id)})">🧩 비슷한 태그 합치기</button> <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="rvOpen(${ja(q.id)})">🔎 점검</button> <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="cfOpen(${ja(q.id)})">⚖ 충돌</button>`]]):''}`;
 case 10:return H('재채점','기준이 바뀐 답안을 다시 채점하고 결과를 확정합니다')+`<div class="d"><b>필요한 답안만</b>: 채점기준이 바뀌었거나 전사문을 고친 답안만. <b>최종 일관성 재채점</b>(권장): 같은 표현이 학생마다 다르게 채점되지 않도록, 교사가 직접 고친 답안을 뺀 전체를 최종 기준으로 다시 채점하고 바뀐 답안만 보여 줍니다(전사문 텍스트라 비용이 적음).</div>
  <div class="acts"><button class="btn" onclick="go(regradeNeeded)">↻ 필요한 답안만 재채점 (${I.need}건)</button><button class="btn vio" onclick="go(finalRegrade)">🔁 최종 일관성 재채점</button><button class="btn ghost" onclick="patOpen()" title="같은 요소 판정 조합끼리 묶어 대표 답안으로 검토">🧩 판정 패턴별 검토</button><button class="btn ghost" onclick="stuReport()">🧾 학생별 채점 근거표</button></div>
  <div class="${I.need?'warnl':'okl'}">재채점 필요 ${I.need}건 · 모호 남음 ${I.amb}건${chk('zeroKeep')?` · 🔒 0점 확정으로 제외 ${S.pages.reduce((a,p)=>a+(p.skip?0:S.qs.filter(q=>zeroSkip(p.res[q.id],q)).length),0)}건`:''}</div>${chk('zeroKeep')?'<div class="rdn">🔒 이미 0점인 답안은 기준이 바뀌어도 다시 채점하지 않습니다(설정 → AI 엔진에서 끌 수 있음). 기준을 너그럽게 바꿨다면 끄고 재채점하세요.</div>':''}`}}
function stepRender(){const L=steps(),c=curStep(),I0=stepInfo();document.body.classList.toggle('nolist',c<=3&&!LISTON&&VIEW!=='blank');$('#agentBar').innerHTML=agentHtml();{const n=agPendN(),run=busy&&AUTO;$('#agTop').innerHTML=(n?`<button class="btn sm amb" onclick="inbOpen()" title="교사 확인 항목(A~F)을 한 화면에서 처리">📥 확인 ${n}</button>`:'')+(run?'<span class="st ocr">🤖 자동 진행 중</span>':`<button class="btn sm vio" onclick="agentGo()" title="영역 찾기 → 빈칸 → 전사 → 채점 → 재채점을 다음 교사 확인 지점까지 자동으로 실행합니다(핵심 단계만 보면 됨)">🤖 ${(S.auto?.log||[]).length?'원클릭 자동 채점 계속':'원클릭 자동 채점'}</button>`)}if($('#inb')?.open&&!document.activeElement?.closest?.('#inb textarea'))inbRender();
 const run=busy&&AUTO,wait=S.auto?.cp&&S.auto.cp.k!='done';if(run||wait)$('#autoPanel').open=true;$('#autoState').textContent=run?'자동 진행 중':wait?'교사 확인 필요':'선택 사항 · 단계별로 직접 실행해도 됩니다';
 /* v31 수행평가: 핵심·지금·확인 필요 단계만(표본 채점은 수행평가에 없음) — 나머지는 '단계 모두 보기'로 */
 const PFS=S.kind=='perf'&&!window.STALL,shw=(x,k)=>!PFS||k!==6&&([0,2,5,7].includes(k)||c==k+1||x.warn),hid=L.filter((x,k)=>!shw(x,k)).length;
 document.body.classList.toggle('pf1q',S.kind=='perf'&&S.qs.length<=1);
 $('#stepper').innerHTML=L.map((x,k)=>!shw(x,k)?'':(!PFS&&[0,4,8].includes(k)?`<div class="stepgroup">${{0:'준비 · 1–4단계',4:'전사·채점 · 5–8단계',8:'검토·마무리 · 9–10단계'}[k]}</div>`:'')+`<button class="sp${x.done?' done':''}${c==k+1?' cur':''}${x.warn?' warn':''}${[0,2,5,7].includes(k)?' core':' opt'}" onclick="setStep(${k+1})"${c==k+1?' aria-current="step"':''} title="${k+1}단계 · ${x.t}${x.done?' · 완료':''}"><span class="n">${x.done&&c!=k+1?'✓':k+1}</span><b>${x.t}${[0,2,5,7].includes(k)?' <i class="corei" title="핵심 단계 — 나머지는 🤖 원클릭 자동 채점이 대신하거나 필요할 때만">핵심</i>':''}</b><small>${x.st||'대기'}</small></button>`).join('')+(S.kind=='perf'?`<button class="lnk" style="margin:4px 8px;font-size:12px" onclick="STALL=!window.STALL;stepRender()">${PFS?`단계 모두 보기 (${hid}개 숨김)`:'핵심 단계만 보기'}</button>`:'');
 const nav=`<nav class="step-nav" aria-label="이전·다음 단계">${S.kind=='perf'?`<button class="btn vio sm" onclick="S.pfAdv=false;LISTON=false;render();save()">← 수행평가 간단 화면</button>`:''}${c>1?`<button class="btn ghost sm" onclick="setStep(${c-1})">← 이전: ${L[c-2].t}</button>`:''}<small>단계 이동은 작업을 실행하지 않습니다.</small>${c<10?`<button class="btn ghost sm" onclick="setStep(${c+1})">다음: ${L[c].t} →</button>`:''}</nav>`;
 document.body.classList.toggle('pfq',S.kind=='perf'&&!S.pfAdv);
 if(S.kind=='perf'&&!S.pfAdv){document.body.classList.toggle('nolist',!I0.pages&&!LISTON);$('#stepPanel').innerHTML=PF.html()+TB.html();return}
 const mini=spMini();document.body.classList.toggle('spc',mini);
 $('#stepPanel').innerHTML=DUP.html()+(mini?spBar(L,c,run,wait):`<div class="spn">${stepPanelHtml(c)}${nav}</div>`)+TB.html(mini)}
/* v40: 한 줄 단계 막대 — 단계 번호·제목·상태 · 그 단계의 할 일 단추(안내 카드에서 가져옴) · 일괄 채점 · 이전/다음 · 자동 진행 · 안내 펼치기 */
function spBar(L,c,run,wait){let acts='';try{const d=document.createElement('div');d.innerHTML=stepPanelHtml(c);const a=d.querySelector('.acts');if(a){a.querySelectorAll('.btn').forEach(b=>b.classList.add('sm'));acts=a.innerHTML}}catch{}
 return`<div class="spbar" role="group" aria-label="작업 단계"><span class="spn1" title="${esc(L[c-1].t)}${L[c-1].st?' · '+esc(L[c-1].st):''}"><span class="step-label">${c}/10</span> <b id="stepTitle">${L[c-1].t}</b>${L[c-1].st?` <small>${L[c-1].st}</small>`:''}</span><span class="spa">${acts}</span>${PJ.btn()}${DED.btn()}<span class="sp"></span>
  ${c>1?`<button class="btn ghost sm" onclick="setStep(${c-1})" title="이전 단계: ${esc(L[c-2].t)}">←</button>`:''}${c<10?`<button class="btn ghost sm" onclick="setStep(${c+1})" title="다음 단계: ${esc(L[c].t)}">→</button>`:''}${S.kind=='perf'?`<button class="btn ghost sm" onclick="S.pfAdv=false;LISTON=false;render();save()" title="수행평가 간단 화면으로">간단 화면</button>`:''}<button class="btn ghost sm${run||wait?' amb':''}" onclick="const p=$('#autoPanel');p.open=!p.open" title="자동 진행 설정·기록 펼치기/접기">🤖${run?' 진행 중':wait?' 확인 필요':''}</button><button class="btn ghost sm" onclick="spToggle(true)" aria-expanded="false" title="이 단계 설명·표 펼치기">안내 펼치기</button></div>`}
/* 5단계: 빈칸 자동 찾기(AI 없음) · 캡처 모아 보기 */
let BONLY=false;
/* 예전 셈(2026-12-24 전)이 '빈칸'으로 둔 답은 짧은 답일 수 있어 한 번 더 봄(선생님이 확인한 것은 그대로) */
const oldBlank=r=>S.blankV!==2&&!!r.blank&&!String(r.text||'').trim()&&!r.tok;
async function scanBlank(){const J=[];S.pages.forEach((p,i)=>{if(p.skip||!inCls(p))return;for(const q of S.qs){const r=p.res[q.id];if(r?.crop&&!r.idk&&(!hasT(r)||oldBlank(r)))J.push([i,q])}});
 if(!J.length){S.blankScan=true;S.blankV=2;msg('찾을 답안이 없습니다(캡처가 없거나 이미 전사됨). 3·4단계에서 답안지와 영역을 먼저 준비하세요.');return}
 let n=0,b=0;await pool(J,4,async([i,q])=>{const r=S.pages[i].res[q.id];try{const P=await prep(r.crop);if(P.blank){r.blank=true;r.ocr=true;r.text='';r.autoBlank=true;r.tok=false;b++}else if(r.blank){r.blank=r.autoBlank=r.ocr=false;r.text='';delete r.rv;delete r.none;r.score='';r.comment=''}}catch{}n++;if(n%20==0){msg(`빈칸 찾는 중… ${n}/${J.length}`);setProg(n,J.length)}});
 S.blankScan=true;S.blankV=2;setProg(0,0);VIEW='blank';BONLY=true;msg(`빈칸 후보 ${b}건을 찾았습니다(${J.length}칸 검사, AI 호출 없음). 캡처를 보며 확인하세요.`)}
function blankGrid(){const FP=$('#pf').value,SQ=S.qs.filter(q=>qIn(q.id)),T=[];
 S.pages.forEach((p,i)=>{if(p.skip||!inCls(p)||(FP&&+FP-1!==i))return;for(const q of SQ){const r=p.res[q.id];if(!r?.crop)continue;const bl=r.blank&&!r.text,idk=isIdk(r);if(BONLY&&!bl&&!idk)continue;T.push([i,q,r,bl,idk])}});
 const tile=([i,q,r,bl,idk])=>{const a=`${i},${ja(q.id)}`,st=idk?'idk':bl?(r.autoBlank&&!r.tok?'cand':'blank'):'';
  return`<div class="bt${st?' s-'+st:''}"><img src="${r.crop}" loading="lazy" onclick="zoomCrop(${a})"><div><b>${esc(labN(i))}</b> · ${esc(q.id)}번 <small>${idk?'🤷 모름':bl?(st=='cand'?'빈칸 후보(확인 전)':'빈칸 확인'):hasT(r)?'전사됨':'답 있음'}</small></div>
   <div class="bb"><button class="btn sm ${bl&&!idk&&st!='cand'?'dark':'ghost'}" onclick="bMark(${a},'blank')">⬜ 빈칸</button><button class="btn sm ${idk?'dark':'ghost'}" onclick="bMark(${a},'idk')">🤷 모름</button><button class="btn sm ghost" onclick="bMark(${a},'has')">✏ 답 있음</button></div></div>`};
 return`<div class="pgr"><b>🖼 캡처 모아 보기</b><small>${T.length}칸${BONLY?' (빈칸·모름 후보만)':''} · 이미지를 누르면 크게 보기</small>${T.some(x=>x[2].autoBlank&&!x[2].tok&&x[3])?`<span style="flex:1"></span><button class="btn sm" onclick="bConfirmAll()">✔ 보이는 빈칸 후보 모두 빈칸으로 확정</button>`:''}</div><div class="bgrid">${T.map(tile).join('')||'<p style="padding:12px">표시할 칸이 없습니다.</p>'}</div>`}
function bMark(i,qid,v){const q=S.qs.find(x=>x.id===qid),r=S.pages[i].res[qid];if(!r)return;
 if(v=='blank'){r.idk=false;r.blank=true;r.ocr=true;r.text='';r.tok=true;delete r.rv;r.score='';r.comment=''}
 else if(v=='idk'){r.tok=true;idkTog(i,qid);return}/* 다시 누르면 해제 */
 else{r.idk=false;r.blank=false;r.autoBlank=false;if(!String(r.text||'').trim()){r.ocr=false;r.text=''}delete r.rv;r.score='';r.comment=''}
 save();render()}
function bConfirmAll(){let n=0;S.pages.forEach(p=>{if(p.skip||!inCls(p))return;for(const q of S.qs){const r=p.res[q.id];if(r?.autoBlank&&r.blank&&!r.text&&!r.tok){r.tok=true;n++}}});save();render();msg(`빈칸 ${n}건을 확정했습니다.`)}
/* 7단계: 표본 채점 */
/* 표본 채점: qid를 주면 그 문항만(문항별 표본 수), 없으면 전체 문항(공통 표본 수) */
const shuffleIn=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};/* 고르게 섞기(Fisher–Yates) */
async function sampleGrade(qid){let marked=0;qid=typeof qid=='string'?qid:null;const n0=Math.max(3,+($('#spn')?.value)||S.sampleN||20);if(!qid)S.sampleN=n0;const T=[],big=[];
 for(const q of S.qs){if(onlyMode(q)||(qid&&q.id!==qid))continue;const el=document.getElementById('spn_'+S.qs.indexOf(q)),n=qid?Math.max(3,+(el?.value)||q.sampleN||n0):(q.sampleN||n0);if(qid)q.sampleN=n;const C=S.pages.map((p,i)=>[p,i]).filter(([p])=>{const r=p.res[q.id];return!p.skip&&inCls(p)&&hasT(r)&&!isIdk(r)&&!(r.blank&&!r.text)});
  const have=C.filter(([p])=>p.res[q.id].sample&&isGraded(p.res[q.id],q)).length,U=C.filter(([p])=>!isGraded(p.res[q.id],q));
  shuffleIn(U).sort((a,b)=>(b[0].res[q.id].tok?1:0)-(a[0].res[q.id].tok?1:0)).sort((a,b)=>(b[0].res[q.id].sample?1:0)-(a[0].res[q.id].sample?1:0));/* 지난번 표본 중 실패·미채점 답안을 먼저 다시 */for(const[p]of U)delete p.res[q.id].sample;if(n>=C.length&&C.length)big.push(q.id);const need=Math.max(0,n-have),pick=U.slice(0,need);for(const[p,i]of pick){p.res[q.id].sample=true;T.push([i,q])}
  if(pick.length<need){const Gd=shuffleIn(C.filter(([p])=>isGraded(p.res[q.id],q)&&!p.res[q.id].sample)).slice(0,need-pick.length);for(const[p]of Gd)p.res[q.id].sample=true;marked+=Gd.length}}/* 채점할 답안이 모자라면 이미 채점된 답안을 표본으로 표시(AI 호출 없음) */
 shuffleIn(T);/* 문항을 섞어 보냄: 한 문항의 문제로 전체가 멈추지 않게 */
 if(qid&&onlyMode(S.qs.find(x=>x.id==qid)))throw new Error('모범답안·채점기준이 없는 문항입니다.');
 if(!T.length){if(marked){$('#ff').value='smp';if(qid)$('#qf').value=qid;PG=0;msg(`${qid?qid+'번 ':''}이미 채점된 답안 ${marked}건을 표본으로 표시했습니다(AI 호출 없음) — 모호 표시·점수를 보며 기준을 다듬으세요.`);return}msg(`${qid?qid+'번 ':''}표본이 이미 채점되어 있습니다(표본 수를 늘리거나, 채점할 전사 답안이 있는지 확인하세요).`);return}
 const G=await gradeMany(T,{label:`[${qid?qid+'번 ':''}표본 채점]`});$('#ff').value='smp';if(qid){$('#qf').value=qid}PG=0;msg(`${qid?qid+'번 ':''}표본 ${G.n}건 채점 완료${G.err?` · 오류 ${G.err}건(${String(LASTERR).slice(0,50)})`:''}${big.length?` · ${big.join(', ')}번은 표본 수가 전체 답안 수 이상이라 전체를 채점했습니다`:''} — 모호 표시·점수를 보며 기준을 다듬으세요(⚠ 모호 문항 점검, 🔎 점검, ⚖ 충돌).`)}
/* 💰 자동 진행 비용 상한: 집계 시작(cap.since) 이후 API 사용 로그(LOG)의 토큰·금액 합이 상한에 닿으면 다음 AI 호출 전에 멈춤.
   금액은 API 사용 로그에 입력한 단가(1백만 토큰당)로 계산 — 단가가 없으면 토큰 상한만 동작 */
const agPrice=()=>{try{return JSON.parse(localStorage.logPrice||'{}')}catch{return{}}};
const agHasPrice=()=>{const P=agPrice();return['lp1i','lp1o','lp2i','lp2o'].some(k=>+P[k]>0)};
function agUse(){const c=(S.auto||{}).cap||{},P=agPrice(),L=LOG.filter(e=>e.t>=(c.since||0));
 return{n:L.length,tok:L.reduce((a,e)=>a+(+e.it||0)+(+e.ot||0),0),money:L.reduce((a,e)=>a+((+e.it||0)*(+P['lp'+e.c+'i']||0)+(+e.ot||0)*(+P['lp'+e.c+'o']||0))/1e6,0),cur:P.lpcur||'USD'}}
const agMoney=(v,cur)=>cur=='원'?fmtN(v)+'원':'$'+(+v).toFixed(v<1?4:2);
function agCapHit(){const c=(S.auto||{}).cap;if(!c||!(+c.tok||+c.money))return'';const u=agUse();
 return+c.tok&&u.tok>=+c.tok?`토큰 ${fmtN(u.tok)} / 상한 ${fmtN(c.tok)}`:+c.money&&agHasPrice()&&u.money>=+c.money?`금액 ${agMoney(u.money,u.cur)} / 상한 ${agMoney(+c.money,u.cur)}`:''}
function agCapErr(){const e=new Error(`💰 비용 상한에 닿아 자동 진행을 멈췄습니다 (${agCapHit()}).`);e.cap=true;e.fatal=true;return e}
function agCapSet(){const a=AG(),t=+String($('#agct').value).replace(/[^\d.]/g,'')||0,m=+$('#agcm').value||0;a.cap={...(a.cap||{}),tok:t,money:m,since:a.cap?.since||Date.now()};save();render();msg(t||m?`비용 상한: ${t?'토큰 '+fmtN(t):''}${t&&m?' · ':''}${m?'금액 '+m:''} (집계 시작 ${new Date(a.cap.since).toLocaleString('ko-KR')})`:'비용 상한을 껐습니다.')}
function agCapReset(){const a=AG();a.cap={...(a.cap||{}),since:Date.now()};save();render();msg('사용량 집계를 지금부터 다시 시작합니다.')}
function agUseTxt(){const c=(S.auto||{}).cap||{},u=agUse(),hp=agHasPrice();
 return`💰 ${fmtN(u.tok)}토큰${hp?` · ${agMoney(u.money,u.cur)}`:''}${+c.tok||+c.money?` / 상한 ${[+c.tok?fmtN(c.tok)+'토큰':'',+c.money?(hp?agMoney(+c.money,u.cur):'금액(단가 미입력)'):''].filter(Boolean).join(' · ')}`:' · 상한 없음'}`}
/* 🔍 의심 전사만 확인: 의심 신호가 없는 전사는 자동 확인(r.autoTok), 의심 전사 + 무작위 점검(r.spot)만 교사가 확인 */
let MED={t:0,m:{}};
const medLen=q=>{if(Date.now()-MED.t>800)MED={t:Date.now(),m:{}};if(MED.m[q.id]==null){const L=S.pages.map(p=>String(p.res[q.id]?.text||'').trim().length).filter(n=>n>0).sort((a,b)=>a-b);MED.m[q.id]=L.length?L[L.length>>1]:0}return MED.m[q.id]};
/* 전사 확인 방식: all = 모든 전사 교사 확인(채점 전) · sus = 의심 전사만 확인(채점 전) · gf = 채점 먼저, 위험한 전사만 확인(채점 후)
   gf: 확인 전 전사로 먼저 채점 → 감점·모호·의심 신호가 있는 전사 + 만점 중 무작위 n%만 교사 확인, 나머지는 자동 확인.
   교사가 전사를 고치면 그 답안은 '재채점 필요'가 되어 다음 ▶ 계속 때 자동으로 다시 채점 */
const TMODE={all:'✍ 모든 전사 교사 확인',sus:'🔍 의심 전사만 확인',gf:'⚡ 채점 먼저, 위험한 전사만 확인'};
const tMode=()=>{const a=S.auto||{};return a.tmode||(a.susOnly?'sus':S.kind=='perf'?'gf':'all')};/* v25 수행평가 기본 = 채점 먼저 */
function agTMode(v){const a=AG();a.tmode=v;a.susOnly=v=='sus';save();render();msg({all:'모든 전사를 교사가 확인한 뒤 채점합니다.',sus:'채점 전에 의심 신호가 없는 전사는 자동 확인하고, 의심 전사와 무작위 점검분만 확인을 요청합니다.',gf:'확인 전 전사로 먼저 채점한 뒤, 감점·모호·의심 신호가 있는 전사와 만점 답안 중 무작위 점검분만 확인을 요청합니다. 전사를 고치면 자동으로 다시 채점합니다.'}[v])}
/* 채점 후 위험도 판정(한 답안에 한 번): 위험 = 감점(만점 아님)·모호·전사 의심 신호 → 교사 확인, 만점·신호 없음 → 무작위 점검 아니면 자동 확인 */
function agRiskTok(){const a=AG(),sp=(a.spot??10)/100;let ok=0,risk=0,spot=0;
 S.pages.forEach(p=>{if(p.skip)return;for(const q of S.qs){const r=p.res[q.id];if(!hasT(r)||r.tok||r.autoBlank&&r.blank&&!r.text||r.riskChk||!onlyMode(q)&&!isGraded(r,q))continue;r.riskChk=1;
  if(inbSus(r,q)){risk++;continue}if(!isRub(q)&&Math.random()<sp){r.spot=true;spot++;continue}r.tok=true;r.autoTok=true;ok++}});/* v42.2 수행평가(루브릭)는 무작위 점검 없이 (?)·모호·오류만 교사 확인 */
 if(ok||risk||spot)agLog(`채점 먼저: 자동 확인 ${ok}건 · 확인 필요 ${risk}건(감점·모호·의심) · 무작위 점검 ${spot}건`);return ok}
function agSusMode(v){const a=AG();a.susOnly=!!v;save();render();msg(v?'의심 전사만 확인: 의심 신호가 없는 전사는 자동 진행이 자동 확인하고, 의심 전사와 무작위 점검분만 확인을 요청합니다.':'모든 전사를 교사가 확인합니다.')}
function agSpotSet(v){const a=AG();a.spot=Math.max(0,Math.min(100,+v||0));save()}
/* 자동 확인 실행: 아직 판정하지 않은 전사(r.susChk 없음)만 한 번씩 판정(무작위 점검이 다시 뽑히지 않게) */
function agAutoTok(){const a=AG(),sp=(a.spot??10)/100;let ok=0,sus=0,spot=0;
 S.pages.forEach(p=>{if(p.skip)return;for(const q of S.qs){const r=p.res[q.id];if(!hasT(r)||r.tok||r.autoBlank&&r.blank&&!r.text||r.susChk)continue;r.susChk=1;
  if(inbSus(r,q)){sus++;continue}if(Math.random()<sp){r.spot=true;spot++;continue}r.tok=true;r.autoTok=true;ok++}});
 if(ok||sus||spot)agLog(`의심 전사만 확인: 자동 확인 ${ok}건 · 의심 ${sus}건 · 무작위 점검 ${spot}건`);return ok}
async function agAutoUndo(){const L=[];S.pages.forEach(p=>{for(const q of S.qs){const r=p.res[q.id];if(r?.autoTok&&!r.rv)L.push(r)}});if(!L.length)return appAlert('되돌릴 자동 확인 전사가 없습니다(이미 채점된 답안은 제외).');
 if(!await appConfirm(`아직 채점하지 않은 자동 확인 전사 ${L.length}건을 '확인 전'으로 되돌릴까요?`))return;for(const r of L){r.tok=false;delete r.autoTok;delete r.susChk}save();render();if($('#inb').open)inbRender();msg(`자동 확인 ${L.length}건을 되돌렸습니다.`)}
/* ===== 🤖 자동 진행(에이전트): 다음 '교사 확인 지점'까지 기존 단계를 차례로 실행 =====
   AI·에이전트가 정하지 않는 것: 전사 확정, 채점기준·태그 규칙 확정, 최종 점수 → 그 앞(A~F)에서 멈추고, 교사가 처리한 뒤 ▶ 계속.
   대상은 항상 전체 학급·전체 문항(시작할 때 필터를 풂). 진행 기록·확인 표시는 S.auto에 저장 */
let AUTO=false;
const AG=()=>S.auto=S.auto||{log:[]};
function agLog(m){const a=AG();a.log=[...(a.log||[]),{t:Date.now(),m}].slice(-40);msg('🤖 '+m)}
function agCp(k,step,title,body,btns,ff){const a=AG();a.cp={k,step,title,body,btns:btns||[]};agLog(k=='done'?title:`멈춤 — ${title}`);if(step)S.step=step;if(ff!=null){$('#ff').value=ff;PG=0}}
function agOk(k){const a=AG();a.ok={...(a.ok||{}),[k]:true};a.cp=null;save();agentGo()}
async function agReset(){if(!await appConfirm('자동 진행 기록과 확인 표시(기준 확인·표본 검토·최종 재채점 여부)를 지울까요? 답안·점수·채점기준은 그대로입니다.'))return;S.auto={log:[]};save();render();msg('자동 진행 기록을 지웠습니다.')}
function agentGo(){go(agentRun,null,'🤖 자동 진행 (영역·전사·채점)')}
async function agFinal(){await go(async()=>{if(await finalRegrade()){const a=AG();a.ok={...(a.ok||{}),E:true};a.cp=null;agLog('최종 일관성 재채점 완료')}});if(AG().ok?.E&&!stop)agentGo()}
/* 전사 전 준비: 답안 영역(공통 영역 없으면 AI가 장마다) → 캡처. 빈칸 자동 찾기가 캡처를 씀 */
async function agPrep(){const I=S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip&&S.qs.some(q=>!p.res?.[q.id]?.crop));let n=0;errSeq=0;
 for(const[p,i]of I){if(stop)break;msg(`🤖 [준비] ${lab(i)} 답안 영역·캡처 (${++n}/${I.length})`);setProg(n,I.length);
  try{await ensureLayout(i)}catch(e){errN++;LASTERR=e.message;if(e.fatal||++errSeq>=8){stop=true;throw e}continue}await crop(p);await saveMaybe()}}
async function agentRun(){const a=AG();AUTO=true;a.cp=null;S.cur='';$('#qf').value='';$('#pf').value='';PG=0;agLog((a.log||[]).length?'이어서 진행':'자동 진행 시작(전체 학급·전체 문항)');let last='',same=0;
 try{for(let g=0;g<40;g++){try{if(stop){agLog('중지됨 — ▶ 계속으로 이어서 진행합니다');return}
  const I=stepInfo(),ok=a.ok||{},unc=S.pages.filter(p=>!p.skip&&S.qs.some(q=>{const L=layout(p);return(!L||L[q.id])&&!p.res?.[q.id]?.crop})).length,sig=JSON.stringify([I,S.blankScan,S.sampleDone,ok,unc]);
  if(sig===last){if(++same>=1)return agCp('err',0,'더 진행되지 않습니다',`같은 상태에서 다음 단계로 넘어가지 못했습니다${LASTERR?` (마지막 오류: ${esc(String(LASTERR).slice(0,120))})`:''}. 빨간 오류 표시 답안·연결 설정·답안 영역을 확인한 뒤 ▶ 계속을 누르세요.`)}else same=0;last=sig;
  const ids=L=>L.map(q=>esc(q.id)+'번').join(', ');
  if(agCapHit())return agCp('cap',0,'💰 비용 상한 도달',`${agCapHit()} — 상한을 올리거나 사용량 집계를 다시 시작한 뒤 ▶ 계속을 누르세요. 지금까지의 결과는 저장되어 있습니다.`,[['집계 다시 시작','agCapReset()']]);
  if(!I.q)return agCp('q',1,'문제를 올려 주세요','1단계에서 문제지를, 2단계에서 채점기준표를 올린 뒤 ▶ 계속을 누르세요.');
  if(!ok.A){const no=S.qs.filter(onlyMode),L=S.qs.filter(q=>rubricLint(q).some(x=>x[0]=='warn')),M=S.qs.filter(q=>!onlyMode(q)&&!miniOk(q));
   return agCp('A',2,'A. 채점기준 확인',`${no.length?`<div>• 기준 없음: ${ids(no)} — ✨ 제안 또는 직접 입력(비워 두면 전사만 합니다)</div>`:''}${L.length?`<div>• 양식 경고: ${ids(L)} — 🧹 양식 정리</div>`:''}${M.length?`<div>• API 압축 안 함: ${ids(M)} — ✂ API 압축(선택, 비용 절감)</div>`:''}<div>기준이 맞으면 확인을 누르세요. 이 확인 전에는 채점하지 않습니다.</div>`,[['✔ 기준 확인 — 계속',"agOk('A')"]])}
  if(!I.pages)return agCp('pages',3,'답안지를 올려 주세요','3단계에서 학급별 답안지 PDF를 올린 뒤 ▶ 계속을 누르세요. 표지 등 제외할 쪽은 "쪽 선택(제외)"에서 정합니다.');
  if(!S.blankScan||unc||S.pages.some(p=>!p.skip&&S.qs.some(q=>{const r=p.res[q.id];return r?.crop&&oldBlank(r)}))){agLog(`답안 영역·캡처 준비${unc?` ${unc}장`:''} → 빈칸 자동 찾기(AI 없음)${I.area?'':' · 공통 영역이 없어 AI가 장마다 영역을 찾습니다'}`);await agPrep();if(stop)continue;await scanBlank();VIEW='normal';continue}
  if(I.cand){VIEW='blank';BONLY=true;return agCp('B1',5,'B. 빈칸 후보 확인',`AI 없이 찾은 빈칸 후보 ${I.cand}건 — 캡처를 보고 ⬜ 빈칸 / 🤷 모름 / ✏ 답 있음을 고르거나, 모두 빈칸이 맞으면 한꺼번에 확정하세요.`,[['🖼 후보만 보기',"BONLY=true;setStep(5)"],['✔ 후보 모두 빈칸으로 확정 — 계속','bConfirmAll();agentGo()']])}
  if(I.t<I.n){agLog(`전사(OCR) ${I.n-I.t}건`);VIEW='normal';await startOcr();continue}
  if(I.k<I.t&&tMode()=='sus'&&agAutoTok())continue;
  if(I.k<I.t&&tMode()!='gf'){VIEW='normal';return agCp('B',6,'B. 전사 확인',`${tMode()=='sus'?`<b>의심 전사만 확인 모드</b> — 자동 확인 ${S.pages.reduce((n,p)=>n+S.qs.filter(q=>p.res[q.id]?.autoTok).length,0)}건, 남은 의심·무작위 점검 전사만 확인하세요. `:''}확인 전 전사 ${I.t-I.k}건 — 캡처와 비교해 고치고 <b>Ctrl+Enter</b>로 확인하세요(Alt+M 모름). 교사가 확인한 전사만 채점합니다. 다 끝나면 ▶ 계속.`,[['✍ 확인 전만 보기',"$('#ff').value='unv';PG=0;render()"]],'unv')}
  if(!I.gn)return agCp('done',0,'✅ 전사까지 완료','채점기준이 있는 문항이 없어 전사만 했습니다. 채점하려면 2단계에서 기준을 넣고 ▶ 계속을 누르세요.');
  if(!S.sampleDone&&S.kind!='perf'){if(!I.smp){agLog('표본 채점');await sampleGrade();VIEW='normal';continue}
   return agCp('C',7,'C. 표본 결과로 기준 검토',`표본 ${I.smp}건 채점 · 모호 ${I.amb}건. ⚠ 모호 문항 점검·🔎 모범답안 점검·⚖ 충돌 분석으로 기준을 다듬으세요(기준 수정은 비교 화면에서 승인해야 적용). 기준을 바꾸면 바뀐 답안은 다음 단계에서 자동으로 다시 채점합니다.`,[['⚠ 모호 문항 점검','ambList()'],['✔ 표본 검토 마침 — 계속',"S.sampleDone=true;agOk('C')"]],'smp')}
  if(I.need){agLog(`기준·전사가 바뀐 답안 ${I.need}건 재채점`);await regradeNeeded();continue}
  if(I.g<I.gn){agLog(`전체 채점 ${I.gn-I.g}건${tMode()=='gf'?' (확인 전 전사 포함 — 채점 먼저 모드)':''}`);await startGrade();continue}
  if(S.kind=='perf'){agRiskTok();await PF.locAll();const N=PF.notes();/* v25 수행평가: 확인 지점 없이 끝내고 알림만(불확실한 글자·애매한 수준) */
   return agCp('done',0,'✅ 수행평가 채점 완료',`채점 ${I.g}/${I.gn}건.${N.unc?` <b>❓ 불확실한 글자가 있는 답안 ${N.unc}건</b> — (?) 표시 글자를 문맥으로 읽어 채점했습니다. 캡처와 비교해 확인하세요.`:' 불확실한 글자 없음.'}${N.amb?` ⚠ 수준 판단이 애매한 답안 ${N.amb}건.`:''}${N.err?` 오류 ${N.err}건.`:''}${N.abs||N.none?` 📭 차시 미제출 ${N.abs}명${N.none?`, 전체 미제출 ${N.none}명(평가계획서 미제출 점수)`:''} — 빠진 쪽의 요소는 최저 수준으로 채점했습니다.`:''}`,[...(N.abs||N.none?[['📭 미제출 보기',"PF.show('abs')"]]:[]),...(N.unc?[['❓ 불확실한 답안 보기',"PF.show('unc')"]]:[]),...(N.amb?[['⚠ 애매한 답안 보기',"PF.show('amb')"]]:[]),['🧾 학생별 채점 근거표','stuReport()']])}
  if(I.k<I.t&&tMode()=='gf'){if(agRiskTok())continue;VIEW='normal';return agCp('B',6,'B. 채점 후 전사 확인',`<b>채점 먼저 모드</b> — 자동 확인 ${S.pages.reduce((n,p)=>n+S.qs.filter(q=>p.res[q.id]?.autoTok).length,0)}건. 감점·모호·전사 의심 신호가 있는 답안과 무작위 점검분 <b>${I.t-I.k}건</b>만 캡처와 비교해 확인하세요(<b>Ctrl+Enter</b>). 전사를 고치면 그 답안은 다음 ▶ 계속 때 자동으로 다시 채점합니다.`,[['✍ 확인할 전사만 보기',"$('#ff').value='unv';PG=0;render()"]],'unv')}
  if(I.amb&&!ok.D)return agCp('D',9,'D. 모호 답안·태그 정리',`모호 ${I.amb}건 — 문항 패널의 🏷 모호 태그에서 🧩 합치기 → 태그별 판정(✔ ◐ ✘) 또는 규칙 💾. 개별 답안은 카드에서 ✔ 인정 / ◐ / ✘로 판정합니다. 판정은 모아 두었다가 다 마친 뒤 ⚡ 일괄 채점으로 한 번에 채점합니다.`,[['⚠ 모호 문항 점검','ambList()'],['남은 모호는 그대로 두고 계속',"agOk('D')"]],'amb');
  if(PJ.n())return agCp('D2',9,'D. 모아 둔 판정 일괄 채점',`판정 ${PJ.n()}건이 채점 대기 중입니다 — ⚡ 일괄 채점으로 한 번에 채점하고 미리보기에서 적용하세요.`,[['⚡ 일괄 채점','PJ.run()']],'');
  if(!ok.E)return agCp('E',10,'E. 최종 일관성 재채점',`최종 기준으로 교사가 직접 고치지 않은 답안을 한 번 더 채점해, 같은 표현이 학생마다 다르게 채점된 곳을 찾습니다(권장 · 전사문 텍스트라 비용이 적음). 교사가 고친 점수·판정은 그대로 둡니다.`,[['건너뛰기',"agOk('E')"],['🔁 최종 재채점 실행','agFinal()']]);
  const chg=S.pages.reduce((n,p)=>n+(p.skip?0:S.qs.filter(q=>{const r=p.res[q.id];return r&&r.chg!=null&&!r.checked}).length),0);
  if(chg&&!ok.F)return agCp('F',10,'F. 점수가 바뀐 답안 확인',`재채점으로 점수가 바뀐 답안 ${chg}건 — 카드에서 ✔ 확인 완료를 누르거나 요소 점수를 고치세요.`,[['바뀐 답안 보기',"$('#ff').value='need';PG=0;render()"],['확인 끝 — 계속',"agOk('F')"]],'need');
  return agCp('done',10,'✅ 자동 진행 완료',`채점 ${I.g}/${I.gn}건 · 모호 남음 ${I.amb}건 · 재채점 필요 ${I.need}건. 학생별 채점 근거표를 저장해 확인·배부하세요.`,[['🧾 학생별 채점 근거표','stuReport()']])}
  catch(e){if(!e.cap)throw e;stop=false;return agCp('cap',0,'💰 비용 상한 도달',`${esc(e.message)} 상한을 올리거나 사용량 집계를 다시 시작한 뒤 ▶ 계속을 누르세요. 진행 중이던 작업은 끝난 것까지 저장되어 있습니다.`,[['집계 다시 시작','agCapReset()']])}}
  agLog('단계가 너무 많아 멈췄습니다 — ▶ 계속')}finally{AUTO=false;save()}}
function agentHtml(){const a=S.auto||{},cp=a.cp,L=(a.log||[]).slice(-8).reverse(),run=busy&&AUTO;
 return`<div class="agb${cp&&!run&&!['done'].includes(cp.k)?' wait':''}"><div class="h"><b title="다음 교사 확인 지점까지 영역·빈칸·전사·채점·재채점을 이어서 실행합니다. 전사 확정·채점기준·태그 규칙·최종 점수는 교사가 정합니다">🤖 자동 진행</b><div class="agset"><span class="${agCapHit()?'capw':''}" title="집계 시작: ${a.cap?.since?new Date(a.cap.since).toLocaleString('ko-KR'):'처음부터'}">${agUseTxt()}</span><span>${TMODE[tMode()]}${tMode()!='all'?` (무작위 점검 ${a.spot??10}%)`:''}</span>
  <details class="menu sm"><summary class="btn ghost">⚙ 설정</summary><div class="agsf">
   <b>💰 비용 상한</b> <small>자동 진행 중 AI 호출 전에 확인 · 0 = 없음</small>
   <label>토큰 <input id="agct" type="number" min="0" step="10000" value="${+a.cap?.tok||0}"></label>
   <label>금액 <input id="agcm" type="number" min="0" step="any" value="${+a.cap?.money||0}"> <small>${agHasPrice()?agPrice().lpcur||'USD':'단가 미입력 — 📈 API 사용 로그에서 1백만 토큰당 단가를 넣어야 동작'}</small></label>
   <div class="f"><button class="btn sm vio" onclick="agCapSet()">상한 저장</button><button class="btn ghost sm" onclick="agCapReset()" title="지금까지 쓴 양은 빼고 지금부터 다시 셈">집계 다시 시작</button></div>
   <b>🔍 전사 확인</b>
   <label>방식 <select onchange="agTMode(this.value)">${Object.entries(TMODE).map(([k,l])=>`<option value="${k}"${tMode()==k?' selected':''}>${l}</option>`).join('')}</select></label>
   <small>⚡ 채점 먼저: 확인 전 전사로 먼저 채점 → 감점·모호·의심 신호 답안 + 만점 중 무작위 점검분만 교사 확인(전사를 고치면 자동 재채점)</small>
   <label>무작위 점검 <input type="number" min="0" max="100" class="w4" value="${a.spot??10}" onchange="agSpotSet(this.value)">% <small>자동 확인 대상 중 일부를 골라 교사가 확인</small></label>
   <small>의심 신호: 오류 · 너무 짧음 · 판독 불확실 표시 · 같은 글자 반복 · 지나치게 김 · 알 수 없는 기호 · 핵심키워드 없음 (채점 먼저 모드는 + 감점 · 모호)</small>
   <button class="btn ghost sm" onclick="agAutoUndo()">🤖 자동 확인 되돌리기 <small>(채점 전만)</small></button></div></details></div><span style="flex:1"></span>${run?'<span class="st ocr">진행 중… (■ 중지)</span>':''}${(a.log||[]).length?'<button class="btn ghost sm" onclick="agReset()" title="진행 기록·확인 표시만 지움(답안·점수는 그대로)">↺</button>':''}</div>
 ${cp&&!run?`<div class="agc"><b>${esc(cp.title)}</b><div>${cp.body}</div>${cp.btns.length||cp.step?`<div class="acts">${cp.step?`<button class="btn ghost sm" onclick="setStep(${cp.step})">${cp.step}단계 안내</button>`:''}${'A B1 B C D E F'.split(' ').includes(cp.k)?'<button class="btn ghost sm" onclick="inbOpen()">📥 대기함에서 처리</button>':''}${cp.btns.map(([l,js],k)=>`<button class="btn sm ${k==cp.btns.length-1?'vio':'ghost'}" onclick="${esc(js)}">${esc(l)}</button>`).join('')}</div>`:''}</div>`:''}
 ${L.length?`<details class="agl"><summary>진행 기록 ${a.log.length}건</summary>${L.map(x=>`<div><small>${new Date(x.t).toLocaleTimeString('ko-KR')}</small> ${esc(x.m)}</div>`).join('')}</details>`:''}</div>`}
/* ===== 📥 확인 대기함: 자동 진행의 교사 확인 항목(A~F)을 한 화면에서 처리 =====
   A 기준 확인 · B 빈칸 후보/전사 확인 · C 표본 검토 · D 모호 답안(태그별·답안별 판정) · E 최종 재채점 · F 점수 바뀐 답안.
   대상은 항상 전체 학급. 선택 상태는 INB.sel(화면 다시 그려도 유지) */
let INB={lim:40,sel:{}};
const inbK=(i,qid)=>i+'|'+qid;
const inbKw=(q,t)=>{const L=String(q.kw||'').split(/[,，]/).map(x=>x.trim().replace(/\s+/g,'').toLowerCase()).filter(Boolean),n=String(t||'').replace(/\s+/g,'').toLowerCase();return!L.length||L.some(k=>n.includes(k))};
/* 의심 전사: 기본 선택에서 빼고 맨 위에 보여 줌 */
const inbSus=(r,q)=>{const t=String(r.text||'').trim(),m=medLen(q),txt=typeOf(q)=='text';
 return r.err?'오류':r.odd?'글씨에 비해 전사가 너무 김':INJRE.test(t)?'프롬프트 주입 의심(점수·지시 문구)':typeOf(q)=='math'&&!r.tok&&t?'수식 전사(교사 확인 필수)':t.length<6?'너무 짧음':/[?？□�]|\[(불명|판독)|판독\s*불가|읽을\s*수\s*없/.test(t)?'판독 불확실 표시':/(.)\1{4,}/.test(t.replace(/[\s.·…_\-=]/g,''))||/(\S{2,})(\s+\1){2,}/.test(t)?'같은 글자·단어 반복':
  m>=15&&t.length>m*3?'다른 답안보다 지나치게 김':txt&&t.length>=8&&(t.match(/[^가-힣0-9\s.,!?~()\[\]{}'"“”‘’·:;\-+=×÷%°/①-⑳a-zA-Z]/g)||[]).length/t.length>.2?'알 수 없는 기호가 많음':
  r.rv&&!onlyMode(q)&&r.amb&&!r.checked?'모호 판정':isRub(q)?'':r.rv&&!onlyMode(q)&&r.score!==''&&r.score!=null&&+r.score<q.pts?`감점 ${r.score}/${q.pts}`:
  !inbKw(q,t)?'핵심키워드 없음':r.spot?'무작위 점검':''};
function agPend(){const I=stepInfo(),ok=(S.auto||{}).ok||{},P=[];S.pages.forEach((p,i)=>{if(!p.skip)for(const q of S.qs){const r=p.res[q.id];if(r)P.push([i,q,r])}});
 const bc=r=>r.autoBlank&&r.blank&&!r.text&&!r.tok;
 return{I,P,A:I.q&&!ok.A?1:0,B1:P.filter(([i,q,r])=>bc(r)).length,B:P.filter(([i,q,r])=>hasT(r)&&!r.tok&&!bc(r)).length,C:I.smp&&!S.sampleDone?1:0,D:I.amb,E:S.kind!='perf'&&I.gn&&I.g>=I.gn&&!I.need&&!ok.E?1:0,F:P.filter(([i,q,r])=>r.chg!=null&&!r.checked).length}}
const agPendN=d=>(d=d||agPend(),d.A+d.B1+d.B+d.C+d.D+d.E+d.F);
function inbOpen(){INB.lim=40;inbRender();$('#inb').showModal()}
function inbOk(k){const a=AG();a.ok={...(a.ok||{}),[k]:true};if(a.cp?.k===k)a.cp=null;agLog(`대기함에서 확인 — ${k}`);save();render();inbRender()}
function inbGo(i,qid){$('#inb').close();S.cur=clsOf(S.pages[i]);$('#ff').value='';$('#qf').value=qid;render();$('#pf').value=String(i+1);render();document.querySelector('#list .card')?.scrollIntoView({behavior:'smooth'})}
function inbSel(k,v){INB.sel[k]=v}
function inbSelAll(sec,v){document.querySelectorAll(`#inbb [data-sec="${sec}"] .inbc:not([disabled])`).forEach(c=>{if(v==='ns'&&c.dataset.sus)return;c.checked=!!v;INB.sel[c.dataset.k]=!!v})}
const inbPicked=sec=>[...document.querySelectorAll(`#inbb [data-sec="${sec}"] .inbc:checked`)].map(c=>{const[i,qid]=c.dataset.k.split('|');return[+i,S.qs.find(q=>q.id===qid)]}).filter(x=>x[1]);
function inbTx(i,qid,v){const r=S.pages[i].res[qid];if(!r)return;r.text=v;const k=inbK(i,qid);INB.sel[k]=true;const c=document.querySelector(`#inbb .inbc[data-k="${CSS.escape(k)}"]`);if(c)c.checked=true;clearTimeout(tm);tm=setTimeout(save,300)}
function inbTok(){const L=inbPicked('B');if(!L.length)return void appAlert('확인할 전사를 고르세요.');for(const[i,q]of L){S.pages[i].res[q.id].tok=true;delete INB.sel[inbK(i,q.id)]}save();render();inbRender();msg(`전사 ${L.length}건을 확인했습니다.`)}
function inbBlank(v){const L=v==='all'?agPend().P.filter(([i,q,r])=>r.autoBlank&&r.blank&&!r.text&&!r.tok).map(([i,q])=>[i,q]):inbPicked('B1');if(!L.length)return void appAlert('항목을 고르세요.');
 for(const[i,q]of L){const r=S.pages[i].res[q.id];if(v==='has'){r.blank=false;r.autoBlank=false;r.ocr=false;r.text='';delete r.rv;r.score='';r.comment=''}else r.tok=true}
 save();render();inbRender();msg(v==='has'?`${L.length}건을 "답 있음"으로 바꿨습니다 — 자동 진행이 전사합니다.`:`빈칸 ${L.length}건을 확정했습니다.`)}
function inbChk(){const L=inbPicked('F');if(!L.length)return void appAlert('확인할 답안을 고르세요.');for(const[i,q]of L)S.pages[i].res[q.id].checked=true;save();render();inbRender();msg(`점수 변경 ${L.length}건을 확인 완료로 표시했습니다.`)}
/* 모호 답안 일괄 판정(답안마다 교사 판정으로 다시 채점 — 카드의 ✔/◐/✘와 같은 처리, 규칙 저장 없음) */
async function ambOne(i,q,v){const p=S.pages[i],r=p.res[q.id],L=TL[v],why=String(r.ambWhy||r.ambOrig?.why||'애매한 부분').trim(),tag=r.ambTag||r.ambOrig?.tag;
 const rule=`${why} → ${L}`+(v=='part'?partTxt(q):v=='ok'?'(해당 요소를 충족한 것으로 봄)':'(해당 요소를 충족하지 않은 것으로 봄)');
 await step(r,()=>grade(p,q,rule,true));if(r.err)return;r.ambOrig={why,tag:tag||''};r.rulingV=v;r.tEdit=true;r.amb=false;r.ambWhy='';r.checked=true;r.ruling=L}
function inbAmb(v){const L=inbPicked('D');if(!L.length)return void appAlert('판정할 답안을 고르세요.');
 /* v40: 판정만 기록 → ⚡ 일괄 채점 때 한 번에 */
 for(const[i,q]of L){const r=S.pages[i].res[q.id],why=String(r.ambWhy||r.ambOrig?.why||'애매한 부분').trim(),tag=r.ambTag||r.ambOrig?.tag||'';
  PJ.mark(r,{v,mode:'one',why,tag,label:TL[v],rule:`${why} → ${TL[v]}`+(v=='part'?partTxt(q):v=='ok'?'(해당 요소를 충족한 것으로 봄)':'(해당 요소를 충족하지 않은 것으로 봄)')});delete INB.sel[inbK(i,q.id)]}
 agLog(`모호 답안 ${L.length}건 판정 기록: ${TL[v]}`);save();render();inbRender();msg(`모호 답안 ${L.length}건을 '${TL[v]}'(으)로 판정해 두었습니다 — 모호 처리를 다 마치면 ⚡ 일괄 채점 (${PJ.n()}건)`)}
function inbFinal(){go(async()=>{if(await finalRegrade()){const a=AG();a.ok={...(a.ok||{}),E:true};if(a.cp?.k==='E')a.cp=null;agLog('최종 일관성 재채점 완료')}}).then(inbRender)}
const inbImg=r=>r.crop?`<img src="${r.crop}" loading="lazy">`:'<i class="noimg">캡처 없음</i>';
function inbRow(sec,i,q,r,on,extra,sus){const k=inbK(i,q.id),c=INB.sel[k]??on;return`<div class="inbr${sec==='B'||sec==='B1'?' im':''}"><input type="checkbox" class="inbc" data-k="${esc(k)}" ${sus?'data-sus="1"':''} ${c?'checked':''} onchange="inbSel(this.dataset.k,this.checked)">${sec==='B'||sec==='B1'?inbImg(r):''}<div><div class="inbh"><b>${esc(labN(i))}</b> · ${esc(q.id)}번${sus?` <span class="chip sus">${sus=='무작위 점검'?'🎲':'⚠'} ${esc(sus)}</span>`:''}<span style="flex:1"></span><button class="btn ghost sm" onclick="inbGo(${i},${ja(q.id)})">카드에서 보기</button></div>${extra}</div></div>`}
function inbRender(){const d=agPend(),I=d.I,P=d.P,lim=INB.lim,more=(n,sec)=>n>lim?`<p><button class="btn ghost sm" onclick="INB.lim+=40;inbRender()">더 보기 (${n-lim}건 남음)</button></p>`:'';
 const sec=(k,t,n,body,bar,step)=>`<details class="inbs" data-sec="${k}" ${n?'open':''}><summary><b class="inbl">${k[0]}</b> ${t} <span class="chip ${n?'on':''}">${n?n+'건':'✔ 없음'}</span>${step?`<small>${step}단계</small>`:''}</summary>${n?`${bar?`<div class="inbbar">${bar}</div>`:''}${body}`:''}</details>`;
 const ok=(S.auto||{}).ok||{},Qg=S.qs.filter(q=>!onlyMode(q));
 /* A */
 const A=`<table class="inbt"><tr><th>문항</th><th>기준</th><th>양식 점검</th><th>API 압축</th><th></th></tr>${S.qs.map(q=>{const W=rubricLint(q).filter(x=>x[0]=='warn');return`<tr><td>${esc(q.id)}번</td><td>${onlyMode(q)?'<b style="color:var(--red)">없음(전사만)</b>':'✔'}</td><td>${W.length?W.map(x=>'⚠ '+esc(x[1].split(' — ')[0])).join('<br>'):'✔'}</td><td>${miniTag(q)?esc(miniTag(q)):'-'}</td><td><button class="btn ghost sm" onclick="$('#inb').close();$('#qf').value=${ja(q.id)};PG=0;render()">기준 보기·편집</button> <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="fmtOpen(${ja(q.id)})">🧹</button> <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="miniOpen(${ja(q.id)})">✂</button></td></tr>`}).join('')}</table>`;
 /* B1 빈칸 후보 */
 const B1L=P.filter(([i,q,r])=>r.autoBlank&&r.blank&&!r.text&&!r.tok);
 const B1=`<div class="inbg">${B1L.slice(0,lim).map(([i,q,r])=>inbRow('B1',i,q,r,true,'')).join('')}</div>${more(B1L.length)}`;
 /* B 전사 확인: 의심 먼저 */
 const BL=P.filter(([i,q,r])=>hasT(r)&&!r.tok&&!(r.autoBlank&&r.blank&&!r.text)).map(x=>[...x,inbSus(x[2],x[1])]).sort((a,b)=>(b[3]?1:0)-(a[3]?1:0));
 const nSus=BL.filter(x=>x[3]).length;
 const nAuto=P.filter(([i,q,r])=>r.autoTok).length;
 const B=`${tMode()!='all'||nAuto?`<p class="inbn">${TMODE[tMode()]} 모드${nAuto?` — 자동 확인 ${nAuto}건 <button class="btn ghost sm" onclick="agAutoUndo()">자동 확인 되돌리기</button>`:''}</p>`:''}<p class="inbn">캡처와 전사문을 비교해 고친 뒤 선택하고 확인하세요. 고친 답안은 자동으로 선택됩니다. ⚠ 의심 전사(${nSus}건)는 기본 선택에서 뺐습니다.</p>${BL.slice(0,lim).map(([i,q,r,su])=>inbRow('B',i,q,r,!su,`<textarea rows="2" oninput="inbTx(${i},${ja(q.id)},this.value)">${esc(r.text||'')}</textarea>`,su)).join('')}${more(BL.length)}`;
 /* C 표본 검토 */
 const C=`<table class="inbt"><tr><th>문항</th><th>표본</th><th>모호</th><th></th></tr>${Qg.map(q=>`<tr><td>${esc(q.id)}번</td><td>${S.pages.filter(p=>!p.skip&&p.res[q.id]?.sample&&isGraded(p.res[q.id],q)).length}</td><td>${ambAll(q.id)}</td><td><button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="rvOpen(${ja(q.id)})">🔎 모범답안 점검</button> <button class="btn ghost sm" ${isRub(q)?'hidden ':''}onclick="cfOpen(${ja(q.id)})">⚖ 충돌 분석</button> <button class="btn ghost sm" onclick="$('#inb').close();$('#qf').value=${ja(q.id)};$('#ff').value='smp';PG=0;render()">표본 보기</button></td></tr>`).join('')}</table>`;
 /* D 모호: 태그별(미리보기 후 적용) + 태그 없는 답안 일괄 판정 */
 const DA=P.filter(([i,q,r])=>r.amb&&!r.checked),TG=new Map();for(const[i,q,r]of DA)if(r.ambTag){const k=q.id+TSEP+r.ambTag;TG.set(k,[q,r.ambTag,(TG.get(k)?.[2]||0)+1])}
 const DU=DA.filter(([i,q,r])=>!r.ambTag);
 const D=(TG.size?`<div class="inbn"><b>태그별 판정</b> — 같은 쟁점 답안을 한 번에 판정합니다. 판정은 모아 두었다가 모호 처리를 다 마친 뒤 ⚡ 일괄 채점으로 한 번에 채점합니다(미리보기에서 점수 변화를 보고 적용).</div><table class="inbt">${[...TG.values()].map(([q,t,n])=>{const a=`${ja(q.id)},${ja(t)}`,no=tagElemOf(q,t);return`<tr><td>${esc(q.id)}번</td><td><span class="chip">#${esc(t)}</span></td><td>모호 ${n}건${no&&!dedMode(q)?` · <small>${esc(no)} 요소만 재채점</small>`:''}</td><td>${[['ok','✔ 인정','grn'],['part','◐ 부분','amb'],['no','✘ 불인정','red']].map(([v,l,c])=>`<button class="btn sm ${c}" onclick="tagDecide(${a},'${v}')">${l}</button>`).join(' ')} <button class="btn ghost sm" onclick="$('#inb').close();tagGo(${a})">답안 보기</button></td></tr>`}).join('')}</table>`:'')+
  (DU.length?`<div class="inbn"><b>태그 없는 모호 답안 ${DU.length}건</b> — 골라서 일괄 판정(판정만 기록 → ⚡ 일괄 채점 때 답안마다 교사 판정으로 다시 채점, 규칙은 저장하지 않음)</div><div data-sec="D">${DU.slice(0,lim).map(([i,q,r])=>inbRow('D',i,q,r,false,`<div class="inbx">${esc(String(r.text||'').replace(/\s+/g,' ').slice(0,160))}</div><div class="inbw">⚠ ${esc(r.ambWhy||'채점 기준만으로 판단하기 어려움')} · 현재 ${r.score}/${q.pts}</div>`)).join('')}${more(DU.length)}</div>`:'');
 const Dbar=DU.length?`<button class="btn ghost sm" onclick="inbSelAll('D',1)">전체 선택</button><button class="btn ghost sm" onclick="inbSelAll('D',0)">선택 해제</button><span style="flex:1"></span><span>선택 답안</span><button class="btn sm grn" onclick="inbAmb('ok')">✔ 인정</button><button class="btn sm amb" onclick="inbAmb('part')">◐ 부분 인정</button><button class="btn sm red" onclick="inbAmb('no')">✘ 불인정</button><button class="btn ghost sm" onclick="inbOk('D')" title="남은 모호 답안은 그대로 두고 자동 진행이 다음 단계로 넘어가게 함">남은 모호 두고 넘어가기</button>${PJ.btn()}`:`<span style="flex:1"></span><button class="btn ghost sm" onclick="inbOk('D')" title="남은 모호 답안은 그대로 두고 자동 진행이 다음 단계로 넘어가게 함">남은 모호 두고 넘어가기</button>`;
 /* F 점수 바뀐 답안 */
 const FL=P.filter(([i,q,r])=>r.chg!=null&&!r.checked);
 const F=`${FL.slice(0,lim).map(([i,q,r])=>inbRow('F',i,q,r,true,`<div class="inbx"><b class="${+r.score<+r.chg?'dn':'up'}">${r.chg} → ${r.score}</b> / ${q.pts}${reEl(r).length?` · ↻ ${esc(reElTxt(r))}`:''} · ${esc(String(r.comment||'').slice(0,90))}</div><div class="inbx mut">${esc(String(r.text||'').replace(/\s+/g,' ').slice(0,140))}</div>`)).join('')}${more(FL.length)}`;
 $('#inbs').textContent=`확인할 항목 ${agPendN(d)}건 · 전체 학급 기준 · 처리한 항목은 목록에서 빠집니다.`;
 $('#inbb').innerHTML=
  sec('A','채점기준 확인',d.A,A,`<span>기준이 맞으면 확인하세요 — 이 확인 전에는 자동 진행이 채점하지 않습니다.</span><span style="flex:1"></span><button class="btn sm vio" onclick="inbOk('A')">✔ 기준 확인</button>`,2)+
  sec('B1','빈칸 후보 확인',d.B1,B1,`<button class="btn ghost sm" onclick="inbSelAll('B1',1)">전체 선택</button><button class="btn ghost sm" onclick="inbSelAll('B1',0)">선택 해제</button><span style="flex:1"></span><button class="btn ghost sm" onclick="inbBlank('has')">✏ 선택 = 답 있음</button><button class="btn sm" onclick="inbBlank('blank')">⬜ 선택 = 빈칸 확정</button><button class="btn sm vio" onclick="inbBlank('all')">✔ 후보 모두 빈칸 확정</button>`,5)+
  sec('B','전사 확인',d.B,B,`<button class="btn ghost sm" onclick="inbSelAll('B','ns')">의심 빼고 전체 선택</button><button class="btn ghost sm" onclick="inbSelAll('B',1)">전체 선택</button><button class="btn ghost sm" onclick="inbSelAll('B',0)">선택 해제</button><span style="flex:1"></span><button class="btn sm vio" onclick="inbTok()">✔ 선택 전사 확인</button>`,6)+
  sec('C','표본 결과로 기준 검토',d.C,C,`<span>기준 수정은 각 비교 화면에서 승인해야 적용됩니다.</span><span style="flex:1"></span><button class="btn sm vio" onclick="S.sampleDone=true;inbOk('C')">✔ 표본 검토 마침</button>`,7)+
  sec('D','모호 답안 판정',d.D,D,Dbar,9)+
  sec('E','최종 일관성 재채점',d.E,`<p class="inbn">최종 기준으로 교사가 직접 고치지 않은 답안을 한 번 더 채점해, 같은 표현이 학생마다 다르게 채점된 곳을 찾습니다(교사가 고친 점수·판정은 그대로).</p>`,`<span style="flex:1"></span><button class="btn ghost sm" onclick="inbOk('E')">건너뛰기</button><button class="btn sm vio" onclick="inbFinal()">🔁 최종 재채점 실행</button>`,10)+
  sec('F','점수가 바뀐 답안 확인',d.F,F,`<button class="btn ghost sm" onclick="inbSelAll('F',1)">전체 선택</button><button class="btn ghost sm" onclick="inbSelAll('F',0)">선택 해제</button><span style="flex:1"></span><span>점수를 고치려면 "카드에서 보기"</span><button class="btn sm vio" onclick="inbChk()">✔ 선택 확인 완료</button>`,10)}
/* 10단계: 필요한 답안만 / 최종 일관성 재채점 */
async function regradeNeeded(){const T=[];S.pages.forEach((p,i)=>{if(p.skip)return;for(const q of S.qs)if(needGrade(p.res[q.id],q))T.push([i,q])});
 if(!T.length){msg('재채점이 필요한 답안이 없습니다.');return}const G=await gradeMany(T,{label:'[재채점]'});$('#ff').value='need';PG=0;msg(`재채점 ${G.n}건 완료 — 점수가 바뀐 답안은 "모호·점수 변경" 보기로 확인하세요.`)}
async function finalRegrade(){const T=[],skipT=[];S.pages.forEach((p,i)=>{if(p.skip||!inCls(p))return;for(const q of S.qs){const r=p.res[q.id];if(onlyMode(q)||!r?.rv||!hasT(r)||isIdk(r)||(r.blank&&!r.text)||zeroLock(r))continue;if(r.tEdit||r.ruling)skipT.push(1);else T.push([i,q])}});
 if(!T.length){msg('다시 채점할 답안이 없습니다.');return}
 if(!await appConfirm(`최종 기준으로 ${T.length}건을 다시 채점합니다(전사문 텍스트 사용).\n교사가 직접 고친 점수·판정 ${skipT.length}건은 그대로 둡니다.\n점수가 바뀐 답안만 "모호·점수 변경" 보기로 보여 드립니다.`))return;
 const G=await gradeMany(T,{label:'[최종 재채점]',cmp:true});const c=T.filter(([i,q])=>S.pages[i].res[q.id].chg!=null).length;$('#ff').value='need';PG=0;msg(`최종 일관성 재채점 ${G.n}건 — 점수 바뀜 ${c}건. 바뀐 답안을 확인하세요.`);return!stop}
/* 9단계: 비슷한 태그 합치기(AI 제안 → 교사 확인) */
let MG=null;
function renameTag(qid,t,n){const q=S.qs.find(x=>x.id==qid);if(!q||!n||n===t)return;if(q.tagElem&&t in q.tagElem){if(!(n in q.tagElem))q.tagElem[n]=q.tagElem[t];delete q.tagElem[t]}for(const p of S.pages){const r=p.res[qid];if(!r)continue;if(r.tags?.includes(t))r.tags=[...new Set(r.tags.map(x=>x===t?n:x))];if(r.ambTag===t)r.ambTag=n;if(r.ambOrig?.tag===t)r.ambOrig.tag=n}
 if(q.rules?.[t]!=null){if(!q.rules[n])q.rules[n]=q.rules[t];delete q.rules[t]}if(q.ruleV?.[t]!=null){if(!q.ruleV[n])q.ruleV[n]=q.ruleV[t];delete q.ruleV[t]}}
function tagMerge(qid){go(async()=>{const q=S.qs.find(x=>x.id==qid),M=[...tagsOf(qid)];if(M.length<2)throw new Error('합칠 태그가 2개 이상 있어야 합니다.');
 const ex=t=>{const r=S.pages.map(p=>p.res[qid]).find(r=>r?.tags?.includes(t));return String(r?.ambWhy||r?.ambOrig?.why||'').slice(0,70)};
 msg(`${qid}번 태그 ${M.length}개 중 합칠 것을 찾는 중…`);
 const d=await llm([{type:'text',text:`한국 고등학교 서술형 채점 보조. 아래는 한 문항의 모호 태그(쟁점) 목록입니다. 사실상 같은 쟁점을 가리키는 태그끼리 묶어 대표 태그 하나로 합치는 안을 만드세요. 쟁점이 다르면 합치지 마세요(애매하면 합치지 않음). 대표 태그는 요소 번호+핵심어로 15자 안팎.
[문항 ${q.id}] 모범답안: ${q.ans||'(없음)'}
[태그 ${M.length}개]
${M.map(([t,o])=>`#${t} (${o.n}건) 예: ${ex(t)}`).join('\n')}
JSON만: {"groups":[{"to":"대표 태그","from":["합칠 태그1","합칠 태그2"],"why":"같은 쟁점인 이유"}]}`}],'think');
 const has=new Set(M.map(x=>x[0])),G=[].concat(d.groups||[]).map(g=>({to:normTag(g.to),from:[].concat(g.from||[]).map(normTag).filter(t=>has.has(t)),why:String(g.why||'')})).filter(g=>g.to&&g.from.length>=2||g.from.length>=1&&g.to&&!g.from.includes(g.to));
 if(!G.length){msg('합칠 만한 태그가 없습니다.');return}MG={qid,G};mgRender();$('#mgd').showModal()})}
function mgRender(){const n=t=>tagsOf(MG.qid).get(t)?.n||0;$('#mgb').innerHTML=MG.G.map((g,k)=>`<div class="spg"><b>${k+1}.</b> 대표 태그 # <input id="mgt_${k}" value="${esc(g.to)}"> <small>${esc(g.why)}</small>
  ${g.from.map((t,j)=>`<div class="spm"><label><input type="checkbox" id="mgc_${k}_${j}" checked> #${esc(t)}</label><span>${n(t)}건${(S.qs.find(x=>x.id==MG.qid).rules||{})[t]?' · 규칙 있음':''}</span><span></span></div>`).join('')}</div>`).join('')}
function mgApply(){let c=0;MG.G.forEach((g,k)=>{const to=normTag($('#mgt_'+k).value)||g.to;g.from.forEach((t,j)=>{if($(`#mgc_${k}_${j}`)?.checked&&t!==to){renameTag(MG.qid,t,to);c++}})});
 $('#mgd').close();qpKey='';save();render();msg(`태그 ${c}개를 합쳤습니다. 합친 태그의 판정 규칙을 확인하세요(규칙이 둘 이상이었으면 대표 태그의 규칙을 남김).`);MG=null}
/* 학생별 채점 근거표(학생·학부모 확인, 이의신청 대응용): 내부 용어(모호·태그) 없이 요소별 판정과 근거 */
function stuReport(){const D=S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip&&inCls(p));if(!D.length)return void appAlert('대상 답안이 없습니다.');
 const mark=e=>e.lv?esc(e.lv)+' 수준':e.max&&e.got>=e.max?'✔ 인정':e.got>0?'◐ 부분 인정':'✘ 불인정',tp=S.qs.reduce((a,q)=>a+q.pts,0);
 const body=D.map(([p,i])=>{const tot=total(p);
  const off=offNote(p);
  if(off)return`<section><h2>${esc(labN(i))} <small>${esc(p.file)} ${p.idx}쪽</small><span>${off}</span></h2><p>${off==='결시'?'이 평가를 치르지 않아 채점하지 않았습니다.':'낸 답안지가 없어 채점하지 않았습니다.'}</p></section>`;
  return`<section><h2>${esc(labN(i))} <small>${esc(p.file)} ${p.idx}쪽</small><span>총점 ${tot} / ${tp}</span></h2>${S.qs.map(q=>{const r=p.res[q.id]||{},sc=r.score===''||r.score==null?'-':r.score;
   const why=isIdk(r)?'모르겠다고 답하여 득점 요소가 없습니다.':(r.blank&&!r.text)?'답을 쓰지 않았습니다.':'';
   return`<div class="q"><div class="qh"><b>${esc(qHead(q))}</b> <span>${sc} / ${q.pts}점</span></div><div class="ans"><small>학생 답안(옮겨 적은 내용)</small><div>${esc(r.text||'(빈 답안)').replace(/\n/g,'<br>')}</div></div>
    ${why?`<div class="why">${why}</div>`:(ES.hand(r,q)?`<div class="why">${ES.HAND}</div>`:r.elems?.length?`<table>${r.elems.map(e=>`<tr><td>${esc(e.no)}</td><td>${mark(e)}</td><td>${e.got} / ${e.max}점</td><td>${esc(e.why||'')}${e.re?' <small>(이 요소만 다시 채점)</small>':''}</td></tr>`).join('')}</table>${reEl(r).length?`<div class="why"><small>※ ${esc(reEl(r).map(e=>e.no).join(''))} 요소만 다시 채점했고, 나머지 요소는 처음 채점 결과 그대로입니다.</small></div>`:''}`:(r.comment?`<div class="why">${esc(String(r.comment).replace(/ \\(같은 답안 결과 재사용\\)$/,''))}</div>`:''))}
    ${r.tnote?`<div class="tn">교사 의견: ${esc(r.tnote)}</div>`:''}</div>`}).join('')}</section>`}).join('');
 const appx=S.qs.map(q=>`<div class="q"><div class="qh"><b>${esc(q.id)}번</b> <span>${q.pts}점</span></div>${[...(isRub(q)?[['루브릭(평가 요소·수준)',rubTxt(q)]]:[]),...rubQA(q),['모범답안',ansOf(q)],['유사답안(만점 인정)',q.sim],['채점 기준 및 부분정답',q.crit]].filter(x=>String(x[1]||'').trim()).map(([k,v])=>`<div><small>${k}</small><div>${esc(v).replace(/\n/g,'<br>')}</div></div>`).join('')}</div>`).join('');
 const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><title>채점 근거표 ${esc(S.cur||'전체')}</title><style>body{font:15px/1.6 'Malgun Gothic',sans-serif;color:#111;max-width:900px;margin:20px auto;padding:0 16px}h1{font-size:22px}section{page-break-after:always;border-top:3px solid #111;padding-top:8px;margin-top:20px}h2{display:flex;gap:10px;align-items:baseline;font-size:19px}h2 span{margin-left:auto}h2 small{color:#666;font-weight:400;font-size:13px}.q{border:1px solid #ccc;border-radius:8px;padding:8px 10px;margin:8px 0}.qh{display:flex;justify-content:space-between;font-size:16px}.ans{background:#f6f6f6;border-radius:6px;padding:6px 8px;margin:4px 0}small{color:#666}table{border-collapse:collapse;width:100%;margin-top:4px}td{border-top:1px solid #ddd;padding:3px 6px;vertical-align:top}td:nth-child(1){width:28px}td:nth-child(2){width:96px;white-space:nowrap}td:nth-child(3){width:70px;white-space:nowrap}.why{margin-top:4px}.tn{margin-top:4px;color:#0b5}.ap{page-break-before:always}@media print{body{margin:0}}</style>
<h1>서술형 채점 근거표 <small>${esc(S.cur||'전체 학급')} · ${new Date().toLocaleDateString('ko-KR')}</small></h1><p>각 문항은 채점 기준의 득점 요소(①②③…)별로, 수행평가는 루브릭 평가 요소별 수준으로 판정했습니다. ✔ 인정 = 요소 점수 모두, ◐ 부분 인정 = 일부, ✘ 불인정 = 0점. 채점 기준은 맨 뒤에 있습니다.</p>${body}<div class="ap"><h1>채점 기준</h1>${appx}</div></html>`;
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([html],{type:'text/html'}));a.download=`채점근거표_${(S.cur||'전체').replace(/[\\/:*?"<>|]/g,'_')}.html`;a.click();msg('학생별 채점 근거표를 저장했습니다. 브라우저로 열어 인쇄(PDF 저장)하세요.')}
/* v44.9 📕 감점자 확인집: 점수가 깎인 학생만 한 HTML 파일에 — 위쪽 반·문항(활동) 단추와 학번·이름·사유 검색, 학생 카드마다 문항별 점수·총점과
   감점 요소(사유·학생 글 인용) + 스캔에서 그 자리를 잘라 빨간 상자를 그린 그림(📍 감점 위치를 찾은 요소만). 교사 검수·학생 확인(인쇄)용, 밖으로 보내지 않음 */
async function dedCut(r,m,lb){const im=await load(r.crop),H=r.parts||[im.height],gap=r.gap||0,k=Math.min(m.part||0,H.length-1),y0=H.slice(0,k).reduce((a,x)=>a+x+gap,0),h=H[k],W=im.width;
 const bx=m.x*W,by=y0+m.y*h,bw=m.w*W,bh=m.h*h,pad=Math.max(40,bh*.8),top=Math.max(y0,by-pad),bot=Math.min(y0+h,by+bh+pad),sc=Math.min(1,860/W),c=document.createElement('canvas');
 c.width=Math.round(W*sc);c.height=Math.max(1,Math.round((bot-top)*sc));const g=c.getContext('2d');g.drawImage(im,0,top,W,bot-top,0,0,c.width,c.height);
 g.lineWidth=Math.max(3,4*sc);g.strokeStyle='#e11d48';g.fillStyle='rgba(225,29,72,.10)';const rx=bx*sc,ry=(by-top)*sc;g.fillRect(rx,ry,bw*sc,bh*sc);g.strokeRect(rx,ry,bw*sc,bh*sc);
 if(lb){g.font=`bold ${Math.round(15*Math.max(sc,.8))}px sans-serif`;const tw=g.measureText(lb).width+10,ly=Math.max(0,ry-22);g.fillStyle='#e11d48';g.fillRect(rx,ly,tw,21);g.fillStyle='#fff';g.fillText(lb,rx+5,ly+16)}
 const u=c.toDataURL('image/jpeg',.82);c.width=0;return u}
function dedList(p){const O=[];for(const q of S.qs){const r=p.res[q.id];if(!r)continue;const hd=ES.hand(r,q),L=hd?[]:DED.L(r);
  if(L.length)for(const e of L)O.push({q,r,e,pt:DED.pt(e)});
  else if(r.score!==''&&r.score!=null&&+r.score<+q.pts)/* 요소가 비어 있는 0점도(점검 44) */O.push({q,r,e:null,pt:Math.round((q.pts-r.score)*100)/100})}return O}
async function dedBook(){const D=S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip).map(([p,i])=>[p,i,dedList(p)]).filter(x=>x[2].length);if(!D.length)return appAlert('점수가 깎인 학생이 없습니다(채점을 먼저 하세요).');
 let need=0;for(const[p]of D)if(!p.tk)for(const q of S.qs)if(DED.need(p.res[q.id])&&!ES.hand(p.res[q.id],q))need++;
 if(need&&await appConfirm(`스캔에서 감점 자리를 아직 찾지 않은 답안이 ${need}건 있습니다. 먼저 찾을까요?\n(이미지 AI ${need}회 · [취소]하면 그 요소는 그림 없이 사유·인용만 넣습니다)`))await DED.all(D.flatMap(([p,i])=>S.qs.map(q=>[i,q])));
 const tp=S.qs.reduce((a,q)=>a+q.pts,0),C=[...new Set(D.map(([p])=>clsOf(p)))],Q=S.qs.map(q=>q.id);let n=0,ni=0;
 const cards=[];for(const[p,i,L]of D){msg(`📕 감점자 확인집 만드는 중… ${++n}/${D.length}명`);const tot=Math.round(total(p)*100)/100,who=p.stu?`${p.stu.id||''} ${p.stu.name||''}`.trim():`${clsOf(p)} #${stuNo(i)}`;
  const items=[];for(const{q,r,e,pt}of L){ni++;let im='';const m=e&&(r.marks||[]).find(x=>x.k=='ded'&&x.e===e.no);if(m&&r.crop)try{im=await dedCut(r,m,`${e.no} −${pt}`)}catch(er){console.warn('dedCut',er)}
   items.push(`<div class="it" data-q="${esc(q.id)}"><div class="ih"><b>${esc(q.id)}번 ${e?esc(e.no):''}</b>${e?.lv?` <span class="lv">${esc(e.lv)} 수준</span>`:''} <span class="pt">−${pt}점</span>${e?` <small>${e.got}/${e.max}점</small>`:` <small>${r.score}/${q.pts}점</small>`}</div>
    <div class="why">${esc(e?e.why||'':ES.hand(r,q)?ES.HAND:String(r.comment||'').replace(/ \(같은 답안 결과 재사용\)$/,''))}</div>${e?.q?`<div class="qt">학생 글: “${esc(e.q)}”</div>`:''}${im?`<img src="${im}" alt="감점 자리">`:p.tk?`<div class="qt">쓴 답: ${esc(String(r.text||'').trim()||'(답 없음)')}</div>`:e?'<div class="nl">스캔 자리 없음(답을 쓰지 않았거나 자리를 찾지 못함)</div>':''}${r.tnote?`<div class="tn">교사 의견: ${esc(r.tnote)}</div>`:''}</div>`)}
  const txt=[who,clsOf(p),...L.map(x=>`${x.e?.why||(ES.hand(x.r,x.q)?'':x.r.comment)||''} ${x.e?.q||''}`)].join(' ');
  cards.push(`<section class="card" data-c="${esc(clsOf(p))}" data-q="${esc(JSON.stringify([...new Set(L.map(x=>x.q.id))]))}" data-t="${esc(txt.toLowerCase())}"><h2><span>${esc(who)}</span><small>${esc(clsOf(p))}${p.stu?'':' (명렬 미대조)'}</small><span class="tt">총점 ${tot} / ${tp}</span></h2>
   <div class="sc">${S.qs.map(q=>{const v=p.res[q.id]?.score;return`<span class="${v!==''&&v!=null&&+v<q.pts?'dn':''}">${esc(q.id)}번 ${v===''||v==null?'-':v}/${q.pts}</span>`}).join('')}${pfOn()&&PF.absNote(p)?`<span class="ab">📭 ${esc(PF.absNote(p))}</span>`:''}</div>${items.join('')}</section>`)}
 const B=(k,L)=>`<div class="g"><b>${k==='c'?'반':'문항'}</b><button class="on" data-${k}="">전체</button>${L.map(v=>`<button data-${k}="${esc(v)}">${esc(v)}${k==='q'?'번':''}</button>`).join('')}</div>`;
 const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>감점자 확인집 ${esc(S.cur||'전체')}</title><style>
body{font:15px/1.55 'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#111;background:#f4f5f7;margin:0}main{max-width:900px;margin:0 auto;padding:0 12px 40px}
.bar{position:sticky;top:0;z-index:2;background:#fff;border-bottom:1px solid #ddd;padding:8px 12px;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}.g{display:flex;flex-wrap:wrap;gap:4px;align-items:center}.g b{font-size:13px;color:#555;margin-right:2px}
.bar button{border:1px solid #ccc;background:#fff;border-radius:16px;padding:3px 10px;font:inherit;font-size:13px;cursor:pointer}.bar button.on{background:#1e3a8a;border-color:#1e3a8a;color:#fff}.bar input{flex:1;min-width:160px;padding:5px 9px;border:1px solid #ccc;border-radius:8px;font:inherit}#cnt{font-size:13px;color:#555}
h1{font-size:21px;margin:14px 0 4px}.card{background:#fff;border:1px solid #ddd;border-radius:10px;padding:10px 12px;margin:10px 0;break-inside:avoid}h2{display:flex;gap:8px;align-items:baseline;font-size:18px;margin:0 0 4px}h2 small{color:#666;font-weight:400;font-size:13px}h2 .tt{margin-left:auto;font-size:15px}
.sc{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px}.sc span{font-size:13px;background:#eef2ff;border-radius:6px;padding:1px 7px}.sc .dn{background:#ffe4e6;color:#9f1239;font-weight:700}.sc .ab{background:#fef3c7}
.it{border-top:1px dashed #ddd;padding:6px 0}.ih .pt{color:#e11d48;font-weight:700}.ih small,.lv{color:#666;font-size:13px}.why{margin:2px 0}.qt{background:#f6f6f6;border-radius:6px;padding:3px 8px;font-size:14px}.it img{display:block;max-width:100%;border:1px solid #ddd;border-radius:6px;margin-top:5px}.nl{font-size:13px;color:#888}.tn{color:#047857;font-size:14px}
.it.hide,.card.hide{display:none}@media print{.bar{display:none}body{background:#fff}.card{border:none;border-top:2px solid #111;border-radius:0;page-break-inside:avoid}}</style>
<div class="bar">${C.length>1?B('c',C):''}${Q.length>1?B('q',Q):''}<input id="s" placeholder="학번·이름·감점 사유 검색"><span id="cnt"></span><button onclick="print()">🖨 인쇄</button></div>
<main><h1>감점자 확인집 <small style="font-size:14px;color:#666">${esc(S.cur||'전체 학급')} · ${new Date().toLocaleDateString('ko-KR')} · 학생 ${D.length}명 · 감점 ${ni}건</small></h1>
<p style="font-size:13px;color:#555">점수가 깎인 학생만 모았습니다. 빨간 상자는 스캔에서 감점 근거가 된 자리입니다. 학생 손글씨가 들어 있으니 공개된 곳에 올리지 마세요.</p>${cards.join('')}</main>
<script>let fc='',fq='';const $$=s=>[...document.querySelectorAll(s)];function ap(){const t=document.getElementById('s').value.trim().toLowerCase();let n=0;
for(const c of $$('.card')){const qs=JSON.parse(c.dataset.q),ok=(!fc||c.dataset.c===fc)&&(!fq||qs.includes(fq))&&(!t||c.dataset.t.includes(t));c.classList.toggle('hide',!ok);if(ok)n++;for(const i of c.querySelectorAll('.it'))i.classList.toggle('hide',!!fq&&i.dataset.q!==fq)}
document.getElementById('cnt').textContent=n+'명';}
for(const b of $$('.bar button[data-c],.bar button[data-q]'))b.onclick=()=>{const k=b.dataset.c!=null?'c':'q';$$('.bar button[data-'+k+']').forEach(x=>x.classList.toggle('on',x===b));if(k=='c')fc=b.dataset.c;else fq=b.dataset.q;ap()};
document.getElementById('s').oninput=ap;ap();<\/script></html>`;
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([html],{type:'text/html'}));a.download=`감점자확인집_${(S.cur||'전체').replace(/[\\/:*?"<>|]/g,'_')}.html`;a.click();msg(`📕 감점자 확인집을 저장했습니다(학생 ${D.length}명 · 감점 ${ni}건). 브라우저로 열어 반·문항 단추로 골라 보고 인쇄할 수 있습니다.`)}
/* 행별 채점기준: 접어 두고, 한 행에서 펼치면 같은 문항의 모든 행이 펼쳐짐(이 브라우저에 기억) */
let CRO=(()=>{try{return JSON.parse(localStorage.crOpen||'{}')||{}}catch{return{}}})();
function crTog(d,id){const v=d.open;if(!!CRO[id]===v)return;CRO[id]=v;try{localStorage.crOpen=JSON.stringify(CRO)}catch{}document.querySelectorAll('#list details.cr').forEach(x=>{if(x.dataset.q===id&&x.open!==v)x.open=v})}
/* 전사문 칸 높이를 글 길이에 맞춤(안쪽 스크롤 없이 한눈에) — CSS field-sizing 지원 브라우저는 CSS만으로 */
const FS=(()=>{try{return CSS.supports('field-sizing','content')}catch{return false}})();
function fitTa(t){if(FS||!t)return;t.style.height='auto';t.style.height=Math.min(t.scrollHeight+2,innerHeight*.4)+'px'}
function fitAll(){if(FS)return;const L=[...document.querySelectorAll('#list .row textarea')];L.forEach(t=>t.style.height='auto');const H=L.map(t=>t.scrollHeight);L.forEach((t,k)=>t.style.height=Math.min(H[k]+2,innerHeight*(pfOn()?.72:.4))+'px')}
function render(auto){if(auto===true&&typing()){needR=true;clsBar();return}needR=false;VIEW=curStep()==5?'blank':'normal';if(PAT&&!qIn(PAT.q))PAT=null;/* 5단계 빈칸·모름 확인 = 캡처 모아 보기 */clsBar();fillQf();fillTf();fillPf();navRender();qpRender();qstrip();
 const FF=$('#ff').value,[TQ,TT]=($('#tf').value||'').split('|||'),vis=(r,q)=>(!PAT||q.id===PAT.q&&!!r&&isGraded(r,q)&&gKey(r)===PAT.k)&&(!TT||(q.id===TQ&&(r?.tags||[]).includes(TT)))&&(!FF||(FF=='amb'?!!r?.amb&&!r.checked:FF=='unv'?hasT(r)&&!r.tok:FF=='regr'?needGrade(r,q):FF=='smp'?!!r?.sample:FF=='unc'?hasT(r)&&PF.uncT(r.text):FF=='sum'?ES.off(r,q):FF=='abs'?!!(r?.abs?.length||r?.none):needCheck(r))),tp=S.qs.reduce((s,q)=>s+q.pts,0),b=Math.max(0,num('blind')),F=$('#qf').value,F1=qOne(),FP=$('#pf').value,SQ=S.qs.filter(q=>qIn(q.id)),hasTpl=Object.keys(S.tpl).length;
 $('#list').className=pfOn()?'pfv'+(chk('showcrit')&&!F1?'':' nocrit'):(chk('showcrit')&&!F1?'':'nocrit')+(chk('capTop')?'':' side');/* v31 수행평가: 스캔을 왼쪽에 크게, 전사·점수는 오른쪽 *//* 문항을 하나 고르면 기준은 위쪽 패널에만 */
 const IDX=S.pages.map((p,i)=>i).filter(i=>{const p=S.pages[i];if(!inCls(p)||(FP&&+FP-1!==i))return false;return!((FF||TT||PAT)&&(p.skip||!SQ.some(q=>vis(p.res[q.id],q))))}),CL=[...new Set(IDX.map(i=>clsOf(S.pages[i])))],big=!S.cur&&IDX.length>BIGN&&CL.length>1;
 {const on=!!(FP||F||FF||TT||PAT);$('#patf').innerHTML=PAT?`🧩 ${esc(PAT.q)}번 패턴 ${patChips(PAT.k)} <button class="lnk" onclick="PAT=null;render()" title="패턴 필터 해제">✕</button>`:'';$('#freset').hidden=!on;$('#fstat').textContent=on?`표시 학생 ${IDX.length}명`:''}const SHOW=big?IDX.filter(i=>clsOf(S.pages[i])===CL[0]):IDX,pgr=CL.length>1||S.cur?clsNav(IDX,CL,big):'';
 $('#list').innerHTML=(window.ES?.bar()||'')+pgr+(SHOW.map(i=>{const p=S.pages[i];
  if(p.skip)return`<section class="card sk"><header><img class="thumb" src="${p.img}" onclick="zoomPage(${i})"><b>${esc(labN(i))}</b><small>${esc(p.file)} ${p.idx}쪽 · ${p.dup?'🔁 중복(두 번 올림)':'제외됨'}</small><span class="sp"></span><button class="btn ghost sm" onclick="tg(${i})">포함하기</button></header></section>`;
  const sum=S.qs.reduce((s,q)=>s+(+p.res[q.id]?.score||0),0),src=p.layout?(p.lsrc=='manual'?['man','직접 지정 영역']:['ai','AI 인식 영역']):p.tk?['tpl','태블릿 답']:hasTpl?['tpl','공통 템플릿']:['none','영역 미정'];
  const PI=pgIssues(i);return`<section class="card"><header>${pgsOf(p).map((g,k)=>`<img class="thumb" src="${g.img}" onclick="zoomPage(${i},${k})" title="${pgN(p)>1?k+1+'쪽 ':''}원본 크게 보기">`).join('')}<b>${esc(NM.has()?lab(i):labN(i))}</b>${NM.badge(i)}<small>${esc(pgTxt(p))}</small>${pgN(p)>1||PI.length?`<button class="btn ghost sm${PI.length?' warnb':''}" onclick="pgOpen(${i})" title="${esc(PI.join(' / ')||'이 학생의 쪽 순서·묶음 확인')}">📑 ${pgN(p)}쪽${PI.length?' ⚠':''}</button>`:''}<span class="tag ${src[0]}">${src[1]}</span><span class="sum">합계 <b>${Math.round(sum*100)/100}</b> / ${tp}</span><span class="sp"></span>${SR.has(i)?`<button class="btn ghost sm" onclick="SR.view(${i})" title="이 학생이 낸 활동 자기 보고서(채점 근거)·세특 초안">📝 보고서</button>`:''}
   ${b||pfOn()?`<button class="btn ghost sm" onclick="hdTog(${i})" title="학반·번호·이름 칸 보기 (화면에서만, API로 보내지 않음)">👤 ${hdOn(i)?'이름 숨기기':'이름 보기'}</button>`:''}${pfOn()&&PF.flags(p).length?`<button class="btn grn sm" onclick="PF.okNext(${i})" title="이 학생의 ❓ 글자·⚠ 애매 수준·👤 이름을 지금 그대로 확인하고 다음 확인할 학생으로 (단축키: 카드 밖에서 Shift+Enter)">✔ 확인 · 다음 ▶</button>`:pfOn()&&PF.nextI(i)>=0?`<button class="btn ghost sm" onclick="PF.goStu(PF.nextI(${i}))" title="다음 확인할 학생">다음 확인할 학생 ▶</button>`:''}${S.qs.some(q=>hasT(p.res[q.id])&&!p.res[q.id].tok)?`<button class="btn ghost sm" onclick="tokPage(${i})" title="이 장의 전사를 모두 확인 처리">✔ 전사 모두 확인</button>`:''}<details class="menu sm"><summary class="btn ghost" title="이 장 관련 작업">⋯</summary><div>
   ${p.tk?'':`<button onclick="layOpen(-1,null,${i})">📐 영역 편집 <small>이 장을 배경으로 전체 학급 공통 영역</small></button>
   <button onclick="pageRun(${i})">🔍 이 장 다시 전사</button>
   <button onclick="redetect(${i})">🤖 AI 영역 재인식 <small>이 장만</small></button>`}
   <button onclick="zoomPage(${i})">🖼 ${p.tk?'답 카드':'원본 쪽'} 크게 보기</button>
   ${p.tk?'':`<button onclick="pgOpen(${i})">📑 쪽 묶음·순서 확인 <small>쪽 옮기기·나누기·합치기</small></button>`}
   <button class="danger" onclick="tg(${i})">🚫 이 쪽 제외</button></div></details></header>`+
  (pfOn()&&hdOn(i)?PF.hdHtml(p):b&&hdOn(i)?`<div class="hdw"><div class="hd" style="aspect-ratio:${p.w}/${(p.h*b/100)||1}"><img src="${p.img}"></div><small>화면 표시용 · API로 보내지 않음</small></div>`:'')+
  `<div class="row hdr"><b>답안 캡처</b><b>전사 (수정 가능) · 키워드</b><b class="cr" style="background:none;border:0;padding:0">채점기준</b><b>점수</b></div>`+
  SQ.filter(q=>vis(p.res[q.id],q)).map(q=>{const r=p.res[q.id]||{},a=`${i},${ja(q.id)}`;return`<div class="row"><div class="cap">${r.crop?`<div class="cw"><img class="crop" src="${r.crop}" onclick="ZE.open(${a})" title="눌러서 크게 보고 바로 고치기">${PF.markHtml(r,i,q.id)}</div>`:r.miss?.length?`<small class="pgw">⚠ 이 학생 답안지에 ${r.miss.join('·')}쪽이 없어 잘라내지 못했습니다 — <button class="lnk" onclick="pgOpen(${i})">📑 쪽 묶음 확인</button></small>`:'<small>영역 없음 — "영역 조정"에서 지정</small>'}${TK.figs(p,q.id)}${p.tk?'':`<button class="lnk" onclick="layOpen(-1,${ja(q.id)},${i})" title="모든 학급에 함께 적용됩니다">📐 영역 조정</button>`} <button class="lnk" onclick="GA.at(${a},1)" title="이 답안을 오른쪽 채점 AI 채팅에서 묻습니다(이름·학번은 보내지 않음)">💬 AI에 묻기</button></div>
   <div><textarea oninput="fitTa(this);liveUp(this,${ja(q.kw)});upd(${a},'text',this.value)" onkeydown="taKey(event,this,${a})" data-k="${i}_${S.qs.indexOf(q)}" placeholder="${r.blank&&!r.text?'빈 답안으로 판단해 AI를 부르지 않았습니다. 글씨가 있으면 🔍 다시 전사 (Ctrl+Enter = 빈 답안 맞음)':'④ 전사 실행 후 손글씨 전사가 여기에 들어갑니다. 고친 뒤 Ctrl+Enter = 확인하고 다음 답안으로'}">${esc(r.text)}</textarea><div class="kwl"><label class="idk${r.idk?' on':''}" title="학생이 모른다고 쓴 답안: 체크하면 전사 확인 처리하고, AI에 보내지 않고 0점(다시 전사에서도 제외) · 단축키 Alt+M"><input type="checkbox" ${r.idk?'checked':''} onchange="idkSet(${a},this.checked)"> 🤷 모름</label><div class="kws">${kwHtml(q.kw,r.text)}</div></div>${r.xd?.length&&!r.tok?`<div class="ambw" title="교차 전사(${esc(r.xm||"")})와 낱말이 다른 곳 — 첫 전사에 (?)를 붙였습니다. 스캔을 보고 고치세요">🔍 교차 전사와 다른 곳 ${r.xd.length}: ${r.xd.slice(0,6).map(([a,b])=>`${esc(a)} ↔ ${esc(b||"(없음)")}`).join(" · ")}</div>`:""}${typeOf(q)!='text'?`<div class="mprev">${mathPrev(r.text)}</div>`:''}${typeOf(q)=='math'?mxHtml(q,r):''}${r.comment&&!r.elems?.length&&!isRub(q)?`<div class="cmt">🤖 ${esc(r.comment)}</div>`:''}${isRub(q)?rubHtml(r,q,i):''}${r.elems?.length&&!isRub(q)?`<div class="elg">${/재사용\)$/.test(r.comment||'')?'<div class="el" style="grid-template-columns:1fr;color:var(--mut)">♻ 같은 답안 결과 재사용</div>':''}${r.elems.map((e,k)=>{const h=half(e.max/2),B=[['✔',e.max,'만점'],['◐',h,'절반'],['✘',0,'0점']];return`<div class="el${e.ai!=null&&e.ai!==e.got?' te':''}"><b>${esc(e.no)}</b><span class="ew">${esc(e.why)||(e.max&&e.got>=e.max?'<i style="color:#94a3b8;font-style:normal">인정</i>':'')}${e.re?` <small class="ere" title="#${esc(e.re)} 태그 재채점 때 이 요소만 다시 채점(다른 요소는 이전 결과 그대로)">↻ 이 요소만 재채점</small>`:''}${e.ai!=null&&e.ai!==e.got?` <small>(AI ${e.ai}점 → 교사 수정)</small>`:''}</span><span class="ep">${e.got}<small>/${e.max}</small></span><span class="eb">${B.map(([s2,v,t])=>`<button class="${e.got===v?'on':''}" title="${esc(e.no)} ${t}(${v}점)" onclick="elemSet(${a},${k},${v})">${s2}</button>`).join('')}</span></div>`}).join('')}</div>`:''}${ES.note(r,q)}${ES.row(r,q,a)}${r.amb&&!r.checked?`<div class="ambw">⚠ 모호: ${esc(r.ambWhy||'채점 기준만으로 판단하기 어려움')}${r.ambTag?` <span class="chip" onclick="tagGo(${ja(q.id)},${ja(r.ambTag)})" title="이 태그 답안만 보기 · 위쪽 🏷 모호 태그에서 태그 전체 판정">#${esc(r.ambTag)}</span>`:''}<div class="ambd"><button class="btn sm grn" onclick="ambDecide(${a},'ok')" title="애매한 부분을 인정 — 채점은 모호 처리를 다 마친 뒤 ⚡ 일괄 채점 때 한 번에">✔ 인정</button><button class="btn sm amb" onclick="ambDecide(${a},'part')" title="애매한 요소 점수의 절반만 인정 — 채점은 ⚡ 일괄 채점 때">◐ 부분 인정</button><button class="btn sm red" onclick="ambDecide(${a},'no')" title="애매한 부분을 인정하지 않음 — 채점은 ⚡ 일괄 채점 때">✘ 불인정</button><button class="btn ghost sm" onclick="ansTag(${a})" title="이 답안의 태그만 바꾸기">🏷 태그 변경</button><label title="이 판정을 모호 태그의 규칙으로 저장하고, 같은 태그가 붙은 답안만 다시 채점합니다(태그가 없으면 채점기준에 추가)"><input type="checkbox" id="ambAll_${i}_${S.qs.indexOf(q)}"> 같은 태그 모두 적용</label></div></div>`:''}${r.ruling&&!(r.amb&&!r.checked)?`<div class="ambw rul">👩‍🏫 교사 판정: <b>${esc(r.ruling)}</b>${r.pend?` <span class="chip pend" title="모호 처리를 다 마치면 ⚡ 일괄 채점 때 다시 채점합니다">⏳ 채점 대기</span>`:''}${r.ambOrig?.why?` · 쟁점: ${esc(r.ambOrig.why)}`:''}${r.ambOrig?.tag?` <span class="chip" onclick="tagGo(${ja(q.id)},${ja(r.ambOrig.tag)})">#${esc(r.ambOrig.tag)}</span>`:''}<div class="ambd">${[['ok','✔ 인정','grn'],['part','◐ 부분 인정','amb'],['no','✘ 불인정','red']].map(([v,n,c])=>`<button class="btn sm ${r.rulingV==v?c:'ghost'}" ${r.rulingV==v?'disabled title="현재 판정"':`title="${n.slice(2)}(으)로 판정을 바꾸고 다시 채점"`} onclick="ambDecide(${a},'${v}')">${n}</button>`).join('')}<button class="btn ghost sm" onclick="ambUndo(${a})" title="교사 판정을 지우고 AI 판단으로 다시 채점">↺ 판정 취소</button><button class="btn ghost sm" onclick="ansTag(${a})" title="이 답안의 태그만 바꾸기">🏷 태그 변경</button><label title="바꾼 판정을 이 태그의 규칙으로 저장하고, 같은 태그 답안만 다시 채점"><input type="checkbox" id="ambAll_${i}_${S.qs.indexOf(q)}"> 같은 태그 모두 적용</label></div></div>`:''}${(r.tags||[]).length&&!(r.amb&&!r.checked)?`<div class="tagl">🏷 ${r.tags.map(t=>`<span class="chip" onclick="tagGo(${ja(q.id)},${ja(t)})">#${esc(t)}</span>`).join('')}</div>`:''}${r.chg!=null&&!r.checked?`<div class="ambw">↻ 다시 채점해 점수 바뀜 (${reEl(r).length?esc(reElTxt(r)):'기준·전사 변경'}): ${r.chg} → ${r.score}</div>`:''}${r.tEdit||r.ruling||r.tnote?`<div class="tnote${r.tnote?'':' need'}"><b>✍ 교사 수정 사유</b><input id="tn_${i}_${S.qs.indexOf(q)}" value="${esc(r.tnote||'')}" placeholder="무엇을 왜 고쳤는지 (예: ③ '유도'가 없어도 전류가 흐른다고 쓰면 인정) — AI가 이후 채점에 참고" oninput="tnSet(${a},this.value)"></div>`:''}${r.err?`<div class="err">⚠ ${esc(r.err)}</div>`:''}</div>
   <details class="cr" data-q="${esc(q.id)}" ${CRO[q.id]?'open':''} ontoggle="crTog(this,${ja(q.id)})"><summary>📋 ${esc(q.id)}번 채점기준</summary><div class="crb">${critTxt(q)?(typeOf(q)=='text'?esc(critTxt(q)):mathHtml(critTxt(q))):'<i>채점기준 없음(전사만)</i>'}</div></details>
   <div class="sc"><div><b>${esc(q.id)}번</b>${typeOf(q)!='text'?` <span class="tag">${typeOf(q)=='math'?'수식':isRub(q)?'수행':'그림'}</span>`:''} <input type="number" step=".5" min="0" max="${q.pts}" value="${r.score??''}" placeholder="-" onchange="upd(${a},'score',this.value===''?'':+this.value)"> / ${q.pts}</div>
    ${ES.qb(q,a)}<div class="stc" id="st_${i}_${S.qs.indexOf(q)}">${stCell(r,q,i)}</div></div></div>`}).join('')+'</section>'}).join('')+pgr||
  `<div class="empty"><b>시작하기</b><ol><li>${S.kind=='perf'?'① 활동과 채점기준(루브릭) 입력 — 문제지·모범답안은 있을 때만':'① 문제·기준 업로드 (또는 "채점기준 편집"에서 직접 입력)'}</li><li>② 답안지 PDF·이미지 업로드</li><li>③ 답안 영역 편집 — 표 구분선 자동 스캔·AI 인식·드래그로 템플릿 만들기 (건너뛰면 ④에서 AI가 찾음)</li><li>④ 전사(OCR) 실행 → 전사문 확인·수정 (Ctrl+Enter = 확인하고 다음)</li><li>⑤ 채점 실행 → 모호·점수 변경 확인 → 엑셀 저장</li></ol></div>`);if(VIEW==='blank'){$('#list').className='';$('#list').innerHTML=blankGrid()}fitAll();try{stepRender()}catch(e){console.error(e);msg('단계 안내 표시 오류: '+e.message)}if($('#zme')?.open)ZE.sideUp();GA.sync()}
const ambN=id=>S.pages.reduce((s,p)=>s+(!p.skip&&inCls(p)&&needCheck(p.res[id])?1:0),0);
function fillQf(force){const e=$('#qf'),v=e.value,M=(S.qMulti||[]).filter(id=>S.qs.some(q=>q.id===id)),k=(S.cur||'')+S.qs.map(q=>q.id+'|'+q.pts+'|'+ambN(q.id)).join()+'|'+M.join();
 if(force||e.dataset.k!==k){e.innerHTML='<option value="">전체 문항</option>'+S.qs.map(q=>`<option value="${esc(q.id)}">${esc(q.id)}번 (${q.pts}점)${ambN(q.id)?` ⚠${ambN(q.id)}`:''}</option>`).join('')+
  (M.length>=2?`<option value="${QM}">☑ ${esc(M.join(', '))}번 (${M.length}개)</option>`:'')+(S.qs.length>=2?'<option value="__pick">☑ 여러 문항 고르기…</option>':'');e.dataset.k=k}
 e.value=v===QM&&M.length>=2||S.qs.some(q=>q.id==v)?v:'';e.dataset.prev=e.value}
function fillPf(){const e=$('#pf'),v=e.value,k=(S.cur||'')+'|'+S.pages.map(p=>clsOf(p)+p.file+p.idx+p.skip+pgN(p)).join();if(e.dataset.k!==k){e.innerHTML='<option value="">전체 학생</option>'+S.pages.map((p,i)=>inCls(p)?`<option value="${i+1}">${esc(labN(i))} (${esc(pgTxt(p))})</option>`:'').join('');e.dataset.k=k}e.value=[...e.options].some(o=>o.value==v)?v:''}
/* 진행 현황: 문항·답안 수와 전사·확인·채점 비율(전체 학급, 제외한 쪽 빼고) */
function stepsLine(){const P=S.pages.filter(p=>!p.skip);if(!S.qs.length&&!P.length)return;let n=0,t=0,k=0,g=0,gn=0;
 for(const p of P)for(const q of S.qs){const r=p.res[q.id];if(layout(p)&&!layout(p)[q.id])continue;n++;if(hasT(r)){t++;if(r.tok)k++}if(!onlyMode(q)){gn++;if(isGraded(r,q))g++}}
 const pc=(a,b)=>b?Math.round(100*a/b)+'%':'-';$('#steps').innerHTML=`문항 <b>${S.qs.length}</b> · 답안 <b>${P.length}</b>명 · 영역 <b>${Object.keys(S.tpl).length?'템플릿':P.some(p=>p.layout)?'장별':'미정'}</b> · 전사 <b>${pc(t,n)}</b> · 확인 <b>${pc(k,t)}</b> · 채점 <b>${pc(g,gn)}</b>`}
function clsBar(){stepsLine();const C=classes(),el=$('#clsbar');if(S.cur&&!C.includes(S.cur))S.cur='';if(!C.length){el.innerHTML='';return}
 const st=c=>{const P=S.pages.filter(p=>!p.skip&&(!c||clsOf(p)===c)),d=P.filter(p=>S.qs.some(q=>p.res[q.id]?.crop)&&S.qs.every(q=>{const r=p.res[q.id];return!r?.crop||isDone(r,q)})).length;return`${P.length}명${d?` · 완료 ${d}`:''}`};
 el.innerHTML='<b>학급</b>'+['',...C].map(c=>`<button class="ct${(S.cur||'')===c?' on':''}" onclick="setCls(${ja(c)})">${c?esc(c):'전체'} <small>${st(c)}</small></button>`).join('')+
  (S.cur?`<span class="sp"></span><button class="btn ghost sm" onclick="clsRename()">학급 이름 바꾸기</button><button class="btn ghost sm" style="color:var(--red)" onclick="clsDel()">이 학급 삭제</button>`:'')}
function fReset(){PAT=null;$('#pf').value='';$('#qf').value='';$('#ff').value='';$('#tf').value='';PG=0;render()}
function setCls(c){S.cur=c;$('#pf').value='';PG=0;render();save()}
