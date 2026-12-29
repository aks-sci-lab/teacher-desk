// ✅ 평가 (0.6.124, 메뉴 이름 [평가]) — V1(선생님 2026-12-07 "일단 이렇게 가고 시뮬레이션 할 때 추가 점검")부터 세 화면을 한 칸에서 바꿔 끼움:
//   평가 홈(evalhome.js): 과목 칩 → 학기 평가계획서 → 내 담당 영역 줄만 평가 카드(4단계 막대·다음 할 일)
//   평가 하나(evalwb.js): 머리 줄 [← 과목] + 4단계 준비·만들기·진행·채점
//   채점 앱(web/exam, 2026-12-08 부터 데스크에서 직접 고침 — 예전 exam_manage 사본): 평가 하나의 '채점' 단계, 또는 지필 카드에서 따로
// 채점 앱은 데스크와 다른 주소(포트+1)에서 열려 데스크 자료를 만질 수 없고, 채점 자료는 이 PC 브라우저에만 저장됩니다.
// 평가 화면은 교육과정 화면 틀(.cur-pane)과 떼어 .eval-pane 을 쓰고, 채점 앱 머리 줄만 같은 .cur-bar 부품을 씀.
import { el, clear, emptyState, toast } from '../ui.js';
import { api } from '../api.js';
import { IS_WEB, examOrigin } from '../desk-link.js';
import { openDataWindow } from '../datawin.js';
import { openTab, on, setBadge } from '../shell.js';
import { openSettings } from '../lazyviews.js';
import { store } from '../store.js';
import { askExamAi } from '../examconsent.js';
import { createWorkbench } from './evalwb.js';
import { createHome } from './evalhome.js';
import { createDash } from './evaldash.js';

const examUrl = () => `${examOrigin()}/exam/`;
let syncActive = null;   // 탭이 바뀔 때 작업대가 채팅창 단추를 올리고 내림
let live = null;         // 열려 있는 [평가] 화면 { wb, pane } — 다른 메뉴에서 문서를 보낼 때 씀
on('tab', () => syncActive?.());
// 평가 앱 옮기기 M2: 채점 앱(다른 주소 칸)의 [⚙ 업무 데스크 AI 설정 열기] → 설정 → AI 를 엶. 채점 주소에서 온 이 한 가지 알림만 받음
window.addEventListener('message', e => {
    if (e.origin !== examOrigin()) return;
    if (e.data?.type === 'td-exam-open-ai-settings') openSettings('ai');
    if (e.data?.type === 'td-exam-mk-cancel') live?.closeMake();   // [문항 출제] 창 [취소] → 누르기 전 평가 화면으로
    if (e.data?.type === 'td-exam-busy') live?.ai.setBusy(!!e.data.busy, !!e.data.ask);   // 17-desk-open.js: 채점 등 오래 걸리는 일이 도는지
});

