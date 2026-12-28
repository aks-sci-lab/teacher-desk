/* ===== 빈 쪽(양면 스캔 뒷면) 찾기 =====
   잉크 = 가장자리를 뺀 쪽을 작은 칸(40×56)으로 나눠, 종이색보다 뚜렷이 어두운 점이 있는 칸의 비율(먼지·비침은 거의 안 잡힘)
   학생당 쪽수가 홀수(N)면 양면 스캔은 N+1쪽마다 뒷면이 생김 → 그 자리의 쪽이 대부분 비어 있으면 '양면 스캔'으로 보고 그 자리만 느슨한 기준으로 뺌
   그 밖의 쪽은 아주 흰 쪽만 뺌. 뺀 쪽은 지우지 않고 '빈 쪽으로 제거됨'(skip + blank)으로 남겨 복원할 수 있음 */
const bkT=()=>{const m=+($('#bkLv')?.value||1);return{s:.004*m,r:.015*m}},bkOn=()=>chk('bkPg'),BKWHY={back:'양면 스캔 뒷면',blank:'거의 빈 쪽'};
async function inkOf(url){const im=await load(url),W=600,H=Math.max(1,Math.round(im.height*W/im.width)),c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0,W,H);
 const d=x.getImageData(0,0,W,H).data,x0=Math.round(W*.05),x1=W-x0,y0=Math.round(H*.04),y1=H-y0,hist=new Uint32Array(256),lum=new Uint8Array(W*H);
 for(let y=y0;y<y1;y++)for(let i=x0;i<x1;i++){const k=y*W+i,v=(d[k*4]*.299+d[k*4+1]*.587+d[k*4+2]*.114)|0;lum[k]=v;hist[v]++}
 let tot=(x1-x0)*(y1-y0),acc=0,bg=255;for(let v=255;v>=0;v--){acc+=hist[v];if(acc>=tot*.5){bg=v;break}}/* 종이색 = 밝기 중앙값 */
 const th=Math.min(bg-50,205),GX=40,GY=56,cnt=new Uint16Array(GX*GY);
 for(let y=y0;y<y1;y++)for(let i=x0;i<x1;i++)if(lum[y*W+i]<th)cnt[Math.min(GY-1,((y-y0)*GY/(y1-y0))|0)*GX+Math.min(GX-1,((i-x0)*GX/(x1-x0))|0)]++;
 let on=0;for(const v of cnt)if(v>=3)on++;c.width=0;return on/(GX*GY)}
/* ink: 한 줄기(학급 PDF 한 파일 등)의 쪽별 잉크, N: 학생당 쪽수, mode: seq(N쪽씩 묶음) / stu(줄기 하나 = 학생 한 명) → {dup: 양면이면 N+1, R: 뺄 쪽 번호 → 이유} */
function bkPick(ink,N,mode){const T=bkT(),R=new Map();let dup=0;
 if(mode=='seq'&&N%2==1&&ink.length>N){const B=N+1,pos=[];for(let k=N;k<ink.length;k+=B)pos.push(k);const nb=pos.filter(k=>ink[k]<T.r).length,tail=ink.length%B;
  if(nb>=Math.max(1,Math.ceil(pos.length*.6))&&(tail==0||tail==N)){dup=B;for(const k of pos)if(ink[k]<T.r)R.set(k,'back')}}
 if(mode=='stu'&&ink.length>1&&ink.length%2==0&&ink[ink.length-1]<T.r)R.set(ink.length-1,'back');
 ink.forEach((v,k)=>{if(!R.has(k)&&v<T.s)R.set(k,'blank')});
 if(mode=='stu'&&R.size>=ink.length)R.delete(0);/* 학생 한 명의 쪽을 모두 빼지는 않음 */
 if(dup)for(let k=0;k<ink.length;k+=dup){const ks=[];for(let j=k;j<Math.min(k+dup,ink.length);j++)ks.push(j);if(ks.every(j=>R.has(j)))R.delete(ks[0])}
 return{dup,R}}
const bkPct=v=>(v*100).toFixed(v<.1?1:0)+'%';
/* ===== 여러 쪽 묶어 올리기 =====
   S.pps = 학생 한 명의 쪽수(1 = 예전처럼 한 쪽이 한 학생, 0 = 학생마다 다름), S.grp = 묶는 방법
   seq: 올린 순서대로 N쪽씩(학급 PDF 한 파일이면 파일 안에서, 낱장 이미지면 파일 이름 순서로) / file: 파일 하나 = 학생 한 명 / name: 파일 이름 끝 번호가 쪽 번호 */
