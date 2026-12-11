/* ===== 시험 원안 검토(평가 관리자용, v14) =====
   과목별 출제 교사가 보낸 원안(시험 백업 .json · 정답·배점표 .xlsx · 교사용/학생용 .hwpx)을 모아 자동 점검하고, 문항별 의견·상태·기록을 남김.
   자료: DB 'essay-grader-exam'의 'k' 저장소 'R:검토id' = 검토 자료, 'img' 저장소 'R:검토id:그림id' = 원안 그림
   R = {ver:1, id, info:{year,sem,round,who}, rules:{...XR_RULES}, chk:[점검표 문장], subs:[과목], refs:[비교 자료], log:[{at,t}]}
   과목 S = {id, X(시험 자료, 양식 제외), std:[성취기준], at, file, rv(검토 차수), st(상태), gen(종합 의견), notes:{문항id:{t,done}}, ck:{점검표 번호:true|false}, ack:{점검 key:메모},
     prev:{X,at,rv}(바로 앞 원안), xlsx:{name,at,iss:[]}, hT/hS:{name,at,enc,iss:[],n}(한글 파일 대조 결과), ai:{at,iss:[]}, log:[{at,t}]}
   점검 결과 = {sev:'err'|'warn'|'info', cat, item(문항id|''), no('3번'), t, key} — 계산은 화면 그릴 때마다(저장 안 함). 한글 파일 대조는 암호가 필요해 결과만 저장. */
const XR_RULES={total:100,ansDev:2,maxRun:2,diffOn:true,diff:{상:20,중:50,하:30},diffTol:15,saMin:0,simIn:0.6,simX:0.7,simRef:0.6,numOrder:true,stdMax:40,needEnc:true,typo:true};
const XR_CHK=['교육과정 성취기준과 수업에서 다룬 범위 안에서 출제했다','시판 참고서·문제집·인터넷 자료·이전 기출 문항을 그대로 옮기지 않았다','정답이 하나뿐이고 정답 시비 가능성이 없다(복수 정답·정답 없음 확인)','발문·선지·자료에 오탈자·표기 오류가 없다','특정 학급·학생에게 유리한 문항(수업 중 미리 알려 준 문항 등)이 없다','서술형 모범답안과 채점기준(부분 점수 포함)이 구체적이다','그림·표가 선명하고 인용 자료는 출처를 밝혔다','학생용 파일에 정답·모범답안·채점기준이 없다'];
const XR_ST=['접수','검토 중','수정 요청','수정본 접수','승인'],XR_STC={'접수':'#64748b','검토 중':'#2f5597','수정 요청':'#c0392b','수정본 접수':'#9a5b00','승인':'#22764a'};
const XR_CAT=['기본 정보','문항 수·배점','정답','형식','서술형','성취기준','난이도','중복·유사','파일 대조','AI 내용 확인'];
const XR_SEV={err:['오류','#c0392b'],warn:['확인','#9a5b00'],info:['참고','#5b6472']};
const XRGC=new WeakMap();let XRC=null,XRSUB='',XRTAB='chk',XRIMG={},xrsT=0,XRFILT='open',XRPW='';
function xrWith(S,fn){const oX=XC,oI=XIMG,oL=STDL.list;XC=S.X;XIMG=XRIMG[S.id]||{};const ids=new Set(oL.map(s=>s.id));STDL.list=[...(S.std||[]).filter(s=>!ids.has(s.id)),...oL];if(S.std)for(const s of S.std){const k=STDL.list.findIndex(x=>x.id===s.id);if(k>=0&&!STDL.list[k].code&&s.code)STDL.list[k]=s}
 try{return fn()}finally{XC=oX;XIMG=oI;STDL.list=oL}}
