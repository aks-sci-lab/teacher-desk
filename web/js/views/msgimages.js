// 쪽지 안 그림 (선생님 12-08 "이 쪽지가 이렇게 표시되": 쿨메신저에서는 공문 캡처 그림·QR 이 보이는데 쪽지 창엔 글만).
// 쿨메신저 쪽지 본문(RTF·HTML)에 든 그림은 수집 때 items.images 에 모여 있음(desk/coolmsg.py body_images).
// 쪽지 창에서는 글 아래 내용 칸 폭에 맞춰 크게 보여 주고, 누르면 큰 창에서 원래 크기로.
// 인터넷 주소 그림은 그대로, 쪽지 안·PC 파일 그림은 /api/items/<id>/images/<n> 로 받음. 못 불러온 그림은 조용히 빼고 한 줄 알림.
import { api } from '../api.js';
import { el, modal } from '../ui.js';

const urls = new Map();   // '<쪽지>/<n>' → blob 주소 (같은 쪽지를 다시 열 때 또 받지 않게)

function load(it, im, img, onFail) {
    if (im.url) { img.src = im.url; return; }
    const key = `${it.id}/${im.n}`;
    if (urls.has(key)) { img.src = urls.get(key); return; }
    api.get(`/api/items/${it.id}/images/${im.n}`)
        .then(res => res.blob())
        .then(b => { const u = URL.createObjectURL(b); urls.set(key, u); img.src = u; })
        .catch(onFail);
}

function showBig(src, n, total) {
    modal({ title: total > 1 ? `쪽지 그림 ${n + 1}/${total}` : '쪽지 그림', size: 'wide',
        body: el('div.md-img-big', el('img', { src, alt: '쪽지 그림 크게' })) });
}

export function memoImages(it) {
    const list = it.images || [];
    if (!list.length) return null;
    const box = el('div.md-imgs');
    let missing = 0;
    const note = el('p.small.muted.md-imgs-miss', { hidden: true });
    for (const im of list) {
        const img = el('img', { alt: `쪽지 그림 ${im.n + 1}`, loading: 'lazy', referrerPolicy: 'no-referrer', title: '누르면 크게 봅니다',
            onclick: () => img.src && showBig(img.src, im.n, list.length) });
        const fail = () => {
            img.remove();
            missing += 1;
            note.hidden = false;
            note.textContent = `그림 ${missing}개를 불러오지 못했어요. 쿨메신저에서 쪽지를 두 번 눌러 보세요.`;
        };
        img.addEventListener('error', fail);
        box.append(img);
        load(it, im, img, fail);
    }
    box.append(note);
    return box;
}
