// 받은 자료 원문 창(추출한 글자·원본 서식 PDF)·원본 프로그램으로 열기·쿨메신저 사진 (inbox.js 에서 나눔, 600줄 넘지 않게)
import { api } from '../api.js';
import { el, clear, markDates, modal, toast, guarded } from '../ui.js';
import { icon } from '../icons.js';

export function openOriginal(it, opts = {}) {
    const textBox = el('div.raw-text');
    let n = -1;
    let target = null;
    for (const raw of it.body.split('\n')) {
        const line = raw.replace(/\s+$/, '');
        if (!line.trim()) { textBox.append(el('div.rl.blank')); continue; }
        n += 1;
        const row = el('div.rl', markDates(line));
        if (n === opts.line) { row.classList.add('hl'); target = row; }
        textBox.append(row);
    }
    if (opts.error) textBox.prepend(el('p.small.muted', `원본 모양으로는 못 열어 글자로 보여 드려요 (${opts.error})`));
    const body = el('div.raw-wrap', textBox);
    const f = it.file;
    let url = null;
    let request = 0;
    const release = () => {
        request += 1;
        if (url) {
            const previous = url;
            url = null;
            body.querySelector('iframe.pdf')?.remove();
            // PDF 보기가 주소를 쓰는 동안 해제하지 않도록 프레임을 먼저 분리.
            setTimeout(() => URL.revokeObjectURL(previous), 0);
        }
    };
    const showPdf = async () => {
        release();
        const current = request;
        clear(body, el('p.muted', f.pdf ? '원본을 여는 중…' : '이 PC에서 PDF로 변환 중… 최대 90초. 한글의 파일 접근 허용 창이 뜨면 확인해 주세요.'));
        seg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === 1));
        try {
            const res = f.pdf ? await api.get(`/api/items/${it.id}/file`) : await api.post(`/api/items/${it.id}/preview`);
            const blob = await res.blob();
            if (request !== current || !body.isConnected) return;
            url = URL.createObjectURL(blob);
            clear(body, el('iframe.pdf', { src: url, title: '원본 서식' }));
        } catch (e) {
            if (request === current && body.isConnected) {
                clear(body, el('p', e.message), el('p.muted', '위의 [추출한 글자] 또는 [원본 프로그램으로 열기]로 확인할 수 있습니다.'));
            }
        }
    };
    const showText = () => {
        release();
        clear(body, textBox);
        seg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === 0));
    };
    const seg = f && f.preview ? el('div.seg', el('button.on', { onclick: showText }, '추출한 글자'), el('button', { onclick: showPdf }, '원본 서식')) : null;
    modal({
        title: it.title, wide: true, body, onClose: release,
        actions: [
            seg,
            el('button.btn.small', { onclick: guarded(async () => { await navigator.clipboard.writeText(it.body); toast('원문을 복사했습니다'); }) }, icon('copy'), '복사'),
            f && f.can_open && el('button.btn.small', { onclick: () => openFile(it) }, icon('open'), '원본 프로그램으로 열기'),
        ],
    });
    if (f?.preview && !opts.text && opts.line === undefined) showPdf();
    else if (target) setTimeout(() => target.scrollIntoView({ block: 'center' }), 0);
}

export const openFile = guarded(async it => {
    await api.post(`/api/items/${it.id}/open`);
    toast('원본 파일을 열었습니다 (작업 표시줄의 새 창을 확인하세요)');
});

// 쿨메신저 사진: 인터넷 주소는 바로, 쪽지 안 그림·PC 파일은 업무 데스크에서 받아 보여 줌. 누르면 크게
export function imageGrid(it) {
    const grid = el('div.img-grid');
    for (const im of it.images) {
        const img = el('img', { alt: `사진 ${im.n + 1}`, loading: 'lazy', referrerPolicy: 'no-referrer',
            onclick: () => img.classList.toggle('big'),
            onerror: () => img.replaceWith(el('div.img-missing', '사진을 불러올 수 없습니다')) });
        grid.append(img);
        if (im.url) {
            img.src = im.url;
        } else {
            api.get(`/api/items/${it.id}/images/${im.n}`)
                .then(res => res.blob())
                .then(b => { img.src = URL.createObjectURL(b); })
                .catch(e => img.replaceWith(el('div.img-missing', e.message)));
        }
    }
    return grid;
}
