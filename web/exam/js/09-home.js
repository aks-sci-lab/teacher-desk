/* ===== v31 학생 명렬 · 학번·이름 보기 =====
   AI로 보내는 그림·글에서는 학번·이름을 가리지만(가림 칸), 앱 화면·내보내기에서는 학생을 학번·이름으로 보여 줌.
   ① 학생 명렬(엑셀·CSV·붙여넣기)을 이 기기에만 저장(S.roster) — AI 요청에 넣지 않음
   ② 가림 칸(수행평가) 또는 위쪽 가림 띠(서술형)를 이 브라우저 안의 글자 인식(Tesseract, 한국어)으로 읽음 — 그림을 밖으로 보내지 않음
   ③ 읽은 학번·이름과 명렬을 비교(글자 닮음 + 스캔 순서 = 명렬 순서 가정)해 학생마다 p.stu={id,name,ban,no,conf,how}
   확실하지 않으면(conf<.6) ⚠ 표시 → 학생 카드의 목록에서 고름 */
var NM={W:null,
 V:'5.1.1',H:{main:'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F',worker:'sha384-zxn+VqofFzXpH99dUb3fa4ywoSBQJPy6/6oEaJHPlblZXr53a0g1Jl6720vgSzB7',core:'sha384-YM1G+zaWYy9VSRP2C101LCgzh7n3Hqb6OEm9qDoZYgCADsni3nnECskC3WialQB7'},
 G:null,/* v33.1 명렬은 앱 전체에 하나(이 기기 DBM 'ROSTER') — 평가마다 올리지 않음 */
 /* v37 학년별 명렬: 학생마다 g(학년). 이 평가의 학년 = 교사가 고른 S.rgrade, 없으면 학급 이름(1-2반·2학년 3반)에서, 그래도 모르면 명렬 학년이 하나뿐일 때 그 학년 */
 all:()=>NM.G||[],gs(){return[...new Set(NM.all().map(r=>r.g).filter(x=>x!=null))].sort()},
 grade(){if(!WSCUR)return null;if(S.rgrade)return+S.rgrade;const C=(typeof classes=='function'?classes():[]).concat(S.pages.map(p=>p.cls||'')),cnt={};for(const c of C){const m=/(?:^|\D)([1-3])\s*-\s*\d{1,2}|([1-3])\s*학년/.exec(String(c||''));if(m){const g=+(m[1]||m[2]);cnt[g]=(cnt[g]||0)+1}}
  const b=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0];if(b)return+b[0];const G=NM.gs();return G.length===1?G[0]:S.rgradeAuto||null},
 /* 학급 이름에 학년이 없으면: 읽은 이름 칸과 가장 잘 맞는 학년 명렬 */
 guessG(){const G=NM.gs(),P=S.pages.filter(p=>!p.skip&&p.hd);if(G.length<2||!P.length)return;let bg=null,bv=-1;for(const g of G){const R=NM.all().filter(r=>r.g===g);const v=P.reduce((a,p)=>a+Math.max(0,...R.map(r=>NM.score(p.hd,r))),0)/P.length;if(v>bv){bv=v;bg=g}}if(bv>=.5)S.rgradeAuto=bg},
 /* 12-28 명렬 학년도: 업무 데스크 안에서는 연 평가의 학년도 명렬만 읽음(새 명렬을 올려도 지난 평가의 학생 이름이 바뀌지 않게).
    첫 화면은 지금 명렬(null), 명렬 창에서 고른 학년도(NM.hy)가 있으면 그것. 데스크 밖(파일로 열기)은 전처럼 명렬 하나 */
 Y:void 0,hy:null,yr(){if(!PCS.on)return null;return WSCUR?+WSCUR.year||NM.sy(WSCUR.made):NM.hy},sy(t){const d=t?new Date(t):new Date();return d.getFullYear()-(d.getMonth()<2?1:0)},
 R(){const A=NM.all(),g=NM.grade();if(!g)return A;const F=A.filter(r=>r.g===g||r.g==null);return F.length?F:A},has:()=>NM.R().length>0,
 setGrade(v){S.rgrade=v?+v:null;if(!v){delete S.rgradeAuto;NM.guessG()}save();NM.match();save();render();NM.draw()},
 /* ===== 명렬 ===== */
 parse(rows){rows=rows.map(r=>r.map(v=>String(v??'').trim())).filter(r=>r.some(Boolean));if(!rows.length)return[];
  const H=rows[0],fi=re=>H.findIndex(h=>re.test(h.replace(/\s/g,''))),cI=fi(/^학번$|학번/),cB=fi(/^반$|학급|^반/),cN=fi(/^번호$|^번$|번호/),cG=fi(/학년/),cM=fi(/이름|성명/),hdr=cM>=0||cI>=0;
  const out=[];for(const r of hdr?rows.slice(1):rows){let id='',g='',b='',n='',nm='';
   if(hdr){id=cI>=0?r[cI].replace(/\D/g,''):'';g=cG>=0?r[cG].replace(/\D/g,''):'';b=cB>=0?r[cB].replace(/\D/g,''):'';n=cN>=0?r[cN].replace(/\D/g,''):'';nm=cM>=0?r[cM]:''}
   else{for(const v of r){if(!id&&/^\d{4,6}$/.test(v.replace(/\s/g,'')))id=v.replace(/\D/g,'');else if(!nm&&/^[가-힣]{2,5}$/.test(v))nm=v}}
   nm=nm.replace(/[^가-힣A-Za-z ]/g,'').trim();if(!nm&&!id)continue;
   if(id.length===5){g=g||id[0];b=b||String(+id.slice(1,3));n=n||String(+id.slice(3))}
   if(!id&&g&&b&&n)id=g+String(b).padStart(2,'0')+String(n).padStart(2,'0');
   out.push({id,g:g?+g:null,ban:b?+b:null,no:n?+n:null,name:nm})}
  return out},
 async fromFile(f){if(!/\.(xlsx|xls)$/i.test(f.name)){const b=await f.arrayBuffer();let t;try{t=new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{t=new TextDecoder('euc-kr').decode(b)}/* 한국어 엑셀 CSV(CP949)도 */return NM.fromText(t.replace(/^\uFEFF/,''))}
  if(!window.XLSX)throw new Error('엑셀 라이브러리를 불러오지 못했습니다(인터넷 연결 확인). CSV로 저장해 올리세요.');{const wb=XLSX.read(await f.arrayBuffer(),{type:'array'});return NM.parse(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''}))}},
 fromText(t){return NM.parse(String(t||'').split(/\r?\n/).map(l=>l.split(/\t|,|\s{2,}|\s(?=\S)/)))},
 /* 명렬은 이 기기 공용 하나(첫 화면·평가 안 어디서 바꿔도 모든 평가가 같이 씀) */
 async ensure(again){if(PCS.on){const y=NM.yr();if(NM.G&&NM.Y===y&&!again)return;NM.Y=y;NM.G=[];let L=null;
   try{const d=await PCS.roster(null,y);L=Array.isArray(d.rows)?d.rows:[]}catch{}/* 못 읽으면 비워 둠 — 다른 학년도 이름을 쓰지 않게 */
   if(NM.Y!==y||NM.yr()!==y)return NM.ensure();/* 그 사이 다른 평가를 엶 */
   if(L)NM.G=L.length||!(S.roster||[]).length?L:S.roster;else{NM.Y=void 0;msg('⚠ 업무 데스크에서 학생 명렬을 읽지 못했습니다. 잠시 뒤 👥 학생 명렬을 다시 여세요.')}return}
  if(!NM.G){try{const g=await tx('k','readonly',s=>s.get('ROSTER'),DBM);NM.G=Array.isArray(g)?g:[]}catch{NM.G=[]}}/* 예전(v31) 평가 안에만 넣어 둔 명렬은 앱 전체 명렬로 옮김 */if(!NM.G.length&&(S.roster||[]).length){NM.G=S.roster;tx('k','readwrite',s=>{s.put(NM.G,'ROSTER')},DBM).catch(()=>{})}},
 /* 올린 명렬은 그 학년만 바꿈(다른 학년 명렬은 그대로). 학년을 알 수 없는 줄은 고른 탭 학년(NM.tab) → 이 평가 학년 → 물어봄 */
 async set(L,src){if(!L.length)throw new Error('명렬에서 학생을 찾지 못했습니다. 학번·이름(또는 반·번호·이름) 열이 있는지 확인하세요.');
  if(L.some(r=>r.g==null)){let g=NM.tab||NM.grade();if(!g){const a=await appPrompt('이 명렬은 몇 학년인가요? (1·2·3)','1');if(a===null)return;g=+String(a).replace(/\D/g,'')||1}L.forEach(r=>{if(r.g==null)r.g=g})}
  if(PCS.on)return NM.deskSet(L,src);
  const G=new Set(L.map(r=>r.g)),A=NM.all().filter(r=>!G.has(r.g)).concat(L).sort((a,b)=>(a.g??0)-(b.g??0)||(a.ban??0)-(b.ban??0)||(a.no??0)-(b.no??0));
  NM.G=A;if(WSCUR){delete S.roster;save()}tx('k','readwrite',s=>{s.put(A,'ROSTER')},DBM).catch(()=>{});if(!WSCUR)homeRender?.();msg(`${[...G].sort().map(g=>g+'학년').join('·')} 명렬 ${L.length}명을 이 기기에 저장했습니다${src?` (${src})`:''}. 다른 학년 명렬은 그대로 두고, 모든 평가가 학년에 맞춰 함께 씁니다. AI로는 보내지 않습니다.`)},
 /* 데스크 안: 올린 학년만 그 학년도 명렬로(앞 명렬은 지난 명렬로 남음). 같은 학년도 명렬과 학생이 절반 넘게 다르면 되물음 */
 async deskSet(L,src){const y=NM.yr()||NM.sy();let r=await PCS.roster({rows:L,year:y});
  if(r.ask){if(!await appConfirm(`이미 있는 ${y}학년도 ${r.ask.map(g=>g+'학년').join('·')} 명렬과 학생이 절반 넘게 다릅니다. ${y}학년도 명렬이 맞나요?\n(새 학년도 명렬이면 취소하고, 첫 화면 👥 학생 명렬에서 학년도를 바꿔 올리세요)`))return;r=await PCS.roster({rows:L,year:y,ok:true})}
  if(WSCUR){delete S.roster;save()}await NM.ensure(true);if(!WSCUR)homeRender?.();msg(`${y}학년도 ${r.saved.map(g=>g+'학년').join('·')} 명렬 ${L.length}명을 이 PC에 저장했습니다${src?` (${src})`:''}. ${y}학년도 평가가 학년에 맞춰 함께 씁니다. AI로는 보내지 않습니다.`)},
 /* 명렬 창에서 볼 학년도 고르기(첫 화면). 0 = 지금 명렬 */
 async setY(v){NM.hy=+v||null;await NM.ensure();NM.draw()},
 yBar(){if(!PCS.on)return'';const y=NM.yr(),n=NM.sy(),un=NM.all().some(r=>r.g===NM.tab&&r.y==null);
  return`<p class="f" style="gap:6px;margin:0 0 8px">${WSCUR?`<b>${y}학년도 명렬</b> <span>이 평가의 학년도에 맞춰 읽습니다.</span>`:`<b>학년도</b> <select onchange="NM.setY(this.value)" aria-label="명렬 학년도">${[n+1,n,n-1,n-2].map(v=>`<option value="${v}"${v===y?' selected':''}>${v}학년도 명렬</option>`).join('')}</select> <span>새 명렬은 학년도를 고른 뒤 올리세요. 지난 학년도 평가의 이름은 그대로입니다.</span>`}</p>${un?'<p class="hint" style="margin:0 0 8px">학년도가 적혀 있지 않은 명렬입니다. 업무 데스크 ⚙ 설정 → 일반 → 학교 전체 명렬에서 학년도를 골라 주세요.</p>':''}`},
 async clear(g){const A=NM.all(),n=A.filter(r=>r.g===g).length;
  if(PCS.on){const y=NM.yr();if(!await appConfirm(`${y?y+'학년도 ':''}${g}학년 명렬 ${n}명을 지울까요? (그 학년도 평가 모두에서 이름이 빠집니다. 30일 안에는 업무 데스크 ⚙ 설정 → 일반 → 학교 전체 명렬에서 되돌릴 수 있습니다)`))return;
   try{await PCS.roster({clear:g,year:y})}catch(e){return appAlert(e.message)}await NM.ensure(true);if(WSCUR){NM.match();save();render()}else homeRender();return NM.draw()}
  if(!await appConfirm(`${g}학년 명렬 ${n}명을 지울까요? (모든 평가에서 지워집니다)`))return;NM.G=A.filter(r=>r.g!==g);tx('k','readwrite',s=>{s.put(NM.G,'ROSTER')},DBM).catch(()=>{});if(WSCUR){NM.match();save();render()}else homeRender();NM.draw()},
 /* ===== 이 브라우저 안의 글자 인식(Tesseract) — 부품은 SHA-384를 확인한 뒤에만 씀 ===== */
 b64(u8){let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s)},
 async getV(u,h){const b=await(await fetch(u)).arrayBuffer(),d='sha384-'+NM.b64(new Uint8Array(await crypto.subtle.digest('SHA-384',b)));if(d!==h)throw new Error('글자 인식 부품이 예상과 달라 쓰지 않았습니다(보안 확인 실패): '+u.split('/').pop());return URL.createObjectURL(new Blob([b],{type:'text/javascript'}))},
 async tess(){if(NM.W)return NM.W;const B=`https://cdn.jsdelivr.net/npm/tesseract.js@${NM.V}/dist/`;msg('학번·이름 읽기 부품(이 기기 안에서 실행) 준비 중… 처음 한 번은 몇 MB를 받습니다');
  if(!window.Tesseract){const u=await NM.getV(B+'tesseract.min.js',NM.H.main);await new Promise((ok,no)=>{const s=document.createElement('script');s.src=u;s.onload=ok;s.onerror=()=>no(new Error('글자 인식 부품을 불러오지 못했습니다(인터넷 연결 확인)'));document.head.appendChild(s)})}
  const wk=await NM.getV(B+'worker.min.js',NM.H.worker),core=await NM.getV(`https://cdn.jsdelivr.net/npm/tesseract.js-core@${NM.V}/tesseract-core-simd-lstm.wasm.js`,NM.H.core);
  NM.W=await Promise.race([new Promise((_,no)=>setTimeout(()=>no(new Error('글자 인식 부품 준비가 너무 오래 걸립니다')),120000)),Tesseract.createWorker('kor',1,{workerPath:wk,corePath:core+'#.js',workerBlobURL:false,langPath:'https://cdn.jsdelivr.net/npm/@tesseract.js-data/kor@1.0.0/4.0.0_best_int',gzip:true,logger:()=>{},errorHandler:e=>console.warn('tesseract',e)})]);
  await NM.W.setParameters({tessedit_pageseg_mode:'7',preserve_interword_spaces:'0'});return NM.W},
 /* 학생 한 명의 이름 칸 그림(캔버스): 수행평가 = 가림 칸, 서술형 = 1쪽 위쪽 가림 띠 */
 async region(p){const G=pgsOf(p);if(pfOn()){const N=PF.nameAt(p);if(!N)return null;const{g,m}=N;if(!g?.img||g.absent)return null;const im=await load(g.img);return NM.cut(im,m.x,m.y,m.w,m.h)}
  const b=Math.max(0,num('blind'))/100;if(!b)return null;const im=await load(p.img);return NM.cut(im,0,0,1,b)},
 cut(im,x,y,w,h){const c=document.createElement('canvas'),X=Math.floor(x*im.width),Y=Math.floor(y*im.height);c.width=Math.max(1,Math.ceil(w*im.width));c.height=Math.max(1,Math.ceil(h*im.height));c.getContext('2d').drawImage(im,X,Y,c.width,c.height,0,0,c.width,c.height);return c},
 /* 표 칸 나누기: 세로선(어두운 점이 높이의 60% 넘게 이어진 열) 사이를 한 칸으로 */
 cells(c){const W=c.width,H=c.height,x=c.getContext('2d',{willReadFrequently:true}),d=x.getImageData(0,0,W,H).data,dk=(i,y)=>{const k=(y*W+i)*4;return d[k]*.3+d[k+1]*.59+d[k+2]*.11<150};
  const y0=Math.round(H*.15),y1=Math.round(H*.85),V=[];for(let i=0;i<W;i++){let n=0;for(let y=y0;y<y1;y++)if(dk(i,y))n++;if(n>(y1-y0)*.6)V.push(i)}
  const S2=[];for(const v of V){const l=S2[S2.length-1];if(l&&v-l[1]<=3)l[1]=v;else S2.push([v,v])}
  const C=[];for(let k=0;k+1<S2.length;k++){const a=S2[k][1]+3,b=S2[k+1][0]-3;if(b-a>W*.03)C.push([a,b])}
  if(C.length<2)return[[0,W]];return C},
 sub(c,a,b){const o=document.createElement('canvas'),H=c.height,t=Math.round(H*.12);o.width=b-a;o.height=H-2*t;o.getContext('2d').drawImage(c,a,t,b-a,H-2*t,0,0,b-a,H-2*t);
  const k=Math.min(3,Math.max(1,64/o.height)),z=document.createElement('canvas');z.width=Math.round(o.width*k);z.height=Math.round(o.height*k);const zx=z.getContext('2d');zx.fillStyle='#fff';zx.fillRect(0,0,z.width,z.height);zx.drawImage(o,0,0,z.width,z.height);return z},
 async rd(cv){const r=await NM.W.recognize(cv);return String(r.data.text||'').replace(/\s+/g,' ').trim()},
 async readOne(p){const c=await NM.region(p);if(!c)return null;const C=NM.cells(c),T=[];for(const[a,b]of C)T.push(await NM.rd(NM.sub(c,a,b)));
  let id='',nm='';const lab=t=>t.replace(/[^가-힣]/g,'');
  for(let k=0;k<T.length;k++){const L=lab(T[k]);if(/학번|번호|학년/.test(L)&&k+1<T.length&&!id)id=T[k+1].replace(/[OoDQ]/g,'0').replace(/[Il|]/g,'1').replace(/\D/g,'');if(/이름|성명|작성자/.test(L)&&k+1<T.length&&!nm)nm=lab(T[k+1])}
  const all=T.join(' ');if(!id)id=(all.match(/\d{4,6}/)||[''])[0];if(!nm)nm=(lab(all.replace(/학번|이름|성명|교사|확인|반|번호|학년/g,' ')).match(/[가-힣]{2,4}/)||[''])[0];
  return{id,nm,raw:all.slice(0,200)}},
 /* ===== 대조 ===== */
 jamo(s){let o='';for(const ch of String(s||'')){const c=ch.charCodeAt(0)-0xAC00;if(c<0||c>11171){o+=ch;continue}o+=String.fromCharCode(0x1100+Math.floor(c/588),0x1161+Math.floor(c%588/28))+(c%28?String.fromCharCode(0x11A7+c%28):'')}return o},
 lev(a,b){const m=a.length,n=b.length;if(!m||!n)return Math.max(m,n);let p=[...Array(n+1).keys()];for(let i=1;i<=m;i++){const q=[i];for(let j=1;j<=n;j++)q[j]=Math.min(p[j]+1,q[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=q}return p[n]},
 simS:(a,b)=>{if(!a||!b)return 0;const A=NM.jamo(a),B=NM.jamo(b);return Math.max(0,1-NM.lev(A,B)/Math.max(A.length,B.length))},
 /* 읽은 글 전체(칸 나누기가 틀려도)에서 명렬 이름과 가장 닮은 부분 · 학번과 가장 닮은 숫자 묶음을 찾음 */
 nmSim(h,r){const H=String((h.nm||'')+' '+(h.raw||'')).replace(/[^가-힣]/g,''),n=r.name||'';if(!H||!n)return 0;let b=NM.simS(h.nm,n);for(let L=Math.max(2,n.length-1);L<=n.length+1;L++)for(let k=0;k+L<=H.length;k++)b=Math.max(b,NM.simS(H.slice(k,k+L),n));return b},
 idSim(h,r){if(!r.id)return 0;const D=[h.id||'',...String(h.raw||'').match(/\d{3,7}/g)||[]].filter(x=>x.length>=3);let b=0;for(const d of D)b=Math.max(b,1-NM.lev(d,r.id)/Math.max(d.length,r.id.length));return Math.max(0,b)},
 score(h,r){if(!h)return 0;const ns=NM.nmSim(h,r),is=NM.idSim(h,r);return Math.max(ns*.85,.6*ns+.4*is)},
 banOf(c){const m=/(?:^|\D)([1-3])\s*-\s*(\d{1,2})|(\d{1,2})\s*반/.exec(String(c||''));return m?+(m[2]||m[3]):null},
 /* 학급마다: 스캔 순서와 명렬 순서를 맞추되(빠진 학생은 건너뜀) 글자가 닮은 쪽을 우선 — 순서 정렬(DP) */
 /* v42.1: 순서만으로는 절대 맞추지 않음(자퇴·결시 학생이 있으면 한 칸씩 밀림 — Dirac). 답안지에서 읽은 학번·이름이 명렬과 충분히 닮을 때(0.5 이상)만 붙이고,
    못 읽은 학생은 비워 두어 ⚠ 학생 카드에서 고르게 함. 스캔 순서는 닮은 정도가 비슷할 때 고르는 데만 씀. 답안지와 맞춰지지 않은 명렬 학생은 NM.miss(결시·자퇴 확인용) */
 match(){const R=NM.R();if(!R.length)return 0;const C=[...new Set(S.pages.filter(p=>!p.skip).map(clsOf))];let n=0;NM.unread=0;NM.miss=[];
  const key=r=>(r.id||'')+'\u0001'+(r.name||''),OK=.5;
  for(const c of C){const P=S.pages.filter(p=>!p.skip&&clsOf(p)===c&&!p.stu?.man),b=NM.banOf(c);
   let L=R.filter(r=>b!=null&&r.ban===b);if(!L.length)L=R;L=L.slice().sort((x,y)=>(x.ban??0)-(y.ban??0)||(x.no??0)-(y.no??0));
   const used=new Set(S.pages.filter(p=>p.stu?.man).map(p=>key(p.stu)));const LA=L;L=L.filter(r=>!used.has(key(r)));
   const I=P.length,J=L.length,sc=P.map(p=>L.map(r=>NM.score(p.hd,r))),D=[...Array(I+1)].map(()=>new Float64Array(J+1)),B=[...Array(I+1)].map(()=>new Int8Array(J+1));
   /* 순서 정렬(DP): 닮은 정도가 기준 이상인 짝만 점수를 얻음(순서만으로는 짝이 생기지 않음), 순서 가까움은 아주 작은 덤 */
   for(let i=1;i<=I;i++)for(let j=1;j<=J;j++){const v=sc[i-1][j-1],m=v>=OK?D[i-1][j-1]+v+.02*Math.max(0,1-Math.abs(j-i)/3):-1,u=D[i-1][j],l=D[i][j-1];if(m>=u&&m>=l){D[i][j]=m;B[i][j]=1}else if(u>=l){D[i][j]=u;B[i][j]=2}else{D[i][j]=l;B[i][j]=3}}
   const A=new Array(I).fill(-1);let i=I,j=J;while(i>0&&j>0){if(B[i][j]===1){A[i-1]=j-1;i--;j--}else if(B[i][j]===2)i--;else j--}
   /* 스캔 순서가 섞인 경우: 순서와 상관없이 가장 닮은 학생이 아주 닮았으면(0.8 이상) 그쪽으로 */
   const tk=new Set(A.filter(x=>x>=0));P.forEach((p,k)=>{if(!J)return;const a=A[k],best=sc[k].reduce((bi,v,jj)=>v>sc[k][bi]?jj:bi,0);if(sc[k][best]>=.8&&(a<0||sc[k][a]<sc[k][best]-.15)&&!tk.has(best)){if(a>=0)tk.delete(a);A[k]=best;tk.add(best)}});
   P.forEach((p,k)=>{const a=A[k],s=a>=0?sc[k][a]:0;if(a<0||s<OK){p.stu=null;NM.unread++;return}const r=L[a];p.stu={id:r.id,name:r.name,ban:r.ban,no:r.no,conf:+s.toFixed(2),how:'read'};n++});
   const got=new Set(S.pages.filter(p=>!p.skip&&clsOf(p)===c&&p.stu).map(p=>key(p.stu)));for(const r of LA)if(!got.has(key(r)))NM.miss.push(r)}
  return n},
 /* 명렬에 있지만 맞춰진 답안지가 없는 학생(결시·자퇴·아직 못 읽은 학생) */
 missTxt(){const M=NM.miss||[];return M.length?M.slice(0,40).map(r=>`${r.id||''} ${r.name}`.trim()).join(', ')+(M.length>40?' …':''):''},
 lowN:()=>S.pages.filter(p=>!p.skip&&(!p.stu||p.stu.conf<.6&&!p.stu.man)).length,
 /* 전체: 읽기 → 대조 (AI 호출 없음) */
 async run(force){await NM.ensure();if(!NM.has())return;const P=S.pages.filter(p=>!p.skip&&(force||!p.hd));if(P.length){try{await NM.tess()}catch(e){msg('⚠ '+e.message+' — 학번·이름을 읽지 못해 학생을 비워 둡니다(순서로는 맞추지 않음). 학생 카드의 ⚠ 목록에서 고르세요.');NM.match();await save();render();return}
   for(const[k,p]of P.entries()){if(stop)break;msg(`학번·이름 읽는 중(이 기기 안에서, AI로 보내지 않음)… ${k+1}/${P.length}`);setProg(k+1,P.length);try{p.hd=await NM.readOne(p)||{id:'',nm:''}}catch(e){console.warn(e);p.hd={id:'',nm:''}}}setProg(0,0)}
  if(!S.rgrade&&!NM.grade())NM.guessG();const n=NM.match(),low=NM.lowN(),bl=S.pages.filter(p=>!p.skip&&!p.stu).length;/* 비워 둔 학생만 따로 셈(점검 62) */await save();render();msg(`${NM.grade()?NM.grade()+'학년 ':''}학생 명렬과 대조했습니다: ${n}명${low?` · ⚠ 확인할 학생 ${low}명(학생 카드에서 고르세요)`:''}`);if(pfOn()&&(low||NM.miss.length))PF.note(`학번·이름을 명렬과 대조했습니다(순서로는 맞추지 않음).${bl?` 학번·이름을 읽지 못하거나 명렬과 닮지 않은 학생 ${bl}명은 비워 두었으니 학생 카드의 ⚠ 목록에서 고르세요.`:''}${low>bl?` ${low-bl}명은 짐작으로 채웠으니 맞는지 확인하세요.`:''}${NM.miss.length?` 명렬에 있지만 ${bl?'답안지가 없거나 아직 못 맞춘':'답안지가 없는'} 학생 ${NM.miss.length}명(결시·자퇴 확인): ${NM.missTxt()}`:''}`,'nm')},
 pick(i,v){const p=S.pages[i];if(v===''){p.stu=null}else{const r=NM.R()[+v];if(!r)return;p.stu={id:r.id,name:r.name,ban:r.ban,no:r.no,conf:1,how:'man',man:true}}
  if(NM.R().length)NM.match();save();render();if(typeof pgRender=='function'&&$('#pgd')?.open)pgRender()},
 /* 화면 표시(AI에는 쓰지 않음) */
 tag(p){return p?.stu?`${p.stu.id?p.stu.id+' ':''}${p.stu.name}`:''},
 badge(i){const p=S.pages[i];if(!NM.has())return'';const s=p.stu,low=!s||s.conf<.6&&!s.man,R=NM.R();
  return`<label class="nmb${low?' low':''}" title="학생 명렬과 대조한 결과(화면에서만 · AI로 보내지 않음)${p.hd?` — 읽은 글자: ${esc((p.hd.id||'')+' '+(p.hd.nm||''))}`:''}">${low?'⚠':'👤'} <select onchange="NM.pick(${i},this.value)"><option value="">${s?'':'학생 고르기'}</option>${(()=>{const M=new Set((NM.miss||[]).map(r=>r.id+'|'+r.name)),o=(r,k)=>`<option value="${k}"${s&&r.id===s.id&&r.name===s.name?' selected':''}>${esc((r.id||((r.ban??'')+'-'+(r.no??'')))+' '+r.name)}</option>`,I=R.map((r,k)=>[r,k]),A=I.filter(([r])=>M.has(r.id+'|'+r.name));return(A.length&&!s?`<optgroup label="답안지와 아직 안 맞춰진 학생">${A.map(([r,k])=>o(r,k)).join('')}</optgroup><optgroup label="전체 명렬">`:'')+I.map(([r,k])=>o(r,k)).join('')+(A.length&&!s?'</optgroup>':'')})()}</select></label>`},
 /* 명렬 창 */
 async open(){const d=$('#nmd');if(PCS.on&&!WSCUR){NM.hy=NM.sy();d.addEventListener('close',()=>{NM.hy=null;if(!WSCUR)NM.ensure().then(homeRender)},{once:true})}await NM.ensure(PCS.on);NM.tab=null;NM.draw();if(!d.open)d.showModal()},
 draw(){const A=NM.all(),G=[1,2,3],tab=NM.tab=NM.tab||NM.grade()||(NM.gs()[0])||1,T=A.filter(r=>r.g===tab),cur=NM.grade();
  $('#nmdb').innerHTML=`<p class="hint" style="margin:0 0 8px">학번·이름은 <b>이 기기에만</b> 저장하고 AI로 보내지 않습니다. <b>학년마다 따로</b> 넣어 두면 평가마다 맞는 학년 명렬을 씁니다(학급 이름 1-2반·2학년 3반에서 학년을 알아냄). 새 학년도에는 그 학년만 다시 올리세요.</p>${NM.yBar()}
  ${WSCUR?`<p class="f" style="gap:6px;margin:0 0 8px"><b>이 평가</b> <select onchange="NM.setGrade(this.value)"><option value="">자동${cur&&!S.rgrade?` (${cur}학년)`:''}</option>${G.map(g=>`<option value="${g}"${S.rgrade==g?' selected':''}>${g}학년</option>`).join('')}</select> 명렬을 씁니다 ${A.length?`<button class="btn sm" onclick="$('#nmd').close();go(()=>NM.run(true),null,'👤 학번·이름 읽고 명렬과 대조(이 기기 안에서)')">🔍 학번·이름 다시 읽고 대조</button>`:''}</p>`:''}
  <div class="nmtabs">${G.map(g=>{const n=A.filter(r=>r.g===g).length;return`<button class="${g===tab?'on':''}" onclick="NM.tab=${g};NM.draw()">${g}학년 <small>${n?n+'명':'없음'}</small></button>`}).join('')}</div>
  <div class="f" style="gap:8px;flex-wrap:wrap;margin-top:8px">${fileBtn(`📂 ${tab}학년 명렬 ${T.length?'바꾸기':'올리기'}(엑셀·CSV)`,'vio','.xlsx,.xls,.csv,.txt','NM.fromFile(this.files[0]).then(async L=>{await NM.set(L,this.files[0].name);NM.draw()})')}<button class="btn ghost sm" onclick="const t=$('#nmta').value;(async()=>{try{await NM.set(NM.fromText(t),'붙여넣기');NM.draw()}catch(e){appAlert(e.message)}})()">📋 붙여넣은 글로 저장</button>${T.length?`<button class="btn ghost sm" onclick="NM.clear(${tab})">🗑 ${tab}학년 명렬 지우기</button>`:''}</div>
  <textarea id="nmta" rows="3" style="width:100%;margin-top:8px" placeholder="엑셀에서 복사해 붙여 넣어도 됩니다. 한 줄에 한 학생: 학번 이름 (예: 10101 강태인). 학번 첫 자리로 학년을 알아내고, 모르면 위에서 고른 학년으로 넣습니다. 여러 학년이 섞인 파일은 학년마다 나눠 저장합니다."></textarea>
  ${T.length?`<div class="nmt"><b>${tab}학년 명렬 ${T.length}명</b> <small>${[...new Set(T.map(r=>r.ban).filter(x=>x!=null))].map(b=>b+'반').join('·')}</small><div>${T.slice(0,500).map(r=>`<span>${esc(r.id||'')} ${esc(r.name)}</span>`).join('')}</div></div>`:`<p class="hint">${tab}학년 명렬이 없습니다.</p>`}`}};

const labN=i=>{const p=S.pages[i];return lab(i)+(p&&!p.skip&&p.stu?` · ${NM.tag(p)}`:'')};/* 화면 표시용(AI 요청에는 lab만 씀) */
const nmCols=p=>NM.has()?[p.stu?.id||'',p.stu?.name||'']:[],nmHead=()=>NM.has()?['학번','이름']:[];
/* ===== v33 두 번 올린 답안 중복 점검 =====
   ① 그림이 똑같은 쪽(같은 파일을 다시 올림) ② 명렬 대조에서 같은 학생으로 확실히 맞춰진 두 답안지(다시 스캔해 올림)
   → 나중에 올린 쪽을 '중복'으로 빼 두고(채점하지 않음) 알림 칸에서 한 번 눌러 되돌림 */
/* ===== v37 크게 보며 바로 고치기: 답안 그림(또는 ❓⚠ 표시)을 누르면 큰 창 — 왼쪽 스캔(확대·표시), 오른쪽 전사·수준·점수를 그 자리에서 고침 ===== */
/* ===== v38 감점 요인을 스캔에 표시: 채점에서 깎인 요소(got<max)마다 그 근거가 된 손글씨 자리(빠진 요소는 써야 했던 빈 자리)를 찾아 보라색 상자로.
   AI에는 개인정보를 가린 답안 그림과 요소 번호·감점 이유·인용만 보냄(학번·이름 없음). 상자의 점수·이유는 지금 요소 점수에서 바로 그려서, 교사가 점수를 고치면 상자도 바로 바뀜 ===== */
var DED={
 btn(){if(DED.on())return'';let n=0;for(const p of S.pages){if(p.skip)continue;for(const q of S.qs)if(DED.need(p.res[q.id]))n++}return n?`<button class="btn sm ghost" onclick="go(()=>DED.all(S.pages.flatMap((p,i)=>S.qs.map(q=>[i,q]))))" title="감점된 요소의 자리를 스캔에서 찾아 보라색 상자로 표시(감점 답안 ${n}건 · 이미지 AI ${n}회)">📍 감점 위치 찾기 ${n}</button>`:''},
 on(){try{return $('#dedAuto').checked}catch{return false}},
 L(r){return(r?.elems||[]).filter(e=>e&&e.got!=null&&+e.max>0&&+e.got<+e.max)},
 key(r){return DED.L(r).map(e=>e.no+'|'+(e.q||'')).join('¦')},
 /* 감점 요소가 바뀌면 예전 상자는 지움(다시 찾게) */
 sync(r){if(!r)return;if(DED.key(r)!==r.dedK){r.marks=(r.marks||[]).filter(m=>m.k!=='ded');delete r.dedK}},
 need(r){return!!r&&!!r.crop&&!r.err&&!r.blank&&!r.none&&!isIdk(r)&&DED.L(r).length>0&&DED.key(r)!==r.dedK},
 n(r){return(r?.marks||[]).filter(m=>m.k=='ded'&&DED.L(r).some(e=>e.no===m.e)).length},
 nTxt(n){return n?`➖ 감점 표시 ${n}곳 — 누르면 그 요소 점수 줄로`:''},
 pt(e){return Math.round((+e.max-+e.got)*100)/100},
 async loc(r,p){const I=DED.L(r).slice(0,12);if(!I.length)return;const k0=DED.key(r),U=await PF.cuts(r,p);if(!U.length)return;
  const T=I.map((e,k)=>`${k+1}. 요소 ${e.no}${e.lv?` (수준 ${e.lv})`:''}: ${e.got}/${e.max}점 · 감점 이유: ${e.why||'(없음)'}\n   학생 글 인용: ${String(e.q||'').trim()?stuT(e.q):'(없음 — 답을 쓰지 않았거나 빠뜨림)'}`).join('\n');
  const d=await llm([...U.map(x=>img(x.u)),{type:'text',text:`${INJ}\n이미지 ${U.length}장은 한 학생의 답안${U.length>1?'(쪽 순서대로)':''}입니다(개인정보는 흰색으로 지움). 아래는 채점에서 점수가 깎인 요소입니다. 요소마다 감점 근거가 된 자리를 이미지에서 찾으세요.
- 인용이 있으면: 그 손글씨가 쓰인 자리(글자 주변 넉넉히).
- 인용이 없으면: 그 요소의 답을 써야 했던 빈 칸·빈 줄 자리. 어디인지 판단할 수 없으면 i=0.
${T}
JSON만: {"m":[{"n":항목 번호,"i":이미지 번호(1부터, 못 찾으면 0),"b":[x,y,너비,높이](그 이미지 안 비율 0~1)}]}`}],'ocr');
  if(DED.key(r)!==k0)return;/* 찾는 사이 교사가 점수를 고침 */
  const M=[],seen=new Set();for(const x of(Array.isArray(d?.m)?d.m:[]).slice(0,20)){const e=I[(+x?.n||0)-1];if(!e||seen.has(e.no)||!+x.i)continue;const b=PF.boxes([{...x,t:e.no}],U,'ded')[0];if(b){seen.add(e.no);M.push({...b,e:e.no})}}
  r.marks=[...(r.marks||[]).filter(m=>m.k!=='ded'),...M];r.dedK=k0},
 async all(L){const J=[];for(const it of L||[]){const[i,q]=it,p=S.pages[i],r=p?.res?.[q.id];if(p&&!p.skip&&DED.need(r))J.push([p,r])}if(!J.length)return;let n=0;
  try{await pool(J,conc(),async([p,r])=>{if(stop)return;msg(`➖ 감점 위치를 스캔에서 찾는 중… ${++n}/${J.length}`);try{await DED.loc(r,p)}catch(e){if(e.cap)throw e;console.warn('ded',e)}})}catch(e){if(!e.cap)throw e;stop=false;msg(e.message)}
  await save();render();msg(`➖ 감점 위치 표시 ${J.filter(([p,r])=>r.dedK!=null).length}/${J.length}건 — 답안 그림의 보라색 상자를 누르면 크게 보고 바로 고칩니다.`)},
 /* 큰 창 오른쪽: 감점 요인 목록(누르면 스캔 상자로) */
 side(r){const L=DED.L(r);if(!L.length)return'';const M=r.marks||[];
  return`<div class="dedl"><b>➖ 감점 요인 ${L.length}</b>${L.map(e=>{const k=M.findIndex(m=>m.k=='ded'&&m.e===e.no);return`<div class="${k<0?'nl':''}" ${k<0?'':`onclick="ZE.mark(${k})"`} title="${k<0?'스캔에서 자리를 찾지 못함':'누르면 스캔에서 그 자리로'}"><b>${esc(e.no)} −${DED.pt(e)}</b> ${esc(e.why||'')}${e.q?` <small>“${esc(e.q)}”</small>`:''}${k<0?' <small>(위치 없음)</small>':''}</div>`}).join('')}${r.dedK==null&&DED.need(r)?`<button class="btn ghost sm" onclick="go(async()=>{const p=S.pages[${ZE.i}],r=p.res[${ja(ZE.q)}];await DED.loc(r,p);await save()}).then(()=>ZE.draw())" title="이 답안만 감점 자리를 스캔에서 찾기(AI 1회)">📍 스캔에서 감점 자리 찾기</button>`:''}</div>`}};
var ZE={i:-1,q:'',z:1,
 L(){return S.pages.map((p,i)=>i).filter(i=>{const p=S.pages[i];return!p.skip&&inCls(p)&&p.res[ZE.q]?.crop})},
 open(i,qid,mk){ZE.i=i;ZE.q=qid;ZE.draw();const d=$('#zme');if(!d.open)d.showModal();if(mk!=null)setTimeout(()=>ZE.mark(mk),80)},
 go(d){if(CK.on)return CK.go(d);const L=ZE.L(),k=L.indexOf(ZE.i),n=L[k+d];if(n==null)return;ZE.i=n;ZE.draw()},
 zoom(f){ZE.z=Math.max(1,Math.min(3,f?ZE.z+f:1));const w=$('#zes .cw');if(w)w.style.width=ZE.z*100+'%'},
 /* 표시를 누르면: 그 자리로 스크롤 + 전사에서 그 글자를 골라 둠 */
 mark(k){const p=S.pages[ZE.i],r=p?.res[ZE.q],m=r?.marks?.[k];if(!m)return;const el=document.querySelector(`#zes .mk[data-k="${k}"]`);if(m.k=='ded'){const j=(r.elems||[]).findIndex(z=>z.no===m.e),row=document.querySelectorAll('#zesd .elg .el')[j];if(row){row.scrollIntoView({block:'nearest',behavior:'smooth'});row.classList.add('on');setTimeout(()=>row.classList.remove('on'),1600)}}if(el){el.scrollIntoView({block:'center',behavior:'smooth'});el.classList.add('on');setTimeout(()=>el.classList.remove('on'),1600)}
  const t=$('#zet'),w=String(m.k=='ded'?(r.elems||[]).find(z=>z.no===m.e)?.q||'':m.t||'').replace(/\(\?\)|□/g,'').trim();if(t&&w){let j=t.value.indexOf(w);if(j<0&&w.length>2)j=t.value.indexOf(w.slice(0,Math.ceil(w.length/2)));if(j>=0){t.focus();t.setSelectionRange(j,j+w.length);const lh=t.scrollHeight/Math.max(1,t.value.split('\n').length);t.scrollTop=Math.max(0,t.value.slice(0,j).split('\n').length*lh-t.clientHeight/2)}}},
 side(){const p=S.pages[ZE.i],q=S.qs.find(x=>x.id===ZE.q);if(!p||!q)return'';const r=p.res[q.id]||{},a=`${ZE.i},${ja(q.id)}`;
  return`<div class="zesc"><b>${esc(q.id)}번</b> <input type="number" step=".5" min="0" max="${q.pts}" value="${r.score??''}" onchange="upd(${a},'score',this.value===''?'':+this.value);ZE.sideUp()"> / ${q.pts} ${r.amb&&!r.checked?`<span class="chip" title="${esc(r.ambWhy||'')}">⚠ 모호</span>`:''}${hasT(r)&&!r.tok?`<button class="btn ghost sm" onclick="upd(${a},'text',$('#zet').value);ZE.sideUp()">✔ 전사 확인</button>`:''}<button class="btn sm" onclick="go(async()=>{const p=S.pages[${ZE.i}],q=S.qs.find(x=>x.id===${ja(q.id)}),r=p.res[q.id];if(!await HS.ask(r))return;errSeq=0;await step(r,()=>grade(p,q,'',true));await save()}).then(()=>ZE.sideUp())" title="고친 전사로 이 답안만 AI가 다시 채점">🔁 이 답안 다시 채점</button></div>
   ${DED.side(r)}${isRub(q)?rubHtml(r,q,ZE.i):`${ZE.els(r,q)}${ES.qb(q,a,';ZE.sideUp()')}`}${ES.note(r,q)}${r.comment&&!isRub(q)?`<div class="cmt">🤖 ${esc(r.comment)}</div>`:''}`},
 /* 서술형 요소 점수(✔◐✘)를 큰 창에서도 바로 고침 */
 els(r,q){const E=r.elems||[];if(!E.length)return'';const a=`${ZE.i},${ja(q.id)}`;return`<div class="elg">${E.map((e,k)=>{const h=half(e.max/2);return`<div class="el${e.ai!=null&&e.ai!==e.got?' te':''}${+e.got<+e.max?' dd':''}"><b>${esc(e.no)}</b><span class="ew">${esc(e.why||'')}${e.ai!=null&&e.ai!==e.got?` <small>(AI ${e.ai}점 → 교사 수정)</small>`:''}</span><span class="ep">${e.got}<small>/${e.max}</small></span><span class="eb">${[['✔',e.max,'만점'],['◐',h,'절반'],['✘',0,'0점']].map(([s2,v,t])=>`<button class="${e.got===v?'on':''}" title="${esc(e.no)} ${t}(${v}점)" onclick="elemSet(${a},${k},${v})">${s2}</button>`).join('')}</span></div>`}).join('')}</div>`},
 sideUp(){const e=$('#zesd');if(!e||!$('#zme').open)return;e.innerHTML=ZE.side();if(CK.on){const b=$('#ckb');if(b)b.outerHTML=CK.bar()}const w=$('#zes .cw'),p=S.pages[ZE.i],r=p?.res[ZE.q];if(w&&r){w.querySelectorAll('.mk').forEach(x=>x.remove());w.insertAdjacentHTML('beforeend',ZE.mk(r))}const z=$('#zend');if(z&&r)z.textContent=DED.nTxt(DED.n(r))},
 mk(r){return PF.markHtml(r,ZE.i,ZE.q,true).replace(/ZE\.open\((\d+),("[^"]*"|'[^']*'|[^,]*),(\d+)\)/g,'ZE.mark($3)')},
 draw(){const p=S.pages[ZE.i],q=S.qs.find(x=>x.id===ZE.q);if(!p||!q)return;$('#zmeb').classList.toggle('ck',CK.on);const r=p.res[q.id]||{},L=ZE.L(),k=L.indexOf(ZE.i),a=`${ZE.i},${ja(q.id)}`,nm=(r.marks||[]).filter(m=>m.k!='ded').length,nd=DED.n(r);
  $('#zmeb').innerHTML=`<div class="zeh"><b>${esc(labN(ZE.i))}</b> · ${esc(q.id)}번 ${CK.on?'':`<small>${k+1}/${L.length}</small>`}${nm?`<small>❓⚠ 표시 ${nm}곳 — 누르면 전사에서 그 글자를 골라 줍니다</small>`:''}<small id="zend">${DED.nTxt(nd)}</small><span style="flex:1"></span>
   <button class="btn ghost sm" onclick="ZE.zoom(-.5)" title="작게">－</button><button class="btn ghost sm" onclick="ZE.zoom(0)">맞춤</button><button class="btn ghost sm" onclick="ZE.zoom(.5)" title="크게">＋</button>
   <button class="btn ghost sm" onclick="zoomCrop(${a})" title="AI로 보내는 그림(가림 적용)">AI에 보내는 그림</button><button class="btn ghost sm" onclick="$('#zme').close();GA.at(${a},1)" title="이 답안을 오른쪽 채점 AI 채팅에서 묻기">💬 AI에 묻기</button>${CK.on?'':`<button class="btn ghost sm" ${k>0?'':'disabled'} onclick="ZE.go(-1)">◀ 이전</button><button class="btn ghost sm" ${k<L.length-1?'':'disabled'} onclick="ZE.go(1)">다음 ▶</button>`}<button class="btn ghost sm" onclick="$('#zme').close()">닫기</button></div>
  ${CK.on?CK.bar():''}<div class="zeb"><div id="zes"><div class="cw" style="width:${ZE.z*100}%"><img src="${r.crop}">${ZE.mk(r)}</div>${TK.figs(p,q.id,1)}</div>
  <div class="zer"><textarea id="zet" spellcheck="false" oninput="upd(${a},'text',this.value)" placeholder="전사">${esc(r.text||'')}</textarea><div id="zesd">${ZE.side()}</div></div></div>`}};
/* ===== v42.2 🔎 확인 창(수행평가): 결과표의 '확인할 학생'만 한 명씩, 큰 창(ZE)에서 문제 자리(❓·⚠)를 확대해 보여 줌 =====
   Enter = 지금 그대로 맞음·다음 · 1·2·3… = ⚠ 애매한 요소의 수준(A·B·C…) · ←→ = 이전·다음 · 전사 칸에서 Ctrl+Enter = 맞음·다음
   👤 이름: 이름 칸 그림(화면에서만) + 아직 안 맞춰진 명렬 학생 중 닮은 순 후보 단추 */
var CK={on:false,L:[],k:0,
 open(i0){const L=S.pages.map((p,i)=>i).filter(i=>PF.flags(S.pages[i]).length);if(!L.length)return msg('확인할 학생이 없습니다.');CK.L=L;CK.k=Math.max(0,i0!=null?L.indexOf(i0):0);CK.on=true;ZE.z=1.5;CK.show()},
 q(i){const p=S.pages[i];return S.qs.find(q=>{const r=p.res[q.id];return r&&(r.amb&&!r.checked||hasT(r)&&!r.tok&&PF.uncT(r.text))})||S.qs.find(q=>p.res[q.id]?.crop)||S.qs[0]},
 show(){const i=CK.L[CK.k],q=CK.q(i),r=S.pages[i]?.res[q.id];const M=(r?.marks||[]),mk=M.findIndex(m=>m.k=='amb'&&r.amb&&!r.checked),mu=M.findIndex(m=>m.k=='unc');ZE.open(i,q.id,mk>=0?mk:mu>=0?mu:null)},
 go(d){const k=CK.k+d;if(k<0)return;if(k>=CK.L.length)return CK.end();CK.k=k;CK.show()},
 end(){const left=S.pages.filter(p=>PF.flags(p).length).length;CK.on=false;$('#zme').close();render();setTimeout(()=>document.querySelector('.pfres')?.scrollIntoView({behavior:'smooth',block:'start'}),60);msg(left?`확인 창을 마쳤습니다 — 아직 확인할 학생 ${left}명(건너뛴 학생·이름을 고르지 않은 학생).`:'✔ 확인할 학생을 모두 확인했습니다.')},
 /* ⚠ 애매한 요소: AI가 쓴 이유의 [N] → 그 요소, 없으면 -1 */
 ambEl(r,q){if(!r?.amb||r.checked)return-1;const m=/\[(\d+)\]/.exec(String(r.ambWhy||'')+' '+String(r.ambTag||''));const k=m?+m[1]-1:-1;return k>=0&&k<(q.rub||[]).length?k:-1},
 lv(d){const i=ZE.i,q=S.qs.find(x=>x.id===ZE.q),r=S.pages[i]?.res[ZE.q];if(!q||!r)return;const k=CK.ambEl(r,q);if(k<0)return msg('어느 요소가 애매한지 AI가 적지 않았습니다 — 오른쪽 수준 단추를 누르세요.');const l=(q.rub[k].lv||[])[d-1];if(!l)return;rubPick(i,q.id,k,+l.pts||0,l.n);ZE.draw()},
 ok(){const i=ZE.i,p=S.pages[i];if(!p)return;const t=$('#zet');if(t&&ZE.q&&p.res[ZE.q]&&t.value!==p.res[ZE.q].text)upd(i,ZE.q,'text',t.value);
  for(const q of S.qs){const r=p.res[q.id];if(!r)continue;if(hasT(r)&&!r.tok)r.tok=true;if(r.amb&&!r.checked)r.checked=true}
  if(p.stu&&p.stu.conf<.6&&!p.stu.man)p.stu={...p.stu,man:true,how:'man'};save();
  if(NM.has()&&!p.stu){ZE.draw();const b=document.querySelector('#ckb .cknm');if(b){b.classList.add('on');setTimeout(()=>b.classList.remove('on'),1600)}return msg('이름을 읽지 못한 학생입니다 — 위의 후보나 목록에서 학생을 고르면 다음으로 넘어갈 수 있습니다.')}
  CK.go(1)},
 nm(k){NM.pick(ZE.i,String(k));ZE.draw()},
 /* 이름 후보: 아직 답안지와 안 맞춰진 명렬 학생 + 지금 붙은 학생, 읽은 글자와 닮은 순 */
 cand(p){const R=NM.R(),M=new Set((NM.miss||[]).map(r=>r.id+'|'+r.name)),C=R.map((r,k)=>[r,k]).filter(([r])=>M.has(r.id+'|'+r.name)||p.stu&&r.id===p.stu.id&&r.name===p.stu.name);
  return C.map(([r,k])=>[r,k,p.hd?NM.score(p.hd,r):0]).sort((a,b)=>b[2]-a[2]).slice(0,4)},
 bar(){const i=ZE.i,p=S.pages[i];if(!p)return'';const q=S.qs.find(x=>x.id===ZE.q),r=p.res[ZE.q]||{},F=PF.flags(p),U=(r.marks||[]).filter(m=>m.k=='unc').map(m=>m.t),ak=q?CK.ambEl(r,q):-1;
  const it=[];if(F.includes('unc'))it.push(`<span class="iu">❓ 확실하지 않은 글자${U.length?' '+U.slice(0,4).map(t=>'“'+esc(t)+'”').join(' '):''} — 스캔과 다르면 오른쪽 전사를 고치세요</span>`);
  if(F.includes('amb'))it.push(`<span class="ia">⚠ 수준이 애매함${ak>=0?` — ${esc(rubNo(q.rub[ak],ak)+' '+(q.rub[ak].name||''))}`:''}${r.ambWhy?': '+esc(r.ambWhy):''}${ak>=0?` <small>(${(q.rub[ak].lv||[]).map((l,j)=>`${j+1}=${esc(l.n)}`).join(' · ')})</small>`:''}</span>`);
  if(F.includes('err'))it.push(`<span class="ie">오류 — 🔁 이 답안 다시 채점</span>`);
  if(!F.length)it.push('<span class="okl">✔ 확인함</span>');
  const nm=NM.has()&&(F.includes('nm')||p.stu?.man)?`<div class="cknm">${PF.hdHtml(p)}<span>👤 ${p.stu?`${esc(NM.tag(p))}${p.stu.man?' ✔':' <small>(읽은 글자와 조금 닮음 — 맞으면 Enter)</small>'}`:'<b>이름을 못 읽음 — 고르세요</b>'}</span>${CK.cand(p).map(([r0,k,v])=>`<button class="btn ${p.stu&&p.stu.id===r0.id&&p.stu.name===r0.name?'grn':'ghost'} sm" onclick="CK.nm(${k})" title="읽은 글자와 닮은 정도 ${Math.round(v*100)}%">${esc((r0.id||'')+' '+r0.name)}</button>`).join('')}${NM.badge(i)}</div>`:'';
  const n=CK.L.length,left=CK.L.filter(j=>PF.flags(S.pages[j]).length).length;
  return`<div id="ckb" class="ckb"><div class="ckh"><b>🔎 확인 ${CK.k+1}/${n}</b><small>남은 학생 ${left}명</small>${it.join('')}<span style="flex:1"></span><button class="btn ghost sm" ${CK.k>0?'':'disabled'} onclick="CK.go(-1)">◀ 이전</button><button class="btn ghost sm" onclick="CK.go(1)" title="확인하지 않고 넘어감(나중에 다시)">건너뛰기 ▶</button><button class="btn grn" onclick="CK.ok()">✔ 맞음 · 다음 <small>Enter</small></button></div>${nm}<small class="hint">Enter 맞음·다음 · ${ak>=0?'1·2·3 = 애매한 요소 수준 · ':''}←→ 이전·다음 · 전사를 고쳤으면 🔁 이 답안 다시 채점(점수는 그대로 두면 고친 글자만 저장)</small></div>`}};
document.addEventListener('keydown',e=>{if(!CK.on||!$('#zme')?.open)return;const tg=e.target?.tagName||'',typing=/^(TEXTAREA|INPUT|SELECT)$/.test(tg)||e.target?.isContentEditable;
 if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();CK.ok();return}if(typing||e.altKey||e.ctrlKey||e.metaKey)return;
 if(e.key==='Enter'&&tg!=='BUTTON'&&!e.shiftKey){e.preventDefault();CK.ok()}else if(e.key==='ArrowRight'){e.preventDefault();CK.go(1)}else if(e.key==='ArrowLeft'){e.preventDefault();CK.go(-1)}else if(/^[1-9]$/.test(e.key)){e.preventDefault();CK.lv(+e.key)}});
var DUP={
 async hx(g){if(g.hx)return g.hx;try{const b=await(await fetch(g.img)).arrayBuffer(),d=new Uint8Array(await crypto.subtle.digest('SHA-256',b));g.hx=[...d.slice(0,12)].map(x=>x.toString(16).padStart(2,'0')).join('')}catch{g.hx=''}return g.hx},
 async scan(){const P=S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip);if(P.length<2)return 0;let n=0,k=0;const seen=new Map(),stu=new Map();
  for(const[p]of P){if(++k%10==0)msg(`두 번 올린 답안이 있는지 보는 중… ${k}/${P.length}`);const G=pgsOf(p),L=G.map(pgRec);let ch=false;for(const g of L){if(g.absent)continue;if(!g.hx){await DUP.hx(g);ch=true}}if(ch)setPgs(p,L);
   const H=pgsOf(p).filter(g=>!g.absent&&g.hx).map(g=>g.hx);let of=null,why='';for(const h of H)if(seen.has(h)&&seen.get(h)!==p){of=seen.get(h);why='same';break}
   /* 다시 스캔한 같은 학생: 가린 칸 글씨가 명렬의 한 학생과 아주 닮고(.85↑), 앞서 다른 파일로 올린 답안지도 그 학생과 아주 닮음 */
   let sk='';if(p.hd&&NM.has()){let bi=-1,bv=0;NM.R().forEach((r,j)=>{const v=NM.score(p.hd,r);if(v>bv){bv=v;bi=j}});if(bv>=.85)sk=clsOf(p)+'|'+bi}
   if(!of&&sk&&stu.has(sk)&&stu.get(sk)!==p&&stu.get(sk).file!==p.file){of=stu.get(sk);why='stu'}
   if(of&&!p.dupKeep){p.skip=true;p.dup={of:of.imgId,why,at:Date.now()};n++;continue}
   for(const h of H)if(!seen.has(h))seen.set(h,p);if(sk&&!stu.has(sk))stu.set(sk,p)}
  if(n)DUP.rematch();
  if(n){await save();msg(`같은 답안지를 두 번 올린 것 ${n}건을 찾아 채점에서 뺐습니다(알림 칸에서 되돌릴 수 있음).`)}return n},
 /* 중복을 뺀 뒤 명렬 대조를 다시(뺀 답안지가 다른 학생 자리를 차지하지 않게) */
 rematch(){if(!NM.has())return;S.pages.forEach(p=>{if(p.skip&&p.dup)delete p.stu});NM.match();if(pfOn()){const low=NM.lowN();S.pfNotes=(S.pfNotes||[]).filter(x=>x.k!=='nm');if(low)PF.note(`학번·이름을 명렬과 대조했습니다. 확실하지 않은 학생 ${low}명은 학생 카드의 👤 목록에서 고르세요.`,'nm')}},
 list(){return S.pages.map((p,i)=>[p,i]).filter(([p])=>p.dup&&p.skip)},
 orig(p){return S.pages.findIndex(x=>x.imgId===p.dup?.of)},
 keep(i){const p=S.pages[i];if(!p)return;p.skip=false;p.dupKeep=true;delete p.dup;DUP.rematch();go(async()=>{if(layout(p))await crop(p);await save();render()}).then(()=>{if(pfOn()&&PF.rubOk())setTimeout(()=>agentGo(),30)})},
 drop(i){const p=S.pages[i];if(!p?.dup)return;p.dupOk=true;save();render()},
 dropAll(){for(const[p]of DUP.list())p.dupOk=true;save();render()},
 /* v37 중복 쪽 정리: 중복으로 뺀 쪽을 목록에서 아예 지움(저장 공간도 비움). 다시 찾기 → 지우기를 한 번에 */
 tidy(){go(async()=>{await DUP.scan();const L=DUP.list();if(!L.length){msg('중복 쪽이 없습니다.');return}
  if(!await appConfirm(`두 번 올린 답안지 ${L.length}건(${L.reduce((a,[p])=>a+pgN(p),0)}쪽)을 목록에서 지울까요?\n먼저 올린 답안지와 점수는 그대로 둡니다.`))return;
  const D=new Set(L.map(([p])=>p));S.pages=S.pages.filter(p=>!D.has(p));DUP.rematch();const ok=await save();if(ok)gcImgs();render();msg(`중복 쪽 ${D.size}건을 지웠습니다.`)},null,'🧹 중복 쪽 정리')},
 html(){const L=DUP.list();if(!L.length)return'';
  return`<div class="dupw"><div class="h"><b>🔁 두 번 올린 답안 ${L.length}건</b><small>나중에 올린 것을 채점에서 뺐습니다(점수는 한 번만). 다른 학생이면 '둘 다 채점'을 누르세요.</small><button class="btn sm red" onclick="DUP.tidy()" title="중복으로 뺀 답안지를 목록에서 지웁니다(먼저 올린 것과 점수는 그대로)">🧹 중복 쪽 정리 (${L.length}건 지우기)</button></div>
  ${(R=>R.slice(0,5).join('')+(R.length>5?`<details><summary>나머지 ${R.length-5}건 보기</summary>${R.slice(5).join('')}</details>`:''))(L.map(([p,i])=>{const o=DUP.orig(p);return`<div class="r"><img src="${p.img}" onclick="zoomPage(${i})" title="크게 보기"><span><b>${esc(p.file)} ${p.idx}쪽</b> = ${o>=0?`<b>${esc(labN(o))}</b> (${esc(S.pages[o].file)} ${S.pages[o].idx}쪽)`:'앞서 올린 답안'} <small>${p.dup.why=='same'?'그림이 똑같음':'명렬 대조에서 같은 학생'}</small></span>
   ${p.dupOk?'<small>✔ 중복 확인함</small>':`<button class="btn sm" onclick="DUP.drop(${i})">✔ 중복 맞음</button>`}<button class="btn ghost sm" onclick="DUP.keep(${i})">↩ 다른 학생 — 둘 다 채점</button></div>`}))}</div>`}};
/* ===== v31 빠진 쪽: 학생마다 📭 미제출로 처리 또는 ⏳ 보강(나중에 그 쪽을 올리면 그 학생만 다시 전사·채점) =====
   p.absMode: undefined = 아직 안 고름(미제출로 임시 채점), 'none' = 미제출 확정, 'wait' = 보강 기다림(임시 점수) */
Object.assign(PF,{
 absStu(){if(!pfOn())return[];const U=S.sheet.use||[];return S.pages.map((p,i)=>[p,i]).filter(([p])=>!p.skip&&PF.absOf(p).some(k=>U.includes(k)))},
 absMode(i,m){const p=S.pages[i];if(!p)return;if(m)p.absMode=m;else delete p.absMode;save();render()},
 absAll(m){for(const[p]of PF.absStu())if(!p.absMode||m==='none'&&p.absMode!=='wait')p.absMode=m;save();render()},
 absNote(p){if(!pfOn())return'';/* 태블릿 평가 등 활동지 양식이 없으면 '빠진 쪽'도 없음 */const A=PF.absOf(p).filter(k=>(S.sheet.use||[]).includes(k));return A.length?`${A.join('·')}쪽 ${p.absMode==='wait'?'결시·재응시(보강 기다림)':'미제출'}`:''},
 absHtml(){const L=PF.absStu();if(!L.length)return'';const und=L.filter(([p])=>!p.absMode).length;
  return`<div class="pfabs"><div class="h"><b>📭 쪽이 빠진 학생 ${L.length}명</b><small>활동지 ${S.sheet.pps}쪽 중 일부만 냈습니다. 학생마다 하나를 고르세요 — 📭 미제출: 그 쪽 요소를 최저 수준으로 확정 · ⏳ 보강: 지금은 미제출로 임시 채점하고, 나중에 그 쪽을 올리면 그 학생만 다시 채점</small>${und>1?`<button class="btn ghost sm" onclick="PF.absAll('none')">모두 📭 미제출</button>`:''}</div>
  ${L.map(([p,i])=>{const A=PF.absOf(p).filter(k=>(S.sheet.use||[]).includes(k)),m=p.absMode;return`<div class="r${m?' '+m:''}"><b>${esc(labN(i))}</b><span>${A.join('·')}쪽 없음</span>
   <button class="btn sm ${m==='none'?'':'ghost'}" onclick="PF.absMode(${i},'none')" title="그 쪽(차시)을 미제출로 확정합니다">📭 미제출${m==='none'?' ✔':''}</button>
   <button class="btn sm ${m==='wait'?'amb':'ghost'}" onclick="PF.absMode(${i},'wait')" title="결시·재응시·보강할 학생: 지금 점수는 임시이고, 그 쪽을 올리면 다시 채점합니다">⏳ 결시·재응시${m==='wait'?' ✔':''}</button>
   ${m==='wait'?fileBtn('📤 보강한 쪽 올리기','vio sm','.pdf,image/*',`PF.bgUp(${i},[...this.files])`,1):''}</div>`}).join('')}</div>`},
 /* 보강한 쪽 올리기: 빠진 자리에 넣고(빈 자리가 하나면 거기, 여럿이면 쪽 모양으로) 그 학생만 다시 전사·채점 */
 async bgUp(i,fs){const p=S.pages[i];if(!p||!fs.length)return;const sc=+$('#scale').value||2,N=[];RUN.lab='📤 보강한 쪽 올리기';
  for(const f of fs){const im=await toImgs(f,sc,0,'[보강] ',true);for(const[k,b0]of im.entries()){const b=await storeBlob(b0),o=await load(b.url);N.push({img:b.url,imgId:b.id,w:o.width,h:o.height,file:f.name,idx:k+1,n:im.length})}}
  if(!N.length)throw new Error('올린 파일에서 쪽을 읽지 못했습니다.');
  const L=pgsOf(p).map(pgRec),slots=L.map((g,k)=>g.absent?k:-1).filter(k=>k>=0),P=L.length;if(!slots.length)throw new Error('이 학생은 빠진 쪽이 없습니다.');
  let put=null;if(slots.length===1&&N.length===1)put=[[slots[0],N[0]]];
  else{const have=L.filter(g=>!g.absent),r=await PF.align([...have,...N].map(rec=>({rec})),'stu',P);
   if(r&&r.G.length===1){const g=r.G[0],ok=have.every(h=>g.some(x=>x?.rec===h))&&N.every(n=>g.some(x=>x?.rec===n));if(ok){const T=[];g.forEach((x,k)=>{if(x&&N.includes(x.rec))T.push([k,x.rec])});if(T.every(([k])=>L[k].absent))put=T}}
   if(!put)put=slots.slice(0,N.length).map((k,j)=>[k,N[j]])}
  for(const[k,rec]of put)L[k]=rec;setPgs(p,L);const left=PF.absOf(p).filter(k=>(S.sheet.use||[]).includes(k));if(left.length)p.absMode='wait';else delete p.absMode;
  ORD.delete(p);p.grp=1;for(const r of Object.values(p.res||{}))if(r.key)r.key='~'+r.key;if(!await PF.askMasks()){await save();render();throw new Error(PF.NOASK)}if(layout(p))await crop(p);await save();
  PF.note(`${labN(i)}: 보강한 ${put.map(([k])=>k+1).join('·')}쪽을 넣었습니다${left.length?` (아직 ${left.join('·')}쪽 없음)`:''}. 이 학생을 다시 전사·채점합니다.`,'bg'+i);render();setTimeout(()=>agentGo(),30)}});

/* ===== 첫 화면: 평가 목록(서술형 = 학년도·학기·중간/기말, 수행평가 = 제목) → 골라서 들어가기 ===== */
const TERMS=['중간','기말'];
const wsName=w=>w.kind=='essay'&&w.exam?`${w.year}학년도 ${w.sem}학기 ${w.term}고사${w.subj?' · '+w.subj:''} · 서술형 채점`:w.kind=='review'?XR.name({info:w}):w.kind=='exam'?XM.examName({info:w}):w.kind=='perf'?(w.title||'수행평가'):w.year?`${w.year}학년도 ${w.sem}학기 ${w.term}고사${w.subj?' · '+w.subj:''}`:(w.title||'서술형 평가');
const wsSub=w=>w.kind=='review'?(w.title||''):w.kind=='exam'?(w.title||''):w.kind=='perf'?[w.year?`${w.year}학년도 ${w.sem}학기`:'',w.subj].filter(Boolean).join(' · '):w.title&&w.year?w.title:'';
const wsDef=()=>{const d=new Date(),m=d.getMonth()+1,y=m<=2?d.getFullYear()-1:d.getFullYear(),sem=m>=3&&m<=8?1:2,term=sem==1?(m<=5?'중간':'기말'):(m>=9&&m<=10?'중간':'기말');return{year:y,sem,term}};
async function wsSaveIdx(){await tx('k','readwrite',s=>{s.put(WS,'WS')},DBM)}
let wsT=0;function wsTouch(){if(!WSCUR)return;WSCUR.upd=Date.now();clearTimeout(wsT);wsT=setTimeout(()=>wsSaveIdx().catch(()=>{}),3000)}
/* 처음 한 번: 예전 자료('S')가 있으면 "기존 자료" 평가로 목록에 올림(자료는 옮기지 않음) */
async function wsInit(){/* 데스크 안에서는 첫 화면을 그릴 때 읽음 */if(!PCS.on)try{await NM.ensure()}catch{}WS=(await tx('k','readonly',s=>s.get('WS'),DBM))||{list:[],last:''};if(!Array.isArray(WS.list))WS.list=[];
 if(!WS.list.some(w=>w.id==='legacy')){const d=await tx('k','readonly',s=>s.get('S'),DBM);
  if(d&&((d.qs||[]).length||(d.pages||[]).length)){const perf=(d.qs||[]).length>0&&d.qs.every(q=>q.type=='rubric');WS.list.unshift({id:'legacy',kind:perf?'perf':'essay',title:'기존 자료 (이전 버전에서 쓰던 것)',made:Date.now(),upd:Date.now()});await wsSaveIdx()}}}
async function wsStat(w){if(w.kind=='review')return XR.stat(w.id);if(w.kind=='exam')return XM.stat(w.id);try{const d=await tx('k','readonly',s=>s.get(w.id==='legacy'?'S':'S:'+w.id),w.id==='legacy'?DBM:dbWs());if(!d)return'비어 있음';const P=(d.pages||[]).filter(p=>!p.skip),Q=d.qs||[];let n=0,g=0;
 for(const p of P)for(const q of Q){const r=p.res?.[q.id];if(!r?.cropId&&!r?.text&&!r?.rv)continue;n++;if(r.rv&&r.score!==''&&r.score!=null)g++}
 return`문항 ${Q.length} · 학생 ${P.length}명${n?` · 채점 ${Math.round(100*g/n)}%`:''}`}catch{return''}}
async function homeOpen(){if(busy)return appAlert('작업이 진행 중입니다. 중지한 뒤 평가 목록으로 가세요.');if(XC){try{await XM.leave()}catch(e){await appAlert('⚠ 출제 자료 저장에 실패했습니다: '+e.message)}}if(XRC){try{await XR.leave()}catch(e){await appAlert('⚠ 검토 자료 저장에 실패했습니다: '+e.message)}}if(WSCUR){await save();clearTimeout(wsT);await wsSaveIdx().catch(()=>{})}
 document.querySelectorAll('dialog[open]').forEach(d=>d.close());WSCUR=null;document.body.classList.add('home');$('#home').hidden=false;if(PCS.on)await NM.ensure(true);await homeRender()}
async function homeRender(){const L=WS.list,E=L.filter(w=>w.kind!='perf'&&w.kind!='exam'&&w.kind!='review').sort((a,b)=>(b.year||0)-(a.year||0)||(b.sem||0)-(a.sem||0)||TERMS.indexOf(b.term)-TERMS.indexOf(a.term)||(b.upd||0)-(a.upd||0)),
  Pf=L.filter(w=>w.kind=='perf').sort((a,b)=>(b.year||0)-(a.year||0)||(b.sem||0)-(a.sem||0)||(b.upd||0)-(a.upd||0)),Xm=L.filter(w=>w.kind=='exam').sort((a,b)=>(b.year||0)-(a.year||0)||(b.sem||0)-(a.sem||0)||(b.round||0)-(a.round||0)||(b.upd||0)-(a.upd||0)),Rv=L.filter(w=>w.kind=='review').sort((a,b)=>(b.year||0)-(a.year||0)||(b.sem||0)-(a.sem||0)||(b.round||0)-(a.round||0)||(b.upd||0)-(a.upd||0)),st={};await Promise.all(L.map(async w=>st[w.id]=await wsStat(w)));
 const card=w=>{const ge=w.kind=='exam'&&E.find(x=>x.exam===w.id);return`<div class="wsc${w.id===WS.last||ge&&ge.id===WS.last?' last':''}" role="button" tabindex="0" onclick="wsEnter(${ja(w.id)})" onkeydown="if(event.key==='Enter')wsEnter(${ja(w.id)})"><b>${esc(wsName(w))}</b><span class="wa"><button onclick="event.stopPropagation();wsEdit(${ja(w.id)})" title="이름·학기 바꾸기">✏</button><button onclick="event.stopPropagation();wsDel(${ja(w.id)})" title="이 평가 삭제" style="color:var(--red)">🗑</button></span><small>${[wsSub(w),st[w.id],w.upd?'최근 작업 '+new Date(w.upd).toLocaleDateString('ko-KR'):''].filter(Boolean).map(esc).join(' · ')}${w.id===WS.last?' · <b style="color:var(--blue)">마지막으로 연 평가</b>':''}${ge?` · <a href="#" onclick="event.preventDefault();event.stopPropagation();wsEnter(${ja(ge.id)})">📝 서술형 채점 열기</a>`:''}</small></div>`};
 const grp=(A,key)=>{let o='',last=null;for(const w of A){const k=key(w);if(k!==last){o+=`<div class="hmg">${esc(k)}</div>`;last=k}o+=card(w)}return o};
 $('#home').innerHTML=`<div class="hm"><header><h1>통합 평가 도우미</h1><small>출제·채점할 평가를 고르거나 새로 만드세요. 평가마다 문항·채점기준·답안지·점수가 따로 저장됩니다.</small></header>
  <nav class="hmenu"><button class="btn vio sm" onclick="hsetOpen()">⚙ 설정 · AI 연결</button><span id="hsetsum" onclick="hsetOpen()" title="눌러서 설정 열기"></span><span class="xsp"></span><button class="btn ghost sm" onclick="NM.open()" title="모든 평가가 함께 쓰는 학생 명렬(학번·이름) — 이 기기에만, AI로 보내지 않음">👥 학생 명렬 (${NM.gs().length?NM.gs().map(g=>g+"학년 "+NM.all().filter(r=>r.g===g).length).join(" · "):"없음"})</button><button class="btn ghost sm" onclick="stdOpen()" title="모든 평가가 함께 쓰는 성취기준 목록">📚 성취기준 목록 (${STDL.list.length})</button></nav><div class="hmc x3 x4">
  <section class="hms" ondragover="event.preventDefault()" ondrop="event.preventDefault();go(()=>PF.homeStart([...event.dataTransfer.files]))"><div class="h"><h2 style="flex-basis:100%">📋 수행평가</h2></div><label class="hmdrop" role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.querySelector('input').click()}"><input type="file" hidden multiple accept=".pdf,.hwp,.hwpx,image/*,.txt,.xlsx,.xls,.csv" onchange="go(()=>PF.homeStart([...this.files]),this)"><b>📂 새 수행평가 채점</b><span>파일을 여기에 끌어다 놓거나 눌러서 한꺼번에 고르세요</span><small>✔ 평가계획서(PDF·한글) ✔ 학생 활동지 스캔 PDF<br>${NM.has()?`👥 학생 명렬 ${NM.R().length}명 자동 사용`:'＋ 학생 명렬은 위 👥 단추로 한 번만'}</small></label><p class="hint" style="margin:6px 0 0">고르면 새 수행평가를 만들고 채점까지 알아서 합니다. <button class="lnk" onclick="wsNew('perf')">빈 수행평가로 시작</button></p>${Pf.length?grp(Pf,w=>w.year?`${w.year}학년도 ${w.sem}학기`:'학기 미지정'):'<div class="hme">아직 수행평가가 없습니다.</div>'}</section>
  <section class="hms"><div class="h"><h2>🖋 정기고사 출제</h2><button class="btn grn" onclick="wsNew('exam')">+ 새 정기고사</button></div><p class="hint">객관식·서술형 시험지를 만들어 학교 양식(한글 hwpx)으로 내보내고, 시험 뒤에는 그 시험 안 <b>📝 서술형 채점</b>에서 학생 답안지를 올려 채점합니다(문항·모범답안·채점기준을 그대로 씀).</p>${Xm.length?grp(Xm,w=>w.year?`${w.year}학년도 ${w.sem}학기`:'학기 미지정'):'<div class="hme">아직 정기고사가 없습니다.</div>'}${(()=>{const E0=E.filter(w=>!w.exam||!Xm.some(x=>x.id===w.exam));return E0.length?`<details class="hmold"${E0.some(w=>w.id===WS.last)?' open':''}><summary>지난 서술형 평가 ${E0.length}개 <small>(시험지와 연결되지 않은 예전 채점 자료)</small></summary>${grp(E0,w=>w.year?`${w.year}학년도 ${w.sem}학기`:'학기 미지정')}</details>`:''})()}</section>
  <section class="hms"><div class="h"><h2>🔎 시험 원안 검토</h2><button class="btn amb" onclick="wsNew('review')">+ 새 원안 검토</button></div><p class="hint">평가 관리자용. 과목마다 받은 원안(시험 백업·정답배점표·한글 파일)을 모아 배점·정답 분포·형식·성취기준·중복 문항을 자동 점검하고, 문항별 의견·상태·기록을 남깁니다.</p>${Rv.length?grp(Rv,w=>w.year?`${w.year}학년도 ${w.sem}학기`:'학기 미지정'):'<div class="hme">아직 원안 검토가 없습니다.</div>'}</section></div>
  <p class="hint">${PCS.on?"자료는 이 PC(업무 데스크)에 저장되고, 이 PC 에서는 어느 브라우저로 열어도 그대로 보입니다.":"자료는 이 브라우저에만 저장됩니다."} 평가 안에서 <b>⋯ 관리 → 💾 전체 백업 저장</b>으로 평가마다 파일을 남겨 두세요(백업 불러오기는 지금 연 평가에 불러옵니다).${L.some(w=>w.id==='legacy')?' "기존 자료"는 예전 버전 파일(v2·v3)과 같은 자료입니다.':''}</p></div>`;hsetDlg();aiMove(true)}
function hsetDlg(){if($('#hsetd'))return;const d=document.createElement('dialog');d.id='hsetd';d.style.width='min(920px,96vw)';d.innerHTML=`<div class="f" style="align-items:center"><h3 style="margin:0">⚙ 설정 · AI 연결</h3><span class="xsp"></span><button class="btn ghost sm" onclick="$('#hsetd').close()">✕</button></div><p class="hint">출제·문제 코치·AI 채팅·채점·세특에 함께 쓰는 AI입니다. 한 번 정하면 모든 평가에 쓰입니다. 채점 세부 설정은 평가 안 ⚙ 설정에 있습니다.</p><div id="homeAi"></div><div class="f" style="margin-top:10px"><span class="xsp"></span><button class="btn" onclick="$('#hsetd').close()">완료</button></div>`;document.body.appendChild(d);d.addEventListener('close',()=>{hsetSum();if(window.XA)XA.draw()})}
function hsetOpen(){hsetDlg();aiMove(true);const d=$('#hsetd');if(!d.open)d.showModal()}
/* v15: 기초 설정(AI 연결 칸)은 첫 화면에 두고, 평가 안 ⚙ 설정을 열 때만 그 창으로 옮김(같은 칸 하나라 값·동작이 같음) */
function aiMove(home){const a=$('#aiSec'),t=home?$('#homeAi'):$('#aiSlot');if(a&&t&&a.parentNode!==t)t.appendChild(a);hsetSum();if(window.CX&&home&&($('#prov').value=='cx'||!aiReady()))CX.probe().then(i=>{if(i&&i.ready&&!aiReady())hsetSum()})}
function aiReady(){const p=$('#prov').value;return!!$('#model').value&&(!!$('#key').value.trim()||!(cloud(p)||p=='cx'))}
function hsetSum(){const e=$('#hsetsum');if(!e)return;const m=$('#model').value;e.innerHTML=!aiReady()&&m?'<b style="color:var(--red)">업무 데스크와 연결이 끊겼습니다 — 업무 데스크 창에서 채점 앱을 다시 여세요</b>':m?esc(`${PN[$('#prov').value]||''} · ${aiSumTxt()}`):'<b style="color:var(--red)">쓸 AI 가 없습니다 — 업무 데스크 ⚙ 설정 → AI 에서 연결하세요</b>'}
let WSE=null;
/* 창 안의 빠진 칸 안내: 알림 창을 겹쳐 띄우지 않고 그 자리에 적고 칸에 커서를 둠. 고치기 시작하면 사라짐 */
function wsWarn(t,id){const e=$('#wse');e.textContent=t||'';e.hidden=!t;if(id)$('#'+id)?.focus()}
function wsForm(w){wsWarn();const d=wsDef(),Y=new Date().getFullYear(),ys=[...new Set([Y+1,Y,Y-1,Y-2,w.year].filter(Boolean))].sort((a,b)=>b-a),perf=w.kind=='perf';
 const yS=`<select id="wsy">${perf?'<option value="">(지정 안 함)</option>':''}${ys.map(y=>`<option value="${y}"${(w.year??(perf?d.year:d.year))==y?' selected':''}>${y}학년도</option>`).join('')}</select>`,sS=`<select id="wss">${[1,2].map(s=>`<option value="${s}"${(w.sem??d.sem)==s?' selected':''}>${s}학기</option>`).join('')}</select>`;
 if(w.kind=='review'){$('#wsb').innerHTML=`<div class="f">${yS.replace('<option value="">(지정 안 함)</option>','')} ${sS} <select id="wsr">${[1,2].map(r=>`<option value="${r}"${(w.round||1)==r?' selected':''}>${r}차</option>`).join('')}</select> 정기시험</div><p class="hint">한 번의 정기시험(예: 2학기 2차)에 대해 전 과목 원안을 모아 검토합니다. 1차 = 중간고사, 2차 = 기말고사.</p>`;return}
 if(w.kind=='exam'){$('#wsb').innerHTML=`<div class="f">${yS.replace('<option value="">(지정 안 함)</option>','')} ${sS} <select id="wsr">${[1,2].map(r=>`<option value="${r}"${(w.round||1)==r?' selected':''}>${r}차</option>`).join('')}</select> 정기시험</div><div class="f">과목 <input id="wsj" value="${esc(w.subj||'')}" placeholder="예: 통합과학" style="width:160px"> 학년 <input id="wsg" value="${esc(w.grade||'')}" placeholder="1" style="width:50px"></div>${w.id?'':`<div class="f">객관식 <input id="wsmn" type="number" min="0" max="40" value="20" style="width:56px">문항 <input id="wsmp" type="number" min="0" step="0.5" value="70" style="width:64px">점 · 서술형 <input id="wssn" type="number" min="0" max="20" value="4" style="width:56px">문항 <input id="wssp" type="number" min="0" step="0.5" value="30" style="width:64px">점</div>`}<p class="hint">1차 = 중간고사, 2차 = 기말고사에 해당합니다. ${w.id?'':'만들면 이 수만큼 빈 문항을 만들고 배점을 나눈 뒤 1번 문항으로 바로 들어갑니다. 지난 시험의 출제 교사 명단과 학교 시험지 양식도 그대로 불러옵니다. '}시험일·과목코드·난이도별 배점은 들어가서 ⚙ 시험 설계에서 언제든 고칩니다.</p>`;return}
 $('#wsb').innerHTML=(perf?`<label class="f col">수행평가 제목 <input id="wsn" value="${esc(w.title||'')}" placeholder="예: 1학년 과학 탐구 보고서"></label><div class="f">학기(선택) ${yS} ${sS}</div><label class="f col">과목·학년 (선택) <input id="wsj" value="${esc(w.subj||'')}" placeholder="예: 통합과학 1학년"></label>`:
  `<div class="f">${yS} ${sS} <select id="wst2">${TERMS.map(t=>`<option${(w.term||d.term)==t?' selected':''}>${t}</option>`).join('')}</select>고사</div><label class="f col">과목·학년 (선택) <input id="wsj" value="${esc(w.subj||'')}" placeholder="예: 물리학Ⅰ 2학년"></label>${w.id==='legacy'?'<p class="hint">"기존 자료"에 학기를 정하면 목록에서 그 학기로 보입니다(자료는 그대로).</p>':''}`)}
function wsNew(kind){WSE={kind,isNew:true};$('#wst').textContent=kind=='perf'?'새 수행평가':kind=='exam'?'새 정기고사 출제':kind=='review'?'새 시험 원안 검토':'새 서술형 평가';$('#wsok').textContent='만들고 들어가기';wsForm({kind});deskSubj();$('#wsd').showModal();setTimeout(()=>($('#wsn')||$('#wsj'))?.focus(),50)}
function wsEdit(id){const w=WS.list.find(x=>x.id===id);if(!w)return;WSE={id,kind:w.kind};$('#wst').textContent='평가 정보 바꾸기';$('#wsok').textContent='저장';wsForm(w);deskSubj();$('#wsd').showModal()}
async function wsSubmit(){const perf=WSE.kind=='perf',y=$('#wsy').value,o={kind:WSE.kind,year:y?+y:null,sem:y?+$('#wss').value:null,subj:($('#wsj')?.value||'').trim()};
 if(WSE.kind=='review'){o.year=+y||new Date().getFullYear();o.sem=+$('#wss').value;o.round=+$('#wsr').value;delete o.subj}else if(WSE.kind=='exam'){o.year=+y||new Date().getFullYear();o.sem=+$('#wss').value;o.round=+$('#wsr').value;o.grade=$('#wsg').value.trim();if(WSE.isNew){const n=k=>Math.max(0,+($('#'+k)?.value)||0);XM._ndz={mcN:Math.min(40,Math.round(n('wsmn'))),mcPts:n('wsmp'),saN:Math.min(20,Math.round(n('wssn'))),saPts:n('wssp')};if(!XM._ndz.mcN&&!XM._ndz.saN)return wsWarn('객관식이나 서술형 문항 수를 하나 이상 넣으세요.','wsmn')}}else if(perf){o.title=$('#wsn').value.trim();if(!o.title)return wsWarn('수행평가 제목을 입력하세요.','wsn')}else o.term=$('#wst2').value;
 if(WSE.isNew){const dup=WS.list.find(w=>w.kind=='essay'&&!perf&&w.year===o.year&&w.sem===o.sem&&w.term===o.term&&(w.subj||'')===o.subj);
  if(dup&&await appConfirm(`"${wsName(dup)}" 평가가 이미 있습니다. 그 평가로 들어갈까요?\n(취소 = 같은 이름으로 하나 더 만들기)`)){$('#wsd').close();return wsEnter(dup.id)}
  const w=deskFrom({id:uid(),...o,made:Date.now(),upd:Date.now()});WS.list.push(w);await wsSaveIdx();$('#wsd').close();return wsEnter(w.id,true)}
 const w=WS.list.find(x=>x.id===WSE.id);Object.assign(w,o);if(!perf&&w.id==='legacy'&&o.year)delete w.title;if(w.kind=='review')await XR.syncInfo(w).catch(e=>appAlert('⚠ 검토 정보 저장 실패: '+e.message));if(w.kind=='exam')await XM.syncInfo(w).catch(e=>appAlert('⚠ 시험 정보 저장 실패: '+e.message));await wsSaveIdx();$('#wsd').close();homeRender()}
async function wsDel(id){const w=WS.list.find(x=>x.id===id);if(!w)return;const s=await wsStat(w);
 if(!await appConfirm(`"${wsName(w)}" 평가를 지울까요?\n(${s})\n\n문항·채점기준·답안지·점수가 모두 지워지고 되돌릴 수 없습니다. 필요하면 취소하고, 들어가서 ⋯ 관리 → 💾 전체 백업 저장을 먼저 하세요.`))return;
 if(!await appConfirm(`정말 지울까요? "${wsName(w)}"`))return;
 if(w.kind=='review')await XR.del(id);else if(w.kind=='exam')await XM.del(id);else if(id==='legacy'){await tx('k','readwrite',st=>{st.delete('S')},DBM);await tx('img','readwrite',st=>{st.clear()},DBM)}
 else{await tx('k','readwrite',st=>{st.delete('S:'+id)},dbWs());const oth=(await tx('k','readonly',st=>st.getAll(),dbWs())).filter(o=>o&&Array.isArray(o.pages)),keep=new Set(oth.flatMap(idsOf)),keys=await tx('img','readonly',st=>st.getAllKeys(),dbWs());const del=keys.filter(k=>!keep.has(k));if(del.length)await tx('img','readwrite',st=>{for(const k of del)st.delete(k)},dbWs())}
 WS.list=WS.list.filter(x=>x.id!==id);if(WS.last===id)WS.last='';await wsSaveIdx();homeRender()}
async function wsEnter(id,isNew){const w=WS.list.find(x=>x.id===id);if(!w)return;if(w.kind=='review')return XR.enter(w,isNew).catch(e=>{console.error(e);appAlert('검토를 열지 못했습니다: '+e.message)});if(w.kind=='exam')return XM.enter(w,isNew).catch(e=>appAlert('시험을 열지 못했습니다: '+e.message));
 db=id==='legacy'?DBM:dbWs();SK=id==='legacy'?'S':'S:'+id;WSCUR=w;WS.last=id;wsSaveIdx().catch(()=>{});
 S={qs:[],pages:[],tpl:{},tplImg:null};PG=0;LISTON=false;qpKey='';ORD=new WeakMap();hdShow.clear();for(const k of['#ff','#qf','#pf','#tf'])if($(k))$(k).value='';
 msg('평가 자료를 불러오는 중…');try{await loadAll()}catch(e){await appAlert('저장된 자료를 불러오지 못했습니다: '+e.message)}
 if(PCS.on)await NM.ensure(true);S.kind=w.kind;S.dm=DM;stdMerge(S.std);if(isNew){S.step=1;await save()}
 $('#wsTitle').textContent=wsName(w);{const b=$('#wsBack');if(b)b.innerHTML=w.exam&&WS.list.some(x=>x.id===w.exam)?`<button class="btn ghost sm" onclick="XM.backTo(${ja(w.exam)})" title="이 채점의 시험지(정기고사 출제)로">🖋 시험지로</button>`:''}$('#steps').textContent=w.kind=='perf'?'활동·루브릭 → 활동지 → 영역 → 전사 → 전사 확인 → 채점 (문제지·모범답안은 있을 때만)':'문제·기준 → 답안지 → 영역 → 전사 → 전사 확인 → 채점';document.title=wsName(w)+' — 통합 평가 도우미';$('#home').hidden=true;document.body.classList.remove('home');render();
 msg(`${wsName(w)} — ${isNew?'새 평가를 만들었습니다. 1단계부터 시작하세요.':'불러왔습니다.'}`);if($('#url').value)models()}
const stdCell=q=>qStd(q).length?qStd(q).map(s=>`<span title="${esc(s.text)}">${esc(s.code||stdLab(s))}</span>`).join('<br>'):'<small style="color:var(--mut)">-</small>';
