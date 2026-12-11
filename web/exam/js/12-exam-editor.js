/* ===== 정기고사 출제 화면(XM) =====
   자료: DB 'essay-grader-exam'(다른 평가와 따로) — 'k' 저장소: 'X:시험id' = 시험 자료, 'F:시험id' = 올린 양식 원본(Blob, 암호 걸린 그대로) / 'img' 저장소: 그림 Blob
   시험 자료 X = {ver:1, id, info:{year,sem,round,grade,subj,date,period,code,time,pages}, dz:{mcN,mcPts,saN,saPts,w:{하,중,상}},
     members:[{id,name,role:'총괄'|'출제'|'검토'}], items:[문항], form:{name,size,enc,roles,at}, opt:{stdStu,ruby}}
   문항 = {id, kind:'mc'|'sa', type, stem, imgs:[{id,name,type,w,h,pct,cap}], tbl, ask, askPos, uline, boxT, box:[{t,ok}], dia:[{who,t,ok}], expT, exp,
     chMode:'auto'|'manual', ch:[5], combo:[[...]], comboK, blanks:[], chb:[[...]], ans, pts, diff, std:[성취기준 id], area, by(교사 id),
     subs:[{t,pts,lines,ans,crit}](서술형), lines}
   글자 칸 안의 특수 조각(앱 안 저장 형식, 화면에는 그림처럼 보임): ⟦m:LaTeX⟧ 수식 · ⟦c:화학식⟧ · ⟦u:밑줄⟧ · ⟦r:본문|덧말⟧ */
/* v44: 실제 시험지 조판 미리보기 — rhwp(오픈소스 한글 엔진, MIT, https://github.com/edwardkim/rhwp)로 내보낼 hwpx를 그대로 조판해 쪽 그림(SVG)으로 보여 줌.
   엔진은 판을 고정(0.9.1)하고 받은 파일의 SHA-256 지문이 맞을 때만 실행. 처음 한 번 약 10MB를 받고 그 뒤로는 브라우저가 보관한 것을 씀.
   엔진을 못 쓰면(인터넷 끊김 등) 예전 어림 미리보기(HPV)로 돌아감. "한글·한컴·HWP·HWPX"는 한글과컴퓨터의 상표이며 rhwp는 한컴과 관계없는 프로젝트. */
const RH={VER:'0.9.1',BASE:'https://cdn.jsdelivr.net/npm/@rhwp/core@0.9.1/',
 SHA:{js:'75eaf7070854c66d31b2223558a4128d05d00dff46b51051ec943cfe250c6365',wasm:'e2e56dfd387ffee5b0995d23e4a0086001407f12a045820eb61bd6a506c9abc1'},
 p:null,m:null,err:'',n:0,doc:null,
 ok(){return!!RH.m},off(){return XC?.opt?.rhwp===false},
 async hex(u){return[...new Uint8Array(await crypto.subtle.digest('SHA-256',u))].map(b=>b.toString(16).padStart(2,'0')).join('')},
 async get(f){const r=await fetch(RH.BASE+f,{cache:'force-cache',credentials:'omit'});if(!r.ok)throw new Error(`한글 엔진 파일을 받지 못했습니다(HTTP ${r.status}).`);return new Uint8Array(await r.arrayBuffer())},
 load(){if(RH.p)return RH.p;RH.err='';return RH.p=(async()=>{const[js,wa]=await Promise.all([RH.get('rhwp.js'),RH.get('rhwp_bg.wasm')]);
   if(await RH.hex(js)!==RH.SHA.js||await RH.hex(wa)!==RH.SHA.wasm)throw new Error('받은 한글 엔진 파일의 지문이 예상과 달라 쓰지 않았습니다.');
   if(!globalThis.measureTextWidth){const c=document.createElement('canvas').getContext('2d');globalThis.measureTextWidth=(f,t)=>{c.font=f;return c.measureText(t).width}}
   const u=URL.createObjectURL(new Blob([js],{type:'text/javascript'}));try{const m=await import(u);await m.default({module_or_path:wa});RH.m=m;return m}finally{URL.revokeObjectURL(u)}})()
  .catch(e=>{RH.p=null;RH.err=e.message||String(e);throw e})},
 /* 미리보기는 엔진이 준비됐을 때만 바로 쓰고, 아니면 어림 미리보기를 보여 주면서 뒤에서 불러온 뒤 다시 그림 */
 ready(redo){if(RH.off())return false;if(RH.m)return true;RH.wait=redo;if(!RH.p&&!RH.err)RH.load().then(()=>RH.wait&&RH.wait()).catch(e=>{console.warn(e);RH.wait&&RH.wait()});return false},
 /* 내보내기와 같은 XML(dry 결과)을 암호 없이 묶어 엔진으로 엶 */
 hasFont(fn){RH.fc=RH.fc||{};if(RH.fc[fn]!=null)return RH.fc[fn];const c=document.createElement('canvas').getContext('2d'),t='\ue035\ue03c\ue048AW';c.font='40px monospace';const a=c.measureText(t).width;c.font=`40px "${fn.replace(/"/g,'')}",monospace`;return RH.fc[fn]=Math.abs(c.measureText(t).width-a)>0.5},
 /* 수식 상자 크기: 내보내기는 글자 수로 어림하므로, 미리보기에서는 엔진으로 잰 크기로 바꿔 그림(한글에서 수식을 열었다 닫은 모양) */
 eqFix(r,f){if(!RH.eqd){RH.eqd=RH.m.HwpDocument.createEmpty();RH.eqd.createBlankDocument()}
  const d=r.sec.ownerDocument.cloneNode(true),E2=[...d.getElementsByTagNameNS(XNS.hp,'equation')];RH.eqn=0;
  for(const e of E2){const fn=e.getAttribute('font')||'';if(fn&&!RH.hasFont(fn))e.setAttribute('font','');/* 한글 수식 글꼴(HyhwpEQ 등)이 없는 컴퓨터에서는 엔진이 쓰는 전용 글자가 깨져 보여 일반 수식 글꼴로 */
   const sc=e.getElementsByTagNameNS(XNS.hp,'script')[0]?.textContent||'';const sz=e.getElementsByTagNameNS(XNS.hp,'sz')[0];if(!sc||!sz)continue;
   try{const v=RH.eqd.renderEquationPreview(sc,+e.getAttribute('baseUnit')||1000,0),w=+(/\bwidth="([\d.]+)/.exec(v)||[])[1],h=+(/\bheight="([\d.]+)/.exec(v)||[])[1];
    if(w>0&&h>0){const W=Math.round(w*75),H=Math.round(h*75);if(Math.abs(W-+sz.getAttribute('width'))>150||Math.abs(H-+sz.getAttribute('height'))>150)RH.eqn++;sz.setAttribute('width',W);sz.setAttribute('height',H)}}catch(x){console.warn('eq',x)}}
  RH.markFix(r,f,d);f[XB.secPath(f)]=XB.ser(d)},
 /* 정답 형광펜(markpen)은 엔진이 그리지 않아, 미리보기에서만 그 글자 모양에 노란 음영을 입힘 */
 markFix(r,f,d){const T=[...d.getElementsByTagNameNS(XNS.hp,'markpenBegin')];if(!T.length)return;const hd=r.hd.cloneNode(true),cps=hd.getElementsByTagNameNS(XNS.hh,'charProperties')[0];if(!cps)return;
  const byId={};for(const c of cps.getElementsByTagNameNS(XNS.hh,'charPr'))byId[c.getAttribute('id')]=c;let nx=Math.max(...Object.keys(byId).map(Number))+1;const made={};
  for(const m of T){const run=m.parentNode?.parentNode;if(!run||run.localName!=='run')continue;const id=run.getAttribute('charPrIDRef');if(made[id]==null){const c=byId[id];if(!c)continue;const k=c.cloneNode(true);k.setAttribute('id',String(nx));k.setAttribute('shadeColor','#FFFF00');cps.appendChild(k);made[id]=nx++}run.setAttribute('charPrIDRef',String(made[id]))}
  cps.setAttribute('itemCnt',String(cps.getElementsByTagNameNS(XNS.hh,'charPr').length));f['Contents/header.xml']=XB.ser(hd)},
 async open(r){const f={...r.files};delete f['META-INF/manifest.xml'];RH.eqFix(r,f);const blob=await HX.save(f,r.order||Object.keys(f),null);
  if(RH.doc){try{RH.doc.free()}catch{}RH.doc=null}const d=new RH.m.HwpDocument(new Uint8Array(await blob.arrayBuffer()));RH.doc=d;return d},
 /* 쪽 SVG: 여러 장을 한 화면에 넣으므로 id를 쪽마다 다르게 */
 svg(d,pg,vb){const pf='rh'+(++RH.n)+'_';let s=d.renderPageSvg(pg).replace(/\bid="([^"]+)"/g,`id="${pf}$1"`).replace(/url\(#/g,'url(#'+pf).replace(/href="#/g,'href="#'+pf);
  if(vb)s=s.replace(/<svg([^>]*?)\swidth="[^"]*"\s+height="[^"]*"\s+viewBox="[^"]*"/,`<svg$1 viewBox="${vb.map(v=>v.toFixed(1)).join(' ')}" preserveAspectRatio="xMinYMin meet"`);
  return s.replace('<svg','<svg class="rhsvg"')},
 /* 문항(문단 묶음)이 놓인 자리: 쪽·단마다 위아래 범위 */
 spots(d,r){const P=XB.kids(r.sec,'p'),pos=new Map();P.forEach((p,i)=>pos.set(p,i));const own=new Map();for(const g of r.groups)for(const e of g.els){const i=pos.get(e);if(i!=null)own.set(i,g)}
  const out=new Map(),N=d.pageCount(),info=[],sets=RH.colSets(r);
  for(let pg=0;pg<N;pg++){const I=JSON.parse(d.getPageInfo(pg));info.push(I);const C0=I.columns?.length?I.columns:[{x:I.bodyLeft,width:I.bodyRight-I.bodyLeft}];
   const add=(pi,x,y,w,h)=>{const g=own.get(pi);if(!g||!(h>0))return;const C=RH.colsAt(I,sets,pi)||C0;const cx=x+w/2;let c=C.findIndex(k=>cx>=k.x-4&&cx<=k.x+k.width+4);if(c<0)c=0;const key=pg+':'+c;let L=out.get(g);if(!L)out.set(g,L=new Map());const b=L.get(key)||{pg,c,col:C[c],y0:1e9,y1:-1};b.y0=Math.min(b.y0,y);b.y1=Math.max(b.y1,y+h);L.set(key,b)};
   for(const u of JSON.parse(d.getPageTextLayout(pg)).runs||[]){if((u.secIdx||0)!==0)continue;if(!String(u.text||'').trim())continue;/* 빈 줄은 자리 계산에서 뺌 */add(u.parentParaIdx??u.paraIdx,u.x,u.y,u.w||1,u.h)}
   try{for(const c of JSON.parse(d.getPageControlLayout(pg)).controls||[]){if((c.secIdx||0)!==0)continue;add(c.paraIdx,c.x,c.y,c.w,c.h)}}catch{}}
  const res=new Map();for(const[g,L]of out)res.set(g,[...L.values()].sort((a,b)=>a.pg-b.pg||a.c-b.c));return{res,info,N}},
 /* v44.5: 단 정의(hp:colPr)가 문단마다 바뀔 수 있음(머리 표는 1단, 문항은 2단). 엔진의 getPageInfo는 첫 정의만 알려 줌 */
 colSets(r){const S=[];XB.kids(r.sec,'p').forEach((p,i)=>{for(const run of XB.kids(p,'run'))for(const c of XB.kids(run,'ctrl'))for(const cp of XB.kids(c,'colPr'))S.push({pi:i,n:+cp.getAttribute('colCount')||1,gap:(+cp.getAttribute('sameGap')||0)/75,same:cp.getAttribute('sameSz')!=='0',sz:XB.kids(cp,'colSz').map(z=>({w:(+z.getAttribute('width')||0)/75,g:(+z.getAttribute('gap')||0)/75}))})});return S},
 colsAt(I,S,pi){let s=null;for(const x of S){if(x.pi<=pi)s=x;else break}if(!s||!(I.bodyRight>I.bodyLeft))return null;const L=I.bodyLeft,W=I.bodyRight-I.bodyLeft;if(s.n<2)return[{x:L,width:W}];
  if(!s.same&&s.sz.length===s.n){const tot=s.sz.reduce((a,z,k)=>a+z.w+(k<s.n-1?z.g:0),0)||W,f=W/tot;let x=L;return s.sz.map(z=>{const c={x,width:z.w*f};x+=(z.w+z.g)*f;return c})}
  const w=(W-(s.n-1)*s.gap)/s.n;return[...Array(s.n)].map((_,k)=>({x:L+k*(w+s.gap),width:w}))},
 colName(I,c){const n=I.columns?.length||1;return n<2?'':n===2?(c?'오른쪽 단':'왼쪽 단'):`${c+1}단`},
 /* 한 문항: 그 문항이 들어간 단만 잘라서 */
 item(d,r,G,S){const{res,info,N}=S||RH.spots(d,r),B=res.get(G);if(!B?.length)return null;const pad=6;
  const parts=B.map(b=>{const x=b.col.x-pad,w=b.col.width+pad*2,y=Math.max(0,b.y0-pad),h=Math.min(info[b.pg].height,b.y1+pad)-y;
   return`<div class="rhcut"><div class="rhlab">${b.pg+1}쪽${RH.colName(info[b.pg],b.c)?' · '+RH.colName(info[b.pg],b.c):''}</div><div class="rhpic" style="max-width:${Math.round(w*1.35)}px">${RH.svg(d,b.pg,[x,y,w,h])}</div></div>`}).join('');
  const brk=B.length>1?`<p class="rhwarn">⚠ 이 문항이 ${B[0].pg!==B[B.length-1].pg?'다음 쪽으로':'다음 단으로'} 나뉘어 들어갑니다. 문항 순서나 그림 크기를 바꾸면 한 단에 모을 수 있습니다.</p>`:'';
  return{html:`<div class="hpwrap rhwrap">${parts}</div>${brk}`,N}},
 /* 전체: 쪽 그림 + 문항 자리(누르면 그 문항 편집) */
 pages(d,r){const{res,info,N}=RH.spots(d,r);const by=Array.from({length:N},()=>[]),split=[];
  for(const[g,B]of res){if(B.length>1)split.push(g.lab);for(const b of B)by[b.pg].push({g,b})}
  const h=info.map((I,pg)=>`<div class="rhpg" style="max-width:${Math.round(I.width)}px"><div class="rhpgin" style="aspect-ratio:${I.width}/${I.height}">${RH.svg(d,pg)}${by[pg].map(({g,b})=>`<button class="rhhit" title="${esc(g.lab)} 편집하기" style="left:${(b.col.x-3)/I.width*100}%;top:${(b.y0-3)/I.height*100}%;width:${(b.col.width+6)/I.width*100}%;height:${(b.y1-b.y0+6)/I.height*100}%" onclick="RH.goItem('${g.id}')"><span>${esc(g.lab)}</span></button>`).join('')}</div><div class="rhpgn">${pg+1} / ${N}쪽</div></div>`).join('');
  return{html:h,N,split}},
 goItem(id){if(!XM.it(id))return;$('#xall')&&($('#xall').innerHTML='');XTAB='items';XSEL=id;XM.render();setTimeout(()=>$('#xpv')?.scrollIntoView({behavior:'smooth',block:'nearest'}),60)},
 note(){return`한글 엔진(rhwp ${RH.VER})으로 학교 양식에 실제로 조판한 모습입니다. 이 컴퓨터에 양식 글꼴이 없으면 줄 나눔이 한글과 조금 다를 수 있어, 마지막 확인은 한글에서 하세요.`}
};
const XDB=dbOpen('essay-grader-exam',1);
const xtx=(st,mode,f)=>tx(st,mode,f,XDB);
/* v32: 한글 양식 그대로 미리보기 — 내보낼 hwpx 본문(XB.build가 만든 XML)을 양식의 글자·문단·표 모양대로 화면에 그림.
   단위: HWPUNIT 7200 = 1인치 → 화면 96px이므로 ÷75. 쪽 나눔은 문단 높이로 어림(한글과 조금 다를 수 있음). */
