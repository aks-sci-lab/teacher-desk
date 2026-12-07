// 업데이트 뒤 처음 켤 때 '새로 바뀐 것' 팝업 (0.6.178, 서버 desk/whatsnew.py · 글은 docs/WHATSNEW.md)
import { api } from './api.js';
import { el, modal } from './ui.js';

export async function maybeShowWhatsNew() {
    let r;
    try { r = await api.get('/api/whatsnew'); } catch { return; }
    if (!r?.items?.length) return;
    const done = () => { api.post('/api/whatsnew/seen', {}).catch(() => {}); };
    let m = null;
    m = modal({
        title: `🎉 새로 바뀐 것 (버전 ${r.version})`,
        body: el('div.whatsnew',
            el('ul.whatsnew-list', r.items.map(it => el('li', el('span.whatsnew-v', it.v), el('span', it.text)))),
            r.more ? el('p.small.muted', `이 밖에 ${r.more}가지가 더 바뀌었어요.`) : null),
        // 아래 단추 줄(B2): 노트북 150%에서도 [확인]이 잘리지 않게 (12-08 가상 교사 점검 고-1)
        foot: [el('button.btn.primary', { type: 'button', onclick: () => m.close() }, '확인')],
        onClose: done,
        keep: true,   // 메뉴를 바꿔도 닫지 않음 — 읽기 전에 사라지면 '봤음'으로 남아서
    });
}
