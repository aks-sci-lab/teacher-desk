// ✅ 평가 (0.6.124, 메뉴 이름 [평가]): 위쪽 단계 띠 하나로 한 평가를 처음부터 끝까지 (0.6.143, D3)
//   ① 계획서 → ② 만들기 → ③ 열기 → ④ 응시 : 데스크 수행평가 작업대(evalwb.js)
//   ⑤ 채점 → ⑥ 세특 : 수행평가 채점 앱 EvalAI(aks-sci-lab/exam_manage) 내장
// 채점 앱은 데스크와 다른 주소(포트+1)에서 열려 데스크 자료를 만질 수 없고, 채점 자료는 이 PC 브라우저에만 저장됩니다.
import { el, clear } from '../ui.js';
import { registerView, openTab, on } from '../shell.js';
import { createWorkbench } from './evalwb.js';

let cachedVer = '';
const examUrl = () => `${location.protocol}//${location.hostname}:${Number(location.port || 80) + 1}/exam/`;
const STEP_KEY = 'desk.exam.step';
export const STEPS = [
    ['plan', '① 계획서', '평가계획서를 끌어 놓으면 AI 가 블록·채점 기준표 초안'],
    ['build', '② 만들기', '블록 고치기 · 학생 태블릿 미리보기'],
    ['open', '③ 열기', '평가 올리기 · 인증코드 · 학생에게 열기'],
    ['run', '④ 응시', '입장·제출 보기 · 답 받아 오기'],
    ['grade', '⑤ 채점', 'EvalAI 채점 앱'],
    ['setuk', '⑥ 세특', 'EvalAI 세특 작성'],
];
const EVALAI_STEPS = new Set(['grade', 'setuk']);
let syncActive = null;   // 탭이 바뀔 때 작업대가 채팅창 단추를 올리고 내림
on('tab', () => syncActive?.());
const recall = () => { try { return localStorage.getItem(STEP_KEY); } catch { return null; } };

function evalAiPane() {
    const url = examUrl();
    const verEl = el('span.small.muted', cachedVer ? `EvalAI ${cachedVer}` : '');
    let frame = null;
    const box = el('div.exam-evalai');
    const bar = el('div.cur-bar',
        el('div.cur-bar-left', el('b', '채점·세특 (EvalAI)'), verEl,
            el('span.small.muted.cur-note', '평가 자료는 이 PC 브라우저에만 저장 · 평가마다 ⋯ 관리 → 💾 백업 저장 권장')),
        el('div.cur-bar-acts',
            el('button.btn.small', { type: 'button', title: '평가 화면만 다시 불러오기', onclick: () => { if (frame) frame.src = url; } }, '↻ 새로고침'),
            el('button.btn.small', { type: 'button', title: '넓게 쓰고 싶을 때 새 창으로 (같은 자료 — 한 번에 한 창에서만 쓸 수 있음)', onclick: () => window.open(url, '_blank') }, '↗ 새 창에서 열기')));
    box.append(bar);
    return {
        box,
        // 처음 볼 때만 불러옴(①~④만 쓰는 날엔 채점 앱을 켜지 않음)
        load() {
            if (frame) return;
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

export function openExam(step) {
    let hostPane = null;
    let wb = null;
    return openTab({
        id: 'exam',
        title: '평가',
        menu: true,
        wide: true,
        onClose() {
            hostPane?.classList.remove('cur-pane');
            hostPane = null;
            wb?.setActive(false);
            wb?.flush();
        },
        render(pane) {
            hostPane = pane;
            pane.classList.add('cur-pane');
            let cur = STEPS.some(s => s[0] === step) ? step : STEPS.some(s => s[0] === recall()) ? recall() : 'plan';
            const ai = evalAiPane();
            const band = el('nav.exam-band', { 'aria-label': '평가 단계' });
            const paint = () => {
                clear(band, STEPS.map(([id, label, desc]) => el('button.exam-step', { type: 'button', title: desc, ariaCurrent: id === cur ? 'step' : null, onclick: () => go(id) }, label)));
            };
            const visible = () => pane.isConnected && pane.offsetParent !== null;
            wb = createWorkbench({ onStep: id => { cur = id; try { localStorage.setItem(STEP_KEY, id); } catch { /* 저장 못 해도 됨 */ } paint(); } });
            const go = id => {
                cur = id;
                try { localStorage.setItem(STEP_KEY, id); } catch { /* 저장 못 해도 됨 */ }
                paint();
                const evalai = EVALAI_STEPS.has(id);
                wb.node.hidden = evalai;
                ai.box.hidden = !evalai;
                if (evalai) { ai.load(); wb.setActive(false); wb.flush(); } else { wb.setActive(visible()); wb.show(id); }
            };
            clear(pane, band, wb.node, ai.box);
            go(cur);
            // 다른 메뉴·탭으로 가면 채팅창의 '작업대' 단추를 내림
            syncActive = () => { if (hostPane === pane) wb.setActive(visible() && !EVALAI_STEPS.has(cur)); };
            setTimeout(syncActive, 0);
        },
    });
}

registerView({ id: 'exam', icon: '평가', label: '평가', noSide: true, renderSide() {}, open: openExam });
