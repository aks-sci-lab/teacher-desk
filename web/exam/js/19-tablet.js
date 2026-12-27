/* ===== 태블릿 답 받기 (평가 앱 옮기기 M4-2, 2026-12-11) =====
   업무 데스크 평가 작업대의 [📥 채점으로 넘기기](M4-3)가 채점 칸 주소 끝에 #take=<작업대 번호>&n=<매번 새 수> 를 붙이면
   (17-desk-open.js 가 받아) TK.take 가 두 번째 문의 /tablet/pack 꾸러미(desk/evaltake.py)를 읽어 그 평가의 쪽으로 만든다.
   - 채점 기준표 요소 하나 = 문항 하나(e1, e2 …, 루브릭 요소 하나짜리). 처음 넘길 때만 문항을 만들고, 뒤에 작업대 기준표가 바뀌면 물어봄
   - 학생 한 명 = 쪽 하나. 열쇠 = (클라우드 평가, 인증코드). 새 학생은 그 반 끝에만 붙이고, 있던 쪽은 지우거나 순서를 바꾸지 않음
     (학번을 모르는 학생의 번호는 차례에서 나오므로)
   - 같은 반을 지우고 다시 더했으면 꾸러미의 was(앞 열쇠)로 같은 학생의 쪽을 찾음
   - 답 글은 전사 칸에 그대로(r.text, 출처 tablet, 확인함). 다시 넘겨 글이 바뀌면 채점 앱의 '재채점 필요'(textChanged)가 저절로 붙고 점수는 남음
   - 답 없는 학생은 둘로(선생님 2026-12-10): 입장 안 함 = 결시 후보 쪽(p.absent, 출결로 확정), 들어왔지만 답 없음 = 미제출(빈 답)
   - 제출을 안 눌러도 저장된 답은 채점하고 '제출 안 누름' 표시(결시 아님)
   - 손글씨가 없으니 쪽 그림 대신 '답 카드'(반·일련번호 + 요소별 답 글, 캔버스에 글자로만)를 그려 크게 보기·확인집이 그대로 돌게 함
   - 학생 글은 믿지 않는 입력: 화면에는 esc() 를 거치는 기존 그리기만 쓰고, 카드는 fillText 로만 그림. 이름은 카드에 쓰지 않음
   - 채점은 자동으로 시작하지 않음: 요약 창에서 선생님이 [⑤ 채점 시작]을 누름(학생 평가가 열려 있으면 '수업 중'으로 막음) */
