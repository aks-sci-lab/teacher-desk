/* ===== 정기고사 출제 모듈(v9) — 부품: 한글 hwpx 암호·압축, 화학식, 수식 변환 =====
   ▸ hwpx 암호(한글 '문서 암호' 방식, 2026-11-28 학교 양식으로 확인): 파일마다
       키 = PBKDF2-HMAC-SHA1( SHA-256(암호 UTF-8), salt, 1024회, 32바이트 ),  AES-256-CBC(iv = salt),
       평문 → raw deflate → 16바이트 배수까지 0으로 채움 → 암호화.  manifest.xml에 size(원래 크기)·checksum(원래 앞 1024바이트 SHA-256)
   ▸ 브라우저 안에서만 풀고 잠금(WebCrypto·CompressionStream). 암호는 어디에도 저장하지 않음 */
const XNS={hp:'http://www.hancom.co.kr/hwpml/2011/paragraph',hc:'http://www.hancom.co.kr/hwpml/2011/core',hh:'http://www.hancom.co.kr/hwpml/2011/head',hs:'http://www.hancom.co.kr/hwpml/2011/section'};
const HX={
 b64:u=>{let s='';const a=new Uint8Array(u);for(let i=0;i<a.length;i+=0x8000)s+=String.fromCharCode.apply(null,a.subarray(i,i+0x8000));return btoa(s)},
 unb64:s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),
 cat(a,b){const o=new Uint8Array(a.length+b.length);o.set(a);o.set(b,a.length);return o},
 async pipe(u,ts){const rd=new Blob([u]).stream().pipeThrough(ts).getReader(),out=[];let n=0;for(;;){const{done,value}=await rd.read();if(done)break;out.push(value);if((n+=value.length)>ZCAP.one){rd.cancel().catch(()=>{});throw zipBig()}}const o=new Uint8Array(n);let k=0;for(const c of out){o.set(c,k);k+=c.length}return o},/* v29: 50MB 넘게 풀리면 멈춤 */
 hasStreams:()=>typeof CompressionStream=='function'&&typeof DecompressionStream=='function',
 deflate(u){return HX.pipe(u,new CompressionStream('deflate-raw'))},
 async inflate(u,size){/* 끝의 0 채움을 몇 바이트 떼야 압축이 정확히 끝나는지 차례로 시도 */
  let z=0;while(z<16&&z<u.length&&u[u.length-1-z]===0)z++;let err;
  if(size!=null&&size>ZCAP.one)throw zipBig();for(let c=0;c<=z;c++){try{const o=await HX.pipe(u.subarray(0,u.length-c),new DecompressionStream('deflate-raw'));if(size==null||o.length===size)return o;err=new Error('크기가 맞지 않음')}catch(e){err=e}}
  throw err||new Error('압축 풀기 실패')},
 async key(pw,salt){const st=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(pw));
  const base=await crypto.subtle.importKey('raw',st,'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-1',salt,iterations:1024},base,256);
  return crypto.subtle.importKey('raw',bits,'AES-CBC',false,['encrypt','decrypt'])},
 async decRaw(k,iv,ct){/* 0 채움(패딩 없음) CBC: 끝에 '올바른 패딩 블록'이 되는 블록을 하나 만들어 붙여 WebCrypto로 풂 */
  const last=ct.subarray(ct.length-16),pad=new Uint8Array(16).fill(16);
  const ext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-CBC',iv:last},k,pad)).subarray(0,16);
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv},k,HX.cat(ct,ext)))},
 async encRaw(k,iv,pt){const n=Math.ceil(pt.length/16)*16,p=new Uint8Array(n);p.set(pt);
  const c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-CBC',iv},k,p));return c.subarray(0,n)},
 /* 매니페스트 읽기: {path:{size,checksum,iv,salt,iter}} */
 manifest(xml){const d=new DOMParser().parseFromString(xml,'application/xml'),o={};
  for(const e of d.getElementsByTagNameNS('*','file-entry')){const ed=e.getElementsByTagNameNS('*','encryption-data')[0];if(!ed)continue;
   const al=ed.getElementsByTagNameNS('*','algorithm')[0],kd=ed.getElementsByTagNameNS('*','key-derivation')[0],sk=ed.getElementsByTagNameNS('*','start-key-generation')[0];
   o[e.getAttribute('full-path')]={media:e.getAttribute('media-type'),size:+e.getAttribute('size'),checksum:ed.getAttribute('checksum'),iv:al?.getAttribute('initialisation-vector'),salt:kd?.getAttribute('salt'),iter:+(kd?.getAttribute('iteration-count')||1024),
    alg:al?.getAttribute('algorithm-name')||'',kdf:kd?.getAttribute('key-derivation-name')||'',start:sk?.getAttribute('start-key-generation-name')||''}}
  return o},
 /* hwpx 열기 → {files:{path:Uint8Array}, order:[path], enc:bool}. 암호가 필요하면 pw 없이 부르면 err.code='PW' */
 async open(buf,pw){if(!window.JSZip)throw new Error('JSZip을 불러오지 못했습니다(인터넷 연결 확인).');
  const z=zipCap(await JSZip.loadAsync(buf)),order=[],files={};z.forEach((p,f)=>{if(!f.dir)order.push(p)});
  for(const p of order)files[p]=await z.file(p).async('uint8array');
  const mt=new TextDecoder().decode(files['mimetype']||new Uint8Array());if(!/hwp\+zip/.test(mt))throw new Error('한글 hwpx 파일이 아닙니다(.hwp는 한글에서 "다른 이름으로 저장 → hwpx"로 바꿔 올려 주세요).');
  const mf=files['META-INF/manifest.xml']?HX.manifest(new TextDecoder().decode(files['META-INF/manifest.xml'])):{},encP=Object.keys(mf);
  if(!encP.length)return{files,order,enc:false};
  for(const p of encP){const m=mf[p];if(!/aes256-cbc/.test(m.alg)||!/pbkdf2/.test(m.kdf)){const e=new Error('지원하지 않는 암호 방식입니다: '+m.alg);throw e}}
  if(!pw){const e=new Error('암호가 걸린 양식입니다. 암호를 입력하세요.');e.code='PW';throw e}
  if(!HX.hasStreams())throw new Error('이 브라우저는 압축 기능(CompressionStream)을 지원하지 않습니다. 최신 크롬·엣지를 쓰세요.');
  const cache={};
  for(const p of encP){const m=mf[p],salt=HX.unb64(m.salt),iv=HX.unb64(m.iv),ks=m.salt;const k=cache[ks]||(cache[ks]=await HX.key(pw,salt));
   let pt;try{pt=await HX.decRaw(k,iv,files[p]);pt=await HX.inflate(pt,m.size)}catch(e){const er=new Error('암호가 맞지 않습니다.');er.code='PW';er.bad=true;throw er}
   const ck=HX.b64(await crypto.subtle.digest('SHA-256',pt.subarray(0,1024)));if(m.checksum&&ck!==m.checksum){const er=new Error('암호가 맞지 않습니다(확인값 불일치).');er.code='PW';er.bad=true;throw er}
   files[p]=pt}
  return{files,order,enc:true,encPaths:encP,media:Object.fromEntries(encP.map(p=>[p,mf[p].media]))}},
 encPath:p=>/^(Contents\/(header|section\d+)\.xml|BinData\/|Preview\/PrvText\.txt|Preview\/PrvImage|settings\.xml)/.test(p),
 mediaOf(p){const e=(p.split('.').pop()||'').toLowerCase();return/^(png)$/.test(e)?'image/png':/^(jpe?g)$/.test(e)?'image/jpg':e=='bmp'?'image/bmp':e=='gif'?'image/gif':/\.txt$/.test(p)||p=='settings.xml'?'text/xml':'application/xml'},
 /* 저장: files 순서대로 zip. pw가 있으면 정해진 파일을 잠그고 manifest.xml을 새로 씀 */
 async save(files,order,pw){const z=new JSZip(),enc={},iv=crypto.getRandomValues(new Uint8Array(16));
  let k=null;if(pw){if(!HX.hasStreams())throw new Error('이 브라우저는 압축 기능(CompressionStream)을 지원하지 않아 암호를 걸 수 없습니다. 최신 크롬·엣지를 쓰세요.');k=await HX.key(pw,iv)}
  const ord=['mimetype',...order.filter(p=>p!=='mimetype'&&files[p])];for(const p of Object.keys(files))if(!ord.includes(p))ord.push(p);
  for(const p of ord){if(p==='META-INF/manifest.xml')continue;const u=files[p];
   if(p==='mimetype'){z.file(p,u,{createFolders:false,compression:'STORE'});continue}
   if(k&&HX.encPath(p)){const comp=await HX.deflate(u),ct=await HX.encRaw(k,iv,comp);enc[p]={size:u.length,ck:HX.b64(await crypto.subtle.digest('SHA-256',u.subarray(0,1024)))};z.file(p,ct,{createFolders:false,compression:'STORE'})}
   else z.file(p,u,{createFolders:false,compression:/^BinData\//.test(p)?'STORE':'DEFLATE'})}
  const ivb=HX.b64(iv),M='urn:oasis:names:tc:opendocument:xmlns:manifest:1.0';
  const man=`<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><odf:manifest xmlns:odf="${M}">${Object.entries(enc).map(([p,e])=>`<odf:file-entry full-path="${p}" media-type="${HX.mediaOf(p)}" size="${e.size}"><odf:encryption-data checksum-type="${M}#sha256-1k" checksum="${e.ck}"><odf:algorithm algorithm-name="http://www.w3.org/2001/04/xmlenc#aes256-cbc" initialisation-vector="${ivb}"/><odf:key-derivation key-derivation-name="${M}#pbkdf2" key-size="32" iteration-count="1024" salt="${ivb}"/><odf:start-key-generation start-key-generation-name="http://www.w3.org/2000/09/xmldsig#sha256" key-size="32"/></odf:encryption-data></odf:file-entry>`).join('')}</odf:manifest>`;
  if(k||files['META-INF/manifest.xml'])z.file('META-INF/manifest.xml',new TextEncoder().encode(k?man:new TextDecoder().decode(files['META-INF/manifest.xml'])),{createFolders:false,compression:'DEFLATE'});
  return z.generateAsync({type:'blob',mimeType:'application/hwp+zip'})}
};

/* ===== 화학식: 평소처럼 친 글자 → 아래·위첨자 조각 =====
   H2O → H₂O · 2H2O(계수는 그대로) · Cu2+(원소 하나면 2+를 전하로) · NH4+ · SO4^2- 또는 'SO4 2-' · e- · -> → · <=> ⇌ · ->[가열] · ' ^' ↑ · ' v' ↓ · (s)(l)(g)(aq) · ^{14}_{6}C 동위원소 · · 또는 * 수화물 */
const CHEL='H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' ');
const CHSET=new Set(CHEL);
function chemSegs(s){s=String(s||'');const o=[],n=s.length;let i=0,st='bd',els=0;
 const push=(k,t,x)=>{const l=o[o.length-1];if(l&&l.k===k&&(k=='t'||k=='b'||k=='p')&&!x)l.t+=t;else o.push({k,t,...(x||{})})};
 const bnd=j=>j>=n||/[\s)(\]]/.test(s[j]);
 while(i<n){const r=s.slice(i);let m;
  if((m=/^(<=>|<->|->)(\[([^\]]*)\])?/.exec(r))){{const l=o[o.length-1];if(l&&l.k=='t'){l.t=l.t.replace(/\s+$/,'');if(!l.t)o.pop()}}push('arr',m[1]=='->'?'→':'⇌',{c:m[3]||''});i+=m[0].length;while(s[i]==' ')i++;st='bd';els=0;continue}
  if(st=='bd'&&(m=/^\^\{?(\d+)\}?_\{?(\d+)\}?/.exec(r))){push('iso','',{m:m[1],z:m[2]});i+=m[0].length;st='iso';continue}
  if((m=/^\^\{?(\d*[+-]|[+-]\d*)\}?/.exec(r))&&st!='bd'){const c=m[1],d=c.replace(/[+-]/g,''),sg=c.replace(/\d/g,'');push('p',d+(sg=='-'?'−':'+'));i+=m[0].length;st='chg';continue}
  if(r.startsWith(' ^')&&bnd(i+2)){push('t',' ↑');i+=2;st='bd';els=0;continue}
  if(r.startsWith(' v')&&bnd(i+2)){push('t',' ↓');i+=2;st='bd';els=0;continue}
  if((st=='sub'||st=='el'||st=='close')&&(m=/^ (\d*)([+-])(?=\s|$)/.exec(r))&&!/^ [+-] /.test(r)&&m[1]){push('p',m[1]+(m[2]=='-'?'−':'+'));i+=m[0].length;st='chg';continue}
  if(st=='bd'&&r.startsWith('e-')&&bnd(i+2)){push('t','e');push('p','−');i+=2;st='chg';continue}
  if((m=/^\((s|l|g|aq)\)/.exec(r))){push('t',m[0]);i+=m[0].length;st='state';continue}
  const c=s[i];
  if(/[A-Z]/.test(c)){let sym=c;if(/[a-z]/.test(s[i+1]||'')&&CHSET.has(c+s[i+1]))sym=c+s[i+1];else if(/[a-z]/.test(s[i+1]||'')&&!CHSET.has(c))sym=c+s[i+1];
   push('t',sym,{el:sym});i+=sym.length;els++;st='el';
   if((m=/^(\d+)([+-])/.exec(s.slice(i)))&&els==1&&bnd(i+m[0].length)){push('p',m[1]+(m[2]=='-'?'−':'+'));i+=m[0].length;st='chg';continue}
   if((m=/^\d+/.exec(s.slice(i)))){push('b',m[0]);i+=m[0].length;st='sub'}continue}
  if(c==')'||c==']'){push('t',c);i++;st='close';if((m=/^\d+/.exec(s.slice(i)))){push('b',m[0]);i+=m[0].length;st='sub'}continue}
  if(c=='('||c=='['){push('t',c);i++;st='open';continue}
  if(/\d/.test(c)){m=/^\d+/.exec(r);push('t',m[0]);i+=m[0].length;continue}
  if((c=='+'||c=='-')&&(st=='el'||st=='sub'||st=='close')&&bnd(i+1)){push('p',c=='-'?'−':'+');i++;st='chg';continue}
  if(c=='·'||c=='*'||c=='•'){push('t','·');i++;st='bd';els=0;continue}
  if(c==' '){push('t',' ');i++;st='bd';els=0;continue}
  push('t',c);i++;if(c=='+'||c=='='||c==','||c==';')els=0;st=(c=='+'||c=='='||c==','||c==';')?'bd':st=='open'?'open':'bd'}
 return o}
function chemHtml(s){/* v13: 첨자는 줄 간격을 늘리지 않게, 개수(아래)·전하(위)가 함께면 위아래로 겹쳐 쌓음, 반응 조건은 화살표 위 */
 const G=chemSegs(s),o=[];for(let i=0;i<G.length;i++){const g=G[i],n=G[i+1];
  if(g.k=='b'&&n&&n.k=='p'){o.push(`<span class="xss"><span>${esc(n.t)}</span><span>${esc(g.t)}</span></span>`);i++;continue}
  o.push(g.k=='b'?`<sub>${esc(g.t)}</sub>`:g.k=='p'?`<sup>${esc(g.t)}</sup>`:g.k=='iso'?`<span class="xss xiso"><span>${esc(g.m)}</span><span>${esc(g.z)}</span></span>`:g.k=='arr'?(g.c?` <span class="xarr"><small>${esc(g.c)}</small><span>${g.t=='→'?'⟶':g.t}</span></span> `:` ${g.t} `):esc(g.t))}
 return`<span class="xch">${o.join('')}</span>`}
/* v13: 화학식을 한글 수식 표기로(겹치는 첨자·동위원소·반응 조건이 있을 때 씀) */
function chemNeedsEq(s){const G=chemSegs(s);return G.some((g,i)=>g.k=='iso'||(g.k=='arr'&&g.c)||(g.k=='b'&&G[i+1]?.k=='p'))}
function chem2hwp(s){const G=chemSegs(s);let o='';const q=t=>`"${t.replace(/"/g,'')}"`;
 const txt=t=>{let r='';for(const m of t.match(/[A-Za-z]+|\d+|\s+|[가-힣]+|./g)||[]){if(/^[A-Za-z]+$/.test(m))r+=`rm ${m} `;else if(/^\d+$/.test(m))r+=m+' ';else if(/^\s+$/.test(m))r+='~';else if(/[가-힣]/.test(m))r+=q(m)+' ';else if(m=='·')r+='cdot ';else if(m=='↑')r+='uparrow ';else if(m=='↓')r+='downarrow ';else if(m=='+')r+='+ ';else if(m=='(')r+='( ';else if(m==')')r+=') ';else r+=m+' '}return r};
 for(let i=0;i<G.length;i++){const g=G[i];
  if(g.k=='t')o+=txt(g.t);else if(g.k=='b'){o=o.replace(/\s+$/,'')+`_{${g.t}}`;if(G[i+1]?.k=='p'){o+=`^{${G[i+1].t.replace('−','-')}} `;i++}else o+=' '}
  else if(g.k=='p')o=o.replace(/\s+$/,'')+`^{${g.t.replace('−','-')}} `;
  else if(g.k=='iso')o+=`{} ^{${g.m}} _{${g.z}} `;
  else if(g.k=='arr'){const a=g.t=='→'?'rarrow':'rlharpoons';o+=g.c?`~{${q(g.c)}} atop {${a}}~`:`~${a}~`}}
 return o.replace(/~+/g,'~').trim()}
/* 검사: 없는 원소 기호, 반응식 양쪽 원자 수·전하 */
function chemCheck(s){const G=chemSegs(s),W=[];const bad=[...new Set(G.filter(g=>g.el&&!CHSET.has(g.el)).map(g=>g.el))];if(bad.length)W.push('없는 원소 기호: '+bad.join(', '));
 const ai=G.findIndex(g=>g.k=='arr');if(ai<0)return{warn:W,bal:null};
 const side=A=>{const sp=[];let cur=[];for(const g of A){if(g.k=='t'&&/^\s*\+\s*$/.test(g.t)&&/\s/.test(g.t)){sp.push(cur);cur=[];continue}
   if(g.k=='t'&&/ \+ /.test(g.t)){const parts=g.t.split(/ \+ /);parts.forEach((p,j)=>{if(j){sp.push(cur);cur=[]}if(p)cur.push({k:'t',t:p})});continue}cur.push(g)}sp.push(cur);
  const tot={};let ch=0;
  for(const S0 of sp){let txt='';for(const g of S0){if(g.k=='t'||g.k=='b')txt+=(g.k=='b'?'_'+g.t+'_':g.t);if(g.k=='p'){const d=+(g.t.replace(/[^\d]/g,'')||1);ch+=(g.t.includes('−')?-1:1)*d*coef(S0)}}
   txt=txt.replace(/\((s|l|g|aq)\)/g,'').replace(/[↑↓]/g,'').trim();if(!txt)continue;
   const m=/^(\d+)\s*/.exec(txt),k=m?+m[1]:1;txt=m?txt.slice(m[0].length):txt;
   for(const part of txt.split('·')){const pm=/^(\d+)/.exec(part.trim()),pk=pm?+pm[1]:1,body=pm?part.trim().slice(pm[0].length):part;const c=cnt(body);for(const[e,v]of Object.entries(c))tot[e]=(tot[e]||0)+v*k*pk}}
  return{tot,ch}};
 function coef(S0){const f=S0[0];const m=f&&f.k=='t'?/^\s*(\d+)/.exec(f.t):null;return m?+m[1]:1}
 function cnt(b){const st=[{}];const re=/([A-Z][a-z]?)|_(\d+)_|([(\[])|([)\]])/g;let m,last=null;
  while((m=re.exec(b))){if(m[1]){st[st.length-1][m[1]]=(st[st.length-1][m[1]]||0)+1;last={t:'el',e:m[1]}}
   else if(m[2]){const n=+m[2];if(last?.t=='el')st[st.length-1][last.e]+=n-1;else if(last?.t=='grp'){const g=last.g;for(const[e,v]of Object.entries(g))st[st.length-1][e]=(st[st.length-1][e]||0)+v*(n-1)}last=null}
   else if(m[3]){st.push({});last=null}else if(m[4]){const g=st.pop()||{};const top=st[st.length-1]||(st[0]={});for(const[e,v]of Object.entries(g))top[e]=(top[e]||0)+v;last={t:'grp',g}}}
  return st[0]}
 const L=side(G.slice(0,ai)),R=side(G.slice(ai+1).filter(g=>g.k!='arr'));const es=[...new Set([...Object.keys(L.tot),...Object.keys(R.tot)])],diff=es.filter(e=>(L.tot[e]||0)!==(R.tot[e]||0));
 return{warn:W,bal:{ok:!diff.length&&L.ch===R.ch,diff:diff.map(e=>`${e} ${L.tot[e]||0}→${R.tot[e]||0}`),ch:[L.ch,R.ch]}}}

/* ===== 수식: LaTeX(앱 안 저장 형식) ↔ 한글 수식 표기 ===== */
const HGREEK=['alpha','beta','gamma','delta','epsilon','varepsilon','zeta','eta','theta','vartheta','iota','kappa','lambda','mu','nu','xi','pi','rho','sigma','tau','upsilon','phi','varphi','chi','psi','omega'];
const HGREEKU=['Gamma','Delta','Theta','Lambda','Xi','Pi','Sigma','Upsilon','Phi','Psi','Omega'];
const TEX2H={times:'times',cdot:'cdot',div:'div',pm:'+-',mp:'-+',le:'<=',leq:'<=',ge:'>=',geq:'>=',ne:'!=',neq:'!=',approx:'approx',equiv:'equiv',sim:'sim',propto:'propto',infty:'inf',partial:'partial',nabla:'nabla',rightarrow:'rarrow',to:'rarrow',leftarrow:'larrow',Rightarrow:'RARROW',Leftarrow:'LARROW',leftrightarrow:'lrarrow',Leftrightarrow:'LRARROW',rightleftharpoons:'rlharpoons',uparrow:'uparrow',downarrow:'downarrow',int:'int',iint:'dint',iiint:'tint',oint:'oint',sum:'sum',prod:'prod',lim:'lim',sin:'sin',cos:'cos',tan:'tan',log:'log',ln:'ln',exp:'exp',circ:'circ',degree:'deg',angle:'angle',triangle:'triangle',perp:'bot',parallel:'parallel',in:'in',notin:'notin',subset:'subset',cup:'cup',cap:'cap',therefore:'therefore',because:'because',cdots:'cdots',ldots:'ldots',dots:'cdots',prime:'prime',hbar:'hbar',ell:'ell',quad:'~~',qquad:'~~~~'};
function texArg(s,i){while(s[i]==' ')i++;if(s[i]=='{'){let d=0;for(let k=i;k<s.length;k++){if(s[k]=='{')d++;else if(s[k]=='}'&&--d==0)return[s.slice(i+1,k),k+1]}return[s.slice(i+1),s.length]}
 if(s[i]=='\\'){const m=/^\\([A-Za-z]+|.)/.exec(s.slice(i));return[m[0],i+m[0].length]}return[s[i]||'',i+1]}
function tex2hwp(s){s=String(s||'');let o='',i=0;const W=t=>{o+=(o&&!/[\s{(]$/.test(o)?' ':'')+t+' '};
 while(i<s.length){const c=s[i];
  if(c=='\\'){const m=/^\\([A-Za-z]+|.)/.exec(s.slice(i));const nm=m[1];i+=m[0].length;
   if(nm=='frac'||nm=='dfrac'||nm=='tfrac'){const[a,j]=texArg(s,i);const[b,k]=texArg(s,j);i=k;W(`{${tex2hwp(a)}} over {${tex2hwp(b)}}`);continue}
   if(nm=='sqrt'){let n='';if(s[i]=='['){const e=s.indexOf(']',i);n=s.slice(i+1,e);i=e+1}const[a,j]=texArg(s,i);i=j;W(n?`root {${tex2hwp(n)}} of {${tex2hwp(a)}}`:`sqrt {${tex2hwp(a)}}`);continue}
   if(nm=='vec'||nm=='overrightarrow'){const[a,j]=texArg(s,i);i=j;W(`vec {${tex2hwp(a)}}`);continue}
   if(nm=='overline'||nm=='bar'){const[a,j]=texArg(s,i);i=j;W(`bar {${tex2hwp(a)}}`);continue}
   if(nm=='hat'||nm=='dot'||nm=='ddot'||nm=='tilde'){const[a,j]=texArg(s,i);i=j;W(`${nm=='ddot'?'ddot':nm} {${tex2hwp(a)}}`);continue}
   if(nm=='text'||nm=='mathrm'||nm=='textrm'||nm=='operatorname'){const[a,j]=texArg(s,i);i=j;W(nm=='text'?`"${a}"`:`{rm ${a}}`);continue}
   if(nm=='mathbf'){const[a,j]=texArg(s,i);i=j;W(`bold {${tex2hwp(a)}}`);continue}
   if(nm=='left'||nm=='right'){const m2=/^\s*(\\lbrace|\\rbrace|\\lvert|\\rvert|\\vert|\\[{}|]|\\langle|\\rangle|[()[\]|.])/.exec(s.slice(i));let d=m2?m2[1]:'';i+=m2?m2[0].length:0;if(/^\\[lr]?vert$/.test(d))d='|';d=d=='\\{'||d=='\\lbrace'?'{':d=='\\}'||d=='\\rbrace'?'}':d=='.'?'':d=='\\langle'?'<':d=='\\rangle'?'>':d=='\\|'?'||':d;W((nm=='left'?'left ':'right ')+(d=='{'?'lbrace':d=='}'?'rbrace':d||'.'));continue}
   if(nm=='mid'){W('|');continue}
   if(nm=='lbrace'||nm=='rbrace'){W(nm);continue}
   if(nm=='begin'){const[env,j]=texArg(s,i);const e2=s.indexOf('\\end{'+env+'}',j);const body=s.slice(j,e2<0?s.length:e2);i=e2<0?s.length:e2+('\\end{'+env+'}').length;
    const rows=body.split(/\\\\/).map(r=>r.split('&').map(x=>tex2hwp(x.trim())).join(' & ')).filter((r,k,A)=>r.trim()||k<A.length-1).join(' # ');
    const kw={pmatrix:'pmatrix',bmatrix:'bmatrix',vmatrix:'dmatrix',matrix:'matrix',cases:'cases',array:'matrix',aligned:'pile',align:'pile'}[env]||'matrix';W(`${kw}{${rows}}`);continue}
   if(nm==','||nm==':'||nm==';')  {o+='`';continue}
   if(nm==' '||nm=='!'){o+=nm==' '?'~':'';continue}
   if(nm=='{'||nm=='}'){W(nm=='{'?'lbrace':'rbrace');continue}
   if(nm=='%'||nm=='$'||nm=='#'||nm=='&'||nm=='_'){W(nm);continue}
   if(HGREEK.includes(nm)){W(nm.replace(/^var/,''));continue}
   if(HGREEKU.includes(nm)){W(nm.toUpperCase());continue}
   if(TEX2H[nm]){W(TEX2H[nm]);continue}
   if(nm=='mathrm'||nm=='displaystyle'||nm=='limits')continue;
   W(nm);continue}
  if(c=='{'){const[a,j]=texArg(s,i);i=j;o+='{'+tex2hwp(a)+'}';continue}
  if(c=='^'||c=='_'){const[a,j]=texArg(s,i+1);i=j;o=o.replace(/\s+$/,'');o+=` ${c}{${tex2hwp(a)}} `;continue}
  if(c=="'"){o=o.replace(/\s+$/,'')+"' ";i++;continue}
  if(c=='~'){o+='~';i++;continue}
  if(c==' '){i++;continue}
  if(c=='%'){i++;continue}
  if(/[A-Za-z]/.test(c)){let m=/^[A-Za-z]+/.exec(s.slice(i))[0];i+=m.length;
   /* 한글 수식은 붙은 글자를 명령어로 읽을 수 있어 한 글자씩 띄움(sin·cos 등 함수 이름은 위에서 처리) */
   o+=(o&&!/[\s{(^_]$/.test(o)?' ':'')+m.split('').join(' ')+' ';continue}
  o+=c;i++}
 return o.replace(/\s+/g,' ').replace(/\{ /g,'{').replace(/ \}/g,'}').trim()}
/* 한글 수식 표기 → LaTeX (붙여넣기용). 자주 쓰는 명령만 */
function hwp2tex(s){s=String(s||'');const H={};for(const[k,v]of Object.entries(TEX2H))if(!H[v.toLowerCase()])H[v.toLowerCase()]=k;
 for(const g of HGREEK)H[g]=g;for(const g of HGREEKU)H[g.toLowerCase()+'U']=g;
 const T=[];const re=/\s*(\{|\}|#|&|\^|_|`|~|"[^"]*"|[A-Za-z]+|\d+(?:\.\d+)?|<=|>=|!=|\+-|-\+|->|.)/gy;let m,p=0;while(p<s.length){re.lastIndex=p;m=re.exec(s);if(!m)break;if(m[1]!=null&&m[1]!=='')T.push(m[1]);p=re.lastIndex}
 let k=0;
 function atom(){const t=T[k++];if(t==null)return'';
  if(t=='{'){const v=seq('}');k++;return'{'+v+'}'}
  const lw=t.toLowerCase();
  if(lw=='sqrt'){return'\\sqrt{'+strip(atom())+'}'}
  if(lw=='root'){const n=atom();if((T[k]||'').toLowerCase()=='of')k++;return'\\sqrt['+strip(n)+']{'+strip(atom())+'}'}
  if(lw=='vec'){return'\\vec{'+strip(atom())+'}'}if(lw=='bar'){return'\\overline{'+strip(atom())+'}'}
  if(lw=='rm'||lw=='it'||lw=='bold')return'';
  if(/^(pmatrix|bmatrix|dmatrix|matrix|cases|pile)$/.test(lw)){const b=atom().replace(/^\{|\}$/g,'');const env={pmatrix:'pmatrix',bmatrix:'bmatrix',dmatrix:'vmatrix',matrix:'matrix',cases:'cases',pile:'aligned'}[lw];return`\\begin{${env}}${b.replace(/\s*#\s*/g,'\\\\ ')}\\end{${env}}`}
  if(lw=='left'||lw=='right'){const d=T[k++]||'.';return'\\'+lw+(d=='{'?'\\{':d=='}'?'\\}':d)}
  if(t[0]=='"')return'\\text{'+t.slice(1,-1)+'}';
  if(t=='`')return'\\,';if(t=='~')return'\\ ';if(t=='#')return'\\\\ ';
  if(t=='<=')return'\\le ';if(t=='>=')return'\\ge ';if(t=='!=')return'\\ne ';if(t=='+-')return'\\pm ';if(t=='-+')return'\\mp ';if(t=='->')return'\\rightarrow ';
  if(/^[A-Z]{2,}$/.test(t)&&HGREEKU.map(x=>x.toUpperCase()).includes(t))return'\\'+HGREEKU.find(x=>x.toUpperCase()==t)+' ';
  if(lw=='inf'||lw=='infinity')return'\\infty ';if(lw=='rarrow')return'\\rightarrow ';if(lw=='larrow')return'\\leftarrow ';if(lw=='dint')return'\\iint ';if(lw=='tint')return'\\iiint ';
  if(H[lw]&&/^[a-z]+$/.test(lw)&&lw.length>1)return'\\'+H[lw]+' ';
  return t}
 function strip(x){return x.replace(/^\{([\s\S]*)\}$/,'$1')}
 function seq(end){const P=[];while(k<T.length&&T[k]!==end){const t=T[k];
   if((t||'').toLowerCase()=='over'&&P.length){k++;const a=P.pop(),b=atom();P.push('\\frac{'+strip(a)+'}{'+strip(b)+'}');continue}
   if(t=='^'||t=='_'){k++;const a=atom();P.push(t+'{'+strip(a)+'}');continue}
   if((t||'').toLowerCase()=='from'||(t||'').toLowerCase()=='to'&&P.length){k++;const a=atom();P.push(((t.toLowerCase()=='from')?'_':'^')+'{'+strip(a)+'}');continue}
   P.push(atom())}
  return P.join(' ').replace(/\s+([_^])/g,'$1').replace(/\s+/g,' ').trim()}
 return seq(null)}

/* ===== 양식 분석과 hwpx 만들기 =====
   양식(학교 시험지 hwpx)을 그대로 복사하고, 본문(section0.xml)의 문항 부분만 '본보기' 문단·표를 복제해 새로 채움.
   머리(시험 정보 표·유의사항·2단·꼬리말)는 그대로 두고 칸 글자만 바꿈. 끝의 성취기준 표는 행을 다시 만듦. */
const XB={
 KINDS:{head:'머리(시험 정보·유의사항)',num:'발문(번호로 시작)',ask:'물음([점] 으로 끝남)',box:'<보기> 상자',choice:'선지 표(①~⑤)',pic:'그림',figtbl:'그림 표',tbl:'표',text:'글(자료 설명)',empty:'빈 줄',satitle:'서술형 제목',sasub:'서술형 소문항',stdtitle:'성취기준 제목',stdtbl:'성취기준 표',other:'기타'},
 kids:(e,n)=>[...e.children].filter(c=>c.localName===n),
 desc:(e,n)=>[...e.getElementsByTagNameNS(XNS.hp,n)],
 ownT(p){let s='';const w=n=>{for(const c of n.children){const l=c.localName;if(l==='t')s+=c.textContent;else if(l==='tbl'||l==='pic'||l==='equation'||l==='ctrl'||l==='rect'||l==='container')continue;else w(c)}};w(p);return s},
 tblsOf(p){return XB.kids(p,'run').flatMap(r=>XB.kids(r,'tbl'))},
 picsOf(p){return XB.kids(p,'run').flatMap(r=>XB.kids(r,'pic'))},
 classify(p){if(XB.desc(p,'secPr').length)return'head';
  const T=XB.tblsOf(p),ot=XB.ownT(p).replace(/\s+/g,' ').trim();
  if(T.length){const t=T[0],tt=t.textContent,cells=XB.desc(t,'tc').map(c=>c.textContent.replace(/\s+/g,''));
   if(cells.some(c=>/^<?보기>?$/.test(c))||XB.desc(t,'tc').length<=2&&XB.desc(t,'tc').some(c=>/^[<〈＜]?보기[>〉＞]?$/.test((XB.desc(c,'p')[0]?.textContent||'').replace(/\s+/g,''))))return'box';if(/①/.test(tt)&&/②/.test(tt))return'choice';if(/문항/.test(tt)&&/성취\s*기준/.test(tt))return'stdtbl';if(XB.desc(t,'pic').length)return'figtbl';return'tbl'}
  if(XB.picsOf(p).length&&!ot)return'pic';
  if(/^\d+\s*\.\s*\S/.test(ot))return'num';if(/^\[?\s*서\s*술\s*형\s*\]?$/.test(ot))return'satitle';if(/^\d+\s*-\s*\d+\s*\)/.test(ot))return'sasub';
  if(/^성취\s*기준$/.test(ot))return'stdtitle';if(/\[\s*\d+(\.\d+)?\s*점\s*\]\s*$/.test(ot))return'ask';if(!ot)return'empty';return'text'},
 secPath(files){return Object.keys(files).filter(p=>/^Contents\/section\d+\.xml$/.test(p)).sort()[0]},
 parse(u){const d=new DOMParser().parseFromString(new TextDecoder().decode(u),'application/xml');if(d.getElementsByTagName('parsererror').length)throw new Error('양식 XML을 읽지 못했습니다.');return d},
 /* 분석: 문단 목록 + 영역 + 본보기 */
 analyze(files,roles){const sp=XB.secPath(files);if(!sp)throw new Error('본문(section0.xml)이 없습니다.');
  const nsec=Object.keys(files).filter(p=>/^Contents\/section\d+\.xml$/.test(p)).length;
  const d=XB.parse(files[sp]),P=XB.kids(d.documentElement,'p');
  const L=P.map((p,i)=>{const k=roles?.[i]||XB.classify(p);return{i,kind:k,auto:XB.classify(p),text:(XB.ownT(p)||XB.tblsOf(p).map(t=>t.textContent).join(' ')).replace(/\s+/g,' ').trim().slice(0,90),pics:XB.desc(p,'pic').length,eqs:XB.desc(p,'equation').length}});
  const fi=(k,a=0,b=L.length)=>{for(let i=a;i<b;i++)if(L[i].kind===k)return i;return-1};
  let mc0=fi('num');if(mc0<0)mc0=fi('ask');const sa0=fi('satitle'),st0=fi('stdtitle')>=0?fi('stdtitle'):fi('stdtbl');
  const mcEnd=[sa0,st0].filter(x=>x>mc0).sort((a,b)=>a-b)[0]??L.length;const saEnd=st0>sa0?st0:L.length;
  const head=mc0>0?[...Array(mc0).keys()]:L.filter(x=>x.kind==='head').map(x=>x.i);
  const tail=st0>=0?[...Array(L.length-st0).keys()].map(k=>k+st0):(L.length&&L[L.length-1].kind==='empty'&&L.length-1>=mcEnd?[L.length-1]:[]);
  const S={};const pick=(k,a,b)=>{const i=fi(k,a,b);return i<0?null:i};
  S.num=pick('num',mc0,mcEnd);S.ask=pick('ask',mc0,mcEnd);S.box=pick('box',mc0,mcEnd);S.choice=pick('choice',mc0,mcEnd);S.pic=pick('pic',mc0,mcEnd);S.figtbl=pick('figtbl',mc0,mcEnd);S.empty=pick('empty',mc0,mcEnd);S.text=pick('text',mc0,mcEnd)||S.ask||S.num;
  if(sa0>=0){S.satitle=sa0;S.sastem=[pick('text',sa0+1,saEnd),pick('num',sa0+1,saEnd)].filter(x=>x!=null).sort((a,b)=>a-b)[0]??null;S.sasub=pick('sasub',sa0,saEnd);S.saempty=pick('empty',sa0,saEnd)}
  S.stdtitle=pick('stdtitle');S.stdtbl=pick('stdtbl');S.anytbl=S.stdtbl??pick('tbl',mc0>=0?mc0:0)??S.box;
  const eqT=XB.desc(d.documentElement,'equation')[0],picT=XB.desc(d.documentElement,'pic')[0];
  const miss=[];if(S.num==null&&S.ask==null)miss.push('발문');if(S.box==null)miss.push('<보기> 상자');if(S.choice==null)miss.push('선지 표(없으면 선지를 줄마다 씀)');if(!picT)miss.push('그림(없으면 그림을 넣을 수 없음)');
  return{sp,nsec,L,head,tail,mc0,mcEnd,sa0,S,miss,hasEq:!!eqT,hasPic:!!picT}},
 /* ---------- 만들기 ---------- */
 async build(X,form,o){/* form={files,order}, o={teacher,pw,stdStu,ruby,cjk} */
  const files={...form.files},order=[...form.order];
  const A=XB.analyze(files,X.form?.roles);const d=XB.parse(files[A.sp]),sec=d.documentElement,P=XB.kids(sec,'p');
  const hd=XB.parse(files['Contents/header.xml']);const W=[];
  const ctx={d,hd,cp:{},W,o,X,bin:[],eqT:XB.desc(sec,'equation')[0],picT:XB.desc(sec,'pic')[0],files};
  const smp=k=>A.S[k]!=null?P[A.S[k]]:null;
  const op=X.opt||{};ctx.hangOn=op.hang!==false;ctx.keepOn=op.keep!==false;ctx.hangPct=(+op.hangPct||100)/100;ctx.groups=[];ctx.secPr0=XB.desc(sec,'secPr')[0]?.cloneNode(true)||null;XB.learn(ctx,sec);ctx.eqSrc=new Map();ctx.colW=XB.colW(sec);ctx.colH=XB.colH(sec);
  const S={num:smp('num')||smp('ask'),ask:smp('ask')||smp('num'),box:smp('box'),choice:smp('choice'),pic:smp('pic'),empty:smp('empty'),text:smp('text')||smp('num')||smp('ask'),
   satitle:smp('satitle'),sastem:smp('sastem')||smp('text')||smp('num'),sasub:smp('sasub')||smp('ask')||smp('num'),saempty:smp('saempty')||smp('empty'),stdtitle:smp('stdtitle'),stdtbl:smp('stdtbl'),anytbl:A.S.anytbl!=null?P[A.S.anytbl]:null};
  if(!S.num)throw new Error('양식에서 문항 본보기(발문 문단)를 찾지 못했습니다. 양식 확인 화면에서 문단 종류를 지정하세요.');
  const NB=new Set();for(const i of[...A.head,...A.tail])for(const im of P[i].getElementsByTagNameNS(XNS.hc,'img'))NB.add(im.getAttribute('binaryItemIDRef'));
  for(const im of hd.getElementsByTagNameNS(XNS.hc,'img'))NB.add(im.getAttribute('binaryItemIDRef'));
  const out=[];
  /* 머리: 칸 글자 바꾸기 */
  for(const i of A.head){const p=P[i];XB.fillHead(p,X,ctx);out.push(p)}
  /* 객관식 */
  /* v32: 비어 있는 문항은 빈 양식을 넣지 않고 아예 뺌(번호는 앞으로 당겨짐) */const MC=X.items.filter(it=>it.kind==='mc'&&!XM.isBlank(it)),SA=X.items.filter(it=>it.kind==='sa'&&!XM.isBlank(it));
  MC.forEach((it,k)=>{const E=XB.mcItem(it,k+1,S,ctx);ctx.groups.push({lab:(k+1)+'번',els:E,id:it.id});for(const e of E)out.push(e)});
  /* 서술형 */
  let saEl=null;if(SA.length){out.push(saEl=XB.pvar(ctx,S.satitle?XB.strip(S.satitle.cloneNode(true)):XB.para(S.num,'서술형',ctx),{keep:true}));
   SA.forEach((it,k)=>{const E=XB.saItem(it,k+1,SA.length,S,ctx);ctx.groups.push({lab:'서술형 '+(k+1),els:E,sa:true,id:it.id});for(const e of E)out.push(e)})}
  /* v44.7: 자동 배치(문항이 단·쪽에서 잘리지 않게) — brk: 이 문항 앞에서 다음 단으로, sh: 문항 뒤 빈 줄 높이 %, gr: 문항 뒤 여백 더하기 */
  const LY=o.lay;if(LY){const fs=ctx.groups.find(g=>g.sa),GG=ctx.groups;for(const g of GG){const E=g.els.filter(e=>e&&e.localName==='p');if(!E.length)continue;
   if(LY.brk?.has(g.id)){const f=g===fs&&saEl?saEl:E[0];f.setAttribute('columnBreak','1')}
   const t=E[E.length-1],nb=LY.brk?.has(GG[GG.indexOf(g)+1]?.id),sh=LY.sh?.get(g.id),gr=LY.gr?.get(g.id);
   /* 단 끝 문항의 꼬리 빈 줄은 다음 쪽으로 넘쳐 빈 쪽을 만들 수 있어 뺌 */
   if(nb&&E.length>1&&!XB.desc(t,'t').some(x=>x.textContent.trim())&&!XB.desc(t,'tbl').length&&!XB.desc(t,'pic').length&&t.getAttribute('columnBreak')!=='1'){const k=out.indexOf(t);if(k>=0){out.splice(k,1);g.els=g.els.filter(e=>e!==t);continue}}
   if((sh||gr)&&!XB.desc(t,'t').some(x=>x.textContent.trim())&&!XB.desc(t,'tbl').length&&!XB.desc(t,'pic').length)XB.pvar(ctx,t,{hang:null,ls:sh,nx:gr})}}
  /* 꼬리: 성취기준 표 다시 만들기(학생용은 기본으로 뺌) */
  const keepStd=o.teacher||o.stdStu;
  for(const i of A.tail){const p=P[i],k=A.L[i].kind;if(k==='stdtitle'||k==='stdtbl'){if(!keepStd)continue;if(k==='stdtbl'){out.push(XB.stdTable(p,X,ctx));continue}XB.pvar(ctx,p,{keep:true})}out.push(p)}
  if(!out.length||out[out.length-1]!==P[P.length-1]&&!A.tail.includes(P.length-1)){/* 끝 문단은 남김(한글이 마지막 문단을 기대) */}
  /* v44.5: 문항 자리 문단에 들어 있던 단 정의(예: 머리는 1단, 문항부터 2단)는 본보기를 복제하면 빠지거나 겹치므로 첫 문항(서술형 쪽 정의는 서술형 제목)에 한 번만 다시 넣음 */
  {const hs=new Set(A.head.map(i=>P[i])),ts=new Set(A.tail.map(i=>P[i])),own=(e,c)=>c.parentNode?.localName==='run'&&c.parentNode.parentNode===e,isCol=c=>XB.kids(c,'colPr').length>0;
   const CP=[];P.forEach((p,i)=>{if(hs.has(p)||ts.has(p))return;for(const c of XB.desc(p,'ctrl'))if(isCol(c)&&own(p,c))CP.push({sa:A.sa0>=0&&i>=A.sa0,c:c.cloneNode(true)})});
   if(CP.length){const body=out.filter(e=>!hs.has(e)&&!ts.has(e)&&e.localName==='p');for(const e of body)for(const c of XB.desc(e,'ctrl'))if(isCol(c)&&own(e,c)){const r=c.parentNode;c.remove();if(!r.children.length)r.remove()}
    const put=(e,c)=>{if(!e)return;const r=d.createElementNS(XNS.hp,'hp:run');r.setAttribute('charPrIDRef',XB.kids(e,'run')[0]?.getAttribute('charPrIDRef')||'0');r.appendChild(c);e.insertBefore(r,e.firstChild)};
    const m=CP.find(x=>!x.sa),sv=CP.find(x=>x.sa);put(body[0],(m||sv).c);if(m&&sv&&saEl)put(saEl,sv.c)}}
  for(const p of P)p.remove();for(const e of out)sec.appendChild(e);
  try{ctx.lint=XB.lint(ctx,sec,hd)}catch(e){console.error(e);ctx.lint=['양식 검사 중 오류: '+e.message]}
  /* 그림 파일 정리: 남은 본문·머리에서 쓰는 것만 */
  const used=new Set([...NB,...[...sec.getElementsByTagNameNS(XNS.hc,'img')].map(e=>e.getAttribute('binaryItemIDRef'))]);
  const hpf=XB.parse(files['Contents/content.hpf']);const items=[...hpf.getElementsByTagNameNS('*','item')];
  for(const b of ctx.bin){files[b.path]=b.data;if(!order.includes(b.path))order.splice(order.indexOf('Contents/section0.xml')>=0?order.indexOf('Contents/section0.xml'):order.length,0,b.path);
   const man=hpf.getElementsByTagNameNS('*','manifest')[0],it=hpf.createElementNS(man.namespaceURI,man.prefix?man.prefix+':item':'item');it.setAttribute('id',b.id);it.setAttribute('href',b.path);it.setAttribute('media-type',b.media);it.setAttribute('isEmbeded','1');
   const sec0=items.find(x=>x.getAttribute('id')==='section0');man.insertBefore(it,sec0||null)}
  for(const it of[...hpf.getElementsByTagNameNS('*','item')]){const id=it.getAttribute('id'),h=it.getAttribute('href')||'';if(/^BinData\//.test(h)&&!used.has(id)){it.remove();delete files[h];const j=order.indexOf(h);if(j>=0)order.splice(j,1)}}
  /* 문서 정보: 만든 사람·이전 제목을 지우고 시험 이름으로 */
  const nm=XM.examName(X);for(const m of hpf.getElementsByTagNameNS('*','meta')){const n=m.getAttribute('name');if(/^(creator|lastsaveby|subject|description|keyword)$/.test(n))m.textContent='';if(n==='ModifiedDate'||n==='CreatedDate')m.textContent=new Date().toISOString().replace(/\.\d+Z$/,'Z');if(n==='date')m.textContent=''}
  const ti=hpf.getElementsByTagNameNS('*','title')[0];if(ti)ti.textContent=nm+(o.teacher?' (교사용)':'');
  if(files['Preview/PrvImage.png']){delete files['Preview/PrvImage.png'];const j=order.indexOf('Preview/PrvImage.png');if(j>=0)order.splice(j,1);for(const it of[...hpf.getElementsByTagNameNS('*','item')])if(/PrvImage/.test(it.getAttribute('href')||''))it.remove()}
  files['Contents/content.hpf']=XB.ser(hpf);files['Contents/header.xml']=XB.ser(hd);for(const x of[...d.getElementsByTagNameNS(XNS.hp,'linesegarray')])x.remove();/* 줄 배치 정보는 한글이 다시 계산 */files[A.sp]=XB.ser(d);
  if(files['Preview/PrvText.txt'])files['Preview/PrvText.txt']=new TextEncoder().encode(XB.prv(X).slice(0,1000));
  if(files['settings.xml'])files['settings.xml']=new TextEncoder().encode(new TextDecoder().decode(files['settings.xml']).replace(/<ha:CaretPosition[^>]*\/>/,'<ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/>'));
  if(o.dry)return{blob:null,warn:W,lint:ctx.lint||[],cal:ctx.calInfo||'',sec,hd,files,order,bin:ctx.bin,groups:ctx.groups,eqSrc:ctx.eqSrc,colW:ctx.colW};const blob=await HX.save(files,order,o.pw);return{blob,warn:W,lint:ctx.lint||[],cal:ctx.calInfo||''}},
 ser(d){return new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>'+new XMLSerializer().serializeToString(d.documentElement))},
 strip(e){for(const l of[...e.getElementsByTagNameNS(XNS.hp,'linesegarray')])l.remove();for(const t of e.querySelectorAll('*'))if(/^(tbl|pic|equation)$/.test(t.localName)&&t.hasAttribute('id'))t.setAttribute('id',String(1e9+Math.floor(Math.random()*1e9)));for(const t of e.querySelectorAll('*'))if(t.localName==='pic'&&t.hasAttribute('instid'))t.setAttribute('instid',String(1e8+Math.floor(Math.random()*9e8)));return e},
 el(d,n,attrs){const e=d.createElementNS(XNS.hp,'hp:'+n);for(const[k,v]of Object.entries(attrs||{}))e.setAttribute(k,v);return e},
 baseChar(p){const R=XB.desc(p,'run');const r=R.find(r=>XB.kids(r,'t').some(t=>t.textContent.trim()))||R[0];return r?r.getAttribute('charPrIDRef'):'0'},
 /* 글자 모양 변형(밑줄·아래첨자·위첨자)을 header.xml에 추가 */
 cvar(ctx,base,k){if(k==='n')return base;const key=base+':'+k;if(ctx.cp[key])return ctx.cp[key];
  const hd=ctx.hd,cps=hd.getElementsByTagNameNS(XNS.hh,'charProperties')[0],src=[...cps.children].find(c=>c.getAttribute('id')==base)||cps.children[0];
  const c=src.cloneNode(true),id=Math.max(...[...cps.children].map(x=>+x.getAttribute('id')||0))+1;c.setAttribute('id',String(id));
  if(k==='u'){let u=[...c.children].find(x=>x.localName==='underline');if(!u){u=hd.createElementNS(XNS.hh,'hh:underline');c.appendChild(u)}u.setAttribute('type','BOTTOM');u.setAttribute('shape','SOLID');u.setAttribute('color','#000000')}
  if(k[0]==='f'){const F=k.slice(1),ORD=['fontRef','ratio','spacing','relSz','offset','italic','bold','underline','strikeout','outline','shadow','emboss','engrave','supscript','subscript'];
   const put=(n,at)=>{let x=[...c.children].find(y=>y.localName===n);if(!x){x=hd.createElementNS(XNS.hh,'hh:'+n);const i=ORD.indexOf(n);c.insertBefore(x,[...c.children].find(y=>ORD.indexOf(y.localName)>i)||null)}for(const[a,v]of Object.entries(at||{}))x.setAttribute(a,v);return x};
   if(F.includes('i'))put('italic');if(F.includes('b'))put('bold');if(F.includes('u'))put('underline',{type:'BOTTOM',shape:'SOLID',color:'#000000'});if(F.includes('s'))put('strikeout',{shape:'SOLID',color:'#000000'});
   if(F.includes('^')||F.includes('_')){for(const x of[...c.children])if(x.localName==='supscript'||x.localName==='subscript')x.remove();put(F.includes('^')?'supscript':'subscript')}}
  if(k==='b'||k==='p'){for(const x of[...c.children])if(x.localName==='supscript'||x.localName==='subscript')x.remove();c.appendChild(hd.createElementNS(XNS.hh,k==='b'?'hh:subscript':'hh:supscript'))}
  cps.appendChild(c);cps.setAttribute('itemCnt',String(cps.children.length));ctx.cp[key]=String(id);return String(id)},
 /* 글자 조각(rich) → run 목록. mark=정답 형광펜 */
 runs(ctx,rich,base,mark){const d=ctx.d,R=[];const tok=XM.tokens(rich);
  const run=(k,txt,obj,mk=mark)=>{const cid=XB.cvar(ctx,base,k);let r=R[R.length-1];if(!r||r.getAttribute('charPrIDRef')!==cid||obj||!!r._mk!==!!mk){r=XB.el(d,'run',{charPrIDRef:cid});r._mk=!!mk;R.push(r)}
   if(obj){r.appendChild(obj);r.appendChild(XB.el(d,'t'));return}const t=XB.el(d,'t');if(mk){const b=XB.el(d,'markpenBegin',{color:'#FFFF00'});t.appendChild(b);t.appendChild(d.createTextNode(txt));t.appendChild(XB.el(d,'markpenEnd'))}else t.textContent=txt;r.appendChild(t);};
  for(const g of tok){if(g.k==='s'){if(g.t)run('n',g.t);continue}
   if(g.k==='u'){run('u',XM.plain(g.t));continue}
   if(g.k==='f'){const f=XM.fnorm(XM.ffl(g.t)),k=f.replace('h','');run(k?'f'+k:'n',XM.ftx(g.t),null,mark||f.includes('h'));continue}
   if(g.k==='p')continue;
   if(g.k==='r'){const[b,rd]=g.t.split('|');run('n',b||'');if(rd)run('n','('+rd+')');continue}
   if(g.k==='c'){const cm=ctx.X?.opt?.chemEq||'auto';if(cm==='all'||(cm==='auto'&&chemNeedsEq(g.t))){const eq=XB.eq(ctx,'',chem2hwp(g.t));if(eq){run('n','',eq);continue}}for(const s of chemSegs(g.t)){if(s.k==='t')run('n',s.t);else if(s.k==='b')run('b',s.t);else if(s.k==='p')run('p',s.t);else if(s.k==='iso'){run('p',s.m);run('b',s.z)}else if(s.k==='arr'){if(s.c)run('p',s.c);run('n',' '+s.t+' ')}}continue}
   if(g.k==='m'){const eq=XB.eq(ctx,g.t);if(eq)run('n','',eq);else run('n',g.t);continue}}
  if(!R.length)R.push(XB.el(d,'run',{charPrIDRef:base}));return R.filter(Boolean)},
 eq(ctx,tex,raw){const d=ctx.d;let e;const sc=raw||tex2hwp(tex);
  if(ctx.eqT){e=ctx.eqT.cloneNode(true)}else{e=new DOMParser().parseFromString(`<hp:equation xmlns:hp="${XNS.hp}" id="1" zOrder="0" numberingType="EQUATION" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" version="Equation Version 60" baseLine="86" textColor="#000000" baseUnit="1000" lineMode="CHAR" font="HYhwpEQ"><hp:sz width="1000" widthRelTo="ABSOLUTE" height="1000" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="56" right="56" top="0" bottom="0"/><hp:shapeComment>수식입니다.</hp:shapeComment><hp:script></hp:script></hp:equation>`,'application/xml').documentElement;e=d.importNode(e,true)}
  e.setAttribute('id',String(1e9+Math.floor(Math.random()*1e9)));ctx.eqSrc?.set(e,{tex:raw?'':tex});
  const sz=XB.kids(e,'sz')[0],big=raw?/atop/.test(raw):/\\(frac|dfrac|int|iint|oint|sum|prod|lim|begin)/.test(tex),rows=raw?1:(tex.match(/\\\\/g)||[]).length+1,len=raw?String(raw).replace(/\b(rm|rarrow|rlharpoons|atop|cdot|uparrow|downarrow)\b/g,'x').replace(/[{}^_ ~"]/g,'').length:String(tex).replace(/\\[A-Za-z]+/g,'x').replace(/[{}^_ ]/g,'').length;
  if(sz){sz.setAttribute('width',String(Math.max(600,Math.min(24000,len*560))));sz.setAttribute('height',String(!raw&&/\\begin/.test(tex)?1100*rows+400:big?2600:1180))}
  if(raw&&/atop/.test(raw))e.setAttribute('baseLine','72');XB.kids(e,'script')[0].textContent=sc;return e},
 para(sample,rich,ctx,mark,base){const q=XM.pind(rich),p=XB.strip(sample.cloneNode(false));const b=base||XB.baseChar(sample);for(const r of XB.runs(ctx,q.s,b,mark))p.appendChild(r);if(q.L||q.F||q.R||q.A)XB.pvar(ctx,p,{ind:q.L||q.F||q.R?{L:q.L,F:q.F,R:q.R,em:XB.chH(ctx,b)}:null,align:q.A?XB.AL[q.A]:undefined});return p},
 AL:{j:'JUSTIFY',l:'LEFT',c:'CENTER',r:'RIGHT'},
 chH(ctx,id){const cps=ctx.hd.getElementsByTagNameNS(XNS.hh,'charProperties')[0];const c=[...(cps?.children||[])].find(x=>x.getAttribute('id')==id);return+(c?.getAttribute('height'))||1000},
 lines(sample,rich,ctx,mark){return String(rich||'').split('\n').map(l=>XB.para(sample,l,ctx,mark))},
 emptyP(S,ctx){const s=S.empty||S.num;const p=XB.strip(s.cloneNode(false));p.appendChild(XB.el(ctx.d,'run',{charPrIDRef:XB.baseChar(s)}));return p},
 /* 그림 */
 pic(ctx,img,width){if(!ctx.picT){ctx.W.push('양식에 그림이 없어 그림을 넣지 못했습니다.');return null}
  const n=Math.max(0,...Object.keys(ctx.files).map(p=>+((/^BinData\/image(\d+)\./.exec(p)||[])[1]||0)),...ctx.bin.map(b=>+b.id.replace(/\D/g,'')))+1,ext=img.type==='image/jpeg'?'jpg':'png',id='image'+n;
  ctx.bin.push({id,path:`BinData/${id}.${ext}`,data:img.data,media:ext==='jpg'?'image/jpg':'image/png'});
  const e=ctx.d.importNode(ctx.picT,true);const pxW=img.w||400,pxH=img.h||300,dw=pxW*75,dh=pxH*75;let W0=Math.round(width),H0=Math.round(W0*pxH/pxW);
  /* v44.4: 한 단보다 긴 그림은 단 높이(85%)에 맞게 줄임 — 그대로 두면 한글에서 아래가 잘리거나 쪽 밖으로 나감 */const mh=ctx.colH?Math.round(ctx.colH*0.85):0;if(mh&&H0>mh){const k=mh/H0;W0=Math.round(W0*k);H0=mh;ctx.W.push(`${ctx.lab?ctx.lab+': ':''}그림이 한 단보다 길어 단 높이에 맞게 ${Math.round(k*100)}%로 줄였습니다.`)}
  e.setAttribute('id',String(1e9+Math.floor(Math.random()*1e9)));if(e.hasAttribute('instid'))e.setAttribute('instid',String(1e8+Math.floor(Math.random()*9e8)));
  const set=(n,a)=>{const x=XB.kids(e,n)[0];if(x)for(const[k,v]of Object.entries(a))x.setAttribute(k,String(v));return x};
  set('orgSz',{width:W0,height:H0});set('curSz',{width:W0,height:H0});set('sz',{width:W0,height:H0});set('offset',{x:0,y:0});set('flip',{horizontal:0,vertical:0});set('rotationInfo',{angle:0,centerX:Math.round(W0/2),centerY:Math.round(H0/2)});
  const ri=XB.kids(e,'renderingInfo')[0];if(ri)for(const m of ri.children)for(const[k,v]of Object.entries({e1:1,e2:0,e3:0,e4:0,e5:1,e6:0}))m.setAttribute(k,v);
  const ir=XB.kids(e,'imgRect')[0];if(ir){const pts=[[0,0],[W0,0],[W0,H0],[0,H0]];[...ir.children].forEach((c,k)=>{c.setAttribute('x',pts[k][0]);c.setAttribute('y',pts[k][1])})}
  set('imgClip',{left:0,right:dw,top:0,bottom:dh});set('imgDim',{dimwidth:dw,dimheight:dh});
  const ci=e.getElementsByTagNameNS(XNS.hc,'img')[0];ci.setAttribute('binaryItemIDRef',id);
  const pos=XB.kids(e,'pos')[0];if(pos){pos.setAttribute('treatAsChar','1')}
  const sc=XB.kids(e,'shapeComment')[0];if(sc)sc.textContent='그림입니다.';return e},
 picPara(S,ctx,imgs){/* 그림 1장 = 문단, 여러 장 = 표(그림 + 아래 (가)(나)) */
  const sample=S.pic||S.num,b=XB.baseChar(sample),cw=ctx.colW||23500;/* v44.3: 예전엔 XB.colW(ctx)를 불렀는데 colW(sec)가 같은 이름으로 덮어써 그림이 있으면 내보내기가 멈췄음(e.getElementsByTagNameNS is not a function) */
  if(imgs.length===1){const im=imgs[0],pe=XB.pic(ctx,im,cw*(im.pct||70)/100);if(!pe)return[];const p=XB.strip(sample.cloneNode(false));const r=XB.el(ctx.d,'run',{charPrIDRef:b});r.appendChild(pe);r.appendChild(XB.el(ctx.d,'t'));p.appendChild(r);return[p]}
  const tp=S.choice||S.anytbl;if(!tp){return imgs.flatMap(im=>XB.picPara(S,ctx,[im]))}
  const n=imgs.length,cell=cw/n;const grid=[imgs.map(im=>({obj:XB.pic(ctx,im,cell*0.92*(im.pct||100)/100)})),imgs.map((im,k)=>({t:im.cap||`(${'가나다라마바'[k]})`}))];
  return[XB.table(tp,grid,ctx,{center:true,noBorder:!!S.choice})]},
 /* v44.4: 문항 그림 문단 + 정렬(it.imgAl L·C·R, 비우면 양식 그림 문단 정렬) */
 imgsFor(S,ctx,it){const I=(it.imgs||[]).map(m=>XM.imgGet(m)).filter(Boolean);if(!I.length)return[];const E=XB.picPara(S,ctx,I),al={L:'LEFT',C:'CENTER',R:'RIGHT'}[it.imgAl];
  if(al)for(const p of E){XB.pvar(ctx,p,{align:al});for(const t of XB.desc(p,'tbl')){const po=XB.kids(t,'pos')[0];if(po&&po.getAttribute('treatAsChar')!=='1'){po.setAttribute('horzRelTo','COLUMN');po.setAttribute('horzAlign',al)}}}return E},
 /* 표: 본보기 표 문단을 복제해 칸을 새로 만듦. grid[r][c] = {t: rich} 또는 {obj} 또는 {mark} */
 table(tplP,grid,ctx,opt={}){const p=XB.strip(tplP.cloneNode(true)),d=ctx.d,t=XB.desc(p,'tbl')[0];const tc0=XB.desc(t,'tc').find(c=>XB.kids(c,'cellSpan')[0]?.getAttribute('colSpan')==='1')||XB.desc(t,'tc')[0];
  const cellTpl=tc0.cloneNode(true),cp=XB.desc(cellTpl,'p')[0],base=XB.baseChar(cp),R=grid.length,C=Math.max(...grid.map(r=>r.length));
  for(const tr of XB.kids(t,'tr'))tr.remove();const W=+((XB.kids(t,'sz')[0]||{}).getAttribute?.('width'))||23500;let cw=opt.widths||Array(C).fill(Math.floor(W/C));
  if(opt.auto&&!opt.widths&&C>1){/* v11: 글자 수에 맞춰 칸 너비 나눔(최소 몫 보장) */const len=[...Array(C)].map((_,c)=>Math.max(2,...grid.map(r=>{const g=r[c];return g&&g.t!=null?[...XM.plain(g.t)].reduce((a,ch)=>a+(/[가-힣ㄱ-ㅎ①-⑳]/.test(ch)?1:0.55),0):2})));const sq=len.map(x=>Math.sqrt(x)),S0=sq.reduce((a,b)=>a+b,0),mn=W*0.12;let w=sq.map(x=>Math.max(mn,W*x/S0));const k=W/w.reduce((a,b)=>a+b,0);cw=w.map(x=>Math.floor(x*k))}
  const h=+(XB.kids(tc0,'cellSz')[0]?.getAttribute('height'))||1200;const anchor=XB.kids(t,'inMargin')[0]||XB.kids(t,'outMargin')[0];
  grid.forEach((row,r)=>{const tr=XB.el(d,'tr');for(let c=0;c<C;c++){const g=row[c]||{t:''},tc=cellTpl.cloneNode(true);const sl=XB.kids(tc,'subList')[0];for(const x of XB.kids(sl,'p'))x.remove();
    const np=XB.strip(cp.cloneNode(false));if(g.obj){const rr=XB.el(d,'run',{charPrIDRef:base});rr.appendChild(g.obj);rr.appendChild(XB.el(d,'t'));np.appendChild(rr)}else for(const rr of XB.runs(ctx,g.t??'',base,g.mark))np.appendChild(rr);sl.appendChild(np);
    XB.kids(tc,'cellAddr')[0].setAttribute('colAddr',c);XB.kids(tc,'cellAddr')[0].setAttribute('rowAddr',r);const cs=XB.kids(tc,'cellSpan')[0];cs.setAttribute('colSpan',1);cs.setAttribute('rowSpan',1);
    const sz=XB.kids(tc,'cellSz')[0];sz.setAttribute('width',cw[c]);sz.setAttribute('height',h);tr.appendChild(tc)}t.appendChild(tr)});
  t.setAttribute('rowCnt',R);t.setAttribute('colCnt',C);const sz=XB.kids(t,'sz')[0];if(sz){sz.setAttribute('width',cw.reduce((a,b)=>a+b,0));sz.setAttribute('height',h*R)}
  /* 표 문단 안의 다른 글자는 비움 */
  for(const r of XB.kids(p,'run'))for(const x of XB.kids(r,'t'))x.textContent='';return p},
 /* <보기>·대화·실험 상자: 본보기 상자 표를 복제해 제목·내용 칸만 바꿈 */
 boxP(S,ctx,title,lines,marks){const p=XB.strip(S.box.cloneNode(true)),t=XB.desc(p,'tbl')[0],cells=XB.desc(t,'tc');
  let tc=cells.find(c=>c.textContent.replace(/\s+/g,'').match(/^<?보기>?$/));
  /* v44.8: 제목(< 보기 >)과 진술이 한 칸에 같이 든 양식: 제목 문단은 두고 나머지를 진술로 바꿈 */
  if(!tc){const c1=cells.find(c=>/^[<〈＜]?보기[>〉＞]?$/.test((XB.desc(c,'p')[0]?.textContent||'').replace(/\s+/g,'')));if(c1){const sl=XB.kids(c1,'subList')[0],ps=XB.kids(sl,'p');if(ps.length>1){const t0=ps[0],tp=ps[1],b=XB.baseChar(tp);for(const x of XB.desc(t0,'t'))x.textContent='';const r0=XB.kids(t0,'run')[0];if(r0&&title){const tx=XB.desc(r0,'t')[0];if(tx)tx.textContent=`< ${title} >`}else if(!title)t0.remove();for(const x of ps.slice(1))x.remove();
   lines.forEach((l,k)=>{const q=XB.para(tp,l,ctx,marks&&marks[k],b);const hh=XB.hangOf(ctx,q,l);if(hh)XB.pvar(ctx,q,{hang:hh});sl.appendChild(q)});for(const c of cells)if(c!==c1)XB.desc(c,'t').forEach(x=>x.textContent='');for(const r of XB.kids(p,'run'))for(const x of XB.kids(r,'t'))x.textContent='';return p}}}
  /* v44.6: 제목 없는 상자(대화 등)는 양식 <보기> 제목 줄을 빼서 빈 띠가 남지 않게 함(제목 줄이 따로 한 줄일 때만) */
  if(tc&&!title){const tr=tc.parentNode,rows=XB.kids(t,'tr');if(rows.length>1&&XB.kids(tr,'tc').length===1&&(+XB.kids(tc,'cellSpan')[0]?.getAttribute('rowSpan')||1)===1){const th=+XB.kids(tc,'cellSz')[0]?.getAttribute('height')||0,r0=+XB.kids(tc,'cellAddr')[0]?.getAttribute('rowAddr')||0;tr.remove();
   for(const c of XB.desc(t,'tc')){if(c.parentNode?.parentNode!==t)continue;const ad=XB.kids(c,'cellAddr')[0];if(ad&&+ad.getAttribute('rowAddr')>r0)ad.setAttribute('rowAddr',+ad.getAttribute('rowAddr')-1)}
   t.setAttribute('rowCnt',Math.max(1,(+t.getAttribute('rowCnt')||rows.length)-1));const sz=XB.kids(t,'sz')[0];if(sz&&th)sz.setAttribute('height',Math.max(1,(+sz.getAttribute('height')||0)-th));cells.splice(cells.indexOf(tc),1);tc=null}}
  if(tc&&title!=='보기'){const tt=XB.desc(tc,'t');tt.forEach((x,k)=>x.textContent=k?'':(title?`< ${title} >`:''))}
  const ar=c=>{const z=XB.kids(c,'cellSz')[0];return((+z?.getAttribute('width'))||1)*((+z?.getAttribute('height'))||1)},pool=cells.length>1&&tc?cells.filter(c=>c!==tc):cells;
  const big=pool.reduce((a,c)=>ar(c)>ar(a)?c:a,pool[0]);for(const c of cells)if(c!==tc&&c!==big)XB.desc(c,'t').forEach(x=>x.textContent='');
  const sl=XB.kids(big,'subList')[0],ps=XB.kids(sl,'p'),tp=ps[0];const b=XB.baseChar(tp);for(const x of ps)x.remove();
  lines.forEach((l,k)=>{const q=XB.para(tp,l,ctx,marks&&marks[k],b);const hh=XB.hangOf(ctx,q,l);if(hh)XB.pvar(ctx,q,{hang:hh});sl.appendChild(q)});
  for(const r of XB.kids(p,'run'))for(const x of XB.kids(r,'t'))x.textContent='';return p},
 choices(S,ctx,it,mark){const ch=XM.choiceList(it),ans=+it.ans||0,lab='①②③④⑤';
  if(XM.chNum(it)){const p=XB.para(S.ask,'',ctx),b=XB.baseChar(S.ask);for(let k=0;k<5;k++)for(const r of XB.runs(ctx,(k?'      ':'')+lab[k],b,mark&&ans===k+1))p.appendChild(r);return[p]}
  if(it.type==='blank'){const B=it.blanks||[];const grid=[[{t:''},...B.map(b=>({t:b}))],...ch.map((c,k)=>[{t:lab[k],mark:mark&&ans===k+1},...B.map((_,j)=>({t:(it.chb?.[k]?.[j])||'',mark:mark&&ans===k+1}))])];
   const tp=S.anytbl||S.choice;if(!tp)return ch.map((c,k)=>XB.para(S.ask,lab[k]+' '+c,ctx,mark&&ans===k+1));return[XB.table(tp,grid,ctx,{})]}
  const short=ch.every(c=>XM.plain(c).length<=12);
  if(S.choice&&short){const p=XB.strip(S.choice.cloneNode(true)),t=XB.desc(p,'tbl')[0],rows=XB.kids(t,'tr');const cells=rows.flatMap(r=>XB.kids(r,'tc'));
   const per=Math.max(1,Math.floor(XB.kids(rows[0],'tc').length/2));
   cells.forEach((c,idx)=>{const r=Math.floor(idx/(per*2)),col=idx%(per*2),k=r*per+Math.floor(col/2),isLab=col%2===0;const cp=XB.desc(c,'p')[0];if(!cp)return;const b=XB.baseChar(cp);for(const x of XB.desc(c,'p').slice(1))x.remove();for(const r0 of XB.kids(cp,'run'))r0.remove();
    const txt=k<5?(isLab?lab[k]:ch[k]):'';for(const rr of XB.runs(ctx,txt,b,mark&&ans===k+1&&k<5))cp.appendChild(rr)});
   const need=Math.ceil(5/per);if(rows.length<need)ctx.W.push('양식의 선지 표 칸이 모자라 일부 선지가 빠졌을 수 있습니다.');
   for(const r of XB.kids(p,'run'))for(const x of XB.kids(r,'t'))x.textContent='';return[p]}
  return ch.map((c,k)=>XB.hpara(S.ask,lab[k]+' '+c,ctx,mark&&ans===k+1,/^[①-⑤]\s*/))},
 /* v11 글자 폭 어림(글꼴 크기 기준 em): 내어쓰기 폭 계산용. 한글에서 보고 맞춘 값 */
 EM:{d:0.55,dot:0.3,sp:0.5,par:0.35,dash:0.35,colon:0.3,full:1},
 tw(ctx,txt,cid){const hd=ctx.hd,cps=hd.getElementsByTagNameNS(XNS.hh,'charProperties')[0],c=[...cps.children].find(x=>x.getAttribute('id')==cid);const h=+(c?.getAttribute('height'))||1000;
  const ra=[...(c?.children||[])].find(x=>x.localName==='ratio'),sp=[...(c?.children||[])].find(x=>x.localName==='spacing');const rH=(+ra?.getAttribute('hangul')||100)/100,rL=(+ra?.getAttribute('latin')||100)/100,sH=(+sp?.getAttribute('hangul')||0)/100,sL=(+sp?.getAttribute('latin')||0)/100;const E=XB.EM;let w=0;
  for(const ch of String(txt)){let e,lat=true;if(/[0-9]/.test(ch))e=E.d;else if(ch==='.'||ch===',')e=E.dot;else if(ch===' ')e=E.sp;else if(/[()\[\]]/.test(ch))e=E.par;else if(/[-–]/.test(ch))e=E.dash;else if(ch===':')e=E.colon;else if(/[A-Za-z]/.test(ch))e=0.6;else{e=E.full;lat=false}
   w+=h*(e*(lat?rL:rH)+(lat?sL:sH))}return Math.round(w)},
 /* v12 양식 규칙 검사: 만든 본문을 한글에 넣기 전에 스스로 점검 */
 lint(ctx,sec,hd){const L=[],ok=[];const sp=XB.desc(sec,'secPr')[0],pg=sp&&XB.desc(sp,'pagePr')[0],mg=pg&&XB.kids(pg,'margin')[0],cp=XB.desc(sec,'colPr')[0];
  const g=(e,a,d)=>+(e?.getAttribute(a))||d;const PW=g(pg,'width',59528),PH=g(pg,'height',84188);const cols=g(cp,'colCount',1),gap=g(cp,'sameGap',0);
  const colW=Math.round((PW-g(mg,'left',0)-g(mg,'right',0)-g(mg,'gutter',0)-gap*(cols-1))/cols),colH=PH-g(mg,'top',0)-g(mg,'bottom',0)-g(mg,'header',0)-g(mg,'footer',0);
  /* 쪽 설정이 양식과 같은지 */
  if(ctx.secPr0&&sp){const a=new XMLSerializer().serializeToString(ctx.secPr0),b=new XMLSerializer().serializeToString(sp);if(a!==b)L.push('쪽 설정(용지·여백·단)이 양식과 달라졌습니다.');else ok.push('쪽 설정 양식과 같음')}
  /* 참조하는 문단·글자 모양이 머리 정보에 있는지 */
  const ids=tag=>new Set([...(hd.getElementsByTagNameNS(XNS.hh,tag)[0]?.children||[])].map(c=>c.getAttribute('id')));const PP=ids('paraProperties'),CP=ids('charProperties');
  const badP=XB.desc(sec,'p').filter(p=>!PP.has(p.getAttribute('paraPrIDRef'))).length,badC=XB.desc(sec,'run').filter(r=>!CP.has(r.getAttribute('charPrIDRef'))).length;
  if(badP||badC)L.push(`⚠ 없는 모양을 가리키는 곳: 문단 ${badP} · 글자 ${badC} (한글에서 모양이 깨질 수 있음)`);else ok.push('문단·글자 모양 참조 정상');
  for(const t of['paraProperties','charProperties']){const e=hd.getElementsByTagNameNS(XNS.hh,t)[0];if(e&&+e.getAttribute('itemCnt')!==e.children.length)L.push(`머리 정보 ${t} 개수가 맞지 않습니다.`)}
  /* 문단 높이 어림 */
  const lsp=pp=>{const ls=pp&&[...pp.getElementsByTagNameNS('*','lineSpacing')].find(x=>x.parentNode?.localName!=='default');return ls&&ls.getAttribute('type')==='PERCENT'?(+ls.getAttribute('value')||160)/100:1.6};
  const chH=cid=>{const c=[...(hd.getElementsByTagNameNS(XNS.hh,'charProperties')[0]?.children||[])].find(x=>x.getAttribute('id')==cid);return+(c?.getAttribute('height'))||1000};
  const pH=(p,w)=>{const tb=XB.desc(p,'tbl')[0];if(tb){let h=0;for(const tr of XB.kids(tb,'tr')){let rh=0;for(const tc of XB.kids(tr,'tc')){const cw=g(XB.kids(tc,'cellSz')[0],'width',w/2);let ch=0;for(const q of XB.kids(XB.kids(tc,'subList')[0]||tc,'p'))ch+=pH(q,cw-300);rh=Math.max(rh,ch+300,g(XB.kids(tc,'cellSz')[0],'height',0))}h+=rh}return h+600}
   const pic=XB.desc(p,'pic')[0];if(pic)return g(XB.desc(pic,'sz')[0],'height',5000)+800;
   const pp=XB.ppOf(hd,p.getAttribute('paraPrIDRef')),hang=-Math.min(0,XB.ppIntent(pp)),cid=XB.baseChar(p),h=chH(cid);const t=XB.desc(p,'t').map(x=>x.textContent).join('');
   const tw=XB.tw(ctx,t,cid),first=w,rest=Math.max(1000,w-hang);const n=tw<=first?1:1+Math.ceil((tw-first)/rest);return n*h*lsp(pp)};
  /* 문항별: 내어쓰기·묶음·길이 */
  const noHang=[],noKeep=[],tooLong=[],wideT=[];
  for(const G of ctx.groups||[]){const P=G.els.filter(e=>e&&e.localName==='p');let H=0;
   P.forEach((p,k)=>{H+=pH(p,colW);const t=XB.desc(p,'t').map(x=>x.textContent).join('');
    const pp=XB.ppOf(hd,p.getAttribute('paraPrIDRef'));if(ctx.hangOn!==false&&!XB.desc(p,'tbl').length&&XB.HRE.test(t)&&XB.tw(ctx,t,XB.baseChar(p))>colW&&XB.ppIntent(pp)>=0)noHang.push(G.lab);
    const bs=pp&&[...pp.children].find(x=>x.localName==='breakSetting');if(ctx.keepOn!==false&&!G.sa&&k<P.length-1&&bs?.getAttribute('keepWithNext')!=='1')noKeep.push(G.lab);
    for(const tb of XB.desc(p,'tbl')){const tw=g(XB.kids(tb,'sz')[0],'width',0);if(tw>Math.max(colW,ctx.tplTblMax||0)+50)wideT.push(G.lab);const spans=XB.desc(tb,'cellSpan').some(c=>c.getAttribute('colSpan')!=='1'||c.getAttribute('rowSpan')!=='1');if(!spans)for(const tr of XB.kids(tb,'tr')){const sum=XB.kids(tr,'tc').reduce((a,tc)=>a+g(XB.kids(tc,'cellSz')[0],'width',0),0);if(Math.abs(sum-tw)>60)wideT.push(G.lab)}}
    /* 표 안의 보기 줄 */
    for(const q of XB.desc(p,'tbl').flatMap(tb=>XB.desc(tb,'p'))){const tq=XB.desc(q,'t').map(x=>x.textContent).join('');if(ctx.hangOn!==false&&/^\s*([ㄱ-ㅎ]\s*\.|[A-Z가-힣]{1,4}\s*:|\([가-하]\))/.test(tq)&&XB.tw(ctx,tq,XB.baseChar(q))>colW*0.85&&XB.ppIntent(XB.ppOf(hd,q.getAttribute('paraPrIDRef')))>=0)noHang.push(G.lab)}});
   if(!G.sa&&H>colH*0.9)tooLong.push(`${G.lab}(약 ${Math.round(H/colH*100)}%)`)}
  const u=a=>[...new Set(a)];
  if(u(noHang).length)L.push(`내어쓰기 없이 여러 줄로 접히는 문단: ${u(noHang).join(', ')}`);else if(ctx.hangOn!==false)ok.push('여러 줄 문단 내어쓰기 적용');
  if(u(noKeep).length)L.push(`문항 안 문단이 묶이지 않음(단·쪽에서 갈라질 수 있음): ${u(noKeep).join(', ')}`);else if(ctx.keepOn!==false)ok.push('문항별 문단 묶음 적용');
  if(u(wideT).length)L.push(`표 너비가 단보다 넓거나 칸 너비 합이 맞지 않음: ${u(wideT).join(', ')}`);else ok.push('표 너비 정상');
  if(tooLong.length)L.push(`한 단 높이에 가까운 긴 문항(묶어도 갈라질 수 있음 — 그림·자료를 줄이거나 나누세요): ${tooLong.join(', ')}`);
  ctx.lintOk=ok;return L},
 /* 문단 모양 변형: 내어쓰기(hang, HWPUNIT)·다음 문단과 함께(keep). 원래 왼쪽 여백·줄 간격은 그대로 */
 pvar(ctx,p,opt){if(!p||p.localName!=='p')return p;const pid=p.getAttribute('paraPrIDRef')||'0',hang=Math.max(0,Math.round(opt.hang||0)),keep=!!opt.keep,key=`${pid}|${opt.hang==null?'n':hang}|${keep?1:0}|${opt.align||''}|${opt.ind?opt.ind.L+','+opt.ind.F+','+(opt.ind.R||0)+','+opt.ind.em:''}|${opt.ls||''}|${opt.nx||''}`;ctx.pp=ctx.pp||{};
  if(!ctx.pp[key]){const hd=ctx.hd,pps=hd.getElementsByTagNameNS(XNS.hh,'paraProperties')[0],src=[...pps.children].find(c=>c.getAttribute('id')==pid);if(!src)return p;
   const c=src.cloneNode(true),id=Math.max(...[...pps.children].map(x=>+x.getAttribute('id')||0))+1;c.setAttribute('id',String(id));
   if(opt.hang!=null)for(const m of c.getElementsByTagNameNS('*','margin')){const it=[...m.children].find(x=>x.localName==='intent');if(it){const dflt=m.parentNode&&m.parentNode.localName==='default';it.setAttribute('value',String(-(dflt?2:1)*hang))}}
   if(opt.ind)for(const m of c.getElementsByTagNameNS('*','margin')){const k=m.parentNode&&m.parentNode.localName==='default'?2:1,ch=n=>[...m.children].find(x=>x.localName===n),l=ch('left'),it=ch('intent'),rt=ch('right');if(l)l.setAttribute('value',String((+l.getAttribute('value')||0)+Math.round(k*opt.ind.L*opt.ind.em)));if(rt&&opt.ind.R)rt.setAttribute('value',String((+rt.getAttribute('value')||0)+Math.round(k*opt.ind.R*opt.ind.em)));if(it)it.setAttribute('value',String(Math.round(k*opt.ind.F*opt.ind.em)))}
   /* v44.7 자동 배치: ls = 줄 간격 %(빈 줄 높이 줄이기), nx = 문단 아래 여백 더하기(HWPUNIT) */
   if(opt.ls)for(const l of c.getElementsByTagNameNS('*','lineSpacing'))l.setAttribute('value',String(Math.max(10,Math.round((+l.getAttribute('value')||160)*opt.ls/100))));
   if(opt.nx)for(const m of c.getElementsByTagNameNS('*','margin')){const k=m.parentNode&&m.parentNode.localName==='default'?2:1,nx=[...m.children].find(x=>x.localName==='next');if(nx)nx.setAttribute('value',String((+nx.getAttribute('value')||0)+Math.round(k*opt.nx)))}
   const bs=[...c.children].find(x=>x.localName==='breakSetting');if(bs&&keep){bs.setAttribute('keepWithNext','1')}if(opt.align)for(const a of c.getElementsByTagNameNS('*','align'))a.setAttribute('horizontal',opt.align);
   pps.appendChild(c);pps.setAttribute('itemCnt',String(pps.children.length));ctx.pp[key]=String(id)}
  p.setAttribute('paraPrIDRef',ctx.pp[key]);return p},
 hKind(pre){pre=String(pre).trim();return/^\d+\s*-\s*\d+\s*\)/.test(pre)?'sasub':/^\d+\s*\./.test(pre)?'num':/^[①-⑳]/.test(pre)?'choice':/^[ㄱ-ㅎ]\s*\./.test(pre)?'box':/^\(/.test(pre)?'par':/:$/.test(pre)?'dia':/^\[/.test(pre)?'tag':'bul'},
 hangOf(ctx,p,txt,re){if(ctx.hangOn===false)return 0;const m=String(txt).match(re||XB.HRE);if(!m)return 0;const pre=XM.plain(m[0]),c=ctx.cal||{};const f=c[XB.hKind(pre)]??c.all??1;return Math.round(XB.tw(ctx,pre,XB.baseChar(p))*f*(ctx.hangPct||1))},
 /* 양식에서 내어쓰기 폭 배우기: 양식 문단 중 내어쓰기가 걸린 'ㄱ. '·'1. '·'① ' 등의 실제 폭 ÷ 어림 폭 = 보정 비율 */
 ppOf(hd,pid){const pps=hd.getElementsByTagNameNS(XNS.hh,'paraProperties')[0];return[...(pps?.children||[])].find(c=>c.getAttribute('id')==pid)},
 ppIntent(pp){if(!pp)return 0;const m=[...pp.getElementsByTagNameNS('*','margin')].find(x=>x.parentNode?.localName!=='default')||pp.getElementsByTagNameNS('*','margin')[0];const it=m&&[...m.children].find(x=>x.localName==='intent');return+(it?.getAttribute('value'))||0},
 learn(ctx,sec){const F={};ctx.tplTblMax=Math.max(0,...XB.desc(sec,'tbl').map(t=>+(XB.kids(t,'sz')[0]?.getAttribute('width'))||0));for(const p of XB.desc(sec,'p')){const pp=XB.ppOf(ctx.hd,p.getAttribute('paraPrIDRef'));const iv=XB.ppIntent(pp);if(iv>=0)continue;
   const t=XB.desc(p,'t').map(x=>x.textContent).join('');const m=t.match(XB.HRE);if(!m||t.length<4)continue;const pre=m[0];const est=XB.tw(ctx,pre,XB.baseChar(p));if(est<200)continue;const r=-iv/est;if(r<0.6||r>1.6)continue;const k=XB.hKind(pre);(F[k]=F[k]||[]).push(r)}
  const med=a=>{a=[...a].sort((x,y)=>x-y);return a[Math.floor(a.length/2)]};const cal={};const all=[];for(const[k,a]of Object.entries(F)){cal[k]=Math.min(1.4,Math.max(0.75,med(a)));all.push(...a)}
  if(all.length)cal.all=Math.min(1.4,Math.max(0.75,med(all)));ctx.cal=cal;
  const nm={num:'발문 번호',box:'<보기> ㄱㄴㄷ',choice:'선지 ①',sasub:'서술형 1-1)',dia:'대화 A:',par:'(가)',tag:'[ ]',bul:'•'};
  ctx.calInfo=Object.keys(F).length?'양식에서 내어쓰기 폭을 읽어 맞췄습니다: '+Object.entries(F).map(([k,a])=>`${nm[k]||k} ${a.length}곳(×${cal[k].toFixed(2)})`).join(', ')+(cal.all?` · 나머지는 ×${cal.all.toFixed(2)}`:''):'양식에 내어쓰기 본보기가 없어 글꼴 크기로 어림한 폭을 씁니다(필요하면 폭 보정 %를 조절하세요).'},
 HRE:/^\s*(\d+\s*-\s*\d+\s*\)|\d+\s*\.|[①-⑳]|[ㄱ-ㅎ]\s*\.|\([가-하A-Za-z0-9]\)|[•·▪◦\-–]|[A-Za-z가-힣]{1,4}\s*:|\[[^\]]{1,8}\])\s*/,
 /* 한 문항의 문단을 '다음 문단과 함께'로 묶음(마지막 문단 제외): 문항이 단·쪽 경계에서 갈라지지 않게 */
 keepAll(ctx,arr){if(ctx.keepOn===false)return arr;const P=arr.filter(e=>e&&e.localName==='p');P.slice(0,-1).forEach(p=>{const cur=p.getAttribute('paraPrIDRef');const hang=ctx._hang?.get(p);XB.pvar(ctx,p,{hang:hang??null,keep:true})});return arr},
 /* v32: 단 너비(HWPUNIT) */
 colH(sec){const g=(e,a,d)=>+(e?.getAttribute(a))||d;const sp=XB.desc(sec,'secPr')[0],pg=sp&&XB.desc(sp,'pagePr')[0],mg=pg&&XB.kids(pg,'margin')[0];return g(pg,'height',84188)-g(mg,'top',0)-g(mg,'bottom',0)-g(mg,'header',0)-g(mg,'footer',0)},
 colW(sec){const g=(e,a,d)=>+(e?.getAttribute(a))||d;const sp=XB.desc(sec,'secPr')[0],pg=sp&&XB.desc(sp,'pagePr')[0],mg=pg&&XB.kids(pg,'margin')[0],cp=XB.desc(sec,'colPr').at(-1);const cols=g(cp,'colCount',1),gap=g(cp,'sameGap',0)||g(sp,'spaceColumns',1134);return Math.round((g(pg,'width',59528)-g(mg,'left',0)-g(mg,'right',0)-g(mg,'gutter',0)-gap*(cols-1))/cols)},
 ppMg(pp){const ms=pp?[...pp.getElementsByTagNameNS('*','margin')]:[];const m=ms.find(x=>x.parentNode?.localName!=='default')||ms[0];const o={};for(const x of m?.children||[])o[x.localName]=+x.getAttribute('value')||0;return o},
 /* 마지막 줄에 점수가 들어가는지 어림: 어절 단위로 줄을 나눠 봄(한글 기본 줄 나눔) */
 lastFits(ctx,txt,tail,cid,W,ind){const f=(ctx.cal?.all??1),w=t=>XB.tw(ctx,t,cid)*f;const L1=W-(ind>0?ind:0),Ln=W-(ind<0?-ind:0);let cur=0,n=1;
  for(const tk of String(txt).split(/(?<=\s)/)){const tw=w(tk),lim=n===1?L1:Ln;if(cur+w(tk.trimEnd())<=lim){cur+=tw;continue}if(cur>0){n++;cur=0}let x=tw;while(x>(n===1?L1:Ln)){x-=(n===1?L1:Ln);n++}cur=x}
  return cur+w(tail)<=(n===1?L1:Ln)*0.93/* 어림이 짧게 나와 점수만 다음 줄 왼쪽에 떨어지는 일이 없게 여유를 둠 */},
 ptsAt(ctx,sample,body,pts,re,mark){const mk=t=>re===false?XB.para(sample,t,ctx,mark):XB.hpara(sample,t,ctx,mark,re);const one=mk(body+' '+pts);if(!ctx.colW||!pts)return[one];
  const pp=XB.ppOf(ctx.hd,one.getAttribute('paraPrIDRef')),m=XB.ppMg(pp);const W=ctx.colW-(m.left||0)-(m.right||0);
  if(XB.lastFits(ctx,XM.plain(body),' '+pts,XB.baseChar(sample),W,m.intent||0))return[one];
  const a=mk(body),b=XB.para(sample,pts,ctx);XB.pvar(ctx,b,{hang:0,align:'RIGHT'});return[a,b]},
 hpara(sample,rich,ctx,mark,re){const p=XB.para(sample,rich,ctx,mark);const h=/⟦p:/.test(rich)?0:XB.hangOf(ctx,p,rich,re);if(h){XB.pvar(ctx,p,{hang:h});(ctx._hang=ctx._hang||new Map()).set(p,h)}return p},
 mcItem(it,no,S,ctx){const o=[],mark=ctx.o.teacher,ask=XM.askText(it);const pts=`[${XM.fmt(+it.pts||0)}점]`;
  const stem=it.kind==='mc'?XM.stemBody(it):String(it.stem||'').trim(),head=XM.grpHead(it,no),numStem=!!stem&&!head;
  const af=XM.askFirst(it);ctx.lab=no+'번';
  /* v44.4: 그림 자리(it.imgAt): '' 발문 뒤 · Lk 발문 k째 줄 뒤 · ask 물음 뒤 · box <보기> 뒤 · end 선지 뒤 */const at=XM.imgAt(it,stem),Lk=at[0]==='L'?+at.slice(1):0;let imD=0;const IM=()=>{if(imD)return[];imD=1;return XB.imgsFor(S,ctx,it)};
  if(af){o.push(...XB.ptsAt(ctx,S.num,`${no}. ${ask}`,pts,/^\d+\.\s*/));if(at==='ask')o.push(...IM());stem.split('\n').forEach((l,j)=>{o.push(XB.hpara(S.text,l,ctx));if(Lk===j+1)o.push(...IM())})}
  else{if(head)o.push(XB.para(S.text,head,ctx));
  if(stem){const L=stem.split('\n');L.forEach((l,j)=>{o.push(numStem&&!j?XB.hpara(S.num,`${no}. ${l}`,ctx,false,/^\d+\.\s*/):XB.hpara(S.text,l,ctx));if(Lk===j+1)o.push(...IM())})}}
  if(at==='')o.push(...IM());
  if(String(it.tbl||'').trim()&&(S.anytbl||S.choice)){const R0=XM.tsv(it.tbl),C0=Math.max(...R0.map(r=>r.length)),g=R0.map(r=>[...r,...Array(C0-r.length).fill('')].map(c=>({t:c})));o.push(XB.table(S.anytbl||S.choice,g,ctx,{auto:true}))}
  for(const b of XM.boxes(it).filter(b=>b.pre)){if(S.box)o.push(XB.boxP(S,ctx,b.title,b.lines,null));else{o.push(XB.para(S.text,`[${b.title}]`,ctx));b.lines.forEach(l=>o.push(XB.para(S.text,l,ctx)))}}
  const boxL=XM.boxLines(it);
  const askP=()=>{const r=af?[]:numStem?XB.ptsAt(ctx,S.ask,ask,pts,false):XB.ptsAt(ctx,S.ask,`${no}. ${ask}`,pts,/^\d+\.\s*/);if(at==='ask')r.push(...IM());return r};
  if(boxL&&S.box){if(it.askPos!=='after')o.push(...askP());o.push(XB.boxP(S,ctx,boxL.title,boxL.lines,mark?boxL.marks:null));if(at==='box')o.push(...IM());if(it.askPos==='after')o.push(...askP())}
  else{if(boxL&&!S.box){ctx.W.push(`${no}번: 양식에 <보기> 상자가 없어 글로 넣었습니다.`);o.push(...askP());o.push(XB.para(S.text,`< ${boxL.title} >`,ctx));boxL.lines.forEach((l,k)=>o.push(XB.para(S.text,l,ctx,mark&&boxL.marks[k])))}else o.push(...askP())}
  if(at==='box')o.push(...IM());
  o.push(...XB.choices(S,ctx,it,mark));o.push(...IM());o.push(XB.emptyP(S,ctx));return XB.keepAll(ctx,o.filter(Boolean))},
 saItem(it,n,N,S,ctx){const o=[],stem=String(it.stem||'').trim(),subs=(it.subs||[]).filter(s=>String(s.t||'').trim());
  const pre=N>1?`[서술형 ${n}] `:'';ctx.lab='서술형 '+n;const at=XM.imgAt(it,stem),Lk=at[0]==='L'?+at.slice(1):0;let imD=0;const IM=()=>{if(imD)return[];imD=1;return XB.imgsFor(S,ctx,it)};
  if(stem){const L=stem.split('\n'),E=[];L.forEach((l,j)=>{const t=(j?'':pre)+l,re=j?undefined:/^\[서술형\s*\d+\]\s*/;if(j===L.length-1&&!subs.length)E.push(...XB.ptsAt(ctx,S.sastem,t,`[${XM.fmt(+it.pts||0)}점]`,re));else E.push(XB.hpara(S.sastem,t,ctx,false,re));if(Lk===j+1)E.push(...IM())});XB.keepAll(ctx,[...E,{localName:'p'}]);o.push(...E)}
  if(at==='')o.push(...IM());
  if(String(it.tbl||'').trim()&&(S.anytbl||S.choice)){const R0=XM.tsv(it.tbl),C0=Math.max(...R0.map(r=>r.length)),g=R0.map(r=>[...r,...Array(C0-r.length).fill('')].map(c=>({t:c})));o.push(XB.table(S.anytbl||S.choice,g,ctx,{}))}
  const blank=k=>{for(let j=0;j<k;j++)o.push(XB.emptyP({empty:S.saempty,num:S.sastem},ctx))};
  if(!subs.length){o.push(...IM());blank(+it.lines||2);return o}
  const T=ctx.o.teacher,ansP=s=>{const A=String(s.ans||'').trim(),C=String(s.crit||'').trim();if(!T||!(A||C))return false;
   if(A)A.split('\n').forEach((l,j)=>o.push(XB.hpara(S.sastem,(j?'':'[모범답안] ')+l,ctx,true,/^\[모범답안\]\s*/)));if(C)C.split('\n').forEach((l,j)=>o.push(XB.hpara(S.sastem,(j?'':'[채점기준] ')+l,ctx,true,/^\[채점기준\]\s*/)));return true};
  subs.forEach((s,k)=>{const E=XB.ptsAt(ctx,S.sasub,`${n}-${k+1}) ${s.t}`,`[${XM.fmt(+s.pts||0)}점]`,/^\d+-\d+\)\s*/);XB.keepAll(ctx,[...E,{localName:'p'}]);o.push(...E);if(!ansP(s))blank(+s.lines||2)});o.push(...IM());return o},
 stdTable(p0,X,ctx){const p=XB.strip(p0.cloneNode(true)),t=XB.desc(p,'tbl')[0],rows=XB.kids(t,'tr');if(rows.length<2)return p;const tplR=rows[1];for(const r of rows.slice(1))r.remove();
  const MC=X.items.filter(i=>i.kind==='mc'),SA=X.items.filter(i=>i.kind==='sa');
  const data=[...MC.map((it,k)=>[`${k+1}(${it.diff||'중'})`,it.area||'',XM.stdCodes(it,true)]),...SA.map((it,k)=>[SA.length>1?`서술형${k+1}`:'서술형',it.area||'',XM.stdCodes(it,true)])];
  data.forEach((vals,r)=>{const tr=tplR.cloneNode(true);XB.kids(tr,'tc').forEach((tc,c)=>{const cp=XB.desc(tc,'p')[0];if(!cp)return;const b=XB.baseChar(cp);for(const x of XB.desc(tc,'p').slice(1))x.remove();for(const r0 of XB.kids(cp,'run'))r0.remove();for(const rr of XB.runs(ctx,vals[c]??'',b))cp.appendChild(rr);XB.kids(tc,'cellAddr')[0]?.setAttribute('rowAddr',r+1)});t.appendChild(tr)});
  t.setAttribute('rowCnt',data.length+1);return p},
 /* 머리 칸 채우기: 글자 조각 단위로 규칙 바꿈(서식 유지) */
 fillHead(p,X,ctx){const I=X.info||{},MC=X.items.filter(i=>i.kind==='mc').length,SA=X.items.filter(i=>i.kind==='sa').length;
  const au=(X.members||[]).filter(m=>m.role!=='검토'&&m.name).map(m=>m.name),rv=(X.members||[]).filter(m=>m.role==='검토'&&m.name).map(m=>m.name);
  const sig=L=>L.length?L.map(n=>`${n} (인)`).join('  '):null;
  const dt=I.date?new Date(I.date+'T00:00'):null,dow=dt?'일월화수목금토'[dt.getDay()]:'';
  const T=[...p.getElementsByTagNameNS(XNS.hp,'t')];let prev='';
  for(const t of T){const tn=[...t.childNodes].filter(n=>n.nodeType===3);let s=tn.map(n=>n.nodeValue).join('');const o=s;
   if(/^\s*\d{4}\s*$/.test(s)&&I.year)s=s.replace(/\d{4}/,I.year);
   s=s.replace(/\d{4}(?=\s*학년도)/,m=>I.year||m);
   if(I.sem)s=s.replace(/\(\s*\d?\s*\)(\s*)학기/,`(${I.sem})$1학기`);
   if(I.grade)s=s.replace(/\(\s*\d?\s*\)(\s*)학년/,`(${I.grade})$1학년`);
   if(I.subj)s=s.replace(/\(\s*[^()]*?\s*\)(\s*)(\d+)(\s*)차(\s*)정기/,(m,a,b,c,e)=>`( ${I.subj} )${a}${I.round||b}${c}차${e}정기`);
   if(I.round)s=s.replace(/(\d+)(\s*)차(\s*)정기\s*시험/,(m,a,b,c)=>`${I.round}${b}차${c}정기시험`);
   s=s.replace(/(\d)\s*학기\s*(\d)\s*차\s*정기\s*시험\s*\(([^)]*)\)/,(m,a,b,c)=>`${I.sem||a}학기 ${I.round||b}차 정기시험 (${I.subj||c})`);
   if(/^\s*\/\s*\d+\s*$/.test(s)&&I.pages)s=s.replace(/\d+/,I.pages);
   if(dt)s=s.replace(/\d+\s*월\s*\d+\s*일\s*\([^)]*\)\s*\d*\s*교시/,`${dt.getMonth()+1}월 ${dt.getDate()}일 (${dow}) ${I.period||0}교시`);
   if(/과목\s*코드/.test(prev)&&/^\s*\d+\s*$/.test(s)&&I.code)s=s.replace(/\d+/,I.code);
   if(/출\s*제\s*교\s*사/.test(prev)&&/\(인\)/.test(s)&&sig(au))s=sig(au);
   if(/검\s*토\s*교\s*사/.test(prev)&&/\(인\)/.test(s)&&sig(rv))s=sig(rv);
   s=s.replace(/모두\s*\d+\s*면/,m=>I.pages?`모두 ${I.pages}면`:m).replace(/총\s*\d+\s*문항/,`총 ${MC+SA}문항`);
   s=s.replace(/\(\s*\d+\s*번\s*([∼~～])\s*\d+\s*번\s*\)/,(m,w)=>MC?`(1번${w}${MC}번)`:m).replace(/\(\s*서술형\s*\d+\s*번\s*([∼~～])\s*서술형\s*\d+\s*번\s*\)/,(m,w)=>SA?`(서술형1번${w}서술형${SA}번)`:m);
   if(s!==o){if(tn.length){tn[0].nodeValue=s;tn.slice(1).forEach(n=>n.nodeValue='')}else t.textContent=s}
   if(s.trim())prev=s}},
 prv(X){const MC=X.items.filter(i=>i.kind==='mc');return XM.examName(X)+'\r\n'+MC.map((it,k)=>`${k+1}. ${XM.plain(it.stem||XM.askText(it))}`).join('\r\n')}
};

