// 교실용 파일: 넘겨 보는 HTML 하나. 인터넷 없이 교실 PC·전자칠판에서 두 번 눌러 엶.
// 그린 결과(글·식 그림·그림·글꼴 조각)와 넘기는 함수만 담음 — 원고 JSON, 발표자 메모, 계산식, 수행평가 후보, 항목 번호는 넣지 않음.
import { drawSlide } from './draw.js';
import { player } from './player.js';
import { SHEET_CSS, PLAY_CSS } from './theme.js';
import { embedFonts } from './fonts.js';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function buildHtml({ title, sheets, fonts, script, hash }) {
    return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'sha256-${hash}'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>${fonts}
html, body { margin: 0; height: 100%; }${SHEET_CSS}${PLAY_CSS}</style></head>
<body><div class="stage">${sheets.join('\n')}</div><script>${script}</script></body></html>`;
}

export const playScript = () => `(${player.toString().replace(/\r\n?/g, '\n')})(document.querySelector('.stage'));`;

async function sha256(text) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    return btoa(String.fromCharCode(...d));
}

export const cutsIn = doc => doc.slides.flatMap(s => s.cols.flat()).filter(x => x.cut && x.src).length;

// 교과서 그림이 든 파일이면 첫 장 맨 아래에 작은 글(파워포인트도 같이 씀)
export function markCuts(doc, first) {
    if (cutsIn(doc)) first.append(Object.assign(document.createElement('p'), { className: 'src low', textContent: '수업용 자료입니다. 교과서 그림이 들어 있으니 인터넷에 올리거나 다시 나누지 마세요' }));
}

// → { blob, fonts: 글꼴까지 담았는지 }
export async function exportDeck(doc, img) {
    const nodes = doc.slides.map(s => drawSlide(s, { img, ids: false }));
    markCuts(doc, nodes[0]);
    const fonts = await embedFonts(nodes).catch(() => '');
    const script = playScript();
    const html = buildHtml({ title: doc.title || '수업 슬라이드', sheets: nodes.map(n => n.outerHTML), fonts, script, hash: await sha256(script) });
    return { blob: new Blob([html], { type: 'text/html;charset=utf-8' }), fonts: !!fonts };
}