const HPV={
 px:v=>(+v||0)/75,
 kid:(e,n)=>e&&[...e.children].find(x=>x.localName===n),
 kids:(e,n)=>e?[...e.children].filter(x=>x.localName===n):[],
 prep(hd,files,bin,eqSrc){const M={cp:{},pp:{},bf:{},font:{},css:{},pcss:{},url:{},files,bin:bin||[],eqSrc:eqSrc||new Map(),urls:[]};
  for(const ff of hd.getElementsByTagNameNS('*','fontface')){if(ff.getAttribute('lang')!=='HANGUL')continue;for(const f of ff.children)if(f.localName==='font')M.font[f.getAttribute('id')]=f.getAttribute('face')}
  for(const c of hd.getElementsByTagNameNS('*','charPr'))M.cp[c.getAttribute('id')]=c;
  for(const c of hd.getElementsByTagNameNS('*','paraPr'))M.pp[c.getAttribute('id')]=c;
  for(const c of hd.getElementsByTagNameNS('*','borderFill'))M.bf[c.getAttribute('id')]=c;
  try{const h=files&&files['Contents/content.hpf'];if(h){const d=new DOMParser().parseFromString(typeof h==='string'?h:new TextDecoder().decode(h),'application/xml');for(const it of d.getElementsByTagNameNS('*','item'))M.url[it.getAttribute('id')]=it.getAttribute('href')}}catch{}
  return M},
 done(M){for(const u of M.urls)URL.revokeObjectURL(u)},
 fam(face){const f=String(face||'');const serif=/바탕|명조|궁서|Batang|Myeongjo|신명|HY.*M|함초롬바탕|Times/i.test(f);return`'${f.replace(/'/g,'')}',${serif?"'Noto Serif KR','Batang','바탕',serif":"'Malgun Gothic','맑은 고딕','Noto Sans KR',sans-serif"}`},
 ccss(M,id){if(M.css[id]!=null)return M.css[id];const c=M.cp[id];if(!c)return M.css[id]='';const K=n=>HPV.kid(c,n);const h=+c.getAttribute('height')||1000;let s=`font-size:${(h/75).toFixed(2)}px;`;
  const col=c.getAttribute('textColor');if(col&&col!=='#000000'&&col!=='none')s+=`color:${col};`;if(K('bold'))s+='font-weight:bold;';if(K('italic'))s+='font-style:italic;';
  const u=K('underline');if(u&&u.getAttribute('type')&&u.getAttribute('type')!=='NONE')s+='text-decoration:underline;';if(K('strikeout')&&!/NONE/.test(K('strikeout').getAttribute('shape')||'NONE'))s+='text-decoration:line-through;';
  if(K('supscript'))s+='vertical-align:super;font-size:'+(h/75*0.65).toFixed(2)+'px;';if(K('subscript'))s+='vertical-align:sub;font-size:'+(h/75*0.65).toFixed(2)+'px;';
  const fr=K('fontRef');if(fr){const f=M.font[fr.getAttribute('hangul')];if(f)s+=`font-family:${HPV.fam(f)};`}
  const sp=K('spacing');if(sp&&+sp.getAttribute('hangul'))s+=`letter-spacing:${(+sp.getAttribute('hangul')/100).toFixed(3)}em;`;
  const ra=K('ratio');if(ra&&+ra.getAttribute('hangul')&&+ra.getAttribute('hangul')!==100)s+=`display:inline-block;transform:scaleX(${+ra.getAttribute('hangul')/100});transform-origin:left;`;
  const sh=c.getAttribute('shadeColor');if(sh&&sh!=='none'&&sh!=='#FFFFFF')s+=`background:${sh};`;return M.css[id]=s},
 mg(pp){/* 문단 여백: hp:switch가 있으면 case(한글 2018~ 단위) 값을 씀 */const ms=[...pp.getElementsByTagNameNS('*','margin')];const m=ms.find(x=>x.parentNode?.localName!=='default')||ms[0];const o={};for(const x of m?.children||[])o[x.localName]=+x.getAttribute('value')||0;return o},
 pcss(M,id){if(M.pcss[id]!=null)return M.pcss[id];const pp=M.pp[id];if(!pp)return M.pcss[id]='';const a=pp.getElementsByTagNameNS('*','align')[0]?.getAttribute('horizontal')||'JUSTIFY';
  const o=HPV.mg(pp),ls=[...pp.getElementsByTagNameNS('*','lineSpacing')].find(x=>x.parentNode?.localName!=='default')||pp.getElementsByTagNameNS('*','lineSpacing')[0];
  let s=`text-align:${{JUSTIFY:'justify',LEFT:'left',RIGHT:'right',CENTER:'center',DISTRIBUTE:'justify',DISTRIBUTE_SPACE:'justify'}[a]||'left'};`;
  const L=o.left||0,I=o.intent||0;s+=`padding-left:${HPV.px(L+(I<0?-I:0)).toFixed(1)}px;text-indent:${HPV.px(I).toFixed(1)}px;padding-right:${HPV.px(o.right).toFixed(1)}px;margin:${HPV.px(o.prev).toFixed(1)}px 0 ${HPV.px(o.next).toFixed(1)}px;`;
  if(ls&&(ls.getAttribute('type')||'PERCENT')==='PERCENT')s+=`line-height:${(+ls.getAttribute('value')||160)/100};`;return M.pcss[id]=s},
 img(M,id){const b=M.bin.find(x=>x.id===id);let data=b?.data,type=b?.media;if(!data){const h=M.url[id];data=h&&M.files?.[h];type=/\.png$/i.test(h||'')?'image/png':/\.bmp$/i.test(h||'')?'image/bmp':/\.gif$/i.test(h||'')?'image/gif':'image/jpeg'}if(!data)return'';const u=URL.createObjectURL(new Blob([data],{type}));M.urls.push(u);return u},
 bord(M,id){const b=M.bf[id];if(!b)return'';let s='';for(const[n,c]of[['leftBorder','left'],['rightBorder','right'],['topBorder','top'],['bottomBorder','bottom']]){const e=HPV.kid(b,n);const t=e?.getAttribute('type')||'NONE';if(t==='NONE'){s+=`border-${c}:0;`;continue}const w=parseFloat(e.getAttribute('width'))||0.12;s+=`border-${c}:${Math.max(1,w*3.78).toFixed(1)}px ${t==='DOUBLE_SLIM'||/DOUBLE/.test(t)?'double':/DOT|DASH/.test(t)?'dashed':'solid'} ${e.getAttribute('color')||'#000'};`}
  const wb=b.getElementsByTagNameNS('*','winBrush')[0],fc=wb?.getAttribute('faceColor');if(fc&&fc!=='none'&&!/^#?FFFFFF$/i.test(fc))s+=`background:${fc};`;return s},
 tbl(M,t){const W=HPV.px(HPV.kid(t,'sz')?.getAttribute('width')),im=HPV.kid(t,'inMargin');let h=`<table class="hpt" style="width:${W.toFixed(1)}px;${HPV.bord(M,t.getAttribute('borderFillIDRef'))}">`;
  for(const tr of HPV.kids(t,'tr')){h+='<tr>';for(const tc of HPV.kids(tr,'tc')){const sp=HPV.kid(tc,'cellSpan'),sz=HPV.kid(tc,'cellSz'),sl=HPV.kid(tc,'subList'),cm=tc.getAttribute('hasMargin')==='1'?HPV.kid(tc,'cellMargin'):im;const g=(e,a)=>HPV.px(e?.getAttribute(a)).toFixed(1);
   h+=`<td colspan="${sp?.getAttribute('colSpan')||1}" rowspan="${sp?.getAttribute('rowSpan')||1}" style="width:${g(sz,'width')}px;height:${g(sz,'height')}px;padding:${g(cm,'top')}px ${g(cm,'right')}px ${g(cm,'bottom')}px ${g(cm,'left')}px;vertical-align:${{CENTER:'middle',BOTTOM:'bottom'}[sl?.getAttribute('vertAlign')]||'top'};${HPV.bord(M,tc.getAttribute('borderFillIDRef'))}">${HPV.kids(sl,'p').map(p=>HPV.p(M,p)).join('')}</td>`}h+='</tr>'}return h+'</table>'},
 obj(M,e){const n=e.localName;if(n==='tbl')return HPV.tbl(M,e);
  if(n==='pic'){const s=HPV.kid(e,'curSz'),s2=HPV.kid(e,'sz');const w=+s?.getAttribute('width')||+s2?.getAttribute('width'),h=+s?.getAttribute('height')||+s2?.getAttribute('height');const im=e.getElementsByTagNameNS('*','img')[0];const u=im?HPV.img(M,im.getAttribute('binaryItemIDRef')):'';return u?`<img class="hpi" src="${u}" style="width:${HPV.px(w).toFixed(1)}px;height:${HPV.px(h).toFixed(1)}px" alt="">`:`<span class="hpi" style="display:inline-block;width:${HPV.px(w).toFixed(1)}px;height:${HPV.px(h).toFixed(1)}px;border:1px dashed #999"></span>`}
  if(n==='equation'){const q=M.eqSrc.get(e);if(q?.tex&&window.katex){try{return`<span class="hpe">${katex.renderToString(q.tex,{throwOnError:false})}</span>`}catch{}}return`<span class="hpe"><i>${esc(HPV.kid(e,'script')?.textContent||'')}</i></span>`}
  if(n==='rect'||n==='ellipse'||n==='container'){const dt=e.getElementsByTagNameNS('*','drawText')[0];return dt?`<span class="hpbox">${HPV.kids(HPV.kid(dt,'subList'),'p').map(p=>HPV.p(M,p)).join('')}</span>`:''}return''},
 t(M,t,st){let h='',mk=false;const flush=s=>{if(!s)return;const x=esc(s).replace(/ {2,}/g,m=>' '+'&nbsp;'.repeat(m.length-1));h+=mk?`<mark>${x}</mark>`:x};
  for(const n of t.childNodes){if(n.nodeType===3){flush(n.nodeValue);continue}if(n.nodeType!==1)continue;const l=n.localName;
   if(l==='markpenBegin')mk=true;else if(l==='markpenEnd')mk=false;else if(l==='tab')h+='<span class="hptab"></span>';else if(l==='lineBreak')h+='<br>';else if(l==='nbSpace')h+='&nbsp;';else if(l==='fwSpace')h+='　';else if(l==='hyphen')h+='-';else flush(n.textContent)}return h},
 p(M,p){let h='',any=false;for(const r of HPV.kids(p,'run')){const st=HPV.ccss(M,r.getAttribute('charPrIDRef'));let inner='';
   for(const e of r.children){const l=e.localName;if(l==='t'){inner+=HPV.t(M,e,st);if(e.textContent)any=true}else if(l==='secPr'||l==='ctrl'){}else{const o=HPV.obj(M,e);if(o){inner+=o;any=true}}}
   if(inner)h+=`<span style="${st}">${inner}</span>`}
  const fr=HPV.kids(p,'run')[0],st0=fr?HPV.ccss(M,fr.getAttribute('charPrIDRef')):'';
  return`<div class="hpp" style="${HPV.pcss(M,p.getAttribute('paraPrIDRef'))}${st0.match(/font-size:[^;]+;/)?.[0]||''}">${any?h:'&nbsp;'}</div>`},
 /* 문단 끝 [n점]을 표시해 두고, 화면 글꼴 때문에 점수만 다음 줄로 넘어가면 오른쪽 끝으로(한글 규칙과 같게) */
 pts(root){for(const d of root.querySelectorAll('.hpp')){const w=document.createTreeWalker(d,NodeFilter.SHOW_TEXT);let t,last=null;while(t=w.nextNode())if(t.nodeValue.trim())last=t;if(!last)continue;const m=/\[\d+(?:\.\d+)?점\]\s*$/.exec(last.nodeValue);if(!m)continue;const r=last.splitText(m.index);const sp=document.createElement('span');sp.className='xpts';r.parentNode.insertBefore(sp,r);sp.appendChild(r)}XM.ptsFix(root)},
 /* 한 문항(문단 묶음)만: 단 너비로 */
 frag(M,els,colW){return`<div class="hpv" style="width:${HPV.px(colW).toFixed(0)}px">${els.filter(e=>e&&e.localName==='p').map(p=>HPV.p(M,p)).join('')}</div>`},
 /* 전체: 쪽·단으로 나눠 배치(문단 높이 어림) */
 pages(M,sec,host){const g=(e,a,d)=>+(e?.getAttribute(a))||d;const sp=sec.getElementsByTagNameNS('*','secPr')[0],pg=sp&&sp.getElementsByTagNameNS('*','pagePr')[0],mg=pg&&HPV.kid(pg,'margin');
  const PW=g(pg,'width',59528),PH=g(pg,'height',84188),L=g(mg,'left',0),R=g(mg,'right',0),T=g(mg,'top',0)+g(mg,'header',0),B=g(mg,'bottom',0)+g(mg,'footer',0),CW=PW-L-R-g(mg,'gutter',0),CH=PH-T-B;
  const P=HPV.kids(sec,'p');let cols=1,gap=0;const blocks=P.map(p=>{const cp=p.getElementsByTagNameNS('*','colPr')[0];if(cp){cols=g(cp,'colCount',1);gap=g(cp,'sameGap',0)||g(sp,'spaceColumns',1134)}return{p,cols,gap}});
  const meas=document.createElement('div');meas.className='hpv';meas.style.cssText='position:absolute;visibility:hidden;left:-9999px;top:0';document.body.appendChild(meas);
  for(const b of blocks){const w=(CW-b.gap*(b.cols-1))/b.cols;meas.style.width=HPV.px(w)+'px';meas.innerHTML=HPV.p(M,b.p);const d=meas.firstChild,cs=getComputedStyle(d);b.h=d.offsetHeight+parseFloat(cs.marginTop)+parseFloat(cs.marginBottom);b.html=meas.innerHTML;b.w=w}meas.remove();
  const H=HPV.px(CH),pages=[];let page=null,y=0,band=null;
  const newPage=()=>{page={bands:[]};pages.push(page);y=0;band=null};const newBand=b=>{band={cols:b.cols,gap:b.gap,w:b.w,y,c:0,fill:Array(b.cols).fill(0),items:Array.from({length:b.cols},()=>[])};page.bands.push(band)};
  newPage();
  for(const b of blocks){if(!band||band.cols!==b.cols){if(band){y+=Math.max(...band.fill);}if(y>=H-4)newPage();newBand(b)}
   for(;;){const room=H-band.y-band.fill[band.c];if(b.h<=room||band.fill[band.c]===0&&band.y===0){band.items[band.c].push(b.html);band.fill[band.c]+=b.h;break}
    if(band.c<band.cols-1){band.c++;continue}newPage();newBand(b)}}
  host.innerHTML=pages.map((pg,i)=>`<div class="hpg" style="width:${HPV.px(PW).toFixed(0)}px;height:${HPV.px(PH).toFixed(0)}px;padding:${HPV.px(T).toFixed(0)}px ${HPV.px(R).toFixed(0)}px ${HPV.px(B).toFixed(0)}px ${HPV.px(L).toFixed(0)}px"><div class="hpgn">${i+1}쪽</div>${pg.bands.map(bd=>`<div class="hpband" style="top:${bd.y.toFixed(0)}px">${bd.items.map((it,c)=>`<div class="hpv hpcol" style="width:${HPV.px(bd.w).toFixed(0)}px;${c?`margin-left:${HPV.px(bd.gap).toFixed(0)}px;border-left:1px solid #999;padding-left:0`:''}">${it.join('')}</div>`).join('')}</div>`).join('')}</div>`).join('');return pages.length}
};
const XT=[['simple','단순 선다형'],['box','<보기> ㄱㄴㄷ 합답형'],['dialog','대화형'],['data','자료(그림·표) 해석형'],['exp','탐구 과정형'],['blank','(가)(나) 빈칸 짝짓기'],['sa','서술형']];
const XASK={simple:'',box:'이에 대한 설명으로 옳은 것만을 <보기>에서 있는 대로 고른 것은?',dialog:'제시한 내용에 대해 옳게 말한 학생만을 있는 대로 고른 것은?',data:'이에 대한 설명으로 옳은 것은?',exp:'이에 대한 설명으로 옳은 것만을 <보기>에서 있는 대로 고른 것은?',blank:'(가)와 (나)에 들어갈 말로 옳은 것은?'};
const XLAB='ㄱㄴㄷㄹㅁㅂ';
let XC=null,XTAB='design',XSEL='',XPW='',XFORM=null,XIMG={},XFOC=null,XRNG=null,xsT=0,XWARN=[];
const XM={
 /* ---------- 공통 ---------- */
 examName(X){const I=X?.info||{};return`${I.year||''}학년도 ${I.sem||''}학기 ${I.round||1}차 정기시험${I.subj?' · '+I.subj:''}${I.grade?' '+I.grade+'학년':''}`.trim()},
 fmt:v=>{v=Math.round((+v||0)*10)/10;return String(v)},
 /* v32: 표 글 정리 — 2차원 배열, 마크다운 표(| a | b |, |---|), | 구분, 탭 구분을 모두 탭 표로 */
 tblNorm(v){if(v==null)return'';if(Array.isArray(v))return v.filter(r=>r!=null).map(r=>(Array.isArray(r)?r:[r]).map(c=>String(c??'').replace(/[\t\n]+/g,' ').trim()).join('\t')).join('\n');
  let L=String(v).replace(/\r/g,'').split('\n').map(l=>l.trim()).filter(Boolean);if(L.some(l=>l.includes('\t')))return L.join('\n');
  L=L.filter(l=>!/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(l));if(L.some(l=>l.includes('|')))return L.map(l=>l.replace(/^\|/,'').replace(/\|$/,'').split('|').map(c=>c.trim()).join('\t')).join('\n');return L.join('\n')},
 /* 발문 안의 마크다운 표를 떼어 냄 → {stem, tbl} */
 tblFromStem(stem){const L=String(stem||'').split('\n');let a=-1,b=-1;for(let i=0;i<L.length;i++){if(/^\s*\|.*\|\s*$/.test(L[i])){if(a<0)a=i;b=i}else if(a>=0)break}if(a<0||b-a<1)return null;return{stem:[...L.slice(0,a),...L.slice(b+1)].join('\n').replace(/\n{3,}/g,'\n\n').trim(),tbl:XM.tblNorm(L.slice(a,b+1).join('\n'))}},
 tsv:s=>String(s||'').replace(/\r/g,'').split('\n').filter(l=>l.trim()).map(l=>l.split('\t')),
 tokens(s){s=String(s??'');const o=[];const re=/⟦([mcurfp]):([^⟧]*)⟧/g;let m,p=0;while((m=re.exec(s))){if(m.index>p)o.push({k:'s',t:s.slice(p,m.index)});o.push({k:m[1],t:m[2]});p=re.lastIndex}if(p<s.length)o.push({k:'s',t:s.slice(p)});return o},
 plain(s){return XM.tokens(s).map(g=>g.k==='s'||g.k==='u'?g.t:g.k==='r'?g.t.split('|')[0]:g.k==='f'?XM.ftx(g.t):g.k==='p'?'':g.k==='c'?g.t:'[식]').join('')},
 /* v44: 글자 모양 ⟦f:모양|글⟧ (b 진하게 i 기울임 u 밑줄 s 취소선 h 형광펜 ^ 위첨자 _ 아래첨자), 문단 모양 ⟦p:왼쪽여백,첫줄⟧ (글자 크기 배수, 첫줄 −는 내어쓰기) */
 FL:'biush^_',ftx:t=>{const i=t.indexOf('|');return i<0?t:t.slice(i+1)},ffl:t=>{const i=t.indexOf('|');return i<0?'':t.slice(0,i)},fnorm:f=>[...new Set(String(f||''))].filter(c=>XM.FL.includes(c)).sort((a,b)=>XM.FL.indexOf(a)-XM.FL.indexOf(b)).join(''),
 pind(s){s=String(s??'');const m=/⟦p:([^⟧]*)⟧/.exec(s),a=m?m[1].split(','):[],n=k=>+a[k]||0;return{L:n(0),F:n(1),R:n(2),A:/^[jlcr]$/.test(a[3]||'')?a[3]:'',s:s.replace(/⟦p:[^⟧]*⟧/g,'')}},
 /* v44.5: 문단 모양 표기 ⟦p:왼쪽,첫줄[,오른쪽[,정렬]]⟧ (글자 크기 배수, 정렬 j·l·c·r = 양쪽·왼쪽·가운데·오른쪽) */
 pstr(v){const L=+v.L||0,F=+v.F||0,R=+v.R||0,A=v.A||'';return!L&&!F&&!R&&!A?'':A?`${L},${F},${R},${A}`:R?`${L},${F},${R}`:`${L},${F}`},
 AL:{j:'justify',l:'left',c:'center',r:'right'},
 indSty(ind){const v=XM.pind(`⟦p:${ind}⟧`);return` style="--il:${v.L}em;--if:${v.F}em;--ir:${v.R}em${v.A?';text-align:'+XM.AL[v.A]:''}"`},
 fspan(f,t){return`<span class="xfm" data-f="${esc(f)}">${esc(t)}</span>`},
 chip(g){const t=`⟦${g.k}:${g.t}⟧`;let h;
  if(g.k==='m'){try{h=window.katex?katex.renderToString(g.t,{throwOnError:false}):esc(g.t)}catch{h=esc(g.t)}}
  else if(g.k==='c')h=chemHtml(g.t);else if(g.k==='u')h=`<u>${esc(g.t)}</u>`;else if(g.k==='f')h=XM.fspan(XM.ffl(g.t),XM.ftx(g.t));else if(g.k==='p')h='';else if(g.k==='r'){const[b,r]=g.t.split('|');h=`<ruby>${esc(b)}<rt>${esc(r||'')}</rt></ruby>`}
  return{t,h}},
 rHtml(s){return XM.tokens(s).map(g=>g.k==='s'?esc(g.t).replace(/\n/g,'<br>'):`<span class="xk${g.k}">${XM.chip(g).h}</span>`).join('')},
 rEdit(s){return XM.tokens(s).map(g=>{if(g.k==='s')return esc(g.t).replace(/\n/g,'<br>');if(g.k==='f')return XM.fspan(XM.fnorm(XM.ffl(g.t)),XM.ftx(g.t));if(g.k==='p')return`<span class="xc xkp" contenteditable="false" data-t="${esc('⟦p:'+g.t+'⟧')}" title="문단 모양(여백·들여쓰기)">↹</span>`;const c=XM.chip(g);return`<span class="xc xk${g.k}" contenteditable="false" data-t="${esc(c.t)}" title="누르면 고칩니다">${c.h}</span>`}).join('')},
 /* 편집 칸 → 글(특수 조각·글자 모양 포함). 브라우저가 스스로 만든 <b>·style 글자도 모양으로 읽음 */
 fOf(c,f){if(c.dataset&&c.dataset.f!=null)return XM.fnorm(c.dataset.f);const T=c.tagName,st=c.style||{};let a=f;
  if(/^(B|STRONG)$/.test(T)||+st.fontWeight>=600||st.fontWeight==='bold')a+='b';if(/^(I|EM)$/.test(T)||st.fontStyle==='italic')a+='i';if(T==='U'||/underline/.test(st.textDecoration||st.textDecorationLine||''))a+='u';if(/^(S|STRIKE|DEL)$/.test(T)||/line-through/.test(st.textDecoration||st.textDecorationLine||''))a+='s';if(T==='SUP'||st.verticalAlign==='super')a+='^';if(T==='SUB'||st.verticalAlign==='sub')a+='_';if(T==='MARK')a+='h';return XM.fnorm(a)},
 ser(el){const S=[];const last=()=>{const x=S[S.length-1];return x?x.t.slice(-1):''};
  const put=(f,t)=>{if(!t)return;t.split(/(\n)/).forEach(u=>{if(!u)return;if(u==='\n'){S.push({r:1,t:'\n'});return}const x=S[S.length-1];if(x&&!x.r&&x.f===f)x.t+=u;else S.push({f,t:u})})};
  const w=(n,f)=>{for(const c of n.childNodes){if(c.nodeType===3)put(f,c.nodeValue.replace(/\u00a0/g,' ').replace(/\u200b/g,''));else if(c.nodeType===1){if(c.dataset?.t){S.push({r:1,t:c.dataset.t});continue}if(c.tagName==='BR'){S.push({r:1,t:'\n'});continue}const blk=/^(DIV|P)$/.test(c.tagName);if(blk&&S.length&&last()!=='\n')S.push({r:1,t:'\n'});w(c,XM.fOf(c,f));}}};w(el,'');
  return S.map(x=>x.r||!x.f?x.t:`⟦f:${x.f}|${x.t.replace(/[⟦⟧]/g,'')}⟧`).join('').replace(/\n+$/,'')},
 stdCodes(it,br){return(it.std||[]).map(id=>STDL.list.find(s=>s.id===id)).filter(Boolean).map(s=>s.code?(br&&!/^\s*\[/.test(s.code)?`[${s.code.trim()}]`:s.code):s.text.slice(0,20)).join(', ')},
 it:id=>XC?.items.find(i=>i.id===id),
 /* v25: 출제 교사 — 검토 교사가 아닌 사람. 한 명뿐이면 모든 문항에 저절로, 여럿이면 문항마다 고를 수 있고 안 고르면 첫 출제자 */
 authors(){return(XC?.members||[]).filter(m=>m.role!=='검토'&&String(m.name||'').trim())},
 byDef(){const A=XM.authors();return(A.find(m=>m.role==='출제')||A[0])?.name||''},
 /* v22: 아직 아무것도 안 쓴 칸(설계로 만든 빈 문항) */
 isBlank(it){const T=x=>String(x??'').trim();if(!it)return false;if((it.imgs||[]).length||T(it.stem)||T(it.ask)||T(it.tbl))return false;if(it.kind==='sa')return!(it.subs||[]).some(s=>T(s.t)||T(s.ans)||T(s.crit));return!(it.box||[]).some(b=>T(b.t))&&!(it.dia||[]).some(d=>T(d.t))&&!(it.ch||[]).some(c=>T(c))&&!T(it.exp)},
 defType(){return XC?.opt?.defType||(/수학|영어|국어|english|math/i.test(XC?.info?.subj||'')?'simple':'box')},
 newItem(kind,type){return{id:uid(),kind,type:type||(kind==='sa'?'sa':XM.defType()),stem:'',imgs:[],tbl:'',ask:'',askPos:'before',uline:true,boxT:'보기',box:kind==='mc'?[{t:'',ok:false},{t:'',ok:false},{t:'',ok:false}]:[],dia:[{who:'A',t:'',ok:false},{who:'B',t:'',ok:false},{who:'C',t:'',ok:false}],expT:'실험 과정',exp:'',
  chMode:'auto',ch:['','','','',''],combo:null,comboK:0,blanks:['(가)','(나)'],chb:[['',''],['',''],['',''],['',''],['','']],ans:0,pts:0,diff:'중',std:[],area:'',by:'',subs:kind==='sa'?[{t:'',pts:0,lines:3,ans:'',crit:''}]:[],lines:3}},
 /* ---------- 합답형 조합 ---------- */
 COMBO3:[[[0],[1],[2],[0,1],[0,2]],[[0],[1],[0,2],[1,2],[0,1,2]],[[0],[2],[0,1],[1,2],[0,1,2]],[[1],[2],[0,1],[0,2],[1,2]],[[0],[1],[2],[0,2],[1,2]],[[0],[1],[2],[0,1],[1,2]],[[0],[1],[0,1],[1,2],[0,1,2]],[[1],[0,1],[0,2],[1,2],[0,1,2]]],
 COMBO4:[[[0,1],[0,2],[1,3],[0,1,2],[1,2,3]],[[0,2],[1,3],[0,1,2],[0,2,3],[1,2,3]],[[0,1],[1,2],[2,3],[0,1,3],[0,2,3]],[[0],[0,1],[1,3],[0,2,3],[1,2,3]],[[0,3],[1,2],[0,1,3],[0,2,3],[0,1,2,3]]],
 sameSet:(a,b)=>a.length===b.length&&a.every((v,k)=>v===b[k]),
 combos(n,ans){const base=n===4?XM.COMBO4:XM.COMBO3;const o=[];
  for(const c of base){if(c.some(x=>x.some(v=>v>=n)))continue;if(c.some(x=>XM.sameSet(x,ans)))o.push(c);else{/* 같은 크기 조합 하나를 정답으로 바꿔 넣음 */const k=c.findIndex(x=>x.length===ans.length);if(k>=0){const d=c.map((x,j)=>j===k?ans:x).sort((a,b)=>a.length-b.length||a.join().localeCompare(b.join()));if(new Set(d.map(x=>x.join())).size===5)o.push(d)}}}
  const seen=new Set();return o.filter(c=>{const k=c.map(x=>x.join('.')).join('|');if(seen.has(k))return false;seen.add(k);return true})},
 okSet(it){const L=it.type==='dialog'?it.dia:it.box;return(L||[]).map((x,k)=>x.ok?k:-1).filter(k=>k>=0)},
 labels(it){return it.type==='dialog'?(it.dia||[]).map(d=>d.who||'?'):(it.box||[]).map((_,k)=>XLAB[k])},
 isCombo(it){return it.type==='dialog'||((it.type==='box'||it.type==='exp'||it.type==='data')&&(it.box||[]).some(b=>String(b.t).trim()))},
 autoCombo(it){if(!XM.isCombo(it)||it.chMode==='manual')return;const n=(it.type==='dialog'?it.dia:it.box).length,a=XM.okSet(it);if(!a.length||n<2||n>4){it.combo=null;it.ans=0;return}
  const C=XM.combos(n,a);if(!C.length){it.combo=null;return}const c=C[(it.comboK||0)%C.length];it.combo=c;it.ans=c.findIndex(x=>XM.sameSet(x,a))+1},
 choiceList(it){if(XM.isCombo(it)&&it.chMode!=='manual'&&it.combo){const L=XM.labels(it);return it.combo.map(x=>x.map(v=>L[v]).join(', '))}
  if(it.type==='blank')return(it.chb||[]).map(r=>r.join(' / '));if(XM.chNum(it))return['','','','',''];return(it.ch||[]).slice(0,5).map(c=>/^\s*-\s*[\d.]+(\s*\/\s*[\d.]+)?\s*$/.test(c)?String(c).trim().replace(/^-\s*/,'−'):c).concat(['','','','','']).slice(0,5)},
 /* 물음 칸이 비었는데 발문 마지막 줄이 '…은?'처럼 물음이면 그 줄을 물음으로 쓴다(기본 물음이 한 번 더 붙지 않게) */
 qLast(it){if(it.kind!=='mc'||String(it.ask||'').trim())return null;const L=String(it.stem||'').trim().split('\n');const l=L[L.length-1];return l&&/[?？]\s*$/.test(XM.plain(l))?l:null},
 GRPRE:/^\[\s*\d+\s*[~∼～-]\s*\d+\s*\][^\n]*/,
 /* 묶음 지문 머리글: '이 지문으로 n문항'을 고르면 [15~16] …을 번호에 맞춰 만들고, 발문 첫 줄에 직접 [15~16]을 쓴 경우도 머리글로 본다 */
 grpHead(it,no){if(it.kind!=='mc')return'';const n=+it.grpN||0;if(n>=2)return`[${no}~${no+n-1}] 다음 글을 읽고, 물음에 답하시오.`;const m=XM.GRPRE.exec(String(it.stem||'').trim());return m?m[0].trim():''},
 stemBody(it){let s=String(it.stem||'').trim();if(!(+it.grpN>=2)&&XM.GRPRE.test(s))s=s.replace(XM.GRPRE,'').replace(/^\s*\n/,'');return XM.qLast(it)!=null?s.split('\n').slice(0,-1).join('\n').trim():s},
 askFirstOn(){const v=XC?.opt?.askFirst;return v==null?/영어|english/i.test(XC?.info?.subj||''):!!v},
 /* 영어 시험처럼 '번호. 물음 [배점]'을 먼저 쓰고 지문을 아래에 (묶음 지문은 머리글·지문 뒤에 물음) */
 askFirst(it){return it.kind==='mc'&&XM.askFirstOn()&&!!XM.stemBody(it)&&!XM.grpHead(it,XM.no(it))},
 chNum(it){return it.kind==='mc'&&it.type!=='blank'&&!XM.isCombo(it)&&(!!it.chNum||(it.ch||[]).slice(0,5).every((c,k)=>String(c).trim()==='①②③④⑤'[k]))},
 askText(it){let a=String(it.ask||XM.qLast(it)||XM.askDef(it)||'').trim();if(it.uline!==false&&!/⟦u:/.test(a))a=a.replace(/(옳지 않은|않은|않는|아닌|틀린|없는)(?=\s*(것|설명|학생|말|문장|낱말|단어|부분|곳|사람|선지))/,'⟦u:$1⟧');return a},
 askDef(it){return it.type==='data'&&(it.box||[]).some(b=>String(b.t).trim())?XASK.box:(XASK[it.type]||'')},
 diaT(it){return it.diaT!==undefined?it.diaT:(it.boxT&&it.boxT!=='보기'?it.boxT:'')},
 boxes(it){const o=[];if(it.type==='exp'&&String(it.exp||'').trim())o.push({title:it.expT||'실험 과정',lines:String(it.exp).split('\n'),marks:[],pre:true});
  if(it.type==='dialog'){const D=(it.dia||[]).filter(d=>String(d.t).trim());if(D.length)o.push({title:XM.diaT(it),lines:D.map(d=>`${d.who}: ${d.t}`),marks:D.map(d=>!!d.ok),pre:false})}
  else if((it.type==='box'||it.type==='exp'||it.type==='data')&&(it.box||[]).some(b=>String(b.t).trim())){const B=it.box;o.push({title:it.boxT||'보기',lines:B.map((b,k)=>`${XLAB[k]}. ${b.t}`),marks:B.map(b=>!!b.ok),pre:false})}
  return o},
 boxLines(it){return XM.boxes(it).find(b=>!b.pre)||null},
 /* v44.4: 그림 자리 — 문항 안에서 고를 수 있는 곳(시험지 순서대로) */
 imgSlots(it){const S=[],mc=it.kind==='mc',n=String(it.stem||'').split('\n').length,w=mc?'발문':'자료';for(let k=1;k<n;k++)S.push(['L'+k,`${w} ${['첫째','둘째','셋째','넷째','다섯째','여섯째','일곱째','여덟째','아홉째','열째'][k-1]||k+'번째'} 줄 뒤`]);S.push(['',w+' 뒤']);
  if(mc){const bx=['box','exp','data','dialog'].includes(it.type),a=['ask','물음 뒤'],b=['box',it.type==='dialog'?'대화 상자 뒤':'<보기> 뒤'];if(XM.askFirst(it))S.unshift(a);else if(bx){if(it.askPos==='after')S.push(b,a);else S.push(a,b)}else S.push(a);if(bx&&XM.askFirst(it))S.push(b);S.push(['end','선지 뒤'])}
  else S.push(['end','소문항 뒤']);return S},
 imgAt(it,stem){let a=it.imgAt||'';if(!XM.imgSlots(it).some(s=>s[0]===a))a='';if(a[0]==='L'&&stem!=null&&+a.slice(1)>=String(stem).split('\n').length)a='';return a},
 imgMove(id,d){const it=XM.it(id),S=XM.imgSlots(it),i=S.findIndex(s=>s[0]===XM.imgAt(it)),j=Math.max(0,Math.min(S.length-1,i+d));if(j!==i)XM.setv(id,'imgAt',S[j][0],true)},
 imgCtl(it,doc){const S=XM.imgSlots(it),a=XM.imgAt(it),i=S.findIndex(s=>s[0]===a),id=it.id,b=(t,f,ti,on)=>`<button class="${on?'on':''}" onmousedown="event.preventDefault()" onclick="${f}" title="${ti}">${t}</button>`;
  const pos=doc?`<span class="xseg">${b('▲',`XM.imgMove('${id}',-1)`,'그림을 앞 자리로',0)}<span class="ximl">📍 ${esc(S[i][1])}</span>${b('▼',`XM.imgMove('${id}',1)`,'그림을 뒤 자리로',0)}</span>`
   :`<label>자리 <select onchange="XM.setv('${id}','imgAt',this.value,true)">${S.map(s=>`<option value="${s[0]}"${s[0]===a?' selected':''}>${esc(s[1])}</option>`).join('')}</select></label>`;
  return`<span class="ximc">${pos} <span class="xseg" title="그림 정렬">${[['','양식대로'],['L','왼쪽'],['C','가운데'],['R','오른쪽']].map(([v,n])=>b(n,`XM.setv('${id}','imgAl','${v}',true)`,'그림 정렬: '+n,(it.imgAl||'')===v)).join('')}</span></span>`},
 imgGet(m){const c=XIMG[m.id];if(!c||!c.data)return null;return{data:c.data,type:m.type,w:m.w,h:m.h,pct:m.pct,cap:m.cap}},
 /* ---------- 저장 ---------- */
 save(now){if(!XC)return;clearTimeout(xsT);const f=async()=>{try{await xtx('k','readwrite',s=>{s.put(clone(XC),'X:'+XC.id)});const w=WS.list.find(x=>x.id===XC.id);if(w){w.upd=Date.now();Object.assign(w,{year:XC.info.year,sem:XC.info.sem,round:XC.info.round,subj:XC.info.subj,grade:XC.info.grade});wsSaveIdx().catch(()=>{})}const sv=$('#xsave');if(sv)sv.textContent='저장됨 '+new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}catch(e){const sv=$('#xsave');if(sv)sv.textContent='⚠ 저장 안 됨';await appAlert('⚠ 자동 저장에 실패했습니다: '+e.message+'\n💾 시험 백업 저장으로 파일을 남겨 두세요.')}};if(now)return f();xsT=setTimeout(f,500)},
 async enter(w,isNew){XC=(await xtx('k','readonly',s=>s.get('X:'+w.id)))||null;
  if(!XC){XC={ver:1,id:w.id,info:{year:w.year||new Date().getFullYear(),sem:w.sem||1,round:w.round||1,grade:w.grade||'',subj:w.subj||'',date:'',period:'',code:'',time:'',pages:''},dz:{mcN:20,mcPts:70,saN:4,saPts:30,...(XM._ndz||{}),w:{하:1,중:1.25,상:1.5}},members:[],items:[],form:null,opt:{stdStu:false}};XM._ndz=null;
   /* v25: 지난 시험의 출제·검토 교사 명단 / v28: 학교 시험지 양식(F:id 파일과 칸 지정)도 가장 최근 시험에서 그대로 불러옴 */
   try{const L=WS.list.filter(x=>x.kind==='exam'&&x.id!==w.id).sort((a,b)=>(b.upd||0)-(a.upd||0));let gm=0,gf=0;for(const o of L){if(gm&&gf)break;const P=await xtx('k','readonly',s=>s.get('X:'+o.id));if(!P)continue;if(!gm&&P.members?.length){XC.members=P.members.map(m=>({...m,id:uid()}));gm=1}
    if(!gf&&P.form){const fb=await xtx('k','readonly',s=>s.get('F:'+o.id));if(fb){await xtx('k','readwrite',s=>{s.put(fb,'F:'+w.id)});XC.form={...JSON.parse(JSON.stringify(P.form)),at:Date.now(),from:XM.examName(P)};gf=1}}}}catch{}await XM.save(true)}
  XIMG={};const ids=XC.items.flatMap(i=>(i.imgs||[]).map(m=>m.id));for(const id of ids){const b=await xtx('img','readonly',s=>s.get(id));if(b)XIMG[id]={blob:b,url:URL.createObjectURL(b),data:new Uint8Array(await b.arrayBuffer())}}
  XFORM=null;XTAB='items';XSEL=XC.items[0]?.id||'';WSCUR=null;WS.last=w.id;wsSaveIdx().catch(()=>{});
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());$('#home').hidden=true;document.body.classList.remove('home');document.body.classList.add('xmode');$('#exam').hidden=false;document.title=XM.examName(XC)+' — 통합 평가 도우미';XM.render();
  if(isNew){/* v28: 새 시험은 설계 팝업 없이 — 첫 화면에서 정한 수만큼 빈 문항·배점 나누기 후 1번 문항으로 */const a=XM.fill(1);if(a&&XC.items.some(i=>i.kind==='mc')&&XC.items.filter(i=>i.kind==='mc').every(i=>!(+i.pts>0))){XM._q=1;try{XM.distribute()}finally{XM._q=0}}
   {const S=XC.items.filter(i=>i.kind==='sa'),T=+XC.dz.saPts||0;if(S.length&&T>0&&S.every(i=>!(+i.pts>0))){const e=Math.floor(T/S.length*2)/2;S.forEach((i,k)=>i.pts=k<S.length-1?e:Math.round((T-e*(S.length-1))*10)/10);XM.save();XM.body()}}XSEL=XC.items[0]?.id||'';XM.body();XM.foc();msg(`빈 문항 ${a}개를 만들고 배점을 나눴습니다${XC.form?' · 지난 시험 양식을 불러왔습니다':''}. 1번부터 채우거나 오른쪽 AI에게 맡기세요.`)}
  else if(!XC.items.length)setTimeout(()=>XM.des(),60)},
 async leave(){if(!XC)return;await XM.save(true);for(const c of Object.values(XIMG))if(c.url)URL.revokeObjectURL(c.url);XC=null;XFORM=null;$('#exam').hidden=true;document.body.classList.remove('xmode')},
 async del(id){const X=await xtx('k','readonly',s=>s.get('X:'+id)).catch(()=>null);const ids=(X?.items||[]).flatMap(i=>(i.imgs||[]).map(m=>m.id));await xtx('k','readwrite',s=>{s.delete('X:'+id);s.delete('F:'+id)});if(ids.length){const oth=(await xtx('k','readonly',s=>s.getAll())).filter(o=>o&&Array.isArray(o.items));const keep=new Set(oth.flatMap(o=>o.items.flatMap(i=>(i.imgs||[]).map(m=>m.id))));await xtx('img','readwrite',s=>{for(const k of ids)if(!keep.has(k))s.delete(k)})}},
 async syncInfo(w){const X=await xtx('k','readonly',s=>s.get('X:'+w.id));if(!X)return;Object.assign(X.info,{year:w.year,sem:w.sem,round:w.round,subj:w.subj,grade:w.grade});await xtx('k','readwrite',s=>{s.put(X,'X:'+w.id)})},
 async stat(id){try{const X=await xtx('k','readonly',s=>s.get('X:'+id));if(!X)return'비어 있음';const mc=X.items.filter(i=>i.kind==='mc').length,sa=X.items.filter(i=>i.kind==='sa').length;return`객관식 ${mc} · 서술형 ${sa}${X.form?' · 양식 있음':''}`}catch{return''}},
 /* ---------- 화면 ---------- */
 render(){if(!XC)return;const tab=(k,n)=>`<button class="xtab${XTAB===k?' on':''}" onclick="XM.tab('${k}')">${n}</button>`;
  $('#exam').innerHTML=`<header class="xtop"><button class="btn ghost sm" onclick="homeOpen()">🏠 평가 목록</button><h1>${esc(XM.examName(XC))}</h1><span class="xsv" id="xsave"></span><span class="xsp"></span>
   <nav><button class="xtab" onclick="XM.des()" title="시험 정보·문항 수·배점(한 번 정하면 됨)">⚙ 시험 설계</button>${tab('items','✏ 문항')}${tab('export','📄 양식·내보내기')}<button class="xtab" onclick="XM.grade()" title="시험 뒤 학생 서술형 답안지를 올려 채점(이 시험의 서술형 문항·모범답안·채점기준을 그대로 씀)">📝 서술형 채점</button></nav><span class="xsp"></span>
   <details class="menu"><summary class="btn ghost sm">⋯ 관리 ▾</summary><div><button onclick="XM.backup()">💾 시험 백업 저장 <small>문항·그림·양식 파일(.json, 암호 제외)</small></button><button onclick="$('#xbkf').click()">📂 시험 백업 불러오기 <small>지금 시험을 백업 내용으로 바꿈</small></button><button onclick="$('#xrvf').click()">📥 검토 의견 불러오기 <small>평가 관리자가 보낸 검토의견 .json</small></button></div></details></header>
   <div class="xmain${XTAB==='items'&&XA.open?' chat':''}"><div id="xbody"></div>${XTAB==='items'?XA.html():''}</div>`;XM.body();XA.draw()},
 /* v21: 시험 설계는 팝업(한 번 정하면 다시 볼 일이 적음) */
 des(){let d=$('#xdesd');if(!d){d=document.createElement('dialog');d.id='xdesd';d.style.width='min(1150px,96vw)';d.innerHTML=`<div class="f" style="align-items:center"><h3 style="margin:0">⚙ 시험 설계</h3><small class="hint">시험 정보·고사 방식·배점·출제 교사. 한 번 정하면 됩니다.</small><span class="xsp"></span><button class="btn ghost sm" onclick="$('#xdesd').close()">✕</button></div><div id="xdesb" style="max-height:72vh;overflow:auto;margin-top:8px"></div><div class="f" style="margin-top:10px;align-items:center"><span class="xsp"></span><button class="btn vio" onclick="XM.desGo()">설계대로 빈 문항 만들고 시작</button><button class="btn" onclick="$('#xdesd').close()">확인</button></div>`;document.body.appendChild(d);d.addEventListener('close',()=>{if(XC)XM.body()})}
  $('#xdesb').innerHTML=XM.designHtml();if(!d.open)d.showModal()},
 desGo(){const a=XM.fill(1);if(a&&XC.items.filter(i=>i.kind==='mc').every(i=>!(+i.pts>0)))XM.distribute();$('#xdesd').close();msg(a?`빈 문항 ${a}개를 만들었습니다. 왼쪽에서 고르고 채우거나, 오른쪽 AI에게 맡기세요.`:'이미 설계한 수만큼 문항이 있습니다.');XM.foc()},
 foc(){setTimeout(()=>{const d=$('#xdoc'),end=XM._focEnd;XM._focEnd=0;if(d){d.focus();XFOC=d;const E=[...d.children].filter(x=>!x.classList.contains('xfix'));const b=end?E[E.length-1]:E[0];if(b)XM.caretIn(b,end?1e9:0);return}const e=document.querySelector('.xed [contenteditable="true"]');if(e)e.focus()},60)},
 go(d){const L=XC.items,k=L.findIndex(i=>i.id===XSEL)+d;if(k<0||k>=L.length)return;XSEL=L[k].id;XM.body();XM.foc()},
 tab(k){XTAB=k;XM.render()},
 body(){if(XTAB==='design')XTAB='items';const dd=$('#xdesd');if(dd?.open)$('#xdesb').innerHTML=XM.designHtml();const b=$('#xbody');if(!b)return;{const ae=document.activeElement;if(ae&&b.contains(ae)&&!XM._bl){XM._bl=1;try{ae.blur()}finally{XM._bl=0}}}if(XTAB==='items')b.innerHTML=XM.itemsHtml();else b.innerHTML=XM.exportHtml();if(XTAB==='items'){XM.docInit();XM.pv()}},
 /* ① 설계 */
 designHtml(){const I=XC.info,D=XC.dz,MC=XC.items.filter(i=>i.kind==='mc'),SA=XC.items.filter(i=>i.kind==='sa');
  const inp=(k,ph,w=90,t='text')=>`<input type="${t}" value="${esc(I[k]??'')}" placeholder="${ph}" style="width:${w}px" onchange="XM.setInfo('${k}',this.value)">`;
  const sumMc=MC.reduce((a,i)=>a+(+i.pts||0),0),sumSa=SA.reduce((a,i)=>a+XM.saPts(i),0);const tot=(+D.mcPts||0)+(+D.saPts||0);
  const ansC=[0,0,0,0,0];MC.forEach(i=>{if(i.ans>=1&&i.ans<=5)ansC[i.ans-1]++});let run=1,maxRun=1;for(let k=1;k<MC.length;k++){if(MC[k].ans&&MC[k].ans===MC[k-1].ans){run++;maxRun=Math.max(maxRun,run)}else run=1}
  const W=[];if(Math.abs(tot-100)>1e-9)W.push(`객관식·서술형 점수 합이 ${XM.fmt(tot)}점입니다(100점이 아님).`);if(MC.length!==+D.mcN)W.push(`객관식 문항이 ${MC.length}개입니다(설계 ${D.mcN}개).`);if(SA.length!==+D.saN)W.push(`서술형 문항이 ${SA.length}개입니다(설계 ${D.saN}개).`);
  if(MC.length&&Math.abs(sumMc-D.mcPts)>1e-9)W.push(`객관식 배점 합 ${XM.fmt(sumMc)}점 ≠ ${D.mcPts}점`);if(SA.length&&Math.abs(sumSa-D.saPts)>1e-9)W.push(`서술형 배점 합 ${XM.fmt(sumSa)}점 ≠ ${D.saPts}점`);
  const noAns=MC.filter(i=>!(i.ans>=1)).length;if(noAns)W.push(`정답이 없는 객관식 ${noAns}문항`);if(maxRun>=3)W.push(`같은 정답 번호가 ${maxRun}번 연속됩니다.`);
  const mem=XC.members.map((m,k)=>`<div class="f"><input value="${esc(m.name)}" placeholder="이름" style="width:120px" onchange="XM.mem(${k},'name',this.value)"><select onchange="XM.mem(${k},'role',this.value)">${['총괄','출제','검토'].map(r=>`<option${m.role===r?' selected':''}>${r}</option>`).join('')}</select><button class="btn ghost sm" onclick="XM.memDel(${k})">✕</button></div>`).join('');
  return`<div class="xgrid"><section class="xcard"><h3>시험 정보 <small>양식 머리(시험 정보 표·유의사항·꼬리말)에 들어갑니다</small></h3>
   <div class="f">${inp('year','학년도',80,'number')}학년도 <select onchange="XM.setInfo('sem',this.value)">${[1,2].map(s=>`<option${+I.sem===s?' selected':''}>${s}</option>`).join('')}</select>학기 <select onchange="XM.setInfo('round',this.value)">${[1,2].map(s=>`<option${+I.round===s?' selected':''}>${s}</option>`).join('')}</select>차 정기시험</div>
   <div class="f">과목 ${inp('subj','예: 통합과학',140)} 학년 ${inp('grade','1',50)} 과목코드 ${inp('code','00',60)}</div>
   <div class="f">시험일 ${inp('date','',150,'date')} ${inp('period','교시',50)}교시 · 문제지 ${inp('pages','면 수',50)}면 <small class="hint">면 수는 한글에서 열어 본 뒤 넣으세요</small></div></section>
  <section class="xcard"><h3>고사 방식 <small>객관식과 서술형의 문항 수·점수</small></h3>
   <table class="xtb"><tr><th></th><th>문항 수</th><th>점수</th><th>지금 배점 합</th></tr>
   <tr><td>객관식</td><td><input type="number" min="0" value="${D.mcN}" style="width:70px" onchange="XM.setDz('mcN',this.value)"></td><td><input type="number" step="0.1" min="0" value="${D.mcPts}" style="width:80px" onchange="XM.setDz('mcPts',this.value)"></td><td>${XM.fmt(sumMc)}점 (${MC.length}문항)</td></tr>
   <tr><td>서술형</td><td><input type="number" min="0" value="${D.saN}" style="width:70px" onchange="XM.setDz('saN',this.value)"></td><td><input type="number" step="0.1" min="0" value="${D.saPts}" style="width:80px" onchange="XM.setDz('saPts',this.value)"></td><td>${XM.fmt(sumSa)}점 (${SA.length}문항)</td></tr>
   <tr><td><b>합계</b></td><td>${(+D.mcN)+(+D.saN)}</td><td><b class="${Math.abs(tot-100)>1e-9?'xbad':''}">${XM.fmt(tot)}점</b></td><td></td></tr></table>
   <div class="f">빠른 설정 ${[[100,0,'객관식만'],[70,30,'70 : 30'],[60,40,'60 : 40'],[50,50,'50 : 50'],[0,100,'서술형만']].map(([a,b,n])=>`<button class="btn ghost sm" onclick="XM.ratio(${a},${b})">${n}</button>`).join('')}</div>
   <div class="f">객관식 배점 나누기: 난이도별 비율 하 <input type="number" step="0.05" value="${D.w?.하??1}" style="width:70px" onchange="XM.setW('하',this.value)"> 중 <input type="number" step="0.05" value="${D.w?.중??1.25}" style="width:70px" onchange="XM.setW('중',this.value)"> 상 <input type="number" step="0.05" value="${D.w?.상??1.5}" style="width:70px" onchange="XM.setW('상',this.value)"> <button class="btn sm" onclick="XM.distribute()">배점 나누기</button></div>
   <p class="hint">소수 첫째 자리까지 나누고, 같은 난이도는 같은 점수로 하면서 합이 정확히 객관식 점수가 되게 맞춥니다(불가능할 때만 일부 문항을 0.1점 조정하고 알려 드립니다). 서술형은 소문항 점수를 직접 넣습니다.</p>
   <div class="f"><button class="btn vio" onclick="XM.fill()">문항 칸 맞추기</button><label>빈 객관식 형태 <select onchange="(XC.opt=XC.opt||{}).defType=this.value;XM.save()">${XT.filter(t=>t[0]!=='sa').map(([v,n])=>`<option value="${v}"${XM.defType()===v?' selected':''}>${esc(n)}</option>`).join('')}</select></label><label title="영어 시험처럼 '번호. 물음 [배점]'을 먼저 쓰고 지문을 그 아래에 둡니다"><input type="checkbox" ${XM.askFirstOn()?'checked':''} onchange="(XC.opt=XC.opt||{}).askFirst=this.checked;XM.save()"> 물음을 지문 위에</label><small class="hint">설계한 수만큼 빈 문항을 만듭니다(있는 문항은 지우지 않음). 형태는 문항마다 다시 고를 수 있습니다.</small></div></section>
  <section class="xcard"><h3>출제·검토 교사 <small>시험 정보 표의 출제 교사·검토 교사 칸에 이름이 들어갑니다</small></h3>${mem||'<p class="hint">아직 없습니다.</p>'}<button class="btn ghost sm" onclick="XM.memAdd()">+ 교사 추가</button></section>
  <section class="xcard"><h3>점검</h3>${W.length?`<ul class="xwarn">${W.map(w=>`<li>${esc(w)}</li>`).join('')}</ul>`:'<p class="xok">✓ 문항 수·배점·정답이 설계와 맞습니다.</p>'}
   <div class="f">정답 번호 분포 ${ansC.map((c,k)=>`<span class="xans">${'①②③④⑤'[k]} ${c}</span>`).join('')}</div></section>${XM.distHtml()}</div>`},
 distHtml(){const MC=XC.items.filter(i=>i.kind==='mc'),SA=XC.items.filter(i=>i.kind==='sa');if(!MC.length&&!SA.length)return'';const f=XM.fmt,num=(it)=>it.kind==='mc'?String(MC.indexOf(it)+1):'서'+(SA.indexOf(it)+1),pt=it=>it.kind==='mc'?(+it.pts||0):XM.saPts(it);
  const DF=['하','중','상',...new Set(XC.items.map(i=>i.diff).filter(d=>d&&!['하','중','상'].includes(d)))];
  const dRows=DF.map(d=>{const a=MC.filter(i=>(i.diff||'중')===d),b=SA.filter(i=>(i.diff||'중')===d);if(!a.length&&!b.length)return'';const ps=[...new Set(a.map(i=>f(+i.pts||0)))];return`<tr><td>${esc(d)}</td><td>${a.length}</td><td>${f(a.reduce((t,i)=>t+(+i.pts||0),0))}점${ps.length?` <small>(${ps.join(', ')})</small>`:''}</td><td>${b.length}</td><td>${f(b.reduce((t,i)=>t+XM.saPts(i),0))}점</td></tr>`}).join('');
  const tRows=XT.map(([k,nm])=>{const a=XC.items.filter(i=>(i.kind==='sa'?'sa':i.type)===k);return a.length?`<tr><td>${esc(nm)}</td><td>${a.length}</td><td>${a.map(num).join(', ')}</td></tr>`:''}).join('');
  const M=new Map();for(const it of XC.items){const ids=(it.std||[]).length?it.std:['-'];for(const id of ids){if(!M.has(id))M.set(id,{mc:[],sa:[],p:0});const r=M.get(id);(it.kind==='mc'?r.mc:r.sa).push(num(it));r.p+=pt(it)/ids.length}}
  const sRows=[...M.entries()].sort((a,b)=>{const c=x=>x==='-'?'~':(STDL.list.find(s=>s.id===x)?.code||'');return c(a[0]).localeCompare(c(b[0]))}).map(([id,r])=>{const s=STDL.list.find(x=>x.id===id);const nm=id==='-'?'<span class="xbad">(성취기준 없음)</span>':esc(s?(s.code||s.text.slice(0,20)):'(지운 성취기준)');return`<tr><td title="${esc(s?.text||'')}">${nm}</td><td>${r.mc.length}</td><td>${r.sa.length}</td><td>${f(r.p)}점</td><td><small>${r.mc.concat(r.sa).join(', ')}</small></td></tr>`}).join('');
  return`<section class="xcard"><h3>출제 분포 <small>난이도·형태·성취기준별 문항 수와 점수</small></h3><table class="xtb"><tr><th>난이도</th><th>객관식</th><th>객관식 배점</th><th>서술형</th><th>서술형 배점</th></tr>${dRows}</table>
   <table class="xtb"><tr><th>형태</th><th>문항 수</th><th>번호</th></tr>${tRows}</table>
   <table class="xtb"><tr><th>성취기준</th><th>객관식</th><th>서술형</th><th>점수</th><th>번호</th></tr>${sRows}</table><p class="hint">성취기준이 둘 이상인 문항은 점수를 나눠 셉니다. 서 = 서술형.</p></section>`},
 setInfo(k,v){XC.info[k]=v;XM.save();if(k!=='date'&&k!=='period'&&k!=='code'&&k!=='pages')XM.render()},
 setDz(k,v){XC.dz[k]=+v||0;XM.save();XM.body()},setW(k,v){XC.dz.w=XC.dz.w||{};XC.dz.w[k]=+v||1;XM.save()},
 ratio(a,b){XC.dz.mcPts=a;XC.dz.saPts=b;if(!a)XC.dz.mcN=0;if(!b)XC.dz.saN=0;XM.save();XM.body()},
 distribute(){const MC=XC.items.filter(i=>i.kind==='mc');if(MC.length)XC.dz.auto=true;if(!MC.length)return void appAlert('객관식 문항이 없습니다. 먼저 "문항 칸 맞추기"를 누르세요.');const w=XC.dz.w||{},T=Math.round(XC.dz.mcPts*10);
  const dOf=i=>i.diff||'중',wOf=d=>+w[d]||1;const ws=MC.map(i=>wOf(dOf(i))),S0=ws.reduce((a,b)=>a+b,0);
  /* 같은 난이도는 같은 배점: 난이도별 점수(0.1점 단위)를 찾아 합이 정확히 맞는 조합 중 비율에 가장 가까운 것 */
  const Ls=[...new Set(MC.map(dOf))].sort((a,b)=>wOf(a)-wOf(b)),n=Ls.map(d=>MC.filter(i=>dOf(i)===d).length),id=Ls.map(d=>T*wOf(d)/S0);let best=null;
  if(Ls.length<=4){const R=8,last=Ls.length-1;const rec=(j,acc,used)=>{if(j===last){const r=T-used;if(r%n[j]!==0)return;const v=r/n[j];if(v<1)return;const P=[...acc,v];
     for(let a=1;a<P.length;a++){if(wOf(Ls[a])>wOf(Ls[a-1])?P[a]<=P[a-1]:P[a]!==P[a-1])return}const sc=P.reduce((t,p,k)=>t+n[k]*(p-id[k])**2,0);if(!best||sc<best.sc)best={P,sc};return}
    const c=Math.round(id[j]);for(let v=Math.max(1,c-R);v<=c+R;v++)rec(j+1,[...acc,v],used+v*n[j])};rec(0,[],0)}
  if(best){MC.forEach(i=>i.pts=best.P[Ls.indexOf(dOf(i))]/10);XM.save();XM.body();msg?.('객관식 배점을 나눴습니다: '+Ls.map((d,k)=>`${d} ${XM.fmt(best.P[k]/10)}점`).join(' · '));return}
  let P=ws.map(x=>Math.round(T*x/S0));let diff=T-P.reduce((a,b)=>a+b,0);
  const ord=[...MC.keys()].sort((a,b)=>ws[b]-ws[a]);let g=0;while(diff!==0&&g++<1000){const k=ord[(g-1)%ord.length];if(diff>0){P[k]++;diff--}else if(P[k]>1){P[k]--;diff++}}
  MC.forEach((i,k)=>i.pts=P[k]/10);XM.save();XM.body();(XM._q?msg:alert)('난이도마다 같은 점수로는 합을 정확히 맞출 수 없어, 일부 문항에 0.1점씩 더하거나 뺐습니다. 필요하면 배점을 직접 고치세요.')},
 fill(q){const D=XC.dz;let a=0;while(XC.items.filter(i=>i.kind==='mc').length<D.mcN){const k=XC.items.filter(i=>i.kind==='mc').length;XC.items.splice(k,0,XM.newItem('mc'));a++}while(XC.items.filter(i=>i.kind==='sa').length<D.saN){XC.items.push(XM.newItem('sa'));a++}XC.items.sort((x,y)=>(x.kind==='sa')-(y.kind==='sa'));XSEL=XSEL||XC.items[0]?.id;XM.save();XM.body();if(q)return a;appAlert(a?`빈 문항 ${a}개를 만들었습니다. ② 문항에서 채우세요.`:'이미 설계한 수만큼 문항이 있습니다.')},
 memAdd(){XC.members.push({id:uid(),name:'',role:XC.members.length?'출제':'총괄'});XM.save();XM.body()},mem(k,f,v){XC.members[k][f]=v;XM.save();if(f==='role')XM.body()},memDel(k){XC.members.splice(k,1);XM.save();XM.body()},
 saPts:i=>(i.subs||[]).length?(i.subs||[]).reduce((a,s)=>a+(+s.pts||0),0):(+i.pts||0),
 /* ② 문항 */
 itemsHtml(){const MC=XC.items.filter(i=>i.kind==='mc'),SA=XC.items.filter(i=>i.kind==='sa');if(!XSEL||!XM.it(XSEL))XSEL=XC.items[0]?.id||'';
  const row=(it,lab)=>{const ok=XM.done(it);return`<button class="xli${it.id===XSEL?' on':''}" onclick="XM.sel('${it.id}')"><b>${lab}</b><span>${XM.isBlank(it)?'<i>(비어 있음)</i>':esc(XM.plain(it.stem||XM.askText(it)).slice(0,28))||'<i>(비어 있음)</i>'}</span><small>${it.kind==='mc'?(it.ans?'①②③④⑤'[it.ans-1]:'정답?'):''} ${XM.fmt(it.kind==='sa'?XM.saPts(it):it.pts)}점 ${ok?'✓':'…'}${XC.xrw?.items?.[it.id]?' 💬':''}</small></button>`};
  const it=XM.it(XSEL);
  return`${XM.xrwBar()}<div class="xitems"${XC.xrw?' style="margin-top:10px"':''}><aside class="xlist"><div class="f"><button class="btn sm" onclick="XM.add('mc')">+ 객관식</button><button class="btn sm vio" onclick="XM.add('sa')">+ 서술형</button></div>
   ${MC.map((i,k)=>row(i,k+1+'번')).join('')}${SA.length?'<div class="hmg">서술형</div>':''}${SA.map((i,k)=>row(i,'서술 '+(k+1))).join('')}${XC.items.length?'':'<p class="hint">아직 문항이 없습니다.</p><button class="btn vio sm" onclick="XM.desGo()">설계대로 빈 문항 만들기</button><p class="hint">또는 오른쪽 💬 AI에게 "객관식 3문항 만들어 줘"처럼 부탁하세요.</p>'}</aside>
   <section class="xed">${it?XM.xrwItem(it)+XM.edHtml(it)+`<div class="xnav"><button class="btn ghost sm" onclick="XM.go(-1)">◀ 이전 문항</button><small class="hint">Alt+↑/↓ 로도 넘깁니다</small><span class="xsp"></span><button class="btn sm" onclick="XM.go(1)">다음 문항 ▶</button></div>`:'<p class="hint">왼쪽에서 문항을 고르세요.</p>'}</section></div>`},
 sel(id){XSEL=id;XM.body();if(XA.open)setTimeout(()=>{const t=$('#xain');if(t&&!document.querySelector('dialog[open]'))t.focus()},30)},
 add(kind){const it=XM.newItem(kind);if(kind==='mc'){const k=XC.items.filter(i=>i.kind==='mc').length;XC.items.splice(k,0,it)}else XC.items.push(it);XSEL=it.id;if(kind==='mc')XM.redist();else{XM.save();XM.body()}XM.foc()},
 done(it){if(it.kind==='sa')return!!(String(it.stem).trim()||it.subs.some(s=>String(s.t).trim()))&&XM.saPts(it)>0;const ch=XM.choiceList(it);return!!XM.askText(it)&&(XM.chNum(it)||ch.every(c=>String(c).trim()))&&it.ans>=1&&+it.pts>0},
 no(it){const L=XC.items.filter(i=>i.kind===it.kind);return L.indexOf(it)+1},
 rf(it,path,ph,cls=''){const v=XM.get(it,path);return`<div class="xf ${cls}" contenteditable="true" data-i="${it.id}" data-p="${path}" data-ph="${esc(ph||'')}" onfocus="XM.ff(this)" oninput="XM.fin(this)" onpaste="XM.paste(event)" onclick="XM.chipClick(event)" onkeydown="XM.fkey(event)">${XM.rEdit(v)}</div>`},
 get(o,path){return path.split('.').reduce((a,k)=>a==null?a:a[k],o)??''},
 put(o,path,v){const ks=path.split('.'),last=ks.pop();const t=ks.reduce((a,k)=>a[k],o);t[last]=v},
 edHtml(it){const no=XM.no(it),isMc=it.kind==='mc',dm=XM.docOn();const tsel=`<select onchange="XM.setType('${it.id}',this.value)">${XT.filter(t=>isMc?t[0]!=='sa':t[0]==='sa').map(([v,n])=>`<option value="${v}"${it.type===v?' selected':''}>${esc(n)}</option>`).join('')}</select>`;
  const by=XM.authors().length<2?'':`<select onchange="XM.setv('${it.id}','by',this.value)" title="공동 출제: 이 문항을 낸 교사"><option value="">${esc(XM.byDef()?XM.byDef()+'(기본)':'(출제 교사)')}</option>${XC.members.map(m=>`<option value="${m.id}"${it.by===m.id?' selected':''}>${esc(m.name||'(이름 없음)')}</option>`).join('')}</select>`;
  const std=`<span class="xstd">${(it.std||[]).map(id=>STDL.list.find(s=>s.id===id)).filter(Boolean).map(s=>`<span title="${esc(s.text)}">${esc(s.code||s.text.slice(0,16))}<button onclick="XM.stdDel('${it.id}','${s.id}')">✕</button></span>`).join('')}<button class="btn ghost sm" onclick="XM.stdPick('${it.id}')">+ 성취기준</button></span>`;
  const imgs=`<div class="xsub"><b>그림</b> <label class="btn ghost sm">+ 그림 올리기<input type="file" hidden accept="image/*" multiple onchange="XM.imgAdd('${it.id}',this.files);this.value=''"></label><small class="hint">Ctrl+V로 클립보드 그림 붙여넣기 · 그림 2장 이상은 나란히(아래에 (가)(나))</small>${(it.imgs||[]).length?`<div class="f" style="margin-top:4px">${XM.imgCtl(it)}</div>`:''}
   <div class="ximgs">${(it.imgs||[]).map((m,k)=>`<div class="ximg"><img src="${XIMG[m.id]?.url||''}" alt=""><div class="f"><label>크기 <input type="number" min="10" max="100" value="${m.pct||((it.imgs.length>1)?100:70)}" style="width:70px" onchange="XM.imgSet('${it.id}',${k},'pct',+this.value)">%</label>${it.imgs.length>1?`<input value="${esc(m.cap||'')}" placeholder="(${'가나다라'[k]})" style="width:60px" onchange="XM.imgSet('${it.id}',${k},'cap',this.value)">`:''}<button class="btn ghost sm" onclick="XM.imgDel('${it.id}',${k})">✕</button></div></div>`).join('')}</div></div>`;
  const tbl=XM.tgHtml(it);
  let mid='';
  if(it.type==='box'||it.type==='exp'||it.type==='data'){const exp=it.type==='exp'?`<div class="xsub"><b>탐구 상자</b> 제목 <input value="${esc(it.expT||'실험 과정')}" style="width:120px" onchange="XM.setv('${it.id}','expT',this.value,true)">${XM.rf(it,'exp','[실험 과정] 내용을 줄마다 쓰세요','xml')}</div>`:'';
   mid=exp+`<div class="xsub"><b>&lt;${esc(it.boxT||'보기')}&gt; 진술</b>${it.type==='data'?' <small class="hint">(쓰지 않으면 <보기> 없이 선지만)</small>':''} 제목 <input value="${esc(it.boxT||'보기')}" style="width:80px" onchange="XM.setv('${it.id}','boxT',this.value,true)"> · 물음은 <select onchange="XM.setv('${it.id}','askPos',this.value,true)"><option value="before"${it.askPos!=='after'?' selected':''}>&lt;보기&gt; 위에</option><option value="after"${it.askPos==='after'?' selected':''}>&lt;보기&gt; 아래에</option></select>
    ${(it.box||[]).map((b,k)=>`<div class="xrow"><b class="xbl${b.ok?' ok':''}" onclick="XM.boxOk('${it.id}',${k},!XM.it('${it.id}').box[${k}].ok)" title="눌러서 옳음/옳지 않음 바꾸기">${XLAB[k]}.</b>${XM.rf(it,`box.${k}.t`,'진술')}<label class="xok2"><input type="checkbox" ${b.ok?'checked':''} onchange="XM.boxOk('${it.id}',${k},this.checked)"> 옳음</label><button class="btn ghost sm" onclick="XM.boxDel('${it.id}',${k})">✕</button></div>`).join('')}
    ${(it.box||[]).length<5?`<button class="btn ghost sm" onclick="XM.boxAdd('${it.id}')">+ 진술 추가</button>`:''}</div>`}
  if(it.type==='dialog')mid=`<div class="xsub"><b>대화</b> 상자 제목 <input value="${esc(XM.diaT(it))}" placeholder="(비우면 제목 없음)" style="width:120px" onchange="XM.setv('${it.id}','diaT',this.value,true)">
    ${(it.dia||[]).map((d,k)=>`<div class="xrow"><input value="${esc(d.who)}" style="width:70px" onchange="XM.diaWho('${it.id}',${k},this.value)">${XM.rf(it,`dia.${k}.t`,'말한 내용')}<label class="xok2"><input type="checkbox" ${d.ok?'checked':''} onchange="XM.diaOk('${it.id}',${k},this.checked)"> 옳게 말함</label><button class="btn ghost sm" onclick="XM.diaDel('${it.id}',${k})">✕</button></div>`).join('')}
    ${(it.dia||[]).length<5?`<button class="btn ghost sm" onclick="XM.diaAdd('${it.id}')">+ 학생 추가</button>`:''}</div>`;
  let chs='';
  if(isMc){if(it.type==='blank'){chs=`<div class="xsub"><b>빈칸</b> ${(it.blanks||[]).map((b,k)=>`<input value="${esc(b)}" style="width:60px" onchange="XM.blank('${it.id}',${k},this.value)">`).join('')} <button class="btn ghost sm" onclick="XM.blankAdd('${it.id}',1)">+</button><button class="btn ghost sm" onclick="XM.blankAdd('${it.id}',-1)">−</button>
     <table class="xtb">${[0,1,2,3,4].map(k=>`<tr><td><label><input type="radio" name="xa${it.id}" ${it.ans===k+1?'checked':''} onchange="XM.setv('${it.id}','ans',${k+1},true)"> ${'①②③④⑤'[k]}</label></td>${(it.blanks||[]).map((_,j)=>`<td>${XM.rf(it,`chb.${k}.${j}`,'')}</td>`).join('')}</tr>`).join('')}</table></div>`}
   else if(XM.isCombo(it)&&it.chMode!=='manual'){const L=XM.choiceList(it);chs=`<div class="xsub"><b>선지</b> <small class="hint">옳음 표시로 정답 조합을 만들고 표준 선지를 고릅니다</small> <button class="btn ghost sm" onclick="XM.comboNext('${it.id}')">↻ 다른 조합</button><button class="btn ghost sm" onclick="XM.manual('${it.id}')">✏ 직접 고치기</button>
     <div class="xchs">${L.map((c,k)=>`<span class="${it.ans===k+1?'xa':''}">${'①②③④⑤'[k]} ${esc(c)}</span>`).join('')||'<span class="hint">옳은 진술(또는 옳게 말한 학생)을 하나 이상 표시하세요.</span>'}</div></div>`}
   else if(XM.chNum(it))chs=`<div class="xsub"><b>선지</b> <label><input type="checkbox" checked onchange="XM.setv('${it.id}','chNum',this.checked,true);if(!this.checked){const t=XM.it('${it.id}');if((t.ch||[]).every((c,k)=>String(c).trim()==='①②③④⑤'[k]))t.ch=['','','','',''];XM.body()}"> 선지 글 없이 번호만 (지문 속 ①~⑤)</label><div class="f">${[0,1,2,3,4].map(k=>`<label><input type="radio" name="xa${it.id}" ${it.ans===k+1?'checked':''} onchange="XM.setv('${it.id}','ans',${k+1},true)"> ${'①②③④⑤'[k]}</label>`).join(' ')}</div><small class="hint">○ = 정답 · 시험지에는 ① ② ③ ④ ⑤가 한 줄로 나갑니다</small></div>`;
   else chs=`<div class="xsub"><b>선지</b>${it.type!=='blank'&&!XM.isCombo(it)?` <label title="어법·무관한 문장·문장 넣기처럼 지문 속 ①~⑤를 고르는 문항"><input type="checkbox" onchange="XM.setv('${it.id}','chNum',this.checked,true)"> 선지 글 없이 번호만</label>`:''}${XM.isCombo(it)?` <button class="btn ghost sm" onclick="XM.auto('${it.id}')">↺ 자동 조합으로</button>`:''}${[0,1,2,3,4].map(k=>`<div class="xrow"><label><input type="radio" name="xa${it.id}" ${it.ans===k+1?'checked':''} onchange="XM.setv('${it.id}','ans',${k+1},true)"> ${'①②③④⑤'[k]}</label>${XM.rf(it,`ch.${k}`,'선지 '+(k+1))}</div>`).join('')}<small class="hint">○ = 정답</small></div>`}
  const sa=!isMc?`<div class="xsub"><b>소문항</b> <small class="hint">학생 답안지에 1-1), 1-2)처럼 나갑니다</small>${(it.subs||[]).map((s,k)=>`<div class="xsa"><div class="xrow"><b>${no}-${k+1})</b>${XM.rf(it,`subs.${k}.t`,'물음')}<label>배점 <input type="number" step="0.5" min="0" value="${s.pts||0}" style="width:64px" onchange="XM.subSet('${it.id}',${k},'pts',+this.value)"></label><label>빈 줄 <input type="number" min="0" max="20" value="${s.lines??3}" style="width:50px" onchange="XM.subSet('${it.id}',${k},'lines',+this.value)"></label><button class="btn ghost sm" onclick="XM.subDel('${it.id}',${k})">✕</button></div>
   <details><summary>모범답안·채점기준 <small>(채점으로 넘길 때 씀)</small></summary>${XM.rf(it,`subs.${k}.ans`,'모범답안')}<textarea rows="2" style="width:100%" placeholder="채점 기준" onchange="XM.subSet('${it.id}',${k},'crit',this.value)">${esc(s.crit||'')}</textarea></details></div>`).join('')}<button class="btn ghost sm" onclick="XM.subAdd('${it.id}')">+ 소문항 추가</button></div>`:'';
  return`<div class="xtool xribw" id="xtool">${XM.toolHtml()}${XM.rulHtml()}</div>
   <div class="xhd"><h3>${isMc?no+'번 (객관식)':'서술형 '+no}</h3>${tsel}${isMc?`<label>배점 <input type="number" step="0.1" min="0" value="${it.pts||0}" style="width:70px" onchange="XM.setv('${it.id}','pts',+this.value,true)"></label>`:`<span>배점 ${XM.fmt(XM.saPts(it))}점</span>`}
    <label>난이도 <select onchange="XM.setv('${it.id}','diff',this.value,true)">${['상','중','하'].map(d=>`<option${it.diff===d?' selected':''}>${d}</option>`).join('')}</select></label>${by}
    <button class="btn vio sm" onclick="QC.open('${it.id}')" title="이 문항의 난이도·발문·성취기준 부합·정답 모호성·선지(서술형은 모범답안·채점기준)를 AI가 보고 고쳐 쓸 글을 제안합니다">🧑‍🏫 문제 코치</button><span class="xsp"></span><button class="btn ghost sm" onclick="XM.move('${it.id}',-1)" title="앞으로">▲</button><button class="btn ghost sm" onclick="XM.move('${it.id}',1)" title="뒤로">▼</button><button class="btn ghost sm" onclick="XM.dup('${it.id}')">⧉ 복제</button><button class="btn ghost sm" style="color:var(--red)" onclick="XM.rm('${it.id}')">🗑</button></div>
   <div class="f">${std} 내용 영역 <input value="${esc(it.area||'')}" placeholder="예: 전기에너지의 생산" style="width:200px" onchange="XM.setv('${it.id}','area',this.value)">${isMc?`<label title="장문처럼 한 지문으로 여러 문항을 낼 때: 이 문항에 지문을 쓰고, 뒤 문항은 발문 없이 '윗글의 …'만 씁니다">묶음 지문: 이 지문으로 <input type="number" min="0" max="5" value="${+it.grpN||0}" style="width:50px" onchange="XM.setv('${it.id}','grpN',+this.value,true)"> 문항 ${+it.grpN>=2?`<small class="hint">→ ${esc(XM.grpHead(it,no))}</small>`:''}</label>`:''}</div>
   ${dm?XM.docPart(it,chs,imgs,''):`<div class="xsub"><b>${isMc?'발문·자료 설명':'공통 자료'}</b> <small class="hint">번호는 자동으로 붙습니다. Enter로 줄을 나눕니다.</small>${XM.rf(it,'stem',isMc?'예: 다음은 지구에서 태양 에너지가 전환되는 과정의 일부를 나타낸 것이다.':'예: 아래 그림은 자석이 코일을 통과하는 것을 나타낸 것이다. 물음에 답하시오.','xml')}</div>
   ${imgs}${tbl}${mid}
   ${isMc?`<div class="xsub"><b>물음</b> <small class="hint">비우면 형태에 맞는 기본 물음 · 배점은 끝에 자동으로</small> <label><input type="checkbox" ${it.uline!==false?'checked':''} onchange="XM.setv('${it.id}','uline',this.checked,true)"> '않은·아닌·틀린'에 밑줄</label>${XM.rf(it,'ask',XM.askDef(it)||'물음을 쓰세요')}</div>`:''}
   ${chs}${sa}`}<div class="xsub"${XM.docOn()&&XM.tplOn()&&XC.form&&XC.opt?.fpv!==false&&!RH.off()?' hidden':''}><b>미리보기</b> <small class="hint">시험지와 비슷하게 보여 줍니다(쪽 나눔·글꼴은 한글과 다를 수 있음)</small><div class="xpv" id="xpv"></div></div>`},
 toolHtml(){const sp=(a)=>a.map(c=>`<button onmousedown="event.preventDefault()" onclick="XM.ins('${c.replace(/'/g,"\\'")}')">${esc(c)}</button>`).join('');
  const nd='onmousedown="event.preventDefault()"';const I=XM.ICO;
  const big=(on,ic,t,ti,cls='')=>`<button class="xrbig ${cls}" ${nd} onclick="${on}" title="${ti}">${ic}<span>${t}</span></button>`;
  const sm=(on,ic,ti,fl)=>`<button class="xrs"${fl!=null?` data-fl="${esc(fl)}"`:''} ${nd} onclick="${on}" title="${ti}">${ic}</button>`;
  return`<div class="xrib">
  <div class="xg"><div class="xgb">${big('XM.mathOpen()','<i class="xri" style="color:#5b45c9">∑</i>','수식','수식 넣기 (Ctrl+N, M) · 글 속에 $x^2+1$처럼 써도 수식이 됩니다')}${big('XM.chemOpen()','<i class="xri" style="color:#18794e">⚗</i>','화학식','화학식 넣기 (Ctrl+N, C) · H2O, Cu2+, 2H2 + O2 -> 2H2O 처럼 입력')}${big('XM.tgGo()',I.tbl,'표','자료 표 만들기·표로 가기 (Ctrl+N, T)')}
   <details class="menu xsym"><summary class="xrbig" title="기호 넣기 (Ctrl+F10)"><i class="xri">Ω</i><span>기호 ▾</span></summary><div class="xsyms"><b>보기·번호</b>${sp(['ㄱ. ','ㄴ. ','ㄷ. ','ㄹ. ','㉠','㉡','㉢','㉣','(가)','(나)','(다)','(라)','①','②','③','④','⑤'])}<b>과학·수학</b>${sp(['→','⇌','↑','↓','°','℃','Ω','μ','Δ','λ','∝','≒','×','÷','±','≤','≥','≠','∞','√','π','θ','·'])}<b>병음(중국어)</b>${sp(['ā','á','ǎ','à','ē','é','ě','è','ī','í','ǐ','ì','ō','ó','ǒ','ò','ū','ú','ǔ','ù','ǖ','ǘ','ǚ','ǜ','ü'])}<b>일본어</b>${sp(['「','」','『','』','・','ー','。','、','〜'])}</div></details>${big('XM.ruby()','<i class="xri"><ruby style="font-size:15px">漢<rt style="font-size:8px">한</rt></ruby></i>','덧말','한자·일본어 위에 읽는 법(후리가나·병음)')}</div><div class="xgc">넣기</div></div>
  <div class="xg"><div class="xgb xg2"><div>${sm("XM.cfmt('b')",'<b>가</b>','진하게 (Ctrl+B · Alt+Shift+B)','b')}${sm("XM.cfmt('i')",'<i style="font-family:serif">가</i>','기울임 (Ctrl+I · Alt+Shift+I)','i')}${sm("XM.cfmt('u')",'<u>가</u>','밑줄 (Ctrl+U · Alt+Shift+U)','u')}${sm("XM.cfmt('s')",'<s>가</s>','취소선 (Alt+Shift+D)','s')}</div><div>${sm("XM.cfmt('h')",'<span class="xhl">가</span>','형광펜 (Ctrl+N, H)','h')}${sm("XM.cfmt('^')",'x<sup>2</sup>','위첨자 (Alt+Shift+P)','^')}${sm("XM.cfmt('_')",'x<sub>2</sub>','아래첨자 (Alt+Shift+S)','_')}${sm("XM.cfmt('')",I.clr,'보통 모양으로 (Alt+Shift+C)')}</div></div>${big('XM.chrDlg()','<i class="xri" style="font-family:serif">가<small style="font-size:11px">가</small></i>','글자 모양','글자 모양 (Alt+L)')}<div class="xgc">글자</div></div>
  <div class="xg"><div class="xgb xg2"><div>${sm('XM.indDo(v=>({L:v.L,F:v.F+1}))',I.ind,'첫 줄 들여쓰기 (Ctrl+F7)')}${sm('XM.indDo(v=>({L:v.L,F:v.F-1}))',I.out,'첫 줄 내어쓰기 (Ctrl+F8) · 커서 자리에 맞추려면 Shift+Tab')}</div><div>${sm('XM.indDo(v=>({L:v.L-1,F:v.F}))',I.ml,'왼쪽 여백 줄이기 (Ctrl+F5)')}${sm('XM.indDo(v=>({L:v.L+1,F:v.F}))',I.mr,'왼쪽 여백 늘리기 (Ctrl+F6)')}</div></div><div class="xgb xg2"><div>${XM.alBtn('j',I.aj,'양쪽 정렬 (Ctrl+Shift+M)')}${XM.alBtn('l',I.al,'왼쪽 정렬 (Ctrl+Shift+L)')}</div><div>${XM.alBtn('c',I.ac,'가운데 정렬 (Ctrl+Shift+C)')}${XM.alBtn('r',I.ar,'오른쪽 정렬 (Ctrl+Shift+R)')}</div></div>${big('XM.parDlg()',I.par,'문단 모양','문단 모양: 여백·들여쓰기·내어쓰기·정렬 (Alt+T) · 눈금자를 두 번 눌러도 열림')}<div class="xgc">문단</div></div>
  <div class="xg"><div class="xgb xg2"><div>${sm('XM.undo()',I.und,'되돌리기 (Ctrl+Z)')}</div><div>${sm('XM.undo(true)',I.red,'다시 실행 (Ctrl+Shift+Z)')}</div></div>${big('XM.keyHelp()','<i class="xri">⌨</i>','단축키','한글 단축키 모두 보기 (Ctrl+/)')}<div class="xgc">편집</div></div>
  </div>`},
 ICO:(()=>{const v=(p,w=18)=>`<svg class="xsv" width="${w}" height="${w}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;const L=(y,a,b)=>`<path d="M${a} ${y}H${b}"/>`;
  return{tbl:v('<rect x="2.5" y="3.5" width="15" height="13" rx="1"/><path d="M2.5 8h15M2.5 12.2h15M7.5 3.5v13M12.5 3.5v13"/>',24),
   ind:v(L(4,7,18)+L(8,3,18)+L(12,3,18)+L(16,3,18)+'<path d="M2 2.5l2.5 1.5L2 5.5" fill="currentColor"/>'),
   out:v(L(4,3,18)+L(8,7,18)+L(12,7,18)+L(16,7,18)+'<path d="M5 9.5L2.5 11 5 12.5" fill="currentColor"/>'),
   ml:v(L(4,9,18)+L(8,9,18)+L(12,9,18)+L(16,9,18)+'<path d="M6.5 10H2M4 8l-2 2 2 2"/>'),
   aj:v(L(4,3,17)+L(8,3,17)+L(12,3,17)+L(16,3,17)),al:v(L(4,3,17)+L(8,3,12)+L(12,3,17)+L(16,3,11)),ac:v(L(4,3,17)+L(8,6,14)+L(12,3,17)+L(16,7,13)),ar:v(L(4,3,17)+L(8,8,17)+L(12,3,17)+L(16,9,17)),
   mr:v(L(4,9,18)+L(8,9,18)+L(12,9,18)+L(16,9,18)+'<path d="M2 10h4.5M4.5 8l2 2-2 2"/>'),
   par:v(L(4,3,17)+L(8,6,17)+L(12,6,17)+L(16,3,12)+'<path d="M17 13.5v4"/>',24),
   clr:v('<path d="M4 15h7M7.5 4.5L4.5 15M10 4.5h-5M13 12l4 4M17 12l-4 4"/>'),
   und:v('<path d="M7 5L3 9l4 4"/><path d="M3 9h9a5 5 0 010 10h-2" transform="translate(0 -3)"/>'),
   red:v('<path d="M13 5l4 4-4 4"/><path d="M17 9H8a5 5 0 000 10h2" transform="translate(0 -3)"/>')}})(),
 setType(id,t){const it=XM.it(id);it.type=t;if(t==='box'&&!(it.box||[]).length)it.box=[{t:'',ok:false},{t:'',ok:false},{t:'',ok:false}];if(t==='dialog'&&it.boxT==='보기')it.boxT='';if(t!=='dialog'&&!it.boxT)it.boxT='보기';XM.autoCombo(it);XM.save();XM.body()},
 setv(id,k,v,re){const it=XM.it(id);it[k]=v;XM.autoCombo(it);if(k==='pts'&&it.kind==='mc'&&XC.dz.auto){XC.dz.auto=false;msg('배점을 직접 고쳐서 자동 배점을 껐습니다(⚙ 시험 설계 → 배점 나누기로 다시 켬).')}if(k==='diff'&&it.kind==='mc'&&XC.dz.auto)return XM.redist();XM.save();if(re)XM.body();else XM.pv()},
 /* v23: 자동 배점이면 난이도·문항 수가 바뀔 때 저절로 다시 나눔 */
 redist(){if(!XC?.dz?.auto||!XC.items.some(i=>i.kind==='mc')){XM.save();XM.body();return}XM._q=1;try{XM.distribute()}finally{XM._q=0}},
 boxOk(id,k,v){const it=XM.it(id);it.box[k].ok=v;XM.autoCombo(it);XM.save();XM.body()},boxAdd(id){XM.it(id).box.push({t:'',ok:false});XM.save();XM.body()},boxDel(id,k){const it=XM.it(id);it.box.splice(k,1);XM.autoCombo(it);XM.save();XM.body()},
 diaOk(id,k,v){const it=XM.it(id);it.dia[k].ok=v;XM.autoCombo(it);XM.save();XM.body()},diaWho(id,k,v){XM.it(id).dia[k].who=v;XM.save();XM.body()},diaAdd(id){const it=XM.it(id);it.dia.push({who:'ABCDE'[it.dia.length]||'?',t:'',ok:false});XM.save();XM.body()},diaDel(id,k){const it=XM.it(id);it.dia.splice(k,1);XM.autoCombo(it);XM.save();XM.body()},
 comboNext(id){const it=XM.it(id);it.comboK=(it.comboK||0)+1;XM.autoCombo(it);XM.save();XM.body()},
 manual(id){const it=XM.it(id);it.ch=XM.choiceList(it);it.chMode='manual';XM.save();XM.body()},auto(id){const it=XM.it(id);it.chMode='auto';XM.autoCombo(it);XM.save();XM.body()},
 blank(id,k,v){XM.it(id).blanks[k]=v;XM.save();XM.pv()},blankAdd(id,d){const it=XM.it(id);if(d>0&&it.blanks.length<4){it.blanks.push(`(${'가나다라'[it.blanks.length]})`);it.chb.forEach(r=>r.push(''))}if(d<0&&it.blanks.length>1){it.blanks.pop();it.chb.forEach(r=>r.pop())}XM.save();XM.body()},
 subSet(id,k,f,v){XM.it(id).subs[k][f]=v;XM.save();if(f==='pts')XM.body();else XM.pv()},subAdd(id){XM.it(id).subs.push({t:'',pts:0,lines:3,ans:'',crit:''});XM.save();XM.body()},subDel(id,k){XM.it(id).subs.splice(k,1);XM.save();XM.body()},
 move(id,d){const A=XC.items,i=A.findIndex(x=>x.id===id),it=A[i];let j=i+d;while(j>=0&&j<A.length&&A[j].kind!==it.kind)j+=d;if(j<0||j>=A.length)return;A.splice(i,1);A.splice(j,0,it);XM.save();XM.body()},
 dup(id){const A=XC.items,i=A.findIndex(x=>x.id===id),c=clone(A[i]);c.id=uid();A.splice(i+1,0,c);XSEL=c.id;XM.save();XM.body()},
 async rm(id){const it=XM.it(id);if(!await appConfirm(`${it.kind==='mc'?XM.no(it)+'번':'서술형 '+XM.no(it)} 문항을 지울까요?`))return;XC.items=XC.items.filter(x=>x.id!==id);XSEL=XC.items[0]?.id||'';XM.save();XM.body()},
 stdDel(id,s){const it=XM.it(id);it.std=(it.std||[]).filter(x=>x!==s);XM.save();XM.body()},
 async stdPick(id){const it=XM.it(id);if(!STDL.list.length){if(await appConfirm('성취기준 목록이 비어 있습니다. 성취기준 창을 열어 먼저 넣을까요?'))stdOpen();return}
  $('#xstdb').innerHTML=`<input placeholder="찾기" oninput="XM.stdF(this.value)" style="width:100%"><div id="xstdl" style="max-height:52vh;overflow:auto;display:grid;gap:4px;margin-top:6px">${STDL.list.map(s=>`<label class="stdr" data-q="${esc((s.code+' '+s.text+' '+(s.subj||'')).toLowerCase())}" style="grid-template-columns:auto minmax(0,1fr)"><input type="checkbox" value="${s.id}" ${(it.std||[]).includes(s.id)?'checked':''}><span><b>${esc(s.code||'')}</b> ${esc(s.text)}</span></label>`).join('')}</div>`;
  $('#xstdok').onclick=()=>{it.std=[...$('#xstdl').querySelectorAll('input:checked')].map(x=>x.value);$('#xstd').close();XM.save();XM.body()};$('#xstd').showModal()},
 stdF(q){q=q.toLowerCase();for(const l of $('#xstdl').children)l.hidden=q&&!l.dataset.q.includes(q)},
 /* 그림 */
 async imgAdd(id,fl){const it=XM.it(id);for(const f of fl){try{let b=f,type=f.type;if(!/^image\/(png|jpeg)$/.test(type)){const bm=await createImageBitmap(f);const c=document.createElement('canvas');c.width=bm.width;c.height=bm.height;c.getContext('2d').drawImage(bm,0,0);b=await new Promise(r=>c.toBlob(r,'image/png'));type='image/png'}
   const bm=await createImageBitmap(b);const m={id:uid(),name:f.name,type,w:bm.width,h:bm.height,pct:0,cap:''};await xtx('img','readwrite',s=>{s.put(b,m.id)});XIMG[m.id]={blob:b,url:URL.createObjectURL(b),data:new Uint8Array(await b.arrayBuffer())};it.imgs.push(m)}catch(e){await appAlert(`그림 "${f.name}"을 넣지 못했습니다(그림 파일이 아니거나 손상됨): ${e.message}`)}}
  it.imgs.forEach(m=>{if(!m.pct)m.pct=it.imgs.length>1?100:70});XM.save();XM.body()},
 imgSet(id,k,f,v){XM.it(id).imgs[k][f]=v;XM.save();XM.pv()},
 async imgDel(id,k){const it=XM.it(id),m=it.imgs.splice(k,1)[0];if(m&&!XC.items.some(i=>(i.imgs||[]).some(x=>x.id===m.id)))await xtx('img','readwrite',s=>{s.delete(m.id)}).catch(()=>{});XM.save();XM.body()},
 /* 글자 칸 */
 ff(el){XFOC=el},
 fin(el){const it=XM.it(el.dataset.i);if(!it)return;
  /* 빠른 수식: 글 칸에 $x^2+1$처럼 $로 감싸 쓰면 바로 수식으로 바꾼다(간이 표기) */
  if(!XM._qm&&!el.closest('.xnoqm')){const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){if(n.parentElement.closest('.xc'))continue;const m=/\$([^$\n]+)\$/.exec(n.nodeValue);if(!m)continue;
   const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);XFOC=el;XRNG=r;XM._qm=1;try{XM.insHtml(XM.tokHtml(`⟦m:${texTidy(easyTex(m[1].trim()))}⟧`))}finally{XM._qm=0}return}}if(el.id==='xdoc')return XM.docSync(el);if(el.classList.contains('xtc'))return XM.tgIn(el);XM.put(it,el.dataset.p,XM.ser(el));XM.autoCombo(it);XM.save();clearTimeout(XM._pt);XM._pt=setTimeout(()=>{XM.pv();if(/^(box|dia)\./.test(el.dataset.p)&&XM.isCombo(it)&&it.chMode!=='manual'){const c=$('.xchs');if(c)c.innerHTML=XM.choiceList(it).map((c,k)=>`<span class="${it.ans===k+1?'xa':''}">${'①②③④⑤'[k]} ${esc(c)}</span>`).join('')}},250)},
 fkey(e){if(XM.hkey(e))return;if(e.key==='Enter'&&!e.isComposing&&!e.target.classList.contains('xml')){e.preventDefault();/* v22: 한 줄 칸에서 Enter = 다음 칸으로 */const L=[...document.querySelectorAll('.xed [contenteditable="true"]')],k=L.indexOf(e.target);if(k>=0&&L[k+1]){e.target.blur();const id=L[k+1].dataset.i,p=L[k+1].dataset.p;setTimeout(()=>{const n=document.querySelector(`.xed [contenteditable="true"][data-i="${id}"][data-p="${p}"]`);if(n)n.focus()},30)}}},
 /* ---------- v43: 문서처럼 편집 ----------
    한 문항을 한 장의 문서(편집 영역 하나)로 보여 주고, 줄마다 역할(data-r: stem·exp·box·dia·ask·ch·sub·sans·scrit)을 붙인다.
    글을 고치면 줄들을 읽어 원래 문항 칸으로 되돌려 저장하므로 내보내기·검토·AI는 예전과 같다. */
 docOn(){return true},/* v44.8: 보기 방식은 '양식으로 보기' 하나(Dirac) — 칸으로 편집·양식 모양 끄기 단추는 뺌 */
 docMode(on){try{localStorage.setItem('xedMode',on?'doc':'box')}catch{}XM.body();XM.foc()},
 DMULTI:{stem:1,exp:1,box:1,dia:1,scrit:1},GUT:56,
 docBlocks(it){const B=[],mc=it.kind==='mc',no=XM.no(it),T=it.type;const P=(r,v,a={})=>{if(XM.IND.test(r)){const q=XM.pind(v),ps=XM.pstr(q);if(ps)a={...a,ind:ps};v=q.s}B.push({r,h:XM.rEdit(v),a})};const lines=s=>String(s??'').split('\n');
  lines(it.stem).forEach((l,k)=>P('stem',l,k?{}:{ph:mc?'발문·자료 설명 (예: 다음은 … 나타낸 것이다.)':'공통 자료 (없으면 비워 두세요)'}));
  const IB=(it.imgs||[]).length?{r:'img',fix:1,h:XM.docImgs(it)}:null,iat=XM.imgAt(it);if(IB&&iat==='')B.push(IB);
  if(XM.tgRows(it).length)B.push({r:'tbl',fix:1,h:XM.tgHtml(it,1)});
  if(mc){const ask=()=>P('ask',it.ask||'',{ph:XM.askDef(it)||'물음을 쓰세요',pts:`[${XM.fmt(it.pts||0)}점]`});
   if(T==='exp')lines(it.exp).forEach((l,k)=>P('exp',l,k?{}:{ph:'[실험 과정] 내용을 줄마다 쓰세요'}));
   if(T==='dialog'){const D=(it.dia||[]).length?it.dia:[{who:'A',t:'',ok:false}];D.forEach((d,k)=>B.push({r:'dia',h:esc(d.who||'ABCDE'[k]||'?')+': '+XM.rEdit(d.t),a:{ok:d.ok?1:0}}));ask()}
   else if(T==='box'||T==='exp'||T==='data'){const X=(it.box||[]).length&&!(T==='data'&&!it.box.some(b=>String(b.t||'').trim()))?it.box:[{t:'',ok:false}];if(it.askPos!=='after')ask();X.forEach((b,k)=>P('box',b.t,{ok:b.ok?1:0,ph:k?'':T==='data'?'<보기> 진술 (안 쓰면 선지만)':'<보기> 진술'}));if(it.askPos==='after')ask()}
   else ask();
   if(T==='blank'){const Q=it.blanks||[],L='①②③④⑤';B.push({r:'bgrid',fix:1,h:`<table class="xbgt" title="빈칸 선지 표 — 아래 '빈칸 선지'에서 고칩니다"><tr><th></th>${Q.map(b=>`<th>${XM.rHtml(b)}</th>`).join('')}</tr>${[0,1,2,3,4].map(k=>`<tr${+it.ans===k+1?' class="a"':''}><td>${L[k]}</td>${Q.map((_,j)=>`<td>${XM.rHtml(it.chb?.[k]?.[j]||'')}</td>`).join('')}</tr>`).join('')}</table>`})}
   else if(XM.isCombo(it)&&it.chMode!=='manual')B.push({r:'auto',fix:1,h:XM.autoChs(it)});
   else if(XM.chNum(it))B.push({r:'num',fix:1,h:XM.numChs(it)});
   else for(let k=0;k<5;k++)P('ch',(it.ch||[])[k]||'',{lab:'①②③④⑤'[k],ans:it.ans===k+1?1:0,ph:k?'':'선지 (줄마다 하나씩, 붙여넣으면 ①~⑤로 나눔)'})}
  else(it.subs||[]).forEach((s,k)=>{P('sub',s.t,{k,pts:`[${XM.fmt(s.pts||0)}점]`,ph:'물음'});P('sans',s.ans||'',{lab:'모범답안',ph:'모범답안'});lines(s.crit||'').forEach((l,j)=>P('scrit',l,j?{}:{ph:'채점 기준 (줄마다)'}))});
  if(IB&&iat!==''){const rs=B.map(x=>x.r);let i=-1;if(iat[0]==='L'){let c=0;i=rs.findIndex(r=>r==='stem'&&++c===+iat.slice(1))}else if(iat==='ask')i=rs.lastIndexOf('ask');else if(iat==='box'){i=Math.max(rs.lastIndexOf('box'),rs.lastIndexOf('dia'));if(i<0)i=rs.lastIndexOf('ask')}else i=B.length-1;B.splice(i<0?B.length:i+1,0,IB)}
  return B},
 docImgs(it){return`<div class="xdimc">${XM.imgCtl(it,1)}</div><div style="text-align:${(it.imgs||[]).length>1?'center':{C:'center',R:'right'}[it.imgAl]||'left'}">`+(it.imgs||[]).map((m,k,A)=>`<span class="xdimg${A.length>1?' n':''}" style="--iw:${A.length>1?(92/A.length)*(m.pct||100)/100:(m.pct||70)}" data-cap="${esc(A.length>1?(m.cap||`(${'가나다라마바'[k]})`):'')}" title="그림 ${k+1} · 크기·설명은 아래 '그림'에서"><img src="${XIMG[m.id]?.url||''}" alt=""><button class="btn ghost sm" onmousedown="event.preventDefault()" onclick="XM.imgDel('${it.id}',${k})" title="이 그림 빼기">✕</button></span>`).join('')+'</div>'},
 autoChs(it){return XM.choiceList(it).map((c,k)=>`<span class="${it.ans===k+1?'xa':''}">${'①②③④⑤'[k]} ${esc(c)}</span>`).join('')||'<span class="hint">옳은 진술(또는 옳게 말한 학생)을 왼쪽 표시로 고르면 선지가 저절로 만들어집니다.</span>'},
 numChs(it){return[0,1,2,3,4].map(k=>`<span class="xnum${it.ans===k+1?' xa':''}" onmousedown="event.preventDefault();XM.docAns(${k+1})" title="정답으로">${'①②③④⑤'[k]}</span>`).join('')+'<small class="hint"> (지문 속 ①~⑤ · 눌러서 정답)</small>'},
 docHtml(it){return`<div class="xf xdoc" id="xdoc" contenteditable="true" spellcheck="false" data-i="${it.id}" onfocus="XM.ff(this)" oninput="XM.fin(this)" onpaste="XM.docPaste(event)" onclick="XM.chipClick(event)" onmousedown="XM.docDown(event)" onkeydown="XM.docKey(event)" onbeforeinput="XM.docBI(event)" oncompositionstart="XM._comp=1" oncompositionend="XM._comp=0;XM.docCE()">${XM.docBlocks(it).map(b=>b.fix?`<div class="xb xfix" data-r="${b.r}" contenteditable="false">${b.h}</div>`:`<div class="xb" data-r="${b.r}"${Object.entries(b.a).map(([k,v])=>` data-${k}="${esc(String(v))}"`).join('')}${b.a.ind?XM.indSty(b.a.ind):''}>${b.h||'<br>'}</div>`).join('')}</div>`},
 docPart(it,chs,imgs,tbl){const isMc=it.kind==='mc';return`<div class="xsub xdocw"><div class="f xdopt"><b>문항</b>${XM.docOpts(it)}</div>${XM.deskHtml(it)}<div class="xstat" id="xstat"><span id="xstR"></span><span id="xstF"></span><span class="xstH">Enter 다음 줄 · Alt+O 옳음·정답 · Ctrl+/ 단축키</span>${XM.statOpts()}</div></div>${it.type==='blank'?chs:''}${isMc?'':XM.saCtl(it)}${imgs}${tbl}`},
 docOpts(it){const id=it.id,T=it.type,o=[];
  if(T==='exp')o.push(`<label>탐구 상자 제목 <input value="${esc(it.expT||'실험 과정')}" style="width:110px" onchange="XM.setv('${id}','expT',this.value,true)"></label>`);
  if(T==='box'||T==='exp'||T==='data')o.push(`<label>보기 제목 <input value="${esc(it.boxT||'보기')}" style="width:64px" onchange="XM.setv('${id}','boxT',this.value,true)"></label><label>물음은 <select onchange="XM.setv('${id}','askPos',this.value,true)"><option value="before"${it.askPos!=='after'?' selected':''}>&lt;보기&gt; 위에</option><option value="after"${it.askPos==='after'?' selected':''}>&lt;보기&gt; 아래에</option></select></label>`);
  if(T==='dialog')o.push(`<label>대화 상자 제목 <input value="${esc(XM.diaT(it))}" placeholder="(없음)" style="width:100px" onchange="XM.setv('${id}','diaT',this.value,true)"></label>`);
  if(it.kind==='mc'){o.push(`<label title="물음의 '않은·아닌·틀린'에 밑줄"><input type="checkbox" ${it.uline!==false?'checked':''} onchange="XM.setv('${id}','uline',this.checked,true)"> '않은·아닌' 밑줄</label>`);
   if(XM.isCombo(it))o.push(it.chMode!=='manual'?`<button class="btn ghost sm" onclick="XM.comboNext('${id}')">↻ 다른 조합</button><button class="btn ghost sm" onclick="XM.manual('${id}')">✏ 선지 직접 고치기</button>`:`<button class="btn ghost sm" onclick="XM.auto('${id}')">↺ 자동 조합으로</button>`);
   else if(T!=='blank')o.push(`<label title="어법·무관한 문장·문장 넣기처럼 지문 속 ①~⑤를 고르는 문항"><input type="checkbox" ${XM.chNum(it)?'checked':''} onchange="XM.setv('${id}','chNum',this.checked,true);if(!this.checked){const t=XM.it('${id}');if((t.ch||[]).every((c,k)=>String(c).trim()==='①②③④⑤'[k]))t.ch=['','','','',''];XM.body()}"> 선지 없이 번호만</label>`)}
  return o.join('')},
 saCtl(it){const no=XM.no(it);return`<div class="xsub"><b>소문항 배점</b>${(it.subs||[]).map((s,k)=>`<span class="xsac">${no}-${k+1}) <input type="number" step="0.5" min="0" value="${s.pts||0}" style="width:60px" onchange="XM.subSet('${it.id}',${k},'pts',+this.value)">점 · 빈 줄 <input type="number" min="0" max="20" value="${s.lines??3}" style="width:46px" onchange="XM.subSet('${it.id}',${k},'lines',+this.value)"><button class="btn ghost sm" onclick="XM.subDel('${it.id}',${k})" title="이 소문항 지우기">✕</button></span>`).join('')}<button class="btn ghost sm" onclick="XM.subAdd('${it.id}')">+ 소문항</button></div>`},
 /* 줄 이름표(왼쪽 여백)와 빈 줄 표시 */
 docFix(doc){const it=XM.it(doc.dataset.i);if(!it)return;const no=XM.no(it),mc=it.kind==='mc';let bx=0,sb=0,prev='';
  for(const b of doc.children){const r=b.dataset.r;if(!r)continue;
   if(r==='box')b.dataset.lab=(XLAB[bx++]||'?')+'.';else if(r==='sub')b.dataset.lab=`${no}-${++sb})`;
   else if(r==='dia')b.dataset.lab=b.dataset.ok==='1'?'✔':'○';
   else if(r==='stem'||r==='exp'||r==='scrit')b.dataset.lab=prev===r?'':({stem:mc?no+'.':'서술 '+no,exp:'탐구',scrit:'채점기준'})[r];
   else if(r==='ask')b.dataset.lab='물음';
   if(!mc&&r==='stem'&&b.dataset.lab)b.dataset.lab2=XC.items.filter(i=>i.kind==='sa').length>1?`[서술형 ${no}]`:'';
   if(!b.classList.contains('xfix'))b.classList.toggle('e',XM.bEmpty(b));prev=r}},
 bEmpty(b){return!b.querySelector('.xc')&&!b.textContent.replace(/[​\s]/g,'')},
 whoOnly(b){return/^\s*[^:：\s⟦][^:：]{0,7}?\s*[:：]\s*$/.test(XM.ser(b))},
 docInit(){setTimeout(()=>XM.rulUpd(),0);const d=$('#xdoc');if(!d)return;const it=XM.it(d.dataset.i);if(!it)return;XM.docFix(d);if(XM._uid!==it.id){XM._uid=it.id;XM._uh=[];XM._ur=[]}XM._ls=XM.snap(it);XM._subN=(it.subs||[]).length},
 /* 줄들 → 문항 칸 */
 docNorm(doc){let prev=null;for(const n of[...doc.childNodes]){if(n.nodeType===1&&n.dataset?.r){prev=n;continue}
   if(n.nodeType===3&&!n.nodeValue.replace(/[​\s]/g,'')||n.nodeName==='BR'){n.remove();continue}
   if(prev&&!prev.classList.contains('xfix')){if(prev.lastChild?.nodeName==='BR')prev.lastChild.remove();prev.appendChild(n)}else{const d=XM.mkB('stem');doc.insertBefore(d,n);d.appendChild(n);prev=d}}},
 docRead(doc,it){const bl=[...doc.children].filter(b=>b.dataset?.r);const by=r=>bl.filter(b=>b.dataset.r===r);const one=b=>XM.bser(b).replace(/\s*\n\s*/g,' ');const ml=r=>{const s=by(r).map(b=>XM.bser(b)).join('\n');return s.trim()?s:''};
  it.stem=ml('stem');
  if(it.kind==='mc'){const T=it.type;if(T==='exp')it.exp=ml('exp');
   if(T==='dialog')it.dia=by('dia').map((b,k)=>{const s=one(b),m=/^\s*([^:：\s⟦][^:：]{0,7}?)\s*[:：]\s?/.exec(s);return{who:m?m[1].trim():('ABCDE'[k]||'?'),t:(m?s.slice(m[0].length):s).trim(),ok:b.dataset.ok==='1'}});
   if(T==='box'||T==='exp'||T==='data')it.box=by('box').map(b=>({t:one(b).trim(),ok:b.dataset.ok==='1'}));
   const a=by('ask');if(a.length)it.ask=a.map(one).join(' ').trim();
   const c=by('ch');if(c.length){it.ch=c.slice(0,5).map(b=>one(b).trim());while(it.ch.length<5)it.ch.push('')}}
  else{const old=it.subs||[],used=new Set(),S=[];let cur=null;
   for(const b of bl){const r=b.dataset.r;
    if(r==='sub'){let o=b.dataset.k!=null?old[+b.dataset.k]:null;if(!o||used.has(o))o=null;if(o)used.add(o);cur={...(o||{pts:0,lines:3,ans:'',crit:''}),t:one(b).trim(),_a:0,_c:null};S.push(cur)}
    else if(cur&&r==='sans'){cur.ans=(cur._a?cur.ans+' ':'')+one(b).trim();cur._a=1}
    else if(cur&&r==='scrit')(cur._c=cur._c||[]).push(XM.bser(b))}
   S.forEach(s=>{if(s._c)s.crit=s._c.join('\n').replace(/\n+$/,'');delete s._a;delete s._c});it.subs=S;by('sub').forEach((b,k)=>b.dataset.k=k)}},
 docSeq(R){return R.filter((r,k,a)=>!(XM.DMULTI[r]&&a[k-1]===r)).join(',')},
 /* 발문 줄을 더하거나 지우면 그림이 화면에 놓인 자리(몇째 줄 뒤)를 그대로 저장 */
 docImgAt(doc,it){const B=[...doc.children],i=B.findIndex(b=>b.dataset?.r==='img');if(i<1)return;const pv=B[i-1];if(pv.dataset?.r!=='stem')return;const st=B.filter(b=>b.dataset?.r==='stem'),k=st.indexOf(pv)+1;it.imgAt=k>=st.length?'':'L'+k},
 docSync(doc){const it=XM.it(doc.dataset.i);if(!it)return;XM.docNorm(doc);const before=XM._ls;XM.docRead(doc,it);XM.docImgAt(doc,it);XM.autoCombo(it);const now=XM.snap(it);if(before!=null&&now!==before)XM.uPush(it,before);XM._ls=now;
  XM.docFix(doc);XM.save();
  const want=XM.docSeq(XM.docBlocks(it).map(b=>b.r)),have=XM.docSeq([...doc.children].map(b=>b.dataset.r));
  if(want!==have||it.kind==='sa'&&(it.subs||[]).length!==XM._subN){if(XM._comp||XM._hold)XM._reDue=1;else XM.docRe();return}
  const au=doc.querySelector('[data-r=auto]');if(au)au.innerHTML=XM.autoChs(it);
  clearTimeout(XM._pt);XM._pt=setTimeout(()=>XM.pv(),250)},
 docCE(){if(XM._reDue){XM._reDue=0;setTimeout(()=>XM.docRe(),0)}},
 docRe(){XM._reDue=0;const d=$('#xdoc'),c=d?XM.caretGet(d):null;XM.body();const n=$('#xdoc');if(n&&c){n.focus();XFOC=n;XM.caretSet(n,c)}},
 /* 되돌리기(문서 안에서는 브라우저 기본 되돌리기 대신 문항 단위로) */
 UF:['stem','exp','ask','box','dia','ch','subs','ans','combo','comboK'],
 snap(it){const o={};for(const k of XM.UF)o[k]=it[k];return JSON.stringify(o)},
 uPush(it,s){if(XM._uid!==it.id){XM._uid=it.id;XM._uh=[];XM._ur=[]}const t=Date.now();if(XM._uforce||XM._uk!=='t'||t-(XM._ut||0)>800){XM._uh.push(s);if(XM._uh.length>200)XM._uh.shift()}XM._uk=XM._uforce?'f':'t';XM._uforce=0;XM._ur=[];XM._ut=t},
 undo(re){const it=XM.it(XSEL);if(!it||XM._uid!==it.id)return;const A=re?XM._ur:XM._uh,B=re?XM._uh:XM._ur;const s=A.pop();if(s==null)return msg(re?'다시 할 것이 없습니다.':'되돌릴 것이 없습니다.');B.push(XM.snap(it));Object.assign(it,JSON.parse(s));XM._ut=0;XM.save();XM.docRe()},
 /* 커서 */
 docBlk(n,doc){doc=doc||$('#xdoc');if(!n||n===doc)return null;while(n&&n.parentNode!==doc)n=n.parentNode;return n&&n.nodeType===1&&n.dataset?.r?n:null},
 blkAt(node,off,doc,end){if(node===doc){const C=doc.children;return C[Math.max(0,Math.min(C.length-1,end?off-1:off))]||null}return XM.docBlk(node,doc)},
 offIn(b,node,off){const r=document.createRange();r.selectNodeContents(b);try{r.setEnd(node,off)}catch{return 0}const f=r.cloneContents();f.querySelectorAll('.xc').forEach(x=>x.remove());return f.textContent.length},
 caretGet(doc){const s=getSelection();if(!s.rangeCount||!doc.contains(s.anchorNode))return null;const b=XM.blkAt(s.anchorNode,s.anchorOffset,doc);if(!b)return{i:0,o:0};return{i:[...doc.children].indexOf(b),o:XM.offIn(b,s.anchorNode,s.anchorOffset)}},
 caretSet(doc,c){const B=[...doc.children];let b=B[Math.min(c.i,B.length-1)];if(!b)return;if(b.classList.contains('xfix'))b=B.slice(0,c.i).reverse().find(x=>!x.classList.contains('xfix'))||B.find(x=>!x.classList.contains('xfix'));if(b)XM.caretIn(b,c.o)},
 caretIn(b,o){const s=getSelection(),r=document.createRange();let left=o,set=false;
  if(!XM.bEmpty(b)){const w=document.createTreeWalker(b,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){if(n.parentElement.closest('.xc'))continue;if(left<=n.nodeValue.length){r.setStart(n,left);set=true;break}left-=n.nodeValue.length}}
  if(!set){if(XM.bEmpty(b))r.setStart(b,0);else{r.selectNodeContents(b);if(b.lastChild?.nodeName==='BR')r.setEndBefore(b.lastChild);r.collapse(false)}}
  r.collapse(true);s.removeAllRanges();s.addRange(r);XM.saveRng()},
 atEdge(b,node,off,end){const p=document.createRange();p.selectNodeContents(b);try{if(end)p.setStart(node,off);else p.setEnd(node,off)}catch{return true}const f=p.cloneContents();return!f.querySelector('.xc')&&!f.textContent.replace(/​/g,'')},
 mkB(r,a={}){const d=document.createElement('div');d.className='xb';d.dataset.r=r;for(const k in a)d.dataset[k]=a[k];return d},
 tidyB(b){if(XM.bEmpty(b))b.innerHTML='<br>'},
 nextEd(b){let n=b.nextElementSibling;while(n&&n.classList.contains('xfix'))n=n.nextElementSibling;return n},
 prevEd(b){let n=b.previousElementSibling;while(n&&n.classList.contains('xfix'))n=n.previousElementSibling;return n},
 split(b,r,a){const s=getSelection(),g=s.getRangeAt(0);g.deleteContents();const t=document.createRange();t.selectNodeContents(b);t.setStart(g.startContainer,g.startOffset);const f=t.extractContents();const nb=XM.mkB(r,a);nb.appendChild(f);if(b.dataset.ind&&r===b.dataset.r&&!(a&&a.ind)){const v=XM.indGet(b);XM.indSet(nb,v.L,v.F,v.R,v.A)}b.after(nb);XM.tidyB(b);XM.tidyB(nb);XM.caretIn(nb,0);return nb},
 merge(p,b){const o=XM.offIn(p,p,p.childNodes.length);if(p.lastChild?.nodeName==='BR')p.lastChild.remove();while(b.firstChild){const c=b.firstChild;if(c.nodeName==='BR'&&!c.nextSibling){c.remove();break}p.appendChild(c)}b.remove();XM.tidyB(p);XM.caretIn(p,o)},
 nextWho(doc){const U=new Set([...doc.querySelectorAll('[data-r=dia]')].map(b=>(/^\s*([^:：\s]+)\s*[:：]/.exec(XM.ser(b))||[])[1]));return[...'ABCDEFGH'].find(c=>!U.has(c))||'?'},
 /* Enter */
 docEnter(doc,b){const R=b.dataset.r,same=[...doc.children].filter(x=>x.dataset.r===R);XM._uforce=1;const go=()=>{const n=XM.nextEd(b);if(n)XM.caretIn(n,1e9);return n};
  if(R==='stem'||R==='exp'||R==='scrit'){const last=XM.nextEd(b)?.dataset.r!==R;
   if(XM.bEmpty(b)&&last&&same.length>1){const n=XM.nextEd(b);b.remove();if(n)XM.caretIn(n,1e9);else if(R==='scrit')XM.newSub(doc,doc.lastElementChild)}
   else if(R==='scrit'&&XM.bEmpty(b)&&last&&!XM.nextEd(b))XM.newSub(doc,b);
   else XM.split(b,R,{})}
  else if(R==='box'||R==='dia'){const empty=XM.bEmpty(b)||R==='dia'&&XM.whoOnly(b);
   if(empty){if(same.length>1&&same[same.length-1]===b){const n=XM.nextEd(b);b.remove();if(n)XM.caretIn(n,1e9)}else go()}
   else if(same.length>=5)go();
   else{const nb=XM.split(b,R,{ok:0});if(R==='dia'){const who=XM.nextWho(doc);nb.insertBefore(document.createTextNode(who+':\u00a0'),nb.firstChild);if(nb.lastChild?.nodeName==='BR'&&nb.childNodes.length===2)nb.lastChild.remove();XM.caretIn(nb,(who+': ').length)}}}
  else if(R==='ch'&&!XM.nextEd(b)){XM.docSync(doc);XM.go(1);return}
  else go();
  XM.docSync(doc)},
 newSub(doc,after){const a=XM.mkB('sub'),b=XM.mkB('sans'),c=XM.mkB('scrit');for(const x of[a,b,c])x.innerHTML='<br>';after.after(a,b,c);XM.caretIn(a,0)},
 /* 줄 처음에서 Backspace / 줄 끝에서 Delete */
 docBack(doc,b){const p=XM.prevEd(b);if(!p)return;const R=b.dataset.r,same=[...doc.children].filter(x=>x.dataset.r===R);XM._uforce=1;
  const empty=XM.bEmpty(b)||R==='dia'&&XM.whoOnly(b);
  if(R==='sub'){const G=[b];let n=b.nextElementSibling;while(n&&/^(sans|scrit)$/.test(n.dataset.r)){G.push(n);n=n.nextElementSibling}
   if(same.length>1&&G.every(x=>XM.bEmpty(x))){G.forEach(x=>x.remove());XM.caretIn(p,1e9)}else XM.caretIn(p,1e9)}
  else if(p.dataset.r===R&&(R==='stem'||R==='exp'||R==='box'||R==='scrit'))XM.merge(p,b);
  else if(empty&&XM.DMULTI[R]&&same.length>1){b.remove();XM.caretIn(p,1e9)}
  else{XM.caretIn(p,1e9);return}
  XM.docSync(doc)},
 docFwd(doc,b){const n=XM.nextEd(b);if(!n)return;const R=b.dataset.r,same=[...doc.children].filter(x=>x.dataset.r===R);XM._uforce=1;
  if(n.dataset.r===R&&(R==='stem'||R==='exp'||R==='box'||R==='scrit'))XM.merge(b,n);
  else if(n.dataset.r===R&&R==='dia'&&(XM.bEmpty(n)||XM.whoOnly(n))&&same.length>1)n.remove();
  else return;
  XM.docSync(doc)},
 /* 여러 줄에 걸친 선택을 지울 때: 줄의 역할은 지키고 글만 지운다 */
 docCut(doc,g){XM._uforce=1;const C=[...doc.children],sb=XM.blkAt(g.startContainer,g.startOffset,doc),eb=XM.blkAt(g.endContainer,g.endOffset,doc,1);const i0=C.indexOf(sb),i1=C.indexOf(eb);if(i0<0||i1<0)return;
  const mk=document.createElement('span');let first=null;const whole=[];
  for(let i=i0;i<=i1;i++){const b=C[i];if(b.classList.contains('xfix'))continue;const t=document.createRange();t.selectNodeContents(b);
   const inS=i===i0&&b.contains(g.startContainer)&&g.startContainer!==b,inE=i===i1&&b.contains(g.endContainer)&&g.endContainer!==b;
   if(inS)t.setStart(g.startContainer,g.startOffset);if(inE)t.setEnd(g.endContainer,g.endOffset);
   const w=(!inS||XM.atEdge(b,g.startContainer,g.startOffset,0))&&(!inE||XM.atEdge(b,g.endContainer,g.endOffset,1));
   t.deleteContents();if(!first){first=b;t.insertNode(mk)}else if(w)whole.push(b)}
  if(!first)return;
  for(const b of whole){const R=b.dataset.r;if((XM.DMULTI[R]||R==='sub'||R==='sans')&&[...doc.children].filter(x=>x.dataset.r===R).length>1)b.remove();else XM.tidyB(b)}
  if(eb!==first&&doc.contains(eb)&&eb.dataset.r===first.dataset.r&&/^(stem|exp|box|scrit)$/.test(eb.dataset.r)){if(first.lastChild?.nodeName==='BR')first.lastChild.remove();while(eb.firstChild)first.appendChild(eb.firstChild);eb.remove()}
  const s=getSelection(),r=document.createRange();r.setStartBefore(mk);r.collapse(true);const p=mk.parentNode;mk.remove();if(XM.bEmpty(first)){first.innerHTML='<br>';r.setStart(first,0);r.collapse(true)}s.removeAllRanges();s.addRange(r)},
 docBI(e){const doc=e.currentTarget,t=e.inputType,s=getSelection();if(!s.rangeCount)return;const g=s.getRangeAt(0);
  if(t==='historyUndo'||t==='historyRedo'){e.preventDefault();XM.undo(t==='historyRedo');return}
  const sb=XM.blkAt(g.startContainer,g.startOffset,doc),eb=XM.blkAt(g.endContainer,g.endOffset,doc,1);
  if(!g.collapsed&&sb!==eb){if(!e.cancelable)return;if(/^(delete|insertText|insertParagraph|insertLineBreak|insertReplacementText)/.test(t)){e.preventDefault();XM.docCut(doc,g);if(t==='insertText'&&e.data)document.execCommand('insertText',false,e.data);else XM.docSync(doc)}return}
  const b=sb;if(!b)return;
  if(t==='insertParagraph'||t==='insertLineBreak'){e.preventDefault();if(t==='insertParagraph'||/^(stem|exp|scrit)$/.test(b.dataset.r))XM.docEnter(doc,b);return}
  if(g.collapsed&&/^delete.*Backward$/.test(t)&&XM.atEdge(b,g.startContainer,g.startOffset,0)){e.preventDefault();XM.docBack(doc,b);return}
  if(g.collapsed&&/^delete.*Forward$/.test(t)&&XM.atEdge(b,g.endContainer,g.endOffset,1)){e.preventDefault();XM.docFwd(doc,b);return}},
 docKey(e){const doc=e.currentTarget;if(XM.hkey(e))return;
  if((e.ctrlKey||e.metaKey)&&!e.altKey){if(e.code==='KeyZ'){e.preventDefault();XM.undo(e.shiftKey);return}if(e.code==='KeyY'){e.preventDefault();XM.undo(true);return}if(e.key==='Enter'){e.preventDefault();XM.go(1);return}}
  if(e.altKey&&!e.ctrlKey&&e.code==='KeyO'){e.preventDefault();const s=getSelection();const b=s.rangeCount&&XM.blkAt(s.anchorNode,s.anchorOffset,doc);if(b)XM.docToggle(b);return}
  if(!e.altKey&&!e.ctrlKey&&!e.shiftKey&&!e.metaKey&&!e.isComposing&&(e.key==='ArrowDown'||e.key==='ArrowUp')&&XM.docEdge(doc,e.key==='ArrowDown')){e.preventDefault();if(e.key==='ArrowDown')XM.go(1);else{XM._focEnd=1;XM.go(-1)}}},
 docEdge(doc,down){const s=getSelection();if(!s.rangeCount||!s.isCollapsed)return false;const b=XM.blkAt(s.anchorNode,s.anchorOffset,doc);if(!b)return false;const E=[...doc.children].filter(x=>!x.classList.contains('xfix'));if(b!==(down?E[E.length-1]:E[0]))return false;
  const br=b.getBoundingClientRect(),lh=parseFloat(getComputedStyle(b).lineHeight)||26;const rc=s.getRangeAt(0).getClientRects()[0];if(!rc)return true;return down?rc.bottom>br.bottom-lh*0.9:rc.top<br.top+lh*0.9},
 /* 왼쪽 표시: ㄱ·○ = 옳음 바꾸기, ①~⑤ = 정답 */
 docDown(e){const b=e.target;if(!b.dataset?.r||b.parentNode!==e.currentTarget||e.offsetX>XM.gutW(b))return;if(!/^(box|dia|ch)$/.test(b.dataset.r))return;e.preventDefault();XM.docToggle(b)},
 docToggle(b){const doc=b.parentNode,r=b.dataset.r;if(r==='box'||r==='dia'){XM._uforce=1;b.dataset.ok=b.dataset.ok==='1'?'0':'1';XM.docSync(doc)}else if(r==='ch')XM.docAns([...doc.querySelectorAll('[data-r=ch]')].indexOf(b)+1)},
 docAns(k){const it=XM.it(XSEL),doc=$('#xdoc');if(!it||!doc)return;XM._uforce=1;XM.uPush(it,XM.snap(it));it.ans=k;XM._ls=XM.snap(it);doc.querySelectorAll('[data-r=ch]').forEach((b,j)=>b.dataset.ans=j+1===k?1:0);const nm=doc.querySelector('[data-r=num]');if(nm)nm.innerHTML=XM.numChs(it);XM.save();XM.pv()},
};
