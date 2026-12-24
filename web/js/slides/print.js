// 메모 인쇄: 장마다 작은 그림(다 펼친 모습) + 발표자 메모. A4 세로, 선생님이 수업 때 들고 보는 종이.
import { el, clear } from '../ui.js';
import { drawSlide, raise, rich } from './draw.js';
import { SHEET_CSS } from './theme.js';
import { isolated } from './present.js';

const SHOWN = 300 / 1920;   // 종이 위 작은 그림 너비 300px(약 8cm) — 한 쪽에 다섯 장

export async function printNotes(doc, img) {
    const area = document.getElementById('print-area'), title = document.title;
    const rows = doc.slides.map((s, i) => {
        const host = el('div.sl-pic');
        const sheet = drawSlide(s, { img, ids: false });
        sheet.style.transform = `scale(${SHOWN})`;
        sheet.style.transformOrigin = '0 0';
        isolated(host, SHEET_CSS).append(sheet);
        return el('section.sl-prow', host, el('div.sl-pnote', el('b', `${i + 1}`), el('p', s.note ? rich(s.note) : ''),
            s.beyond ? s.beyond.sources.map(x => el('p', el('b', '근거 '), raise(x.quotes.join(' ')))) : null));
    });
    clear(area, el('style', '@page { size: A4 portrait; margin: 12mm; }'), el('div.sl-print', el('h1', doc.title || '수업 슬라이드'), rows));
    await Promise.all([...area.querySelectorAll('.sl-pic')].flatMap(h => [...h.shadowRoot.querySelectorAll('img')]).map(i => i.decode().catch(() => {})));
    document.title = `${doc.title || '수업 슬라이드'} 메모`;
    window.addEventListener('afterprint', () => { document.title = title; clear(area); }, { once: true });
    window.print();
}
