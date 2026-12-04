// 사진 올리기: 긴 변을 1600px 로 줄여 JPEG 로(Firestore 문서 1MiB 안에 들어가게).
export const MAX_SIDE = 1600;
export const JPEG_QUALITY = 0.82;

// 긴 변이 max 를 넘으면 비율을 지켜 줄인 크기. 작은 사진은 그대로(늘리지 않음).
export function fitSize(w, h, max = MAX_SIDE) {
    const W = Math.max(1, Math.round(Number(w) || 0));
    const H = Math.max(1, Math.round(Number(h) || 0));
    const long = Math.max(W, H);
    if (long <= max) return { w: W, h: H, scaled: false };
    const k = max / long;
    return { w: Math.max(1, Math.round(W * k)), h: Math.max(1, Math.round(H * k)), scaled: true };
}

async function decode(file) {
    if (typeof createImageBitmap === 'function') {
        try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* 아래 Image 로 */ }
    }
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        img.decoding = 'async';
        await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('사진을 열 수 없어요.')); img.src = url; });
        return img;
    } finally {
        URL.revokeObjectURL(url);
    }
}

// File → {w, h, data:'data:image/jpeg;base64,…'}
export async function resizePhoto(file) {
    if (!file || !/^image\//.test(file.type || '')) throw new Error('사진 파일만 올릴 수 있어요.');
    const src = await decode(file);
    const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
    const { w, h } = fitSize(sw, sh);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // 투명한 그림도 까맣게 되지 않게
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    if (src.close) src.close();
    return { w, h, data: canvas.toDataURL('image/jpeg', JPEG_QUALITY) };
}
