/* 🙈 이름 가림을 쪽마다 (2026-12-28 점검: 가림 칸이 평가에 하나뿐이라 다음 반 스캔이 몇 mm 만 밀려도 이름이 AI 로 가고, 어떤 길에서는 확인 창도 없었음)
   - 쪽 기록 g.mk={p:몇 쪽 자리로 확인했는지, m:[{x,y,w,h,k}](0~1), s:0 이면 번호 도장 안 찍음}. 선생님이 확인 창에서 [이름이 안 보여요]를 눌러야 생김
   - mk 가 없거나 자리가 바뀐 쪽은 자르지 않음(crop) → 그림이 없으니 AI 로 갈 수 없음. AI 로 보내는 모든 길은 ensureLayout 에서 PF.askMasks 를 거침
   - S.sheet.masks·th 는 '다음에 올릴 때 제안할 것'. 새 쪽마다 th 와 견주어 밀린 만큼 가림을 옮겨 제안하고, 유난히 다른 학생을 앞에 보임 */
var NMK=null;
Object.assign(PF,{
 /* 이 학생에게 필요한 쪽 자리(영역이 있는 쪽, 없으면 채점에 쓰는 쪽) */
 slots(p){const L=layout(p),U=L&&S.qs.some(q=>L[q.id])?S.qs.flatMap(q=>segs(L[q.id]).map(s=>s.pg)):S.sheet.use||[];return[...new Set(U)].sort((a,b)=>a-b)},
 okPg:(g,k)=>!g||!!g.absent||!!g.mk&&g.mk.p===k,
 ready(p){const G=pgsOf(p);return PF.slots(p).every(k=>PF.okPg(G[k-1],k))},
 /* 옛 자료: 답마다 자를 때 쓴 가림이 r.key 끝에 '|M쪽,x,y,w,h' 로 적혀 있음 → 그 자리로 이어 읽어 다시 자르지도 보내지도 않음 */
 adopt(){if(!pfOn()||S.mkv)return;S.mkv=1;for(const p of S.pages){if(p.skip||p.mk)continue;const r=Object.values(p.res||{}).find(r=>r.key&&r.key[0]!=='~'&&(r.crop||r.cropId));if(!r)continue;
   const[t,off]=(r.key.split('|M')[1]||'').split('|'),M=t?t.split(';').map(x=>{const[pg,a,b,c,d]=x.split(',').map(parseFloat);return{pg,x:a,y:b,w:c,h:d,...(/n$/.test(x)?{k:'name'}:{})}}):[];
   pgsOf(p).forEach((g,k)=>{if(!g.absent)g.mk={p:k+1,m:M.filter(m=>m.pg===k+1).map(({pg,...m})=>m),...(off==='0'?{s:0}:{})}})}},
 /* ===== 밀린 만큼 옮겨 제안 ===== */
 /* 가로줄마다 어두운 정도(848줄, 한 줄 0.35mm) */
 async prof(u){const im=await load(u),W=150,H=848,c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.fillStyle='#fff';x.fillRect(0,0,W,H);x.drawImage(im,0,0,W,H);const d=x.getImageData(0,0,W,H).data,o=new Float32Array(H);
  for(let y=0;y<H;y++){let s=0;for(let i=5;i<W-5;i++){const k=(y*W+i)*4;s+=255-(d[k]*.3+d[k+1]*.59+d[k+2]*.11)}o[y]=s}c.width=0;return o},
 /* a(양식)에 견주어 b 가 몇 줄 내려갔는지(±60줄 = 21mm)와 닮은 정도 */
 shift(a,b){const n=430;let best={d:0,s:-1,v:-2};for(let d=-60;d<=60;d++){let sa=0,sb=0,c=0;const y0=Math.max(0,-d);for(let y=y0;y<n;y++){sa+=a[y];sb+=b[y+d];c++}sa/=c;sb/=c;let ab=0,aa=0,bb=0;for(let y=y0;y<n;y++){const p=a[y]-sa,q=b[y+d]-sb;ab+=p*q;aa+=p*p;bb+=q*q}
   const s=ab/(Math.sqrt(aa*bb)||1),v=s-Math.abs(d)*.0008;if(v>best.v)best={d,s,v}}return best},
 mvM:(M,dy)=>M.map(m=>{const y=Math.max(0,m.y+dy),b=Math.min(1,m.y+m.h+dy);return{...m,y,h:Math.max(.005,b-y)}}),
 /* 다른 자리에서 확인했던 쪽이 옮겨 왔으면 그때의 가림도 함께 둠(이름이 있는 1쪽이 2쪽 자리로 와도 가려짐) */
 async propose(it,T){await PF.propose0(it,T);const g=it.g;if(g.mk?.m.length&&g.mk.p!==it.k)it.m=[...g.mk.m.map(m=>({...m})),...it.m]},
 async propose0(it,T){const k=it.k,M=(S.sheet.masks||[]).filter(m=>m.pg===k).map(({pg,...m})=>m);it.dy=0;it.m=M;if(!M.length)return;
  const th=S.sheet.th?.[k-1];if(!th)return;const a=T[k]=T[k]||await PF.prof(th),r=PF.shift(a,await PF.prof(it.g.img));
  if(r.s<.45){it.odd=1;const own=k===1?PF.nameKind(PF.two(await PF.lineMask(it.g.img))).map(({pg,...m})=>({...m,k:''})):[];it.m=[...M,...own];return}/* 모양이 다르면 앞 자리와 이 그림에서 짐작한 자리를 둘 다 가림 */
  it.dy=r.d/848;it.m=PF.mvM(M,it.dy)},
 /* ===== 확인 창 ===== */
 /* 아직 확인하지 않은 쪽을 한 창에 보여 주고 확인받음 → true. 닫으면 false(자르지도 보내지도 않음).
    o.all: 올린 쪽 모두 · o.view: 지금 가림 그대로 보기 · o.redo: 읽은 답을 다시 읽을지 이미 물었음 */
 askMasks(o={}){return NMK?NMK.P:PF.askGo(o)},
 async askGo(o){if(!pfOn())return true;PF.adopt();const L=[];S.pages.forEach((p,i)=>{if(p.skip)return;const G=pgsOf(p);for(const k of PF.slots(p)){const g=G[k-1];if(g&&!g.absent&&(o.all||!PF.okPg(g,k)))L.push({p,i,g,k})}});if(!L.length)return true;
  let end;NMK={L,o,tpl:{},open:{},P:new Promise(r=>end=r)};const P=NMK.P;
  try{const T={};for(const[n,it]of L.entries()){if(n%5==0)msg(`이름 가림 자리 맞추는 중… ${n+1}/${L.length}쪽`);if(o.view&&it.g.mk){it.dy=0;it.m=it.g.mk.m.map(m=>({...m}))}else await PF.propose(it,T);await PF.strip(it)}
   for(const[,A]of PF.mkGrp()){const D=A.map(x=>x.dy).sort((a,b)=>a-b),md=D[D.length>>1];for(const it of A)it.off=it.odd||Math.abs(it.dy-md)>=4/848}
   msg('이름이 가려졌는지 확인해 주세요. 확인하기 전에는 AI로 보내지 않습니다.');PF.mkDlg();const ok=await new Promise(r=>{NMK.res=r;PF.mkRender();$('#nmkd').showModal()});
   const X=NMK;if(ok)await PF.mkApply(X);NMK=null;end(ok);return P}
  catch(e){NMK=null;end(false);throw e}},
 /* 한 번에 스캔한 묶음: 여러 쪽 PDF 는 파일마다, 낱장은 학급마다 */
 grpOf:it=>it.g.n>1?it.g.file:clsOf(it.p)+' 낱장',
 mkGrp(){const M=new Map();for(const it of NMK.L){const key=PF.grpOf(it)+'\u0001'+it.k;if(!M.has(key))M.set(key,[]);M.get(key).push(it)}return M},
 /* 가린 모습 그대로의 윗부분 그림 */
 async strip(it){const im=await load(it.g.img),y1=Math.min(1,Math.max(.3,...it.m.map(m=>m.y+m.h+.1))),W=640,H=Math.round(im.height*W/im.width),c=document.createElement('canvas');c.width=W;c.height=Math.round(H*y1);const x=c.getContext('2d');x.drawImage(im,0,0,W,H);
  for(const m of it.m){x.fillStyle='#fff';x.fillRect(m.x*W,m.y*H,m.w*W,m.h*H);x.strokeStyle='#64748b';x.setLineDash([6,5]);x.strokeRect(m.x*W+.5,m.y*H+.5,m.w*W-1,m.h*H-1);if(m.k==='name'&&S.sheet.stamp!==false)PF.stamp(x,m,W,H,PF.serial(it.p))}it.u=c.toDataURL('image/jpeg',.82);c.width=0},
 mkDlg(){if($('#nmkd'))return;const d=document.createElement('dialog');d.id='nmkd';d.innerHTML='<div id="nmkb" tabindex="-1" autofocus style="outline:0"></div>';d.addEventListener('close',()=>{const r=NMK?.res;if(r){NMK.res=null;r(false)}});document.body.appendChild(d);
  const e=document.createElement('dialog');e.id='nmke';e.innerHTML='<div id="nmkeb"></div>';document.body.appendChild(e)},
 mkRender(){const n=new Set(NMK.L.map(x=>x.p)).size,off=NMK.L.filter(x=>x.off).length,G=[...PF.mkGrp()],card=it=>`<button class="nkc${it.off?' off':''}" onclick="PF.mkEdit(${NMK.L.indexOf(it)})" title="눌러서 이 학생의 가림 고치기"><img src="${it.u}" alt=""><span>${esc(labN(it.i))}${it.off?` <b>⚠ ${it.odd?'양식이 달라 보여요':'다른 학생보다 밀렸어요'}</b>`:''}${it.ed?' <b class="ok">고침</b>':''}</span></button>`;
  $('#nmkb').innerHTML=`<div class="nkh"><h3>🙈 이름이 다 가려졌나요?</h3><p>학생 ${n}명의 가린 모습입니다(이 PC 에서만 보임). <b>이름이 보이는 그림만 눌러서</b> 고치세요.${off?` 살펴볼 그림 ${off}장을 앞에 두었습니다.`:''}${NMK.o.view?'':' 확인을 누르기 전에는 AI로 보내지 않습니다.'}</p></div>
  <div class="nkl">${G.map(([key,A],gi)=>{const k=A[0].k,none=!A.some(x=>x.m.length),B=[...A].sort((a,b)=>(b.off?1:0)-(a.off?1:0)),few=none&&!NMK.open[gi]&&B.length>1;
   return`<h4>${esc(PF.grpOf(A[0]))} <small>${k}쪽 · ${A.length}장${none?' · 가리는 곳 없음':''}</small></h4><div class="nkg">${(few?B.slice(0,1):B).map(card).join('')}</div>${few?`<button class="btn ghost sm" onclick="NMK.open[${gi}]=1;PF.mkRender()">나머지 ${B.length-1}장도 보기 (이 쪽에도 이름이 있으면 그림을 눌러 가려 주세요)</button>`:''}`}).join('')}</div>
  <div class="nkf"><button class="btn ghost" onclick="$('#nmkd').close()">취소</button><button class="btn" onclick="PF.mkOk()">✓ 이름이 안 보여요${NMK.o.view?'':' · 계속'}</button></div>`},
 async mkOk(){if(!NMK?.res)return;const n=NMK.L.filter(x=>x.k===1&&!x.m.length).length;if(n&&!await appConfirm(`1쪽에 가림 칸이 없는 학생이 ${n}명 있습니다. 학번·이름이 AI로 보내질 수 있습니다. 그대로 할까요?`,{danger:true}))return;const r=NMK?.res;if(!r)return;NMK.res=null;$('#nmkd').close();r(true)},
 /* 한 장 고치기: 빈 곳을 끌면 새 칸, 칸을 끌면 옮김 */
 mkEdit(j){const it=NMK.L[j];NMK.E={it,m:it.m.map(m=>({...m}))};PF.mkEd();$('#nmke').showModal()},
 mkEd(){const{it,m}=NMK.E,same=NMK.L.filter(x=>PF.grpOf(x)===PF.grpOf(it)&&x.k===it.k).length;
  $('#nmkeb').innerHTML=`<div class="nkh"><h3>${esc(labN(it.i))} · ${it.k}쪽</h3><p>빨간 칸을 <b>끌어서 옮기고</b>, 빈 곳을 <b>끌면 새 칸</b>이 생깁니다. ×로 지웁니다.</p></div>
  <div class="nkp"><div class="pfei" onpointerdown="PF.mkDown(event)"><img src="${it.g.img}" draggable="false">${m.map((b,i)=>`<i data-i="${i}" class="${b.k==='name'?'nm':''}" style="left:${b.x*100}%;top:${b.y*100}%;width:${b.w*100}%;height:${b.h*100}%"><button onpointerdown="event.stopPropagation()" onclick="NMK.E.m.splice(${i},1);PF.mkEd()" title="이 칸 지우기">×</button></i>`).join('')}</div></div>
  <div class="nkf"><button class="btn ghost" onclick="$('#nmke').close()">취소</button>${same>1?`<button class="btn ghost" onclick="PF.mkSet(1)">같이 스캔한 학생 모두 (${same}장)</button>`:''}<button class="btn" onclick="PF.mkSet(0)">이 학생만</button></div>`},
 mkDown(e){const el=e.currentTarget,R=el.getBoundingClientRect(),t=e.target.closest('i'),M=NMK.E.m,X=v=>(v-R.left)/R.width,Y=v=>(v-R.top)/R.height,sx=X(e.clientX),sy=Y(e.clientY),cl=(v,a,b)=>Math.min(b,Math.max(a,v));e.preventDefault();el.setPointerCapture?.(e.pointerId);
  const b=t?M[+t.dataset.i]:{x:sx,y:sy,w:0,h:0,k:M.some(m=>m.k==='name')?'':'name'},o={...b};let n=t;if(!t){n=document.createElement('i');n.className='tmp';el.appendChild(n)}
  const mv=v=>{const x=cl(X(v.clientX),0,1),y=cl(Y(v.clientY),0,1);if(t){b.x=cl(o.x+x-sx,0,1-o.w);b.y=cl(o.y+y-sy,0,1-o.h)}else Object.assign(b,{x:Math.min(sx,x),y:Math.min(sy,y),w:Math.abs(x-sx),h:Math.abs(y-sy)});Object.assign(n.style,{left:b.x*100+'%',top:b.y*100+'%',width:b.w*100+'%',height:b.h*100+'%'})};
  const up=()=>{el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up);if(!t&&b.w>.01&&b.h>.005)M.push(b);PF.mkEd()};el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up)},
 async mkSet(all){const{it,m}=NMK.E,A=all?NMK.L.filter(x=>PF.grpOf(x)===PF.grpOf(it)&&x.k===it.k):[it];for(const x of A){x.m=PF.mvM(m,x===it?0:x.dy-it.dy);x.ed=1;if(all)x.off=0;await PF.strip(x)}it.off=0;
  if(all&&!NMK.o.view)NMK.tpl[it.k]=PF.mvM(m,-it.dy);$('#nmke').close();PF.mkRender()},
 /* 확인한 가림을 쪽에 적고 그 학생을 자름. 읽은 답은 글과 점수를 그대로 두고 그림만 다시 가림(선생님이 '다시 읽기'를 고르면 지우고 다시) */
 async mkApply({L,o,tpl}){const cl=M=>PF.cleanM(M).map(({pg,...m})=>m),s=S.sheet.stamp===false?{s:0}:{},J=[],P=new Set();
  for(const{p,g,k,m}of L){const was=g.mk&&g.mk.p===k?JSON.stringify(g.mk):'',mk={p:k,m:cl(m),...(o.view&&g.mk?.s===0?{s:0}:o.view&&g.mk?{}:s)};if(was===JSON.stringify(mk))continue;g.mk=mk;P.add(p);if(was)for(const r of Object.values(p.res||{}))if(r.key&&!J.includes(r))J.push(r)}
  for(const k of Object.keys(tpl))S.sheet.masks=[...S.sheet.masks.filter(m=>m.pg!==+k),...cl(tpl[k]).map(m=>({pg:+k,...m}))].sort((a,b)=>a.pg-b.pg);
  const redo=o.redo||(J.some(KG.done)?await KG.ask(J.filter(KG.done).length):'');for(const r of J)KG.mark(r,redo);
  let n=0;for(const p of P){if(++n%5==1)msg(`이름을 가리고 답안 자르는 중… ${n}/${P.size}명`);if(layout(p))await crop(p)}
  PF.note(`이름 가림을 선생님이 확인했습니다(학생 ${new Set(L.map(x=>x.p)).size}명).`,'mask');await save();render()}});
/* 평가를 열 때 옛 자료의 가림을 이어 읽음 */
{const _wsEnter=wsEnter;wsEnter=async function(...a){const r=await _wsEnter.apply(this,a);if(WSCUR&&S?.pages)PF.adopt();return r}}
