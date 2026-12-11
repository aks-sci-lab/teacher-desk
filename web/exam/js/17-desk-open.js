// 업무 데스크에서 채점 칸 주소 끝으로 보내는 두 가지 신호(2026-12-11).
// - #ws=<평가 번호>: [평가] 한눈에 보기 칸을 누름 → 그 채점 평가를 바로 엶
// - #take=<작업대 번호>&n=<매번 새 수>: 작업대 [📥 채점으로 넘기기](M4-3) → 태블릿 답을 받아 그 평가에 넣음(18-tablet.js 의 TK.take)
// 첫 평가 목록(homeOpen)이 다 그려진 뒤에 읽음. 주소 끝만 읽으므로 다른 창의 알림(postMessage)은 받지 않음.
// 읽은 뒤에는 주소 끝을 지워 같은 신호를 다시 보내도 받게 함(n 은 같은 작업대를 두 번 넘길 때 주소가 바뀌게 하는 수).
async function deskOpenWs(){if(!deskOpenWs.ready)return;const h=location.hash,m=/^#ws=([A-Za-z0-9_-]{1,80})$/.exec(h),t=/^#take=(\d{1,9})(?:&n=[A-Za-z0-9]{1,24})?$/.exec(h);if(!m&&!t)return;
 history.replaceState(null,'',location.pathname+location.search);
 if(t)return TK.take(t[1]).catch(e=>appAlert('태블릿 답을 넘겨받지 못했습니다: '+e.message));
 if(!WS.list.some(w=>w.id===m[1])){appAlert('이어 둔 채점 평가를 찾지 못했습니다. 업무 데스크 [평가] 칸의 ⋯ 에서 다시 이어 주세요.');return}
 if(WSCUR&&WSCUR.id===m[1])return;
 if(WSCUR||XC){await homeOpen();if(WSCUR||XC)return}   // 다른 평가가 열려 있으면 저장하며 목록으로 나온 뒤(작업 중이면 그대로 둠)
 wsEnter(m[1])}
{const _homeOpen=homeOpen;homeOpen=function(...a){const r=_homeOpen.apply(this,a);if(!deskOpenWs.ready)Promise.resolve(r).then(()=>{deskOpenWs.ready=true;deskOpenWs()});return r}}
window.addEventListener('hashchange',deskOpenWs);