const multiUp=()=>(S.pps??1)>1||S.grp==='file'||S.grp==='name';
const NMRE=/^(.*?)(?:[\s_\-.]+(?:p|page|쪽|장)?\s*|\s*\(\s*|(?:p|page)\s*)(\d{1,2})\s*(?:쪽|장|p|\))?$/i;
const nameKey=fn=>{const b=fn.replace(/\.[^.]+$/,''),m=b.match(NMRE);return m&&m[1].trim()?m[1].trim():b},namePg=fn=>{const m=fn.replace(/\.[^.]+$/,'').match(NMRE);return m&&m[1].trim()?+m[2]:1};
/* v29: 파일 이름에서 학급 알아내기('1-2반'·'2반'·'1학년 3반') — 알 수 있거나 수행평가면 학급 이름을 묻지 않음 */
function clsGuess(f){const n=String(f?.name||'').replace(/\.[^.]+$/,'');let m=/([1-3])\s*학년\s*(\d{1,2})\s*반/.exec(n)||/(?:^|\D)([1-3])\s*-\s*(\d{1,2})(?:\s*반|(?=\D|$))/.exec(n);if(m)return`${m[1]}-${+m[2]}반`;m=/(?:^|\D)(\d{1,2})\s*반/.exec(n);return m?`${+m[1]}반`:''}
async function upPagesMulti(fs){const sc=+$('#scale').value||2,N=S.pps??1,G=S.grp||'seq',base=f=>f.name.replace(/\.[^.]+$/,'');
 if(G=='seq'&&!(N>=2))throw new Error('"올린 순서대로 N쪽씩 묶기"는 학생 한 명의 쪽수(2쪽 이상)를 정해야 합니다. 쪽수가 학생마다 다르면 묶는 방법을 "파일 하나 = 학생 한 명"이나 "파일 이름으로"로 바꾸세요.');
 fs=[...fs].sort((a,b)=>a.name.localeCompare(b.name,'ko',{numeric:true}));
 const items=[];let ask=null;const C=[];
 for(const[k,f]of fs.entries()){if(stop){msg('업로드를 중지했습니다(앞의 파일은 등록됨).');break}
  const pre=fs.length>1?`[파일 ${k+1}/${fs.length}] `:'',im=await toImgs(f,sc,0,pre,true);let cls;
  if(G=='seq'&&im.length>1)cls=clsGuess(f)||base(f);/* 학급 전체를 스캔한 PDF: 파일 이름의 반, 없으면 파일 이름 = 학급 */
  else if(clsGuess(f))cls=clsGuess(f);else if(S.kind=='perf')cls=ask=ask??(S.cur||'1반');
  else{if(ask===null){const d=S.cur||'학급'+(classes().length+1),a=await appPrompt('학생별 파일(이미지·PDF)을 넣을 학급 이름\n(학급 전체를 스캔한 여러 쪽 PDF는 "올린 순서대로" 방식에서 파일 이름이 학급 이름이 됩니다)',d);
   if(a===null){msg('나머지 업로드를 취소했습니다(앞의 파일은 등록됨).');break}ask=a.trim()||d}cls=ask}
  if(!C.includes(cls))C.push(cls);const sk=rng(S.kind=='perf'?'':$('#skip').value,im.length);/* 수행평가는 1쪽·끝쪽 등 '제외할 쪽'을 쓰지 않음 */
  for(let i=0;i<im.length;i++){msg(`${pre}${f.name} ${i+1}/${im.length}쪽 저장`);const b=await storeBlob(im[i]),o=await load(b.url);
   items.push({rec:{img:b.url,imgId:b.id,w:o.width,h:o.height,file:f.name,idx:i+1,n:im.length},cls,skip:im.length>1&&sk.has(i+1),
    st:G=='file'?'f'+k:G=='name'?cls+'\u0001'+(im.length>1?f.name:nameKey(f.name)):im.length>1?'f'+k:'c'+cls,pno:G=='name'&&im.length==1?namePg(f.name):i+1,o:items.length})}
  im.length=0}
 /* 빈 쪽 찾기(설정에서 켰을 때): 줄기마다 잉크를 재고, 양면 스캔 뒷면·아주 흰 쪽을 '빈 쪽으로 제거됨'으로 */
 let BK=0,BKB=0;const DUPS=[],PFA=pfOn()&&N>=2;let ABN=0,ABP=0,XTR=0,ALF=0;/* v28 수행평가: 쪽 모양으로 자리 맞추기(빈 뒷면·빠진 쪽도 여기서 처리) */
 if(bkOn()&&!PFA){const st=new Map();for(const it of items){if(it.skip)continue;if(!st.has(it.st))st.set(it.st,[]);st.get(it.st).push(it)}let n=0;const tot=items.filter(i=>!i.skip).length;
  for(const[key,A]of st){if(G=='name')A.sort((a,b)=>a.pno-b.pno||a.o-b.o);const ink=[];for(const it of A){if(++n%5==0)msg(`빈 쪽 찾는 중… ${n}/${tot}쪽`);ink.push(it.ink=await inkOf(it.rec.img))}
   const{dup,R}=bkPick(ink,N,G=='seq'?'seq':'stu');for(const[k,why]of R){if(pfOn()&&why=='blank')continue;A[k].skip=true;A[k].blank={ink:ink[k],why};BK++;if(why=='back')BKB++}
   if(dup){DUPS.push(key);A.forEach((it,k)=>{it.st=key+'\u0003'+Math.floor(k/dup);it.one=true})}}}
 /* 묶기: 같은 줄기(st)의 제외하지 않은 쪽을 순서대로(seq는 N쪽씩) */
 const out=[],SK=[],byS=new Map();
 for(const it of items){if(it.skip){if(!it.blank)SK.push(`${it.rec.file} ${it.rec.idx}쪽`);out.push({o:it.o,p:{...it.rec,cls:it.cls,skip:true,layout:null,res:{},grp:1,...(it.blank?{blank:it.blank}:{})}});continue}if(!byS.has(it.st))byS.set(it.st,[]);byS.get(it.st).push(it)}
 for(const A of byS.values()){if(G=='name')A.sort((a,b)=>a.pno-b.pno||a.o-b.o);
  if(PFA){const R=await PF.align(A,G=='seq'?'seq':'stu',N);
   if(R){for(const it of R.drops){const bl=(it.ink??1)<PF.blankT(A.map(a=>a.ink));if(bl)BK++;else XTR++;out.push({o:it.o,p:{...it.rec,cls:it.cls,skip:true,layout:null,res:{},grp:1,...(bl?{blank:{ink:it.ink,why:'back'}}:{})}})}
    for(const g of R.G){const f=g.find(Boolean),L=[];let m=0;for(let k=0;k<N;k++){if(g[k])L.push(g[k].rec);else{L.push(await PF.absRec(f.rec.w,f.rec.h,k+1));if(S.sheet.use.includes(k+1)){m++;ABP++}}}if(m)ABN++;
     const p={cls:f.cls,skip:false,layout:null,res:{},grp:1};setPgs(p,L);out.push({o:Math.min(...g.filter(Boolean).map(x=>x.o)),p})}continue}
   ALF++}
  const step=G=='seq'&&!A[0].one?N:A.length;
  for(let k=0;k<A.length;k+=step){const g=A.slice(k,k+step),p={cls:g[0].cls,skip:false,layout:null,res:{},grp:1};setPgs(p,g.map(x=>x.rec));out.push({o:g[0].o,p})}}
 out.sort((a,b)=>a.o-b.o);let n=0;
 for(const{p}of out){S.pages.push(p);if(!p.skip){n++;if(layout(p)){msg(`답안 캡처 중… ${n}명`);await crop(p)}}}
 const RE=PFA?PF.reMark():0;
 if(C.length)S.cur=C.length==1?C[0]:'';render();await save();
 const P=out.map(x=>x.p).filter(p=>!p.skip),D={};P.forEach(p=>D[pgN(p)]=(D[pgN(p)]||0)+1);
 const dist=Object.entries(D).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}쪽 ${v}명`).join(', '),odd=N>=2?P.filter(p=>pgN(p)!==N).length:Object.keys(D).length>1?P.length-Math.max(...Object.values(D)):0;
 msg(`답안지 ${items.length}쪽을 학생 ${P.length}명으로 묶었습니다 (${dist}${SK.length?` · 제외 ${SK.length}쪽`:''}${PFA&&!ALF?` · 쪽 모양으로 자리 맞춤${ABN?` · 📭 쪽이 빠진 학생 ${ABN}명(${ABP}쪽${RE?`, 그중 한 쪽만 빠진 ${RE}명은 ⏳ 결시·재응시`:''})`:''}${BK?` · 빈 뒷면 ${BK}쪽 뺌`:''}${XTR?` · ⚠ 자리를 못 찾은 쪽 ${XTR}쪽`:''}`:''}${ALF?` · ⚠ 쪽 모양이 잘 구별되지 않아 ${N}쪽씩 묶음`:''}). 📑 쪽 묶음 확인에서 순서·누락을 확인하세요.`);
 PF.lastAbs=ABN;if(PFA&&!ALF){PF.lastOdd=odd+XTR;if(!PF.lastOdd)return}/* 자리 맞춤이 끝났으면 알림 창 없이 바로 채점(빠진 쪽은 📭로 채워 채점·알림) */
 else PF.lastOdd=odd;if(pfOn()&&!odd&&!BK&&!SK.length)return;/* v25 수행평가: 문제가 없으면 알림 창 없이 바로 채점으로 */
 setTimeout(async ()=>{await appAlert(`답안지 ${items.length}쪽 → 학생 ${P.length}명 (${dist})${SK.length?`\n설정의 "제외할 쪽"에 따라 ${SK.length}쪽 제외`:''}${BK?`\n\n🧻 빈 쪽 ${BK}쪽을 뺐습니다${BKB?` (양면 스캔 뒷면 ${BKB}쪽${DUPS.length?` — ${N}쪽 답안지를 양면으로 스캔한 것으로 보고 ${N+1}쪽마다 묶음`:''})`:''}. 필기가 흐린 쪽이 빠졌을 수 있으니 📑 쪽 묶음 확인에서 "빈 쪽으로 제거됨"을 보고, 필요하면 복원하세요.`:''}${odd?`\n\n⚠ 쪽수가 다른 학생 ${odd}명 — 빠진 쪽이나 섞인 쪽이 있을 수 있습니다.`:''}${XTR?`\n\n⚠ 양식의 어느 쪽인지 찾지 못한 쪽 ${XTR}쪽을 제외 쪽으로 두었습니다. 다른 활동지가 섞였는지 확인하세요.`:''}\n\n3단계의 "📑 쪽 묶음 확인"에서 학생별 쪽 순서·누락을 확인하고 고칠 수 있습니다.`);if(odd||BK||XTR){PGW=false;pgOpen()}},50)}
function applySkip(){if(S.kind=='perf')return msg('수행평가는 "제외할 쪽"을 쓰지 않습니다(활동지 양식의 "채점에 쓰는 쪽"으로 정함).');const t=$('#skip').value;S.pages.forEach(p=>{if(p.n>1&&!p.grp&&!p.blank)p.skip=rng(t,p.n).has(p.idx)});render();save();msg(`제외 ${S.pages.filter(p=>p.skip).length}쪽 적용(여러 쪽짜리 PDF에만 적용, 낱장 이미지는 "쪽 선택…"에서 제외)`)}
function skOpen(){$('#sg').innerHTML=S.pages.map((p,i)=>`<label class="sgi"><img src="${p.img}">${esc(labN(i))} ${esc(pgTxt(p))}<br><input type="checkbox" ${p.skip?'checked':''} onchange="S.pages[${i}].skip=this.checked;render();save()"> 제외</label>`).join('')||'<p>올린 답안지가 없습니다.</p>';$('#sd').showModal()}
function tg(i){const p=S.pages[i];p.skip=!p.skip;if(!p.skip&&p.blank){p.blank=null;if(layout(p))go(async()=>{await crop(p);await save();render()})}render();save()}
/* ===== 📑 학생별 쪽 묶음 확인: 쪽 순서 바꾸기·옮기기·나누기·합치기·삭제, 쪽 부족·순서 의심·문항 캡처 실패 표시 ===== */
const expN=c=>{if(S.pps>1)return S.pps;const M={};for(const p of S.pages)if(!p.skip&&clsOf(p)===c)M[pgN(p)]=(M[pgN(p)]||0)+1;const A=Object.entries(M).sort((a,b)=>b[1]-a[1]);return A.length?+A[0][0]:1};
let ORD=new WeakMap(),PGI=null,PGW=false;const SIG=new Map();
function pgIssues(i){const p=S.pages[i],W=[];if(!p||p.skip)return W;const n=pgN(p),e=expN(clsOf(p));
 if(n<e)W.push(`쪽 부족 (${n}/${e}쪽)`);if(pfOn()){const A=PF.absOf(p).filter(k=>S.sheet.use.includes(k));if(A.length)W.push(p.absMode==='wait'?`⏳ ${A.join('·')}쪽 결시·재응시 — 그 쪽을 받으면 끌어다 놓거나 보강 올리기로 넣으면 다시 채점`:`📭 ${A.join('·')}쪽 미제출(차시) — 그 쪽 요소는 최저 수준으로 채점`)}if(n>e)W.push(`쪽이 많음 (${n}/${e}쪽) — 다른 학생 쪽이 섞였을 수 있음${S.pps>1&&rgNeed()?' (쪽수를 바꿨다면 위의 ↻ 다시 묶기)':''}`);
 const o=ORD.get(p);if(o?.bad?.length)W.push(`순서 의심: ${o.bad.map(([k,j])=>`${k}쪽이 ${j}쪽 양식과 더 비슷`).join(', ')}`);
 const L=layout(p);if(L)for(const q of S.qs){if(!L[q.id])continue;const r=p.res[q.id];if(r?.miss?.length)W.push(`${q.id}번 캡처 실패: ${r.miss.join('·')}쪽이 없음`);else if(r&&!r.crop&&r.key!==undefined)W.push(`${q.id}번 캡처 없음`)}
 return W}
const pgBad=()=>S.pages.reduce((a,p,i)=>a+(inCls(p)&&pgIssues(i).length?1:0),0);
/* 쪽 모양 요약(축소·명암): 같은 쪽 번호끼리 평균을 내 양식 기준으로 쓰고, 다른 쪽 기준과 더 비슷하면 순서 의심 */
async function pgSig(g){if(SIG.has(g.imgId))return SIG.get(g.imgId);const im=await load(g.img),W=24,H=34,c1=document.createElement('canvas');c1.width=192;c1.height=272;c1.getContext('2d').drawImage(im,0,0,192,272);
 const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');x.drawImage(c1,0,0,W,H);const d=x.getImageData(0,0,W,H).data,v=new Float32Array(W*H);let m=0;
 for(let k=0;k<W*H;k++){v[k]=255-(d[k*4]*.299+d[k*4+1]*.587+d[k*4+2]*.114);m+=v[k]}m/=W*H;let s=0;for(let k=0;k<v.length;k++){v[k]-=m;s+=v[k]*v[k]}s=Math.sqrt(s)||1;for(let k=0;k<v.length;k++)v[k]/=s;c1.width=0;SIG.set(g.imgId,v);return v}
const corr=(a,b)=>{let s=0;for(let k=0;k<a.length;k++)s+=a[k]*b[k];return s};
async function pgCheck(){const C=[...new Set(S.pages.filter(p=>!p.skip&&inCls(p)).map(clsOf))];let n=0,bad=0;
 for(const c of C){const e=expN(c),P=S.pages.filter(p=>!p.skip&&clsOf(p)===c);if(e<2)continue;const F=P.filter(p=>pgN(p)===e).slice(0,40);
  if(F.length<3){for(const p of P)ORD.delete(p);continue}/* 기준을 만들 학생이 3명 미만이면 점검하지 않음 */
  const R=[];for(let k=0;k<e;k++){const acc=new Float32Array(24*34);for(const p of F){const v=await pgSig(pgsOf(p)[k]);for(let t=0;t<v.length;t++)acc[t]+=v[t]}let s=0;for(const t of acc)s+=t*t;s=Math.sqrt(s)||1;R.push(acc.map(t=>t/s))}
  for(const p of P){if(stop)return;n++;if(n%10==0)msg(`쪽 순서 점검 중… ${n}명`);const G=pgsOf(p),o={bad:[],perm:null},best=[];
   for(const[k,g]of G.entries()){const v=await pgSig(g),cs=R.map(r=>corr(v,r));let j=cs.indexOf(Math.max(...cs));best.push(j);if(k<e&&j!==k&&cs[j]-cs[k]>.08)o.bad.push([k+1,j+1])}
   if(o.bad.length){bad++;if(G.length===e&&new Set(best).size===e)o.perm=best}ORD.set(p,o)}}
 msg(`쪽 순서 점검 완료 — 순서가 의심되는 학생 ${bad}명${bad?' (노란 표시)':''}. 쪽 모양만 비교한 추정이니 원본을 보고 판단하세요.`)}
function pgOpen(i){PGI=i??null;PGW=false;pgRender();if(!$('#pgd').open)$('#pgd').showModal();if(S.pages.some(p=>!p.skip&&inCls(p)&&pgN(p)>1)&&!busy)go(async()=>{await pgCheck();pgRender()})}
function pgRender(){const I=S.pages.map((p,i)=>i).filter(i=>{const p=S.pages[i];return(PGI==null?inCls(p):i===PGI)&&(PGW=='bk'?p.skip&&p.blank:!PGW||p.skip||pgIssues(i).length)});
 const nb=pgBad(),c=S.cur;
 $('#pgh').innerHTML=`${c?`<b>${esc(c)}</b>`:'<b>전체 학급</b>'} · 학생 ${S.pages.filter(p=>!p.skip&&inCls(p)).length}명 · 학생 한 명 ${S.pps>1?`<b>${S.pps}쪽</b>(3단계에서 정함)`:'쪽수: 학급에서 가장 많은 쪽수 기준'} · <span style="color:${nb?'#b45309':'#15803d'}">${nb?`⚠ 확인할 학생 ${nb}명`:'✔ 문제 없음'}</span>${NM.has()&&(NM.miss||[]).length?` · <span title="${esc(NM.missTxt())}" style="color:#b45309">👤 답안지 없는 명렬 학생 ${NM.miss.length}명(결시·자퇴?)</span>`:''}${NM.has()&&NM.lowN()?` · <span style="color:#b45309">👤 학생 미확인 ${NM.lowN()}명</span>`:''}${(()=>{const b=S.pages.filter(p=>p.skip&&p.blank&&inCls(p)).length;return b?` · 🧻 빈 쪽으로 제거 ${b}쪽 <label><input type="checkbox" ${PGW=='bk'?'checked':''} onchange="PGW=this.checked?'bk':false;pgRender()"> 빈 쪽만 보기</label>`:''})()}
  <span style="flex:1"></span>${PGI!=null?'<button class="btn ghost sm" onclick="pgOpen()">학급 전체 보기</button>':`<label><input type="checkbox" ${PGW===true?'checked':''} onchange="PGW=this.checked;pgRender()"> ⚠ 확인할 학생·제외 쪽만</label>`} ${PGI==null&&(rgOk()||rgNeed())?`<button class="btn ${rgNeed()?'':'ghost '}sm" onclick="appConfirm('올린 답안지를 학생 한 명 '+S.pps+'쪽씩 다시 묶을까요? 손으로 고친 묶음도 다시 묶이고, 묶음이 바뀐 학생은 채점 결과(직접 고친 점수 포함)를 비웁니다. 묶음이 그대로인 학생은 그대로 둡니다.').then(o=>o&&go(async()=>{await regroup(S.pps)}))" title="3단계에서 정한 쪽수(${S.pps}쪽)로 올린 순서대로 다시 묶습니다">↻ ${S.pps}쪽씩 다시 묶기</button> `:''}<button class="btn ghost sm" onclick="go(async()=>{SIG.clear();await pgCheck();pgRender()})" title="같은 쪽 번호끼리 모양을 비교해 순서가 바뀐 쪽을 찾습니다(AI 호출 없음)">🔍 쪽 순서 다시 점검</button>`;
 $('#pgb').innerHTML=I.map(i=>{const p=S.pages[i],G=pgsOf(p),W=pgIssues(i),o=ORD.get(p),bk=new Set((o?.bad||[]).map(x=>x[0]));
  if(p.skip&&p.blank)return`<div class="pgs sk bk"><div class="h"><img src="${p.img}" draggable="true" ondragstart="pgDs(event,${i},-1)" ondragend="pgDe()" style="height:120px;cursor:grab;border:1px solid var(--line2)" onclick="zoomPage(${i})" title="크게 보기 — 흐린 필기가 있는지 확인 · 빈 쪽이 아니면 학생 쪽 자리로 끌어다 놓기"><div style="display:grid;gap:2px"><b>🧻 빈 쪽으로 제거됨</b><small>${esc(clsOf(p))} · ${esc(p.file)} ${p.idx}쪽 · ${esc(BKWHY[p.blank.why]||'빈 쪽')} · 잉크 ${bkPct(p.blank.ink)}</small>${prevStu(i)>=0?`<small>앞 학생: ${esc(lab(prevStu(i)))}</small>`:''}</div><span style="flex:1"></span>${prevStu(i)>=0?`<button class="btn sm" onclick="pgAttach(${i})" title="빈 쪽이 아니면: 바로 앞 학생의 마지막 쪽으로 되돌립니다">↩ 복원 (앞 학생 끝에)</button>`:''}<button class="btn ghost sm" onclick="tg(${i});pgRender()" title="따로 한 학생으로 포함">포함(새 학생으로)</button></div></div>`;
  if(p.skip)return`<div class="pgs sk"><div class="h"><b>${esc(clsOf(p))} 제외 쪽</b><small>${esc(p.file)} ${p.idx}쪽</small><img src="${p.img}" draggable="true" ondragstart="pgDs(event,${i},-1)" ondragend="pgDe()" style="height:60px;cursor:grab" onclick="zoomPage(${i})" title="학생 쪽 자리로 끌어다 놓을 수 있음"><span style="flex:1"></span><button class="btn ghost sm" onclick="pgAttach(${i})" title="이 쪽을 바로 앞 학생의 마지막 쪽으로 붙입니다">⤴ 앞 학생 끝에 붙이기</button><button class="btn ghost sm" onclick="tg(${i});pgRender()">포함(새 학생으로)</button></div></div>`;
  return`<div class="pgs${W.length?' w':''}"><div class="h"><b>${esc(labN(i))}</b><small>${G.length}쪽</small>${W.map(w=>`<span class="pgw">⚠ ${esc(w)}</span>`).join('')}<span style="flex:1"></span>${pfOn()&&G.length<expN(clsOf(p))?`<button class="btn sm amb" onclick="go(()=>PF.fill(${i}))" title="쪽 모양으로 이 학생의 쪽 자리를 맞추고, 빠진 쪽을 📭 미제출로 채웁니다">📭 빠진 쪽 채우기</button>`:''}${o?.perm?`<button class="btn sm amb" onclick="pgPerm(${i})" title="쪽 모양이 가장 비슷한 순서로 바꿉니다">↕ 추천 순서로 바꾸기</button>`:''}${prevStu(i)>=0?`<button class="btn ghost sm" onclick="pgMerge(${i})" title="이 학생의 쪽을 모두 앞 학생 뒤에 붙입니다(한 학생이 둘로 나뉜 경우)">🔗 앞 학생과 합치기</button>`:''}<button class="btn ghost sm" onclick="tg(${i});pgRender()">🚫 제외</button></div>
   <div class="pgl" ondragover="pgDo(event)" ondragleave="pgDl(event)" ondrop="pgDrop(event,${i},${G.length})">${G.map((g,k)=>`<div class="pgi${bk.has(k+1)?' bad':''}${g.absent?' abs':''}" draggable="true" ondragstart="pgDs(event,${i},${k})" ondragend="pgDe()" ondragover="pgDo(event)" ondragleave="pgDl(event)" ondrop="pgDrop(event,${i},${k})"><img src="${g.img}" draggable="false" onclick="zoomPage(${i},${k})" title="크게 보기 · 끌어서 다른 자리나 다른 학생으로 옮기기"><span><b>${k+1}쪽</b> <small>${g.absent?(p.absMode==='wait'?'⏳ 결시·재응시':'📭 미제출'):`${esc(g.file)} ${g.idx}쪽`}</small></span><span class="bb">${pfOn()&&!g.absent?`<button onclick="go(()=>PF.absMark(${i},${k}))" title="학생이 이 쪽을 내지 않았으면(다른 학생 쪽 등): 📭 미제출로 바꿈">📭</button>`:''}${k?`<button onclick="pgMove(${i},${k},-1)" title="앞으로">◀</button>`:''}${k<G.length-1?`<button onclick="pgMove(${i},${k},1)" title="뒤로">▶</button>`:''}${!k&&prevStu(i)>=0?`<button onclick="pgToPrev(${i})" title="이 쪽을 앞 학생의 마지막 쪽으로 옮김">⤴ 앞 학생</button>`:''}${k==G.length-1&&nextStu(i)>=0?`<button onclick="pgToNext(${i})" title="이 쪽을 다음 학생의 첫 쪽으로 옮김">⤵ 다음 학생</button>`:''}${k?`<button onclick="pgSplit(${i},${k})" title="이 쪽부터 새 학생으로 나눔">✂ 여기서 나누기</button>`:''}${G.length>1?`<button onclick="pgDel(${i},${k})" title="이 쪽을 지웁니다" style="color:var(--red)">🗑</button>`:''}</span></div>`).join('')}</div></div>`}).join('')||'<p>표시할 답안지가 없습니다.</p>'}
const prevStu=i=>{const c=clsOf(S.pages[i]);for(let j=i-1;j>=0;j--){const p=S.pages[j];if(clsOf(p)!==c)continue;if(!p.skip)return j}return-1};
const nextStu=i=>{const c=clsOf(S.pages[i]);for(let j=i+1;j<S.pages.length;j++){const p=S.pages[j];if(clsOf(p)!==c)continue;if(!p.skip)return j}return-1};
const hasWork=p=>Object.values(p.res||{}).some(r=>r.text||r.rv||r.tok||r.idk);
/* ===== v38.1 학생 한 명 쪽수를 바꾸면 이미 올린 답안지를 새 쪽수로 다시 묶기 =====
   (예전에는 S.pps만 바뀌고 묶음은 그대로라 '쪽이 많음 (5/3쪽)' 경고가 학생마다 뜸)
   수행평가는 활동지 양식의 쪽 자리(S.sheet)도 같은 수로 맞춤: 줄이면 채점에 쓰는 쪽을 먼저 남김.
   쪽이 그대로인 학생(채점에 쓰는 쪽의 그림이 같은 자리)은 채점 결과를 그대로 두고, 바뀐 학생만 결과를 비움.
   📭 미제출 자리 그림은 다시 묶을 때 버리고 새 자리 맞춤으로 다시 만듦. 제외한 쪽(빈 쪽 등)은 그대로 둠. */
function sheetResize(P){const sh=S.sheet;if(!sh||!(P>=1))return null;const n=Math.max(sh.pps||0,sh.n||0,(sh.th||[]).length);
 if(P===sh.pps||P>=n){sh.pps=P;return[...Array(Math.min(P,n)).keys()]}
 const all=[...Array(n).keys()],U=sh.use||[],keep=[...all.filter(k=>U.includes(k+1)),...all.filter(k=>!U.includes(k+1))].slice(0,P).sort((a,b)=>a-b),nw=k=>keep.indexOf(k-1)+1;
 sh.use=U.filter(k=>nw(k)>0).map(nw);if(!sh.use.length)sh.use=[1];
 sh.masks=(sh.masks||[]).filter(m=>nw(m.pg)>0).map(m=>({...m,pg:nw(m.pg)}));
 if(sh.th)sh.th=keep.map(k=>sh.th[k]).filter(Boolean);sh.n=Math.min(sh.n||P,P);sh.pps=P;sh.at=Date.now();PF.autoTpl();return keep}
const rgOk=()=>(S.grp||'seq')=='seq'&&S.pps>1,rgNeed=()=>(S.grp||'seq')=='seq'&&(S.pps??1)>=1&&S.pages.some(p=>!p.skip&&pgN(p)!==(S.pps||1));
async function regroup(N){if(!(N>=1))return;const MCH=pfOn()&&S.sheet?.auto&&N>=2?await PF.reTpl(N):false;const keep=pfOn()?sheetResize(N):null,same=!keep||keep.every((k,j)=>k===j);
 const U=pfOn()?S.sheet.use:[...Array(N).keys()].map(k=>k+1);
 const st=new Map(),first=new Map(),out=[];let nOld=0;
 /* v42: 순서 = 올린 파일 순서·파일 안 쪽 번호(예전 묶음이 섞였어도 학생 순서가 스캔 순서대로) */
 const FO=new Map();S.pages.forEach(p=>{for(const g of pgsOf(p))if(!g.absent&&!FO.has(g.file))FO.set(g.file,FO.size)});const OK=(g,o)=>FO.has(g.file)?FO.get(g.file)*1e4+(g.idx||0)+(g.n>1?0:o/1e3):o*1e4;
 const PFN=pfOn()&&N>=2,WB=PFN&&(S.sheet.th||[]).length>=N;/* 빈 쪽은 모든 자리에 양식 그림이 있을 때만 다시 넣음(그림 없는 새 자리는 다른 학생 쪽을 끌어올 수 있음) */
 S.pages.forEach((p,i)=>{if(p.skip&&p.blank&&WB&&!p.more){const g=pgRec(p),c=clsOf(p),key=c+'\u0001'+(g.n>1?g.file:'');if(!st.has(key))st.set(key,[]);st.get(key).push({rec:g,cls:c,o:OK(g,i),ink:p.blank.ink,wb:p});return}/* 빈 쪽으로 뺀 쪽도 다시 자리 맞춤에 넣음(빈 뒷면 자리가 생기면 들어가고, 아니면 다시 빠짐) */
  if(p.skip){out.push({o:OK(pgRec(p),i),p});return}nOld++;const L=pgsOf(p).map(pgRec);first.set(L.find(g=>!g.absent)?.imgId,{p,L});
  L.forEach((g,k)=>{if(g.absent)return;const c=clsOf(p),key=c+'\u0001'+(g.n>1?g.file:'');if(!st.has(key))st.set(key,[]);st.get(key).push({rec:g,cls:c,o:OK(g,i+k/100)})})});
 let BK=0,XTR=0,ALF=0,chg=0,abs=0;const add=(L,cls,o)=>{const f=L.find(g=>!g.absent),old=first.get(f?.imgId);
  if(old&&same&&(pfOn()||old.L.length===L.length)&&U.every(u=>{const a=old.L[u-1],b=L[u-1];return a&&b&&(a.absent?b.absent:a.imgId===b.imgId)})){setPgs(old.p,L);ORD.delete(old.p);out.push({o,p:old.p});return}
  const p={cls,skip:false,layout:null,res:{},grp:1};setPgs(p,L);if(old&&old.L[0]?.imgId===L[0]?.imgId){for(const k of['stu','hd','cls','pid'])if(old.p[k]!==undefined)p[k]=old.p[k]}
  chg++;out.push({o,p})};
 for(const A of st.values()){A.sort((a,b)=>(a.rec.n>1?a.rec.idx-b.rec.idx:0)||a.o-b.o);
  if(PFN){const R=await PF.align(A,'seq',N);
   if(R){const bt=PF.blankT(A.map(a=>a.ink));for(const it of R.drops){const bl=(it.ink??1)<bt;if(bl)BK++;else XTR++;out.push({o:it.o,p:{...it.rec,cls:it.cls,skip:true,layout:null,res:{},grp:1,...(bl?{blank:{ink:it.ink,why:'back'}}:{})}})}
    for(const g of R.G){const f=g.find(Boolean),L=[];for(let k=0;k<N;k++){if(g[k])L.push(g[k].rec);else{L.push(await PF.absRec(f.rec.w,f.rec.h,k+1));abs++}}add(L,f.cls,Math.min(...g.filter(Boolean).map(x=>x.o)))}continue}
   ALF++;/* 쪽 모양으로 못 맞추면: 빈 쪽을 빼야 N쪽씩 딱 나뉠 때만 빈 쪽을 빼고 N쪽씩 */
   for(const it of A.filter(x=>x.wb)){A.splice(A.indexOf(it),1);out.push({o:it.o,p:it.wb})}/* 원래 빈 쪽으로 뺀 쪽은 그대로 뺌 */
   if(A.length%N){const bt=PF.blankT(A.map(a=>a.ink)),B=A.filter(a=>(a.ink??1)<bt);if(B.length&&(A.length-B.length)%N===0){for(const it of B){A.splice(A.indexOf(it),1);BK++;out.push({o:it.o,p:{...it.rec,cls:it.cls,skip:true,layout:null,res:{},grp:1,blank:{ink:it.ink,why:'back'}}})}}}}
  for(let k=0;k<A.length;k+=N){const g=A.slice(k,k+N);add(g.map(x=>x.rec),g[0].cls,g[0].o)}}
 out.sort((a,b)=>a.o-b.o);S.pages=out.map(x=>x.p);ORD=new WeakMap();SIG.clear();if(PFN)PF.reMark();
 if(pfOn())await PF.askMasks();
 const P=S.pages.filter(p=>!p.skip);let n=0;for(const p of P){if(!p.res||Object.keys(p.res).length)continue;if(layout(p)){msg(`다시 묶은 학생 답안 캡처 중… ${++n}명`);await crop(p)}}
 /* v42.1: 다시 묶은 뒤 학번·이름 다시 읽고 명렬과 대조(1쪽 가림 칸이 바뀌었으면 모두 다시 읽음 · 이 기기 안에서, AI 없음) */
 await NM.ensure();if(NM.has())await NM.run(MCH);
 const ok=await save();if(ok)gcImgs();render();if($('#pgd').open)pgRender();
 const odd=P.filter(p=>pgN(p)!==N).length;
 msg(`학생 한 명 ${N}쪽으로 다시 묶었습니다: 학생 ${nOld}명 → ${P.length}명${chg?` · 묶음이 바뀐 학생 ${chg}명(채점 결과를 비움 — 다시 채점하세요)`:' · 채점 결과는 그대로'}${abs?` · 📭 빈 자리 ${abs}쪽`:''}${BK?` · 빈 뒷면 ${BK}쪽 뺌`:''}${XTR?` · ⚠ 자리를 못 찾은 쪽 ${XTR}쪽(제외 쪽으로 둠)`:''}${ALF?` · ⚠ 쪽 모양이 잘 구별되지 않아 올린 순서대로 ${N}쪽씩 묶음`:''}${odd?` · ⚠ 쪽수가 다른 학생 ${odd}명`:''}. 📑 쪽 묶음 확인에서 확인하세요.`);
 return{chg,odd}}
/* 3단계 '학생 한 명 답안지'를 바꿀 때: 이미 올린 답안지가 있으면 다시 묶을지 묻고 다시 묶음 */
async function ppsSet(v){const old=S.pps??1;S.pps=v;if(v<2&&(S.grp||'seq')=='seq')S.grp='seq';
 if(v!==old&&v>=1&&rgNeed()){const n=S.pages.filter(p=>!p.skip).length,w=S.pages.some(p=>!p.skip&&hasWork(p));
  if(await appConfirm(`이미 올린 답안지(학생 ${n}명)를 학생 한 명 ${v}쪽으로 다시 묶을까요?\n\n· 올린 순서(파일·쪽 번호)대로 다시 묶습니다${pfOn()?'. 수행평가는 쪽 모양으로 자리를 맞추고 빈 뒷면은 뺍니다':''}.\n· 📑 쪽 묶음 확인에서 손으로 고친 묶음도 다시 묶입니다.${w?'\n· 채점에 쓰는 쪽이 그대로인 학생은 채점 결과를 그대로 두고, 묶음이 바뀐 학생만 결과를 비웁니다.':''}\n\n[취소]를 누르면 쪽수만 바꾸고 묶음은 그대로 둡니다(나중에 📑 쪽 묶음 확인의 "다시 묶기"로 할 수 있음).`))return go(async()=>{await regroup(v)})}
 if(pfOn()&&v>=1&&!S.pages.some(p=>!p.skip))sheetResize(v);save();render()}/* 취소했으면 양식 자리는 그대로(다시 묶을 때 맞춤) */
/* 쪽이 바뀐 학생: 캡처를 다시 자르고, 이미 전사했던 답은 '영역 바뀜'(다시 전사 대상)으로 */
function pgDirty(P,note){for(const p of P){ORD.delete(p);p.grp=1;for(const r of Object.values(p.res||{}))if(r.key)r.key='~'+r.key}
 go(async()=>{await PF.askMasks();/* 자리가 바뀐 쪽은 이름 가림을 다시 확인 */for(const p of P)if(S.pages.includes(p)&&!p.skip&&layout(p))await crop(p);const ok=await save();if(ok)gcImgs();pgRender();msg((note||'쪽 묶음을 고쳤습니다.')+layApplied())})}
function pgMove(i,k,d){const p=S.pages[i],L=pgsOf(p).map(pgRec),j=k+d;if(j<0||j>=L.length)return;[L[k],L[j]]=[L[j],L[k]];setPgs(p,L);pgDirty([p],`${lab(i)}: ${k+1}쪽 ↔ ${j+1}쪽 순서를 바꿨습니다.`)}
/* v42 끌어다 놓기: 쪽 그림을 같은 학생의 다른 자리나 다른 학생에게. 📭 자리 위에 놓으면 그 자리를 채우고, 수행평가에서 쪽을 빼 간 자리는 📭로 남겨 뒤 쪽이 밀리지 않게.
   제외 쪽(빈 쪽으로 제거됨 등)도 학생 쪽 자리로 끌어올 수 있음 */
let PGD=null;
function pgDs(e,i,k){PGD={p:S.pages[i],k};e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',i+':'+k)}catch{}e.currentTarget.classList?.add('drag')}
function pgDe(){PGD=null;document.querySelectorAll('#pgb .drag,#pgb .dropL,#pgb .dropR,#pgb .dropOn,#pgb .dropEnd').forEach(x=>x.classList.remove('drag','dropL','dropR','dropOn','dropEnd'))}
function pgSide(e){const t=e.currentTarget;if(!t.classList.contains('pgi'))return'end';if(t.classList.contains('abs'))return'on';const r=t.getBoundingClientRect();return e.clientX<r.left+r.width/2?'L':'R'}
function pgDo(e){if(!PGD)return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';const t=e.currentTarget,sd=pgSide(e);
 document.querySelectorAll('#pgb .dropL,#pgb .dropR,#pgb .dropOn,#pgb .dropEnd').forEach(x=>{if(x!==t)x.classList.remove('dropL','dropR','dropOn','dropEnd')});t.classList.remove('dropL','dropR','dropOn','dropEnd');t.classList.add(sd=='end'?'dropEnd':'drop'+sd)}
function pgDl(e){e.currentTarget.classList.remove('dropL','dropR','dropOn','dropEnd')}
function pgDrop(e,ti,tk){if(!PGD)return;e.preventDefault();e.stopPropagation();const sd=pgSide(e),d=PGD;pgDe();go(()=>pgDnd(d.p,d.k,S.pages[ti],sd=='R'?tk+1:tk,sd=='on'))}
async function pgDnd(sp,sk,tp,tk,onto){const si=S.pages.indexOf(sp),ti=S.pages.indexOf(tp);if(si<0||ti<0)return;
 const PFX=pfOn()&&(S.pps||1)>=2;
 if(sk<0){/* 제외 쪽을 학생에게 */const x=pgRec(sp),L=pgsOf(tp).map(pgRec);if(onto&&L[tk]?.absent)L[tk]=x;else L.splice(tk,0,x);setPgs(tp,L);if(pfOn()&&!PF.absOf(tp).length){delete tp.absMode;delete tp.absRe}S.pages.splice(si,1);return pgDirty([tp],`${sp.file} ${sp.idx}쪽을 ${lab(S.pages.indexOf(tp))}의 ${Math.min(tk,L.length-1)+1}쪽 자리에 넣었습니다.`)}
 if(sp===tp){const L=pgsOf(sp).map(pgRec);if(onto){if(tk===sk)return;[L[sk],L[tk]]=[L[tk],L[sk]]}else{if(tk===sk||tk===sk+1)return;const[x]=L.splice(sk,1);L.splice(tk>sk?tk-1:tk,0,x)}setPgs(sp,L);return pgDirty([sp],`${lab(si)}: 쪽 자리를 옮겼습니다.`)}
 const A=pgsOf(sp).map(pgRec),B=pgsOf(tp).map(pgRec),x=A[sk];if(x.absent&&!onto)return msg('📭 자리는 옮기지 않습니다. 쪽 그림을 그 자리 위에 놓으세요.');
 if(PFX&&!x.absent)A[sk]=await PF.absRec(x.w,x.h,sk+1);else A.splice(sk,1);
 if(onto&&B[tk]?.absent)B[tk]=x;else B.splice(tk,0,x);
 const gone=!A.some(g=>!g.absent);if(gone&&hasWork(sp)&&!await appConfirm(`${lab(si)}에 남는 쪽이 없어 학생 칸이 없어지고 전사·점수도 지워집니다. 옮길까요?`))return;
 setPgs(tp,B);if(pfOn()&&!PF.absOf(tp).length){delete tp.absMode;delete tp.absRe}if(gone){S.pages.splice(S.pages.indexOf(sp),1);return pgDirty([tp],`쪽을 ${lab(S.pages.indexOf(tp))}(으)로 옮겼습니다(빈 학생 칸은 지움).`)}
 setPgs(sp,A);pgDirty([sp,tp],`${lab(si)}의 ${sk+1}쪽을 ${lab(ti)}의 ${Math.min(tk,B.length-1)+1}쪽 자리로 옮겼습니다.`)}
function pgPerm(i){const p=S.pages[i],o=ORD.get(p);if(!o?.perm)return;const G=pgsOf(p).map(pgRec),L=[];o.perm.forEach((j,k)=>L[j]=G[k]);setPgs(p,L);pgDirty([p],`${lab(i)}: 추천 순서로 바꿨습니다.`)}
async function pgToPrev(i){const p=S.pages[i],j=prevStu(i);if(j<0)return;const q=S.pages[j],L=pgsOf(p).map(pgRec),x=L.shift();
 if(!L.length&&hasWork(p)&&!await appConfirm(`${lab(i)}은(는) 쪽이 하나뿐이라 옮기면 학생 칸이 없어지고 전사·점수도 지워집니다. 옮길까요?`))return;
 setPgs(q,[...pgsOf(q).map(pgRec),x]);if(L.length){setPgs(p,L);pgDirty([q,p],'첫 쪽을 앞 학생으로 옮겼습니다.')}else{S.pages.splice(i,1);pgDirty([q],'쪽을 앞 학생으로 옮겼습니다(빈 학생 칸은 지움).')}}
async function pgToNext(i){const p=S.pages[i],j=nextStu(i);if(j<0)return;const q=S.pages[j],L=pgsOf(p).map(pgRec),x=L.pop();
 if(!L.length&&hasWork(p)&&!await appConfirm(`${lab(i)}은(는) 쪽이 하나뿐이라 옮기면 학생 칸이 없어지고 전사·점수도 지워집니다. 옮길까요?`))return;
 setPgs(q,[x,...pgsOf(q).map(pgRec)]);if(L.length){setPgs(p,L);pgDirty([p,q],'마지막 쪽을 다음 학생으로 옮겼습니다.')}else{S.pages.splice(i,1);pgDirty([q],'쪽을 다음 학생으로 옮겼습니다(빈 학생 칸은 지움).')}}
function pgSplit(i,k){const p=S.pages[i],L=pgsOf(p).map(pgRec),n={cls:p.cls||clsOf(p),skip:false,layout:null,res:{},grp:1};setPgs(n,L.slice(k));setPgs(p,L.slice(0,k));S.pages.splice(i+1,0,n);pgDirty([p,n],`${lab(i)}의 ${k+1}쪽부터 새 학생으로 나눴습니다.`)}
async function pgMerge(i){const p=S.pages[i],j=prevStu(i);if(j<0)return;const q=S.pages[j];
 if(!await appConfirm(`${lab(i)}의 ${pgN(p)}쪽을 ${lab(j)} 뒤에 붙여 한 학생으로 합칠까요?${hasWork(p)?`\n⚠ ${lab(i)}의 전사·점수는 지워집니다.`:''}`))return;setPgs(q,[...pgsOf(q).map(pgRec),...pgsOf(p).map(pgRec)]);S.pages.splice(i,1);pgDirty([q],'두 학생을 합쳤습니다.')}
async function pgDel(i,k){const p=S.pages[i];if(!await appConfirm(`${lab(i)}의 ${k+1}쪽을 지울까요? (되돌릴 수 없습니다. 다른 학생 쪽이면 지우지 말고 ⤴⤵로 옮기세요)`))return;const L=pgsOf(p).map(pgRec);L.splice(k,1);setPgs(p,L);pgDirty([p],`${k+1}쪽을 지웠습니다.`)}
function pgAttach(i){const j=prevStu(i);if(j<0)return void appAlert('앞에 붙일 학생이 없습니다.');const p=S.pages[i],q=S.pages[j];setPgs(q,[...pgsOf(q).map(pgRec),pgRec(p)]);S.pages.splice(i,1);pgDirty([q],'제외 쪽을 앞 학생에 붙였습니다.')}

/* 영역: 장별 지정(AI·직접) > 공통 템플릿 */
const layout=p=>p.layout||(Object.keys(S.tpl||{}).length?S.tpl:null);
async function detectImg(u,pg){
 const im=await load(u),c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0);x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height*blindFor(pg||1)/100);PF.paintCtx(x,c.width,c.height,pg||1,u);/* 가린 뒤 data URL로 전송 */
 const d=await llm([{type:'text',text:`답안지 이미지에서 각 문항의 학생 손글씨 답안이 쓰인 영역(칸 전체, 문항번호·배점 인쇄 부분 제외)을 찾으세요. 양식은 매번 다를 수 있습니다. 문항: ${S.qs.map(q=>q.id).join(', ')}.${pg?` 이 이미지는 학생 답안지의 ${pg}쪽입니다. 이 쪽에 답안 칸이 없는 문항은 빼세요.`:''} JSON만: {"boxes":{"문항번호":[ymin,xmin,ymax,xmax]}} 좌표는 이미지 전체를 0~1000으로 정규화.`},img(c.toDataURL('image/jpeg',.8))]);
 const L={};for(const q of S.qs){const a=d.boxes?.[q.id];if(a?.length!=4)continue;let [y1,x1,y2,x2]=a.map(Number);
  if(Math.max(y1,x1,y2,x2)>1000){y1/=c.height;y2/=c.height;x1/=c.width;x2/=c.width}else{y1/=1000;y2/=1000;x1/=1000;x2/=1000}
  y1=Math.max(y1,blindFor(pg||1)/100);if(y2>y1&&x2>x1)L[q.id]=[x1,y1,x2-x1,y2-y1]}
 return L}
async function ensureLayout(i,force){const p=S.pages[i];
 if(pfOn()&&!PF.ready(p)&&!await PF.askMasks())throw Object.assign(new Error(PF.NOASK),{fatal:true});/* 이름 가림을 확인하지 않은 쪽은 AI 로 보내기 전에 꼭 물음(23-mask-pages.js) */
 if(!force&&pfOn()&&layout(p))return;/* v25 수행평가: 활동지 양식 영역(쪽 전체)을 그대로 — AI 영역 인식으로 쪽 이미지를 보내지 않음 */
 if(!force&&(p.layout||($('#mode').value=='tpl'&&layout(p))))return;
 const ref=!force&&!chk('per')&&S.pages.find(x=>x!==p&&x.layout&&x.lsrc=='ai');
 msg(`${lab(i)} 답안 영역 ${ref?'복사':'AI 인식'} 중…`);if(ref)p.layout=clone(ref.layout);else if(pgN(p)>1){const A={};for(const[k,g]of pgsOf(p).entries()){msg(`${lab(i)} ${k+1}/${pgN(p)}쪽 답안 영역 AI 인식 중…`);const L=await detectImg(g.img,k+1);for(const[id,b]of Object.entries(L))(A[id]=A[id]||[]).push({x:b[0],y:b[1],w:b[2],h:b[3],pg:k+1})}p.layout=Object.fromEntries(Object.entries(A).map(([id,G])=>[id,unseg(G)]))}else p.layout=await detectImg(p.img);p.lsrc='ai';
 if(!Object.keys(p.layout).length){p.layout=null;throw new Error(`${lab(i)}에서 답안 영역을 찾지 못했습니다. ③ 답안 영역 편집에서 직접 지정하세요.`)}}
/* 영역이 바뀐 문항만 다시 잘라내고, 이미 판독한 답안이면 '영역 바뀜'으로 표시 */
async function crop(p){const L=layout(p);if(!L)return;if(pfOn()&&!PF.ready(p)){for(const r of Object.values(p.res))if(r.key?.[0]==='~'&&KG.done(r))r.areaChanged=true;return}/* 이름 가림을 확인하기 전에는 자르지 않음 */const PG=pgsOf(p),ys=num('ys')/100,bl=num('blind')/100,IM={},getIm=async k=>IM[k]||(IM[k]=PF.paint(await load(PG[k-1].img),k,PF.serial(p),PG[k-1]));/* v25 수행평가: 활동지 가림 칸을 흰색으로 */
 for(const q of S.qs){const b=L[q.id],r=p.res[q.id]=p.res[q.id]||{};
  if(!b){if(r.crop){r.crop=null;r.cropId=null;r.key=''}delete r.miss;continue}
  const G=segs(b),multi=PG.length>1||G.some(s=>s.pg>1)||G.length>1,miss=[...new Set(G.filter(s=>!PG[s.pg-1]?.img).map(s=>s.pg))];
  /* 예전 1쪽 상자의 key는 예전과 똑같이(다시 전사 표시가 생기지 않게), 여러 쪽이면 쪽 이미지 id도 넣어 쪽을 바꾸면 다시 자름 */
  const key=(b.length==4?b.map(v=>(+v).toFixed(4)).join(',')+'|'+ys+'|'+bl:G.map(s=>[s.x,s.y,s.w,s.h].map(v=>v.toFixed(4)).join(',')+'@'+s.pg+':'+blindFor(s.pg)).join(';')+'|'+ys)+(multi?'#'+G.map(s=>PG[s.pg-1]?.imgId||'-').join(','):'')+(PF.sig(p)?'|M'+PF.sig(p):'');if(KG.hold(p,q,r,key))continue;/* 가림·채점할 쪽만 달라졌으면 앞에 자른 그대로 */
  if(miss.length){if(r.key&&(r.text||r.rv||r.ocr))r.areaChanged=true;r.key='';r.miss=miss;if(r.crop?.startsWith('blob:'))URL.revokeObjectURL(r.crop);r.crop=null;r.cropId=null;continue}/* 이 학생 답안지에 그 쪽이 없음 → 쪽 묶음 확인에 표시 */
  delete r.miss;if(r.key===key&&r.crop)continue;
  if(r.key&&r.key[0]!=='='&&(r.text||r.rv||r.ocr))r.areaChanged=true;/* '=' : 가림만 고쳐 그림만 다시(글·점수 그대로) */r.key=key;
  const parts=[];for(const s of G){const im=await getIm(s.pg);let y=s.y+ys;const y2=Math.min(1,y+s.h);y=Math.max(y,blindFor(s.pg)/100,0);const h=y2-y;if(h<=.005||s.w<=.005)continue;
   parts.push({im,pg:s.pg,sx:s.x*im.width,sy:y*im.height,sw:Math.round(s.w*im.width),sh:Math.round(h*im.height)})}
  if(!parts.length){r.crop=null;r.cropId=null;continue}
  const W=Math.max(...parts.map(a=>a.sw)),gap=parts.length>1?Math.max(8,Math.round(W*.015)):0,H=parts.reduce((a,x)=>a+x.sh,0)+gap*(parts.length-1);
  const c=document.createElement('canvas');c.width=W;c.height=H;const cx=c.getContext('2d');if(parts.length>1){cx.fillStyle='#fff';cx.fillRect(0,0,W,H)}let oy=0;
  for(const a of parts){cx.drawImage(a.im,a.sx,a.sy,a.sw,a.sh,0,oy,a.sw,a.sh);oy+=a.sh+gap}if(parts.length>1){r.parts=parts.map(a=>a.sh);r.pgs=parts.map(a=>a.pg);r.gap=gap}else{delete r.parts;delete r.pgs;delete r.gap}/* 여러 쪽에 걸친 답은 위에서부터 이어 붙여 한 장으로 */
  const nb=await storeBlob(await toBlob(c),r.cropId);c.width=0;if(r.crop?.startsWith('blob:'))URL.revokeObjectURL(r.crop);r.crop=nb.url;r.cropId=nb.id}}
/* 가림·영역이 바뀌면 이미 올린 답안도 다시 자름. recropRun 은 이미 도는 작업(go) 안에서 부르고, 밖에서는 recropAll(다른 작업 중이면 끝난 뒤 저절로) */
let RECROP=false;
async function recropRun(){const P=S.pages.filter(p=>!p.skip&&layout(p));for(const [n,p] of P.entries()){setProg(n+1,P.length);await crop(p)}setProg(0,0);await save();
 return S.pages.reduce((s,p)=>s+Object.values(p.res).filter(r=>r.areaChanged).length,0)}
function recropAll(){if(busy){RECROP=true;msg('지금 작업이 끝나면 답안 영역을 다시 자릅니다.');return}RECROP=false;go(async()=>{const c=await recropRun();msg('캡처 영역을 다시 잘랐습니다.'+(c?` 영역이 바뀐 답안 ${c}건은 ④ 실행 시 다시 전사합니다.`:''))})}

/* 채점 */
const CMT='요소별 판정(예: ①○ ②× ③○)과 감점 근거 한 줄';
const MATHRULE='수식 채점: 형태가 달라도 수학적으로 같으면 인정합니다(예: 2(x+2)와 2x+4). 단위·유효숫자·부호는 채점 기준대로 확인하세요. 풀이 과정(식 세우기→대입→계산→답)을 단계별로 판정하고, 앞 단계 실수를 이어 쓴 뒤 단계의 인정 여부는 채점 기준을 따르되 기준에 없으면 amb를 true로 하세요. comment에는 LaTeX 기호 대신 말로 쓰세요.\n';
const FIGRULE='그림 채점: 그림·그래프·도식은 이미지를 직접 보고 요소(방향, 축, 라벨, 모양, 눈금)를 채점 기준과 비교하세요. 전사본의 [그림: …] 설명은 참고용입니다. comment에는 LaTeX 기호 대신 말로 쓰세요.\n';
const AMBRULE='모호 판단: 채점 기준만으로 점수를 확정하기 어려우면 amb를 true로 하세요(인정 여부가 갈리는 표현, 기준에 없는 다른 답, 요소를 일부만 언급, 알아볼 수 없는 글자 때문에 뜻이 갈림 등). 기준대로 확실히 판정되면 false.\n';
const AMBJSON=',"amb":true 또는 false,"ambWhy":"모호하면 어느 요소가 왜 애매한지 한 줄, 아니면 빈 문자열","ambTag":"모호하면 쟁점 태그, 아니면 빈 문자열","ambQ":"모호하면 판단이 갈리는 학생 답 부분을 전사에서 그대로 짧게 인용(30자 이내), 아니면 빈 문자열"';
/* 모호 태그: 같은 쟁점은 같은 태그로 묶이도록 기존 태그를 알려 주고, 태그별 교사 판정 규칙(q.rules)을 채점에 적용.
   규칙은 채점기준(rv)과 따로 두어, 규칙을 바꿔도 그 태그가 붙은 답안만 다시 채점하면 됨 */
/* 요소별 점수: AI가 모범답안 득점 요소마다 {no,max,got,why}를 주고, 교사가 요소별로 고치면 총점을 다시 계산 */
const ELEMRULE='요소별 점수: 득점 요소(①② 등)마다 elems에 하나씩. max=요소 배점, got=득점(0.5단위), got 합=score(감점식이면 감점을 해당 요소 got에 반영), why는 25자 이내{WHY}. ※로 시작하는 줄은 공통 규칙(elems에 넣지 않음). 판정 순서(기준에 따로 없으면): 그 요소에 오개념이 있으면 0점 → 모범·유사답안 표현이면 만점 → 부분정답이면 부분점수.\n';
const ELEMJSON=',"elems":[{"no":"①","max":요소 배점,"got":득점,"why":"근거 25자 이내{WHYJ}","q":"감점이면 감점 근거가 된 학생 답 부분을 전사에서 그대로 인용(20자 이내), 만점이거나 쓴 내용이 없으면 빈 문자열"}]';
/* 출력 토큰 절약: 만점 요소는 근거를 쓰지 않게(설정 '만점 요소 근거 생략', 기본 켬) — 감점 요소의 근거는 그대로 */
const shortWhy=()=>{try{return $('#shortWhy').checked}catch{return true}};
const elemRule=()=>ELEMRULE.replace('{WHY}',shortWhy()?'(만점 요소는 빈 문자열 — 감점된 요소만 근거)':'');
const elemJson=q=>q&&isRub(q)?',"elems":[{"no":"[1]","lv":"고른 수준 이름","max":요소 최고 점수,"got":그 수준 점수,"why":"근거 40자 이내","q":"최고 수준이 아니면 그 판단의 근거가 된 학생 답 부분을 전사에서 그대로 인용(20자 이내), 최고 수준이거나 쓴 내용이 없으면 빈 문자열"}]':ELEMJSON.replace('{WHYJ}',shortWhy()?', 만점이면 빈 문자열':'');
/* 추론(생각) 토큰 줄이기: 채점 호출에만 reasoning_effort 지정(설정). 서버가 거부하면(HTTP 400) 이후 지정 없이 보냄 */
const NORZ={};const rzVal=()=>{try{return $('#rzEff').value}catch{return''}};
/* 의견 줄: 요소별 판정에서 자동 생성(출력 토큰 절약) */
const elemSum=E=>E.map(e=>`${e.no}${e.max&&e.got>=e.max?'○':e.got>0?'△':'×'}(${e.got})`).join(' ')+((E.find(e=>e.got<e.max)||{}).why?' — '+E.find(e=>e.got<e.max).why:'');
const half=v=>Math.round(v*2)/2;
function normElems(a,q){if(!Array.isArray(a))return null;const E=a.filter(e=>e&&typeof e=='object').map((e,k)=>({no:String(e.no??e.id??(k+1)).trim().slice(0,6),max:Math.max(0,+e.max||0),got:Math.max(0,half(+e.got||0)),why:String(e.why??e.reason??'').slice(0,120),...(e.lv!=null?{lv:String(e.lv).trim().slice(0,20)}:{}),...(String(e.q??'').trim()?{q:String(e.q).trim().slice(0,60)}:{})})).map(e=>({...e,got:e.max?Math.min(e.got,e.max):e.got}));return E.length?E:null}
/* 교사 수정 사례: 이후 채점 지시문에 최근 사례를 넣어 같은 판단을 따르게 함(채점기준 rv와는 별개) */
function learnTxt(q){const L=(q.learn||[]).slice(-8);if(!L.length)return'';
 return'교사 수정 사례(같은 상황이면 교사 판단과 사유를 따르세요):\n'+L.map(c=>`- 답안 "${String(c.text).replace(/\s+/g,' ').slice(0,120)}" ${c.no}: AI ${c.ai}점 → 교사 ${c.t}점 (배점 ${c.max})${c.why?' / AI 근거: '+String(c.why).slice(0,60):''}${c.note?' / 교사 사유: '+String(c.note).slice(0,100):''}`).join('\n')+'\n'}
const normTag=t=>String(t||'').replace(/^#+/,'').replace(/\s+/g,' ').trim().slice(0,30);
function tagsOf(qid){const M=new Map();for(const p of S.pages){if(p.skip)continue;const r=p.res[qid];if(!r)continue;for(const t of r.tags||[]){const o=M.get(t)||{n:0,open:0};o.n++;if(r.amb&&!r.checked&&r.ambTag===t)o.open++;M.set(t,o)}}return M}
function tagRule(q){const R=Object.entries(q.rules||{}).filter(([t,v])=>String(v||'').trim()),T=[...tagsOf(q.id)].sort((a,b)=>b[1].n-a[1].n).slice(0,15).map(x=>x[0]);/* 토큰 절약: 자주 쓰인 15개 */
 return(R.length?'교사 판정 규칙(태그별 쟁점, 반드시 따르세요):\n'+R.map(([t,v])=>`#${t}: ${ruleNow(q,v)}`).join('\n')+'\n':'')+
  '모호 태그: amb가 true이면 ambTag에 쟁점을 짧게 쓰세요(요소 번호+핵심어, 예: "③ 자기장 생성 표현").'+(T.length?' 같은 쟁점이면 기존 태그를 글자 그대로 쓰세요: '+T.map(t=>`"${t}"`).join(', ')+'.':'')+(R.length?' 위 교사 판정 규칙으로 판정되는 쟁점은 amb를 false로 하세요.':'')+'\n'}
