// 켤 때 깨진 설정·자료 파일을 되살렸으면 안내 창 한 번 (코드 분석 리포트 ④, 서버 desk/safestart.py)
import { api } from './api.js';
import { el, modal } from './ui.js';

export async function maybeShowStartNote() {
    let r;
    try { r = await api.get('/api/startnote'); } catch { return; }
    if (!r?.notes?.length) return;
    let m = null;
    m = modal({
        title: '⚠ 깨진 파일을 되살려서 켰습니다',
        body: el('div.whatsnew', r.notes.map(n => [
            el('p', el('strong', n.title)),
            el('ul.whatsnew-list', n.lines.map(t => el('li', el('span', t)))),
        ])),
        foot: [el('button.btn.primary', { type: 'button', onclick: () => m.close() }, '확인했습니다')],
        onClose: () => { api.post('/api/startnote/seen', {}).catch(() => {}); },
        backdropClose: false,   // 바깥을 잘못 눌러 읽기 전에 사라지지 않게
        keep: true,             // 메뉴를 바꿔도 닫지 않음
    });
}
