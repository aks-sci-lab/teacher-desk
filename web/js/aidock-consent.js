// 외부 AI 로 일반 질문을 보내도 되는지 묻는 팝업 (aidock.js 에서 나눔, 600줄 넘지 않게).
import { el, modal } from './ui.js';
import { saveSettings } from './store.js';

// 처음 한 번만: 외부 AI 로 일반 질문을 보내도 되는지 팝업으로 묻고, 동의하면 설정에 저장
export function askExternalConsent() {
    return new Promise(resolve => {
        let done = false;
        const finish = (ok, m) => { if (done) return; done = true; m?.close(); resolve(ok); };
        const m = modal({
            title: '외부 AI 로 질문 보내기',
            onClose: () => finish(false),
            body: el('div.modal-pad',
                el('p', '이 질문은 외부 AI(Claude·Gemini·Codex·API)로 전송되고, 서비스에 따라 요금이 들 수 있어요.'),
                el('p.small.muted', '한 번 동의하면 다시 묻지 않습니다. ⚙ 설정 › 밖으로 보내는 자료에서 언제든 끌 수 있어요. 학생 이름·연락처가 든 글은 이 경로로 보내지지 않고 막히고, 🧠 기억은 이름을 가려 함께 보냅니다.')),
            actions: [],
        });
        m.box.querySelector('.modal-pad').append(el('div.row',
            el('button.btn.primary', { type: 'button', onclick: async () => {
                try { await saveSettings({ ai_external_ok: true }); } catch { /* 저장 실패해도 이번 질문은 보냄 */ }
                finish(true, m);
            } }, '동의하고 보내기'),
            el('button.btn', { type: 'button', onclick: () => finish(false, m) }, '취소')));
    });
}
