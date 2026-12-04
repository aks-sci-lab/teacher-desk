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

async function pageJpeg(doc, n) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, MAX_SIDE / Math.max(base.width, base.height));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
    page.cleanup();
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', JPEG_QUALITY));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error(`${n}쪽을 그림으로 바꾸지 못했습니다.`);
    return new Uint8Array(await blob.arrayBuffer());
}

// info: 서버 /api/ai/chat/extract 의 답 (scanned, pages, scan_pages, pages_text, skipped_pages)
// bytes: PDF 파일 바이트, onProgress(done, total, model), alive(): 사용자가 첨부를 빼면 false → 멈춤
export async function readScannedPdf(info, bytes, { onProgress, alive = () => true } = {}) {
    const lib = await loadPdfjs().catch(() => {
        throw new Error('PDF 그림 읽기 도구(pdf.js)를 불러오지 못했습니다. 업무 데스크를 다시 켜 보세요.');
    });
    const doc = await lib.getDocument({
        data: bytes.slice(), wasmUrl: VENDOR + 'wasm/', isEvalSupported: false,
        useSystemFonts: true, disableFontFace: false,
    }).promise;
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
    for (let n = 1; n <= texts.length; n++) {
        const body = (read[n] ?? texts[n - 1] ?? '').trim();
        if (body && body !== '(글자 없음)') parts.push(`[${n}쪽]\n${body}`);
    }
    const text = parts.join('\n\n');
    if (!text.trim()) throw new Error('스캔한 PDF 에서 글을 찾지 못했습니다.');
    return {
        name: info.name, kind: 'PDF(스캔)', chars: text.length, truncated: text.length > MAX_TEXT || info.skipped_pages > 0,
        text: text.slice(0, MAX_TEXT), model, readPages: pages.length, failed, skipped: info.skipped_pages || 0,
    };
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
