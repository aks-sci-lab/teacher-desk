// 업무 데스크에서 채점 칸 주소 끝으로 보내는 두 가지 신호(2026-12-11).
// - #ws=<평가 번호>&cls=<반>: [평가] 한눈에 보기 칸을 누름 → 그 채점 평가를 바로 엶. 반 칸을 눌렀으면 그 반으로(12-28 점검 48)
// - #take=<작업대 번호>&n=<매번 새 수>: 작업대 [📥 채점으로 넘기기](M4-3) → 태블릿 답을 받아 그 평가에 넣음(19-tablet.js 의 TK.take)
// 첫 평가 목록(homeOpen)이 다 그려진 뒤에 읽음. 주소 끝만 읽으므로 다른 창의 알림(postMessage)은 받지 않음.
// 읽은 뒤에는 주소 끝을 지워 같은 신호를 다시 보내도 받게 함(n 은 같은 작업대를 두 번 넘길 때 주소가 바뀌게 하는 수).
async function deskOpenWs(){if(!deskOpenWs.ready)return;const h=location.hash,m=/^#ws=([A-Za-z0-9_-]{1,80})(?:&cls=([^&]{1,200}))?$/.exec(h),fr=/^#from=(\d{1,9})(?:\.(\d{1,9}))?(?:&n=[A-Za-z0-9]{1,24})?$/.exec(h),t=/^#take=(\d{1,9})(?:&n=[A-Za-z0-9]{1,24})?$/.exec(h);if(!m&&!t&&!fr)return;
 history.replaceState(null,'',location.pathname+location.search);
 deskOpenWs.no=(deskOpenWs.no||0)+1;deskOpenWs.from=null;   // 다른 신호가 오면 앞 평가 번호는 늘 비움
 const d=fr?+fr[1]:0,mine=w=>w&&w.draft!=null&&+w.draft===d,own=d?mine(WSCUR)?WSCUR:WS.list.find(mine):null;   // 이미 이은 채점이 있으면 그것을 엶
 if(fr&&!own){if(!d&&busy)return;   // [출제·채점 앱 열기]인데 채점이 도는 중이면 묻지 않고 그 채점을 그대로 보임
  if(!await deskLeave())return;   // 앞에 열어 둔 다른 채점에 스캔이 들어가지 않게 저장하고 첫 화면으로(작업 중이라 못 나오면 번호도 안 남김)
  if(!d)return;
  deskOpenWs.from={draft:d,area:fr[2]?+fr[2]:null};return}
 if(t)return TK.take(t[1]).catch(e=>appAlert('태블릿 답을 넘겨받지 못했습니다: '+e.message));
 const id=own?own.id:m[1];
 if(!WS.list.some(w=>w.id===id)){appAlert('이어 둔 채점 평가를 찾지 못했습니다. 업무 데스크 [평가] 칸의 ⋯ 에서 다시 이어 주세요.');return}
 let cls='';try{cls=decodeURIComponent(m?.[2]||'')}catch{}
 if(WSCUR&&WSCUR.id===id)return deskCls(cls);
 if(!await deskLeave())return;   // 다른 평가가 열려 있으면 저장하며 목록으로 나온 뒤(작업 중이면 그대로 둠)
 await wsEnter(id);if(WSCUR&&WSCUR.id===id)deskCls(cls)}
// 열려 있는 채점에서 첫 화면으로 나옴 → 나왔으면 true. [활동·루브릭 추가·편집] 창에서 고치던 것이 있으면 먼저 여쭙고, 취소하면 그대로 둠.
// 여쭙는 사이 데스크에서 다른 곳을 눌렀으면(새 신호) 앞 신호는 버림 — 늦게 [확인]을 눌러도 앞 평가 번호가 되살아나지 않게
async function deskLeave(){const no=deskOpenWs.no;if(!(WSCUR||XC||XRC))return true;
 if(typeof ED!=='undefined'&&ED&&$('#ed').open){await(deskLeave.q=deskLeave.q||edClose().finally(()=>{deskLeave.q=null}));/* 여쭙는 사이 신호가 또 와도 한 번만 물음 */if($('#ed').open)return false}
 if(deskOpenWs.no!==no)return false;
 await homeOpen();return !(WSCUR||XC||XRC)&&deskOpenWs.no===no}
// #from=<작업대 번호>.<계획서 줄>(0 = 그냥 들어옴): 이어 둔 채점이 없는 평가의 ④ 채점에서 들어옴 → 이때 새로 만드는 첫 수행평가를 그 평가에 이음(점검 66, 데스크 linked_ws 가 draft·area 로 찾음).
// 그 평가에 이은 채점이 이미 있으면 건드리지 않음
function deskFrom(w){const f=deskOpenWs.from;if(!f||w.kind!=='perf')return w;deskOpenWs.from=null;
 if(!WS.list.some(x=>x.draft!=null&&+x.draft===f.draft)){w.draft=f.draft;if(f.area)w.area=f.area}return w}
// 데스크의 반 이름 '1-3' 과 채점 앱 학급 이름('1학년 3반'·'103'·'3반')을 견줌 — 데스크 desk/evalrun.py norm_class 와 같은 규칙
function deskClsKey(t,g=''){t=String(t||'').replace(/\s+/g,' ').trim();const m=/^([1-3]) ?학년 ?(\d{1,2}) ?반?$/.exec(t)||/^([1-3]) ?[-–/] ?(\d{1,2})(?: ?반)?$/.exec(t)||/^([1-3])(\d{2})$/.exec(t),n=/^(\d{1,2}) ?반$/.exec(t);
 return m&&+m[2]>0?`${+m[1]}-${+m[2]}`:n?(g?`${g}-${+n[1]}`:`${+n[1]}반`):t}
