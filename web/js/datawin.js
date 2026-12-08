// 웹 화면(웹 게시 H4)에서 교육과정·채점처럼 자료가 '업무 데스크 창의 브라우저'에 저장된 앱을 따로 창으로 열기.
// 업무 데스크가 스스로 연 창이 아니면(평소 크롬 등 다른 브라우저) 그 브라우저 저장소로 열려 자료가 비어 보이고,
// 거기 적은 것은 따로 저장돼 자료가 두 곳으로 갈림 → 먼저 알리고 막음(그래도 열기는 고를 수 있음).
import { el, modal } from './ui.js';
import { IS_HOME } from './desk-link.js';

const FEATURES = 'popup,width=1440,height=900';

// what: '교육과정'·'채점' (안내 문구에 들어감)
export function openDataWindow(url, name, what, features = FEATURES) {
    if (IS_HOME) return window.open(url, name, features);
    let m = null;
    const anyway = () => { m?.close(); window.open(url, name, features); };
    const closeBtn = el('button.btn.primary', { type: 'button', onclick: () => m?.close() }, '닫기');
    m = modal({
        title: `${what}은 업무 데스크 창에서 열어 주세요`,
        size: 'small',
        body: el('div.modal-pad.confirm-body',
            el('p', `${what} 자료는 업무 데스크 창(바탕화면 '업무 데스크' 로 여는 창)의 브라우저에 저장돼 있어요.`),
            el('p', '지금 이 창은 업무 데스크 창이 아니라서, 여기서 열면 자료가 비어 보이고 여기에 적은 것은 따로 저장돼요.'),
            el('p.small.muted', '업무 데스크 창을 열어 거기서 다시 눌러 주세요.')),
        foot: [el('button.btn', { type: 'button', onclick: anyway }, '그래도 여기서 열기'), closeBtn],
    });
    closeBtn.focus();
    return null;
}
