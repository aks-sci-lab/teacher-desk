/* 🛟 읽은 답 지키기 (2026-12-28 점검: 다음 반을 올려 가림 칸이 새로 정해지면 앞 반까지 새 자리로 다시 잘려, AI 로 또 가고 고친 점수·글이 알림 없이 지워졌음)
   - 가림 칸이나 채점할 쪽이 달라졌다는 까닭만으로는 이미 자른 답안을 다시 자르지 않음(crop 이 KG.hold 로 물음). 앞 반 그림은 그 반을 올릴 때 확인한 가림 그대로 남음
   - 선생님이 [✏ 쪽·가림 고치기]로 바꾸면 먼저 물음. [읽은 답은 그대로]면 아직 안 읽은 답안만 다시 자름
   - 다른 반(다른 가림으로 확인한 답안)은 [지우고 다시 읽기]여도 그대로. 그 반 이름 칸은 다른 자리라 지금 가림으로 자르면 이름이 드러남
   - 다시 읽느라 지워지는 점수·글은 S.redoBak 에 남겨 [↩ 되돌리기] */
var KG={
 done:r=>!!r&&(!!r.rv||!!r.ocr||!!r.text||!!r.tok||!!r.manual),
 /* 열쇠 '영역|세로 밀기#쪽 그림|M가림' 에서 가림을 뺀 것 · 채점할 쪽도 뺀 것(남는 것 = 세로 밀기 등 설정) */
 base:k=>String(k||'').replace(/\|M.*$/,'').replace(/@(\d+):[\d.]+/g,'@$1'),
 rest:k=>KG.base(k).replace(/#[^|]*$/,'').replace(/^[^|]*/,''),
 /* 지금 양식과 그 양식을 고쳐 온 가림(S.sheet.lin)으로 자른 답안인지 */
 mask:k=>String(k||'').split('|M')[1]||'',mine:k=>(S.sheet?.lin||[]).includes(KG.mask(k)),
 /* 이 학생 답안을 자를 때 확인받은 가림(답 열쇠에 남아 있음). 지금 양식의 것이 아니면(앞 반) 그 가림을 되살림.
    쪽을 바꾸거나 보강해 다시 자를 때 지금 반 자리로 자르면 이름이 드러남. 이름 칸 보기·읽기도 이 자리로 */
 own(p){if(!pfOn()||!p)return null;for(const r of Object.values(p.res||{})){const k=KG.mask(r.key);if(!k||k===PF.sig()||KG.mine(r.key))continue;
   return{sig:k,stamp:!/\|0$/.test(k),M:k.replace(/\|0$/,'').split(';').filter(Boolean).map(t=>{const[pg,x,y,w,h]=t.split(',').map(parseFloat);return{pg,x,y,w,h,...(/n$/.test(t)?{k:'name'}:{})}})}}return null},
 /* 이미 자른 답안 r 을 그대로 둘지. redo: ''(저절로) | 'new'(안 읽은 답만 새로) | 'all'(읽은 답도 새로) */
 hold(p,q,r,key,redo){if(!pfOn()||!r.crop||!r.key||r.key===key||r.key[0]==='~'||redo&&KG.mine(r.key)&&(redo==='all'||!KG.done(r)))return false;/* '~' = 쪽을 바꾸거나 보강한 학생 */
  const same=KG.base(r.key)===KG.base(key),pages=!same&&!p.layout&&!!S.tplPf?.[q.id]&&KG.rest(r.key)===KG.rest(key);
  if(!same&&!(pages&&(KG.done(r)||KG.mask(r.key)!==KG.mask(key))))return false;
  if(!r.pgs){const g=[...r.key.matchAll(/@(\d+):/g)].map(m=>+m[1]);if(g.length)r.pgs=g}/* 채점할 쪽이 바뀌어도 이 그림이 몇 쪽인지 앎 */
  return true},
 /* 양식을 고칠 때: 'all' 이면 읽은 답도 다시. 물을 것이 없으면 'new' */
 async ask(old,E){const f=(m,u,s)=>JSON.stringify([PF.cleanM(m||[]),[...(u||[])].sort((a,b)=>a-b),s!==false]);KG.lin=[];if(!old)return'new';const L=KG.lin=[...new Set([...(old.lin||[]),PF.sig()])];if(f(old.masks,old.use,old.stamp)===f(E.masks,E.use,E.stamp))return'new';
  const R=S.pages.flatMap(p=>p.skip?[]:Object.values(p.res||{}).filter(KG.done)),n=R.filter(r=>L.includes(KG.mask(r.key))).length,x=R.length-n;if(!n)return'new';
  return await appConfirm(`이미 읽거나 채점한 답안이 ${n}건 있습니다. 새 가림·채점할 쪽으로 다시 읽을까요?\n\n· 다시 읽으면 이 답안을 AI로 다시 보내고, 직접 고친 점수와 글, '확인함' 표시가 지워집니다(지워진 것은 [↩ 되돌리기]로 살릴 수 있습니다).\n· 그대로 두면 새로 올리는 활동지와 아직 안 읽은 답안에만 새 가림을 씁니다.${x?`\n· 다른 가림으로 확인하고 읽은 답안 ${x}건은 이름 칸 자리가 달라 어느 쪽을 골라도 그대로 둡니다.`:''}`,{ok:'지우고 다시 읽기',cancel:'읽은 답은 그대로 두기',danger:true})?'all':'new'},
 /* ===== 지워지기 전에 남기기 ===== */
 run(){KG.B=null},
 keep(p,q,r){if(!pfOn()||!KG.done(r))return;if(!KG.B)KG.B=S.redoBak={at:Date.now(),L:[]};const{crop,cropId,key,parts,pgs,gap,miss,areaChanged,...o}=r;KG.B.L.push({img:p.imgId,q:q.id,r:clone(o)});
  PF.note(`영역이나 가림이 바뀐 답안 ${KG.B.L.length}건을 다시 읽습니다. 앞의 점수와 글은 남겨 두었습니다.`,'redo')},
 btn:()=>S.redoBak?.L?.length?` <button class="btn ghost sm" onclick="KG.undo()">↩ 되돌리기</button>`:'',
 /* 알림 ✕: 다른 알림만 지우고 [↩ 되돌리기]는 남김. 그것만 남았을 때 누르면 물어보고 지움 */
 async clear(){const k=S.redoBak?.L?.length?(S.pfNotes||[]).filter(x=>x.k==='redo'):[];if(k.length&&k.length===(S.pfNotes||[]).length){if(!await appConfirm('이 알림을 지우면 다시 읽기 전의 점수와 글로 되돌릴 수 없습니다. 지울까요?',{ok:'지우기',danger:true}))return;delete S.redoBak;KG.B=null;k.length=0}
  S.pfNotes=k;save();render()},
 async undo(){const B=S.redoBak;if(!B)return;if(busy)return appAlert('작업이 진행 중입니다. 끝나거나 중지한 뒤 눌러 주세요.');
  if(!await appConfirm(`다시 읽기 전의 점수와 글 ${B.L.length}건으로 되돌릴까요?\n그 뒤에 새로 읽거나 고친 점수와 글은 없어집니다.`,{danger:true}))return;let n=0;
  for(const x of B.L){const r=S.pages.find(p=>p.imgId===x.img)?.res?.[x.q];if(!r)continue;const c={};for(const k of['crop','cropId','key','parts','pgs','gap'])if(r[k]!==undefined)c[k]=r[k];for(const k of Object.keys(r))delete r[k];Object.assign(r,clone(x.r),c);n++}
  delete S.redoBak;KG.B=null;S.pfNotes=(S.pfNotes||[]).filter(x=>x.k!=='redo');qpKey='';await save();render();msg(`점수와 글 ${n}건을 되돌렸습니다.`)}};
