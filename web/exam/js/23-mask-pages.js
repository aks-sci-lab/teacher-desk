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
 /* 가로줄마다 어두운 정도(848줄, 한 줄 0.35mm). .g 는 25칸 × 212줄로 나눈 칸마다 어두운 정도 */
 async prof(u){const im=await load(u),W=150,H=848,c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.fillStyle='#fff';x.fillRect(0,0,W,H);x.drawImage(im,0,0,W,H);const d=x.getImageData(0,0,W,H).data,o=new Float32Array(H),g=o.g=new Float32Array(5300);
  for(let y=0;y<H;y++){let s=0;for(let i=5;i<W-5;i++){const k=(y*W+i)*4,v=255-(d[k]*.3+d[k+1]*.59+d[k+2]*.11);s+=v;g[(y>>2)*25+(i/6|0)]+=v}o[y]=s}for(let k=0;k<5300;k++)g[k]=Math.sqrt(g[k]);c.width=0;return o},
 /* 두 쪽의 칸 모양이 닮은 정도(±15줄 = 21mm 안에서 가장 닮은 자리). 가로줄만 보면 다른 쪽이나 거꾸로 된 쪽도 0.8 까지 닮아 보임 */
 look(a,b){a=a.g;b=b.g;let o={s:-1,d:0};for(let d=-15;d<=15;d++){const y0=Math.max(0,-d),y1=Math.min(212,212-d),n=(y1-y0)*23;let sa=0,sb=0,ab=0,aa=0,bb=0;for(let y=y0;y<y1;y++)for(let i=1;i<24;i++){const p=a[y*25+i],q=b[(y+d)*25+i];sa+=p;sb+=q;ab+=p*q;aa+=p*p;bb+=q*q}const s=(ab-sa*sb/n)/(Math.sqrt((aa-sa*sa/n)*(bb-sb*sb/n))||1);if(s>o.s)o={s,d:d*4}}return o},
 /* a(양식)에 견주어 b 가 몇 줄 내려갔는지(±60줄 = 21mm)와 닮은 정도 */
 shift(a,b){const n=430;let best={d:0,s:-1,v:-2};for(let d=-60;d<=60;d++){let sa=0,sb=0,c=0;const y0=Math.max(0,-d);for(let y=y0;y<n;y++){sa+=a[y];sb+=b[y+d];c++}sa/=c;sb/=c;let ab=0,aa=0,bb=0;for(let y=y0;y<n;y++){const p=a[y]-sa,q=b[y+d]-sb;ab+=p*q;aa+=p*p;bb+=q*q}
   const s=ab/(Math.sqrt(aa*bb)||1),v=s-Math.abs(d)*.0008;if(v>best.v)best={d,s,v}}return best},
 mvM:(M,dy)=>M.map(m=>{const y=Math.max(0,m.y+dy),b=Math.min(1,m.y+m.h+dy);return{...m,y,h:Math.max(.005,b-y)}}),
 turn:M=>M.map(m=>({...m,x:1-m.x-m.w,y:1-m.y-m.h})),/* 거꾸로 스캔된 쪽이면 가림도 반 바퀴 */
 /* 살펴볼 까닭(it.why). flip 거꾸로 스캔 · pg 다른 쪽이 이 자리에 들어옴 · odd 양식이 다름 · rep 반 전체가 양식과 다름(그 반의 본보기 한 장) · mv 확인한 뒤 자리를 옮김 · dd 밀린 정도가 뚜렷하지 않음 · row 가리지 않는 쪽에 이름 칸처럼 보이는 줄이 있음 · auto 1쪽 아닌 쪽도 가림(이름 줄과 칸막이가 같은 답 표일 수 있음) · none 스캔만으로 시작한 평가에서 가린 곳이 없는 쪽. 셋 다 평가마다 처음 한 번 */
 WHY:{flip:'거꾸로 스캔된 쪽 같아요',pg:'다른 쪽이 이 자리에 들어온 것 같아요',odd:'양식이 달라 보여요',rep:'이 반의 본보기예요. 고치면 [같이 스캔한 학생 모두]를 누르세요',mv:'자리를 옮긴 쪽이에요',dd:'가림 자리가 맞는지 봐 주세요',row:'이름 칸처럼 보이는 줄이 있어요. 이름이면 눌러서 가리고 [같이 스캔한 학생 모두]를 누르세요',auto:'이 쪽도 이름 줄로 보고 가렸어요. 답이 가려졌으면 눌러서 ×로 지우고 [같이 스캔한 학생 모두]를 누르세요',none:'이 쪽은 가린 곳이 없어요. 이름이 보이면 눌러서 가리고 [같이 스캔한 학생 모두]를 누르세요'},
 /* 다른 자리에서 확인했던 쪽이 옮겨 왔으면 그때의 가림을 그대로 씀(이름이 있는 1쪽이 2쪽 자리로 와도 가려짐) */
 async propose(it,T,sh){const g=it.g;await PF.propose0(it,T,sh);if(g.mk?.m.length&&g.mk.p!==it.k){it.m=g.mk.m.map(m=>({...m}));it.why=it.why||'mv'}},
 /* 가리는 곳이 없는 자리도 견줌: 이름이 있는 앞쪽이 뒤쪽 자리에 들어오면 여기서만 알 수 있음. 어느 쪽인지·바로인지는 칸 모양(look)으로, 밀린 정도는 가로줄(shift)로 */
 async propose0(it,T,sh=S.sheet){const k=it.k,of=j=>(sh.masks||[]).filter(m=>m.pg===j).map(({pg,...m})=>m),th=sh.th||[],pr=async j=>T[j]=T[j]||await PF.prof(th[j-1]),M=of(k),own=async()=>{const z=await PF.lineMask(it.g.img);return k===1||z.sure&&!(T['t'+k]??=!!(await PF.lineMask(th[k-1])).sure)?PF.two(z).map(({pg,k,...m})=>m):[]};it.dy=it.tn=0;it.m=M;it.why='';it.nm=!!M.length;if(!th[k-1])return;
  const a=await pr(k),b=await PF.prof(it.g.img),r=PF.shift(a,b),q=PF.look(a,b);it.s=r.s;
  if(r.s<.75||q.s<.6){const u=b.slice().reverse();u.g=b.g.slice().reverse();let o={s:-1};for(let j=1;j<=th.length;j++)if(j===k||M.length||of(j).length)for(const t of j===k?[1]:[0,1]){const v=PF.look(await pr(j),t?u:b).s;if(v>o.s)o={s:v,j,t}}
   if(o.s>=.5&&o.s>q.s+.1){const X=of(o.j);if(o.j===k&&!M.length)return;it.why=o.j===k?'flip':'pg';it.tn=o.t;if(X.length){const Y=PF.mvM(X,PF.shift(T[o.j],o.t?u:b).d/848);it.m=o.t?PF.turn(Y):Y;if(o.s<.65)it.m.push(...M,...await own())}return}
   if(r.s<.45||q.s<.45){it.why='odd';it.m=[...r.s<.45?M:PF.mvM(M,r.d/848),...await own()];return}}/* 모양이 다르면 앞 자리와 이 그림에서 짐작한 자리를 둘 다 가림 */
  if(M.length){it.dy=r.d/848;it.m=PF.mvM(M,it.dy);if(Math.abs(r.d-q.d)>8)it.why='dd'}},
 /* 쪽 맞추기(PF.align)에 보탬: 이름 칸(칸막이 있는 줄, lineMask 가 찾으면 sure)은 양식의 한 쪽에만 있으므로 그 줄이 보이는 쪽을 그 자리로.
    빈 활동지와 손글씨가 가득한 답안은 닮은 정도가 0 에 가까워, 우연한 차이로 반 전체의 앞뒤가 바뀌고 이름이 가림 없는 뒤쪽 자리로 갔음 */
 nameTab(A,TH,P,isB){const tab=async u=>u&&(await PF.lineMask(u)).sure?1:0,H=[],has=async t=>H[t]??=isB(t)?0:await tab(A[t].rec.img);let nk;
  const slot=async()=>{if(nk==null){const T=[];for(let k=0;k<P;k++)T.push(await tab(TH[k]));nk=T.reduce((a,b)=>a+b,0)===1?T.indexOf(1):-1}return nk};
  return{/* v42: P쪽씩 자른 평균은 첫 학생의 장 순서가 바뀌었거나 중간에 빠진 쪽이 있으면 자리가 한 칸씩 돌아감 → 양식에 맞게 돌려 놓음(안 그러면 모든 학생이 한 쪽씩 밀려 묶임).
      P쪽씩 자른 무리를 몇 칸 돌릴지: 앞 여덟 명에서 이름 칸이 몰린 무리를 그 자리로. 모르면 양식과 닮은 정도(V, 돌린 칸마다)의 차이가 뚜렷할 때만 */
   async turn(R,S0){const fit=R=>R.map((_,r)=>S0.reduce((v,z,k)=>{const q=R[(k+r)%P];return q?v+corr(q,z):v},0)),RR=[...R].reverse(),VR=fit(RR);let V=fit(R);const rv=P>2&&Math.max(...VR)-Math.max(...V)>.1*P;if(rv){R=RR;V=VR}/* 끝 쪽부터 스캔된 반 */const rot=r=>R.map((_,k)=>R[(k+r)%P]),n=await slot(),br=V.reduce((m,v,i)=>v>V[m]?i:m,0);if(n>=0){const F=[];for(let k=0;k<P;k++){let s=0,c=0;for(let t=k;t<Math.min(A.length,P*8);t+=P)if(!isB(t)){s+=await has(t);c++}F.push(c?s/c:0)}const m=F.indexOf(Math.max(...F));if(F[m]>=.6&&F.every((x,k)=>k===m||x<=.2))return rot(((rv?P-1-m:m)-n+P)%P)}return rot(V[br]-V[0]<.1*P?0:br)},
   /* 맞춘 결과에서 앞 여덟 명의 이름 칸이 다른 자리에 몰렸으면 그만큼 돌림(양식과 견준 것이 우연히 뒤집힌 반) */
   async seat({path,R}){const n=await slot();if(n<0)return;const s=Array(P).fill(0),c=Array(P).fill(0);for(let t=0;t<Math.min(A.length,P*8);t++)if(path[t]>=0&&!isB(t)){s[path[t]]+=await has(t);c[path[t]]++}const F=s.map((x,k)=>c[k]?x/c[k]:0),m=F.indexOf(Math.max(...F));if(m!==n&&F[m]>=.6&&F.every((x,k)=>k===m||x<=.2))return R.map((_,k)=>R[(k+m-n+P)%P])},
   /* 한 학생 안에서: 쪽 차례가 바뀌었거나 빠진 쪽이 있는 학생(사람이 적으면 모두)만 봄 */
   async fix(G){const n=await slot();if(n<0)return;for(const g of G){const I=g.map(x=>x?A.indexOf(x):-1);if(A.length>=P*3&&I.every((t,k)=>t>=0&&(!k||t>I[k-1])))continue;const J=[];for(const[k,t]of I.entries())if(t>=0&&await has(t))J.push(k);if(J.length===1&&J[0]!==n)[g[n],g[J[0]]]=[g[J[0]],g[n]]}}}},
 /* 양식의 가림: 1쪽은 늘. 다른 쪽은 1쪽 이름 줄과 칸막이가 같은 줄이 있을 때만(장마다 이름 칸이 있는 활동지). 칸막이가 다르면 결과 표일 수 있어 가리지 않고 확인 창에 본보기를 보임(why:'row') */
 async tplMasks(th){const M=[];let a;for(const[k,u]of th.entries()){const z=await PF.lineMask(u),q=z.cx,o=(a||=z).cx;if(!k||q&&o&&q.length===o.length&&q.every((x,i)=>Math.abs(x-q[0]-o[i]+o[0])<.02))M.push(...PF.two(z).map(m=>({...m,pg:k+1})))}return PF.nameKind(M)},
 /* 0.6.336 까지는 1쪽에서만 찾았음 → 그때 만든 평가는 다음에 가림을 물을 때 한 번만 나머지 쪽도 찾아 더함(칸이 이미 있는 쪽은 그대로) */
 async tplOld(){const sh=S.sheet;if(!sh?.th?.length||sh.nk)return;sh.nk=1;const O=sh.masks||[];for(const{k,...m}of await PF.tplMasks(sh.th))if(m.pg>1&&!O.some(x=>x.pg===m.pg))(sh.masks=[...sh.masks||[],m]).sort((x,y)=>x.pg-y.pg)},
 /* 가리지 않는 쪽의 양식에 이름 칸처럼 보이는 줄이 있으면, 그 쪽을 처음 묻는 때 한 번만 본보기 한 장을 맨 앞에 보임. 스캔만으로 시작한 평가는 어느 쪽이 앞쪽인지 짐작한 것이라 줄이 안 보여도 보임(칸 없이 글자뿐인 이름 줄은 못 찾음) */
 async rowHint(L){for(const[,A]of PF.mkGrp(L,x=>PF.setOf(x,L))){const k=A[0].k,u=S.sheet.th?.[k-1],a=A.find(x=>x.m.length&&!x.off),b=A.find(x=>!x.m.length&&!x.off);if(k<2||!u)continue;
   if(a){if(!S.sheet.sn?.includes(k)){a.why='auto';a.off=true}}
   else if(b&&!S.pages.some(p=>pgsOf(p)[k-1]?.mk)){const r=(await PF.lineMask(u)).sure;if(r||S.sheet.auto){b.why=r?'row':'none';b.off=true}}}},
 /* ===== 확인 창 ===== */
 /* 아직 확인하지 않은 쪽을 한 창에 보여 주고 확인받음 → true. 닫으면 false(자르지도 보내지도 않음).
    o.all: 올린 쪽 모두 · o.view: 지금 가림 그대로 보기 · o.redo: 읽은 답을 다시 읽을지 이미 물었음 */
 askMasks(o={}){return NMK?NMK.P:PF.askGo(o)},
 async askGo(o){if(!pfOn())return true;PF.adopt();const L=[];S.pages.forEach((p,i)=>{if(p.skip)return;const G=pgsOf(p);for(const k of PF.slots(p)){const g=G[k-1];if(g&&!g.absent&&(o.all||!PF.okPg(g,k)))L.push({p,i,g,k})}});if(!L.length)return true;
  let end;NMK={L,o,tpl:{},open:{},P:new Promise(r=>end=r)};const P=NMK.P;
  try{await PF.tplOld();await PF.plan(L,o);if(!o.view)await PF.rowHint(L);for(const[n,it]of L.entries()){if(n%10==0)msg(`가린 모습을 만드는 중… ${n+1}/${L.length}쪽`);await PF.strip(it)}
   msg('이름이 가려졌는지 확인해 주세요. 확인하기 전에는 AI로 보내지 않습니다.');PF.mkDlg();const ok=await new Promise(r=>{NMK.res=r;PF.mkRender();$('#nmkd').showModal()});
   const X=NMK;if(ok)await PF.mkApply(X);NMK=null;end(ok);return P}
  catch(e){NMK=null;end(false);throw e}},
 /* 쪽마다 가림을 제안하고 살펴볼 그림(off)을 고름 */
 async plan(L,o={}){const T={};for(const[n,it]of L.entries()){if(n%5==0)msg(`이름 가림 자리 맞추는 중… ${n+1}/${L.length}쪽`);if(o.view&&it.g.mk){it.dy=0;it.m=it.g.mk.m.map(m=>({...m}))}else await PF.propose(it,T)}
  /* 가리는 곳이 없는 자리의 절반 넘게 양식이 다르면(손글씨만 많은 뒤쪽) 그 표시는 믿지 않음. 이름 줄이 보여 가린 쪽은 그대로 알림 */
  const calm=A=>{for(const[,B]of PF.mkGrp(A)){const O=B.filter(x=>x.why==='odd'&&!x.nm);if(B.length>2&&O.length*2>B.length)for(const x of O)if(!x.m.length)x.why=''}};calm(L);
  /* 이름 칸이 있는 자리의 절반 넘게 양식이 다르면 다른 활동지거나 빈 활동지에 손글씨가 많이 찬 것 → 쪽이 다 있고 양식과 가장 닮은 학생을 본보기(rep)로 삼아 다시 견줌(본보기만 잘 보면 되고, 거꾸로 되거나 바뀐 쪽도 그 안에서 찾음). alt 는 다음에 제안할 자리로 적지 않음 */
  for(const f of new Set(L.map(x=>PF.grpOf(x)))){const A=L.filter(x=>PF.grpOf(x)===f),N=A.filter(x=>x.nm),O=N.filter(x=>x.why==='odd'),of=p=>A.filter(x=>x.p===p);if(O.length<3||O.length*2<=N.length)continue;
   const n=x=>of(x.p).length*9+x.s,h=O.reduce((a,b)=>n(b)>n(a)?b:a).p,sh={th:[],masks:[]},T={};for(const x of of(h)){sh.th[x.k-1]=x.g.img;if(x.m.length){x.why='rep';sh.masks.push(...x.m.map(m=>({...m,pg:x.k})))}}
   for(const x of A){x.alt=1;if(x.p!==h)await PF.propose(x,T,sh)}calm(A)}
  for(const[,A]of PF.mkGrp(L)){const D=A.map(x=>x.dy).sort((a,b)=>a-b),md=D[D.length>>1];for(const it of A)it.off=!!it.why||Math.abs(it.dy-md)>=4/848}},
 /* 한 번에 스캔한 묶음: 여러 쪽 PDF 는 파일마다, 낱장은 학급마다 */
 grpOf:it=>it.g.n>1?it.g.file:clsOf(it.p)+' 낱장',
 /* 함께 보이고 함께 고칠 무리: 한 파일에 여러 학생이면 그 파일, 학생마다 파일 하나면 그 반(파일마다 나누면 30명을 한 장씩 고쳐야 함) */
 setOf(it,L=NMK.L){const f=PF.grpOf(it);return L.some(x=>x.p!==it.p&&PF.grpOf(x)===f)?f:clsOf(it.p)+' · 학생마다 파일 하나'},
 mkGrp(L=NMK.L,of=PF.grpOf){const M=new Map();for(const it of L){const key=of(it)+'\u0001'+it.k;if(!M.has(key))M.set(key,[]);M.get(key).push(it)}return M},
 /* 가린 모습 그대로의 그림: 보통은 윗부분, 살펴볼 그림과 가리는 곳이 없는 쪽은 쪽 전체(이름이 아래쪽에 있을 수 있음. none 은 첫 반마다 뜨므로 윗부분만, 쪽 전체는 그 자리 묶음의 첫 장으로 보임). 거꾸로 스캔된 쪽은 바로 세워 보임 */
 async strip(it){const im=await load(it.g.img),y1=it.why!=='none'&&(it.why||!it.m.length)?1:Math.min(1,Math.max(.3,...it.m.map(m=>m.y+m.h+.1))),W=640,H=Math.round(im.height*W/im.width),c=document.createElement('canvas');c.width=W;c.height=Math.round(H*y1);const x=c.getContext('2d');if(it.tn){x.translate(W,H);x.rotate(Math.PI)}x.drawImage(im,0,0,W,H);
  for(const m of it.m){x.fillStyle='#fff';x.fillRect(m.x*W,m.y*H,m.w*W,m.h*H);x.strokeStyle='#64748b';x.setLineDash([6,5]);x.strokeRect(m.x*W+.5,m.y*H+.5,m.w*W-1,m.h*H-1);if(m.k==='name'&&S.sheet.stamp!==false&&!it.tn)PF.stamp(x,m,W,H,PF.serial(it.p))}it.u=c.toDataURL('image/jpeg',.82);c.width=0},
 mkDlg(){if($('#nmkd'))return;const d=document.createElement('dialog');d.id='nmkd';d.innerHTML='<div id="nmkb" tabindex="-1" autofocus style="outline:0"></div>';d.addEventListener('close',()=>{const r=NMK?.res;if(r){NMK.res=null;r(false)}});document.body.appendChild(d);
  const e=document.createElement('dialog');e.id='nmke';e.innerHTML='<div id="nmkeb"></div>';document.body.appendChild(e)},
 mkRender(){const L=NMK.L,n=new Set(L.map(x=>x.p)).size,F=L.filter(x=>x.off||x.top),nf=F.filter(x=>x.off).length,G=[...PF.mkGrp(L,x=>PF.setOf(x))],card=(it,pg)=>`<button class="nkc${it.off?' off':''}" onclick="PF.mkEdit(${L.indexOf(it)})" title="눌러서 이 학생의 가림 고치기"><img src="${it.u}" alt=""><span>${esc(labN(it.i))}${pg?` · ${it.k}쪽`:''}${it.off?` <b>⚠ ${PF.WHY[it.why]||'다른 학생보다 밀렸어요'}</b>`:''}${it.ed?' <b class="ok">고침</b>':''}</span></button>`,sec=(h,c)=>`<h4>${h}</h4><div class="nkg">${c}</div>`;
  $('#nmkb').innerHTML=`<div class="nkh"><h3>🙈 이름이 다 가려졌나요?</h3><p>학생 ${n}명의 가린 모습입니다(이 PC 에서만 보임). <b>이름이 보이거나 답이 가려진 그림만 눌러서</b> 고치세요.${nf?` 살펴볼 그림 ${nf}장을 맨 위에 두었습니다.`:''}${NMK.o.view?'':' 확인을 누르기 전에는 AI로 보내지 않습니다.'}</p></div>
  <div class="nkl">${F.length?sec(`⚠ 먼저 살펴볼 그림 <small>${F.length}장</small>`,F.map(x=>card(x,1)).join('')):''}${G.map(([,A],gi)=>{const B=A.filter(x=>!F.includes(x)),none=!B.some(x=>x.m.length),few=none&&!NMK.open[gi]&&B.length>1;
   return B.length?sec(`${esc(A.length>1?PF.setOf(A[0]):PF.grpOf(A[0]))} <small>${A[0].k}쪽 · ${B.length}장${none?' · 가리는 곳 없음':''}</small>`,(few?B.slice(0,1):B).map(x=>card(x)).join(''))+(few?`<button class="btn ghost sm" onclick="NMK.open[${gi}]=1;PF.mkRender()">나머지 ${B.length-1}장도 보기 (이 쪽에도 이름이 있으면 그림을 눌러 가려 주세요)</button>`:''):''}).join('')}</div>
  <div class="nkf"><button class="btn ghost" onclick="$('#nmkd').close()">취소</button><button class="btn" onclick="PF.mkOk()">✓ 이름이 안 보여요${NMK.o.view?'':' · 계속'}</button></div>`},
 async mkOk(){if(!NMK?.res)return;const n=NMK.L.filter(x=>(x.k===1||x.off&&!/^(row|none)$/.test(x.why))&&!x.m.length).length;if(n&&!await appConfirm(`가림 칸이 하나도 없는 그림이 ${n}장 있습니다(1쪽이거나 살펴볼 그림). 학번·이름이 AI로 보내질 수 있습니다. 그대로 할까요?`,{danger:true}))return;const r=NMK?.res;if(!r)return;NMK.res=null;$('#nmkd').close();r(true)},
 /* 한 장 고치기: 빈 곳을 끌면 새 칸, 칸을 끌면 옮김 */
 mkSame(it){const w=x=>/^(rep|row|auto|none)$/.test(x.why)?'':x.why||'';const f=PF.setOf(it);return NMK.L.filter(x=>x.k===it.k&&w(x)===w(it)&&PF.setOf(x)===f)},
 mkEdit(j){const it=NMK.L[j];NMK.E={it,m:it.m.map(m=>({...m}))};PF.mkEd();$('#nmke').showModal()},
 mkEd(){const{it,m}=NMK.E,same=PF.mkSame(it).length;
  $('#nmkeb').innerHTML=`<div class="nkh"><h3>${esc(labN(it.i))} · ${it.k}쪽</h3><p>빨간 칸을 <b>끌어서 옮기고</b>, 빈 곳을 <b>끌면 새 칸</b>이 생깁니다. ×로 지웁니다.</p></div>
  <div class="nkp"><div class="pfei" onpointerdown="PF.mkDown(event)"><img src="${it.g.img}" draggable="false">${m.map((b,i)=>`<i data-i="${i}" class="${b.k==='name'?'nm':''}" style="left:${b.x*100}%;top:${b.y*100}%;width:${b.w*100}%;height:${b.h*100}%"><button onpointerdown="event.stopPropagation()" onclick="NMK.E.m.splice(${i},1);PF.mkEd()" title="이 칸 지우기">×</button></i>`).join('')}</div></div>
  <div class="nkf"><button class="btn ghost" onclick="$('#nmke').close()">취소</button>${same>1?`<button class="btn ghost" onclick="PF.mkSet(1)">같이 스캔한 학생 모두 (${same}장)</button>`:''}<button class="btn" onclick="PF.mkSet(0)">이 학생만</button></div>`},
 mkDown(e){const el=e.currentTarget,R=el.getBoundingClientRect(),t=e.target.closest('i'),M=NMK.E.m,X=v=>(v-R.left)/R.width,Y=v=>(v-R.top)/R.height,sx=X(e.clientX),sy=Y(e.clientY),cl=(v,a,b)=>Math.min(b,Math.max(a,v));e.preventDefault();el.setPointerCapture?.(e.pointerId);
  const b=t?M[+t.dataset.i]:{x:sx,y:sy,w:0,h:0,k:M.some(m=>m.k==='name')?'':'name'},o={...b};let n=t;if(!t){n=document.createElement('i');n.className='tmp';el.appendChild(n)}
  const mv=v=>{const x=cl(X(v.clientX),0,1),y=cl(Y(v.clientY),0,1);if(t){b.x=cl(o.x+x-sx,0,1-o.w);b.y=cl(o.y+y-sy,0,1-o.h)}else Object.assign(b,{x:Math.min(sx,x),y:Math.min(sy,y),w:Math.abs(x-sx),h:Math.abs(y-sy)});Object.assign(n.style,{left:b.x*100+'%',top:b.y*100+'%',width:b.w*100+'%',height:b.h*100+'%'})};
  const up=()=>{el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up);if(!t&&b.w>.01&&b.h>.005)M.push(b);PF.mkEd()};el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up)},
 async mkSet(all){const{it,m}=NMK.E,A=all?PF.mkSame(it):[it];for(const x of A){x.m=PF.mvM(m,x===it?0:x.dy-it.dy);x.ed=1;x.off=0;x.top=x.top||x===it||!!x.why;await PF.strip(x)}
  if(all&&!NMK.o.view&&(!it.why||/^(row|auto|none)$/.test(it.why))&&!it.alt)NMK.tpl[it.k]=PF.mvM(m,-it.dy);$('#nmke').close();PF.mkRender()},
 /* 확인한 가림을 쪽에 적고 그 학생을 자름. 읽은 답은 글과 점수를 그대로 두고 그림만 다시 가림(선생님이 '다시 읽기'를 고르면 지우고 다시) */
 async mkApply({L,o,tpl}){const cl=M=>PF.cleanM(M).map(({pg,...m})=>m),s=S.sheet.stamp===false?{s:0}:{},J=[],P=new Set();
  for(const{p,g,k,m}of L){const was=g.mk&&g.mk.p===k?JSON.stringify(g.mk):'',mk={p:k,m:cl(m),...(o.view&&g.mk?.s===0?{s:0}:o.view&&g.mk?{}:s)};if(was===JSON.stringify(mk))continue;g.mk=mk;P.add(p);if(was)for(const r of Object.values(p.res||{}))if(r.key&&!J.includes(r))J.push(r)}
  if(!o.view)S.sheet.sn=[...new Set([...S.sheet.sn||[],...L.map(x=>x.k)])];/* 가림을 한 번 본 쪽 자리 */
  for(const k of Object.keys(tpl))S.sheet.masks=[...S.sheet.masks.filter(m=>m.pg!==+k),...cl(tpl[k]).map(m=>({pg:+k,...m}))].sort((a,b)=>a.pg-b.pg);
  const redo=o.redo||(J.some(KG.done)?await KG.ask(J.filter(KG.done).length):'');for(const r of J)KG.mark(r,redo);
  let n=0;for(const p of P){if(++n%5==1)msg(`이름을 가리고 답안 자르는 중… ${n}/${P.size}명`);if(layout(p))await crop(p)}
  PF.note(`이름 가림을 선생님이 확인했습니다(학생 ${new Set(L.map(x=>x.p)).size}명).`,'mask');await save();render()}});
/* 평가를 열 때 옛 자료의 가림을 이어 읽음 */
{const _wsEnter=wsEnter;wsEnter=async function(...a){const r=await _wsEnter.apply(this,a);if(WSCUR&&S?.pages)PF.adopt();return r}}