function deskCls(want){if(!want||!Array.isArray(S?.pages)||!S.pages.length)return;const k=deskClsKey(want),g=/^([1-3])-/.exec(k)?.[1]||'',c=classes().find(x=>deskClsKey(x,g)===k);
 setCls(c||'');if(!c)msg(`${want} 답안은 아직 없어서 전체 학급을 보여 드려요.`)}
{const _homeOpen=homeOpen;homeOpen=function(...a){const r=_homeOpen.apply(this,a);if(!deskOpenWs.ready)Promise.resolve(r).then(()=>{deskOpenWs.ready=true;deskOpenWs()});return r}}
window.addEventListener('hashchange',deskOpenWs);
// 오래 걸리는 일(채점·전사, AI 채팅 답)이 도는지 데스크에 알림 → 도는 동안 다른 메뉴로 가도 데스크가 이 칸을 지우지 않음(12-28).
// - 켜짐은 go() 가 켜는 그 자리에서: 시작할 때 화면 계산이 바빠 시계(0.4초)가 1~2초 밀리는 사이 다른 메뉴로 가면 끊겼음. 꺼짐은 이어지는 일이 있을 수 있어 두 번 보고
// - ask: 답을 기다리는 창(물음·오류·이름 가림 확인·비밀번호)이 떠서 멈춰 있는지. 이 칸이 숨어 있으면 데스크가 알려 줌
const deskAsk=()=>!!document.querySelector('dialog.appdlg[open],#nmkd[open],#rd[open],#xpwd[open]');
if(window.parent!==window){let told='',off=0;const run=()=>busy||GA.busy||XA.busy||QC.busy,tell=()=>{const on=!!run(),ask=on&&deskAsk();if(told===on+'|'+ask)return;told=on+'|'+ask;window.parent.postMessage({type:'td-exam-busy',busy:on,ask},'*')};
 setInterval(()=>{off=run()?0:off+1;if(!off||off>1)tell()},400);
 const _begin=RUN.begin;RUN.begin=function(...a){tell();return _begin.apply(this,a)}}

// 명렬이 비었으면 업무 데스크에 넣어 둔 우리 반 학생으로 채움(2026-12-15 전체 점검 어색 1 '명렬 없음').
// 그 학년 명렬이 이미 있으면 건드리지 않음. 데스크 안에서 열었을 때만(이 PC 안 두 번째 문 /desk/roster), AI 로는 안 보냄.
{const _ensure=NM.ensure;NM.ensure=async function(...a){const r=await _ensure.apply(this,a);
 const E=window.EVALAI_DESKTOP;if(NM.ensure.tried||!(E&&E.store&&E.token))return r;NM.ensure.tried=true;
 try{const d=await(await fetch('/desk/roster',{headers:{Authorization:'Bearer '+E.token}})).json(),L=Array.isArray(d.rows)?d.rows:[];
  if(L.length&&!NM.all().some(x=>x.g===L[0].g)){NM.G=NM.all().concat(L);await tx('k','readwrite',s=>{s.put(NM.G,'ROSTER')},DBM)}}catch{}
 return r}}
// 새 평가·평가 정보 창의 과목 칸 아래에 업무 데스크 [평가]의 그 학기 과목을 칩으로(2026-12-28). 누르면 과목·학년이 채워지고, 직접 쳐도 됨.
// 학년도·학기를 바꾸면 그 학기 과목으로 다시. 과목이 없거나 데스크 밖이면 아무것도 안 보임
async function deskSubj(){const E=window.EVALAI_DESKTOP,i=$('#wsj'),y=$('#wsy'),t=$('#wss');if(!i||!y||!(E&&E.store&&E.token))return;
 const box=document.createElement('div');box.className='f';box.id='wsjs';i.closest('.f').after(box);
 const pick=r=>{const g=$('#wsg');i.value=g||!r.grade?r.name:`${r.name} ${r.grade}학년`;if(g)g.value=r.grade;i.focus()};
 const draw=async()=>{const no=deskSubj.no=(deskSubj.no||0)+1;let L=[];
  if(y.value)try{const d=await(await fetch(`/desk/subjects?year=${y.value}&term=${t.value}`,{headers:{Authorization:'Bearer '+E.token}})).json();if(Array.isArray(d.rows))L=d.rows}catch{}
  if(no!==deskSubj.no)return;   // 그 사이 다른 학기를 골랐거나 창을 새로 엶
  box.replaceChildren(...L.map(r=>{const b=document.createElement('button');b.type='button';b.className='chip';b.style.minHeight='30px';b.textContent=r.name+(r.grade?` ${r.grade}학년`:'');b.onclick=()=>pick(r);return b}));box.hidden=!L.length};
 y.addEventListener('change',draw);t.addEventListener('change',draw);await draw()}
// 업무 데스크 안에서는 데스크 머리줄('채점·출제')이 이미 있어 첫 화면 큰 제목 '통합 평가 도우미'를 감춤(2026-12-15 전체 점검 어색 8 머리 두 겹).
if(window.EVALAI_DESKTOP){const st=document.createElement('style');st.textContent='.hm>header{display:none}#home{padding-top:16px}';document.head.append(st)}
