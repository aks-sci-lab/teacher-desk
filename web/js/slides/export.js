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

// → { blob, fonts: 글꼴까지 담았는지 }
export async function exportDeck(doc, img) {
    const nodes = doc.slides.map(s => drawSlide(s, { img, ids: false }));
    const fonts = await embedFonts(nodes).catch(() => '');
    const script = playScript();
    const html = buildHtml({ title: doc.title || '수업 슬라이드', sheets: nodes.map(n => n.outerHTML), fonts, script, hash: await sha256(script) });
    return { blob: new Blob([html], { type: 'text/html;charset=utf-8' }), fonts: !!fonts };
}
