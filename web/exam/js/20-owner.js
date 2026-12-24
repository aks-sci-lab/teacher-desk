/* ===== 세특 초안·교사 메모·보고서의 주인 (2026-12-24) =====
   예전 열쇠는 '학급#반 안에서 몇 번째 답안지'라, 앞 답안지를 빼거나 옮기면 뒤 학생들의 기록이 한 명씩 밀렸음.
   지금 열쇠는 답안지의 변하지 않는 번호 p.pid (한 번 정하면 쪽을 빼거나 옮겨도 그대로):
   - S.sek[pid]·S.srmemo[pid]. 답안지 없이 보고서만 있는 학생은 '학급#번호'(보고서에 적힌 진짜 번호).
   - 보고서 r.pid = 짝지은 답안지, '' = 짝 모름(학급·번호를 고르면 다시 맞춤), 없음 = 아직 안 맞춰 봄.
   - S.srk=2 새 열쇠 표시. 옛 기록은 이름이 확인되거나 태블릿 답안(차례가 안 바뀜)일 때만 저절로 옮기고,
     나머지는 S.srold 에 두고 세특 창에서 '누구 것인가요?'를 물음 — 틀린 학생에게 붙이지 않는 것이 먼저.
   desk/evalexport.py student_pages 가 같은 열쇠(pid, 없으면 imgId)로 읽음 */