/* 흐름: ④ 전사(OCR) → 교사가 전사문 확인·수정(r.tok) → ⑤ 채점(전사문 텍스트로). 채점 뒤 전사문을 고치면 재채점 대상 */
const onlyMode=q=>isRub(q)?!(q.rub||[]).some(e=>(e.lv||[]).length):!((q.crit||'')+(q.ans||'')).trim();
const hasT=r=>!!r&&!r.areaChanged&&!!(r.ocr||r.text);
const textChanged=r=>r.gt!=null&&r.gt!==(r.text||'');
/* 0점 확정: 이미 채점되어 0점인 답안은(설정이 켜져 있으면) 기준·전사가 바뀌어도 다시 채점하지 않음 */
const zeroLock=r=>!!r&&!!r.rv&&r.score!==''&&r.score!=null&&+r.score===0&&(()=>{try{return $('#zeroKeep').checked}catch{return true}})();
/* 선생님이 직접 넣은 점수: 글이나 기준이 바뀌어도, 답안을 다시 읽어도 AI 가 덮지 않음. 그 답안의 [채점]·판정을 콕 집어 누를 때만. 요소를 일부만 고른 답은 아직 아님(KG.part) */
const handLock=r=>!!r&&!!r.tEdit&&r.score!==''&&r.score!=null&&!KG.part(r);
const isGraded=(r,q)=>hasT(r)&&!onlyMode(q)&&(r.rv===rv(q)&&!textChanged(r)||zeroLock(r)||handLock(r));
const isDone=(r,q)=>onlyMode(q)?hasT(r):isGraded(r,q);
const needGrade=(r,q)=>hasT(r)&&!onlyMode(q)&&!!r.rv&&(r.rv!==rv(q)||textChanged(r))&&!zeroLock(r)&&!handLock(r);
const zeroSkip=(r,q)=>hasT(r)&&!onlyMode(q)&&!!r.rv&&(r.rv!==rv(q)||textChanged(r))&&zeroLock(r);/* 바뀌었지만 0점이라 건너뛴 답안 */
function resetRes(r){for(const k of['xd','xm','xerr','text','ocr','score','comment','rv','areaChanged','err','amb','ambWhy','chg','checked','tok','gt','blank','idk','tEdit','tnote','ruling','tags','ambTag','rulingV','ambOrig','elems','odd','autoBlank','ambSum','sumOk'])delete r[k]}
/* 확인이 필요한 답안: 모호 표시 또는 기준 변경으로 점수가 바뀜(교사가 '확인 완료'하면 빠짐) */
const needCheck=r=>!!r&&!r.checked&&(!!r.amb||r.chg!=null);
const isAmb=v=>v===true||/^(true|예|yes|y|1|모호)$/i.test(String(v??'').trim());
let ocrN=0,errN=0,errSeq=0;
/* 답 칸에서 글씨 찾기(2026-12-24 다시 만듦). L = 밝기(0 검정 ~ 255 흰 종이), 화면 없이 셈만 해서 tests/exam-ink.test.cjs 가 그대로 돌림.
   예전에는 '칸 높이의 2%만큼 어두운 세로줄'만 글씨로 세어, 큰 칸에 짧게 쓴 답은 빈칸(0점)이 되고 긴 한 줄은 끝이 잘려 나갔음.
   지금은 이어진 획 덩어리를 찾아 답 줄·표 테두리·먼지만 빼고, 남은 획을 모두 담음.
   blank = 획이 하나도 없음(확실한 빈칸)일 때만. few = 획이 아주 적음(짧은 답이거나 얼룩) → AI 가 읽고, 못 읽으면 선생님이 확인 */