var TK={
 key(t){return t?String(t.eval_id)+':'+String(t.code):''},
 /* 꾸러미 → 채점 문항(순수) */
 qsOf(pk){return(pk.els||[]).map(e=>{const key=(e.key||[]).join('\n');return{id:String(e.id),type:'rubric',text:String(e.name||''),pts:+e.max||0,
  hasQ:!!key,qtext:key?String(e.name||''):'',ans:key,kw:'',sim:'',crit:'',src:'tablet',
  rub:[{name:String(e.rub?.name||e.name||''),lv:(e.rub?.lv||[]).map(l=>({n:String(l.n??''),pts:+l.pts||0,d:String(l.d||'')}))}]}})},
 sig(qs){return JSON.stringify((qs||[]).map(q=>[String(q.id),+q.pts||0,(q.rub||[]).map(el=>[el.name||'',(el.lv||[]).map(l=>[String(l.n??''),+l.pts||0,String(l.d||'')])]),q.ans||'']))},
 cls(p){return p.cls||String(p.file||'').replace(/\.[^.]+$/,'')},
 /* S 에 꾸러미를 합침(순수 — 그림은 안 그림). → {add, upd, same, absent, none, nosub, rubDiff, draw:[바뀐 쪽]} */
 scored:p=>Object.values(p.res||{}).some(r=>r&&r.score!=null&&r.score!==''),
 merge(S,pk){const o={add:0,upd:0,same:0,absent:0,none:0,nosub:0,rubDiff:false,draw:[]};
  const nq=TK.qsOf(pk);if(!S.qs.length)S.qs=nq;else if(TK.sig(S.qs)!==TK.sig(nq))o.rubDiff=true;
  const by=new Map();for(const p of S.pages)if(p.tk)by.set(TK.key(p.tk),p);
  for(const s of pk.students||[]){const k=TK.key(s),cls=String(s.cls||'');const W=(s.was||[]).map(w=>TK.key({eval_id:w[0],code:w[1]}));let p=by.get(k);
   /* 지운 반을 다시 더한 학생: 앞 답안지를 그 자리에서 이어 씀(점검 144), 그 전에 둘로 들어온 것은 하나만(점수가 앞 것에만 있으면 둘 다 보여 선생님이 고름) */
   for(const w of W){const x=by.get(w);if(!x||x===p)continue;if(!p){p=x;by.delete(w);by.set(k,p)}else if(x.tk.state!=='ok'||!TK.scored(x)||TK.scored(p))x.skip=true}
   const isNew=!p;
   if(s.state==='absent')o.absent++;else if(s.state==='none')o.none++;else if(!s.submitted)o.nosub++;
   if(isNew){p={file:(cls+' '+String(s.serial??'')).trim(),cls,idx:1,n:1,img:null,imgId:null,w:0,h:0,skip:false,layout:null,res:{},
     stu:{id:String(s.sid||''),name:String(s.name||''),man:true,conf:1,how:'tablet'}};
    let at=-1;S.pages.forEach((x,j)=>{if(TK.cls(x)===cls)at=j});if(at<0)S.pages.push(p);else S.pages.splice(at+1,0,p);by.set(k,p);o.add++}
   else if(TK.key(p.tk)===k&&p.tk.fp===(s.fp||'')&&p.tk.state===s.state){p.tk.sub=!!s.submitted;p.tk.checks=(s.checks||[]).map(String);p.tk.figs=TK.figsOf(s);o.same++;continue}
   else o.upd++;
   p.tk={eval_id:String(s.eval_id),code:String(s.code),serial:s.serial??null,fp:String(s.fp||''),state:s.state,sub:!!s.submitted,checks:(s.checks||[]).map(String),trim:(s.trimmed||[]).map(String),figs:TK.figsOf(s)};
   p.stu={...(p.stu||{}),id:String(s.sid||p.stu?.id||''),name:String(s.name||p.stu?.name||''),man:true,conf:1,how:'tablet'};
   if(s.state==='absent')p.absent=true;else delete p.absent;
   for(const q of S.qs){const r=p.res[q.id]=p.res[q.id]||{};
    if(s.state==='absent'){if(!r.rv){delete r.text;delete r.ocr;delete r.tok;delete r.blank}continue}
    const t=s.state==='ok'?String((s.texts||{})[q.id]??''):'';
    r.text=t;r.ocr=true;r.tok=true;r.src='tablet';delete r.areaChanged;delete r.autoTok;
    if(!t.trim()||s.state==='none')r.blank=true;else delete r.blank}
   o.draw.push(p)}
  return o},
 /* 학생이 낸 사진·그림(전체 점검 132): 열쇠만 쪽에 적어 두고(p.tk.figs) 볼 때마다 두 번째 문(/tablet/img)에서 읽어 옴.
    선생님 눈으로 보는 것까지만 — 답 카드(r.crop)에는 넣지 않으므로 AI 로 가지 않음 */
 figsOf(s){const o={};for(const[q,L]of Object.entries(s.imgs||{}))o[q]=(L||[]).map(f=>({key:String(f.key),kind:f.kind==='photo'?'photo':'draw'}));return o},
 figs(p,qid,big){const t=p&&p.tk,L=t&&t.figs&&t.figs[qid]||[];if(!L.length)return'';
  const at=k=>'/tablet/img?'+new URLSearchParams({draft:WSCUR?.draft??'',eval:t.eval_id,code:t.code,key:k});
  return`<div class="tkf${big?' big':''}">${big?'<small>학생이 낸 사진·그림 — AI 채점에는 보내지 않으니 직접 보고 점수를 확인해 주세요.</small>':''}${L.map((f,i)=>`<img alt="학생이 낸 ${f.kind==='photo'?'사진':'그림'} ${i+1}" data-u="${esc(at(f.key))}" data-v="${esc(t.fp)}" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="TK.fig(this)">`).join('')}</div>`},
 urls:new Map(),
 fig(im){if(im.dataset.on)return;im.dataset.on='1';if(!TK.eye)TK.eye=new IntersectionObserver(L=>{for(const e of L)if(e.isIntersecting){TK.eye.unobserve(e.target);TK.figLoad(e.target)}},{rootMargin:'200px'});TK.eye.observe(im)},
 async figLoad(im){const k=im.dataset.u+'#'+im.dataset.v;try{if(!TK.urls.has(k)){TK.urls.set(k,TK.get(im.dataset.u,true).then(b=>URL.createObjectURL(b)));
   if(TK.urls.size>80){const[a,u]=TK.urls.entries().next().value;TK.urls.delete(a);u.then(x=>URL.revokeObjectURL(x)).catch(()=>{})}}
  im.src=await TK.urls.get(k)}catch(e){TK.urls.delete(k);const s=document.createElement('small');s.textContent=im.alt+'을 불러오지 못했어요';s.title=e.message;im.replaceWith(s)}},
 /* 쪽 표시: 목록 옆 꼬리표(글자만, 부르는 쪽에서 esc) */
 all(){const L=typeof S==='undefined'?[]:S.pages.filter(p=>!p.skip);return L.length>0&&L.every(p=>p.tk)},
 /* 태블릿 답만 있는 평가의 첫 단계: 스캔용 칸(파일 올리기·활동지 양식·명렬)은 안 보임(점검 39). 08-perf.js html() 이 부름 */
 perf({fin,run,prog,ab,res,nt,c1,I,N,box,done1}){const left=I.gn&&I.g<I.gn;
  return`<div class="spn pfw"><div class="h"><div class="step-title"><span class="step-label">수행평가 · 태블릿 답</span><h2 id="stepTitle">${fin?'채점 결과':run||busy?'채점하는 중':'태블릿 답을 받았습니다'}</h2></div></div>${prog}${ab}${res}${nt}<div class="pfgrid">${c1}${box(2,'태블릿 답 → 자동 채점',`${classes().length}개 학급 · 학생 ${N}명${I.gn?` · 채점 ${I.g}/${I.gn}`:''}`,`<div class="acts">${run?'':`<button class="btn vio sm" onclick="agentGo()">🤖 ${left?'채점 이어서':'다시 확인·채점'}</button>`}</div><p class="hint">파일이나 명렬을 올릴 필요가 없습니다. 답을 더 받으려면 업무 데스크의 [📥 넘기기]를 누르세요.</p>`,done1,I.gn>0&&I.g>=I.gn)}</div></div>`},
 note(p){if(!p||!p.tk)return'';const t=p.tk;return t.state==='absent'?'결시 후보(입장 안 함)':t.state==='none'?'미제출(답 없음)':(t.sub?'':'제출 안 누름')+(t.checks?.length?(t.sub?'':' · ')+'확인할 것: '+t.checks.join(', '):'')},
 /* 답 카드 그림 — 반·일련번호만(이름 없음), 답 글은 fillText 로만 */
 wrap(x,t,w){const out=[];for(const para of String(t).split('\n')){let line='';for(const ch of para){if(x.measureText(line+ch).width>w&&line){out.push(line);line=ch}else line+=ch}out.push(line)}return out},
 card(p,qs,title){const W=1000,P=36,F="'Pretendard','Malgun Gothic','Apple SD Gothic Neo',sans-serif",c=document.createElement('canvas'),x=c.getContext('2d');
  const blocks=qs.map(q=>{const r=p.res[q.id]||{};x.font='22px '+F;return{h:q.text||q.id,L:p.absent?['(결시 후보 — 입장하지 않음)']:TK.wrap(x,r.text?.trim()?r.text:'(답 없음)',W-P*2)}});
  const H=Math.max(300,110+blocks.reduce((a,b)=>a+48+b.L.length*32+18,0));c.width=W;c.height=H;
  x.fillStyle='#fff';x.fillRect(0,0,W,H);x.fillStyle='#111';x.textBaseline='top';
  x.font='bold 24px '+F;x.fillText(String(title||'태블릿 답').slice(0,40),P,28);
  x.font='bold 26px '+F;x.textAlign='right';x.fillText((p.cls||'')+'  No.'+String(p.tk?.serial??p.file.split(' ').pop()).padStart(3,'0'),W*.97-8,28);x.textAlign='left';
  {const nt=TK.note(p);if(nt){x.font='20px '+F;x.fillStyle='#8a4b00';x.fillText(nt.slice(0,70),P,62);x.fillStyle='#111'}}
  let y=96;for(const b of blocks){x.fillStyle='#eef2f7';x.fillRect(P-12,y-6,W-P*2+24,40);x.fillStyle='#1f2937';x.font='bold 22px '+F;x.fillText(String(b.h).slice(0,60),P,y);y+=48;
   x.fillStyle='#111';x.font='22px '+F;for(const l of b.L){x.fillText(l,P,y);y+=32}y+=18}
  return new Promise(ok=>c.toBlob(b=>ok({b,w:W,h:H}),'image/png'))},
 async draw(L,title){for(const p of L){const one=await TK.card(p,S.qs,title);if(!one.b)continue;const s=await storeBlob(one.b,p.imgId);p.img=s.url;p.imgId=s.id;p.w=one.w;p.h=one.h;
  for(const q of S.qs){const r=p.res[q.id];if(!r)continue;const c=await TK.card(p,[q],title);if(!c.b)continue;const k=await storeBlob(c.b,r.cropId);r.crop=k.url;r.cropId=k.id;r.key='tablet'}}},
 /* 두 번째 문에서 읽기(같은 채점 암호) */
 async get(path,blob){const E=window.EVALAI_DESKTOP;if(!E||!E.token)throw new Error('업무 데스크 안에서 연 채점 앱에서만 태블릿 답을 받을 수 있어요.');
  for(let i=0;i<2;i++){const r=await fetch(path,{headers:{Authorization:'Bearer '+E.token},cache:'no-store'});
   if(r.status===401&&i===0&&typeof PCS!=='undefined'&&PCS.renew&&await PCS.renew())continue;
   if(blob&&r.ok)return r.blob();const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d?.error?.message||('태블릿 답을 읽지 못했어요('+r.status+')'));return d}},
 /* #take 받기: 그 평가를 찾거나 만들고 → 합치고 → 카드 → 저장 → 요약 */
 async take(draft){if(typeof ONE!=='undefined'&&ONE.state!=='own')return appAlert('이 창은 저장하지 않는 창이라 태블릿 답을 받지 않았어요. 먼저 연 채점 창에서 다시 넘겨 주세요.');
  msg('태블릿 답을 받아 오는 중…');const pk=await TK.get('/tablet/pack?draft='+encodeURIComponent(draft));
  let w=WS.list.find(x=>x.kind==='perf'&&String(x.draft||'')===String(pk.draft));
  if(!w){w={id:uid(),kind:'perf',title:pk.title||'태블릿 수행평가',subj:pk.subj||'',year:pk.year||null,sem:pk.sem||null,draft:pk.draft,area:pk.area||null,src:'tablet',made:Date.now(),upd:Date.now()};WS.list.push(w);await wsSaveIdx();await wsEnter(w.id,true)}
  else{if(pk.area&&w.area!==pk.area){w.area=pk.area;await wsSaveIdx()}if(!WSCUR||WSCUR.id!==w.id){if(WSCUR)await homeOpen();if(WSCUR)return;await wsEnter(w.id)}}
  if(!WSCUR||WSCUR.id!==w.id)return;
  const o=TK.merge(S,pk);
  if(o.rubDiff&&await appConfirm('업무 데스크 작업대의 채점 기준표가 이 채점 평가의 기준과 달라요. 작업대 기준표로 바꿀까요?\n(바꾸면 이미 채점한 답은 \'재채점 필요\'로 표시되고 점수는 남아요)')){
   const nq=TK.qsOf(pk),old=new Map(S.qs.map(q=>[q.id,q]));S.qs=nq.map(q=>old.has(q.id)?{...old.get(q.id),...q}:q);for(const p of S.pages)if(p.tk&&p.tk.state!=='absent')o.draw.includes(p)||o.draw.push(p)}
  msg(`답 카드 그리는 중… ${o.draw.length}명`);await TK.draw(o.draw,pk.title);await save();render();TK.sum(pk,o)},
 sum(pk,o){const open=(pk.classes||[]).filter(c=>c.state==='open').map(c=>c.name),n=(pk.students||[]).length,ok=n-o.absent-o.none;
  const L=[`받은 학생 ${n}명 — 새로 ${o.add}명 · 바뀜 ${o.upd}명 · 그대로 ${o.same}명`,`답 낸 학생 ${ok}명${o.nosub?` (그중 제출 안 누름 ${o.nosub}명 — 저장된 답으로 채점, 결시 아님)`:''}`,
   o.none?`미제출 ${o.none}명 — 들어왔지만 답 없음(평가계획서 미제출 점수, 결시 아님)`:'',o.absent?`결시 후보 ${o.absent}명 — 입장하지 않음(출결로 확정)`:'',
   open.length?`아직 열린 반 ${open.length}개(${open.join(', ')}) — 마감한 뒤 다시 넘겨 주세요`:'',
   pk.ready?'':'⚠ 채점 기준표에 점수가 빈 수준이 있어 채점은 아직 못 해요. 작업대 준비 단계에서 점수를 채워 주세요.'].filter(Boolean);
  msg(L[0]);TK.ask(L,!!pk.ready&&ok>0)},
 async ask(L,can){if(!can){appAlert('태블릿 답을 넘겨받았어요.\n\n'+L.join('\n'));return}
  const busy=async()=>{try{return(await TK.get('/tablet/busy')).open||0}catch{return 0}};let b=await busy();/* 열린 평가가 있으면 묻지 않고 알려만 줌(점검 149) */
  if(!b){if(!await appConfirm('태블릿 답을 넘겨받았어요.\n\n'+L.join('\n')+'\n\n지금 채점을 시작할까요? (확인 = ⑤ 채점 실행 창 열기)'))return;b=await busy();L=[]}
  if(b)return appAlert((L.length?'태블릿 답을 넘겨받았어요.\n\n'+L.join('\n')+'\n\n':'')+`학생 평가가 ${b}개 열려 있어 수업 중이에요. 학생 AI 질문이 느려지지 않게, 평가가 끝난 뒤 ⑤ 채점 실행을 눌러 주세요.`);
  go(startGrade)}};
/* 채점 글 머리: 태블릿 평가에서는 '손글씨 전사본' 대신 '태블릿에 직접 쓴 글'로(04-grade.js 세 곳의 같은 말을 AI 로 보내기 직전에 바꿈 —
   그 파일은 글자 수 한도라 늘리지 않음). 문구는 평가마다 같아 채점 앞부분 캐시(examai._GRADE_MARKS)는 그대로 맞음 */
TK.HW='손글씨 전사본입니다(오탈자·인식 오류가 있을 수 있으니 문맥으로 판단)';TK.TB='학생이 태블릿에 직접 쓴 글입니다(손글씨 읽기가 아니므로 쓴 글자 그대로 판단)';
TK.fix=c=>typeof c==='string'?c.split(TK.HW).join(TK.TB):Array.isArray(c)?c.map(x=>x&&x.type==='text'&&typeof x.text==='string'?{...x,text:x.text.split(TK.HW).join(TK.TB)}:x):c;
if(typeof llm==='function'){const _llm=llm;llm=function(content,...a){return _llm.call(this,typeof WSCUR!=='undefined'&&WSCUR&&WSCUR.src==='tablet'?TK.fix(content):content,...a)}}