const XR={
 name(R){const I=R?.info||{};return`${I.year||''}학년도 ${I.sem||''}학기 ${I.round||1}차 정기시험 원안 검토`.trim()},
 sub:id=>XRC?.subs.find(s=>s.id===id),
 subName(S){const I=S.X?.info||{};return`${I.subj||'(과목 없음)'}${I.grade?' '+I.grade+'학년':''}`},
 teachers(S){const M=S.X?.members||[];return M.filter(m=>m.role!=='검토').map(m=>m.name).filter(Boolean).join(', ')||'-'},
 log(S,t){const e={at:Date.now(),t,who:XRC.info.who||''};(S?S.log||(S.log=[]):XRC.log).push(e)},
 /* ---------- 저장 ---------- */
 save(now){if(!XRC)return Promise.resolve();clearTimeout(xrsT);const f=async()=>{try{await xtx('k','readwrite',s=>{s.put(clone(XRC),'R:'+XRC.id)});const w=WS.list.find(x=>x.id===XRC.id);if(w){w.upd=Date.now();wsSaveIdx().catch(()=>{})}const e=$('#xrsave');if(e)e.textContent='저장됨 '+new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}catch(e){await appAlert('⚠ 검토 자료 저장 실패: '+e.message)}};
  if(now)return f();xrsT=setTimeout(f,600);return Promise.resolve()},
 async enter(w,isNew){XRC=(await xtx('k','readonly',s=>s.get('R:'+w.id)))||null;
  if(!XRC){XRC={ver:1,id:w.id,info:{year:w.year||new Date().getFullYear(),sem:w.sem||1,round:w.round||1,who:''},rules:clone(XR_RULES),chk:[...XR_CHK],subs:[],refs:[],log:[]};await XR.save(true)}
  XRC.rules={...clone(XR_RULES),...(XRC.rules||{})};XRC.refs=XRC.refs||[];XRC.chk=XRC.chk||[...XR_CHK];XRIMG={};
  for(const S of XRC.subs)await XR.loadImgs(S);
  XRSUB='';XRTAB='chk';WSCUR=null;WS.last=w.id;wsSaveIdx().catch(()=>{});document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  $('#home').hidden=true;document.body.classList.remove('home');document.body.classList.add('xmode');$('#xrw').hidden=false;document.title=XR.name(XRC)+' — 통합 평가 도우미';XR.render()},
 async loadImgs(S){const o={};for(const it of S.X.items||[])for(const m of it.imgs||[]){const b=await xtx('img','readonly',s=>s.get('R:'+XRC.id+':'+m.id));if(b)o[m.id]={blob:b,url:URL.createObjectURL(b),data:new Uint8Array(await b.arrayBuffer())}}XRIMG[S.id]=o},
 async leave(){if(!XRC)return;await XR.save(true);for(const o of Object.values(XRIMG))for(const c of Object.values(o))if(c.url)URL.revokeObjectURL(c.url);XRIMG={};XRC=null;XRPW='';$('#xrw').hidden=true;document.body.classList.remove('xmode')},
 async del(id){const keys=await xtx('img','readonly',s=>s.getAllKeys());await xtx('k','readwrite',s=>{s.delete('R:'+id)});const D=keys.filter(k=>typeof k==='string'&&k.startsWith('R:'+id+':'));if(D.length)await xtx('img','readwrite',s=>{for(const k of D)s.delete(k)})},
 async stat(id){try{const R=await xtx('k','readonly',s=>s.get('R:'+id));if(!R)return'비어 있음';const n=R.subs.length,ok=R.subs.filter(s=>s.st==='승인').length;return`과목 ${n}${n?` · 승인 ${ok}/${n}`:''}`}catch{return''}},
 /* ---------- 글자 다루기 ---------- */
 txt(s){return XM.tokens(s).map(g=>g.k==='m'?g.t:g.k==='r'?g.t.split('|')[0]:g.k==='f'?XM.ftx(g.t):g.k==='p'?'':g.t).join('')},
 itemTxt(it){const P=[it.stem,it.tbl,it.type==='exp'?it.exp:'',...(it.box||[]).map(b=>b.t),...(it.type==='dialog'?(it.dia||[]).map(d=>d.t):[]),...(it.kind==='mc'&&!XM.isCombo(it)&&it.type!=='blank'?(it.ch||[]):[]),...(it.type==='blank'?(it.chb||[]).flat():[]),...(it.subs||[]).map(s=>s.t)];
  let a=String(it.ask||'');if(Object.values(XASK).includes(a.trim()))a='';return XR.txt([...P,a].filter(Boolean).join(' '))},
 norm:s=>String(s||'').toLowerCase().replace(/\\(left|right|mathrm|text|displaystyle)/g,'').replace(/[\s.,·:;!?'"“”‘’()\[\]{}<>〈〉「」『』《》\-–—~…\/\\|^_=+*%$#@&]/g,''),
 /* 비슷함 재기: 한글 등은 글자 3개 묶음, 영어가 대부분이면 낱말 2개 묶음 */
 grams(s){s=String(s||'');const lat=(s.match(/[A-Za-z]/g)||[]).length,han=(s.match(/[가-힣]/g)||[]).length,o=new Set();
  if(lat>han*2&&lat>40){const w=s.toLowerCase().match(/[a-z0-9']+/g)||[];for(let i=0;i<w.length-1;i++)o.add(w[i]+' '+w[i+1]);return o}
  const n=XR.norm(s);for(let i=0;i<n.length-2;i++)o.add(n.slice(i,i+3));return o},
 sim(A,B){if(A.size<10||B.size<10)return 0;let c=0;const[s,l]=A.size<B.size?[A,B]:[B,A];for(const g of s)if(l.has(g))c++;const dice=2*c/(A.size+B.size),cont=c/s.size;return Math.max(dice,s.size>=30?cont*0.85:0)},
 /* 선지 하나가 수(분수·음수 포함, 단위 허용)이면 그 값 */
 numOf(c){let t=XR.txt(c).replace(/\s/g,'').replace(/[−–]/g,'-').replace(/\\(left|right|,|;|!)/g,'');let sg=1;if(t.startsWith('-')){sg=-1;t=t.slice(1)}
  let m=/^\\[dt]?frac\{(\d+(?:\.\d+)?)\}\{(\d+(?:\.\d+)?)\}([a-zA-Z가-힣%°]*)$/.exec(t);if(m)return sg*(+m[1])/(+m[2]);
  m=/^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?([a-zA-Z가-힣%°]*|\^\{?\d\}?[a-zA-Z]*)$/.exec(t);if(m&&!/\^/.test(m[3]))return sg*(+m[1])/(m[2]?+m[2]:1);return null},
 /* ---------- 자동 점검 ---------- */
 check(S){return xrWith(S,()=>XR.checkIn(S))},
 checkIn(S){const X=S.X,I=X.info||{},D=X.dz||{},R=XRC.rules,MC=X.items.filter(i=>i.kind==='mc'),SA=X.items.filter(i=>i.kind==='sa'),f=XM.fmt,o=[];
  const no=it=>it?(it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it)):'';
  const add=(sev,cat,it,t,code)=>o.push({sev,cat,item:it?.id||'',no:no(it),t,key:`${cat}|${it?.id||''}|${code||t}`});
  /* 기본 정보 */
  const miss=[['subj','과목'],['grade','학년'],['date','시험일'],['period','교시'],['code','과목 코드']].filter(([k])=>!String(I[k]||'').trim()).map(x=>x[1]);
  if(miss.length)add('warn','기본 정보',null,`시험 정보가 비어 있습니다: ${miss.join(', ')}`,'info');
  const M=X.members||[];if(!M.length)add('warn','기본 정보',null,'출제·검토 교사 명단이 없습니다(① 설계의 출제 교사).','mem');
  else{if(!M.some(m=>m.role==='검토'))add('warn','기본 정보',null,'과목 안 검토 교사(역할 "검토")가 없습니다.','mem2');if(M.some(m=>!String(m.name||'').trim()))add('info','기본 정보',null,'이름이 빈 교사가 있습니다.','mem3')}
  const noBy=X.items.filter(i=>!i.by);if(M.length&&noBy.length)add('info','기본 정보',null,noBy.length===X.items.length?'모든 문항에 출제 교사가 지정되지 않았습니다(공동 출제 시 문항별 출제 교사 확인용).':`출제 교사가 지정되지 않은 문항: ${noBy.map(no).join(', ')}`,'by');
  /* 문항 수·배점 */
  if(D.mcN!=null&&MC.length!==+D.mcN)add('warn','문항 수·배점',null,`객관식이 ${MC.length}문항입니다(설계 ${D.mcN}문항).`,'mcN');
  if(D.saN!=null&&SA.length!==+D.saN)add('warn','문항 수·배점',null,`서술형이 ${SA.length}문항입니다(설계 ${D.saN}문항).`,'saN');
  const sMc=MC.reduce((a,i)=>a+(+i.pts||0),0),sSa=SA.reduce((a,i)=>a+XM.saPts(i),0),tot=Math.round((sMc+sSa)*10)/10;
  if(Math.abs(tot-R.total)>0.01)add('err','문항 수·배점',null,`총점이 ${f(tot)}점입니다(기준 ${R.total}점). 객관식 ${f(sMc)} + 서술형 ${f(sSa)}`,'tot');
  if(D.mcPts!=null&&Math.abs(sMc-D.mcPts)>0.01&&Math.abs(tot-R.total)<=0.01)add('warn','문항 수·배점',null,`객관식 배점 합이 ${f(sMc)}점으로 설계(${D.mcPts}점)와 다릅니다.`,'mcP');
  if(R.saMin>0&&tot>0&&sSa/tot*100<R.saMin-0.01)add('warn','문항 수·배점',null,`서술형 배점 비율이 ${Math.round(sSa/tot*100)}%로 기준(${R.saMin}% 이상)보다 낮습니다.`,'saMin');
  for(const it of MC){const p=+it.pts||0;if(p<=0)add('err','문항 수·배점',it,'배점이 없습니다.','p0');else if(Math.round(p*10)!==Math.round(p*10*1000)/1000)add('warn','문항 수·배점',it,`배점 ${p}점이 소수 첫째 자리를 넘습니다.`,'pd')}
  for(const it of SA){const sp=XM.saPts(it);if(sp<=0)add('err','문항 수·배점',it,'배점이 없습니다.','p0');(it.subs||[]).forEach((s,k)=>{if(!(+s.pts>0))add('err','문항 수·배점',it,`소문항 ${XM.no(it)}-${k+1}의 배점이 없습니다.`,'sp'+k)});if(+it.pts>0&&(it.subs||[]).length&&Math.abs(+it.pts-it.subs.reduce((a,s)=>a+(+s.pts||0),0))>0.01)add('warn','문항 수·배점',it,`문항 배점(${it.pts}점)과 소문항 배점 합(${f(it.subs.reduce((a,s)=>a+(+s.pts||0),0))}점)이 다릅니다.`,'spsum')}
  const byD={};for(const it of MC){const d=it.diff||'중';(byD[d]=byD[d]||[]).push(it)}
  for(const[d,A]of Object.entries(byD)){const ps=[...new Set(A.map(i=>f(+i.pts||0)))];if(ps.length>1)add('info','문항 수·배점',null,`난이도 '${d}' 객관식 배점이 서로 다릅니다: ${ps.map(p=>p+'점('+A.filter(i=>f(+i.pts||0)===p).map(no).join(',')+')').join(' / ')}`,'dp'+d)}
  const av=d=>byD[d]?.length?byD[d].reduce((a,i)=>a+(+i.pts||0),0)/byD[d].length:null;if(av('상')!=null&&av('중')!=null&&av('상')<av('중')-0.01)add('warn','문항 수·배점',null,`'상' 문항 평균 배점(${f(av('상'))})이 '중'(${f(av('중'))})보다 낮습니다.`,'ord1');if(av('중')!=null&&av('하')!=null&&av('중')<av('하')-0.01)add('warn','문항 수·배점',null,`'중' 문항 평균 배점(${f(av('중'))})이 '하'(${f(av('하'))})보다 낮습니다.`,'ord2');
  /* 정답 */
  const cnt=[0,0,0,0,0];for(const it of MC){const a=+it.ans;if(!(a>=1&&a<=5)){add('err','정답',it,'정답 번호가 없습니다.','a0');continue}cnt[a-1]++;
   if(XM.isCombo(it)){const ok=XM.okSet(it);if(!ok.length)add('err','정답',it,`<보기>/대화에 '옳음' 표시가 없습니다.`,'ok0');else if(it.chMode!=='manual'&&it.combo&&!XM.sameSet(it.combo[a-1]||[],ok))add('err','정답',it,'정답 번호의 조합이 옳음 표시와 맞지 않습니다.','combo');else if(it.chMode!=='manual'&&!it.combo)add('err','정답',it,'합답형 선지 조합이 만들어지지 않았습니다.','combo0')}}
  if(MC.length>=5){const e=MC.length/5,bad=cnt.map((c,k)=>({c,k})).filter(x=>x.c===0||Math.abs(x.c-e)>R.ansDev+1e-9);
   if(bad.length)add('warn','정답',null,`정답 번호가 고르지 않습니다: ${cnt.map((c,k)=>'①②③④⑤'[k]+' '+c).join(' · ')} (기대 ${f(e)}개 ±${R.ansDev})`,'dist')}
  {let run=1;for(let k=1;k<=MC.length;k++){if(k<MC.length&&+MC[k].ans&&+MC[k].ans===+MC[k-1].ans){run++;continue}if(run>R.maxRun)add('warn','정답',MC[k-1],`정답 ${'①②③④⑤'[MC[k-1].ans-1]}이 ${k-run+1}~${k}번 ${run}문항 연속입니다(최대 ${R.maxRun}).`,'run'+k);run=1}}
  /* 형식(객관식) */
  const NEG=/(옳지 않은|않은|않는|아닌|틀린|없는)(?=\s*(것|설명|학생|말|문장|낱말|단어|부분|곳|사람|선지))/;
  for(const it of MC){const ask=XM.askText(it),pa=XM.plain(ask).trim();
   if(!pa)add('err','형식',it,'물음(발문)이 없습니다.','ask0');else{if(!/[?？]$|시오\.?$|[.]$/.test(pa.replace(/\s*\(\s*단[,，][^)]*\)\s*\.?$/,'').replace(/\s*\[[\d.]+점\]$/,'')))add('warn','형식',it,`물음 끝이 '?'나 '~시오.'가 아닙니다: "…${pa.slice(-15)}"`,'askEnd');if(NEG.test(pa)&&!/⟦u:[^⟧]*(않|아닌|틀린|없는)/.test(ask))add('warn','형식',it,'부정 표현(않은·아닌 등)에 밑줄이 없습니다.','neg')}
   if(it.type==='blank'){const R2=(it.chb||[]).map(r=>r.map(x=>String(x).trim()));if(R2.some(r=>r.some(x=>!x)))add('err','형식',it,'(가)(나) 짝 선지에 빈 칸이 있습니다.','chb0');if(new Set(R2.map(r=>r.join('|'))).size<R2.length)add('err','형식',it,'같은 짝 선지가 두 번 나옵니다.','chbdup')}
   else if(!XM.chNum(it)){const ch=XM.choiceList(it).map(c=>String(c).trim());if(ch.some(c=>!c))add('err','형식',it,`빈 선지가 있습니다(${ch.map((c,k)=>c?'':'①②③④⑤'[k]).join('')}).`,'ch0');
    const nz=ch.filter(Boolean).map(c=>XR.txt(c).replace(/\s+/g,''));if(new Set(nz).size<nz.length)add('err','형식',it,'같은 선지가 두 번 나옵니다.','chdup');
    if(R.numOrder&&!XM.isCombo(it)){const V=ch.map(c=>XR.numOf(c));
     if(V.every(v=>v!=null)){const up=V.every((v,k)=>!k||v>=V[k-1]),dn=V.every((v,k)=>!k||v<=V[k-1]);if(!up&&!dn)add('warn','형식',it,'수로 된 선지가 크기 순서로 놓이지 않았습니다.','order')}}
    if(ch.some(c=>/(모두\s*(옳|맞)|정답\s*없음|답\s*없음)/.test(c)))add('info','형식',it,`'모두 옳다/정답 없음' 같은 선지는 정답 시비가 생기기 쉽습니다.`,'allok')}
   if((it.type==='box'||it.type==='exp')&&!(it.box||[]).some(b=>String(b.t).trim()))add('err','형식',it,'<보기> 내용이 비어 있습니다.','box0');
   if(it.type==='dialog'&&(it.dia||[]).filter(d=>String(d.t).trim()).length<2)add('err','형식',it,'대화 내용이 비어 있습니다.','dia0');
   if(it.type==='exp'&&!String(it.exp||'').trim())add('warn','형식',it,'탐구 과정이 비어 있습니다.','exp0');
   if(it.type==='data'&&!(it.imgs||[]).length&&!String(it.tbl||'').trim()&&!String(it.stem||'').trim())add('warn','형식',it,'자료(그림·표·글)가 없습니다.','data0');
   if(XM.isCombo(it)&&(it.type==='dialog'?it.dia:it.box).some(b=>!String(b.t).trim()))add('warn','형식',it,'<보기>/대화에 빈 줄이 있습니다.','box1')}
  for(const it of X.items){for(const m of it.imgs||[])if(!XRIMG[S.id]?.[m.id])add('warn','형식',it,`그림 '${m.name||m.id.slice(0,6)}' 파일이 원안 백업에 없습니다.`,'img'+m.id);
   const T=XM.tsv(it.tbl);if(T.length&&new Set(T.map(r=>r.length)).size>1)add('info','형식',it,'자료 표의 줄마다 칸 수가 다릅니다.','tbl');
   const all=[it.stem,it.ask,it.tbl,it.exp,...(it.box||[]).map(b=>b.t),...(it.dia||[]).map(d=>d.t),...(it.ch||[]),...(it.chb||[]).flat(),...(it.subs||[]).flatMap(s=>[s.t,s.ans,s.crit])].map(x=>String(x||''));
   for(const s of all)for(const g of XM.tokens(s))if(g.k==='m'&&window.katex){try{katex.renderToString(g.t,{throwOnError:true})}catch(e){add('err','형식',it,`수식을 그릴 수 없습니다: ${g.t.slice(0,40)}`,'tex'+g.t);}}
   if(R.typo){const P=[it.stem,it.ask,it.exp,...(it.box||[]).map(b=>b.t),...(it.dia||[]).map(d=>d.t),...(it.subs||[]).map(s=>s.t)].map(x=>XM.plain(String(x||''))).join('\n\n');const T2=[];
    if(/[가-힣.,] {2,}[가-힣]/.test(P))T2.push('띄어쓰기 두 칸');if(/[가-힣A-Za-z0-9] +[,.?!)](?![\d])/.test(P))T2.push('문장부호 앞 빈칸');
    const rep=/(^| )([가-힣A-Za-z]{2,}) +\2(?= |$|[.,?!])/m.exec(P);if(rep)T2.push(`같은 낱말 반복 '${rep[2]} ${rep[2]}'`);
    const op=(P.match(/\(/g)||[]).length,cl=(P.match(/\)/g)||[]).length;if(op!==cl)T2.push(`괄호 짝(열기 ${op} · 닫기 ${cl})`);
    if(T2.length)add('info','형식',it,'표기 확인: '+T2.join(', '),'typo')}}
  {const G=MC.filter(i=>+i.grpN>=2);for(const it of G){const k=XM.no(it);if(k+(+it.grpN)-1>MC.length)add('err','형식',it,`묶음 지문 [${k}~${k+(+it.grpN)-1}]이 객관식 문항 수(${MC.length})를 넘습니다.`,'grp')}}
  /* 서술형 */
  for(const it of SA){if(!String(it.stem||'').trim()&&!(it.subs||[]).some(s=>String(s.t).trim()))add('err','서술형',it,'문제 내용이 없습니다.','st0');
   (it.subs||[]).forEach((s,k)=>{const n=`${XM.no(it)}-${k+1}`;if(!String(s.t||'').trim()&&(it.subs.length>1))add('err','서술형',it,`소문항 ${n} 물음이 비어 있습니다.`,'t'+k);if(!String(s.ans||'').trim())add('err','서술형',it,`소문항 ${n} 모범답안이 없습니다.`,'ans'+k);
    if(!String(s.crit||'').trim())add('warn','서술형',it,`소문항 ${n} 채점기준이 없습니다.`,'crit'+k);else if(+s.pts>2&&!/\d+(\.\d+)?\s*점/.test(XM.plain(s.crit)))add('info','서술형',it,`소문항 ${n} 채점기준에 부분 점수(○점) 기준이 보이지 않습니다.`,'part'+k)})}
  /* 성취기준 */
  const SL=STDL.list,prefix=new Map();
  for(const it of X.items){const ids=it.std||[];if(!ids.length){add('err','성취기준',it,'성취기준이 연결되지 않았습니다.','std0');continue}
   for(const id of ids){const s=SL.find(x=>x.id===id);if(!s){add('warn','성취기준',it,'연결된 성취기준 내용이 원안에 없습니다(지운 성취기준).','stdG');continue}
    const c=String(s.code||'').trim();if(!c)add('info','성취기준',it,`성취기준 코드가 없습니다: ${s.text.slice(0,30)}`,'stdC'+id);else if(!/^\[?\s*\d{1,2}[가-힣A-Za-zⅠⅡⅢ]+\d?\s*-\s*\d{2}\s*-\s*\d{2}\s*\]?$/.test(c))add('warn','성취기준',it,`성취기준 코드 형식이 다릅니다: ${c}`,'stdF'+id);
    else{const p=c.replace(/[\[\]\s]/g,'').replace(/-\d{2}-\d{2}$/,'');if(!prefix.has(p))prefix.set(p,[]);prefix.get(p).push(no(it))}}}
  if(prefix.size>1)add('warn','성취기준',null,`과목 코드가 서로 다른 성취기준이 섞였습니다: ${[...prefix.entries()].map(([p,n])=>`${p}(${n.length}문항)`).join(', ')}`,'pfx');
  if(tot>0){const P=new Map();for(const it of X.items){const ids=it.std||[];for(const id of ids)P.set(id,(P.get(id)||0)+(it.kind==='mc'?+it.pts||0:XM.saPts(it))/ids.length)}
   for(const[id,p]of P)if(p/tot*100>R.stdMax+0.01){const s=SL.find(x=>x.id===id);add('info','성취기준',null,`한 성취기준(${s?.code||'?'})에 ${Math.round(p/tot*100)}%(${f(p)}점)가 몰렸습니다(기준 ${R.stdMax}%).`,'smax'+id)}}
  /* 난이도 */
  const nd=X.items.filter(i=>!i.diff);if(nd.length)add('warn','난이도',null,`난이도가 없는 문항: ${nd.map(no).join(', ')}`,'d0');
  if(R.diffOn&&X.items.length>=5){const n=X.items.length,c=k=>X.items.filter(i=>(i.diff||'')===k).length,off=['상','중','하'].filter(k=>Math.abs(c(k)/n*100-(+R.diff[k]||0))>R.diffTol);
   if(off.length)add('info','난이도',null,`난이도 비율 상 ${Math.round(c('상')/n*100)}% · 중 ${Math.round(c('중')/n*100)}% · 하 ${Math.round(c('하')/n*100)}% (목표 ${R.diff.상}/${R.diff.중}/${R.diff.하}% ±${R.diffTol}%p)`,'dr')}
  /* 문항끼리 비슷함 */
  const G=X.items.map(it=>({it,g:XR.grams(XR.itemTxt(it))}));
  for(let a=0;a<G.length;a++)for(let b=a+1;b<G.length;b++){const v=XR.sim(G[a].g,G[b].g);if(v>=R.simIn)add('warn','중복·유사',G[b].it,`${no(G[a].it)}과 내용이 ${Math.round(v*100)}% 비슷합니다.`,'in'+G[a].it.id)}
  /* 다른 과목·비교 자료(기출)와 비슷함 */
  for(const T of XRC.subs)if(T.id!==S.id){const TG=xrWith(T,()=>T.X.items.map(it=>({it,no:it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it),g:XR.grams(XR.itemTxt(it))})));
   for(const A of G)for(const B of TG){const v=XR.sim(A.g,B.g);if(v>=R.simX)add('warn','중복·유사',A.it,`다른 원안 ${XR.subName(T)} ${B.no}과 ${Math.round(v*100)}% 비슷합니다.`,'x'+B.it.id)}}
  for(const F of XRC.refs){for(const A of G)for(const B of F.items){let g=XRGC.get(B);if(!g){g=XR.grams(B.txt);XRGC.set(B,g)}const v=XR.sim(A.g,g);if(v>=R.simRef)add('warn','중복·유사',A.it,`비교 자료 '${F.name}' ${B.no}과 ${Math.round(v*100)}% 비슷합니다.`,'r'+F.id+B.no)}}
  /* 파일 대조·AI 결과(저장된 것) */
  for(const k of['xlsx','hT','hS','ai'])for(const e of S[k]?.iss||[]){const it=e.item?X.items.find(i=>i.id===e.item):null;if(e.item&&!it)continue;o.push({...e,no:it?no(it):e.no||'',key:e.key||`${e.cat}|${e.item||''}|${e.t}`})}
  if(!S.xlsx)add('info','파일 대조',null,'정답·배점표(.xlsx)를 올리면 백업과 정답·배점을 맞춰 봅니다.','nox');
  if(!S.hT&&!S.hS)add('info','파일 대조',null,'교사용·학생용 한글 파일(.hwpx)을 올리면 번호·배점·정답 표시·암호를 확인합니다.','noh');
  const ord=e=>({err:0,warn:1,info:2})[e.sev]*100+XR_CAT.indexOf(e.cat);return o.sort((a,b)=>ord(a)-ord(b))},
 counts(L,S){const c={err:0,warn:0,info:0,ack:0};for(const e of L){if(S.ack?.[e.key]!=null){c.ack++;continue}c[e.sev]++}return c},
 /* ---------- 파일 불러오기 ---------- */
 async files(FL){const A=[...FL];if(!A.length)return;const ord=f=>/\.json$/i.test(f.name)?0:/\.xlsx$/i.test(f.name)?1:2;A.sort((a,b)=>ord(a)-ord(b));const done=[];
  for(const f of A){try{if(/\.json$/i.test(f.name))done.push(await XR.addJson(f));else if(/\.xlsx?$/i.test(f.name))done.push(await XR.addXlsx(f));else if(/\.hwpx$/i.test(f.name))done.push(await XR.addHwpx(f));else if(/\.hwp$/i.test(f.name))done.push(`⚠ ${f.name}: .hwp는 읽을 수 없습니다. 한글에서 hwpx로 저장해 올려 주세요.`);else done.push(`⚠ ${f.name}: 모르는 파일 형식`)}catch(e){console.error(e);done.push(`⚠ ${f.name}: ${e.message}`)}}
  await XR.save(true);XR.render();const t=done.filter(Boolean);if(t.length)await appAlert(t.join('\n'))},
 async match(name,ask){const nm=String(name).normalize('NFC');let best=null,bl=0;for(const S of XRC.subs){const s=String(S.X.info.subj||'').trim();if(s&&nm.includes(s)&&s.length>bl){best=S;bl=s.length}}
  if(best)return best;if(XRC.subs.length===1)return XRC.subs[0];if(!XRC.subs.length)throw new Error('먼저 그 과목의 시험 백업(.json)을 올려 주세요.');
  const k=await appPrompt(`"${name}"은 어느 과목 파일인가요? 번호를 적으세요.\n${XRC.subs.map((S,i)=>`${i+1}. ${XR.subName(S)}`).join('\n')}`,'');const S=XRC.subs[(+k||0)-1];if(!S)throw new Error('과목을 고르지 않아 건너뜁니다.');return S},
 async addJson(f){let o;try{o=JSON.parse(await f.text())}catch{throw new Error('JSON 파일을 읽지 못했습니다.')}
  if(o.app==='exam-review')throw new Error('검토 의견 파일입니다. 출제 쪽(정기고사 출제 → ⋯ 관리)에서 불러오세요.');
  if(o.app!=='exam-backup'||!o.X||!Array.isArray(o.X.items))throw new Error('정기고사 출제의 "시험 백업" 파일이 아닙니다.');
  const X=clone(o.X);X.form=X.form?{name:X.form.name,enc:X.form.enc}:null;const I=X.info||{};
  if(XRC.info.year&&I.year&&(+I.year!==+XRC.info.year||+I.sem!==+XRC.info.sem||+(I.round||1)!==+XRC.info.round)&&!await appConfirm(`${f.name}\n이 원안은 ${I.year}학년도 ${I.sem}학기 ${I.round||1}차 시험입니다. 이 검토(${XR.name(XRC)})에 넣을까요?`))return`${f.name}: 건너뜀`;
  let S=XRC.subs.find(s=>s.X.id===X.id)||XRC.subs.find(s=>(s.X.info.subj||'')===(I.subj||'')&&String(s.X.info.grade||'')===String(I.grade||''));
  const at=Date.parse(o.at)||f.lastModified||Date.now();
  if(S){if(at<=S.at&&!await appConfirm(`${XR.subName(S)}: 올린 파일이 지금 원안보다 오래되었거나 같습니다. 그래도 바꿀까요?`))return`${f.name}: 건너뜀`;
   const same=JSON.stringify(S.X.items)===JSON.stringify(X.items)&&JSON.stringify(S.X.dz)===JSON.stringify(X.dz);
   if(!same){S.prev={X:S.X,at:S.at,rv:S.rv};S.rv=(S.rv||1)+1;if(S.st!=='접수')S.st='수정본 접수'}
   S.X=X;S.std=o.std||[];S.at=at;S.file=f.name;S.xlsx=null;S.hT=null;S.hS=null;S.ai=null;XR.log(S,same?`원안 다시 받음(내용 같음): ${f.name}`:`수정본 접수(${S.rv}차): ${f.name}`);
  }else{S={id:uid(),X,std:o.std||[],at,file:f.name,rv:1,st:'접수',gen:'',notes:{},ck:{},ack:{},log:[]};XRC.subs.push(S);XR.log(S,`원안 접수: ${f.name}`)}
  for(const[k,u]of Object.entries(o.imgs||{})){if(!X.items.some(it=>(it.imgs||[]).some(m=>m.id===k)))continue;const b=await dataToBlob(u);await xtx('img','readwrite',s=>{s.put(b,'R:'+XRC.id+':'+k)})}
  await XR.loadImgs(S);XRSUB=XRSUB||'';return''},
 async addXlsx(f){if(!window.XLSX)throw new Error('엑셀 기능을 불러오지 못했습니다(인터넷 연결 확인).');const S=await XR.match(f.name);
  const wb=XLSX.read(await f.arrayBuffer(),{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]],R=XLSX.utils.sheet_to_json(ws,{header:1,defval:''});
  const h=R.findIndex(r=>r.some(c=>String(c).trim()==='번호')&&r.some(c=>/정답/.test(c)));if(h<0)throw new Error('정답·배점표 형식이 아닙니다("번호"·"정답" 머리글이 없음).');
  const H=R[h].map(c=>String(c).trim()),ci=n=>H.findIndex(c=>c===n||c.startsWith(n)),cN=ci('번호'),cA=ci('정답'),cP=ci('배점');const iss=[];
  xrWith(S,()=>{const MC=S.X.items.filter(i=>i.kind==='mc'),SA=S.X.items.filter(i=>i.kind==='sa'),f1=XM.fmt,seen=new Set();let sum=null;
   const add=(sev,it,t)=>iss.push({sev,cat:'파일 대조',item:it?.id||'',no:it?(it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it)):'',t:'[엑셀] '+t});
   for(const r of R.slice(h+1)){const n=String(r[cN]??'').trim();if(!n)continue;if(/합계/.test(n)){sum=+r[cP];continue}
    let m;if(/^\d+$/.test(n)){const it=MC[+n-1];seen.add('m'+n);if(!it){add('err',null,`${n}번 줄이 있지만 원안에는 객관식이 ${MC.length}문항입니다.`);continue}
     const a=String(r[cA]).trim(),ai='①②③④⑤'.indexOf(a)+1||(+a>=1&&+a<=5?+a:0);if(ai!==+it.ans)add('err',it,`정답이 다릅니다: 엑셀 ${a||'(빈칸)'} · 원안 ${it.ans?'①②③④⑤'[it.ans-1]:'(없음)'}`);
     if(cP>=0&&Math.abs((+r[cP]||0)-(+it.pts||0))>0.01)add('err',it,`배점이 다릅니다: 엑셀 ${r[cP]} · 원안 ${f1(it.pts)}`)}
    else if((m=/서술형\s*(\d+)(?:\s*-\s*(\d+))?/.exec(n))){const it=SA[+m[1]-1];seen.add('s'+m[1]+'-'+(m[2]||''));if(!it){add('err',null,`${n} 줄이 있지만 원안에는 서술형이 ${SA.length}문항입니다.`);continue}
     const p=m[2]?+(it.subs[+m[2]-1]||{}).pts:XM.saPts(it);if(cP>=0&&Math.abs((+r[cP]||0)-(+p||0))>0.01)add('err',it,`${n} 배점이 다릅니다: 엑셀 ${r[cP]} · 원안 ${f1(p)}`)}}
   MC.forEach((it,k)=>{if(!seen.has('m'+(k+1)))add('err',it,'엑셀에 이 문항 줄이 없습니다.')});SA.forEach((it,k)=>{if(![...seen].some(s=>s.startsWith('s'+(k+1)+'-')))add('err',it,'엑셀에 이 서술형 줄이 없습니다.')});
   if(sum!=null&&Math.abs(sum-XRC.rules.total)>0.01)add('err',null,`엑셀 합계가 ${sum}점입니다.`);
   if(f.lastModified&&S.at&&S.at-f.lastModified>120000)add('info',null,'엑셀이 시험 백업보다 먼저 만들어졌습니다. 마지막 원안으로 다시 만든 엑셀인지 확인하세요.')});
  S.xlsx={name:f.name,at:Date.now(),iss};XR.log(S,`정답·배점표 대조: ${f.name} (${iss.length?iss.length+'건 걸림':'일치'})`);return''},
 async openHwpx(buf,name){let pw=XRPW||'';for(let n=0;n<6;n++){try{const r=await HX.open(buf,pw);if(pw)XRPW=pw;return r}catch(e){if(e.code!=='PW')throw e;const first=n===0&&pw===XRPW;
   const p=await XM.askPw(e.bad&&!first?`암호가 맞지 않습니다. "${name}"의 암호를 다시 입력하세요.`:`"${name}"은 암호가 걸린 한글 파일입니다. 출제 교사에게 받은 암호를 입력하세요(저장하지 않음).`);if(p==null)throw new Error('암호를 입력하지 않아 건너뜁니다.');pw=p}}throw new Error('암호가 여러 번 맞지 않았습니다.')},
 ownMk(p){let f=false;const w=n=>{for(const c of n.children){const l=c.localName;if(l==='markpenBegin'){f=true;return}if(l==='tbl'||l==='pic'||l==='equation'||l==='rect'||l==='container')continue;w(c);if(f)return}};w(p);return f},
 async addHwpx(f){const S=await XR.match(f.name);const buf=await f.arrayBuffer(),r=await XR.openHwpx(buf,f.name);const res=XR.hwpxScan(r);
  let kind=/교사용/.test(f.name)?'T':/학생용/.test(f.name)?'S':(res.mark>0||res.ansP>0?'T':'S');const iss=XR.hwpxCheck(S,res,kind,r.enc,f);
  S[kind==='T'?'hT':'hS']={name:f.name,at:Date.now(),enc:r.enc,iss,n:{num:res.nums.length,pts:res.pts.length,mark:res.mark,ansP:res.ansP}};XR.log(S,`${kind==='T'?'교사용':'학생용'} 한글 파일 대조: ${f.name} (${iss.length?iss.length+'건 걸림':'일치'})`);return''},
 hwpxScan(r){const secs=r.order.filter(p=>/^Contents\/section\d+\.xml$/.test(p)).sort((a,b)=>parseInt(a.match(/\d+/))-parseInt(b.match(/\d+/)));const o={nums:[],pts:[],mark:0,ansP:0,critP:0,full:'',stdT:false,sa:[]};
  for(const p of secs){const xml=new TextDecoder().decode(r.files[p]);o.mark+=(xml.match(/markpenBegin/g)||[]).length;const d=new DOMParser().parseFromString(xml,'application/xml'),root=d.documentElement;
   o.full+=[...d.getElementsByTagNameNS('*','t')].map(t=>t.textContent).join(' ')+'\n';
   for(const pp of [...root.children].filter(c=>c.localName==='p')){const t=XB.ownT(pp).replace(/\s+/g,' ').trim(),mk=XR.ownMk(pp);if(!t)continue;
    if(/^\[모범답안\]/.test(t))o.ansP++;if(/^\[채점기준\]/.test(t))o.critP++;if(/^성취\s*기준$/.test(t))o.stdT=true;
    let m=/^(\d+)\.(\s|$)/.exec(t);if(m&&!mk)o.nums.push(+m[1]);if((m=/^\[\s*(\d+)\s*[~∼～-]\s*(\d+)\s*\]/.exec(t)))o.grp=(o.grp||[]).concat([[+m[1],+m[2]]]);
    if(/^\[\s*서술형\s*\d+\s*\]/.test(t))o.sa.push(t);
    if(!mk&&!/^\[(모범답안|채점기준)\]/.test(t))for(const x of t.matchAll(/\[\s*(\d+(?:\.\d+)?)\s*점\s*\]/g))o.pts.push(+x[1])}}
  return o},
 hwpxCheck(S,res,kind,enc,f){const iss=[],lab=kind==='T'?'교사용':'학생용';const add=(sev,t,it)=>iss.push({sev,cat:'파일 대조',item:it?.id||'',t:`[${lab} 한글] ${t}`});
  xrWith(S,()=>{const X=S.X,MC=X.items.filter(i=>i.kind==='mc'),SA=X.items.filter(i=>i.kind==='sa'),f1=XM.fmt;
   if(!enc&&XRC.rules.needEnc)add('warn','암호가 걸려 있지 않습니다(학교 규칙: 시험 파일은 항상 암호).');
   const want=MC.map((_,k)=>k+1),got=res.nums;const mis=want.filter(n=>!got.includes(n)),ext=got.filter(n=>n>MC.length),dup=got.filter((n,k)=>got.indexOf(n)!==k);
   if(mis.length)add('err',`문항 번호를 찾지 못했습니다: ${mis.join(', ')}번`);if(ext.length)add('err',`원안에 없는 번호가 있습니다: ${[...new Set(ext)].join(', ')}번`);if(dup.length)add('warn',`같은 번호가 두 번 나옵니다: ${[...new Set(dup)].join(', ')}번 (자료 속 번호 목록일 수 있음)`);
   if(got.length&&got.some((n,k)=>k&&n<got[k-1])&&!dup.length)add('warn','문항 번호 순서가 뒤바뀐 곳이 있습니다.');
   const exp=[...MC.map(i=>+i.pts||0),...SA.flatMap(i=>(i.subs||[]).length?i.subs.map(s=>+s.pts||0):[XM.saPts(i)])].map(v=>Math.round(v*10)/10),gp=res.pts.map(v=>Math.round(v*10)/10);
   const sum=gp.reduce((a,b)=>a+b,0);if(Math.abs(sum-XRC.rules.total)>0.01)add('err',`문서 안 [○점] 표시 합이 ${f1(sum)}점입니다(${gp.length}곳).`);
   if(gp.join()!==exp.join()){let k=0;while(k<Math.min(gp.length,exp.length)&&gp[k]===exp[k])k++;const it=k<MC.length?MC[k]:null;add('err',`배점 표시가 원안과 다릅니다: ${k+1}번째 [점] 표시 — 문서 ${gp[k]??'(없음)'} · 원안 ${exp[k]??'(없음)'} (문서 ${gp.length}곳 · 원안 ${exp.length}곳)`,it)}
   if(SA.length&&res.sa.length&&res.sa.length!==SA.length)add('warn',`[서술형 n] 제목이 ${res.sa.length}개입니다(원안 ${SA.length}문항).`);
   const subj=String(X.info.subj||'').trim();if(subj&&!res.full.includes(subj))add('warn',`문서에서 과목명 '${subj}'을 찾지 못했습니다(머리 시험 정보 표 확인).`);
   if(X.info.year&&!res.full.includes(String(X.info.year)))add('warn',`문서에서 학년도 '${X.info.year}'를 찾지 못했습니다.`);
   const nSub=SA.reduce((a,i)=>a+Math.max(1,(i.subs||[]).length),0);
   if(kind==='T'){if(res.mark<MC.length)add('warn',`정답 형광펜이 ${res.mark}곳입니다(객관식 ${MC.length}문항).`);if(SA.length&&res.ansP<nSub)add('warn',`[모범답안] 문단이 ${res.ansP}개입니다(서술형 소문항 ${nSub}개).`);if(!res.stdT)add('info','성취기준 표 제목을 찾지 못했습니다.')}
   else{if(res.mark>0)add('err',`학생용인데 형광펜(정답 표시)이 ${res.mark}곳 있습니다.`);if(res.ansP||res.critP)add('err','학생용인데 [모범답안]·[채점기준]이 들어 있습니다.');if(res.stdT&&!X.opt?.stdStu)add('info','학생용에 성취기준 표가 들어 있습니다(원안 설정은 교사용에만).')}
   if(f.lastModified&&S.at&&S.at-f.lastModified>120000)add('info','한글 파일이 시험 백업보다 먼저 만들어졌습니다. 마지막 원안으로 다시 내보낸 파일인지 확인하세요.')});
  return iss},
 /* 비교 자료(지난 시험·기출): 시험 백업 .json 또는 글(.txt, 번호. 로 나눔) */
 async refAdd(FL){for(const f of FL){try{let items=[],name=f.name.replace(/\.[^.]+$/,'');
   if(/\.json$/i.test(f.name)){const o=JSON.parse(await f.text());if(o.app!=='exam-backup'||!o.X)throw new Error('시험 백업 파일이 아닙니다.');const X=o.X;name=XM.examName(X);const MC=X.items.filter(i=>i.kind==='mc'),SA=X.items.filter(i=>i.kind==='sa');
    const oX=XC;XC=X;try{items=[...MC.map((it,k)=>({no:(k+1)+'번',txt:XR.itemTxt(it)})),...SA.map((it,k)=>({no:'서술형 '+(k+1),txt:XR.itemTxt(it)}))]}finally{XC=oX}}
   else{items=XR.splitTxt(await f.text())}
   if(!items.length)throw new Error('문항을 찾지 못했습니다.');XRC.refs.push({id:uid(),name,at:Date.now(),items});XR.log(null,`비교 자료 추가: ${name} (${items.length}문항)`)}catch(e){await appAlert(`${f.name}: ${e.message}`)}}XR.save();XR.render()},
 splitTxt(t){const L=String(t).replace(/\r/g,'').split(/\n(?=\s*\d{1,2}\s*[.)]\s)/);return L.map(s=>s.trim()).filter(s=>s.length>10).map((s,k)=>({no:((/^\s*(\d{1,2})\s*[.)]/.exec(s)||[])[1]||k+1)+'번',txt:s}))},
 async refPaste(){const t=await appPrompt('지난 시험·기출 문항 글을 붙여 넣으세요(문항마다 "1. " 처럼 번호로 시작).','');if(!t)return;const items=XR.splitTxt(t);if(!items.length)return appAlert('문항을 찾지 못했습니다.');const name=await appPrompt('비교 자료 이름','붙여 넣은 기출')||'붙여 넣은 기출';XRC.refs.push({id:uid(),name,at:Date.now(),items});XR.save();XR.render()},
 async refDel(id){if(!await appConfirm('이 비교 자료를 지울까요?'))return;XRC.refs=XRC.refs.filter(r=>r.id!==id);XR.save();XR.render()},
 async subDel(id){const S=XR.sub(id);if(!S||!await appConfirm(`${XR.subName(S)} 원안과 검토 의견·기록을 이 검토에서 지울까요?`))return;const ids=S.X.items.flatMap(i=>(i.imgs||[]).map(m=>'R:'+XRC.id+':'+m.id));
  XRC.subs=XRC.subs.filter(s=>s!==S);const keep=new Set(XRC.subs.flatMap(s=>s.X.items.flatMap(i=>(i.imgs||[]).map(m=>'R:'+XRC.id+':'+m.id))));const D=ids.filter(k=>!keep.has(k));if(D.length)await xtx('img','readwrite',s=>{for(const k of D)s.delete(k)});
  XR.log(null,`과목 원안 삭제: ${XR.subName(S)}`);XRSUB='';await XR.save(true);XR.render()},
 /* ---------- 상태·의견 ---------- */
 async setSt(id,v){const S=XR.sub(id);if(!S||S.st===v)return;const L=XR.check(S),c=XR.counts(L,S);
  if(v==='승인'&&c.err&&!await appConfirm(`처리하지 않은 오류가 ${c.err}건 있습니다. 그래도 승인할까요?`))return XR.render();
  if(v==='승인'){const n=XRC.chk.filter((_,k)=>S.ck?.[k]!==true).length;if(n&&!await appConfirm(`점검표에 체크하지 않은 항목이 ${n}개 있습니다. 그래도 승인할까요?`))return XR.render()}
  XR.log(S,`상태: ${S.st} → ${v}`);S.st=v;XR.save();XR.render()},
 note(id,it,v){const S=XR.sub(id);S.notes=S.notes||{};const o=S.notes[it]||(S.notes[it]={t:'',done:false});o.t=v;if(!v.trim())delete S.notes[it];XR.save();XR.badge()},
 noteDone(id,it,v){const S=XR.sub(id);if(S.notes?.[it]){S.notes[it].done=v;XR.save()}},
 gen(id,v){XR.sub(id).gen=v;XR.save()},
 ck(id,k,v){const S=XR.sub(id);S.ck=S.ck||{};S.ck[k]=v;XR.save();XR.badge()},
 async ack(id,key){const S=XR.sub(id);S.ack=S.ack||{};if(S.ack[key]!=null){delete S.ack[key];XR.save();return XR.body()}const m=await appPrompt('이 점검 결과를 "확인함(문제없음)"으로 둡니다. 이유를 적어 두세요(선택).','');if(m==null)return;S.ack[key]=m;XR.save();XR.body()},
 who(v){XRC.info.who=v;XR.save()},
 badge(){},
 /* 바뀐 문항(앞 원안과 비교) */
 changed(S){if(!S.prev)return null;const P=new Map(S.prev.X.items.map(i=>[i.id,JSON.stringify(i)])),o={mod:new Set(),add:new Set(),del:0};for(const it of S.X.items){const p=P.get(it.id);if(p==null)o.add.add(it.id);else if(p!==JSON.stringify(it))o.mod.add(it.id)}o.del=S.prev.X.items.filter(i=>!S.X.items.some(j=>j.id===i.id)).length;return o},
 /* ---------- AI 내용 확인(선택) ---------- */
 async ai(id){const S=XR.sub(id);if(!S)return;if(!$('#model')?.value)return appAlert('설정에서 AI 모델을 먼저 고르세요(오른쪽 위 ⚙ 설정).');
  if(!await appConfirm('문항 내용(정답 포함)을 설정한 AI 서버로 보냅니다. 시험 보안에 주의하세요(학교 지침상 외부 AI 전송이 안 되면 로컬 AI만 쓰세요). 계속할까요?'))return;
  const T=xrWith(S,()=>S.X.items.map(it=>{const no=it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it);if(it.kind==='mc'){const b=XM.boxes(it).map(x=>`<${x.title||''}> `+x.lines.join(' / ')).join('\n');return`[${no}] ${XM.plain(XM.stemBody(it))}\n${XM.tsv(it.tbl).map(r=>r.join(' | ')).join('\n')}${b?'\n'+b:''}\n물음: ${XM.plain(XM.askText(it))}\n선지: ${XM.choiceList(it).map((c,k)=>'①②③④⑤'[k]+' '+XM.plain(c)).join('  ')}\n정답: ${it.ans?'①②③④⑤'[it.ans-1]:'?'}`}
   return`[${no}] ${XM.plain(it.stem)}\n${(it.subs||[]).map((s,k)=>`(${k+1}) ${XM.plain(s.t)} [${s.pts}점]\n모범답안: ${XM.plain(s.ans)}\n채점기준: ${XM.plain(s.crit)}`).join('\n')}`}).join('\n\n'));
  const btn=$('#xraib');if(btn){btn.disabled=true;btn.textContent='AI 확인 중…'}
  try{const d=await llm([{type:'text',text:`한국 고등학교 정기고사 원안 검토 보조. 과목: ${S.X.info.subj}. 아래 문항에서 (1) 정답 오류·복수 정답·정답 없음, (2) 사실·개념 오류, (3) 발문·선지의 모호함, (4) 오탈자·맞춤법, (5) 서술형 모범답안·채점기준 불일치를 찾으세요. 확실한 것만, 문제 없는 문항은 빼세요.\nJSON만: {"issues":[{"no":"3번","sev":"err|warn|info","t":"무엇이 왜 문제인지 한두 문장"}]}\n\n${T}`}],'think',false,{temp:.1});
   const A=[].concat(d?.issues||[]).filter(x=>x&&x.t);const iss=xrWith(S,()=>A.map(x=>{const n=String(x.no||'');const m=/서술형\s*(\d+)/.exec(n),k=/(\d+)/.exec(n);const it=m?S.X.items.filter(i=>i.kind==='sa')[+m[1]-1]:k?S.X.items.filter(i=>i.kind==='mc')[+k[1]-1]:null;return{sev:['err','warn','info'].includes(x.sev)?x.sev:'warn',cat:'AI 내용 확인',item:it?.id||'',no:n,t:'[AI] '+String(x.t)}}));
   S.ai={at:Date.now(),iss};XR.log(S,`AI 내용 확인: ${iss.length}건`);XR.save();XR.body()}catch(e){await appAlert('AI 확인 실패: '+e.message)}finally{const b=$('#xraib');if(b){b.disabled=false;b.textContent='✨ AI로 내용 오류 찾기'}}},
 /* ---------- 화면 ---------- */
 render(){if(!XRC)return;const S=XR.sub(XRSUB);const tab=(k,n)=>`<button class="xtab${XRTAB===k?' on':''}" onclick="XR.tab('${k}')">${n}</button>`;
  $('#xrw').innerHTML=`<header class="xtop"><button class="btn ghost sm" onclick="homeOpen()">🏠 평가 목록</button>${S?`<button class="btn ghost sm" onclick="XR.open('')">← 과목 목록</button>`:''}<h1>${esc(S?XR.subName(S)+' 원안 검토':XR.name(XRC))}</h1><span class="xsv" id="xrsave"></span><span class="xsp"></span>
   ${S?`<nav>${tab('chk','① 자동 점검')}${tab('items','② 문항별 검토')}${tab('dist','③ 분포')}${tab('memo','④ 점검표·의견·기록')}</nav><span class="xsp"></span>`:''}
   <details class="menu"><summary class="btn ghost sm">⋯ 관리 ▾</summary><div><button onclick="XR.xlsx()">📊 검토 결과 엑셀 <small>전체 과목 요약 + 과목별 점검·의견</small></button><button onclick="XR.backup()">💾 검토 백업 저장 <small>원안·의견·기록 전체(.json)</small></button><button onclick="$('#xrbkf').click()">📂 검토 백업 불러오기 <small>지금 검토를 백업 내용으로 바꿈</small></button></div></details></header>
   <div id="xrbody"></div>`;XR.body()},
 open(id){XRSUB=id;XRTAB='chk';XRFILT='open';const S=XR.sub(id);if(S&&S.st==='접수'){XR.log(S,'상태: 접수 → 검토 중');S.st='검토 중';XR.save()}XR.render();$('#xrw').scrollTop=0},
 tab(k){XRTAB=k;XR.render()},
 body(){const b=$('#xrbody');if(!b)return;const S=XR.sub(XRSUB);if(!S){b.innerHTML=XR.homeHtml();return}
  b.innerHTML=XR.subHead(S)+(XRTAB==='chk'?XR.chkHtml(S):XRTAB==='items'?XR.itemsHtml(S):XRTAB==='dist'?XR.distHtml(S):XR.memoHtml(S))},
 stTag(st){return`<span class="xrst" style="--c:${XR_STC[st]||'#64748b'}">${esc(st)}</span>`},
 sevTag(s){const[n,c]=XR_SEV[s];return`<span class="xrsev" style="--c:${c}">${n}</span>`},
 homeHtml(){const R=XRC.rules;const rows=XRC.subs.map(S=>{const L=XR.check(S),c=XR.counts(L,S),X=S.X,MC=X.items.filter(i=>i.kind==='mc'),SA=X.items.filter(i=>i.kind==='sa'),tot=Math.round((MC.reduce((a,i)=>a+(+i.pts||0),0)+SA.reduce((a,i)=>a+xrWith(S,()=>XM.saPts(i)),0))*10)/10;const ln=(S.log||[]).at(-1);
   return`<tr onclick="XR.open('${S.id}')" class="xrrow"><td><b>${esc(XR.subName(S))}</b><br><small>${esc(XR.teachers(S))}</small></td><td>${MC.length} / ${SA.length}</td><td${Math.abs(tot-R.total)>0.01?' class="xbad"':''}>${XM.fmt(tot)}</td><td>${c.err?`<b class="xbad">${c.err}</b>`:'<span class="xok">0</span>'}</td><td>${c.warn}</td><td>${c.info}</td><td>${[S.xlsx?'엑셀':'',S.hT?'교사용':'',S.hS?'학생용':''].filter(Boolean).join('·')||'<small>백업만</small>'}</td><td>${XR.stTag(S.st)}${S.rv>1?` <small>${S.rv}차</small>`:''}</td><td><small>${ln?new Date(ln.at).toLocaleDateString('ko-KR'):''}</small></td></tr>`}).join('');
  const nOk=XRC.subs.filter(s=>s.st==='승인').length;
  return`<div class="xgrid xrg"><section class="xcard xrwide"><h3>과목별 원안 <small>${XRC.subs.length}과목 · 승인 ${nOk} · 줄을 누르면 검토 화면</small></h3>
   <div class="xrdrop" id="xrdrop" ondragover="event.preventDefault();this.classList.add('on')" ondragleave="this.classList.remove('on')" ondrop="event.preventDefault();this.classList.remove('on');XR.files(event.dataTransfer.files)">
    <label class="btn grn">📥 원안 파일 올리기<input type="file" hidden multiple accept=".json,.xlsx,.hwpx,.hwp" onchange="XR.files(this.files);this.value=''"></label>
    <span>과목마다 <b>시험 백업(.json)</b>을 먼저, 이어서 <b>정답·배점표(.xlsx)</b>·<b>교사용/학생용(.hwpx)</b>을 함께 끌어다 놓아도 됩니다. 파일 이름의 과목명으로 짝을 찾습니다.</span></div>
   ${XRC.subs.length?`<div class="xrscroll"><table class="xtb xrtb"><tr><th>과목·출제</th><th>객/서</th><th>총점</th><th>오류</th><th>확인</th><th>참고</th><th>대조한 파일</th><th>상태</th><th>최근</th></tr>${rows}</table></div>`:'<p class="hint">아직 받은 원안이 없습니다. 출제 교사가 <b>정기고사 출제 → ⋯ 관리 → 💾 시험 백업 저장</b>으로 만든 파일과 내보낸 한글·엑셀 파일을 받아 올리세요.</p>'}
   <div class="f">검토자 <input value="${esc(XRC.info.who||'')}" placeholder="평가 관리자 이름" oninput="XR.who(this.value)" style="width:160px"><button class="btn ghost sm" onclick="XR.xlsx()">📊 검토 결과 엑셀</button></div></section>
  <section class="xcard"><h3>비교 자료(지난 시험·기출) <small>같거나 아주 비슷한 문항을 찾습니다</small></h3>
   <div class="f"><label class="btn ghost sm">📄 시험 백업·글 파일 올리기<input type="file" hidden multiple accept=".json,.txt" onchange="XR.refAdd(this.files);this.value=''"></label><button class="btn ghost sm" onclick="XR.refPaste()">📋 글 붙여 넣기</button></div>
   ${XRC.refs.length?`<ul class="xrul">${XRC.refs.map(r=>`<li>${esc(r.name)} <small>${r.items.length}문항</small> <button class="lnk" onclick="XR.refDel('${r.id}')">지우기</button></li>`).join('')}</ul>`:'<p class="hint">지난 학기·작년 같은 과목 시험 백업(.json)이나, 기출 문항 글(.txt)을 넣어 두면 모든 과목 원안과 비교합니다. 과목끼리도 자동으로 비교합니다.</p>'}</section>
  <section class="xcard"><h3>검토 기준 <small>학교 기준에 맞게 바꾸세요(이 검토에만 적용)</small></h3>
   <div class="xrrules">
    <label>총점 <input type="number" value="${R.total}" onchange="XR.rule('total',+this.value)" class="w4"></label>
    <label>정답 번호별 개수 허용 차이 ±<input type="number" step="1" min="0" value="${R.ansDev}" onchange="XR.rule('ansDev',+this.value)" class="w4"></label>
    <label>같은 정답 연속 최대 <input type="number" min="1" value="${R.maxRun}" onchange="XR.rule('maxRun',+this.value)" class="w4">문항</label>
    <label>서술형 배점 비율 최소 <input type="number" min="0" value="${R.saMin}" onchange="XR.rule('saMin',+this.value)" class="w4">% <small>(0 = 보지 않음)</small></label>
    <label><input type="checkbox" ${R.diffOn?'checked':''} onchange="XR.rule('diffOn',this.checked)"> 난이도 목표 상 <input type="number" value="${R.diff.상}" onchange="XR.rule('diff.상',+this.value)" class="w4"> 중 <input type="number" value="${R.diff.중}" onchange="XR.rule('diff.중',+this.value)" class="w4"> 하 <input type="number" value="${R.diff.하}" onchange="XR.rule('diff.하',+this.value)" class="w4">% ±<input type="number" value="${R.diffTol}" onchange="XR.rule('diffTol',+this.value)" class="w4">%p</label>
    <label>한 성취기준 점수 비중 최대 <input type="number" value="${R.stdMax}" onchange="XR.rule('stdMax',+this.value)" class="w4">%</label>
    <label>비슷한 문항 기준: 같은 원안 <input type="number" step="5" value="${Math.round(R.simIn*100)}" onchange="XR.rule('simIn',this.value/100)" class="w4">% · 다른 과목 <input type="number" step="5" value="${Math.round(R.simX*100)}" onchange="XR.rule('simX',this.value/100)" class="w4">% · 비교 자료 <input type="number" step="5" value="${Math.round(R.simRef*100)}" onchange="XR.rule('simRef',this.value/100)" class="w4">%</label>
    <label><input type="checkbox" ${R.numOrder?'checked':''} onchange="XR.rule('numOrder',this.checked)"> 수로 된 선지는 크기 순서</label>
    <label><input type="checkbox" ${R.needEnc?'checked':''} onchange="XR.rule('needEnc',this.checked)"> 한글 파일에 암호 필수</label>
    <label><input type="checkbox" ${R.typo?'checked':''} onchange="XR.rule('typo',this.checked)"> 띄어쓰기·괄호 짝 같은 표기 참고 알림</label></div>
   <details><summary>점검표 문장 바꾸기 (${XRC.chk.length}개)</summary><textarea rows="8" style="width:100%" onchange="XR.chkSet(this.value)">${esc(XRC.chk.join('\n'))}</textarea><p class="hint">한 줄에 하나. 과목마다 검토자가 체크합니다.</p></details>
   <div class="f"><button class="btn ghost sm" onclick="XR.ruleReset()">기본값으로</button></div></section></div>
  ${XRC.log.length?`<details class="xcard" style="margin-top:14px"><summary><b>검토 전체 기록</b> <small>(${XRC.log.length})</small></summary><ul class="xrul">${XRC.log.slice().reverse().map(e=>`<li><small>${new Date(e.at).toLocaleString('ko-KR')}</small> ${esc(e.t)}</li>`).join('')}</ul></details>`:''}`},
 rule(k,v){const ks=k.split('.');if(ks.length>1)XRC.rules[ks[0]][ks[1]]=v;else XRC.rules[k]=v;XR.save();XR.body()},
 async ruleReset(){if(!await appConfirm('검토 기준을 기본값으로 되돌릴까요? (점검표 문장도)'))return;XRC.rules=clone(XR_RULES);XRC.chk=[...XR_CHK];XR.save();XR.body()},
 chkSet(v){XRC.chk=v.split('\n').map(s=>s.trim()).filter(Boolean);XR.save()},
 subHead(S){const X=S.X,I=X.info,ch=XR.changed(S),L=XR.check(S),c=XR.counts(L,S);
  return`<div class="xrhead"><div><b>${esc(XM.examName(X))}</b><br><small>출제 ${esc(XR.teachers(S))} · 받은 파일 ${esc(S.file||'')} (${new Date(S.at).toLocaleString('ko-KR')}) · 검토 ${S.rv||1}차${ch?` · 앞 원안보다 바뀐 문항 ${ch.mod.size+ch.add.size}${ch.del?` · 빠진 문항 ${ch.del}`:''}`:''}</small></div>
   <div class="f">상태 <select onchange="XR.setSt('${S.id}',this.value)">${XR_ST.map(s=>`<option${S.st===s?' selected':''}>${s}</option>`).join('')}</select>
    <span class="xrcnt">${c.err?`<b class="xbad">오류 ${c.err}</b>`:'<span class="xok">오류 0</span>'} · 확인 ${c.warn} · 참고 ${c.info}${c.ack?` · 확인함 ${c.ack}`:''}</span>
    <label class="btn ghost sm">📎 파일 더 올리기<input type="file" hidden multiple accept=".json,.xlsx,.hwpx" onchange="XR.files(this.files);this.value=''"></label>
    <button class="btn ghost sm" onclick="XR.report('${S.id}')">🖨 검토 의견서</button><button class="btn sm" onclick="XR.fbFile('${S.id}')">📤 출제 교사에게 보낼 의견 파일</button>
    <details class="menu"><summary class="btn ghost sm">⋯</summary><div><button class="danger" onclick="XR.subDel('${S.id}')">🗑 이 과목 원안 지우기</button></div></details></div></div>`},
 chkHtml(S){const L=XR.check(S),ack=S.ack||{};const F=XRFILT==='all'?L:XRFILT==='ack'?L.filter(e=>ack[e.key]!=null):L.filter(e=>ack[e.key]==null&&(XRFILT==='open'||e.sev===XRFILT));
  const flt=(k,n)=>`<button class="xtab${XRFILT===k?' on':''}" onclick="XRFILT='${k}';XR.body()">${n}</button>`;const c=XR.counts(L,S);
  const files=[['xlsx','정답·배점표(.xlsx)'],['hT','교사용(.hwpx)'],['hS','학생용(.hwpx)']].map(([k,n])=>S[k]?`<span class="xok">✓ ${n}</span> <small>${esc(S[k].name)}${S[k].enc===false?' · 암호 없음':S[k].enc?' · 🔒':''}</small>`:`<span class="hint">✗ ${n} 없음</span>`).join('<br>');
  const groups=XR_CAT.map(cat=>{const A=F.filter(e=>e.cat===cat);if(!A.length)return'';return`<tr class="xrcat"><td colspan="4">${esc(cat)} <small>${A.length}</small></td></tr>`+A.map(e=>`<tr class="${ack[e.key]!=null?'xrack':''}"><td>${XR.sevTag(e.sev)}</td><td>${e.item?`<button class="lnk" onclick="XR.goItem('${e.item}')">${esc(e.no)}</button>`:'<small>전체</small>'}</td><td>${esc(e.t)}${ack[e.key]!=null?`<br><small>✓ 확인함${ack[e.key]?': '+esc(ack[e.key]):''}</small>`:''}</td><td><button class="lnk" onclick="XR.ack('${S.id}',${ja(e.key)})">${ack[e.key]!=null?'되돌리기':'문제없음'}</button></td></tr>`).join('')}).join('');
  return`<div class="xgrid"><section class="xcard xrwide"><h3>자동 점검 결과 <small>오류 = 꼭 고칠 것 · 확인 = 규칙과 다름, 살펴볼 것 · 참고 = 알림</small></h3>
   <div class="f">${flt('open','처리 안 한 것 '+(c.err+c.warn+c.info))}${flt('err','오류 '+c.err)}${flt('warn','확인 '+c.warn)}${flt('info','참고 '+c.info)}${flt('ack','확인함 '+c.ack)}${flt('all','전체 '+L.length)}</div>
   ${F.length?`<div class="xrscroll"><table class="xtb xrtb xris"><tr><th></th><th>문항</th><th>내용</th><th></th></tr>${groups}</table></div>`:'<p class="xok">걸린 것이 없습니다.</p>'}
   <p class="hint">"문제없음"을 누르면 검토자가 확인한 것으로 두고 개수에서 뺍니다(의견서에는 '확인함'으로 남음). 원안을 고쳐 다시 올리면 점검을 새로 합니다.</p></section>
   <section class="xcard"><h3>대조한 파일</h3><div>${files}</div><p class="hint">한글 파일은 암호를 넣어 열고 결과만 저장합니다(암호·문서는 저장하지 않음). 과목마다 시험 백업이 기준입니다.</p>
    <h3>AI 내용 확인 <small>선택</small></h3><p class="hint">정답 오류·복수 정답·개념 오류·모호한 발문·오탈자를 AI가 한 번 더 봅니다. 결과는 '확인'으로 들어가며, 판단은 검토자가 합니다.${S.ai?` 마지막 확인: ${new Date(S.ai.at).toLocaleString('ko-KR')} · ${S.ai.iss.length}건`:''}</p><button class="btn vio sm" id="xraib" onclick="XR.ai('${S.id}')">✨ AI로 내용 오류 찾기</button></section></div>`},
 goItem(id){XRTAB='items';XR.render();setTimeout(()=>{const e=document.getElementById('xri-'+id);if(e){e.scrollIntoView({behavior:'smooth',block:'start'});e.classList.add('flash');setTimeout(()=>e.classList.remove('flash'),1600)}},30)},
 itemsHtml(S){const L=XR.check(S),ack=S.ack||{},ch=XR.changed(S),N=S.notes||{};
  const one=it=>{const E=L.filter(e=>e.item===it.id&&ack[e.key]==null),nt=N[it.id],no=it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it);
   const tag=ch?.add.has(it.id)?'<span class="xrchg">새 문항</span>':ch?.mod.has(it.id)?'<span class="xrchg">바뀜</span>':'';const sd=XM.stdCodes(it,true);
   return`<div class="xrit" id="xri-${it.id}"><div class="xpv xrpv">${XM.itemPv(it,true)}${it.kind==='mc'?`<p class="xrmeta">정답 ${it.ans?'①②③④⑤'[it.ans-1]:'?'} · ${XM.fmt(it.pts)}점 · ${esc(it.diff||'-')} · ${esc((XT.find(t=>t[0]===it.type)||[])[1]||'')}</p>`:`<p class="xrmeta">${XM.fmt(XM.saPts(it))}점 · ${esc(it.diff||'-')}</p>`}</div>
    <div class="xrside"><div class="f"><b>${esc(no)}</b>${tag}<small>${esc(sd||'성취기준 없음')}${it.area?' · '+esc(it.area):''}</small></div>
     ${E.length?`<ul class="xrel">${E.map(e=>`<li>${XR.sevTag(e.sev)} ${esc(e.t)}</li>`).join('')}</ul>`:'<small class="xok">자동 점검 통과</small>'}
     <textarea placeholder="이 문항 검토 의견(출제 교사에게 갑니다)" oninput="XR.note('${S.id}','${it.id}',this.value)">${esc(nt?.t||'')}</textarea>
     ${nt?.t?`<label><input type="checkbox" ${nt.done?'checked':''} onchange="XR.noteDone('${S.id}','${it.id}',this.checked)"> 수정본에서 반영됨</label>`:''}
     ${ch?.mod.has(it.id)?`<details><summary><small>앞 원안 보기</small></summary><div class="xpv xrpv">${XR.prevPv(S,it.id)}</div></details>`:''}</div></div>`};
  return xrWith(S,()=>{const MC=S.X.items.filter(i=>i.kind==='mc'),SA=S.X.items.filter(i=>i.kind==='sa');return`<p class="hint">미리보기는 교사용(정답 노란색)입니다. 쪽 나눔·글자 모양은 한글 파일에서 확인하세요.${ch?' "바뀜"은 앞 원안과 달라진 문항입니다.':''}</p>${MC.map(one).join('')}${SA.length?'<h3>서술형</h3>':''}${SA.map(one).join('')}`})},
 prevPv(S,id){const P=S.prev;if(!P)return'';const it=P.X.items.find(i=>i.id===id);if(!it)return'';const oX=XC;XC=P.X;try{return XM.itemPv(it,true)}finally{XC=oX}},
 distHtml(S){return xrWith(S,()=>{const MC=S.X.items.filter(i=>i.kind==='mc'),cnt=[0,0,0,0,0];MC.forEach(i=>{if(i.ans>=1&&i.ans<=5)cnt[i.ans-1]++});const mx=Math.max(1,...cnt);
   const seq=MC.map((i,k)=>`<span title="${k+1}번">${i.ans?'①②③④⑤'[i.ans-1]:'?'}</span>`).join('');
   return`<div class="xgrid"><section class="xcard"><h3>정답 번호 분포 <small>객관식 ${MC.length}문항 · 기대 ${XM.fmt(MC.length/5)}개씩</small></h3><div class="xrbars">${cnt.map((c,k)=>`<div><span>${'①②③④⑤'[k]}</span><i style="width:${c/mx*100}%"></i><b>${c}</b></div>`).join('')}</div><p class="xrseq">${seq}</p></section>${XM.distHtml()}</div>`})},
 memoHtml(S){const ck=S.ck||{};return`<div class="xgrid"><section class="xcard"><h3>점검표 <small>검토자가 직접 확인</small></h3><div class="xrck">${XRC.chk.map((t,k)=>`<label><input type="checkbox" ${ck[k]?'checked':''} onchange="XR.ck('${S.id}',${k},this.checked)"> ${esc(t)}</label>`).join('')}</div></section>
  <section class="xcard"><h3>종합 의견 <small>출제 교사에게 가는 의견</small></h3><textarea rows="8" style="width:100%" placeholder="예: 3·7번 정답 시비 가능성 검토 바랍니다. 서술형 2-1 채점기준에 부분 점수를 넣어 주세요." oninput="XR.gen('${S.id}',this.value)">${esc(S.gen||'')}</textarea>
   <p class="hint">문항별 의견은 ② 문항별 검토에서 씁니다. 📤 의견 파일을 보내면 출제 교사가 정기고사 출제 → ⋯ 관리 → 📥 검토 의견 불러오기로 문항마다 봅니다.</p></section>
  <section class="xcard xrwide"><h3>검토 기록</h3><ul class="xrul">${(S.log||[]).slice().reverse().map(e=>`<li><small>${new Date(e.at).toLocaleString('ko-KR')}${e.who?' · '+esc(e.who):''}</small> ${esc(e.t)}</li>`).join('')||'<li>기록 없음</li>'}</ul>
   <div class="f"><input id="xrlogt" placeholder="기록 남기기(예: 12/3 출제 교사와 협의, 5번 선지 수정하기로 함)" style="flex:1"><button class="btn ghost sm" onclick="const v=$('#xrlogt').value.trim();if(v){XR.log(XR.sub('${S.id}'),v);XR.save();XR.body()}">기록</button></div></section></div>`},
 /* ---------- 내보내기 ---------- */
 fbData(S){const L=XR.check(S),ack=S.ack||{};return xrWith(S,()=>{const no=it=>it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it);const items={};
  for(const it of S.X.items){const n=S.notes?.[it.id],E=L.filter(e=>e.item===it.id&&ack[e.key]==null);if(!n?.t&&!E.length)continue;items[it.id]={no:no(it),t:n?.t||'',done:!!n?.done,iss:E.map(e=>({sev:e.sev,t:e.t}))}}
  return{app:'exam-review',ver:1,at:new Date().toISOString(),exam:{id:S.X.id,name:XM.examName(S.X),subj:S.X.info.subj},who:XRC.info.who||'',status:S.st,rv:S.rv||1,gen:S.gen||'',items,all:L.filter(e=>!e.item&&ack[e.key]==null).map(e=>({sev:e.sev,cat:e.cat,t:e.t}))}})},
 fbFile(id){const S=XR.sub(id);const d=XR.fbData(S);XM.dl(new Blob([JSON.stringify(d)],{type:'application/json'}),`${XM.examName(S.X).replace(/[\\/:*?"<>|·]/g,' ').replace(/\s+/g,'_')}_검토의견_${S.rv||1}차.json`);XR.log(S,'검토 의견 파일 내보냄');XR.save()},
 report(id){const S=XR.sub(id),L=XR.check(S),ack=S.ack||{},w=window.open('','_blank');if(!w)return void appAlert('팝업이 막혔습니다. 이 사이트의 팝업을 허용하세요.');
  const body=xrWith(S,()=>{const no=it=>it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it),open=L.filter(e=>ack[e.key]==null),A=L.filter(e=>ack[e.key]!=null);
   const iss=E=>E.length?`<table><tr><th>구분</th><th>문항</th><th>내용</th></tr>${E.map(e=>`<tr><td>${XR_SEV[e.sev][0]}</td><td>${esc(e.no||'전체')}</td><td>${esc(e.t)}${ack[e.key]?` <i>(확인함: ${esc(ack[e.key])})</i>`:''}</td></tr>`).join('')}</table>`:'<p>없음</p>';
   const notes=S.X.items.filter(it=>S.notes?.[it.id]?.t).map(it=>`<tr><td>${esc(no(it))}</td><td>${esc(S.notes[it.id].t).replace(/\n/g,'<br>')}</td><td>${S.notes[it.id].done?'반영':''}</td></tr>`).join('');
   return`<h1>정기시험 원안 검토 의견서</h1><table class="hd"><tr><th>시험</th><td>${esc(XM.examName(S.X))}</td><th>검토 차수</th><td>${S.rv||1}차</td></tr><tr><th>출제 교사</th><td>${esc(XR.teachers(S))}</td><th>상태</th><td><b>${esc(S.st)}</b></td></tr><tr><th>검토자</th><td>${esc(XRC.info.who||'')}</td><th>검토일</th><td>${new Date().toLocaleDateString('ko-KR')}</td></tr></table>
    <h2>1. 점검표</h2><table>${XRC.chk.map((t,k)=>`<tr><td style="width:40px;text-align:center">${S.ck?.[k]?'☑':'☐'}</td><td>${esc(t)}</td></tr>`).join('')}</table>
    <h2>2. 자동 점검 (처리할 것 ${open.length}건)</h2>${iss(open)}${A.length?`<h3>검토자가 확인한 것 (${A.length}건)</h3>${iss(A)}`:''}
    <h2>3. 문항별 의견</h2>${notes?`<table><tr><th>문항</th><th>의견</th><th></th></tr>${notes}</table>`:'<p>없음</p>'}
    <h2>4. 종합 의견</h2><div class="gen">${esc(S.gen||'').replace(/\n/g,'<br>')||'&nbsp;'}</div>
    <p class="sign">검토자 ${esc(XRC.info.who||'')} (서명) &nbsp;&nbsp;&nbsp;&nbsp;&nbsp; 출제 교사 (서명)</p>`});
  w.document.write(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>원안 검토 의견서 ${esc(XR.subName(S))}</title><style>body{font:14px/1.6 'Malgun Gothic',sans-serif;color:#111;max-width:860px;margin:20px auto;padding:0 16px}h1{font-size:22px;text-align:center}h2{font-size:16px;margin:18px 0 6px;border-bottom:2px solid #111}table{border-collapse:collapse;width:100%;margin:4px 0}td,th{border:1px solid #888;padding:4px 7px;text-align:left;vertical-align:top}th{background:#f1f5f9;white-space:nowrap}.gen{border:1px solid #888;min-height:80px;padding:8px}.sign{margin-top:30px;text-align:right}@media print{body{margin:0}}</style><body>${body}<p style="text-align:center"><button onclick="print()">🖨 인쇄·PDF</button></p></body></html>`);w.document.close();XR.log(S,'검토 의견서 출력');XR.save()},
 xlsx(){if(!window.XLSX)return void appAlert('엑셀 기능을 불러오지 못했습니다(인터넷 연결 확인).');if(!XRC.subs.length)return void appAlert('받은 원안이 없습니다.');const wb=XLSX.utils.book_new(),used=new Set();
  const sum=[['과목','학년','출제 교사','객관식','서술형','총점','오류','확인','참고','확인함','대조 파일','검토 차수','상태','점검표','종합 의견']];
  for(const S of XRC.subs){const L=XR.check(S),c=XR.counts(L,S),ack=S.ack||{};const X=S.X,MC=X.items.filter(i=>i.kind==='mc'),SA=X.items.filter(i=>i.kind==='sa');const tot=xrWith(S,()=>Math.round((MC.reduce((a,i)=>a+(+i.pts||0),0)+SA.reduce((a,i)=>a+XM.saPts(i),0))*10)/10);
   sum.push([X.info.subj||'',X.info.grade||'',XR.teachers(S),MC.length,SA.length,tot,c.err,c.warn,c.info,c.ack,[S.xlsx?'엑셀':'',S.hT?'교사용':'',S.hS?'학생용':''].filter(Boolean).join(','),S.rv||1,S.st,`${XRC.chk.filter((_,k)=>S.ck?.[k]).length}/${XRC.chk.length}`,S.gen||'']);
   const R=[['구분','분류','문항','내용','처리']];for(const e of L)R.push([XR_SEV[e.sev][0],e.cat,e.no||'전체',e.t,ack[e.key]!=null?'확인함'+(ack[e.key]?': '+ack[e.key]:''):'']);
   R.push([]);R.push(['문항별 의견']);xrWith(S,()=>{for(const it of X.items){const n=S.notes?.[it.id];if(n?.t)R.push(['의견','',it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it),n.t,n.done?'반영':''])}});
   let nm=((X.info.subj||'과목')+(X.info.grade?' '+X.info.grade+'학년':'')).replace(/[\\/?*[\]:]/g,'').slice(0,30);while(used.has(nm))nm=nm.slice(0,26)+'_'+used.size;used.add(nm);
   const ws=XLSX.utils.aoa_to_sheet(R);ws['!cols']=[{wch:6},{wch:12},{wch:9},{wch:80},{wch:16}];XLSX.utils.book_append_sheet(wb,ws,nm)}
  const ws=XLSX.utils.aoa_to_sheet(sum);ws['!cols']=sum[0].map((_,k)=>({wch:k===14?50:k===2?14:8}));XLSX.utils.book_append_sheet(wb,ws,'요약');wb.SheetNames.unshift(wb.SheetNames.pop());
  XLSX.writeFile(wb,XR.name(XRC).replace(/[\\/:*?"<>|·]/g,' ').replace(/\s+/g,'_')+'_결과.xlsx');XR.log(null,'검토 결과 엑셀 내보냄');XR.save()},
 async backup(){const imgs={};for(const S of XRC.subs)for(const it of S.X.items)for(const m of it.imgs||[]){const c=XRIMG[S.id]?.[m.id];if(c)imgs[m.id]=await urlToData(c.url)}
  XM.dl(new Blob([JSON.stringify({app:'exam-review-backup',ver:1,at:new Date().toISOString(),R:XRC,imgs})],{type:'application/json'}),XR.name(XRC).replace(/[\\/:*?"<>|·]/g,' ').replace(/\s+/g,'_')+'_백업.json')},
 async restore(f){if(!f)return;let o;try{o=JSON.parse(await f.text())}catch{return appAlert('백업 파일을 읽지 못했습니다.')}if(o.app!=='exam-review-backup'||!o.R)return appAlert('원안 검토 백업 파일이 아닙니다.');
  if(!await appConfirm('지금 검토 내용을 백업 내용으로 바꿀까요? (되돌릴 수 없습니다)'))return;const id=XRC.id;const R=o.R;R.id=id;
  for(const[k,u]of Object.entries(o.imgs||{})){const b=await dataToBlob(u);await xtx('img','readwrite',s=>{s.put(b,'R:'+id+':'+k)})}
  XRC=R;XRC.rules={...clone(XR_RULES),...(XRC.rules||{})};XRC.refs=XRC.refs||[];XRC.chk=XRC.chk||[...XR_CHK];for(const S of XRC.subs)await XR.loadImgs(S);XRSUB='';await XR.save(true);XR.render();await appAlert('백업을 불러왔습니다.')}
};
/* 출제 쪽: 평가 관리자가 보낸 검토 의견 불러오기·보기 */
Object.assign(XM,{
 async xrwLoad(f){if(!f)return;let o;try{o=JSON.parse(await f.text())}catch{return appAlert('파일을 읽지 못했습니다.')}if(o.app!=='exam-review')return appAlert('원안 검토 의견 파일이 아닙니다(평가 관리자가 보낸 "검토의견" .json).');
  if(o.exam?.id&&o.exam.id!==XC.id&&(o.exam.subj||'')!==(XC.info.subj||'')&&!await appConfirm(`이 의견은 "${o.exam.name}" 원안에 대한 것입니다. 지금 시험(${XM.examName(XC)})에 불러올까요?`))return;
  XC.xrw={at:o.at,who:o.who||'',status:o.status||'',rv:o.rv||1,gen:o.gen||'',items:o.items||{},all:o.all||[]};XM.save();XM.render();await appAlert(`검토 의견을 불러왔습니다. 상태: ${o.status||'-'} · 문항 의견 ${Object.keys(o.items||{}).length}개`)},
 async xrwClose(){if(!await appConfirm('불러온 검토 의견을 이 시험에서 지울까요?'))return;delete XC.xrw;XM.save();XM.render()},
 xrwBar(){const V=XC?.xrw;if(!V)return'';return`<div class="xrbar"><div><b>📋 원안 검토 의견</b> ${V.rv}차 · 상태 <b>${esc(V.status)}</b>${V.who?' · 검토 '+esc(V.who):''} · ${new Date(V.at).toLocaleDateString('ko-KR')}</div>
  ${V.gen?`<div class="xrgen">${esc(V.gen).replace(/\n/g,'<br>')}</div>`:''}${V.all.length?`<ul>${V.all.map(e=>`<li>${XR.sevTag(e.sev)} ${esc(e.t)}</li>`).join('')}</ul>`:''}<div><small>의견이 있는 문항은 목록에 💬가 붙습니다.</small> <button class="lnk" onclick="XM.xrwClose()">의견 지우기</button></div></div>`},
 xrwItem(it){const V=XC?.xrw?.items?.[it.id];if(!V)return'';return`<div class="xrbar"><b>💬 검토 의견 (${esc(V.no)})</b>${V.t?`<div class="xrgen">${esc(V.t).replace(/\n/g,'<br>')}</div>`:''}${V.iss.length?`<ul>${V.iss.map(e=>`<li>${XR.sevTag(e.sev)} ${esc(e.t)}</li>`).join('')}</ul>`:''}</div>`}
});
XR.syncInfo=async w=>{const R=await xtx('k','readonly',s=>s.get('R:'+w.id));if(!R)return;Object.assign(R.info,{year:w.year,sem:w.sem,round:w.round});await xtx('k','readwrite',s=>{s.put(R,'R:'+w.id)})};


(async()=>{let c=null;try{c=JSON.parse(localStorage.cfg3||'null')||JSON.parse(localStorage.cfg2||'null')}catch{}
 if(c){CF.forEach(id=>{if(c[id]!=null)(id=='model'||id=='model2')?setModel(c[id],id):$('#'+id).value=c[id]});CB.forEach(id=>{if(c[id]!=null)$('#'+id).checked=!!c[id]})}else prov();
 $('#prov').onchange=prov;$('#prov2').onchange=prov2;prov2Vis();PVK[1]=$('#prov').value;PVK[2]=$('#prov2').value;if(!$('#key').value)$('#key').value=kGet(PVK[1]);provVis();setSum();
 for(const id of['model','model2']){const m=$('#'+id);m.addEventListener('focus',()=>{if(m.value!=='__custom')m.dataset.prev=m.value});m.addEventListener('change',async()=>{await modelPick(id);if(m.value!=='__custom')m.dataset.prev=m.value})}
 $('#key').addEventListener('change',()=>{kSet($('#prov').value,$('#key').value.trim());models()});$('#key2').addEventListener('change',()=>kSet($('#prov2').value,$('#key2').value.trim()));
 ['bkPg','bkLv'].forEach(i=>$('#'+i).addEventListener('change',cfgSave));
 try{if(localStorage.setadv==='1')$('#setadv').open=true;$('#setadv').addEventListener('toggle',()=>{try{localStorage.setadv=$('#setadv').open?'1':'0'}catch{}})}catch{}
 /* 높이 반영은 다음 프레임에 모아 처리(줄바꿈 때 ResizeObserver 재진입 방지) */
 let sizeFrame=0;const sizeObs=new ResizeObserver(()=>{if(sizeFrame)return;sizeFrame=requestAnimationFrame(()=>{sizeFrame=0;const r=document.documentElement.style;for(const[k,el]of[['--toph',$('.top')],['--dockh',$('#dock')]]){const v=el.offsetHeight+'px';if(r.getPropertyValue(k)!==v)r.setProperty(k,v)}})});
 sizeObs.observe($('.top'));sizeObs.observe($('#dock'));
 try{clsTog(localStorage.sbMini==='1');qpTog(localStorage.qpMini==='1')}catch{}
 /* 왼쪽 목록 구역 접기 상태 기억 */
 try{const o=JSON.parse(localStorage.sbSec||'{}');document.querySelectorAll('#side details.sbs').forEach(d=>{if(o[d.dataset.k]!=null)d.open=o[d.dataset.k];d.addEventListener('toggle',()=>{let m={};try{m=JSON.parse(localStorage.sbSec||'{}')}catch{}m[d.dataset.k]=d.open;try{localStorage.sbSec=JSON.stringify(m)}catch{}})})}catch{}
 /* 채점기준 패널이 화면 위로 지나가면 고정 영역에 기준 요약 표시 */
 try{new IntersectionObserver(([e])=>document.body.classList.toggle('qpout',!e.isIntersecting&&e.boundingClientRect.top<200),{rootMargin:'-140px 0px 0px 0px'}).observe($('#qp'))}catch{}
 if(!$('#model').value)setTimeout(()=>{if(!$('#model').value&&!$('#setp').open){if(!$('#home').hidden){hsetOpen()}else setOpen()}},600);/* 모델이 없으면 설정부터(첫 화면이면 기초 설정 카드) */
 setTimeout(()=>{if(window.EVALAI_DESKTOP)CX.desk();else CX.auto()},300);$('#setp').addEventListener('close',()=>{if(!$('#home').hidden)aiMove(true)});
 $('#blind').addEventListener('change',setSum);
 $('#ed').addEventListener('cancel',e=>{e.preventDefault();edClose()});
 $('#pvd').addEventListener('cancel',e=>{e.preventDefault();pvClose(true)});/* Esc = 취소(규칙도 되돌림) */

 ['url','key','model','url2','key2','model2','imgw','conc','cxCG','cxCC','batchN','rzEff','shortWhy','dedAuto','pipe','elemMode','delay','per','mode','scale','contrast','imgh','trim','blank'].forEach(i=>$('#'+i).addEventListener('change',cfgSave));
 [['model','ast1'],['modelX','astX'],['model2','ast2']].forEach(([i,a])=>$('#'+i).addEventListener('change',()=>{const e=$('#'+a);if(e){e.textContent='';e.className='ast'}}));
 $('#url2').addEventListener('change',()=>models2());$('#key2').addEventListener('change',()=>models2());
 $('#url').addEventListener('change',()=>models());
 $('#skip').addEventListener('change',()=>{cfgSave();applySkip()});
 ['showcrit','clean','capTop','zeroKeep'].forEach(i=>$('#'+i).addEventListener('change',()=>{cfgSave();render()}));
 ['contrast','imgh','ys'].forEach(i=>$('#'+i).addEventListener('input',applyView));
 ['ys','blind','blind2'].forEach(i=>$('#'+i).addEventListener('change',()=>{cfgSave();recropAll()}));
 $('#pf').onchange=$('#ff').onchange=$('#tf').onchange=()=>{PG=0;render()};$('#qf').onchange=()=>{const e=$('#qf');if(e.value==='__pick'){e.value=e.dataset.prev||'';qmOpen();return}PG=0;render()};$('#hdall').onchange=()=>render();
 applyView();logLoad();await stdLoad();$('#stdd').addEventListener('close',()=>{if($('#ed').open&&ED)edRender();if($('#mkd').open&&MK)mkRender();if(XC)XM.body();else if(!$('#home').hidden)homeRender();else render()});try{await wsInit()}catch(e){await appAlert('평가 목록을 불러오지 못했습니다: '+e.message)}homeOpen();navigator.storage?.persist?.();if($('#url').value)models()})();