function inkFind(L,W,H){
 const N=W*H,s=Math.max(1,W/800),T=new Uint8Array(N),Q=new Int32Array(N);for(let i=0;i<N;i++)if(L[i]<140)T[i]=1;
 /* 이어진 덩어리(8방향) 하나: from 표시를 to 로 바꾸며 크기와 자리를 잼. Q[0..n) = 그 덩어리의 점들 */
 const blob=(at,from,to)=>{let n=1,x1=W,x2=0,y1=H,y2=0;Q[0]=at;T[at]=to;
  for(let k=0;k<n;k++){const i=Q[k],x=i%W,y=(i-x)/W;if(x<x1)x1=x;if(x>x2)x2=x;if(y<y1)y1=y;if(y>y2)y2=y;
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const a=x+dx,b=y+dy;if(a<0||b<0||a>=W||b>=H)continue;const j=b*W+a;if(T[j]===from){T[j]=to;Q[n++]=j}}}
  return{n,x1,x2,y1,y2,w:x2-x1+1,h:y2-y1+1}};
 /* 답 줄·표 가로선: 가로로 곧게 이어진 점들만 모아(2), 칸 너비의 1/4 넘게 뻗으면 선으로 보고 지움. 짧으면 글씨 획(ㅡ)이라 되살림(3) */
 const run=Math.max(40,W*.06);
 for(let y=0;y<H;y++)for(let x=0;x<W;){if(T[y*W+x]!==1){x++;continue}let e=x;while(e<W&&T[y*W+e]===1)e++;if(e-x>=run)T.fill(2,y*W+x,y*W+e);x=e}
 let ruled=0;for(let i=0;i<N;i++)if(T[i]===2){const b=blob(i,2,3);if(b.w>=W*.25&&b.h<=Math.max(8*s,b.w*.06)){for(let k=0;k<b.n;k++)T[Q[k]]=0;ruled=1}}
 for(let i=0;i<N;i++)if(T[i]===3)T[i]=1;
 let ink=0,parts=0,x1=W,x2=-1,y1=H,y2=-1;
 for(let i=0;i<N;i++){if(T[i]!==1)continue;const b=blob(i,1,4);
  if(Math.max(b.w,b.h)<5*s)continue;/* 먼지·잡티·마침표 */
  if(ruled&&b.h<=3*s)continue;/* 지운 줄의 남은 부스러기 */
  const side=b.x1<W*.04||b.x2>=W*.96,edge=b.y1<=2*s||b.y2>=H-1-2*s;
  if(side&&b.w<=6*s&&b.h>=H*.5||edge&&b.h<=6*s&&b.w>=W*.1)continue;/* 칸 가장자리에 딸려 온 표 테두리 */
  ink+=b.n;parts++;if(b.x1<x1)x1=b.x1;if(b.x2>x2)x2=b.x2;if(b.y1<y1)y1=b.y1;if(b.y2>y2)y2=b.y2}
 return{blank:!parts,few:parts>0&&ink<N*.0015,ink:ink/N,parts,x1,x2,y1,y2}}
