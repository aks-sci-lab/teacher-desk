// 📨 쿨메신저 보내기 시험 (2026-12-22, 개발 중 기능 — 설정 '지금 버전' 7번 → '개발 중 기능'에서 엶)
// 쿨메신저 쪽지 쓰기 창을 '채우기만' 하고(보내지 않음) 창이 매끄럽게 뜨는지·단계별 걸린 초를 보여 줌.
// '지금 방식(화면 자동화)'을 눈으로 확인해 다른 길과 견주려는 것(비교: docs/COOLMSG-DIRECT-COMPARE-2026-12-22.md).
// 본인에게 채우기만 하고 보내지 않음. 동작은 desk/api/ai.py cool_fill_test. 실제 창 조작은 학교 PC(윈도우)에서만.
import { api } from '../api.js';
import { el, guarded, toast, modal } from '../ui.js';
import { registerView } from '../shell.js';

const STACK = 'display: grid; gap: 10px';
let box = null;

function showResult(result, r) {
    const kids = [el('p', r.message || '')];
    if (Array.isArray(r.steps) && r.steps.length) {
        kids.push(el('p.small.muted', '단계별 걸린 초 (준비 → 창 열기 → 받는 사람 → 본문 → 첨부):'));
        kids.push(el('ul', r.steps.map(s => el('li.small', String(s)))));
    }
    (r.notes || []).forEach(n => kids.push(el('p.small', { style: 'color: var(--warn)' }, String(n))));
    (r.log || []).forEach(line => kids.push(el('p.small.muted', String(line))));
    result.replaceChildren(...kids);
}

export function openCoolTest() {
    const title = el('input', { type: 'text', value: '보내기 시험(안 보냄)', maxLength: 100, style: 'width: 100%' });
    const body = el('textarea', { rows: 3, maxLength: 4000, style: 'width: 100%' },
        '쿨메신저 창이 매끄럽게 뜨는지 보는 시험입니다. 보내지 않습니다.');
    const result = el('div', { style: 'display: grid; gap: 6px' });
    const run = guarded(async () => {
        result.replaceChildren(el('p.small.muted', '쿨메신저 창을 채우는 중이에요… PC 화면에서 창이 앞으로 튀어나오는지 봐 주세요.'));
        let r;
        try {
            r = await api.post('/api/cool/fill-test', { title: title.value, body: body.value });
        } catch (e) {
            result.replaceChildren(el('p', { style: 'color: var(--danger)' }, e.message || '시험을 하지 못했어요.'));
            return;
        }
        showResult(result, r);
        toast('쪽지 창을 본인에게 채웠어요 (보내지 않음). PC 창을 확인하고 닫아 주세요.', 'ok');
    });
    box?.close();
    box = modal({
        title: '📨 쿨메신저 보내기 시험', wide: true, onClose: () => { box = null; },
        body: el('div.modal-pad', { style: STACK },
            el('p', '쿨메신저 쪽지 쓰기 창을 선생님 본인에게 채우기만 합니다 (보내지 않음). PC 화면에서 창이 앞으로 튀어나오는지, 몇 초 걸리는지 봐 주세요.'),
            el('p.small.muted', '지금 방식(화면 자동화)이 얼마나 매끄러운지 보는 시험이에요. 쿨메신저가 켜진 학교 PC 에서만 됩니다.'),
            el('label.small.muted', '제목'), title,
            el('label.small.muted', '내용'), body,
            result),
        foot: [
            el('span.small.muted', { style: 'margin-right: auto' }, '보내지 않아요. 본인에게 채우기만 합니다.'),
            el('button.btn.primary', { type: 'button', onclick: run }, '창 채우기 시험'),
        ],
    });
}

registerView({ id: 'cooltest', icon: '📨', label: '쿨메신저 보내기 시험', dev: true, popup: true, renderSide() {}, open: openCoolTest });
