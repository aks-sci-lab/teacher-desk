// 수행평가 작업대 학생 화면 미리보기 (0.6.144, D3): 데스크 화면(같은 주소)이 postMessage 로 블록 JSON 을 보내면 학생 페이지와 똑같이 그림.
// AI 질문은 가짜 힌트, 제출은 아무 데도 안 보냄. 블록을 두 번 누르면 작업대에 '이 블록 고치기'를 알림.
import { normalizeSheet } from '../pass/eval/js/sheet.js';
import { mountSheet } from '../pass/eval/js/render.js';
import { demoReply } from '../pass/eval/js/demo.js';

const app = document.getElementById('app');
let view = null;
let n = 0;

function show(raw, focus) {
    const y = window.scrollY;
    const at = view ? view.step() : 0;   // 블록을 고쳐 다시 그려도 보던 문항에 머묾
    view?.destroy();
    let sheet;
    // 0.6.177: 블록이 아직 없을 때 개발자식 문구 대신 다음에 할 일을 알려 줌
    try { sheet = normalizeSheet(raw); } catch { view = null; showEmpty(); return; }
    view = mountSheet(app, sheet, {
        meta: '미리보기 · 인증 ABC123',
        paged: raw?.mode !== 'paper',   // 종이 활동지는 한 쪽에 모두, 태블릿·자기 평가서는 한 화면에 한 문항씩
        startStep: at,
        askAI: async () => { await new Promise(r => setTimeout(r, 400)); return demoReply(n++); },
        submit: async () => ({ at: Date.now() }),
    });
    view.setSaveStatus('미리보기 (저장 안 함)');
    window.scrollTo(0, y);
    if (focus) view.jumpTo(focus);
}

function showEmpty() {
    app.replaceChildren();
    const box = document.createElement('div');
    box.className = 'prev-empty';
    const b = document.createElement('b');
    b.textContent = '학생 화면이 여기에 나타나요';
    const p = document.createElement('p');
    p.textContent = '왼쪽에서 [+ 블록]을 더해 보세요. 평가계획서를 끌어 놓으면 AI 가 첫 초안을 만들어 줘요.';
    box.append(b, p);
    app.append(box);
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