/* 밝기 고르기: 종이를 흰색으로, 스캐너 세로 줄무늬·세로 테두리는 지움(L 을 그 자리에서 고침) */
function inkLevel(L,W,H){const N=W*H,hist=new Uint32Array(256);for(let i=0;i<N;i++)hist[L[i]|0]++;
 /* 종이 밝기를 기준으로 폄: 글씨가 아주 적은 칸에서 종이 바탕까지 어둡게 되지 않게 */
 const pct=p=>{let s=0;for(let v=0;v<256;v++){s+=hist[v];if(s>=p*N)return v}return 255},hi=Math.max(40,pct(.6)),lo=Math.min(pct(.01),hi-40);
 for(let i=0;i<N;i++)L[i]=Math.min(255,Math.max(0,(L[i]-lo)*255/(hi-lo)));
 /* 열마다 밝기: 위에서 아래까지 거의(85%) 이어진 줄무늬만 고침. 낮은 칸에 크게 쓴 ㅣ·1 은 그대로 둠 */
 const med=new Float32Array(W),ch=new Uint32Array(64);
 for(let px=0;px<W;px++){ch.fill(0);for(let y=0;y<H;y++)ch[L[y*W+px]>>2]++;let s=0,b=0,m=-1;for(;b<64;b++){s+=ch[b];if(m<0&&s>=H/2)m=b*4+2;if(s>=H*.85)break}med[px]=b*4+2<235?m:255}
 const maxW=Math.max(4,W*.012);
 for(let a=0;a<W;){if(med[a]>=235){a++;continue}let b=a;while(b<W&&med[b]<235)b++;
  for(let px=Math.max(0,a-1);px<Math.min(W,b+1);px++){const m=Math.max(1,med[px]);
   for(let y=0;y<H;y++){const i=y*W+px;L[i]=m<110&&b-a<=maxW?255:Math.min(255,L[i]*255/m)}}/* 진한 세로선(테두리)은 지우고, 옅은 줄무늬는 바탕만 밝혀 글씨 획은 남김 */
  a=b}
 return L}
