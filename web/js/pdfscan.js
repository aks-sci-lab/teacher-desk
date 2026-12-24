// 스캔한 PDF(글자 층이 없는 그림 PDF)를 AI 채팅창에서 읽기 (0.6.120)
// 서버가 '스캔 PDF' 라고 알려 주면, 이 PC 브라우저에서 pdf.js(web/vendor/pdfjs, 앱 안에 넣어 둠)로
// 그 쪽들을 그림(JPEG)으로 바꿔 한 쪽씩 서버로 보내고, 서버는 사진을 읽는 AI 로 글을 옮겨 적어 돌려줍니다.
import { api } from './api.js';

const VENDOR = new URL('../vendor/pdfjs/', import.meta.url).href;
const MAX_SIDE = 1800;       // 긴 변 픽셀 (글자를 읽을 만큼 + 그림 크기 아끼기)
const JPEG_QUALITY = 0.82;
const MAX_TEXT = 40000;      // 서버 첨부 글자 상한(ATTACH_MAX_EXTRACT)과 같음

let loading = null;
function loadPdfjs() {
    loading ||= import('../vendor/pdfjs/pdf.min.mjs').then(lib => {
        lib.GlobalWorkerOptions.workerSrc = VENDOR + 'pdf.worker.min.mjs';
        return lib;
    });
    loading.catch(() => { loading = null; });
    return loading;
}

// PDF 바이트 → pdf.js 문서(다 쓰면 destroy). bytes 는 일꾼(worker)으로 옮겨 가므로 다시 쓰려면 사본을 넘길 것
export async function openPdf(bytes) {
    const lib = await loadPdfjs().catch(() => {
        throw new Error('PDF 그림 읽기 도구(pdf.js)를 불러오지 못했습니다. 업무 데스크를 다시 켜 보세요.');
    });
    return lib.getDocument({
        data: bytes, wasmUrl: VENDOR + 'wasm/', isEvalSupported: false,
        useSystemFonts: true, disableFontFace: false,
    }).promise;
}

// 한 쪽을 긴 변 side 픽셀로 그린 canvas
export async function pageCanvas(doc, n, side = MAX_SIDE) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, side / Math.max(base.width, base.height));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
    page.cleanup();
    return canvas;
}

// 한 쪽의 자리 box([왼, 위, 오른, 아래] 0~1)만 긴 변 long 픽셀로 다시 그린 canvas (쪽 전체를 크게 그리지 않아 빠르고 또렷함)
export async function pageRegion(doc, n, [l, t, r, b], long = 1600) {
    const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
    const w = (r - l) * base.width, h = (b - t) * base.height, scale = long / Math.max(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: page.getViewport({ scale, offsetX: -l * base.width * scale, offsetY: -t * base.height * scale }) }).promise;
    page.cleanup();
    return canvas;
}

// 쪽의 글 조각과 자리 { width, height, items: [{ str, eol, l, r, t, b }] } (단위 pt)
export async function pageItems(doc, n) {
    const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    return { width: vp.width, height: vp.height, items: items.filter(x => 'str' in x).map(x => {
        const [a, b] = vp.convertToViewportPoint(x.transform[4], x.transform[5]);
        return { str: x.str, eol: x.hasEOL, l: a, r: a + x.width, t: b - (x.height || 8), b };
    }) };
}

export async function pageJpeg(doc, n) {
    const canvas = await pageCanvas(doc, n);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', JPEG_QUALITY));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error(`${n}쪽을 그림으로 바꾸지 못했습니다.`);
    return new Uint8Array(await blob.arrayBuffer());
}

// info: 서버 /api/ai/chat/extract 의 답 (scanned, pages, scan_pages, pages_text, skipped_pages)
// bytes: PDF 파일 바이트, onProgress(done, total, model), alive(): 사용자가 첨부를 빼면 false → 멈춤
export async function readScannedPdf(info, bytes, { onProgress, alive = () => true } = {}) {
    const doc = await openPdf(bytes.slice());
    const pages = info.scan_pages || [];
    const read = {};
    let model = '';
    let failed = 0;
    try {
        for (let i = 0; i < pages.length; i++) {
            if (!alive()) return null;
            const n = pages[i];
            onProgress?.(i, pages.length, model);
            const jpeg = await pageJpeg(doc, n);
            if (!alive()) return null;
            try {
                const r = await sendPage(n, jpeg);
                read[n] = r.text;
                model = r.model || model;
            } catch (e) {
                if (i === 0 || e.status === 0) throw e;   // 첫 쪽부터 안 되면(모델이 사진을 못 읽음 등) 멈춤
                read[n] = `(이 쪽은 읽지 못했습니다: ${e.message || '오류'})`;
                failed++;
            }
        }
    } finally {
        doc.destroy();
    }
    const texts = info.pages_text || [];
    const parts = [];
    let length = 0, cutPage = 0;
    for (let n = 1; n <= texts.length; n++) {
        const body = (read[n] ?? texts[n - 1] ?? '').trim();
        if (!body || body === '(글자 없음)') continue;
        const part = `[${n}쪽]\n${body}`;
        parts.push(part);
        length += part.length + 2;
        if (!cutPage && length - 2 > MAX_TEXT) cutPage = n;
    }
    const text = parts.join('\n\n');
    const partial = partialNote(info, texts.length, cutPage);
    if (!text.trim()) throw new Error('스캔한 PDF 에서 글을 찾지 못했습니다.');
    return {
        name: info.name, kind: 'PDF(스캔)', chars: text.length, truncated: !!partial, partial,
        text: (partial ? `(${partial})\n${text}` : text).slice(0, MAX_TEXT), model, readPages: pages.length, failed,
    };
}

// 다 못 읽었을 때 선생님께 보일 한 줄. seen: 서버가 살핀 쪽 수, cutPage: 글자 수 상한에 걸린 쪽
function partialNote(info, seen, cutPage) {
    const total = info.pages || seen;
    const pictures = (info.skipped_pages || 0) - Math.max(0, total - seen);   // 30쪽 넘어 건너뛴 그림 쪽
    const head = cutPage ? `전체 ${total}쪽 중 ${cutPage}쪽 중간까지만 읽었어요`
        : total > seen ? `전체 ${total}쪽 중 앞 ${seen}쪽만 읽었어요` : '';
    const tail = pictures > 0 ? `그림 쪽 ${pictures}쪽은 건너뛰었어요(한 번에 30쪽까지)` : '';
    return [head, tail].filter(Boolean).join(', ');
}

async function sendPage(n, jpeg) {
    // 채팅 질문과 같은 자물쇠를 쓰므로, 잠깐 겹치면(409) 몇 번 기다렸다 다시
    for (let tries = 0; ; tries++) {
        try {
            return await api.postBytes('/api/ai/chat/read-page', { page: n }, jpeg);
        } catch (e) {
            if (e.status !== 409 || tries >= 20) throw e;
            await new Promise(res => setTimeout(res, 3000));
        }
    }
}