function evalAiPane() {
    const url = examUrl();
    let frame = null;
    let busy = false;
    let asking = false;   // 채점 앱에 답을 기다리는 창(물음·오류·이름 가림 확인)이 떠 있음
    const nudge = (text, kind) => toast(text, kind, 8000, { key: 'exam-bg', action: { label: '채점 보기', onClick: () => { openExamTab(); live?.showAi(); } } });
    const back = el('button.btn.small', { type: 'button', hidden: true }, '← 평가 홈');
    const box = el('div.exam-evalai');
    const slot = el('span.exam-take');   // 태블릿 평가의 [📥 다시 넘기기] 자리(evalwb-take.js)
    const bar = el('div.cur-bar',
        el('div.cur-bar-left', back, el('b', '채점·출제'), el('span.small.muted', `업무 데스크 ${store.state?.version || ''}`),
            el('span.small.muted.cur-note', '평가 자료는 이 PC(업무 데스크)에 저장 · 평가마다 ⋯ 관리 → 💾 백업 저장 권장')),
        el('div.cur-bar-acts', slot,
            el('button.btn.small', { type: 'button', title: '평가 화면만 다시 불러오기', hidden: IS_WEB, onclick: () => { if (frame) frame.src = url; } }, '↻ 새로고침'),
            el('button.btn.small', { type: 'button', title: '넓게 쓰고 싶을 때 새 창으로 (같은 자료 — 한 번에 한 창에서만 쓸 수 있음)', onclick: () => (IS_WEB ? openDataWindow(url, 'td-evalai', '채점') : window.open(url, '_blank')) }, '↗ 새 창에서 열기')));
    box.append(bar);
    return {
        box,
        // 평가 홈에서 따로 열 때만 [← 평가 홈] (평가 하나 안에서는 4단계 막대로 오감)
        setBack(fn) { back.hidden = !fn; back.onclick = fn; },
        // 처음 볼 때만 불러옴(준비·만들기·진행만 쓰는 날엔 채점 앱을 켜지 않음)
        // ws = 바로 열 채점 평가(12-11 한눈에 보기 칸), cls = 그 안에서 볼 반(12-28) — 주소 끝 #ws=…&cls=… 를 채점 앱(17-desk-open.js)이 읽어 엶
        // from = 이어 둔 채점이 없는 평가 { draft, area }: 앞에 열어 둔 다른 채점을 닫고 첫 화면을 보이며, 여기서 새로 만드는 채점을 그 평가에 이음(점검 66). 평가의 ④ 가 아니면 #from=0 으로 앞 평가 번호를 비움
        // (안 비우면 다른 활동의 점수가 앞 평가로 감). 웹 화면은 창이 따로라 비우지 못할 수 있어 저절로 잇지 않음
        load(ws = '', cls = '', from = null) {
            askExamAi();   // AI 를 끈 채 한 번 열었다가 켜고 다시 와도 동의를 물음(점검 115)
            go(ws ? `#ws=${encodeURIComponent(ws)}${cls ? `&cls=${encodeURIComponent(cls)}` : ''}` : IS_WEB ? '' : `#from=${from ? Number(from.draft) : 0}${from?.area ? `.${Number(from.area)}` : ''}&n=${Date.now().toString(36)}`);
        },
        // [문항 출제]: 채점 앱이 그 시험의 출제 팝업을 띄움(25-make-items.js). area = 계획서 지필 줄(0 = 창에서 고름)
        make(area, y, t) { askExamAi(); go(`#mk=${Number(area) || 0}${y && t ? `&y=${Number(y)}&t=${Number(t)}` : ''}&n=${Date.now().toString(36)}`); },
        // 태블릿 답 넘기기(M4-3): 채점 앱이 작업대 평가 draft 의 답을 받아 감. n = 매번 새 수(같은 평가를 다시 넘겨도 주소가 바뀌게)
        take(draft) { go(`#take=${Number(draft)}&n=${Date.now().toString(36)}`); },
        // 채점이 도는 중이면 다른 메뉴로 가도 이 화면을 지우지 않음(openExamTab 의 keep)
        get busy() { return busy; },
        get on() { return !!frame && !IS_WEB; },
        setBusy(now, ask = false) {
            const done = busy && !now;
            const more = ask && !asking;
            busy = now;
            asking = ask;
            this.mark();
            if (more) this.askNote();
            else if (done && !box.offsetParent) nudge('채점 앱에서 하던 일이 끝났어요.', 'success');
        },
        // 채점 칸이 안 보이는 동안 물음 창이 떠 있으면: 창이 뜬 때와 메뉴를 옮길 때마다 알리고, 왼쪽 [평가]에 빨간 숫자
        askNote() { if (asking && !box.offsetParent) nudge('채점 앱에 확인하실 창이 떠 있어요. 답하시면 이어서 해요.', 'info'); },
        mark() { setBadge('exam', asking && !box.offsetParent ? 1 : 0); },
        setTake(node) { clear(slot, node); },
    };
    function go(hash) {
        if (frame && IS_WEB) { if (hash) openDataWindow(url + hash, 'td-evalai', '채점'); return; }
        if (frame) { if (hash) frame.src = url + hash; return; }
        if (IS_WEB) {
            if (hash) openDataWindow(url + hash, 'td-evalai', '채점');
            // 웹 화면(웹 게시 H2)에서는 채점 앱(127.0.0.1 의 다른 문)을 칸 안에 넣지 못해 따로 창으로 엶. 자료는 12-10 부터 PC 쪽(desk.db)이라 같음
            frame = emptyState('채점 화면은 따로 창에서 열려요. 자료는 이 PC 에 있어 어느 창에서 열어도 같아요.', {
                label: '채점 창 열기', onClick: () => openDataWindow(url, 'td-evalai', '채점'),
                hint: '창을 닫아도 자료는 그대로예요.' });
            box.append(frame);
            return;
        }
        frame = el('iframe.cur-frame', { src: url + hash, title: '채점·출제' });
        box.append(frame);
    }
}

