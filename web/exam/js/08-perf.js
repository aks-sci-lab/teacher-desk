/* ===== 한글 문서 글자 읽기(v25): .hwp(한글 97 이후 5.x 바이너리)·.hwpx → 글(표는 한 줄 = 한 행, 칸은 ' | ')
   평가계획서·채점기준표·학생 보고서를 PDF로 바꾸지 않고 바로 올리게 함. 그림·글맵시는 건너뜀.
   .hwp: OLE 복합 파일(XLSX.CFB) → FileHeader(압축·암호·배포용 확인) → BodyText/SectionN(raw deflate) → 레코드(PARA_TEXT·표 칸 LIST_HEADER)
   .hwpx: zip → Contents/section*.xml의 hp:t 글자, hp:tbl/hp:tr/hp:tc 표. 문서 암호가 걸렸으면 HX(출제 모듈)로 암호를 물어 풂 */
/* v29 압축 폭탄 막기: 한 항목 50MB, 합계 150MB를 넘게 풀리면 멈춤(hwpx·docx·hwp 본문) */
const ZCAP={one:50e6,all:150e6},zipBig=()=>new Error('파일 안의 압축을 풀면 너무 커서(한 항목 50MB · 전체 150MB 초과) 읽지 않았습니다. 손상되었거나 이상한 파일일 수 있습니다.');
function zipCap(z){let t=0;z.forEach((p,f)=>{const u=+(f._data?.uncompressedSize)||0;if(u>ZCAP.one)throw zipBig();t+=u;if(t>ZCAP.all)throw zipBig()});return z}
const HWPT={
 /* 한글 본문 압축 풀기 — 끝에 남는 바이트가 있어도(한글이 흔히 붙임) 풀린 데까지 씀 */
 async inflate(u8){const ds=new DecompressionStream('deflate-raw'),w=ds.writable.getWriter();w.write(u8).catch(()=>{});w.close().catch(()=>{});const rd=ds.readable.getReader(),out=[];let n=0;
  try{for(;;){const{done,value}=await rd.read();if(done)break;out.push(value);n+=value.length;if(n>ZCAP.one){rd.cancel().catch(()=>{});throw zipBig()}}}catch(e){if(e.message===zipBig().message)throw e;if(!n)throw new Error('한글 본문 압축을 풀지 못했습니다: '+e.message)}
  const o=new Uint8Array(n);let k=0;for(const c of out){o.set(c,k);k+=c.length}return o},
 /* 레코드 → 글. 표는 CTRL_HEADER('tbl ') 아래 LIST_HEADER(칸: 열·행 번호)마다 문단을 모음 */
 hwpSec(b){const dv=new DataView(b.buffer,b.byteOffset,b.byteLength),out=[],T=[];let o=0;
  const put=s=>{const t=T[T.length-1];if(t&&t.cur)t.cur.x.push(s);else out.push(s)};
  const close=()=>{const t=T.pop(),R=new Map();for(const c of t.cells){if(!R.has(c.r))R.set(c.r,[]);R.get(c.r).push(c)}
   const txt=[...R.keys()].sort((a,b)=>a-b).map(r=>R.get(r).sort((a,b)=>a.c-b.c).map(c=>c.x.join(' ').replace(/\s+/g,' ').trim()).join(' | ')).join('\n');put('\n'+txt+'\n')};
  while(o+4<=b.length){const h=dv.getUint32(o,true);o+=4;const tag=h&0x3FF,lv=(h>>>10)&0x3FF;let sz=h>>>20;if(sz===0xFFF){if(o+4>b.length)break;sz=dv.getUint32(o,true);o+=4}
   if(o+sz>b.length)break;const d=b.subarray(o,o+sz);o+=sz;
   while(T.length&&lv<=T[T.length-1].lv)close();
   if(tag===71&&sz>=4){if(dv.getUint32(d.byteOffset-b.byteOffset,true)===0x74626c20)T.push({lv,cells:[],cur:null})}/* 'tbl ' */
   else if(tag===72&&T.length&&lv===T[T.length-1].lv+1&&sz>=12){const t=T[T.length-1],x=new DataView(d.buffer,d.byteOffset,d.byteLength),c={c:x.getUint16(8,true),r:x.getUint16(10,true),x:[]};t.cells.push(c);t.cur=c}
   else if(tag===67){let s='';for(let i=0;i+1<sz;i+=2){const c=d[i]|(d[i+1]<<8);
     if(c>31){s+=String.fromCharCode(c);continue}
     if(c===10){s+='\n';continue}if(c===13)break;if(c===30||c===31){s+=' ';continue}if(c===24){s+='-';continue}if(c===0||c>=25)continue;
     if(c===9)s+='\t';i+=14}/* 그 밖의 조종 문자는 8글자(16바이트) 차지 */
    put(s)}}
  while(T.length)close();return out.join('\n')},
 async hwp(buf){if(typeof XLSX==='undefined'||!XLSX.CFB)throw new Error('한글(.hwp) 읽기 부품(XLSX.CFB)을 불러오지 못했습니다.');
  const u=new Uint8Array(buf);let cfb;try{cfb=XLSX.CFB.read(u,{type:'array'})}catch{throw new Error('한글(.hwp) 파일이 아니거나 손상되었습니다.')}
  const get=p=>{const e=XLSX.CFB.find(cfb,p);return e&&e.content?new Uint8Array(e.content):null},fh=get('/FileHeader');
  if(!fh||!/^HWP Document File/.test(String.fromCharCode(...fh.subarray(0,17))))throw new Error('한글 5.x(.hwp) 파일이 아닙니다(한글 97 이전 파일은 한글에서 hwpx로 저장해 올려 주세요).');
  const pr=fh[36]|(fh[37]<<8)|(fh[38]<<16)|(fh[39]<<24);
  if(pr&2)throw new Error('암호가 걸린 한글(.hwp) 파일입니다. 한글에서 암호를 풀어 저장하거나 hwpx·PDF로 저장해 올려 주세요.');
  if(pr&4)throw new Error('배포용(읽기 전용) 한글 문서는 글자를 꺼낼 수 없습니다. 한글에서 PDF로 저장해 올려 주세요.');
  const parts=[];let tot=0;for(let i=0;i<500;i++){let s=get('/BodyText/Section'+i);if(!s)break;if(pr&1)s=await HWPT.inflate(s);if((tot+=s.length)>ZCAP.all)throw zipBig();parts.push(HWPT.hwpSec(s))}
  if(!parts.length)throw new Error('한글 파일에서 본문을 찾지 못했습니다.');return HWPT.tidy(parts.join('\n'))},
 /* hwpx 본문 XML → 글 */
 hwpxXml(x){const out=[],T=[];let para=null;const put=s=>{const t=T[T.length-1];if(t&&t.cur)t.cur.x.push(s);else out.push(s)};
  const ent=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(x?)([0-9a-f]+);/gi,(m,h,n)=>String.fromCodePoint(parseInt(n,h?16:10))).replace(/&amp;/g,'&');
  const re=/<(\/?)(?:hp:)?(tbl|tr|tc|p|t|tab|lineBreak)\b[^>]*?(\/?)>|([^<]+)/g;let m,inT=0;
  while((m=re.exec(x))){if(m[4]!=null){if(inT&&para!=null)para+=ent(m[4]);continue}const end=!!m[1],self=!!m[3],n=m[2];
   if(n==='t'){if(self)continue;inT=end?0:1;continue}
   if(n==='tab'){if(para!=null)para+='\t';continue}if(n==='lineBreak'){if(para!=null)para+='\n';continue}
   if(n==='p'){if(!end){if(para!=null)put(para);para=self?null:''}else{if(para!=null)put(para);para=null}continue}
   if(n==='tbl'){if(!end&&!self){if(para!=null){put(para);para=''}T.push({rows:[],cur:null})}else if(end&&T.length){const t=T.pop();const txt=t.rows.map(r=>r.map(c=>c.x.join(' ').replace(/\s+/g,' ').trim()).join(' | ')).join('\n');put('\n'+txt+'\n')}continue}
   const t=T[T.length-1];if(!t)continue;
   if(n==='tr'&&!end)t.rows.push([]);
   if(n==='tc'){if(!end){const c={x:[]};(t.rows[t.rows.length-1]||(t.rows[0]=[])).push(c);t.cur=c}else t.cur=null}}
  if(para)out.push(para);return out.join('\n')},
 async hwpx(buf,name){let files;
  if(typeof HX!=='undefined'&&HX.open){try{files=(await HX.open(buf)).files}catch(e){if(e.code!=='PW')throw e;const pw=await appPrompt(`"${name||'한글 파일'}"에 문서 암호가 걸려 있습니다. 암호를 넣으면 이 컴퓨터 안에서만 풀어 글자를 읽습니다(암호는 저장하지 않음).`,'',{type:'password'});if(!pw)throw new Error('암호를 넣지 않아 읽지 않았습니다.');files=(await HX.open(buf,pw)).files}}
  else{const z=zipCap(await JSZip.loadAsync(buf));files={};for(const p of Object.keys(z.files))if(/^Contents\/section\d+\.xml$/.test(p))files[p]=await z.file(p).async('uint8array')}
  const secs=Object.keys(files).filter(p=>/^Contents\/section\d+\.xml$/.test(p)).sort((a,b)=>+a.match(/\d+/)[0]-+b.match(/\d+/)[0]);
  if(!secs.length)throw new Error('한글(hwpx) 파일에서 본문을 찾지 못했습니다.');
  return HWPT.tidy(secs.map(p=>HWPT.hwpxXml(new TextDecoder().decode(files[p]))).join('\n'))},
 tidy:s=>s.replace(/\r/g,'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim(),
 isHwp:f=>/\.hwpx?$/i.test(f?.name||''),
 async text(f){const b=await f.arrayBuffer();return/\.hwpx$/i.test(f.name)?HWPT.hwpx(b,f.name):HWPT.hwp(b)}};
/* PDF·한글·글 파일 → 글자(평가계획서·채점기준표 읽기 공통). 스캔 PDF·이미지는 '' (AI가 이미지로 읽음) */
async function docText(f){if(HWPT.isHwp(f))return HWPT.text(f);if(/\.(txt|md|json|csv)$/i.test(f.name))return f.text();if(/\.pdf$/i.test(f.name))return pdfText(f).catch(()=>'');return''}
/* ===== 📋 수행평가 빠른 흐름(v25) — 클릭을 줄인 수행평가 화면 =====
   ① 평가계획서(PDF·한글 hwp/hwpx·사진) 올리기 → AI가 수행평가 영역·평가 요소·수준·배점을 읽어 루브릭으로(영역이 여럿이면 제목·활동지와 가장 비슷한 것을 고르고, 바꿀 수 있음)
   ② 활동지 양식 올리기(빈 활동지나 학생 한 명 스캔) → 학생 한 명 스캔 쪽수·채점에 쓰는 쪽·개인정보 가림 칸을 한 번 정해 두면 모든 학생에 그대로 씀
      S.sheet={name,n(양식 쪽수),pps(학생 한 명 스캔 쪽수),use:[채점에 쓰는 쪽],masks:[{pg,x,y,w,h}(0~1)],th:[쪽 그림 dataURL],at}
      · 가림 칸은 캡처할 때 흰색으로 칠해져 AI로 가지 않음(정기고사의 '위쪽 % 가림' 대신). 쓰지 않는 쪽(예: 4쪽 빈 뒷면)은 영역이 없어 전사·채점하지 않음
      · 영역은 활동마다 '채점에 쓰는 쪽 전체'(S.tpl[q.id]._pf) — 쪽마다 따로 이미지로 보내 손글씨가 작아지지 않게(PF.ocr)
   ③ 학생 활동지 스캔 올리기 → 바로 🤖 자동 채점(표본 채점 없음, 1쪽·끝쪽 자동 제외 없음, 불확실한 글자는 (?)로 두고 채점한 뒤 알림) */
