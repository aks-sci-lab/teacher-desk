// 수행평가 작업대 학생 화면 미리보기 (0.6.143, D3): 데스크 화면(같은 주소)이 postMessage 로 블록 JSON 을 보내면 학생 페이지와 똑같이 그림.
// AI 질문은 가짜 힌트, 제출은 아무 데도 안 보냄. 블록을 두 번 누르면 작업대에 '이 블록 고치기'를 알림.
import { normalizeSheet } from '/pass/eval/js/sheet.js';
import { mountSheet } from '/pass/eval/js/render.js';
import { demoReply } from '/pass/eval/js/demo.js';

const app = document.getElementById('app');
let view = null;
let n = 0;

function show(raw, focus) {
    const y = window.scrollY;
    view?.destroy();
    let sheet;
    try { sheet = normalizeSheet(raw); } catch { app.textContent = '미리 볼 수 없는 모양이에요.'; return; }
    view = mountSheet(app, sheet, {
        meta: '미리보기 · 인증 ABC123',
        askAI: async () => { await new Promise(r => setTimeout(r, 400)); return demoReply(n++); },
        submit: async () => ({ at: Date.now() }),
    });
    view.setSaveStatus('미리보기 (저장 안 함)');
    window.scrollTo(0, y);
    if (focus) view.jumpTo(focus);
}

window.addEventListener('message', e => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    const d = e.data || {};
    if (d.type === 'sheet') show(d.sheet, d.focus);
    else if (d.type === 'focus' && view) view.jumpTo(d.id);
});
app.addEventListener('dblclick', e => {
    const blk = e.target.closest('[data-id]');
    if (blk) window.parent.postMessage({ type: 'pick', id: blk.dataset.id }, location.origin);
});
window.parent.postMessage({ type: 'ready' }, location.origin);
