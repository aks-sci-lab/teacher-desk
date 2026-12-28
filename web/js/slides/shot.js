// AI 가 디자인을 입힐 때 화면이 해 주는 두 가지: 글마다 얼마나 넓은지 재기(sizes), 그려 놓은 장을 그림 한 장으로 찍기(shot).
import { drawTex } from './math.js';
import { rich } from './draw.js';
import { embedFonts } from './fonts.js';
import { SHEET_CSS } from './theme.js';
import { offstage } from './gauge.js';

const TAG = 3;   // '보충' 표시가 앞에 붙는 너비(em)

// 원고의 장 → { 자리표: [한 줄로 썼을 때 너비 em, 높이 em(식, 그리고 분수가 들어 줄보다 큰 글)] }. 이름은 desk/slideclean.py spots 와 같음
export async function sizes(slides) {
    const sheets = slides.map(() => { const s = document.createElement('div'); s.className = 'sheet'; return s; });
    return offstage(sheets, (sheet, i) => {
        const slide = slides[i], out = {}, box = document.createElement('div');
        box.className = 'dz';
        box.style.cssText = 'white-space: nowrap; font-size: 100px; width: max-content; height: auto; inset: 0 auto auto 0;';
        sheet.append(box);
        const width = n => { box.replaceChildren(n); return n.getBoundingClientRect().width / 100; };
        const put = (key, words, { bold = false, tag = false } = {}) => {
            const n = document.createElement('span');
            if (bold) n.className = 'w7';
            n.append(...rich(words));
            const w = width(n), tall = Math.max(0, ...[...n.querySelectorAll('.m > svg')].map(q => q.getBoundingClientRect().height)) / 100;
            out[key] = [+(w + (tag ? TAG : 0)).toFixed(1), tall > 1.45 ? +tall.toFixed(1) : 0];
        };
        if (slide.eye || slide.sec) put('eye', slide.eye || slide.sec, { bold: true });
        if (slide.title) put('title', slide.title, { bold: true });
        for (const x of slide.cols.flat()) {
            const how = { bold: !!x.answer }, first = { ...how, tag: !!x.extra };
            if (x.t === 'card') { if (x.head) put(`${x.id}/head`, x.head, { ...first, bold: true }); if (x.text) put(`${x.id}/text`, x.text, x.head ? how : first); }
            else if (x.t === 'list') x.items.forEach((t, n) => put(`${x.id}/${n}`, t, n ? how : first));
            else if (x.t === 'table') [['head', x.head], ...x.rows.map((r, n) => [n, r])].forEach(([r, row]) => row.forEach((c, n) => c && put(`${x.id}/${r}/${n}`, c, { bold: r === 'head' })));
            else if (x.t === 'eq') {
                const n = document.createElement('span');
                n.innerHTML = drawTex(x.tex, true).html || '';
                box.replaceChildren(n);
                const r = n.querySelector('svg')?.getBoundingClientRect();
                if (r) out[x.id] = [+(r.width / 100 + (x.no ? 2.2 : 0) + (x.extra ? TAG : 0)).toFixed(1), +(r.height / 100).toFixed(1)];
            } else if (x.text) put(x.id, x.text, first);
        }
        return out;
    });
}

// 그려 둔 장 → PNG(base64). 글꼴까지 글 안에 담아 그리므로 화면에 붙어 있지 않아도 됨
export async function shot(sheet, width = 1280) {
    const css = (SHEET_CSS + await embedFonts([sheet])).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const text = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><foreignObject width="1920" height="1080"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css}</style>${new XMLSerializer().serializeToString(sheet)}</div></foreignObject></svg>`;
    const im = new Image();
    im.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    await im.decode();
    await new Promise(ok => setTimeout(ok, 200));   // 글꼴이 먹을 때까지
    const c = document.createElement('canvas');
    c.width = width;
    c.height = width * 9 / 16;
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/png').split(',')[1];
}
