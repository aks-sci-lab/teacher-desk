/* 🧮 요소 점수의 합과 총점(2026-12-28 진짜 AI 시험: 묶음 채점 130답안 중 6답안에서 AI 가 총점을 요소 합과 다르게 적어 학생이 손해를 봄)
   AI 가 적은 총점을 믿지 않고 앱이 요소 점수를 더함. 요소가 빠졌거나 배점과 안 맞으면 조용히 고치지 않고 '모호'로 보여 줌.
   이미 저장된 점수는 저절로 안 바꿈 — 보기 'sum' 으로 모아 보이고 선생님이 고름(r.sumOk = 선생님이 맞다고 한 점수). 루브릭은 rubFix 가 이미 더함 */
var ES={
 sum:(E,q)=>Math.min(+q.pts,r2(E.reduce((a,e)=>a+(+e.got||0),0))),
 nos:q=>[...new Set([...String(q.ans||'')].filter(c=>CIRC.includes(c)))],
 /* 배점과 안 맞는 요소: 점수가 숫자가 아님·음수·요소 배점보다 큼·0.5 단위가 아님(normElems 가 고쳐 넣어 합이 달라짐) */
 odd:e=>{const g=e.got===''||e.got==null?NaN:+e.got,m=+e.max;return!isFinite(g)||!isFinite(m)||g<0||g>m||half(g)!==g},
 /* AI 답 d 와 다듬은 요소 E → {score, why}. why 가 있으면 선생님이 볼 것 */
 judge(q,d,E){const ai=d.score===''||d.score==null||!isFinite(+d.score)?null:Math.max(0,Math.min(+q.pts,half(+d.score))),N=ES.nos(q);
  if(!E)return{score:ai??0,why:!d.comment&&N.length>1?'AI가 요소별 점수를 적지 않아 총점이 맞는지 볼 수 없어요':''};
  const s=ES.sum(E,q),M=r2(E.reduce((a,e)=>a+e.max,0)),bad=d.elems.filter(e=>e&&typeof e=='object'&&ES.odd(e)).length;
  if(!bad&&M===+q.pts)return{score:s,why:ai!=null&&ai!==s&&dedMode(q)?`감점이 요소 점수에 다 들어갔는지 봐 주세요(AI가 적은 총점 ${ai}점, 요소 합 ${s}점)`:''};
  if(!bad&&M>+q.pts&&(ai==null||ai===s))return{score:s,why:''};/* 여럿 중 골라 쓰는 문항처럼 배점 합이 더 큰 기준 */
  const miss=N.filter(n=>!E.some(e=>e.no.includes(n)));
  return{score:ai??s,why:(bad?'요소 배점과 맞지 않는 요소 점수가 있어요':M<+q.pts?`빠진 요소가 있는 것 같아요${miss.length?`(${miss.join('')})`:''} — 요소 배점 합 ${M}점, 문항 배점 ${q.pts}점`:`요소 배점 합 ${M}점이 문항 배점 ${q.pts}점과 달라요`)+` (AI가 적은 총점 ${ai??'없음'}, 요소 합 ${s}점)`}},
 /* 루브릭: 합은 rubFix 가 냄. AI 가 수준을 안 고른 요소는 0점으로 더해지므로 알림(빈 답안·모름은 comment 를 앱이 적어 둠) */
 rubMiss(r,d){const L=d.comment?[]:(r.elems||[]).filter(e=>e.got==null).map(e=>e.no);return L.length?`AI가 ${L.join(' ')} 요소의 수준을 고르지 않았어요 — 직접 골라 주세요`:''},
 /* gSet 에서: 점수를 정하고, 볼 것이 있으면 모호로. ambSum = AI 가 아니라 이 셈 때문에만 붙은 모호 */
 fix(r,q,d){const J=isRub(q)?{score:r.score,why:ES.rubMiss(r,d)}:ES.judge(q,d,r.elems);r.score=J.score;delete r.sumOk;delete r.ambSum;if(!J.why)return;if(!r.amb)r.ambSum=true;r.amb=true;r.ambWhy=[r.ambWhy,J.why].filter(Boolean).join(' · ')},
 /* 저장된 점수가 요소 합과 다른가 */
 diff:(r,q)=>!!r&&!isRub(q)&&!!r.rv&&!!r.elems?.length&&r.score!==''&&r.score!=null&&+r.score!==ES.sum(r.elems,q),
 /* 그중 선생님이 볼 것: 손으로 넣은 점수·맞다고 한 점수는 뺌(판정만 한 답안은 AI 점수라 봄) */
 off:(r,q)=>ES.diff(r,q)&&r.sumOk!==+r.score&&!(r.tEdit&&!r.ruling),
 count(){let n=0;for(const p of S.pages)if(!p.skip)for(const q of S.qs)if(ES.off(p.res?.[q.id],q))n++;return n},
 bar(){const n=$('#ff').value==='sum'?0:ES.count();return n?`<div class="ambw esbar">🧮 저장된 점수가 요소 점수의 합과 다른 답안이 <b>${n}건</b> 있어요. 점수는 바꾸지 않고 그대로 두었습니다. <button class="btn sm" onclick="ES.show()">모아 보기</button></div>`:''},
 show(){S.cur='';$('#qf').value='';$('#pf').value='';$('#tf').value='';PAT=null;fnGo('sum')},
 row(r,q,a){if(!ES.off(r,q))return'';const s=ES.sum(r.elems,q);
  return`<div class="ambw">🧮 요소 점수를 더하면 <b>${s}점</b>인데 저장된 점수는 <b>${r.score}점</b>이에요.<div class="ambd"><button class="btn sm grn" onclick="upd(${a},'score',${s})">${s}점으로 바꾸기</button><button class="btn ghost sm" onclick="ES.keep(${a})">지금 ${r.score}점이 맞아요</button></div></div>`},
 /* 선생님이 손으로 넣은 점수가 요소 판정과 어긋난 답안(12-28 점검 145): 옛 '상 수준'은 점수와 반대로 읽히므로 근거표·확인집·세특에 쓰지 않음.
    저장해 두지 않고 그때그때 셈 → 예전에 고친 답안도 함께 바로잡힘. 데스크 [세특 쓰기]도 같은 셈(desk/seteuk.py _hand) */
 hand(r,q){if(!r?.tEdit&&!(r?.sumOk!=null&&+r.sumOk===+r.score)||!r.elems?.length)return false;if(r.score===''||r.score==null)return!!r.tEdit;
  const s=r2(r.elems.reduce((a,e)=>a+(+e.got||0),0));return+r.score!==s&&+r.score!==Math.min(+q.pts,s)&&(isRub(q)||!r.ruling||+r.sumOk===+r.score)},
 HAND:'선생님이 점수를 직접 정해, 그 점수와 맞지 않는 요소별 판정은 싣지 않았습니다.',
 /* 평가별 세특에 보낼 채점 근거(12-28 진짜 AI 재시험): 기준표의 수준 설명에 '엑셀 그래프나 표준편차 등' 같은 보기가 있으면 AI 가 학생이 한 일로 옮겨 적음
    → 그 학생을 보고 적은 의견(why)을 보내고, 의견이 없을 때만 보기가 없는 설명을 보냄. 선생님이 점수를 바꾼 요소의 옛 의견은 고친 점수와 반대일 수 있어 뺌 */
 EX:/예\s*[:)）]|예를\s*들|예시|[가-힣]\s*등(?![가-힣])|등(?:의|을|를|으로|에|과|이|은)\s|또는|혹은|이나\s|거나\s|[가-힣]나\s|\//,
 why:e=>e.ai!=null&&e.got!==e.ai?'':String(e.why||'').trim().slice(0,120),
 ev(r,q){if(ES.hand(r,q))return' · 요소 수준 없음(선생님이 점수를 고침)';const E=r.elems||[];
  if(isRub(q)&&E.length)return' · '+E.map((e,j)=>{const R=q.rub[j]||{},w=ES.why(e),d=String((R.lv||[]).find(l=>l.n===e.lv)?.d||'').trim();return`${R.name||e.no} ${e.lv||'-'}${w?` — 채점 의견: ${w}`:d&&!ES.EX.test(d)?`(${d.slice(0,120)})`:''}`}).join(', ');
  const c=E.some(e=>e.ai!=null&&e.got!==e.ai)?E.map(e=>ES.why(e)&&`${e.no} ${ES.why(e)}`).filter(Boolean).join(' / '):isRub(q)?'':String(r.comment||'');return c?' · 채점 의견: '+c.slice(0,240):''},
 note:(r,q)=>ES.hand(r,q)?`<div class="ambw">✍ 선생님이 정한 점수가 요소 판정과 맞지 않아요. 근거표·감점자 확인집·세특에는 고친 점수만 나가요. 판정도 남기려면 요소 줄의 단추로 골라 주세요.</div>`:'',
 /* 요소가 하나인 기준표에 그 수준의 점수를 넣으면 판정도 그 수준으로 */
 lv(q,v){const L=isRub(q)&&q.rub?.length===1?q.rub[0].lv||[]:[];return L.find(l=>l.pts!==''&&+l.pts===+v)},
 /* 빠른 점수 단추(151): 기준표는 그 수준의 점수만, 요소가 여럿이면 바로 옆 요소 줄 단추를 씀 */
 qb(q,a,then=''){const V=isRub(q)?q.rub?.length===1?(q.rub[0].lv||[]).filter(l=>l.pts!=='').map(l=>+l.pts):[]:[q.pts,q.pts/2,0];
  return V.length?`<div class="qb">${[...new Set(V)].map(v=>`<button onclick="upd(${a},'score',${v})${then}">${v}점</button>`).join('')}</div>`:''},
 keep(i,qid){const r=S.pages[i]?.res[qid];if(!r)return;r.sumOk=+r.score;if(r.ambSum)r.checked=true;save();render();msg(`${lab(i)} ${qid}번 ${r.score}점을 그대로 둡니다.`)}
};