function pfOn(){return typeof S!=='undefined'&&S&&S.kind=='perf'&&!!(S.sheet&&(S.sheet.use||[]).length)}
var PF={
 ED:null,
 mkBtn:'<button class="btn ghost sm" onclick="go(()=>PF.askMasks({all:1,view:1}))">🙈 가린 모습 보기</button>',
 /* 그 쪽(g)에서 확인한 가림. g 가 없거나 확인 전이면 양식의 것(화면 표시용 — 확인 전에는 자르지 않음) */
 masks(pg,g){return!pfOn()?[]:g?.mk?g.mk.m:(S.sheet.masks||[]).filter(m=>m.pg==pg)},
 sig(p){if(!pfOn())return'';const G=pgsOf(p);return G.flatMap((g,k)=>(g.mk?.m||[]).map(m=>[k+1,m.x,m.y,m.w,m.h].map(v=>(+v).toFixed(3)).join(',')+(m.k==='name'?'n':''))).join(';')+(G.some(g=>g.mk?.s===0)?'|0':'')},
 /* v44.10 이름 가림 칸(k:'name')에는 흰색 위에 일련번호 도장(No.007)을 찍어 AI·사람 모두 번호로 봄. 번호↔이름은 이 기기의 명렬에만 있음. 양식에서 끌 수 있음(S.sheet.stamp===false) */
 stampOn(){return pfOn()&&S.sheet.stamp!==false},
 serial(p){return'No.'+String(Math.max(0,S.pages.indexOf(p))+1).padStart(3,'0')},
 stamp(x,m,W,H,t){const w=m.w*W,h=m.h*H,px=Math.max(9,Math.min(h*.72,w/(t.length*.62)));x.fillStyle='#111';x.font='bold '+px+'px sans-serif';x.textBaseline='middle';x.fillText(t,m.x*W+Math.min(px*.3,w*.05),(m.y+m.h/2)*H)},
 /* 새로 만든 가림 칸 목록에 '이름 칸' 표시가 하나도 없으면 첫 칸(학번·이름 줄)을 이름 칸으로 */
 nameKind(ms){if(ms&&ms.length&&!ms.some(m=>m.k==='name'))ms[0]={...ms[0],k:'name'};return ms},
 /* 쪽 이미지(Image) → 가림 칸을 흰색으로 칠한 캔버스(가림이 없으면 그대로) */
 paint(im,pg,ser,g){const M=PF.masks(pg,g);if(!M.length)return im;const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0);x.fillStyle='#fff';
  for(const m of M)x.fillRect(Math.floor(m.x*c.width),Math.floor(m.y*c.height),Math.ceil(m.w*c.width),Math.ceil(m.h*c.height));
  if(ser&&(g?.mk?g.mk.s!==0:PF.stampOn()))for(const m of M)if(m.k==='name')PF.stamp(x,m,c.width,c.height,ser);return c},
 paintCtx(x,W,H,pg,u){const g=pfOn()?S.pages.flatMap(pgsOf).find(g=>g.img===u):null;if(g&&!PF.okPg(g,pg))throw new Error(PF.NOASK);x.fillStyle='#fff';for(const m of PF.masks(pg,g))x.fillRect(Math.floor(m.x*W),Math.floor(m.y*H),Math.ceil(m.w*W),Math.ceil(m.h*H))},
 /* 활동마다 영역 = 채점에 쓰는 쪽 전체(여백 조금 뺌). 교사가 영역 편집에서 직접 고친 문항은 그대로 둠 */
 autoTpl(){if(!pfOn())return 0;const U=S.sheet.use.slice().sort((a,b)=>a-b);let n=0;S.tpl=S.tpl||{};
  for(const q of S.qs){const o=S.tpl[q.id];if(o&&!S.tplPf?.[q.id])continue;const b=U.flatMap(pg=>[.015,.01,.97,.98,pg]);
   if(JSON.stringify(o)!==JSON.stringify(b)){S.tpl[q.id]=b;n++}(S.tplPf=S.tplPf||{})[q.id]=1}
  for(const id of Object.keys(S.tplPf||{}))if(!S.qs.some(q=>q.id===id)){delete S.tpl[id];delete S.tplPf[id]}
  return n},
 /* ===== 화면 ===== */
 html(){const I=stepInfo(),sh=S.sheet,pl=S.plan,q0=S.qs[0],ok=(S.auto||{}).ok||{},nq=S.qs.length,rubN=S.qs.reduce((a,q)=>a+((q.rub||[]).length),0),tp=S.qs.reduce((a,q)=>a+(+q.pts||0),0);
  const N=I.pages,run=busy&&AUTO,done1=nq>0&&rubN>0,done2=pfOn(),done3=N>0;
  const box=(n,ttl,st,body,on,dn)=>`<div class="pfc${dn?' dn':''}${on?' on':''}"><div class="pfh"><span class="pfn">${dn?'✓':n}</span><b>${ttl}</b><small>${st||''}</small></div>${body}</div>`;
  const areaSel=pl&&pl.areas?.length>1?`<label class="f" style="gap:4px"><small>평가계획서의 다른 영역</small><select onchange="PF.pick(+this.value)">${pl.areas.map((a,k)=>`<option value="${k}"${k==pl.pick?' selected':''}>${esc(a.name)} (${a.pts||'?'}점)</option>`).join('')}</select></label>`:'';
  const c1=box(1,'평가 기준',done1?`${esc(q0?.text||'').slice(0,40)} · 평가 요소 ${rubN}개 · ${tp}점${ok.A?' · ✔ 확인함':''}`:'평가계획서를 올리면 루브릭을 채웁니다',
   `<div class="acts">${fileBtn(done1?'📑 평가계획서 다시 올리기':'📑 평가계획서 올리기','vio'+(done1?' ghost':''),'.pdf,.hwp,.hwpx,image/*,.txt','PF.planUp(this.files[0])')}<button class="btn ghost sm" onclick="edOpen()">✏ 루브릭 보기·고치기</button>${done1&&!ok.A?`<button class="btn grn" onclick="PF.okA()">✔ 이 기준으로 채점</button>`:''}${areaSel}</div>
   ${done1?`<div class="pfrub">${S.qs.map(q=>(q.rub||[]).map((e,k)=>`<span>${rubNo(e,k)} ${esc(e.name)} <small>${e.lv.map(l=>esc(l.n)+' '+l.pts).join(' / ')}</small></span>`).join('')).join('')}</div>`:'<p class="hint">PDF·한글(.hwp·.hwpx)·사진 모두 됩니다. 수행평가가 여럿이면 이 평가 제목·활동지와 가장 비슷한 영역을 고릅니다.</p>'}`,!done1,done1&&ok.A);
  const msk=sh?.masks?.length?`가림 ${sh.masks.length}칸(${[...new Set(sh.masks.map(m=>m.pg))].map(p=>p+'쪽').join('·')})`:'가림 없음';
  const c2=box(2,'활동지 양식',done2?`${esc(sh.name||'')} · 학생 한 명 ${sh.pps}쪽 스캔 · 채점 ${sh.use.join('·')}쪽 · ${msk}`:'빈 활동지나 학생 한 명 스캔을 올려 쪽·가림을 한 번만 정합니다',
   `<div class="acts">${fileBtn(done2?'🗂 활동지 바꾸기':'🗂 활동지 올리기',done2?'ghost':'vio','.pdf,image/*','PF.sheetUp([...this.files])',1)}${done2?`<button class="btn ghost sm" onclick="PF.edOpen()">✏ 쪽·가림 고치기</button>${done3?PF.mkBtn:''}`:''}</div>
   ${done2?`<div class="pfth">${sh.th.map((u,k)=>`<div class="pfpg${sh.use.includes(k+1)?'':' off'}" onclick="PF.edOpen()" title="눌러서 고치기"><img src="${u}" alt="${k+1}쪽">${(sh.masks||[]).filter(m=>m.pg==k+1).map(m=>`<i style="left:${m.x*100}%;top:${m.y*100}%;width:${m.w*100}%;height:${m.h*100}%"></i>`).join('')}<small>${k+1}쪽${sh.use.includes(k+1)?'':' · 채점 안 함'}</small></div>`).join('')}</div>`:''}`,done1&&!done2,done2);
  const g=I.gn?`채점 ${I.g}/${I.gn}`:'',c3=box(3,'학생 활동지 → 자동 채점',done3?`${classes().length}개 학급 · 학생 ${N}명${g?' · '+g:''}`:'학급 스캔 PDF(학생 순서대로)나 학생별 파일을 올리면 바로 채점합니다',
   `<div class="acts">${fileBtn(done3?'📥 활동지 더 올리기':'📥 학생 활동지 올리기',done2&&!done3?'':'ghost','.pdf,image/*','PF.stuUp([...this.files])',1)}${done3&&!run?`<button class="btn vio sm" onclick="agentGo()">🤖 ${I.gn&&I.g<I.gn?'채점 이어서':'다시 확인·채점'}</button>`:''}${done3?`<button class="btn ghost sm" onclick="pgOpen()">📑 쪽 묶음 확인</button>`:''}</div>${done2?`<p class="hint">학생 한 명 ${sh.pps}쪽 — 쪽 모양으로 자리를 맞춰 묶고, 학생이 내지 않은 쪽(차시 미제출)은 📭로 채워 그 쪽 요소를 최저 수준으로 채점합니다. 학급 전체 PDF는 파일 이름의 반(예: 1학년 3반)이 학급 이름이 됩니다. 1쪽·끝쪽을 자동으로 빼지 않고, 표본 채점 없이 바로 전체를 채점합니다.</p>`:''}`,done2&&!done3,done3&&I.gn>0&&I.g>=I.gn);
  const R=PF.notes(),c4=I.g?box(4,'결과 확인',`채점 ${I.g}/${I.gn}`,`<div class="pfn2">${R.unc?`<button class="btn amb sm" onclick="PF.show('unc')">❓ 불확실한 글자가 있는 답안 ${R.unc}건 — 채점은 했음, 확인 권장</button>`:'<span class="okl">불확실한 글자 없음</span>'}${R.amb?`<button class="btn ghost sm" onclick="PF.show('amb')">⚠ 수준 판단이 애매한 답안 ${R.amb}건</button>`:''}${R.err?`<button class="btn red sm" onclick="PF.show('err')">오류 ${R.err}건</button>`:''}${R.abs||R.none?`<button class="btn ghost sm" onclick="PF.show('abs')" title="빠진 쪽은 그 쪽으로 평가하는 요소를 최저 수준으로, 쓴 쪽이 하나도 없으면 평가계획서 미제출 점수로 채점했습니다">📭 차시 미제출 ${R.abs}명${R.none?` · 전체 미제출 ${R.none}명`:''}</button>`:''}<button class="btn ghost sm" onclick="stuReport()">🧾 학생별 채점 근거표</button></div>`,false,false):'';
  const NT=(S.pfNotes||[]),nt=NT.length?`<div class="pfnote">${NT.map(x=>`<div class="${x.k=='warn'?'w':''}">${x.k=='warn'?'⚠':'ℹ'} ${esc(x.t)}${x.k=='mask'?` ${PF.mkBtn}`:x.k=='warn'?' <button class="btn ghost sm" onclick="PF.edOpen()">✏ 쪽·가림 보기</button>':x.k=='redo'?KG.btn():''}</div>`).join('')}<button class="btn ghost sm" onclick="KG.clear()" title="이 알림을 지웁니다">✕</button></div>`:'';
  const fresh=!done1&&!done3,acc='.pdf,.hwp,.hwpx,image/*,.txt,.xlsx,.xls,.csv',nmB=`<button class="btn ghost sm" onclick="NM.open()" title="학번·이름을 화면에서만 보여 줌(AI로 보내지 않음)">👥 ${NM.grade()?NM.grade()+'학년 ':''}학생 명렬${NM.has()?` ${NM.R().length}명`:''}</button>`;
  /* v31: 처음에는 큰 끌어다 놓기 칸(무엇을 넣을지 적어 둠), 채점 뒤에는 한 줄 */
  const top=fresh&&busy?'':fresh?`<label class="pfbig" role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.querySelector('input').click()}"><input type="file" hidden multiple accept="${acc}" onchange="go(()=>PF.auto([...this.files]),this)"><b>📂 여기에 파일을 끌어다 놓거나 눌러서 고르세요</b><span>여러 파일을 한 번에 고르면 됩니다. 나머지는 알아서 정하고 채점까지 합니다.</span>
   <ul><li><b>꼭</b> 평가계획서 <small>PDF·한글(.hwp·.hwpx)</small></li><li><b>꼭</b> 학생 활동지 스캔 <small>학급 PDF(학생 순서대로) 또는 학생별 파일</small></li><li>${NM.has()?`✔ 학생 명렬 ${NM.R().length}명 사용 중 <small>첫 화면에 한 번 넣은 명렬을 모든 평가가 같이 씀</small>`:'있으면 학생 명렬 <small>엑셀·CSV(학번·이름) — 한 번 넣으면 모든 평가가 같이 씀, AI로는 안 보냄</small>'}</li><li>있으면 빈 활동지 <small>PDF</small></li></ul></label>`
   :`<div class="pfdrop sm">${fileBtn('📂 파일 더 올리기','ghost',acc,'PF.auto([...this.files])',1)}${nmB}<span>평가계획서·학생 스캔·명렬을 이 화면에 끌어다 놓아도 됩니다.</span></div>`;
  const ab=DUP.html()+PF.absHtml()+KG.bar();
  const prog=run||busy&&!I.g?PF.progHtml(I,done1,done2,done3):'',res=I.g&&!run?PF.resHtml(tp):'',fin=I.g>0&&!run;
  const setup=`<details class="pfset"${fin?'':' open'}><summary><b>⚙ 기준·양식·학생 파일</b> <small>${[done1?'✓ 평가 기준':'평가 기준 없음',done2?'✓ 활동지 양식':'',done3?`✓ 학생 ${N}명`:''].filter(Boolean).join(' · ')}</small></summary><div class="pfgrid">${c1}${c2}${c3}</div></details>`;
  if(TK.all())return TK.perf({fin,run,prog,ab,res,nt,c1,I,N,box,done1});
  return`<div class="spn pfw" ondragover="event.preventDefault()" ondrop="event.preventDefault();go(()=>PF.auto([...event.dataTransfer.files]))"><div class="h"><div class="step-title"><span class="step-label">수행평가</span><h2 id="stepTitle">${fin?'채점 결과':run||busy?'채점하는 중':'파일을 올리면 채점까지 알아서 합니다'}</h2></div></div>${top}${prog}${ab}${res}${nt}${setup}</div>`},
 /* v31 진행 단계(채점 중): 지금 어디까지 왔는지 */
 progHtml(I,d1,d2,d3){const P=S.pages.filter(p=>!p.skip),hd=P.filter(p=>p.hd).length,L=[['평가계획서 읽기 → 평가 기준(루브릭)',d1,''],['학생 스캔 나누기 · 쪽 묶기 · 개인정보 가림',d2&&d3,d3?`학생 ${I.pages}명`:''],['학번·이름 읽고 명렬과 대조 (이 기기 안에서)',NM.has()?d3&&hd>=P.length:null,NM.has()?`${hd}/${P.length}`:'명렬 없음 — 건너뜀'],['손글씨 전사 (AI, 이름 칸은 가림)',I.n>0&&I.t>=I.n,I.n?`${I.t}/${I.n}`:''],['루브릭으로 채점 (AI)',I.gn>0&&I.g>=I.gn,I.gn?`${I.g}/${I.gn}`:'']];
  let cur=L.findIndex(x=>x[1]===false);return`<div class="pfprog">${L.map((x,k)=>`<div class="${x[1]===true?'ok':x[1]===null?'skip':k===cur?'cur':''}"><span>${x[1]===true?'✓':x[1]===null?'–':k===cur?'⏳':k+1}</span><b>${x[0]}</b><small>${x[2]}</small></div>`).join('')}<p class="hint">진행 상황은 오른쪽 아래 '실행 중' 창에도 보입니다. 끝나면 이 자리에 학생별 결과가 나옵니다.</p></div>`},
 /* v31 결과표: 학생마다 점수와 확인할 것(❓ 불확실한 글자 · ⚠ 애매한 수준 · 📭 빠진 쪽 · 👤 이름 확인) — 줄을 누르면 그 학생 카드 */
 resHtml(tp){const P=S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip);if(!P.length)return'';const only=!!window.PFONLY;
  const rows=P.map(([p,i])=>{const R=S.qs.map(q=>p.res[q.id]).filter(Boolean),unc=R.filter(r=>hasT(r)&&!r.tok&&PF.uncT(r.text)).length,amb=R.filter(r=>r.amb&&!r.checked).length,err=R.filter(r=>r.err).length,ab=PF.absNote(p),nmw=NM.has()&&(!p.stu||p.stu.conf<.6&&!p.stu.man),mk=R.reduce((a,r)=>a+(r.marks||[]).length,0);
   const W=[unc?`<span class="iu" title="확실하지 않은 글자 — 스캔에 노란 상자로 표시">❓ 글자 ${unc}</span>`:'',amb?`<span class="ia" title="수준 판단이 애매 — 스캔에 빨간 상자로 표시">⚠ 애매 ${amb}</span>`:'',ab?`<span class="ib">📭 ${esc(ab)}</span>`:'',nmw?`<span class="in">👤 이름 확인</span>`:'',err?`<span class="ie">오류 ${err}</span>`:''].filter(Boolean);
   return{h:W.length,html:`<tr onclick="PF.goStu(${i})" class="${W.length?'w':''}"><td>${esc(labN(i))}</td><td class="n">${offNote(p)||`${hasSc(p)?total(p):'-'}<small>/${tp}</small>`}</td><td>${W.join(' ')+KG.chip(p)||(offNote(p)?'<small>채점하지 않음</small>':hasSc(p)?'<span class="okl">확인할 것 없음</span>':'<small>아직 채점 전</small>')}</td></tr>`}});
  const nW=rows.filter(r=>r.h).length;
  return`<div class="pfres"><div class="h"><b>학생 ${P.length}명</b>${nW?`<button class="btn grn sm" onclick="CK.open()" title="확인할 학생만 한 명씩 큰 창에서: 문제 자리 확대, Enter 맞음·다음">🔎 확인 창으로 ${nW}명 보기</button><small>또는 줄을 누르면 그 학생 카드</small><button class="lnk" onclick="PFONLY=!window.PFONLY;render()">${only?'모두 보기':'확인할 학생만'}</button>`:'<small>확인할 것이 없습니다</small>'}<span style="flex:1"></span><button class="btn ghost sm" onclick="stuReport()">🧾 채점 근거표</button><button class="btn ghost sm" onclick="go(dedBook,null,'📕 감점자 확인집')" title="감점된 학생만 모아 한 HTML 파일로(반·문항 단추, 검색, 스캔 자리 그림, 인쇄)">📕 감점자 확인집</button><button class="btn ghost sm" onclick="xlsx()">📊 엑셀 저장</button></div>
  <table><thead><tr><th>학생</th><th>점수</th><th>확인할 것</th></tr></thead><tbody>${rows.filter(r=>!only||r.h).map(r=>r.html).join('')}</tbody></table></div>`},
 /* v42.2 학생 한 명의 확인할 것(결과표와 같은 기준) */
 flags(p){if(!p||p.skip)return[];const R=S.qs.map(q=>p.res[q.id]).filter(Boolean),F=[];if(R.some(r=>hasT(r)&&!r.tok&&PF.uncT(r.text)))F.push('unc');if(R.some(r=>r.amb&&!r.checked))F.push('amb');if(R.some(r=>r.err))F.push('err');if(NM.has()&&(!p.stu||p.stu.conf<.6&&!p.stu.man))F.push('nm');return F},
 nextI(i){const n=S.pages.length;for(let k=1;k<=n;k++){const j=(i+k)%n;if(j!==i&&PF.flags(S.pages[j]).length)return j}return-1},
 /* ✔ 확인 · 다음: 지금 보이는 전사·수준·이름을 그대로 확인(점수는 바꾸지 않음). 이름을 못 읽은 학생(명렬에서 고르지 않음)과 오류는 그대로 남김 */
 okNext(i){const p=S.pages[i];if(!p)return;for(const q of S.qs){const r=p.res[q.id];if(!r)continue;if(hasT(r)&&!r.tok)r.tok=true;if(r.amb&&!r.checked)r.checked=true}
  if(p.stu&&p.stu.conf<.6&&!p.stu.man)p.stu={...p.stu,man:true,how:'man'};const left=PF.flags(p);save();
  if(left.includes('nm')){render();return msg('이름을 읽지 못한 학생입니다 — 카드 위 👤 목록에서 학생을 골라 주세요.')}
  const j=PF.nextI(i);if(j<0){$('#pf').value='';LISTON=false;render();setTimeout(()=>document.querySelector('.pfres')?.scrollIntoView({behavior:'smooth',block:'start'}),60);return msg('✔ 확인할 학생을 모두 확인했습니다.')}
  PF.goStu(j)},
 goStu(i){const e=$('#pf');LISTON=true;/* v42.2: '전사 확인 전' 같은 보기·문항·태그 필터가 남아 있으면 이 학생 카드가 안 보이던 것 */PAT=null;['#ff','#qf','#tf'].forEach(k=>{const x=$(k);if(x)x.value=''});if(S.pages[i]&&typeof clsOf=='function'&&S.cur&&S.cur!==clsOf(S.pages[i]))S.cur=clsOf(S.pages[i]);PG=0;render();if(e){e.value=String(i+1);render()}setTimeout(()=>document.querySelector('#list .card')?.scrollIntoView({behavior:'smooth',block:'start'}),60)},
 notes(){let unc=0,amb=0,err=0,abs=0,none=0;S.pages.forEach(p=>{if(p.skip)return;if(pfOn()&&PF.absOf(p).some(k=>S.sheet.use.includes(k)))abs++;for(const q of S.qs){const r=p.res[q.id];if(!r)continue;if(r.err)err++;if(hasT(r)&&!r.tok&&PF.uncT(r.text))unc++;if(r.amb&&!r.checked)amb++;if(r.none)none++}});return{unc,amb,err,abs,none}},
 /* 학생 목록의 '👤 이름 보기'(화면에서만): 가림 칸 부분만 보여 줌 */
 hdHtml(p){const N=PF.nameAt(p);if(!N)return'';const{g,m}=N,ar=g.h/g.w;
  return`<div class="hdw"><div class="hd" style="aspect-ratio:${(m.w).toFixed(4)}/${(m.h*ar).toFixed(4)}"><img src="${g.img}" style="width:${100/m.w}%;left:${-m.x/m.w*100}%;top:${-m.y/m.h*100}%"></div><small>화면 표시용 · API로 보내지 않음</small></div>`},
 /* 이름 칸 = 가림이 있는 첫 쪽의 맨 위 칸 */
 nameAt(p){const G=pgsOf(p);for(let k=0;k<G.length;k++){const m=PF.masks(k+1,G[k]).slice().sort((a,b)=>a.y-b.y)[0];if(m)return{g:G[k],m}}return null},
 uncT:t=>/\(\?\)|[□�]|\[(불명|판독)|판독\s*불가/.test(String(t||'')),
 show(k){S.pfAdv=true;LISTON=true;$('#ff').value=k=='unc'?'unc':k=='amb'?'amb':k=='abs'?'abs':'';$('#qf').value='';$('#pf').value='';PG=0;render();if(k=='err')msg('빨간 오류 표시 답안을 확인하세요.');setTimeout(()=>$('#list')?.scrollIntoView?.({block:'start'}),50)},
 okA(){const a=AG();a.ok={...(a.ok||{}),A:true};save();render();msg('이 평가 기준으로 채점합니다. 활동지 양식과 학생 활동지를 올리세요.')},
 /* ===== ① 평가계획서 ===== */
 async planUp(f){if(!f)return;msg(`평가계획서 읽는 중… (${f.name})`);let txt='';try{txt=await docText(f)}catch(e){throw e}
  const plain=/\.(txt|md)$/i.test(f.name),has=txt.replace(/\s/g,'').length>(plain?20:150),c=[{type:'text',text:`학교 평가계획서(또는 수행평가 채점기준표)에서 수행평가 영역을 모두 찾아 JSON만 출력하세요.
{"areas":[{"name":"수행평가 영역명(평가 영역명·과제명)","pts":만점 숫자,"std":"관련 성취기준 코드(쉼표로)","how":"평가 방법 요약 120자 이내","elements":[{"name":"평가 요소","levels":[{"n":"수준 이름(A·B·C·상·중·하 등 표에 적힌 그대로)","pts":점수 숫자 또는 null,"d":"이 수준의 채점 기준 문장(표의 글 그대로)"}]}],"base":기본점수 숫자 또는 null,"none":미제출 점수 숫자 또는 null,"notes":"표 아래 유의사항·감점 규칙(없으면 빈 문자열)"}]}
규칙:
- 지필평가(정기시험)는 빼고 수행평가만. 영역마다 '세부 평가 기준' 표(평가요소 × 수행수준 × 배점)를 elements로 옮기세요.
- 한 평가 요소 안에 ①② 같은 하위 항목이 따로 배점되어 있으면 하위 항목을 각각 평가 요소로 쓰세요(이름 앞에 상위 요소 이름을 붙임).
- 수준 기준이 '필수 확인 항목 N개 포함·충족'처럼 표의 다른 칸에 적힌 체크리스트·필수 항목을 가리키면, 그 항목 목록을 평가 요소 이름이나 각 수준 설명(d)에 반드시 함께 옮기세요(예: "필수 확인 항목 5개 포함 — 생물의 이름, 분류학적 위치(문·강), 서식지, 특징 3가지, 사진·그림").
- 성취수준(A~E) 설명 표는 채점 기준이 아니니 elements에 넣지 마세요.
- 점수는 표에 적힌 숫자만. 없는 내용은 지어내지 마세요. 교사 이름 등 개인정보는 옮기지 마세요.${has?'\n\n[문서 글자 — 표는 한 줄이 한 행, 칸은 " | "]\n'+txt.slice(0,40000):''}`}];
  if(!has){if(HWPT.isHwp(f))throw new Error('한글 파일에서 글자를 거의 찾지 못했습니다(그림으로 된 문서일 수 있음). PDF로 저장해 올려 주세요.');if(plain)throw new Error('글 파일에 글자가 거의 없습니다. 평가계획서 내용이 들어 있는지 확인해 주세요.');(await toImgs(f,1.6,12)).forEach(u=>c.push(img(u)))}
  const d=await llm(c,has?'think':'ocr'),A=[].concat(d?.areas||[]).filter(a=>a&&(a.elements||[]).length);
  if(!A.length)throw new Error('평가계획서에서 수행평가 채점기준을 찾지 못했습니다. 채점기준 표가 있는 쪽인지 확인하거나 ✏ 루브릭 보기·고치기에서 📋 표 붙여넣기를 쓰세요.');
  const areas=A.map(a=>({name:String(a.name||'수행평가').trim(),pts:+a.pts||null,std:String(a.std||''),how:String(a.how||''),base:a.base??null,none:a.none??null,notes:String(a.notes||''),
   rub:rubNorm((a.elements||[]).map(e=>({name:e.name,lv:(e.levels||e.lv||[]).map(l=>({n:l.n??l.name,pts:l.pts,range:l.range,d:l.d}))})))})).filter(a=>a.rub.length);
  S.plan={name:f.name,at:Date.now(),areas,pick:PF.best(areas)};PF.pick(S.plan.pick,true);
  const a=areas[S.plan.pick],miss=a.rub.reduce((n,e)=>n+e.lv.filter(l=>l.pts==='').length,0);
  if(!miss){const a2=AG();a2.ok={...(a2.ok||{}),A:true}}/* v29: 점수가 다 있으면 '이 기준으로 채점' 확인을 생략(① 카드에서 언제든 고침) */
  msg(`평가계획서에서 수행평가 ${areas.length}개를 읽고 "${a.name}"(평가 요소 ${a.rub.length}개 · ${rubMax({rub:a.rub})}점)을 넣었습니다.${areas.length>1?' 다른 영역이면 아래 목록에서 바꾸세요.':''}${miss?` 점수가 없는 수준 ${miss}개는 ✏ 루브릭에서 채우세요.`:''}`)},
 /* 영역 고르기: 평가 제목·활동지 글자와 겹치는 낱말이 가장 많은 영역 */
 best(areas){if(areas.length<2)return 0;const w=s=>new Set(String(s||'').replace(/[^가-힣A-Za-z0-9]+/g,' ').split(' ').filter(x=>x.length>=2)),T=w((WSCUR?.title||'')+' '+(S.sheet?.text||''));
  const sc=areas.map(a=>{const W=w(a.name+' '+a.how);let n=0;for(const x of W)for(const t of T)if(t.includes(x)||x.includes(t)){n++;break}return n});const m=Math.max(...sc);return Math.max(0,sc.indexOf(m))},
 pick(k,quiet){const P=S.plan;if(!P?.areas?.[k])return;P.pick=k;const a=P.areas[k];
  const crit=[a.base!=null?`기본점수(각 평가 요소 최저 수준 점수의 합): ${a.base}점`:'',a.none!=null?`미제출(자발적 미참여·백지 제출): ${a.none}점`:'',a.notes].filter(Boolean).join('\n');
  let q=S.qs.find(x=>isRub(x));if(!q){q={id:'1',type:'rubric',text:'',kw:'',ans:'',sim:'',crit:'',pts:0,hasQ:false,rub:[]};S.qs.push(q)}
  const old=JSON.stringify(q.rub||[]);Object.assign(q,{text:a.name,rub:clone(a.rub),crit,pts:rubMax({rub:a.rub})});
  if(old!==JSON.stringify(q.rub)){const a2=AG();if(a2.ok)delete a2.ok.A}
  PF.autoTpl();save();render();if(!quiet)msg(`"${a.name}" 기준으로 바꿨습니다.`)},
 /* ===== ② 활동지 양식 ===== */
 async sheetUp(fs){const f=fs[0];if(!f)return;msg(`활동지 양식 읽는 중… (${f.name})`);const th=[];let n=0,txt='',boxes=[];
  if(/\.pdf$/i.test(f.name)){const p=await pdfOpen(await f.arrayBuffer());n=Math.min(p.numPages,12);
   for(let i=1;i<=n;i++){const g=await p.getPage(i),v=g.getViewport({scale:1.25}),c=document.createElement('canvas');c.width=v.width;c.height=v.height;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);await pdfDraw(g,x,v);th.push(c.toDataURL('image/jpeg',.8));c.width=0;
    try{const tc=await g.getTextContent(),v1=g.getViewport({scale:1});const it=tc.items.filter(t=>String(t.str||'').trim()).map(t=>({s:t.str,x:t.transform[4]/v1.width,y:1-(t.transform[5]+(t.height||Math.abs(t.transform[3])))/v1.height,w:(t.width||0)/v1.width,h:(t.height||Math.abs(t.transform[3]))/v1.height}));txt+=it.map(t=>t.s).join(' ')+'\n';boxes.push(...PF.textMask(it,i))}catch{}
    g.cleanup()}await p.destroy()}
  else{for(const x of fs.slice(0,12)){th.push(await PF.small(await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(x)})))}n=th.length}
  if(!n)throw new Error('활동지에서 쪽을 읽지 못했습니다.');
  const ink=[];for(const u of th)ink.push(await inkOf(u));const mx=Math.max(...ink),use=[];ink.forEach((v,k)=>{if(v>=Math.max(.04,mx*.08))use.push(k+1)});/* 거의 빈 쪽(양면 스캔 뒷면 등)은 처음부터 '채점 안 함' */if(!use.length)use.push(1);
  const masks=boxes.length?PF.nameKind(boxes):await PF.tplMasks(th);
  PF.ED={name:f.name,n,pps:n,use,masks,th,text:txt.slice(0,3000),auto:boxes.length?'text':'line',ink};PF.edOpen(true)},
 async small(u){const im=await load(u),k=Math.min(1,1000/im.width),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);const o=c.toDataURL('image/jpeg',.8);c.width=0;return o},
 /* PDF 글자에서 '학번·이름·성명·기자명·작성자' 줄을 찾아 그 줄 전체(좌우 끝까지)를 가림 */
 textMask(it,pg){const L=[];for(const t of it){const l=L.find(l=>Math.abs(l.y-t.y)<.006);if(l)l.t.push(t);else L.push({y:t.y,t:[t]})}
  const out=[];for(const l of L){l.t.sort((a,b)=>a.x-b.x);const s=l.t.map(t=>t.s).join('');if(!/학번|이름|성명|학년반|반번호|기자명|작성자|\)반\(\)번/.test(s.replace(/\s+/g,'')))continue;/* 학번·이름 줄, 기사 '기자명'·보고서 '작성자' 줄 등 */
   const y1=Math.min(...l.t.map(t=>t.y)),y2=Math.max(...l.t.map(t=>t.y+t.h)),h=y2-y1;out.push({pg,x:.03,y:Math.max(0,y1-h*1.3),w:.94,h:Math.min(1,h*3.6)})}
  return out},
 /* 스캔(글자 없음): 1쪽 위쪽 45% 에서 학번·이름 칸을 짐작함. 짐작일 뿐이라 AI 로 보내기 전에 꼭 maskAsk 로 선생님이 봄.
    2026-12-24: 이름 칸에 칸막이가 없으면 1번 문항의 표를 이름 칸으로 잡아 이름은 그대로 나가고 답이 지워졌음 → 칸막이가 같은 줄이 셋 이상 이어지면 문항 표로 보고, 가림은 그 위에서만 찾음 */
 async lineMask(u){try{const im=await load(u),W=600,H=Math.round(im.height*W/im.width),c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0,W,H);const d=x.getImageData(0,0,W,H).data;c.width=0;
   return PF.nameBand((i,y)=>{const k=(y*W+i)*4;return d[k]*.3+d[k+1]*.59+d[k+2]*.11<225},W,H)}catch{return{pg:1,x:.03,y:0,w:.94,h:.14}}},
 two:({up,sure,cx,...m})=>up?[m,up]:[m],
 /* dk(x,y) = 어두운 점인지. 화면 없이 셈만(tests/exam-ink.test.cjs) */
 nameBand(dk,W,H){const x0=Math.round(W*.04),x1=Math.round(W*.96),L=[];let on=-1;
  for(let y=0;y<H*.45;y++){let best=0,run=0,gap=0;for(let i=x0;i<x1;i++){if(dk(i,y)){run+=1+gap;gap=0}else if(++gap>2){run=0;gap=0}if(run>best)best=run}/* 가로선 = 길게 이어진 어두운 점(글씨는 짧게 끊김) */
   const ln=best>(x1-x0)*.2;if(ln&&on<0)on=y;if(!ln&&on>=0){L.push([on,y-1]);on=-1}}
  /* 선과 선 사이 줄마다: 높이 비율 g, 세로 칸막이 자리 cx·수 cl(양쪽 테두리 포함) */
  const R=[];for(let k=0;k+1<L.length;k++){const a=L[k][1]+2,b=L[k+1][0]-2;let cx=[],prev=-9;
   if(b-a>=4)for(let i=x0;i<x1;i++){let n=0;for(let y=a;y<b;y++)if(dk(i,y))n++;if(n>(b-a)*.75){if(i-prev>2)cx.push(i/W);prev=i}}
   R.push({g:(L[k+1][0]-L[k][1])/H,cx,cl:cx.length,top:L[k][0]/H,bot:L[k+1][1]/H})}
  const low=r=>r.g>=.012&&r.g<=.07,box=(a,b)=>({pg:1,x:.03,y:Math.max(0,a-.004),w:.94,h:b-Math.max(0,a-.004)+.004});
  let tab=1;/* 처음 만나는 문항 표의 위쪽 */
  for(let k=0;k<R.length;k++){if(R[k].cl<3)continue;let e=k;while(e+1<R.length&&R[e+1].cl===R[k].cl)e++;
   if(e-k<2&&R[k].top<.25&&R.slice(k,e+1).every(low)){const m={...box(R[k].top,R[e].bot),sure:1,cx:R[k].cx},u=R.slice(0,k).find(r=>low(r)&&r.cl===2);/* 위에 한 칸짜리 네모가 또 있으면 어느 쪽이 이름 칸인지 모름(제목 네모+이름 표, 이름 네모+두 줄 표 문항) → 둘 다 가림(점검 60) */
    if(u)m.up=box(u.top,u.bot);return m}
   tab=R[k].top;break}
  /* v42.1: 칸 나눔 선이 없는 이름 줄(네모 한 칸)도: 문항 표보다 위에서 첫 '선과 선 사이 좁은 줄' */
  const one=R.find(r=>low(r)&&r.bot<=tab+.002);if(one)return box(one.top,one.bot);
  return{pg:1,x:.03,y:0,w:.94,h:tab<1&&tab>=.06?Math.min(.2,tab-.006):.14}},
 edGo(){go(()=>PF.edSave())},
 cleanM:M=>M.map(m=>({pg:m.pg,x:+(+m.x).toFixed(4),y:+(+m.y).toFixed(4),w:+(+m.w).toFixed(4),h:+(+m.h).toFixed(4),...(m.k==='name'?{k:'name'}:{})})),
 /* 양식 편집 창: 쪽 고르기·가림 칸 그리기(끌기)·지우기 */
 edOpen(fresh){if(!fresh){if(!S.sheet)return;PF.ED=clone(S.sheet)}const d=$('#pfd');PF.edRender();if(!d.open)d.showModal()},
 edRender(){const E=PF.ED;if(!E)return;const used=S.pages.some(p=>!p.skip);
  $('#pfdb').innerHTML=`<div class="f" style="gap:10px;flex-wrap:wrap"><b>${esc(E.name||'')}</b><span>양식 ${E.n}쪽</span>
   <label class="f" style="gap:4px" title="스캔한 PDF에서 학생 한 명이 차지하는 쪽수. 양면 스캔으로 빈 뒷면이 끼면 그만큼 더합니다">학생 한 명 스캔 쪽수 <select onchange="PF.ED.pps=+this.value;PF.edRender()">${Array.from({length:12},(_,k)=>k+1).map(v=>`<option${v==E.pps?' selected':''}>${v}</option>`).join('')}</select></label>
   <span class="hint">채점에 쓰는 쪽: <b>${E.use.join('·')||'없음'}</b>쪽 · 가림 ${E.masks.length}칸</span>
   <label class="f" style="gap:4px" title="이름 칸(No. 표시)의 흰색 위에 학생 번호(No.007)를 찍어 AI·화면에서 누구 것인지 번호로만 봅니다. 번호와 이름의 짝은 이 기기의 명렬에만 있습니다"><input type="checkbox"${E.stamp!==false?' checked':''} onchange="PF.ED.stamp=this.checked;PF.edRender()"> 이름 칸에 일련번호 도장 찍기</label>
   <label class="f" style="gap:4px" title="AI·화면에 보일 모습 그대로(가림 칸은 흰색, 이름 칸은 번호 도장) 봅니다"><input type="checkbox"${E.pv?' checked':''} onchange="PF.ED.pv=this.checked;PF.edRender()"> 👁 가린 모습 보기</label></div>
   ${E.pv&&E.ask?`<div class="pfpv"><b>가린 모습을 확인하세요.</b><span>학생 이름·학번이 칸 밖으로 보이지 않으면 저장하세요. 보이면 [가린 모습 보기]를 끄고 칸을 넓히세요. (손글씨가 칸 밖에 쓰인 것은 막을 수 없습니다)</span><span style="flex:1"></span><button class="btn" onclick="PF.ED.ok=1;PF.edGo()">✓ 이름이 안 보여요 · 저장</button></div>`:''}
   <p class="hint" style="margin:4px 0">쪽 제목을 눌러 <b>채점에 쓸지</b> 정하고, 쪽 위를 <b>끌어서</b> 개인정보(학번·이름) 가림 칸을 그리세요. 빨간 칸은 흰색으로 지워져 AI로 보내지지 않습니다. ${E.auto=='text'?'글자에서 학번·이름 줄을 찾아 가림 칸을 미리 넣었습니다.':'스캔이라 1쪽 위쪽 표 줄을 가림 칸으로 넣었습니다 — 맞는지 보고 고치세요.'}${used?' <b style="color:#b45309">이미 올린 학생에게도 쓸지는 저장할 때 가린 모습을 보고 정합니다.</b>':''}</p>
   <div class="pfeg${E.pv&&E.ask?' big':''}">${E.th.map((u,k)=>{const on=E.use.includes(k+1);return`<div class="pfe${on?'':' off'}"><label class="pfet"><input type="checkbox"${on?' checked':''} onchange="PF.tgUse(${k+1},this.checked)"> ${k+1}쪽 ${on?'채점에 씀':'<b>채점 안 함</b>'}${E.ink&&E.ink[k]<Math.max(.04,Math.max(...E.ink)*.08)?' <small>(빈 쪽)</small>':''}</label>
    <div class="pfei${E.pv?' pv':''}${E.pv&&E.stamp===false?' ns':''}" data-pg="${k+1}" onpointerdown="${E.pv?'':'PF.down(event)'}"><img src="${u}" draggable="false">${E.masks.map((m,j)=>m.pg==k+1?`<i class="${m.k==='name'?'nm':''}" style="left:${m.x*100}%;top:${m.y*100}%;width:${m.w*100}%;height:${m.h*100}%"><button onpointerdown="event.stopPropagation()" onclick="PF.ED.masks.splice(${j},1);PF.edRender()" title="이 가림 칸 지우기">×</button><button class="stp" onpointerdown="event.stopPropagation()" onclick="PF.ED.masks[${j}].k=PF.ED.masks[${j}].k==='name'?'':'name';PF.edRender()" title="${m.k==='name'?'이름 칸: 흰색 위에 일련번호 도장을 찍습니다. 누르면 가림만':'가림만 합니다. 누르면 이 칸을 이름 칸(일련번호 도장)으로'}">${m.k==='name'?'No.':'∅'}</button></i>`:'').join('')}</div></div>`}).join('')}</div>`},
 tgUse(pg,on){const E=PF.ED;E.use=on?[...new Set([...E.use,pg])].sort((a,b)=>a-b):E.use.filter(x=>x!==pg);PF.edRender()},
 down(e){const el=e.currentTarget,r=el.getBoundingClientRect(),pg=+el.dataset.pg,sx=(e.clientX-r.left)/r.width,sy=(e.clientY-r.top)/r.height,t=document.createElement('i');t.className='tmp';el.appendChild(t);el.setPointerCapture?.(e.pointerId);e.preventDefault();
  let b={x:sx,y:sy,w:0,h:0};const mv=ev=>{const x=Math.min(1,Math.max(0,(ev.clientX-r.left)/r.width)),y=Math.min(1,Math.max(0,(ev.clientY-r.top)/r.height));b={x:Math.min(sx,x),y:Math.min(sy,y),w:Math.abs(x-sx),h:Math.abs(y-sy)};Object.assign(t.style,{left:b.x*100+'%',top:b.y*100+'%',width:b.w*100+'%',height:b.h*100+'%'})};
  const up=()=>{el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);t.remove();if(b.w>.01&&b.h>.005){PF.ED.masks.push({pg,...b,k:PF.ED.masks.some(m=>m.k==='name')?'':'name'});PF.edRender()}};el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up)},
 async edSave(){const E=PF.ED;if(!E.use.length)return appAlert('채점에 쓸 쪽을 하나 이상 고르세요.');if(Math.max(...E.use)>E.pps)return appAlert(`채점에 쓰는 쪽(${Math.max(...E.use)}쪽)이 학생 한 명 스캔 쪽수(${E.pps}쪽)보다 큽니다.`);
  if(!E.masks.length&&!await appConfirm('개인정보 가림 칸이 없습니다. 학번·이름이 AI로 보내질 수 있습니다. 그대로 저장할까요?'))return;
  /* v44.11 저장 전에 한 번 '가린 모습'을 보여 주고 [이름이 안 보여요]를 눌러야 저장(공유 준비: 이름 가림 확인) */
  const up=S.pages.some(p=>!p.skip);if(E.masks.length&&!E.ok&&!up){E.pv=1;E.ask=1;PF.edRender();$('#pfdb').scrollTop=0;return}
  const old=S.sheet,J=(m,s)=>JSON.stringify([PF.cleanM(m||[]),s!==false]),nm=J(old?.masks,old?.stamp)!==J(E.masks,E.stamp),nu=old&&String(old.use)!==String(E.use.slice().sort((a,b)=>a-b));S.sheet={name:E.name,n:E.n,pps:E.pps,use:E.use.slice().sort((a,b)=>a-b),masks:PF.cleanM(E.masks),stamp:E.stamp!==false,th:E.th,text:E.text||old?.text||'',at:Date.now(),nk:1};
  const op=S.pps;S.pps=S.sheet.pps;S.grp=S.sheet.pps>1?'seq':(S.grp||'seq');PF.autoTpl();$('#pfd').close();await save();render();
  if(op!==S.pps&&rgNeed()&&await appConfirm(`학생 한 명 쪽수를 ${S.pps}쪽으로 바꿨습니다. 이미 올린 답안지도 ${S.pps}쪽씩 다시 묶을까요?\n(묶음이 바뀐 학생은 채점 결과를 비웁니다. [취소]하면 나중에 📑 쪽 묶음 확인의 "다시 묶기"로 할 수 있습니다.)`))await regroup(S.pps);
  /* 이미 올린 학생에게도 쓸지: 가림이 바뀌었으면 모두의 가린 모습을 보여 주고, 채점할 쪽만 바뀌었으면 다시 읽을지 물음 */
  let rc=0;if(up){const D=S.pages.filter(p=>!p.skip).flatMap(p=>Object.values(p.res||{})).filter(r=>r.key&&KG.done(r)),redo=nu&&D.length?await KG.ask(D.length):'';if(redo==='all')D.forEach(r=>KG.mark(r,redo));await PF.askMasks({all:nm,redo});rc=await recropRun()}
  if(S.plan?.areas?.length>1&&!old){const k=PF.best(S.plan.areas);if(k!==S.plan.pick)PF.pick(k,true)}
  msg(`활동지 양식을 저장했습니다: 학생 한 명 ${S.sheet.pps}쪽 · 채점 ${S.sheet.use.join('·')}쪽 · 가림 ${S.sheet.masks.length}칸. ${S.pages.some(p=>!p.skip)?`새로 올리는 활동지부터 이 양식을 씁니다.${rc?` 바뀐 답안 ${rc}건은 다시 채점하면 새로 읽습니다.`:''}`:'학생 활동지를 올리면 바로 채점합니다.'}`)},
 /* ===== ③ 학생 활동지 → 자동 채점 ===== */
 rubOk(){const R=S.qs.flatMap(q=>isRub(q)?(q.rub||[]):[]);return R.length>0&&R.every(e=>(e.lv||[]).length&&e.lv.every(l=>l.pts!==''&&l.pts!=null&&isFinite(+l.pts)))},
 async stuUp(fs,pre,fin){/* v42.2: pre = 한 번에 올리기(auto)에서 방금 이 스캔으로 양식·쪽수를 정함 → 쪽수 질문·쪽 모양 분석을 또 하지 않음 */
  if(pre&&pfOn()){}else if(!pfOn()||S.sheet?.auto&&!S.pages.some(p=>!p.skip))await PF.sheetFromScans(fs,S.sheet?.text||'');
  else if(!S.pages.some(p=>!p.skip)){const v=await PF.askPps(S.sheet.pps||S.pps||1,0);if(v!==S.sheet.pps){sheetResize(v);S.pps=v;if(v>1)S.grp='seq';await save()}}/* v42: 양식을 올렸어도 처음 올릴 때 학습지 쪽수 확인 *//* v29: 양식을 안 올렸으면 학생 스캔에서 쪽수·채점 쪽·가림을 정함(창 없이, 결과는 알림으로) */
  if(!S.qs.length)return appAlert('먼저 ① 평가계획서를 올려 평가 기준을 넣으세요.');
  /* v29: 기준에 점수가 다 있으면 확인 단추 없이 채점 */if(PF.rubOk()){const a=AG();a.ok={...(a.ok||{}),A:true}}
  PF.autoTpl();PF.lastOdd=0;RUN.lab='📥 학생 활동지 올리기 (쪽 나누기·가림)';const had=new Set(S.pages),cur=S.cur;await upPages(fs);
  /* 올린 학생의 이름 가림 확인. 취소하면 방금 올린 것만 빼고 앞 반은 그대로 */if(!await PF.askMasks()){S.pages=S.pages.filter(p=>had.has(p));S.cur=cur;if(await save())gcImgs();render();throw new Error(PF.NOASK)}if(stop)return;
  if(fin){await fin();if(stop)return}
  await NM.run();/* v31 학번·이름 읽기·대조(이 기기 안에서) */if(stop)return;
  await DUP.scan();/* v33 두 번 올린 답안은 채점에서 뺌 */
  if(PF.lastOdd)return msg(`쪽수가 다르거나 자리를 못 찾은 쪽이 ${PF.lastOdd}건 있어 채점을 시작하지 않았습니다. 📑 쪽 묶음 확인에서 고친 뒤 🤖 채점 이어서를 누르세요.`);
  if(!((S.auto||{}).ok||{}).A){render();return msg('학생 활동지를 올렸습니다. ① 평가 기준을 확인하고 "✔ 이 기준으로 채점"을 누르면 채점을 시작합니다.')}
  setTimeout(()=>agentGo(),30)},
 /* 수행평가 여러 쪽 전사: 쪽마다 이미지를 따로 보내 손글씨가 작아지지 않게. 확실하지 않은 글자는 (?)로 표시하고 계속 */
 async ocr(r,q,force){r.marks=[];delete r.dedK;const im=await load(r.crop),H=r.parts,gap=r.gap||0,U=[],ABS=[],p=S.pages.find(x=>x.res&&x.res[q.id]===r),PG=p?pgsOf(p):[],US=(S.sheet?.use||[]).slice().sort((a,b)=>a-b);let y=0,blank=true;
  /* v28 차시 미제출: 학생이 내지 않은 쪽(📭 자리 표시 쪽)은 AI로 보내지 않고 전사에 "[N쪽] (미제출 — 이 쪽 없음)"으로 적음 */
  for(const[k,h]of H.entries()){const pg=r.pgs?.[k]??US[k]??k+1;if(PG[pg-1]?.absent){ABS.push(pg);y+=h+gap;continue}
   const c=document.createElement('canvas');c.width=im.width;c.height=h;c.getContext('2d').drawImage(im,0,y,im.width,h,0,0,im.width,h);y+=h+gap;const P=await prep(c.toDataURL('image/jpeg',.92));c.width=0;U.push({u:P.url,pg,part:k});if(!P.blank)blank=false}
  r.abs=ABS;const absT=ABS.map(pg=>`[${pg}쪽] (미제출 — 이 쪽 없음)`).join('\n');
  if(!U.length){r.text='';r.ocr=true;r.blank=true;return}/* 쓰는 쪽을 모두 내지 않음 → 미제출(평가계획서 미제출 점수) */
  if(chk('blank')&&blank&&!force){r.text='';r.ocr=true;r.blank=true;return}r.blank=false;ocrN++;
  const L=U.map(x=>x.pg).join('·'),intro=`한국 고등학교 수행평가 활동지 판독 보조. 이미지 ${U.length}장은 한 학생 활동지의 ${L}쪽(순서대로, 인쇄된 양식 + 학생 손글씨)입니다. 채점하지 말고 전사만 하세요.
[활동 — 참고일 뿐, 이 내용에 맞춰 글자를 읽지 마세요] ${q.text||'(없음)'}
${OCRLIT}전사 규칙:
1. 쪽마다 ${U.map(x=>`[${x.pg}쪽]`).join(' ')} 으로 시작하세요(이미지 순서대로 이 쪽 번호를 그대로). 인쇄된 활동 제목은 [활동 1 …]처럼 짧게, 표는 행·열 이름을 붙여 "행 이름 | 열 이름: 손글씨"처럼 어느 칸의 답인지 알 수 있게 쓰세요.
   인쇄된 글: 활동 제목 아래의 조건(개수·제외 대상·분량·형식 등)은 [조건: …]으로 짧게 옮기세요. 배경 안내문은 옮기지 말고, 인쇄된 '예시' 행·예시 답은 [예시: 태양광 발전 (채점 제외)]처럼 이름만 적어 학생 답과 섞이지 않게 하세요.
   학생이 AI를 쓴 과정·프롬프트를 적은 부분(인쇄된 칸이든, 학생이 직접 그린 '프롬프트' 상자·화살표 메모든)은 [학생의 AI 활용 기록: …]으로 본문 답과 구분해 적으세요.
2. 손글씨는 보이는 그대로 모두 전사하세요. 맞춤법·띄어쓰기·오타·내용을 고치거나 보태지 마세요(틀린 개념·용어도 그대로). 손글씨가 없는 쪽은 "[N쪽] (쓴 내용 없음)"으로 쓰세요.
3. 줄을 긋거나 덧칠해 지운 글자는 빼세요. 흰색으로 지워진 칸은 무시하세요.
4. 확실하지 않은 글자는 획 모양에 가장 가까운 글자를 쓰고 바로 뒤에 (?)를 붙이세요(문맥·예상 답에 맞춰 고르지 마세요). 전혀 알아볼 수 없으면 □로 쓰세요. 지어내지 마세요.
5. 그림·도식은 [그림: 보이는 내용 간단히]로 쓰세요.
6. (?)나 □를 붙인 글자마다 그 자리를 "unc"에 적으세요: i = 이미지 번호(1부터), b = [x, y, 너비, 높이] (그 이미지 안 비율 0~1, 글자 주변 넉넉히), t = 그 글자. 없으면 [].
JSON만: {"text":"전사(줄바꿈은 \\n)","unc":[{"i":1,"b":[0.1,0.2,0.15,0.03],"t":"…(?)"}]}`;
  const C=[...U.map(x=>img(x.u)),{type:'text',text:intro}],d=await llm(C,'ocr');r.text=String(d.text||'');await XO.run(r,C);r.text=[r.text,absT].filter(Boolean).join('\n');r.ocr=true;
  r.marks=PF.boxes(d.unc,U,'unc')},
 /* v31 스캔 위 표시: AI가 준 상자(이미지 i 안 비율) → 잘라 붙인 답안 그림(r.crop) 안의 쪽 조각(part) 기준으로 저장 */
 boxes(L,U,k){return(Array.isArray(L)?L:[]).slice(0,30).map(m=>{const u=U[(+m?.i||0)-1],b=(m?.b||[]).map(Number);if(!u||!String(m.t||'').trim()||b.length!==4||b.some(v=>!isFinite(v)))return null;const c=v=>Math.max(0,Math.min(1,v));
   return{k,part:u.part??0,x:c(b[0]),y:c(b[1]),w:Math.max(.02,Math.min(1-c(b[0]),b[2])),h:Math.max(.015,Math.min(1-c(b[1]),b[3])),t:String(m.t||'').slice(0,40)}}).filter(Boolean)},
 /* 답안 그림을 쪽 조각으로 나눈 그림(가림 칸은 이미 흰색) — 미제출 쪽은 뺌 */
 async cuts(r,p){const im=await load(r.crop),H=r.parts||[im.height],gap=r.gap||0,PG=p?pgsOf(p):[],US=(S.sheet?.use||[]).slice().sort((a,b)=>a-b),U=[];let y=0;
  for(const[k,h]of H.entries()){const pg=r.pgs?.[k]??US[k]??k+1;if(PG[pg-1]?.absent){y+=h+gap;continue}const c=document.createElement('canvas');c.width=im.width;c.height=h;c.getContext('2d').drawImage(im,0,y,im.width,h,0,0,im.width,h);y+=h+gap;U.push({u:(await prep(c.toDataURL('image/jpeg',.9))).url,pg,part:k});c.width=0}return U},
 /* 수준 판단이 애매한 답: 그 부분(ambQ)이 스캔 어디인지 찾아 표시 */
 async locate(r,p){if(!r?.amb||!r.ambQ||r.ambLoc||!r.crop||/미제출|이 쪽 없음/.test(r.ambQ))return;r.ambLoc=1;const U=await PF.cuts(r,p);if(!U.length)return;
  const d=await llm([...U.map(x=>img(x.u)),{type:'text',text:`${INJ}\n이미지 ${U.length}장은 한 학생 활동지(개인정보는 흰색으로 지움)입니다. 아래 학생 글이 손글씨로 쓰인 자리를 찾으세요.\n${stuT(r.ambQ)}\nJSON만: {"i":이미지 번호(1부터, 못 찾으면 0),"b":[x,y,너비,높이](그 이미지 안 비율 0~1)}`}],'ocr');
  r.marks=[...(r.marks||[]).filter(m=>m.k!=='amb'),...PF.boxes(+d?.i?[{...d,t:r.ambQ}]:[],U,'amb')]},
 async locAll(){const L=[];for(const p of S.pages){if(p.skip)continue;for(const q of S.qs){const r=p.res[q.id];if(r?.amb&&!r.checked&&r.ambQ&&!r.ambLoc&&r.crop)L.push([p,r])}}if(!L.length)return;let n=0;
  await pool(L,conc(),async([p,r])=>{if(stop)return;msg(`⚠ 애매한 부분을 스캔에서 찾는 중… ${++n}/${L.length}`);try{await PF.locate(r,p)}catch(e){console.warn('locate',e)}});await save()},
 /* 화면: 답안 그림 위에 ❓(불확실한 글자)·⚠(애매한 부분) 상자 */
 markHtml(r,i,qid,big){const M=r?.marks||[];if(!M.length)return'';const H=r.parts||[1],gap=r.gap||0,T=H.reduce((a,x)=>a+x,0)+gap*(H.length-1),off=k=>H.slice(0,k).reduce((a,x)=>a+x+gap,0);
  return M.map((m,j)=>{const h=H[m.part]??H[0],top=(off(m.part)+m.y*h)/T*100,hh=m.h*h/T*100;let b,tt,x='';
   if(m.k=='ded'){const e=(r.elems||[]).find(z=>z.no===m.e);if(!e||e.got==null||+e.got>=+e.max)return'';b=`${esc(e.no)} −${DED.pt(e)}`;tt=`➖ 감점 ${e.no} −${DED.pt(e)}점: ${e.why||''}${e.q?` — “${e.q}”`:''}`;if(big&&e.why)x=`<span class="dw">${esc(e.why)}</span>`}
   else{b=m.k=='amb'?'⚠':'❓';tt=(m.k=='amb'?'⚠ 수준 판단이 애매한 부분: ':'❓ 확실하지 않은 글자: ')+m.t}
   return`<i class="mk ${m.k}" data-k="${j}"${i!=null?` onclick="event.stopPropagation();ZE.open(${i},${ja(qid)},${j})"`:''} style="left:${m.x*100}%;top:${top}%;width:${m.w*100}%;height:${hh}%" title="${esc(tt)}"><b>${b}</b>${x}</i>`}).join('')},
 /* 쓰는 쪽을 모두 내지 않은(빈) 수행평가 답안 = 평가계획서의 미제출 점수(없으면 null → 0점) */
 noneSc(q){if(!pfOn()||!isRub(q))return null;const a=S.plan?.areas?.[S.plan.pick];const v=a?.none;return v!=null&&v!==''&&isFinite(+v)?+v:null},
 /* ===== v28 차시 미제출: 쪽 모양으로 학생별 쪽 맞추기 =====
    학생 활동지 스캔을 '양식 몇 쪽'인지 쪽 모양(축소 명암)으로 알아내, 학생마다 1~N쪽 자리에 맞춰 묶음. 빠진 쪽은 📭 자리 표시 쪽으로 채워 뒤 학생이 밀리지 않게.
    기준 모양: ① 활동지 양식 그림 ② 올린 스캔을 N쪽씩 자른 평균 — 둘 다 해 보고 더 잘 맞는 쪽을 씀. 모양이 구별되지 않으면 null(예전처럼 N쪽씩) */
 async align(A,mode,P){if(!pfOn()||!(P>=2)||A.length<1)return null;const sh=S.sheet,TH=sh.th||[],D=24*34;
  const sig=[],ink=[];for(const[t,a]of A.entries()){if(t%10==0)msg(`쪽 모양 비교 중… ${t+1}/${A.length}쪽`);sig.push(await pgSig(a.rec));ink.push(a.ink??(a.ink=await inkOf(a.rec.img)))}
  const tSig=[],tInk=[];for(let k=0;k<P;k++){if(TH[k]){tSig.push(await pgSig({img:TH[k],imgId:'th'+k+'@'+sh.at}));tInk.push(await inkOf(TH[k]))}else{tSig.push(null);tInk.push(1)}}
  const BLK=PF.blankT(ink),isB=t=>ink[t]<BLK,tB=k=>tInk[k]<.02&&!sh.use.includes(k+1);/* 빈 뒷면 자리(양식에서 거의 빈 쪽·채점 안 함) */
  const NT=PF.nameTab(A,TH,P,isB);
  const norm=v=>{let q=0;for(const x of v)q+=x*x;q=Math.sqrt(q)||1;return v.map(x=>x/q)};
  const mean=I=>{if(!I.length)return null;const m=new Float32Array(D);for(const t of I){const v=sig[t];for(let k=0;k<D;k++)m[k]+=v[k]}return norm(m)};
  const LAM=.3,NEW=.05;
  const decode=R=>{const sim=(t,k)=>isB(t)?(tB(k)?.9:.05):tB(k)?0:R[k]?corr(sig[t],R[k]):0,N=A.length,S0=P;/* 상태 P = 아직 시작 전 */
   let dp=new Float64Array(P+1).fill(Infinity);dp[S0]=0;const back=[];
   for(let t=0;t<N;t++){const nd=new Float64Array(P+1).fill(Infinity),bk=new Int16Array(P+1).fill(-2),drop=isB(t)?.15:2;
    for(let s=0;s<=P;s++){if(dp[s]+drop<nd[s]){nd[s]=dp[s]+drop;bk[s]=-1-s-1000}}/* 버림(빈 뒷면 등) */
    for(let j=0;j<P;j++){const e=1-sim(t,j);for(let s=0;s<=P;s++){if(dp[s]===Infinity)continue;let c;
      if(s===S0)c=LAM*j;else if(j>s)c=LAM*(j-s-1);else{if(mode!=='seq')continue;c=LAM*(P-1-s)+LAM*j+NEW}
      const v=dp[s]+c+e;if(v<nd[j]){nd[j]=v;bk[j]=s}}}
    dp=nd;back.push(bk)}
   let best=Infinity,bs=S0;for(let s=0;s<=P;s++){const v=dp[s]+(s===S0?0:LAM*(P-1-s));if(v<best){best=v;bs=s}}
   const path=new Array(N);let s=bs;for(let t=N-1;t>=0;t--){const b=back[t][s];if(b<=-1000){path[t]=-1;s=-(b+1000)-1}else{path[t]=s;s=b}}
   return{path,cost:best/N,sim}};
  /* v42: 학생 안에서 쪽 순서가 바뀌어도 되게(장 순서가 바뀐 스캔 3·1·2쪽 등): 상태 = 지금 학생이 이미 채운 자리 집합.
     같은 자리가 또 나오면 새 학생, 순서가 거꾸로면 작은 벌점, 빠진 자리는 학생을 닫을 때 벌점 */
  const decodeM=(R,O)=>{const sm=(t,k)=>isB(t)?(tB(k)?.9:.05):tB(k)?0:R[k]?corr(sig[t],R[k]):0,sim=O?(t,k)=>sm(t,O[k]):sm,N=A.length,M=1<<P,SW=.12,pc=m=>{let c=0;while(m){c+=m&1;m>>=1}return c};
   let dp=new Float64Array(M).fill(Infinity);dp[0]=0;const BP=[],BJ=[];
   for(let t=0;t<N;t++){const nd=new Float64Array(M).fill(Infinity),bp=new Int32Array(M).fill(-1),bj=new Int16Array(M).fill(-1),drop=isB(t)?.15:2;
    for(let m=0;m<M;m++){const v0=dp[m];if(v0===Infinity)continue;if(v0+drop<nd[m]){nd[m]=v0+drop;bp[m]=m;bj[m]=-1}
     const hi=m?31-Math.clz32(m):-1,miss=m?P-pc(m):0;
     for(let j=0;j<P;j++){const e=1-sim(t,j);
      if(m&&!(m>>j&1)){const nm=m|1<<j,v=v0+e+(j<hi?SW:0);if(v<nd[nm]){nd[nm]=v;bp[nm]=m;bj[nm]=j}}
      if(m===0||mode==='seq'){const nm=1<<j,v=v0+e+(m?NEW+LAM*miss:0);if(v<nd[nm]){nd[nm]=v;bp[nm]=m;bj[nm]=j+100}}}}
    dp=nd;BP.push(bp);BJ.push(bj)}
   let best=Infinity,bm=0;for(let m=0;m<M;m++){const v=dp[m]+(m?LAM*(P-pc(m)):0);if(v<best){best=v;bm=m}}
   const path=new Array(N),start=new Array(N).fill(false);let m=bm;for(let t=N-1;t>=0;t--){const j=BJ[t][m];if(j<0)path[t]=-1;else{path[t]=j%100;start[t]=j>=100}m=BP[t][m]}
   return{path,start,cost:best/N,sim}};
  const DEC=P<=10?decodeM:decode;
  const runFrom=R0=>{let R=R0,d=null;for(let it=0;it<3;it++){d=DEC(R);d.R=R;const R2=[];for(let k=0;k<P;k++){const I=d.path.map((j,t)=>j===k&&!isB(t)?t:-1).filter(t=>t>=0);R2.push(I.length>=2?mean(I):R[k])}R=R2}return d};
  const C=[];if(tSig.some(Boolean))C.push(runFrom(tSig));
  if(mode==='seq'&&A.length>=P*3){let R=[];for(let k=0;k<P;k++)R.push(mean(A.map((a,t)=>t%P===k&&!isB(t)?t:-1).filter(t=>t>=0)));
   if(tSig.every(Boolean))R=await NT.turn(R,tSig);
   C.push(runFrom(R))}
  if(!C.length)return null;let d=C.sort((a,b)=>a.cost-b.cost)[0];const st=await NT.seat(d);if(st)d=runFrom(st);
  /* 믿을 만한지: 맞춘 쪽의 평균 유사도, 다른 자리와의 차이 */
  let sm=0,n=0,amb=0;d.path.forEach((j,t)=>{if(j<0||isB(t))return;const v=d.sim(t,j);let o=-1;for(let k=0;k<P;k++)if(k!==j)o=Math.max(o,d.sim(t,k));sm+=v;n++;if(v-o<.03)amb++});
  if(n&&(sm/n<.35||amb/n>.25))return null;
  const G=[],drops=[];let cur=null,prev=P;d.path.forEach((j,t)=>{if(j<0){drops.push(A[t]);return}if(!cur||(d.start?d.start[t]:j<=prev)){cur=new Array(P).fill(null);G.push(cur)}cur[j]=A[t];prev=j});
  /* v42: 활동지 두 장의 순서가 바뀐 채 스캔된 학생(예: 3쪽·빈 뒷면·1쪽·2쪽)은 [_,_,3] [1,2,_]로 쪼개짐 → 둘 다 모자라고, 뒤 묶음이 모두 앞 묶음보다 앞 쪽이면 한 학생으로 합침 */
  if(mode==='seq')for(let g=0;g+1<G.length;g++){const ks=x=>x.map((v,k)=>v?k:-1).filter(k=>k>=0),ia=ks(G[g]),ib=ks(G[g+1]);
   if(ia.length<P&&ib.length<P&&ia.length&&ib.length&&Math.max(...ib)<Math.min(...ia)){ib.forEach(k=>G[g][k]=G[g+1][k]);G.splice(g+1,1)}}
  await NT.fix(G);return mode==='seq'&&P<=10?PF.orderAsk({A,P,G,drops,d,dec:O=>decodeM(d.R,O),isB}):{G,drops}},
 /* ===== v27 한 번에 올리기: 파일을 한꺼번에 고르거나 끌어다 놓으면 평가계획서·활동지 양식·학생 스캔을 알아서 나누고, 쪽수·채점 쪽·가림 칸을 스캔에서 정한 뒤 끝까지 채점 =====
    평가계획서 = 한글·글 파일, 또는 글자가 있고 '성취기준·평가 요소·채점기준·배점·기본점수·미제출' 낱말이 3개 이상인 PDF
    활동지 양식 = 그 밖의 글자 있는 PDF(빈 활동지) · 학생 스캔 = 글자 없는 PDF·사진 */
 async classify(fs){const R={plan:[],sheet:[],stu:[],roster:[]},K=['평가계획','성취기준','평가요소','채점기준','배점','기본점수','미제출','수행평가반영'];
  for(const f of fs){if(/\.(xlsx|xls|csv)$/i.test(f.name)){R.roster.push(f);continue}/* v31 학생 명렬 */if(HWPT.isHwp(f)||/\.(txt|md)$/i.test(f.name)){R.plan.push(f);continue}if(f.type.startsWith('image/')){R.stu.push(f);continue}if(!/\.pdf$/i.test(f.name))continue;
   let n=1,t='';try{const p=await pdfOpen(await f.arrayBuffer());n=p.numPages;for(let i=1;i<=Math.min(n,4);i++){const g=await p.getPage(i);t+=(await g.getTextContent()).items.map(x=>x.str).join(' ')+'\n';g.cleanup()}await p.destroy()}catch{}
   const z=t.replace(/\s/g,''),dens=z.length/Math.min(n,4),k=K.filter(w=>z.includes(w)).length+(/평가\s*계획|채점\s*기준/.test(f.name)?2:0);
   if(dens>150&&k>=3||z.length>30&&/평가\s*계획|채점\s*기준|루브릭/.test(f.name))/* 이름이 분명하면 짧아도(점검 68) */R.plan.push(f);else if(dens>60)R.sheet.push(f);else R.stu.push(f)}
  return R},
 /* 학생 스캔에서 학생 한 명 쪽수(P) 알아내기: 쪽 모양이 P쪽마다 되풀이되는지(빠진 쪽이 조금 있어도 됨) */
 /* 학생 스캔에서 학생 한 명 쪽수 알아내기: 쪽을 모양끼리 묶어(같은 양식 쪽 = 한 무리) 무리 수 = 쪽수, 무리가 이어지는 순서 = 쪽 순서.
    빈 뒷면이 학생 절반 이상에 있으면 그것도 한 쪽(채점 안 함). 반환 rep = 쪽 자리마다 대표 쪽 번호(스캔 안 순서) */
 blankT(ink){const v=[...ink].filter(x=>x!=null).sort((a,b)=>a-b);return Math.max(.015,(v[v.length>>1]||0)*.1)},/* 빈 쪽 기준: 잉크가 보통 쪽(중앙값)의 10% 미만 */
 period(sig,nFiles,lens,ink,force){const N=sig.length,D=24*34,BT=PF.blankT(ink||[]);
  if(nFiles>1&&lens.every(l=>l<=12)&&new Set(lens).size<=3&&(!force||Math.max(...lens)===force)){const P=Math.max(...lens);let o=0,st=0;for(const l of lens){if(l===P){st=o;break}o+=l}return{P,mode:'file',rep:[...Array(P).keys()].map(k=>st+k)}}/* 학생마다 파일 하나 */
  /* v42: 쪽수 = 빈 뒷면을 뺀 쪽들에서 쪽 모양이 되풀이되는 간격(예전: 비슷도 0.7 이상끼리 무리 → 손글씨가 많으면 같은 양식 쪽도 0.4~0.6이라 무리가 쪼개져 4·5쪽으로 셈, 빈 뒷면도 한 쪽으로 셈)
     → 간격마다 'i쪽과 i+P쪽'의 평균 비슷도를 재 가장 잘 되풀이되는 가장 작은 P, 그다음 P개 무리로 나눠(k-평균) 쪽 자리마다 대표 쪽을 고름 */
  const isB=t=>(ink?.[t]??1)<BT,norm=v=>{let q=0;for(const x of v)q+=x*x;q=Math.sqrt(q)||1;return v.map(x=>x/q)};
  const NB=[...Array(N).keys()].filter(t=>!isB(t)),B=[...Array(N).keys()].filter(isB);
  const sc=P=>{let s=0,n=0;for(let i=0;i+P<NB.length;i++){s+=corr(sig[NB[i]],sig[NB[i+P]]);n++}return n>=2?s/n:-1};
  const mx=Math.min(10,Math.floor(NB.length/2)),SC=[];for(let P=1;P<=mx;P++)SC.push(sc(P));
  const best=Math.max(-1,...SC);
  if(!force&&(NB.length<4||best<.2))return{P:N,mode:'file',rep:[...Array(N).keys()]};
  if(!NB.length)return{P:force,mode:'seq',rep:[...Array(force).keys()].map(k=>Math.min(k,N-1)),blankSlot:-1,low:true};/* 같은 양식 쪽이 되풀이되지 않음 = 학생 한 명 */
  let P=1+SC.findIndex(v=>v>=best-Math.max(.04,best*.12));/* 2P·3P도 되풀이되므로 거의 같으면 작은 쪽 */
  /* 홀수 쪽 활동지를 양면 스캔하면 빈 뒷면이 학생마다 하나 → 빈 뒷면 사이 간격이 대부분 같으면 그 간격 - 1이 쪽수(손글씨 모양보다 확실함) */
  if(B.length>=3){const gp=new Map();for(let i=0;i+1<B.length;i++){const g=B[i+1]-B[i];gp.set(g,(gp.get(g)||0)+1)}const[g,c]=[...gp].sort((a,b)=>b[1]-a[1])[0];if(g>=2&&c>=(B.length-1)*.5)P=g-1}
  if(force)P=force;/* 교사가 정한 쪽수 */
  /* P개 무리: 처음엔 P쪽마다 같은 자리끼리, 그다음 가장 비슷한 무리로 다시 나누기(장 순서가 바뀐 학생·빠진 쪽이 있어도 됨) */
  const mean=I=>{const m=new Float32Array(D);for(const t of I){const v=sig[t];for(let k=0;k<D;k++)m[k]+=v[k]}return norm(m)};
  let I=[...Array(P)].map((_,k)=>NB.filter((t,i)=>i%P===k)),of=new Map();
  for(let it=0;it<6;it++){const R=I.map(x=>x.length?mean(x):null),J=I.map(()=>[]);let ch=0;
   for(const t of NB){let b=0,bv=-2;R.forEach((r,k)=>{if(!r)return;const v=corr(sig[t],r);if(v>bv){bv=v;b=k}});J[b].push(t);if(of.get(t)!==b)ch++;of.set(t,b)}I=J;if(!ch)break}
  const K=I.map(x=>({I:x,m:x.length?mean(x):null})).filter(c=>c.I.length),nStu=Math.max(...K.map(c=>c.I.length));of=new Map();K.forEach((c,k)=>c.I.forEach(t=>of.set(t,k)));
  /* 순서: 빈 뒷면 바로 앞 쪽 = 마지막 쪽(양면 스캔), 없으면 스캔 첫 쪽 = 1쪽. 그다음 '바로 다음 쪽'으로 가장 자주 오는 무리를 차례로 */
  const F=K.map(()=>K.map(()=>0));for(let i=0;i+1<NB.length;i++){const a=of.get(NB[i]),b=of.get(NB[i+1]);if(a!==b)F[a][b]++}
  let first=of.get(NB[0])??0;if(B.length>=nStu*.5){const E=K.map(()=>0);for(const t of B)if(t>0&&!isB(t-1))E[of.get(t-1)]++;const last=E.indexOf(Math.max(...E));let nv=-1;K.forEach((c,k)=>{if(k!==last&&F[last][k]>nv){nv=F[last][k];first=k}})}
  let cur=first;const ord=[cur],seen=new Set(ord);while(ord.length<K.length){let nx=-1,nv=-1;K.forEach((c,k)=>{if(!seen.has(k)&&F[cur][k]>nv){nv=F[cur][k];nx=k}});ord.push(nx);seen.add(nx);cur=nx}
  const rep=ord.map(k=>{const c=K[k];let b=c.I[0],bv=-2;for(const t of c.I){const v=corr(sig[t],c.m);if(v>bv){bv=v;b=t}}return b});
  let fit=0;for(const t of NB)fit+=corr(sig[t],K[of.get(t)].m);fit/=NB.length;while(force&&rep.length<force)rep.push(rep[rep.length-1]);
  return{P:force||K.length,mode:'seq',rep,of,blankSlot:-1,backs:B.length,low:fit<.45||K.some(c=>c.I.length<nStu*.6),score:+best.toFixed(3)}},
 /* 학생 스캔 → 활동지 양식(학생 한 명 쪽수·채점에 쓰는 쪽·1쪽 학번·이름 가림 칸) */
 async sheetFromScans(fs,text){const sig=[],ink=[],th=[],lens=[];let k=0;
  for(const f of fs){if(th.length>=48)break;const L=f.type.startsWith('image/')?[await PF.small(await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(f)}))]:await toImgs(f,.7,48-th.length,'[쪽 모양 보기] ');
   lens.push(L.length);for(const u of L){if(++k%8==0)msg(`학생 스캔에서 쪽 모양 보는 중… ${k}쪽`);th.push(u);sig.push(await pgSig({img:u,imgId:'scan'+k+':'+Date.now()}));ink.push(await inkOf(u))}}
  if(!th.length)throw new Error('학생 스캔에서 쪽을 읽지 못했습니다.');
  let D=PF.period(sig,fs.length,lens,ink);
  /* v42: 처음부터 교사가 학습지 쪽수를 확인(스캔에서 짐작한 값이 기본값). 다르게 고치면 그 쪽수로 쪽 모양을 다시 나눔 */
  const v=await PF.askPps(D.P,D.backs);if(v!==D.P)D=PF.period(sig,fs.length,lens,ink,v);const P=Math.max(1,D.P);await PF.frontPg(D,th,sig,ink);
  /* 쪽 자리마다 대표 쪽의 잉크 → 거의 빈 자리(양면 스캔 뒷면)는 채점 안 함 */
  const av=D.rep.map(t=>ink[t]),mx=Math.max(...av),use=[];av.forEach((v,j)=>{if(j!==D.blankSlot&&v>=Math.max(.04,mx*.08))use.push(j+1)});if(!use.length)use.push(1);
  const rep=D.rep.map(t=>th[t]);
  const masks=await PF.tplMasks(rep);S.sheet={name:(fs[0]?.name||'학생 스캔')+' (자동)',n:P,pps:P,use,masks,th:await Promise.all(rep.map(u=>PF.small(u))),text:text||'',at:Date.now(),auto:true,nk:1,fr:D.fr};
  S.pps=P;S.grp=D.mode=='file'?'file':'seq';PF.autoTpl();await save();
  PF.note(`학생 한 명 ${P}쪽${D.mode=='file'?'(파일 하나 = 학생 한 명)':''}, 채점 ${S.sheet.use.join('·')}쪽${P>S.sheet.use.length?`(${[...Array(P).keys()].map(j=>j+1).filter(j=>!S.sheet.use.includes(j)).join('·')}쪽은 채점에서 뺌)`:''}으로 정했습니다${D.low?' — 쪽 모양이 잘 구별되지 않아 확인이 필요합니다':''}.`,D.low?'warn':'');
  return D},
 /* v42: 스캔에서 만든 양식(자동)으로 다시 묶을 때: 올린 쪽들로 N쪽 양식 그림을 다시 만듦(예전 버전이 빈 뒷면을 한 쪽으로 세거나 쪽 순서를 잘못 잡은 양식을 그대로 줄이면 학생마다 한 쪽씩 밀림) */
 async reTpl(N){const R=[];for(const p of S.pages){if(p.skip){if(!p.dup)R.push(pgRec(p));continue}for(const g of pgsOf(p).map(pgRec))if(!g.absent)R.push(g)}
  const f0=R.find(g=>g.n>1)?.file,L=(f0?R.filter(g=>g.file===f0).sort((a,b)=>a.idx-b.idx):R).slice(0,60);if(L.length<N*2)return;
  const sig=[],ink=[];for(const[k,g]of L.entries()){if(k%10==0)msg(`쪽 모양 다시 보는 중… ${k+1}/${L.length}쪽`);sig.push(await pgSig(g));ink.push(await inkOf(g.img))}
  const D=PF.period(sig,1,[L.length],ink,N),sh=S.sheet;await PF.frontPg(D,L.map(g=>g.img),sig,ink,sh);const av=D.rep.map(t=>ink[t]),mx=Math.max(...av),use=[];av.forEach((v,j)=>{if(v>=Math.max(.04,mx*.08))use.push(j+1)});if(!use.length)use.push(1);
  const om=JSON.stringify((sh.masks||[]).filter(m=>m.pg===1));sh.fr=D.fr;sh.th=await Promise.all(D.rep.map(t=>PF.small(L[t].img)));sh.n=N;sh.pps=N;sh.use=use;
  /* 1쪽이 바뀌었을 수 있으니 1쪽 가림 칸(학번·이름 줄)을 새 1쪽 그림에서 다시 찾음(다른 쪽 가림 칸은 그대로) */
  const O=(sh.masks||[]).filter(m=>m.pg>1&&m.pg<=N);sh.masks=[...(await PF.tplMasks(sh.th)).filter(m=>m.pg<2||!O.some(x=>x.pg===m.pg)),...O];sh.at=Date.now();
  PF.autoTpl();return JSON.stringify(S.sheet.masks.filter(m=>m.pg===1))!==om},
 NOASK:'이름이 가려졌는지 확인하지 않아 멈췄습니다. AI 로 보낸 것은 없습니다. 다시 해서 가린 모습을 보고 [이름이 안 보여요 · 계속]을 눌러 주세요.',
 /* 학습지 쪽수 묻기: 취소하면 올리기를 멈춤 */
 async askPps(def,backs){for(;;){const a=await appPrompt(`📄 학생 한 명의 학습지는 몇 쪽(면)인가요?\n\n스캔을 보고 ${def}쪽으로 짐작했습니다${backs?` (양면 스캔의 빈 뒷면 ${backs}쪽은 세지 않음)`:''}. 맞으면 [확인], 다르면 숫자를 고쳐 주세요.\n· 빈 뒷면은 세지 마세요.${def>1?`\n· 한 쪽이 모자란 학생(${def}쪽 중 ${def-1}쪽만 있음)은 ⏳ 결시·재응시로 표시합니다.`:''}`,String(def));
   if(a===null)throw new Error('학습지 쪽수를 정하지 않아 올리기를 멈췄습니다. 다시 올리고 쪽수를 확인해 주세요.');const v=parseInt(String(a).replace(/[^0-9]/g,''),10);if(v>=1&&v<=30)return v;await appAlert('1~30 사이의 숫자로 써 주세요.')}},
 /* v42: 학습지가 N쪽인데 N-1쪽만 있는 학생 = 결시 또는 재응시 → ⏳(보강 기다림: 그 쪽을 올리면 그 학생만 다시 채점)로 미리 표시 */
 reMark(){if(!pfOn())return 0;const N=S.sheet?.pps||S.pps||1;let n=0;if(N<2)return 0;for(const p of S.pages){if(p.skip||p.absMode)continue;const A=PF.absOf(p);if(A.length===1&&pgN(p)===N){p.absMode='wait';p.absRe=1;n++}}return n},
 note(t,k){S.pfNotes=(S.pfNotes||[]).filter(x=>(x.k!==k||!k)&&x.t!==t);S.pfNotes.push({t,k:k||'',at:Date.now()})},
 /* 평가계획서 영역이 여럿이고 활동지 글자가 없을 때: 가린 1쪽 그림을 보여 주고 AI가 영역을 고름 */
 async pickAI(){const P=S.plan;if(!(P?.areas?.length>1)||S.sheet?.text?.replace(/\s/g,'').length>100)return;
  /* 스캔으로 만든 양식이면 이름 가림을 확인한 학생의 1쪽만 보냄 */const g=S.pages.find(p=>!p.skip&&!p.absent&&p.mk?.p===1),src=g?.img||(S.sheet?.auto?'':S.sheet?.th?.[0]);if(!src)return;
  try{const im=PF.paint(await load(src),1,'No.001',g),u=im.toDataURL?im.toDataURL('image/jpeg',.8):src;
   const d=await llm([img(u),{type:'text',text:`이 그림은 학생 활동지 1쪽입니다(개인정보는 흰색으로 지움). 아래 평가계획서의 수행평가 영역 중 이 활동지에 해당하는 것의 번호를 고르세요.\n${P.areas.map((a,k)=>`${k}: ${a.name} — ${a.how}`).join('\n')}\nJSON만: {"k":번호}`}],'think');
   const k=+d?.k;if(Number.isInteger(k)&&P.areas[k]&&k!==P.pick)PF.pick(k,true)}catch(e){console.warn('영역 고르기',e)}},
 async auto(fs){fs=[...fs];if(!fs.length)return;if(S.kind!=='perf')return appAlert('수행평가에서 쓰는 기능입니다.');
  RUN.lab='📂 한 번에 올리기 (나누기 → 양식 → 평가계획서 → 채점)';msg('올린 파일을 나누는 중…');const R=await PF.classify(fs);
  msg(`평가계획서 ${R.plan.length}개 · 빈 활동지 ${R.sheet.length}개 · 학생 스캔 ${R.stu.length}개${R.roster.length?' · 학생 명렬 '+R.roster.length+'개':''}로 나눴습니다.`);
  for(const f of R.roster){try{await NM.set(await NM.fromFile(f),f.name)}catch(e){PF.note('학생 명렬 '+f.name+': '+e.message,'warn')}}
  let text='';for(const f of R.sheet)text+=await docText(f).catch(()=>'');
  if(R.stu.length){if(!pfOn()||S.sheet?.auto&&!S.pages.some(p=>!p.skip))await PF.sheetFromScans(R.stu,text.slice(0,3000))}
  else if(R.sheet.length&&!pfOn()){S.pfAuto=1;await PF.sheetUp([R.sheet[0]]);return}/* 학생 스캔 없이 빈 활동지만: 예전처럼 쪽·가림 창 */
  if(stop)return;
  let fin=null;if(R.plan.length){await PF.planUp(R.plan[0]);if(stop)return;const a=AG();a.ok={...(a.ok||{}),A:true};/* 확인 단추 없이 이 기준으로 채점(결과 카드에서 바꿀 수 있음) */
   fin=async()=>{await PF.pickAI();/* 활동지 그림을 보내므로 이름 가림을 확인한 뒤에 */const ar=S.plan.areas[S.plan.pick];if(WSCUR?.autoTitle&&ar){WSCUR.title=ar.name;delete WSCUR.autoTitle;await wsSaveIdx();$('#wsTitle').textContent=wsName(WSCUR)}
   if(S.plan.areas.length>1)PF.note(`평가계획서의 수행평가 ${S.plan.areas.length}개 중 "${ar.name}"을(를) 골랐습니다. 다르면 ① 카드의 목록에서 바꾸세요.`,'area');await save()};if(!R.stu.length)await fin()}
  else if(!S.qs.length)throw new Error(`평가계획서를 찾지 못했습니다.${R.sheet.length?` ${R.sheet.map(f=>`'${f.name}'`).join(', ')}은(는) 빈 활동지로 보았습니다. 이것이 평가계획서라면 파일 이름에 '평가계획'이나 '채점기준'을 넣어 다시 올려 주세요.`:' 평가계획서(PDF·한글)를 함께 올려 주세요.'}`)
  else{const a=AG();a.ok={...(a.ok||{}),A:true}}
  if(R.stu.length)return PF.stuUp(R.stu,1,fin);render()},
 /* 첫 화면: 파일을 고르면 새 수행평가를 만들고 바로 한 번에 올리기 */
 async homeStart(fs){fs=[...fs];if(!fs.length)return;const d=new Date(),w={id:uid(),kind:'perf',title:`수행평가 ${d.getMonth()+1}월 ${d.getDate()}일`,autoTitle:true,year:null,sem:null,subj:'',made:Date.now(),upd:Date.now()};deskFrom(w);
  WS.list.push(w);await wsSaveIdx();await wsEnter(w.id,true);await PF.auto(fs)},
 /* 학생이 내지 않은 쪽 자리에 넣는 '📭 미제출' 쪽 그림(화면 표시용, AI로 보내지 않음) */
 async absRec(w,h,pg){w=w||1240;h=h||1754;const c=document.createElement('canvas');c.width=Math.round(w/2);c.height=Math.round(h/2);const x=c.getContext('2d');x.fillStyle='#f8fafc';x.fillRect(0,0,c.width,c.height);
  x.strokeStyle='#cbd5e1';x.lineWidth=6;x.setLineDash([24,16]);x.strokeRect(20,20,c.width-40,c.height-40);x.fillStyle='#94a3b8';x.textAlign='center';x.font=`bold ${Math.round(c.width/12)}px sans-serif`;x.fillText(`📭 ${pg}쪽 미제출`,c.width/2,c.height/2);
  x.font=`${Math.round(c.width/28)}px sans-serif`;x.fillText('학생이 이 쪽(차시)을 내지 않음',c.width/2,c.height/2+c.width/12);const b=await storeBlob(await toBlob(c));const o={img:b.url,imgId:b.id,w:c.width,h:c.height,file:'(미제출)',idx:pg,n:0,absent:1};c.width=0;return o},
 absOf:p=>pgsOf(p).map((g,k)=>g.absent?k+1:0).filter(Boolean),
 /* 학생 목록에서: 쪽이 모자란 학생 한 명의 쪽을 모양으로 자리에 맞추고 빠진 쪽을 📭로 채움 */
 async fill(i){const p=S.pages[i],P=S.pps||S.sheet?.pps||1;if(!p||!(P>=2))return;const A=pgsOf(p).filter(g=>!g.absent).map(g=>({rec:pgRec(g)}));
  let r=await PF.align(A,'stu',P);if(!r||r.G.length!==1){const L=A.map(a=>a.rec);while(L.length<P)L.push(await PF.absRec(L[0]?.w,L[0]?.h,L.length+1));setPgs(p,L);msg(`${lab(i)}: 쪽 모양으로 자리를 정하지 못해 끝에 📭 미제출 쪽을 붙였습니다. ◀▶로 자리를 옮기세요.`)}
  else{const g=r.G[0],L=[];for(let k=0;k<P;k++)L.push(g[k]?g[k].rec:await PF.absRec(A[0]?.rec.w,A[0]?.rec.h,k+1));setPgs(p,L);msg(`${lab(i)}: 쪽 모양으로 자리를 맞추고 빠진 ${PF.absOf(p).join('·')}쪽을 📭 미제출로 채웠습니다.`)}
  pgDirty([p])},
 /* 학생 목록에서: 이 쪽을 '📭 미제출'로 바꿈(원래 쪽은 제외 쪽으로 남겨 되돌릴 수 있음) */
 async absMark(i,k){const p=S.pages[i],L=pgsOf(p).map(pgRec),g=L[k];if(!g||g.absent)return;L[k]=await PF.absRec(g.w,g.h,k+1);setPgs(p,L);
  S.pages.splice(i+1,0,{...g,cls:p.cls,skip:true,layout:null,res:{},grp:1});pgDirty([p],`${lab(i)}: ${k+1}쪽을 📭 미제출로 바꿨습니다(원래 쪽은 아래 제외 쪽으로 남김).`)}};
