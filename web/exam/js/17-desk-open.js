// 업무 데스크 [평가] 한눈에 보기에서 칸을 누르면 그 채점 평가를 바로 엶(2026-12-11).
// 데스크가 채점 칸 주소 끝에 #ws=<평가 번호> 를 붙임 → 첫 평가 목록(homeOpen)이 다 그려진 뒤 wsEnter 로 엶.
// 주소 끝만 읽으므로 다른 창의 알림(postMessage)은 받지 않음. 읽은 뒤에는 주소 끝을 지워 같은 평가를 다시 눌러도 열리게 함.
async function deskOpenWs(){if(!deskOpenWs.ready)return;const m=/^#ws=([A-Za-z0-9_-]{1,80})$/.exec(location.hash);if(!m)return;
 history.replaceState(null,'',location.pathname+location.search);
 if(!WS.list.some(w=>w.id===m[1])){appAlert('이어 둔 채점 평가를 찾지 못했습니다. 업무 데스크 [평가] 칸의 ⋯ 에서 다시 이어 주세요.');return}
 if(WSCUR&&WSCUR.id===m[1])return;
 if(WSCUR||XC){await homeOpen();if(WSCUR||XC)return}   // 다른 평가가 열려 있으면 저장하며 목록으로 나온 뒤(작업 중이면 그대로 둠)
 wsEnter(m[1])}
{const _homeOpen=homeOpen;homeOpen=function(...a){const r=_homeOpen.apply(this,a);if(!deskOpenWs.ready)Promise.resolve(r).then(()=>{deskOpenWs.ready=true;deskOpenWs()});return r}}
window.addEventListener('hashchange',deskOpenWs);

// 명렬이 비었으면 업무 데스크에 넣어 둔 우리 반 학생으로 채움(2026-12-15 전체 점검 어색 1 '명렬 없음').
// 그 학년 명렬이 이미 있으면 건드리지 않음. 데스크 안에서 열었을 때만(이 PC 안 두 번째 문 /desk/roster), AI 로는 안 보냄.
{const _ensure=NM.ensure;NM.ensure=async function(...a){const r=await _ensure.apply(this,a);
 const E=window.EVALAI_DESKTOP;if(NM.ensure.tried||!(E&&E.store&&E.token))return r;NM.ensure.tried=true;
 try{const d=await(await fetch('/desk/roster',{headers:{Authorization:'Bearer '+E.token}})).json(),L=Array.isArray(d.rows)?d.rows:[];
  if(L.length&&!NM.all().some(x=>x.g===L[0].g)){NM.G=NM.all().concat(L);await tx('k','readwrite',s=>{s.put(NM.G,'ROSTER')},DBM)}}catch{}
 return r}}
// 업무 데스크 안에서는 데스크 머리줄('채점·출제')이 이미 있어 첫 화면 큰 제목 '통합 평가 도우미'를 감춤(2026-12-15 전체 점검 어색 8 머리 두 겹).
if(window.EVALAI_DESKTOP){const st=document.createElement('style');st.textContent='.hm>header{display:none}#home{padding-top:16px}';document.head.append(st)}
