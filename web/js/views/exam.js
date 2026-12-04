// ✅ 평가 (0.6.124, 메뉴 이름 [평가] — 계획서·수행평가·출제·채점·세특을 한 곳에서, aks-sci-lab/exam_manage 의 EvalAI 내장):
// 답안지 스캔 올리기 → 명렬 맞추기 → 전사·채점 → 확인 → 엑셀·채점 근거표·감점자 확인집.
// 채점 앱은 데스크와 다른 주소(포트+1)에서 열려 데스크 자료를 만질 수 없고, 채점 자료는 이 PC 브라우저에만 저장됩니다.
import { el, clear } from '../ui.js';
import { registerView, openTab } from '../shell.js';

let cachedVer = '';
const examUrl = () => `${location.protocol}//${location.hostname}:${Number(location.port || 80) + 1}/exam/`;

export function openExam() {
    let hostPane = null;
    return openTab({
        id: 'exam',
        title: '평가',
        menu: true,
        wide: true,
        onClose() {
            hostPane?.classList.remove('cur-pane');
            hostPane = null;
        },
        render(pane) {
            hostPane = pane;
            pane.classList.add('cur-pane');
            const url = examUrl();
            const verEl = el('span.small.muted', cachedVer ? `EvalAI ${cachedVer}` : '');
            const frame = el('iframe.cur-frame', { src: url, title: '평가 (EvalAI)' });
            const bar = el('div.cur-bar',
                el('div.cur-bar-left',
                    el('b', '평가'),
                    verEl,
                    el('span.small.muted.cur-note', '평가 자료는 이 PC 브라우저에만 저장 · 평가마다 ⋯ 관리 → 💾 백업 저장 권장')),
                el('div.cur-bar-acts',
                    el('button.btn.small', {
                        type: 'button',
                        title: '평가 화면만 다시 불러오기',
                        onclick: () => { frame.src = url; },
                    }, '↻ 새로고침'),
                    el('button.btn.small', {
                        type: 'button',
                        title: '넓게 쓰고 싶을 때 새 창으로 (같은 자료 — 한 번에 한 창에서만 쓸 수 있음)',
                        onclick: () => window.open(url, '_blank'),
                    }, '↗ 새 창에서 열기')));
            clear(pane, bar, frame);
            if (!cachedVer) {
                // 판 번호: 데스크 문에서는 /exam/ 중 version.json 하나만 읽을 수 있음
                fetch('/exam/version.json', { cache: 'no-cache' })
                    .then(r => (r.ok ? r.json() : null))
                    .then(d => {
                        if (d?.evalai) {
                            cachedVer = String(d.evalai);
                            if (verEl.isConnected) verEl.textContent = `EvalAI ${cachedVer}`;
                        }
                    })
                    .catch(() => { /* 판 표시 생략 */ });
            }
        },
    });
}

registerView({ id: 'exam', icon: '평가', label: '평가', noSide: true, renderSide() {}, open: openExam });