/* AI 전송용 전처리: 흑백·대비 보정 → 줄무늬 제거 → 글씨 영역만 잘라내기 → 설정 크기로 맞춤.
   반환: {url, blank(획이 하나도 없음), few(획이 아주 적음), ink(글씨 비율), parts(획 덩어리 수)} */
async function prep(u){const im=await load(u),W=im.width,H=im.height,N=W*H,c=document.createElement('canvas');c.width=W;c.height=H;
 const x=c.getContext('2d');x.drawImage(im,0,0);const D=x.getImageData(0,0,W,H),d=D.data,L=new Float32Array(N);
 for(let i=0;i<N;i++)L[i]=.299*d[i*4]+.587*d[i*4+1]+.114*d[i*4+2];
 inkLevel(L,W,H);const F=inkFind(L,W,H);
 let bx=0,by=0,bw=W,bh=H;
 if(chk('trim')&&!F.blank){const py=Math.max(12,H*.04),pxp=Math.max(12,W*.03);bx=Math.max(0,Math.floor(F.x1-pxp));by=Math.max(0,Math.floor(F.y1-py));bw=Math.min(W,Math.ceil(F.x2+pxp))-bx;bh=Math.min(H,Math.ceil(F.y2+py))-by;if(bw*bh>N*.9){bx=0;by=0;bw=W;bh=H}}
 let src=im;if(chk('clean')){for(let i=0;i<N;i++){d[i*4]=d[i*4+1]=d[i*4+2]=L[i];d[i*4+3]=255}x.putImageData(D,0,0);src=c}
 const k=Math.min(3,(+$('#imgw').value||1600)/bw),o=document.createElement('canvas');o.width=Math.max(1,Math.round(bw*k));o.height=Math.max(1,Math.round(bh*k));
 const ox=o.getContext('2d');ox.imageSmoothingQuality='high';ox.drawImage(src,bx,by,bw,bh,0,0,o.width,o.height);const url=o.toDataURL('image/jpeg',.92);c.width=o.width=0;
 return{url,blank:F.blank,few:F.few,ink:F.ink,parts:F.parts}}
