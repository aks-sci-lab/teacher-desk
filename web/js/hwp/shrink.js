// 0.6.60 '그림 줄여서 저장' (선생님 2026-12-02 "옵션을 정해 그림을 줄여서 저장할지"):
// hwpx(zip) 안의 큰 그림(BinData 의 jpg·png)만 긴 변 SHRINK_SIDE 픽셀로 줄여 새 zip 을 만듦.
// - 다른 파일(본문 XML 등)은 압축된 그대로 옮겨 담음 (풀거나 다시 압축하지 않음)
// - 그림이 문서에 놓이는 크기는 본문 XML 에 따로 적혀 있어 쪽 모양은 그대로, 화질만 낮아짐
// - 이미 작은 그림은 손대지 않음 → 여러 번 저장해도 더 나빠지지 않음
// - hwp(옛 형식)·zip64·암호 zip 은 그대로 돌려줌
// 외부 라이브러리 없이 zip 을 직접 읽고 씀 (파일 하나 바꾸는 데 필요한 만큼만).

export const SHRINK_SIDE = 1600;
const IMG = /^BinData\/[^/]+\.(jpe?g|png)$/i;

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

export function crc32(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

// zip 의 파일 목록 (중앙 디렉터리 기준). 못 읽는 모양이면 null
export function readZip(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 0xFFFF); i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return null;
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    if (count === 0xFFFF || p === 0xFFFFFFFF) return null;   // zip64
    const dec = new TextDecoder();
    const entries = [];
    for (let i = 0; i < count; i++) {
        if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) return null;
        const flags = dv.getUint16(p + 8, true);
        const method = dv.getUint16(p + 10, true);
        const time = dv.getUint16(p + 12, true), date = dv.getUint16(p + 14, true);
        const crc = dv.getUint32(p + 16, true);
        const csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
        const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
        const off = dv.getUint32(p + 42, true);
        const nameBytes = u8.subarray(p + 46, p + 46 + nlen);
        if (flags & 1 || csize === 0xFFFFFFFF || off === 0xFFFFFFFF) return null;   // 암호·zip64
        if (off + 30 > u8.length || dv.getUint32(off, true) !== 0x04034b50) return null;
        const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
        if (start + csize > u8.length) return null;
        entries.push({ name: dec.decode(nameBytes), nameBytes, flags: flags & ~8, method, time, date, crc, csize, usize,
            data: u8.subarray(start, start + csize) });
        p += 46 + nlen + xlen + clen;
    }
    return entries;
}

// 목록을 zip 으로 (data 는 method 에 맞게 이미 압축된 바이트). 데이터 설명자(flag 8)는 쓰지 않음
export function writeZip(entries) {
    const parts = [], central = [];
    let off = 0;
    for (const e of entries) {
        const h = new DataView(new ArrayBuffer(30));
        h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, e.flags, true); h.setUint16(8, e.method, true);
        h.setUint16(10, e.time, true); h.setUint16(12, e.date, true); h.setUint32(14, e.crc, true);
        h.setUint32(18, e.data.length, true); h.setUint32(22, e.usize, true); h.setUint16(26, e.nameBytes.length, true);
        parts.push(new Uint8Array(h.buffer), e.nameBytes, e.data);
        const c = new DataView(new ArrayBuffer(46));
        c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, e.flags, true);
        c.setUint16(10, e.method, true); c.setUint16(12, e.time, true); c.setUint16(14, e.date, true); c.setUint32(16, e.crc, true);
        c.setUint32(20, e.data.length, true); c.setUint32(24, e.usize, true); c.setUint16(28, e.nameBytes.length, true);
        c.setUint32(42, off, true);
        central.push(new Uint8Array(c.buffer), e.nameBytes);
        off += 30 + e.nameBytes.length + e.data.length;
    }
    const csize = central.reduce((n, x) => n + x.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, x) => n + x.length, 0));
    let p = 0;
    for (const x of all) { out.set(x, p); p += x.length; }
    return out;
}

async function inflateRaw(u8) {
    const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
}

// 브라우저에서 그림 줄이기: 긴 변이 side 보다 크면 줄여 같은 형식으로. 줄일 필요 없거나 못 하면 null
export async function resizeImage(bytes, type, side = SHRINK_SIDE) {
    let bmp;
    try { bmp = await createImageBitmap(new Blob([bytes], { type })); } catch { return null; }
    const big = Math.max(bmp.width, bmp.height);
    if (big <= side) { bmp.close?.(); return null; }
    const k = side / big;
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise(r => canvas.toBlob(r, type, type === 'image/jpeg' ? 0.85 : undefined));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

// hwpx 바이트 → { bytes, count(줄인 그림 수), before, after }. resize 는 시험에서 바꿔 끼울 수 있게
export async function shrinkHwpx(u8, resize = resizeImage) {
    const same = { bytes: u8, count: 0, before: u8.length, after: u8.length };
    const entries = readZip(u8);
    if (!entries) return same;
    let count = 0;
    for (const e of entries) {
        if (!IMG.test(e.name) || (e.method !== 0 && e.method !== 8)) continue;
        let raw;
        try { raw = e.method === 0 ? e.data : await inflateRaw(e.data); } catch { continue; }
        const type = /\.png$/i.test(e.name) ? 'image/png' : 'image/jpeg';
        const small = await resize(raw, type);
        if (!small || small.length >= raw.length) continue;   // 더 작아질 때만 바꿈
        Object.assign(e, { method: 0, flags: e.flags & ~1, crc: crc32(small), usize: small.length, data: small });
        count++;
    }
    if (!count) return same;
    const out = writeZip(entries);
    return { bytes: out, count, before: u8.length, after: out.length };
}