// opts.area = 계획서 영역 줄 번호(2026-12-09, [수업] 메뉴 등에서 그 평가를 바로 엶). 붙은 평가가 없으면 평가 홈에 알림.
export function openExam(opts = {}) {
    const r = openExamTab();
    if (opts && Number.isInteger(opts.area) && opts.area > 0) setTimeout(() => openArea(opts.area), 0);
    return r;
}
async function openArea(area) {
    if (!live) return;
    try {
        const { drafts } = await api.get('/api/evalwb');
        const d = (drafts || []).find(x => x.area_id === area);
        if (d) await live.wb.openDraft(d.id);
        else toast('이 평가 줄에는 아직 만든 평가가 없어요. 평가 홈 카드에서 [평가 만들기]를 눌러 주세요.');
    } catch (e) {
        toast(e.message || String(e), 'error');
    }
}
function openExamTab() {
    let hostPane = null;
    let wb = null;
    return openTab({
        id: 'exam',
        title: '평가',
        menu: true,
        wide: true,
        // 채점이 도는 중에 다른 메뉴로 가면 화면을 숨겨만 두고(채점은 이어짐), 돌아오면 보던 그대로
        keep: () => live?.pane === hostPane && !!live?.ai.busy,
        onPark() {
            wb?.flush();
            wb?.setActive(false);
        },
        onBack() { live?.back(); },
        onClose() {
            if (live?.pane === hostPane) live = null;
            setBadge('exam', 0);
            hostPane?.classList.remove('eval-pane');
            hostPane = null;
            wb?.setActive(false);
            wb?.flush();
            wb?.destroy();   // 창 듣기·크기 지켜보기를 거둠 (평가를 열 때마다 쌓이지 않게)
            wb = null;
        },
        render(pane) {
            hostPane = pane;
            pane.classList.add('eval-pane');
            const ai = evalAiPane();
            let view = 'home';
            let homeView = 'dash';   // 평가 첫 화면: 'dash' 한눈에 보기(12-11) | 'plan' 과목별 계획서(createHome)
            let step = 'build';
            const visible = () => pane.isConnected && pane.offsetParent !== null;
            const sync = () => { wb.setActive(visible() && view === 'eval' && step !== 'grade'); setTimeout(() => ai.mark(), 0); };
            const showHome = (to = homeView) => {
                wb.flush();
                view = 'home';
                homeView = to;
                dash.node.hidden = to !== 'dash';
                home.node.hidden = to !== 'plan';
                wb.node.hidden = true;
                ai.box.hidden = true;
                (to === 'dash' ? dash : home).refresh();
                sync();
            };
            const showEval = () => {
                view = 'eval';
                home.node.hidden = true;
                dash.node.hidden = true;
                wb.node.hidden = false;
                wb.solo(false);
                ai.setBack(null);
                sync();
            };
            if (wb) { wb.flush(); wb.destroy(); }   // 다시 그릴 때 앞 작업대 정리
            wb = createWorkbench({
                onBack: () => showHome(),
                onOpen: showEval,
                onStep: id => { step = id; sync(); },
                side: ai,
            });
            // 채점 앱을 평가 홈 대신 꽉 차게(평가 하나의 채점 단계와 같은 칸을 그 자리에서 씀 — 옮겨 붙이면 하던 채점이 끊김). ws 가 있으면 그 채점 평가를 바로 엶
            const openEvalAi = (ws = '', cls = '') => {
                soloAi();
                ai.load(typeof ws === 'string' ? ws : '', cls);
                sync();
            };
            const makeItems = (area, y, t) => { soloAi(); ai.make(area, y, t); sync(); };
            const soloAi = () => {
                view = 'evalai';
                home.node.hidden = true;
                dash.node.hidden = true;
                wb.node.hidden = false;
                wb.solo(true);
                ai.setTake(null);
                ai.setBack(() => showHome());
            };
            // 알림 [채점 보기]: 평가 첫 화면이나 다른 평가를 보던 중이면 채점 칸을 다시 불러오지 않고 그대로 앞으로
            const showAi = () => { if (ai.on && !ai.box.offsetParent) { soloAi(); sync(); } };
            const openEval = (id, st, cls) => wb.openDraft(id, st, cls);
            const home = createHome({ openEval, openEvalAi, makeItems, makeNew: o => wb.makeNew(o), onDash: () => showHome('dash') });
            const dash = createDash({ openEval, makeItems: (y, t) => makeItems(0, y, t), makeNew: o => wb.makeNew(o), openWs: (ws, cls) => openEvalAi(ws, cls), openPlan: (sid, y, t) => { if (sid) home.select(sid, y, t); showHome('plan'); } });
            clear(pane, dash.node, home.node, wb.node);
            wb.node.hidden = true;
            showHome();
            live = { wb, pane, ai, showAi, closeMake: () => view === 'evalai' && showHome(), back: () => (view === 'home' ? showHome() : sync()), showEval, goHome: () => visible() && !(view === 'home' && homeView === 'dash') && (showHome('dash'), true) };
            // 다른 메뉴·탭으로 가면 채팅창의 '작업대' 단추를 내림
            syncActive = () => { if (hostPane === pane) { sync(); ai.askNote(); } };
            setTimeout(syncActive, 0);
        },
    });
}