const prepImg=async u=>(await prep(u)).url;
const OCRLIT=`[있는 그대로 전사] 학생이 쓴 글자를 해석·번역·요약·교정하지 말고 보이는 글자 그대로 옮기세요. 맞춤법·띄어쓰기·오타·틀린 개념·틀린 용어·틀린 단위·어색한 문장·영어·한자·약어·기호도 쓰인 그대로 두세요(영어는 영어로, 번역 금지). 뜻이 통하게 고치거나 빠진 말·조사를 채우지 말고, 문제·활동 내용이나 예상 정답에 맞춰 글자를 바꿔 읽지 마세요.\n`;
const ocrRule=`전사 규칙:
1. 인쇄된 안내 문구(▪·• 로 시작하는 활자 소제목)는 그 줄 그대로 옮기고, 그 아래에 학생 손글씨를 이어서 쓰세요.
2. 손글씨는 줄 단위로 보이는 그대로 전사하세요. 맞춤법·띄어쓰기·내용을 고치거나 보태지 마세요(오탈자도 그대로).
3. 줄을 긋거나 덧칠해 지운 글자는 빼세요.
4. 줄 사이에 작게 끼워 쓴 글자(∨ 등 삽입 표시)는 들어갈 자리에 넣으세요.
5. 알아볼 수 없는 글자는 □로 쓰세요. 추측해서 지어내지 마세요(문맥으로 그럴듯한 낱말을 채우지 마세요).
6. 세로 줄무늬·얼룩·표 테두리는 무시하세요.
`;
const ocrMath=`수식 규칙:
7. 수식·기호·단위는 $...$ 안에 LaTeX로 쓰세요(예: $v=\\frac{2s}{t}$, $4\\,\\mathrm{m/s}$, $x^{2}$, $\\sqrt{3}$). 한글 문장은 $ 밖에 그대로 씁니다.
8. 학생이 쓴 그대로 옮기세요. 틀린 부호·지수·단위·계산도 고치지 말고, 식을 정리·약분·계산하지 마세요.
9. 풀이 한 줄은 전사 한 줄로 유지하세요.
10. x와 ×, 1과 l, -와 –, 지수와 아래첨자처럼 확실하지 않은 기호는 □로 쓰세요.
`;
const ocrFig=`그림 규칙:
7. 그림·그래프·도식(힘의 화살표, 그래프, 회로, 광선 경로 등)은 그 자리에 [그림: 무엇을 그렸는지, 화살표 방향·축·라벨·눈금 등 보이는 대로 간단히] 형식으로 쓰세요. 그림을 해석하거나 맞는지 판단하지 마세요.
8. 수식이 있으면 $...$ 안에 LaTeX로, 학생이 쓴 그대로 쓰세요.
`;
async function doOcr(r,q,force){if(isRub(q)&&r.parts?.length>1)return PF.ocr(r,q,force);const P=await prep(r.crop);if(chk('blank')&&P.blank&&!force){r.text='';r.ocr=true;r.blank=true;return}r.blank=false;ocrN++;const t=typeOf(q);
 const intro=`한국 고등학교 서술형 답안지 판독 보조. 이미지는 문항 ${q.id}의 학생 손글씨 답안 칸입니다. 채점하지 말고 전사만 하세요.\n[문제 — 어느 문항인지 알려 주는 참고일 뿐, 이 내용에 맞춰 글자를 읽지 마세요] ${q.text||'(없음)'}\n${OCRLIT}${ocrRule}`;
 if(t=='text'){const C=[img(P.url),{type:'text',text:intro+'JSON만: {"text":"전사(줄바꿈은 \\n)"}'}];r.text=String((await llm(C,'ocr')).text||'');await XO.run(r,C)}
 else r.text=await llm([img(P.url),{type:'text',text:intro+(t=='math'?ocrMath:ocrFig)+'출력: 전사문만 그대로 쓰세요(설명·인사말·코드블록·JSON 없이).'}],'ocr',true);
 ocrEmpty(r);if(!r.blank&&P.few&&String(r.text||'').replace(/\s/g,'').length>P.parts*2)r.odd=true;else delete r.odd;/* 획보다 글자가 훨씬 많으면 AI 가 지어냈을 수 있음 → 확인할 전사로(05 inbSus) */
 r.ocr=true}
/* 글씨는 있는데 AI 가 못 읽었으면(빈 글) 0점으로 굳히지 않고 '빈칸 후보'로 선생님 확인을 받음 */
function ocrEmpty(r){const s=String(r.text||'').trim();if(s&&!/^[(\[]\s*(빈\s*칸|빈\s*답안|(쓴\s*)?내용\s*없음|답\s*없음|글씨\s*없음)\s*[)\]]\.?$/.test(s))return;r.text='';r.blank=true;r.autoBlank=true;r.tok=false}
