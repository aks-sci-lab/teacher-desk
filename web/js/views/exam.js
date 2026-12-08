// ✅ 평가 (0.6.124, 메뉴 이름 [평가]) — V1(선생님 2026-12-07 "일단 이렇게 가고 시뮬레이션 할 때 추가 점검")부터 세 화면을 한 칸에서 바꿔 끼움:
//   평가 홈(evalhome.js): 과목 칩 → 학기 평가계획서 → 내 담당 영역 줄만 평가 카드(4단계 막대·다음 할 일)
//   평가 하나(evalwb.js): 머리 줄 [← 과목] + 4단계 준비·만들기·진행·채점
//   채점 앱(EvalAI, aks-sci-lab/exam_manage 내장): 평가 하나의 '채점' 단계, 또는 지필 카드에서 따로
// 채점 앱은 데스크와 다른 주소(포트+1)에서 열려 데스크 자료를 만질 수 없고, 채점 자료는 이 PC 브라우저에만 저장됩니다.
// 평가 화면은 교육과정 화면 틀(.cur-pane)과 떼어 .eval-pane 을 쓰고, 채점 앱 머리 줄만 같은 .cur-bar 부품을 씀.
import { el, clear, emptyState } from '../ui.js';
import { IS_WEB, examOrigin } from '../desk-link.js';
import { openDataWindow } from '../datawin.js';
import { registerView, openTab, on } from '../shell.js';
import { createWorkbench } from './evalwb.js';
import { createHome } from './evalhome.js';

let cachedVer = '';
const examUrl = () => `${examOrigin()}/exam/`;
let syncActive = null;   // 탭이 바뀔 때 작업대가 채팅창 단추를 올리고 내림
let live = null;         // 열려 있는 [평가] 화면 { wb, pane } — 다른 메뉴에서 문서를 보낼 때 씀
on('tab', () => syncActive?.());

function evalAiPane() {
    const url = examUrl();
    const verEl = el('span.small.muted', cachedVer ? `EvalAI ${cachedVer}` : '');
    let frame = null;
    const back = el('button.btn.small', { type: 'button', hidden: true }, '← 평가 홈');
    const box = el('div.exam-evalai');
    const bar = el('div.cur-bar',
        el('div.cur-bar-left', back, el('b', '채점·출제 (EvalAI)'), verEl,
            el('span.small.muted.cur-note', '평가 자료는 이 PC 브라우저에만 저장 · 평가마다 ⋯ 관리 → 💾 백업 저장 권장')),
        el('div.cur-bar-acts',
            el('button.btn.small', { type: 'button', title: '평가 화면만 다시 불러오기', hidden: IS_WEB, onclick: () => { if (frame) frame.src = url; } }, '↻ 새로고침'),
            el('button.btn.small', { type: 'button', title: '넓게 쓰고 싶을 때 새 창으로 (같은 자료 — 한 번에 한 창에서만 쓸 수 있음)', onclick: () => (IS_WEB ? openDataWindow(url, 'td-evalai', '채점') : window.open(url, '_blank')) }, '↗ 새 창에서 열기')));
    box.append(bar);
    return {
        box,
        // 평가 홈에서 따로 열 때만 [← 평가 홈] (평가 하나 안에서는 4단계 막대로 오감)
        setBack(fn) { back.hidden = !fn; back.onclick = fn; },
        // 처음 볼 때만 불러옴(준비·만들기·진행만 쓰는 날엔 채점 앱을 켜지 않음)
        load() {
            if (frame) return;
            if (IS_WEB) {
                // 웹 화면(웹 게시 H2): 채점 자료는 PC 화면(127.0.0.1) 브라우저 저장소에 있고, 웹 화면 안 칸에서는
                // 브라우저가 저장소를 따로 나눠(제3자 저장소 분리) 자료가 안 보임 → 같은 자료가 보이는 따로 창으로 엶
                frame = emptyState('채점·세특 자료는 이 PC 브라우저에 있어서 따로 창에서 열려요.', {
                    label: '채점 창 열기', onClick: () => openDataWindow(url, 'td-evalai', '채점'),
                    hint: '창을 닫아도 자료는 그대로예요.' });
                box.append(frame);
                return;
            }
            frame = el('iframe.cur-frame', { src: url, title: '평가 (EvalAI)' });
            box.append(frame);
            if (!cachedVer) {
                fetch('/exam/version.json', { cache: 'no-cache' })   // 데스크 문에서는 /exam/ 중 version.json 하나만 읽을 수 있음
                    .then(r => (r.ok ? r.json() : null))
                    .then(d => { if (d?.evalai) { cachedVer = String(d.evalai); if (verEl.isConnected) verEl.textContent = `EvalAI ${cachedVer}`; } })
                    .catch(() => { /* 판 표시 생략 */ });
            }
        },
    };
}

export function openExam() {
    let hostPane = null;
    let wb = null;
    return openTab({
        id: 'exam',
        title: '평가',
        menu: true,
        wide: true,
        onClose() {
            if (live?.pane === hostPane) live = null;
            hostPane?.classList.remove('eval-pane');
            hostPane = null;
            wb?.setActive(false);
            wb?.flush();
        },
        render(pane) {
            hostPane = pane;
            pane.classList.add('eval-pane');
            const ai = evalAiPane();
            let view = 'home';
            let step = 'build';
            const visible = () => pane.isConnected && pane.offsetParent !== null;
            const sync = () => wb.setActive(visible() && view === 'eval' && step !== 'grade');
            const showHome = () => {
                wb.flush();
                view = 'home';
                home.node.hidden = false;
                wb.node.hidden = true;
                ai.box.hidden = true;
                home.refresh();
                sync();
            };
            const showEval = () => {
                view = 'eval';
                home.node.hidden = true;
                wb.node.hidden = false;
                ai.setBack(null);
                sync();
            };
            wb = createWorkbench({
                onBack: showHome,
                onOpen: showEval,
                onStep: id => { step = id; sync(); },
                side: ai,
            });
            const home = createHome({
                openEval: (id, st) => wb.openDraft(id, st),
                // 지필 카드: 채점 앱을 평가 홈 대신 꽉 차게(평가 하나의 채점 단계와 같은 칸을 옮겨 씀)
                openEvalAi: () => {
                    view = 'evalai';
                    home.node.hidden = true;
                    wb.node.hidden = true;
                    pane.append(ai.box);
                    ai.box.hidden = false;
                    ai.setBack(showHome);
                    ai.load();
                    sync();
                },
            });
            clear(pane, home.node, wb.node);
            wb.node.hidden = true;
            showHome();
            live = { wb, pane, showEval };
            // 다른 메뉴·탭으로 가면 채팅창의 '작업대' 단추를 내림
            syncActive = () => { if (hostPane === pane) sync(); };
            setTimeout(syncActive, 0);
        },
    });
}

// [문서 작성] 만든 문서·한글 편집기의 [📤 수행평가로 보내기] (0.6.147, D3b): doc = { name, bytes(Uint8Array) }
// [평가] 메뉴를 열고 '어떻게 치를까요?' 팝업 → 새 평가(계획서에 안 붙은 채) → 준비 단계 → AI 가 블록·채점 기준표로(채팅창 카드)
export function sendDocToEval(doc) {
    openExam();
    if (!live) return;
    live.wb.receiveDoc(doc);
}

registerView({ id: 'exam', icon: '평가', label: '평가', noSide: true, renderSide() {}, open: openExam });
