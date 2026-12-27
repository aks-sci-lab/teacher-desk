/* 🛟 읽은 답 지키기 (2026-12-28 점검: 다음 반을 올려 가림 칸이 새로 정해지면 앞 반까지 새 자리로 다시 잘려, AI 로 또 가고 고친 점수·글이 알림 없이 지워졌음)
   - 가림이나 채점할 쪽이 달라졌다는 까닭만으로는 이미 자른 답안을 다시 자르지 않음(crop 이 KG.hold 로 물음)
   - 선생님이 가림을 고치면(23-mask-pages.js) 그 답만 열쇠 앞에 표시: '=' 그림만 다시 가림(글·점수 그대로), '~' 지우고 다시 읽기. 어느 쪽인지는 KG.ask 로 물음
   - 다시 읽느라 지워지는 점수·글은 S.redoBak 에 남겨 [↩ 되돌리기] */
var KG={
 done:r=>!!r&&(!!r.rv||!!r.ocr||!!r.text||!!r.tok||!!r.manual),
 /* 열쇠 '영역|세로 밀기#쪽 그림|M가림' 에서 가림을 뺀 것 · 채점할 쪽도 뺀 것(남는 것 = 세로 밀기 등 설정) */
 base:k=>String(k||'').replace(/\|M.*$/,'').replace(/@(\d+):[\d.]+/g,'@$1'),
 rest:k=>KG.base(k).replace(/#[^|]*$/,'').replace(/^[^|]*/,''),
 /* 이미 자른 답안 r 을 그대로 둘지. '~' = 쪽을 바꾸거나 보강한 학생·다시 읽기, '=' = 가림만 고침 */
 hold(p,q,r,key){if(!pfOn()||!r.crop||!r.key||r.key===key||/^[~=]/.test(r.key))return false;
  const same=KG.base(r.key)===KG.base(key);if(!same&&!(KG.done(r)&&!p.layout&&S.tplPf?.[q.id]&&KG.rest(r.key)===KG.rest(key)))return false;
  if(!r.pgs){const g=[...r.key.matchAll(/@(\d+):/g)].map(m=>+m[1]);if(g.length)r.pgs=g}/* 채점할 쪽이 바뀌어도 이 그림이 몇 쪽인지 앎 */
  return true},
 mark(r,redo){if(!r.key||r.key[0]==='~')return;r.key=(redo==='all'?'~':'=')+r.key.replace(/^=/,'')},
 /* 가림·채점할 쪽을 고쳤을 때 읽은 답 n건을 어떻게 할지: 'all' 지우고 다시 읽기 · 'keep' 글과 점수는 그대로 */
 async ask(n){return await appConfirm(`이미 읽거나 채점한 답안이 ${n}건 있습니다. 다시 읽을까요?\n\n· 다시 읽으면 AI로 다시 보내고, 고친 글과 '확인함' 표시가 지워집니다(지워진 것은 [↩ 되돌리기]로 살릴 수 있습니다). 직접 넣은 점수는 바뀌지 않습니다.\n· 그대로 두면 답안 그림만 새로 가리고 글과 점수는 바뀌지 않습니다.`,{ok:'지우고 다시 읽기',cancel:'글과 점수는 그대로 두기',danger:true})?'all':'keep'},
 /* ===== 지워지기 전에 남기기 ===== */
 run(){KG.B=null},
 keep(p,q,r){if(!pfOn()||!KG.done(r))return;if(!KG.B)KG.B=S.redoBak={at:Date.now(),L:[]};const{crop,cropId,key,parts,pgs,gap,miss,areaChanged,...o}=r;KG.B.L.push({img:p.imgId,q:q.id,r:clone(o)});
  PF.note(`영역이나 가림이 바뀐 답안 ${KG.B.L.length}건을 다시 읽습니다. 앞의 점수와 글은 남겨 두었습니다.${(n=>n?` 직접 넣은 점수 ${n}건은 바꾸지 않습니다.`:'')(KG.B.L.filter(x=>handLock(x.r)).length)}`,'redo')},
 /* ===== ✋ 직접 넣은 점수(handLock, 03-pages.js) ===== */
 /* 요소를 일부만 고름(남은 요소가 비었고 점수가 고른 것의 합) = 아직 채점이 안 끝난 답. 총점을 직접 적은 답(sumOk)은 아님.
    고른 요소(picks)는 지키고 나머지만 AI 가 채움(fill: gSet·copyRes 가 부름) */
 part(r){const E=r.elems||[];return E.some(e=>e&&e.got==null)&&!(r.sumOk!=null&&+r.sumOk===+r.score)&&+r.score===r2(E.reduce((s,e)=>s+(+e?.got||0),0))},
 mine:e=>e?.got!=null&&e.got!==e.ai,
 picks:r=>r?.tEdit&&KG.part(r)&&r.elems.some(KG.mine)?r.elems.map(e=>KG.mine(e)?{got:e.got,lv:e.lv}:null):null,
 fill(r,q,P){if(!P||!isRub(q)||r.elems?.length!==P.length)return;
  P.forEach((x,k)=>{if(!x)return;const e=r.elems[k],l=(q.rub[k].lv||[]).find(l=>l.n===x.lv);e.ai=e.got;e.got=l?+l.pts:x.got;e.lv=x.lv});
  r.score=Math.max(0,Math.min(q.pts,r2(r.elems.reduce((s,e)=>s+(+e.got||0),0))));r.comment=rubSum(r.elems);r.tEdit=true},
 /* 답안을 다시 읽을 때: 글만 지우고 직접 넣은 점수(고른 요소)는 남김 · 빈칸 표시를 바꿀 때: 직접 넣은 점수가 아니면 점수만 지움 */
 wipe(r){const o={};if(r.tEdit&&r.score!==''&&r.score!=null)for(const k of['score','tEdit','sumOk','checked','comment','tnote','elems','rv','gt','ruling','rulingV'])if(r[k]!==undefined)o[k]=r[k];resetRes(r);Object.assign(r,o)},
 zap(r){if(!handLock(r)){delete r.rv;r.score='';r.comment=''}},
 /* 점수를 넣은 뒤 기준이나 글이 바뀜: 점수는 그대로 두되, 모르고 옛 점수로 끝내지 않게 위쪽 줄·보기·물음에서 보임 */
 old:(r,q)=>handLock(r)&&hasT(r)&&!onlyMode(q)&&!!r.rv&&(r.rv!==rv(q)||textChanged(r)),
 olds(qid){const L=[];for(const p of S.pages)if(!p.skip)for(const q of S.qs)if((!qid||q.id===qid)&&KG.old(p.res?.[q.id],q))L.push([p.res[q.id],q]);return L},
 left(qid){const n=KG.olds(qid).length;return n?` · 직접 넣은 점수 ${n}건은 그대로 두었습니다(위쪽 ✋ 줄에서 [모아 보기])`:''},
 oldTxt(qid){const n=KG.olds(qid).length;return n?`\n\n✋ 직접 넣거나 판정한 점수 ${n}건은 바꾸지 않고 그대로 둡니다. 새 기준에도 맞는지 위쪽 ✋ 줄에서 [모아 보기]로 봐 주세요.`:''},
 incl(X){const n=X.filter(x=>handLock(x.r)).length;return n?`\n✋ 직접 넣은 점수 ${n}건도 AI 점수로 바뀝니다.`:''},
 bar(){const n=$('#ff').value==='hand'?0:KG.olds().length;return n?`<div class="ambw esbar">✋ 점수를 직접 넣은 뒤 기준이나 글이 바뀐 답안이 <b>${n}건</b> 있어요(점수는 그대로). <button class="btn sm" onclick="KG.show()">모아 보기</button> <button class="btn ghost sm" onclick="KG.okAll()">모두 맞아요</button></div>`:''},
 chip:p=>S.qs.some(q=>KG.old(p.res?.[q.id],q))?'<span class="ia" title="점수를 직접 넣은 뒤 기준이나 글이 바뀌었습니다">✋ 직접 점수</span>':'',
 show(){S.cur='';for(const k of['#qf','#pf','#tf'])$(k).value='';PAT=null;LISTON=true;if(S.kind=='perf')S.pfAdv=true;fnGo('hand');setTimeout(()=>$('#list')?.scrollIntoView?.({block:'start'}),50)},
 same(r,q){r.rv=rv(q);r.gt=r.text||''},
 ok(i,qid){const r=S.pages[i]?.res[qid],q=S.qs.find(x=>x.id===qid);if(!r||!q)return;KG.same(r,q);save();render();msg(`${lab(i)} ${qid}번 직접 넣은 점수 ${r.score}점을 그대로 씁니다.`)},
 async okAll(){const L=KG.olds();if(!L.length||!await appConfirm(`직접 넣은 점수 ${L.length}건이 바뀐 기준과 글에도 맞나요?\n점수는 바뀌지 않고, 이 표시만 없어집니다.`,{ok:'모두 맞아요'}))return;for(const[r,q]of L)KG.same(r,q);if($('#ff').value==='hand')$('#ff').value='';save();render();msg(`직접 넣은 점수 ${L.length}건을 그대로 씁니다.`)},
 btn:()=>S.redoBak?.L?.length?` <button class="btn ghost sm" onclick="KG.undo()">↩ 되돌리기</button>`:'',
 /* 알림 ✕: 다른 알림만 지우고 [↩ 되돌리기]는 남김. 그것만 남았을 때 누르면 물어보고 지움 */
 async clear(){const k=S.redoBak?.L?.length?(S.pfNotes||[]).filter(x=>x.k==='redo'):[];if(k.length&&k.length===(S.pfNotes||[]).length){if(!await appConfirm('이 알림을 지우면 다시 읽기 전의 점수와 글로 되돌릴 수 없습니다. 지울까요?',{ok:'지우기',danger:true}))return;delete S.redoBak;KG.B=null;k.length=0}
  S.pfNotes=k;save();render()},
 async undo(){const B=S.redoBak;if(!B)return;if(busy)return appAlert('작업이 진행 중입니다. 끝나거나 중지한 뒤 눌러 주세요.');
  if(!await appConfirm(`다시 읽기 전의 점수와 글 ${B.L.length}건으로 되돌릴까요?\n그 뒤에 새로 읽거나 고친 점수와 글은 없어집니다.`,{danger:true}))return;let n=0;
  for(const x of B.L){const r=S.pages.find(p=>p.imgId===x.img)?.res?.[x.q];if(!r)continue;const c={};for(const k of['crop','cropId','key','parts','pgs','gap'])if(r[k]!==undefined)c[k]=r[k];for(const k of Object.keys(r))delete r[k];Object.assign(r,clone(x.r),c);n++}
  delete S.redoBak;KG.B=null;S.pfNotes=(S.pfNotes||[]).filter(x=>x.k!=='redo');qpKey='';await save();render();msg(`점수와 글 ${n}건을 되돌렸습니다.`)}};
