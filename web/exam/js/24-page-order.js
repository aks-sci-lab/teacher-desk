/* 📑 반 전체가 뒤쪽부터 스캔된 묶음 (2026-12-28 점검: '뒤쪽, 앞쪽' 차례로 스캔하면 첫 장이 빠진 것으로 보고 한 학생의 앞쪽과 다음 학생의 뒤쪽을 묶어, 점수가 다른 학생에게 갈 수 있었음)
   스캔이 1쪽 아닌 쪽으로 시작하면 두 가지로 읽힘: 모든 학생이 그 차례(2·1, 3·2·1 …)거나, 첫 학생의 앞쪽이 빠졌거나.
   쪽 모양만으로는 알 수 없으므로 짐작하지 않고 두 가지 묶음을 그림으로 보여 주고 선생님이 고름 */
Object.assign(PF,{
 /* 스캔이 되풀이되는 차례를 찾아 가장 덜 어긋나는 시작 쪽을 고름 → [시작 차례, 그 차례로 묶은 결과] 또는 null(1쪽부터 시작하는 보통 스캔) */
 orderAlt({A,P,G,d,dec,isB}){const T=d.path.map((j,t)=>({j,t})).filter(x=>x.j>=0),N={};if(T.length<=P)return null;
  for(let i=0;i+P<=T.length;i++){const W=T.slice(i,i+P).map(x=>x.j);if(new Set(W).size<P)continue;const z=W.indexOf(0),k=[...W.slice(z),...W.slice(0,z)].join();N[k]=(N[k]||0)+1}
  const top=Object.entries(N).sort((a,b)=>b[1]-a[1])[0];if(!top)return null;const C=top[0].split(',').map(Number),first=(T.find(x=>!isB(x.t))||T[0]).j;
  let best=null;for(let r=0;r<P;r++){const O=[...C.slice(r),...C.slice(0,r)],e=dec(O),v=e.cost*A.length-(O[0]===first?.05:0);if(!best||v<best.v)best={v,O,e}}
  const{O,e}=best;if(O[0]===0)return null;
  const g=[],drops=[];let cur=null;e.path.forEach((j,t)=>{if(j<0){drops.push(A[t]);return}if(!cur||e.start[t]){cur=new Array(P).fill(null);g.push(cur)}cur[O[j]]=A[t]});
  const key=X=>X.map(x=>x.filter(Boolean).map(a=>A.indexOf(a)).sort((a,b)=>a-b).join('+')).sort().join(' ');if(key(g)===key(G))return null;
  return{O,G:g,drops,gain:d.cost*A.length-best.v}},
 async orderAsk(x){const now={G:x.G,drops:x.drops},alt=PF.orderAlt(x);if(!alt||alt.gain<0)return now;return await PF.orderDlg(x,alt)?{G:alt.G,drops:alt.drops}:now},
 /* 두 묶음을 나란히 보이고 고르게 함 → true: 모든 학생이 이 차례. 고르기 전에는 닫히지 않음(짐작해 묶지 않기 위해) */
 orderDlg({A,P,G},alt){return new Promise(done=>{const d=document.createElement('dialog');d.className='appdlg pord';d.setAttribute('aria-label','학생별 쪽 묶음 고르기');
  const at=g=>Math.min(...g.filter(Boolean).map(a=>A.indexOf(a))),miss=X=>X.reduce((n,g)=>n+g.filter(a=>!a).length,0),name=A[0].rec.n>1?A[0].rec.file:A[0].cls||'',
   pic=(a,k)=>a?`<figure><img src="${a.rec.img}" alt=""><figcaption>스캔 ${A.indexOf(a)+1}번째 · ${k+1}쪽</figcaption></figure>`:`<figure class="no"><div>📭<br>빠진 쪽</div><figcaption>${k+1}쪽</figcaption></figure>`,
   card=(v,h,t,X)=>`<section><h4>${h}</h4><p>${t}</p>${[...X].sort((a,b)=>at(a)-at(b)).slice(0,2).map((g,i)=>`<div class="pog"><b>학생 ${i+1}</b><div>${g.map(pic).slice(0,4).join('')}</div></div>`).join('')}<small>학생 ${X.length}명 · 빠진 쪽 ${miss(X)?miss(X)+'장':'없음'}</small><button class="btn" data-v="${v}">이렇게 묶기</button></section>`;
  d.innerHTML=`<h3 tabindex="-1" autofocus style="outline:0">📑 어느 쪽이 맞나요?</h3><p>${name?`<b>${esc(name)}</b>: `:''}스캔이 1쪽이 아니라 ${alt.O[0]+1}쪽으로 시작합니다. 한 학생의 쪽끼리 묶인 것을 골라 주세요. 잘못 묶으면 점수가 다른 학생에게 갑니다.</p><div class="poc">${card(1,'모든 학생이 이 차례로 스캔됨',`학생마다 ${alt.O.map(k=>k+1+'쪽').join(', ')} 차례`,alt.G)}${card(0,'첫 학생의 앞쪽이 빠짐','다음 장부터 새 학생',G)}</div>`;
  let v=null;d.addEventListener('click',e=>{const b=e.target.closest('button[data-v]');if(b){v=b.dataset.v==='1';d.close()}});d.addEventListener('cancel',e=>e.preventDefault());d.addEventListener('close',()=>{if(v===null){d.showModal();return}d.remove();done(v)});
  document.body.append(d);d.showModal();msg('학생별 쪽 묶음을 골라 주세요. 고르기 전에는 묶지 않습니다.')})}});
