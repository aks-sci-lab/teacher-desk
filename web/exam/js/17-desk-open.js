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