// [문서 작성] 만든 문서·한글 편집기의 [📤 수행평가로 보내기] (0.6.147, D3b): doc = { name, bytes(Uint8Array) }
// [평가] 메뉴를 열고 [평가 만들기] 창(과목·평가를 짐작해 골라 둠, evalnew.js) → 준비 단계 → AI 가 블록·채점 기준표로(채팅창 카드)
export async function sendDocToEval(doc) {
    openExam();
    return live ? live.wb.makeNew({ doc }) : false;
}
// 떠 있는 문서 창의 [수행평가로] (docwin.js, 12-28): 고친 것이 있으면 먼저 저장하고 그 내용으로. 만들고 나면 문서 창은 접어 둠
export async function sendTabToEval(tab) {
    const { savedPlace } = await import('./msgattach.js');
    const p = await savedPlace(tab);
    const name = p.name || (p.output || p.path).split('/').pop();
    if (await sendDocToEval({ name, output: p.output, path: p.path })) tab.win?.minimize();
}

// 평가를 보다가 왼쪽 [평가]를 다시 누름 → 브리핑으로([← 과목]과 같은 길). 갈 곳이 없으면 false
export const examHome = () => !!live?.goHome();

// [평가] 메뉴 등록은 lazyviews.js (처음 열 때 이 파일을 받음, 12-11)