var RK={
 /* 학번을 아는 답안지의 진짜 번호(모르면 null) */
 num(p){const m=/^[1-3]\d{2}(\d{2})$/.exec(String(p?.stu?.id||''));return m?+m[1]:null},
 page(pid){return pid?S.pages.find(p=>p.pid===pid):undefined},
 /* 그 반에서 지금 n번째 답안지 */
 at(c,n){let k=0;return S.pages.find(p=>!p.skip&&clsOf(p)===c&&++k===+n)},
 nameOk(r,p){const a=String(r.name||'').trim(),b=String(p.stu?.name||'').trim();return!a||!b||a===b},
 /* 답안지마다 변하지 않는 번호 */
 pids(){const T=new Set(S.pages.map(p=>p.pid).filter(Boolean)),seen=new Set();
  for(const p of S.pages){if(!p.pid||seen.has(p.pid)){p.pid=p.imgId&&!T.has(p.imgId)&&!seen.has(p.imgId)?p.imgId:uid()}seen.add(p.pid)}},
 /* 보고서 ↔ 답안지: 진짜 번호가 같은 답안지 → 전에 짝지은 답안지 → (처음 볼 때만) 그 차례의 번호 모르는 답안지 */
 bind(r){const n=+r.no||0,by=n?S.pages.find(p=>!p.skip&&clsOf(p)===r.cls&&RK.num(p)===n&&RK.nameOk(r,p)):null;
  if(by){r.pid=by.pid;return}
  if(r.pid){const p=RK.page(r.pid),m=p?RK.num(p):null;if(!p||(m!=null&&m!==n))r.pid='';return}
  if(r.pid===undefined&&n){const p=RK.at(r.cls,n);if(p&&RK.num(p)==null&&RK.nameOk(r,p))r.pid=p.pid}},
 key(r){return r.pid||SR.key(r.cls,r.no)},
 /* 저장할 때마다·세특 창을 열 때: 번호 매기기 → 옛 기록 옮기기(한 번) → 보고서 짝 */
 touch(){if(!Array.isArray(S.pages))return false;const old=S.srk!==2;RK.pids();if(old)RK.migrate();
  for(const r of S.srep||[]){const k0=SR.key(r.cls,r.no);RK.bind(r);
   if(r.pid&&!(S.srep||[]).some(x=>!x.pid&&SR.key(x.cls,x.no)===k0))for(const f of['sek','srmemo'])if(S[f]?.[k0]&&!S[f][r.pid]){S[f][r.pid]=S[f][k0];delete S[f][k0]}}
  const W={};for(const pid of RK.own()){const i=S.pages.findIndex(p=>p.pid===pid);if(i>=0){const p=S.pages[i];W[pid]={cls:clsOf(p),no:RK.num(p)??(p.skip?S.srwho?.[pid]?.no||0:stuNo(i)),name:p.stu?.name||S.srwho?.[pid]?.name||''}}else if(S.srwho?.[pid])W[pid]=S.srwho[pid]}
  if(Object.keys(W).length)S.srwho=W;else delete S.srwho;RK.badge();return old},
 /* 기록이 있는 답안지 번호들('학급#번호' 열쇠는 뺌) */
 own(){const h=o=>Object.keys(o||{}).filter(k=>!k.includes('#')&&(typeof o[k]==='string'?o[k].trim():String(o[k]?.t||'').trim()));return[...new Set([...h(S.sek),...h(S.srmemo)])]},
 migrate(){const sek=S.sek||{},memo=S.srmemo||{},old=S.srold||[];S.sek={};S.srmemo={};
  const cut=k=>{const j=k.lastIndexOf('#');return j<0?null:[k.slice(0,j),+k.slice(j+1)||0]},P=new Map();
  const sure=(c,n,p)=>{const R=(S.srep||[]).filter(r=>r.cls===c&&(+r.no||0)===n&&String(r.name||'').trim());
   if(R.length&&p.stu?.name)return R.every(r=>r.name.trim()===p.stu.name.trim());
   return S.pages.filter(x=>clsOf(x)===c).every(x=>x.tk&&!x.skip&&String(x.file||'').startsWith(c+' '))};
  for(const k of new Set([...Object.keys(sek),...Object.keys(memo)])){const z=sek[k],m=String(memo[k]||''),x=cut(k);if(!String(z?.t||'').trim()&&!m.trim())continue;
   if(!x){if(z)S.sek[k]=z;if(m)S.srmemo[k]=m;continue}
   const p=RK.at(...x),rep=(S.srep||[]).some(r=>SR.key(r.cls,r.no)===k);
   const to=p?(sure(x[0],x[1],p)?p.pid:''):rep?k:'';
   if(to){if(z)S.sek[to]=z;if(m)S.srmemo[to]=m}else old.push({id:uid(),cls:x[0],no:x[1],sek:z||null,memo:m})}
  /* 보고서: 뺀 답안지가 있는 반은 차례를 믿지 않음(진짜 번호가 같으면 bind 가 맞춤) */
  for(const r of S.srep||[])if(r.pid===undefined&&S.pages.some(p=>p.skip&&clsOf(p)===r.cls))r.pid='';
  if(old.length)S.srold=old;S.srk=2},
 /* 주인을 확인할 기록: 옛 차례 기록 · 지운 답안의 기록 · 뺀 답안의 기록 */
 loose(){const L=(S.srold||[]).map(o=>({id:o.id,why:'old',cls:o.cls,no:o.no,name:'',sek:o.sek,memo:o.memo}));
  for(const pid of RK.own()){const p=RK.page(pid);if(p&&!p.skip)continue;const w=S.srwho?.[pid]||{};L.push({id:pid,why:p?'skip':'gone',cls:w.cls||(p?clsOf(p):''),no:w.no||0,name:w.name||'',sek:S.sek[pid]||null,memo:S.srmemo[pid]||''})}return L},
 drop(x){if(x.why==='old'){S.srold=S.srold.filter(o=>o.id!==x.id);if(!S.srold.length)delete S.srold}else{delete S.sek[x.id];delete S.srmemo[x.id]}},
 /* 고른 학생에게: 이미 있으면 지우지 않고 뒤에 이어 붙임 */
 give(x,pid){const j=(a,b)=>[a,b].map(t=>String(t||'').trim()).filter(Boolean).join('\n'),z=S.sek[pid];
  if(x.sek?.t)S.sek[pid]=String(z?.t||'').trim()?{...z,t:j(z.t,x.sek.t),ed:true}:x.sek;
  if(String(x.memo||'').trim())S.srmemo[pid]=j(S.srmemo[pid],x.memo);RK.drop(x)},
 async pick(id,pid){const x=RK.loose().find(o=>o.id===id);if(!x||!pid)return;RK.give(x,pid);await save();SR.render();msg(`${SR.lab(pid)} 학생에게 붙였습니다.`)},
 async del(id){const x=RK.loose().find(o=>o.id===id);if(!x||!await appConfirm(`${x.cls} ${x.no}번 자리에 있던 기록을 지울까요?\n되돌릴 수 없습니다.\n\n${String(x.sek?.t||x.memo||'').slice(0,120)}`))return;RK.drop(x);await save();SR.render()},
 /* 그 반의 옛 기록을 모두 지금 차례대로(답안지를 빼거나 옮긴 적이 없을 때) */
 async all(c){const L=RK.loose().filter(x=>x.why==='old'&&x.cls===c&&RK.at(c,x.no));if(!L.length)return;
  if(!await appConfirm(`${c}의 옛 기록 ${L.length}건을 지금 답안지 차례대로 붙일까요?\n\n기록을 쓴 뒤에 답안지를 빼거나 옮긴 적이 있으면 [취소]하고 한 건씩 골라 주세요.`))return;
  for(const x of L)RK.give(x,RK.at(c,x.no).pid);for(const r of S.srep||[])if(r.pid===''&&r.cls===c)delete r.pid;await save();SR.render();msg(`${c} 기록 ${L.length}건을 붙였습니다.`)},
 rename(o,n){for(const r of S.srep||[])if(r.cls===o)r.cls=n;
  for(const f of['sek','srmemo'])for(const k of Object.keys(S[f]||{}))if(k.startsWith(o+'#')){const t=n+k.slice(o.length);if(!S[f][t]){S[f][t]=S[f][k];delete S[f][k]}}},
 html(){const L=RK.loose();if(!L.length)return'';const T=[...SR.stus().values()],opt=c=>[...new Set(T.map(s=>s.cls))].sort((a,b)=>(b===c)-(a===c)||a.localeCompare(b,'ko',{numeric:true})).map(g=>`<optgroup label="${esc(g)}">${T.filter(s=>s.cls===g).map(s=>`<option value="${esc(s.k)}">${esc(SR.lab(s.k))}</option>`).join('')}</optgroup>`).join('');
  const old=[...new Set(L.filter(x=>x.why==='old'&&RK.at(x.cls,x.no)).map(x=>x.cls))],W={old:'예전에 쓴 기록',skip:'채점에서 뺀 답안',gone:'지운 답안'};
  return`<div class="srown"><div class="f"><b>누구의 기록인지 확인해 주세요 (${L.length}건)</b>${old.map(c=>`<button class="btn ghost sm" onclick="RK.all(${ja(c)})">${esc(c)} 모두 지금 차례대로</button>`).join('')}</div>
   <small class="hint">잘못된 학생에게 붙지 않게 따로 두었습니다. 고르기 전에는 나이스·세특 쓰기로 넘어가지 않습니다.${L.some(x=>x.why==='skip')?' 뺀 답안을 다시 넣으면 그 학생에게 저절로 돌아갑니다.':''}</small>
   ${L.map(x=>{const p=x.why==='old'?RK.at(x.cls,x.no):null;return`<div class="r"><span><b>${esc(x.cls)} ${x.no?x.no+'번째':''} ${esc(x.name)}</b> <small>${W[x.why]}${p?` · 지금 그 차례: ${esc(SR.lab(p.pid))}`:''}</small><br>${esc(String(x.sek?.t||'').slice(0,110))}${x.memo?` <small>메모: ${esc(String(x.memo).slice(0,60))}</small>`:''}</span><select aria-label="이 기록의 학생" onchange="RK.pick(${ja(x.id)},this.value)"><option value="">학생 고르기…</option>${opt(x.cls)}</select><button class="btn ghost sm" onclick="RK.del(${ja(x.id)})">지우기</button></div>`}).join('')}</div>`},
 badge(){const b=$('#srb0');if(b){const n=WSCUR&&S.kind!=='exam'?RK.loose().length:0;b.textContent='📝 자기 보고서·세특'+(n?` · 확인 ${n}`:'')}}
};
