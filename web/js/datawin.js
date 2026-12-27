// 웹 화면(웹 게시 H4)에서 채점 앱을 따로 창으로 열기.
// 채점 자료는 2026-12-10 부터 브라우저가 아니라 이 PC(desk.db)에 있어 어느 창에서 열어도 같으므로 묻지 않고 바로 엶
// (예전에는 '여기서 열면 비어 보여요'라고 사실과 다르게 막았음, 점검 129). 브라우저가 새 창을 막았을 때만 단추로 다시 열게 함.
import { el, modal } from './ui.js';

const FEATURES = 'popup,width=1440,height=900';

// what: '채점' (안내 문구에 들어감)
export function openDataWindow(url, name, what, features = FEATURES) {
    const w = window.open(url, name, features);
    if (w) return w;
    const go = el('button.btn.primary', { type: 'button', onclick: () => { m.close(); window.open(url, name, features); } }, `${what} 창 열기`);
    const m = modal({
        title: `브라우저가 ${what} 창을 막았어요`,
        size: 'small',
        body: el('div.modal-pad.confirm-body', el('p', `아래 [${what} 창 열기]를 누르면 열려요. 계속 막히면 주소창 오른쪽의 팝업 표시를 눌러 '항상 허용'으로 바꿔 주세요.`)),
        foot: [go],
    });
    go.focus();
    return null;
}
