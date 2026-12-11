Object.assign(XM,{   /* M1: 12-exam-editor.js 의 XM 뒷부분 (파일 600줄 규칙으로 나눔) */
 /* 붙여넣기: 여러 줄이면 줄마다 나눠 넣음(보기 ㄱ.·선지 ① 번호는 떼어 냄) */
 docPaste(e){const doc=e.currentTarget,cd=e.clipboardData||window.clipboardData;let t=String(cd.getData('text/plain')||'').replace(/\r/g,'');
  /* 그림만 복사했으면(글이 없으면) 이 문항의 그림으로 넣는다. 커서가 어디 있든 됨 */
  const F=[...(cd.files||[])].filter(f=>/^image\//.test(f.type));if(F.length&&!t.trim()){e.preventDefault();e.stopPropagation();const it=XM.it(doc.dataset.i);if(it)XM.imgAdd(it.id,F).then(()=>msg(`그림 ${F.length}장을 이 문항에 넣었습니다. 크기는 아래 '그림'에서 고칩니다.`));return}
  if(!t)return;e.preventDefault();const s=getSelection();if(!s.rangeCount)return;const g=s.getRangeAt(0);
  if(!g.collapsed&&XM.blkAt(g.startContainer,g.startOffset,doc)!==XM.blkAt(g.endContainer,g.endOffset,doc,1))XM.docCut(doc,g);
  XM._uforce=1;XM._hold=1;try{XM.docPaste2(doc,t)}finally{XM._hold=0}XM.docSync(doc)},
 docPaste2(doc,t){let b=XM.blkAt(getSelection().anchorNode,getSelection().anchorOffset,doc);if(!b)return;const R=b.dataset.r;
  const strip=l=>R==='box'?l.replace(/^\s*[ㄱ-ㅎ]\s*[.)]\s*/,''):R==='ch'?l.replace(/^\s*(?:[①-⑤]|\(?[1-5]\))\s*/,''):l;
  let L=t.split('\n');if(R!=='stem'&&R!=='exp'&&R!=='scrit')L=L.map(l=>l.trim()).filter(Boolean);if(!L.length)return;
  const multi=/^(stem|exp|scrit|box|dia|ch)$/.test(R);if(!multi||L.length===1){document.execCommand('insertText',false,strip(L.join(' ')));return}
  L.forEach((l,i)=>{if(i){const cnt=doc.querySelectorAll(`[data-r=${R}]`).length;
    if(R==='ch'){const n=XM.nextEd(b);if(n?.dataset.r==='ch'){b=n;XM.caretIn(b,1e9)}else{document.execCommand('insertText',false,' '+strip(l));return}}
    else if((R==='box'||R==='dia')&&cnt>=5){document.execCommand('insertText',false,' '+strip(l));return}
    else{b=XM.split(b,R,R==='box'||R==='dia'?{ok:0}:{})}}
   document.execCommand('insertText',false,strip(l))})},
 paste(e){e.preventDefault();let t=(e.clipboardData||window.clipboardData).getData('text/plain')||'';if(!e.target.closest('.xml'))t=t.replace(/\s*\n\s*/g,' ');document.execCommand('insertText',false,t)},
 saveRng(){const s=getSelection();if(s.rangeCount&&XFOC&&XFOC.contains(s.anchorNode))XRNG=s.getRangeAt(0).cloneRange()},
 insHtml(html){const el=XFOC;if(!el||!document.body.contains(el)){appAlert('먼저 넣을 글자 칸을 누르세요.');return}el.focus();const s=getSelection();if(XRNG&&el.contains(XRNG.startContainer)){s.removeAllRanges();s.addRange(XRNG)}else{const r=document.createRange();r.selectNodeContents(el.id==='xdoc'?el.querySelector('.xb:not(.xfix)')||el:el);r.collapse(false);s.removeAllRanges();s.addRange(r)}
  /* execCommand('insertHTML')는 편집 불가 칩 뒤가 아니라 앞에 커서를 두는 경우가 있어 직접 넣고 커서를 칩 뒤로 옮긴다 */
  const r=s.getRangeAt(0);r.deleteContents();const tp=document.createElement('template');tp.innerHTML=html;const fr=tp.content;let last=fr.lastChild;if(!last||last.nodeType!==3){last=document.createTextNode('\u200b');fr.appendChild(last)}r.insertNode(fr);
  const r2=document.createRange();r2.setStart(last,last.nodeValue.length);r2.collapse(true);s.removeAllRanges();s.addRange(r2);XM.fin(el);XM.saveRng()},
 ins(t){XM.insHtml(esc(t))},
 tokHtml(tok){const g=XM.tokens(tok)[0];const c=XM.chip(g);return`<span class="xc xk${g.k}" contenteditable="false" data-t="${esc(c.t)}" title="누르면 고칩니다">${c.h}</span>&#8203;`},
 uline(){const s=getSelection(),t=s.toString();if(!t){appAlert('밑줄을 그을 글자를 먼저 끌어서 고르세요.');return}XM.saveRng();XM.insHtml(XM.tokHtml(`⟦u:${t.replace(/[⟦⟧]/g,'')}⟧`))},
 async ruby(){const s=getSelection();XM.saveRng();const b=await appPrompt('덧말을 달 글자(한자·일본어 등)',s.toString()||'');if(!b)return;const r=await appPrompt(`"${b}" 위에 쓸 읽는 법(후리가나·병음)`,'');if(r==null)return;XM.insHtml(XM.tokHtml(`⟦r:${b}|${r}⟧`))},
 /* ---------- v44: 글자 모양·형광펜·문단 모양·표·한글 단축키 ---------- */
 atoms(str){const A=[];for(const g of XM.tokens(str)){if(g.k==='s'||g.k==='f'){const f=g.k==='f'?XM.fnorm(XM.ffl(g.t)):'';for(const ch of(g.k==='f'?XM.ftx(g.t):g.t).split(''))A.push(ch==='\n'?{r:'\n'}:{c:ch,f})}else A.push({r:`⟦${g.k}:${g.t}⟧`})}return A},
 unatoms(A){let o='',cur=null,buf='';const fl=()=>{if(buf)o+=cur?`⟦f:${cur}|${buf}⟧`:buf;buf=''};for(const a of A){if(a.r!=null){fl();o+=a.r;cur=null;continue}if(a.f!==cur){fl();cur=a.f}buf+=a.c}fl();return o},
 offN(b,node,off){const r=document.createRange();r.selectNodeContents(b);try{r.setEnd(node,off)}catch{return 0}const f=r.cloneContents();f.querySelectorAll('.xc').forEach(x=>x.remove());return f.textContent.replace(/​/g,'').length},
 posN(b,o){const w=document.createTreeWalker(b,NodeFilter.SHOW_TEXT);let n,last=null;while((n=w.nextNode())){if(n.parentElement.closest('.xc'))continue;last=n;if(o<=n.nodeValue.length)return[n,o];o-=n.nodeValue.length}return last?[last,last.nodeValue.length]:[b,b.childNodes.length&&b.lastChild.nodeName==='BR'?b.childNodes.length-1:b.childNodes.length]},
 fRoot(n){const e=n&&(n.nodeType===1?n:n.parentElement);return e?.closest('#xdoc, .xtc, .xf[data-p]')||null},
 /* 고른 글자에 모양(b·i·u·s·h·^·_)을 켜고 끔. ''이면 보통 모양으로. 커서만 있으면 이어서 칠 글자의 모양 */
 cfmt(fl){const sel=getSelection();if(!sel.rangeCount){XM.rngBack()}if(!sel.rangeCount)return;let g=sel.getRangeAt(0);let root=XM.fRoot(g.startContainer);if(!root&&XRNG){XM.rngBack();g=sel.getRangeAt(0);root=XM.fRoot(g.startContainer)}
  if(!root)return msg('글자 칸 안을 먼저 누르세요.');
  let units;if(root.id==='xdoc'){const B=[...root.children],a=XM.blkAt(g.startContainer,g.startOffset,root),b=XM.blkAt(g.endContainer,g.endOffset,root,1);units=B.slice(B.indexOf(a),B.indexOf(b)+1).filter(x=>x.dataset?.r&&!x.classList.contains('xfix'))}else units=[root];if(!units.length)return;
  if(g.collapsed){const cur=g.startContainer.nodeType===3?g.startContainer.parentElement?.closest('.xfm'):g.startContainer.closest?.('.xfm');let f=cur&&root.contains(cur)?XM.fnorm(cur.dataset.f):'';
   if(fl===''||f.includes(fl))f=fl===''?'':f.replace(fl,'');else{f+=fl;if(fl==='^')f=f.replace('_','');if(fl==='_')f=f.replace('^','')}
   const sp=document.createElement('span');sp.className='xfm';sp.dataset.f=XM.fnorm(f);sp.textContent='​';g.insertNode(sp);const r=document.createRange();r.setStart(sp.firstChild,1);r.collapse(true);sel.removeAllRanges();sel.addRange(r);XM.saveRng();XM.fmtBar();return}
  const U=units.map((b,k)=>({b,s:k===0?XM.offN(b,g.startContainer,g.startOffset):0,e:k===units.length-1?XM.offN(b,g.endContainer,g.endOffset):1e9,A:XM.atoms(XM.ser(b))}));
  const inR=(u,fn)=>{let i=0;for(const a of u.A){if(a.r!=null)continue;if(i>=u.s&&i<u.e)fn(a);i++}};let all=true,any=false;U.forEach(u=>inR(u,a=>{any=true;if(!a.f.includes(fl))all=false}));if(!any)return;
  U.forEach(u=>{inR(u,a=>{if(fl===''){a.f='';return}let f=a.f.replace(fl,'');if(!all){f+=fl;if(fl==='^')f=f.replace('_','');if(fl==='_')f=f.replace('^','')}a.f=XM.fnorm(f)});u.b.innerHTML=XM.rEdit(XM.unatoms(u.A))||'<br>'});
  const a=U[0],z=U[U.length-1],p1=XM.posN(a.b,a.s),p2=XM.posN(z.b,Math.min(z.e,1e8));const r=document.createRange();try{r.setStart(p1[0],p1[1]);r.setEnd(p2[0],p2[1])}catch{}sel.removeAllRanges();sel.addRange(r);XFOC=root;XM.saveRng();XM._uforce=1;
  root.dispatchEvent(new Event('input',{bubbles:true}));XM.fmtBar()},
 rngBack(){if(XRNG&&document.body.contains(XRNG.startContainer)){const s=getSelection();s.removeAllRanges();s.addRange(XRNG);const r=XM.fRoot(XRNG.startContainer);if(r&&r.focus)r.focus({preventScroll:true});s.removeAllRanges();s.addRange(XRNG)}},
 /* 도구 막대 단추가 지금 커서 글자의 모양을 보여 줌 */
 RN:{stem:'발문',exp:'탐구 상자',box:'〈보기〉',dia:'대화',ask:'물음',ch:'선지',sub:'소문항',sans:'모범답안',scrit:'채점 기준',tbl:'자료 표'},
 fmtBar(){const s=getSelection();if(!s.rangeCount)return;const n=s.anchorNode,e=n&&(n.nodeType===1?n:n.parentElement);if(!e||!XM.fRoot(n))return;const f=XM.fnorm(e.closest('.xfm')?.dataset.f||'');document.querySelectorAll('.xrib [data-fl]').forEach(b=>b.classList.toggle('on',!!b.dataset.fl&&f.includes(b.dataset.fl)));
  const doc=$('#xdoc'),R=$('#xstR'),F=$('#xstF');if(!doc||!R||!doc.contains(n))return;const b=XM.blkAt(n,s.anchorOffset,doc);const it=XM.it(doc.dataset.i);let r=b?.dataset.r||'';if(e.closest('.xtc'))r='tbl';const v=b&&b.dataset.ind?XM.indGet(b):null;
  R.textContent=`${it?(it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it)):''} · ${XM.RN[r]||''}${b?.dataset.lab&&/^(box|ch|sub)$/.test(r)?' '+b.dataset.lab:''}${v?` · 여백 ${v.L}${v.R?'/'+v.R:''}${v.F>0?' · 들여쓰기 '+v.F:v.F<0?' · 내어쓰기 '+(-v.F):''}${v.A?' · '+({j:'양쪽',l:'왼쪽',c:'가운데',r:'오른쪽'})[v.A]+' 정렬':''}`:''}`;
  const nm={b:'진하게',i:'기울임',u:'밑줄',s:'취소선',h:'형광펜','^':'위첨자',_:'아래첨자'};F.textContent=f?[...f].map(c=>nm[c]).join('·'):'보통 글자';const A=v?.A||'';document.querySelectorAll('.xrib [data-al]').forEach(x=>x.classList.toggle('on',x.dataset.al===A));XM.rulUpd(b)},
 /* 문단 모양(문서처럼 편집의 줄 단위): data-ind="왼쪽여백,첫줄"(글자 크기 배수) */
 IND:/^(stem|exp|box|sub|sans|scrit)$/,
 indGet(b){const v=XM.pind(`⟦p:${b.dataset.ind||''}⟧`);delete v.s;return v},
 indSet(b,L,F,R=0,A=''){L=Math.max(0,Math.min(20,Math.round(L*2)/2));F=Math.max(-20,Math.min(20,Math.round(F*2)/2));R=Math.max(0,Math.min(20,Math.round((+R||0)*2)/2));
  const ps=XM.pstr({L,F,R,A});if(!ps){delete b.dataset.ind;for(const k of['--il','--if','--ir','text-align'])b.style.removeProperty(k)}else{b.dataset.ind=ps;b.style.setProperty('--il',L+'em');b.style.setProperty('--if',F+'em');b.style.setProperty('--ir',R+'em');if(A)b.style.textAlign=XM.AL[A];else b.style.removeProperty('text-align')}},
 bser(b){return(b.dataset.ind&&XM.IND.test(b.dataset.r)?`⟦p:${b.dataset.ind}⟧`:'')+XM.ser(b)},
 indBlocks(){const doc=$('#xdoc'),s=getSelection();if(!doc)return null;let g=s.rangeCount&&doc.contains(s.anchorNode)?s.getRangeAt(0):(XRNG&&doc.contains(XRNG.startContainer)?XRNG:null);if(!g)return null;const B=[...doc.children],a=XM.blkAt(g.startContainer,g.startOffset,doc),b=XM.blkAt(g.endContainer,g.endOffset,doc,1);return B.slice(B.indexOf(a),B.indexOf(b)+1).filter(x=>x.dataset?.r&&!x.classList.contains('xfix'))},
 indDo(fn){const B=XM.indBlocks();if(!B){msg('문단 모양은 ‘문서처럼 편집’에서 문단 안을 누른 뒤 바꿉니다.');return}const ok=B.filter(b=>XM.IND.test(b.dataset.r));if(!ok.length){msg('물음·선지·대화 줄은 문단 모양을 바꾸지 않습니다(번호 내어쓰기가 저절로 맞춰짐).');return}
  ok.forEach(b=>{const v=XM.indGet(b),r={...v,...fn(v,b)};XM.indSet(b,r.L,r.F,r.R,r.A)});XM._uforce=1;XM.docSync($('#xdoc'));XM.rulUpd()},
 /* 한글 Shift+Tab: 커서 자리에서 내어쓰기(둘째 줄부터 커서 자리에 맞춤) */
 hangHere(){const s=getSelection();if(!s.rangeCount)return;const rc=s.getRangeAt(0).getClientRects()[0];XM.indDo((v,b)=>{if(!rc)return v;const cs=getComputedStyle(b),em=parseFloat(cs.fontSize)||15.5,left=b.getBoundingClientRect().left+parseFloat(cs.paddingLeft)-Math.max(0,-v.F)*em;const x=(rc.left-left)/em;return{L:v.L,F:x>0.25?-x:0}})},
 parDlg(){const B=XM.indBlocks();if(!B){msg('문단 모양은 ‘문서처럼 편집’에서 문단 안을 누른 뒤 바꿉니다.');return}XM.saveRng();const b=B.find(x=>XM.IND.test(x.dataset.r));const v=b?XM.indGet(b):{L:0,F:0};
  $('#xpL').value=v.L;$('#xpK').value=v.F>0?'in':v.F<0?'out':'n';$('#xpF').value=Math.abs(v.F)||'';$('#xpR').value=v.R||0;$('#xpA').value=v.A||'';$('#xpd').showModal();setTimeout(()=>$('#xpL').select(),30)},
 parOk(){const L=+$('#xpL').value||0,k=$('#xpK').value,F=k==='n'?0:(+$('#xpF').value||2)*(k==='in'?1:-1),R=+$('#xpR').value||0,A=$('#xpA').value;$('#xpd').close();XM.rngBack();XM.indDo(()=>({L,F,R,A}))},
 chrDlg(){XM.saveRng();$('#xfd').showModal()},
 chrDo(fl){XM.rngBack();XM.cfmt(fl);XM.saveRng()},
 /* ---------- v44.5: 학교 양식 모양으로 편집 · 눈금자 · 문단 정렬 · 확대 ----------
    양식 모양: 한글 엔진으로 그린 시험지 쪽(머리·표·단·쪽 번호)을 배경으로 깔고, 지금 문항이 놓인 단 자리에
    편집 영역을 그 단 너비·양식 글꼴·글자 크기·줄 간격으로 겹쳐 놓는다. 그 단에서 문항 아래 내용은 잘라서 편집 영역 밑에
    이어 붙여(글이 길어지면 아래로 밀림) 실제 쪽처럼 보인다. 미리보기(fpv)를 만들 때 같은 엔진 결과로 다시 그린다. */
 alBtn(A,ic,ti){return`<button class="xrs" data-al="${A}" onmousedown="event.preventDefault()" onclick="XM.alDo('${A}')" title="${ti}">${ic}</button>`},
 alDo(A){const B=XM.indBlocks(),ok=(B||[]).filter(b=>XM.IND.test(b.dataset.r));const all=ok.length&&ok.every(b=>XM.indGet(b).A===A);XM.indDo(()=>({A:all?'':A}));if(ok.length)msg(all?'정렬을 양식 그대로로 되돌렸습니다.':({j:'양쪽',l:'왼쪽',c:'가운데',r:'오른쪽'})[A]+' 정렬했습니다.');XM.fmtBar()},
 gutW(b){try{const p=getComputedStyle(b,'::before'),w=parseFloat(p.left)+parseFloat(p.width);return isFinite(w)&&w>0?w+4:XM.GUT}catch{return XM.GUT}},
 tplOn(){return true},
 tplSet(on){try{localStorage.setItem('xedTpl',on?'1':'0')}catch{}XM.body();XM.foc();if(on&&XC.form&&!XFORM)XM.formLoad().then(ok=>ok&&XM.pv());else XM.pv()},
 zoomGet(){try{return localStorage.getItem('xedZoom')||'fit'}catch{return'fit'}},
 zoomSet(z){try{localStorage.setItem('xedZoom',z)}catch{}const e=$('#xzsel');if(e)e.value=z;const fl=$('#xtflow'),y=fl?.getBoundingClientRect().top;XM.tpLay();if(fl&&y!=null){const E=$('#exam');if(E)E.scrollTop+=fl.getBoundingClientRect().top-y}},
 statOpts(){if(!XC.form)return'';const on=XM.tplOn(),z=XM.zoomGet();return`${on&&XM.layOn()?`<button class="btn ghost sm" id="xordb" onclick="XM.ordGo()" title="여백이 가장 적게 남도록, 같은 성취기준에 든 문항끼리만 순서를 바꿔 봅니다(바꾸기 전에 물어봄)">🔀 순서 다듬기</button>${XM._ordUndo?'<button class="btn ghost sm" onclick="XM.ordUndo()">↩ 순서 되돌리기</button>':''}`:''}${on?`<span class="xzm"><button class="btn ghost sm" onclick="XM.zoomStep(-1)" title="축소 (Ctrl+마우스 휠)">−</button><select class="xsto" id="xzsel" onchange="XM.zoomSet(this.value)" title="화면 확대·축소 (Ctrl+마우스 휠)">${[['fit','쪽 폭에 맞춤'],...XM.ZST.map(v=>[String(v),Math.round(v*100)+'%'])].map(([v,t])=>`<option value="${v}"${v===z?' selected':''}>${t}</option>`).join('')}</select><button class="btn ghost sm" onclick="XM.zoomStep(1)" title="확대 (Ctrl+마우스 휠)">+</button></span>`:''}`},
 deskHtml(it){const tp=XM.tplOn()&&!!XC.form;
  if(!tp)return`<div class="xdesk" id="xdesk">${XM.docHtml(it)}</div>`;
  const w=!XFORM?`학교 양식을 열면 시험지 모양 그대로 편집합니다. <button class="btn ghost sm" onclick="XM.formLoad().then(ok=>ok&&XM.pv())">📄 양식 열기</button>`:RH.off()?`한글 엔진을 꺼 두어 양식 모양으로 그리지 못합니다. <button class="btn ghost sm" onclick="XC.opt.rhwp=true;XM.save();XM.pv()">한글 엔진 켜기</button>`:XC.opt?.fpv===false?`미리보기가 '간단히 보기'라 양식 모양으로 그리지 못합니다. <button class="btn ghost sm" onclick="XC.opt.fpv=true;XM.save();XM.pv()">양식 그대로 보기</button>`:'⏳ 학교 양식 쪽을 그리는 중… (처음 한 번은 한글 엔진 약 10MB를 받습니다)';
  return`<div class="xdesk xtpl" id="xdesk"><div class="xtwait" id="xtwait">${w}</div><div class="xtpw" id="xtpw" onscroll="XM.rulUpd()" onwheel="XM.zoomWheel(event)"><div class="xtpg pend" id="xtpg"><div id="xtpages"></div><div class="xtflow" id="xtflow">${XM.docHtml(it)}<div class="xtbel" id="xtbel"></div></div></div></div></div>`},
 /* 양식 선지 표가 한 줄에 몇 개씩인지(선지 칸 = 번호 칸 + 글 칸) */
 rulHtml(){return`<div class="xrul" id="xrul" hidden onmousedown="event.preventDefault()" onpointerdown="XM.rulDown(event)" ondblclick="XM.parDlg()" title="눈금자 — ▽ 첫 줄 · △ 왼쪽 여백 · ▭ 둘 다 · 오른쪽 △ 오른쪽 여백을 끌어 바꿉니다. 두 번 누르면 문단 모양"><div class="xrin" id="xrin"></div></div>`},
 chPer(){if(!XFORM)return 1;if(XM._chp&&XM._chp[0]===XFORM)return XM._chp[1];let n=1;try{const A=XFORM.A,i=A.S.choice;if(i!=null){const p=XB.kids(XB.parse(XFORM.files[A.sp]).documentElement,'p')[i],tr=XB.kids(XB.desc(p,'tbl')[0],'tr')[0];n=Math.max(1,Math.min(5,Math.floor(XB.kids(tr,'tc').length/2)))}}catch{}XM._chp=[XFORM,n];return n},
 chGrid(){const fl=$('#xtflow'),doc=$('#xdoc');if(!fl||!doc)return;const it=XM.it(doc.dataset.i),per=it&&it.kind==='mc'&&!$('#xtpg')?.classList.contains('pend')&&XM.choiceList(it).every(c=>XM.plain(String(c||'')).length<=12)?XM.chPer():1;
  if(per>1)fl.dataset.chc=per;else delete fl.dataset.chc;[...doc.querySelectorAll('[data-r=ch]')].forEach((b,i)=>b.classList.toggle('cr0',per>1&&i%per===0))},
 tpPaint(d,r,G,S){const W=$('#xtpg'),doc=$('#xdoc'),fl=$('#xtflow'),PG=$('#xtpages');if(!W||!doc||!fl||!PG||doc.dataset.i!==G.id)return;const B=S.res.get(G);if(!B?.length)return;
  const b=B[0],I=S.info[b.pg],col=b.col;let bot=b.y1;for(const P of S.res.values())for(const x of P)if(x.pg===b.pg&&x.c===b.c)bot=Math.max(bot,x.y1);bot=Math.min(I.height,bot+4);
  /* 글꼴·글자 크기·줄 간격·번호 너비: 이 문항이 실제로 놓인 글 조각에서 잼 */
  const R=(JSON.parse(d.getPageTextLayout(b.pg)).runs||[]).filter(u=>(u.secIdx||0)===0&&u.parentParaIdx==null&&u.charStart!=null&&String(u.text||'').trim()&&u.x>=col.x-6&&u.x<col.x+col.width&&u.y>=b.y0-1&&u.y<=b.y1);
  const mode=a=>{const m=new Map();for(const x of a)m.set(x,(m.get(x)||0)+1);return[...m].sort((p,q)=>q[1]-p[1])[0]?.[0]};
  const fs=+mode(R.map(u=>Math.round((+u.fontSize||14)*10)/10))||14,ff=String(mode(R.map(u=>u.fontFamily).filter(Boolean))||'').replace(/["\\]/g,'');
  const ys=[...new Set(R.map(u=>Math.round(u.y)))].sort((a,c)=>a-c),dy=ys.slice(1).map((y,k)=>y-ys[k]).filter(v=>v>fs*1.05&&v<fs*2.6).sort((a,c)=>a-c),lh=dy.length?dy[dy.length>>1]:Math.round(fs*1.6);
  const r0=R.filter(u=>Math.round(u.y)===ys[0]).sort((a,c)=>a.x-c.x)[0];let g=0;
  if(r0){const m=/^\s*\d+\s*\.\s*/.exec(r0.text||'');const cv=XM._cv||(XM._cv=document.createElement('canvas').getContext('2d'));cv.font=`${fs}px "${ff}",serif`;g=r0.x-col.x+(m?cv.measureText(m[0]).width:0)}g=Math.round(Math.max(fs*1.2,Math.min(fs*5,g||fs*1.8)));const sx=r0?Math.max(0,Math.min(fs*4,Math.round(r0.x-col.x))):0;
  /* 둘째 문단부터(자료 설명·물음)는 번호 없이 단 왼쪽에서 시작하는 양식이 많음 → 줄 첫 글자 중 가장 왼쪽 */
  const lx=ys.map(y=>Math.min(...R.filter(u=>Math.round(u.y)===y).map(u=>u.x))),tl=lx.length?Math.max(0,Math.min(g,Math.round(Math.min(...lx)-col.x))):g;
  const top=Math.max(0,b.y0-(lh-fs)/2-1),cb=I.footerArea?.y||(I.height-(I.marginBottom||0)-(I.marginFooter||0));
  fl.style.cssText=`left:${col.x}px;top:${top}px;width:${col.width}px;--fs:${fs}px;--lh:${lh}px;--g:${g}px;--sx:${sx}px;--tl:${tl}px;--ff:"${ff}";--colw:${col.width}px`;
  /* v44.8: 모든 쪽을 이어 붙여 스크롤로 넘김. 지금 문항 자리는 가리고 그 단에 편집 칸 + 그 아래 내용(잘라 붙임). 넘치면 그 쪽을 늘리고 쪽 아래(꼬리말)는 늘린 끝으로 옮김 → 아무것도 겹치지 않음 */
  const N=S.info.length,mw=Math.max(...S.info.map(J=>J.width)),pm=new Map();for(const[g2,P]of S.res)for(const x of P){if(!pm.has(x.pg))pm.set(x.pg,[]);pm.get(x.pg).push([g2,x])}
  let h='';for(let p=0;p<N;p++){const J=S.info[p],L=pm.get(p)||[];let k='';
   for(const[g2,x]of L){if(g2===G){const i=B.indexOf(x);k+=`<div class="xtm${i?'':' xtm0'}" data-si="${i}" style="left:${x.col.x-6}px;top:${i?x.y0-4:top-2}px;width:${x.col.width+12}px;height:${i?x.y1-x.y0+8:bot-top+2}px"></div>`;continue}
    const lst=B[B.length-1];if(p===lst.pg&&x.c===lst.c&&x.y0>lst.y0)continue;k+=`<button class="xthb" style="left:${x.col.x-3}px;top:${x.y0-3}px;width:${x.col.width+6}px;height:${x.y1-x.y0+6}px" title="${esc(g2.lab)} 편집하기" onclick="XM.sel('${g2.id}')"><span>${esc(g2.lab)} 편집</span></button>`}
   h+=`<div class="xtpp" data-pg="${p}" style="width:${J.width}px;height:${J.height}px"><div class="xtbg">${RH.svg(d,p)}</div>${k}${B.some(x=>x.pg===p)?'<div class="xtfm"></div><div class="xtft"></div>':''}${B.length>1&&p===B[B.length-1].pg?'<div class="xtbl"></div>':''}<i class="xtpn">${p+1} / ${N}</i></div>`}
  PG.innerHTML=h;W.style.width=mw+'px';W.style.height='';
  const y1=b.y1+2,hb=bot-y1;$('#xtbel').innerHTML=B.length===1&&hb>4?RH.svg(d,b.pg,[col.x-6,y1,col.width+12,hb]):'';
  /* v44.7: 다음 단·쪽으로 이어지는 문항 = 자리(slot)마다 편집 줄을 옮겨 놓음. 마지막 자리 아래 내용은 잘라서 글 끝 뒤에 붙임 */
  const cbOf=p=>{const J=S.info[p];return J.footerArea?.y||(J.height-(J.marginBottom||0)-(J.marginFooter||0))};
  const lst=B[B.length-1];let lb=lst.y1;for(const P of S.res.values())for(const x of P)if(x.pg===lst.pg&&x.c===lst.c&&x.y0>=lst.y0)lb=Math.max(lb,x.y1);lb=Math.min(S.info[lst.pg].height,lb+4);
  const slots=B.map((x,i)=>({pg:x.pg,x:x.col.x,top:i?Math.max(0,x.y0-(lh-fs)/2-1):top,bot:i<B.length-1?Math.max(x.y1,cbOf(x.pg)-lh*0.3):cbOf(x.pg)}));
  const tb=B.length>1&&lb-lst.y1>6?RH.svg(d,lst.pg,[lst.col.x-6,lst.y1+2,lst.col.width+12,lb-lst.y1-2]):'',bl=$(`#xtpages .xtpp[data-pg="${lst.pg}"] .xtbl`);if(bl){bl.innerHTML=tb;bl.dataset.h=tb?lb-lst.y1-2:0;bl.style.cssText=`left:${lst.col.x-6}px;width:${lst.col.width+12}px`}
  const foot={};for(const x of B)if(!(x.pg in foot)){const J=S.info[x.pg],c=cbOf(x.pg);foot[x.pg]={H:J.height,PW:J.width,cb:c,svg:J.height-c>2?RH.svg(d,x.pg,[0,c,J.width,J.height-c]):''}}
  W.classList.remove('pend');XM._tpG={pg:b.pg,top,bot,H:I.height,PW:I.width,cb,slots,lb,foot,multi:B.length>1?(B[0].pg!==B[1].pg?'다음 쪽':'다음 단'):''};
  XM.chGrid();XM.tpLay();XM.tpFit();if(!XM._tpRO){XM._tpRO=new ResizeObserver(()=>{if(XM._tpRf)return;XM._tpRf=requestAnimationFrame(()=>{XM._tpRf=0;XM.tpFit()})})}XM._tpRO.disconnect();XM._tpRO.observe(fl);
  if(XM._tpScr!==G.id){XM._tpScr=G.id;const rc=fl.getBoundingClientRect();if(rc.top<90||rc.top>innerHeight-160)fl.scrollIntoView({block:'center'})}},
 /* 편집 글이 양식 자리보다 길어지면: 가림을 늘리고, 단 끝을 넘으면 그 쪽을 늘려 꼬리말을 아래로 옮김 */
 tpFit(){const g=XM._tpG,W=$('#xtpg'),fl=$('#xtflow'),doc=$('#xdoc');if(!g||!W||!fl||!doc||W.classList.contains('pend'))return;const pdOf=p=>$(`#xtpages .xtpp[data-pg="${p}"]`),pd=pdOf(g.pg);if(!pd)return;
  /* 쪽을 늘렸던 것을 되돌린 뒤 다시 잼 */
  for(const p of Object.keys(g.foot)){const e=pdOf(p);if(e){e.style.height=g.foot[p].H+'px';const fm=e.querySelector('.xtfm'),ft=e.querySelector('.xtft');if(fm)fm.style.display='none';if(ft)ft.style.display='none'}}
  fl.style.top=(pd.offsetTop+g.top)+'px';const S=g.slots,base=pd.offsetTop+g.top,K=[...doc.children];for(const k of K)k.style.transform='';
  let si=0,dx=0,dy=0,endAbs=base,lastTop=-1;const tol=2;
  for(const k of K){const t=k.offsetTop,h=k.offsetHeight;if(!h&&!k.textContent)continue;
   const sb=pdOf(S[si].pg).offsetTop+S[si].bot;if(si<S.length-1&&base+t+dy+h>sb+tol&&t!==lastTop){si++;const z=pdOf(S[si].pg);dx=S[si].x-S[0].x;dy=z.offsetTop+S[si].top-(base+t);endAbs=z.offsetTop+S[si].top}
   if(dx||dy)k.style.transform=`translate(${dx}px,${dy}px)`;endAbs=Math.max(endAbs,base+t+dy+h);if(t!==lastTop)lastTop=t}
  const belH=S.length===1?($('#xtbel')?.offsetHeight||0):0;endAbs+=belH;
  /* 마지막에 쓴 자리의 쪽·단에서 가림 늘리기, 아래 내용 붙이기, 쪽 늘리기 */
  const used=S[si],pu=pdOf(used.pg),endY=endAbs-pu.offsetTop;
  const m0=pd.querySelector('.xtm0');if(m0)m0.style.height=(si===0?Math.max(g.bot,endY+3)-g.top+2:Math.max(g.bot-g.top+2,S[0].bot-g.top+4))+'px';
  for(let i=1;i<S.length;i++){const e=pdOf(S[i].pg)?.querySelector(`.xtm[data-si="${i}"]`);if(!e)continue;const lim=i===S.length-1?Math.max(g.lb,(i===si?endY:S[i].top)+(+(pdOf(S[i].pg).querySelector('.xtbl')?.dataset.h)||0)+4):S[i].bot;e.style.top=(S[i].top-2)+'px';e.style.height=Math.max(0,lim-S[i].top+4)+'px'}
  const bl=pdOf(S[S.length-1].pg)?.querySelector('.xtbl');let need=endY;if(bl){const y=si===S.length-1?endY+3:S[S.length-1].top;bl.style.top=y+'px';need=Math.max(need,y+(+bl.dataset.h||0))}
  const F=g.foot[used.pg],ex=Math.max(0,Math.ceil(need-F.cb+4));if(ex){pu.style.height=(F.H+ex)+'px';const fm=pu.querySelector('.xtfm'),ft=pu.querySelector('.xtft');if(fm&&ft){fm.style.cssText=`display:block;left:0;top:${F.cb}px;width:${F.PW}px;height:${F.H-F.cb}px`;ft.style.cssText=`display:block;left:0;top:${F.cb+ex}px;width:${F.PW}px;height:${F.H-F.cb}px`;if(!ft.innerHTML)ft.innerHTML=F.svg}}
  const wt=$('#xtwait');if(!wt)return;const over=ex>0;wt.hidden=!over;wt.classList.toggle('over',over);
  wt.innerHTML=over?'⚠ 고친 글이 이 단(쪽) 끝을 넘었습니다. 잠시 뒤 시험지를 새로 그리면서 넘친 부분을 다음 단·쪽으로 넘깁니다.':''},
 zoomWheel(e){if(!(e.ctrlKey||e.metaKey))return;e.preventDefault();XM.zoomStep(e.deltaY<0?1:-1)},
 ZST:[0.5,0.6,0.7,0.8,0.9,1,1.1,1.25,1.5,1.75,2],
 zoomStep(d){const z=XM.zk(),L=XM.ZST;let i=d>0?L.findIndex(v=>v>z+0.001):L.length-1-[...L].reverse().findIndex(v=>v<z-0.001);if(i<0||i>=L.length)i=d>0?L.length-1:0;XM.zoomSet(String(L[i]))},
 tpLay(){const W=$('#xtpg'),w=$('#xtpw');if(W&&w&&!W.classList.contains('pend')){const z=XM.zoomGet(),pw=parseFloat(W.style.width)||794;W.style.zoom=z==='fit'?Math.max(0.5,Math.min(1.2,(w.clientWidth-10)/pw)).toFixed(3):(+z||1)}XM.rulUpd()},
 /* 눈금자 */
 zk(){const W=$('#xtpg');return W&&!W.classList.contains('pend')?(parseFloat(W.style.zoom)||1):1},
 rulBlk(){const doc=$('#xdoc');if(!doc)return null;const s=getSelection();let b=null;if(s.rangeCount&&doc.contains(s.anchorNode))b=XM.blkAt(s.anchorNode,s.anchorOffset,doc);else if(XRNG&&doc.contains(XRNG.startContainer))b=XM.blkAt(XRNG.startContainer,XRNG.startOffset,doc);
  return b&&b.dataset?.r&&!b.classList.contains('xfix')?b:[...doc.children].find(x=>x.dataset?.r&&!x.classList.contains('xfix'))||null},
 rulUpd(b){const I=$('#xrin'),R=$('#xrul');if(!I||!R)return;R.hidden=!$('#xdoc');b=b&&b.dataset?.r&&document.body.contains(b)?b:XM.rulBlk();if(!b){I.innerHTML='';XM._rg=null;return}
  const rr=R.getBoundingClientRect(),br=b.getBoundingClientRect(),cs=getComputedStyle(b),k=XM.zk(),em=(parseFloat(cs.fontSize)||15)*k,v=XM.indGet(b);if(!(br.width>0)){I.innerHTML='';return}
  const o=br.left-rr.left+parseFloat(cs.paddingLeft)*k-(v.L+Math.max(0,-v.F))*em,e=br.right-rr.left-parseFloat(cs.paddingRight)*k+v.R*em,ok=XM.IND.test(b.dataset.r);XM._rg={o,e,em,v,b,ok};
  const W=rr.width,lab=em>=12?2:4;let t='';for(let n=Math.ceil(-o/em*2)/2;o+n*em<=W;n+=0.5){const x=o+n*em;if(x<0)continue;const whole=n%1===0;t+=`<i class="xrt${whole?' w':''}" style="left:${x.toFixed(1)}px">${whole&&n>0&&n%lab===0?`<b>${n}</b>`:''}</i>`}
  const xF=o+(v.L+v.F)*em,xL=o+v.L*em,xR=e-v.R*em,dis=ok?'':' title="물음·선지·대화 줄은 여백을 바꾸지 않습니다"';
  I.innerHTML=`<div class="xrband" style="left:${o.toFixed(1)}px;width:${Math.max(0,e-o).toFixed(1)}px"></div>${t}<div class="xrmk${ok?'':' off'}"${dis}><i class="xmk f" data-m="f" style="left:${xF}px" title="첫 줄 시작 — 끌어서 들여쓰기·내어쓰기"></i><i class="xmk l" data-m="l" style="left:${xL}px" title="왼쪽 여백(둘째 줄부터) — 끌기"></i><i class="xmk b" data-m="b" style="left:${xL}px" title="왼쪽 여백과 첫 줄을 함께 옮기기"></i><i class="xmk r" data-m="r" style="left:${xR}px" title="오른쪽 여백 — 끌기"></i></div>`},
 rulDown(e){const m=e.target.closest?.('.xmk'),G=XM._rg;if(!m||!G)return;e.preventDefault();if(!G.ok){msg('물음·선지·대화 줄은 여백을 바꾸지 않습니다(번호 내어쓰기가 저절로 맞춰짐). 발문·<보기>·소문항 줄을 누른 뒤 끄세요.');return}
  const B=(XM.indBlocks()||[G.b]).filter(b=>XM.IND.test(b.dataset.r));if(!B.length)return;const rr=$('#xrul').getBoundingClientRect(),k=m.dataset.m,v0={...G.v};
  const ln=document.createElement('div');ln.className='xrguide';ln.style.top=rr.bottom+'px';const tip=document.createElement('div');tip.className='xrtip';tip.style.top=(rr.top-26)+'px';document.body.append(ln,tip);
  const h2=x=>Math.round(x*2)/2;
  const val=ev=>{const x=ev.clientX-rr.left,u=(x-G.o)/G.em,v={...v0};if(k==='f')v.F=h2(u)-v0.L;else if(k==='l'){v.L=Math.max(0,h2(u));v.F=v0.L+v0.F-v.L}else if(k==='b')v.L=Math.max(0,h2(u));else v.R=Math.max(0,h2((G.e-x)/G.em));
   v.L=Math.min(20,v.L);v.F=Math.max(-20,Math.min(20,v.F));v.R=Math.min(20,v.R);return v};
  const show=(ev,v)=>{ln.style.left=ev.clientX+'px';tip.style.left=ev.clientX+'px';tip.textContent=k==='r'?`오른쪽 여백 ${v.R}글자`:`왼쪽 여백 ${v.L}글자 · 첫 줄 ${v.F>0?'들여쓰기 '+v.F+'글자':v.F<0?'내어쓰기 '+(-v.F)+'글자':'그대로'}`};
  const mv=ev=>{const v=val(ev);for(const b of B)XM.indSet(b,v.L,v.F,v.R,XM.indGet(b).A);show(ev,v);XM.rulUpd(G.b)};
  const up=ev=>{removeEventListener('pointermove',mv);removeEventListener('pointerup',up);ln.remove();tip.remove();mv(ev);XM._uforce=1;XM.docSync($('#xdoc'));XM.rulUpd(G.b)};
  addEventListener('pointermove',mv);addEventListener('pointerup',up);show(e,v0)},
 keyHelp(){$('#xkd').showModal()},
 /* 한글 단축키(문서 편집·글자 칸·표 칸 공통). 처리했으면 true */
 hkey(e){if(e.isComposing||e.keyCode===229)return false;const c=e.ctrlKey||e.metaKey,a=e.altKey,sh=e.shiftKey,K=e.code;const stop=()=>{e.preventDefault();e.stopPropagation();return true};
  if(XM._chord){const t=XM._chord;XM._chord=0;if(Date.now()-t<2500&&!a){if(K==='KeyM'){stop();XM.saveRng();XM.mathOpen();return true}if(K==='KeyT'){stop();XM.tgGo();return true}if(K==='KeyC'){stop();XM.saveRng();XM.chemOpen();return true}if(K==='KeyH'){stop();XM.cfmt('h');return true}}}
  if(c&&!a&&!sh&&K==='KeyN'){XM._chord=Date.now();msg('Ctrl+N 다음 글쇠: M 수식 · C 화학식 · T 표 · H 형광펜');return stop()}
  const F={KeyB:'b',KeyI:'i',KeyU:'u'};
  if(c&&!a&&!sh&&F[K])return stop()&&(XM.cfmt(F[K]),true);
  if(a&&sh&&!c){const G={KeyB:'b',KeyI:'i',KeyU:'u',KeyP:'^',KeyS:'_',KeyC:'',KeyD:'s',KeyH:'h'};if(K in G)return stop()&&(XM.cfmt(G[K]),true)}
  if(a&&!c&&!sh&&K==='KeyL')return stop()&&(XM.chrDlg(),true);
  if(a&&!c&&!sh&&K==='KeyT')return stop()&&(XM.parDlg(),true);
  if(c&&!a&&K==='F10'){stop();const d=document.querySelector('.xsym');if(d){d.open=true;d.scrollIntoView({block:'nearest'})}return true}
  if(c&&!a&&!sh&&/^F[5-8]$/.test(e.key)){stop();const k=e.key;XM.indDo(v=>k==='F5'?{L:v.L-1,F:v.F}:k==='F6'?{L:v.L+1,F:v.F}:k==='F7'?{L:v.L,F:v.F>=0?v.F+1:v.F+1}:{L:v.L,F:v.F<=0?v.F-1:v.F-1});return true}
  if(sh&&!c&&!a&&e.key==='Tab'&&e.currentTarget?.id==='xdoc'){stop();XM.hangHere();return true}
  if(c&&!a&&e.key==='/'){stop();XM.keyHelp();return true}
  if(c&&sh&&!a){const G={KeyM:'j',KeyL:'l',KeyC:'c',KeyR:'r'};if(K in G){stop();XM.alDo(G[K]);return true}}
  if(c&&!a&&!sh&&K==='KeyS'){stop();XM.save();msg('저장했습니다. (이 앱은 고칠 때마다 저절로 저장합니다)');return true}
  return false},
 /* 자료 표: 칸을 바로 고치는 표(줄 Enter·Tab 이동, 엑셀·한글 표 붙여넣기) */
 tgRows(it){const raw=String(it.tbl||'').replace(/\r/g,'');return raw===''?[]:raw.split('\n').map(l=>l.split('\t'))},
 tgHtml(it,pg){const id=it.id,R=XM.tgRows(it);const btn=(op,t,ti)=>`<button class="btn ghost sm" onmousedown="event.preventDefault()" onclick="XM.tgOp('${id}','${op}')" title="${ti}">${t}</button>`;
  if(!R.length)return`<div class="xsub xtgw" data-i="${id}"><b>자료 표</b> <button class="btn ghost sm" onclick="XM.tgNew('${id}')">＋ 표 만들기</button> <small class="hint">Ctrl+N, T · 엑셀·한글 표를 복사해 첫 칸에 붙여넣어도 됩니다</small></div>`;
  const C=Math.max(1,...R.map(r=>r.length));
  if(pg)return`<div class="xtgw pg" data-i="${id}"><div class="xtgo" contenteditable="false">${btn('r+','＋ 줄','커서 아래에 줄 넣기')}${btn('c+','＋ 칸','커서 오른쪽에 칸 넣기')}${btn('r-','− 줄','커서가 있는 줄 지우기')}${btn('c-','− 칸','커서가 있는 칸 지우기')}${btn('del','표 지우기','표 전체 지우기')} <small>Tab 다음 칸 · 마지막 칸 Tab 줄 추가</small></div>${XM.tgTable(id,R)}</div>`;
  return`<div class="xsub xtgw" data-i="${id}"><div class="f"><b>자료 표</b> ${btn('r+','＋ 줄','커서 아래에 줄 넣기')}${btn('c+','＋ 칸','커서 오른쪽에 칸 넣기')}${btn('r-','− 줄','커서가 있는 줄 지우기')}${btn('c-','− 칸','커서가 있는 칸 지우기')}${btn('del','표 지우기','표 전체 지우기')} <small class="hint">첫 줄은 제목 줄 · Tab 다음 칸(마지막 칸에서는 줄 추가) · 엑셀·한글 표 붙여넣기 · 칸 안에서도 수식·화학식·글자 모양</small></div>
   ${XM.tgTable(id,R)}</div>`},
 tgTable(id,R){const C=Math.max(1,...R.map(r=>r.length));return`<table class="xtg">${R.map((r,i)=>`<tr${i?'':' class="xh"'}>${Array.from({length:C},(_,j)=>`<td class="xf xtc" contenteditable="true" spellcheck="false" data-i="${id}" data-tr="${i}" data-tc="${j}" onfocus="XM.ff(this);XM._tgc=[${i},${j}]" onkeydown="XM.tgKey(event)" onpaste="XM.tgPaste(event)" onbeforeinput="event.stopPropagation()" oninput="event.stopPropagation();XM.fin(this)" onclick="XM.chipClick(event)">${XM.rEdit(r[j]||'')}</td>`).join('')}</tr>`).join('')}</table>`},
 tgGrid(w){return[...w.querySelectorAll('tr')].map(tr=>[...tr.cells].map(td=>XM.ser(td).replace(/[\t\n]+/g,' ')))},
 tgIn(td){const w=td.closest('.xtgw'),it=XM.it(w?.dataset.i);if(!it)return;it.tbl=XM.tgGrid(w).map(r=>r.join('\t')).join('\n');XM.save();clearTimeout(XM._pt);XM._pt=setTimeout(()=>XM.pv(),300)},
 tgRe(id,R,i,j){const it=XM.it(id);it.tbl=R.length?R.map(r=>r.join('\t')).join('\n'):'';XM.save();const w=document.querySelector(`.xtgw[data-i="${id}"]`);if($('#xdoc')&&(!w||w.classList.contains('pg')&&!R.length)){XM.body();if(i!=null)setTimeout(()=>XM.tgFoc(id,i,j),0);return}if(w){const t=document.createElement('div');t.innerHTML=XM.tgHtml(it,w.classList.contains('pg'));w.replaceWith(t.firstElementChild)}XM.pv();if(i!=null)XM.tgFoc(id,i,j)},
 tgFoc(id,i,j,end){const w=document.querySelector(`.xtgw[data-i="${id}"]`);const td=w?.querySelector(`td[data-tr="${i}"][data-tc="${j}"]`);if(!td)return;td.focus();const r=document.createRange();r.selectNodeContents(td);if(end)r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);td.scrollIntoView({block:'nearest'})},
 tgNew(id){XM.tgRe(id,[['','',''],['','',''],['','','']],0,0)},
 tgGo(){const it=XM.it(XSEL);if(!it)return;if(!XM.tgRows(it).length)XM.tgNew(it.id);else XM.tgFoc(it.id,0,0)},
 async tgOp(id,op){const w=document.querySelector(`.xtgw[data-i="${id}"]`);if(!w)return;let R=XM.tgGrid(w);const[i,j]=XM._tgc&&XM._tgc[0]<R.length?XM._tgc:[R.length-1,0];const C=Math.max(1,...R.map(r=>r.length));R=R.map(r=>[...r,...Array(C-r.length).fill('')]);
  if(op==='r+'){R.splice(i+1,0,Array(C).fill(''));return XM.tgRe(id,R,i+1,j)}
  if(op==='c+'){R.forEach(r=>r.splice(j+1,0,''));return XM.tgRe(id,R,i,j+1)}
  if(op==='r-'){if(R.length<2)return msg('줄이 하나뿐입니다. 표를 없애려면 ‘표 지우기’를 누르세요.');R.splice(i,1);return XM.tgRe(id,R,Math.min(i,R.length-1),j)}
  if(op==='c-'){if(C<2)return msg('칸이 하나뿐입니다.');R.forEach(r=>r.splice(j,1));return XM.tgRe(id,R,i,Math.min(j,C-2))}
  if(op==='del'){if(R.flat().some(x=>x.trim())&&!await appConfirm('자료 표를 지울까요?'))return;XM._tgc=null;return XM.tgRe(id,[])}},
 tgKey(e){e.stopPropagation();if(XM.hkey(e))return;const td=e.currentTarget,id=td.dataset.i,i=+td.dataset.tr,j=+td.dataset.tc,tr=td.parentNode,nr=tr.parentNode.rows.length,nc=tr.cells.length;
  if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey){e.preventDefault();if(e.shiftKey){if(j>0)XM.tgFoc(id,i,j-1);else if(i>0)XM.tgFoc(id,i-1,nc-1);return}if(j<nc-1)XM.tgFoc(id,i,j+1);else if(i<nr-1)XM.tgFoc(id,i+1,0);else{XM._tgc=[i,j];XM.tgOp(id,'r+');XM.tgFoc(id,i+1,0)}return}
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(i<nr-1)XM.tgFoc(id,i+1,j,1);else{XM._tgc=[i,j];XM.tgOp(id,'r+');XM.tgFoc(id,i+1,j)}}},
 tgPaste(e){e.stopPropagation();const td=e.currentTarget,cd=e.clipboardData||window.clipboardData;let t=String(cd.getData('text/plain')||'').replace(/\r/g,'').replace(/\n+$/,'');e.preventDefault();if(!t)return;
  if(!/[\t\n]/.test(t)){document.execCommand('insertText',false,t);return}
  const id=td.dataset.i,i0=+td.dataset.tr,j0=+td.dataset.tc,P=t.split('\n').map(l=>l.split('\t'));let R=XM.tgGrid(td.closest('.xtgw'));const C=Math.max(...R.map(r=>r.length),j0+Math.max(...P.map(r=>r.length)));while(R.length<i0+P.length)R.push([]);R=R.map(r=>[...r,...Array(C-r.length).fill('')]);
  P.forEach((r,a)=>r.forEach((v,b)=>R[i0+a][j0+b]=v.trim()));XM.tgRe(id,R,i0,j0);msg(`표 ${P.length}줄 × ${Math.max(...P.map(r=>r.length))}칸을 붙여넣었습니다.`)},
 async chipClick(e){const c=e.target.closest('.xc');if(!c)return;e.preventDefault();XFOC=c.closest('.xf');const g=XM.tokens(c.dataset.t)[0];XM.editChip=c;
  if(g.k==='m')XM.mathOpen(g.t,c);else if(g.k==='c')XM.chemOpen(g.t,c);else if(g.k==='u'){const v=await appPrompt('밑줄 글자 (비우면 밑줄 없앰)',g.t);if(v==null)return;XM.replaceChip(c,v?`⟦u:${v}⟧`:'',v)}
  else if(g.k==='r'){const[b,r]=g.t.split('|');const nb=await appPrompt('글자',b);if(nb==null)return;const nr=await appPrompt('덧말',r||'');if(nr==null)return;XM.replaceChip(c,nb?`⟦r:${nb}|${nr}⟧`:'')}},
 replaceChip(c,tok,plainIfEmpty){const el=c.closest('.xf');if(tok){const w=document.createElement('span');w.innerHTML=XM.tokHtml(tok);c.replaceWith(w.firstChild)}else c.replaceWith(document.createTextNode(plainIfEmpty||''));XM.fin(el)},
 /* 미리보기(문항 하나) */
 pv(){const e=$('#xpv'),it=XM.it(XSEL);if(!e||!it)return;if(XFORM&&XC.opt?.fpv!==false){clearTimeout(XM._fpt);XM._fpt=setTimeout(()=>XM.fpv(),e.dataset.f?350:0);if(e.dataset.f)return}e.dataset.f='';e.innerHTML=XM.itemPv(it,true)+(XFORM&&XC.opt?.fpv===false?`<p class="hint" style="margin-top:6px"><button class="btn ghost sm" onclick="XC.opt.fpv=true;XM.save();XM.pv()">📄 학교 양식 그대로 보기</button></p>`:'')+(XC.form&&!XFORM?`<p class="hint" style="margin-top:6px">위는 어림 미리보기입니다. <button class="btn ghost sm" onclick="XM.formLoad().then(ok=>ok&&XM.pv())">📄 학교 양식 그대로 보기</button></p>`:'');XM.ptsFix(e)},
 /* v33: 서술형 채점 = 이 시험에 연결된 채점 자료(kind essay, exam: 시험 id). 서술형 문항(소문항마다 한 채점 문항)·배점·모범답안·채점기준을 옮겨 감 */
 gradeQs(X){const SA=X.items.filter(i=>i.kind==='sa'&&!XM.isBlank(i)),Q=[],T=v=>String(v??'').trim();
  SA.forEach((it,k)=>{const n=k+1,stem=T(it.stem),subs=(it.subs||[]).filter(s=>T(s.t)),std=Array.isArray(it.std)&&it.std.length?{std:[...it.std]}:{};
   if(subs.length)subs.forEach((s,j)=>Q.push({id:`${n}-${j+1}`,pts:+s.pts||0,text:(stem?stem+'\n':'')+`${n}-${j+1}) ${T(s.t)}`,ans:T(s.ans),sim:'',crit:T(s.crit),kw:'',type:'text',_oid:null,src:'exam',...std}));
   else Q.push({id:String(n),pts:+it.pts||0,text:stem,ans:T(it.ans),sim:'',crit:T(it.crit),kw:'',type:'text',_oid:null,src:'exam',...std})});return Q},
 async grade(){const X=XC;if(!X)return;const Q=XM.gradeQs(X);if(!Q.length)return appAlert('채점할 서술형 문항이 없습니다. ✏ 문항에서 서술형 문항을 먼저 쓰세요.');
  let w=WS.list.find(x=>x.kind==='essay'&&x.exam===X.id);const isNew=!w;
  if(!w){w={id:uid(),kind:'essay',exam:X.id,year:X.info.year,sem:X.info.sem,term:X.info.round==2?'기말':'중간',subj:X.info.subj||'',made:Date.now(),upd:Date.now()};WS.list.push(w);await wsSaveIdx()}
  else Object.assign(w,{year:X.info.year,sem:X.info.sem,term:X.info.round==2?'기말':'중간',subj:X.info.subj||''});
  await XM.leave();await wsEnter(w.id,isNew);XM.syncQs(Q)},
 /* 시험지의 서술형 문항을 채점 문항에 맞춤: 처음이면 그대로, 바뀐 곳이 있으면 물어보고 고침(채점한 답안·점수는 그대로) */
 async syncQs(Q){if(!S||!WSCUR)return;const T=v=>String(v??'').trim();
  if(!S.qs.length){S.qs=Q;S.step=Q.every(q=>q.ans&&q.crit)?3:2;await save();render();msg(`시험지의 서술형 ${Q.length}문항(모범답안·채점기준 포함)을 가져왔습니다. ${S.step===3?'3단계에서 학생 답안지를 올리세요.':'2단계에서 비어 있는 모범답안·채점기준을 채우세요.'}`);return}
  const ch=[],add=[];for(const q of Q){const o=S.qs.find(x=>String(x.id)===q.id);if(!o){add.push(q);continue}const d=['text','ans','crit','pts'].filter(k=>T(o[k])!==T(q[k]));if(d.length)ch.push([o,q,d])}
  if(!ch.length&&!add.length)return;
  if(!await appConfirm(`시험지의 서술형 문항이 채점 자료와 다릅니다.\n${ch.map(([o,q,d])=>`· ${q.id}: ${d.map(k=>({text:'문제',ans:'모범답안',crit:'채점기준',pts:'배점'})[k]).join('·')} 바뀜`).concat(add.map(q=>`· ${q.id}: 새 문항`)).join('\n')}\n\n시험지 내용으로 채점 문항을 고칠까요? (이미 채점한 답안의 점수는 그대로이니, 기준을 고쳤으면 다시 채점하세요)`))return;
  for(const[o,q,d]of ch)for(const k of d)o[k]=q[k];S.qs.push(...add);await save();render();msg('시험지 내용으로 채점 문항을 고쳤습니다.')},
 async backTo(id){try{await save();clearTimeout(wsT);await wsSaveIdx().catch(()=>{})}catch{}WSCUR=null;const w=WS.list.find(x=>x.id===id);if(!w)return homeOpen();await XM.enter(w,false)},
 /* v32: 학교 양식(hwpx)에 실제로 넣은 모양 그대로 — 내보내기와 같은 코드로 만든 뒤 화면에 그림 */
 async build1(teacher=true,lay){const fresh={files:{...XFORM.files},order:[...XFORM.order]};return XB.build(XC,fresh,{teacher,dry:true,stdStu:!!XC.opt?.stdStu,lay})},
 /* v44.7: 자동 배치 — 한글 엔진으로 그려 보고, 단·쪽에서 갈라진 문항이 있으면 그 단의 문항 사이 빈 줄을 줄여 맞추거나(조금 넘칠 때) 그 문항을 다음 단으로 넘김. 다 되면 일찍 끝난 단은 문항 사이를 고르게 늘림 */
 layOn(){return XC.opt?.relay!==false},
 async layRun(teacher=true,r0){let lay={brk:new Set(),sh:new Map(),gr:new Map(),tr:new Set()};let r=r0||await XM.build1(teacher);let d=await RH.open(r),S=RH.spots(d,r);if(!XM.layOn())return{r,d,S,lay:null};
  const key=JSON.stringify([teacher,XC.items,XC.opt,XC.form?.at]);const C=XM._layC?.[key];if(C){lay=C;r=await XM.build1(teacher,lay);d=await RH.open(r);return{r,d,S:RH.spots(d,r),lay}}
  /* v44.7 여백 최소 배치: ① 문항마다 단 맨 위에서 시작하게 그려 높이를 재고 ② 문항 순서는 그대로, 단 나눔을 전체에서 한 번에 고름(단 수 최소 → 남는 여백 최소) ③ 단 안 간격을 고르게 나눔 ④ 그려 보고 어긋나면 바로잡음. 예전 방식(앞에서부터 차례로)과 견줘 단이 적고 여백이 적은 쪽을 씀 */
  const r00=r,fix=async L=>{let rr=await XM.build1(teacher,L),dd=await RH.open(rr),SS=RH.spots(dd,rr);for(let n=0;n<14&&XM.layStep(rr,SS,L);n++){rr=await XM.build1(teacher,L);dd=await RH.open(rr);SS=RH.spots(dd,rr)}return{r:rr,d:dd,S:SS,lay:L,sc:XM.layScore(rr,SS)}};
  let B=null,pc=0;try{const ids=r00.groups.map(g=>g.id);if(ids.length>1){const Sx=S;const r1=await XM.build1(teacher,{brk:new Set(ids.slice(1)),sh:new Map(),gr:new Map()}),d1=await RH.open(r1),S1=RH.spots(d1,r1),M=XM.layMeasure(r00,Sx,r1,S1);
   if(M){await XM.layGmin(teacher,M,ids);const P=XM.layDP(M,ids);if(P){pc=P.cols;B=await fix(XM.layFromPlan(M,ids,P))}}}}catch(e){console.warn('layPlan',e)}
  let A=null;if(!B||B.sc.cols>pc){try{let L={brk:new Set(),sh:new Map(),gr:new Map(),tr:new Set()};r=r00;d=await RH.open(r);S=RH.spots(d,r);for(let n=0;n<14&&XM.layStep(r,S,L);n++){r=await XM.build1(teacher,L);d=await RH.open(r);S=RH.spots(d,r)}if(XM.layGrow(r,S,L)){r=await XM.build1(teacher,L);d=await RH.open(r);S=RH.spots(d,r)}A={r,d,S,lay:L,sc:XM.layScore(r,S)}}catch(e){console.warn('greedy',e)}}
  const W=!A?B:!B?A:(B.sc.cols<A.sc.cols||B.sc.cols===A.sc.cols&&B.sc.white<A.sc.white)?B:A;if(W){({r,lay}=W);d=await RH.open(r);S=RH.spots(d,r)}
  XM._layC={[key]:lay};return{r,d,S,lay}},
 /* 재기: 문항 높이(id별)·단 크기·보통 간격 */
 layMeasure(r,S,r1,S1){const G=r1.groups,geo=XM.layGeo(S1),pos=[],H={};
  for(const g of G){const P=S1.res.get(g);if(!P)return null;pos.push(P[0]);H[g.id]=P.reduce((a,x)=>a+x.y1-x.y0,0)}
  /* 문항 뒤 빈 줄(서술형 답 칸 등)까지 넣은 실제 높이: 원래 그림에서 다음 문항 시작까지(같은 단일 때) − 보통 간격 */
  const G0=r.groups,gs=[];for(let i=0;i+1<G0.length;i++){const a=S.res.get(G0[i]),b=S.res.get(G0[i+1]);if(!a||!b)continue;const x=a[a.length-1],y=b[0];if(a.length===1&&x.pg===y.pg&&x.c===y.c&&y.y0>x.y1)gs.push([G0[i].id,y.y0-x.y1])}
  const gv=gs.map(x=>x[1]).sort((a,b)=>a-b),gMed=gv.length?gv[gv.length>>1]:20;const ex={};for(const[id,gp]of gs)ex[id]=Math.max(0,gp-gMed);
  const lh=gMed;for(const g of G){if(ex[g.id]!=null)H[g.id]+=ex[g.id];else{const E=g.els.filter(e=>e&&e.localName==='p');let t=0;for(let q=E.length-2;q>=0;q--){if(XB.desc(E[q],'t').some(x=>x.textContent.trim())||XB.desc(E[q],'tbl').length||XB.desc(E[q],'pic').length)break;t++}H[g.id]+=t*lh}}
  const tops=new Map();G.forEach((g,i)=>{const x=pos[i],k=x.pg+':'+x.c;if(!tops.has(k))tops.set(k,{y:x.y0,i})});
  const saI=G.findIndex(g=>g.sa),ty=[...tops.values()].filter(t=>t.i!==0&&t.i!==saI).map(t=>t.y),Tb=ty.length?Math.min(...ty):null,tH=saI>0&&Tb!=null?Math.max(0,pos[saI].y0-Tb):0;
  const nc=Math.max(1,...pos.map(x=>x.c+1)),NP=S1.info.length,cache=new Map();
  const capOf=k=>{if(cache.has(k))return cache.get(k);const pg=pos[0].pg+Math.floor((pos[0].c+k)/nc),c=(pos[0].c+k)%nc,p=Math.min(pg,NP-1);const t=k===0?pos[0].y0:(tops.get(pg+':'+c)?.y??(pg===pos[0].pg?pos[0].y0:Tb??pos[0].y0));const v=Math.max(40,geo.cb(p)-t-2);cache.set(k,v);return v};
  const g0=gMed;return{H,tH,sa:new Set(G.filter(g=>g.sa).map(g=>g.id)),capOf,nc,g0,gmin:g0*0.85,gmax:g0+48,tol:Math.min(10,g0*0.3)}},
 /* 빈 줄을 가장 줄였을 때의 실제 간격을 그려서 잼 */
 async layGmin(teacher,M,ids){const ck=XC.form?.at+'|'+teacher;if(XM._gmin?.[ck]){M.gmin=Math.min(M.g0,XM._gmin[ck]);return}try{const sh=new Map(ids.map(id=>[id,30])),r=await XM.build1(teacher,{brk:new Set(),sh,gr:new Map()}),d=await RH.open(r),S=RH.spots(d,r),v=[];for(let i=0;i+1<r.groups.length;i++){const a=S.res.get(r.groups[i]),b=S.res.get(r.groups[i+1]);if(!a||!b||a.length>1||r.groups[i].sa)continue;const x=a[0],y=b[0];if(x.pg===y.pg&&x.c===y.c&&y.y0>x.y1)v.push(y.y0-x.y1)}v.sort((a,b)=>a-b);if(v.length){M.gmin=Math.min(M.g0,v[v.length>>1]+1);(XM._gmin=XM._gmin||{})[ck]=M.gmin}}catch(e){console.warn(e)}},
 /* 순서(id 배열)가 정해졌을 때 단 나눔을 전체에서 고름: 비용 = 단 수×큰 수 + 남는 여백² (마지막 단 제외) */
 layDP(M,ids){const n=ids.length,BIG=1e9,K=n+8,{g0,gmin}=M;let fs=ids.findIndex(id=>M.sa.has(id));const H=ids.map((id,i)=>M.H[id]+(i===fs?M.tH:0));
  const f=Array.from({length:n+1},()=>new Float64Array(K+2).fill(Infinity)),nx=Array.from({length:n+1},()=>new Int32Array(K+2));for(let k=0;k<=K+1;k++)f[n][k]=0;
  for(let i=n-1;i>=0;i--)for(let k=K;k>=0;k--){const cap=M.capOf(k);let sh=0;
   for(let j=i+1;j<=n;j++){sh+=H[j-1];const m=j-i-1;if(sh+m*gmin>cap+M.tol&&j>i+1)break;const span=j===i+1&&sh>cap?Math.ceil(sh/cap):1;if(k+span>K+1)break;
    const left=cap-sh-m*g0;const c=j===n?0:left>=0?Math.max(0,left-m*48)**2:left*left*0.3;const t=BIG*span+c+f[j][k+span];if(t<f[i][k]){f[i][k]=t;nx[i][k]=j*100+span}}}
  if(!isFinite(f[0][0]))return null;const plan=[];let i=0,k=0,cols=0;while(i<n){const v=nx[i][k],j=Math.floor(v/100),sp=v%100;plan.push({i,j,k,cap:M.capOf(k),sh:H.slice(i,j).reduce((a,b)=>a+b,0)});cols+=sp;i=j;k+=sp}
  return{cost:f[0][0],cols,plan,white:f[0][0]-BIG*cols}},
 layFromPlan(M,ids,P){const lay={brk:new Set(),sh:new Map(),gr:new Map(),tr:new Set()},{g0,gmin,gmax}=M,n=ids.length;
  for(const c of P.plan){if(c.i>0)lay.brk.add(ids[c.i]);const m=c.j-c.i-1;if(m>0&&c.j<n){const gap=Math.min(gmax,Math.max(gmin,(c.cap-c.sh)/m));for(let q=c.i;q<c.j-1;q++){if(gap<g0-1)lay.sh.set(ids[q],Math.max(30,Math.round(gap/g0*100)));else if(gap>g0+1)lay.gr.set(ids[q],Math.round((gap-g0)*75))}}}
  return lay},
 layPlan(r,S,r1,S1){const M=XM.layMeasure(r,S,r1,S1);if(!M)return null;const ids=r1.groups.map(g=>g.id),P=XM.layDP(M,ids);return P?XM.layFromPlan(M,ids,P):null},
 /* 같은 성취기준 안에서만 문항 순서를 바꿔 여백을 더 줄일 수 있는지 찾음(객관식끼리·서술형끼리) */
 async ordFind(){if(!XFORM||RH.off())return null;if(!RH.m)await RH.load();const r=await XM.build1(true),d=await RH.open(r),S=RH.spots(d,r),ids=r.groups.map(g=>g.id);if(ids.length<3)return null;
  const r1=await XM.build1(true,{brk:new Set(ids.slice(1)),sh:new Map(),gr:new Map()}),d1=await RH.open(r1),S1=RH.spots(d1,r1),M=XM.layMeasure(r,S,r1,S1);if(!M)return null;
  const key=id=>{const it=XM.it(id);const st=[...(it?.std||[])].sort();return st.length?it.kind+'|'+JSON.stringify(st):'#'+id};
  const base=XM.layDP(M,ids);if(!base)return null;let best={ids:[...ids],P:base};const slots=new Map();ids.forEach((id,i)=>{const k=key(id);if(!slots.has(k))slots.set(k,[]);slots.get(k).push(i)});
  const groups=[...slots.values()].filter(a=>a.length>1);if(!groups.length)return{base,best,M,ids,none:true};
  /* 담금질: 같은 묶음 안 두 자리 바꾸기 */
  /* 같은 결과가 나오게 씨앗 고정 난수, 네 번 다시 시작해 서로 다른 후보 여럿을 모음 */
  let sd=12345;const rnd=()=>{sd=sd+0x6D2B79F5|0;let t=Math.imul(sd^sd>>>15,1|sd);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
  const sc=p=>p.cost,C=new Map();
  for(let rs=0;rs<4;rs++){let cur={ids:[...ids],P:base},T=Math.max(1,base.white||1)*0.5,bR={ids:[...ids],P:base};
   for(let it=0;it<2500;it++){const g=groups[(rnd()*groups.length)|0],a=g[(rnd()*g.length)|0],b=g[(rnd()*g.length)|0];if(a===b)continue;const nx=[...cur.ids];[nx[a],nx[b]]=[nx[b],nx[a]];const P=XM.layDP(M,nx);if(!P)continue;
    const dlt=sc(P)-sc(cur.P);if(dlt<0||rnd()<Math.exp(-dlt/T)){cur={ids:nx,P};if(sc(P)<sc(bR.P))bR={ids:nx,P}}T*=0.998}
   if(bR.ids.join()!==ids.join())C.set(bR.ids.join(),bR);if(sc(bR.P)<sc(best.P))best=bR}
  const cands=[...C.values()].sort((a,b)=>sc(a.P)-sc(b.P)).slice(0,3);
  return{base,best,cands,M,ids}},
 async ordGo(){const b=$('#xordb');if(b){b.disabled=true;b.textContent='⏳ 찾는 중…'}try{const R=await XM.ordFind();if(!R){await appAlert('양식 모양으로 그릴 수 없어 순서 다듬기를 하지 못했습니다.');return}
   if(R.none){await appAlert('같은 성취기준에 든 문항이 둘 이상인 묶음이 없어 바꿀 수 있는 순서가 없습니다. 문항마다 성취기준을 넣어 주세요.');return}
   if(!R.cands.length){await appAlert('지금 순서가 이미 여백이 가장 적습니다(같은 성취기준 안에서 바꿔도 나아지지 않음).');return}
   /* 어림 계산이 아니라 실제로 양식에 넣어 본 결과로 비교(후보 최대 세 개) */
   const real=async()=>{XM._layC=null;const L=await XM.layRun(true);const sc=XM.layScore(L.r,L.S);return{cols:Math.ceil(sc.cols),white:sc.white,pages:L.d.pageCount()}};
   const mk=ids=>{const pos=new Map(ids.map((id,i)=>[id,i])),si=XC.items.map((it,i)=>pos.has(it.id)?i:-1).filter(i=>i>=0).sort((a,b)=>R.ids.indexOf(XC.items[a].id)-R.ids.indexOf(XC.items[b].id));const nw=[...XC.items];si.forEach((x,k)=>{nw[x]=XM.it(ids[k])});return nw};
   const old0=XC.items,A0=await real(),better=(a,b)=>a.pages<b.pages||a.pages===b.pages&&(a.cols<b.cols||a.cols===b.cols&&a.white<b.white*0.85-30);let win=null;
   try{for(const c of R.cands){XC.items=mk(c.ids);const A1=await real();if(better(A1,win?win.A:A0))win={c,A:A1,nw:XC.items}}}finally{XC.items=old0;XM._layC=null}
   if(!win){await appAlert('지금 순서가 이미 여백이 가장 적습니다(같은 성취기준 안에서 바꿔도 실제로는 나아지지 않음).');return}
   R.best=win.c;const nw=win.nw,A1=win.A,dc=A0.cols-A1.cols,dp=A0.pages-A1.pages;
   const no=id=>{const it=XM.it(id);return it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it)},mv=R.ids.map((id,i)=>R.best.ids[i]!==id?`${no(id)} 자리 ← ${no(R.best.ids[i])}`:'').filter(Boolean);
   if(!await appConfirm(`같은 성취기준 안에서만 순서를 바꾸면 ${dp>0?`시험지가 ${dp}쪽 줄고 `:''}${dc>0?`단이 ${dc}개 줄어듭니다`:'단 수는 같지만 남는 여백이 줄어듭니다'}.\n\n${mv.join('\n')}\n\n이렇게 바꿀까요? (번호·정답표·성취기준 표는 새 순서로 다시 매겨집니다. 바로 아래 '되돌리기'로 원래대로 돌릴 수 있습니다)`))return;
   XM._ordUndo=XC.items.map(i=>i.id);XC.items=nw;XM._layC=null;XM.save();XM.render()}finally{const b2=$('#xordb');if(b2){b2.disabled=false;b2.textContent='🔀 순서 다듬기'}}},
 ordUndo(){const U=XM._ordUndo;if(!U)return;const m=new Map(XC.items.map(i=>[i.id,i]));XC.items=U.map(id=>m.get(id)).filter(Boolean).concat(XC.items.filter(i=>!U.includes(i.id)));XM._ordUndo=null;XM._layC=null;XM.save();XM.render()},
 layScore(r,S){const geo=XM.layGeo(S),cols=new Map();let split=0;for(const g of r.groups){const P=S.res.get(g)||[];if(P.length>1)split++;for(const x of P){const k=x.pg*10+x.c;cols.set(k,Math.max(cols.get(k)||0,x.y1))}}const ks=[...cols.keys()].sort((a,b)=>a-b);let w=0;ks.slice(0,-1).forEach(k=>{w+=Math.max(0,geo.cb(Math.floor(k/10))-cols.get(k))});return{cols:ks.length+split*0.5,white:w}},
 layGeo(S){const cb=p=>{const J=S.info[p];return J.footerArea?.y||(J.height-(J.marginBottom||0)-(J.marginFooter||0))},top=new Map();for(const P of S.res.values())for(const x of P){const k=x.pg+':'+x.c;top.set(k,Math.min(top.get(k)??1e9,x.y0))}return{cb,top}},
 layStep(r,S,lay){const G=r.groups,{cb,top}=XM.layGeo(S);
  for(let i=0;i<G.length;i++){const g=G[i],P=S.res.get(g);if(!P||P.length<2)continue;const f=P[0],h=P.reduce((a,x)=>a+(x.y1-x.y0),0),cap=cb(f.pg)-(top.get(f.pg+':'+f.c)??0);
   if(h>cap*0.96||lay.brk.has(g.id))continue;/* 한 단보다 긴 문항은 어쩔 수 없음 */
   const over=P.slice(1).reduce((a,x)=>a+(x.y1-x.y0),0)+6;
   if(!lay.tr.has(g.id)){lay.tr.add(g.id);const gaps=[];for(let j=0;j<i;j++){const Q=S.res.get(G[j]),N=S.res.get(G[j+1]);if(!Q||!N)continue;const a=Q[Q.length-1],b=N[0];if(a.pg===f.pg&&a.c===f.c&&b.pg===f.pg&&b.c===f.c&&b.y0>a.y1)gaps.push([G[j].id,b.y0-a.y1])}
    const sum=gaps.reduce((a,x)=>a+x[1],0);if(gaps.length&&over<=sum*0.6){for(const[id,gp]of gaps){const pc=Math.max(30,Math.floor(100*(gp-over*gp/sum*1.15)/gp));lay.sh.set(id,Math.min(lay.sh.get(id)||100,pc))}return true}}
   lay.brk.add(g.id);return true}
  return false},
 layGrow(r,S,lay){const G=r.groups,{cb}=XM.layGeo(S);let ch=false;
  for(let i=1;i<G.length;i++){if(!lay.brk.has(G[i].id))continue;const Q=S.res.get(G[i-1]);if(!Q)continue;const L=Q[Q.length-1],col=[];for(let j=i-1;j>=0;j--){const R=S.res.get(G[j]);if(!R||R.length!==1||R[0].pg!==L.pg||R[0].c!==L.c)break;col.unshift([G[j],R[0]])}
   if(col.length<2)continue;const free=cb(L.pg)-L.y1-24;if(free<12)continue;const per=Math.min(free/(col.length-1),48);for(const[g]of col.slice(0,-1)){if(lay.sh.has(g.id))continue;lay.gr.set(g.id,Math.round(per*75));ch=true}}
  return ch},
 async fpv(){const e=$('#xpv'),it=XM.it(XSEL);if(!e||!it||!XFORM)return;try{let r=await XM.build1(true);if(XM.it(XSEL)!==it)return;const G=r.groups.find(g=>g.id===it.id);   if(G&&RH.ready(()=>XM.it(XSEL)===it&&XM.fpv())){try{const L=await XM.layRun(true,r);if(XM.it(XSEL)!==it)return;const d=L.d,S=L.S;r=L.r;const G2=r.groups.find(g=>g.id===it.id)||G;try{XM.tpPaint(d,r,G2,S)}catch(x){console.warn('tp',x)}const R=RH.item(d,r,G2,S);if(R){e.dataset.f='1';e.innerHTML=R.html+`<p class="hint" style="margin-top:4px">📄 ${RH.note()} 시험지 전체 ${R.N}쪽. <label><input type="checkbox" onchange="XC.opt.rhwp=!this.checked;XM.save();XM.pv()"> 어림 미리보기로</label></p>`;return}}catch(err){console.warn('rhwp',err);RH.err=err.message}}if(XM._fM)HPV.done(XM._fM);const M=XM._fM=HPV.prep(r.hd,r.files,r.bin,r.eqSrc);
   e.dataset.f='1';e.innerHTML=G?`<div class="hpwrap">${HPV.frag(M,G.els,r.colW)}</div><p class="hint" style="margin-top:4px">학교 양식에 넣은 모양 그대로(교사용·정답 형광펜). 줄 나눔은 한글과 조금 다를 수 있습니다. <label><input type="checkbox" onchange="XC.opt.fpv=!this.checked;XM.save();XM.pv()"> 간단히 보기</label>${RH.off()?` <button class="btn ghost sm" onclick="XC.opt.rhwp=true;XM.save();XM.pv()">📄 한글 엔진으로 정확히 보기</button>`:RH.err?` <span class="rhwarn">한글 엔진을 쓰지 못해 어림으로 보여 줍니다: ${esc(RH.err)}</span>`:!RH.ok()?' <span class="hint">⏳ 한글 엔진 준비 중(처음 한 번 약 10MB)…</span>':''}</p>`:`<p class="hint">비어 있는 문항은 시험지에 넣지 않습니다.</p>`;HPV.pts(e)}catch(err){console.error(err);e.dataset.f='';e.innerHTML=XM.itemPv(it,true)+`<p class="hint">⚠ 양식 미리보기를 만들지 못했습니다: ${esc(err.message)}</p>`;XM.ptsFix(e)}},
 itemPv(it,teach){const no=XM.no(it);let h='';const stem=it.kind==='mc'?XM.stemBody(it):String(it.stem||'').trim();
  const at=XM.imgAt(it,stem),Lk=at[0]==='L'?+at.slice(1):0;let imD=0;const IM=()=>{if(imD)return'';imD=1;return XM.imgPv(it)};
  const sp=(pre,s)=>{const L=String(s).split('\n');return Lk?`<p>${pre}${XM.rHtml(L.slice(0,Lk).join('\n'))}</p>${IM()}<p>${XM.rHtml(L.slice(Lk).join('\n'))}</p>`:`<p>${pre}${XM.rHtml(s)}</p>`};
  if(it.kind==='sa'){h+=sp(XC.items.filter(i=>i.kind==='sa').length>1?`[서술형 ${no}] `:'',stem)+(at===''?IM():'')+XM.tblPv(it)+(it.subs||[]).map((s,k)=>`<p>${no}-${k+1}) ${XM.rHtml(s.t)} ${XM.ptsH(s.pts)}</p>${'<p class="xbl"></p>'.repeat(Math.min(6,s.lines??3))}`).join('')+IM();return h}
  const head=XM.grpHead(it,no),numStem=!!stem&&!head;
  const af=XM.askFirst(it);
  let ask=`<p>${numStem?'':no+'. '}${XM.rHtml(XM.askText(it))} ${XM.ptsH(it.pts)}</p>`;
  if(af){h+=`<p>${no}. ${XM.rHtml(XM.askText(it))} ${XM.ptsH(it.pts)}</p>`+(at==='ask'?IM():'')+sp('',stem);ask=''}
  else{if(head)h+=`<p class="xpvg">${esc(head)}</p>`;if(stem)h+=sp(numStem?no+'. ':'',stem)}h+=(at===''?IM():'')+XM.tblPv(it);
  const B=XM.boxes(it);for(const b of B.filter(b=>b.pre))h+=XM.boxPv(b,teach);
  const post=B.filter(b=>!b.pre),bx=()=>post.map(b=>XM.boxPv(b,teach)).join('')+(at==='box'?IM():''),ak=()=>ask+(at==='ask'?IM():'');if(post.length&&it.askPos==='after')h+=bx()+ak();else h+=ak()+bx();if(at==='box')h+=IM();
  const ch=XM.choiceList(it);
  if(it.type==='blank')h+=`<table class="xpvt"><tr><td></td>${(it.blanks||[]).map(b=>`<td>${esc(b)}</td>`).join('')}</tr>${[0,1,2,3,4].map(k=>`<tr class="${teach&&it.ans===k+1?'xa':''}"><td>${'①②③④⑤'[k]}</td>${(it.blanks||[]).map((_,j)=>`<td>${XM.rHtml(it.chb?.[k]?.[j]||'')}</td>`).join('')}</tr>`).join('')}</table>`;
  else if(XM.chNum(it))h+=`<div class="xpvc xpvn">${ch.map((c,k)=>`<span class="${teach&&it.ans===k+1?'xa':''}">${'①②③④⑤'[k]}</span>`).join('')}</div>`;
  else h+=`<div class="xpvc${ch.every(c=>XM.plain(c).length<=12)?' short':''}">${ch.map((c,k)=>`<span class="${teach&&it.ans===k+1?'xa':''}">${'①②③④⑤'[k]} ${XM.rHtml(c)}</span>`).join('')}</div>`;
  h+=IM();return h},
 ptsH(v){return`<span class="xpts">[${XM.fmt(+v||0)}점]</span>`},
 /* 점수가 줄을 넘기면(혼자 다음 줄로 가면) 그 줄 오른쪽 끝으로 */
 ptsFix(root){if(!root)return;for(const e of root.querySelectorAll('.xpts')){e.classList.remove('xr');const p=e.parentElement;if(!p)continue;const r=e.getBoundingClientRect(),rg=document.createRange();const prev=e.previousSibling;if(!prev)continue;rg.setStart(p,0);rg.setEndBefore(e);const R=[...rg.getClientRects()].filter(x=>x.width>0);const last=R[R.length-1];if(last&&r.top>last.top+2)e.classList.add('xr')}},
 boxPv(b,teach){return`<div class="xpvb">${b.title?`<div class="xpvbt">&lt; ${esc(b.title)} &gt;</div>`:''}${b.lines.map((l,k)=>`<p class="${teach&&b.marks[k]?'xa':''}">${XM.rHtml(l)}</p>`).join('')}</div>`},
 imgPv(it){const I=it.imgs||[];if(!I.length)return'';return`<div class="xpvi" style="justify-content:${{L:'flex-start',R:'flex-end'}[it.imgAl]||'center'}">${I.map((m,k)=>`<figure style="width:${I.length>1?Math.floor(96/I.length):(m.pct||70)}%"><img src="${XIMG[m.id]?.url||''}" alt="">${I.length>1?`<figcaption>${esc(m.cap||`(${'가나다라'[k]})`)}</figcaption>`:''}</figure>`).join('')}</div>`},
 tblPv(it){const R=XM.tsv(it.tbl);if(!R.length)return'';const C=Math.max(...R.map(r=>r.length));return`<table class="xpvt">${R.map((r,i)=>`<tr${i?'':' class="xh"'}>${[...r,...Array(C-r.length).fill('')].map(c=>`<td>${XM.rHtml(c)}</td>`).join('')}</tr>`).join('')}</table>`},
 /* ---------- 수식 창 ---------- */
 mlState:0,
 loadML(){if(XM.mlState)return XM.mlP;XM.mlState=1;XM.mlP=new Promise(ok=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/mathlive@0.98.6/dist/mathlive.min.js';s.integrity='sha384-WLeEzLOmugVmm192+lsEqCmDa+rz0ynZ/dEeb32aAu67kUvOav4zVrHxgMYKN+BB';s.crossOrigin='anonymous';
   const to=setTimeout(()=>{XM.mlState=3;ok(false)},9000);s.onload=()=>{clearTimeout(to);try{MathfieldElement.fontsDirectory='https://cdn.jsdelivr.net/npm/mathlive@0.98.6/dist/fonts';MathfieldElement.soundsDirectory=null}catch{}customElements.whenDefined('math-field').then(()=>{XM.mlState=2;ok(true)})};s.onerror=()=>{clearTimeout(to);XM.mlState=3;ok(false)};document.head.appendChild(s)});return XM.mlP},
 MT:[['기본',[['분수','\\frac{#0}{#?}','\\frac{a}{b}'],['제곱','#0^{#?}','x^{2}'],['아래첨자','#0_{#?}','x_{1}'],['루트','\\sqrt{#0}','\\sqrt{x}'],['n제곱근','\\sqrt[#?]{#0}','\\sqrt[3]{x}'],['절댓값','\\left|#0\\right|','|x|'],['괄호','\\left(#0\\right)','(\\;)'],['벡터','\\vec{#0}','\\vec{F}'],['윗줄','\\overline{#0}','\\overline{AB}'],['±','\\pm','\\pm'],['×','\\times','\\times'],['÷','\\div','\\div'],['·','\\cdot','\\cdot'],['≤','\\le','\\le'],['≥','\\ge','\\ge'],['≠','\\ne','\\ne'],['≈','\\approx','\\approx'],['∝','\\propto','\\propto'],['°','^{\\circ}','30^{\\circ}'],['→','\\rightarrow','\\rightarrow']]],
  ['함수·집합',[['합성 g∘f','#0\\circ #?','g\\circ f'],['(g∘f)(x)','\\left(#0\\circ #?\\right)\\left(x\\right)','(g\\circ f)(x)'],['역함수','#0^{-1}\\left(#?\\right)','f^{-1}(x)'],['집합 {x | 조건}','\\left\\lbrace #0\\mid #?\\right\\rbrace','\\{x\\mid x>0\\}'],['범위 a≤x≤b','#0\\le x\\le #?','a\\le x\\le b'],['유리함수','y=\\frac{#0}{x-#?}+#?','y=\\frac{k}{x-p}+q'],['무리함수','y=\\sqrt{#0}+#?','y=\\sqrt{ax}+q'],['∈','\\in','\\in'],['∉','\\notin','\\notin'],['⊂','\\subset','\\subset'],['∪','\\cup','\\cup'],['∩','\\cap','\\cap'],['∅','\\varnothing','\\varnothing'],['∘','\\circ','\\circ']]],
  ['그리스 문자',['alpha','beta','gamma','delta','Delta','theta','lambda','mu','pi','rho','sigma','Sigma','tau','phi','omega','Omega','epsilon','eta'].map(g=>[g,'\\'+g,'\\'+g])],
  ['미분·적분',[['도함수 dy/dx','\\frac{dy}{dx}','\\frac{dy}{dx}'],['d/dx','\\frac{d}{dx}','\\frac{d}{dx}'],["f′(x)","f'(x)","f'(x)"],['이계도함수','\\frac{d^{2}y}{dx^{2}}','\\frac{d^2y}{dx^2}'],['편미분','\\frac{\\partial #0}{\\partial #?}','\\frac{\\partial f}{\\partial x}'],['극한','\\lim_{#?\\to #?}','\\lim_{x\\to a}'],['부정적분','\\int #0\\,dx','\\int f(x)\\,dx'],['정적분','\\int_{#?}^{#?} #0\\,dx','\\int_a^b f(x)\\,dx'],['이중적분','\\iint #0\\,dA','\\iint'],['선적분','\\oint #0','\\oint'],['무한대','\\infty','\\infty'],['[F(x)]ₐᵇ','\\left[#0\\right]_{#?}^{#?}','[F(x)]_a^b']]],
  ['수열·합',[['aₙ','a_{n}','a_{n}'],['Σ 합','\\sum_{k=1}^{n} #0','\\sum_{k=1}^{n}'],['Σ(빈칸)','\\sum_{#?}^{#?} #0','\\sum'],['Π 곱','\\prod_{k=1}^{n} #0','\\prod'],['등차수열 합','S_{n}=\\frac{n\\left(a+l\\right)}{2}','S_n=\\frac{n(a+l)}{2}'],['등비수열 합','S_{n}=\\frac{a\\left(r^{n}-1\\right)}{r-1}','S_n=\\frac{a(r^n-1)}{r-1}'],['극한 수열','\\lim_{n\\to\\infty} a_{n}','\\lim_{n\\to\\infty}a_n']]],
  ['행렬',[['2×2','\\begin{pmatrix}#? & #? \\\\ #? & #?\\end{pmatrix}','\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}'],['3×3','\\begin{pmatrix}#? & #? & #? \\\\ #? & #? & #? \\\\ #? & #? & #?\\end{pmatrix}','\\begin{pmatrix}a&b&c\\\\d&e&f\\\\g&h&i\\end{pmatrix}'],['2×1','\\begin{pmatrix}#? \\\\ #?\\end{pmatrix}','\\begin{pmatrix}x\\\\y\\end{pmatrix}'],['[ ] 2×2','\\begin{bmatrix}#? & #? \\\\ #? & #?\\end{bmatrix}','\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}'],['행렬식','\\begin{vmatrix}#? & #? \\\\ #? & #?\\end{vmatrix}','\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}'],['경우 나눔','\\begin{cases}#? \\\\ #?\\end{cases}','\\begin{cases}a\\\\b\\end{cases}']]],
  ['함수·조합',[['log','\\log_{#?} #0','\\log_a x'],['ln','\\ln #0','\\ln x'],['sin','\\sin #0','\\sin x'],['cos','\\cos #0','\\cos x'],['tan','\\tan #0','\\tan x'],['eˣ','e^{#0}','e^{x}'],['ₙCᵣ','{}_{#?}\\mathrm{C}_{#?}','{}_n\\mathrm{C}_r'],['ₙPᵣ','{}_{#?}\\mathrm{P}_{#?}','{}_n\\mathrm{P}_r'],['n!','#0!','n!']]],
  ['단위·자주 쓰는 식',[['m/s','\\mathrm{m/s}','\\mathrm{m/s}'],['m/s²','\\mathrm{m/s^{2}}','\\mathrm{m/s^2}'],['N','\\mathrm{N}','\\mathrm{N}'],['J','\\mathrm{J}','\\mathrm{J}'],['W','\\mathrm{W}','\\mathrm{W}'],['kg','\\mathrm{kg}','\\mathrm{kg}'],['F=ma','F=ma','F=ma'],['v=s/t','v=\\frac{s}{t}','v=\\frac{s}{t}'],['E=mc²','E=mc^{2}','E=mc^2'],['½mv²','\\frac{1}{2}mv^{2}','\\frac12mv^2'],['P=VI','P=VI','P=VI'],['V=IR','V=IR','V=IR']]]],
 async mathOpen(tex,chip){XM.saveRng();XM.mChip=chip||null;const d=$('#xmd');
  $('#xmtpl').innerHTML=XM.MT.map(([g,L])=>`<div class="xmg"><b>${g}</b>${L.map(([n,ins,show],k)=>`<button onmousedown="event.preventDefault()" onclick="XM.mIns(${ja(ins)})" title="${esc(n)}">${(()=>{try{return katex.renderToString(show,{throwOnError:false})}catch{return esc(n)}})()}</button>`).join('')}</div>`).join('');
  $('#xmsrc').value=tex||'';$('#xmeasy').value='';d.showModal();const box=$('#xmf');box.innerHTML='<span class="hint">수식 입력창을 불러오는 중…</span>';
  const ok=await XM.loadML();if(ok){box.innerHTML='<math-field id="xmfield" style="width:100%;font-size:26px;min-height:56px;border:1px solid var(--line2);border-radius:8px;padding:4px 8px"></math-field>';const mf=$('#xmfield');try{mf.mathModeSpace='\\,'}catch{}mf.value=tex||'';mf.addEventListener('input',()=>{$('#xmsrc').value=mf.value;XM.mPrev()});
   /* '|' 키: 이 입력창에서는 뒤 내용이 사라지는 문제가 있어 직접 처리 — 집합 { } 안이면 '∣'(조건), 아니면 절댓값 틀 */
   mf.addEventListener('keydown',e=>{if(e.key!=='|')return;e.preventDefault();e.stopImmediatePropagation();
    if(XM._abs>0){mf.executeCommand('moveAfterParent');XM._abs--}
    else if(/\\lbrace|\\\{/.test(mf.value)&&!XM._mid){mf.executeCommand(['insert','\\mid ',{format:'latex',mode:'math',focus:true}]);XM._mid=1}
    else{mf.executeCommand(['insert','\\left|#0\\right|',{format:'latex',mode:'math',selectionMode:'placeholder',focus:true}]);XM._abs=(XM._abs||0)+1}
    $('#xmsrc').value=mf.value;XM.mPrev()},{capture:true});XM._abs=0;XM._mid=0;setTimeout(()=>mf.focus(),60);$('#xmadv').open=false}
  else{box.innerHTML='<p class="hint">⚠ 보이는 대로 입력하는 창을 불러오지 못했습니다(인터넷 연결 확인). 아래 "키보드 간이 표기"로 입력하거나 틀 버튼을 누르세요.</p>';$('#xmadv').open=true}
  XM.mPrev()},
 mf:()=>XM.mlState===2?$('#xmfield'):null,
 mIns(ins){const mf=XM.mf();if(mf){mf.executeCommand(['insert',ins,{focus:true,feedback:false,format:'latex',mode:'math',selectionMode:'placeholder'}]);$('#xmsrc').value=mf.value}else{const s=$('#xmsrc');s.value+=ins.replace(/#0|#\?/g,'□');}XM.mPrev()},
 mEasy(){const v=$('#xmeasy').value.trim();if(!v)return;const mode=$('#xmmode').value;const tex=mode==='hwp'?hwp2tex(v):easyTex(v);const mf=XM.mf();if(mf){mf.executeCommand(['insert',tex,{focus:true,format:'latex'}]);$('#xmsrc').value=mf.value}else $('#xmsrc').value+=tex;$('#xmeasy').value='';XM.mPrev()},
 mSrc(){const mf=XM.mf();if(mf)mf.value=$('#xmsrc').value;XM.mPrev()},
 mPrev(){const t=$('#xmsrc').value;let h='';try{h=t?katex.renderToString(t,{throwOnError:false,displayMode:true}):'<span class="hint">(비어 있음)</span>'}catch{h=esc(t)}$('#xmpv').innerHTML=h+(t?`<small class="hint">한글 수식으로는: <code>${esc(tex2hwp(t))}</code></small>`:'');const ev=$('#xmeasy').value.trim();if(ev){const tex=$('#xmmode').value==='hwp'?hwp2tex(ev):easyTex(ev);try{$('#xmepv').innerHTML=katex.renderToString(tex,{throwOnError:false})}catch{$('#xmepv').textContent=tex}}else $('#xmepv').innerHTML=''},
 mOk(){let t=texTidy($('#xmsrc').value.trim());t=t.replace(/□/g,'\\square ').replace(/⟦|⟧/g,'');$('#xmd').close();if(XM.mChip&&document.body.contains(XM.mChip)){XM.replaceChip(XM.mChip,t?`⟦m:${t}⟧`:'');return}if(t)XM.insHtml(XM.tokHtml(`⟦m:${t}⟧`))},
 /* ---------- 화학식 창 ---------- */
 PT:(()=>{const R=[['H',,,,,,,,,,,,,,,,,'He'],['Li','Be',,,,,,,,,,,'B','C','N','O','F','Ne'],['Na','Mg',,,,,,,,,,,'Al','Si','P','S','Cl','Ar'],['K','Ca','Sc','Ti','V','Cr','Mn','Fe','Co','Ni','Cu','Zn','Ga','Ge','As','Se','Br','Kr'],['Rb','Sr','Y','Zr','Nb','Mo','Tc','Ru','Rh','Pd','Ag','Cd','In','Sn','Sb','Te','I','Xe'],['Cs','Ba','La','Hf','Ta','W','Re','Os','Ir','Pt','Au','Hg','Tl','Pb','Bi','Po','At','Rn'],['Fr','Ra','Ac','Rf','Db','Sg','Bh','Hs','Mt','Ds','Rg','Cn','Nh','Fl','Mc','Lv','Ts','Og'],[],[,,,'Ce','Pr','Nd','Pm','Sm','Eu','Gd','Tb','Dy','Ho','Er','Tm','Yb','Lu'],[,,,'Th','Pa','U','Np','Pu','Am','Cm','Bk','Cf','Es','Fm','Md','No','Lr']];return R})(),
 chemOpen(v,chip){XM.saveRng();XM.cChip=chip||null;$('#xcin').value=v||'';
  $('#xcpt').innerHTML=XM.PT.map(r=>`<div class="xptr">${Array.from({length:18},(_,k)=>r[k]?`<button onmousedown="event.preventDefault()" onclick="XM.cIns('${r[k]}')">${r[k]}</button>`:'<i></i>').join('')}</div>`).join('');
  $('#xcd').showModal();XM.cPrev();setTimeout(()=>$('#xcin').focus(),50)},
 cIns(t){const e=$('#xcin'),a=e.selectionStart??e.value.length,b=e.selectionEnd??a;e.value=e.value.slice(0,a)+t+e.value.slice(b);e.focus();e.selectionStart=e.selectionEnd=a+t.length;XM.cPrev()},
 cPrev(){const v=$('#xcin').value;$('#xcpv').innerHTML=v?chemHtml(v):'<span class="hint">(비어 있음)</span>';const c=chemCheck(v);const W=[...c.warn];if(c.bal){if(c.bal.ok)W.push('✓ 반응식 양쪽 원자 수·전하가 맞습니다.');else{if(c.bal.diff.length)W.push('⚠ 원자 수가 다름: '+c.bal.diff.join(', '));if(c.bal.ch[0]!==c.bal.ch[1])W.push(`⚠ 전하 합이 다름: ${c.bal.ch[0]} → ${c.bal.ch[1]}`)}}$('#xcw').innerHTML=W.map(w=>`<div class="${/^✓/.test(w)?'xok':'xbad'}">${esc(w)}</div>`).join('')},
 cOk(){const t=$('#xcin').value.trim().replace(/[⟦⟧]/g,'');$('#xcd').close();if(XM.cChip&&document.body.contains(XM.cChip)){XM.replaceChip(XM.cChip,t?`⟦c:${t}⟧`:'');return}if(t)XM.insHtml(XM.tokHtml(`⟦c:${t}⟧`))},
 /* ③ 양식·내보내기 */
 exportHtml(){const F=XC.form,A=XFORM?.A;const o=XC.opt||(XC.opt={});
  const sum=A?`<table class="xtb"><tr><th>찾은 것</th><th></th></tr>${[['머리(시험 정보 표·유의사항)',A.head.length],['발문 본보기',A.S.num!=null],['물음([점]) 본보기',A.S.ask!=null],['<보기> 상자',A.S.box!=null],['선지 표',A.S.choice!=null],['그림',A.hasPic],['수식',A.hasEq],['서술형',A.S.satitle!=null],['성취기준 표',A.S.stdtbl!=null]].map(([n,v])=>`<tr><td>${esc(n)}</td><td>${v===true||v>0?'✓':'<span class="xbad">없음</span>'}</td></tr>`).join('')}</table>${A.miss.length?`<p class="hint">없는 것: ${esc(A.miss.join(', '))}</p>`:''}${A.nsec>1?'<p class="xbad">⚠ 구역이 여러 개인 양식입니다. 첫 구역만 씁니다.</p>':''}
   <details><summary>문단별 종류 보기·고치기 (${A.L.length}문단)</summary><p class="hint">앱이 잘못 알아본 문단은 종류를 바꾸세요. 첫 번째 '발문'·'<보기>'·'선지 표'가 새 문항의 본보기가 됩니다.</p><div class="xpl">${A.L.map(l=>`<div class="f"><small>${l.i+1}</small><select onchange="XM.role(${l.i},this.value)">${Object.entries(XB.KINDS).map(([k,n])=>`<option value="${k}"${l.kind===k?' selected':''}>${esc(n)}</option>`).join('')}</select><span>${esc(l.text||'(비어 있음)')}${l.pics?` 🖼${l.pics}`:''}${l.eqs?` ∑${l.eqs}`:''}</span></div>`).join('')}</div></details>`:'';
  return`<div class="xgrid"><section class="xcard"><h3>학교 시험지 양식 <small>한글 hwpx 파일 · 머리·<보기>·선지 모양을 그대로 씁니다</small></h3>
   <div class="f"><label class="btn">📄 양식 올리기 (.hwpx)<input type="file" hidden accept=".hwpx" onchange="XM.formUp(this.files[0]);this.value=''"></label>${F?`<span>${esc(F.name)} · ${F.enc?'🔒 암호 걸림':'암호 없음'} · ${new Date(F.at).toLocaleDateString('ko-KR')}</span>${!XFORM?` <button class="btn ghost sm" onclick="XM.formLoad()">🔓 양식 열기</button>`:''}`:'<span class="hint">아직 없습니다.</span>'}</div>
   <p class="hint">.hwp 파일은 한글에서 [다른 이름으로 저장 → 한글 문서(*.hwpx)]로 바꿔 올리세요. 지난 시험지를 그대로 올려도 됩니다(문항은 새 문항으로 바뀜). 양식 파일은 암호가 걸린 그대로 이 브라우저에 보관하고, 암호는 저장하지 않습니다.</p>${sum}</section>
  <section class="xcard"><h3>한글 파일로 내보내기</h3>
   <label><input type="checkbox" id="xot" checked> 교사용 (정답 노란 형광펜 · 끝에 성취기준 표)</label><label><input type="checkbox" id="xos" checked> 학생용 (표시 없음)</label>
   <label><input type="checkbox" ${o.stdStu?'checked':''} onchange="XC.opt.stdStu=this.checked;XM.save()"> 학생용에도 성취기준 표 넣기</label>
   <div class="f">🔒 파일 암호 <input type="password" id="xopw" value="${esc(XPW)}" placeholder="내보낼 파일에 걸 암호" autocomplete="new-password" style="width:200px"><label><input type="checkbox" onchange="$('#xopw').type=this.checked?'text':'password'"> 보이기</label></div>
   <p class="hint">내보내는 한글 파일에는 항상 암호가 걸립니다(선생님 결정). 처음에는 양식을 열 때 쓴 암호가 들어가 있고, 바꿀 수 있습니다. 암호는 이 창을 닫으면 잊습니다.</p>
   <div class="f"><button class="btn grn" onclick="XM.exportGo()">📤 한글 파일(.hwpx) 만들기</button><button class="btn ghost" onclick="XM.xlsxGo()">📊 정답·배점표 엑셀</button><button class="btn ghost" onclick="XM.allPv()">🖨 전체 미리보기</button><button class="btn ghost" onclick="XM.lintGo()">🔍 양식 검사만</button></div>
   <div class="f"><b>모양</b> <label><input type="checkbox" ${o.hang!==false?'checked':''} onchange="XC.opt.hang=this.checked;XM.save()"> 내어쓰기(둘째 줄을 번호 뒤에 맞춤)</label> <label><input type="checkbox" ${o.keep!==false?'checked':''} onchange="XC.opt.keep=this.checked;XM.save()"> 문항을 단·쪽에서 안 갈라지게 묶기</label> <label title="한글 엔진으로 그려 보고, 단·쪽 끝에서 갈라지는 문항은 그 단의 문항 사이를 줄여 맞추거나 다음 단으로 넘깁니다. 일찍 끝난 단은 문항 사이를 고르게 늘립니다."><input type="checkbox" ${o.relay!==false?'checked':''} onchange="XC.opt.relay=this.checked;XM.save();XM.pv()"> 문항이 잘리지 않게 자동 배치(문항 사이 간격 조절)</label></div><div class="f">화학식 한글 표기 <select onchange="XC.opt.chemEq=this.value;XM.save()">${[['auto','자동: 개수·전하가 겹치거나 동위원소·반응 조건이 있으면 한글 수식'],['all','모든 화학식을 한글 수식으로'],['none','모두 글자(위·아래첨자)로']].map(([v,n])=>`<option value="${v}"${(o.chemEq||'auto')===v?' selected':''}>${n}</option>`).join('')}</select></div><div class="f">내어쓰기 폭 보정 <input type="number" step="5" min="50" max="200" value="${+o.hangPct||100}" style="width:70px" onchange="XC.opt.hangPct=+this.value||100;XM.save()">% <small class="hint">한글에서 둘째 줄이 번호 뒤 글자보다 왼쪽이면 올리고, 오른쪽이면 내리세요.</small></div>
   <div id="xexw">${XWARN.length?`<ul class="xwarn">${XWARN.map(w=>`<li>${esc(w)}</li>`).join('')}</ul>`:''}</div>
   <p class="hint">한글에서 열어 쪽 나눔·그림 크기·수식을 꼭 확인하세요. 수식 크기가 어긋나면 수식을 두 번 눌러 열었다 닫으면 맞춰집니다. .hwp가 필요하면 한글에서 [다른 이름으로 저장]하세요.</p></section></div><div id="xall"></div>`},
 role(i,k){XC.form.roles=XC.form.roles||{};XC.form.roles[i]=k;XM.save();if(XFORM)XFORM.A=XB.analyze(XFORM.files,XC.form.roles);XM.body()},
 askPw(title){return new Promise(ok=>{const d=$('#xpwd');$('#xpwt').textContent=title;$('#xpwi').value='';$('#xpwe').textContent='';d.showModal();setTimeout(()=>$('#xpwi').focus(),50);
  $('#xpwok').onclick=()=>{const v=$('#xpwi').value;d.close();ok(v)};$('#xpwc').onclick=()=>{d.close();ok(null)}})},
 async openForm(buf,name){let pw='';for(let n=0;n<6;n++){try{const r=await HX.open(buf,pw);if(pw)XPW=pw;return r}catch(e){if(e.code!=='PW')throw e;pw=await XM.askPw(e.bad?`암호가 맞지 않습니다. "${name}"의 암호를 다시 입력하세요.`:`"${name}"은 암호가 걸린 양식입니다. 암호를 입력하세요.`);if(pw==null)throw new Error('암호를 입력하지 않아 양식을 열지 않았습니다.')}}throw new Error('암호가 여러 번 맞지 않았습니다.')},
 async formUp(f){if(!f)return;try{const buf=await f.arrayBuffer(),r=await XM.openForm(buf,f.name);const A=XB.analyze(r.files,{});await xtx('k','readwrite',s=>{s.put(new Blob([buf]),'F:'+XC.id)});
   XC.form={name:f.name,size:f.size,enc:r.enc,roles:{},at:Date.now()};XFORM={...r,A};XM.save();XM.body()}catch(e){await appAlert('양식을 열지 못했습니다: '+e.message)}},
 async formLoad(){const b=await xtx('k','readonly',s=>s.get('F:'+XC.id));if(!b){await appAlert('보관한 양식 파일이 없습니다. 다시 올려 주세요.');return false}const r=await XM.openForm(await b.arrayBuffer(),XC.form.name);XFORM={...r,A:XB.analyze(r.files,XC.form.roles)};XM.body();return true},
 async exportGo(){if(!XC.form)return appAlert('먼저 학교 시험지 양식(.hwpx)을 올리세요.');const T=$('#xot').checked,Sv=$('#xos').checked;if(!T&&!Sv)return appAlert('교사용·학생용 중 하나 이상 고르세요.');
  const pw=$('#xopw').value;if(!pw)return appAlert('내보낼 파일에 걸 암호를 입력하세요(항상 암호를 겁니다).');
  if(!XFORM){try{if(!(await XM.formLoad()))return}catch(e){return appAlert('양식을 열지 못했습니다: '+e.message)}$('#xopw').value=pw}
  XPW=pw;const MC=XC.items.filter(i=>i.kind==='mc');const nb=XC.items.filter(i=>XM.isBlank(i)),nd=XC.items.filter(i=>!XM.done(i)&&!XM.isBlank(i));if(nd.length&&!await appConfirm(`덜 채운 문항이 ${nd.length}개 있습니다(${nd.map(i=>i.kind==='mc'?XM.no(i)+'번':'서술형'+XM.no(i)).join(', ')}). 그래도 만들까요?`))return;
  XWARN=nb.length?[`비어 있는 문항 ${nb.length}개(${nb.map(i=>i.kind==='mc'?XM.no(i)+'번':'서술형 '+XM.no(i)).join(', ')})는 시험지에 넣지 않았습니다.${nb.some(i=>XC.items.filter(x=>x.kind===i.kind).slice(XC.items.filter(x=>x.kind===i.kind).indexOf(i)+1).some(x=>!XM.isBlank(x)))?' 중간에 빈 문항이 있어 그 뒤 번호가 앞으로 당겨졌습니다.':''}`]:[];const nm=XM.examName(XC).replace(/[\\/:*?"<>|·]/g,' ').replace(/\s+/g,'_');
  try{for(const[t,lab]of[[true,'교사용'],[false,'학생용']]){if(t?!T:!Sv)continue;const fresh={files:{...XFORM.files},order:[...XFORM.order]};
    /* v44.7: 편집 화면과 같은 자동 배치(문항이 단·쪽에서 잘리지 않게)를 내보낼 때도 적용 */let lay=null;if(XM.layOn()&&!RH.off()){try{if(!RH.m)await RH.load();lay=(await XM.layRun(t)).lay}catch(e){console.warn('lay',e);XWARN.push('자동 배치를 하지 못해 문항 배치는 한글에 맡겼습니다: '+e.message)}}
    const r=await XB.build(XC,fresh,{teacher:t,pw,stdStu:!!XC.opt?.stdStu,lay});XWARN.push(...r.warn.filter(w=>!XWARN.includes(w)),...r.lint.map(w=>`[양식 검사·${lab}] ${w}`));if(r.cal&&!XWARN.includes(r.cal))XWARN.push(r.cal);XM.dl(r.blob,`${nm}_${lab}.hwpx`)}
   XWARN.unshift('✓ 만들었습니다. 한글에서 암호를 넣고 열어 확인하세요.'+(XWARN.some(w=>/^\[양식 검사/.test(w))?' 아래 양식 검사 경고를 먼저 보세요.':' 양식 검사에서 걸린 것이 없습니다.'));}catch(e){console.error(e);XWARN=['⚠ 만들지 못했습니다: '+e.message]}
  const w=$('#xexw');if(w)w.innerHTML=`<ul class="xwarn">${XWARN.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`},
 async lintGo(){if(!XC.form)return appAlert('먼저 학교 시험지 양식(.hwpx)을 올리세요.');if(!XFORM){try{if(!(await XM.formLoad()))return}catch(e){return appAlert('양식을 열지 못했습니다: '+e.message)}}
  XWARN=[];try{for(const[t,lab]of[[true,'교사용'],[false,'학생용']]){const fresh={files:{...XFORM.files},order:[...XFORM.order]};const r=await XB.build(XC,fresh,{teacher:t,dry:true,stdStu:!!XC.opt?.stdStu});
    XWARN.push(...r.lint.map(w=>`[양식 검사·${lab}] ${w}`));if(r.cal&&!XWARN.includes(r.cal))XWARN.push(r.cal)}
   if(!XWARN.some(w=>/^\[양식 검사/.test(w)))XWARN.unshift('✓ 양식 검사에서 걸린 것이 없습니다(쪽 설정·모양 참조·내어쓰기·문항 묶음·표 너비·문항 길이).');}catch(e){console.error(e);XWARN=['⚠ 검사하지 못했습니다: '+e.message]}
  const w=$('#xexw');if(w)w.innerHTML=`<ul class="xwarn">${XWARN.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`},
 dl(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000)},
 xlsxGo(){if(!window.XLSX)return void appAlert('엑셀 기능을 불러오지 못했습니다(인터넷 연결 확인).');const MC=XC.items.filter(i=>i.kind==='mc'&&!XM.isBlank(i)),SA=XC.items.filter(i=>i.kind==='sa'&&!XM.isBlank(i));const who=id=>XC.members.find(m=>m.id===id)?.name||XM.byDef();
  const R=[['번호','형태','정답','배점','난이도','내용 영역','성취기준','출제 교사','채점기준'],...MC.map((it,k)=>[k+1,(XT.find(t=>t[0]===it.type)||[])[1]||'',it.ans?'①②③④⑤'[it.ans-1]:'',+it.pts||0,it.diff||'',it.area||'',XM.stdCodes(it),who(it.by)]),
   ...SA.flatMap((it,k)=>(it.subs||[]).length?it.subs.map((s,j)=>[`서술형 ${k+1}-${j+1}`,'서술형',XM.plain(s.ans||''),+s.pts||0,it.diff||'',it.area||'',XM.stdCodes(it),who(it.by),XM.plain(s.crit||'')]):[[`서술형 ${k+1}`,'서술형','',+it.pts||0,it.diff||'',it.area||'',XM.stdCodes(it),who(it.by)]]),
   [],['합계','','',Math.round(([...MC.map(i=>+i.pts||0),...SA.map(XM.saPts)].reduce((a,b)=>a+b,0))*10)/10]];
  const ws=XLSX.utils.aoa_to_sheet(R),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'정답·배점');XLSX.writeFile(wb,XM.examName(XC).replace(/[\\/:*?"<>|·]/g,' ').replace(/\s+/g,'_')+'_정답배점표.xlsx')},
 async allPv(){const e=$('#xall');if(!e)return;if(XC.form){try{if(!XFORM&&!(await XM.formLoad()))throw new Error('양식을 열지 않음');const t=!$('#xot')||$('#xot').checked;const r=await XM.build1(t);   if(!RH.off()){try{if(!RH.ok()){e.innerHTML='<section class="xcard"><p class="hint">⏳ 한글 엔진 준비 중(처음 한 번 약 10MB)…</p></section>';await RH.load()}const d=await RH.open(r);const R=RH.pages(d,r);
    e.innerHTML=`<section class="xcard"><h3>전체 미리보기 <small>${t?'교사용(정답 표시)':'학생용'} · 한글 엔진으로 실제 조판 · 모두 ${R.N}쪽</small> <button class="btn ghost sm" onclick="$('#xall').innerHTML=''">닫기</button></h3>${R.split.length?`<p class="rhwarn">⚠ 단이나 쪽에 걸쳐 나뉜 문항: ${R.split.map(esc).join(', ')}</p>`:''}<p class="hint">문항을 누르면 그 문항 편집으로 갑니다. ${RH.note()}</p><div id="xallp" class="hpwrap rhwrap rhall">${R.html}</div></section>`;e.scrollIntoView({behavior:'smooth'});return}catch(err){console.warn('rhwp',err);RH.err=err.message}}if(XM._fM)HPV.done(XM._fM);const M=XM._fM=HPV.prep(r.hd,r.files,r.bin,r.eqSrc);
   e.innerHTML=`<section class="xcard"><h3>전체 미리보기 <small>${t?'교사용(정답 표시)':'학생용'} · 학교 양식 그대로 · 쪽 나눔은 어림</small>${RH.err?`<p class="rhwarn">한글 엔진을 쓰지 못해 어림으로 보여 줍니다: ${esc(RH.err)}</p>`:''} <button class="btn ghost sm" onclick="$('#xall').innerHTML=''">닫기</button></h3><div id="xallp" class="hpwrap"></div></section>`;HPV.pages(M,r.sec.documentElement||r.sec,$('#xallp'));HPV.pts($('#xallp'));e.scrollIntoView({behavior:'smooth'});return}catch(err){console.error(err)}}
  const MC=XC.items.filter(i=>i.kind==='mc'&&!XM.isBlank(i)),SA=XC.items.filter(i=>i.kind==='sa'&&!XM.isBlank(i));e.innerHTML=`<section class="xcard"><h3>전체 미리보기 <small>교사용(정답 표시) · 쪽 나눔은 한글과 다릅니다</small> <button class="btn ghost sm" onclick="$('#xall').innerHTML=''">닫기</button></h3><div class="xpaper">${MC.map(it=>`<div class="xpq">${XM.itemPv(it,true)}</div>`).join('')}${SA.length?'<p><b>서술형</b></p>':''}${SA.map(it=>`<div class="xpq">${XM.itemPv(it,true)}</div>`).join('')}</div></section>`;XM.ptsFix(e);e.scrollIntoView({behavior:'smooth'})},
 /* 백업 */
 async backup(){const imgs={};for(const it of XC.items)for(const m of it.imgs||[]){const c=XIMG[m.id];if(c)imgs[m.id]=await urlToData(c.url)}
  const fb=await xtx('k','readonly',s=>s.get('F:'+XC.id));const o={app:'exam-backup',ver:1,at:new Date().toISOString(),X:XC,imgs,form:fb?await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(fb)}):null,std:STDL.list.filter(s=>XC.items.some(i=>(i.std||[]).includes(s.id)))};
  XM.dl(new Blob([JSON.stringify(o)],{type:'application/json'}),XM.examName(XC).replace(/[\\/:*?"<>|·]/g,' ').replace(/\s+/g,'_')+'_백업.json');msg?.('시험 백업을 저장했습니다.')},
 async restore(f){if(!f)return;let o;try{o=JSON.parse(await f.text())}catch{return appAlert('백업 파일을 읽지 못했습니다.')}if(o.app!=='exam-backup'||!o.X)return appAlert('정기고사 출제 백업 파일이 아닙니다.');
  if(!await appConfirm('지금 시험의 문항·설계를 백업 내용으로 바꿀까요? (되돌릴 수 없습니다)'))return;const id=XC.id;const X=o.X;X.id=id;
  for(const[k,u]of Object.entries(o.imgs||{})){const b=await dataToBlob(u);await xtx('img','readwrite',s=>{s.put(b,k)});XIMG[k]={blob:b,url:URL.createObjectURL(b),data:new Uint8Array(await b.arrayBuffer())}}
  if(o.form){const b=await dataToBlob(o.form);await xtx('k','readwrite',s=>{s.put(b,'F:'+id)})}if(o.std)stdMerge(o.std);XC=X;XFORM=null;await XM.save(true);XM.render();await appAlert('백업을 불러왔습니다.')}
});

